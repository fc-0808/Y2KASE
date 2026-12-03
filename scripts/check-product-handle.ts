/**
 * Product URL handles — when a public path is allowed to move.
 *
 *   tsx scripts/check-product-handle.ts
 *
 * The failure mode: a listing was retitled (Cinnamoroll → Usahana) and the
 * path kept the old character, so the address names a different product than
 * the page. The inverse failure is retiring every URL because a title gained
 * "iPhone 18" or "MagSafe".
 */
import assert from "node:assert/strict";
import {
  installBrandRegistry,
  resetBrandRegistry,
} from "../src/lib/catalog/brands";
import {
  allocateProductHandle,
  judgeProductHandle,
  productHandleBase,
  replaceProductPath,
  textContradictsListing,
} from "../src/lib/catalog/product-handle";
import { liveProductPageHrefWithSearch } from "../src/lib/catalog/product-page";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(err instanceof Error ? err.stack : err);
  } finally {
    resetBrandRegistry();
  }
}

test("a Cinnamoroll path on an Usahana listing is a different product", () => {
  const decision = judgeProductHandle({
    slug: "cinnamoroll-moonlit-night-airpods-case-with-charm",
    title: "Usahana Blue Glossy with Moon Motif Charm AirPods Case",
    brandName: "Usahana",
    characterName: null,
    brandEvidence: [
      "operator override by staff",
      "collection excluded:cinnamoroll",
      "collection excluded:sanrio",
    ],
  });
  assert.deepEqual(decision, {
    action: "rename",
    reason: "contradicts-identity",
  });
});

test("the same contradiction holds once Usahana is a saved brand", () => {
  installBrandRegistry([{ id: "usahana", brand: "Usahana" }]);
  const decision = judgeProductHandle({
    slug: "cinnamoroll-moonlit-night-airpods-case-with-charm",
    title: "Usahana Blue Glossy with Moon Motif Charm AirPods Case",
    brandName: "Usahana",
    characterName: null,
  });
  assert.equal(decision.action, "rename");
  if (decision.action === "rename") {
    assert.equal(decision.reason, "contradicts-identity");
  }
});

test("a handle the operator removed from the listing is not kept", () => {
  const decision = judgeProductHandle({
    slug: "cinnamoroll-clear-glitter-phone-case-with-winged-pop-grip-for-iphone-18-17-16-15",
    title:
      "Clear Glitter Fill with Iridescent Butterfly Charm Phone Case for iPhone 18 17 16 15 Pro Max — MagSafe",
    brandName: null,
    characterName: null,
    brandEvidence: [
      "collection excluded:cinnamoroll",
      "collection excluded:sanrio",
    ],
  });
  assert.deepEqual(decision, {
    action: "rename",
    reason: "contradicts-identity",
  });
});

test("adding iPhone 18 and MagSafe does not retire a handle that still names the product", () => {
  const decision = judgeProductHandle({
    slug: "miffy-green-leaf-charm-iphone-17-16-15-14-13-pro-max-case-cute-kawaii-y2k",
    title:
      "Miffy Green Leaf Charm Case Cute Kawaii Y2K for iPhone 18 17 16 15 14 13 Pro Max — MagSafe",
    brandName: "Miffy",
    characterName: "Miffy",
  });
  assert.deepEqual(decision, { action: "keep" });
});

test("a Sanrio path on a Hello Kitty title names the same house", () => {
  const decision = judgeProductHandle({
    slug: "sanrio-pink-character-iphone-17-16-15-14-13-pro-max-glitter-clear-phone-case",
    title:
      "Hello Kitty Sanrio Pink Character Glitter Clear Phone Case for iPhone 18 17 16 15 14 13 Pro Max",
    brandName: "Sanrio",
    characterName: "Hello Kitty",
  });
  assert.deepEqual(decision, { action: "keep" });
});

test("an accepted spelling of the character is the same handle", () => {
  const decision = judgeProductHandle({
    slug: "chikawa-kawaii-sticker-phone-case-with-magsafe",
    title: "Chiikawa Chikawa Kawaii Sticker Phone Case for iPhone 18 17 16 15 Pro Max",
    brandName: "Chiikawa",
    characterName: "Chiikawa",
  });
  assert.deepEqual(decision, { action: "keep" });
});

test("a descriptive handle that omits a later character prefix stays", () => {
  const decision = judgeProductHandle({
    slug: "mint-green-kawaii-bear-phone-case-for-iphone-13-18-pro-max-magsafe",
    title: "Rilakkuma Mint Green Kawaii Bear Phone Case for iPhone 18 17 16 15 Pro Max",
    brandName: "Rilakkuma",
    characterName: "Rilakkuma",
  });
  assert.deepEqual(decision, { action: "keep" });
});

