/**
 * Stripe Checkout collects a required phone number (`phone_number_collection`).
 * It comes back on the completed session as `customer_details.phone`, usually
 * E.164 when the buyer typed it themselves.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { getStripe, isStripeConfigured } from "@/lib/stripe";

export function phoneFromCheckoutSession(session: {
  customer_details?: { phone?: string | null } | null;
}): string | null {
  const phone = session.customer_details?.phone?.trim();
  return phone || null;
}

type PhoneRow = {
  id: number;
  phone: string | null;
  stripeSessionId: string | null;
};

function stripeErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const code = "code" in err ? err.code : undefined;
  return typeof code === "string" ? code : undefined;
}

/**
 * Read Checkout Sessions that were paid before we stored the phone, and write
 * the number onto the order. An empty string means Stripe had no number, so
 * later page loads skip that session.
 *
 * Returns the phone now stored for each row this call resolved. Failed
 * lookups are omitted so the next admin view can try again.
 */
export async function backfillCheckoutPhones(
  rows: PhoneRow[],
  opts?: { limit?: number },
): Promise<Map<number, string>> {
  const resolved = new Map<number, string>();
  if (!isStripeConfigured()) return resolved;

  const missing = rows
    .filter((row) => row.phone == null && row.stripeSessionId)
    .slice(0, opts?.limit ?? rows.length);

  const chunkSize = 5;
  for (let i = 0; i < missing.length; i += chunkSize) {
    const chunk = missing.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (row) => {
        const sessionId = row.stripeSessionId;
        if (!sessionId) return;
        try {
          const session = await getStripe().checkout.sessions.retrieve(sessionId);
          const phone = phoneFromCheckoutSession(session);
          if (!phone && session.status === "open") {
            // The buyer can still type a number. Leave it null and look again.
            return;
          }
          const stored = phone ?? "";
          await db
            .update(orders)
            .set({ phone: stored, updatedAt: new Date() })
            .where(and(eq(orders.id, row.id), isNull(orders.phone)));
          resolved.set(row.id, stored);
        } catch (err) {
          // A deleted session will never grow a phone. Remember that and stop
          // asking. Network and rate-limit errors stay null so we retry.
          if (stripeErrorCode(err) !== "resource_missing") {
            console.error(`[orders] phone lookup failed for order ${row.id}`);
            return;
          }
          await db
            .update(orders)
            .set({ phone: "", updatedAt: new Date() })
            .where(and(eq(orders.id, row.id), isNull(orders.phone)));
          resolved.set(row.id, "");
        }
      }),
    );
  }

  return resolved;
}

export function applyRememberedPhones<T extends { id: number; phone: string | null }>(
  rows: T[],
  remembered: Map<number, string>,
): T[] {
  if (remembered.size === 0) return rows;
  return rows.map((row) => {
    const phone = remembered.get(row.id);
    return phone === undefined ? row : { ...row, phone };
  });
}
