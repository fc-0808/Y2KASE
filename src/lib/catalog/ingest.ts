import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { eq, inArray } from "drizzle-orm";
import type { S3Client } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import {
  products,
  productImages,
  productOptions,
  collections,
  productCollections,
} from "@/lib/db/schema";
import { matchCollectionSlugs } from "@/lib/catalog/collections-config";
import {
  filterMagSafeCollectionSlugs,
  productTypeOffersMagSafe,
} from "@/lib/catalog/devices";
import {
  generateProductCopy,
  classifyImageStyles,
  copyModelName,
  verifyMagSafe,
  verifyProductGrip,
  type CopyTypeHint,
} from "@/lib/ai";
import {
  compatibilityAxisFor,
  getProductType,
  inferProductTypeId,
  mediaTagAxisFor,
  priceAxisFor,
} from "@/lib/catalog/product-types";
import { listingIp, repairListingTitle } from "@/lib/catalog/listing-title";
import {
  allocateProductHandle,
  productHandleBase,
} from "@/lib/catalog/product-handle";
import { takenProductHandles } from "@/lib/catalog/product-slug";
import {
  normalizeImageStyleTags,
  stylesForAddons,
  usesIphoneStyleTable,
} from "@/lib/pricing";
import { styleClassifyLabel } from "@/lib/catalog/style-classify";
import { fingerprintFromBuffer } from "@/lib/catalog/phash";
import { sanitizeTag } from "@/lib/catalog/copy-schema";
import {
  decideMagSafe,
  hasTextualMagSafe,
  MAGSAFE_LINE,
  MAGSAFE_TAG,
  MAGSAFE_TITLE_SUFFIX,
  type MagSafeVerdict,
} from "@/lib/catalog/magsafe";
import {
  findNearestDuplicate,
  type DuplicateQuery,
  type NearestDuplicate,
} from "@/lib/catalog/duplicates";
import { classifyBrandContext } from "@/lib/catalog/brands";
import {
  classifyProductColors,
  mergeColorClassifications,
} from "@/lib/catalog/colors";
import {
  classifyProductMotifs,
  mergeMotifClassifications,
} from "@/lib/catalog/motifs";
import { extractColorsFromImage } from "@/lib/catalog/color-extract";
import { syncOriginalsMembership } from "@/lib/catalog/brand-assignment";
import { mapWithConcurrency } from "@/lib/catalog/concurrency";
import { uploadWebpToR2, uploadVideoToR2 } from "@/lib/catalog/r2";
import {
  pickPrimaryVideo,
  type DiscoveredProductFolder,
} from "@/lib/catalog/discover";
import {
  catalogImageObjectName,
  catalogMediaKeyBase,
  catalogVideoObjectName,
} from "@/lib/catalog/media-key";

const WEBP_MAX_WIDTH = 1200;
const WEBP_QUALITY = 82;
/** Parallelism for the I/O-bound per-image work within a single product. */
const CONVERT_CONCURRENCY = 6;
const UPLOAD_CONCURRENCY = 8;

export function sha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Put a product video on a listing that was saved without one.
 * The clip is the second thumbnail, after the hero photo.
 * Returns false when the listing already has a video.
 */
export async function attachMissingProductVideo(opts: {
  productId: number;
  videoPath: string;
  r2: S3Client;
  bucket: string;
  keyBase: string;
}): Promise<boolean> {
  const row = await db.query.products.findFirst({
    where: eq(products.id, opts.productId),
    columns: { id: true, videoUrl: true },
    with: { images: { columns: { id: true }, limit: 1 } },
  });
  if (!row) throw new Error(`Product #${opts.productId} was not found.`);
  if (row.videoUrl) return false;

  const ext = path.extname(opts.videoPath).toLowerCase();
  const key = `products/${opts.keyBase}/${catalogVideoObjectName(opts.videoPath)}`;
  const videoUrl = await uploadVideoToR2(
    opts.r2,
    opts.bucket,
    key,
    fs.readFileSync(opts.videoPath),
    VIDEO_CONTENT_TYPES[ext] ?? "video/mp4",
  );
  await db
    .update(products)
    .set({
      videoUrl,
      videoPosition: row.images.length > 0 ? 1 : 0,
      updatedAt: new Date(),
    })
    .where(eq(products.id, opts.productId));
  return true;
}

function toBase64DataUrl(buf: Buffer): string {
  return `data:image/webp;base64,${buf.toString("base64")}`;
}

