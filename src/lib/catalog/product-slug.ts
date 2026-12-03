/**
 * Live product handles and the permanent redirects that follow a move.
 *
 * Lookup is exact on `products.slug`. A miss checks `product_slug_redirects`
 * and, when the product is still for sale, sends the visitor to the current
 * handle in one hop. The destination is always the row's slug, never another
 * redirect, so renaming twice cannot chain.
 *
 * Google treats 301 and 308 as the same canonical signal. The page uses
 * `permanentRedirect` (308) so the method is preserved and the new URL becomes
 * the one search results show. Query strings stay on the redirect: review
 * invites and campaign parameters are part of the request, not the handle.
 */
import { and, eq, like, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  blogPosts,
  orderItems,
  productSlugRedirects,
  products,
  socialCreatives,
} from "@/lib/db/schema";
import { revalidateStorefrontProduct } from "@/lib/cache";
import { ensureBrandRegistry } from "@/lib/catalog/brand-registry";
import {
  allocateProductHandle,
  judgeProductHandle,
  productHandleBase,
  replaceProductPath,
  type ProductHandleReason,
} from "@/lib/catalog/product-handle";
import { getProductBySlug, type StorefrontProduct } from "@/lib/products";

export type PublicProductSlug =
  | { kind: "canonical"; slug: string }
  | { kind: "redirect"; slug: string }
  | { kind: "missing" };

export type HandleAlignment =
  | { renamed: false }
  | {
      renamed: true;
      from: string;
      to: string;
      reason: ProductHandleReason;
    };

/**
 * What `/products/{slug}` should do. A cached product whose stored slug no
 * longer matches the request is treated as a redirect, so a stale Data Cache
 * entry cannot keep the old address canonical.
 */
export async function resolvePublicProductSlug(
  slug: string,
): Promise<PublicProductSlug> {
  const live = await getProductBySlug(slug);
  if (live) {
    return live.slug === slug
      ? { kind: "canonical", slug: live.slug }
      : { kind: "redirect", slug: live.slug };
  }
  const target = await redirectTarget(slug);
  if (!target) return { kind: "missing" };
  return { kind: "redirect", slug: target };
}

/** The product a public handle names, following one redirect when needed. */
export async function getPublicProductByHandle(
  slug: string,
): Promise<StorefrontProduct | null> {
  const resolved = await resolvePublicProductSlug(slug);
  if (resolved.kind === "missing") return null;
  if (resolved.kind === "canonical") return getProductBySlug(slug);
  return getProductBySlug(resolved.slug);
}

/**
 * Move the public URL when the current handle no longer names this listing.
 * A matching handle is left alone, including titles that only gained a device
 * generation or a MagSafe suffix.
 */
export async function alignProductHandle(
  productId: number,
): Promise<HandleAlignment> {
  await ensureBrandRegistry();
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: {
      id: true,
      slug: true,
      title: true,
      brandName: true,
      characterName: true,
      brandEvidence: true,
    },
  });
  if (!product) return { renamed: false };

  const decision = judgeProductHandle({
    slug: product.slug,
    title: product.title,
    brandName: product.brandName,
    characterName: product.characterName,
    brandEvidence: product.brandEvidence,
  });
  if (decision.action === "keep") return { renamed: false };

  const next = allocateProductHandle(
    productHandleBase(product.title),
    await takenProductHandles(product.id),
  );
  if (next === product.slug) return { renamed: false };

  await moveProductHandle(product.id, product.slug, next);
  return {
    renamed: true,
    from: product.slug,
    to: next,
    reason: decision.reason,
  };
}

/**
 * Handles a new product must not take: every other listing, plus redirects
 * that still belong to someone else. This product's own retired handles are
 * free so a corrected title can reclaim the address it used to have.
 */
export async function takenProductHandles(
  exceptProductId?: number,
): Promise<Set<string>> {
  const [live, retired] = await Promise.all([
    db.select({ id: products.id, slug: products.slug }).from(products),
    db
      .select({
        productId: productSlugRedirects.productId,
        slug: productSlugRedirects.slug,
      })
      .from(productSlugRedirects),
  ]);
  const taken = new Set<string>();
  for (const row of live) {
    if (row.id !== exceptProductId) taken.add(row.slug);
  }
  for (const row of retired) {
    if (row.productId !== exceptProductId) taken.add(row.slug);
  }
  return taken;
}

async function redirectTarget(slug: string): Promise<string | null> {
  const rows = await db
    .select({
      current: products.slug,
      status: products.status,
    })
    .from(productSlugRedirects)
    .innerJoin(products, eq(products.id, productSlugRedirects.productId))
    .where(eq(productSlugRedirects.slug, slug))
    .limit(1);
  const hit = rows[0];
  if (!hit || hit.status !== "active" || hit.current === slug) return null;
  return hit.current;
}

