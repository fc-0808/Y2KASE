"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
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
    <div className="overflow-hidden rounded-2xl border border-[var(--border)]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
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
                    <span className="mt-0.5 block truncate text-xs font-semibold text-[var(--foreground)]/70">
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
                  <OrderCartLines items={o.items} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-bold">
                  {formatCents(o.totalCents, o.currency)}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={o.status} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <select
                      defaultValue={o.status}
                      disabled={pending && busyId === o.id}
                      onChange={(e) => changeStatus(o.id, e.target.value)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs font-semibold capitalize outline-none focus:border-[var(--primary)]"
                    >
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    {pending && busyId === o.id && (
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
                    )}
                  </div>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OrderCartLines({ items }: { items: OrderLineSummary[] }) {
  if (items.length === 0) {
    return <span className="text-[var(--foreground)]/40">Empty cart</span>;
  }

  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const options = formatOptionValues(item.optionValues);
        return (
          <li key={item.id} className="flex min-w-0 items-start gap-2">
            {item.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.imageUrl}
                alt=""
                className="mt-0.5 h-9 w-9 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--muted)] text-sm">
                🎀
              </span>
            )}
            <div className="min-w-0">
              <p className="leading-snug">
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
                <p className="text-xs text-[var(--foreground)]/50">{options}</p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
