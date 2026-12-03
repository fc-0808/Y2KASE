/**
 * Promotions engine — ISOMORPHIC (safe to import on both the client and server).
 *
 * This is the SINGLE SOURCE OF TRUTH for every storefront discount. The exact
 * same pure math runs in two places, which is what guarantees correctness:
 *
 *   • Client (cart page/drawer) — for an instant, reactive discount preview.
 *   • Server (/api/checkout)    — to build the Stripe line items that are
 *                                 actually charged.
 *
 * Because both sides call `computePromotions`, the price the buyer sees is
 * byte-for-byte the price Stripe charges and the amount persisted on the order.
 * There are NO Stripe promotion codes involved: we compute the discount locally
 * and hand Stripe the finished "math" as adjusted line items.
 *
 * Two MUTUALLY EXCLUSIVE promotions (never stacked):
 *
 *   1. Automatic "Buy 2, Get 2 Free" bundle — activates at 4+ units and makes
 *      the cheapest units free. It tiers: every complete group of 4 units frees
 *      the 2 cheapest of the whole cart (4→2 free, 8→4 free, …).
 *   2. Coupon codes (BESTIE15, and older codes still in circulation) — a
 *      straight percentage off, only usable when the bundle is NOT active.
 *
 * The bundle ALWAYS wins: if it is active, any entered coupon is ignored so the
 * store never gives away both at once.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Coupon catalogue (local — no Stripe lookup)
// ─────────────────────────────────────────────────────────────────────────────

export type LocalCoupon = {
  /** Canonical, upper-cased customer-facing code. */
  code: string;
  /**
   * Percentage off (0–100). Whole-order codes reduce every unit. A one-unit
   * code reduces exactly one unit by this percent.
   */
  percentOff: number;
  /** Short human label shown in the cart summary, e.g. "10% off". */
  label: string;
  /** Optional minimum subtotal (in cents) required to use the code. */
  minSubtotalCents?: number;
  /**
   * Whether this code may be advertised to the full subscriber list.
   * Checkout redemption remains available independently for previously issued
   * individual/retired codes.
   */
  campaignUse: "broadcast" | "individual" | "retired";
  /**
   * "one-unit" takes the percent off a single unit of any product. Omit for a
   * percent off every unit in the bag.
   */
  scope?: "one-unit";
  /**
   * How many paid orders may redeem this code. Omit for unlimited. Checkout
   * counts paid, shipped, delivered, and refunded orders.
   */
  maxRedemptions?: number;
};

/**
 * The redeemable coupon codes. Keyed by their upper-cased code for O(1) lookup.
 * Add or retire codes here — the cart preview and checkout both read this map.
 */
export const LOCAL_COUPONS: Record<string, LocalCoupon> = {
  /**
   * Still redeemable. This was the public welcome code. Anyone who already
   * saved or was emailed it keeps 10% off. It stays broadcast-approved so a
   * full-list campaign can still offer 10% without exposing the signup code.
   */
  BESTIE10: {
    code: "BESTIE10",
    percentOff: 10,
    label: "10% off",
    campaignUse: "broadcast",
  },

  /**
   * Welcome signup code. Issued after an email opt-in (pop-up, footer,
   * welcome-gift page). Not a full-list broadcast code — campaign studio must
   * not paste it into an announcement for people who never opted in. Checkout
   * still redeems it for anyone who has the string.
   *
   * Also the common tier of the retired scratch card, so older draws pay out
   * the same code. BESTIE20 and BESTIE25 below stay scratch-only.
   */
  BESTIE15: {
    code: "BESTIE15",
    percentOff: 15,
    label: "15% off",
    campaignUse: "individual",
  },
  /** Retired scratch-card prizes. Still redeemable; never advertise. */
  BESTIE20: {
    code: "BESTIE20",
    percentOff: 20,
    label: "20% off",
    campaignUse: "individual",
  },
  BESTIE25: {
    code: "BESTIE25",
    percentOff: 25,
    label: "25% off",
    campaignUse: "individual",
  },

  /**
   * RETIRED — do not advertise, do not issue.
   *
   * This was an earlier welcome-signup code, retired when the offer moved on.
   * It stays redeemable because subscribers were already emailed a 15% promise,
   * and silently invalidating a coupon you have already sent turns into
   * support tickets and chargebacks. Nothing in the storefront offers it any
   * more, so it retires naturally as those subscribers redeem or lapse.
   */
  WELCOME15: {
    code: "WELCOME15",
    percentOff: 15,
    label: "15% off",
    campaignUse: "retired",
  },

  /**
   * One-time apology code for Dionne, order YK-658997. Half off one unit of
   * any product. Never advertise it.
   */
  DIONNE50: {
    code: "DIONNE50",
    percentOff: 50,
    label: "50% off one item",
    campaignUse: "individual",
    scope: "one-unit",
    maxRedemptions: 1,
  },
};

