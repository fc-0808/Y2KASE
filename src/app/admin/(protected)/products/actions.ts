"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  revalidateStorefrontCatalog,
  revalidateStorefrontListings,
  revalidateStorefrontProduct,
} from "@/lib/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  products,
  productImages,
  productOptions,
  productCollections,
  collections,
  thumbnailProposals,
} from "@/lib/db/schema";
import { MAGSAFE_TAG, applyMagSafeCopy, removeMagSafeCopy } from "@/lib/catalog/magsafe";
import { MAGNETIC_RING_TAG } from "@/lib/catalog/magnetic-ring";
import { productTypeOffersMagSafe } from "@/lib/catalog/devices";
import { applyCollectionTaxonomy } from "@/lib/catalog/taxonomy-sync";
import { refileProduct } from "@/lib/catalog/collection-filing";
import {
  allowBrandCollection,
  releaseBrandCollection,
} from "@/lib/catalog/brand-assignment";
import { BRAND_COLLECTION_KINDS } from "@/lib/catalog/collections-config";
import { auditCatalogClassification } from "@/lib/catalog/classification-health-service";
import {
  classifyBrandContext,
  listBrandOptions,
  resolveBrandAssignment,
  type BrandOption,
} from "@/lib/catalog/brands";
import { ensureBrandRegistry } from "@/lib/catalog/brand-registry";
import {
  createBrandEntry,
  deleteBrandEntry,
  parseAliases,
  productsClassifiedAs,
  updateBrandEntry,
  type BrandDeleteResult,
  type BrandWriteResult,
} from "@/lib/catalog/brand-admin";
import { repairListingTitle } from "@/lib/catalog/listing-title";
import {
  loadProductTitleState,
  rewriteTitleKeepingBrand,
  scrubExcludedIdentity,
} from "@/lib/catalog/listing-title-service";
import {
  saveProductColors,
  saveProductMotifs,
  updateProductBrand,
  updateProductTitle,
} from "./[id]/actions";
import { getAdminCollectionOptions } from "@/lib/collections";
import { requireAdmin } from "@/lib/auth";
import { getProductSlugById } from "@/lib/products";
import {
  MODEL_OPTION_NAME,
  STYLE_OPTION_NAME,
  STYLES,
  IPHONE_MODELS,
  orderStyles,
  orderModels,
  stylesForAddons,
  normalizeImageStyleTags,
  imageStyleTagsAreCanonical,
  stylePricesForSave,
  usesIphoneStyleTable,
} from "@/lib/pricing";
import { saveProductVariations } from "@/lib/admin/product-variations";
import {
  approveProposal,
  setProposalDecision,
  approveProposals,
  decideProposals,
  stepThumbnailProposal,
  getThumbnailReviewCard,
} from "@/lib/admin/thumbnails";
import {
  generateProposalForProduct,
  generateProposalsForPending,
  type GeneratedThumbnail,
  regenerateProposalWithAiCleanup,
  regenerateProposalsWithAiCleanup,
  recropProposal,
  removeBackgroundProposal,
  type CropRect,
} from "@/lib/admin/thumbnails-generate";
import {
  parseThumbnailProductType,
  parseThumbnailScope,
  DEFAULT_THUMBNAIL_SCOPE,
  type ThumbnailScope,
} from "@/lib/admin/thumbnail-scope";
import {
  makeR2Client,
  deleteObjectsFromR2,
  r2KeyFromUrl,
} from "@/lib/catalog/r2";
import { productTypeLabel } from "@/lib/catalog/product-types";
import {
  offeredCompatibilityValues,
  offeredPriceValues,
} from "@/lib/catalog/offered-options";
import {
  hydrateCustomStyles,
  mergeOfferedStyleValues,
  minOfferedPrice,
  normalizeCustomStyles,
  type CustomStyle,
} from "@/lib/catalog/custom-styles";
import { isInternalMediaDirectory } from "@/lib/catalog/discover";

const VALID_STYLES = new Set<string>(STYLES);
const VALID_MODELS = new Set<string>(IPHONE_MODELS);

/** Re-prime listing caches. One product id refreshes that PDP only. */
async function revalidateCatalog(productId?: number) {
  if (productId != null) {
    revalidatePath(`/admin/products/${productId}`);
    const slug = await getProductSlugById(productId);
    if (slug) revalidateStorefrontProduct(slug);
    else {
      revalidateStorefrontListings();
      revalidateStorefrontCatalog();
    }
  } else {
    revalidateStorefrontListings();
    revalidateStorefrontCatalog();
  }
  revalidatePath("/admin/products");
}

