/**
 * Lift a rigid product (a phone case, a Duo case) off a plain studio backdrop
 * without cutting into it.
 *
 * Supplier and variant shots often show the case with a bead strap or a charm
 * hanging from a ring at its side. A rectangular crop cannot remove that strap
 * without slicing the case wherever the ring meets the case edge; that is how
 * the earlier case-only thumbnails lost their side. This module never crops.
 * It finds the case's own outline and repaints everything outside it as
 * backdrop, so the case keeps every pixel up to its true edge.
 *
 * How the outline is found:
 *   1. The backdrop is modelled as a smooth quadratic surface fitted to the
 *      photo's border, so a light grey sweep with a gradient counts as
 *      backdrop, not product.
 *   2. Pixels far enough from that surface are foreground. Holes are filled,
 *      so a clear or white case with a visible rim reads as one solid shape.
 *   3. Eroding by a square finds the body of the largest object. The case is
 *      the foreground component that contains it — together with whatever
 *      strap is joined to it, because beads often lie against the case edge.
 *   4. A case is a rectangle, so each side is a straight line. Every row (and
 *      column) contributes the point where the solid run outward from the body
 *      ends. Rows where a strap is fused to the edge are outliers, and a robust
 *      line fit ignores them. A tilted case is rotated upright from the same
 *      lines and measured again.
 *   5. Everything beyond those four lines goes, except a short, broad, solid
 *      bump on the case itself: an ear, an arm, a sewn tab. A strap, a ring
 *      and a shadow are long, point-attached or faint, and never qualify.
 *
 * Products that are not rectangles use a plain opening instead (step 3 only).
 *
 * Pure pixel arithmetic over a Sharp decode. No network, no model.
 */
import sharp from "sharp";

export type Box = { left: number; top: number; width: number; height: number };

export type FrameSide = "left" | "top" | "right" | "bottom";

export type CutoutOptions = {
  /** "rectangular" for cases (edge model). "free" for any other silhouette. */
  shape?: "rectangular" | "free";
  /** Quarter turns applied before analysis, for a product photographed on its side. */
  quarterTurns?: 0 | 1 | 2 | 3;
  /** Mirror horizontally before analysis — for a selfie-mirrored source. */
  mirror?: boolean;
  /** Largest tilt, in degrees, that is corrected automatically. */
  maxDeskewDegrees?: number;
  /**
   * Source region to analyse, in pixels of the (rotated, mirrored) source.
   * Only for a photo that shows more than one product view (an open case).
   * Sides of this region the product is expected to touch must be listed in
   * `allowFrameContact`, or the cut is reported as clipping.
   */
  region?: Box;
  allowFrameContact?: FrameSide[];
  /** Also return a review overlay of what was kept and what was removed. */
  overlay?: boolean;
};

export type CutoutDiagnostics = {
  backdrop: { r: number; g: number; b: number; noise: number };
  deskewDegrees: number;
  /** How the outline was found: the four-edge case model, or a plain opening. */
  method: "edges" | "opening";
  /** Share of sampled rows and columns that agree with the fitted edges. */
  edgeSupport: number;
  /** Foreground pixels removed because they were not part of the product. */
  detachedPixels: number;
  /** Product area over its bounding-box area. Near 1 for a case. */
  rectangularity: number;
  /** Sides where the product runs into the edge of the source photo. */
  touchesFrame: FrameSide[];
};

export type ProductCutout = {
  /** Cleaned image: the product on pure white, everything detached removed. */
  image: Buffer;
  width: number;
  height: number;
  /** The product's bounding box in `image`. */
  box: Box;
  diagnostics: CutoutDiagnostics;
  /**
   * Review overlay, same size as `image`: removed foreground tinted red, the
   * kept product's outline in green. Only built when `overlay` is requested.
   */
  overlay?: Buffer;
};

export class NotOnPlainBackdropError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotOnPlainBackdropError";
  }
}

const WHITE = 255;
/** Foreground: at least this far (max channel) from the fitted backdrop. */
const FOREGROUND_DELTA = 12;
/** A bump counts as product, not shadow, when this share of it is strong. */
const STRONG_DELTA = 30;
const STRONG_CHROMA = 18;
const STRONG_SHARE = 0.25;
/** Erosion square half-size, as a share of the shorter image side. */
const BODY_RADIUS = 0.014;
/** Rows and columns this close to a corner are skipped by the edge fit. */
const CORNER_SKIP = 0.15;
/** Deepest bump kept as part of the case, as a share of its short side. */
const MAX_BUMP_DEPTH = 0.18;
/** Narrowest attachment a kept bump needs, as a share of the case's short side. */
const MIN_BUMP_CONTACT = 0.05;
/** Backdrop must be light and neutral for the surface fit to mean anything. */
const BACKDROP_MIN_LUMA = 200;
const BACKDROP_MAX_CHROMA = 24;
const BACKDROP_MAX_NOISE = 9;
/** Components smaller than this share of the image are specks, not product. */
const SPECK_AREA = 0.0002;
const DESKEW_MIN_DEGREES = 0.5;
const DEFAULT_MAX_DESKEW = 20;
/** Steepest edge the line fit accepts, as dx/dy (about 19°). */
const MAX_SLOPE = 0.35;
/** Edge fit needs at least this share of its rows or columns to agree. */
const MIN_EDGE_SUPPORT = 0.25;
/** Luminance step (over 2px) that counts as a candidate edge. */
const EDGE_GRADIENT = 6;
/**
 * An outer line must have this share of the best line's support to win over
 * it. Lower lets a strap's ragged outline pass for an edge.
 */
