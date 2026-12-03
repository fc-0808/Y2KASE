/**
 * Admin collection picker order.
 *
 *   npx tsx scripts/check-collection-order.ts
 */
import assert from "node:assert/strict";
import {
  collectionChoiceGroups,
  orderCollectionChoices,
  type OrderedCollection,
} from "../src/lib/catalog/collection-order";

const items: OrderedCollection[] = [
  { id: 1, slug: "miffy", name: "Miffy", parentId: null },
  { id: 2, slug: "sanrio", name: "Sanrio", parentId: null },
  { id: 3, slug: "keroppi", name: "Keroppi", parentId: 2 },
  { id: 4, slug: "hello-kitty", name: "Hello Kitty", parentId: 2 },
  { id: 5, slug: "originals", name: "Originals", parentId: null },
  { id: 6, slug: "kuromi", name: "Kuromi", parentId: 2 },
  { id: 7, slug: "badtz-maru", name: "Badtz-Maru", parentId: 2 },
  { id: 8, slug: "disney", name: "Disney", parentId: null },
  { id: 9, slug: "stitch", name: "Stitch", parentId: 8 },
  { id: 10, slug: "mickey-mouse", name: "Mickey Mouse", parentId: 8 },
];

const ordered = orderCollectionChoices(items).map((item) => item.slug);
assert.deepEqual(ordered, [
  "originals",
  "sanrio",
  "hello-kitty",
  "kuromi",
  "badtz-maru",
  "keroppi",
  "disney",
  "mickey-mouse",
  "stitch",
  "miffy",
]);

const groups = collectionChoiceGroups(items).map((group) => [
  group.label,
  group.items.map((item) => item.slug),
]);
assert.deepEqual(groups, [
  ["Originals", ["originals"]],
  ["Sanrio", ["sanrio", "hello-kitty", "kuromi", "badtz-maru", "keroppi"]],
  ["Disney", ["disney", "mickey-mouse", "stitch"]],
  ["Miffy", ["miffy"]],
]);

console.log("check-collection-order: passed");
