/**
 * Thumbnail cleanup proposals.
 *
 * Generative cleanup uses the Cursor image model. This module does not call
 * an external image API and does not read an image-model API key.
 */
import { CURSOR_IMAGE_ONLY_ERROR } from "@/lib/cursor-image";
import { DUO_THUMBNAIL_BRIEF } from "@/lib/catalog/duo-thumbnail";
import { PHONE_CASE_THUMBNAIL_BRIEF } from "@/lib/catalog/phone-thumbnail";

export type CleanupMode = "hand" | "artifact";
/**
 * What a reconstruction is of.
 * A Duo case is its own subject: short and nearly square, camera at the top.
 * It must not be rebuilt with the tall phone-case instruction.
 * The brief lives in `duo-thumbnail.ts`, and Duo proposals are framed from
 * the front photo there instead of being redrawn.
 */
export type CleanupSubject = "phone_case" | "duo_case" | "sticker";

export function cleanupSubjectForProductType(
  productType: string | null | undefined,
): CleanupSubject {
  if (productType === "sticker") return "sticker";
  if (productType === "iphone_duo_case") return "duo_case";
  return "phone_case";
}

const STICKER_THUMBNAIL_BRIEF = `This is the sticker in the photos. Show that same sticker, straight-on, on pure white. Keep the artwork exact. Remove hands and background.`;

/**
 * The instruction the Cursor image model follows for a thumbnail.
 * A phone case with an obvious magnetic ring grip is shown with that ring
 * folded flat, not opened outward as a stand.
 */
export function thumbnailBriefFor(subject: CleanupSubject): string {
  if (subject === "duo_case") return DUO_THUMBNAIL_BRIEF;
  if (subject === "sticker") return STICKER_THUMBNAIL_BRIEF;
  return PHONE_CASE_THUMBNAIL_BRIEF;
}

/** Raised when not one of a product's photos could be read. */
export class NoUsableReferencesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoUsableReferencesError";
  }
}

export async function removeBackgroundKie(_imageUrl: string): Promise<Buffer> {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}

export async function removeHandsOnWhite(
  _imageUrls: string[],
  _mode: CleanupMode = "hand",
  subject: CleanupSubject = "phone_case",
): Promise<Buffer> {
  // Reconstruction follows thumbnailBriefFor(subject), including the closed
  // magnetic-ring pose. This process does not call an external image model.
  if (!thumbnailBriefFor(subject)) {
    throw new Error("Missing thumbnail brief.");
  }
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}
