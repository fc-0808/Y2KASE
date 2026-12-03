/**
 * iPhone Duo thumbnails.
 *
 * A Duo case is a short, nearly square foldable. The camera module sits at
 * the top and the hinge sits on one side. It is not a tall iPhone, and it is
 * not photographed on its side or folded open.
 *
 * The straight front photo already has the real artwork. This frames that
 * photo: the dangling strap comes off, an open screen is left out, a case
 * lying on its side is stood so the camera is at the top, and every Duo is
 * placed on the same 4:5 white canvas, in one shared rectangle. Nothing is redrawn.
 *
 * Every photo of the product is a reference. The studio front often shows
 * only the printed circle. When any other photo shows a magnetic grip on the
 * case, or a grip included with the case, the thumbnail keeps that grip
 * centered and folded flat. A printed circle is not a substitute.
 *
 * The closed silhouette is not a rounded rectangle. With the camera at the
 * top, the top-left and bottom-left corners are rounded. The top-right and
 * bottom-right corners are sharp, where the hinge side meets the top and
 * the bottom. That is the shape in the product photos.
 */
import sharp from "sharp";
import {
  cutOutProduct,
  cutoutToPng,
  type ProductCutout,
} from "@/lib/catalog/product-cutout";

/**
 * What a generator must follow when it cannot use the front photo and has to
 * reconstruct a Duo. The framing path below does not send this to a model.
 */
export const DUO_THUMBNAIL_BRIEF = `This is one foldable iPhone Duo case. You are given every photo of this same product. Look at all of them before you draw. Do not use only the studio front. The studio front is one reference for the artwork. The other photos are references too, and they show parts the front leaves off.

Every Duo thumbnail uses one shared silhouette, the same outer width and the same outer height: the case is 1.40 times as tall as it is wide. It is not a square, and it is not a tall iPhone.

Show that closed case, straight-on, in that exact silhouette:
- The body, including the bumper and the hinge, fills one rectangle that is 1.40 times as tall as it is wide. Match that outline on every Duo. Do not leave one case shorter, taller, narrower, or wider than the others.
- The camera is square to the back. No three-quarter angle and no side view.
- Camera module at the TOP, level and horizontal, the same relative size on every case. The hinge is a thin strip on the right, inside the silhouette.
- Show the entire case. Keep the clear outer bumper and the hinge strip. Do not crop or hide any edge.
- Match the real Duo corners in the photo. Top-left is rounded. Bottom-left is rounded. Top-right is a sharp 90-degree corner. Bottom-right is a sharp 90-degree corner. The right edge is a straight vertical line that meets the top edge and the bottom edge at those sharp corners, the hinge side. Do not round the top-right or the bottom-right. Do not square off the top-left or the bottom-left.
- Do not rotate it sideways, and do not leave the camera on the left or the right.
- Do not show the phone open and do not include the black screen.
- Keep the artwork, colors, camera cutout, and anything mounted on the case exactly. Do not invent, restyle, or reinterpret. Do not mirror the case. Text must read the same way it does in the photo.
- The camera bar is level. The case does not lean. The left and right edges are vertical.
- White artwork is part of the product. A white case, a white character, and a white face in the center of a ring must be copied, including the eyes, mouth, and outline. A blank white disc or a hole where that face was is wrong. Do not paint white product details out.
- If any photo shows a magnetic grip — a raised disc, a clear medallion, a character top, or a ring that attaches in the center — put that same grip on the closed case, centered on the back. A printed circle underneath is not a substitute. The front photo often omits the grip. The grip still belongs on the thumbnail when another photo shows it, attached or included beside the case. Show the whole grip, folded flat, not cropped and not flipped open as a stand. A small charm that is part of that grip stays on the grip.
- Show only the case and the grip mounted on it. No separate beaded strap, no chain, no tassel, no dangling ring, and no hand.
- No shadow of any kind. No drop shadow, no contact shadow, no soft halo, and no gray floor under or beside the case. The backdrop is flat pure white (#ffffff) right up to the case edge.
- Center the case on that white. The case occupies the same rectangle on every card.`;

export const DUO_PROPOSAL_REASON =
  "Closed Duo case at the shared catalog size. Left corners rounded, right corners square like the product photo. Grip kept and centered. No charm, strap, or shadow.";

