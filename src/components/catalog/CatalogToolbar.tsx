"use client";

/**
 * CatalogToolbar — facets · search · sort, the one control bar every browse
 * surface wears.
 *
 * Everything it emits is addressed to `params.basePath`, which is what lets the
 * identical bar sit on `/products` and on a collection landing page without
 * either one routing the shopper off its own surface.
 *
 * ── Two chromes, one state ──────────────────────────────────────────────────
 * Both widths ask for a design with the look rail. Desktop keeps a Device
 * pill when the catalog sells more than one kind of product, and a MagSafe
 * pill on phone-case pages. The phone uses those same questions as a short
 * sheet. Characters, themes and colors stay in the rail.
 * The whole stack sticks under the header in the page color. Scrolling down
 * tucks it away; scrolling up brings the search row and the look rail back.
 *
 * One client island owns both chromes so optimistic checkbox state cannot
 * fork when the shopper resizes a tablet.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { buildCatalogHref, type CatalogParams } from "@/lib/catalog/params";
import { cn } from "@/lib/utils";
import {
  CatalogFilters,
  type BrandOption,
  type FacetCounts,
} from "./CatalogFilters";
import { CatalogFilterSheet } from "./CatalogFilterSheet";
import { LookRail } from "./LookRail";
import { CatalogSortSheet, SortMenu, SortTriggerButton } from "./SortMenu";
import { useCatalogFilters } from "./use-catalog-filters";
import { useCollapseOnScrollDown } from "./use-collapse-on-scroll";

/** Matches the height ease below. Overflow stays clipped until this finishes. */
const BAR_REVEAL_MS = 320;
import type { LookCharacter } from "@/lib/catalog/look-rail";

