/**
 * Disjunctive catalog facets: a pill count is the list you get by clicking it.
 *
 *   tsx scripts/check-catalog-facets.ts
 */
import assert from "node:assert/strict";
import { buildCatalogFacets } from "../src/lib/admin/catalog-facets";
import type { AdminCollectionOption } from "../src/lib/collections";

const TODAY = "2026-12-06";
/** Midnight at the start of Dec 6 in Asia/Shanghai. */
const DEC_6 = "2026-12-05T16:00:00.000Z";
/** Midnight at the start of Nov 29 in Asia/Shanghai. */
const NOV_29 = "2026-11-28T16:00:00.000Z";

function option(
  partial: Pick<AdminCollectionOption, "id" | "slug" | "name" | "kind"> &
    Partial<AdminCollectionOption>,
): AdminCollectionOption {
  return {
    pathLabel: partial.name,
    parentId: null,
    icon: null,
    depth: 0,
    count: 0,
    ...partial,
  };
}

const options: AdminCollectionOption[] = [
  option({ id: 1, slug: "sanrio", name: "Sanrio", kind: "brand" }),
  option({
    id: 2,
    slug: "hello-kitty",
    name: "Hello Kitty",
    kind: "character",
    parentId: 1,
    depth: 1,
  }),
  option({ id: 3, slug: "miffy", name: "Miffy", kind: "brand" }),
  option({ id: 4, slug: "magsafe", name: "MagSafe", kind: "feature" }),
];

type Row = {
  id: number;
  status: string;
  productType: string;
  collectionIds: number[];
  createdAt: string;
};

function row(partial: Row): Row {
  return partial;
}

const products: Row[] = [
  row({
    id: 1,
    status: "draft",
    productType: "iphone_duo_case",
    collectionIds: [2],
    createdAt: DEC_6,
  }),
  row({
    id: 2,
    status: "draft",
    productType: "iphone_duo_case",
    collectionIds: [3],
    createdAt: DEC_6,
  }),
  row({
    id: 3,
    status: "draft",
    productType: "iphone_duo_case",
    collectionIds: [1],
    createdAt: NOV_29,
  }),
  row({
    id: 4,
    status: "draft",
    productType: "iphone_case",
    collectionIds: [3],
    createdAt: NOV_29,
  }),
  row({
    id: 5,
    status: "active",
    productType: "iphone_duo_case",
    collectionIds: [4, 1],
    createdAt: DEC_6,
  }),
];

const duoTodayDrafts = buildCatalogFacets({
  products,
  options,
  status: "draft",
  deviceTypes: new Set(["iphone_duo_case"]),
  collectionIds: null,
  featureIds: null,
  uploadWindow: { kind: "today" },
  keptVisible: new Set(),
  today: TODAY,
});

assert.deepEqual(
  duoTodayDrafts.rows.map((product) => product.id),
  [1, 2],
);
assert.deepEqual(duoTodayDrafts.status, {
  all: 3,
  draft: 2,
  active: 1,
  archived: 0,
});
assert.equal(duoTodayDrafts.devices.total, 2);
assert.equal(duoTodayDrafts.devices.counts["iphone-duo"], 2);
assert.equal(duoTodayDrafts.devices.counts.iphone, undefined);
assert.equal(duoTodayDrafts.brands.total, 2);
assert.equal(duoTodayDrafts.brands.counts.get(1), 1);
assert.equal(duoTodayDrafts.brands.counts.get(2), 1);
assert.equal(duoTodayDrafts.brands.counts.get(3), 1);
assert.equal(duoTodayDrafts.uploads.total, 3);
assert.equal(duoTodayDrafts.uploads.today, 2);
assert.equal(duoTodayDrafts.uploads.batches[0]?.day, TODAY);

const sanrioKept = buildCatalogFacets({
  products,
  options,
  status: "all",
  deviceTypes: new Set(),
  collectionIds: new Set([1, 2]),
  featureIds: new Set([4]),
  uploadWindow: { kind: "all" },
  keptVisible: new Set([2]),
  today: TODAY,
});

assert.deepEqual(
  sanrioKept.rows.map((product) => product.id),
  [2, 5],
);
assert.equal(sanrioKept.features.counts.get(4), 1);
assert.equal(sanrioKept.features.total, 3);
assert.equal(sanrioKept.brands.counts.get(1), 1);
assert.equal(sanrioKept.uploads.total, 2);

console.log("catalog facets ok");