const OUTER_CLUSTER_SHARE = 0.6;
/** Holes up to this share of the image are bridged when walking a case rim. */
const RIM_BRIDGE = 0.006;
/** The raw body stands in for the case when it spans this share of the filled body each way. */
const SOLID_BODY_SHARE = 0.6;
/** An edge may not come closer to the case's centre than this share of its depth. */
const CORE_DEPTH_SHARE = 0.5;

type Rgb = { data: Uint8Array; width: number; height: number };

async function decode(input: Buffer, options: CutoutOptions): Promise<Rgb> {
  let buffer = await sharp(input)
    .rotate()
    .flatten({ background: { r: WHITE, g: WHITE, b: WHITE } })
    .png()
    .toBuffer();
  const turns = options.quarterTurns ?? 0;
  if (turns) buffer = await sharp(buffer).rotate(turns * 90).png().toBuffer();
  if (options.mirror) buffer = await sharp(buffer).flop().png().toBuffer();
  let pipeline = sharp(buffer);
  if (options.region) {
    const r = options.region;
    pipeline = pipeline.extract({
      left: Math.round(r.left),
      top: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    });
  }
  const { data, info } = await pipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.length),
    width: info.width,
    height: info.height,
  };
}

// ─── Backdrop ────────────────────────────────────────────────────────────────

/** Solve a small linear system with Gaussian elimination and partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(m[row]![col]!) > Math.abs(m[pivot]![col]!)) pivot = row;
    }
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    const p = m[col]![col]!;
    if (Math.abs(p) < 1e-12) continue;
    for (let k = col; k <= n; k++) m[col]![k]! /= p;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const f = m[row]![col]!;
      if (f === 0) continue;
      for (let k = col; k <= n; k++) m[row]![k]! -= f * m[col]![k]!;
    }
  }
  return m.map((row) => row[n]!);
}

type Backdrop = {
  /** Per-channel quadratic coefficients over normalised (u, v). */
  coeffs: number[][];
  mean: [number, number, number];
  noise: number;
};

function basis(u: number, v: number): number[] {
  return [1, u, v, u * u, u * v, v * v];
}

/** Fit a smooth backdrop to the outer band of the photo, rejecting outliers. */
function fitBackdrop(img: Rgb): Backdrop {
  const { data, width: W, height: H } = img;
  const band = Math.max(3, Math.round(Math.min(W, H) * 0.03));
  const step = Math.max(1, Math.round(Math.min(W, H) / 256));
  const samples: { u: number; v: number; c: [number, number, number] }[] = [];
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (x >= band && x < W - band && y >= band && y < H - band) continue;
      const i = (y * W + x) * 3;
      samples.push({ u: x / W - 0.5, v: y / H - 0.5, c: [data[i]!, data[i + 1]!, data[i + 2]!] });
    }
  }
  let active = samples;
  let coeffs: number[][] = [[], [], []];
  let noise = 0;
  for (let pass = 0; pass < 3; pass++) {
    coeffs = [0, 1, 2].map((ch) => {
      const ata = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
      const atb = new Array<number>(6).fill(0);
      for (const s of active) {
        const f = basis(s.u, s.v);
        for (let i = 0; i < 6; i++) {
          atb[i]! += f[i]! * s.c[ch]!;
          for (let j = 0; j < 6; j++) ata[i]![j]! += f[i]! * f[j]!;
        }
      }
      return solve(ata, atb);
    });
    const residuals = active.map((s) => {
      const f = basis(s.u, s.v);
      let worst = 0;
      for (let ch = 0; ch < 3; ch++) {
        const pred = coeffs[ch]!.reduce((sum, k, i) => sum + k * f[i]!, 0);
        worst = Math.max(worst, Math.abs(s.c[ch]! - pred));
      }
      return worst;
    });
    const sorted = [...residuals].sort((a, b) => a - b);
    const mad = sorted[Math.floor(sorted.length / 2)] ?? 0;
    noise = mad * 1.4826;
    const limit = Math.max(6, mad * 4);
    const kept = active.filter((_, i) => residuals[i]! <= limit);
    if (kept.length < 24 || kept.length === active.length) break;
    active = kept;
  }
  const mean = [0, 1, 2].map((ch) => coeffs[ch]![0]!) as [number, number, number];
  return { coeffs, mean, noise };
}

function assertPlainBackdrop(bd: Backdrop): void {
  const [r, g, b] = bd.mean;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (luma < BACKDROP_MIN_LUMA || chroma > BACKDROP_MAX_CHROMA || bd.noise > BACKDROP_MAX_NOISE) {
    throw new NotOnPlainBackdropError(
      `The photo's backdrop is not a plain light surface (luma ${luma.toFixed(0)}, chroma ${chroma.toFixed(0)}, noise ${bd.noise.toFixed(1)}).`,
    );
  }
}

