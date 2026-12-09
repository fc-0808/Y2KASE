import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cache as reactCache } from "react";
import { db, isDbConfigured } from "@/lib/db";
import { CACHE_TAGS, cachedCatalogRead, productCacheTag } from "@/lib/cache";
import {
  collections,
  products,
  productCollections,
  productImages,
  thumbnailProposals,
} from "@/lib/db/schema";
import type { ProductWithRelations } from "@/lib/db/schema";
import { getCatalogCacheSignature } from "@/lib/catalog/cache-signature";
import { listingEntryPrice, normalizeCustomStyles } from "@/lib/catalog/custom-styles";
import { merchandiseCollectionRail } from "@/lib/catalog/rail-mix";
import { productTypeLabel } from "@/lib/catalog/product-types";
import {
  offeredCompatibilityValues,
  offeredPriceValues,
} from "@/lib/catalog/offered-options";
import { MAGSAFE_TAG } from "@/lib/catalog/magsafe";
import { MAGNETIC_RING_TAG } from "@/lib/catalog/magnetic-ring";
import {
  deviceProductTypes,
  rollupDeviceCounts,
} from "@/lib/catalog/devices";
import {
  COLOR_FAMILY_SLUGS,
  isColorFamilySlug,
  type ColorFamilySlug,
} from "@/lib/catalog/colors";
import {
  MOTIF_FAMILY_SLUGS,
  isMotifFamilySlug,
  type MotifFamilySlug,
} from "@/lib/catalog/motifs";
import { resolveCollectionFilterIds } from "@/lib/collections";
import { getReviewSummaries } from "@/lib/reviews";
import type { SortValue } from "@/lib/catalog/params";
import { canonicalizePublicR2Url } from "@/lib/catalog/r2-public";
import { compareProductsByUpload } from "@/lib/admin/upload-date";

/**
 * The "from" price shown on listing cards / rails.
 *
 * iPhone cases are priced LIVE by Style (see `@/lib/pricing`), so their entry
 * price is the canonical base ("Case Only") from the pricing table — NOT the
 * value stored on `products.price` (which is only a snapshot from ingest time).
 * Deriving it here keeps every card in lock-step with the product page and the
 * cart without needing a DB backfill. Magnetic grips use that same iPhone case
 * price. All other product types keep their stored price, which is authoritative
 * for them (and honours per-product overrides).
 */
function listingPriceFor(
  productType: string,
  storedPrice: string,
  currency: string,
  customStyles?: unknown,
  stylePrices?: unknown,
): string {
  return listingEntryPrice({
    productType,
    storedPrice,
    currency,
    customStyles: Array.isArray(customStyles) ? customStyles : [],
    stylePrices,
  }).toFixed(2);
}

/** Attach published-review summaries to a list of products for card star ratings. */
async function withRatings(
  items: ProductListItem[],
): Promise<ProductListItem[]> {
  if (items.length === 0) return items;
  const summaries = await getReviewSummaries(items.map((i) => i.id));
  return items.map((i) => {
    const s = summaries.get(i.id);
    return s && s.count > 0 ? { ...i, rating: s } : i;
  });
}

export type ProductListItem = {
  id: number;
  slug: string;
  title: string;
  price: string;
  compareAtPrice: string | null;
  currency: string;
  tags: string[];
  featured: boolean;
  imageUrl: string | null;
  /**
   * Product type id (`iphone_case`, `airpod_case`, …). Optional so stale
   * client caches (recently viewed) still render a card.
   */
  productType?: string;
  /** Published-review summary, attached for listing-card star ratings. */
  rating?: { count: number; average: number };
};

const PAGE_SIZE = 24;

/**
 * Tag that marks a product as MagSafe-compatible — the single source of truth
 * for the MagSafe facet. Owned by `@/lib/catalog/magsafe`, which is also the
 * only place allowed to apply it; re-exported here for storefront callers.
 */
export { MAGSAFE_TAG };

export type ProductQuery = {
  search?: string;
  tag?: string;
  /** Device taxonomy id, e.g. "iphone" — maps to one or more product types. */
  device?: string;
  /** Collection slug — matches the collection and all of its descendants. */
  collection?: string;
  /**
   * Brand facet: collection slugs OR-ed together, each matching its own subtree
   * (so "Sanrio" includes Kuromi). Separate from {@link ProductQuery.collection}
   * because they answer different questions — `collection` is the browse
   * context a shopper arrived in, `brands` is a multi-select narrowing applied
   * on top of it — and the two AND together.
   */
  brands?: string[];
  /**
   * Color facet: canonical families OR-ed together (`pink` OR `blue`). Empty /
   * omitted means any colour. Closed vocabulary — see `@/lib/catalog/colors`.
   */
  colors?: ColorFamilySlug[];
  /**
   * Motif facet: canonical families OR-ed together (`puppy` OR `clouds`).
   * Empty / omitted means any motif. Closed vocabulary — see
   * `@/lib/catalog/motifs`.
   */
  motifs?: MotifFamilySlug[];
  /**
   * MagSafe compatibility facet: `true` = MagSafe only, `false` = non-MagSafe
   * only, `undefined` = no filter. Modelled as a tri-state boolean rather than
   * a tag string so the negated ("Non-MagSafe") case is expressible.
   */
  magsafe?: boolean;
  /** Raised ring grip. `true` keeps those cases; omitted means either. */
  ring?: boolean;
  page?: number;
  sort?: SortValue;
};

