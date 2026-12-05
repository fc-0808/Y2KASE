/**
 * iPhone Duo cases — the foldable's own line.
 *
 * The numbered iPhone cases do not fit this mould, so Duo is not a value on
 * the iPhone Model axis. It is its own product type and its own device
 * section. The Style axis is the same six bundles, at Duo prices.
 */
import {
  DEFAULT_STYLE,
  STYLES,
  STYLE_OPTION_NAME,
  getBasePrice,
  getStylePrice,
} from "@/lib/pricing";
import type { ProductTypeConfig } from "../types";

const DUO = "iphone_duo_case";

export const iphoneDuoCaseType: ProductTypeConfig = {
  id: DUO,
  label: "iPhone Duo Case",
  description:
    "Cases cut for iPhone Duo only. Same style bundles as an iPhone case, at the Duo price list. Not a fit on the numbered iPhone listings.",
  enabled: true,
  noun: "Case",
  options: [
    { name: STYLE_OPTION_NAME, values: [...STYLES], role: "price" },
  ],
  mediaTagAxis: STYLE_OPTION_NAME,
  getBasePrice: (currency) => getBasePrice(currency, DUO),
  getPriceFromOptions: (selected, currency) =>
    getStylePrice(
      selected[STYLE_OPTION_NAME] ?? DEFAULT_STYLE,
      currency,
      DUO,
    ),
};