/** The review board and this product's editor both render the proposal. */
function revalidateThumbnailSurfaces(productId: number) {
  revalidatePath("/admin/products/thumbnails");
  revalidatePath(`/admin/products/${productId}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Collection membership (browse taxonomy)
//
// Assign or unassign many products to a collection in one batch. Membership is
// idempotent — adding an existing pairing is a no-op. Any product type can
// belong to any collection (collections are marketing groupings, orthogonal to
// the functional productType).
// ─────────────────────────────────────────────────────────────────────────────

export type CollectionAssignResult = {
  ok: boolean;
  message: string;
  changed: number;
};

export async function assignProductsToCollection(
  productIds: number[],
  collectionId: number,
): Promise<CollectionAssignResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0 || !Number.isFinite(collectionId)) {
    return { ok: false, message: "Nothing to assign.", changed: 0 };
  }

  const collection = await db.query.collections.findFirst({
    where: eq(collections.id, collectionId),
    columns: { id: true, slug: true, kind: true },
  });
  if (!collection) {
    return { ok: false, message: "Collection not found.", changed: 0 };
  }

  await db
    .insert(productCollections)
    .values(ids.map((productId) => ({ productId, collectionId })))
    .onConflictDoNothing();

  if (BRAND_COLLECTION_KINDS.has(collection.kind)) {
    for (const productId of ids) {
      await allowBrandCollection(productId, collection);
    }
  }

  await revalidateCatalog();
  return {
    ok: true,
    message: `Added ${ids.length} product${ids.length === 1 ? "" : "s"} to collection.`,
    changed: ids.length,
  };
}

/**
 * Push the config taxonomy into the `collections` table.
 *
 * The browse tree is config-as-code, but every picker and filter reads the
 * table — so a brand added in source control is invisible until it is synced.
 * That gap is what hid "Rilakkuma" from the collection dropdown while it sat in
 * `collections-config.ts`. Exposing the sync as a button means the operator who
 * notices the gap can close it, instead of filing it with whoever has a shell.
 *
 * Idempotent, and never touches product membership.
 */
export async function syncCollectionTaxonomy(): Promise<CollectionAssignResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  try {
    const { inserted, updated, total } = await applyCollectionTaxonomy();
    await revalidateCatalog();
    return {
      ok: true,
      message:
        inserted > 0
          ? `Synced ${total} collections — ${inserted} added.`
          : `Synced ${total} collections — ${updated} refreshed.`,
      changed: inserted,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Taxonomy sync failed.",
      changed: 0,
    };
  }
}

export async function removeProductsFromCollection(
  productIds: number[],
  collectionId: number,
): Promise<CollectionAssignResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0 || !Number.isFinite(collectionId)) {
    return { ok: false, message: "Nothing to remove.", changed: 0 };
  }

  const collection = await db.query.collections.findFirst({
    where: eq(collections.id, collectionId),
    columns: { id: true, slug: true, kind: true },
  });
  if (!collection) {
    return { ok: false, message: "Collection not found.", changed: 0 };
  }

  await db
    .delete(productCollections)
    .where(
      and(
        eq(productCollections.collectionId, collectionId),
        inArray(productCollections.productId, ids),
      ),
    );

  if (BRAND_COLLECTION_KINDS.has(collection.kind)) {
    for (const productId of ids) {
      await releaseBrandCollection(productId, collection);
    }
  }

  await revalidateCatalog();
  return {
    ok: true,
    message: `Removed ${ids.length} product${ids.length === 1 ? "" : "s"} from collection.`,
    changed: ids.length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Single-product lifecycle actions
//
// These are reachable as direct POST requests, so each independently verifies
// the caller is an admin (defense-in-depth — we never rely on the layout guard
// or proxy alone; see src/lib/auth.ts).
// ─────────────────────────────────────────────────────────────────────────────

export async function publishProduct(id: number) {
  if (!(await requireAdmin(await headers()))) return;
  await db
    .update(products)
    .set({ status: "active", updatedAt: new Date() })
    .where(eq(products.id, id));
  await revalidateCatalog(id);
}

export async function unpublishProduct(id: number) {
  if (!(await requireAdmin(await headers()))) return;
  await db
    .update(products)
    .set({ status: "draft", updatedAt: new Date() })
    .where(eq(products.id, id));
  await revalidateCatalog(id);
}

export async function setFeatured(id: number, featured: boolean) {
  if (!(await requireAdmin(await headers()))) return;
  // Maintain the curated bestsellers order: featuring appends to the end of the
  // rail; un-featuring clears its position. The homepage reads this order.
  let featuredPosition: number | null = null;
  if (featured) {
    const [row] = await db
      .select({
        max: sql<number>`coalesce(max(${products.featuredPosition}), -1)`,
      })
      .from(products)
      .where(eq(products.featured, true));
    featuredPosition = (row?.max ?? -1) + 1;
  }
  await db
    .update(products)
    .set({ featured, featuredPosition, updatedAt: new Date() })
    .where(eq(products.id, id));
  await revalidateCatalog(id);
}

export async function deleteProduct(id: number) {
  if (!(await requireAdmin(await headers()))) return;
  await deleteProductsAndMedia([id]);
  await revalidateCatalog();
}

/**
 * Confirm a queued MagSafe candidate: fold MagSafe into its copy + tags, link
 * the MagSafe collection, and clear the review flag. Idempotent.
 */
export async function confirmMagsafe(id: number) {
  if (!(await requireAdmin(await headers()))) return;
  const product = await db.query.products.findFirst({
    where: eq(products.id, id),
    columns: { id: true, title: true, description: true, tags: true },
  });
  if (!product) return;

  const applied = applyMagSafeCopy({
    title: product.title,
    description: product.description,
    tags: product.tags,
  });
  await db
    .update(products)
    .set({
      title: applied.title,
      description: applied.description,
      tags: applied.tags,
      needsMagsafeReview: false,
      updatedAt: new Date(),
    })
    .where(eq(products.id, id));

  const magCol = await db.query.collections.findFirst({
    where: eq(collections.slug, "magsafe"),
    columns: { id: true },
  });
  if (magCol) {
    await db
      .insert(productCollections)
      .values({ productId: id, collectionId: magCol.id })
      .onConflictDoNothing();
  }
  await revalidateCatalog(id);
}

/**
 * Authoritative manual override: mark (or unmark) many products as MagSafe in
 * one action. Vision can't see MagSafe that isn't visible in the photos (e.g.
 * a clear case whose ring isn't shown), so the operator — who knows the product
 * spec — gets the final say. Marking folds MagSafe into title/description/tags +
 * the MagSafe collection; unmarking fully reverts it. Always clears the review
 * flag (a human just decided).
 */
export async function bulkSetMagsafe(
  productIds: number[],
  magsafe: boolean,
): Promise<{ ok: boolean; message: string; changed: number }> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) {
    return { ok: false, message: "No products selected.", changed: 0 };
  }

  const rows = await db.query.products.findMany({
    where: inArray(products.id, ids),
    columns: { id: true, title: true, description: true, tags: true },
  });

  for (const p of rows) {
    const next = magsafe
      ? applyMagSafeCopy({
          title: p.title,
          description: p.description,
          tags: p.tags,
        })
      : removeMagSafeCopy({
          title: p.title,
          description: p.description,
          tags: p.tags,
        });
    await db
      .update(products)
      .set({
        title: next.title,
        description: next.description,
        tags: next.tags,
        needsMagsafeReview: false,
        updatedAt: new Date(),
      })
      .where(eq(products.id, p.id));
  }

  const magCol = await db.query.collections.findFirst({
    where: eq(collections.slug, "magsafe"),
    columns: { id: true },
  });
  if (magCol) {
    if (magsafe) {
      await db
        .insert(productCollections)
        .values(
          ids.map((productId) => ({ productId, collectionId: magCol.id })),
        )
        .onConflictDoNothing();
    } else {
      await db
        .delete(productCollections)
        .where(
          and(
            eq(productCollections.collectionId, magCol.id),
            inArray(productCollections.productId, ids),
          ),
        );
    }
  }

  await revalidateCatalog();
  return {
    ok: true,
    message: `${magsafe ? "Marked" : "Unmarked"} ${rows.length} product${rows.length === 1 ? "" : "s"} ${magsafe ? "as" : "from"} MagSafe.`,
    changed: rows.length,
  };
}

/**
 * Operator choice for the magnetic ring holder shop.
 *
 * Vision is not consulted. Marking files the product in Magnetic Ring Holder and
 * also as MagSafe, because a ring holder sits on the magnet. Unmarking
 * removes only the ring holder; MagSafe stays.
 */
export async function setMagneticRingHolders(
  productIds: number[],
  enabled: boolean,
): Promise<{ ok: boolean; message: string; changed: number }> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) {
    return { ok: false, message: "No products selected.", changed: 0 };
  }

  const rows = await db.query.products.findMany({
    where: inArray(products.id, ids),
    columns: {
      id: true,
      title: true,
      description: true,
      tags: true,
      productType: true,
    },
  });
  const eligible = rows.filter((row) => productTypeOffersMagSafe(row.productType));
  const skipped = rows.length - eligible.length;
  if (eligible.length === 0) {
    return {
      ok: false,
      message: "Magnetic ring holders are phone cases only.",
      changed: 0,
    };
  }

  const [ringCol, magCol] = await Promise.all([
    db.query.collections.findFirst({
      where: eq(collections.slug, "magnetic-ring"),
      columns: { id: true },
    }),
    db.query.collections.findFirst({
      where: eq(collections.slug, "magsafe"),
      columns: { id: true },
    }),
  ]);
  if (!ringCol) {
    return {
      ok: false,
      message: "Magnetic Ring Holder collection is not set up.",
      changed: 0,
    };
  }

  for (const product of eligible) {
    if (enabled) {
      const withRing = product.tags.includes(MAGNETIC_RING_TAG)
        ? product.tags
        : [...product.tags, MAGNETIC_RING_TAG];
      const next = applyMagSafeCopy({
        title: product.title,
        description: product.description,
        tags: withRing,
      });
      await db
        .update(products)
        .set({
          title: next.title,
          description: next.description,
          tags: next.tags.includes(MAGNETIC_RING_TAG)
            ? next.tags
            : [...next.tags, MAGNETIC_RING_TAG],
          needsMagsafeReview: false,
          updatedAt: new Date(),
        })
        .where(eq(products.id, product.id));
    } else {
      await db
        .update(products)
        .set({
          tags: product.tags.filter((tag) => tag !== MAGNETIC_RING_TAG),
          updatedAt: new Date(),
        })
        .where(eq(products.id, product.id));
    }
  }

  const eligibleIds = eligible.map((row) => row.id);
  if (enabled) {
    await db
      .insert(productCollections)
      .values(
        eligibleIds.map((productId) => ({
          productId,
          collectionId: ringCol.id,
        })),
      )
      .onConflictDoNothing();
    if (magCol) {
      await db
        .insert(productCollections)
        .values(
          eligibleIds.map((productId) => ({
            productId,
            collectionId: magCol.id,
          })),
        )
        .onConflictDoNothing();
    }
  } else {
    await db
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.collectionId, ringCol.id),
          inArray(productCollections.productId, eligibleIds),
        ),
      );
  }

  await revalidateCatalog();
  const verb = enabled ? "Marked" : "Unmarked";
  const skipNote =
    skipped > 0
      ? ` Skipped ${skipped} that ${skipped === 1 ? "is" : "are"} not a phone case.`
      : "";
  return {
    ok: true,
    message: `${verb} ${eligible.length} product${eligible.length === 1 ? "" : "s"} ${enabled ? "as having" : "from"} a magnetic ring holder.${skipNote}`,
    changed: eligible.length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Classification CRUD, from the list
//
// Correcting one product's identity used to mean opening it, changing the
// brand, going back, and losing your place — for a catalogue where a third of
// the rows were misclassified. These actions do the same writes as the product
// page, addressed by row, so the work can be done in the list where the
// mistakes are visible.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// The brand vocabulary itself
//
// Until now the set of brands the catalogue could recognise was a hard-coded
// array: meeting a new IP — a Sumikko Gurashi case — meant editing source,
// opening a PR and deploying before the product could even be classified. These
// actions move that to runtime. Each one writes a browse node, so a brand
// created here is classifiable, filable and browsable in the same breath.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Expire the cached vocabulary and every surface that renders it.
 *
 * `revalidateCatalog` already drops the `collections` cache tag, which is the
 * one the vocabulary snapshot is stored under — so a brand added here is
 * visible to the next classification without waiting for a timer.
 */
async function revalidateVocabulary(): Promise<void> {
  await revalidateCatalog();
  revalidatePath("/admin/collections");
}

export async function createBrand(input: {
  name: string;
  aliases: string;
  parentBrandId?: string | null;
  icon?: string | null;
}): Promise<BrandWriteResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  // The registry has to be current before the duplicate check runs, or a brand
  // added a minute ago would look free and two rows would answer to one name.
  await ensureBrandRegistry();

  const res = await createBrandEntry({
    name: input.name,
    aliases: parseAliases(input.aliases),
    parentBrandId: input.parentBrandId ?? null,
    icon: input.icon ?? null,
  });
  if (res.ok) await revalidateVocabulary();
  return res;
}

export async function updateBrand(input: {
  slug: string;
  name: string;
  aliases: string;
  icon?: string | null;
}): Promise<BrandWriteResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const res = await updateBrandEntry({
    slug: input.slug,
    name: input.name,
    aliases: parseAliases(input.aliases),
    icon: input.icon ?? null,
  });
  if (res.ok) await revalidateVocabulary();
  return res;
}

export async function deleteBrand(
  slug: string,
  unfile = false,
): Promise<BrandDeleteResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const res = await deleteBrandEntry(slug, unfile);
  if (res.ok) await revalidateVocabulary();
  return res;
}

/** The vocabulary as the manager UI renders it, with usage counts. */
export async function listBrandVocabulary(): Promise<{
  brands: BrandOption[];
  counts: Record<string, number>;
}> {
  if (!(await requireAdmin(await headers()))) {
    return { brands: [], counts: {} };
  }
  await ensureBrandRegistry();
  const brands = listBrandOptions();
  const slugs = brands.flatMap((brand) => [
    brand.id,
    ...brand.characters.map((character) => character.id),
  ]);
  return {
    brands,
    counts: Object.fromEntries(await productsClassifiedAs(slugs)),
  };
}

export type RowClassificationResult = {
  ok: boolean;
  message: string;
  /** The regenerated title, when the reclassification produced one. */
  title?: string | null;
};

/**
 * Set (or clear) one product's brand and character from the list row, and bring
 * its title along.
 *
 * Delegates to the same server action the product page uses, so the operator's
 * decision is stamped with the same provenance marker and reconciled through
 * the same filing path. That marker matters beyond the audit trail: it is what
 * lets the listing-title contract write a confirmed IP into the title even when
 * the product's own text never mentions it.
 *
 * When `retitle` is on, the title is rebuilt from the product photos — not a
 * string swap of the character name. Swapping alone is how a catalogue ends up
 * with sixteen "Miffy Clear Glitter Phone Case" near-duplicates; the vision
 * descriptor is what makes each listing distinguishable. The brand the operator
 * just confirmed is held fixed: the model is only allowed to invent the
 * descriptive phrase. If photos are missing or the model fails, we fall back to
 * the deterministic IP/device repair so the classification still lands cleanly.
 */
export async function setProductClassification(
  productId: number,
  brandId: string | null,
  characterId: string | null,
  retitle: boolean = true,
): Promise<RowClassificationResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }

  const res = await updateProductBrand(productId, brandId, characterId);
  if (!res.ok) return { ok: false, message: res.message };

  let note = "";
  let title: string | null = null;

  if (retitle) {
    // Read back *after* the brand write: the rewrite has to see the new
    // classification and the operator-confirmed provenance it just gained.
    try {
      const rewritten = await rewriteTitleKeepingBrand(productId);
      if (rewritten.title) {
        const applied = await updateProductTitle(productId, rewritten.title);
        if (applied.ok && applied.title) {
          title = applied.title;
          const how =
            rewritten.source === "vision"
              ? "from the photos"
              : "with the deterministic fix";
          note = ` Title rewritten ${how}: “${applied.title}”.`;
        } else if (!applied.ok) {
          note = ` The title could not be saved: ${applied.message}`;
        }
      } else if (!rewritten.ok) {
        note = ` The title could not be regenerated: ${rewritten.message}`;
      }
    } catch (err) {
      note = ` The title could not be regenerated: ${
        err instanceof Error ? err.message : String(err)
      }`;
    }
  }

  await revalidateCatalog(productId);
  return { ok: true, message: `${res.message}${note}`, title };
}

/**
 * Add or remove a single collection for a single product.
 *
 * Deliberately narrower than the bulk assign action: this is the escape hatch
 * for a membership the automatic filing got wrong, and it must be able to
 * remove a brand collection that filing itself would refuse to touch.
 */
export async function setProductCollection(
  productId: number,
  collectionId: number,
  member: boolean,
): Promise<RowClassificationResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const collection = await db.query.collections.findFirst({
    where: eq(collections.id, collectionId),
    columns: { id: true, name: true, slug: true, kind: true },
  });
  if (!collection) return { ok: false, message: "Collection not found." };

  if (member) {
    await db
      .insert(productCollections)
      .values({ productId, collectionId })
      .onConflictDoNothing();
    await allowBrandCollection(productId, collection);
    await revalidateCatalog(productId);
    return { ok: true, message: `Added to ${collection.name}.` };
  }

  await db
    .delete(productCollections)
    .where(
      and(
        eq(productCollections.productId, productId),
        eq(productCollections.collectionId, collectionId),
      ),
    );
  const released = await releaseBrandCollection(productId, collection);

  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: { title: true },
  });
  const fromTitle = classifyBrandContext([product?.title ?? ""]);
  const titleStillNamesIt =
    BRAND_COLLECTION_KINDS.has(collection.kind) &&
    (fromTitle.brandId === collection.slug ||
      fromTitle.characterId === collection.slug);

  let message = `Removed from ${collection.name}.`;
  if (released.cleared === "brand") {
    message = `Removed from ${collection.name} and cleared that classification.`;
  } else if (released.cleared === "character") {
    message = `Removed from ${collection.name} and cleared that character.`;
  }
  if (titleStillNamesIt) {
    message += ` The title still says ${collection.name}.`;
  }

  await revalidateCatalog(productId);
  return { ok: true, message };
}

/**
 * Reclassify products to the IP their own title names.
 *
 * Two thirds of this catalogue arrived with the supplier's shop name ("Y2CASE",
 * "JOYNOVA") in the brand column, and another 22 rows carry a blanket "Hello
 * Kitty" from an early classifier — on cases whose titles plainly say Miffy,
 * Tamagotchi or Monchhichi. In every one of those the correct answer is already
 * written on the product; it just was not in the field that filing reads.
 *
 * Applying it is safe by construction: the title is the corroboration, so the
 * result is a classification the audit will then rate as supported. It is
 * stamped with the operator marker because a human chose this selection and
 * pressed the button — which also lets the title contract treat the IP as
 * confirmed, and lets filing act authoritatively again.
 *
 * Products whose title names nothing in the registry are skipped, not guessed.
 */
export async function adoptTitleBrand(
  productIds: number[],
): Promise<{ ok: boolean; message: string; changed: number }> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  await ensureBrandRegistry();
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) {
    return { ok: false, message: "No products selected.", changed: 0 };
  }

  const rows = await db.query.products.findMany({
    where: inArray(products.id, ids),
    columns: {
      id: true,
      title: true,
      brandName: true,
      characterName: true,
    },
  });

  let changed = 0;
  let noSignal = 0;
  let alreadyRight = 0;

  for (const row of rows) {
    const fromTitle = classifyBrandContext([row.title]);
    if (!fromTitle.brandId) {
      noSignal += 1;
      continue;
    }

    const current = resolveBrandAssignment(row.brandName, row.characterName);
    if (
      current.ok &&
      current.brand.id === fromTitle.brandId &&
      (current.character?.id ?? null) === fromTitle.characterId
    ) {
      alreadyRight += 1;
      continue;
    }

    const res = await updateProductBrand(
      row.id,
      fromTitle.brandId,
      fromTitle.characterId,
    );
    if (res.ok) changed += 1;
  }

  await revalidateCatalog();
  const skipped = [
    noSignal > 0 ? `${noSignal} name no known IP` : null,
    alreadyRight > 0 ? `${alreadyRight} already correct` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    ok: true,
    message: changed
      ? `Reclassified ${changed} product${changed === 1 ? "" : "s"} from their titles.${skipped ? ` Skipped: ${skipped}.` : ""}`
      : `Nothing to change.${skipped ? ` ${skipped}.` : ""}`,
    changed,
  };
}

/**
 * Drop every brand collection a product's own classification and title fail to
 * support, for a whole selection.
 *
 * The counterpart to "Fix titles": filing can add a membership from evidence,
 * but it deliberately never removes one on a disputed classification, so
 * leftovers from an earlier, wrong classifier need an explicit instruction to
 * clear. Genre and feature memberships are curated by hand and are never
 * touched here.
 */
export async function purgeUnsupportedCollections(
  productIds: number[],
): Promise<{ ok: boolean; message: string; changed: number }> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) {
    return { ok: false, message: "No products selected.", changed: 0 };
  }

  const health = await auditCatalogClassification();
  const slugToId = new Map(
    (
      await db
        .select({ id: collections.id, slug: collections.slug })
        .from(collections)
    ).map((row) => [row.slug, row.id]),
  );

  let changed = 0;
  let removed = 0;
  for (const id of ids) {
    const unsupported = health.get(id)?.unsupportedSlugs ?? [];
    const collectionIds = unsupported
      .map((slug) => slugToId.get(slug))
      .filter((n): n is number => n !== undefined);
    if (collectionIds.length === 0) continue;

    await db
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.productId, id),
          inArray(productCollections.collectionId, collectionIds),
        ),
      );
    changed += 1;
    removed += collectionIds.length;
  }

  await revalidateCatalog();
  return {
    ok: true,
    message: changed
      ? `Removed ${removed} unsupported collection${removed === 1 ? "" : "s"} from ${changed} product${changed === 1 ? "" : "s"}.`
      : "Nothing to remove — every brand collection here is supported.",
    changed,
  };
}

/**
 * Rewrite one title from the photos, then drop any character the operator
 * has already removed from the description and tags.
 *
 * Used after unfiling a product from a collection: the row stays on screen
 * so the title that still names that character can be rebuilt without it.
 */
export async function rewriteProductTitle(
  productId: number,
): Promise<RowClassificationResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  if (!Number.isFinite(productId)) {
    return { ok: false, message: "Product not found." };
  }

  try {
    const rewritten = await rewriteTitleKeepingBrand(productId);
    if (!rewritten.ok || !rewritten.title) {
      return {
        ok: false,
        message: rewritten.message || "Could not regenerate the title.",
      };
    }
    const applied = await updateProductTitle(productId, rewritten.title);
    if (!applied.ok || !applied.title) {
      return { ok: false, message: applied.message };
    }
    const scrubbed = await scrubExcludedIdentity(productId);
    if (scrubbed) await refileProduct(productId);
    await revalidateCatalog(productId);
    const how =
      rewritten.source === "vision" ? "from the photos" : "from the product data";
    return {
      ok: true,
      message: `Title rewritten ${how}: “${applied.title}”.${
        scrubbed ? " Description and tags were updated too." : ""
      }`,
      title: applied.title,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : "Could not regenerate the title.",
    };
  }
}

/**
 * Rebuild many titles from product photos via vision AI.
 *
 * Unlike {@link bulkRepairTitles}, this always has work to do: even a
 * contract-clean title can be generic ("Clear Glitter Phone Case"), and the
 * operator selecting rows is asking for a fresh descriptive phrase under the
 * current brand. Brand is held fixed — the model only invents the descriptor.
 *
 * Sequential on purpose: each call spends a vision request, and firing them in
 * parallel would burn the rate limit for no latency win on a handful of rows.
 */
export async function bulkRewriteTitles(
  productIds: number[],
): Promise<{ ok: boolean; message: string; changed: number }> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) {
    return { ok: false, message: "No products selected.", changed: 0 };
  }

  let changed = 0;
  let vision = 0;
  let fallback = 0;
  let failed = 0;

  for (const id of ids) {
    try {
      const rewritten = await rewriteTitleKeepingBrand(id);
      if (!rewritten.ok || !rewritten.title) {
        failed += 1;
        continue;
      }
      const applied = await updateProductTitle(id, rewritten.title);
      if (!applied.ok || !applied.title) {
        failed += 1;
        continue;
      }
      // Skip a no-op write that somehow survived — still count as success only
      // when the stored title actually moved.
      changed += 1;
      if (rewritten.source === "vision") vision += 1;
      else fallback += 1;
    } catch {
      failed += 1;
    }
  }

  await revalidateCatalog();

  if (changed === 0) {
    return {
      ok: failed === 0,
      message:
        failed > 0
          ? `Could not regenerate any of the ${ids.length} title${ids.length === 1 ? "" : "s"}.`
          : "Nothing to regenerate.",
      changed: 0,
    };
  }

  const parts = [
    `Regenerated ${changed} title${changed === 1 ? "" : "s"}`,
    vision > 0 ? `${vision} from photos` : null,
    fallback > 0 ? `${fallback} with the deterministic fallback` : null,
    failed > 0 ? `${failed} failed` : null,
  ].filter(Boolean);

  return { ok: true, message: `${parts.join(" · ")}.`, changed };
}

/**
 * Rebuild many titles from the products' own data, in one action.
 *
 * This is the deterministic repair, not the AI rewrite: it keeps each title's
 * prose and re-emits only the segments the contract owns — the character
 * prefix, the device coverage, the MagSafe suffix. That makes it safe to run
 * over a whole selection unattended, and free.
 *
 * Titles whose only fault is a brand the title itself contradicts are left
 * alone and counted separately. Repair cannot settle who is on the case; saying
 * so is more useful than silently rewriting around a classification that may be
 * the thing that's wrong.
 */
export async function bulkRepairTitles(
  productIds: number[],
): Promise<{ ok: boolean; message: string; changed: number }> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", changed: 0 };
  }
  const ids = Array.from(new Set(productIds)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) {
    return { ok: false, message: "No products selected.", changed: 0 };
  }

  let changed = 0;
  let needsHuman = 0;

  for (const id of ids) {
    const state = await loadProductTitleState(id);
    if (!state) continue;

    const repaired = repairListingTitle(state.title, state.facts);
    if (!repaired.changed) {
      if (state.issues.length > 0) needsHuman += 1;
      continue;
    }

    await db
      .update(products)
      .set({ title: repaired.title, updatedAt: new Date() })
      .where(eq(products.id, id));
    // A title is the input to genre and feature filing, so a rename can move
    // the product. Re-file in the same pass or the browse tree goes stale.
    await refileProduct(id);
    changed += 1;
  }

  await revalidateCatalog();
  const remainder =
    needsHuman > 0
      ? ` ${needsHuman} still need${needsHuman === 1 ? "s" : ""} a human — open the product and use “Rewrite with AI”.`
      : "";
  return {
    ok: true,
    message: changed
      ? `Rebuilt ${changed} title${changed === 1 ? "" : "s"} from product data.${remainder}`
      : `No title could be repaired automatically.${remainder}`,
    changed,
  };
}

/**
 * Dismiss a MagSafe review candidate — it's NOT MagSafe. Fully undo any MagSafe
 * classification (strip the appended title/description, drop the `magsafe` tag,
 * unlink the MagSafe collection) and clear the review flag.
 */
export async function dismissMagsafe(id: number) {
  if (!(await requireAdmin(await headers()))) return;
  const product = await db.query.products.findFirst({
    where: eq(products.id, id),
    columns: { id: true, title: true, description: true, tags: true },
  });
  if (!product) return;

  const stripped = removeMagSafeCopy({
    title: product.title,
    description: product.description,
    tags: product.tags,
  });
  await db
    .update(products)
    .set({
      title: stripped.title,
      description: stripped.description,
      tags: stripped.tags,
      needsMagsafeReview: false,
      updatedAt: new Date(),
    })
    .where(eq(products.id, id));

  const magCol = await db.query.collections.findFirst({
    where: eq(collections.slug, "magsafe"),
    columns: { id: true },
  });
  if (magCol) {
    await db
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.productId, id),
          eq(productCollections.collectionId, magCol.id),
        ),
      );
  }
  await revalidateCatalog(id);
}

export type BulkDeleteResult = {
  ok: boolean;
  message: string;
  deleted: number;
};

/**
 * Permanently delete many products at once. Child rows (images, options,
 * variants) cascade automatically; the underlying R2 media is cleaned up on a
 * best-effort basis so the bucket doesn't accumulate orphans.
 */
export async function bulkDeleteProducts(
  ids: number[],
): Promise<BulkDeleteResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", deleted: 0 };
  }
  const wanted = Array.from(new Set(ids)).filter((n) => Number.isFinite(n));
  if (wanted.length === 0) {
    return { ok: false, message: "No products selected.", deleted: 0 };
  }

  const deleted = await deleteProductsAndMedia(wanted);
  await revalidateCatalog();

  return {
    ok: true,
    message: `Deleted ${deleted} product${deleted === 1 ? "" : "s"}.`,
    deleted,
  };
}

/**
 * Core delete: removes the product rows (children cascade) and then makes a
 * best-effort pass to purge their R2 media. R2 failures are logged but never
 * block the delete — an orphaned file is far less harmful than a half-deleted
 * catalog record, and orphans can be garbage-collected separately.
 */
async function deleteProductsAndMedia(ids: number[]): Promise<number> {
  const rows = await db.query.products.findMany({
    where: inArray(products.id, ids),
    columns: { id: true, videoUrl: true },
    with: { images: { columns: { url: true } } },
  });
  if (rows.length === 0) return 0;

  await db.delete(products).where(inArray(products.id, ids));

  try {
    const bucket = process.env.R2_BUCKET_NAME;
    if (bucket) {
      const keys: string[] = [];
      for (const row of rows) {
        for (const img of row.images) {
          const key = r2KeyFromUrl(img.url);
          if (key) keys.push(key);
        }
        if (row.videoUrl) {
          const key = r2KeyFromUrl(row.videoUrl);
          if (key) keys.push(key);
        }
      }
      if (keys.length > 0) {
        const r2 = makeR2Client();
        await deleteObjectsFromR2(r2, bucket, keys);
      }
    }
  } catch (err) {
    console.error(
      "[deleteProducts] R2 media cleanup failed (orphaned files left behind):",
      err instanceof Error ? err.message : err,
    );
  }

  return rows.length;
}

// ─────────────────────────────────────────────────────────────────────────────
// Bulk variation editor
//
// Applies a Style add-on choice and/or an iPhone-model selection across many
// products in one transaction-like batch. Only iPhone-case products carry these
// axes, so other product types are silently skipped (and reported).
// ─────────────────────────────────────────────────────────────────────────────

/** How the operator chose the offered styles in the bulk editor. */
export type BulkStyleUpdate =
  | { mode: "addons"; hasGrip: boolean; hasCharm: boolean }
  | { mode: "manual"; styles: string[] };

export type BulkUpdatePayload = {
  productIds: number[];
  /** When present, overwrites each product's offered Style set + base price. */
  styles?: BulkStyleUpdate;
  /**
   * Display prices keyed by canonical style, applied with `styles`.
   * Values equal to the shared table are stored as "no override".
   */
  stylePrices?: Record<string, string>;
  /** When present, overwrites each product's offered iPhone Model set. */
  models?: string[];
  /** When present, publishes (active) or unpublishes (draft) the selection. */
  status?: "active" | "draft";
};

export type BulkUpdateResult = {
  ok: boolean;
  message: string;
  updated: number;
  skipped: number;
};

/** Resolve the canonical, price-ordered style set from the editor's choice. */
function resolveStyles(update: BulkStyleUpdate): string[] {
  if (update.mode === "addons") {
    return stylesForAddons({
      hasGrip: update.hasGrip,
      hasCharm: update.hasCharm,
    });
  }
  const cleaned = update.styles.filter((s) => VALID_STYLES.has(s));
  // "Case Only" is mandatory — every product ships with a bare case.
  const withCase = cleaned.includes("Case Only")
    ? cleaned
    : [...cleaned, "Case Only"];
  return orderStyles(withCase);
}

/** Insert or update a single named option axis for one product. */
async function upsertOption(
  productId: number,
  name: string,
  values: string[],
  existing: { id: number; name: string }[],
  positionFallback: number,
) {
  const match = existing.find((o) => o.name === name);
  if (match) {
    await db
      .update(productOptions)
      .set({ values })
      .where(eq(productOptions.id, match.id));
  } else {
    await db.insert(productOptions).values({
      productId,
      name,
      position: positionFallback,
      values,
    });
  }
}

export async function bulkUpdateProducts(
  payload: BulkUpdatePayload,
): Promise<BulkUpdateResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", updated: 0, skipped: 0 };
  }

  const ids = Array.from(new Set(payload.productIds)).filter((n) =>
    Number.isFinite(n),
  );
  if (ids.length === 0) {
    return {
      ok: false,
      message: "No products selected.",
      updated: 0,
      skipped: 0,
    };
  }

  const wantsStyles = payload.styles != null;
  const wantsModels = payload.models != null;
  const wantsStatus = payload.status != null;
  if (!wantsStyles && !wantsModels && !wantsStatus) {
    return { ok: false, message: "Nothing to apply.", updated: 0, skipped: 0 };
  }

  // ── Validate the requested variation sets up front ────────────────────────
  const targetStyles = wantsStyles ? resolveStyles(payload.styles!) : null;
  const targetModels = wantsModels
    ? orderModels(payload.models!.filter((m) => VALID_MODELS.has(m)))
    : null;
  if (wantsModels && (!targetModels || targetModels.length === 0)) {
    return {
      ok: false,
      message: "Select at least one iPhone model.",
      updated: 0,
      skipped: 0,
    };
  }

  const rows = await db.query.products.findMany({
    where: inArray(products.id, ids),
    columns: {
      id: true,
      currency: true,
      productType: true,
      price: true,
      customStyles: true,
      stylePrices: true,
    },
    with: {
      images: { columns: { id: true, styleTags: true } },
      options: { columns: { id: true, name: true } },
    },
  });

  let updated = 0;
  let skipped = 0;

  for (const product of rows) {
    // Status changes apply to any product type.
    if (wantsStatus) {
      await db
        .update(products)
        .set({ status: payload.status!, updatedAt: new Date() })
        .where(eq(products.id, product.id));
    }

    // Numbered iPhone cases own the model axis. iPhone Duo uses the same
    // Style names, at Duo prices, and must not be given those models.
    const isIphoneCase = product.productType === "iphone_case";
    const phoneStyles = usesIphoneStyleTable(product.productType);
    const styleWork = wantsStyles && phoneStyles;
    const modelWork = wantsModels && isIphoneCase;
    if ((wantsStyles || wantsModels) && !styleWork && !modelWork) {
      skipped += 1;
      if (!wantsStatus) continue;
    }

    if (styleWork && targetStyles) {
      const custom = normalizeCustomStyles(product.customStyles, {
        productType: product.productType,
      });
      const offered = mergeOfferedStyleValues(targetStyles, custom);
      const parsedPrices = payload.stylePrices
        ? stylePricesForSave(
            payload.stylePrices,
            product.currency,
            targetStyles,
            product.productType,
          )
        : null;
      if (parsedPrices && !parsedPrices.ok) {
        return {
          ok: false,
          message: parsedPrices.message,
          updated,
          skipped,
        };
      }
      const stylePrices = parsedPrices?.ok
        ? parsedPrices.prices
        : product.stylePrices;
      await upsertOption(
        product.id,
        STYLE_OPTION_NAME,
        offered,
        product.options,
        product.options.length,
      );
      await db
        .update(products)
        .set({
          price: String(
            minOfferedPrice({
              productType: product.productType,
              currency: product.currency,
              canonicalStyles: targetStyles,
              customStyles: custom,
              basePrice: product.price,
              stylePrices,
            }),
          ),
          ...(parsedPrices?.ok ? { stylePrices: parsedPrices.prices } : {}),
          updatedAt: new Date(),
        })
        .where(eq(products.id, product.id));
      // Re-point per-image tags at the new offered set. Custom variation
      // labels stay in `offered` so a bulk bundle edit cannot untag the
      // photo a named product is linked to.
      await Promise.all(
        product.images
          .filter(
            (img) => !imageStyleTagsAreCanonical(img.styleTags, offered),
          )
          .map((img) =>
            db
              .update(productImages)
              .set({
                styleTags: normalizeImageStyleTags(img.styleTags, offered),
              })
              .where(eq(productImages.id, img.id)),
          ),
      );
    }

    if (modelWork && targetModels) {
      await upsertOption(
        product.id,
        MODEL_OPTION_NAME,
        targetModels,
        product.options,
        product.options.length,
      );
    }

    updated += 1;
  }

  await revalidateCatalog();

  const parts: string[] = [];
  if (wantsStatus)
    parts.push(payload.status === "active" ? "published" : "unpublished");
  if (wantsStyles) parts.push("styles");
  if (wantsModels) parts.push("models");
  const what = parts.join(" + ");
  const skipNote = skipped > 0 ? ` (${skipped} non-case skipped)` : "";

  return {
    ok: true,
    message: `Updated ${what} on ${updated} product${updated === 1 ? "" : "s"}${skipNote}.`,
    updated,
    skipped,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-product bulk workspace
//
// The "Edit individually" mode loads the full editable state for the selected
// products on demand (so the catalog list itself stays light), lets the
// operator curate each product's media order, per-image style tags, styles and
// models independently, then commits everything in one Save All.
// ─────────────────────────────────────────────────────────────────────────────

/** One image in the per-product editor. */
export type BulkEditImage = {
  id: number;
  url: string;
  filename: string | null;
  styleTags: string[];
  /** Ingested URL, set the first time this photo is cropped. */
  originalUrl: string | null;
};

/** Everything the per-product editor needs to render and edit one product. */
export type BulkEditProduct = {
  id: number;
  title: string;
  slug: string;
  status: string;
  productType: string;
  productTypeLabel: string;
  currency: string;
  videoUrl: string | null;
  videoPosition: number | null;
  /** Present when an old ingest mistook generator bookkeeping for a product. */
  mediaWarning: string | null;
  images: BulkEditImage[];
  availableStyles: string[];
  availableModels: string[];
  containsMultipleProducts: boolean;
  customStyles: CustomStyle[];
  stylePrices: Partial<Record<string, number>>;
  magsafe: boolean;
  magneticRing: boolean;
  brandId: string;
  characterId: string;
  collectionIds: number[];
  colors: string[];
  motifs: string[];
  /** Gallery hero shoppers see now. */
  currentThumbnailUrl: string | null;
  /** Generated preview, when one has been saved. */
  proposedThumbnailUrl: string | null;
  proposedThumbnailStatus: string | null;
  proposalPreviousCount: number;
  proposalNextCount: number;
};

/** Brands and collections the bulk editor can assign. Loaded once per open. */
export type BulkCatalogOptions = {
  brands: {
    id: string;
    name: string;
    characters: { id: string; name: string }[];
  }[];
  collections: {
    id: number;
    slug: string;
    name: string;
    pathLabel: string;
    kind: string;
    parentId: number | null;
  }[];
};

/** Classification edited beside variations. Saved with the rest of the draft. */
export type BulkCatalogState = {
  magsafe: boolean;
  magneticRing: boolean;
  brandId: string;
  characterId: string;
  collectionIds: number[];
  colors: string[];
  motifs: string[];
};

/** A single product's curated state, sent back to {@link bulkSaveProducts}. */
export type PerProductSave = {
  productId: number;
  /** Owned ids omitted from this list are deleted. At least one photo must remain. */
  imageOrder: number[];
  videoSlot: number | null;
  styleTags: Record<number, string[]>;
  availableStyles: string[];
  availableModels: string[];
  containsMultipleProducts: boolean;
  customStyles: CustomStyle[];
  stylePrices: Record<string, string>;
  catalog: BulkCatalogState;
};

export type BulkSaveResult = {
  ok: boolean;
  message: string;
  saved: number;
  failed: { productId: number; message: string }[];
};

/**
 * Load the full editable state for a set of products. Admin-guarded; returns
 * results in the same priority order the list uses (drafts feel "first").
 */
export async function getBulkCatalogOptions(): Promise<BulkCatalogOptions> {
  const session = await requireAdmin(await headers());
  if (!session) return { brands: [], collections: [] };
  await ensureBrandRegistry();
  const collectionRows = await getAdminCollectionOptions();
  return {
    brands: listBrandOptions().map((brand) => ({
      id: brand.id,
      name: brand.name,
      characters: brand.characters.map((character) => ({
        id: character.id,
        name: character.name,
      })),
    })),
    collections: collectionRows.map((collection) => ({
      id: collection.id,
      slug: collection.slug,
      name: collection.name,
      pathLabel: collection.pathLabel,
      kind: collection.kind,
      parentId: collection.parentId,
    })),
  };
}

export async function getBulkEditProducts(ids: number[]): Promise<{
  products: BulkEditProduct[];
  catalog: BulkCatalogOptions;
}> {
  const session = await requireAdmin(await headers());
  if (!session) return { products: [], catalog: { brands: [], collections: [] } };

  const wanted = Array.from(new Set(ids)).filter((n) => Number.isFinite(n));
  if (wanted.length === 0) {
    return { products: [], catalog: await getBulkCatalogOptions() };
  }

  const [rows, catalog, proposalRows] = await Promise.all([
    db.query.products.findMany({
    where: inArray(products.id, wanted),
    columns: {
      id: true,
      title: true,
      slug: true,
      status: true,
      currency: true,
      productType: true,
      videoUrl: true,
      videoPosition: true,
      sourceFolder: true,
      containsMultipleProducts: true,
      customStyles: true,
      stylePrices: true,
      tags: true,
      brandName: true,
      characterName: true,
      colors: true,
      motifs: true,
    },
    with: {
      images: {
        columns: {
          id: true,
          url: true,
          sourceFilename: true,
          styleTags: true,
          originalUrl: true,
        },
        orderBy: (img, { asc }) => asc(img.position),
      },
      options: { columns: { name: true, values: true } },
      collections: { columns: { collectionId: true } },
    },
  }),
    getBulkCatalogOptions(),
    db
      .select({
        productId: thumbnailProposals.productId,
        status: thumbnailProposals.status,
        proposalUrl: thumbnailProposals.proposalUrl,
        previousProposalUrls: thumbnailProposals.previousProposalUrls,
        nextProposalUrls: thumbnailProposals.nextProposalUrls,
      })
      .from(thumbnailProposals)
      .where(inArray(thumbnailProposals.productId, wanted)),
  ]);
  const proposalById = new Map(
    proposalRows.map((row) => [row.productId, row]),
  );

  return {
    catalog,
    products: rows.map((p): BulkEditProduct => {
    const sourceLeaf =
      p.sourceFolder?.split(/[\\/]/).filter(Boolean).at(-1) ?? null;
    const internalSource =
      sourceLeaf && isInternalMediaDirectory(sourceLeaf) ? sourceLeaf : null;
    const brand = resolveBrandAssignment(p.brandName, p.characterName);
    const tags = p.tags ?? [];
    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      status: p.status,
      productType: p.productType,
      productTypeLabel: productTypeLabel(p.productType),
      currency: p.currency,
      videoUrl: p.videoUrl,
      videoPosition: p.videoPosition,
      mediaWarning: internalSource
        ? `This draft was ingested from the generator's ${internalSource} helper folder, not its parent gallery. Remove this malformed draft and re-ingest the parent output folder.`
        : null,
      images: p.images.map((i) => ({
        id: i.id,
        url: i.url,
        filename: i.sourceFilename,
        styleTags: i.styleTags ?? [],
        originalUrl: i.originalUrl,
      })),
      availableStyles: offeredPriceValues(p.productType, p.options),
      availableModels: offeredCompatibilityValues(p.productType, p.options),
      containsMultipleProducts: p.containsMultipleProducts,
      customStyles: hydrateCustomStyles(
        p.customStyles,
        p.images,
        p.productType,
      ),
      stylePrices: p.stylePrices ?? {},
      magsafe: tags.includes(MAGSAFE_TAG),
      magneticRing: tags.includes(MAGNETIC_RING_TAG),
      brandId: brand.ok ? brand.brand.id : "",
      characterId: brand.ok ? (brand.character?.id ?? "") : "",
      collectionIds: p.collections.map((row) => row.collectionId),
      colors: p.colors ?? [],
      motifs: p.motifs ?? [],
      currentThumbnailUrl: p.images[0]?.url ?? null,
      proposedThumbnailUrl: proposalById.get(p.id)?.proposalUrl ?? null,
      proposedThumbnailStatus: proposalById.get(p.id)?.status ?? null,
      proposalPreviousCount: urlCount(proposalById.get(p.id)?.previousProposalUrls),
      proposalNextCount: urlCount(proposalById.get(p.id)?.nextProposalUrls),
    };
    }),
  };
}

