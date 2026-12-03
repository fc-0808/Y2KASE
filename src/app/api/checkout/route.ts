/**
 * POST /api/checkout
 *
 * Creates a Stripe Checkout Session from the buyer's cart and returns the hosted
 * checkout URL. Flow (the pattern used by Shopify / CASETiFY / every serious DTC store):
 *
 *   1. Re-price the cart SERVER-SIDE from the DB (never trust client prices).
 *   2. Persist a `pending` order + order_items so we have a durable record.
 *   3. Create a Stripe Checkout Session referencing that order via metadata.
 *   4. Return { url } — the client redirects the browser to Stripe.
 *
 * Fulfillment (marking the order paid) happens asynchronously and idempotently
 * in /api/webhooks/stripe on `checkout.session.completed`. We do NOT mark orders
 * paid here, because the user could abandon the Stripe page.
 */
import { NextResponse, type NextRequest } from "next/server";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { orders, orderItems } from "@/lib/db/schema";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import { priceCart, CheckoutError, type CheckoutLineInput } from "@/lib/checkout";
import { orderMinimum, shippingMinimumMessage } from "@/lib/pricing";
import { computePromotions, resolveLocalCoupon } from "@/lib/promotions";
import {
  bundleOrderLines,
  stripeProductName,
  stripeUnitSlices,
} from "@/lib/orders/bundle-lines";
import {
  releaseUnpaidSingleUseHolds,
  singleUseCouponBlock,
} from "@/lib/coupons/single-use";
import { getSession } from "@/lib/auth";
import { isSignedInUser } from "@/lib/auth-redirect";
import { normalizeEmail } from "@/lib/email-address";
import { enforceRateLimit } from "@/lib/rate-limit";
import { SHIPPING_COUNTRIES } from "@/lib/shipping";
import {
  sanitizeUtmParams,
  utmToMetadata,
} from "@/lib/analytics/utm";
import {
  CHECKOUT_ACCESS_TTL_SECONDS,
  checkoutAccessCookieName,
  createCheckoutAccessToken,
} from "@/lib/checkout-access";
import {
  generateOrderNumber,
  isOrderNumberConflict,
} from "@/lib/orders/number";

// Stripe's SDK needs Node APIs (crypto) — not the edge runtime.
export const runtime = "nodejs";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
  "http://localhost:3000";