export type ProductPage = {
  items: ProductListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type CatalogPage = ProductPage & {
  facetCounts: CatalogFacetCounts;
};

function normalizeProductQuery(query: ProductQuery): ProductQuery {
  const page = Math.min(
    1_000,
    Math.max(1, Math.trunc(Number.isFinite(query.page) ? (query.page ?? 1) : 1)),
  );
  const brands = query.brands
    ? [...new Set(query.brands.filter(Boolean))].sort().slice(0, 24)
    : undefined;
  const colorSet = new Set(
    (query.colors ?? []).filter(isColorFamilySlug),
  );
  const colors = COLOR_FAMILY_SLUGS.filter((slug) => colorSet.has(slug));
  const motifSet = new Set((query.motifs ?? []).filter(isMotifFamilySlug));
  const motifs = MOTIF_FAMILY_SLUGS.filter((slug) => motifSet.has(slug));
  const search = query.search?.trim().replace(/\s+/g, " ").slice(0, 120);

  return {
    ...(search ? { search } : {}),
    ...(query.tag ? { tag: query.tag } : {}),
    ...(query.device ? { device: query.device } : {}),
    ...(query.collection ? { collection: query.collection } : {}),
    ...(brands && brands.length > 0 ? { brands } : {}),
    ...(colors.length > 0 ? { colors } : {}),
    ...(motifs.length > 0 ? { motifs } : {}),
    ...(query.magsafe !== undefined ? { magsafe: query.magsafe } : {}),
    ...(query.ring ? { ring: true } : {}),
    page,
    sort: query.sort ?? "newest",
  };
}

/**
 * Whether a listing query is allowed to occupy durable Data Cache (ISR writes).
 *
 * Canonical page-1 listings (`/products`, `/collections/{slug}`,
 * `/devices/{id}`) are a finite key space. Color/motif/MagSafe/page/sort
 * combos are crawler-generated and must stay ephemeral CDN-only.
 */
export function isDurableCatalogQuery(query: ProductQuery): boolean {
  if (query.search) return false;
  if ((query.page ?? 1) !== 1) return false;
  if (query.sort && query.sort !== "newest") return false;
  if (query.tag) return false;
  if (query.magsafe !== undefined) return false;
  if (query.ring) return false;
  if ((query.brands?.length ?? 0) > 0) return false;
  if ((query.colors?.length ?? 0) > 0) return false;
  if ((query.motifs?.length ?? 0) > 0) return false;
  return [query.collection, query.device].filter(Boolean).length <= 1;
}

function normalizeSlugs(slugs: string[] | undefined): string[] | undefined {
  return slugs === undefined
    ? undefined
    : [...new Set(slugs.filter(Boolean))].sort();
}

/** `products.id IN (…)` for membership in any of these collections' subtrees. */
async function collectionMembership(slugs: string[]): Promise<SQL> {
  const collectionIds = await resolveCollectionFilterIds(slugs);
  // Unknown/empty collection → no matches rather than the whole catalog.
  if (collectionIds.length === 0) return sql`false`;
  return inArray(
    products.id,
    db
      .select({ id: productCollections.productId })
      .from(productCollections)
      .where(inArray(productCollections.collectionId, collectionIds)),
  );
}

/**
 * Build the WHERE conjuncts for a catalog query.
 *
 * `omit` drops one facet from the set. That is what makes the facet counts
 * *contextual without being self-defeating*: the number beside "MagSafe" has to
 * answer "how many would I get if I picked this?", which means every other
 * active filter applies but the compatibility facet itself does not. Counting a
 * facet against its own selection would just report the current result size
 * next to one option and zero next to the rest.
 */
async function catalogFilters(
  query: ProductQuery,
  omit?: "magsafe" | "brands" | "colors" | "motifs" | "device",
): Promise<SQL[]> {
  const filters: SQL[] = [eq(products.status, "active")];

  if (query.search) {
    filters.push(
      or(
        ilike(products.title, `%${query.search}%`),
        ilike(products.description, `%${query.search}%`),
      )!,
    );
  }
  if (query.tag) {
    filters.push(sql`${query.tag} = ANY(${products.tags})`);
  }

  // MagSafe facet. `tags` is NOT NULL DEFAULT '{}', so the negated form is safe
  // — there are no NULL arrays that would silently drop out of `NOT (… = ANY)`.
  if (omit !== "magsafe" && query.magsafe !== undefined) {
    filters.push(
      query.magsafe
        ? sql`${MAGSAFE_TAG} = ANY(${products.tags})`
        : sql`NOT (${MAGSAFE_TAG} = ANY(${products.tags}))`,
    );
  }
  // Ring grip is the raised holder on a MagSafe case. Counted with MagSafe,
  // so picking one option in that menu does not zero the others.
  if (omit !== "magsafe" && query.ring) {
    filters.push(sql`${MAGNETIC_RING_TAG} = ANY(${products.tags})`);
  }

  // Device filter → restrict to the device's product type(s).
  if (omit !== "device" && query.device) {
    const types = deviceProductTypes(query.device);
    if (types && types.length > 0) {
      filters.push(inArray(products.productType, types));
    }
  }

  // Collection filter → product must belong to the collection or a descendant.
  if (query.collection) {
    filters.push(await collectionMembership([query.collection]));
  }

  // Brand facet → product must belong to ANY of the selected brands' subtrees.
  if (omit !== "brands" && query.brands && query.brands.length > 0) {
    filters.push(await collectionMembership(query.brands));
  }

  // Color facet → product must carry ANY of the selected families.
  if (omit !== "colors" && query.colors && query.colors.length > 0) {
    filters.push(colorsOverlap(query.colors));
  }

  if (omit !== "motifs" && query.motifs && query.motifs.length > 0) {
    filters.push(motifsOverlap(query.motifs));
  }

  return filters;
}

/** `colors && ARRAY['pink','blue']` — OR within the facet. */
function colorsOverlap(selected: readonly string[]): SQL {
  return sql`${products.colors} && ARRAY[${sql.join(
    selected.map((slug) => sql`${slug}`),
    sql`, `,
  )}]::text[]`;
}

function motifsOverlap(selected: readonly string[]): SQL {
  return sql`${products.motifs} && ARRAY[${sql.join(
    selected.map((slug) => sql`${slug}`),
    sql`, `,
  )}]::text[]`;
}

export async function getProducts(query: ProductQuery = {}): Promise<ProductPage> {
  const normalized = normalizeProductQuery(query);
  if (!isDbConfigured()) {
    return Promise.resolve({
      items: [],
      total: 0,
      page: normalized.page ?? 1,
      pageSize: PAGE_SIZE,
    });
  }
  if (!isDurableCatalogQuery(normalized)) return computeProducts(normalized);
  return getProductsCached(await getCatalogCacheSignature(), normalized);
}

const getProductsCached = cachedCatalogRead(
  async function productsForSignature(signature: string, query: ProductQuery) {
    void signature;
    return computeProducts(query);
  },
  // v2: default sort now leads with curated bestsellers — bump so stale v1
  // entries (newest-only order) don't linger for the revalidate window.
  // v3: custom variation "from" prices on listing cards. Bump so a
  // named-product listing cannot keep advertising Case Only from v2 cache.
  // v8: catalog signature, shared with the nav counts. v7 could keep serving
  // a collection total from before products were filed into it.
  ["catalog-product-page-v8"],
  {
    tags: [CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.reviews],
  },
);

async function computeProductsByListingPrice(
  sort: "price-asc" | "price-desc",
  where: SQL | undefined,
  page: number,
  offset: number,
): Promise<ProductPage> {
  const priced = await db
    .select({
      id: products.id,
      price: products.price,
      currency: products.currency,
      productType: products.productType,
      customStyles: products.customStyles,
      stylePrices: products.stylePrices,
    })
    .from(products)
    .where(where);

  const direction = sort === "price-asc" ? 1 : -1;
  priced.sort((a, b) => {
    const pa = Number(
      listingPriceFor(
        a.productType,
        a.price,
        a.currency,
        a.customStyles,
        a.stylePrices,
      ),
    );
    const pb = Number(
      listingPriceFor(
        b.productType,
        b.price,
        b.currency,
        b.customStyles,
        b.stylePrices,
      ),
    );
    if (pa !== pb) return (pa - pb) * direction;
    return a.id - b.id;
  });

  const pageIds = priced.slice(offset, offset + PAGE_SIZE).map((row) => row.id);
  const rows = pageIds.length
    ? await db.query.products.findMany({
        where: inArray(products.id, pageIds),
        with: {
          images: {
            orderBy: (img, { asc }) => asc(img.position),
            limit: 1,
          },
        },
      })
    : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const items = pageIds.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toListItem(row)] : [];
  });

  return {
    items: await withRatings(items),
    total: priced.length,
    page,
    pageSize: PAGE_SIZE,
  };
}