function urlCount(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const seen = new Set(left);
  return right.every((value) => seen.has(value));
}

/**
 * Write MagSafe, the ring holder, brand, character, collections, colors and
 * motifs. Brand filing owns brand and character collections; other membership
 * the operator changed is applied after that.
 */
async function syncProductCatalog(
  productId: number,
  next: BulkCatalogState,
  kindOf: ReadonlyMap<number, string>,
): Promise<{ ok: boolean; message: string }> {
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
    columns: {
      id: true,
      tags: true,
      brandName: true,
      characterName: true,
      colors: true,
      motifs: true,
      productType: true,
    },
    with: { collections: { columns: { collectionId: true } } },
  });
  if (!product) return { ok: false, message: `#${productId}: not found.` };

  const resolved = resolveBrandAssignment(product.brandName, product.characterName);
  const brandId = resolved.ok ? resolved.brand.id : "";
  const characterId = resolved.ok ? (resolved.character?.id ?? "") : "";
  const brandChanged = next.brandId !== brandId || next.characterId !== characterId;
  if (brandChanged) {
    const res = await updateProductBrand(
      productId,
      next.brandId || null,
      next.characterId || null,
    );
    if (!res.ok) return { ok: false, message: res.message };
  }

  const originalIds = new Set(product.collections.map((row) => row.collectionId));
  const target = new Set(next.collectionIds);
  if (brandChanged) {
    const after = await db.query.products.findFirst({
      where: eq(products.id, productId),
      columns: { id: true },
      with: { collections: { columns: { collectionId: true } } },
    });
    const filed = new Set((after?.collections ?? []).map((row) => row.collectionId));
    for (const [id, kind] of kindOf) {
      if (!BRAND_COLLECTION_KINDS.has(kind)) continue;
      if (filed.has(id)) target.add(id);
      else target.delete(id);
    }
  }
  for (const id of target) {
    if (originalIds.has(id)) continue;
    const res = await setProductCollection(productId, id, true);
    if (!res.ok) return res;
  }
  for (const id of originalIds) {
    if (target.has(id)) continue;
    const res = await setProductCollection(productId, id, false);
    if (!res.ok) return res;
  }

  if (!sameMembers(product.colors ?? [], next.colors)) {
    const res = await saveProductColors(productId, next.colors);
    if (!res.ok) return { ok: false, message: res.message };
  }
  if (!sameMembers(product.motifs ?? [], next.motifs)) {
    const res = await saveProductMotifs(productId, next.motifs);
    if (!res.ok) return { ok: false, message: res.message };
  }

  if (productTypeOffersMagSafe(product.productType)) {
    const tags = product.tags ?? [];
    if (tags.includes(MAGSAFE_TAG) !== next.magsafe) {
      const res = await bulkSetMagsafe([productId], next.magsafe);
      if (!res.ok) return { ok: false, message: res.message };
    }
    if (tags.includes(MAGNETIC_RING_TAG) !== next.magneticRing) {
      const res = await setMagneticRingHolders([productId], next.magneticRing);
      if (!res.ok) return { ok: false, message: res.message };
    }
  }

  return { ok: true, message: "Saved." };
}

