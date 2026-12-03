"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import {
  revalidateStorefrontCatalog,
  revalidateStorefrontListings,
  revalidateStorefrontProduct,
} from "@/lib/cache";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { getProductSlugById } from "@/lib/products";
import {
  removeProductImage,
  saveProductVariations,
  type SaveVariationsResult,
} from "@/lib/admin/product-variations";
import {
  classifyCharacterBrand,
  classifyVisibleCharacter,
  visionBrandIsAuthoritative,
} from "@/lib/ai";
import {
  brandTerms,
  characterTerms,
  classifyBrandContext,
  resolveBrandAssignment,
  OPERATOR_EVIDENCE_PREFIX,
  type BrandConfidence,
} from "@/lib/catalog/brands";
import { applyBrandAssignment } from "@/lib/catalog/brand-assignment";
import { createBrandEntry } from "@/lib/catalog/brand-admin";
import {
  ensureBrandRegistry,
  resolveSavedBrand,
} from "@/lib/catalog/brand-registry";
import { refileProduct, type RefileResult } from "@/lib/catalog/collection-filing";
import { findForbiddenScript } from "@/lib/catalog/copy-schema";
import {
  COLOR_FAMILIES,
  classifyProductColors,
  mergeColorClassifications,
  parseColorFamilies,
  type ColorFamilySlug,
} from "@/lib/catalog/colors";
import {
  MOTIF_FAMILIES,
  classifyProductMotifs,
  parseMotifFamilies,
  type MotifFamilySlug,
} from "@/lib/catalog/motifs";
import { extractColorsFromImageUrl } from "@/lib/catalog/color-extract";
import {
  normalizeOfferedPriceValues,
  offeredPriceValues,
} from "@/lib/catalog/offered-options";
import { mediaTagAxisFor } from "@/lib/catalog/product-types";
import { classifyStoredImageStyles } from "@/lib/catalog/style-tag-stored";
import {
  deviceCoveragePhrase,
  LISTING_TITLE_MAX,
  LISTING_TITLE_MIN,
  listingNoun,
  repairListingTitle,
} from "@/lib/catalog/listing-title";
import {
  loadProductTitleState,
  proposeListingTitle,
  stripIdentityTerms,
  type TitleProposalMode,
  type TitleProposalResult,
} from "@/lib/catalog/listing-title-service";
import { getAdminCollectionOptions } from "@/lib/collections";

export type SaveProductPayload = {
  productId: number;
  /**
   * Image ids in their new display order (top → bottom).
   * Owned ids omitted here are deleted. At least one photo must remain.
   */
  imageOrder: number[];
  /** 0-based slot the video occupies among the images. Null = no video slot. */
  videoSlot: number | null;
  /** imageId → applicable styles. `[]` means universal (shown for every style). */
  styleTags: Record<number, string[]>;
  /** Canonical styles this product offers (drives the Style option + price). */
  availableStyles: string[];
  /**
   * The devices this product is sold for (the type's compatibility axis).
   * Omit to leave that axis untouched.
   */
  availableModels?: string[];
  /** Photos depict more than one physical product. */
  containsMultipleProducts?: boolean;
  /** Operator-defined Style values linked to photos. */
  customStyles?: SaveProductPayloadCustomStyle[];
  /** Canonical bundle prices. Omitted keys keep the shared table. */
  stylePrices?: Record<string, string | number>;
};

type SaveProductPayloadCustomStyle = {
  id?: string;
  label: string;
  price: number | string;
  imageId: number | null;
};
export type SaveResult = SaveVariationsResult;

/** Re-prime listing caches and this product's PDP. */
async function revalidateProduct(productId: number) {
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/admin/products");
  const slug = await getProductSlugById(productId);
  if (slug) revalidateStorefrontProduct(slug);
  else {
    revalidateStorefrontListings();
    revalidateStorefrontCatalog();
  }
}

/**
 * Persist a curated media order, per-image style tags, the video slot and the
 * product's available styles/models in one shot. The heavy lifting lives in
 * the shared {@link saveProductVariations} core so this path stays identical
 * to the bulk editor.
 */
export async function saveProduct(
  payload: SaveProductPayload,
): Promise<SaveResult> {
  const session = await requireAdmin(await headers());
  if (!session) return { ok: false, message: "Not authorized." };

  const result = await saveProductVariations(payload);
  await revalidateProduct(payload.productId);
  return result;
}