/** Prior mean and how many reviews it is worth. One 5-star does not lead. */
const RATING_PRIOR = 4;
const RATING_PRIOR_WEIGHT = 5;

function ratingScoreSql(): SQL {
  // Raw SQL on purpose. The relational query rewrites Drizzle column
  // objects onto the products alias, which turned reviews.rating into
  // products.rating and failed the whole catalog.
  return sql.raw(`(
    select (coalesce(sum(r.rating), 0) + ${RATING_PRIOR} * ${RATING_PRIOR_WEIGHT})::float
         / (count(*) + ${RATING_PRIOR_WEIGHT})
    from reviews r
    where r.product_id = products.id
      and r.status = 'published'
  )`);
}

function ratingCountSql(): SQL {
  return sql.raw(`(
    select count(*)
    from reviews r
    where r.product_id = products.id
      and r.status = 'published'
  )`);
}

async function computeProducts(query: ProductQuery): Promise<ProductPage> {
  const page = Math.max(1, query.page ?? 1);
  const offset = (page - 1) * PAGE_SIZE;

  const where = and(...(await catalogFilters(query)));

  // Price sorts follow the "from" price on the card. `products.price` is only
  // the ingest snapshot; Case Only overrides and the live Style table can
  // advertise a different number, and sorting the column puts a $34.99 card
  // ahead of a $24.99 one.
  if (query.sort === "price-asc" || query.sort === "price-desc") {
    return computeProductsByListingPrice(query.sort, where, page, offset);
  }

  // Default ("newest") sort leads with the curated bestsellers, in their
  // merchandised order, before falling back to newest-first — the catalog
  // should open on the products the store is actively pushing, not bury them
  // wherever they happen to land by upload date. "new" is upload date only.
  // "rating" uses a prior so a single five-star review cannot outrank a
  // case that many buyers scored well.
  const orderBy =
    query.sort === "new"
      ? desc(products.createdAt)
      : query.sort === "rating"
        ? sql`${ratingScoreSql()} desc, ${ratingCountSql()} desc, ${products.featured} desc, ${products.createdAt} desc`
        : sql`${products.featured} desc, ${products.featuredPosition} asc, ${products.createdAt} desc`;

  const [rows, [{ count }]] = await Promise.all([
    db.query.products.findMany({
      where,
      orderBy,
      limit: PAGE_SIZE,
      offset,
      with: {
        images: {
          orderBy: (img, { asc }) => asc(img.position),
          limit: 1,
        },
      },
    }),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(products)
      .where(where),
  ]);

  const items: ProductListItem[] = rows.map(toListItem);

  return {
    items: await withRatings(items),
    total: count,
    page,
    pageSize: PAGE_SIZE,
  };
}

/**
 * How many products each unselected facet option would return, given every
 * *other* filter the shopper has already applied.
 *
 * Showing these turns the filter bar from a set of guesses into a map of the
 * catalog: an option annotated "0" is visibly a dead end before it is clicked,
 * which is the single biggest usability difference between a real faceted
 * search and a row of links.
 */
export type CatalogFacetCounts = {
  /** Compatibility facet, counted with every filter EXCEPT compatibility. */
  magsafe: { on: number; off: number; ring: number };
  /** Brand slug → count, with every filter EXCEPT the brand facet. */
  brands: Record<string, number>;
  /** Color family slug → count, with every filter EXCEPT the color facet. */
  colors: Record<string, number>;
  /** Motif family slug → count, with every filter EXCEPT the motif facet. */
  motifs: Record<string, number>;
  /** Device id → count, with every filter EXCEPT the device facet. */
  devices: Record<string, number>;
};

const EMPTY_FACET_COUNTS: CatalogFacetCounts = {
  magsafe: { on: 0, off: 0, ring: 0 },
  brands: {},
  colors: {},
  motifs: {},
  devices: {},
};

/**
 * @param facetSlugs Count these exact collections instead of rolling every
 * membership up to its brand root. A collection landing page offers its own
 * children as the subtree facet, and those need counts of their own — rolled up
 * they would every one of them report the parent's total.
 * @param alsoCountSlugs Extra collection slugs to count alongside brand roots
 * (character children on `/products`). Merged into the same map so the facet
 * UI can read parent and child counts from one object.
 */
export async function getCatalogFacetCounts(
  query: ProductQuery = {},
  facetSlugs?: string[],
  alsoCountSlugs?: string[],
): Promise<CatalogFacetCounts> {
  if (!isDbConfigured()) return EMPTY_FACET_COUNTS;
  return computeCatalogFacetCounts(
    normalizeProductQuery(query),
    normalizeSlugs(facetSlugs),
    normalizeSlugs(alsoCountSlugs),
  );
}

/**
 * Products and contextual facet counts share one cache entry so a warm catalog
 * navigation performs one Data Cache read instead of repeating Neon queries.
 * Only canonical page-1 listings occupy durable cache — see
 * {@link isDurableCatalogQuery}. Facet combos stay on the free CDN layer.
 */
export async function getCatalogPage(
  query: ProductQuery = {},
  facetSlugs?: string[],
  alsoCountSlugs?: string[],
): Promise<CatalogPage> {
  const normalized = normalizeProductQuery(query);
  const normalizedFacetSlugs = normalizeSlugs(facetSlugs);
  const normalizedAlsoCountSlugs = normalizeSlugs(alsoCountSlugs);

  if (!isDbConfigured()) {
    return Promise.resolve({
      items: [],
      total: 0,
      page: normalized.page ?? 1,
      pageSize: PAGE_SIZE,
      facetCounts: EMPTY_FACET_COUNTS,
    });
  }

  if (!isDurableCatalogQuery(normalized)) {
    return computeCatalogPage(
      normalized,
      normalizedFacetSlugs,
      normalizedAlsoCountSlugs,
    );
  }
  return getCatalogPageCached(
    await getCatalogCacheSignature(),
    normalized,
    normalizedFacetSlugs,
    normalizedAlsoCountSlugs,
  );
}

