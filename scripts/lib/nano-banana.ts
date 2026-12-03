/**
 * Brand-asset image generation.
 *
 * Images are generated with the Cursor image model. This helper does not call
 * an external image API and does not read an API key.
 */

import { CURSOR_IMAGE_ONLY_ERROR } from "../../src/lib/cursor-image";

export type NanoBananaRequest = {
  prompt: string;
  aspectRatio: string;
  resolution?: "1K" | "2K" | "4K";
  imageUrls?: string[];
};

export function requireKieApiKey(): string {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}

export async function generateImage(
  _apiKey: string,
  _req: NanoBananaRequest,
): Promise<Buffer> {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}
