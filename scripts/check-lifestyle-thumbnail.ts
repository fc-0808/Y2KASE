/**
 * The lifestyle thumbnail crop finds a portrait case inside a busy photo.
 *
 *   npx tsx scripts/check-lifestyle-thumbnail.ts
 */
import assert from "node:assert/strict";
import { liftCutEdge, locateSubject } from "../src/lib/catalog/lifestyle-thumbnail";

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

// A window that starts halfway through a case must walk up to the rounded cap.
// The cap is narrow; the cut through the body is as wide as the case.
const body = { x: 30, y: 20, w: 40, h: 90 };
const cut = { x: 30, y: 48, w: 40, h: 62 };
const lifted = liftCutEdge(
  cut,
  (row, x0, x1) => {
    if (row < body.y || row >= body.y + body.h) return 0;
    const intoCap = row - body.y;
    const capWidth = intoCap < 6 ? 4 + intoCap * 4 : body.w;
    const left = body.x + Math.round((body.w - capWidth) / 2);
    const overlap = Math.max(0, Math.min(x1, left + capWidth) - Math.max(x0, left));
    return overlap;
  },
  160,
  "top",
);
assert.ok(lifted.y <= body.y + 2, `top stayed clipped at ${lifted.y}, case starts at ${body.y}`);

console.log("check-lifestyle-thumbnail: passed");
