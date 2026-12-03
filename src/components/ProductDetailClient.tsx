"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ShoppingBag, Check } from "lucide-react";
import { useCart } from "@/lib/store/cart";
import { formatPrice } from "@/lib/utils";
import {
  MODEL_OPTION_NAME,
  STYLE_OPTION_NAME,
  defaultStyleFor,
  defaultModelFor,
  formatOrderMinimum,
  orderMinimum,
} from "@/lib/pricing";
import {
  imageForStyleSelection,
  listingUnitPrice,
  normalizeCustomStyles,
  variationImage,
} from "@/lib/catalog/custom-styles";
import { confirmationImageForStyle } from "@/lib/catalog/style-confirmation";
import { priceAxisFor } from "@/lib/catalog/product-types";
import {
  AIRPODS_MODEL_OPTION_NAME,
  defaultAirpodsModelFor,
  extendAirpodsSharedFits,
} from "@/lib/catalog/airpods";
import { selectStorefrontImages, storefrontVideoUrl } from "@/lib/catalog/storefront-media";
import {
  trackCartAdd,
  trackProductView,
} from "@/lib/analytics/commerce";
import { Stars } from "@/components/reviews/Stars";
import { PurchaseAssurance } from "@/components/reviews/PurchaseAssurance";
import { TrustpilotQuote } from "@/components/reviews/TrustpilotQuote";
import {
  ProductGallery,
  type ProductGallerySlide,
} from "@/components/product/ProductGallery";
import { ProductOptions } from "@/components/product/ProductOptions";
import {
  PRODUCT_PHOTOS_ID,
  SelectedLookPreview,
} from "@/components/product/SelectedLookPreview";
import { StickyBuyBar } from "@/components/product/StickyBuyBar";
import { ShippingMinimumHint } from "@/components/product/ShippingMinimumHint";

type Option = { id: number; name: string; values: string[] };
type Img = {
  id: number;
  url: string;
  altText: string | null;
  styleTags: string[];
  sourceFilename?: string | null;
};

type Slide = ProductGallerySlide;

/**
 * Storefront option values as the shopper should see them.
 *
 * AirPods 4 and 5 share a mould. Legacy rows (and a stale ISR entry) may
 * still store `"AirPods 4"`; folding that onto `"AirPods 4 / 5"` here keeps
 * the picker, the default selection and the cart line on the same string
 * even before the backfill lands. AirPods Max is not in the catalogue; the
 * same fold drops it so a leftover chip cannot reappear on the picker.
 */
function storefrontOptions(options: Option[]): Option[] {
  return options.map((option) =>
    option.name === AIRPODS_MODEL_OPTION_NAME
      ? { ...option, values: extendAirpodsSharedFits(option.values) }
      : option,
  );
}

function defaultValueFor(option: Option): string {
  if (option.name === STYLE_OPTION_NAME) return defaultStyleFor(option.values);
  if (option.name === MODEL_OPTION_NAME) return defaultModelFor(option.values);
  if (option.name === AIRPODS_MODEL_OPTION_NAME) {
    return defaultAirpodsModelFor(option.values);
  }
  return option.values[0] ?? "";
}