/** Shared catalog card. Every Duo thumbnail is this canvas. */
export const DUO_CANVAS_W = 1024;
export const DUO_CANVAS_H = 1280;
/**
 * The case rectangle on every Duo card, measured from the Miffy X-mouth
 * thumbnail. Width and height are both fixed so the grid matches.
 */
export const DUO_CASE_W = 781;
export const DUO_CASE_H = 1094;
export const DUO_CASE_RATIO = DUO_CASE_H / DUO_CASE_W;
/** A source this far from the reference is redrawn instead of squeezed. */
export const DUO_SHAPE_TOLERANCE = 1.06;

export type DuoTurn = "none" | "cw" | "ccw" | "half";

export type DuoFrame = {
  image: Buffer;
  /** Case height divided by width after it is stood upright, before the 4:5 canvas. */
  ratio: number;
  turn: DuoTurn;
  /** The source showed the phone open; the thumbnail keeps the closed cover. */
  closedCover: boolean;
};

type Raw = { data: Buffer; width: number; height: number };

const SCREEN_LUMA = 28;
const CAMERA_LUMA = 46;

async function decode(input: Buffer): Promise<Raw> {
  const { data, info } = await sharp(input)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function luma(data: Buffer, index: number): number {
  const offset = index * 3;
  return data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
}

async function cropToBox(cut: ProductCutout): Promise<Buffer> {
  const left = Math.max(0, Math.min(cut.box.left, cut.width - 1));
  const top = Math.max(0, Math.min(cut.box.top, cut.height - 1));
  const width = Math.max(1, Math.min(cut.box.width, cut.width - left));
  const height = Math.max(1, Math.min(cut.box.height, cut.height - top));
  const png = await cutoutToPng(cut);
  return sharp(png).extract({ left, top, width, height }).png().toBuffer();
}

function longestRun(fractions: readonly number[], threshold: number): { start: number; end: number } | null {
  let bestStart = -1;
  let bestEnd = -1;
  let runStart = -1;
  for (let i = 0; i <= fractions.length; i++) {
    const dark = i < fractions.length && fractions[i] >= threshold;
    if (dark && runStart < 0) runStart = i;
    if (!dark && runStart >= 0) {
      if (i - runStart > bestEnd - bestStart) {
        bestStart = runStart;
        bestEnd = i;
      }
      runStart = -1;
    }
  }
  return bestStart < 0 ? null : { start: bestStart, end: bestEnd };
}

const INK = 246;

function encode(img: Raw): Promise<Buffer> {
  return sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } })
    .png()
    .toBuffer();
}

function inkFills(img: Raw, axis: "x" | "y"): number[] {
  const length = axis === "x" ? img.width : img.height;
  const across = axis === "x" ? img.height : img.width;
  const fills = new Array<number>(length).fill(0);
  for (let i = 0; i < length; i++) {
    let ink = 0;
    for (let j = 0; j < across; j++) {
      const index = axis === "x" ? j * img.width + i : i * img.width + j;
      const offset = index * 3;
      if (
        img.data[offset] < INK ||
        img.data[offset + 1] < INK ||
        img.data[offset + 2] < INK
      ) {
        ink++;
      }
    }
    fills[i] = ink / across;
  }
  return fills;
}

/**
 * A dangling strap is a short run of columns beside the case. The case itself
 * is the long run of nearly solid columns. A clear case has no such run and
 * is left untouched, so a window in the middle is never treated as a strap.
 */
/**
 * The case fills its columns. A strap beside it does not, even when the beads
 * are thick. The cut is the last column that is still as solid as the case.
 * A rounded corner is only a few pixels, so a short tail is left alone.
 */
function strapEdge(fills: number[], side: "start" | "end"): number | null {
  const n = fills.length;
  if (side === "end") {
    let edge = -1;
    for (let i = Math.floor(n * 0.4); i < n - 8; i++) {
      if (fills[i]! >= 0.97) edge = i;
    }
    if (edge < 0 || n - edge < 28) return null;
    const tail = fills.slice(edge + 3, n - 4);
    const mean = tail.reduce((sum, value) => sum + value, 0) / Math.max(1, tail.length);
    // A pale case edge stays near solid. A strap falls off.
    if (mean > 0.92) return null;
    return Math.min(n, edge + 3);
  }
  let edge = -1;
  for (let i = 8; i < n * 0.5; i++) {
    if (fills[i]! >= 0.97 && (fills[i + 12] ?? 0) >= 0.95) {
      edge = i;
      break;
    }
  }
  if (edge < 28) return null;
  const tail = fills.slice(4, Math.max(4, edge - 3));
  const mean = tail.reduce((sum, value) => sum + value, 0) / Math.max(1, tail.length);
  if (mean > 0.92) return null;
  return Math.max(0, edge - 2);
}

