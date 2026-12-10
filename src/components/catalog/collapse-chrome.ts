/**
 * Decide whether the mobile catalog bar should tuck away.
 *
 * Scroll events are noisy: a finger rest jitters a few pixels, iOS rubber-bands
 * below zero, and the address bar collapsing jumps the scroll offset by a
 * large step that is not a shopper choosing a direction. A downward jump is
 * ignored so the bar does not flicker. An upward jump shows the bar, because
 * that is the shopper coming back.
 *
 * Opening or closing the bar also changes its height. The browser then anchors
 * the scroll position to keep the products still, and that adjustment looks
 * like a scroll in the opposite direction. Without a settle window the bar
 * hides and shows on every frame.
 */
export const CHROME_SCROLL_THRESHOLD = 12;
export const CHROME_TOP_LOCK = 8;
export const CHROME_JUMP = 140;
/** A wheel notch or a stuck bar can sit a few pixels off the header. */
export const CHROME_STUCK_SLOP = 6;
/**
 * Below this scroll offset a large downward step is treated as the mobile
 * address bar resizing. Further down the page, the same step is a shopper
 * on a mouse making room.
 */
export const CHROME_JUMP_HIDE_AFTER = 160;
/** How long a bar-height change keeps owning the scroll position. */
export const CHROME_LAYOUT_SETTLE_MS = 120;

export type CollapseMemory = {
  hidden: boolean;
  acc: number;
  /** Epoch ms. Scroll samples before this are the bar resizing, not a finger. */
  settleUntil: number;
  /** Last measured bar height. `-1` until the first sample. */
  lastHeight: number;
  /**
   * Finger movement that arrived while the bar was resizing. Applied once the
   * height is stable, so a scroll up during the close animation still opens
   * the bar. Layout adjustments are not included.
   */
  pendingDy: number;
};

export type CollapseSample = {
  now: number;
  y: number;
  dy: number;
  height: number;
  /** Viewport top of the bar, or null when it is not mounted. */
  top: number | null;
  /** Sticky offset, the live header height. */
  limit: number;
};

export function stepCollapseChrome(
  hidden: boolean,
  acc: number,
  y: number,
  dy: number,
): { hidden: boolean; acc: number } {
  if (y <= CHROME_TOP_LOCK) return { hidden: false, acc: 0 };
  if (dy === 0) return { hidden, acc };
  // A large step up is the shopper coming back. A large step down near the
  // top is the mobile address bar, so it is ignored. Further down the page a
  // mouse wheel sends the same size step, and that should tuck the bar away.
  if (Math.abs(dy) > CHROME_JUMP) {
    if (dy < 0) return { hidden: false, acc: 0 };
    if (y > CHROME_JUMP_HIDE_AFTER) return { hidden: true, acc: 0 };
    return { hidden, acc: 0 };
  }
  let next = acc;
  if ((dy > 0 && next < 0) || (dy < 0 && next > 0)) next = 0;
  next += dy;
  if (next > CHROME_SCROLL_THRESHOLD) return { hidden: true, acc: 0 };
  if (next < -CHROME_SCROLL_THRESHOLD) return { hidden: false, acc: 0 };
  return { hidden, acc: next };
}

/**
 * One scroll sample, including the layout shift the bar causes itself.
 *
 * A height change, and the moment the bar is told to open or close, starts
 * the settle window. Samples inside that window cannot reverse the decision.
 * A collapsed bar is only a few pixels tall, so its rect is not a reliable
 * "am I stuck?" signal and must not pop the bar back open.
 */
export function advanceCollapse(
  memory: CollapseMemory,
  sample: CollapseSample,
): CollapseMemory {
  let { hidden, settleUntil } = memory;
  const heightChanged =
    memory.lastHeight >= 0 && Math.abs(sample.height - memory.lastHeight) > 0.5;
  if (heightChanged) {
    settleUntil = Math.max(settleUntil, sample.now + CHROME_LAYOUT_SETTLE_MS);
  }
  if (sample.now < settleUntil) {
    return {
      hidden,
      acc: 0,
      settleUntil,
      lastHeight: sample.height,
      // A sample that also changed the bar's height is the browser moving the
      // page, not the finger. Keep only the movement from stable frames.
      pendingDy: heightChanged ? memory.pendingDy : memory.pendingDy + sample.dy,
    };
  }

  const collapsedBox = sample.height < 8;
  const rested = {
    acc: 0,
    settleUntil,
    lastHeight: sample.height,
    pendingDy: 0,
  };
  if (
    hidden &&
    !collapsedBox &&
    sample.top != null &&
    sample.top > sample.limit + CHROME_STUCK_SLOP
  ) {
    return { hidden: false, ...rested };
  }
  if (!hidden && (sample.top == null || sample.top > sample.limit + CHROME_STUCK_SLOP)) {
    return { hidden, ...rested };
  }

  const next = stepCollapseChrome(
    hidden,
    memory.acc,
    sample.y,
    sample.dy + memory.pendingDy,
  );
  if (next.hidden !== hidden) {
    hidden = next.hidden;
    settleUntil = Math.max(settleUntil, sample.now + CHROME_LAYOUT_SETTLE_MS);
  }
  return {
    hidden,
    acc: next.acc,
    settleUntil,
    lastHeight: sample.height,
    pendingDy: 0,
  };
}