const getCatalogPageCached = cachedCatalogRead(
  async function catalogPageForSignature(
    signature: string,
    query: ProductQuery,
    facetSlugs?: string[],
    alsoCountSlugs?: string[],
  ) {
    void signature;
    return computeCatalogPage(query, facetSlugs, alsoCountSlugs);
  },
  // v2: see getProductsCached — same default-sort change, same reason to bump.
  // v8: same catalog signature as the nav. v7 is how /collections/miffy kept
  // saying 34 after the menu had already counted the two newer cases.
  ["catalog-page-with-facets-v8"],
  {
    tags: [CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.reviews],
  },
);

async function computeCatalogPage(
  query: ProductQuery,
  facetSlugs?: string[],
  alsoCountSlugs?: string[],
): Promise<CatalogPage> {
  const [productPage, facetCounts] = await Promise.all([
    computeProducts(query),
    computeCatalogFacetCounts(query, facetSlugs, alsoCountSlugs),
  ]);
  return { ...productPage, facetCounts };
}

async function computeCatalogFacetCounts(
  query: ProductQuery,
  facetSlugs?: string[],
  alsoCountSlugs?: string[],
): Promise<CatalogFacetCounts> {
  const [magsafe, brands, extras, colors, motifs, devices] = await Promise.all([
    countCompatibilityFacet(query),
    facetSlugs
      ? countCollectionFacet(query, facetSlugs)
      : countBrandFacet(query),
    !facetSlugs && alsoCountSlugs && alsoCountSlugs.length > 0
      ? countCollectionFacet(query, alsoCountSlugs)
      : Promise.resolve({} as Record<string, number>),
    countColorFacet(query),
    countMotifFacet(query),
    countDeviceFacet(query),
  ]);
  return { magsafe, brands: { ...brands, ...extras }, colors, motifs, devices };
}

/** Both halves of the compatibility facet from one aggregate scan. */
async function countCompatibilityFacet(
  query: ProductQuery,
): Promise<CatalogFacetCounts["magsafe"]> {
  const [row] = await db
    .select({
      on: sql<number>`count(*) filter (where ${MAGSAFE_TAG} = any(${products.tags}))::int`,
      off: sql<number>`count(*) filter (where not (${MAGSAFE_TAG} = any(${products.tags})))::int`,
      ring: sql<number>`count(*) filter (where ${MAGNETIC_RING_TAG} = any(${products.tags}))::int`,
    })
    .from(products)
    .where(and(...(await catalogFilters(query, "magsafe"))));
  return { on: row?.on ?? 0, off: row?.off ?? 0, ring: row?.ring ?? 0 };
}

/** Per-family counts from one aggregate scan, ignoring the color facet itself. */
async function countColorFacet(
  query: ProductQuery,
): Promise<Record<string, number>> {
  const columns = Object.fromEntries(
    COLOR_FAMILY_SLUGS.map((slug) => [
      slug,
      sql<number>`count(*) filter (where ${slug} = any(${products.colors}))::int`,
    ]),
  ) as Record<ColorFamilySlug, ReturnType<typeof sql<number>>>;

  const [row] = await db
    .select(columns)
    .from(products)
    .where(and(...(await catalogFilters(query, "colors"))));

  const counts: Record<string, number> = {};
  for (const slug of COLOR_FAMILY_SLUGS) {
    counts[slug] = row?.[slug] ?? 0;
  }
  return counts;
}

async function countMotifFacet(
  query: ProductQuery,
): Promise<Record<string, number>> {
  const columns = Object.fromEntries(
    MOTIF_FAMILY_SLUGS.map((slug) => [
      slug,
      sql<number>`count(*) filter (where ${slug} = any(${products.motifs}))::int`,
    ]),
  ) as Record<MotifFamilySlug, ReturnType<typeof sql<number>>>;

  const [row] = await db
    .select(columns)
    .from(products)
    .where(and(...(await catalogFilters(query, "motifs"))));

  const counts: Record<string, number> = {};
  for (const slug of MOTIF_FAMILY_SLUGS) {
    counts[slug] = row?.[slug] ?? 0;
  }
  return counts;
}

/** Per-device counts from one grouped scan, ignoring the device facet itself. */
async function countDeviceFacet(
  query: ProductQuery,
): Promise<Record<string, number>> {
  const rows = await db
    .select({
      productType: products.productType,
      count: sql<number>`count(*)::int`,
    })
    .from(products)
    .where(and(...(await catalogFilters(query, "device"))))
    .groupBy(products.productType);

  return rollupDeviceCounts(rows);
}

/**
 * Per-brand counts, rolled up from character nodes to the brand they belong to.
 *
 * The taxonomy is exactly two levels deep — a `brand` root with `character`
 * children, enforced on both the seed path and the admin's create path — so a
 * membership's brand is `coalesce(parent_id, id)`, and `root.kind = 'brand'`
 * discards genre/feature memberships. `count(distinct …)` is load-bearing:
 * products are filed into both the character and its ancestor, so a Hello Kitty
 * case appears twice under Sanrio and must still count once.
 */
async function countBrandFacet(
  query: ProductQuery,
): Promise<Record<string, number>> {
  // Aliased so the outer join can't be confused with the `product_collections`
  // subquery that a collection/brand filter may already have put in the WHERE.
  const membership = alias(productCollections, "membership");
  const node = alias(collections, "node");
  const root = alias(collections, "root");

  const rows = await db
    .select({
      slug: root.slug,
      count: sql<number>`count(distinct ${membership.productId})::int`,
    })
    .from(membership)
    .innerJoin(products, eq(products.id, membership.productId))
    .innerJoin(node, eq(node.id, membership.collectionId))
    .innerJoin(root, eq(root.id, sql`coalesce(${node.parentId}, ${node.id})`))
    .where(
      and(
        eq(root.kind, "brand"),
        eq(root.status, "active"),
        ...(await catalogFilters(query, "brands")),
      ),
    )
    .groupBy(root.slug);

  return Object.fromEntries(rows.map((row) => [row.slug, row.count]));
}

/**
 * Counts for a named set of collections, each on its own.
 *
 * Counts *direct* membership, which is exact for the leaf nodes this is used
 * with. The taxonomy is two levels deep, so a collection's children have no
 * descendants of their own to inherit products from — the same guarantee
 * `countBrandFacet` leans on from the other end. Pass a slug that does have
 * children and you would undercount it by whatever is filed only beneath them.
 */
async function countCollectionFacet(
  query: ProductQuery,
  slugs: string[],
): Promise<Record<string, number>> {
  if (slugs.length === 0) return {};

  // Aliased for the same reason as `countBrandFacet`: a collection or brand
  // filter may already have put a `product_collections` subquery in the WHERE.
  const membership = alias(productCollections, "membership");
  const node = alias(collections, "node");

  const rows = await db
    .select({
      slug: node.slug,
      count: sql<number>`count(distinct ${membership.productId})::int`,
    })
    .from(membership)
    .innerJoin(products, eq(products.id, membership.productId))
    .innerJoin(node, eq(node.id, membership.collectionId))
    .where(
      and(
        inArray(node.slug, slugs),
        eq(node.status, "active"),
        ...(await catalogFilters(query, "brands")),
      ),
    )
    .groupBy(node.slug);

  return Object.fromEntries(rows.map((row) => [row.slug, row.count]));
}

