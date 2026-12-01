import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, User as UserIcon, CreditCard, Truck } from "lucide-react";
import { isDbConfigured } from "@/lib/db";
import { resolveAdminOrder } from "@/lib/admin/orders";
import {
  formatCents,
  formatOptionValues,
  countryFlag,
  countryName,
  orderCustomerName,
} from "@/lib/utils";
import { trackingLink } from "@/lib/carriers";
import { orderDiscountCents, orderDiscountLabel } from "@/lib/order-money";
import { bundleFreeLineLabel } from "@/lib/orders/bundle-lines";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ShipForm } from "./ShipForm";

export const metadata: Metadata = { title: "Admin · Order" };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isDbConfigured()) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-black">Database not configured</h1>
      </div>
    );
  }

  const { id } = await params;
  const order = await resolveAdminOrder(id);
  if (!order) notFound();

  const addr = order.shippingAddress;
  const discountCents = orderDiscountCents(order);
  const isIncompleteCheckout =
    !order.stripePaymentIntentId &&
    (order.status === "pending" || order.status === "cancelled");

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6">
      <Link
        href={
          isIncompleteCheckout
            ? "/admin/orders?status=incomplete"
            : "/admin/orders"
        }
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--foreground)]/60 hover:text-[var(--primary)]"
      >
        <ArrowLeft className="h-4 w-4" />{" "}
        {isIncompleteCheckout ? "Back to incomplete checkouts" : "Back to orders"}
      </Link>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-black">
            Order {order.orderNumber}
            <StatusBadge status={order.status} />
          </h1>
          <p className="mt-1 text-sm text-[var(--foreground)]/60">
            Placed {dateFmt.format(new Date(order.createdAt))}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs uppercase tracking-wide text-[var(--foreground)]/50">
            Total
          </p>
          <p className="text-2xl font-black">
            {formatCents(order.totalCents, order.currency)}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Line items */}
        <section className="lg:col-span-2">
          <div className="mb-3">
            <h2 className="text-lg font-black">Cart</h2>
            {isIncompleteCheckout && (
              <p className="mt-0.5 text-sm text-[var(--foreground)]/60">
                What this shopper had in the cart when they left checkout.
                Nothing was charged.
              </p>
            )}
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--border)]">
            <ul className="divide-y divide-[var(--border)]">
              {order.items.length === 0 && (
                <li className="p-4 text-sm text-[var(--foreground)]/50">
                  No items were saved with this checkout.
                </li>
              )}
              {order.items.map((item) => {
                const options = formatOptionValues(item.optionValues);
                return (
                <li key={item.id} className="flex items-center gap-3 p-3">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt={item.productTitle}
                      className="h-14 w-14 shrink-0 rounded-xl object-cover"
                    />
                  ) : (
                    <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[var(--muted)] text-xl">
                      🎀
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {item.productId ? (
                      <Link
                        href={`/products/${item.productSlug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="break-words font-semibold hover:text-[var(--primary)]"
                      >
                        {item.productTitle}
                      </Link>
                    ) : (
                      <p className="break-words font-semibold">{item.productTitle}</p>
                    )}
                    {options && (
                      <p className="text-xs text-[var(--foreground)]/50">
                        {options}
                      </p>
                    )}
                    <p className="text-xs text-[var(--foreground)]/50">
                      Qty {item.quantity} ×{" "}
                      {formatCents(item.unitCents, order.currency)}
                    </p>
                    {item.bundleFree ? (
                      <p className="text-xs font-semibold text-[var(--primary)]">
                        {bundleFreeLineLabel()}
                      </p>
                    ) : null}
                  </div>
                  <p className="font-bold">
                    {formatCents(item.unitCents * item.quantity, order.currency)}
                  </p>
                </li>
                );
              })}
            </ul>
          </div>

          {/* Totals */}
          <dl className="mt-4 space-y-1.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 text-sm">
            <Row label="Subtotal" value={formatCents(order.subtotalCents, order.currency)} />
            {discountCents > 0 ? (
              <Row
                label={orderDiscountLabel(order)}
                value={`−${formatCents(discountCents, order.currency)}`}
                accent
              />
            ) : null}
            <Row label="Shipping" value={formatCents(order.shippingCents, order.currency)} />
            <Row label="Tax" value={formatCents(order.taxCents, order.currency)} />
            <div className="mt-2 border-t border-[var(--border)] pt-2">
              <Row
                label="Total"
                value={formatCents(order.totalCents, order.currency)}
                bold
              />
            </div>
          </dl>
        </section>

        {/* Sidebar: customer + shipping + payment */}
        <aside className="space-y-4">
          <Card title="Customer" icon={<UserIcon className="h-4 w-4" />}>
            <p className="font-semibold">
              {orderCustomerName(order) || "Guest"}
            </p>
            {order.email ? (
              <p className="break-all text-[var(--foreground)]/60">
                {order.email}
              </p>
            ) : (
              <p className="italic text-[var(--foreground)]/45">
                {order.status === "cancelled"
                  ? "Abandoned before payment"
                  : "Awaiting payment — email arrives when the customer pays"}
              </p>
            )}
            {order.phone ? (
              <p className="break-all text-[var(--foreground)]/60">
                <a
                  href={`tel:${order.phone}`}
                  className="text-inherit hover:text-[var(--primary)]"
                >
                  {order.phone}
                </a>
              </p>
            ) : null}
            {order.geoCountry && (
              <p className="mt-1 text-xs text-[var(--foreground)]/50">
                {countryFlag(order.geoCountry)} {countryName(order.geoCountry)}
                <span className="text-[var(--foreground)]/40">
                  {" "}
                  · from checkout location
                </span>
              </p>
            )}
            {order.user && (
              <Link
                href="/admin/members"
                className="mt-1 inline-block text-xs font-semibold text-[var(--primary)] hover:underline"
              >
                View member
              </Link>
            )}
          </Card>

          <Card title="Shipping" icon={<MapPin className="h-4 w-4" />}>
            {addr ? (
              <address className="not-italic text-[var(--foreground)]/70">
                {addr.name}
                <br />
                {addr.line1}
                {addr.line2 ? (
                  <>
                    <br />
                    {addr.line2}
                  </>
                ) : null}
                <br />
                {[addr.city, addr.state, addr.postalCode]
                  .filter(Boolean)
                  .join(", ")}
                <br />
                {addr.country}
                {order.phone ? (
                  <>
                    <br />
                    <a
                      href={`tel:${order.phone}`}
                      className="text-inherit hover:text-[var(--primary)]"
                    >
                      {order.phone}
                    </a>
                  </>
                ) : null}
              </address>
            ) : order.phone ? (
              <a
                href={`tel:${order.phone}`}
                className="text-[var(--foreground)]/70 hover:text-[var(--primary)]"
              >
                {order.phone}
              </a>
            ) : (
              <p className="text-[var(--foreground)]/50">No address on file.</p>
            )}
          </Card>

          <Card title="Payment" icon={<CreditCard className="h-4 w-4" />}>
            <p className="break-all text-xs text-[var(--foreground)]/60">
              {order.stripePaymentIntentId
                ? `PI: ${order.stripePaymentIntentId}`
                : "No payment intent."}
            </p>
            {order.stripeSessionId && (
              <p className="mt-1 break-all text-xs text-[var(--foreground)]/40">
                Session: {order.stripeSessionId}
              </p>
            )}
          </Card>

          <Card title="Fulfillment" icon={<Truck className="h-4 w-4" />}>
            {order.shippedAt && (
              <p className="mb-3 text-xs text-[var(--foreground)]/60">
                Shipped {dateFmt.format(new Date(order.shippedAt))}
                {(() => {
                  const link = trackingLink(
                    order.carrier,
                    order.trackingNumber,
                    order.trackingUrl,
                  );
                  return link ? (
                    <>
                      {" · "}
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[var(--primary)] hover:underline"
                      >
                        Track
                      </a>
                    </>
                  ) : null;
                })()}
              </p>
            )}
            <ShipForm
              orderId={order.id}
              initialCarrier={order.carrier}
              initialTracking={order.trackingNumber}
              initialTrackingUrl={order.trackingUrl}
              shipped={Boolean(order.shippedAt)}
            />
          </Card>
        </aside>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  bold,
  accent,
}: {
  label: string;
  value: string;
  bold?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt
        className={
          bold
            ? "font-bold"
            : accent
              ? "font-semibold text-[var(--primary)]"
              : "text-[var(--foreground)]/60"
        }
      >
        {label}
      </dt>
      <dd
        className={
          bold
            ? "font-black"
            : accent
              ? "font-bold text-[var(--primary)]"
              : "font-semibold"
        }
      >
        {value}
      </dd>
    </div>
  );
}

function Card({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 text-sm">
      <h3 className="mb-2 flex items-center gap-1.5 font-bold">
        {icon}
        {title}
      </h3>
      {children}
    </div>
  );
}
