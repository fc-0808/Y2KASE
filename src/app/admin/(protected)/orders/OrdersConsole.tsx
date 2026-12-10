"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2 } from "lucide-react";
import {
  cn,
  countryFlag,
  countryName,
  formatCents,
  formatOptionValues,
  orderCustomerLabel,
  orderCustomerName,
} from "@/lib/utils";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ORDER_STATUSES } from "@/lib/admin/order-status";
import type { OrderLineSummary, OrderRow } from "@/lib/admin/orders";
import { updateOrderStatus } from "./actions";

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function OrdersConsole({ orders }: { orders: OrderRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<number | null>(null);

  function changeStatus(orderId: number, status: string) {
    setBusyId(orderId);
    startTransition(async () => {
      await updateOrderStatus(orderId, status);
      router.refresh();
      setBusyId(null);
    });
  }

  return (
    <>
      <ul className="flex flex-col gap-3 lg:hidden">
        {orders.map((order) => (
          <OrderMobileCard
            key={order.id}
            order={order}
            busy={pending && busyId === order.id}
            onStatus={changeStatus}
          />
        ))}
      </ul>

      <div className="hidden overflow-hidden rounded-2xl border border-[var(--border)] lg:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="bg-[var(--muted)]/50 text-left text-xs uppercase tracking-wide text-[var(--foreground)]/50">
              <tr>
                <th className="px-4 py-3 font-semibold">Order</th>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Cart</th>
                <th className="px-4 py-3 font-semibold">Total</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {orders.map((o) => {
                const customer = orderCustomerLabel(o);
                const name = orderCustomerName(o);
                return (
                  <tr key={o.id} className="hover:bg-[var(--muted)]/30">
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="font-mono font-bold text-[var(--primary)] hover:underline"
                      >
                        {o.orderNumber}
                      </Link>
                    </td>
                    <td className="max-w-[220px] px-4 py-3">
                      {name ? (
                        <span className="block break-words font-semibold leading-snug">
                          {name}
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          "block truncate",
                          name
                            ? "text-xs text-[var(--foreground)]/55"
                            : undefined,
                          customer.muted && "italic text-[var(--foreground)]/45",
                        )}
                        title={customer.muted ? undefined : customer.text}
                      >
                        {customer.text}
                      </span>
                      {o.phone ? (
                        <span className="mt-0.5 block truncate text-xs text-[var(--foreground)]/55">
                          {o.phone}
                        </span>
                      ) : null}
                      {customer.muted && o.geoCountry && (
                        <span className="mt-0.5 block truncate text-xs not-italic text-[var(--foreground)]/40">
                          {countryFlag(o.geoCountry)} {countryName(o.geoCountry)}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[var(--foreground)]/60">
                      {dateFmt.format(new Date(o.createdAt))}
                    </td>
                    <td className="max-w-md px-4 py-3">
                      <OrderCartLines items={o.items} compact />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-bold">
                      {formatCents(o.totalCents, o.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusSelect
                        order={o}
                        busy={pending && busyId === o.id}
                        onStatus={changeStatus}
                        className="rounded-lg px-2 py-1 text-xs"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function OrderMobileCard({
  order,
  busy,
  onStatus,
}: {
  order: OrderRow;
  busy: boolean;
  onStatus: (orderId: number, status: string) => void;
}) {
  const customer = orderCustomerLabel(order);
  const name = orderCustomerName(order);
  const place = shipPlace(order);
  const ships =
    Boolean(order.shippingAddress?.city || order.shippingAddress?.country);
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const showEmail = !customer.muted;
  const [cartOpen, setCartOpen] = useState(false);
  const previewCount = 2;
  const visibleItems = cartOpen
    ? order.items
    : order.items.slice(0, previewCount);
  const hiddenCount = order.items.length - visibleItems.length;
  const href = `/admin/orders/${order.id}`;

  return (
    <li className="rounded-[1.35rem] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <Link
          href={href}
          className="inline-flex min-h-10 items-center gap-0.5 font-mono text-[15px] font-bold tracking-tight text-[var(--primary)]"
        >
          {order.orderNumber}
          <ChevronRight className="h-4 w-4" aria-hidden />
          <span className="sr-only">Open order</span>
        </Link>
        <p className="shrink-0 pt-2 text-[1.35rem] font-black leading-none tabular-nums tracking-tight">
          {formatCents(order.totalCents, order.currency)}
        </p>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 px-4">
        <StatusBadge status={order.status} className="px-2.5 py-1 text-[11px]" />
        <p className="text-[13px] text-[var(--foreground)]/55">
          {formatWhen(order.createdAt)}
        </p>
        <p className="text-[13px] font-semibold text-[var(--foreground)]/45">
          {itemCount === 1 ? "1 item" : `${itemCount} items`}
        </p>
      </div>

      <div className="mt-3 space-y-0.5 px-4">
        {name ? (
          <p className="text-[17px] font-semibold leading-tight">{name}</p>
        ) : showEmail ? (
          <a
            href={`mailto:${customer.text}`}
            className="block text-[17px] font-semibold leading-tight break-all"
          >
            {customer.text}
          </a>
        ) : (
          <p className="text-[17px] font-semibold leading-tight italic text-[var(--foreground)]/50">
            {customer.text}
          </p>
        )}
        {name && showEmail ? (
          <a
            href={`mailto:${customer.text}`}
            className="block break-all text-[14px] leading-snug text-[var(--foreground)]/65"
          >
            {customer.text}
          </a>
        ) : null}
        {name && !showEmail ? (
          <p className="text-[14px] leading-snug italic text-[var(--foreground)]/50">
            {customer.text}
          </p>
        ) : null}
        {order.phone ? (
          <a
            href={phoneHref(order.phone)}
            className="block py-0.5 text-[14px] leading-snug text-[var(--foreground)]/70"
          >
            {formatPhone(order.phone)}
          </a>
        ) : null}
        {place ? (
          <p className="text-[14px] leading-snug text-[var(--foreground)]/70">
            <span className="text-[var(--foreground)]/40">
              {ships ? "Ships to " : "Seen in "}
            </span>
            {place}
          </p>
        ) : null}
      </div>

      <div className="mt-3 border-t border-[var(--border)] px-4 py-3">
        <OrderCartLines items={visibleItems} />
        {order.items.length > previewCount ? (
          <button
            type="button"
            className="mt-2 flex h-11 w-full items-center justify-center rounded-full border border-[var(--border)] text-sm font-semibold"
            aria-expanded={cartOpen}
            onClick={() => setCartOpen((open) => !open)}
          >
            {cartOpen
              ? "Show fewer items"
              : `Show ${hiddenCount} more ${hiddenCount === 1 ? "item" : "items"}`}
          </button>
        ) : null}
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--border)] bg-[var(--muted)]/45 px-3 py-2.5">
        <StatusSelect
          order={order}
          busy={busy}
          onStatus={onStatus}
          className="h-11 min-w-0 flex-1 rounded-full bg-[var(--card)] px-3 text-base"
        />
        {busy ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--primary)]" />
        ) : null}
        <Link
          href={href}
          className="inline-flex h-11 shrink-0 items-center rounded-full bg-[var(--primary)] px-4 text-sm font-bold text-white"
        >
          Open
        </Link>
      </div>
    </li>
  );
}

function StatusSelect({
  order,
  busy,
  onStatus,
  className,
}: {
  order: OrderRow;
  busy: boolean;
  onStatus: (orderId: number, status: string) => void;
  className?: string;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <select
        key={`${order.id}-${order.status}`}
        defaultValue={order.status}
        disabled={busy}
        onChange={(e) => onStatus(order.id, e.target.value)}
        aria-label={`Update status for ${order.orderNumber}`}
        className={cn(
          "min-w-0 border border-[var(--border)] bg-[var(--background)] font-semibold capitalize outline-none focus:border-[var(--primary)] disabled:opacity-60",
          className,
        )}
      >
        {ORDER_STATUSES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      {busy ? (
        <Loader2 className="hidden h-4 w-4 shrink-0 animate-spin text-[var(--primary)] lg:block" />
      ) : null}
    </span>
  );
}

function shipPlace(order: OrderRow): string | null {
  const addr = order.shippingAddress;
  if (addr && (addr.city || addr.country)) {
    const country = countryName(addr.country) || addr.country;
    const place = [addr.city, country].filter(Boolean).join(", ");
    const flag = countryFlag(addr.country);
    return [flag, place].filter(Boolean).join(" ");
  }
  if (order.geoCountry) {
    const flag = countryFlag(order.geoCountry);
    const name = countryName(order.geoCountry);
    const place = [flag, name].filter(Boolean).join(" ");
    return place || null;
  }
  return null;
}

function formatWhen(value: string | Date) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function phoneHref(phone: string): string | undefined {
  const digits = phone.replace(/[^\d+]/g, "");
  return digits ? `tel:${digits}` : undefined;
}

/** Group a US number so it can be read without counting digits. */
function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return phone;
}

function OrderCartLines({
  items,
  compact = false,
}: {
  items: OrderLineSummary[];
  compact?: boolean;
}) {
  if (items.length === 0) {
    return (
      <span className="text-sm text-[var(--foreground)]/40">Empty cart</span>
    );
  }

  return (
    <ul className="space-y-2.5">
      {items.map((item) => {
        const options = formatOptionValues(item.optionValues);
        return (
          <li key={item.id} className="flex min-w-0 items-start gap-2.5">
            {item.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.imageUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className={cn(
                  "shrink-0 rounded-lg object-cover",
                  compact ? "mt-0.5 h-9 w-9" : "h-12 w-12",
                )}
              />
            ) : (
              <span
                className={cn(
                  "grid shrink-0 place-items-center rounded-lg bg-[var(--muted)]",
                  compact ? "mt-0.5 h-9 w-9 text-sm" : "h-12 w-12 text-base",
                )}
              >
                🎀
              </span>
            )}
            <div className="min-w-0">
              <p
                className={cn(
                  "leading-snug break-words",
                  compact ? "text-sm" : "text-[15px] text-pretty",
                )}
              >
                <span className="font-semibold text-[var(--foreground)]/45">
                  {item.quantity}×{" "}
                </span>
                {item.productTitle}
                {item.bundleFree ? (
                  <span className="font-semibold text-[var(--primary)]">
                    {" "}
                    · free
                  </span>
                ) : null}
              </p>
              {options && (
                <p
                  className={cn(
                    "leading-snug break-words text-[var(--foreground)]/55",
                    compact ? "text-xs" : "text-sm",
                  )}
                >
                  {options}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
