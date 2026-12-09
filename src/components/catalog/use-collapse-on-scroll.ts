"use client";

import { useEffect, useState, type RefObject } from "react";
import { advanceCollapse, type CollapseMemory } from "./collapse-chrome";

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
 *
 * While the bar's height is changing, scroll anchoring moves `scrollY` the
 * other way. Those samples are ignored, and anchoring is switched off, so the
 * bar cannot open and close on every frame.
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
    const header = document.querySelector<HTMLElement>("[data-storefront-header]");
    if (!header) return;
    const root = document.documentElement;
    let headerHeightPx = "";
    // The catalog bar used to be observed too. Its open/close animation then
    // rewrote a CSS variable on every frame, which kept invalidating layout.
    const publish = () => {
      // The token is a guess. A wrapped announcement makes the real header
      // taller, and a short offset slides the filter rail up under it.
      const next = `${header.offsetHeight}px`;
      if (next === headerHeightPx) return;
      headerHeightPx = next;
      root.style.setProperty("--storefront-header-h", next);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--storefront-header-h");
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let memory: CollapseMemory = {
      hidden: false,
      acc: 0,
      settleUntil: 0,
      lastHeight: -1,
      pendingDy: 0,
    };
    let last = window.scrollY;
    let frame = 0;
    let settleTimer = 0;
    let anchorSuppressed = false;
    const root = document.documentElement;

    const syncAnchor = (now: number) => {
      const suppress = now < memory.settleUntil;
      if (suppress === anchorSuppressed) return;
      anchorSuppressed = suppress;
      if (suppress) root.style.setProperty("overflow-anchor", "none");
      else root.style.removeProperty("overflow-anchor");
    };

    const scheduleSettle = () => {
      if (settleTimer) return;
      const delay = Math.max(0, memory.settleUntil - performance.now());
      settleTimer = window.setTimeout(() => {
        settleTimer = 0;
        apply();
      }, delay);
    };

    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      const dy = y - last;
      last = y;
      const node = anchor.current;
      const top = node ? node.getBoundingClientRect().top : null;
      const next = advanceCollapse(memory, {
        now: performance.now(),
        y,
        dy,
        height: node?.offsetHeight ?? 0,
        top,
        limit: headerHeight(),
      });
      const changed = next.hidden !== memory.hidden;
      memory = next;
      syncAnchor(performance.now());
      if (performance.now() < memory.settleUntil) scheduleSettle();
      if (changed) setCollapsed(memory.hidden);
    };

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(apply);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      if (settleTimer) window.clearTimeout(settleTimer);
      if (anchorSuppressed) root.style.removeProperty("overflow-anchor");
    };
  }, [anchor, enabled]);

  return collapsed;
}
