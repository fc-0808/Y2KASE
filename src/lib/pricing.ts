/**
 * Y2KASE pricing master — single source of truth.
 *
 * Mirrors Y2KASE_Pricing_Master_4_Currencies.xlsx ("True Customer Price" column).
 * Price depends ONLY on the selected Style. Device fit (iPhone model, AirPods
 * mould, …) is a free choice and does not change the price.
 *
 * iPhone cases and AirPods cases share this table. AirPods simply omit the
 * grip styles they never ship; Case + Charm, Case Only and Charm Only cost
 * the same as the matching phone-case style in every currency.
 *
 * iPhone Duo uses the same six style names and its own ledger
 * ({@link DUO_PRICE_TABLE}). A phone-case price change does not move Duo.
 *
 * If you update the spreadsheet, update PRICE_TABLE here too (or regenerate it).
 */

/** Option axis names — these are the `product_options.name` values in the DB. */
export const MODEL_OPTION_NAME = "iPhone Model";
export const STYLE_OPTION_NAME = "Style";

/** Selectable iPhone models (buyer's free choice — does not affect price). */
export const IPHONE_MODELS = [
  "iPhone 14 / 13",
  "iPhone 14 Pro",
  "iPhone 14 Pro Max",
  "iPhone 15",
  "iPhone 15 Pro",
  "iPhone 15 Pro Max",
  "iPhone 16",
  "iPhone 16 Pro",
  "iPhone 16 Pro Max",
  "iPhone 17",
  "iPhone 17 Pro",
  "iPhone 17 Pro Max",
  // 18 ships as Pro / Pro Max only — no base "iPhone 18" SKU in this catalogue.
  "iPhone 18 Pro",
  "iPhone 18 Pro Max",
] as const;

/** Selectable styles — drives the price. Ordered most → least complete. */
export const STYLES = [
  "Case + Grip + Charm",
  "Case + Grip",
  "Case + Charm",
  "Case Only",
  "Grip Only",
  "Charm Only",
] as const;

export type Style = (typeof STYLES)[number];

/**
 * The default style a product page opens on. "Case Only" is the entry price
 * and what the listing card's "from" price reflects.
 */
export const DEFAULT_STYLE: Style = "Case Only";

/**
 * True Customer Price by currency → style.
 * Source: Y2KASE_Pricing_Master_4_Currencies.xlsx.
 */
export const PRICE_TABLE: Record<string, Record<Style, number>> = {
  USD: {
    "Case + Grip + Charm": 39.99,
    "Case + Grip": 34.99,
    "Case + Charm": 34.99,
    "Case Only": 24.99,
    "Grip Only": 24.99,
    "Charm Only": 12.99,
  },
  CAD: {
    "Case + Grip + Charm": 53.99,
    "Case + Grip": 47.49,
    "Case + Charm": 47.49,
    "Case Only": 33.99,
    "Grip Only": 33.99,
    "Charm Only": 17.99,
  },
  HKD: {
    "Case + Grip + Charm": 313.99,
    "Case + Grip": 274.49,
    "Case + Charm": 274.49,
    "Case Only": 195.99,
    "Grip Only": 195.99,
    "Charm Only": 101.99,
  },
  CNY: {
    "Case + Grip + Charm": 285.99,
    "Case + Grip": 249.99,
    "Case + Charm": 249.99,
    "Case Only": 178.49,
    "Grip Only": 178.49,
    "Charm Only": 92.99,
  },
};

/**
 * iPhone Duo Style prices. USD is the price list.
 *
 * CAD, HKD and CNY reuse the iPhone master-sheet amount when that USD price
 * already exists (39.99, 34.99, 24.99, 12.99). Grip Only is the iPhone Grip
 * Only amount in every currency. 43.99 is new: floor(usd × rate) + 0.99
 * at the flat-type rates (CAD 1.35, HKD 7.84, CNY 7.14).
 */