/**
 * Commit per-product edits for many products in one call. Each product is
 * saved independently so one bad record can't roll back the rest; failures are
 * reported back to the UI. Caches are revalidated once at the end.
 */
export async function bulkSaveProducts(
  items: PerProductSave[],
): Promise<BulkSaveResult> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return { ok: false, message: "Not authorized.", saved: 0, failed: [] };
  }
  if (items.length === 0) {
    return { ok: false, message: "No changes to save.", saved: 0, failed: [] };
  }

  const catalog = await getBulkCatalogOptions();
  const kindOf = new Map(
    catalog.collections.map((collection) => [collection.id, collection.kind]),
  );
  const results = await Promise.all(
    items.map(async (item) => {
      try {
        const res = await saveProductVariations({
          productId: item.productId,
          imageOrder: item.imageOrder,
          videoSlot: item.videoSlot,
          styleTags: item.styleTags,
          availableStyles: item.availableStyles,
          availableModels: item.availableModels,
          containsMultipleProducts: item.containsMultipleProducts,
          customStyles: item.customStyles,
          stylePrices: item.stylePrices,
        });
        if (!res.ok) {
          return { ok: false as const, productId: item.productId, message: res.message };
        }
        if (item.catalog) {
          const catalogResult = await syncProductCatalog(
            item.productId,
            item.catalog,
            kindOf,
          );
          if (!catalogResult.ok) {
            return {
              ok: false as const,
              productId: item.productId,
              message: catalogResult.message,
            };
          }
        }
        return { ok: true as const };
      } catch (err) {
        return {
          ok: false as const,
          productId: item.productId,
          message: err instanceof Error ? err.message : "Unknown error",
        };
      }
    }),
  );

  const failed = results.filter(
    (result): result is { ok: false; productId: number; message: string } =>
      !result.ok,
  );
  const saved = results.length - failed.length;

  await revalidateCatalog();

  const ok = failed.length === 0;
  const message = ok
    ? `Saved ${saved} product${saved === 1 ? "" : "s"}.`
    : failed.map((failure) => failure.message).join(" ");
  return { ok, message, saved, failed };
}

