/**
 * Pin product type and character on the newly classified listings, and write
 * the ingest manifest for only those products.
 *
 *   npm run import:characters
 *   npm run build:catalog -- --manifest data/character-import.json --skip-duplicates
 *
 * Originals are skipped. iPhone cases and Duo cases keep their own product type.
 */
import fs from "node:fs";
import path from "node:path";
import { discoverProductFolders } from "../src/lib/catalog/discover";
import {
  characterDestination,
  deviceFromListingPath,
  isNamedCharacter,
  listingForCharacter,
} from "../src/lib/catalog/character-import";

const LISTINGS_ROOT =
  process.env.LISTINGS_ROOT ??
  "C:\\Users\\w088s\\OneDrive\\Documents\\E-Commerce\\Etsy\\Listings";
const BATCH_DIR =
  process.env.CHARACTER_BATCH_DIR ??
  "C:\\Users\\w088s\\OneDrive\\Documents\\E-Commerce\\Etsy\\Programs\\XiaoHongShu Scraper\\_char_batches";

type Row = {
  sourceFolder: string;
  franchise: string;
  character: string;
};

function readRows(): Row[] {
  const rows: Row[] = [];
  for (const name of fs.readdirSync(BATCH_DIR)) {
    if (!/^new_result_\d+\.tsv$/i.test(name)) continue;
    const text = fs.readFileSync(path.join(BATCH_DIR, name), "utf8");
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim() || line.startsWith("product_folder\t")) continue;
      const [sourceFolder, franchise, character] = line.split("\t");
      if (!sourceFolder || !franchise || !character) continue;
      rows.push({ sourceFolder, franchise, character });
    }
  }
  return rows;
}

function main() {
  const listings = path.resolve(LISTINGS_ROOT);
  const rows = readRows().filter((row) =>
    isNamedCharacter(row.franchise, row.character),
  );
  const folders = [];
  let written = 0;
  const missing: string[] = [];

  for (const row of rows) {
    const name = path.basename(row.sourceFolder);
    const device =
      deviceFromListingPath(row.sourceFolder.replace(/\\/g, "/")) ??
      (row.sourceFolder.includes("Apple Duo Cases")
        ? "Apple Duo Cases"
        : "iphone Cases");
    const relative = characterDestination(
      device,
      row.franchise,
      row.character,
      name,
    );
    const abs = path.join(listings, ...relative);
    if (!fs.existsSync(abs)) {
      missing.push(relative.join("/"));
      continue;
    }
    const manifest = listingForCharacter({ ...row, device });
    fs.writeFileSync(
      path.join(abs, "listing.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
    written++;
    const found = discoverProductFolders(abs);
    const product = found[0];
    if (!product) {
      missing.push(`${relative.join("/")} (no gallery)`);
      continue;
    }
    folders.push({
      ...product,
      folderPath: relative.join("/"),
      categoryHint: relative.slice(0, -1).join(" / "),
    });
  }

  const out = path.resolve("data/character-import.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(folders, null, 2)}\n`, "utf8");
  console.log(
    `Pinned ${written} character product(s). Manifest: ${folders.length}. Missing: ${missing.length}.`,
  );
  for (const item of missing) console.log(`  missing ${item}`);
}

main();
