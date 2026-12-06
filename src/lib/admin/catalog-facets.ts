/**
 * Disjunctive facet counts for the product admin.
 *
 * Algolia InstantSearch (the counter Shopify's search UI uses) computes each
 * facet on the hits that match every other active filter, and leaves that
 * facet's own selection out. The number on a pill is the list you get by
 * clicking it. Across facets the filters are conjunctive: device and upload
 * day both narrow brand counts.
 *
 * One pass over the pinned catalog does every tally. Collection counts walk
 * each membership to the brand root once, so a character product counts for
 * its brand without a second scan per collection.
 */

import { DEVICE_FAMILIES } from "@/lib/catalog/devices";
import type { AdminCollectionOption } from "@/lib/collections";
import {
  matchesUploadWindow,
  shiftUploadDay,
  uploadDayKey,
  uploadDayLabel,
  type UploadBatch,
  type UploadWindow,
} from "@/lib/admin/upload-date";

export type FacetProduct = {
  id: number;
  status: string;
  productType: string;
  collectionIds: readonly number[];
  createdAt: string;
};

export type CatalogStatus = "all" | "draft" | "active" | "archived";

export type CatalogStatusCounts = {
  all: number;
  draft: number;
  active: number;
  archived: number;
};

export type CatalogFacets<T> = {
  /** Products that match every active filter, in input order. */
  rows: T[];
  status: CatalogStatusCounts;
  devices: { total: number; counts: Record<string, number> };
  brands: { total: number; counts: Map<number, number> };
  features: { total: number; counts: Map<number, number> };
  uploads: {
    total: number;
    today: number;
    week: number;
    month: number;
    batches: UploadBatch[];
  };
};

const DEVICE_OF_TYPE: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const family of DEVICE_FAMILIES) {
    for (const device of family.devices) {
      for (const productType of device.productTypes) {
        map.set(productType, device.id);
      }
    }
  }
  return map;
})();

/** A collection plus every descendant, so a brand also matches its characters. */
export function expandCollectionIds(
  rootId: number,
  options: readonly { id: number; parentId: number | null }[],
): Set<number> {
  const childrenOf = new Map<number, number[]>();
  for (const option of options) {
    if (option.parentId == null) continue;
    const children = childrenOf.get(option.parentId) ?? [];
    children.push(option.id);
    childrenOf.set(option.parentId, children);
  }
  const ids = new Set<number>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (ids.has(id)) continue;
    ids.add(id);
    for (const child of childrenOf.get(id) ?? []) stack.push(child);
  }
  return ids;
}

function inCollection(
  collectionIds: readonly number[],
  match: ReadonlySet<number> | null,
): boolean {
  if (!match) return true;
  return collectionIds.some((id) => match.has(id));
}

function parentIndex(
  options: readonly { id: number; parentId: number | null }[],
): Map<number, number | null> {
  const parentOf = new Map<number, number | null>();
  for (const option of options) parentOf.set(option.id, option.parentId);
  return parentOf;
}

/** Count a product once for each collection it belongs to, including ancestors. */
function tallyMembership(
  collectionIds: readonly number[],
  parentOf: Map<number, number | null>,
  counts: Map<number, number>,
): void {
  const seen = new Set<number>();
  for (const start of collectionIds) {
    let current: number | null = start;
    while (current != null && !seen.has(current)) {
      seen.add(current);
      counts.set(current, (counts.get(current) ?? 0) + 1);
      const parent = parentOf.get(current);
      current = parent == null ? null : parent;
    }
  }
}

function batchesFromCounts(
  counts: Map<string, number>,
  today: string,
): UploadBatch[] {
  return [...counts.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([day, count]) => ({
      day,
      count,
      label: uploadDayLabel(day, today),
    }));
}

export function buildCatalogFacets<T extends FacetProduct>(input: {
  products: readonly T[];
  options: readonly AdminCollectionOption[];
  status: CatalogStatus;
  /** Empty set matches every device. */
  deviceTypes: ReadonlySet<string>;
  /** Null matches every brand. */
  collectionIds: ReadonlySet<number> | null;
  /** Null matches every feature. */
  featureIds: ReadonlySet<number> | null;
  uploadWindow: UploadWindow;
  /**
   * Rows unfiled from the collection on screen. They stay in the list and in
   * the facets that do not clear them. Brand and feature pills predict the
   * click, and that click drops these rows, so those pills ignore them.
   */
  keptVisible: ReadonlySet<number>;
  /** Civil date in the catalog timezone. Defaults to today. */
  today?: string;
}): CatalogFacets<T> {
  const today = input.today ?? uploadDayKey(new Date());
  const weekStart = shiftUploadDay(today, -6);
  const monthStart = shiftUploadDay(today, -29);
  const parentOf = parentIndex(input.options);

  const rows: T[] = [];
  const status: CatalogStatusCounts = { all: 0, draft: 0, active: 0, archived: 0 };
  const deviceCounts: Record<string, number> = {};
  let deviceTotal = 0;
  const brandCounts = new Map<number, number>();
  let brandTotal = 0;
  const featureCounts = new Map<number, number>();
  let featureTotal = 0;
  let uploadTotal = 0;
  let uploadToday = 0;
  let uploadWeek = 0;
  let uploadMonth = 0;
  const dayCounts = new Map<string, number>();

  for (const product of input.products) {
    const deviceOk =
      input.deviceTypes.size === 0 ||
      input.deviceTypes.has(product.productType);
    const statusOk = input.status === "all" || product.status === input.status;
    const uploadOk = matchesUploadWindow(product.createdAt, input.uploadWindow, today);
    const brandOk = inCollection(product.collectionIds, input.collectionIds);
    const featureOk = inCollection(product.collectionIds, input.featureIds);
    const kept = input.keptVisible.has(product.id);
    const membershipOk = kept || (brandOk && featureOk);

    if (deviceOk && statusOk && uploadOk && membershipOk) rows.push(product);

    if (deviceOk && uploadOk && membershipOk) {
      status.all += 1;
      if (product.status === "draft") status.draft += 1;
      else if (product.status === "active") status.active += 1;
      else if (product.status === "archived") status.archived += 1;
    }

    if (statusOk && uploadOk && membershipOk) {
      deviceTotal += 1;
      const deviceId = DEVICE_OF_TYPE.get(product.productType);
      if (deviceId) deviceCounts[deviceId] = (deviceCounts[deviceId] ?? 0) + 1;
    }

    if (deviceOk && statusOk && membershipOk) {
      uploadTotal += 1;
      const day = uploadDayKey(product.createdAt);
      if (day) {
        dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
        if (day === today) uploadToday += 1;
        if (day >= weekStart && day <= today) uploadWeek += 1;
        if (day >= monthStart && day <= today) uploadMonth += 1;
      }
    }

    if (statusOk && deviceOk && uploadOk && featureOk) {
      brandTotal += 1;
      tallyMembership(product.collectionIds, parentOf, brandCounts);
    }

    if (statusOk && deviceOk && uploadOk && brandOk) {
      featureTotal += 1;
      tallyMembership(product.collectionIds, parentOf, featureCounts);
    }
  }

  return {
    rows,
    status,
    devices: { total: deviceTotal, counts: deviceCounts },
    brands: { total: brandTotal, counts: brandCounts },
    features: { total: featureTotal, counts: featureCounts },
    uploads: {
      total: uploadTotal,
      today: uploadToday,
      week: uploadWeek,
      month: uploadMonth,
      batches: batchesFromCounts(dayCounts, today),
    },
  };
}
