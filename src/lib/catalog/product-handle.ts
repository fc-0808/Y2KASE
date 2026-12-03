/**
 * When a product's public URL is allowed to move.
 *
 * Shopify leaves a handle alone when the title changes, and Google asks for
 * the same restraint: a URL that still names the product should stay, because
 * every move spends the ranking already attached to it. The handle moves only
 * when keeping it would publish the wrong product:
 *
 *   - It names a character or brand the listing does not (Cinnamoroll in the
 *     path, Usahana on the page), including a character an operator has
 *     removed from the listing.
 *   - It is a warehouse code (`stk-hk-halloween`, `8-5`, `magsafe`) with no
 *     product words left in it.
 *
 * A title that only gains "iPhone 18", a MagSafe suffix, or a rewritten
 * description does not qualify. Several listings were retitled into generic
 * copy ("Clear Soft TPU…") while the path still names the character on the
 * product (Anpanman, Sailor Moon, a moon-baby print). Moving those URLs onto
 * the generic title would publish the wrong product. Design wording stays.
 *
 * The old handle is kept as a redirect onto the product's current slug
 * (`product_slug_redirects`), one hop, permanent. That is the Shopify
 * handle-change redirect and Google's permanent-redirect guidance: 301 and
 * 308 both consolidate the old address onto the new one, and a chain does
 * not.
 *
 * Pure. The database write lives in `product-slug.ts`.
 */
import { slugify } from "@/lib/ai";
import {
  classifyBrandContext,
  excludedCollectionSlugs,
  resolveBrandAssignment,
  type BrandClassification,
} from "@/lib/catalog/brands";

/** Same ceiling `slugify` already applies. The suffix of a collision stays inside it. */
export const PRODUCT_HANDLE_MAX = 80;

export type ProductHandleReason = "contradicts-identity" | "opaque";

export type ProductHandleDecision =
  | { action: "keep" }
  | { action: "rename"; reason: ProductHandleReason };

export type ProductHandleInput = {
  slug: string;
  title: string;
  brandName: string | null;
  characterName: string | null;
  /** `products.brand_evidence`. Exclusion markers outrank a stale path. */
  brandEvidence?: readonly string[] | null;
};

/**
 * Words that show up on almost every listing and do not tell two products
 * apart. Device coverage and the MagSafe suffix live here on purpose: adding
 * "iPhone 18" to a title must not retire the URL.
 */
const BOILERPLATE = new Set([
  "a",
  "an",
  "and",
  "the",
  "for",
  "with",
  "of",
  "to",
  "on",
  "in",
  "by",
  "from",
  "phone",
  "case",
  "cases",
  "cover",
  "covers",
  "iphone",
  "ipad",
  "ipod",
  "airpod",
  "airpods",
  "samsung",
  "galaxy",
  "kindle",
  "watch",
  "pro",
  "max",
  "plus",
  "mini",
  "magsafe",
  "kawaii",
  "cute",
  "y2k",
  "y2kase",
  "sticker",
  "stickers",
  "sheet",
  "sheets",
  "set",
  "sets",
  "charm",
  "charms",
  "tpu",
  "imd",
  "soft",
]);

/** Internal codes that were used as handles. They are not product names. */
const CODE_HANDLE = /^(?:stk|sku|item)-/i;

/**
 * A tag or sentence names a different house than this listing.
 *
 * `cinnamoroll_case` on an Usahana listing is the same mistake as a
 * Cinnamoroll URL. A Toy Story description that also says Buzz is not:
 * that character belongs to the listing's brand. Only a different brand,
 * or a character the operator has removed, counts.
 */
export function textContradictsListing(
  text: string,
  input: Omit<ProductHandleInput, "slug">,
): boolean {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) return false;
  const decision = judgeProductHandle({ ...input, slug });
  if (decision.action !== "rename" || decision.reason !== "contradicts-identity") {
    return false;
  }

  const found = classifyBrandContext([text]);
  if (!found.brandId) return false;
  const stored = resolveBrandAssignment(input.brandName, input.characterName);
  const fromTitle = classifyBrandContext([input.title]);
  const listingBrand = stored.ok ? stored.brand.id : fromTitle.brandId;
  if (found.brandId !== listingBrand) return true;

  const excluded = new Set(excludedCollectionSlugs(input.brandEvidence));
  if (excluded.has(found.brandId)) return true;
  return found.characterId != null && excluded.has(found.characterId);
}