/** Remove one gallery photo immediately. The last photo cannot be removed. */
export async function deleteProductImage(
  productId: number,
  imageId: number,
): Promise<SaveResult> {
  const session = await requireAdmin(await headers());
  if (!session) return { ok: false, message: "Not authorized." };

  const result = await removeProductImage(productId, imageId);
  if (result.ok) await revalidateProduct(productId);
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Listing title
// ─────────────────────────────────────────────────────────────────────────────

export type TitleUpdateResult = {
  ok: boolean;
  message: string;
  title: string | null;
  /**
   * The brand the new title reads as, when it disagrees with what's stored.
   * The operator usually retitles *because* the classification was wrong, so
   * we hand them the follow-up instead of making them notice it.
   */
  brandHint: string | null;
};

/** Reject a title before it can reach the storefront, the feeds or an email. */
function validateTitle(rawTitle: string): { title: string } | { error: string } {
  const title = rawTitle.replace(/\s+/g, " ").trim();
  if (title.length < LISTING_TITLE_MIN) {
    return { error: `Title must be at least ${LISTING_TITLE_MIN} characters.` };
  }
  if (title.length > LISTING_TITLE_MAX) {
    return {
      error: `Title must be ${LISTING_TITLE_MAX} characters or fewer (currently ${title.length}).`,
    };
  }
  const forbidden = findForbiddenScript(title);
  if (forbidden) {
    return {
      error: `Title contains ${forbidden} characters — storefront copy is English-only.`,
    };
  }
  return { title };
}

/**
 * Rename a listing.
 *
 * The public URL stays put when the new title still describes the same
 * product. It moves, and the old address 308s to the new one, only when the
 * handle would otherwise name a different character, a warehouse code, or a
 * design the title no longer describes. See `judgeProductHandle`.
 *
 * The write is followed by a re-file. Collection membership was historically
 * decided once, at ingest, from the title of the day — so correcting a title
 * from "Mint Green Kawaii Bear" to "Rilakkuma …" made the listing findable
 * while leaving it filed exactly where the wrong title had put it. Re-deriving
 * membership on every title write closes that loop by construction.
 */
export async function updateProductTitle(
  productId: number,
  rawTitle: string,
): Promise<TitleUpdateResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", title: null, brandHint: null };
  }

  const validated = validateTitle(rawTitle);
  if ("error" in validated) {
    return { ok: false, message: validated.error, title: null, brandHint: null };
  }
  const { title } = validated;

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: {
      id: true,
      title: true,
      brandName: true,
      characterName: true,
      sourceFolder: true,
      motifsLocked: true,
    },
  });
  if (!product) {
    return { ok: false, message: "Product not found.", title: null, brandHint: null };
  }
  if (product.title === title) {
    return { ok: true, message: "No change.", title, brandHint: null };
  }

  // The hint below compares the title with the registry. Operator-created
  // brands are invisible until that registry is loaded.
  await ensureBrandRegistry();

  // Title is the honest motif signal. An unlocked row follows the new copy so
  // a retitle from "Rainy Cloud" to "Pastel Bow" cannot leave Clouds on the
  // Theme facet. Locked rows stay as the operator last saved them.
  await db
    .update(products)
    .set({
      title,
      updatedAt: new Date(),
      ...(product.motifsLocked
        ? {}
        : {
            motifs: classifyProductMotifs({
              title,
              sourceFolder: product.sourceFolder,
            }),
          }),
    })
    .where(eq(products.id, productId));

  const filing = await refileProduct(productId);
  await revalidateBrandSurfaces(productId);

  const fromTitle = classifyBrandContext([title]);
  const current = resolveBrandAssignment(
    product.brandName,
    product.characterName,
  );
  const currentCharacterId = current.ok ? (current.character?.id ?? null) : null;
  const currentBrandId = current.ok ? current.brand.id : null;
  const disagrees =
    fromTitle.brandId != null &&
    (fromTitle.brandId !== currentBrandId ||
      (fromTitle.characterId != null &&
        fromTitle.characterId !== currentCharacterId));

  return {
    ok: true,
    message: `Title updated.${describeFiling(filing)}`,
    title,
    brandHint: disagrees ? (fromTitle.character ?? fromTitle.brand) : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// AI-assisted retitling
// ─────────────────────────────────────────────────────────────────────────────

// Re-exported so the client panel can type the response without importing a
// module that reaches for the database.
export type {
  TitleProposal,
  TitleProposalMode,
  TitleProposalResult,
} from "@/lib/catalog/listing-title-service";

/**
 * Propose a corrected title. Writes nothing — the operator reviews first.
 *
 * `repair` is deterministic and free: it keeps the existing prose and re-emits
 * only the segments the title contract owns (the character prefix, the device
 * coverage derived from the product's real variant matrix, the verified MagSafe
 * suffix). `rewrite` spends a vision call for a fresh descriptive phrase, and
 * re-reads the brand from the photos while it is looking at them.
 */
export async function regenerateListingTitle(
  productId: number,
  mode: TitleProposalMode,
): Promise<TitleProposalResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", proposal: null };
  }
  try {
    return await proposeListingTitle(productId, mode);
  } catch (err) {
    return {
      ok: false,
      message: `Could not build a proposal — ${err instanceof Error ? err.message : String(err)}`,
      proposal: null,
    };
  }
}

/**
 * Commit a proposal: the title, the brand reassignment it depends on, and the
 * re-file, in one call.
 *
 * Done as a single action on purpose. A proposal whose title says "Rilakkuma"
 * is only correct if the product is also *classified* as Rilakkuma; committing
 * the two separately leaves a window — and, if the second call fails, a durable
 * state — where the storefront copy and the browse tree disagree.
 */
export async function applyTitleProposal(
  productId: number,
  title: string,
  brand: { brandId: string; characterId: string | null } | null,
): Promise<TitleUpdateResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", title: null, brandHint: null };
  }

  const validated = validateTitle(title);
  if ("error" in validated) {
    return { ok: false, message: validated.error, title: null, brandHint: null };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true },
  });
  if (!product) {
    return { ok: false, message: "Product not found.", title: null, brandHint: null };
  }

  // Brand first: the title's IP prefix is only truthful once the classification
  // agrees with it, and the re-file below reads the brand columns.
  let brandNote = "";
  if (brand) {
    const resolved = await resolveSavedBrand(brand.brandId, brand.characterId);
    if (!resolved.ok) {
      return {
        ok: false,
        message: resolved.reason,
        title: null,
        brandHint: null,
      };
    }
    await applyBrandAssignment(productId, {
      brandId: resolved.brand.id,
      brandName: resolved.brand.brand,
      characterId: resolved.character?.id ?? null,
      characterName: resolved.character?.name ?? null,
      confidence: "high",
      evidence: [
        `title proposal accepted by ${session.user?.email ?? "admin"}`,
      ],
    });
    brandNote = ` Reassigned to ${resolved.character?.name ?? resolved.brand.brand}.`;
  }

  await db
    .update(products)
    .set({ title: validated.title, updatedAt: new Date() })
    .where(eq(products.id, productId));

  const filing = await refileProduct(productId);
  await revalidateBrandSurfaces(productId);

  return {
    ok: true,
    message: `Title updated.${brandNote}${describeFiling(filing)}`,
    title: validated.title,
    brandHint: null,
  };
}

