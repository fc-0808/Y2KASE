/**
 * Social Studio image generation.
 *
 * Images are generated with the Cursor image model. This module does not call
 * an external image API and does not read an image-model API key.
 */

import { CURSOR_IMAGE_ONLY_ERROR } from "@/lib/cursor-image";

export type ImageSize = "1024x1024" | "1024x1536" | "1536x1024";
export type ImageQuality = "low" | "medium" | "high";

export type GeneratedImage = {
  imageUrl: string;
  costCents: number;
  model: string;
};

export function estimateCostCents(
  _size: ImageSize,
  _quality: ImageQuality,
): number {
  return 0;
}

/** External image generation is not configured. Use the Cursor image model. */
export function isImageGenConfigured(): boolean {
  return false;
}

export async function generateMarketingImage(
  _prompt: string,
  _opts: {
    size?: ImageSize;
    quality?: ImageQuality;
    keyPrefix?: string;
    referenceImageUrls?: string[];
    requireReferences?: boolean;
  } = {},
): Promise<GeneratedImage> {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}