function gapSpan(fills: number[]): { start: number; end: number } | null {
  const start = strapEdge(fills, "start") ?? 0;
  const end = strapEdge(fills, "end") ?? fills.length;
  if (start === 0 && end === fills.length) return null;
  if (end - start < fills.length * 0.55) return null;
  return { start, end };
}

async function cropToSolidRun(img: Raw, axis: "x" | "y"): Promise<Raw> {
  const fills = inkFills(img, axis);
  const run = gapSpan(fills);
  if (!run) return img;
  const start = Math.max(0, run.start - 1);
  const end = Math.min(fills.length, run.end + 1);
  if (start === 0 && end === fills.length) return img;
  const left = axis === "x" ? start : 0;
  const top = axis === "y" ? start : 0;
  const width = axis === "x" ? end - start : img.width;
  const height = axis === "y" ? end - start : img.height;
  if (width < 32 || height < 32) return img;
  const extracted = await sharp(img.data, {
    raw: { width: img.width, height: img.height, channels: 3 },
  })
    .extract({ left, top, width, height })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: extracted.data, width: extracted.info.width, height: extracted.info.height };
}

async function trimStraps(input: Buffer): Promise<Buffer> {
  // Straps hang beside the case. Cutting the top or bottom the same way
  // shaves the case itself, so only the sides are considered.
  const img = await decode(input);
  return encode(await cropToSolidRun(img, "x"));
}

/** An open Duo shows the black display beside the cover. Keep the cover. */
async function dropOpenScreen(input: Buffer): Promise<{ image: Buffer; dropped: boolean }> {
  const img = await decode(input);
  const horizontal = await dropScreenAxis(img, "x");
  if (horizontal) return { image: horizontal, dropped: true };
  const vertical = await dropScreenAxis(img, "y");
  if (vertical) return { image: vertical, dropped: true };
  return { image: input, dropped: false };
}

async function dropScreenAxis(img: Raw, axis: "x" | "y"): Promise<Buffer | null> {
  const length = axis === "x" ? img.width : img.height;
  const across = axis === "x" ? img.height : img.width;
  const fractions = new Array<number>(length).fill(0);
  for (let i = 0; i < length; i++) {
    let dark = 0;
    for (let j = 0; j < across; j++) {
      const index = axis === "x" ? j * img.width + i : i * img.width + j;
      if (luma(img.data, index) < SCREEN_LUMA) dark++;
    }
    fractions[i] = dark / across;
  }
  const run = longestRun(fractions, 0.55);
  if (!run) return null;
  const span = run.end - run.start;
  if (span < length * 0.22) return null;
  const center = (run.start + run.end) / 2;

  let left = 0;
  let top = 0;
  let width = img.width;
  let height = img.height;
  // The display sits against one edge. A silver bezel keeps the black glass
  // from touching the crop, so the run only has to live in the outer half.
  if (axis === "x" && center > length * 0.62 && run.start > length * 0.28) {
    width = run.start;
  } else if (axis === "x" && center < length * 0.38 && run.end < length * 0.72) {
    left = run.end;
    width = img.width - run.end;
  } else if (axis === "y" && center > length * 0.62 && run.start > length * 0.28) {
    height = run.start;
  } else if (axis === "y" && center < length * 0.38 && run.end < length * 0.72) {
    top = run.end;
    height = img.height - run.end;
  } else {
    return null;
  }
  if (width < 32 || height < 32) return null;
  return sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } })
    .extract({ left, top, width, height })
    .png()
    .toBuffer();
}

function edgeDensity(img: Raw, edge: "top" | "bottom" | "left" | "right"): number {
  const band = Math.max(8, Math.round(Math.min(img.width, img.height) * 0.28));
  let dark = 0;
  let seen = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const inside =
        edge === "top"
          ? y < band
          : edge === "bottom"
            ? y >= img.height - band
            : edge === "left"
              ? x < band
              : x >= img.width - band;
      if (!inside) continue;
      seen++;
      if (luma(img.data, y * img.width + x) < CAMERA_LUMA) dark++;
    }
  }
  return seen === 0 ? 0 : dark / seen;
}