/** Max-channel distance of every pixel from the fitted backdrop, clamped to 255. */
function backdropDistance(img: Rgb, bd: Backdrop): Uint8Array {
  const { data, width: W, height: H } = img;
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = y / H - 0.5;
    // Per channel, the row's backdrop is a quadratic in u: A + B·u + C·u².
    const rows = bd.coeffs.map((c) => [c[0]! + c[2]! * v + c[5]! * v * v, c[1]! + c[4]! * v, c[3]!]);
    for (let x = 0; x < W; x++) {
      const u = x / W - 0.5;
      const i = (y * W + x) * 3;
      let d = 0;
      for (let ch = 0; ch < 3; ch++) {
        const k = rows[ch]!;
        const pred = k[0]! + k[1]! * u + k[2]! * u * u;
        const diff = Math.abs(data[i + ch]! - pred);
        if (diff > d) d = diff;
      }
      out[y * W + x] = d > 255 ? 255 : Math.round(d);
    }
  }
  return out;
}

// ─── Binary morphology ───────────────────────────────────────────────────────

/** 8-connected components of `mask`. Returns labels (0 = none) and areas. */
function label(mask: Uint8Array, W: number, H: number): { labels: Int32Array; areas: number[] } {
  const labels = new Int32Array(W * H);
  const areas: number[] = [0];
  const queue = new Int32Array(W * H);
  let next = 0;
  for (let start = 0; start < W * H; start++) {
    if (!mask[start] || labels[start]) continue;
    next++;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = next;
    let count = 0;
    while (head < tail) {
      const p = queue[head++]!;
      count++;
      const x = p % W;
      const y = (p - x) / W;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((dx === 0 && dy === 0) || nx < 0 || nx >= W) continue;
          const q = ny * W + nx;
          if (mask[q] && !labels[q]) {
            labels[q] = next;
            queue[tail++] = q;
          }
        }
      }
    }
    areas.push(count);
  }
  return { labels, areas };
}

function removeSpecks(mask: Uint8Array, W: number, H: number): void {
  const { labels, areas } = label(mask, W, H);
  const min = Math.max(16, Math.round(W * H * SPECK_AREA));
  for (let p = 0; p < W * H; p++) {
    if (mask[p] && areas[labels[p]!]! < min) mask[p] = 0;
  }
}

/** Mark unset pixels that the border cannot reach (4-connected) as set. */
function fillHoles(mask: Uint8Array, W: number, H: number): void {
  const reached = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let tail = 0;
  const seed = (p: number) => {
    if (!mask[p] && !reached[p]) {
      reached[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < W; x++) {
    seed(x);
    seed((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    seed(y * W);
    seed(y * W + W - 1);
  }
  let head = 0;
  while (head < tail) {
    const p = queue[head++]!;
    const x = p % W;
    if (x > 0) seed(p - 1);
    if (x < W - 1) seed(p + 1);
    if (p >= W) seed(p - W);
    if (p < W * (H - 1)) seed(p + W);
  }
  for (let p = 0; p < W * H; p++) if (!reached[p]) mask[p] = 1;
}

/**
 * Chessboard depth of each set pixel: distance to the nearest unset pixel,
 * the image border counting as unset. Erosion by a (2r+1)² square keeps
 * exactly the pixels deeper than r.
 */
function chessboardDepth(mask: Uint8Array, W: number, H: number): Int32Array {
  const d = new Int32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!mask[p]) continue;
      if (x === 0 || y === 0 || x === W - 1) {
        d[p] = 1;
        continue;
      }
      d[p] = Math.min(d[p - 1]!, d[p - W]!, d[p - W - 1]!, d[p - W + 1]!) + 1;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const p = y * W + x;
      if (!d[p]) continue;
      if (x === 0 || y === H - 1 || x === W - 1) {
        d[p] = 1;
        continue;
      }
      d[p] = Math.min(d[p]!, Math.min(d[p + 1]!, d[p + W]!, d[p + W + 1]!, d[p + W - 1]!) + 1);
    }
  }
  return d;
}

/** Chessboard distance from every pixel to the nearest set pixel of `seed`. */
function chessboardDistance(seed: Uint8Array, W: number, H: number): Int32Array {
  const INF = W + H;
  const d = new Int32Array(W * H);
  for (let p = 0; p < W * H; p++) d[p] = seed[p] ? 0 : INF;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!d[p]) continue;
      let v = d[p]!;
      if (x > 0) v = Math.min(v, d[p - 1]! + 1);
      if (y > 0) {
        v = Math.min(v, d[p - W]! + 1);
        if (x > 0) v = Math.min(v, d[p - W - 1]! + 1);
        if (x < W - 1) v = Math.min(v, d[p - W + 1]! + 1);
      }
      d[p] = v;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const p = y * W + x;
      if (!d[p]) continue;
      let v = d[p]!;
      if (x < W - 1) v = Math.min(v, d[p + 1]! + 1);
      if (y < H - 1) {
        v = Math.min(v, d[p + W]! + 1);
        if (x < W - 1) v = Math.min(v, d[p + W + 1]! + 1);
        if (x > 0) v = Math.min(v, d[p + W - 1]! + 1);
      }
      d[p] = v;
    }
  }
  return d;
}

