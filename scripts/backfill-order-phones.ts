/**
 * Copy buyer phone numbers off existing Stripe Checkout Sessions onto orders.
 * Safe to re-run: only rows whose phone is still null are read.
 *
 *   npx tsx scripts/backfill-order-phones.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { isNotNull } from "drizzle-orm";
import { db } from "../src/lib/db";
import { orders } from "../src/lib/db/schema";
import { backfillCheckoutPhones } from "../src/lib/orders/checkout-phone";

async function main() {
  const rows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      phone: orders.phone,
      stripeSessionId: orders.stripeSessionId,
      status: orders.status,
      adminHidden: orders.adminHidden,
    })
    .from(orders)
    .where(isNotNull(orders.stripeSessionId));

  const missing = rows.filter((row) => row.phone == null);
  const remembered = await backfillCheckoutPhones(missing);

  const paidStatuses = new Set(["paid", "shipped", "delivered", "refunded"]);
  let withPhone = 0;
  const paidMissing: string[] = [];
  for (const row of rows) {
    if (row.adminHidden) continue;
    const phone = remembered.get(row.id) ?? row.phone ?? "";
    if (phone) withPhone += 1;
    if (paidStatuses.has(row.status) && !phone) paidMissing.push(row.orderNumber);
  }

  console.log(
    JSON.stringify(
      { sessions: rows.length, lookedUp: missing.length, withPhone, paidMissing },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