/**
 * Why brand collections were left alone. Said out loud, because "we did not
 * move this product" and "this product was already in the right place" look
 * identical from the outside and mean very different things.
 */
const HELD_REASON: Record<NonNullable<RefileResult["held"]>, string> = {
  brand_conflict:
    "Brand collections left as they were: the title and the brand field name different characters. Settle that first.",
  brand_unverified:
    "Brand collections left as they were: nothing in this product's own copy corroborates its brand field.",
  brand_unresolved:
    "Brand collections left as they were: the stored brand isn't a known registry entry.",
};

/** One sentence about what the re-file moved, or nothing when it was a no-op. */
function describeFiling(filing: RefileResult): string {
  const parts: string[] = [];
  if (filing.added.length > 0) parts.push(`Filed under ${filing.added.join(", ")}.`);
  if (filing.removed.length > 0) {
    parts.push(`Removed from ${filing.removed.join(", ")}.`);
  }
  if (filing.unseeded.length > 0) {
    parts.push(
      `${filing.unseeded.join(", ")} ${filing.unseeded.length === 1 ? "is" : "are"} not in the database yet — run a taxonomy sync from the products console.`,
    );
  }
  if (filing.held) parts.push(HELD_REASON[filing.held]);
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

// ─────────────────────────────────────────────────────────────────────────────
// Brand / character reassignment
//
// The classifier is AI-assisted at ingest, but the operator is the final
// authority. Two paths exist and both end at the same write:
//
//   1. Re-detect — merge a fresh vision read of the stored photos with the
//      text signals in the title/folder, and *propose* a verdict.
//   2. Override  — the operator picks a brand + character from the registry.
//
// Every value crossing this boundary is resolved against the brand registry
// before it touches the database, so `products.brand_name` can only ever hold a
// canonical name, and collection membership is reconciled in the same call.
//
// NOTE: This is a "use server" module — every export MUST be an async function.
// The selectable brand list is passed to the client from the page's server
// component (see `listBrandOptions`), not exported from here.
// ─────────────────────────────────────────────────────────────────────────────

/** A proposed classification the operator can accept, edit or ignore. */
export type BrandSuggestion = {
  brandId: string;
  brandName: string;
  characterId: string | null;
  characterName: string | null;
  confidence: BrandConfidence;
  evidence: string[];
  /** Which signal produced the verdict — shown so the operator can judge it. */
  source: "vision" | "text";
};

export type BrandDetectionResult = {
  ok: boolean;
  message: string;
  suggestion: BrandSuggestion | null;
};

export type BrandUpdateResult = {
  ok: boolean;
  message: string;
  brand: string | null;
  character: string | null;
  confidence: BrandConfidence | null;
  evidence: string[];
};

/** Images sent to the classifier — enough angles to recognise a character. */
const DETECT_IMAGE_LIMIT = 8;

/**
 * Re-run brand detection for one product and return a proposal WITHOUT writing
 * it. The vision verdict wins at medium confidence or better; otherwise the
 * deterministic read of the title/source folder is offered instead. Nothing is
 * persisted until the operator commits via {@link updateProductBrand}.
 */
export async function reclassifyBrandFromVision(
  productId: number,
): Promise<BrandDetectionResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", suggestion: null };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true, title: true, sourceFolder: true },
    with: {
      images: {
        columns: { url: true, position: true },
        orderBy: (img, { asc }) => asc(img.position),
        limit: DETECT_IMAGE_LIMIT,
      },
    },
  });
  if (!product) {
    return { ok: false, message: "Product not found.", suggestion: null };
  }

  await ensureBrandRegistry();
  const imageUrls = product.images.map((img) => img.url);
  if (imageUrls.length === 0) {
    return {
      ok: false,
      message: "No photos to classify — add images first.",
      suggestion: null,
    };
  }

  const fromText = classifyBrandContext([product.title, product.sourceFolder]);
  // The classifier never throws (an outage must not break ingest), so its
  // diagnostics are the only way to tell "no brand in these photos" apart from
  // "the model is unreachable". The operator deserves to know which it was.
  const diagnostics: string[] = [];
  const fromVision = await classifyCharacterBrand(imageUrls, (msg) =>
    diagnostics.push(msg),
  );
  const visionFailed = diagnostics.some((msg) => msg.includes("failed"));

  // The photos win when they're read confidently; the title is the fallback,
  // never a tiebreaker that can override a confident look at the product.
  const useVision =
    visionBrandIsAuthoritative(fromVision) || fromText.brandId == null;
  const winner = useVision ? fromVision : fromText;
  const source: BrandSuggestion["source"] = useVision ? "vision" : "text";

  if (!winner.brandId || !winner.brand) {
    return {
      ok: !visionFailed,
      message: visionFailed
        ? `Vision classifier unavailable — ${diagnostics[diagnostics.length - 1]}`
        : "Neither the photos nor the title matched a brand in the registry — pick one manually.",
      suggestion: null,
    };
  }

  return {
    ok: true,
    message:
      source === "vision"
        ? `Photos read as ${winner.brand}${winner.character ? ` · ${winner.character}` : ""} (${winner.confidence} confidence).`
        : `Photos were inconclusive — the title reads as ${winner.brand}${winner.character ? ` · ${winner.character}` : ""}.`,
    suggestion: {
      brandId: winner.brandId,
      brandName: winner.brand,
      characterId: winner.characterId,
      characterName: winner.character,
      confidence: winner.confidence,
      evidence: winner.evidence,
      source,
    },
  };
}

