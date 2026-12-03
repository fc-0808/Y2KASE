/**
 * Device taxonomy — the "Shop by device" browse axis.
 *
 * Unlike collections (which are content-managed rows in the DB), device
 * classification is *derived* from a product's {@link ProductTypeId}: every
 * iPhone case already declares `productType = "iphone_case"`, so we don't need
 * to store device membership separately. This file is the single, config-driven
 * source of truth that maps the buyer-facing device tree (Apple → iPhone,
 * AirPods, …; Samsung → Galaxy; Google → Pixel) onto those product types.
 *
 * Keeping it as code (mirroring the product-type REGISTRY) means the device
 * mega-menu, `/products?device=…` filtering, collection Device facets and
 * device landing pages all stay in sync from one place.
 */
import type { ProductTypeId } from "./types";

/** A single selectable device, e.g. "iPhone" or "Apple Watch". */
export type DeviceNode = {
  /** URL slug used in `/products?device=<id>`. */
  id: string;
  label: string;
  /** Product types that belong to this device. */
  productTypes: ProductTypeId[];
  /** Emoji shown as a lightweight icon in menus. */
  icon: string;
  /**
   * Merchandising hold: the line is not for sale yet, even if a stray SKU
   * exists. Liveness also requires active stock — see {@link deviceIsLive}.
   */
  comingSoon?: boolean;
  /**
   * Keep `/devices/<id>` as the browse URL before the first SKU exists.
   * The tile still reads as not live, and the sitemap still waits for stock.
   */
  landingWhileEmpty?: boolean;
  /**
   * Shopper phrase for search, facets and "shop by brand".
   * Defaults to `${label} cases`. Set when the line is not cases.
   */
  catalogLabel?: string;
};

/**
 * Where a family lives in the URL.
 *
 * `devices` is compatibility: iPhone, AirPods, a grip that snaps to a phone.
 * `stationery` is everything that is not a device fit — sticker sheets now,
 * notebooks and pens when they arrive. CASETiFY keeps the same split
 * (`/iphone-cases` versus `/accessory`). A notebook must not inherit `/devices`.
 */
export type BrowseRoot = "devices" | "stationery";

/** A brand grouping of devices, e.g. "Apple", "Samsung". */
export type DeviceFamily = {
  id: string;
  label: string;
  /** Emoji/logo glyph for the family header. */
  icon: string;
  /** Public URL prefix. Omitted families stay under `/devices`. */
  browseRoot?: BrowseRoot;
  devices: DeviceNode[];
};

/** Department home for goods that are not a phone, tablet or earbud fit. */
export const STATIONERY_PATH = "/stationery";

/**
 * Lines the stationery shop will carry before they have a product type.
 * A real line replaces the row with a {@link DeviceNode} on the stationery
 * family, the way stickers already work.
 */
export const STATIONERY_NEXT = [
  {
    id: "notebooks",
    label: "Notebooks",
    detail: "Character notebooks, for the same shop as the sticker sheets.",
  },
  {
    id: "pens",
    label: "Pens",
    detail: "Pens and other small desk pieces, beside the notebooks.",
  },
] as const;

export const DEVICE_FAMILIES: DeviceFamily[] = [
  {
    id: "apple",
    label: "Apple",
    icon: "",
    devices: [
      {
        id: "iphone",
        label: "iPhone",
        productTypes: ["iphone_case"],
        icon: "📱",
      },
      {
        id: "iphone-duo",
        label: "iPhone Duo",
        productTypes: ["iphone_duo_case"],
        icon: "📱",
        /**
         * The foldable has no designs yet, but the section is the destination
         * anyway. Numbered iPhone cases do not fit it, so shoppers must not
         * land in that grid.
         */
        landingWhileEmpty: true,
      },
      {
        id: "magnetic-grips",
        label: "Magnetic Grips",
        catalogLabel: "Magnetic Grips",
        productTypes: ["magnetic_grip"],
        icon: "🧲",
        /**
         * The section is the destination before the first grip is published.
         * A grip is not an iPhone case, so an empty grid must not 404 into
         * the case shop.
         */
        landingWhileEmpty: true,
      },
      {
        id: "airpods",
        label: "AirPods",
        productTypes: ["airpod_case"],
        icon: "🎧",
      },
      {
        id: "macbook",
        label: "MacBook",
        productTypes: ["macbook_case"],
        icon: "💻",
        comingSoon: true,
      },
      {
        id: "apple-watch",
        label: "Apple Watch",
        productTypes: ["watch_band"],
        icon: "⌚",
        comingSoon: true,
      },
      {
        id: "ipad",
        label: "iPad",
        productTypes: ["ipad_case"],
        icon: "📟",
        comingSoon: true,
      },
      {
        id: "apple-accessories",
        label: "Apple Accessories",
        productTypes: ["apple_accessory"],
        icon: "✨",
        comingSoon: true,
      },
    ],
  },
  {
    id: "samsung",
    label: "Samsung",
    icon: "",
    devices: [
      {
        id: "galaxy",
        label: "Galaxy",
        productTypes: ["samsung_case"],
        icon: "📱",
        comingSoon: true,
      },
    ],
  },
  {
    id: "google",
    label: "Google",
    icon: "",
    devices: [
      {
        id: "pixel",
        label: "Pixel",
        productTypes: ["pixel_case"],
        icon: "📱",
        comingSoon: true,
      },
    ],
  },
  {
    id: "more",
    label: "More devices",
    icon: "",
    devices: [
      {
        id: "kindle",
        label: "Kindle",
        productTypes: ["kindle_case"],
        icon: "📖",
        comingSoon: true,
      },
    ],
  },
  {
    id: "stationery",
    label: "Stationery",
    icon: "",
    browseRoot: "stationery",
    devices: [
      {
        id: "stickers",
        label: "Stickers",
        catalogLabel: "Stickers",
        productTypes: ["sticker"],
        icon: "🎀",
        landingWhileEmpty: true,
      },
    ],
  },
];

