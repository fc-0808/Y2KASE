"use client";

/**
 * CatalogFilters — the desktop Device and MagSafe controls.
 *
 * Characters, themes and colors live in the look rail. MagSafe does not: it
 * is a charger question, not a picture, so it stays a dropdown beside Device.
 * Device itself only appears when this surface sells more than one kind of
 * product. A page that is already iPhone cases does not ask "which device?"
 * and still asks "MagSafe or not?"
 */

import { useEffect, useId, useRef, useState } from "react";
import { browseRootOf, deviceFilterLabel } from "@/lib/catalog/devices";
import { MAGSAFE_FACETS } from "@/lib/catalog/magsafe";
import type { CatalogFilterModel } from "./use-catalog-filters";
import { FacetPanel, FacetTrigger, OptionRow } from "./facet-ui";
import { CompatibilityGlyph, DeviceGlyph } from "@/components/brand/DeviceGlyph";

export type { BrandOption } from "./brand-options";
export type { FacetCounts } from "./use-catalog-filters";

type OpenFacet = "device" | "compatibility" | null;

export function CatalogFilters({ model }: { model: CatalogFilterModel }) {
  const {
    params,
    isPending,
    deviceFacetVisible,
    deviceTriggerLabel,
    mixesLines,
    deviceOptions,
    deviceTotal,
    deviceCounts,
    compatibilityVisible,
    compatibilityLabel,
    selectDevice,
  } = model;

  const [open, setOpen] = useState<OpenFacet>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(null);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!deviceFacetVisible && !compatibilityVisible) return null;

  const groupLabel =
    deviceFacetVisible && compatibilityVisible
      ? "Filter products"
      : deviceFacetVisible
        ? mixesLines
          ? "Filter by category"
          : "Filter by device"
        : "Filter by MagSafe";

  return (
    <div
      ref={rootRef}
      className="hidden shrink-0 items-center gap-2 lg:flex"
      role="group"
      aria-label={groupLabel}
    >
      {deviceFacetVisible && (
        <div className="relative">
          <FacetTrigger
            panelId={`${panelId}-device`}
            label={deviceTriggerLabel}
            active={Boolean(params.device)}
            expanded={open === "device"}
            onToggle={() => setOpen(open === "device" ? null : "device")}
          />
          {open === "device" && (
            <FacetPanel id={`${panelId}-device`} busy={isPending}>
              <fieldset>
                <legend className="sr-only">
                  {mixesLines ? "Category" : "Device"}
                </legend>
                <OptionRow
                  type="radio"
                  name={`${panelId}-device`}
                  label={mixesLines ? "All" : "All devices"}
                  count={deviceTotal}
                  checked={params.device === undefined}
                  onSelect={() => {
                    setOpen(null);
                    selectDevice(undefined);
                  }}
                />
                {deviceOptions.map((device, index) => {
                  const count = deviceCounts[device.id] ?? 0;
                  const checked = params.device === device.id;
                  const stationery = browseRootOf(device) === "stationery";
                  const previous = index > 0 ? deviceOptions[index - 1] : undefined;
                  const heading =
                    stationery &&
                    (!previous || browseRootOf(previous) !== "stationery");
                  return (
                    <div key={device.id}>
                      {heading && (
                        <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wide text-[var(--foreground)]/45">
                          Stationery
                        </p>
                      )}
                      <OptionRow
                        type="radio"
                        name={`${panelId}-device`}
                        label={deviceFilterLabel(device.id)}
                        count={count}
                        checked={checked}
                        disabled={count === 0 && !checked}
                        onSelect={() => {
                          setOpen(null);
                          selectDevice(device.id);
                        }}
                        swatch={
                          <DeviceGlyph id={device.id} fallback={device.icon} />
                        }
                      />
                    </div>
                  );
                })}
              </fieldset>
            </FacetPanel>
          )}
        </div>
      )}

      {compatibilityVisible && (
        <div className="relative">
          <FacetTrigger
            panelId={`${panelId}-compatibility`}
            label={compatibilityLabel}
            active={params.magsafe !== undefined || params.ring === true}
            expanded={open === "compatibility"}
            onToggle={() =>
              setOpen(open === "compatibility" ? null : "compatibility")
            }
          />
          {open === "compatibility" && (
            <FacetPanel id={`${panelId}-compatibility`} busy={isPending}>
              <MagSafeOptions
                model={model}
                name={`${panelId}-compatibility`}
                onChoose={() => setOpen(null)}
              />
            </FacetPanel>
          )}
        </div>
      )}
    </div>
  );
}

/** MagSafe / Non-MagSafe / all. Shared by the desktop pill and the phone sheet. */
export function MagSafeOptions({
  model,
  name,
  onChoose,
}: {
  model: CatalogFilterModel;
  name: string;
  onChoose?: () => void;
}) {
  const { params, counts, selectCompatibility, selectRing } = model;
  const total = counts.magsafe.on + counts.magsafe.off;
  const ringCount = counts.magsafe.ring ?? 0;
  const ringOn = params.ring === true;

  function choose(magsafe: boolean | undefined) {
    selectCompatibility(magsafe);
    onChoose?.();
  }

  function chooseRing() {
    selectRing();
    onChoose?.();
  }

  return (
    <fieldset>
      <legend className="sr-only">MagSafe</legend>
      <OptionRow
        type="radio"
        name={name}
        label="All cases"
        count={total}
        checked={params.magsafe === undefined && !ringOn}
        onSelect={() => choose(undefined)}
      />
      {MAGSAFE_FACETS.map((facet) => {
        const count = facet.magsafe ? counts.magsafe.on : counts.magsafe.off;
        const checked = !ringOn && params.magsafe === facet.magsafe;
        return (
          <OptionRow
            key={facet.id}
            type="radio"
            name={name}
            label={facet.label}
            count={count}
            checked={checked}
            disabled={count === 0 && !checked}
            onSelect={() => choose(facet.magsafe)}
            swatch={
              <CompatibilityGlyph kind={facet.magsafe ? "magsafe" : "plain"} />
            }
          />
        );
      })}
      <OptionRow
        type="radio"
        name={name}
        label="Ring grip"
        count={ringCount}
        checked={ringOn}
        disabled={ringCount === 0 && !ringOn}
        onSelect={chooseRing}
        swatch={<CompatibilityGlyph kind="ring" />}
      />
    </fieldset>
  );
}
