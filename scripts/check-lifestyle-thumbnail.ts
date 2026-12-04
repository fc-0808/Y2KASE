/**
 * The lifestyle thumbnail crop finds a portrait case inside a busy photo.
 *
 *   npx tsx scripts/check-lifestyle-thumbnail.ts
 */
import assert from "node:assert/strict";
import { locateSubject } from "../src/lib/catalog/lifestyle-thumbnail";

const width = 120;
const height = 160;
const energy = new Float64Array(width * height);
const phone = { x: 40, y: 24, w: 36, h: 78 };
for (let y = phone.y; y < phone.y + phone.h; y++) {
  for (let x = phone.x; x < phone.x + phone.w; x++) {
    const onBorder =
      x < phone.x + 3 ||
      x >= phone.x + phone.w - 3 ||
      y < phone.y + 3 ||
      y >= phone.y + phone.h - 3;
    if (onBorder) energy[y * width + x] = 80;
  }
}
for (let y = 90; y < 150; y++) {
  for (let x = 4; x < 28; x++) energy[y * width + x] = 20;
}

const found = locateSubject(width, height, energy);
const overlapX = Math.max(0, Math.min(found.x + found.w, phone.x + phone.w) - Math.max(found.x, phone.x));
const overlapY = Math.max(0, Math.min(found.y + found.h, phone.y + phone.h) - Math.max(found.y, phone.y));
const overlap = overlapX * overlapY;
const union = found.w * found.h + phone.w * phone.h - overlap;
assert.ok(overlap / union > 0.45, `crop missed the case: ${JSON.stringify(found)}`);
assert.ok(found.w < width * 0.8, "crop should not be the whole photo");

console.log("check-lifestyle-thumbnail: passed");