function boundingBox(mask: Uint8Array, W: number, H: number): Box | null {
  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function area(mask: Uint8Array): number {
  let n = 0;
  for (let p = 0; p < mask.length; p++) n += mask[p]!;
  return n;
}

// ─── Edge model ──────────────────────────────────────────────────────────────

/** `v = a + b·t`. Left/right edges use t = y; top/bottom edges use t = x. */
type Line = { a: number; b: number };
type CaseEdges = { left: Line; right: Line; top: Line; bottom: Line; support: number };
type SideName = "left" | "right" | "top" | "bottom";

/**
 * Edge evidence along one side, per sampled row (or column), in walk order.
 * `ends` holds one point per line: where the solid run outward from the body
 * stops. `peaks` holds every luminance step on the way, for a side where a
 * strap is welded along most of the edge and the run rarely stops at it.
 */
type SideEvidence = { t: number[]; v: number[]; lines: number };
type Evidence = { ends: SideEvidence; peaks: SideEvidence; sampled: number[] };

/** Deterministic pseudo-random sequence, so a photo always cuts the same way. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s / 0x100000000;
  };
}

/** Distinct lines (rows/columns) with a point within `tolerance` of the line. */
function lineSupport(e: SideEvidence, a: number, b: number, tolerance: number): number {
  let count = 0;
  let lastT = Number.NaN;
  for (let i = 0; i < e.t.length; i++) {
    const t = e.t[i]!;
    if (t === lastT) continue;
    if (Math.abs(e.v[i]! - (a + b * t)) <= tolerance) {
      count++;
      lastT = t;
    }
  }
  return count;
}

/** Best free line through the evidence (slope only), by sampled consensus. */
function dominantSlope(e: SideEvidence, tolerance: number): { b: number; support: number } | null {
  const n = e.t.length;
  if (n < 8 || e.lines < 8) return null;
  const rand = lcg(0x2545f491);
  const span = e.t[n - 1]! - e.t[0]!;
  let best: { a: number; b: number; support: number } | null = null;
  for (let iter = 0; iter < 400; iter++) {
    const i = Math.floor(rand() * n);
    const j = Math.floor(rand() * n);
    const dt = e.t[j]! - e.t[i]!;
    if (Math.abs(dt) < span * 0.25) continue;
    const b = (e.v[j]! - e.v[i]!) / dt;
    if (Math.abs(b) > MAX_SLOPE) continue;
    const a = e.v[i]! - b * e.t[i]!;
    const support = lineSupport(e, a, b, tolerance);
    if (!best || support > best.support) best = { a, b, support };
  }
  if (!best) return null;
  // Least-squares slope through the agreeing points: sub-pixel accurate, so a
  // one-pixel straightness test along the whole edge is fair.
  let st = 0;
  let sv = 0;
  let stt = 0;
  let stv = 0;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = e.t[i]!;
    const v = e.v[i]!;
    if (Math.abs(v - (best.a + best.b * t)) > tolerance) continue;
    st += t;
    sv += v;
    stt += t * t;
    stv += t * v;
    k++;
  }
  const denom = k * stt - st * st;
  const refined = k >= 2 && Math.abs(denom) > 1e-9 ? (k * stv - st * sv) / denom : best.b;
  const b = Math.abs(refined) <= MAX_SLOPE ? refined : best.b;
  return { b, support: best.support / e.lines };
}

/**
 * With the slope fixed, the offset that enough lines agree on.
 *
 * `outermost` takes the outermost cluster with a fair share of the best
 * cluster's support: a case rim draws two straight lines and the outer one is
 * the edge. `strongest` takes the best-supported cluster. Neither may pass
 * `coreLimit` — the case's deep centre — whatever the evidence says.
 */
function settleOffset(
  e: SideEvidence,
  b: number,
  tolerance: number,
  outward: 1 | -1,
  pick: "outermost" | "strongest",
  coreLimit: number,
  middle: number,
): { a: number; support: number } | null {
  if (!e.t.length) return null;
  const offsets = e.t.map((t, i) => e.v[i]! - b * t);
  let min = Infinity;
  let max = -Infinity;
  for (const o of offsets) {
    if (o < min) min = o;
    if (o > max) max = o;
  }
  const base = Math.floor(min) - tolerance - 1;
  const size = Math.ceil(max) + tolerance + 2 - base;
  // Lines agreeing within `width` of each offset, counted once per line.
  const supportAt = (width: number) => {
    const out = new Int32Array(size);
    const stamp = new Int32Array(size).fill(-1);
    let line = -1;
    let lastT = Number.NaN;
    for (let i = 0; i < offsets.length; i++) {
      if (e.t[i] !== lastT) {
        line++;
        lastT = e.t[i]!;
      }
      const center = Math.round(offsets[i]!) - base;
      for (let k = Math.max(0, center - width); k <= Math.min(size - 1, center + width); k++) {
        if (stamp[k] !== line) {
          stamp[k] = line;
          out[k]!++;
        }
      }
    }
    return out;
  };
  const support = supportAt(tolerance);
  // Offsets on the core's side of `coreLimit` cut through the case's middle.
  const admissible = (k: number) => (k + base + b * middle - coreLimit) * outward >= 0;
  let peak = 0;
  let strongest = -1;
  for (let k = 0; k < size; k++) {
    if (!admissible(k)) continue;
    if (support[k]! > peak || (support[k] === peak && outward > 0)) {
      peak = support[k]!;
      strongest = k;
    }
  }
  if (peak < MIN_EDGE_SUPPORT * e.lines) return null;
  let chosen = pick === "strongest" ? strongest : -1;
  if (pick === "outermost") {
    // An outer line must also be straight to the pixel. A moulded edge is; a
    // strand of beads hanging against the case wobbles by its bead size.
    const strict = supportAt(1);
    let strictPeak = 0;
    for (let k = 0; k < size; k++) if (admissible(k) && strict[k]! > strictPeak) strictPeak = strict[k]!;
    const threshold = Math.max(MIN_EDGE_SUPPORT * e.lines, strictPeak * OUTER_CLUSTER_SHARE);
    if (outward > 0) {
      for (let k = size - 1; k >= 0; k--) if (admissible(k) && strict[k]! >= threshold) { chosen = k; break; }
    } else {
      for (let k = 0; k < size; k++) if (admissible(k) && strict[k]! >= threshold) { chosen = k; break; }
    }
  }
  if (chosen < 0) return null;
  // Settle on the best-supported offset of that cluster, then average its points.
  let center = chosen;
  for (let k = chosen - tolerance; k <= chosen + tolerance; k++) {
    if (k >= 0 && k < size && admissible(k) && support[k]! > support[center]!) center = k;
  }
  const target = center + base;
  let sum = 0;
  let count = 0;
  for (const o of offsets) {
    if (Math.abs(o - target) <= tolerance) {
      sum += o;
      count++;
    }
  }
  return { a: count ? sum / count : target, support: support[center]! / e.lines };
}

