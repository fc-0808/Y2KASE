/**
 * Idempotent DDL for retired product handles.
 * Mirrors `productSlugRedirects` in the Drizzle schema. Safe to re-run.
 *
 *   npm run db:product-slugs
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { neon } from "@neondatabase/serverless";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const sql = neon(url);

  await sql`
    CREATE TABLE IF NOT EXISTS product_slug_redirects (
      slug text PRIMARY KEY,
      product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS product_slug_redirects_product_idx
    ON product_slug_redirects (product_id)
  `;

  console.log("✓ product_slug_redirects ready.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