/**
 * The offer new email subscribers receive.
 *
 * SINGLE SOURCE OF TRUTH for the welcome discount: the pop-up, the
 * /welcome-gift landing page, the welcome email and the help widget all
 * derive their code AND their percentage from here. That's deliberate — the
 * previous copy hardcoded "15%" in six files, so changing the offer meant
 * finding all six or shipping a number that disagreed with checkout.
 */
export const WELCOME_COUPON: LocalCoupon = LOCAL_COUPONS.BESTIE15;

/** Resolve a raw, user-typed code to a known coupon (case/space-insensitive). */
export function resolveLocalCoupon(
  raw: string | null | undefined,
): LocalCoupon | null {
  if (!raw) return null;
  return LOCAL_COUPONS[raw.trim().toUpperCase()] ?? null;
}

/** Only codes explicitly approved for a full-list marketing campaign. */
export function resolveBroadcastCoupon(
  raw: string | null | undefined,
): LocalCoupon | null {
  const coupon = resolveLocalCoupon(raw);
  return coupon?.campaignUse === "broadcast" ? coupon : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Bundle config
// ─────────────────────────────────────────────────────────────────────────────

export const BUNDLE = {
  id: "buy2get2",
  label: "Buy 2, Get 2 Free",
  /** Units that make one bundle group (buy 2 + get 2). */
  groupSize: 4,
  /** Free units awarded per completed group. */
  freePerGroup: 2,
  eligibleProductCopy: "cases, grips, or charms",
  landingPath: "/products",
  automatic: true,
  repeatEveryGroup: true,
  stackableWithCoupons: false,
} as const;

/** Shopper-facing ticker: derived so the bar cannot drift from checkout. */
export function bundleStorefrontOffer(): string {
  return `Buy ${BUNDLE.groupSize} Cases—Pay For ${BUNDLE.groupSize - BUNDLE.freePerGroup}`;
}

/** Units the bundle makes free for a given total unit count (tiered). */
export function bundleFreeUnits(totalUnits: number): number {
  if (totalUnits < BUNDLE.groupSize) return 0;
  return Math.floor(totalUnits / BUNDLE.groupSize) * BUNDLE.freePerGroup;
}

// ─────────────────────────────────────────────────────────────────────────────
// Core computation
// ─────────────────────────────────────────────────────────────────────────────

/** A cart line reduced to just what pricing needs. */
export type PromoLine = {
  /** Per-unit price in minor units (cents). */
  unitCents: number;
  quantity: number;
};

/** How a single line should be charged after promotions are applied. */
export type LinePlan = {
  /** Units billed at `unitCents`, including any `discountedQty` slice. */
  paidQty: number;
  /** Units given away free (billed at 0) by the bundle. */
  freeQty: number;
  /**
   * Per-unit charge for the paid units that are not in the discounted slice.
   * Whole-order coupons put the reduced price here and leave `discountedQty` at 0.
   */
  unitCents: number;
  /**
   * Paid units charged at `discountedUnitCents` instead of `unitCents`.
   * Counted inside `paidQty`. Used by one-unit coupons so a quantity of 2
   * does not take the percent off both pieces.
   */
  discountedQty?: number;
  discountedUnitCents?: number;
};

export type PromoResult = {
  /** Gross subtotal before any discount (cents). */
  subtotalCents: number;
  /** Total value removed by the applied promotion (cents). */
  discountCents: number;
  /** Subtotal the customer actually pays, pre-shipping (cents). */
  totalAfterDiscountCents: number;
  /** True when the automatic bundle is in effect (coupons are then locked out). */
  bundleActive: boolean;
  /** Units the bundle made free (0 when inactive). */
  freeUnits: number;
  /** The code that was applied, or null (also null while the bundle is active). */
  appliedCode: string | null;
  /** Human label of whatever discount was applied, e.g. "Buy 2, Get 2 Free". */
  appliedLabel: string | null;
  /** Per-line charge plan, ALIGNED 1:1 to the input `lines` order. */
  plans: LinePlan[];
  /** Why an entered coupon could not be applied (e.g. bundle active), else null. */
  couponRejectedReason: string | null;
};

/** Message shown when a coupon is entered while the bundle is active. */
export const STACKING_BLOCKED_MESSAGE =
  "Bundle active! Coupon codes cannot be stacked.";

/**
 * Compute the effective promotion for a set of cart lines.
 *
 * @param lines      Cart lines (order is preserved in the returned `plans`).
 * @param couponCode Optional coupon the buyer entered. Ignored if the bundle is
 *                   active (mutual exclusivity).
 */
export function computePromotions(
  lines: PromoLine[],
  couponCode?: string | null,
): PromoResult {
  // Normalise defensively — never trust raw quantities/prices.
  const norm = lines.map((l) => ({
    unitCents: Math.max(0, Math.round(l.unitCents || 0)),
    quantity: Math.max(0, Math.floor(l.quantity || 0)),
  }));

  const subtotalCents = norm.reduce((s, l) => s + l.unitCents * l.quantity, 0);
  const totalUnits = norm.reduce((s, l) => s + l.quantity, 0);
  const freeUnits = bundleFreeUnits(totalUnits);

  // ── 1) Automatic bundle (takes priority over any coupon) ─────────────────
  if (freeUnits > 0) {
    // Expand every unit tagged with its originating line, then free the
    // cheapest `freeUnits` of them across the whole cart.
    const units: { line: number; unitCents: number }[] = [];
    norm.forEach((l, i) => {
      for (let q = 0; q < l.quantity; q++) {
        units.push({ line: i, unitCents: l.unitCents });
      }
    });
    units.sort((a, b) => a.unitCents - b.unitCents);

    const freePerLine = new Array<number>(norm.length).fill(0);
    let discountCents = 0;
    for (let k = 0; k < freeUnits && k < units.length; k++) {
      freePerLine[units[k].line] += 1;
      discountCents += units[k].unitCents;
    }

    const plans: LinePlan[] = norm.map((l, i) => ({
      paidQty: l.quantity - freePerLine[i],
      freeQty: freePerLine[i],
      unitCents: l.unitCents,
    }));

    return {
      subtotalCents,
      discountCents,
      totalAfterDiscountCents: subtotalCents - discountCents,
      bundleActive: true,
      freeUnits,
      appliedCode: null,
      appliedLabel: BUNDLE.label,
      plans,
      couponRejectedReason: couponCode ? STACKING_BLOCKED_MESSAGE : null,
    };
  }

  // ── 2) Coupon code (only when the bundle is not active) ───────────────────
  const coupon = resolveLocalCoupon(couponCode);
  if (coupon) {
    if (coupon.minSubtotalCents && subtotalCents < coupon.minSubtotalCents) {
      return passthrough(
        norm,
        subtotalCents,
        `Spend $${(coupon.minSubtotalCents / 100).toFixed(2)} to use ${coupon.code}.`,
      );
    }

    if (coupon.scope === "one-unit") {
      return applyOneUnitCoupon(norm, subtotalCents, coupon);
    }

    // Discount per unit (rounded per-line, exactly how Stripe rounds a
    // percent-off coupon) so the preview and the charge always agree.
    const plans: LinePlan[] = norm.map((l) => ({
      paidQty: l.quantity,
      freeQty: 0,
      unitCents: Math.round((l.unitCents * (100 - coupon.percentOff)) / 100),
    }));
    const totalAfterDiscountCents = plans.reduce(
      (s, p) => s + p.unitCents * p.paidQty,
      0,
    );

    return {
      subtotalCents,
      discountCents: subtotalCents - totalAfterDiscountCents,
      totalAfterDiscountCents,
      bundleActive: false,
      freeUnits: 0,
      appliedCode: coupon.code,
      appliedLabel: coupon.label,
      plans,
      couponRejectedReason: null,
    };
  }

  // ── 3) Nothing applied ────────────────────────────────────────────────────
  return passthrough(norm, subtotalCents, null);
}

/**
 * Half off (or whatever percent) exactly one unit. The most expensive unit
 * wins, so a bag of several pieces still discounts a single product. An
 * earlier line wins a tie.
 */
function applyOneUnitCoupon(
  norm: PromoLine[],
  subtotalCents: number,
  coupon: LocalCoupon,
): PromoResult {
  let chosen = -1;
  for (let i = 0; i < norm.length; i++) {
    const line = norm[i];
    if (line.quantity <= 0 || line.unitCents <= 0) continue;
    if (chosen < 0 || line.unitCents > norm[chosen].unitCents) chosen = i;
  }
  if (chosen < 0) return passthrough(norm, subtotalCents, null);

  const fullCents = norm[chosen].unitCents;
  const discountedUnitCents = Math.min(
    fullCents,
    Math.round((fullCents * (100 - coupon.percentOff)) / 100),
  );
  const discountCents = fullCents - discountedUnitCents;
  if (discountCents <= 0) return passthrough(norm, subtotalCents, null);

  const plans: LinePlan[] = norm.map((line, index) => ({
    paidQty: line.quantity,
    freeQty: 0,
    unitCents: line.unitCents,
    discountedQty: index === chosen ? 1 : 0,
    discountedUnitCents: index === chosen ? discountedUnitCents : line.unitCents,
  }));

  return {
    subtotalCents,
    discountCents,
    totalAfterDiscountCents: subtotalCents - discountCents,
    bundleActive: false,
    freeUnits: 0,
    appliedCode: coupon.code,
    appliedLabel: coupon.label,
    plans,
    couponRejectedReason: null,
  };
}

/** Build a no-discount result whose plans pass the cart through unchanged. */
function passthrough(
  norm: PromoLine[],
  subtotalCents: number,
  couponRejectedReason: string | null,
): PromoResult {
  return {
    subtotalCents,
    discountCents: 0,
    totalAfterDiscountCents: subtotalCents,
    bundleActive: false,
    freeUnits: 0,
    appliedCode: null,
    appliedLabel: null,
    plans: norm.map((l) => ({
      paidQty: l.quantity,
      freeQty: 0,
      unitCents: l.unitCents,
    })),
    couponRejectedReason,
  };
}
