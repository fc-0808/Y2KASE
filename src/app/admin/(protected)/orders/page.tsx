import type { Metadata } from "next";
import Link from "next/link";
import { isDbConfigured } from "@/lib/db";
import {
  getOrders,
  getOrderStats,
  isOrderView,
  ORDER_VIEWS,
} from "@/lib/admin/orders";
import { formatCents, cn } from "@/lib/utils";
import { OrdersConsole } from "./OrdersConsole";

export const metadata: Metadata = { title: "Admin · Orders" };
export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  if (!isDbConfigured()) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-black">Database not configured</h1>
      </div>
    );
  }

  const sp = await searchParams;
  const activeView =
    sp.status && isOrderView(sp.status) ? sp.status : undefined;
  const isIncomplete = activeView === "incomplete";

  const [orders, stats] = await Promise.all([
    getOrders(activeView),
    getOrderStats(),
  ]);

  const tabCounts: Record<string, number | undefined> = {
    all: stats.ordersCount,
    incomplete: stats.incomplete,
  };
  const tabs = ORDER_VIEWS.map((v) => ({
    ...v,
    count: tabCounts[v.key ?? "all"],
  }));

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-28 pt-5 sm:px-6 lg:py-10">
      <div className="mb-4 lg:mb-6">
        <h1 className="text-[1.75rem] font-black leading-none tracking-tight lg:text-3xl">
          Orders
        </h1>
        <div className="mt-4 grid grid-cols-2 gap-2 lg:hidden">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--foreground)]/45">
              Lifetime
            </p>
            <p className="mt-1 text-lg font-black tabular-nums tracking-tight">
              {formatCents(stats.revenueCents)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-3.5 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--foreground)]/45">
              7 days
            </p>
            <p className="mt-1 text-lg font-black tabular-nums tracking-tight">
              {formatCents(stats.revenue7dCents)}
            </p>
          </div>
        </div>
        <p className="mt-1 hidden text-sm text-[var(--foreground)]/60 lg:block">
          {formatCents(stats.revenueCents)} lifetime revenue ·{" "}
          {formatCents(stats.revenue7dCents)} in the last 7 days.
        </p>
      </div>

      <nav
        aria-label="Filter orders"
        className="mb-4 grid grid-cols-2 gap-2 lg:mb-5 lg:flex lg:flex-wrap"
      >
        {tabs.map((t) => {
          const isActive = activeView === t.key;
          return (
            <Link
              key={t.label}
              href={t.key ? `/admin/orders?status=${t.key}` : "/admin/orders"}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold capitalize transition lg:h-auto lg:px-3 lg:py-1.5",
                isActive
                  ? "bg-[var(--primary)] text-white"
                  : "border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]/80 hover:bg-[var(--muted)]",
              )}
            >
              <span>{t.label}</span>
              {t.count != null && (
                <span
                  className={cn(
                    "tabular-nums",
                    isActive ? "text-white/90" : "text-[var(--foreground)]/45",
                  )}
                >
                  {t.count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {isIncomplete && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm leading-relaxed text-amber-950 sm:p-4">
          <p className="font-bold">Incomplete checkouts</p>
          <p className="mt-1 text-pretty text-amber-900">
            These were started but never paid — usually guests who left the
            Stripe page. They carry no revenue and resolve themselves once the
            customer pays or the session expires. The abandoned-cart email tries
            to win them back.
          </p>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[var(--border)] bg-[var(--card)] p-8 text-center sm:p-12">
          <p className="text-4xl">{isIncomplete ? "🧹" : "📦"}</p>
          <p className="mt-3 text-lg font-bold">
            {isIncomplete ? "No incomplete checkouts" : "No orders here yet"}
          </p>
          <p className="mt-1 text-sm text-[var(--foreground)]/60">
            {isIncomplete
              ? "Every started checkout has either been paid or cleared out."
              : "Orders appear automatically once customers check out via Stripe."}
          </p>
        </div>
      ) : (
        <OrdersConsole orders={orders} />
      )}
    </div>
  );
}