test("warehouse codes and bare feature words are not product addresses", () => {
  for (const slug of ["magsafe", "8-5", "kt-magsafe", "8-7-6s-magsafe", "stk-hk-halloween"]) {
    const decision = judgeProductHandle({
      slug,
      title: "Hello Kitty Gothic Halloween Sticker Sheet Set",
      brandName: "Sanrio",
      characterName: "Hello Kitty",
    });
    assert.equal(decision.action, "rename", slug);
    if (decision.action === "rename") assert.equal(decision.reason, "opaque", slug);
  }
});

test("a rewritten description does not retire a handle that still names the product", () => {
  const moonBaby = judgeProductHandle({
    slug: "y2k-kawaii-dreamy-moon-baby-phone-charm-case-for-iphone-17-16-15-14-13-pro-max",
    title:
      "Blue Striped Soft TPU with 3D Charm Phone Case for iPhone 18 17 16 15 14 13 Pro Max — MagSafe",
    brandName: null,
    characterName: null,
  });
  const plaid = judgeProductHandle({
    slug: "miffy-kawaii-clear-phone-case-with-3d-bunny-charm-for-iphone-17-16-15-14-13-pro",
    title:
      "Miffy Pastel Pink Lavender Plaid Charm Strap Phone Case for iPhone 18 17 16 15 14 13 Pro Max — MagSafe",
    brandName: "Miffy",
    characterName: "Miffy",
  });
  const anpanman = judgeProductHandle({
    slug: "anpanman-bread-airpods-case-with-charm-set",
    title: "Clear Soft TPU with 3D Star Charm AirPods Case",
    brandName: null,
    characterName: null,
  });
  const sailor = judgeProductHandle({
    slug: "pastel-sailor-moon-airpods-case-with-sweet-dreams-charm-set",
    title: "Pink Glossy with 3D Pom Pom Charm AirPods Case",
    brandName: null,
    characterName: null,
  });
  assert.deepEqual(moonBaby, { action: "keep" });
  assert.deepEqual(plaid, { action: "keep" });
  assert.deepEqual(anpanman, { action: "keep" });
  assert.deepEqual(sailor, { action: "keep" });
});

test("a tag or sentence that names a different character is not part of the listing", () => {
  const listing = {
    title: "Usahana Blue Glossy with Moon Motif Charm AirPods Case",
    brandName: "Usahana",
    characterName: null,
    brandEvidence: ["collection excluded:cinnamoroll", "collection excluded:sanrio"],
  };
  assert.equal(textContradictsListing("cinnamoroll", listing), true);
  assert.equal(textContradictsListing("cinnamoroll_case", listing), true);
  assert.equal(textContradictsListing("sanrio_phone_case", listing), true);
  assert.equal(textContradictsListing("moon_print", listing), false);
  assert.equal(textContradictsListing("magsafe", listing), false);
  assert.equal(
    textContradictsListing(
      "Bring the nostalgic fun of Toy Story to your phone with Buzz, Woody, and the Aliens.",
      {
        title: "Toy Story Water Slide Game Phone Case with Beaded Strap",
        brandName: "Toy Story",
        characterName: null,
      },
    ),
    false,
  );
  assert.equal(
    textContradictsListing(
      "This glossy blue Cinnamoroll AirPods case features a moon print.",
      listing,
    ),
    true,
  );
});

test("handles are cut on a word and never reuse a retired address", () => {
  const handle = productHandleBase(
    `Hello Kitty ${"Sparkle ".repeat(30)}Phone Case for iPhone 18 Pro Max`,
  );
  assert.ok(handle.length <= 80);
  assert.ok(handle.length < 80);
  assert.equal(handle, handle.replace(/-+$/g, ""));
  assert.match(handle, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);

  const taken = new Set([handle, `${handle}-2`]);
  const next = allocateProductHandle(handle, taken);
  assert.equal(next.endsWith("-3") || /-\d+$/.test(next), true);
  assert.ok(!taken.has(next));
});

test("replacing a path does not consume a longer handle", () => {
  assert.equal(
    replaceProductPath(
      "See /products/magsafe and /products/magsafe-case?review=abc",
      "magsafe",
      "cinnamoroll-kawaii-sticker-case",
    ),
    "See /products/cinnamoroll-kawaii-sticker-case and /products/magsafe-case?review=abc",
  );
});

test("a moved product URL keeps the review invite and campaign query", () => {
  assert.equal(
    liveProductPageHrefWithSearch("usahana-blue-glossy-with-moon-motif-charm-airpods-case", {
      review: "tok",
      stars: "5",
      utm_source: "pinterest",
    }),
    "/products/usahana-blue-glossy-with-moon-motif-charm-airpods-case?review=tok&stars=5&utm_source=pinterest",
  );
});

console.log(
  failed === 0
    ? `product handles: ${passed} passed`
    : `product handles: ${passed} passed, ${failed} failed`,
);
if (failed > 0) process.exit(1);
