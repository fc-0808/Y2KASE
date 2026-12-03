/**
 * Generate white-canvas thumbnail proposals for sticker listings, then print
 * the preview URLs for visual review before approve.
 *
 *   tsx scripts/generate-sticker-thumbnails.ts
 *   tsx scripts/generate-sticker-thumbnails.ts --approve
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { eq } from "drizzle-orm";
import { db } from "../src/lib/db";
import { products, thumbnailProposals } from "../src/lib/db/schema";
import { generateProposalForProduct } from "../src/lib/admin/thumbnails-generate";
import { approveProposal } from "../src/lib/admin/thumbnails";
import { mapWithConcurrency } from "../src/lib/catalog/concurrency";
import { revalidateStorefrontCatalog } from "../src/lib/cache";

const APPROVE_ONLY = process.argv.includes("--approve-only");
const APPROVE = process.argv.includes("--approve") || APPROVE_ONLY;
const GENERATE = !APPROVE_ONLY;

async function main() {
  const rows = await db.query.products.findMany({
    where: eq(products.productType, "sticker"),
    columns: { id: true, slug: true, title: true },
    orderBy: (p, { asc }) => asc(p.id),
  });
  if (rows.length === 0) {
    throw new Error("No sticker products found.");
  }

  if (GENERATE) {
    const outcomes = await mapWithConcurrency(rows, 3, async (row) => {
      const res = await generateProposalForProduct(row.id);
      console.log(
        `${res.ok ? "✓" : "✗"} #${row.id} ${row.slug} — ${res.message}`,
      );
      return { ...row, ...res };
    });
    const failed = outcomes.filter((o) => !o.ok);
    if (failed.length) {
      console.error(`Generation failed for ${failed.length} product(s).`);
    }
  }

  const proposals = await db
    .select({
      productId: thumbnailProposals.productId,
      status: thumbnailProposals.status,
      proposalUrl: thumbnailProposals.proposalUrl,
      slug: products.slug,
    })
    .from(thumbnailProposals)
    .innerJoin(products, eq(products.id, thumbnailProposals.productId))
    .where(eq(products.productType, "sticker"));

  for (const row of proposals) {
    console.log(`${row.slug}\t${row.status}\t${row.proposalUrl ?? ""}`);
  }

  if (!APPROVE) return;

  let approved = 0;
  for (const row of proposals) {
    if (row.status !== "proposed" || !row.proposalUrl) continue;
    const res = await approveProposal(row.productId);
    console.log(
      `${res.ok ? "✓" : "✗"} approve #${row.productId} ${row.slug} — ${res.message}`,
    );
    if (res.ok) approved += 1;
  }
  if (approved > 0) revalidateStorefrontCatalog();
  console.log(`Approved ${approved} sticker thumbnail(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
