"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { X, Minus, Plus, Trash2, Truck, Sparkles, Gift } from "lucide-react";
import {
  useCart,
  cartSubtotal,
  lineKey,
  type CartItem,
} from "@/lib/store/cart";
import { useSavedPromoCode } from "@/lib/store/promo";
import { orderMinimum, shippingQuote } from "@/lib/pricing";
import { ShippingMinimumNotice } from "@/components/checkout/ShippingMinimumNotice";
import { BUNDLE, computePromotions } from "@/lib/promotions";
import { bundleFreeLineLabel } from "@/lib/orders/bundle-lines";
import { formatPrice } from "@/lib/utils";

export function CartDrawer() {
  const { items, isOpen, close, removeItem, updateQuantity } = useCart();
  const savedCode = useSavedPromoCode();
  const [mounted, setMounted] = useState(false);
  // Hydration guard: cart state lives in a persisted client store.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  if (!mounted) return null;

  const subtotal = cartSubtotal(items);
  const currency = items[0]?.currency ?? "USD";

  // Reflect promotions live with the SAME engine the cart page + checkout use,
  // so the drawer shows the true amount payable — never the pre-discount price.
  // The saved code has to be fed in for that to hold: the welcome pop-up banks
  // one before the shopper ever reaches /cart, and a drawer that ignored it
  // would quote a subtotal the next screen immediately contradicts.
  const promo = computePromotions(
    items.map((i) => ({
      unitCents: Math.round(i.price * 100),
      quantity: i.quantity,
    })),
    savedCode,
  );
  const discount = promo.discountCents / 100;
  const discountedSubtotal = promo.totalAfterDiscountCents / 100;

  // Free shipping is quoted off the GROSS subtotal (matches the cart page + server).
  const quote = shippingQuote(currency, Math.round(subtotal * 100));
  const remaining = quote.remainingCents / 100;
  const gate = orderMinimum(currency, promo.totalAfterDiscountCents);

  // Bundle nudge — reinforce "Buy 2, Get 2 Free" at the moment items are added.
  const totalUnits = items.reduce((n, i) => n + i.quantity, 0);
  const bundleActive = promo.bundleActive;
  const unitsToBundle = Math.max(0, BUNDLE.groupSize - totalUnits);

  return (
    <>
      <div
        aria-hidden={!isOpen}
        onClick={close}
        className={`fixed inset-0 z-50 bg-black/30 transition-opacity ${
          isOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      {/* Viewport-sized clip layer: keeps the off-canvas panel (parked at
          translate-x-full) from ever extending the page's overflow region.
          Because the panel is `absolute` inside this `overflow-x-hidden` box,
          it cannot cause horizontal scroll / mobile zoom-out on ANY browser —
          including iOS Safari, where root `overflow-x: clip` is unreliable for
          fixed-positioned descendants. The layer ignores pointer events so the
          backdrop behind it stays clickable; the panel re-enables them. */}
      <div className="pointer-events-none fixed inset-0 z-50 overflow-x-hidden">
        <aside
          role="dialog"
          aria-label="Shopping cart"
          className={`pointer-events-auto absolute right-0 top-0 flex h-dvh w-full max-w-md flex-col bg-[var(--card)] shadow-2xl transition-transform duration-300 ${
            isOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
        <div className="h-1 w-full shrink-0 bg-holo-vivid" />
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 className="font-display text-lg font-extrabold">Your Bag ✨</h2>
          <button
            onClick={close}
            aria-label="Close cart"
            className="grid h-11 w-11 place-items-center rounded-full hover:bg-[var(--muted)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-2xl">🛍️</p>
            <p className="font-semibold">Your bag is empty</p>
            <p className="text-sm text-[var(--foreground)]/60">
              Add some cute cases to get started.
            </p>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {items.map((item, index) => (
              <CartLine
                key={lineKey(item.productId, item.options)}
                item={item}
                freeQty={promo.plans[index]?.freeQty ?? 0}
                onRemove={() =>
                  removeItem(lineKey(item.productId, item.options))
                }
                onQty={(q) =>
                  updateQuantity(lineKey(item.productId, item.options), q)
                }
              />
            ))}
          </div>
        )}

        {items.length > 0 && (
          <div className="space-y-3 border-t border-[var(--border)] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {/* Bundle nudge — "Buy 2, Get 2 Free" progress. */}
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]/70">
              {bundleActive ? (
                <>
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                  <span>
                    <strong className="text-[var(--primary)]">
                      {BUNDLE.label}
                    </strong>{" "}
                    unlocked! 🎉
                  </span>
                </>
              ) : (
                <>
                  <Gift className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                  <span>
                    Add {unitsToBundle} more{" "}
                    {unitsToBundle === 1 ? "item" : "items"} for{" "}
                    <strong className="text-[var(--primary)]">
                      {BUNDLE.label}
                    </strong>
                  </span>
                </>
              )}
            </p>
            {gate.qualifies ? (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]/70">
                <Truck className="h-3.5 w-3.5 text-[var(--primary)]" />
                {quote.qualifiesFree
                  ? "You've unlocked free shipping! 🎉"
                  : `Add ${formatPrice(remaining, currency)} for free shipping`}
              </p>
            ) : (
              <ShippingMinimumNotice
                currency={currency}
                countedCents={promo.totalAfterDiscountCents}
                variant="drawer"
              />
            )}
            {/* Savings line — only when a promotion is actually reducing the total. */}
            {discount > 0 && (
              <div className="flex items-center justify-between text-xs font-bold text-[var(--primary)]">
                <span>{promo.appliedLabel}</span>
                <span>You save {formatPrice(discount, currency)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-base font-bold">
              <span>Subtotal</span>
              <span className="flex items-baseline gap-2">
                {discount > 0 && (
                  <span className="text-sm font-semibold text-[var(--foreground)]/40 line-through">
                    {formatPrice(subtotal, currency)}
                  </span>
                )}
                <span>{formatPrice(discountedSubtotal, currency)}</span>
              </span>
            </div>
            <Link
              href="/cart"
              onClick={close}
              className="btn-candy flex w-full items-center justify-center gap-2 py-3"
            >
              {gate.qualifies ? "View bag & checkout" : "View bag"}
            </Link>
          </div>
        )}
        </aside>
      </div>
    </>
  );
}

function CartLine({
  item,
  freeQty,
  onRemove,
  onQty,
}: {
  item: CartItem;
  freeQty: number;
  onRemove: () => void;
  onQty: (q: number) => void;
}) {
  return (
    <div className="flex gap-3">
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--product-surface)]">
        {item.imageUrl && (
          <Image
            src={item.imageUrl}
            alt={item.title}
            fill
            unoptimized
            sizes="80px"
            className="object-cover"
          />
        )}
      </div>
      <div className="flex flex-1 flex-col">
        <div className="flex justify-between gap-2">
          <p className="line-clamp-2 text-sm font-semibold">{item.title}</p>
          <button
            onClick={onRemove}
            aria-label="Remove item"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--foreground)]/40 hover:bg-[var(--muted)] hover:text-[var(--primary)]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
        {Object.entries(item.options).length > 0 && (
          <p className="mt-0.5 text-xs text-[var(--foreground)]/60">
            {Object.entries(item.options)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ")}
          </p>
        )}
        <div className="mt-auto flex items-center justify-between">
          <div className="flex items-center rounded-full border border-[var(--border)]">
            <button
              onClick={() => onQty(item.quantity - 1)}
              aria-label="Decrease quantity"
              className="grid h-10 w-10 place-items-center"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-6 text-center text-sm font-semibold">
              {item.quantity}
            </span>
            <button
              onClick={() => onQty(item.quantity + 1)}
              aria-label="Increase quantity"
              className="grid h-10 w-10 place-items-center"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <span className="text-right text-sm font-bold">
            {formatPrice(item.price * item.quantity, item.currency)}
            {freeQty > 0 && (
              <span className="mt-0.5 block text-[10px] font-bold text-[var(--primary)]">
                {freeQty === item.quantity
                  ? bundleFreeLineLabel()
                  : `${freeQty} of ${item.quantity} free`}
              </span>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