export const DUO_PRICE_TABLE: Record<string, Record<Style, number>> = {
  USD: {
    "Case + Grip + Charm": 43.99,
    "Case + Grip": 39.99,
    "Case + Charm": 39.99,
    "Case Only": 34.99,
    "Grip Only": 24.99,
    "Charm Only": 12.99,
  },
  CAD: {
    "Case + Grip + Charm": 59.99,
    "Case + Grip": 53.99,
    "Case + Charm": 53.99,
    "Case Only": 47.49,
    "Grip Only": 33.99,
    "Charm Only": 17.99,
  },
  HKD: {
    "Case + Grip + Charm": 344.99,
    "Case + Grip": 313.99,
    "Case + Charm": 313.99,
    "Case Only": 274.49,
    "Grip Only": 195.99,
    "Charm Only": 101.99,
  },
  CNY: {
    "Case + Grip + Charm": 314.99,
    "Case + Grip": 285.99,
    "Case + Charm": 285.99,
    "Case Only": 249.99,
    "Grip Only": 178.49,
    "Charm Only": 92.99,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// AirPods cases — same Style table, offered subset
//
// AirPods never ship a grip, so the picker is always the charm trio. Those
// three values are keys in PRICE_TABLE; there is no second AirPods ledger.
// A currency or bundle-discount change on the phone-case row is therefore
// the AirPods price too.
// ─────────────────────────────────────────────────────────────────────────────

export const AIRPODS_STYLES = [
  "Case + Charm",
  "Case Only",
  "Charm Only",
] as const;

export type AirpodsStyle = (typeof AIRPODS_STYLES)[number];

const AIRPODS_STYLE_SET: ReadonlySet<string> = new Set(AIRPODS_STYLES);

export function isAirpodsStyle(style: string): style is AirpodsStyle {
  return AIRPODS_STYLE_SET.has(style);
}

/** The three styles every newly ingested AirPods case offers. */
export function defaultAirpodsStyles(): AirpodsStyle[] {
  return [...AIRPODS_STYLES];
}

// ─────────────────────────────────────────────────────────────────────────────
// Shipping — single source of truth shared by the client cart and the server
// checkout, so the total the buyer sees pre-checkout matches Stripe exactly.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Free-shipping threshold, flat rate, and the merchandise minimum we will
 * ship, per currency, in minor units (cents).
 *
 * `minOrderCents` is the bag total after discounts and before shipping.
 * USD is $15. The other currencies use the same ratio as the free-shipping
 * threshold ($35 → $49 / $270 / ¥250), rounded to the nearest whole unit,
 * so Charm Only stays under the line and Case Only stays over it everywhere
 * we charge.
 */
export const SHIPPING: Record<
  string,
  { freeOverCents: number; flatCents: number; minOrderCents: number }
> = {
  USD: { freeOverCents: 3500, flatCents: 499, minOrderCents: 1500 },
  CAD: { freeOverCents: 4900, flatCents: 699, minOrderCents: 2100 },
  HKD: { freeOverCents: 27000, flatCents: 3900, minOrderCents: 11600 },
  CNY: { freeOverCents: 25000, flatCents: 3500, minOrderCents: 10700 },
};

/** Validated storefront currency used by public promotional copy. */
export const STORE_CURRENCY = (() => {
  const configured = (
    process.env.NEXT_PUBLIC_STORE_CURRENCY ?? "USD"
  ).toUpperCase();
  return configured in SHIPPING ? configured : "USD";
})();

function shippingCurrency(currency: string): string {
  const normalized = currency.toUpperCase();
  return normalized in SHIPPING ? normalized : "USD";
}

/** Whole units drop the trailing zeros; $4.99 stays $4.99. */
function formatMinorUnits(cents: number, currency: string): string {
  const selected = shippingCurrency(currency);
  const amount = cents / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: selected,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

/** Human-readable threshold derived from the checkout shipping table. */
export function formatShippingThreshold(currency = STORE_CURRENCY): string {
  const selected = shippingCurrency(currency);
  return formatMinorUnits(SHIPPING[selected].freeOverCents, selected);
}

/** Flat rate charged when the order is under the free-shipping threshold. */
export function formatShippingFlat(currency = STORE_CURRENCY): string {
  const selected = shippingCurrency(currency);
  return formatMinorUnits(SHIPPING[selected].flatCents, selected);
}

/** Merchandise minimum required before an order can ship. */
export function formatOrderMinimum(currency = STORE_CURRENCY): string {
  const selected = shippingCurrency(currency);
  return formatMinorUnits(SHIPPING[selected].minOrderCents, selected);
}

export const FREE_SHIPPING_OFFER =
  `Free standard shipping for orders over ${formatShippingThreshold()}`;

export type ShippingQuote = {
  shippingCents: number;
  freeOverCents: number;
  flatCents: number;
  /** Cents still needed to unlock free shipping (0 if already qualified). */
  remainingCents: number;
  qualifiesFree: boolean;
};

/** Compute the shipping quote for a subtotal (in cents) and currency. */
export function shippingQuote(
  currency: string,
  subtotalCents: number,
): ShippingQuote {
  const cfg = SHIPPING[currency?.toUpperCase()] ?? SHIPPING.USD;
  const qualifiesFree = subtotalCents >= cfg.freeOverCents;
  return {
    shippingCents: qualifiesFree ? 0 : cfg.flatCents,
    freeOverCents: cfg.freeOverCents,
    flatCents: cfg.flatCents,
    remainingCents: Math.max(0, cfg.freeOverCents - subtotalCents),
    qualifiesFree,
  };
}

export type OrderMinimum = {
  minimumCents: number;
  /** Merchandise cents counted toward the minimum. */
  countedCents: number;
  remainingCents: number;
  qualifies: boolean;
  /** 0–100, for the bag progress bar. */
  progress: number;
};

/**
 * Whether a bag can ship.
 *
 * Count merchandise after discounts and before shipping — the same figure
 * the order summary charges for the items. A coupon cannot lower an order
 * under this line and still check out.
 */
export function orderMinimum(
  currency: string,
  merchandiseCents: number,
): OrderMinimum {
  const cfg = SHIPPING[currency?.toUpperCase()] ?? SHIPPING.USD;
  const countedCents = Math.max(0, Math.round(merchandiseCents));
  const remainingCents = Math.max(0, cfg.minOrderCents - countedCents);
  return {
    minimumCents: cfg.minOrderCents,
    countedCents,
    remainingCents,
    qualifies: countedCents >= cfg.minOrderCents,
    progress: Math.min(
      100,
      Math.round((countedCents / cfg.minOrderCents) * 100),
    ),
  };
}

/** The sentence checkout, the bag, and the API all show for a short bag. */
export function shippingMinimumMessage(
  currency: string,
  remainingCents: number,
): string {
  return `Add ${formatMinorUnits(remainingCents, currency)} to reach the ${formatOrderMinimum(currency)} shipping minimum.`;
}

/** One-line rule, in the shopper's currency. */
export function shippingMinimumDetail(currency = STORE_CURRENCY): string {
  return `We ship orders of ${formatOrderMinimum(currency)} or more, after any discount and before shipping.`;
}

/** Currency used when an unknown currency is requested. */
const FALLBACK_CURRENCY = "USD";

function tableFor(currency: string, productType?: string): Record<Style, number> {
  const book =
    productType === "iphone_duo_case" ? DUO_PRICE_TABLE : PRICE_TABLE;
  return book[currency?.toUpperCase()] ?? book[FALLBACK_CURRENCY];
}

/**
 * Price for a given style + currency. Falls back to the default style.
 * Pass `iphone_duo_case` to read {@link DUO_PRICE_TABLE}.
 */
export function getStylePrice(
  style: string | undefined,
  currency: string,
  productType?: string,
): number {
  const table = tableFor(currency, productType);
  if (style && style in table) return table[style as Style];
  return table[DEFAULT_STYLE];
}

/**
 * Prices an operator can assign to any offered style, in ladder order.
 * One entry per distinct amount, so two bundles that share a price list once.
 * iPhone USD is 39.99, 34.99, 24.99, 12.99. Duo USD is 43.99, 39.99, 34.99, 24.99, 12.99.
 */
export function stylePriceChoices(
  currency: string,
  productType?: string,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const style of STYLES) {
    const label = getStylePrice(style, currency, productType).toFixed(2);
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}

/** Canonical style → amount, in the product's currency. Only real deltas. */
export type StylePriceOverrides = Partial<Record<Style, number>>;

export function normalizeStylePrices(raw: unknown): StylePriceOverrides {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const out: StylePriceOverrides = {};
  for (const style of STYLES) {
    const value = source[style];
    const amount =
      typeof value === "number"
        ? value
        : typeof value === "string"
          ? Number(value)
          : Number.NaN;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000) continue;
    out[style] = Math.round(amount * 100) / 100;
  }
  return out;
}

/** The amount a shopper pays: a listing override, otherwise that type's table. */
export function effectiveStylePrice(
  style: string,
  currency: string,
  overrides?: unknown,
  productType?: string,
): number {
  const saved = normalizeStylePrices(overrides)[style as Style];
  if (saved != null) return saved;
  return getStylePrice(style, currency, productType);
}

/**
 * Keep only prices that differ from the shared table. An unchanged field is
 * not stored, so a later catalog-wide price change still reaches that listing.
 */
export function stylePricesForSave(
  entered: Record<string, string | number>,
  currency: string,
  offered: readonly string[],
  productType?: string,
): { ok: true; prices: StylePriceOverrides } | { ok: false; message: string } {
  const prices: StylePriceOverrides = {};
  for (const style of offered) {
    if (!(STYLES as readonly string[]).includes(style)) continue;
    const raw = entered[style];
    const amount = typeof raw === "number" ? raw : Number(String(raw ?? "").trim());
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000) {
      return { ok: false, message: `${style} needs a price greater than 0.` };
    }
    const rounded = Math.round(amount * 100) / 100;
    if (Math.abs(rounded - getStylePrice(style, currency, productType)) >= 0.005) {
      prices[style as Style] = rounded;
    }
  }
  return { ok: true, prices };
}

/** Text the price inputs show: override, or that type's table to two decimals. */
export function displayedStylePrices(
  styles: readonly string[],
  currency: string,
  overrides?: unknown,
  productType?: string,
): Record<string, string> {
  const saved = normalizeStylePrices(overrides);
  const out: Record<string, string> = {};
  for (const style of styles) {
    out[style] = (
      saved[style as Style] ?? getStylePrice(style, currency, productType)
    ).toFixed(2);
  }
  return out;
}

/**
 * Entry ("from") price — Case Only on the iPhone table, unless `productType`
 * is `iphone_duo_case`.
 */
export function getBasePrice(currency: string, productType?: string): number {
  return tableFor(currency, productType)[DEFAULT_STYLE];
}

/**
 * Price for an AirPods style + currency.
 *
 * Reads PRICE_TABLE so AirPods Case + Charm / Case Only / Charm Only can
 * never drift from the matching phone-case row. A grip (or unknown) style is
 * not an AirPods SKU — it prices as Case Only rather than charging a grip
 * the listing does not sell.
 */
export function getAirpodsStylePrice(
  style: string | undefined,
  currency: string,
): number {
  return getStylePrice(
    style && isAirpodsStyle(style) ? style : DEFAULT_STYLE,
    currency,
  );
}

/** Entry ("from") price for an AirPods case — Case Only, same as iPhone. */
export function getAirpodsBasePrice(currency: string): number {
  return getBasePrice(currency);
}

/**
 * iPhone and iPhone Duo share the six Style names. Duo prices are
 * {@link DUO_PRICE_TABLE}, not {@link PRICE_TABLE}. Duo is not a value on
 * `IPHONE_MODELS`.
 */
export function usesIphoneStyleTable(productType: string): boolean {
  return productType === "iphone_case" || productType === "iphone_duo_case";
}

/**
 * Magnetic grips have no Style axis. They charge the iPhone case price
 * (Case Only) in every currency, including after the shared table changes.
 */
export function pricedAsIphoneCase(productType: string): boolean {
  return productType === "magnetic_grip";
}

/**
 * Canonical price first shown for a product.
 *
 * Types with a live Style table (iPhone, iPhone Duo, AirPods) are priced from
 * that type's table so listing cards stay in lock-step with the PDP. Magnetic
 * grips use the iPhone case price. Everything else uses its stored catalog
 * price. Cards, PDP metadata, JSON-LD and merchant feeds all call this
 * boundary so a crawler can never see a different price from the shopper.
 */
export function getProductEntryPrice(
  productType: string,
  storedPrice: string | number,
  currency: string,
): number {
  if (productType === "iphone_duo_case") {
    return getBasePrice(currency, productType);
  }
  if (
    productType === "iphone_case" ||
    productType === "airpod_case" ||
    pricedAsIphoneCase(productType)
  ) {
    return getBasePrice(currency);
  }

  const parsed = Number(storedPrice);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/** The two option axes every phone-case product carries, in display order. */
export function defaultPhoneCaseOptions(): { name: string; values: string[] }[] {
  return [
    { name: MODEL_OPTION_NAME, values: defaultModels() },
    { name: STYLE_OPTION_NAME, values: [...STYLES] },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-product style availability
//
// Not every product physically ships with a grip and/or a charm. A product's
// offered styles are derived from what add-ons exist for it:
//   • grip + charm → all 6 styles
//   • grip only    → Case + Grip, Case Only, Grip Only
//   • charm only   → Case + Charm, Case Only, Charm Only
//   • neither      → Case Only
// The "Case Only" style is always available (every product has a case).
// ─────────────────────────────────────────────────────────────────────────────

/** Which add-ons a product offers. `Case Only` always exists implicitly. */
export type StyleAddons = { hasGrip: boolean; hasCharm: boolean };

/**
 * Canonical, price-ordered list of styles a product should offer given the
 * add-ons it ships with. Always ordered most → least complete and always
 * includes "Case Only".
 */
export function stylesForAddons({ hasGrip, hasCharm }: StyleAddons): Style[] {
  const out: Style[] = [];
  if (hasGrip && hasCharm) out.push("Case + Grip + Charm");
  if (hasGrip) out.push("Case + Grip");
  if (hasCharm) out.push("Case + Charm");
  out.push("Case Only");
  if (hasGrip) out.push("Grip Only");
  if (hasCharm) out.push("Charm Only");
  return out;
}

/**
 * Infer add-ons from an arbitrary set of style values (e.g. what's currently
 * stored on a product's "Style" option). A product "has grip" if any offered
 * style mentions grip, and likewise for charm.
 */
export function addonsFromStyles(styles: readonly string[]): StyleAddons {
  return {
    hasGrip: styles.some((s) => /grip/i.test(s)),
    hasCharm: styles.some((s) => /charm/i.test(s)),
  };
}

/** Sort an arbitrary list of style strings into the canonical price order. */
export function orderStyles(styles: readonly string[]): Style[] {
  const seen = new Set<string>();
  return STYLES.filter((s) => styles.includes(s) && !seen.has(s) && seen.add(s));
}

/** The default style to preselect, given a product's available styles. */
export function defaultStyleFor(styles: readonly string[]): string {
  if (styles.includes(DEFAULT_STYLE)) return DEFAULT_STYLE;
  return orderStyles(styles)[0] ?? styles[0] ?? DEFAULT_STYLE;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-image style tagging
//
// A photograph shows exactly one physical configuration of the product, so an
// image carries AT MOST ONE style tag. `product_images.style_tags` stays an
// array because the empty case is meaningful — "universal": a lifestyle, detail
// or packaging shot that doesn't represent any single variation.
//
// The storefront resolves a style to its photo with `find(img =>
// img.styleTags.includes(style))`, so a photo tagged with several styles
// quietly becomes the representative shot for all of them. The vision
// classifier used to be prompted to tag inclusively, which is how multi-tagged
// rows got into the catalogue in the first place. Every reader and writer now
// funnels through `normalizeImageStyleTags`, so legacy rows and new writes both
// collapse to the one configuration the photo actually depicts.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Collapse arbitrary tag input to the at-most-one-tag form.
 *
 * Canonical bundles are ranked most → least complete ({@link STYLES}), so a
 * photo tagged `["Case + Grip + Charm", "Case + Grip"]` keeps the bundle
 * genuinely on camera. Unrecognized values are dropped unless they appear in
 * `offered` — that is how an operator-defined custom variation ("Hello Kitty
 * + Charm") survives on a photo without opening the door to typos.
 *
 * When `offered` is supplied, styles the product no longer sells are also
 * dropped (the photo becomes universal rather than dangling).
 *
 * @returns `[]` (universal) or a single-element array. Never longer.
 */
export function normalizeImageStyleTags(
  tags: readonly string[] | null | undefined,
  offered?: readonly string[],
): string[] {
  if (!tags || tags.length === 0) return [];
  const allowed = offered ? new Set<string>(offered) : null;
  const ranked = orderStyles(tags).filter((s) => !allowed || allowed.has(s));
  if (ranked.length > 0) return [ranked[0]];
  if (!allowed) return [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value || !allowed.has(value)) continue;
    return [value];
  }
  return [];
}

/** The single style a photo represents, or `null` when it's universal. */
export function imageStyleTag(
  tags: readonly string[] | null | undefined,
  offered?: readonly string[],
): string | null {
  return normalizeImageStyleTags(tags, offered)[0] ?? null;
}

/**
 * The stored form for a single-select choice (`null` = universal).
 *
 * Pass `offered` when the choice may be a custom variation; without it only
 * canonical bundles survive (so a typo cannot become a tag).
 */
export function styleTagsFor(
  style: string | null | undefined,
  offered?: readonly string[],
): string[] {
  return style ? normalizeImageStyleTags([style], offered) : [];
}

/**
 * Whether `tags` is already canonical, so callers can skip a no-op write.
 * Compares element-wise: normalization is both a cardinality cap and a filter,
 * so a same-length list can still differ (an unoffered tag became universal).
 */
export function imageStyleTagsAreCanonical(
  tags: readonly string[] | null | undefined,
  offered?: readonly string[],
): boolean {
  const next = normalizeImageStyleTags(tags, offered);
  return next.length === (tags?.length ?? 0) && next[0] === tags?.[0];
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-product iPhone model availability
//
// Every phone-case product is sold for a *subset* of the master model list —
// e.g. a mold that only fits iPhone 15→17. Which models a product offers is
// stored as the `values` array of its "iPhone Model" product_option row, so
// narrowing the set here automatically narrows the buyer's choices on the PDP.
//
// Models are grouped into generations so the admin can pick a contiguous range
// (e.g. "13/14 → 17") in one gesture, then fine-tune individual variants.
// ─────────────────────────────────────────────────────────────────────────────

export type IphoneGeneration = {
  /** Stable id used for range math (also the headline number shown in the UI). */
  id: string;
  /** Human label for the generation group. */
  label: string;
  /** The models that belong to this generation, in master order. */
  models: string[];
};

/**
 * Generations in release order (oldest → newest). The union of every group's
 * `models` must equal {@link IPHONE_MODELS} exactly — this is asserted below.
 */
export const IPHONE_GENERATIONS: IphoneGeneration[] = [
  {
    id: "14",
    label: "iPhone 13 / 14",
    models: ["iPhone 14 / 13", "iPhone 14 Pro", "iPhone 14 Pro Max"],
  },
  {
    id: "15",
    label: "iPhone 15",
    models: ["iPhone 15", "iPhone 15 Pro", "iPhone 15 Pro Max"],
  },
  {
    id: "16",
    label: "iPhone 16",
    models: ["iPhone 16", "iPhone 16 Pro", "iPhone 16 Pro Max"],
  },
  {
    id: "17",
    label: "iPhone 17",
    models: ["iPhone 17", "iPhone 17 Pro", "iPhone 17 Pro Max"],
  },
  {
    id: "18",
    label: "iPhone 18",
    models: ["iPhone 18 Pro", "iPhone 18 Pro Max"],
  },
];

/**
 * Inclusive generation span the catalogue currently cuts cases for.
 *
 * Derived from {@link IPHONE_GENERATIONS} so about/FAQ/device copy cannot
 * drift a year behind the picker. The 13/14 mould contributes both numerals;
 * a Pro-only generation (18) still contributes its year.
 */
function deriveIphoneFit() {
  const series = [
    ...new Set(
      IPHONE_GENERATIONS.flatMap((g) =>
        g.models.flatMap((m) => m.match(/\d+/g) ?? []),
      ),
    ),
  ].sort((a, b) => Number(a) - Number(b));
  const oldest = series[0] ?? "";
  const newest = series[series.length - 1] ?? "";
  const listed =
    series.length <= 1
      ? `iPhone ${series[0] ?? ""}`.trim()
      : series.length === 2
        ? `iPhone ${series[0]} and ${series[1]}`
        : `iPhone ${series.slice(0, -1).join(", ")}, and ${series[series.length - 1]}`;
  return {
    oldest,
    newest,
    series,
    /** "iPhone 13 through iPhone 18" */
    through: `iPhone ${oldest} through iPhone ${newest}`,
    /** "iPhone 13 through 18" */
    throughShort: `iPhone ${oldest} through ${newest}`,
    /** "iPhone 13–18" */
    dash: `iPhone ${oldest}–${newest}`,
    /** "iPhone 13, 14, 15, 16, 17, and 18" */
    listed,
  };
}

export const IPHONE_FIT = deriveIphoneFit();

/** Sort an arbitrary list of model strings into canonical master order. */
export function orderModels(models: readonly string[]): string[] {
  const seen = new Set<string>();
  return IPHONE_MODELS.filter(
    (m) => models.includes(m) && !seen.has(m) && seen.add(m),
  );
}

/** The generation id a given model belongs to (or null if unrecognized). */
export function generationOf(model: string): string | null {
  return IPHONE_GENERATIONS.find((g) => g.models.includes(model))?.id ?? null;
}

/**
 * Where a model sits within its generation. Shoppers think in tiers before they
 * think in years ("I have the Pro Max"), so the PDP keeps the tier fixed when
 * they move between generations instead of dumping them back on the base model.
 */
export type ModelTier = "base" | "pro" | "pro-max";

export function modelTier(model: string): ModelTier {
  if (/pro\s*max$/i.test(model)) return "pro-max";
  if (/pro$/i.test(model)) return "pro";
  return "base";
}

/**
 * Split an offered model set into generation groups, oldest → newest, dropping
 * generations the product doesn't sell.
 *
 * Models outside the master map (a hand-edited row, a phone released after this
 * table was last touched) are collected into a trailing group rather than
 * discarded — a model a product genuinely sells must never become unpickable.
 */
export function groupModelsByGeneration(
  models: readonly string[],
): IphoneGeneration[] {
  const offered = new Set(models);
  const groups = IPHONE_GENERATIONS.map((g) => ({
    ...g,
    models: g.models.filter((m) => offered.has(m)),
  })).filter((g) => g.models.length > 0);

  const ungrouped = models.filter((m) => generationOf(m) === null);
  if (ungrouped.length > 0) {
    groups.push({ id: "other", label: "Other models", models: [...ungrouped] });
  }
  return groups;
}

/**
 * Every model within an inclusive generation range, in master order.
 * Accepts the two endpoints in any order (auto-normalized low → high).
 */
export function modelsForGenerationRange(
  fromGenId: string,
  toGenId: string,
): string[] {
  const ids = IPHONE_GENERATIONS.map((g) => g.id);
  let a = ids.indexOf(fromGenId);
  let b = ids.indexOf(toGenId);
  if (a === -1 || b === -1) return [];
  if (a > b) [a, b] = [b, a];
  return IPHONE_GENERATIONS.slice(a, b + 1).flatMap((g) => g.models);
}

/**
 * The shared 13/14 mould. It stays in {@link IPHONE_MODELS} so an operator can
 * turn it on. New listings leave the whole 13/14 generation off.
 */
export const IPHONE_14_13_MODEL = "iPhone 14 / 13";

/** Generation ids a new listing leaves unchecked. Still available in the picker. */
const DEFAULT_OFF_GENERATION_IDS = new Set(["14"]);

/** Models a new iPhone-case listing offers. Excludes the iPhone 13/14 generation. */
export function defaultModels(): string[] {
  const off = new Set(
    IPHONE_GENERATIONS.filter((g) => DEFAULT_OFF_GENERATION_IDS.has(g.id)).flatMap(
      (g) => g.models,
    ),
  );
  return IPHONE_MODELS.filter((model) => !off.has(model));
}

/** Range-picker start: the oldest generation a new listing actually offers. */
export function defaultModelRangeFromId(): string {
  const offered = new Set(defaultModels());
  return (
    IPHONE_GENERATIONS.find((g) => g.models.some((m) => offered.has(m)))?.id ??
    IPHONE_GENERATIONS[0]!.id
  );
}

/**
 * Compact, human-readable summary of an offered model set for table/badge
 * display — e.g. "iPhone 15–17", "iPhone 16", "All models", "8 of 15 models".
 */
export function summarizeModels(models: readonly string[]): string {
  const ordered = orderModels(models);
  if (ordered.length === 0) return "No models";
  if (ordered.length === IPHONE_MODELS.length) return "All models";

  const set = new Set(ordered);
  const fullGens = IPHONE_GENERATIONS.filter((g) =>
    g.models.every((m) => set.has(m)),
  );
  const coveredByFull = fullGens.reduce((n, g) => n + g.models.length, 0);

  // The selection is exactly some whole generations → show a clean range.
  // A non-numeric generation id is appended by name instead of joining the year span.
  if (fullGens.length > 0 && coveredByFull === ordered.length) {
    return formatFullGenerations(fullGens);
  }
  return `${ordered.length} of ${IPHONE_MODELS.length} models`;
}

function formatFullGenerations(gens: readonly IphoneGeneration[]): string {
  const numbered = gens.filter((g) => /^\d+$/.test(g.id));
  const named = gens.filter((g) => !/^\d+$/.test(g.id));
  const range =
    numbered.length === 0
      ? ""
      : numbered.length === 1
        ? `iPhone ${numbered[0]!.id}`
        : `iPhone ${numbered[0]!.id}–${numbered[numbered.length - 1]!.id}`;
  const extras = named.map((g) => g.label);
  if (range && extras.length > 0) return `${range}, ${extras.join(", ")}`;
  if (range) return range;
  return extras.join(", ");
}

/**
 * The model a product page opens on: the newest offered generation, first
 * SKU in that generation (base → Pro → Pro Max). Launch traffic is for the
 * phone that just shipped, not the mould from three years ago.
 *
 * iPhone Duo is not in this list. It is a different mould and its own product
 * line, so a numbered iPhone case must not open on it.
 */
export function defaultModelFor(models: readonly string[]): string {
  const ordered = orderModels(models);
  const pool = ordered.length > 0 ? ordered : [...models];
  if (pool.length === 0) return IPHONE_MODELS[IPHONE_MODELS.length - 1] ?? "";

  const newest = [...IPHONE_GENERATIONS]
    .reverse()
    .find((g) => g.models.some((m) => pool.includes(m)));
  if (newest) {
    const pick = newest.models.find((m) => pool.includes(m));
    if (pick) return pick;
  }
  return pool[pool.length - 1] ?? "";
}

/**
 * Add every SKU of a generation to an offered set, keeping canonical order
 * and preserving any unrecognized hand-edited values. Used when a new iPhone
 * ships and every existing listing should gain it without widening older
 * generations the operator had already narrowed.
 */
export function extendModelsWithGeneration(
  models: readonly string[],
  generationId: string,
): string[] {
  const gen = IPHONE_GENERATIONS.find((g) => g.id === generationId);
  const merged = [...models, ...(gen?.models ?? [])];
  const ordered = orderModels(merged);
  const seen = new Set(ordered);
  for (const model of merged) {
    if (!seen.has(model)) {
      ordered.push(model);
      seen.add(model);
    }
  }
  return ordered;
}

// Fail fast at module load if the generation map drifts from the master list.
if (process.env.NODE_ENV !== "production") {
  const flat = IPHONE_GENERATIONS.flatMap((g) => g.models);
  const missing = IPHONE_MODELS.filter((m) => !flat.includes(m));
  if (missing.length > 0 || flat.length !== IPHONE_MODELS.length) {
    throw new Error(
      `IPHONE_GENERATIONS is out of sync with IPHONE_MODELS (missing: ${missing.join(", ")})`,
    );
  }
  const styleSet = new Set<string>(STYLES);
  const missingAirpods = AIRPODS_STYLES.filter((s) => !styleSet.has(s));
  if (missingAirpods.length > 0) {
    throw new Error(
      `AIRPODS_STYLES must be a subset of STYLES (missing: ${missingAirpods.join(", ")})`,
    );
  }
  for (const [currency, table] of Object.entries(PRICE_TABLE)) {
    for (const style of AIRPODS_STYLES) {
      if (getAirpodsStylePrice(style, currency) !== table[style]) {
        throw new Error(
          `AirPods ${style} in ${currency} drifted from PRICE_TABLE`,
        );
      }
    }
  }
  for (const currency of Object.keys(PRICE_TABLE)) {
    const duo = DUO_PRICE_TABLE[currency];
    if (!duo) {
      throw new Error(`DUO_PRICE_TABLE is missing ${currency}`);
    }
    let previous = Number.POSITIVE_INFINITY;
    for (const style of STYLES) {
      if (duo[style] > previous + 0.001) {
        throw new Error(
          `DUO_PRICE_TABLE ${currency} ${style} is above the fuller bundle`,
        );
      }
      previous = duo[style];
    }
    if (duo["Grip Only"] !== PRICE_TABLE[currency]["Grip Only"]) {
      throw new Error(
        `Duo Grip Only in ${currency} must match the iPhone Grip Only price`,
      );
    }
  }
  for (const [currency, rates] of Object.entries(SHIPPING)) {
    if (
      rates.minOrderCents <= 0 ||
      rates.minOrderCents >= rates.freeOverCents
    ) {
      throw new Error(
        `Shipping minimum for ${currency} must sit below the free-shipping threshold`,
      );
    }
    const table = PRICE_TABLE[currency];
    if (!table) {
      throw new Error(`SHIPPING has ${currency} but PRICE_TABLE does not`);
    }
    const charmCents = Math.round(table["Charm Only"] * 100);
    const caseCents = Math.round(table["Case Only"] * 100);
    if (charmCents >= rates.minOrderCents || caseCents < rates.minOrderCents) {
      throw new Error(
        `Shipping minimum for ${currency} must sit between Charm Only and Case Only`,
      );
    }
    const duo = DUO_PRICE_TABLE[currency];
    if (!duo) {
      throw new Error(`SHIPPING has ${currency} but DUO_PRICE_TABLE does not`);
    }
    const duoCharmCents = Math.round(duo["Charm Only"] * 100);
    const duoCaseCents = Math.round(duo["Case Only"] * 100);
    if (
      duoCharmCents >= rates.minOrderCents ||
      duoCaseCents < rates.minOrderCents
    ) {
      throw new Error(
        `Duo shipping minimum for ${currency} must sit between Charm Only and Case Only`,
      );
    }
  }
}
