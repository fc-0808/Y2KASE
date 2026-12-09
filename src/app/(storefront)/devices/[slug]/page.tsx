import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import {
  DEVICE_FAMILIES,
  STATIONERY_PATH,
  browseRootOf,
  deviceBrowsePath,
  deviceCatalogLabel,
  deviceOffersMagSafe,
  findDevice,
  type BrowseRoot,
} from "@/lib/catalog/devices";
import { isColorFamilySlug } from "@/lib/catalog/colors";
import { isMotifFamilySlug } from "@/lib/catalog/motifs";
import { deviceSeo } from "@/lib/seo/device-content";
import {
  IPHONE_18_COLLECTIONS,
  iphone18FitHeading,
  iphone18FitPath,
} from "@/lib/seo/fit-landings";
import {
  getCatalogPage,
  getDeviceFacetCounts,
  type ProductQuery,
} from "@/lib/products";
import { getBrandFacets } from "@/lib/collections";
import { CatalogStream } from "@/components/catalog/CatalogStream";
import { CatalogIdentityLandingSkeleton } from "@/components/catalog/CatalogChromeSkeleton";
import { JsonLd } from "@/components/JsonLd";
import { CatalogToolbar } from "@/components/catalog/CatalogToolbar";
import { ORIGINALS_SLUG } from "@/lib/catalog/collections-config";
import { lookCharacters } from "@/lib/catalog/look-characters";
import { buildCatalogChips } from "@/components/catalog/CatalogSummary";
import { CatalogEmpty } from "@/components/catalog/CatalogEmpty";
import { DeviceGlyph } from "@/components/brand/DeviceGlyph";
import {
  FACET_PAGE_ROBOTS,
  breadcrumbJsonLd,
  catalogCanonicalHref,
  catalogPageMetadata,
  collectionPageJsonLd,
  faqJsonLd,
  isIndexableCatalogPage,
} from "@/lib/seo";
import {
  buildCatalogHref,
  hasActiveFilters,
  parseCatalogParams,
  type CatalogParams,
  type CatalogSearchParams,
} from "@/lib/catalog/params";

/** Faceted device landings: never durable ISR. */
export const dynamic = "force-dynamic";
// generateStaticParams only enumerates the allow-list for `dynamicParams =
// false`. Combined with force-dynamic it does not write ISR for each device.
export const dynamicParams = false;

/** Merchandised lines for one URL prefix. Stock is checked at request. */
export function browseStaticParams(root: BrowseRoot): { slug: string }[] {
  return DEVICE_FAMILIES.flatMap((family) =>
    (family.browseRoot ?? "devices") === root
      ? family.devices.filter((device) => !device.comingSoon)
      : [],
  ).map((device) => ({ slug: device.id }));
}

export function generateStaticParams() {
  return browseStaticParams("devices");
}

export async function browseMetadata(
  expectedRoot: BrowseRoot,
  params: Promise<{ slug: string }>,
  searchParams: Promise<CatalogSearchParams>,
): Promise<Metadata> {
  const { slug } = await params;
  const device = findDevice(slug);
  if (!device || device.comingSoon) notFound();
  if (browseRootOf(device) !== expectedRoot) redirect(deviceBrowsePath(device));
  const seo = deviceSeo(slug, device.label);
  const metadata = catalogPageMetadata({
    title: seo.heading,
    description: seo.intro,
    params: parseCatalogParams(await searchParams, deviceBrowsePath(device)),
    openGraphImage: null,
  });
  // An empty Duo landing is a real section, and it must not be indexed
  // until a design actually exists for that mould.
  if (device.landingWhileEmpty) {
    const stock = await getDeviceFacetCounts().catch(
      () => ({}) as Record<string, number>,
    );
    if ((stock[slug] ?? 0) === 0) {
      return { ...metadata, robots: FACET_PAGE_ROBOTS };
    }
  }
  return metadata;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<CatalogSearchParams>;
}): Promise<Metadata> {
  return browseMetadata("devices", params, searchParams);
}