const VIDEO_CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".qt": "video/quicktime",
  ".webm": "video/webm",
  ".avi": "video/x-msvideo",
  ".mkv": "video/x-matroska",
  ".3gp": "video/3gpp",
  ".mpeg": "video/mpeg",
  ".mpg": "video/mpeg",
};

/** Thrown when `skipIfDuplicate` is set and the catalogue already has this product. */
export class DuplicateProductError extends Error {
  readonly duplicateOf: NearestDuplicate;

  constructor(duplicateOf: NearestDuplicate) {
    super(
      `duplicate of #${duplicateOf.id} "${duplicateOf.title}" (${duplicateOf.confidence}, cost ${duplicateOf.distance})`,
    );
    this.name = "DuplicateProductError";
    this.duplicateOf = duplicateOf;
  }
}

export type IngestResult = {
  productId: number;
  slug: string;
  title: string;
  imageCount: number;
  hasVideo: boolean;
  /** The product type the row was created with (after AI auto-detect). */
  productType: string;
  /** True when the type was inferred by the vision model, not pinned. */
  autoDetectedType: boolean;
  /** Set when this product's main photo matches an existing one. */
  duplicateOf?: NearestDuplicate;
  /** The primary image's perceptual hash, so callers can grow a dup index. */
  primaryPhash: string | null;
};

/**
 * Deterministic overrides sourced from a listing manifest / catalog config.
 * Any field left undefined falls back to AI-generated copy or type defaults,
 * so partial manifests work (pin a price, let AI write the rest).
 */
export type IngestOverrides = {
  sku?: string;
  title?: string;
  description?: string;
  tags?: string[];
  materials?: string;
  altText?: string;
  price?: number;
  status?: "draft" | "active";
  /** Collection slugs to force-add on top of auto-classification. */
  collections?: string[];
};

export type IngestOptions = {
  folder: DiscoveredProductFolder;
  /**
   * Product type id, or "auto" to let the vision model classify it from the
   * photos (falls back to {@link IngestOptions.fallbackProductTypeId}).
   */
  productTypeId: string;
  /** Type to use when "auto" can't confidently classify. Defaults to iphone_case. */
  fallbackProductTypeId?: string;
  r2: S3Client;
  bucket: string;
  currency: string;
  /** Stable identity used to derive the collision-resistant R2 key prefix. */
  keyPrefix?: string;
  /** Deterministic data that wins over AI / type defaults. */
  overrides?: IngestOverrides;
  /**
   * Optional injected duplicate detector. When the bulk pipeline supplies a
   * preloaded in-memory index, we use it instead of a per-product DB scan.
   */
  detectDuplicate?: (query: DuplicateQuery) => NearestDuplicate | null;
  /**
   * When set, a catalogue match aborts before the image upload and the insert.
   * The default still creates the draft and reports `duplicateOf` for review.
   */
  skipIfDuplicate?: boolean;
  log?: (msg: string) => void;
};

/**
 * Match a freshly ingested product to the collection taxonomy and persist the
 * membership rows (idempotent). Resolves matched slugs to ids against the live
 * `collections` table, so only seeded collections are linked.
 *
 * `explicitSlugs` (from a listing manifest / category rule) are force-added on
 * top of the auto-classified ones, letting a human override the AI when needed.
 */
async function assignCollections(
  productId: number,
  signals: {
    tags: string[];
    title: string;
    sourceFolder: string | null;
    productType: string;
    explicitSlugs?: string[];
    log: (msg: string) => void;
  },
): Promise<void> {
  const slugs = filterMagSafeCollectionSlugs(
    Array.from(
      new Set([
        ...matchCollectionSlugs(signals),
        ...(signals.explicitSlugs ?? []),
      ]),
    ),
    signals.productType,
  );
  if (slugs.length === 0) return;

  const rows = await db.query.collections.findMany({
    where: inArray(collections.slug, slugs),
    columns: { id: true, slug: true },
  });
  if (rows.length === 0) return;

  await db
    .insert(productCollections)
    .values(rows.map((c) => ({ productId, collectionId: c.id })))
    .onConflictDoNothing();
  signals.log(`classified → ${rows.map((c) => c.slug).join(", ")}`);
}

async function uniqueSlug(base: string): Promise<string> {
  // Retired handles stay reserved. Reusing one would make its redirect point
  // at a different product than the path still promises.
  return allocateProductHandle(
    productHandleBase(base || "product"),
    await takenProductHandles(),
  );
}