/**
 * Photo detect with no typed name: identify the brand and the character, then
 * draft the same title, description, and collection filing as a named Detect.
 */
export async function proposeListingFromPhotos(
  productId: number,
): Promise<EnrichmentProposalResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", proposal: null };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true, title: true, sourceFolder: true },
    with: {
      images: {
        columns: { url: true, position: true, sourceFilename: true },
        orderBy: (img, { asc }) => asc(img.position),
        limit: DETECT_IMAGE_LIMIT,
      },
    },
  });
  if (!product) {
    return { ok: false, message: "Product not found.", proposal: null };
  }
  if (product.images.length === 0) {
    return {
      ok: false,
      message: "No photos to classify — add images first.",
      proposal: null,
    };
  }

  await ensureBrandRegistry();
  const fromText = classifyBrandContext([
    product.title,
    product.sourceFolder,
    ...product.images.map((image) => image.sourceFilename),
  ]);
  const diagnostics: string[] = [];
  const seen = await classifyVisibleCharacter(
    product.images.map((image) => image.url),
    (msg) => diagnostics.push(msg),
  );
  const visionFailed = diagnostics.some((msg) => msg.includes("failed"));
  const named = seen.character
    ? resolveBrandAssignment(null, seen.character)
    : null;
  const seenBrand = seen.brand ? resolveBrandAssignment(seen.brand, null) : null;

  let brandId: string | null = null;
  let brandName: string | null = null;
  let characterId: string | null = null;
  let characterName: string | null = null;
  let confidence: BrandConfidence = "none";

  if (named?.ok && named.character) {
    brandId = named.brand.id;
    brandName = named.brand.brand;
    characterId = named.character.id;
    characterName = named.character.name;
    confidence = seen.confidence === "none" ? "medium" : seen.confidence;
  } else {
    const brand = seenBrand?.ok
      ? seenBrand.brand
      : fromText.brandId && fromText.brand
        ? { id: fromText.brandId, brand: fromText.brand }
        : null;
    const textNamesCharacter =
      Boolean(fromText.characterId && fromText.character) &&
      (!brand || fromText.brandId === brand.id);
    if (textNamesCharacter) {
      brandId = fromText.brandId;
      brandName = fromText.brand;
      characterId = fromText.characterId;
      characterName = fromText.character;
      confidence = fromText.confidence;
    } else if (brand) {
      brandId = brand.id;
      brandName = brand.brand;
      characterName = characterNameFromPhoto(seen.character, brand.brand);
      confidence = seenBrand?.ok ? seen.confidence : fromText.confidence;
    }
  }

  if (!brandId || !brandName) {
    return {
      ok: !visionFailed,
      message: visionFailed
        ? `Vision classifier unavailable — ${diagnostics[diagnostics.length - 1]}`
        : "Neither the photos nor the title matched a brand in the registry — type a name or pick one.",
      proposal: null,
    };
  }

  const label = characterName ?? brandName;
  const drafted = await proposeListingEnrichment(productId, label, {
    brandId,
    brandName,
    characterId,
    characterName,
  });
  const who = characterName ? `${brandName} · ${characterName}` : brandName;
  const onlyBrand = characterName
    ? ""
    : " No specific character was visible.";
  return {
    ...drafted,
    confidence,
    message: drafted.ok
      ? `Photos read as ${who} (${confidence} confidence).${onlyBrand} ${drafted.message}`
      : drafted.message,
  };
}