/**
 * Collect edge evidence on all four sides. Each sampled row starts at the
 * body's extreme pixel and walks outward. Every luminance peak on the way is
 * a candidate edge, and so is the end of each of three runs: through the raw
 * foreground (stops at the hairline gap before a pressed strap), through it
 * across rim-sized holes, and through the filled shape (crosses a clear case).
 */
function edgeEvidence(
  img: Rgb,
  raw: Uint8Array,
  comp: Uint8Array,
  body: Uint8Array,
  radius: number,
): Record<SideName, Evidence> | null {
  const { data, width: W, height: H } = img;
  const box = boundingBox(body, W, H);
  if (!box) return null;
  const luma = (x: number, y: number) => {
    const i = (y * W + x) * 3;
    return 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
  };
  const empty = (): Evidence => ({
    ends: { t: [], v: [], lines: 0 },
    peaks: { t: [], v: [], lines: 0 },
    sampled: [],
  });
  const sides: Record<SideName, Evidence> = { left: empty(), right: empty(), top: empty(), bottom: empty() };
  const bridge = Math.max(2, Math.round(Math.min(W, H) * RIM_BRIDGE));
  const walk = (side: Evidence, t: number, start: number, dir: 1 | -1, horizontal: boolean) => {
    const limit = horizontal ? W : H;
    const idx = (s: number) => (horizontal ? t * W + s : s * W + t);
    const lum = (s: number) => (horizontal ? luma(s, t) : luma(t, s));
    const runEnd = (solid: (p: number) => boolean, gap: number) => {
      let last = start;
      for (let s = start + dir; s >= 0 && s < limit; s += dir) {
        if (solid(idx(s))) last = s;
        else if ((s - last) * dir > gap) break;
      }
      return last;
    };
    const filledEnd = runEnd((p) => comp[p] === 1, 0);
    const rawEnd = runEnd((p) => raw[p] === 1 && comp[p] === 1, 0);
    const bridgedEnd = runEnd((p) => raw[p] === 1 && comp[p] === 1, bridge);
    const to = Math.max(1, Math.min(limit - 2, filledEnd + dir * 2));
    const grad = (s: number) => Math.abs(lum(s + 1) - lum(s - 1));
    side.ends.lines++;
    side.peaks.lines++;
    side.sampled.push(t);
    for (const end of new Set([rawEnd, bridgedEnd, filledEnd])) {
      side.ends.t.push(t);
      side.ends.v.push(end);
    }
    const from = Math.max(1, Math.min(limit - 2, start - dir * radius));
    for (let s = from; dir > 0 ? s <= to : s >= to; s += dir) {
      const g = grad(s);
      if (g >= EDGE_GRADIENT && g >= grad(s - dir) && g > grad(s + dir)) {
        side.peaks.t.push(t);
        side.peaks.v.push(s);
      }
    }
  };
  const y0 = Math.round(box.top + box.height * CORNER_SKIP);
  const y1 = Math.round(box.top + box.height * (1 - CORNER_SKIP));
  for (let y = y0; y <= y1; y++) {
    let first = -1;
    let last = -1;
    for (let x = box.left; x < box.left + box.width; x++) {
      if (body[y * W + x]) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first < 0) continue;
    walk(sides.right, y, last, 1, true);
    walk(sides.left, y, first, -1, true);
  }
  const x0 = Math.round(box.left + box.width * CORNER_SKIP);
  const x1 = Math.round(box.left + box.width * (1 - CORNER_SKIP));
  for (let x = x0; x <= x1; x++) {
    let first = -1;
    let last = -1;
    for (let y = box.top; y < box.top + box.height; y++) {
      if (body[y * W + x]) {
        if (first < 0) first = y;
        last = y;
      }
    }
    if (first < 0) continue;
    walk(sides.bottom, x, last, 1, false);
    walk(sides.top, x, first, -1, false);
  }
  return sides;
}

/**
 * Fit the four sides of the case as two pairs of parallel lines. The tilt
 * comes from whichever side reads cleanest — usually the one without a strap.
 * Each side then takes the outermost line most of its rows agree on (see
 * {@link settleOffset}); a side whose runs rarely stop at the case — a strap
 * welded along nearly all of it — falls back to its strongest line of steps.
 */
