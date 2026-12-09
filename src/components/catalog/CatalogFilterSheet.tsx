"use client";

/**
 * Phone refine sheet.
 *
 * Characters, themes and colors live in the look rail. What remains is the
 * device question, on a page that sells more than one kind of product, and
 * MagSafe, on a page of phone cases. An iPhone landing has no device choice,
 * so this sheet is just MagSafe or not.
 */

import { browseRootOf, deviceFilterLabel } from "@/lib/catalog/devices";
import { CatalogBottomSheet } from "./CatalogBottomSheet";
import { MagSafeOptions } from "./CatalogFilters";
import { OptionRow } from "./facet-ui";
import { DeviceGlyph } from "@/components/brand/DeviceGlyph";
import type { CatalogFilterModel } from "./use-catalog-filters";

export function CatalogFilterSheet({
  open,
  onClose,
  model,
  resultCount,
}: {
  open: boolean;
  onClose: () => void;
  model: CatalogFilterModel;
  resultCount: number;
}) {
  const {
    params,
    isPending,
    deviceFacetVisible,
    deviceOptions,
    deviceTotal,
    deviceCounts,
    compatibilityVisible,
    selectDevice,
  } = model;

  if (!deviceFacetVisible && !compatibilityVisible) return null;

  const both = deviceFacetVisible && compatibilityVisible;

  function choose(device: string | undefined) {
    selectDevice(device);
    onClose();
  }

  return (
    <CatalogBottomSheet
      open={open}
      onClose={onClose}
      title={both ? "Filters" : compatibilityVisible ? "MagSafe" : "Device"}
      footer={
        <button
          type="button"
          onClick={onClose}
          aria-busy={isPending}
          className="btn-candy min-h-12 w-full px-4 text-sm"
        >
          {resultCount === 0
            ? "No products"
            : `Show ${resultCount.toLocaleString("en-US")} product${resultCount === 1 ? "" : "s"}`}
        </button>
      }
    >
      {deviceFacetVisible && (
        <div className="px-1 pb-2">
          {both && (
            <p className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wide text-[var(--foreground)]/45">
              {model.mixesLines ? "Category" : "Device"}
            </p>
          )}
          <fieldset>
          <legend className="sr-only">
            {model.mixesLines ? "Category" : "Device"}
          </legend>
          <OptionRow
            type="radio"
            name="filter-sheet-device"
            label={model.mixesLines ? "All" : "All devices"}
            count={deviceTotal}
            checked={params.device === undefined}
            onSelect={() => choose(undefined)}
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
                  name="filter-sheet-device"
                  label={deviceFilterLabel(device.id)}
                  count={count}
                  checked={checked}
                  disabled={count === 0 && !checked}
                  onSelect={() => choose(device.id)}
                  swatch={<DeviceGlyph id={device.id} fallback={device.icon} />}
                />
              </div>
            );
          })}
          </fieldset>
        </div>
      )}
      {compatibilityVisible && (
        <div className="px-1 pb-2">
          {both && (
            <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wide text-[var(--foreground)]/45">
              MagSafe
            </p>
          )}
          <MagSafeOptions
            model={model}
            name="filter-sheet-compatibility"
            onChoose={onClose}
          />
        </div>
      )}
    </CatalogBottomSheet>
  );
}