// ── Thumbnail normalization review ──────────────────────────────────────────

export type ActionResult = { ok: boolean; message: string };

/**
 * Read one product back after a thumbnail action. The review board calls this
 * as soon as Generate / Regenerate / Remove BG / Remove Tag returns so the new
 * image can render even while other products are still in flight.
 */
export async function readThumbnailReviewCard(productId: number) {
  if (!(await requireAdmin(await headers()))) return null;
  return getThumbnailReviewCard(productId);
}

/**
 * Generate normalization proposals for the next batch of pending products in
 * `scope`. Bounded + synchronous so the admin can click, wait, and review the
 * results; each product is processed independently so one bad image can't abort
 * the run.
 *
 * `proposed` is what the client's "Generate all" loop watches: the candidate
 * pool only shrinks when a product yields a proposal. A batch that proposes
 * nothing has hit failures, and those stay eligible only until their automatic
 * attempts are used up — the loop must stop rather than re-bill them.
 */
export async function generateThumbnailProposals(
  limit = 5,
  scope: ThumbnailScope = DEFAULT_THUMBNAIL_SCOPE,
  productType?: string | null,
): Promise<
  ActionResult & { changed: number; proposed: number; products: GeneratedThumbnail[] }
> {
  if (!(await requireAdmin(await headers()))) {
    return {
      ok: false,
      message: "Not authorized.",
      changed: 0,
      proposed: 0,
      products: [],
    };
  }
  try {
    const { processed, proposed, flagged, local, generative, products } =
      await generateProposalsForPending(
        limit,
        parseThumbnailScope(scope),
        parseThumbnailProductType(productType ?? undefined),
      );
    revalidatePath("/admin/products/thumbnails");
    revalidatePath("/admin/products");
    return {
      ok: true,
      message:
        processed === 0
          ? "Nothing left to process — the queue is clear."
          : `Processed ${processed} · ${proposed} proposed (${local} framed locally, ${generative} generated) · ${flagged} flagged.`,
      changed: processed,
      proposed,
      products,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Generation failed.",
      changed: 0,
      proposed: 0,
      products: [],
    };
  }
}