function fitEdges(
  img: Rgb,
  raw: Uint8Array,
  comp: Uint8Array,
  body: Uint8Array,
  radius: number,
  tolerance: number,
  trace?: Record<string, unknown>,
): CaseEdges | null {
  const { width: W, height: H } = img;
  const depth = chessboardDepth(comp, W, H);
  const evidence = edgeEvidence(img, raw, comp, body, radius);
  if (!evidence) return null;
  // The case's centre: deep enough that no edge can pass through it.
  let maxDepth = 0;
  for (let p = 0; p < W * H; p++) if (depth[p]! > maxDepth) maxDepth = depth[p]!;
  const centre = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (depth[p]! >= maxDepth * CORE_DEPTH_SHARE) centre[p] = 1;
  const core = boundingBox(centre, W, H);
  if (!core) return null;
  const slopes = (Object.keys(evidence) as SideName[])
    .map((side) => {
      const fit = dominantSlope(evidence[side].ends, tolerance);
      if (!fit) return null;
      // Express every side's slope as the tilt of the left/right edges.
      const vertical = side === "left" || side === "right" ? fit.b : -fit.b;
      return { vertical, support: fit.support };
    })
    .filter((s): s is { vertical: number; support: number } => s !== null)
    .sort((p, q) => q.support - p.support);
  if (!slopes.length || slopes[0]!.support < MIN_EDGE_SUPPORT) return null;
  const agreeing = slopes.filter(
    (s) => s.support >= slopes[0]!.support * 0.8 && Math.abs(s.vertical - slopes[0]!.vertical) <= 0.02,
  );
  const bv = agreeing.reduce((sum, s) => sum + s.vertical, 0) / agreeing.length;
  const bh = -bv;
  const side = (name: SideName, b: number, outward: 1 | -1, coreLimit: number) => {
    const e = evidence[name];
    const middle = e.sampled[Math.floor(e.sampled.length / 2)] ?? 0;
    return (
      settleOffset(e.ends, b, tolerance, outward, "outermost", coreLimit, middle) ??
      settleOffset(e.peaks, b, tolerance, outward, "strongest", coreLimit, middle)
    );
  };
  const left = side("left", bv, -1, core.left);
  const right = side("right", bv, 1, core.left + core.width - 1);
  const top = side("top", bh, -1, core.top);
  const bottom = side("bottom", bh, 1, core.top + core.height - 1);
  if (trace) Object.assign(trace, { slopes, bv, core, left, right, top, bottom });
  if (!left || !right || !top || !bottom) return null;
  return {
    left: { a: left.a, b: bv },
    right: { a: right.a, b: bv },
    top: { a: top.a, b: bh },
    bottom: { a: bottom.a, b: bh },
    support: Math.min(left.support, right.support, top.support, bottom.support),
  };
}

/** Rotation (degrees, Sharp convention: positive = clockwise) that squares the edges. */
function correctionDegrees(edges: CaseEdges): number {
  const vertical = (Math.atan(edges.left.b) + Math.atan(edges.right.b)) / 2;
  const horizontal = -(Math.atan(edges.top.b) + Math.atan(edges.bottom.b)) / 2;
  return ((vertical + horizontal) / 2) * (180 / Math.PI);
}

/** How far (px) a point lies outside the edge rectangle; 0 inside. */
function beyond(edges: CaseEdges, x: number, y: number): number {
  return Math.max(
    0,
    edges.left.a + edges.left.b * y - x,
    x - (edges.right.a + edges.right.b * y),
    edges.top.a + edges.top.b * x - y,
    y - (edges.bottom.a + edges.bottom.b * x),
  );
}

// ─── Analysis ────────────────────────────────────────────────────────────────

/** Largest 8-connected region of pixels deeper than `radius` inside `mask`. */
function largestDeepRegion(mask: Uint8Array, W: number, H: number, radius: number): Uint8Array | null {
  const depth = chessboardDepth(mask, W, H);
  const deep = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (depth[p]! > radius) deep[p] = 1;
  const { labels, areas } = label(deep, W, H);
  let best = 0;
  for (let i = 1; i < areas.length; i++) if (areas[i]! > (areas[best] ?? 0)) best = i;
  if (!best) return null;
  const region = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (labels[p] === best) region[p] = 1;
  return region;
}

type Analysis = {
  img: Rgb;
  backdrop: Backdrop;
  /** Raw foreground (before hole filling) — what removal is measured against. */
  foreground: Uint8Array;
  product: Uint8Array;
  method: "edges" | "opening";
  edges: CaseEdges | null;
};

