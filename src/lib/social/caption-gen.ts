/**
 * Social Studio captions.
 *
 * Caption text is not requested from an external model.
 */

import { CURSOR_IMAGE_ONLY_ERROR } from "@/lib/cursor-image";
import type { SocialPlatform } from "@/lib/social/presets";
import type { FashionPillar } from "@/lib/social/instagram-fashion";

export type GeneratedCaption = {
  caption: string;
  hashtags: string[];
};

export function isCaptionGenConfigured(): boolean {
  return false;
}

export async function generateCaption(_opts: {
  productTitle: string;
  productType: string;
  description?: string | null;
  tags?: string[];
  platform: SocialPlatform;
  preset: string;
  extra?: string;
  pillar?: FashionPillar;
  characterName?: string | null;
  brandName?: string | null;
}): Promise<GeneratedCaption> {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}

export type CaptionVariation = {
  title: string;
  caption: string;
  hashtags: string[];
};

export async function generateCaptionVariations(_opts: {
  productTitle: string;
  productType: string;
  description?: string | null;
  tags?: string[];
  count: number;
  extra?: string;
}): Promise<CaptionVariation[]> {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}