/**
 * Generate one product through the same cost-aware path as Generate all.
 * Pending cards use this. Regenerate stays on the generative engine.
 */
export async function generateThumbnailProposal(
  productId: number,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  try {
    const res = await generateProposalForProduct(productId);
    // A failure still writes a flagged row, so the editor has to refresh either way.
    revalidateThumbnailSurfaces(productId);
    return res;
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Generation failed.",
    };
  }
}

/**
 * Approve a proposal — promotes the normalized image to the live thumbnail.
 * Pass `publish: true` to also set a *draft* listing live in the same write.
 * Active products are unchanged; the default is thumbnail-only.
 */
export async function approveThumbnailProposal(
  productId: number,
  publish = false,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const res = await approveProposal(productId, { publish: publish === true });
  if (res.ok) {
    await revalidateCatalog(productId);
    revalidatePath("/admin/products/thumbnails");
  }
  return { ok: res.ok, message: res.message };
}

/**
 * Put the previous generated thumbnail back in the proposal slot.
 * The thumbnail this replaces is kept so Redo can return to it.
 */
export async function restorePreviousThumbnail(
  productId: number,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const res = await stepThumbnailProposal(productId, "previous");
  if (res.ok) revalidateThumbnailSurfaces(productId);
  return res;
}

/** Bring back the thumbnail Previous just left. */
export async function redoThumbnail(productId: number): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const res = await stepThumbnailProposal(productId, "redo");
  if (res.ok) revalidateThumbnailSurfaces(productId);
  return res;
}