function analyse(img: Rgb, shape: "rectangular" | "free"): Analysis {
  const { data, width: W, height: H } = img;
  const backdrop = fitBackdrop(img);
  assertPlainBackdrop(backdrop);
  const dist = backdropDistance(img, backdrop);
  const raw = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) raw[p] = dist[p]! > FOREGROUND_DELTA ? 1 : 0;
  removeSpecks(raw, W, H);
  const filled = raw.slice();
  fillHoles(filled, W, H);

  // The body: the largest region a square of side 2r+1 fits inside. Taken
  // from the raw foreground when that is solid, because filling first can
  // weld a bead loop that lies against the case into one deep blob with it.
  // A white or clear case is only solid once filled, so it falls back.
  const radius = Math.max(4, Math.round(Math.min(W, H) * BODY_RADIUS));
  const rawBody = largestDeepRegion(raw, W, H, radius);
  const filledBody = largestDeepRegion(filled, W, H, radius);
  if (!filledBody) throw new NotOnPlainBackdropError("No product was found against the backdrop.");
  const rawBox = rawBody ? boundingBox(rawBody, W, H) : null;
  const filledBox = boundingBox(filledBody, W, H)!;
  // A strap fused below or beside the case makes the filled body larger in
  // one direction; a fragment of a pale case is smaller in both.
  const body =
    rawBody &&
    rawBox &&
    rawBox.height >= filledBox.height * SOLID_BODY_SHARE &&
    rawBox.width >= filledBox.width * SOLID_BODY_SHARE
      ? rawBody
      : filledBody;

  // The filled component holding the body: the case and anything welded to it.
  const compLabels = label(filled, W, H);
  let seed = 0;
  while (!body[seed]) seed++;
  const compId = compLabels.labels[seed]!;
  const comp = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (compLabels.labels[p] === compId) comp[p] = 1;

  // Opening: the body grown back by the same square. Exact for a convex shape.
  const reach = chessboardDistance(body, W, H);
  const opened = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (comp[p] && reach[p]! <= radius) opened[p] = 1;

  const tolerance = Math.max(2, Math.round(Math.min(W, H) * 0.003));
  const edges = shape === "rectangular" ? fitEdges(img, raw, comp, body, radius, tolerance) : null;
  if (!edges) {
    fillHoles(opened, W, H);
    return { img, backdrop, foreground: raw, product: opened, method: "opening", edges: null };
  }

  const product = new Uint8Array(W * H);
  const outside = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!comp[p]) continue;
      if (beyond(edges, x, y) <= 1) product[p] = 1;
      else outside[p] = 1;
    }
  }

  // Bumps past the edges: keep the case's own ears, arms and tabs only.
  const caseW = edges.right.a - edges.left.a;
  const caseH = edges.bottom.a - edges.top.a;
  const short = Math.max(1, Math.min(caseW, caseH));
  const bumps = label(outside, W, H);
  const stats = bumps.areas.map(() => ({ depth: 0, contact: 0, strong: 0 }));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const id = bumps.labels[p]!;
      if (!id) continue;
      const s = stats[id]!;
      s.depth = Math.max(s.depth, beyond(edges, x, y));
      const i = p * 3;
      const chroma = Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!);
      if (dist[p]! > STRONG_DELTA || chroma > STRONG_CHROMA) s.strong++;
      if (
        (x > 0 && product[p - 1]) ||
        (x < W - 1 && product[p + 1]) ||
        (y > 0 && product[p - W]) ||
        (y < H - 1 && product[p + W])
      ) {
        s.contact++;
      }
    }
  }
  const keep = stats.map(
    (s, id) =>
      id > 0 &&
      s.depth <= short * MAX_BUMP_DEPTH &&
      s.contact >= short * MIN_BUMP_CONTACT &&
      s.strong >= bumps.areas[id]! * STRONG_SHARE,
  );
  for (let p = 0; p < W * H; p++) {
    if (outside[p] && keep[bumps.labels[p]!]) product[p] = 1;
  }
  return { img, backdrop, foreground: raw, product, method: "edges", edges };
}

function touchingSides(mask: Uint8Array, W: number, H: number): FrameSide[] {
  const sides: FrameSide[] = [];
  const minRun = Math.max(3, Math.round(Math.min(W, H) * 0.01));
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  for (let y = 0; y < H; y++) {
    left += mask[y * W]!;
    right += mask[y * W + W - 1]!;
  }
  for (let x = 0; x < W; x++) {
    top += mask[x]!;
    bottom += mask[(H - 1) * W + x]!;
  }
  if (left >= minRun) sides.push("left");
  if (top >= minRun) sides.push("top");
  if (right >= minRun) sides.push("right");
  if (bottom >= minRun) sides.push("bottom");
  return sides;
}

/** Paint everything outside the product white, feathering its outer pixel ring. */
function compose(a: Analysis): Buffer {
  const { img, product } = a;
  const { data, width: W, height: H } = img;
  const out = Buffer.alloc(W * H * 3, WHITE);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!product[p]) continue;
      let inside = 0;
      let total = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          total++;
          inside += product[ny * W + nx]!;
        }
      }
      // An edge pixel still carries some backdrop; fade it toward white.
      const alpha = inside === total ? 1 : 0.5 + (0.5 * inside) / total;
      const i = p * 3;
      for (let ch = 0; ch < 3; ch++) {
        out[i + ch] = Math.round(alpha * data[i + ch]! + (1 - alpha) * WHITE);
      }
    }
  }
  return out;
}

/** Prototype-only diagnostics of the edge fit. */
export async function __debugEdges(input: Buffer) {
  const img = await decode(input, {});
  const { width: W, height: H } = img;
  const backdrop = fitBackdrop(img);
  const dist = backdropDistance(img, backdrop);
  const raw = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) raw[p] = dist[p]! > FOREGROUND_DELTA ? 1 : 0;
  removeSpecks(raw, W, H);
  const filled = raw.slice();
  fillHoles(filled, W, H);
  const radius = Math.max(4, Math.round(Math.min(W, H) * BODY_RADIUS));
  const rawBody = largestDeepRegion(raw, W, H, radius);
  const filledBody = largestDeepRegion(filled, W, H, radius)!;
  const rawBox = rawBody ? boundingBox(rawBody, W, H) : null;
  const filledBox = boundingBox(filledBody, W, H)!;
  const useRaw = !!(
    rawBody &&
    rawBox &&
    rawBox.height >= filledBox.height * SOLID_BODY_SHARE &&
    rawBox.width >= filledBox.width * SOLID_BODY_SHARE
  );
  const body = useRaw ? rawBody! : filledBody;
  const compLabels = label(filled, W, H);
  let seed = 0;
  while (!body[seed]) seed++;
  const comp = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (compLabels.labels[p] === compLabels.labels[seed]) comp[p] = 1;
  const tolerance = Math.max(2, Math.round(Math.min(W, H) * 0.003));
  const trace: Record<string, unknown> = {};
  const edges = fitEdges(img, raw, comp, body, radius, tolerance, trace);
  return { useRaw, rawBox, filledBox, bodyBox: boundingBox(body, W, H), edges: !!edges, trace };
}

