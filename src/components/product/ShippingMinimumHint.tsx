"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cartSubtotal, useCart } from "@/lib/store/cart";
import { formatOrderMinimum, orderMinimum } from "@/lib/pricing";

/**
 * Shown beside Add to Bag only when this piece, on its own, is under the
 * shipping minimum and the bag still would be after adding it.
 *
 * Adding stays allowed. Two charms, or a charm beside a case, clear the
 * line — blocking the button would stop the shopper from building that bag.
 * The first render ignores the persisted bag so it matches the server.
 */
export function ShippingMinimumHint({
  currency,
  unitPrice,
}: {
  currency: string;
  unitPrice: number;
}) {
  const items = useCart((state) => state.items);
  const [cartReady, setCartReady] = useState(false);
  // The persisted bag is unavailable during SSR. Read it after mount.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setCartReady(true), []);

  const unitCents = Math.round(unitPrice * 100);
  if (orderMinimum(currency, unitCents).qualifies) return null;

  if (cartReady) {
    const sameCurrency = items.filter((item) => item.currency === currency);
    const withThis =
      Math.round(cartSubtotal(sameCurrency) * 100) + unitCents;
    if (orderMinimum(currency, withThis).qualifies) return null;
  }

  const minimum = formatOrderMinimum(currency);

  return (
    <p className="text-center text-xs font-semibold leading-relaxed text-[var(--foreground)]/60">
      This piece is under the {minimum} shipping minimum. Add another item and
      we&apos;ll ship them together.{" "}
      <Link
        href="/policies/shipping-policy"
        className="font-bold text-[var(--primary)] underline decoration-[var(--primary)]/40 underline-offset-2 hover:decoration-[var(--primary)]"
      >
        Shipping policy
      </Link>
    </p>
  );
}