/**
 * Supplier fronts are usually already camera-up. A case lying on its side has
 * the dark lenses on the left or the right and almost none along the top.
 * Only that case is turned. An upright case keeps its photograph.
 */
async function standCameraUp(input: Buffer): Promise<{ image: Buffer; turn: DuoTurn }> {
  const img = await decode(input);
  // An upright Duo is taller than it is wide. Only a case lying on its side
  // is turned, and only so the camera — the dark short end — lands on top.
  if (img.width <= img.height * 1.04) return { image: input, turn: "none" };

  const top = edgeDensity(img, "top");
  const bottom = edgeDensity(img, "bottom");
  const left = edgeDensity(img, "left");
  const right = edgeDensity(img, "right");
  const sideTurn: DuoTurn = left >= right ? "cw" : "ccw";
  const side = Math.max(left, right);

  let turn: DuoTurn = "none";
  if (side > top * 1.35 && side >= bottom) turn = sideTurn;
  else if (bottom > top * 1.8 && bottom > side) turn = "half";
  if (turn === "none") return { image: input, turn };

  const angle = turn === "cw" ? 90 : turn === "ccw" ? 270 : 180;
  const image = await sharp(input).rotate(angle).png().toBuffer();
  return { image, turn };
}


/**
 * Frame one Duo front photo as the catalog thumbnail.
 * Throws when the result is still a tall phone or still sideways, so a bad
 * cut is not saved as the proposal.
 */
export async function frameDuoCase(input: Buffer): Promise<DuoFrame> {
  const cut = await cutOutProduct(input, { shape: "rectangular" });
  const cropped = await cropToBox(cut);
  const trimmed = await trimStraps(cropped);
  const trimmedBody = await decode(trimmed);
  // A cut that makes the case much taller than a Duo ate the case edge.
  // Keep the uncut case instead.
  const base =
    trimmedBody.height / trimmedBody.width > 1.88 ? cropped : trimmed;
  const closed = await dropOpenScreen(base);
  const upright = await standCameraUp(closed.image);
  const body = await decode(upright.image);
  const ratio = body.height / body.width;
  // The catalog silhouette is 1.40. A square or a tall phone is redrawn;
  // squeezing it into the shared rectangle bends the artwork.
  if (ratio > DUO_CASE_RATIO * DUO_SHAPE_TOLERANCE || ratio < DUO_CASE_RATIO / DUO_SHAPE_TOLERANCE) {
    throw new Error(
      `Duo case came out the wrong shape (${ratio.toFixed(2)} tall-to-wide). It has to match the shared Duo silhouette, camera at the top.`,
    );
  }
  const image = await alignDuoThumbnail(upright.image);
  return { image, ratio, turn: upright.turn, closedCover: closed.dropped };
}

const CONTENT_INK = 240;

/**
 * Outer margin only. Pixels inside the case stay, including a white face,
 * a white grip, and a white case body. Flooding those out is what left a
 * blank disc where the Miffy face belongs.
 */

/**
 * Put a Duo in the shared rectangle. The case is placed at the reference
 * width and height and centered on the card. A grip on the case stays inside
 * that rectangle.
 */
export async function alignDuoThumbnail(input: Buffer): Promise<Buffer> {
  const img = await decode(input);
  let minX = img.width;
  let minY = img.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const offset = (y * img.width + x) * 3;
      if (
        img.data[offset] < CONTENT_INK ||
        img.data[offset + 1] < CONTENT_INK ||
        img.data[offset + 2] < CONTENT_INK
      ) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) {
    throw new Error("Duo thumbnail had no case to align.");
  }
  const left = minX;
  const top = minY;
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const drawW = DUO_CASE_W;
  const drawH = DUO_CASE_H;
  const extracted = await sharp(input)
    .extract({ left, top, width, height })
    .resize(drawW, drawH, { fit: "fill" })
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: DUO_CANVAS_W,
      height: DUO_CANVAS_H,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([{ input: extracted, gravity: "center" }])
    .webp({ quality: 82 })
    .toBuffer();
}