/** A photo name worth filing. A colour or a species is not a character. */
function characterNameFromPhoto(
  raw: string | null,
  brand: string,
): string | null {
  if (!raw) return null;
  const generic = new Set([
    "animal",
    "animals",
    "baby",
    "bear",
    "bird",
    "black",
    "blue",
    "bow",
    "boy",
    "bunny",
    "cartoon",
    "case",
    "cat",
    "character",
    "clear",
    "cloud",
    "dog",
    "duck",
    "floral",
    "flower",
    "fox",
    "frog",
    "fruit",
    "girl",
    "gold",
    "gray",
    "green",
    "grey",
    "grip",
    "heart",
    "kitten",
    "lion",
    "mouse",
    "orange",
    "panda",
    "phone",
    "pig",
    "pink",
    "princess",
    "prince",
    "puppy",
    "purple",
    "rabbit",
    "red",
    "ring",
    "star",
    "tiger",
    "unicorn",
    "white",
    "yellow",
  ]);
  let name = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`, "i"), "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.toLowerCase() === brand.toLowerCase()) return null;
  if (!/^[A-Za-z][A-Za-z .'-]{0,48}$/.test(name)) return null;
  const words = name.toLowerCase().split(/\s+/);
  if (words.every((word) => generic.has(word) || word === "the" || word === "and")) {
    return null;
  }
  return presentName(name);
}

/**
 * Commit a brand/character assignment.
 *
 * The operator's choice is authoritative, so it is stamped "high" and the
 * evidence records who made the call. Brand and character collections are
 * reconciled in the same call, and any collection the taxonomy defines but the
 * database hasn't been given yet is reported back rather than silently dropped.
 *
 * Pass `brandId: null` to clear the classification.
 */
export async function updateProductBrand(
  productId: number,
  brandId: string | null,
  characterId: string | null,
): Promise<BrandUpdateResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return {
      ok: false,
      message: "Not authorized.",
      brand: null,
      character: null,
      confidence: null,
      evidence: [],
    };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true },
  });
  if (!product) {
    return {
      ok: false,
      message: "Product not found.",
      brand: null,
      character: null,
      confidence: null,
      evidence: [],
    };
  }

  if (!brandId) {
    await applyBrandAssignment(productId, {
      brandId: null,
      brandName: null,
      characterId: null,
      characterName: null,
      confidence: "none",
      evidence: [],
    });
    await revalidateBrandSurfaces(productId);
    return {
      ok: true,
      message: "Brand cleared.",
      brand: null,
      character: null,
      confidence: "none",
      evidence: [],
    };
  }

  // Read the collections row and resolve against that object. The built-in
  // list is a different variable in the server-action bundle than in the
  // page that rendered the dropdown, so installing it first is not enough.
  const resolved = await resolveSavedBrand(brandId, characterId);
  if (!resolved.ok) {
    return {
      ok: false,
      message: resolved.reason,
      brand: null,
      character: null,
      confidence: null,
      evidence: [],
    };
  }

  const by = session.user?.email ?? "admin";
  const evidence = [
    `${OPERATOR_EVIDENCE_PREFIX} by ${by}`,
    ...(resolved.character ? [resolved.character.name] : []),
  ];

  const sync = await applyBrandAssignment(productId, {
    brandId: resolved.brand.id,
    brandName: resolved.brand.brand,
    characterId: resolved.character?.id ?? null,
    characterName: resolved.character?.name ?? null,
    confidence: "high",
    evidence,
  });

  await revalidateBrandSurfaces(productId);

  const label = `${resolved.brand.brand}${resolved.character ? ` · ${resolved.character.name}` : ""}`;
  const collectionNote =
    sync.unseeded.length > 0
      ? ` Collection${sync.unseeded.length === 1 ? "" : "s"} ${sync.unseeded.join(", ")} not in the database yet — run a taxonomy sync from the products console.`
      : sync.linked.length > 0
        ? ` Filed under ${sync.linked.join(", ")}.`
        : "";

  return {
    ok: true,
    message: `Set to ${label}.${collectionNote}`,
    brand: resolved.brand.brand,
    character: resolved.character?.name ?? null,
    confidence: "high",
    evidence,
  };
}

/** Brand edits move products between collections, so the browse tree changes. */
async function revalidateBrandSurfaces(productId: number) {
  await revalidateProduct(productId);
}

// ─────────────────────────────────────────────────────────────────────────────
// Color facet
// ─────────────────────────────────────────────────────────────────────────────

export type ColorSaveResult = {
  ok: boolean;
  message: string;
  colors: ColorFamilySlug[];
};

export type ColorDetectResult = {
  ok: boolean;
  message: string;
  colors: ColorFamilySlug[];
};

/**
 * Persist the operator's color families and lock them so a later backfill
 * cannot undo a human decision.
 */
export async function saveProductColors(
  productId: number,
  rawColors: string[],
): Promise<ColorSaveResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", colors: [] };
  }

  const colors = parseColorFamilies(rawColors);
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true },
  });
  if (!product) return { ok: false, message: "Product not found.", colors: [] };

  await db
    .update(products)
    .set({
      colors,
      colorsLocked: true,
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId));

  await revalidateProduct(productId);
  return {
    ok: true,
    message:
      colors.length > 0
        ? `Saved ${colors.length} color${colors.length === 1 ? "" : "s"}.`
        : "Cleared colors.",
    colors,
  };
}

/**
 * Re-read the listing (title, folder, hero photo) and propose families.
 * Does not write — the operator confirms through {@link saveProductColors}.
 */
export async function detectProductColors(
  productId: number,
): Promise<ColorDetectResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", colors: [] };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: {
      title: true,
      sourceFolder: true,
    },
    with: {
      images: {
        columns: { url: true, position: true },
        orderBy: (img, { asc }) => asc(img.position),
        limit: 1,
      },
    },
  });
  if (!product) return { ok: false, message: "Product not found.", colors: [] };

  const text = classifyProductColors({
    title: product.title,
    sourceFolder: product.sourceFolder,
  });
  const pixels = product.images[0]?.url
    ? await extractColorsFromImageUrl(product.images[0].url)
    : [];
  const colors = mergeColorClassifications(text, pixels);

  return {
    ok: true,
    message:
      colors.length > 0
        ? `Detected ${colors.map((slug) => COLOR_FAMILIES.find((f) => f.slug === slug)?.label ?? slug).join(", ")}.`
        : "No color signal in the title, folder or hero photo.",
    colors,
  };
}

export type MotifSaveResult = {
  ok: boolean;
  message: string;
  motifs: MotifFamilySlug[];
};

export type MotifDetectResult = {
  ok: boolean;
  message: string;
  motifs: MotifFamilySlug[];
};

export async function saveProductMotifs(
  productId: number,
  rawMotifs: string[],
): Promise<MotifSaveResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", motifs: [] };
  }

  const motifs = parseMotifFamilies(rawMotifs);
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true },
  });
  if (!product) return { ok: false, message: "Product not found.", motifs: [] };

  await db
    .update(products)
    .set({
      motifs,
      motifsLocked: true,
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId));

  await revalidateProduct(productId);
  return {
    ok: true,
    message:
      motifs.length > 0
        ? `Saved ${motifs.length} theme${motifs.length === 1 ? "" : "s"}.`
        : "Cleared themes.",
    motifs,
  };
}

export async function detectProductMotifs(
  productId: number,
): Promise<MotifDetectResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", motifs: [] };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: {
      title: true,
      description: true,
      tags: true,
      sourceFolder: true,
    },
  });
  if (!product) return { ok: false, message: "Product not found.", motifs: [] };

  const motifs = classifyProductMotifs({
    title: product.title,
    description: product.description,
    tags: product.tags,
    sourceFolder: product.sourceFolder,
  });

  return {
    ok: true,
    message:
      motifs.length > 0
        ? `Detected ${motifs.map((slug) => MOTIF_FAMILIES.find((f) => f.slug === slug)?.label ?? slug).join(", ")}.`
        : "No theme signal in the title or folder.",
    motifs,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-image style tags
// ─────────────────────────────────────────────────────────────────────────────

export type StyleDetectResult = {
  ok: boolean;
  message: string;
  /** image id → at most one style. Unreadable photos are omitted. */
  tags: Record<number, string[]>;
};

/**
 * Re-run the same vision classifier ingest uses, against the photos already
 * stored on this listing. Does not write — the operator confirms through Save.
 */
export async function detectProductImageStyles(
  productId: number,
  offeredOverride?: string[],
): Promise<StyleDetectResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", tags: {} };
  }

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true, productType: true },
    with: {
      images: {
        columns: { id: true, url: true, sourceFilename: true },
        orderBy: (img, { asc }) => asc(img.position),
      },
      options: { columns: { name: true, values: true } },
    },
  });
  if (!product) return { ok: false, message: "Product not found.", tags: {} };
  if (!mediaTagAxisFor(product.productType)) {
    return {
      ok: false,
      message: "This product has no style variations to tag.",
      tags: {},
    };
  }
  if (product.images.length === 0) {
    return { ok: false, message: "No photos to classify.", tags: {} };
  }

  const stored = offeredPriceValues(product.productType, product.options);
  const requested = Array.isArray(offeredOverride)
    ? normalizeOfferedPriceValues(product.productType, offeredOverride)
    : [];
  const offered = requested.length > 0 ? requested : stored;
  const classified = await classifyStoredImageStyles(product.images, {
    productType: product.productType,
    offeredStyles: offered,
  });

  const total = classified.tagged + classified.universal;
  const failNote =
    classified.failures.length > 0
      ? ` ${classified.failures.length} photo${
          classified.failures.length === 1 ? "" : "s"
        } could not be read.`
      : "";

  return {
    ok: true,
    tags: classified.tagsById,
    message:
      classified.tagged > 0
        ? `Detected styles on ${classified.tagged} of ${total} photo${
            total === 1 ? "" : "s"
          }. ${classified.universal} left universal.${failNote} Save to keep.`
        : `No style was identifiable — photos stay universal.${failNote}`,
  };
}

export type EnrichmentProposal = {
  /** Name the operator typed, in the form we would store. */
  name: string;
  brandId: string | null;
  brandName: string | null;
  characterId: string | null;
  characterName: string | null;
  /** Set when the name is not in the brand list yet. */
  unmatchedName: string | null;
  title: string | null;
  description: string | null;
  collections: { id: number; name: string }[];
};

export type EnrichmentProposalResult = {
  ok: boolean;
  message: string;
  proposal: EnrichmentProposal | null;
  confidence?: BrandConfidence;
};

/**
 * Propose a title, description, and brand filing from a name the operator typed.
 *
 * The name is the identity. Device fit and MagSafe stay on the product record,
 * and nothing is written until {@link applyListingEnrichment}. A name the
 * registry does not know comes back unmatched so it can be added before the
 * listing copy uses it.
 */
export async function proposeListingEnrichment(
  productId: number,
  hint: string,
  identity?: {
    brandId: string;
    brandName: string;
    characterId: string | null;
    characterName: string | null;
  } | null,
): Promise<EnrichmentProposalResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", proposal: null };
  }
  const name = presentName(hint);
  if (!name) {
    return { ok: false, message: "Enter a character or brand name.", proposal: null };
  }

  await ensureBrandRegistry();
  const found = identity?.brandId
    ? {
        brand: identity.brandName,
        character: identity.characterName,
        brandId: identity.brandId,
        characterId: identity.characterId,
      }
    : classifyBrandContext([name]);
  const state = await loadProductTitleState(productId);
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { description: true },
  });
  if (!state || !product) {
    return { ok: false, message: "Product not found.", proposal: null };
  }

  const known = Boolean(found.brandId && found.brand);
  const ip =
    identity?.characterName?.trim() ||
    identity?.brandName?.trim() ||
    (known ? (found.character ?? found.brand!) : name);
  const facts = { ...state.facts, ip, ipConfirmed: true as const };
  const title = repairListingTitle(state.title, facts).title;
  const validated = validateTitle(title);
  if ("error" in validated) {
    return { ok: false, message: validated.error, proposal: null };
  }

  const other = classifyBrandContext([product.description, state.title]);
  const foreign =
    other.characterId && other.characterId !== found.characterId
      ? characterTerms(other.characterId)
      : other.brandId && other.brandId !== found.brandId
        ? brandTerms(other.brandId)
        : [];
  const description = proposeDescription({
    current: product.description,
    ip,
    noun: listingNoun(state.facts.productTypeId),
    device: deviceCoveragePhrase(state.facts.models),
    magsafe: state.facts.magsafe,
    strip: foreign,
  });

  const options = await getAdminCollectionOptions();
  const wanted = new Set(
    [found.brandId, found.characterId].filter((id): id is string => Boolean(id)),
  );
  const collections = options
    .filter((collection) => wanted.has(collection.slug))
    .map((collection) => ({ id: collection.id, name: collection.pathLabel }));

  return {
    ok: true,
    message: known
      ? `Drafted from “${name}”. Device fit and MagSafe are unchanged. Nothing is saved until you use this.`
      : `${name} is not in the brand list yet. Use this to add the collection and file this product there.`,
    proposal: {
      name,
      brandId: found.brandId,
      brandName: found.brand,
      characterId: found.characterId,
      characterName: found.character,
      unmatchedName:
        identity?.characterName && !identity.characterId
          ? identity.characterName
          : known
            ? null
            : name,
      title: validated.title,
      description,
      collections,
    },
  };
}

export async function applyListingEnrichment(
  productId: number,
  input: {
    title: string;
    description: string;
    brandId: string | null;
    characterId: string | null;
    name: string;
  },
): Promise<{
  ok: boolean;
  message: string;
  title: string | null;
  brandId: string | null;
  characterId: string | null;
  collectionIds: number[];
}> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return {
      ok: false,
      message: "Not authorized.",
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }
  const validated = validateTitle(input.title);
  if ("error" in validated) {
    return {
      ok: false,
      message: validated.error,
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }
  const description = input.description.replace(/\s+/g, " ").trim();
  if (!description) {
    return {
      ok: false,
      message: "Description is empty.",
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }
  const forbidden = findForbiddenScript(description);
  if (forbidden) {
    return {
      ok: false,
      message: `Description contains ${forbidden} characters — storefront copy is English-only.`,
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }

  let brandId = input.brandId;
  let characterId = input.characterId;
  if (brandId && !characterId) {
    const named = presentName(input.name);
    const brandOnly = await resolveSavedBrand(brandId, null);
    const brandLabel = brandOnly.ok ? brandOnly.brand.brand : "";
    if (named && named.toLowerCase() !== brandLabel.toLowerCase()) {
      const made = await createBrandEntry({
        name: named,
        parentBrandId: brandId,
      });
      if (made.ok) {
        characterId = made.slug;
      } else {
        const existing = await resolveSavedBrand(named, null);
        if (existing.ok && existing.character) {
          brandId = existing.brand.id;
          characterId = existing.character.id;
        } else {
          return {
            ok: false,
            message: made.message,
            title: null,
            brandId: null,
            characterId: null,
            collectionIds: [],
          };
        }
      }
    }
  }
  if (!brandId) {
    const created = await createBrandEntry({
      name: presentName(input.name),
      aliases: [],
      parentBrandId: null,
    });
    if (!created.ok) {
      await ensureBrandRegistry();
      const existing = classifyBrandContext([input.name]);
      if (!existing.brandId) {
        return {
          ok: false,
          message: created.message,
          title: null,
          brandId: null,
          characterId: null,
          collectionIds: [],
        };
      }
      brandId = existing.brandId;
      characterId = existing.characterId;
    } else {
      brandId = created.slug;
      characterId = null;
    }
  }

  const resolved = await resolveSavedBrand(brandId, characterId);
  if (!resolved.ok) {
    return {
      ok: false,
      message: resolved.reason,
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }

  await applyBrandAssignment(productId, {
    brandId: resolved.brand.id,
    brandName: resolved.brand.brand,
    characterId: resolved.character?.id ?? null,
    characterName: resolved.character?.name ?? null,
    confidence: "high",
    evidence: [
      `${OPERATOR_EVIDENCE_PREFIX} by ${session.user?.email ?? "admin"}`,
      input.title,
    ],
  });
  await db
    .update(products)
    .set({
      title: validated.title,
      description,
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId));

  const filing = await refileProduct(productId);
  await revalidateBrandSurfaces(productId);

  const membership = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { id: true },
    with: { collections: { columns: { collectionId: true } } },
  });

  return {
    ok: true,
    message: `Listing updated.${describeFiling(filing)}`,
    title: validated.title,
    brandId: resolved.brand.id,
    characterId: resolved.character?.id ?? null,
    collectionIds: membership?.collections.map((row) => row.collectionId) ?? [],
  };
}

/**
 * Rewrite the title and description for the identity the operator just chose,
 * and file the product in that brand or character collection.
 *
 * A typed name the registry does not know yet is added, the same way Detect
 * does. Clearing the brand files the product in Originals and takes that
 * name back out of the title and description.
 */
export async function regenerateListingIdentity(
  productId: number,
  input: {
    brandId: string | null;
    brandName: string | null;
    characterId: string | null;
    characterName: string | null;
    unmatchedName?: string | null;
  },
): Promise<{
  ok: boolean;
  message: string;
  title: string | null;
  brandId: string | null;
  characterId: string | null;
  collectionIds: number[];
}> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return {
      ok: false,
      message: "Not authorized.",
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }

  const label = presentName(
    input.characterName || input.brandName || input.unmatchedName || "",
  );
  if (!label) {
    const state = await loadProductTitleState(productId);
    const previous = await db.query.products.findFirst({
      where: eq(products.id, productId),
      columns: {
        title: true,
        description: true,
        tags: true,
        brandName: true,
        characterName: true,
      },
    });
    if (!state || !previous) {
      return {
        ok: false,
        message: "Product not found.",
        title: null,
        brandId: null,
        characterId: null,
        collectionIds: [],
      };
    }
    const stored = classifyBrandContext([
      previous.brandName,
      previous.characterName,
    ]);
    const strip = mentionedIdentityTerms(
      [previous.title, previous.description, ...(previous.tags ?? [])].join(" "),
    );
    strip.push(
      ...(stored.characterId ? characterTerms(stored.characterId) : []),
      ...(stored.brandId ? brandTerms(stored.brandId) : []),
    );
    const uniqueStrip = [...new Set(strip)];
    const bareTitle = stripIdentityTerms(previous.title, uniqueStrip);
    const repaired = repairListingTitle(bareTitle, {
      ...state.facts,
      ip: null,
      ipConfirmed: true,
    });
    const cleared = await updateProductBrand(productId, null, null);
    if (!cleared.ok) {
      return {
        ok: false,
        message: cleared.message,
        title: null,
        brandId: null,
        characterId: null,
        collectionIds: [],
      };
    }
    const saved = await updateProductTitle(productId, repaired.title);
    if (!saved.ok || !saved.title) {
      return {
        ok: false,
        message: saved.message,
        title: null,
        brandId: null,
        characterId: null,
        collectionIds: [],
      };
    }
    const title = saved.title;
    const strippedDescription = tidyCopy(
      stripIdentityTerms(previous.description ?? "", uniqueStrip),
    );
    const noun = listingNoun(state.facts.productTypeId);
    const fit = deviceCoveragePhrase(state.facts.models);
    const description =
      strippedDescription ||
      tidyCopy(
        `${noun}.${fit ? ` Fits ${fit}.` : ""}${state.facts.magsafe ? " MagSafe compatible." : ""}`,
      );
    const tags = (previous.tags ?? []).filter(
      (tag) => stripIdentityTerms(tag, uniqueStrip).trim().length > 0,
    );
    await db
      .update(products)
      .set({
        description,
        tags,
        updatedAt: new Date(),
      })
      .where(eq(products.id, productId));
    const membership = await db.query.products.findFirst({
      where: eq(products.id, productId),
      columns: { id: true },
      with: { collections: { columns: { collectionId: true } } },
    });
    return {
      ok: true,
      message: `Listing updated for Originals. “${title}”.`,
      title,
      brandId: null,
      characterId: null,
      collectionIds:
        membership?.collections.map((row) => row.collectionId) ?? [],
    };
  }

  const drafted = await proposeListingEnrichment(
    productId,
    label,
    input.brandId
      ? {
          brandId: input.brandId,
          brandName: input.brandName || label,
          characterId: input.characterId,
          characterName: input.characterName,
        }
      : null,
  );
  if (!drafted.ok || !drafted.proposal?.title || !drafted.proposal.description) {
    return {
      ok: false,
      message: drafted.message,
      title: null,
      brandId: null,
      characterId: null,
      collectionIds: [],
    };
  }
  return applyListingEnrichment(productId, {
    title: drafted.proposal.title,
    description: drafted.proposal.description,
    brandId: drafted.proposal.brandId,
    characterId: drafted.proposal.characterId,
    name: drafted.proposal.name,
  });
}

/** Brand and character names written in a title, longest match first, repeatedly. */
function mentionedIdentityTerms(text: string): string[] {
  const terms: string[] = [];
  let rest = text;
  for (let pass = 0; pass < 8; pass += 1) {
    const hit = classifyBrandContext([rest]);
    const next = [
      ...(hit.characterId ? characterTerms(hit.characterId) : []),
      ...(hit.brandId ? brandTerms(hit.brandId) : []),
    ].filter((term) => term.trim().length >= 3);
    if (next.length === 0) break;
    terms.push(...next);
    const stripped = stripIdentityTerms(rest, next);
    if (stripped === rest) break;
    rest = stripped;
  }
  return terms;
}

function presentName(raw: string): string {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed || trimmed !== trimmed.toLowerCase()) return trimmed;
  return trimmed.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function proposeDescription(input: {
  current: string | null;
  ip: string;
  noun: string;
  device: string | null;
  magsafe: boolean;
  strip: string[];
}): string {
  const cleaned = tidyCopy(
    input.strip.length > 0
      ? stripIdentityTerms(input.current ?? "", input.strip)
      : (input.current ?? ""),
  );
  const namesIt = new RegExp(`\\b${input.ip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(
    cleaned,
  );
  if (cleaned && namesIt) return cleaned;
  const lead = `${input.ip} ${input.noun}.`;
  const fit = input.device ? ` Fits ${input.device}.` : "";
  const magnet = input.magsafe ? " MagSafe compatible." : "";
  if (!cleaned) return tidyCopy(`${lead}${fit}${magnet}`);
  return tidyCopy(`${lead} ${cleaned}`);
}

function tidyCopy(text: string): string {
  return text.replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
}