/** Live product counts for the two MagSafe compatibility facets. */
export type MagsafeFacetCounts = {
  /** Active products carrying the `magsafe` tag. */
  magsafe: number;
  /** Active products without it. */
  nonMagsafe: number;
};

/**
 * Product counts for the MagSafe / Non-MagSafe browse facets.
 *
 * MagSafe compatibility is the storefront's primary categorisation axis, so the
 * /collections index shows a live count beside each facet instead of sending
 * shoppers into a page whose size they can't predict. Both halves come back
 * from one aggregate scan rather than two round-trips, and the result is tagged
 * so an admin MagSafe decision surfaces immediately instead of waiting out a
 * time-based ISR window.
 */
export function getMagsafeFacetCounts(): Promise<MagsafeFacetCounts> {
  if (!isDbConfigured()) return Promise.resolve({ magsafe: 0, nonMagsafe: 0 });
  return getMagsafeFacetCountsCached();
}

const getMagsafeFacetCountsCached = cachedCatalogRead(
  computeMagsafeFacetCounts,
  ["magsafe-facet-counts"],
  { tags: [CACHE_TAGS.products] },
);

async function computeMagsafeFacetCounts(): Promise<MagsafeFacetCounts> {
  // `tags` is NOT NULL DEFAULT '{}', so the negated half is exhaustive: the two
  // counts always sum to the active catalog, exactly like the `magsafe` filter
  // in `getProducts` above.
  const [row] = await db
    .select({
      magsafe:
        sql<number>`count(*) filter (where ${MAGSAFE_TAG} = any(${products.tags}))::int`,
      nonMagsafe:
        sql<number>`count(*) filter (where not (${MAGSAFE_TAG} = any(${products.tags})))::int`,
    })
    .from(products)
    .where(eq(products.status, "active"));

  return { magsafe: row?.magsafe ?? 0, nonMagsafe: row?.nonMagsafe ?? 0 };
}

/**
 * Live product counts per device, for surfaces that need the mix without the
 * rest of the catalog facets (the /collections index device pills).
 */
export function getDeviceFacetCounts(): Promise<Record<string, number>> {
  if (!isDbConfigured()) return Promise.resolve({});
  return getDeviceFacetCountsCached();
}

const getDeviceFacetCountsCached = cachedCatalogRead(
  computeDeviceFacetCounts,
  // v2 drops the production entry that still said iPhone Duo had no stock,
  // which kept its cover in the Soon row after the cases were published.
  ["device-facet-counts-v2"],
  { tags: [CACHE_TAGS.products] },
);

async function computeDeviceFacetCounts(): Promise<Record<string, number>> {
  const rows = await db
    .select({
      productType: products.productType,
      count: sql<number>`count(*)::int`,
    })
    .from(products)
    .where(eq(products.status, "active"))
    .groupBy(products.productType);

  return rollupDeviceCounts(rows);
}

/**
 * Device mix inside one collection. Collection titles need this ("iPhone cases"
 * vs "phone cases") and used to load the whole listing — products, ratings,
 * and every other facet — just to read the device column.
 */
export function getCollectionDeviceCounts(
  slug: string,
): Promise<Record<string, number>> {
  if (!isDbConfigured()) return Promise.resolve({});
  return getCollectionDeviceCountsCached(slug);
}

const getCollectionDeviceCountsCached = cachedCatalogRead(
  computeCollectionDeviceCounts,
  ["collection-device-counts-v1"],
  { tags: [CACHE_TAGS.products, CACHE_TAGS.collections] },
);

async function computeCollectionDeviceCounts(
  slug: string,
): Promise<Record<string, number>> {
  return countDeviceFacet({ collection: slug, page: 1, sort: "newest" });
}

/**
 * Uncurated fill for a brand-new store. Once anything is featured, the
 * homepage shows the full hand-picked set instead (see
 * {@link FEATURED_CURATED_LIMIT}).
 */
const FEATURED_FALLBACK_LIMIT = 8;

/**
 * Every product pinned in Bestsellers admin, in merchandised order. Matches
 * {@link getBestsellers} so a pick that appears in the editor also appears
 * on the homepage. The mosaic is 5-up on desktop; this cap only stops a
 * mistaken "feature everything" from turning the rail into the whole catalog.
 */
const FEATURED_CURATED_LIMIT = 100;

/**
 * Featured (or newest-as-fallback) products for the homepage "Bestsellers"
 * rail. The homepage is the highest-traffic, most cache-worthy surface, and
 * this result only changes when the catalog or its reviews do — so it is served
 * from the Data Cache and invalidated by tag from admin mutations.
 *
 * `limit` sizes only the uncurated fallback. The curated set ignores it.
 */
export function getFeaturedProducts(
  limit = FEATURED_FALLBACK_LIMIT,
): Promise<ProductListItem[]> {
  if (!isDbConfigured()) return Promise.resolve([]);
  return getFeaturedProductsCached(limit);
}

const getFeaturedProductsCached = cachedCatalogRead(
  computeFeaturedProducts,
  // v2: the rail returns every curated bestseller. v1 cached a hard cap of 8,
  // which hid anything an operator added past that.
  // v3: retired handles must not stay in the homepage rail after a move.
  ["featured-products-v3"],
  { tags: [CACHE_TAGS.products, CACHE_TAGS.reviews] },
);

async function computeFeaturedProducts(
  limit: number,
): Promise<ProductListItem[]> {
  // Hand-curated bestsellers: featured products in their merchandised order.
  // This is intentionally STABLE — it never changes when new products are
  // uploaded; only an operator editing the Bestsellers admin changes it.
  const rows = await db.query.products.findMany({
    where: and(eq(products.status, "active"), eq(products.featured, true)),
    orderBy: (p, { asc, desc }) => [asc(p.featuredPosition), desc(p.createdAt)],
    limit: FEATURED_CURATED_LIMIT,
    with: {
      images: {
        orderBy: (img, { asc }) => asc(img.position),
        limit: 1,
      },
    },
  });

  if (rows.length > 0) {
    return withRatings(rows.map(toListItem));
  }

  // Fallback ONLY when nothing has been curated yet (fresh store): show the
  // newest products so the rail isn't empty. Once anything is featured, the
  // curated set above wins and uploads no longer reshuffle the homepage.
  const fallback = await db.query.products.findMany({
    where: eq(products.status, "active"),
    orderBy: desc(products.createdAt),
    limit,
    with: {
      images: {
        orderBy: (img, { asc }) => asc(img.position),
        limit: 1,
      },
    },
  });
  return withRatings(fallback.map(toListItem));
}

