import type { Metadata } from "next";
import {
  BrowseLanding,
  browseMetadata,
  browseStaticParams,
} from "../../devices/[slug]/page";
import type { CatalogSearchParams } from "@/lib/catalog/params";

/** Same catalog landing as a device page, under /stationery instead. */
export const dynamic = "force-dynamic";
export const dynamicParams = false;

export function generateStaticParams() {
  return browseStaticParams("stationery");
}

export function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<CatalogSearchParams>;
}): Promise<Metadata> {
  return browseMetadata("stationery", params, searchParams);
}

export default function StationeryLinePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<CatalogSearchParams>;
}) {
  return (
    <BrowseLanding
      expectedRoot="stationery"
      params={params}
      searchParams={searchParams}
    />
  );
}