export function CatalogToolbar({
  params,
  brands,
  counts,
  brandsLabel,
  searchPlaceholder = "Search cases…",
  searchLabel = "Search products",
  lockedDevice,
  resultCount,
  characters,
  characterPage,
  flushTop = false,
}: {
  params: CatalogParams;
  brands: BrandOption[];
  counts: FacetCounts;
  brandsLabel?: string;
  searchPlaceholder?: string;
  searchLabel?: string;
  /** Device this surface is already scoped to — hides the Device facet. */
  lockedDevice?: string;
  /** Live result size, shown on the device sheet's apply button. */
  resultCount: number;
  /**
   * Shop All has no title, so the page's top padding would show the ambient
   * wash between the header and this bar. Pull the bar's own background up
   * through that padding.
   */
  flushTop?: boolean;
  /**
   * Character tiles for the look rail, already capped and ordered on the
   * server. Empty hides that segment; themes and colors still render.
   */
  characters: readonly LookCharacter[];
  /**
   * Set on a character landing. The rail marks that character chosen, and a
   * tap opens the sibling's collection instead of filtering this page.
   */
  characterPage?: { current: string; clearHref: string };
}) {
  const model = useCatalogFilters({
    params,
    brands,
    counts,
    brandsLabel,
    lockedDevice,
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const closeFilters = useCallback(() => setFilterOpen(false), []);
  const closeSort = useCallback(() => setSortOpen(false), []);
  // Typing or an open sheet pins the chrome. A downward scroll tucks the
  // search row and the character rail under the header; scrolling up brings
  // both back, even mid-page.
  const barRef = useRef<HTMLDivElement>(null);
  const collapsed = useCollapseOnScrollDown(
    !filterOpen && !sortOpen && !searchFocused,
    barRef,
  );
  // `revealing` stays on from the moment the row closes until the ease-open
  // finishes, so the first open frame is still clipped.
  const [revealing, setRevealing] = useState(false);
  const contentClip = collapsed || revealing;
  useEffect(() => {
    if (collapsed) {
      setRevealing(true);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setRevealing(false);
      return;
    }
    const timer = window.setTimeout(() => setRevealing(false), BAR_REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [collapsed]);

  return (
    <>
      <div
        ref={barRef}
        inert={collapsed}
        onFocusCapture={() => setSearchFocused(true)}
        onBlurCapture={(event) => {
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next)) return;
          setSearchFocused(false);
        }}
        className={cn(
          "sticky top-[var(--storefront-header-h)] z-30 -mx-4 w-[calc(100%+2rem)] min-w-0 bg-background [overflow-anchor:none] sm:-mx-6 sm:w-[calc(100%+3rem)]",
          flushTop && "-mt-4 sm:-mt-6",
          collapsed && "pointer-events-none",
        )}
      >
        {/*
         * Collapse by shrinking this row, never by sliding `top` upward.
         * A negative sticky offset is clipped by the page, and after a
         * scroll down and back up the character rail came back with its
         * top cut off and the product prices showing through.
         */}
        <div
          className="grid w-full min-w-0 transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ gridTemplateRows: collapsed ? "0fr" : "1fr" }}
        >
        <div
          className={cn(
            "min-w-0",
            contentClip ? "min-h-0 overflow-hidden" : "overflow-visible",
          )}
        >
        <div
          className={cn(
            "min-w-0 px-4 pb-1 motion-reduce:!transition-none sm:px-6 lg:pb-2",
            flushTop && "pt-2 sm:pt-2",
            collapsed ? "opacity-0" : "opacity-100",
          )}
          style={{
            transitionProperty: "opacity",
            transitionDuration: collapsed ? "180ms" : "260ms",
            transitionTimingFunction: collapsed
              ? "cubic-bezier(0.4, 0, 1, 1)"
              : "cubic-bezier(0.22, 1, 0.36, 1)",
            transitionDelay: collapsed ? "0ms" : "40ms",
          }}
        >
        <div className="flex min-w-0 items-center gap-3 lg:hidden">
          {(model.deviceFacetVisible || model.compatibilityVisible) && (
            <button
              type="button"
              onClick={() => {
                setSortOpen(false);
                setFilterOpen(true);
              }}
              aria-expanded={filterOpen}
              aria-haspopup="dialog"
              className={cn(
                "flex h-11 shrink-0 items-center rounded-full border px-3.5 text-sm font-bold shadow-sm transition",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2",
                params.device ||
                params.magsafe !== undefined ||
                params.ring ||
                filterOpen
                  ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                  : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]/80",
              )}
            >
              {model.deviceFacetVisible && model.compatibilityVisible
                ? "Filters"
                : model.deviceFacetVisible
                  ? model.deviceTriggerLabel
                  : model.compatibilityLabel}
            </button>
          )}
          <CatalogSearch
            params={params}
            searchPlaceholder={searchPlaceholder}
            searchLabel={searchLabel}
            className="min-w-0"
          />
          <SortTriggerButton
            params={params}
            expanded={sortOpen}
            iconOnly
            className="w-11 flex-none px-0"
            onClick={() => {
              setFilterOpen(false);
              setSortOpen(true);
            }}
          />
        </div>

        <div className="relative z-20 hidden items-center gap-3 lg:flex">
          <CatalogFilters model={model} />
          <CatalogSearch
            params={params}
            searchPlaceholder={searchPlaceholder}
            searchLabel={searchLabel}
            className="w-full max-w-md"
          />
          <SortMenu params={params} />
        </div>

        <LookRail
          model={model}
          characters={characters}
          characterPage={characterPage}
        />
        </div>
        </div>
        </div>
      </div>

      <CatalogFilterSheet
        open={filterOpen}
        onClose={closeFilters}
        model={model}
        resultCount={resultCount}
      />
      <CatalogSortSheet
        open={sortOpen}
        onClose={closeSort}
        params={params}
      />
    </>
  );
}

/**
 * Hidden inputs that carry the non-search facets through the search form.
 *
 * Generated from {@link buildCatalogHref} rather than written out by hand: the
 * form and a link to the same filtered view are then provably the same URL, and
 * adding a facet later can't leave this list quietly behind.
 */
function CatalogSearch({
  params,
  searchPlaceholder,
  searchLabel,
  className,
}: {
  params: CatalogParams;
  searchPlaceholder: string;
  searchLabel: string;
  className?: string;
}) {
  return (
    <form
      action={params.basePath}
      className={cn("relative min-w-0 flex-1", className)}
    >
      <PreservedFacets params={params} />
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--foreground)]/40"
      />
      <input
        type="search"
        name="q"
        defaultValue={params.q ?? ""}
        placeholder={searchPlaceholder}
        aria-label={searchLabel}
        key={params.q ?? ""}
        className="h-11 w-full min-w-0 rounded-full border border-[var(--border)] bg-[var(--card)] pl-10 pr-4 text-sm shadow-sm outline-none transition focus:border-[var(--primary)] lg:h-10"
      />
    </form>
  );
}

function PreservedFacets({ params }: { params: CatalogParams }) {
  const href = buildCatalogHref(params, { q: undefined, page: 1 });
  const query = href.split("?")[1] ?? "";
  return (
    <>
      {[...new URLSearchParams(query).entries()].map(([name, value]) => (
        <input key={`${name}=${value}`} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}