/**
 * Products for a homepage collection rail (e.g. Sanrio, Hello Kitty).
 *
 * Editorial, not "newest arrivals". A purpose-built cached read that
 * stratifies by `productType` so a bulk upload of AirPods (or any later line)
 * cannot hide the other types that collection already sells — see
 * {@link merchandiseCollectionRail}. Unlike {@link getProducts} it skips the
 * `count(*)` total (rails never paginate). Tagged so admin catalog/membership
 * edits invalidate it on demand.
 */
export function getCollectionRail(
  slug: string,
  limit = 24,
): Promise<ProductListItem[]> {
  if (!isDbConfigured()) return Promise.resolve([]);
  return getCollectionRailCached(slug, limit);
}

const getCollectionRailCached = cachedCatalogRead(
  computeCollectionRail,
  // v2: type-diverse merchandising. v1 ordered by createdAt and a Tuesday
  // AirPods upload painted every homepage rail AirPods-only for the hour.
  // v3: retired handles must not stay in the homepage rails after a move.
  ["collection-rail-v3"],
  {
    tags: [CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.reviews],
  },
);

async function computeCollectionRail(
  slug: string,
  limit: number,
): Promise<ProductListItem[]> {
  const collectionIds = await resolveCollectionFilterIds(slug);
  if (collectionIds.length === 0) return [];

  const membership = db
    .select({ id: productCollections.productId })
    .from(productCollections)
    .where(inArray(productCollections.collectionId, collectionIds));

  // Skinny candidate set: every imaged active member, not the newest `limit`
  // rows. The mixer needs true per-type counts to allocate fairly; a window
  // of "latest 24" is exactly how one upload swallowed the rail.
  const candidates = await db
    .select({
      id: products.id,
      productType: products.productType,
      featured: products.featured,
      featuredPosition: products.featuredPosition,
      createdAt: products.createdAt,
    })
    .from(products)
    .where(
      and(
        eq(products.status, "active"),
        inArray(products.id, membership),
        sql`exists (select 1 from ${productImages} where ${productImages.productId} = ${products.id})`,
      ),
    );

  const picked = merchandiseCollectionRail(candidates, { limit });
  if (picked.length === 0) return [];

  const rows = await db.query.products.findMany({
    where: inArray(
      products.id,
      picked.map((item) => item.id),
    ),
    with: {
      images: { orderBy: (img, { asc }) => asc(img.position), limit: 1 },
    },
  });

  const byId = new Map(rows.map((row) => [row.id, row]));
  const items: ProductListItem[] = [];
  for (const pick of picked) {
    const row = byId.get(pick.id);
    if (!row) continue;
    items.push(toListItem(row));
  }

  return withRatings(items);
}

/** One catalog page. Enough to fill the rail after dropping cases already opened. */
const CHARACTER_DEVICE_POOL = 24;

const getCharacterDeviceProductsCached = cachedCatalogRead(
  async function characterDeviceProducts(
    signature: string,
    collection: string,
    device: string,
  ): Promise<ProductListItem[]> {
    void signature;
    const page = await getProducts({ collection, device, page: 1 });
    return page.items.slice(0, CHARACTER_DEVICE_POOL);
  },
  ["character-device-products-v1"],
  {
    tags: [CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.reviews],
  },
);

/**
 * Featured-first cases in one character shop for one device. An unknown device
 * returns nothing rather than every mould in that shop.
 */
export async function getCharacterDeviceProducts(
  collection: string,
  device: string,
): Promise<ProductListItem[]> {
  if (!isDbConfigured()) return [];
  if (!deviceProductTypes(device)?.length) return [];
  return getCharacterDeviceProductsCached(
    await getCatalogCacheSignature(),
    collection,
    device,
  );
}

/**
 * The crawlable "You may also like" list. Same character or brand first, then
 * other branded products, always for the device on the page. Originals,
 * genre-only cases, and other devices stay out of this row. Session affinity
 * may reorder it in the browser after hydration; this stays anonymous so
 * every shopper and every crawler shares one cached list.
 */
export function getRelatedProducts(opts: {
  productId: number;
  productType: string;
  limit?: number;
}): Promise<ProductListItem[]> {
  if (!isDbConfigured()) return Promise.resolve([]);
  const limit = Math.min(12, Math.max(1, Math.trunc(opts.limit ?? 8)));
  return getRelatedProductsCached(opts.productId, opts.productType, limit);
}

const getRelatedProductsCached = cachedCatalogRead(
  computeRelatedProducts,
  // v7: same device as the page. A phone-case row no longer includes AirPods,
  // and a numbered iPhone row no longer includes iPhone Duo.
  ["related-products-v7"],
  {
    tags: [CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.reviews],
  },
);

/** Character faces and their parent brands. Genre and feature shelves are not IP. */
const BRANDED_COLLECTION_KINDS = ["brand", "character"] as const;

async function brandedCollectionIds(): Promise<number[]> {
  const rows = await db
    .select({ id: collections.id })
    .from(collections)
    .where(inArray(collections.kind, [...BRANDED_COLLECTION_KINDS]));
  return rows.map((row) => row.id);
}

function inTheseCollections(collectionIds: number[]): SQL {
  return inArray(
    products.id,
    db
      .select({ id: productCollections.productId })
      .from(productCollections)
      .where(inArray(productCollections.collectionId, collectionIds)),
  );
}

async function computeRelatedProducts(
  productId: number,
  productType: string,
  limit: number,
): Promise<ProductListItem[]> {
  const brandedIds = await brandedCollectionIds();
  if (brandedIds.length === 0) return [];
  const branded = new Set(brandedIds);

  // 1) Same character or brand. A shared Kawaii or Y2K shelf is not a match.
  const collRows = await db
    .select({ cid: productCollections.collectionId })
    .from(productCollections)
    .where(eq(productCollections.productId, productId));
  const collectionIds = collRows
    .map((row) => row.cid)
    .filter((id) => branded.has(id));

  let related: ProductListItem[] = [];
  if (collectionIds.length > 0) {
    const idRows = await db
      .selectDistinct({ pid: productCollections.productId })
      .from(productCollections)
      .where(
        and(
          inArray(productCollections.collectionId, collectionIds),
          ne(productCollections.productId, productId),
        ),
      );
    const ids = idRows.map((r) => r.pid);
    if (ids.length > 0) {
      // Same device as the page. An iPhone case row is other iPhone cases;
      // AirPods and iPhone Duo are different products.
      const rows = await db.query.products.findMany({
        where: and(
          inArray(products.id, ids),
          eq(products.status, "active"),
          eq(products.productType, productType),
        ),
        orderBy: desc(products.featured),
        limit,
        with: {
          images: { orderBy: (img, { asc }) => asc(img.position), limit: 1 },
        },
      });
      related = rows.map(toListItem);
    }
  }

  // 2) Top up with other branded products of this device. Originals stay out.
  if (related.length < limit) {
    const exclude = [productId, ...related.map((r) => r.id)];
    const more = await db.query.products.findMany({
      where: and(
        eq(products.status, "active"),
        eq(products.productType, productType),
        notInArray(products.id, exclude),
        inTheseCollections(brandedIds),
      ),
      orderBy: desc(products.featured),
      limit: limit - related.length,
      with: {
        images: { orderBy: (img, { asc }) => asc(img.position), limit: 1 },
      },
    });
    related = [...related, ...more.map(toListItem)];
  }

  return withRatings(related.slice(0, limit));
}

