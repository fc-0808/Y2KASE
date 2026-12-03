/**
 * Turn a character classification into a Y2KASE listing manifest.
 *
 * The device folder decides the product type. The character folder decides the
 * brand. Plain prints (Originals) are not imported.
 */
import type { ListingManifest } from "./manifest";

export const DEVICE_PRODUCT_TYPES: Record<string, string> = {
  "iphone Cases": "iphone_case",
  "Apple Duo Cases": "iphone_duo_case",
  "Airpod Cases": "airpod_case",
  "iPad Cases": "ipad_case",
  "Apple Watches Bands": "watch_band",
};

/** Franchises whose products sit directly in the franchise folder. */
const FLAT_FRANCHISES = new Set([
  "Miffy",
  "Peanuts",
  "Chiikawa",
  "Tamagotchi",
  "Originals",
]);

export type ClassifiedRow = {
  sourceFolder: string;
  franchise: string;
  character: string;
};

export function isNamedCharacter(franchise: string, character: string): boolean {
  return franchise !== "Originals" && character !== "Originals";
}

export function deviceFromListingPath(folderPath: string): string | null {
  const normalized = folderPath.replace(/\\/g, "/");
  for (const device of Object.keys(DEVICE_PRODUCT_TYPES)) {
    if (normalized.includes(`/${device}/`) || normalized.startsWith(`${device}/`)) {
      return device;
    }
  }
  return null;
}

/** Relative destination under the listings root, using the device as the parent. */
export function characterDestination(
  device: string,
  franchise: string,
  character: string,
  productName: string,
): string[] {
  if (FLAT_FRANCHISES.has(franchise) || character === franchise) {
    return [device, franchise, productName];
  }
  return [device, franchise, character, productName];
}

/**
 * Tags the brand registry can read. Peanuts products are Snoopy unless a more
 * specific character was named.
 */
export function characterTags(franchise: string, character: string): string[] {
  const identity = character === "Peanuts" ? "Snoopy" : character;
  const tags = [identity];
  if (franchise !== identity) tags.push(franchise);
  return tags;
}

function deviceNoun(productType: string): string {
  if (productType === "iphone_duo_case") return "iPhone Duo Case";
  if (productType === "airpod_case") return "AirPods Case";
  if (productType === "ipad_case") return "iPad Case";
  if (productType === "watch_band") return "Apple Watch Band";
  return "iPhone Case";
}

export function listingForCharacter(row: ClassifiedRow & { device: string }): ListingManifest {
  const productType = DEVICE_PRODUCT_TYPES[row.device];
  if (!productType) {
    throw new Error(`No Y2KASE product type for device "${row.device}"`);
  }
  const tags = characterTags(row.franchise, row.character);
  const name = tags[0] ?? row.character;
  const noun = deviceNoun(productType);
  return {
    productType,
    status: "draft",
    tags,
    title: `${name} ${noun}`,
    description: `${name} print on ${noun.startsWith("i") ? "an" : "a"} ${noun}.`,
  };
}