const DEVICE_BY_ID = new Map<string, DeviceNode>(
  DEVICE_FAMILIES.flatMap((f) => f.devices.map((d) => [d.id, d])),
);

const FAMILY_OF_DEVICE = new Map<string, DeviceFamily>(
  DEVICE_FAMILIES.flatMap((f) => f.devices.map((d) => [d.id, f])),
);

// Reverse indexes: product type → the device / family that owns it. Built once
// so admin grouping and any type→device breadcrumb stay O(1) and config-driven.
const DEVICE_OF_TYPE = new Map<string, DeviceNode>(
  DEVICE_FAMILIES.flatMap((f) =>
    f.devices.flatMap((d) => d.productTypes.map((t) => [t, d] as const)),
  ),
);

const FAMILY_OF_TYPE = new Map<string, DeviceFamily>(
  DEVICE_FAMILIES.flatMap((f) =>
    f.devices.flatMap((d) => d.productTypes.map((t) => [t, f] as const)),
  ),
);

/** URL prefix for a device. Phone fit stays `/devices`; stationery does not. */
export function browseRootOf(device: DeviceNode): BrowseRoot {
  return FAMILY_OF_DEVICE.get(device.id)?.browseRoot ?? "devices";
}

/** Canonical landing path, e.g. `/devices/iphone` or `/stationery/stickers`. */
export function deviceBrowsePath(device: DeviceNode): string {
  return `/${browseRootOf(device)}/${device.id}`;
}

/** Look up a device node by its slug. */
export function findDevice(id: string): DeviceNode | undefined {
  return DEVICE_BY_ID.get(id);
}

/** The family a device belongs to (for breadcrumbs / headers). */
export function familyOfDevice(id: string): DeviceFamily | undefined {
  return FAMILY_OF_DEVICE.get(id);
}

/** Flat list of every device across all families, in menu order. */
export function allDevices(): DeviceNode[] {
  return DEVICE_FAMILIES.flatMap((f) => f.devices);
}

/**
 * The device a product type belongs to — the reverse of
 * {@link deviceProductTypes}. Lets the admin group a flat product list into the
 * same device tree the storefront uses, from the product's `productType` alone.
 */
export function deviceOfProductType(
  productTypeId: string,
): DeviceNode | undefined {
  return DEVICE_OF_TYPE.get(productTypeId);
}

/** The brand family a product type belongs to (Apple, Samsung, …). */
export function familyOfProductType(
  productTypeId: string,
): DeviceFamily | undefined {
  return FAMILY_OF_TYPE.get(productTypeId);
}

/**
 * The product types a `device` filter should match, or null if the id is
 * unknown (caller should then ignore the filter rather than match nothing).
 */
export function deviceProductTypes(id: string): ProductTypeId[] | null {
  return DEVICE_BY_ID.get(id)?.productTypes ?? null;
}

/** True when `id` is a real device slug, including lines still flagged comingSoon. */
export function isDeviceId(id: string): boolean {
  return DEVICE_BY_ID.has(id);
}

/** Human label for a device id, falling back to the raw id. */
export function deviceLabel(id: string): string {
  return DEVICE_BY_ID.get(id)?.label ?? id;
}

