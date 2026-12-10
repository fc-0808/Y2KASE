import assert from "node:assert/strict";
import {
  advanceCollapse,
  CHROME_JUMP_HIDE_AFTER,
  CHROME_LAYOUT_SETTLE_MS,
  CHROME_STUCK_SLOP,
  stepCollapseChrome,
  type CollapseMemory,
} from "../src/components/catalog/collapse-chrome";

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ok ${name}`);
}

test("stays open at the top of the page", () => {
  const next = stepCollapseChrome(true, 40, 0, 20);
  assert.equal(next.hidden, false);
  assert.equal(next.acc, 0);
});

test("a small downward jitter does not hide the bar", () => {
  const next = stepCollapseChrome(false, 0, 200, 4);
  assert.equal(next.hidden, false);
  assert.equal(next.acc, 4);
});

test("a sustained downward scroll hides the bar", () => {
  let state = stepCollapseChrome(false, 0, 200, 8);
  state = stepCollapseChrome(state.hidden, state.acc, 208, 8);
  assert.equal(state.hidden, true);
});

test("scrolling back up shows the bar again", () => {
  let state = stepCollapseChrome(true, 0, 400, -8);
  state = stepCollapseChrome(state.hidden, state.acc, 392, -8);
  assert.equal(state.hidden, false);
});

test("reversing direction resets the accumulator", () => {
  const next = stepCollapseChrome(false, 10, 200, -3);
  assert.equal(next.hidden, false);
  assert.equal(next.acc, -3);
});

test("an address-bar jump downward does not hide the bar", () => {
  const next = stepCollapseChrome(false, 10, 80, 200);
  assert.equal(next.hidden, false);
  assert.equal(next.acc, 0);
});

test("a mouse-wheel step down the page hides the bar", () => {
  const next = stepCollapseChrome(false, 0, CHROME_JUMP_HIDE_AFTER + 40, 180);
  assert.equal(next.hidden, true);
  assert.equal(next.acc, 0);
});

test("a fast scroll upward shows the bar", () => {
  const next = stepCollapseChrome(true, 0, 500, -200);
  assert.equal(next.hidden, false);
  assert.equal(next.acc, 0);
});

const stuck = { top: 93, limit: 93 };
const rest = { acc: 0, settleUntil: 0, pendingDy: 0 };

test("scrolling up opens the bar", () => {
  const next = advanceCollapse(
    { hidden: true, lastHeight: 0, ...rest },
    { now: 1000, y: 480, dy: -20, height: 0, ...stuck },
  );
  assert.equal(next.hidden, false);
  assert.equal(next.settleUntil, 1000 + CHROME_LAYOUT_SETTLE_MS);
});

test("the open animation cannot immediately close the bar", () => {
  let state: CollapseMemory = advanceCollapse(
    { hidden: true, lastHeight: 0, ...rest },
    { now: 1000, y: 480, dy: -20, height: 0, ...stuck },
  );
  let toggles = 0;
  for (let i = 1; i <= 8; i++) {
    const before = state.hidden;
    // Anchoring pushes scrollY down as the bar grows.
    state = advanceCollapse(state, {
      now: 1000 + i * 16,
      y: 480 + i * 20,
      dy: 20,
      height: i * 20,
      ...stuck,
    });
    if (state.hidden !== before) toggles += 1;
  }
  assert.equal(toggles, 0);
  assert.equal(state.hidden, false);
});

test("closing the bar survives the anchoring jump back upward", () => {
  let state: CollapseMemory = advanceCollapse(
    { hidden: false, lastHeight: 156, ...rest },
    { now: 2000, y: 400, dy: 24, height: 156, ...stuck },
  );
  assert.equal(state.hidden, true);
  for (let i = 1; i <= 8; i++) {
    state = advanceCollapse(state, {
      now: 2000 + i * 16,
      y: 400 - i * 20,
      dy: -20,
      height: 156 - i * 18,
      ...stuck,
    });
  }
  assert.equal(state.hidden, true);
});

test("a collapsed bar with a stray position does not pop open", () => {
  const next = advanceCollapse(
    { hidden: true, lastHeight: 0, ...rest },
    { now: 3000, y: 500, dy: 0, height: 0, top: 420, limit: 93 },
  );
  assert.equal(next.hidden, true);
});

test("after the bar settles, scrolling up shows it again", () => {
  const opened = advanceCollapse(
    { hidden: true, lastHeight: 156, ...rest },
    { now: 4000, y: 300, dy: -20, height: 156, ...stuck },
  );
  assert.equal(opened.hidden, false);
  const later = advanceCollapse(opened, {
    now: opened.settleUntil + 1,
    y: 280,
    dy: -16,
    height: 156,
    ...stuck,
  });
  assert.equal(later.hidden, false);
  const hidden = advanceCollapse(
    { ...opened, hidden: true, acc: 0, settleUntil: 0, lastHeight: 0, pendingDy: 0 },
    { now: 5000, y: 260, dy: -20, height: 0, ...stuck },
  );
  assert.equal(hidden.hidden, false);
});

test("scrolling up while the bar is closing still opens it afterwards", () => {
  let state: CollapseMemory = advanceCollapse(
    { hidden: false, lastHeight: 156, ...rest },
    { now: 0, y: 400, dy: 24, height: 156, ...stuck },
  );
  assert.equal(state.hidden, true);
  state = advanceCollapse(state, {
    now: 40,
    y: 360,
    dy: -40,
    height: 90,
    ...stuck,
  });
  assert.equal(state.hidden, true);
  assert.equal(state.pendingDy, 0);
  state = advanceCollapse(state, {
    now: 80,
    y: 330,
    dy: -30,
    height: 90,
    ...stuck,
  });
  assert.equal(state.hidden, true);
  assert.equal(state.pendingDy, -30);
  state = advanceCollapse(state, {
    now: state.settleUntil + 1,
    y: 330,
    dy: 0,
    height: 90,
    ...stuck,
  });
  assert.equal(state.hidden, false);
});

console.log(`\n${passed} collapse-chrome checks passed`);
