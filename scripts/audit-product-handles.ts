/**
 * Find public URLs that name a different product than the page, and retire them.
 *
 *   npm run audit:handles
 *   npm run audit:handles:apply
 *
 * Product handles move only under the rules in `judgeProductHandle`. Collection,
 * blog, and device addresses are reported when their slug names a different
 * character than their title. Those are not rewritten here: a collection slug
 * is the registry id, and a blog slug is chosen once on purpose.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { db } from "../src/lib/db";
import { blogPosts, collections } from "../src/lib/db/schema";
import { classifyBrandContext } from "../src/lib/catalog/brands";
import { ensureBrandRegistry } from "../src/lib/catalog/brand-registry";
import { DEVICE_FAMILIES } from "../src/lib/catalog/devices";
import {
  judgeProductHandle,
  productHandleBase,
  type ProductHandleReason,
} from "../src/lib/catalog/product-handle";
import { scrubForeignIdentity } from "../src/lib/catalog/listing-title-service";
import { alignProductHandle } from "../src/lib/catalog/product-slug";

const apply = process.argv.includes("--apply");

type Row = {
  id: number;
  slug: string;
  title: string;
  reason: ProductHandleReason;
  next: string;
};

function identityClash(slug: string, title: string): boolean {
  const fromSlug = classifyBrandContext([slug.replace(/-/g, " ")]);
  const fromTitle = classifyBrandContext([title]);
  if (!fromSlug.brandId || !fromTitle.brandId) return false;
  if (fromSlug.brandId !== fromTitle.brandId) return true;
  return (
    fromSlug.characterId != null &&
    fromTitle.characterId != null &&
    fromSlug.characterId !== fromTitle.characterId
  );
}

async function main() {
  await ensureBrandRegistry();
  const rows = await db.query.products.findMany({
    columns: {
      id: true,
      slug: true,
      title: true,
      brandName: true,
      characterName: true,
      brandEvidence: true,
      status: true,
    },
    orderBy: (table, { asc }) => asc(table.id),
  });

  const moves: Row[] = [];
  for (const row of rows) {
    const decision = judgeProductHandle({
      slug: row.slug,
      title: row.title,
      brandName: row.brandName,
      characterName: row.characterName,
      brandEvidence: row.brandEvidence,
    });
    if (decision.action === "keep") continue;
    moves.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      reason: decision.reason,
      next: productHandleBase(row.title),
    });
  }

  console.log(`Products checked: ${rows.length}`);
  console.log(`Handles to move: ${moves.length}`);
  for (const row of moves) {
    console.log(`  #${row.id} [${row.reason}]`);
    console.log(`    ${row.slug}`);
    console.log(`    ${row.next}`);
    console.log(`    ${row.title}`);
  }

  const collectionRows = await db
    .select({
      slug: collections.slug,
      name: collections.name,
      kind: collections.kind,
    })
    .from(collections);
  const collectionClashes = collectionRows.filter((row) =>
    identityClash(row.slug, row.name),
  );
  console.log(`\nCollections checked: ${collectionRows.length}`);
  console.log(`Collection slug/name clashes: ${collectionClashes.length}`);
  for (const row of collectionClashes) {
    console.log(`  ${row.kind} /${row.slug}  “${row.name}”`);
  }

  const posts = await db
    .select({ slug: blogPosts.slug, title: blogPosts.title, status: blogPosts.status })
    .from(blogPosts);
  const postClashes = posts.filter((row) => identityClash(row.slug, row.title));
  console.log(`\nBlog posts checked: ${posts.length}`);
  console.log(`Blog slug/title clashes: ${postClashes.length}`);
  for (const row of postClashes) {
    console.log(`  [${row.status}] /blog/${row.slug}  “${row.title}”`);
  }

  const devices = DEVICE_FAMILIES.flatMap((family) => family.devices);
  const deviceClashes = devices.filter((device) =>
    identityClash(device.id, device.label),
  );
  console.log(`\nDevice pages checked: ${devices.length}`);
  console.log(`Device slug/label clashes: ${deviceClashes.length}`);
  for (const device of deviceClashes) {
    console.log(`  ${device.id}  “${device.label}”`);
  }

  if (!apply) {
    console.log("\nPreview only. Re-run with --apply to retire these handles.");
    return;
  }

  let renamed = 0;
  for (const row of moves) {
    const result = await alignProductHandle(row.id);
    if (!result.renamed) {
      console.log(`  #${row.id} unchanged (${row.slug})`);
      continue;
    }
    renamed += 1;
    console.log(`  #${row.id} /products/${result.from} → /products/${result.to}`);
  }
  console.log(`\nRetired ${renamed} handle${renamed === 1 ? "" : "s"}.`);

  let scrubbed = 0;
  for (const row of rows) {
    if (await scrubForeignIdentity(row.id)) {
      scrubbed += 1;
      console.log(`  scrubbed copy #${row.id}`);
    }
  }
  console.log(`Cleared a foreign character from ${scrubbed} listing${scrubbed === 1 ? "" : "s"}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