export function ProductDetailClient({
  productId,
  slug,
  title,
  price,
  compareAtPrice,
  currency,
  productType,
  ratingAverage = 0,
  ratingCount = 0,
  reviewHighlight = null,
  magsafe = false,
  videoUrl,
  images,
  options,
  customStyles: customStylesInput,
  stylePrices,
  isolatedSourceImageId = null,
  trackCommerce = true,
}: {
  productId: number;
  slug: string;
  title: string;
  price: number;
  compareAtPrice?: number | null;
  currency: string;
  productType: string;
  ratingAverage?: number;
  ratingCount?: number;
  /** One sentence from this product's own reviews. Never another design. */
  reviewHighlight?: { excerpt: string; authorName: string } | null;
  /** MagSafe fact under the button only when this product is tagged. */
  magsafe?: boolean;
  videoUrl: string | null;
  /** Stored slot. The storefront always shows the video second. */
  videoPosition: number | null;
  images: Img[];
  options: Option[];
  customStyles?: unknown;
  /** Canonical bundle prices that differ from the shared table. */
  stylePrices?: unknown;
  /**
   * Gallery image the approved cleaned thumbnail was cut from. The mobile
   * confirmation row shows that thumbnail only for the style it depicts.
   */
  isolatedSourceImageId?: number | null;
  /**
   * Commerce pixels (view + add-to-cart). Off on unpublished admin previews
   * so draft inspections do not pollute storefront analytics.
   */
  trackCommerce?: boolean;
}) {
  const addItem = useCart((s) => s.addItem);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const customStyles = useMemo(
    () =>
      normalizeCustomStyles(
        Array.isArray(customStylesInput) ? customStylesInput : [],
        { productType },
      ),
    [customStylesInput, productType],
  );
  const axes = useMemo(() => storefrontOptions(options), [options]);
  const [selected, setSelected] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      storefrontOptions(options)
        .map((o) => [o.name, defaultValueFor(o)])
        .filter(([, v]) => v),
    ),
  );
  const [activeSlide, setActiveSlide] = useState(0);
  const [added, setAdded] = useState(false);
  // Tracks the Style the gallery last reacted to, so switching Style can reveal
  // that style's first photo (see below) without an effect / cascading render.
  const [styleAtSlideReset, setStyleAtSlideReset] = useState(
    selected[STYLE_OPTION_NAME],
  );
  // Runtime 404s (objects deleted after ingest, flaky CDN) are dropped from
  // the gallery so a native broken-image icon never stays on the PDP.
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [mediaProductId, setMediaProductId] = useState(productId);
  if (mediaProductId !== productId) {
    setMediaProductId(productId);
    setActiveSlide(0);
    setFailedUrls(new Set());
  }

  const gallery = useMemo(
    () =>
      selectStorefrontImages(images).filter((img) => !failedUrls.has(img.url)),
    [images, failedUrls],
  );
  const playableVideoUrl =
    storefrontVideoUrl(videoUrl) && videoUrl && !failedUrls.has(videoUrl)
      ? videoUrl
      : null;

  const allSelected = axes.every((o) => selected[o.name]);
  const selectedStyle = selected[STYLE_OPTION_NAME];

  // The video is always the second thumbnail when the product has photos.
  // A stored slot can put it later in the strip; shoppers look for it in the
  // same place on every page. -1 = no video. An image's index within
  // `gallery` shifts by one for slides at/after the video.
  const videoSlot = playableVideoUrl ? (gallery.length === 0 ? 0 : 1) : -1;
  const imageIndexToSlideIndex = (imgIdx: number) =>
    videoSlot >= 0 && imgIdx >= videoSlot ? imgIdx + 1 : imgIdx;

  // The FULL live gallery is always shown so shoppers see every angle at a
  // glance. Switching Style never hides images — it simply reveals the first
  // photo tagged for the newly chosen style (like Apple / CASETiFY variant
  // galleries). If the style has no dedicated live photo, the current slide is
  // left untouched. Uses the render-time "adjust state on dependency change"
  // pattern (no effect).
  if (selectedStyle !== styleAtSlideReset) {
    setStyleAtSlideReset(selectedStyle);
    const match = imageForStyleSelection(
      gallery,
      selectedStyle,
      customStyles,
    );
    const imgIdx = match ? gallery.findIndex((img) => img.id === match.id) : -1;
    if (imgIdx >= 0) setActiveSlide(imageIndexToSlideIndex(imgIdx));
  }

  function noteBrokenImage(url: string) {
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }

  // Price is driven by the selected Style when the type has a price axis.
  // Flat types fall back to the stored base price.
  const priceAxis = priceAxisFor(productType);
  const currentPrice = useMemo(
    () =>
      listingUnitPrice({
        productType,
        currency,
        selected,
        customStyles,
        stylePrices,
        basePrice: price,
      }),
    [productType, currency, selected, customStyles, stylePrices, price],
  );
  const onSale =
    compareAtPrice !== null &&
    compareAtPrice !== undefined &&
    compareAtPrice > currentPrice;

  // Every live image is a slide (plus the optional video) — retired 404
  // objects never enter the strip.
  const slides = useMemo<Slide[]>(() => {
    const imgSlides: Slide[] = gallery.map((img) => ({
      kind: "image",
      id: img.id,
      url: img.url,
      alt: img.altText ?? title,
    }));
    if (!playableVideoUrl) return imgSlides;

    // Second slide, after the hero photo.
    return [
      ...imgSlides.slice(0, videoSlot),
      { kind: "video", url: playableVideoUrl },
      ...imgSlides.slice(videoSlot),
    ];
  }, [gallery, playableVideoUrl, videoSlot, title]);

  const lastSlide = Math.max(0, slides.length - 1);
  if (activeSlide > lastSlide) setActiveSlide(lastSlide);

  // Commerce view event — fire exactly once when the PDP is first viewed.
  const viewedRef = useRef(false);
  useEffect(() => {
    if (!trackCommerce) return;
    if (viewedRef.current) return;
    viewedRef.current = true;
    trackProductView(
      { productId, slug, title, price: currentPrice, options: selected },
      currency,
    );
  }, [trackCommerce, productId, slug, title, currentPrice, currency, selected]);

  const previewImage = confirmationImageForStyle(gallery, selectedStyle, {
    customStyles,
    isolatedSourceImageId,
  });
  const lookTitle = selectedStyle ?? "";
  const lookDetail = axes
    .filter((option) => option.name !== STYLE_OPTION_NAME)
    .map((option) => selected[option.name])
    .filter(Boolean)
    .join(" · ");

  function revealSelectedPhoto() {
    const match = imageForStyleSelection(gallery, selectedStyle, customStyles);
    if (match) {
      const imgIdx = gallery.findIndex((img) => img.id === match.id);
      if (imgIdx >= 0) setActiveSlide(imageIndexToSlideIndex(imgIdx));
    }
    const node = document.getElementById(PRODUCT_PHOTOS_ID);
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  }

  function handleAdd() {
    if (!allSelected) return;
    addItem({
      productId,
      slug,
      title,
      price: currentPrice,
      currency,
      // Prefer the isolated confirmation shot. Otherwise the style's own
      // tagged photo, then the hero.
      imageUrl:
        previewImage?.url ??
        variationImage(gallery, selectedStyle, customStyles)?.url ??
        null,
      options: selected,
    });
    if (trackCommerce) {
      trackCartAdd(
        {
          productId,
          slug,
          title,
          price: currentPrice,
          options: selected,
          quantity: 1,
        },
        currency,
      );
    }
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  }

  return (
    <div className="grid gap-5 pb-[max(5rem,calc(80px+env(safe-area-inset-bottom)))] sm:gap-8 lg:grid-cols-2 lg:pb-0">
      <div
        id={PRODUCT_PHOTOS_ID}
        className="min-w-0 scroll-mt-[var(--storefront-header-h)]"
      >
        <ProductGallery
          slides={slides}
          activeIndex={Math.min(activeSlide, lastSlide)}
          onActiveIndexChange={setActiveSlide}
          onImageError={noteBrokenImage}
        />
      </div>

      <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
        <div>
          <h1 className="text-balance text-base font-black leading-tight sm:text-3xl sm:leading-tight">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--foreground)]/70">
            Charms, grips and finishing are handmade.
          </p>
          {ratingCount > 0 && (
            <a
              href="#reviews"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--foreground)]/70 hover:text-[var(--primary)]"
            >
              <Stars rating={ratingAverage} size={15} />
              <span>
                {ratingAverage.toFixed(1)} ({ratingCount})
              </span>
            </a>
          )}
          {/* The style cards quote add-on deltas, so this is the only place the
              running total is spelled out — announce it when it moves. */}
          <div
            aria-live="polite"
            className="mt-2 flex flex-wrap items-baseline gap-2"
          >
            <span className="text-2xl font-bold text-[var(--primary)]">
              {formatPrice(currentPrice, currency)}
            </span>
            {onSale && (
              <span className="text-sm font-semibold text-[var(--foreground)]/45 line-through">
                {formatPrice(compareAtPrice, currency)}
              </span>
            )}
          </div>
          {reviewHighlight && (
            <a
              href="#reviews"
              className="group mt-3 block min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[0_12px_28px_-22px_rgba(255,62,165,0.9)] transition hover:border-[var(--primary)]"
            >
              <span className="flex items-center justify-between gap-3">
                <Stars rating={ratingAverage} size={13} />
                <span className="shrink-0 text-[11px] font-extrabold text-[var(--primary)] group-hover:underline">
                  Read reviews
                </span>
              </span>
              <span className="mt-2 line-clamp-3 text-sm font-semibold leading-snug text-[var(--foreground)]/80">
                “{reviewHighlight.excerpt}”
              </span>
              <span className="mt-1.5 block truncate text-xs font-bold text-[var(--foreground)]/50">
                {reviewHighlight.authorName}
              </span>
            </a>
          )}
        </div>

        <ProductOptions
          options={axes}
          selected={selected}
          onSelect={(name, value) =>
            setSelected((s) => ({ ...s, [name]: value }))
          }
          currency={currency}
          priceForStyle={
            priceAxis || customStyles.length > 0
              ? (style) =>
                  listingUnitPrice({
                    productType,
                    currency,
                    selected: priceAxis
                      ? { ...selected, [priceAxis.name]: style }
                      : { ...selected, [STYLE_OPTION_NAME]: style },
                    customStyles,
                    stylePrices,
                    basePrice: price,
                  })
              : undefined
          }
        />

        {previewImage ? (
          <SelectedLookPreview
            src={previewImage.url}
            title={lookTitle || lookDetail}
            detail={lookTitle ? lookDetail : ""}
            onViewLarger={revealSelectedPhoto}
            onImageError={noteBrokenImage}
          />
        ) : null}

        <button
          ref={addButtonRef}
          onClick={handleAdd}
          disabled={!allSelected}
          className="btn-candy flex items-center justify-center gap-2 py-4 text-base disabled:cursor-not-allowed disabled:opacity-50"
        >
          {added ? (
            <>
              <Check className="h-5 w-5" /> Added!
            </>
          ) : (
            <>
              <ShoppingBag className="h-5 w-5" /> Add to Bag
            </>
          )}
        </button>

        <ShippingMinimumHint currency={currency} unitPrice={currentPrice} />

        <TrustpilotQuote variant="compact" />
        <PurchaseAssurance magsafe={magsafe} variant="buybox" />
      </div>

      <StickyBuyBar
        watch={addButtonRef}
        price={currentPrice}
        currency={currency}
        summary={Object.values(selected).filter(Boolean).join(" · ")}
        disabled={!allSelected}
        added={added}
        onAdd={handleAdd}
        notice={
          orderMinimum(currency, Math.round(currentPrice * 100)).qualifies
            ? undefined
            : `Orders ship from ${formatOrderMinimum(currency)}`
        }
      />
    </div>
  );
}