function renderOverlay(a: Analysis): Buffer {
  const { img, product, foreground } = a;
  const { data, width: W, height: H } = img;
  const out = Buffer.from(data);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const i = p * 3;
      if (product[p]) {
        const edge =
          x === 0 || y === 0 || x === W - 1 || y === H - 1 ||
          !product[p - 1] || !product[p + 1] || !product[p - W] || !product[p + W];
        if (edge) {
          out[i] = 0;
          out[i + 1] = 200;
          out[i + 2] = 60;
        }
      } else if (foreground[p]) {
        out[i] = Math.round(data[i]! * 0.4 + 255 * 0.6);
        out[i + 1] = Math.round(data[i + 1]! * 0.4);
        out[i + 2] = Math.round(data[i + 2]! * 0.4);
      }
    }
  }
  // The fitted case edges, in blue.
  const e = a.edges;
  if (e) {
    const paint = (x: number, y: number) => {
      const xi = Math.round(x);
      const yi = Math.round(y);
      if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
      const i = (yi * W + xi) * 3;
      out[i] = 30;
      out[i + 1] = 90;
      out[i + 2] = 255;
    };
    for (let y = 0; y < H; y++) {
      paint(e.left.a + e.left.b * y, y);
      paint(e.right.a + e.right.b * y, y);
    }
    for (let x = 0; x < W; x++) {
      paint(x, e.top.a + e.top.b * x);
      paint(x, e.bottom.a + e.bottom.b * x);
    }
  }
  return out;
}

async function rotateRgb(img: Rgb, degrees: number, fill: [number, number, number]): Promise<Rgb> {
  const rotated = await sharp(Buffer.from(img.data), {
    raw: { width: img.width, height: img.height, channels: 3 },
  })
    .rotate(degrees, { background: { r: fill[0], g: fill[1], b: fill[2] } })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    data: new Uint8Array(rotated.data.buffer, rotated.data.byteOffset, rotated.data.length),
    width: rotated.info.width,
    height: rotated.info.height,
  };
}

/**
 * Remove the backdrop and anything detached from the product, keeping the
 * product whole. Throws {@link NotOnPlainBackdropError} for a scene.
 */
export async function cutOutProduct(
  input: Buffer,
  options: CutoutOptions = {},
): Promise<ProductCutout> {
  const shape = options.shape ?? "rectangular";
  let img = await decode(input, options);
  // Frame contact is judged on the photo as supplied, before any rotation.
  const sourceAnalysis = analyse(img, shape);
  const touches = touchingSides(sourceAnalysis.product, img.width, img.height);
  let analysis = sourceAnalysis;

  let deskew = 0;
  const maxDeskew = options.maxDeskewDegrees ?? DEFAULT_MAX_DESKEW;
  if (analysis.edges) {
    const correction = correctionDegrees(analysis.edges);
    if (Math.abs(correction) >= DESKEW_MIN_DEGREES && Math.abs(correction) <= maxDeskew) {
      const fill = analysis.backdrop.mean.map((v) => Math.max(0, Math.min(255, Math.round(v)))) as [
        number,
        number,
        number,
      ];
      img = await rotateRgb(img, correction, fill);
      analysis = analyse(img, shape);
      deskew = correction;
    }
  }

  const { width: W, height: H } = img;
  const box = boundingBox(analysis.product, W, H);
  if (!box) throw new NotOnPlainBackdropError("No product was found against the backdrop.");
  const productArea = area(analysis.product);
  let detached = 0;
  for (let p = 0; p < W * H; p++) if (analysis.foreground[p] && !analysis.product[p]) detached++;
  const allowed = new Set(options.allowFrameContact ?? []);
  const [br, bg, bb] = analysis.backdrop.mean;
  return {
    image: compose(analysis),
    overlay: options.overlay ? renderOverlay(analysis) : undefined,
    width: W,
    height: H,
    box,
    diagnostics: {
      backdrop: {
        r: Math.round(br),
        g: Math.round(bg),
        b: Math.round(bb),
        noise: +analysis.backdrop.noise.toFixed(2),
      },
      deskewDegrees: +deskew.toFixed(2),
      method: analysis.method,
      edgeSupport: analysis.edges ? +analysis.edges.support.toFixed(3) : 0,
      detachedPixels: detached,
      rectangularity: +(productArea / (box.width * box.height)).toFixed(3),
      touchesFrame: touches.filter((side) => !allowed.has(side)),
    },
  };
}

/** Encode a cutout's raw pixels as PNG for storage or further Sharp work. */
export function cutoutToPng(cutout: ProductCutout): Promise<Buffer> {
  return sharp(cutout.image, {
    raw: { width: cutout.width, height: cutout.height, channels: 3 },
  })
    .png()
    .toBuffer();
}