export type StorefrontProduct = Omit<ProductWithRelations, "variants">;

async function computeProductBySlug(
  slug: string,
): Promise<StorefrontProduct | null> {
  // Active-only on purpose. Drafts are inspected via the admin preview
  // (`unpublishedProductPageHref`) so unpublished HTML can never land in this
  // ISR-cached public route.
  const product = await db.query.products.findFirst({
    where: and(eq(products.slug, slug), eq(products.status, "active")),
    with: {
      images: { orderBy: (img, { asc }) => asc(img.position) },
      options: { orderBy: (opt, { asc }) => asc(opt.position) },
    },
  });
  return product ?? null;
}

export const getProductBySlug = reactCache(async function getProductBySlug(
  slug: string,
): Promise<StorefrontProduct | null> {
  if (!isDbConfigured()) return null;
  // Built per slug so the Data Cache tag is this product only. A module-level
  // wrapper can only carry the shared `catalog:products` tag, and invalidating
  // that tag rewrote every PDP entry on the next crawl.
  // v6: a handle move must not keep serving the product at the retired URL
  // from a v5 entry that never expires. The redirect table is what answers
  // the old address after this miss.
  // v7: a video added after the first view must show as the second slide.
  // v6 entries were frozen without that clip.
  return cachedCatalogRead(
    computeProductBySlug,
    ["storefront-product-by-slug-v7", slug],
    { tags: [productCacheTag(slug)] },
  )(slug);
});

/**
 * Full product (any status) with ordered images + options for the admin
 * editor. Unlike {@link getProductBySlug} this does not filter by status, so
 * drafts are editable before publishing.
 */
export async function getProductForAdmin(
  id: number,
): Promise<ProductWithRelations | null> {
  if (!isDbConfigured()) return null;
  const product = await db.query.products.findFirst({
    where: eq(products.id, id),
    with: {
      images: { orderBy: (img, { asc }) => asc(img.position) },
      options: { orderBy: (opt, { asc }) => asc(opt.position) },
      variants: true,
    },
  });
  return product ?? null;
}

export async function getProductsByStatus(
  status: string,
): Promise<ProductListItem[]> {
  if (!isDbConfigured()) return [];
  const rows = await db.query.products.findMany({
    where: eq(products.status, status),
    orderBy: desc(products.createdAt),
    limit: 200,
    with: {
      images: {
        orderBy: (img, { asc }) => asc(img.position),
        limit: 1,
      },
    },
  });
  return rows.map(toListItem);
}

/**
 * A richer product view purpose-built for the product catalog feed
 * (Pinterest Catalogs / Google Merchant Center). Includes the full
 * description, product type and up to 10 ordered gallery images so the
 * feed can emit SEO-grade descriptions and additional_image_link entries.
 *
 * `price` is the same canonical entry price shown on listing cards and in
 * product structured data, not an ingest snapshot that may have gone stale.
 */
export type CatalogFeedItem = {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  productType: string;
  productTypeLabel: string;
  price: string;
  compareAtPrice: string | null;
  currency: string;
  tags: string[];
  /** Canonical color families, for `g:color` in merchant feeds. */
  colors: string[];
  /** Ordered gallery image URLs (first = primary). */
  images: string[];
  characterName: string | null;
  brandName: string | null;
  /** Offered device-fit values. iPhone cases list "iPhone 18 Pro" and so on. */
  models: string[];
  /** Reviewed MagSafe tag. The shopping title uses this, not a guess from copy. */
  magsafe: boolean;
};

export function getCatalogFeedItems(): Promise<CatalogFeedItem[]> {
  if (!isDbConfigured()) return Promise.resolve([]);
  return getCatalogFeedItemsCached();
}

const getCatalogFeedItemsCached = cachedCatalogRead(
  computeCatalogFeedItems,
  // v7: product handles that named the wrong listing were retired. v6 would
  // keep submitting those URLs in the merchant and Pinterest feeds.
  ["catalog-feed-items-v7"],
  {
    tags: [CACHE_TAGS.products],
  },
);

async function computeCatalogFeedItems(): Promise<CatalogFeedItem[]> {
  const rows = await db.query.products.findMany({
    where: eq(products.status, "active"),
    orderBy: desc(products.createdAt),
    with: {
      images: {
        columns: { url: true, position: true },
        orderBy: (img, { asc }) => asc(img.position),
        limit: 10,
      },
      options: {
        columns: { name: true, values: true },
      },
    },
  });
  return rows.map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    description: p.description,
    productType: p.productType,
    productTypeLabel: productTypeLabel(p.productType),
    price: listingPriceFor(p.productType, p.price, p.currency, p.customStyles, p.stylePrices),
    compareAtPrice: p.compareAtPrice,
    currency: p.currency,
    tags: p.tags ?? [],
    colors: p.colors ?? [],
    images: p.images.map((i) => i.url).filter((u): u is string => Boolean(u)),
    characterName: p.characterName,
    brandName: p.brandName,
    models: offeredCompatibilityValues(p.productType, p.options),
    magsafe: (p.tags ?? []).includes(MAGSAFE_TAG),
  }));
}

/**
 * A flattened, dashboard-ready view of every product for the admin console.
 * Surfaces the current media count, offered styles and offered device-fit
 * values so the operator can see — and bulk-edit — the catalog's variation
 * state at a glance, without opening each product individually.
 */
export type AdminProductOverview = {
  id: number;
  slug: string;
  title: string;
  status: string;
  featured: boolean;
  currency: string;
  price: string;
  productType: string;
  /** Human label for the product type, e.g. "iPhone Case". */
  productTypeLabel: string;
  imageUrl: string | null;
  /**
   * The thumbnail currently in review. The Product column shows this instead
   * of the gallery photo until the proposal is approved.
   */
  proposedThumbnailUrl: string | null;
  imageCount: number;
  hasVideo: boolean;
  /** Offered price-axis values in canonical order (Style for iPhone cases). */
  availableStyles: string[];
  /**
   * Offered compatibility-axis values in canonical order (iPhone Model,
   * AirPods Model, Watch Size, …). Empty when the type has no fit axis.
   */
  availableModels: string[];
  /** Photos depict more than one physical product. */
  containsMultipleProducts: boolean;
  /** Operator-defined Style values (name, price, linked photo). */
  customStyles: {
    id: string;
    label: string;
    price: number;
    imageId: number | null;
  }[];
  /** Canonical bundle prices that differ from the shared table. */
  stylePrices: Partial<Record<string, number>>;
  /** Collection ids this product is assigned to (for facet filtering). */
  collectionIds: number[];
  /** Closed motif vocabulary currently on the product. Empty until classified. */
  motifs: MotifFamilySlug[];
  /** True when the product is classified as MagSafe (has the `magsafe` tag). */
  isMagsafe: boolean;
  /** Operator marked a raised ring holder on the back. Not inferred. */
  hasMagneticRing: boolean;
  /** True when MagSafe was a low-confidence guess awaiting human review. */
  needsMagsafeReview: boolean;
  /** ISO timestamp the listing was created. This is the upload date. */
  createdAt: string;
};