export async function POST(request: NextRequest) {
  // Each session create costs a Stripe API call + a DB write, so cap bursts.
  const limited = enforceRateLimit(request, "checkout", {
    limit: 10,
    windowMs: 60_000,
  });
  if (limited) return limited;

  if (!isStripeConfigured()) {
    return NextResponse.json(
      { error: "Checkout is not available right now." },
      { status: 503 },
    );
  }

  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const body = parsed as {
    items?: CheckoutLineInput[];
    couponCode?: string;
    attribution?: unknown;
  };
  if (body.couponCode != null && typeof body.couponCode !== "string") {
    return NextResponse.json({ error: "Invalid coupon code." }, { status: 400 });
  }

  try {
    const cart = await priceCart(body.items ?? []);

    // Apply promotions with the SAME engine the cart preview uses, so the amount
    // we charge equals the amount the buyer saw to the cent. The engine enforces
    // mutual exclusivity (an entered coupon is ignored while the bundle is live)
    // and hands us a per-line charge plan we bake straight into the Stripe line
    // items — no Stripe promotion codes involved.
    const promo = computePromotions(
      cart.lines.map((l) => ({ unitCents: l.unitCents, quantity: l.quantity })),
      body.couponCode,
    );

    // Refuse before any order row or Stripe session exists. The bag shows the
    // same sentence, so a bypassed button and the page never disagree.
    const minimum = orderMinimum(cart.currency, promo.totalAfterDiscountCents);
    if (!minimum.qualifies) {
      throw new CheckoutError(
        shippingMinimumMessage(cart.currency, minimum.remainingCents),
      );
    }

    const limitedCoupon = resolveLocalCoupon(promo.appliedCode);
    if (limitedCoupon?.maxRedemptions) {
      const block = await singleUseCouponBlock(limitedCoupon.code);
      if (block) throw new CheckoutError(block);
      await releaseUnpaidSingleUseHolds(limitedCoupon.code);
    }

    // Tie the order to a logged-in user if there is one (guests are fine too).
    // Anonymous Better Auth sessions are treated as guests — they are not an
    // account the shopper can recover.
    const session = await getSession(await headers());
    const signedIn = isSignedInUser(session?.user);
    const userId = signedIn ? session!.user.id : null;

    // Coarse country from the edge geo header (Vercel populates this). Gives
    // even abandoned guest orders a location signal without storing raw IPs.
    const geoCountry =
      request.headers.get("x-vercel-ip-country")?.toUpperCase() || null;

    // The promotion only ever reduces line items — never shipping. Shipping is
    // still quoted off the GROSS subtotal (same as the cart preview), so the
    // final total is: discounted subtotal + shipping.
    const totalCents = promo.totalAfterDiscountCents + cart.shippingCents;
    const attribution = utmToMetadata(
      sanitizeUtmParams(body.attribution),
    );

    // 1) Persist a pending order first so we never lose a paid transaction.
    // `subtotalCents` stays gross; `totalCents` reflects the applied discount so
    // the admin record matches what Stripe actually charges.
    // Retry only when two checkouts draw the same public number. Anything else
    // (a down database, a bad row) must surface on the first attempt.
    let order: { id: number; orderNumber: string } | undefined;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const [created] = await db
          .insert(orders)
          .values({
            orderNumber: generateOrderNumber(),
            userId,
            email: signedIn && session!.user.email
              ? normalizeEmail(session!.user.email)
              : "",
            status: "pending",
            subtotalCents: cart.subtotalCents,
            shippingCents: cart.shippingCents,
            taxCents: 0,
            discountCents: promo.discountCents,
            discountLabel: promo.appliedLabel,
            discountCode: promo.appliedCode,
            totalCents,
            currency: cart.currency,
            geoCountry,
          })
          .returning({ id: orders.id, orderNumber: orders.orderNumber });
        order = created;
        break;
      } catch (err) {
        if (!isOrderNumberConflict(err) || attempt === 4) throw err;
      }
    }
    if (!order) {
      throw new Error("Could not allocate an order number.");
    }
    const placed = order;

    try {
      await db.insert(orderItems).values(
        cart.lines.flatMap((l, i) =>
          bundleOrderLines({
            grossUnitCents: l.unitCents,
            quantity: l.quantity,
            plan: promo.plans[i],
            bundleActive: promo.bundleActive,
          }).map((row) => ({
            orderId: placed.id,
            productId: l.productId,
            productSlug: l.slug,
            productTitle: l.title,
            imageUrl: l.imageUrl,
            optionValues: l.options,
            quantity: row.quantity,
            unitCents: row.unitCents,
            bundleFree: row.bundleFree,
          })),
        ),
      );
    } catch (err) {
      // neon-http has no interactive transactions. Compensate before any
      // Stripe session exists so a partial write cannot become fulfillable.
      try {
        await db.delete(orders).where(eq(orders.id, placed.id));
      } catch (cleanupError) {
        console.error(
          `[checkout] failed to remove incomplete order ${placed.id}:`,
          cleanupError,
        );
      }
      throw err;
    }

    // 2) Build Stripe line items from the SERVER-priced cart with the discount
    // already baked in. Each line is split into its paid units (at the — possibly
    // %-reduced — unit price) and, for the bundle, its free units at $0. Stripe
    // therefore only ever receives finished math, so the charged total is exactly
    // `promo.totalAfterDiscountCents` + shipping.
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
    cart.lines.forEach((l, i) => {
      const plan = promo.plans[i];
      const optionLabel = Object.entries(l.options)
        .map(([k, v]) => `${k}: ${v}`)
        .join(" · ");
      // Stripe matches inline products by name. A free unit, or the one
      // reduced unit of a single-item coupon, that reuses the paid line's
      // name can collapse into that product. Each slice keeps its own name.
      for (const slice of stripeUnitSlices(plan, promo.appliedLabel)) {
        lineItems.push({
          quantity: slice.quantity,
          price_data: {
            currency: l.currency.toLowerCase(),
            unit_amount: slice.unitCents,
            product_data: {
              name: stripeProductName(l.title, slice.free, slice.nameNote),
              ...(optionLabel ? { description: optionLabel } : {}),
              ...(l.imageUrl ? { images: [l.imageUrl] } : {}),
              metadata: {
                productId: String(l.productId),
                slug: l.slug,
                ...(slice.free ? { bundleFree: "true" } : {}),
              },
            },
          },
        });
      }
    });

    // 3) Shipping as a Checkout shipping option (free over threshold).
    const shippingOptions: Stripe.Checkout.SessionCreateParams.ShippingOption[] =
      [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            display_name:
              cart.shippingCents === 0 ? "Free shipping ✨" : "Standard shipping",
            fixed_amount: {
              amount: cart.shippingCents,
              currency: cart.currency.toLowerCase(),
            },
            // Published delivery is 7–14 days. Stripe applies one estimate to
            // every allowed country, so the shipping policy carries the window
            // instead of a second number on the rate.
          },
        },
      ];

    const checkout = await getStripe().checkout.sessions.create({
      // Hosted Checkout (the default ui_mode) — Stripe-hosted, conversion-optimized,
      // auto-renders Apple Pay / Google Pay / Link with no extra integration.
      mode: "payment",
      line_items: lineItems,
      shipping_options: shippingOptions,
      shipping_address_collection: {
        allowed_countries: [
          ...SHIPPING_COUNTRIES,
        ] as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[],
      },
      // Required on the Stripe form, under the shipping address. The webhook
      // stores customer_details.phone on the order.
      phone_number_collection: { enabled: true },
      billing_address_collection: "auto",
      // Discounts are computed locally and already baked into the line items, so
      // Stripe's own promotion-code UI is intentionally disabled here (no
      // `allow_promotion_codes`, no `discounts`) — there is nothing left to stack.
      automatic_tax: { enabled: false },
      // Reconstruct & fulfill the order in the webhook.
      client_reference_id: String(placed.id),
      metadata: { orderId: String(placed.id), ...attribution },
      payment_intent_data: {
        metadata: { orderId: String(placed.id), ...attribution },
      },
      ...(session?.user?.email
        ? { customer_email: session.user.email }
        : {}),
      success_url: `${SITE_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${SITE_URL}/checkout/cancel?order_id=${placed.id}`,
    });

    // Store the session id so the success page + webhook can reconcile.
    await db
      .update(orders)
      .set({ stripeSessionId: checkout.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.id));

    if (!checkout.url) {
      throw new Error("Stripe did not return a checkout URL.");
    }

    const response = NextResponse.json({ url: checkout.url });
    response.cookies.set(
      checkoutAccessCookieName(checkout.id),
      createCheckoutAccessToken(checkout.id, placed.id),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/checkout/success",
        maxAge: CHECKOUT_ACCESS_TTL_SECONDS,
      },
    );
    return response;
  } catch (err) {
    if (err instanceof CheckoutError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[checkout] failed:", err);
    return NextResponse.json(
      { error: "Could not start checkout. Please try again." },
      { status: 500 },
    );
  }
}