export async function BrowseLanding({
  expectedRoot,
  params,
  searchParams,
}: {
  expectedRoot: BrowseRoot;
  params: Promise<{ slug: string }>;
  searchParams: Promise<CatalogSearchParams>;
}) {
  const { slug } = await params;
  const device = findDevice(slug);
  if (!device || device.comingSoon) notFound();
  if (browseRootOf(device) !== expectedRoot) redirect(deviceBrowsePath(device));

  return (
    <Suspense fallback={<CatalogIdentityLandingSkeleton />}>
      <DeviceLandingContent
        slug={slug}
        device={device}
        searchParams={searchParams}
      />
    </Suspense>
  );
}

export default function DeviceLandingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<CatalogSearchParams>;
}) {
  return (
    <BrowseLanding
      expectedRoot="devices"
      params={params}
      searchParams={searchParams}
    />
  );
}

async function DeviceLandingContent({
  slug,
  device,
  searchParams,
}: {
  slug: string;
  device: NonNullable<ReturnType<typeof findDevice>>;
  searchParams: Promise<CatalogSearchParams>;
}) {
  const basePath = deviceBrowsePath(device);
  const root = browseRootOf(device);
  const seo = deviceSeo(slug, device.label);
  const catalogLabel = deviceCatalogLabel(device);
  const crumbs =
    root === "stationery"
      ? [
          { name: "Home", url: "/" },
          { name: "Stationery", url: STATIONERY_PATH },
          { name: seo.heading, url: basePath },
        ]
      : [
          { name: "Home", url: "/" },
          { name: "Shop", url: "/products" },
          { name: seo.heading, url: basePath },
        ];

  // The brand vocabulary is resolved from the same cached collection tree the
  // site header already awaited this render, so offering the full faceted
  // toolbar here costs no extra round trip.
  const [requested, brands] = await Promise.all([
    searchParams.then((value) => parseCatalogParams(value, basePath)),
    getBrandFacets(),
  ]);
  const indexable = isIndexableCatalogPage(requested);
  const canonical = catalogCanonicalHref(requested);

  /*
   * This page is `/products` scoped to one device, so it runs the same URL
   * state — with two facets deliberately blanked.
   *
   * `device` is the route. Leaving it in the state would double-apply the
   * narrowing and render a removable chip whose "clear" link leads back to the
   * page it is already on; it is passed straight to the query below instead,
   * where it is not the shopper's to remove. `collection` goes with it: this
   * surface offers collection narrowing through the brand facet (`?brand=`),
   * which is the same mechanism with a control attached, so honouring a second
   * spelling of it would apply a filter the toolbar never shows.
   *
   * Brand slugs the catalog can't offer are dropped for the same reason
   * `/products` drops them — a facet with no option is a typo, not a filter,
   * and ignoring it keeps what the toolbar shows and what the query applies
   * provably identical.
   */
  const offered = new Set(
    brands.flatMap((brand) => [
      brand.slug,
      ...(brand.children?.map((child) => child.slug) ?? []),
    ]),
  );
  offered.add(ORIGINALS_SLUG);
  const scoped: CatalogParams = {
    ...requested,
    device: undefined,
    collection: undefined,
    brands: requested.brands.filter((brandSlug) => offered.has(brandSlug)),
  };
  // The route, not the URL, names the device — drop MagSafe here the same
  // way `dropIncompatibleFacets` would if `?device=` were still in state.
  const catalogParams =
    !deviceOffersMagSafe(slug) &&
    (scoped.magsafe !== undefined || scoped.ring)
      ? { ...scoped, magsafe: undefined, ring: undefined }
      : scoped;
  if (catalogParams !== scoped) {
    redirect(buildCatalogHref(catalogParams));
  }

  const query: ProductQuery = {
    search: catalogParams.q,
    tag: catalogParams.tag,
    device: slug,
    brands: catalogParams.brands,
    colors: catalogParams.colors.filter(isColorFamilySlug),
    motifs: catalogParams.motifs.filter(isMotifFamilySlug),
    magsafe: catalogParams.magsafe,
    ring: catalogParams.ring,
    page: catalogParams.page,
    sort: catalogParams.sort,
  };

  const characterSlugs = brands.flatMap(
    (brand) => brand.children?.map((child) => child.slug) ?? [],
  );

  const { items, total, pageSize, facetCounts } = await getCatalogPage(
    query,
    undefined,
    [...characterSlugs, ORIGINALS_SLUG],
  );

  const filtered = hasActiveFilters(catalogParams);
  const bareEmpty = total === 0 && !filtered;
  // An unstocked line must not occupy an indexable URL. A line marked
  // landingWhileEmpty is the exception: the section exists so shoppers are
  // not sent to a different product. Filtered emptiness still shows CatalogEmpty.
  if (bareEmpty && !device.landingWhileEmpty) notFound();

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Stale bookmark or a crawler walking `?page=` past the end — send it to the
  // last real page rather than an empty grid under a nonsense summary.
  if (total > 0 && catalogParams.page > totalPages) {
    redirect(buildCatalogHref(catalogParams, { page: totalPages }));
  }

  const chips = buildCatalogChips(catalogParams, { brands });

  // Destination links below the grid, counted under this device rather than the
  // whole catalog: a brand with no cases for this phone would otherwise be
  // offered here as a dead end. These are the same numbers the brand facet
  // shows, so the links and the menu can never disagree.
  const brandLinks = brands
    .map((brand) => ({ ...brand, count: facetCounts.brands[brand.slug] ?? 0 }))
    .filter((brand) => brand.count > 0);

  return (
    <div className="mx-auto w-full max-w-[1800px] px-4 pb-4 sm:px-6 sm:pb-6">
      <JsonLd
        data={[
          breadcrumbJsonLd(crumbs),
          ...(indexable && total > 0
            ? [
                collectionPageJsonLd({
                  name: seo.heading,
                  description: seo.intro,
                  url: canonical,
                  items: items.map((product) => ({
                    name: product.title,
                    url: `/products/${product.slug}`,
                  })),
                }),
              ]
            : []),
          ...(indexable && catalogParams.page === 1 && seo.faqs.length > 0
            ? [faqJsonLd(seo.faqs)]
            : []),
        ]}
      />

      {/* Title, then products. Fit notes and the long intro sit under the
          grid so a phone opens on the cases, not on three paragraphs. */}
      <header className="-mx-4 bg-background px-4 pb-3 pt-4 sm:-mx-6 sm:px-6 sm:pb-4 sm:pt-6">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1 text-xs text-[var(--foreground)]/55"
        >
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <span key={crumb.url} className="contents">
                {index > 0 && (
                  <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
                )}
                {last ? (
                  <span
                    aria-current="page"
                    className="font-semibold text-[var(--foreground)]"
                  >
                    {crumb.name}
                  </span>
                ) : (
                  <Link href={crumb.url} className="hover:text-[var(--primary)]">
                    {crumb.name}
                  </Link>
                )}
              </span>
            );
          })}
        </nav>
        <h1 className="mt-2 text-2xl font-black leading-none tracking-tight sm:text-3xl">
          {seo.heading}
        </h1>
      </header>

      <CatalogToolbar
        params={catalogParams}
        brands={brands}
        counts={facetCounts}
        lockedDevice={slug}
        searchPlaceholder={`Search ${catalogLabel}…`}
        searchLabel={`Search ${catalogLabel}`}
        resultCount={total}
        characters={lookCharacters(brands, facetCounts.brands, catalogParams.brands)}
      />

      {items.length > 0 ? (
        <CatalogStream
          key={JSON.stringify(query)}
          items={items}
          total={total}
          page={catalogParams.page}
          pageSize={pageSize}
          query={query}
          params={catalogParams}
          chips={chips}
          resetHref={filtered ? basePath : undefined}
          showDeviceBadge={false}
        />
      ) : (
        <CatalogEmpty
          filtered={filtered}
          resetHref={basePath}
          icon={<DeviceGlyph id={device.id} fallback={device.icon} size="lg" />}
          {...(bareEmpty && device.landingWhileEmpty && seo.empty
            ? seo.empty
            : {})}
        />
      )}

      {/*
        Brand landing pages, below the grid.

        The facet above narrows in place, which is the right default — but a
        shopper who only wants Sanrio is better served by a page with its own
        heading, artwork and metadata than by a filtered view of this one. The
        two are a filter and a destination, not a duplicate, and keeping the
        destinations under the products stops them competing with the controls
        for the fold.
      */}
      {slug === "iphone" && (
        <Iphone18CharacterLinks counts={facetCounts.brands} />
      )}

      {brandLinks.length > 0 && (
        <section
          className={
            slug === "iphone"
              ? "mt-8"
              : "mt-12 border-t border-[var(--border)] pt-6"
          }
        >
          <h2 className="mb-3 text-lg font-black">
            Shop {catalogLabel} by brand
          </h2>
          <div className="flex flex-wrap gap-2">
            {brandLinks.map((brand) => (
              <Link
                key={brand.slug}
                href={`/collections/${brand.slug}`}
                aria-label={`${brand.name} — ${brand.count} product${
                  brand.count === 1 ? "" : "s"
                }`}
                className="flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-1.5 text-sm font-semibold shadow-sm transition hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2"
              >
                {brand.icon && <span aria-hidden>{brand.icon}</span>}
                {brand.name}
                <span className="text-xs font-bold tabular-nums text-[var(--foreground)]/45">
                  {brand.count}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {slug === "iphone" && (
        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-[var(--foreground)]/70">
          <Link
            href="/devices/iphone-duo"
            className="font-semibold text-[var(--primary)]"
          >
            iPhone Duo
          </Link>{" "}
          needs its own case.{" "}
          <Link
            href="/devices/magnetic-grips"
            className="font-semibold text-[var(--primary)]"
          >
            Magnetic grips
          </Link>{" "}
          are a separate section.
        </p>
      )}

      {/* Long-form copy + the exact fit list: unique, quotable on-page content
          for shoppers and answer engines, kept out of the shopper's way. */}
      <section className="mt-10 max-w-3xl">
        <h2 className="mb-3 text-lg font-black">About {seo.heading}</h2>
        <p className="text-sm leading-relaxed text-[var(--foreground)]/75">
          {seo.intro}
        </p>
        {seo.models && seo.models.length > 0 && (
          <p className="mt-3 text-sm leading-relaxed text-[var(--foreground)]/70">
            <span className="font-bold text-[var(--foreground)]">
              Compatible models:{" "}
            </span>
            {seo.models.join(" · ")}. Select your exact model on any product
            page.
          </p>
        )}
      </section>

      {seo.faqs.length > 0 && (
        <section className="mt-10 max-w-3xl">
          <h2 className="mb-4 text-xl font-black">{seo.heading} — FAQ</h2>
          <div className="space-y-5">
            {seo.faqs.map((faq) => (
              <div key={faq.question}>
                <h3 className="text-sm font-bold sm:text-base">
                  {faq.question}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--foreground)]/75">
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * iPhone 18 character pages, under the grid.
 *
 * These leave this page for a character's own iPhone 18 landing. The look
 * rail above already filters characters in place, so the same names in the
 * header were a second row that did something else. Down here they read as
 * destinations, which is what the links actually are.
 */
function Iphone18CharacterLinks({
  counts,
}: {
  counts: Record<string, number>;
}) {
  const links = IPHONE_18_COLLECTIONS.filter(
    (entry) => (counts[entry.slug] ?? 0) > 0,
  );
  if (links.length === 0) return null;
  return (
    <section className="mt-12 border-t border-[var(--border)] pt-6">
      <h2 className="mb-3 text-lg font-black">iPhone 18 by character</h2>
      <div className="flex flex-wrap gap-2">
        {links.map((entry) => (
          <Link
            key={entry.slug}
            href={iphone18FitPath(entry.slug)}
            aria-label={iphone18FitHeading(entry.name)}
            className="inline-flex min-h-9 items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 text-sm font-semibold shadow-sm transition hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2"
          >
            {entry.name}
          </Link>
        ))}
      </div>
    </section>
  );
}
