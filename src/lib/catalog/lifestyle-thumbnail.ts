/**
 * Frame a product photo that is not on a plain studio backdrop.
 *
 * A hand-held shot in a room cannot be lifted by the white-backdrop cutout.
 * This finds the portrait rectangle with the strongest outline — the case —
 * and centers that crop on the catalog's white card. No image model is called.
 */
import sharp from "sharp";
import { normalizeThumbnail } from "@/lib/catalog/normalize-thumbnail";

export const LIFESTYLE_FRAME_REASON =
  "Framed the case from the photo and centered it on white.";

export type SubjectWindow = { x: number; y: number; w: number; h: number };

function integral(energy: Float64Array, width: number, height: number): Float64Array {
  const grid = new Float64Array((width + 1) * (height + 1));
  const stride = width + 1;
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += energy[y * width + x] ?? 0;
      grid[(y + 1) * stride + (x + 1)] = (grid[y * stride + (x + 1)] ?? 0) + row;
    }
  }
  return grid;
}

function areaSum(
  grid: Float64Array,
  stride: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  return (
    (grid[y1 * stride + x1] ?? 0) -
    (grid[y0 * stride + x1] ?? 0) -
    (grid[y1 * stride + x0] ?? 0) +
    (grid[y0 * stride + x0] ?? 0)
  );
}

/** Portrait window whose border carries the most outline and whose outside is quieter. */
export function locateSubject(
  width: number,
  height: number,
  energy: Float64Array,
): SubjectWindow {
  const grid = integral(energy, width, height);
  const stride = width + 1;
  let best: SubjectWindow & { score: number } = {
    score: Number.NEGATIVE_INFINITY,
    x: 0,
    y: 0,
    w: width,
    h: height,
  };
  const aspects = [0.45, 0.5, 0.56, 0.64];
  for (let h = Math.max(16, Math.round(height * 0.36)); h <= Math.round(height * 0.9); h += 4) {
    for (const aspect of aspects) {
      const w = Math.round(h * aspect);
      if (w < 12 || w > Math.round(width * 0.9)) continue;
      const band = Math.max(2, Math.round(Math.min(w, h) * 0.07));
      if (w <= band * 2 + 2 || h <= band * 2 + 2) continue;
      for (let y = 0; y + h <= height; y += 4) {
        for (let x = 0; x + w <= width; x += 4) {
          const all = areaSum(grid, stride, x, y, x + w, y + h);
          const inner = areaSum(
            grid,
            stride,
            x + band,
            y + band,
            x + w - band,
            y + h - band,
          );
          const border = all - inner;
          const ox0 = Math.max(0, x - band);
          const oy0 = Math.max(0, y - band);
          const ox1 = Math.min(width, x + w + band);
          const oy1 = Math.min(height, y + h + band);
          const outer = areaSum(grid, stride, ox0, oy0, ox1, oy1) - all;
          const borderArea = Math.max(1, w * h - (w - 2 * band) * (h - 2 * band));
          const outerArea = Math.max(1, (ox1 - ox0) * (oy1 - oy0) - w * h);
          const cx = (x + w / 2) / width - 0.5;
          const cy = (y + h / 2) / height - 0.45;
          const center = 1 - Math.min(1, Math.hypot(cx * 1.2, cy) * 1.6);
          const score =
            (border / borderArea) * (0.62 + 0.38 * center) -
            (outer / outerArea) * 0.45;
          if (score > best.score) best = { score, x, y, w, h };
        }
      }
    }
  }
  return best;
}

function edgeEnergy(data: Buffer, width: number, height: number): Float64Array {
  const energy = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      let edge = 0;
      if (x + 1 < width) {
        const j = i + 3;
        edge +=
          Math.abs(data[i]! - data[j]!) +
          Math.abs(data[i + 1]! - data[j + 1]!) +
          Math.abs(data[i + 2]! - data[j + 2]!);
      }
      if (y + 1 < height) {
        const j = i + width * 3;
        edge +=
          Math.abs(data[i]! - data[j]!) +
          Math.abs(data[i + 1]! - data[j + 1]!) +
          Math.abs(data[i + 2]! - data[j + 2]!);
      }
      energy[y * width + x] = edge;
    }
  }
  return energy;
}

/** Crop the case out of a lifestyle photo and center it on the white catalog card. */
export async function frameHeldProduct(input: Buffer): Promise<Buffer> {
  const upright = await sharp(input).rotate().toBuffer();
  const meta = await sharp(upright).metadata();
  const srcW = meta.width ?? 1;
  const srcH = meta.height ?? 1;
  const analysisWidth = 360;
  const scale = analysisWidth / Math.max(srcW, srcH);
  const aw = Math.max(48, Math.round(srcW * Math.min(1, scale)));
  const ah = Math.max(48, Math.round(srcH * Math.min(1, scale)));
  const sampled = await sharp(upright)
    .resize(aw, ah, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = sampled.info.width;
  const height = sampled.info.height;
  const window = locateSubject(width, height, edgeEnergy(sampled.data, width, height));
  const sx = srcW / width;
  const sy = srcH / height;
  const pad = 0.03;
  const left = Math.max(0, Math.floor((window.x - window.w * pad) * sx));
  const top = Math.max(0, Math.floor((window.y - window.h * pad) * sy));
  const cropW = Math.max(1, Math.min(srcW - left, Math.ceil(window.w * (1 + pad * 2) * sx)));
  const cropH = Math.max(1, Math.min(srcH - top, Math.ceil(window.h * (1 + pad * 2) * sy)));
  const cropped = await sharp(upright)
    .extract({ left, top, width: cropW, height: cropH })
    .png()
    .toBuffer();
  return normalizeThumbnail(cropped, { trim: false });
}
