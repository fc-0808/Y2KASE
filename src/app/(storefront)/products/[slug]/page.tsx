import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getProductBySlug } from "@/lib/products";
import { resolvePublicProductSlug } from "@/lib/catalog/product-slug";
import { JsonLd } from "@/components/JsonLd";
import {
  BRAND,
  breadcrumbJsonLd,
  productJsonLd,
  truncateDescription,
} from "@/lib/seo";
import { productSerpTitle } from "@/lib/seo/copy";
import { listingEntryPrice } from "@/lib/catalog/custom-styles";
import {
  liveProductPageHref,
  liveProductPageHrefWithSearch,
} from "@/lib/catalog/product-page";
import {
  loadProductPageCompanionData,
  ProductPageView,
} from "@/components/product/ProductPageView";
import { resolveReviewInvite } from "@/lib/reviews";

/**
 * Public PDP: never durable ISR. CDN caches the HTML for new and returning
 * visitors.
 *
 * There is no `loading.tsx` in `products/` — that file would wrap this
 * segment, flush HTTP 200, then paint the catalog skeleton on every PDP
 * navigation. The listing skeleton lives in `products/(listing)/` instead.
 */
export const dynamic = "force-dynamic";

type ProductSearch = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<ProductSearch>;
}): Promise<Metadata> {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const product = await loadLiveProduct(slug, search);

  const description = truncateDescription(
    product.description?.trim() || BRAND.description,
  );
  const canonical = liveProductPageHref(product.slug);
  // Google uses og:title as a title-link source. The catalog title parks the
  // phone model at the end, so a long og:title gets truncated before
  // "iPhone 18". The document title and the social title stay the same
  // string, with the newest model kept.
  const title = productSerpTitle(product.title);

  // Use the real product hero image for og:image — this is what Pinterest,
  // Facebook and iMessage show when the page is saved/shared, and a true
  // product photo dramatically out-converts a generic branded card.
  const heroImage = product.images[0]?.url;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      siteName: BRAND.name,
      locale: "en_US",
      title,
      description,
      url: canonical,
      ...(heroImage
        ? { images: [{ url: heroImage, alt: product.title }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(heroImage ? { images: [heroImage] } : {}),
    },
  };
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<ProductSearch>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const product = await loadLiveProduct(slug, query);

  const { relatedProducts, reviewSummary, reviews, collectionLinks, isolatedSourceImageId } =
    await loadProductPageCompanionData(product);
  const invite = await resolveReviewInvite({
    token: typeof query.review === "string" ? query.review : undefined,
    productId: product.id,
    stars: typeof query.stars === "string" ? query.stars : undefined,
  });
  const currency = (product.currency || "USD").toUpperCase();
  const entryPrice = listingEntryPrice({
    productType: product.productType,
    storedPrice: product.price,
    currency,
    customStyles: product.customStyles,
    stylePrices: product.stylePrices,
  });

  return (
    <>
      <ProductOpenGraphMeta
        price={entryPrice}
        currency={currency}
        availability={product.status === "active" ? "instock" : "out of stock"}
      />
      <JsonLd
        data={[
          productJsonLd(product, reviewSummary, reviews),
          breadcrumbJsonLd([
            { name: "Home", url: "/" },
            { name: "Shop", url: "/products" },
            { name: product.title, url: liveProductPageHref(product.slug) },
          ]),
        ]}
      />
      <ProductPageView
        product={product}
        reviewSummary={reviewSummary}
        reviews={reviews}
        collectionLinks={collectionLinks}
        relatedProducts={relatedProducts}
        isolatedSourceImageId={isolatedSourceImageId}
        invite={invite}
      />
    </>
  );
}

/**
 * The listing at this handle, or a permanent redirect onto the current one.
 *
 * `permanentRedirect` is 308. Google treats that the same as 301: the new
 * URL becomes the canonical result, and the old one keeps its ranking.
 * The query string is copied because the redirect helper drops it.
 */
async function loadLiveProduct(slug: string, search: ProductSearch) {
  const resolved = await resolvePublicProductSlug(slug);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "redirect") {
    permanentRedirect(liveProductPageHrefWithSearch(resolved.slug, search));
  }
  const product = await getProductBySlug(resolved.slug);
  if (!product) notFound();
  return product;
}

/**
 * Next's generic `metadata.other` emits `name=`, but Open Graph product fields
 * require `property=`. React 19 hoists these server-rendered metadata elements
 * into <head>, preserving standards-compliant Pinterest/Facebook Rich Pins.
 */
function ProductOpenGraphMeta({
  price,
  currency,
  availability,
}: {
  price: number;
  currency: string;
  availability: "instock" | "out of stock";
}) {
  return (
    <>
      <meta property="og:type" content="product" />
      <meta property="product:price:amount" content={price.toFixed(2)} />
      <meta property="product:price:currency" content={currency} />
      <meta property="og:availability" content={availability} />
      <meta property="product:brand" content={BRAND.name} />
    </>
  );
}
