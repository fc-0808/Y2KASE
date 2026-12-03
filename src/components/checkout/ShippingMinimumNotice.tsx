import Link from "next/link";
import { Truck } from "lucide-react";
import {
  orderMinimum,
  shippingMinimumDetail,
  shippingMinimumMessage,
} from "@/lib/pricing";

/**
 * The bag's shipping gate.
 *
 * Shown only while the merchandise total is under the minimum. Once the bag
 * qualifies, callers go back to the free-shipping progress — one goal at a
 * time, which is how a shopper can tell what to do next.
 */
export function ShippingMinimumNotice({
  currency,
  countedCents,
  variant,
}: {
  currency: string;
  /** Merchandise cents after discounts, before shipping. */
  countedCents: number;
  variant: "summary" | "drawer";
}) {
  const gate = orderMinimum(currency, countedCents);
  if (gate.qualifies) return null;

  const message = shippingMinimumMessage(currency, gate.remainingCents);
  const compact = variant === "drawer";

  return (
    <div
      id={compact ? undefined : "shipping-minimum"}
      className={
        compact
          ? undefined
          : "mt-4 rounded-2xl bg-[var(--muted)] p-3.5"
      }
    >
      <p
        id={compact ? undefined : "shipping-minimum-message"}
        className={`flex items-start gap-2 font-semibold text-[var(--foreground)]/75 ${
          compact ? "text-xs" : "text-xs sm:text-sm"
        }`}
      >
        <Truck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
        <span>{message}</span>
      </p>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={gate.progress}
        aria-label="Progress toward the shipping minimum"
        className={`overflow-hidden rounded-full ${
          compact
            ? "mt-2 h-1.5 bg-[var(--muted)]"
            : "mt-2.5 h-2 bg-white"
        }`}
      >
        <div
          className="h-full rounded-full bg-holo-vivid transition-all duration-500"
          style={{ width: `${gate.progress}%` }}
        />
      </div>
      <p
        className={`leading-relaxed text-[var(--foreground)]/55 ${
          compact ? "mt-1.5 text-[11px]" : "mt-2 text-[11px]"
        }`}
      >
        {shippingMinimumDetail(currency)}{" "}
        <Link
          href="/policies/shipping-policy"
          className="font-bold text-[var(--primary)] underline decoration-[var(--primary)]/40 underline-offset-2 hover:decoration-[var(--primary)]"
        >
          Shipping policy
        </Link>
      </p>
    </div>
  );
}
