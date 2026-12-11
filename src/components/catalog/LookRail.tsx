"use client";

/**
 * LookRail — the design browser on every catalog grid.
 *
 * Characters, themes and colors are the reason someone is on this page. They
 * used to live only inside the filter sheet. One horizontal strip writes the
 * same URL the sheet writes: one tap, one look, and a second tap clears it.
 * Combining several of the same facet stays in the sheet.
 *
 * The character list is computed on the server ({@link lookCharacters}) so
 * this island does not import the taxonomy seed. Rail crops are lazy and low
 * priority — the first product photo remains the thing the browser fetches
 * first. Resting on a tile prefetches that grid; a sweep does not, because
 * each prefetch is a live catalog read.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowDownAZ, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { COLOR_FAMILIES } from "@/lib/catalog/colors";
import { MOTIF_FAMILIES } from "@/lib/catalog/motifs";
import { COLLECTION_COVER_SLUGS } from "@/lib/brand/collection-covers";
import { collectionRailSrc } from "@/lib/brand/collection-rail";
import {
  activeLookSegment,
  lookSegments,
  nextLookSelection,
  orderByLabel,
  railScrollLeft,
  stockedFamilies,
  type LookCharacter,
  type LookSegmentId,
} from "@/lib/catalog/look-rail";
import { buildCatalogHref } from "@/lib/catalog/params";
import { cn } from "@/lib/utils";
import { ColorSwatch } from "./ColorSwatch";
import { MotifMark } from "./MotifMark";
import type { CatalogFilterModel } from "./use-catalog-filters";

const SEGMENT_LABEL: Record<LookSegmentId, string> = {
  characters: "Characters",
  themes: "Themes",
  colors: "Colors",
};

export function LookRail({
  model,
  characters,
  characterPage,
}: {
  model: CatalogFilterModel;
  characters: readonly LookCharacter[];
  /** Character landing: this slug stays chosen, and taps open collection pages. */
  characterPage?: { current: string; clearHref: string };
}) {
  const router = useRouter();
  const { params, counts, selectedBrands, selectedColors, selectedMotifs, navigate } =
    model;
  const [picked, setPicked] = useState<LookSegmentId | null>(null);
  const [alphabetical, setAlphabetical] = useState(false);
  const themes = orderByLabel(
    stockedFamilies(MOTIF_FAMILIES, counts.motifs, selectedMotifs),
    (family) => family.label,
    alphabetical,
  );
  const colors = orderByLabel(
    stockedFamilies(COLOR_FAMILIES, counts.colors, selectedColors),
    (family) => family.label,
    alphabetical,
  );
  const orderedCharacters = orderByLabel(
    characters,
    (tile) => tile.name,
    alphabetical,
  );
  const segments = lookSegments({
    characters: characters.length,
    themes: themes.length,
    colors: colors.length,
  });
  const segment = activeLookSegment(segments, picked, {
    brands: selectedBrands.length + (characterPage ? 1 : 0),
    motifs: selectedMotifs.length,
    colors: selectedColors.length,
  });

  const baseId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: true });

  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 8;
    const right = max > 8 && el.scrollLeft < max - 8;
    setEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  }, []);

  useEffect(() => {
    measure();
    const el = scrollerRef.current;
    if (!el) return;
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);

    // A mouse can drag the row. Touch already pans it. A small press still
    // clicks a character; a real drag does not.
    let drag: { id: number; x: number; left: number; moved: boolean } | null = null;
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      // Do not capture yet. Capturing on the press retargets the click to
      // this row, so a character tile never receives it.
      drag = { id: event.pointerId, x: event.clientX, left: el.scrollLeft, moved: false };
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      if (!drag.moved) {
        drag.moved = true;
        try {
          el.setPointerCapture(event.pointerId);
        } catch {
          // The pointer can already be released. The drag still follows the cursor.
        }
        el.classList.add("cursor-grabbing", "snap-none");
      }
      el.scrollLeft = drag.left - dx;
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      const moved = drag.moved;
      drag = null;
      el.classList.remove("cursor-grabbing", "snap-none");
      if (!moved) return;
      const blockClick = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      el.addEventListener("click", blockClick, { capture: true, once: true });
    };
    const blockDrag = (event: DragEvent) => event.preventDefault();
    // A vertical wheel over this row must scroll the page. Otherwise the
    // row swallows it after a sideways browse, and the filter bar never hides.
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const dy =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * window.innerHeight
            : event.deltaY;
      window.scrollBy({ top: dy, left: 0 });
    };

    observer.observe(el);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("dragstart", blockDrag);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("scroll", measure);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("dragstart", blockDrag);
      el.removeEventListener("wheel", onWheel);
      observer.disconnect();
    };
  }, [measure, segment, characters.length, themes.length, colors.length]);

  const selectionKey = `${segment}:${selectedBrands.join(",")}|${selectedMotifs.join(",")}|${selectedColors.join(",")}`;
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root) return;
    const pressed = root.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!pressed) {
      root.scrollTo({ left: 0 });
      return;
    }
    const next = railScrollLeft({
      scrollLeft: root.scrollLeft,
      clientWidth: root.clientWidth,
      itemLeft: pressed.offsetLeft,
      itemWidth: pressed.offsetWidth,
    });
    if (next == null) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.scrollTo({ left: next, behavior: reduce ? "auto" : "smooth" });
  }, [selectionKey, alphabetical, segment]);

  const prefetchTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(prefetchTimer.current), []);
  const prefetch = useCallback(
    (
      overrides: { brands?: string[]; colors?: string[]; motifs?: string[] },
      immediate = false,
    ) => {
      window.clearTimeout(prefetchTimer.current);
      const href = buildCatalogHref(params, overrides);
      if (immediate) {
        router.prefetch(href);
        return;
      }
      prefetchTimer.current = window.setTimeout(() => {
        router.prefetch(href);
      }, 200);
    },
    [params, router],
  );

  if (!segment) return null;

  function characterHref(slug: string): string {
    if (!characterPage) return buildCatalogHref(params, { brands: [slug] });
    if (slug === characterPage.current) return characterPage.clearHref;
    return buildCatalogHref({
      ...params,
      basePath: `/collections/${slug}`,
      brands: [],
      page: 1,
    });
  }

  function openCharacter(slug: string) {
    if (!characterPage) {
      navigate({ brands: nextLookSelection(selectedBrands, slug) });
      return;
    }
    router.push(characterHref(slug));
  }

  function page(dir: 1 | -1) {
    const el = scrollerRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: dir * Math.round(el.clientWidth * 0.8),
      behavior: reduce ? "auto" : "smooth",
    });
  }

  function onTabKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const index = segments.indexOf(segment!);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % segments.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + segments.length) % segments.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = segments.length - 1;
    else return;
    event.preventDefault();
    const id = segments[next]!;
    setPicked(id);
    document.getElementById(`${baseId}-${id}`)?.focus();
  }

  return (
    <div className="mt-1.5 min-w-0 lg:mt-2">
      {segments.length > 1 && (
        <div
          role="tablist"
          aria-label="Browse by design"
          onKeyDown={onTabKey}
          className="flex w-fit max-w-full gap-2.5 lg:gap-3"
        >
          {segments.map((id) => {
            const selected = id === segment;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`${baseId}-${id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => {
                  if (selected) setAlphabetical((on) => !on);
                  else setPicked(id);
                }}
                aria-label={
                  selected
                    ? alphabetical
                      ? `${SEGMENT_LABEL[id]}, sorted A to Z. Show the shop order.`
                      : `${SEGMENT_LABEL[id]}. Sort A to Z.`
                    : undefined
                }
                className={cn(
                  "relative h-8 text-[13px] font-extrabold transition motion-reduce:transition-none",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2",
                  selected
                    ? "text-[var(--foreground)]"
                    : "text-[var(--foreground)]/45 hover:text-[var(--foreground)]",
                )}
              >
                <span className="inline-flex items-center gap-1">
                  {SEGMENT_LABEL[id]}
                  {selected && (
                    <span
                      aria-hidden
                      className={cn(
                        "grid h-5 w-5 place-items-center rounded-full",
                        alphabetical
                          ? "bg-[var(--primary)] text-white"
                          : "bg-[var(--primary-soft)] text-[var(--primary)]",
                      )}
                    >
                      <ArrowDownAZ className="h-3 w-3" />
                    </span>
                  )}
                </span>
                {selected && (
                  <span
                    aria-hidden
                    className="absolute inset-x-0 bottom-0.5 h-0.5 rounded-full bg-[var(--primary)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="relative mt-1 min-w-0 lg:mt-1.5">
        {edges.left && (
          <RailArrow
            side="left"
            square={segment === "themes"}
            onClick={() => page(-1)}
          />
        )}
        {edges.right && (
          <RailArrow
            side="right"
            square={segment === "themes"}
            onClick={() => page(1)}
          />
        )}
        <div
          ref={scrollerRef}
          id={`${baseId}-panel`}
          role="tabpanel"
          aria-labelledby={
            segments.length > 1 ? `${baseId}-${segment}` : undefined
          }
          aria-label={segments.length > 1 ? undefined : SEGMENT_LABEL[segment]}
          aria-busy={model.isPending}
          onMouseLeave={() => window.clearTimeout(prefetchTimer.current)}
          className="relative -mx-4 flex w-[calc(100%+2rem)] min-w-0 snap-x snap-proximity gap-2 overflow-x-auto overflow-y-hidden [overscroll-behavior-x:contain] scroll-px-4 px-4 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] sm:-mx-6 sm:w-[calc(100%+3rem)] sm:scroll-px-6 sm:px-6 lg:mx-0 lg:w-full lg:cursor-grab lg:scroll-px-0 lg:select-none lg:gap-3 lg:px-0 [&::-webkit-scrollbar]:hidden"
        >
          {segment === "characters" &&
            orderedCharacters.map((tile) => {
              const pressed =
                selectedBrands.includes(tile.slug) ||
                tile.slug === characterPage?.current;
              return (
                <LookTile
                  key={tile.slug}
                  label={tile.name}
                  count={tile.count}
                  pressed={pressed}
                  onIntent={() => {
                    if (characterPage) {
                      router.prefetch(characterHref(tile.slug));
                      return;
                    }
                    prefetch({
                      brands: nextLookSelection(selectedBrands, tile.slug),
                    });
                  }}
                  onPress={() => {
                    if (characterPage) {
                      router.prefetch(characterHref(tile.slug));
                      return;
                    }
                    prefetch(
                      {
                        brands: nextLookSelection(selectedBrands, tile.slug),
                      },
                      true,
                    );
                  }}
                  onSelect={() => openCharacter(tile.slug)}
                >
                  <CharacterFace tile={tile} pressed={pressed} />
                </LookTile>
              );
            })}

          {segment === "themes" &&
            themes.map((family) => {
              const pressed = selectedMotifs.includes(family.slug);
              const count = counts.motifs[family.slug] ?? 0;
              return (
                <LookTile
                  key={family.slug}
                  label={family.label}
                  count={count}
                  pressed={pressed}
                  onIntent={() =>
                    prefetch({
                      motifs: nextLookSelection(selectedMotifs, family.slug),
                    })
                  }
                  onPress={() =>
                    prefetch(
                      {
                        motifs: nextLookSelection(selectedMotifs, family.slug),
                      },
                      true,
                    )
                  }
                  onSelect={() =>
                    navigate({
                      motifs: nextLookSelection(selectedMotifs, family.slug),
                    })
                  }
                >
                    <MotifMark
                      family={family}
                      size="lg"
                      className={cn(
                        "border",
                        pressed
                          ? "border-[var(--primary)] ring-2 ring-[var(--primary)]"
                          : "border-black/10",
                      )}
                    />
                </LookTile>
              );
            })}

          {segment === "colors" &&
            colors.map((family) => {
              const pressed = selectedColors.includes(family.slug);
              const count = counts.colors[family.slug] ?? 0;
              return (
                <LookTile
                  key={family.slug}
                  label={family.label}
                  count={count}
                  pressed={pressed}
                  onIntent={() =>
                    prefetch({
                      colors: nextLookSelection(selectedColors, family.slug),
                    })
                  }
                  onPress={() =>
                    prefetch(
                      {
                        colors: nextLookSelection(selectedColors, family.slug),
                      },
                      true,
                    )
                  }
                  onSelect={() =>
                    navigate({
                      colors: nextLookSelection(selectedColors, family.slug),
                    })
                  }
                >
                  <ColorSwatch
                    family={family}
                    size="lg"
                    className={cn(
                      "block aspect-video h-auto w-full rounded-xl border border-black/10",
                      pressed && "border-[var(--primary)] ring-2 ring-[var(--primary)]",
                    )}
                  />
                </LookTile>
              );
            })}
        </div>
      </div>
    </div>
  );
}

function LookTile({
  label,
  count,
  pressed,
  onSelect,
  onIntent,
  onPress,
  children,
}: {
  label: string;
  count: number;
  pressed: boolean;
  onSelect: () => void;
  onIntent: () => void;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={
        count > 0
          ? `${label}, ${count.toLocaleString("en-US")} ${count === 1 ? "product" : "products"}`
          : label
      }
      onClick={onSelect}
      onMouseEnter={onIntent}
      onFocus={onIntent}
      onPointerDown={onPress}
      className={cn(
        "flex w-16 shrink-0 snap-start flex-col items-center gap-1 rounded-2xl lg:w-[6.75rem] lg:gap-1.5",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2",
        "motion-reduce:transition-none",
      )}
    >
      {children}
      <span
        className={cn(
          "w-full truncate text-center text-[11px] font-bold leading-tight lg:text-xs",
          pressed ? "text-[var(--primary)]" : "text-[var(--foreground)]/80",
        )}
      >
        {label}
      </span>
    </button>
  );
}

function CharacterFace({
  tile,
  pressed,
}: {
  tile: LookCharacter;
  pressed: boolean;
}) {
  const hasCover = COLLECTION_COVER_SLUGS.has(tile.slug);
  const accent = tile.accentColor ?? "#ff3ea5";
  return (
    <span
      className={cn(
        "relative block aspect-video w-full overflow-hidden rounded-xl border bg-[var(--card)]",
        pressed
          ? "border-[var(--primary)] ring-2 ring-[var(--primary)]"
          : "border-black/10",
      )}
      style={
        hasCover
          ? undefined
          : {
              background: `linear-gradient(155deg, ${accent}55 0%, #ffffff 78%)`,
            }
      }
    >
      {hasCover ? (
        <Image
          src={collectionRailSrc(tile.slug)}
          alt=""
          fill
          sizes="(min-width: 1024px) 108px, 80px"
          quality={75}
          fetchPriority="low"
          className="object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="grid h-full place-items-center text-lg leading-none"
        >
          {tile.icon ?? tile.name.slice(0, 1)}
        </span>
      )}
      {pressed && (
        <span
          aria-hidden
          className="absolute right-1 top-1 z-10 grid h-4 w-4 place-items-center rounded-full bg-[var(--primary)] text-white shadow-sm"
        >
          <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
        </span>
      )}
    </span>
  );
}

function RailArrow({
  side,
  square = false,
  onClick,
}: {
  side: "left" | "right";
  /** Theme stickers are square, so the arrow sits on their middle. */
  square?: boolean;
  onClick: () => void;
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Scroll designs left" : "Scroll designs right"}
      className={cn(
        "absolute z-10 grid size-9 place-items-center rounded-full",
        "bg-white/35 text-[var(--foreground)]/45 backdrop-blur-[2px]",
        "transition hover:bg-white/70 hover:text-[var(--foreground)]/80",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
        square ? "top-6 lg:top-9" : "top-1.5 lg:top-3.5",
        side === "left" ? "-left-1 lg:left-0" : "-right-1 lg:right-0",
      )}
    >
      <Icon aria-hidden className="h-3.5 w-3.5" strokeWidth={2.2} />
    </button>
  );
}
