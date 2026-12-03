/**
 * One-time coupon redemption.
 *
 * A code with `maxRedemptions` is spent by a paid, shipped, delivered, or
 * refunded order. An abandoned checkout leaves a pending order, which must
 * not spend the code, so a new checkout cancels those unpaid holds first.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { orders } from "@/lib/db/schema";
import { resolveLocalCoupon } from "@/lib/promotions";

const USED_STATUSES = ["paid", "shipped", "delivered", "refunded"] as const;

export const COUPON_ALREADY_USED = "This code has already been used.";

/** Why a limited code cannot be redeemed, or null when it still can. */
export async function singleUseCouponBlock(
  code: string | null | undefined,
): Promise<string | null> {
  const coupon = resolveLocalCoupon(code);
  if (!coupon?.maxRedemptions) return null;

  const used = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.discountCode, coupon.code),
        inArray(orders.status, [...USED_STATUSES]),
      ),
    )
    .limit(coupon.maxRedemptions);

  if (used.length >= coupon.maxRedemptions) return COUPON_ALREADY_USED;
  return null;
}

/**
 * Cancel unpaid orders that are holding this code so a closed payment page
 * does not use up the one redemption. Call only after `singleUseCouponBlock`
 * allows the code, and before inserting the new order.
 */
export async function releaseUnpaidSingleUseHolds(code: string): Promise<void> {
  const coupon = resolveLocalCoupon(code);
  if (!coupon?.maxRedemptions) return;

  await db
    .update(orders)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(eq(orders.discountCode, coupon.code), eq(orders.status, "pending")),
    );
}