async function moveProductHandle(
  productId: number,
  from: string,
  to: string,
): Promise<void> {
  // Reclaiming a handle this product already retired. It cannot be both a
  // redirect and the live slug.
  await db
    .delete(productSlugRedirects)
    .where(
      and(
        eq(productSlugRedirects.slug, to),
        eq(productSlugRedirects.productId, productId),
      ),
    );

  const occupied = await db.query.productSlugRedirects.findFirst({
    where: eq(productSlugRedirects.slug, from),
    columns: { productId: true },
  });
  if (occupied && occupied.productId !== productId) {
    throw new Error(
      `“${from}” already redirects to product ${occupied.productId}.`,
    );
  }
  if (!occupied) {
    await db.insert(productSlugRedirects).values({ slug: from, productId });
  }

  try {
    await db
      .update(products)
      .set({ slug: to, updatedAt: new Date() })
      .where(eq(products.id, productId));
  } catch (error) {
    await db
      .delete(productSlugRedirects)
      .where(
        and(
          eq(productSlugRedirects.slug, from),
          eq(productSlugRedirects.productId, productId),
        ),
      );
    throw error;
  }

  await db
    .update(orderItems)
    .set({ productSlug: to })
    .where(eq(orderItems.productId, productId));
  await db
    .update(socialCreatives)
    .set({ productSlug: to, updatedAt: new Date() })
    .where(eq(socialCreatives.productId, productId));
  await rewriteStoredPaths(productId, to);

  revalidateStorefrontProduct(from);
  revalidateStorefrontProduct(to);
}

/**
 * Point stored copies of this product's addresses at the live handle.
 * Published pins and old emails still carry the previous URL; the redirect
 * row is what answers those. Anything we still render ourselves should not
 * make the visitor take the hop.
 */
async function rewriteStoredPaths(productId: number, to: string): Promise<void> {
  const aliases = await db
    .select({ slug: productSlugRedirects.slug })
    .from(productSlugRedirects)
    .where(eq(productSlugRedirects.productId, productId));
  if (aliases.length === 0) return;

  const needles = aliases.map((row) => `%/products/${row.slug}%`);
  const posts = await db
    .select({
      id: blogPosts.id,
      body: blogPosts.body,
      excerpt: blogPosts.excerpt,
      description: blogPosts.description,
      faq: blogPosts.faq,
      images: blogPosts.images,
    })
    .from(blogPosts)
    .where(
      or(
        ...needles.flatMap((needle) => [
          like(blogPosts.body, needle),
          like(blogPosts.excerpt, needle),
          like(blogPosts.description, needle),
          sql`${blogPosts.images}::text ilike ${needle}`,
          sql`${blogPosts.faq}::text ilike ${needle}`,
        ]),
      ),
    );

  for (const post of posts) {
    const next = {
      body: applyAliases(post.body, aliases, to),
      excerpt: applyAliases(post.excerpt, aliases, to),
      description: applyAliases(post.description, aliases, to),
      faq: post.faq
        ? post.faq.map((item) => ({
            question: applyAliases(item.question, aliases, to),
            answer: applyAliases(item.answer, aliases, to),
          }))
        : post.faq,
      images: post.images
        ? post.images.map((image) => ({
            ...image,
            href: image.href
              ? applyAliases(image.href, aliases, to)
              : image.href,
            caption: image.caption
              ? applyAliases(image.caption, aliases, to)
              : image.caption,
          }))
        : post.images,
    };
    if (
      next.body === post.body &&
      next.excerpt === post.excerpt &&
      next.description === post.description &&
      JSON.stringify(next.faq ?? null) === JSON.stringify(post.faq ?? null) &&
      JSON.stringify(next.images ?? null) === JSON.stringify(post.images ?? null)
    ) {
      continue;
    }
    await db
      .update(blogPosts)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(blogPosts.id, post.id));
  }

  const creatives = await db
    .select({
      id: socialCreatives.id,
      caption: socialCreatives.caption,
      title: socialCreatives.title,
    })
    .from(socialCreatives)
    .where(
      or(
        ...needles.flatMap((needle) => [
          like(socialCreatives.caption, needle),
          like(socialCreatives.title, needle),
        ]),
      ),
    );
  for (const creative of creatives) {
    const caption = creative.caption
      ? applyAliases(creative.caption, aliases, to)
      : creative.caption;
    const title = creative.title
      ? applyAliases(creative.title, aliases, to)
      : creative.title;
    if (caption === creative.caption && title === creative.title) continue;
    await db
      .update(socialCreatives)
      .set({ caption, title, updatedAt: new Date() })
      .where(eq(socialCreatives.id, creative.id));
  }
}

function applyAliases(
  text: string,
  aliases: readonly { slug: string }[],
  to: string,
): string {
  // Longest first so a retired handle that prefixes another is not clipped.
  const ordered = [...aliases].sort((a, b) => b.slug.length - a.slug.length);
  let next = text;
  for (const alias of ordered) next = replaceProductPath(next, alias.slug, to);
  return next;
}