export function judgeProductHandle(
  input: ProductHandleInput,
): ProductHandleDecision {
  if (identityContradicts(input)) {
    return { action: "rename", reason: "contradicts-identity" };
  }
  if (isOpaqueHandle(input.slug, distinctiveTokens(input.slug))) {
    return { action: "rename", reason: "opaque" };
  }
  return { action: "keep" };
}

/**
 * The handle a title would have if it were ingested today, cut on a word
 * boundary so an 80-character slice does not end in `iphon`.
 */
export function productHandleBase(title: string): string {
  const slug = slugify(title);
  if (!slug) return "product";
  if (slug.length < PRODUCT_HANDLE_MAX) return slug;
  const trimmed = slug.replace(/-[^-]*$/, "");
  return trimmed.length >= 16 ? trimmed : slug;
}

/**
 * First free handle. `taken` is every live slug plus every redirect that
 * belongs to a different product. A listing may reclaim its own retired
 * handle; it may not take one that still points at something else.
 */
export function allocateProductHandle(
  base: string,
  taken: ReadonlySet<string>,
): string {
  const root = base || "product";
  if (!taken.has(root)) return root;
  for (let n = 2; n < 500; n += 1) {
    const suffix = `-${n}`;
    const room = PRODUCT_HANDLE_MAX - suffix.length;
    let stem = root.slice(0, room).replace(/-+$/g, "");
    const bounded = stem.replace(/-[^-]*$/, "");
    if (bounded.length >= 8) stem = bounded;
    const candidate = `${stem}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error(`No free product handle for "${root}".`);
}

/**
 * Rewrite one stored product path. A following slug character means a
 * different handle (`/products/magsafe` must not eat `/products/magsafe-case`).
 */
export function replaceProductPath(
  text: string,
  from: string,
  to: string,
): string {
  if (!from || from === to) return text;
  return text.replace(
    new RegExp(`/products/${escapeRegExp(from)}(?![a-z0-9-])`, "gi"),
    `/products/${to}`,
  );
}

function identityContradicts(input: ProductHandleInput): boolean {
  const slugId = classifyBrandContext([input.slug.replace(/-/g, " ")]);
  if (!slugId.brandId) return false;

  const titleId = classifyBrandContext([input.title]);
  const stored = resolveBrandAssignment(input.brandName, input.characterName);
  const listingBrand = stored.ok ? stored.brand.id : titleId.brandId;
  const listingCharacter = stored.ok
    ? (stored.character?.id ?? titleId.characterId)
    : titleId.characterId;

  const excluded = new Set(excludedCollectionSlugs(input.brandEvidence));
  const removed =
    (slugId.characterId != null && excluded.has(slugId.characterId)) ||
    excluded.has(slugId.brandId);
  if (removed && !titleStillAsserts(slugId, titleId)) return true;

  // The path names a character the page does not carry at all.
  if (!listingBrand) return true;
  if (slugId.brandId !== listingBrand) return true;
  if (
    slugId.characterId &&
    listingCharacter &&
    slugId.characterId !== listingCharacter
  ) {
    return true;
  }
  // "hello-kitty-…" on a Sanrio listing whose title never says Hello Kitty.
  if (
    slugId.characterId &&
    !listingCharacter &&
    titleId.characterId !== slugId.characterId
  ) {
    return true;
  }
  return false;
}

function titleStillAsserts(
  slugId: BrandClassification,
  titleId: BrandClassification,
): boolean {
  if (slugId.characterId) return titleId.characterId === slugId.characterId;
  return titleId.brandId === slugId.brandId;
}

function isOpaqueHandle(slug: string, tokens: readonly string[]): boolean {
  if (CODE_HANDLE.test(slug)) return true;
  if (/^\d/.test(slug)) return true;
  return tokens.length === 0;
}

function distinctiveTokens(value: string): string[] {
  const raw = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of raw.split(/\s+/)) {
    if (token.length < 3) continue;
    if (/^\d+$/.test(token)) continue;
    if (BOILERPLATE.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
