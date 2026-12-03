"use client";

import { useEffect } from "react";

/**
 * iPhone Safari can leave the visual viewport shifted down after the address
 * bar collapses and returns. `window.scrollY` is already 0, so the shopper
 * cannot scroll any higher, and the sticky header covers the top of the
 * product photo. Nudging the scroll position makes Safari recompute that
 * offset and brings the top of the page back into reach.
 */
export function IosScrollTop() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    if (!window.matchMedia("(pointer: coarse)").matches) return;

    let frame = 0;
    let correcting = false;

    const correct = () => {
      frame = 0;
      if (correcting) return;
      if (window.scrollY > 2 || viewport.offsetTop < 1) return;
      correcting = true;
      window.scrollTo(0, 1);
      requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        correcting = false;
      });
    };

    const schedule = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(correct);
    };

    viewport.addEventListener("scroll", schedule, { passive: true });
    viewport.addEventListener("resize", schedule, { passive: true });
    return () => {
      viewport.removeEventListener("scroll", schedule);
      viewport.removeEventListener("resize", schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
