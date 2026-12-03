import Link from "next/link";
import { formatPrice } from "@/lib/utils";
import { ProductMedia } from "@/components/ProductMedia";
import { Stars } from "@/components/reviews/Stars";
import { deviceOfProductType } from "@/lib/catalog/devices";
import type { ProductListItem } from "@/lib/products";

/**
 * Storefront product mosaic. Denser gutters on a phone so more of the case is
 * on the first fold; from `sm` the original 16px gap returns.
 */
export const PRODUCT_MOSAIC =
  "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5";

/**
 * Horizontal rail cell. `flex` + `h-full` lets {@link ProductCard} stretch to
 * the tallest neighbour so a mixed iPhone / AirPods row shares one chrome
 * height (CASETiFY, SSENSE, Farfetch).
 */
export const PRODUCT_RAIL_ITEM = "flex w-40 shrink-0 flex-col sm:w-52";

/**
 * Shared listing-tile frame. Every card keeps this ratio so a mixed iPhone /
 * AirPods row still lines up (CASETiFY, SSENSE, Farfetch). How the *photo*
 * fills the frame is per-type — see {@link catalogCardMedia}.
 */
export const PRODUCT_CARD_FRAME = "aspect-[2/3] md:aspect-[4/5]";

/** Two title lines at `leading-snug` — reserved so 1-line titles don't shrink the card. */
const TITLE_SLOT = "line-clamp-2 min-h-[2.75em] text-[13px] font-bold leading-snug md:text-sm";

/** Device kicker row. Always this tall when the badge is enabled, even on iPhone. */
const KICKER_SLOT =
  "h-4 text-[10px] font-extrabold uppercase leading-4 tracking-wider text-[var(--primary)]";

/**
 * Phone cases are tall and letterboxed inside the 4:5 master, so the mobile
 * 2:3 cover crop + 8% zoom is a feature: it trims baked-in side white without
 * eating the case. AirPods cases (and hanging charms) are squat and already
 * fill that canvas — the same crop clips the shell and the charm. Apple,
 * CASETiFY and Baymard all keep the full SKU visible in the listing tile;
 * we contain those photos instead of covering them.
 */
const SHOW_FULL_PRODUCT = new Set([
  "airpod_case",
  "apple_accessory",
  "magnetic_grip",
  "sticker",
]);

function catalogCardMedia(productType?: string): {
  fit: "cover" | "contain";
  imageClassName: string;
} {
  if (productType && SHOW_FULL_PRODUCT.has(productType)) {
    return {
      fit: "contain",
      imageClassName: "",
    };
  }
  return {
    fit: "cover",
    imageClassName:
      "scale-[1.08] md:scale-100 md:transition-transform md:duration-500 md:group-hover:scale-105",
  };
}

export function ProductCard({
  product,
  imagePriority = false,
  headingLevel = 3,
  showDeviceBadge = true,
}: {
  product: ProductListItem;
  /** Use only for the first visible card when it can become the route LCP. */
  imagePriority?: boolean;
  /** Match the surrounding page outline: catalog roots use h2, rails use h3. */
  headingLevel?: 2 | 3;
  /**
   * Non-iPhone lines get a kicker ("AirPods") so a mixed Hello Kitty grid is
   * scannable. Device landings and device-narrowed catalogs pass false — the
   * page already named the line.
   */
  showDeviceBadge?: boolean;
}) {
  const onSale =
    product.compareAtPrice &&
    Number(product.compareAtPrice) > Number(product.price);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const device =
    showDeviceBadge && product.productType
      ? deviceOfProductType(product.productType)
      : undefined;
  const deviceKicker =
    device && device.id !== "iphone" ? device.label : undefined;
  const media = catalogCardMedia(product.productType);

  const productHref = `/products/${product.slug}`;
  const saleBadge = onSale ? (
    <span className="absolute left-2 top-2 rounded-full bg-[var(--primary)] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-[0_3px_0_#d62f88] md:left-3 md:top-3 md:px-2.5 md:py-1 md:text-xs">
      Sale
    </span>
  ) : null;

  return (
    <Link
      href={productHref}
      // A cold product render is a Fluid function. Prefetch would run one
      // for every card in view, including for someone who only scrolls.
      prefetch={false}
      className="group flex h-full min-h-0 w-full flex-1 flex-col bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2"
    >
      {/*
        No enlarge control on the tile. A badge in the corner of every photo
        covers the case and reads as chrome, not merchandise (Apple, SSENSE,
        the Baymard listing guidelines). The whole card is the product link.
        The full photo opens from the product page, where there is one image
        and room for that control.

        Left-aligned at every breakpoint. Centred card copy looks balanced
        against a centred product photo but it is slower to scan across a
        two-column grid (Baymard: title and price must be visually distinct
        *and* comparable between neighbours). The kicker / title / price stack
        is now the same language as CASETiFY and the desktop cards.

        Mixed-type rails (homepage Originals / Sanrio / Hello Kitty) must not
        change chrome height when an AirPods kicker or a 1-line title appears.
        The kicker slot is reserved whenever badges are on; the title slot is
        always two lines; the price is pinned to the bottom with `mt-auto`.
      */}
      <ProductMedia
        src={product.imageUrl}
        alt={product.title}
        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 360px"
        loading={imagePriority ? "eager" : "lazy"}
        priority={imagePriority}
        fetchPriority={imagePriority ? "high" : "auto"}
        fit={media.fit}
        bare
        className={`${PRODUCT_CARD_FRAME} w-full shrink-0`}
        imageClassName={media.imageClassName}
      >
        {saleBadge}
      </ProductMedia>
      <div className="flex min-h-0 flex-1 flex-col gap-1 pt-2 text-left md:gap-1.5 md:pt-2.5">
        {showDeviceBadge && deviceKicker ? (
          <p className={KICKER_SLOT}>{deviceKicker}</p>
        ) : showDeviceBadge ? (
          // Reserve the line on desktop so a mixed rail stays even. On a phone
          // an empty kicker is just a blank row above every iPhone title.
          <p className={`${KICKER_SLOT} hidden md:block`} aria-hidden>
            {"\u00a0"}
          </p>
        ) : null}
        <Heading className={`${TITLE_SLOT} transition group-hover:text-[var(--primary)]`}>
          {product.title}
        </Heading>
        {product.rating && product.rating.count > 0 && (
          <div className="flex items-center gap-1">
            <Stars rating={product.rating.average} size={12} />
            <span className="text-[11px] font-semibold text-[var(--foreground)]/50 md:text-xs">
              ({product.rating.count})
            </span>
          </div>
        )}
        <div className="mt-auto flex min-h-5 flex-wrap items-baseline gap-x-1.5">
          <span className="text-[15px] font-extrabold leading-none text-[var(--primary)] md:text-base">
            <span className="text-[10px] font-semibold text-[var(--foreground)]/45 md:text-xs">
              from{" "}
            </span>
            {formatPrice(product.price, product.currency)}
          </span>
          {onSale && (
            <span className="text-xs text-[var(--foreground)]/40 line-through md:text-sm">
              {formatPrice(product.compareAtPrice!, product.currency)}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