export async function getAdminProductOverviews(): Promise<
  AdminProductOverview[]
> {
  if (!isDbConfigured()) return [];

  const rows = await db.query.products.findMany({
    orderBy: desc(products.createdAt),
    limit: 1000,
    with: {
      images: {
        columns: { id: true, url: true, position: true },
        orderBy: (img, { asc }) => asc(img.position),
      },
      options: { columns: { name: true, values: true } },
      collections: { columns: { collectionId: true } },
    },
  });

  const listedIds = rows.map((p) => p.id);
  const proposedThumbnails = new Map<number, string>();
  if (listedIds.length > 0) {
    const proposals = await db
      .select({
        productId: thumbnailProposals.productId,
        proposalUrl: thumbnailProposals.proposalUrl,
      })
      .from(thumbnailProposals)
      .where(
        and(
          inArray(thumbnailProposals.productId, listedIds),
          eq(thumbnailProposals.status, "proposed"),
          isNotNull(thumbnailProposals.proposalUrl),
        ),
      );
    for (const proposal of proposals) {
      if (proposal.proposalUrl) {
        proposedThumbnails.set(
          proposal.productId,
          canonicalizePublicR2Url(proposal.proposalUrl),
        );
      }
    }
  }

  const overviews = rows.map((p): AdminProductOverview => {
    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      status: p.status,
      featured: p.featured,
      currency: p.currency,
      price: p.price,
      productType: p.productType,
      productTypeLabel: productTypeLabel(p.productType),
      imageUrl: p.images[0]?.url
        ? canonicalizePublicR2Url(p.images[0].url)
        : null,
      proposedThumbnailUrl: proposedThumbnails.get(p.id) ?? null,
      imageCount: p.images.length,
      hasVideo: Boolean(p.videoUrl),
      availableStyles: offeredPriceValues(p.productType, p.options),
      availableModels: offeredCompatibilityValues(p.productType, p.options),
      containsMultipleProducts: p.containsMultipleProducts,
      customStyles: normalizeCustomStyles(p.customStyles, {
        productType: p.productType,
      }),
      stylePrices: p.stylePrices ?? {},
      collectionIds: p.collections.map((c) => c.collectionId),
      motifs: (p.motifs ?? []).filter(isMotifFamilySlug),
      isMagsafe: (p.tags ?? []).includes(MAGSAFE_TAG),
      hasMagneticRing: (p.tags ?? []).includes(MAGNETIC_RING_TAG),
      needsMagsafeReview: p.needsMagsafeReview,
      createdAt:
        p.createdAt instanceof Date
          ? p.createdAt.toISOString()
          : new Date(p.createdAt).toISOString(),
    };
  });

  // Drafts first (they need review), then live, then archived; newest within.
  return overviews.sort((a, b) => compareProductsByUpload(a, b, "review"));
}

/** A product as shown in the Bestsellers curation admin. */
export type BestsellerItem = {
  id: number;
  title: string;
  slug: string;
  status: string;
  imageUrl: string | null;
  featuredPosition: number | null;
};

/** The curated bestsellers, in merchandised order (any status, for editing). */
export async function getBestsellers(): Promise<BestsellerItem[]> {
  if (!isDbConfigured()) return [];
  const rows = await db.query.products.findMany({
    where: eq(products.featured, true),
    orderBy: (p, { asc, desc }) => [asc(p.featuredPosition), desc(p.createdAt)],
    columns: {
      id: true,
      title: true,
      slug: true,
      status: true,
      featuredPosition: true,
    },
    with: {
      images: {
        columns: { url: true, position: true },
        orderBy: (i, { asc }) => asc(i.position),
        limit: 1,
      },
    },
    limit: 100,
  });
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    slug: p.slug,
    status: p.status,
    imageUrl: p.images[0]?.url
      ? canonicalizePublicR2Url(p.images[0].url)
      : null,
    featuredPosition: p.featuredPosition,
  }));
}

/** Active products NOT yet featured — candidates to add to the rail. */
export async function getFeaturableProducts(
  limit = 500,
): Promise<BestsellerItem[]> {
  if (!isDbConfigured()) return [];
  const rows = await db.query.products.findMany({
    where: and(eq(products.status, "active"), eq(products.featured, false)),
    orderBy: desc(products.createdAt),
    columns: {
      id: true,
      title: true,
      slug: true,
      status: true,
      featuredPosition: true,
    },
    with: {
      images: {
        columns: { url: true, position: true },
        orderBy: (i, { asc }) => asc(i.position),
        limit: 1,
      },
    },
    limit,
  });
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    slug: p.slug,
    status: p.status,
    imageUrl: p.images[0]?.url
      ? canonicalizePublicR2Url(p.images[0].url)
      : null,
    featuredPosition: p.featuredPosition,
  }));
}

export async function getAllProductSlugs(): Promise<string[]> {
  if (!isDbConfigured()) return [];
  const rows = await db
    .select({ slug: products.slug })
    .from(products)
    .where(eq(products.status, "active"));
  return rows.map((r) => r.slug);
}

/** Resolve a storefront slug from a product id. Null if the row is gone. */
export async function getProductSlugById(
  productId: number,
): Promise<string | null> {
  if (!isDbConfigured() || !Number.isFinite(productId)) return null;
  const [row] = await db
    .select({ slug: products.slug })
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  return row?.slug ?? null;
}

function toListItem(p: {
  id: number;
  slug: string;
  title: string;
  price: string;
  compareAtPrice: string | null;
  currency: string;
  productType: string;
  tags: string[];
  featured: boolean;
  images: { url: string }[];
  customStyles?: unknown;
  stylePrices?: unknown;
}): ProductListItem {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    price: listingPriceFor(
      p.productType,
      p.price,
      p.currency,
      p.customStyles,
      p.stylePrices,
    ),
    compareAtPrice: p.compareAtPrice,
    currency: p.currency,
    tags: p.tags,
    featured: p.featured,
    productType: p.productType,
    imageUrl: p.images[0]?.url
      ? canonicalizePublicR2Url(p.images[0].url)
      : null,
  };
}