/**
 * Shopper-facing phrase for one device, e.g. "iPhone cases", "Magnetic Grips".
 *
 * Accessories and magnetic grips are already the product name and must not
 * grow a second "cases".
 */
export function deviceCatalogLabel(device: DeviceNode): string {
  if (device.catalogLabel) return device.catalogLabel;
  if (device.id === "apple-accessories" || device.id === "stickers") {
    return device.label;
  }
  return `${device.label} cases`;
}

/**
 * Shopper-facing facet / chip label, e.g. "iPhone cases", "AirPods cases".
 *
 * Accessories are already a plural group name and must not grow a second noun.
 */
export function deviceFilterLabel(id: string): string {
  const device = DEVICE_BY_ID.get(id);
  if (!device) return id;
  return deviceCatalogLabel(device);
}

/**
 * A device landing is live when it is not merchandised as comingSoon and —
 * when a stock snapshot is supplied — has at least one active SKU.
 *
 * Omit `stocked` when the catalog mix is unknown (static params, unit tests).
 * An empty snapshot is *known* emptiness: AirPods with zero live SKUs must
 * not claim `/devices/airpods`.
 */
export function deviceIsLive(
  device: DeviceNode,
  stocked?: Record<string, number>,
): boolean {
  if (device.comingSoon) return false;
  if (stocked === undefined) return true;
  return (stocked[device.id] ?? 0) > 0;
}

/**
 * Indexable landing when the line is live; filtered catalog otherwise.
 * Homepage tiles, the nav mega-menu, the footer and the collections index
 * must all agree on this, or a "Soon" tile and a live landing disagree.
 */
export function deviceBrowseHref(
  device: DeviceNode,
  stocked?: Record<string, number>,
): string {
  const landing = deviceBrowsePath(device);
  if (device.landingWhileEmpty && !device.comingSoon) {
    return landing;
  }
  return deviceIsLive(device, stocked)
    ? landing
    : `/products?device=${device.id}`;
}

/**
 * MagSafe is a phone-case attribute. AirPods (and Watch, Kindle, …) have no
 * magnet ring, so pairing `?device=airpods` with `?magsafe=` is a dead end
 * the catalog must refuse rather than render as an empty grid.
 */
const MAGSAFE_PRODUCT_TYPES: ReadonlySet<ProductTypeId> = new Set([
  "iphone_case",
  "iphone_duo_case",
  "samsung_case",
  "pixel_case",
]);

/** Whether MagSafe is a meaningful facet for this device. Unknown ids stay open. */
export function deviceOffersMagSafe(id: string): boolean {
  const types = DEVICE_BY_ID.get(id)?.productTypes;
  if (!types) return true;
  return types.some((type) => MAGSAFE_PRODUCT_TYPES.has(type));
}

/** MagSafe is a phone-case feature. AirPods, Watch, Kindle, … cannot wear it. */
export function productTypeOffersMagSafe(productType: string): boolean {
  return MAGSAFE_PRODUCT_TYPES.has(productType as ProductTypeId);
}

/**
 * Genre/feature filing is additive, but MagSafe membership on a non-phone
 * type is never additive — it is a category error. Drop the slug before
 * insert so ingest and refile share one rule.
 */
export function filterMagSafeCollectionSlugs(
  slugs: readonly string[],
  productType: string,
): string[] {
  if (productTypeOffersMagSafe(productType)) return [...slugs];
  // The slug is the MagSafe feature collection (`MAGSAFE_SLUG`). Kept as a
  // literal so this module stays out of the collections-config tree — the
  // navbar is a client component and must not pull the whole taxonomy.
  return slugs.filter((slug) => slug !== "magsafe" && slug !== "magnetic-ring");
}

/**
 * Roll product-type counts up to buyer-facing device ids.
 *
 * One product type maps to exactly one device in {@link DEVICE_FAMILIES};
 * unknown types are dropped so a leftover `phone_charm` row cannot invent a
 * facet the toolbar cannot name.
 */
export function rollupDeviceCounts(
  rows: readonly { productType: string; count: number }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const device = DEVICE_OF_TYPE.get(row.productType);
    if (!device) continue;
    counts[device.id] = (counts[device.id] ?? 0) + row.count;
  }
  return counts;
}

/** Device ids with at least one matching product, in menu order. */
export function stockedDeviceIds(
  counts: Record<string, number> | undefined,
): string[] {
  if (!counts) return [];
  return allDevices()
    .map((device) => device.id)
    .filter((id) => (counts[id] ?? 0) > 0);
}

/** True when the current view spans more than one product line. */
export function catalogHasMultipleDevices(
  counts: Record<string, number> | undefined,
): boolean {
  return stockedDeviceIds(counts).length > 1;
}