/** Flag (needs a better photo) or skip a proposal. */
export async function decideThumbnailProposal(
  productId: number,
  decision: "flagged" | "skipped",
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  const res = await setProposalDecision(productId, decision);
  if (res.ok) revalidateThumbnailSurfaces(productId);
  return res;
}

/**
 * Generatively remove the hand/props from a product's photo and rebuild the
 * proposal on plain white. Used for products with no clean, hand-free shot.
 */
export async function aiCleanupThumbnail(
  productId: number,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  try {
    const res = await regenerateProposalWithAiCleanup(productId);
    if (res.ok) revalidateThumbnailSurfaces(productId);
    return res;
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "AI cleanup failed.",
    };
  }
}

/** Dedicated cleanup for the recurring top-left physical tag artifact. */
export async function aiRemoveThumbnailArtifact(
  productId: number,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  try {
    const res = await regenerateProposalWithAiCleanup(productId, "artifact");
    if (res.ok) revalidateThumbnailSurfaces(productId);
    return res;
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Tag removal failed.",
    };
  }
}

/** Remove the background of a proposal (segmentation) and re-center on white. */
export async function removeThumbnailBackground(
  productId: number,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  try {
    const res = await removeBackgroundProposal(productId);
    if (res.ok) revalidateThumbnailSurfaces(productId);
    return res;
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Background removal failed.",
    };
  }
}

