/**
 * Blog covers use a catalog product photo.
 * New images are made with the Cursor image model, not an external image API.
 */

export function isCoverGenConfigured(): boolean {
  return false;
}

export function isCoverGenEnabled(): boolean {
  return false;
}

export async function generateBlogCover(_opts: {
  title: string;
  theme?: string | null;
  referenceImages?: string[];
}): Promise<string | null> {
  return null;
}
