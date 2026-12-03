import Link from "next/link";
import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import {
  STATIONERY_NEXT,
  STATIONERY_PATH,
  deviceBrowseHref,
  findDevice,
} from "@/lib/catalog/devices";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd } from "@/lib/seo";

const INTRO =
  "Sticker sheets, and notebooks and pens as they arrive. These are not cut for a phone. Cases stay with the device they fit.";

export const metadata: Metadata = {
  title: "Stationery",
  description: INTRO,
  alternates: { canonical: STATIONERY_PATH },
};

export default function StationeryPage() {
  const stickers = findDevice("stickers");
  const lines = [
    ...(stickers
      ? [
          {
            id: stickers.id,
            label: stickers.label,
            detail:
              "Clear character sheets for a phone case, laptop, tumbler or journal.",
            href: deviceBrowseHref(stickers),
            soon: false,
          },
        ]
      : []),
    ...STATIONERY_NEXT.map((line) => ({
      id: line.id,
      label: line.label,
      detail: line.detail,
      href: null as string | null,
      soon: true,
    })),
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", url: "/" },
          { name: "Stationery", url: STATIONERY_PATH },
        ])}
      />
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1 text-xs text-[var(--foreground)]/55"
      >
        <Link href="/" className="hover:text-[var(--primary)]">
          Home
        </Link>
        <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span aria-current="page" className="font-semibold text-[var(--foreground)]">
          Stationery
        </span>
      </nav>
      <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
        Stationery
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--foreground)]/70 sm:text-base">
        {INTRO}
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-3">
        {lines.map((line) => {
          const body = (
            <>
              <span className="flex items-center justify-between gap-3">
                <span className="text-lg font-black">{line.label}</span>
                {line.soon && (
                  <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[var(--foreground)]/45">
                    Soon
                  </span>
                )}
              </span>
              <span className="mt-2 block text-sm leading-relaxed text-[var(--foreground)]/65">
                {line.detail}
              </span>
            </>
          );
          return (
            <li key={line.id}>
              {line.href ? (
                <Link
                  href={line.href}
                  className="flex h-full flex-col rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 transition hover:border-[var(--primary)]"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex h-full flex-col rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5">
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