async function assertNotDuplicate(
  opts: IngestOptions,
  image: Buffer | undefined,
  query: Omit<DuplicateQuery, "phash">,
): Promise<void> {
  if (!image) return;
  const phash = await fingerprintFromBuffer(image);
  if (!phash) return;
  const hit = opts.detectDuplicate
    ? opts.detectDuplicate({ ...query, phash })
    : await findNearestDuplicate({ ...query, phash });
  if (!hit) return;
  opts.log?.(
    `skipped duplicate of #${hit.id} "${hit.title}" (${hit.confidence}, cost ${hit.distance})`,
  );
  throw new DuplicateProductError(hit);
}

/**
 * Ingest a single product folder:
 *   convert → AI copy + style classification → upload to R2 → insert into Neon.
 * Returns the created draft product. Pure of any SQLite resume tracking — the
 * caller decides how to record progress.
 */
export async function ingestProductFolder(
  opts: IngestOptions,
): Promise<IngestResult> {
  const { folder, productTypeId, r2, bucket, currency } = opts;
  const overrides = opts.overrides ?? {};
  const log = opts.log ?? (() => {});
  const autoType = productTypeId === "auto";
  const fallbackTypeId = opts.fallbackProductTypeId ?? "iphone_case";
  // When the type is pinned we know it up front and can tailor the AI prompt to
  // it; in "auto" mode we resolve it after the model classifies the photos.
  const pinnedType = autoType ? null : getProductType(productTypeId);
  const keyBase = catalogMediaKeyBase(
    opts.keyPrefix ?? overrides.sku ?? folder.folderPath,
    folder.absPath,
  );

  // 1. Convert images to WebP — in parallel (bounded), order preserved.
  const converted = await mapWithConcurrency(
    folder.imageFiles,
    CONVERT_CONCURRENCY,
    async (file, index) => {
      try {
        return {
          filename: path.parse(file).name,
          objectName: catalogImageObjectName(file, index),
          buffer: await sharp(file)
            .resize({ width: WEBP_MAX_WIDTH, withoutEnlargement: true })
            .webp({ quality: WEBP_QUALITY })
            .toBuffer(),
        };
      } catch (error) {
        log(
          `skipped unreadable photo ${path.basename(file)}: ${error instanceof Error ? error.message : error}`,
        );
        return null;
      }
    },
  );
  const webp = converted.filter(
    (item): item is NonNullable<typeof item> => item !== null,
  );
  if (webp.length === 0 && !pickPrimaryVideo(folder.videoFiles, path.basename(folder.absPath))) {
    throw new Error(`No readable photos in ${folder.folderPath}`);
  }
  log(`converted ${webp.length} image(s) to WebP`);

  // 2. AI copy (first 4 images) + per-image style classification (all images).
  //    Skip the (paid) copy call entirely when the manifest already pins both a
  //    title and description; otherwise let AI fill the gaps.
  const dataUrls = webp.map((w) => toBase64DataUrl(w.buffer));
  const needsCopy = !overrides.title || !overrides.description;
  const typeHint: CopyTypeHint | undefined = pinnedType
    ? {
        id: pinnedType.id,
        label: pinnedType.label,
        noun: pinnedType.noun,
      }
    : undefined;
  const brandClassification = classifyBrandContext([
    folder.folderPath,
    folder.categoryHint,
    overrides.title,
    overrides.description,
    ...(overrides.tags ?? []),
  ]);
  // Exact visual matches do not need a title. Catching them here avoids paying
  // for copy on a listing the catalogue already has. Near matches still need
  // the finished English title, so they are checked again after copy.
  if (opts.skipIfDuplicate) {
    await assertNotDuplicate(opts, webp[0]?.buffer, {
      title: path.basename(folder.absPath),
      productType: pinnedType?.id,
      brandName: brandClassification.brand,
      characterName: brandClassification.character,
    });
  }
  const copy = needsCopy
    ? await generateProductCopy(dataUrls, folder.categoryHint, typeHint, log)
    : null;
  if (copy) log(`AI title: ${copy.title}`);

  // Resolve the product type. In "auto" mode the vision model's classification
  // (its `category`) picks the type; if it can't, we fall back. A pinned type
  // always wins.
  const type =
    pinnedType ??
    (() => {
      const inferred = inferProductTypeId(copy?.category);
      if (inferred) {
        log(`AI classified type → ${inferred} (from "${copy?.category}")`);
        return getProductType(inferred);
      }
      log(`AI could not classify type — falling back to ${fallbackTypeId}`);
      return getProductType(fallbackTypeId);
    })();

  let title = overrides.title ?? copy?.title ?? "Untitled Y2KASE Product";
  let description = overrides.description ?? copy?.description ?? "";
  const altText = overrides.altText ?? copy?.altText ?? title;
  const materials = overrides.materials ?? copy?.materials ?? null;
  if (!needsCopy) log(`manifest title: ${title}`);

  // ── MagSafe routing ───────────────────────────────────────────────────────
  // Two stages. The copy pass is a cheap recall filter that runs for free
  // alongside the title; only when it flags a candidate do we pay for the
  // strict temperature-0 verifier, which is the signal that can actually
  // confirm. Nothing model-authored is ever read back as corroboration — see
  // the note in ./magsafe on the circular-signal bug this replaced.
  //
  // AirPods (and Watch, Kindle, …) cannot offer MagSafe. Skip the pipeline
  // entirely so a human tag, a folder named "MagSafe", or a confused copy
  // pass cannot stamp a magnet ring onto a shell that does not have one.
  const magSafeEligible = productTypeOffersMagSafe(type.id);
  const humanMagsafe =
    magSafeEligible &&
    (hasTextualMagSafe(overrides.title, folder.folderPath) ||
      (overrides.tags ?? []).includes(MAGSAFE_TAG));
  const provisionalMagsafe = magSafeEligible && copy?.magsafe === true;

  let verifier: MagSafeVerdict | null = null;
  if (magSafeEligible && !humanMagsafe && provisionalMagsafe) {
    log(
      `MagSafe candidate (${copy?.magsafeEvidence}, ${copy?.magsafeConfidence}) → verifying`,
    );
    verifier = await verifyMagSafe(dataUrls);
    log(
      verifier
        ? `MagSafe verifier: ${verifier.magsafe ? `yes (${verifier.evidence}, ${verifier.confidence})` : "no"}`
        : "MagSafe verifier unavailable",
    );
  } else if (!magSafeEligible) {
    log("MagSafe skipped — product type cannot offer MagSafe");
  }

  const magDecision = decideMagSafe({
    human: humanMagsafe,
    verifier: verifier ?? undefined,
    provisional: provisionalMagsafe,
  });
  const confirmMagsafe = magDecision === "confirmed";
  const needsMagsafeReview = magDecision === "review";
  if (confirmMagsafe) {
    // Manifest-pinned copy is authoritative and never rewritten.
    if (!overrides.title && !/magsafe/i.test(title)) {
      title = `${title}${MAGSAFE_TITLE_SUFFIX}`;
    }
    if (!overrides.description && !/magsafe/i.test(description)) {
      description = description
        ? `${description}\n\n${MAGSAFE_LINE}`
        : MAGSAFE_LINE;
    }
    log("MagSafe confirmed → tagged + copy updated");
  } else if (needsMagsafeReview) {
    log("MagSafe uncertain → queued for review");
  }

  // ── Title contract ────────────────────────────────────────────────────────
  // The model writes the prose; the device coverage, the character prefix and
  // the MagSafe suffix are re-emitted from this product's own data. The copy
  // prompt asks every phone case for the same hard-coded model list, so left
  // alone the model both repeats a claim it cannot verify and embellishes it —
  // that is where "for iPhone 13-18 Pro Max" came from. A manifest title is a
  // human assertion and is never rewritten.
  if (!overrides.title) {
    const rebuilt = repairListingTitle(title, {
      ip: listingIp(brandClassification.brand, brandClassification.character),
      // At ingest the classification IS the folder reading, so it corroborates
      // itself by construction; the evidence is passed for the same reason it
      // is elsewhere — one code path, one rule.
      ipEvidence: [folder.folderPath, folder.categoryHint],
      productTypeId: type.id,
      models: compatibilityAxisFor(type.id)?.values ?? [],
      magsafe: confirmMagsafe,
    });
    if (rebuilt.changed) {
      log(`title rebuilt to contract: ${rebuilt.title}`);
      title = rebuilt.title;
    }
  }

  if (opts.skipIfDuplicate) {
    await assertNotDuplicate(opts, webp[0]?.buffer, {
      title,
      productType: type.id,
      brandName: brandClassification.brand,
      characterName: brandClassification.character,
    });
  }

  let styleMap: Record<string, string[]> = {};
  // iPhone and iPhone Duo offer every style, then drop the grip when the
  // photos do not show one. Each photo is then tagged with the configuration
  // it actually shows.
  let offeredStyles = priceAxisFor(type.id)?.values ?? [];
  if (usesIphoneStyleTable(type.id) && dataUrls.length > 0) {
    const grip = await verifyProductGrip(dataUrls);
    if (!grip) {
      log("grip verifier unavailable — leaving grip offered");
    } else if (!grip.grip) {
      offeredStyles = stylesForAddons({ hasGrip: false, hasCharm: true });
      log("grip verifier: no — Includes grip off");
    } else {
      log(`grip verifier: yes (${grip.evidence})`);
    }
  }
  if (mediaTagAxisFor(type.id)) {
    try {
      styleMap = await classifyImageStyles(
        webp.map((w, i) => ({
          filename: styleClassifyLabel(i),
          imageUrl: dataUrls[i]!,
        })),
        { productType: type.id, offeredStyles },
      );
      const tagged = Object.values(styleMap).filter((tags) => tags.length > 0)
        .length;
      log(`style tags → ${tagged}/${webp.length} photos`);
    } catch (e) {
      log(
        `style classification skipped: ${e instanceof Error ? e.message : e}`,
      );
    }
  }

  // 3. Upload images to R2 + compute each perceptual hash — in parallel
  //    (bounded), order preserved. Upload (network) and hash (CPU) for one
  //    image run concurrently, and many images run at once, so a 12-photo
  //    product uploads in a few waves instead of 12 serial round-trips.
  const uploaded = await mapWithConcurrency(
    webp,
    UPLOAD_CONCURRENCY,
    async (w, index) => {
      const key = `products/${keyBase}/${w.objectName}`;
      const [url, phash] = await Promise.all([
        uploadWebpToR2(r2, bucket, key, w.buffer),
        fingerprintFromBuffer(w.buffer),
      ]);
      log(`uploaded → ${url}`);
      return {
        url,
        filename: w.filename,
        styleTags: styleMap[styleClassifyLabel(index)] ?? [],
        phash,
      };
    },
  );

  // 4. Upload primary video if present, recording where it sits in the gallery
  //    so the combined media order matches the seller's folder numbering.
  let videoUrl: string | null = null;
  let videoPosition: number | null = null;
  const folderBasename = path.basename(folder.absPath);
  const primaryVideo = pickPrimaryVideo(folder.videoFiles, folderBasename);
  if (primaryVideo) {
    const ext = path.extname(primaryVideo).toLowerCase();
    const contentType = VIDEO_CONTENT_TYPES[ext] ?? "video/mp4";
    const body = fs.readFileSync(primaryVideo);
    const key = `products/${keyBase}/${catalogVideoObjectName(primaryVideo)}`;
    videoUrl = await uploadVideoToR2(r2, bucket, key, body, contentType);
    // Shoppers look for the clip in the same place on every listing: the
    // second thumbnail, right after the hero photo. Filename order is not
    // the gallery slot.
    videoPosition = webp.length > 0 ? 1 : 0;
    log(`uploaded video → ${videoUrl} (slot ${videoPosition})`);
  }

  // 4b. Duplicate check — compare this product's primary-image fingerprint
  //     against the existing catalogue BEFORE inserting (so it never matches
  //     itself). Non-destructive: we still create the draft, but flag it so a
  //     human can decide. Catches the same product re-uploaded with re-encoded
  //     or resized photos that a byte-hash would miss.
  const primaryPhash = uploaded[0]?.phash ?? null;
  const duplicateQuery = primaryPhash
    ? {
        phash: primaryPhash,
        title,
        productType: type.id,
        brandName: brandClassification.brand,
        characterName: brandClassification.character,
      }
    : null;
  const duplicateOf = duplicateQuery
    ? opts.detectDuplicate
      ? opts.detectDuplicate(duplicateQuery)
      : await findNearestDuplicate(duplicateQuery)
    : null;
  if (duplicateOf) {
    log(
      `⚠ possible duplicate of #${duplicateOf.id} "${duplicateOf.title}" ` +
        `(${duplicateOf.confidence}, cost ${duplicateOf.distance}) → review at /admin/products/duplicates`,
    );
    if (opts.skipIfDuplicate) throw new DuplicateProductError(duplicateOf);
  }

  // 5. Insert product + children into Neon (draft unless the manifest publishes).
  const slug = await uniqueSlug(overrides.sku ?? title);
  // Tags come from three places with different levels of trust:
  //  - AI tags are already sanitised by the copy contract (English, no reserved
  //    `magsafe`, no device-model dumps);
  //  - the source-folder name is supplier-authored and can be a Chinese
  //    inventory string, so it gets the same treatment before becoming a tag;
  //  - manifest tags are a human assertion and pass through untouched.
  // `magsafe` is appended only by a confirmed decision, never inherited.
  const collectionTag = sanitizeTag(folder.categoryHint.split(" / ")[0]);
  const tags = Array.from(
    new Set(
      [
        ...(copy?.tags ?? []),
        ...(overrides.tags ?? []),
        collectionTag,
        ...(confirmMagsafe ? [MAGSAFE_TAG] : []),
      ]
        .filter(Boolean)
        .filter(
          (tag) => magSafeEligible || tag !== MAGSAFE_TAG,
        ) as string[],
    ),
  );
  const price =
    overrides.price != null
      ? String(overrides.price)
      : String(type.getBasePrice(currency));
  const status = overrides.status ?? "draft";

  let pixelColors: Awaited<ReturnType<typeof extractColorsFromImage>> = [];
  const heroBuffer = webp[0]?.buffer;
  if (heroBuffer) {
    try {
      pixelColors = await extractColorsFromImage(heroBuffer);
    } catch (e) {
      log(`color extract skipped: ${e instanceof Error ? e.message : e}`);
    }
  }
  const colors = mergeColorClassifications(
    classifyProductColors({
      title,
      sourceFolder: folder.folderPath,
    }),
    copy?.colors ?? [],
    pixelColors,
  );
  if (colors.length > 0) log(`colors → ${colors.join(", ")}`);

  const motifs = mergeMotifClassifications(
    classifyProductMotifs({
      title,
      sourceFolder: folder.folderPath,
    }),
    copy?.motifs ?? [],
    {
      brandName: brandClassification.brand,
      characterName: brandClassification.character,
    },
  );
  if (motifs.length > 0) log(`motifs → ${motifs.join(", ")}`);

  const [product] = await db
    .insert(products)
    .values({
      slug,
      title,
      description,
      price,
      currency,
      materials,
      tags,
      colors,
      motifs,
      status,
      sourceShops: "local",
      productType: type.id,
      videoUrl,
      videoPosition,
      sourceFolder: folder.folderPath,
      needsMagsafeReview,
      brandName: brandClassification.brand,
      characterName: brandClassification.character,
      brandConfidence: brandClassification.confidence,
      brandEvidence: brandClassification.evidence,
      // Null when the listing.json title and description were pinned, so ingest
      // does not ask a vision model to name the product.
      aiModel: copy ? copyModelName() : null,
    })
    .returning({ id: products.id });

  const imageOfferedStyles = offeredStyles;
  if (uploaded.length > 0) await db.insert(productImages).values(
    uploaded.map((u, idx) => ({
      productId: product.id,
      url: u.url,
      position: idx,
      altText: idx === 0 ? altText : null,
      aiAnalyzed: true,
      styleTags: imageOfferedStyles.length
        ? normalizeImageStyleTags(u.styleTags, imageOfferedStyles)
        : [],
      sourceFilename: u.filename,
      phash: u.phash,
    })),
  );

  if (type.options.length > 0) {
    await db.insert(productOptions).values(
      type.options.map((opt, position) => ({
        productId: product.id,
        name: opt.name,
        position,
        values:
          opt.role === "price" && usesIphoneStyleTable(type.id)
            ? offeredStyles
            : opt.values,
      })),
    );
  }

  // 6. Auto-classify into collections from the product's text signals
  //    (tags + title + source folder). Membership rows are best-effort: a
  //    missing/un-seeded collection simply isn't linked. Run `npm run
  //    seed:collections` so the matched slugs exist.
  await assignCollections(product.id, {
    tags,
    title,
    sourceFolder: folder.folderPath,
    productType: type.id,
    explicitSlugs: overrides.collections,
    log,
  });
  await syncOriginalsMembership(
    product.id,
    brandClassification.brand,
    brandClassification.character,
  );

  return {
    productId: product.id,
    slug,
    title,
    imageCount: uploaded.length,
    hasVideo: Boolean(videoUrl),
    productType: type.id,
    autoDetectedType: autoType,
    duplicateOf: duplicateOf ?? undefined,
    primaryPhash,
  };
}