/** Re-crop a proposal to the selected region and re-center it on white. */
export async function adjustThumbnailCrop(
  productId: number,
  rect: CropRect,
): Promise<ActionResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized." };
  }
  try {
    const res = await recropProposal(productId, rect);
    if (res.ok) revalidateThumbnailSurfaces(productId);
    return res;
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Adjust failed.",
    };
  }
}

export type BulkResult = ActionResult & {
  processed: number;
  published?: number;
};

/** Approve a set of proposals (non-proposed ids are skipped). */
export async function bulkApproveThumbnails(
  ids: number[],
  publish = false,
): Promise<BulkResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", processed: 0, published: 0 };
  }
  const { processed, published } = await approveProposals(ids, {
    publish: publish === true,
  });
  if (processed > 0) {
    await revalidateCatalog();
    revalidatePath("/admin/products/thumbnails");
  }
  return {
    ok: true,
    processed,
    published,
    message:
      published > 0
        ? `Approved ${processed} · published ${published} draft${published === 1 ? "" : "s"}.`
        : `Approved ${processed}.`,
  };
}

/** Flag or skip a set of proposals. */
export async function bulkDecideThumbnails(
  ids: number[],
  decision: "flagged" | "skipped",
): Promise<BulkResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", processed: 0 };
  }
  const { processed } = await decideProposals(ids, decision);
  if (processed > 0) revalidatePath("/admin/products/thumbnails");
  return { ok: true, processed, message: `Updated ${processed}.` };
}

/** Regenerate a set of products in parallel (bounded server-side). */
export async function bulkRegenerateThumbnails(
  ids: number[],
): Promise<BulkResult> {
  if (!(await requireAdmin(await headers()))) {
    return { ok: false, message: "Not authorized.", processed: 0 };
  }
  try {
    const { processed, failed, firstFailure } =
      await regenerateProposalsWithAiCleanup(ids);
    revalidatePath("/admin/products/thumbnails");
    // Report as OK so the client's chunk loop continues through a batch where
    // some products can't succeed, but name what went wrong on the rest.
    return {
      ok: true,
      processed,
      message:
        failed > 0
          ? `Regenerated ${processed}, ${failed} failed. ${firstFailure ?? ""}`.trim()
          : `Regenerated ${processed}.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Bulk regenerate failed.",
      processed: 0,
    };
  }
}
