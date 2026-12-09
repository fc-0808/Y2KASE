"use client";

import { useEffect, useState, type RefObject } from "react";
import { stepCollapseChrome } from "./collapse-chrome";

function headerHeight(): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--storefront-header-h")
    .trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  if (raw.endsWith("rem")) {
    return value * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  }
  return value;
}

/**
 * Hide a sticky catalog bar after a downward scroll, and show it again on the
 * way up. `enabled` is false while the shopper is typing or a sheet is open,
 * which pins the bar in view.
 *
 * The bar only tucks away once it is stuck under the header. Hiding it while
 * it is still in normal flow would leave a blank gap above the products.
 *
 * The listener is passive and the React update fires only when the boolean
 * changes, so a long scroll does not re-render the catalog on every frame.
 */
export function useCollapseOnScrollDown(
  enabled: boolean,
  anchor: RefObject<HTMLElement | null>,
): boolean {
  const [collapsed, setCollapsed] = useState(false);
  const [tracked, setTracked] = useState(enabled);
  if (enabled !== tracked) {
    setTracked(enabled);
    if (!enabled) setCollapsed(false);
  }

  useEffect(() => {
    const el = anchor.current;
    const header = document.querySelector<HTMLElement>("[data-storefront-header]");
    if (!el && !header) return;
    const root = document.documentElement;
    const publish = () => {
      if (el) root.style.setProperty("--catalog-bar-h", `${el.offsetHeight}px`);
      // The token is a guess. A wrapped announcement makes the real header
      // taller, and a short offset slides the filter rail up under it.
      if (header) {
        root.style.setProperty("--storefront-header-h", `${header.offsetHeight}px`);
      }
    };
    publish();
    const observer = new ResizeObserver(publish);
    if (el) observer.observe(el);
    if (header) observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--catalog-bar-h");
      root.style.removeProperty("--storefront-header-h");
    };
  }, [anchor]);

  useEffect(() => {
    if (!enabled) return;

    let acc = 0;
    let hidden = false;
    let last = window.scrollY;
    let frame = 0;

    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      const dy = y - last;
      last = y;
      const limit = headerHeight();
      const top = anchor.current?.getBoundingClientRect().top;
      // The bar has scrolled back into normal flow. A translate used to
      // break sticky here, so it stayed off-screen after the shopper
      // scrolled up. If it is no longer stuck, it must be visible.
      if (hidden && top != null && top > limit + 1) {
        acc = 0;
        hidden = false;
        setCollapsed(false);
        return;
      }
      if (!hidden && (top == null || top > limit + 1)) {
        acc = 0;
        return;
      }
      const next = stepCollapseChrome(hidden, acc, y, dy);
      acc = next.acc;
      if (next.hidden === hidden) return;
      hidden = next.hidden;
      setCollapsed(hidden);
    };

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(apply);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [anchor, enabled]);

  return collapsed;
}
