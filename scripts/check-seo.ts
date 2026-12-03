/**
 * Pure SEO invariants — no network, database or credentials required.
 *
 * These checks guard the failure modes that are easy to reintroduce during
 * normal catalog work: page-2 canonical collapse, filter indexing, stale
 * search parameters, and structured-data prices drifting from the storefront.
 */
import assert from "node:assert/strict";
import type { ProductWithRelations, Review } from "../src/lib/db/schema";
import {
  absoluteUrl,
  catalogCanonicalHref,
  catalogPageMetadata,
  merchantReturnPolicyJsonLd,
  organizationJsonLd,
  policyMerchantJsonLd,
  productJsonLd,
  publicPageMetadata,
  truncateDescription,
  websiteJsonLd,
} from "../src/lib/seo";
import {
  BRAND_TITLE_SUFFIX,
  BRAND_TITLE_TEMPLATE,
  PAGE_COPY,
  SERP_TITLE_MAX,
  collectionSeo,
  productSerpTitle,
} from "../src/lib/seo/copy";
import { collectionEditorial } from "../src/lib/seo/collection-editorial";
import {
  IPHONE_18_COLLECTIONS,
  iphone18FitCopy,
  iphone18FitHeading,
  iphone18FitPath,
  isIphone18CollectionSlug,
} from "../src/lib/seo/fit-landings";
import { shoppingTitle } from "../src/lib/catalog/shopping-title";
import { merchantShippingRates } from "../src/lib/catalog/merchant";
import { IPHONE_FIT } from "../src/lib/pricing";
import {
  FAQ_ITEMS,
  faqAnswerSegments,
} from "../src/lib/seo/faq";
import {
  PREFERRED_SOURCES_HOST,
  preferredSourcesDeeplink,
} from "../src/lib/seo/preferred-sources";
import { ROUTES } from "../src/lib/routes";
import type { CatalogParams } from "../src/lib/catalog/params";
import {
  SHIPPING_COUNTRIES,
  SHIPPING_REGIONS,
} from "../src/lib/shipping";
import { getLegalDoc } from "../src/lib/legal";
import {
  formatOrderMinimum,
  formatShippingFlat,
  formatShippingThreshold,
  FREE_SHIPPING_OFFER,
  orderMinimum,
  SHIPPING,
  shippingMinimumMessage,
} from "../src/lib/pricing";
import { googleProductCategoryId } from "../src/lib/catalog/merchant";
import { magsafeFacetHref } from "../src/lib/catalog/magsafe";
import {
  PRODUCTION_SITE_URL,
  shouldIndexSite,
} from "../src/lib/site";

assert.equal(new Set(SHIPPING_COUNTRIES).size, SHIPPING_COUNTRIES.length);
assert.deepEqual(
  SHIPPING_REGIONS.flatMap((region) => [...region.countries]),
  ["US", "GB", "CA", "AU", "NZ", "DE", "FR", "NL"],
);
const checkoutCountries = [
  "US",
  "GB",
  "CA",
  "AU",
  "NZ",
  "DE",
  "FR",
  "NL",
  "HK",
  "SG",
  "JP",
] as const;
for (const code of checkoutCountries) {
  assert.ok(SHIPPING_COUNTRIES.includes(code), code);
}
assert.match(
  FREE_SHIPPING_OFFER,
  /^Free standard shipping for orders over \S+/,
);
assert.equal(googleProductCategoryId("iphone_case"), "267");
assert.equal(googleProductCategoryId("airpod_case"), "505797");
assert.equal(googleProductCategoryId("watch_band"), null);
assert.equal(magsafeFacetHref(true), "/collections/magsafe");
assert.equal(magsafeFacetHref(false), "/products?magsafe=false");
assert.equal(
  shouldIndexSite({
    vercelEnv: "production",
    nodeEnv: "production",
    siteUrl: PRODUCTION_SITE_URL,
  }),
  true,
);
assert.equal(
  shouldIndexSite({
    vercelEnv: "preview",
    nodeEnv: "production",
    siteUrl: PRODUCTION_SITE_URL,
  }),
  false,
);
assert.equal(
  shouldIndexSite({
    vercelEnv: "production",
    nodeEnv: "production",
    siteUrl: "https://preview.example.com",
  }),
  false,
);

const pageTwo: CatalogParams = {
  basePath: "/products",
  brands: [],
  colors: [],
  motifs: [],
  sort: "newest",
  page: 2,
};
assert.equal(catalogCanonicalHref(pageTwo), "/products?page=2");
assert.equal(
  catalogPageMetadata({
    title: "Shop All",
    description: "Browse the catalog.",
    params: pageTwo,
  }).title,
  "Shop All — Page 2",
);

const filtered: CatalogParams = {
  ...pageTwo,
  q: "kuromi",
};
assert.equal(catalogCanonicalHref(filtered), "/products");
assert.equal(
  (catalogPageMetadata({
    title: "Shop All",
    description: "Browse the catalog.",
    params: filtered,
  }).robots as { index?: boolean }).index,
  false,
);

const colorFiltered: CatalogParams = {
  ...pageTwo,
  page: 1,
  colors: ["pink"],
};
assert.equal(catalogCanonicalHref(colorFiltered), "/products");
assert.equal(
  (catalogPageMetadata({
    title: "Shop All",
    description: "Browse the catalog.",
    params: colorFiltered,
  }).robots as { index?: boolean }).index,
  false,
);

const motifFiltered: CatalogParams = {
  ...pageTwo,
  page: 1,
  motifs: ["clouds"],
};
assert.equal(catalogCanonicalHref(motifFiltered), "/products");
assert.equal(
  (catalogPageMetadata({
    title: "Shop All",
    description: "Browse the catalog.",
    params: motifFiltered,
  }).robots as { index?: boolean }).index,
  false,
);

const website = websiteJsonLd() as {
  potentialAction: { target: { urlTemplate: string } };
};
assert.match(
  website.potentialAction.target.urlTemplate,
  /\/products\?q=\{search_term_string\}$/,
);

const organization = organizationJsonLd() as {
  "@type": string;
  hasMerchantReturnPolicy: { merchantReturnDays: number };
  hasShippingService: {
    description?: string;
    shippingConditions: unknown[];
  };
};
assert.equal(organization["@type"], "OnlineStore");
assert.equal(
  organization.hasMerchantReturnPolicy.merchantReturnDays,
  30,
);
assert.equal(
  organization.hasShippingService.shippingConditions.length,
  SHIPPING_REGIONS.length * 2,
);
const shippingConditions = organization.hasShippingService
  .shippingConditions as {
  orderValue: { minValue: number; maxValue?: number; currency: string };
  shippingRate: { value: number; currency: string };
  shippingDestination: { addressCountry: string }[];
}[];
const usd = SHIPPING.USD;
const paid = shippingConditions.find((condition) => condition.shippingRate.value > 0);
const free = shippingConditions.find((condition) => condition.shippingRate.value === 0);
assert.ok(paid);
assert.ok(free);
assert.equal(paid.shippingRate.value, Number((usd.flatCents / 100).toFixed(2)));
assert.equal(paid.shippingRate.currency, "USD");
assert.equal(paid.orderValue.minValue, usd.minOrderCents / 100);
assert.equal(
  paid.orderValue.maxValue,
  Number((usd.freeOverCents / 100 - 0.01).toFixed(2)),
);
assert.equal(free.shippingRate.value, 0);
assert.equal(free.orderValue.minValue, usd.freeOverCents / 100);
assert.equal(free.orderValue.maxValue, undefined);
assert.ok(paid.shippingDestination.some((region) => region.addressCountry === "US"));
assert.equal(
  organization.hasShippingService.description?.includes(formatShippingFlat()),
  true,
);
assert.equal(
  organization.hasShippingService.description?.includes(formatOrderMinimum()),
  true,
);
const shippingPolicy = policyMerchantJsonLd("shipping-policy") as {
  "@id": string;
  hasShippingService: { "@id": string };
};
assert.match(shippingPolicy["@id"], /#organization$/);
assert.match(
  shippingPolicy.hasShippingService["@id"],
  /shipping-policy#standard-shipping$/,
);
assert.equal(policyMerchantJsonLd("privacy-policy"), null);
const shippingDoc = getLegalDoc("shipping-policy");
assert.ok(shippingDoc);
assert.match(shippingDoc.body, new RegExp(formatShippingFlat().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(shippingDoc.body, new RegExp(formatShippingThreshold().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(shippingDoc.body, new RegExp(formatOrderMinimum().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(shippingDoc.body, /free/i);
assert.equal(orderMinimum("USD", 1299).qualifies, false);
assert.equal(orderMinimum("USD", 1299).remainingCents, 201);
assert.equal(orderMinimum("USD", 1500).qualifies, true);
assert.equal(orderMinimum("USD", 2499).qualifies, true);
assert.match(shippingMinimumMessage("USD", 201), /\$2\.01/);
assert.match(shippingMinimumMessage("USD", 201), /\$15/);
const termsDoc = getLegalDoc("terms-of-service");
assert.ok(termsDoc);
assert.match(termsDoc.body, new RegExp(formatOrderMinimum().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.ok(
  FAQ_ITEMS.some((item) => item.question.includes("minimum order to ship")),
);

const returnPolicy = merchantReturnPolicyJsonLd() as {
  merchantReturnLink: string;
  applicableCountry: string[];
};
assert.equal(
  returnPolicy.merchantReturnLink,
  absoluteUrl("/policies/refund-policy"),
);
assert.ok(returnPolicy.applicableCountry.includes("HK"));

const baseProduct = {
  id: 1,
  slug: "test-case",
  title: "Test Phone Case",
  description: "A visible product description.",
  price: "9.99",
  currency: "USD",
  materials: "TPU",
  status: "active",
  productType: "iphone_case",
  images: [{ url: "/brand/og.webp" }],
  options: [],
  variants: [],
} as unknown as ProductWithRelations;

const review = {
  authorName: "Customer",
  title: "Cute",
  body: "Exactly as pictured.",
  rating: 5,
  createdAt: new Date("2026-08-01T00:00:00Z"),
} as Review;

const product = productJsonLd(
  { ...baseProduct, colors: ["pink", "white"] } as ProductWithRelations,
  { count: 1, average: 5 },
  [review],
) as {
  color?: string;
  category: Array<string | { "@type": string; codeValue: string }>;
  offers: {
    "@type": string;
    price: string;
    shippingDetails: { hasShippingService: { "@id": string } };
  };
  review: unknown[];
};
assert.equal(product.offers["@type"], "Offer");
assert.equal(product.offers.price, "24.99");
assert.equal(product.color, "Pink/White");
assert.ok(product.category.includes("iPhone Case"));
assert.ok(
  product.category.some(
    (entry) =>
      typeof entry === "object" &&
      entry["@type"] === "CategoryCode" &&
      entry.codeValue === "267",
  ),
);
assert.match(
  product.offers.shippingDetails.hasShippingService["@id"],
  /shipping-policy#standard-shipping$/,
);
assert.equal(product.review.length, 1);

const accessory = productJsonLd({
  ...baseProduct,
  productType: "phone_charm",
  price: "12.50",
} as ProductWithRelations) as { offers: { price: string } };
assert.equal(accessory.offers.price, "12.50");

const emojiText = "A".repeat(158) + " ✨ ending";
const truncated = truncateDescription(emojiText, 160);
assert.ok(!truncated.includes("\uFFFD"));
assert.ok(Array.from(truncated).length <= 161);

const homeMeta = publicPageMetadata({
  title: PAGE_COPY.home.title,
  description: PAGE_COPY.home.description,
  path: "/",
  absoluteTitle: true,
});
assert.deepEqual(homeMeta.title, { absolute: PAGE_COPY.home.title });
assert.equal("keywords" in homeMeta, false);

const kuromi = collectionSeo({
  name: "Kuromi",
  slug: "kuromi",
  kind: "character",
});
assert.equal(kuromi.heading, "Kuromi Phone Cases");
assert.equal(kuromi.primary, "kuromi phone cases");
assert.match(kuromi.description, /Kuromi Phone Cases/);
assert.ok(!kuromi.heading.toLowerCase().includes("phone cases phone cases"));

const kawaii = collectionSeo({
  name: "Kawaii",
  slug: "kawaii",
  kind: "genre",
  description: "Soft, cute and undeniably kawaii.",
});
assert.equal(kawaii.heading, "Kawaii Phone Cases");
assert.equal(kawaii.tagline, "Soft, cute and undeniably kawaii.");
assert.match(kawaii.description, /Kawaii Phone Cases/);

const characters = collectionSeo({
  name: "Characters",
  slug: "characters",
  kind: "genre",
});
assert.equal(characters.heading, "Character Phone Cases");

const magsafe = collectionSeo({
  name: "MagSafe",
  slug: "magsafe",
  kind: "feature",
});
assert.equal(magsafe.heading, "MagSafe Phone Cases");

const alreadyNamed = collectionSeo({
  name: "Hello Kitty Phone Cases",
  slug: "hello-kitty-custom",
  kind: "character",
});
assert.equal(alreadyNamed.heading, "Hello Kitty Phone Cases");

assert.notEqual(PAGE_COPY.catalog.primary, kawaii.primary);
assert.notEqual(PAGE_COPY.catalog.title, PAGE_COPY.home.title);
assert.notEqual(PAGE_COPY.collections.primary, characters.primary);
assert.notEqual(PAGE_COPY.catalog.primary, magsafe.primary);

const longTitle =
  "Rilakkuma Mint Green Kawaii Bear Phone Case for iPhone 17 16 15 Pro Max — MagSafe";
const serp = productSerpTitle(longTitle);
assert.match(serp, /^Rilakkuma /);
assert.match(serp, /Phone Case for iPhone 17 Pro Max$/);
assert.equal(serp.includes("…"), false);
assert.ok(
  Array.from(`${serp}${BRAND_TITLE_SUFFIX}`).length <= SERP_TITLE_MAX,
);
assert.equal(productSerpTitle("Kuromi Bow Case"), "Kuromi Bow Case");

const helloKittySerp = productSerpTitle(
  "Hello Kitty Clear White with Black Bow Motif Phone Case for iPhone 18 17 16 15 Pro Max — MagSafe",
);
assert.match(helloKittySerp, /Hello Kitty/);
assert.match(helloKittySerp, /Phone Case/);
assert.match(helloKittySerp, /iPhone 18 Pro Max/);
assert.equal(helloKittySerp.includes("17"), false);

const charmSerp = productSerpTitle(
  "Sanrio Hello Kitty Clear Kawaii Case with Charm for iPhone 18 17 16 15 14 13 Pro Max — MagSafe",
);
assert.match(charmSerp, /Hello Kitty/);
assert.match(charmSerp, /Case for iPhone 18 Pro Max$/);
assert.equal(charmSerp.includes("Charm"), false);
assert.ok(
  Array.from(`${helloKittySerp}${BRAND_TITLE_SUFFIX}`).length <= SERP_TITLE_MAX,
);

const shoppingHelloKitty = shoppingTitle({
  title:
    "Sanrio Hello Kitty Clear Kawaii Case with Charm for iPhone 18 17 16 15 14 13 Pro Max — MagSafe",
  productType: "iphone_case",
  characterName: "Hello Kitty",
  brandName: "Sanrio",
  magsafe: true,
});
assert.equal(
  shoppingHelloKitty,
  "Hello Kitty iPhone 18 Pro and Pro Max Clear Charm Case — MagSafe",
);
assert.equal(shoppingHelloKitty.startsWith("Hello Kitty iPhone 18 Pro"), true);
assert.equal(/\b(17|16|15|14|13)\b/.test(shoppingHelloKitty), false);
assert.equal(shoppingHelloKitty.includes("Sanrio"), false);

const shoppingKuromi = shoppingTitle({
  title:
    "Sanrio Kuromi Purple Glitter Charm Clear Case for iPhone 18 17 16 15 14 13 Pro Max — MagSafe",
  productType: "iphone_case",
  characterName: "Kuromi",
  brandName: "Sanrio",
});
assert.equal(
  shoppingKuromi,
  "Kuromi iPhone 18 Pro and Pro Max Clear Glitter Charm Purple Case — MagSafe",
);

const shoppingStrawberry = shoppingTitle({
  title:
    "My Melody strawberry sparkle phone case with beaded charm strap for iPhone 18 17 16 15 Pro Max",
  productType: "iphone_case",
});
assert.match(shoppingStrawberry, /^My Melody iPhone 18 Pro and Pro Max /);
assert.match(shoppingStrawberry, /Strawberry/);
assert.notEqual(shoppingStrawberry, shoppingHelloKitty);

const shoppingAirPods = shoppingTitle({
  title: "Pompompurin pudding AirPods case with charm",
  productType: "airpod_case",
  characterName: "Pompompurin",
  magsafe: true,
});
assert.equal(shoppingAirPods.includes("iPhone"), false);
assert.match(shoppingAirPods, /^Pompompurin AirPods /);
assert.equal(shoppingAirPods.includes("MagSafe"), false);

const shoppingDuo = shoppingTitle({
  title: "Hello Kitty lavender sparkle duo case",
  productType: "iphone_duo_case",
  characterName: "Hello Kitty",
});
assert.equal(shoppingDuo.includes("iPhone 18"), false);
assert.match(shoppingDuo, /iPhone Duo/);
assert.equal(shoppingDuo.match(/Duo/g)?.length, 1);

const shoppingPop = shoppingTitle({
  title:
    "Hello Kitty dessert print phone case with cute pop-out grip for iPhone 18 17 16 15 Pro Max — MagSafe",
  productType: "iphone_case",
  characterName: "Hello Kitty",
  magsafe: true,
});
assert.equal(shoppingPop.includes(" Out "), false);
assert.match(shoppingPop, /Grip/);

const shoppingOlder = shoppingTitle({
  title: "Kuromi Clear Case for iPhone 17 16 15 Pro Max",
  productType: "iphone_case",
  characterName: "Kuromi",
  models: ["iPhone 17 Pro Max", "iPhone 16 Pro Max"],
});
assert.equal(shoppingOlder.startsWith("Kuromi iPhone 17 Pro Max"), true);
assert.equal(shoppingOlder.includes("iPhone 18"), false);

assert.ok(shoppingHelloKitty.length <= 150);
assert.ok(shoppingKuromi.length <= 150);

const underThreshold = merchantShippingRates({ price: "24.99", currency: "USD" });
const usUnder = underThreshold.find((rate) => rate.country === "US");
assert.equal(usUnder?.price, "4.99 USD");
assert.equal(usUnder?.minTransitDays, 7);
assert.equal(usUnder?.maxTransitDays, 14);
assert.equal(usUnder?.minHandlingDays, 1);
assert.equal(usUnder?.maxHandlingDays, 3);
assert.equal(underThreshold.some((rate) => rate.country === "GB"), true);

const freeShipping = merchantShippingRates({ price: "39.99", currency: "usd" });
assert.equal(
  freeShipping.find((rate) => rate.country === "US")?.price,
  "0.00 USD",
);
assert.deepEqual(merchantShippingRates({ price: "24.99", currency: "EUR" }), []);
assert.deepEqual(merchantShippingRates({ price: "0", currency: "USD" }), []);

const helloKittyCopy = collectionSeo({
  name: "Hello Kitty",
  slug: "hello-kitty",
  kind: "character",
});
assert.match(helloKittyCopy.description, /^Hello Kitty iPhone 18 Pro Max case/);
assert.match(helloKittyCopy.description, /Hello Kitty Phone Cases/);
assert.equal(
  /iPhone 18/.test(
    collectionSeo({
      name: "Hello Kitty",
      slug: "hello-kitty",
      kind: "character",
      stockedDeviceIds: ["airpods"],
    }).description,
  ),
  false,
);
assert.equal(BRAND_TITLE_TEMPLATE, "%s · Y2KASE");
assert.equal(iphone18FitPath("hello-kitty"), "/collections/hello-kitty/iphone-18-pro");
const helloKittyFit = iphone18FitCopy("Hello Kitty", "hello-kitty");
assert.equal(helloKittyFit.heading, iphone18FitHeading("Hello Kitty"));
assert.equal(
  helloKittyFit.heading,
  "Hello Kitty iPhone 18 Pro Max and Pro Cases",
);
assert.equal(helloKittyFit.primary, "hello kitty iphone 18 pro max case");
assert.match(helloKittyFit.description, /Hello Kitty iPhone 18 Pro Max case/);
assert.match(helloKittyFit.description, /iPhone 18 Pro case/);
assert.ok(helloKittyFit.description.length <= 160);
assert.equal(
  iphone18FitHeading("Sanrio"),
  "Sanrio iPhone 18 Pro Max and Pro Cases",
);
assert.equal(
  iphone18FitCopy("Kuromi", "kuromi").primary,
  "kuromi iphone 18 pro max case",
);
assert.ok(
  Array.from(`${helloKittyFit.title}${BRAND_TITLE_SUFFIX}`).length <=
    SERP_TITLE_MAX,
);
assert.match(helloKittyFit.description, /No base iPhone 18/);
const fitNotes = new Set<string>();
for (const entry of IPHONE_18_COLLECTIONS) {
  assert.equal(isIphone18CollectionSlug(entry.slug), true);
  const copy = iphone18FitCopy(entry.name, entry.slug);
  assert.equal(copy.title, iphone18FitHeading(entry.name));
  assert.match(copy.title, new RegExp(`^${entry.name} iPhone 18 Pro`));
  assert.ok(
    Array.from(`${copy.title}${BRAND_TITLE_SUFFIX}`).length <= SERP_TITLE_MAX,
    copy.title,
  );
  const note = copy.paragraphs[1];
  assert.ok(note);
  assert.equal(fitNotes.has(note), false);
  fitNotes.add(note);
  const editorial = collectionEditorial({
    slug: entry.slug,
    name: entry.name,
    kind: "character",
  });
  assert.ok(
    editorial.related.some((link) => link.href === iphone18FitPath(entry.slug)),
  );
}
assert.equal(isIphone18CollectionSlug("rilakkuma"), false);
assert.equal(
  /iPhone 18 Pro/.test(
    collectionEditorial({
      slug: "chiikawa",
      name: "Chiikawa",
      kind: "brand",
    }).paragraphs.join(" "),
  ),
  true,
);

assert.equal(PAGE_COPY.contact.heading, PAGE_COPY.contact.title);
assert.equal(PAGE_COPY.insights.primary, "y2kase catalog snapshot");
assert.notEqual(PAGE_COPY.insights.primary, PAGE_COPY.home.primary);
assert.notEqual(PAGE_COPY.insights.primary, PAGE_COPY.blog.primary);
assert.notEqual(PAGE_COPY.insights.primary, PAGE_COPY.catalog.primary);
assert.notEqual(PAGE_COPY.insights.title, PAGE_COPY.home.title);
assert.notEqual(PAGE_COPY.insights.title, PAGE_COPY.blog.title);
assert.notEqual(PAGE_COPY.insights.title, PAGE_COPY.catalog.title);

const kuromiEditorial = collectionEditorial({
  slug: "kuromi",
  name: "Kuromi",
  kind: "character",
  parent: { slug: "sanrio", name: "Sanrio" },
});
assert.match(kuromiEditorial.paragraphs.join(" "), /Kuromi/);
assert.ok(
  kuromiEditorial.related.some((link) => link.href === "/collections/sanrio"),
);
assert.ok(
  kuromiEditorial.related.some((link) => link.href === "/devices/iphone"),
);
assert.ok(
  kuromiEditorial.related.some(
    (link) => link.href === "/collections/kuromi/iphone-18-pro",
  ),
);
assert.match(
  kuromiEditorial.paragraphs.join(" "),
  new RegExp(IPHONE_FIT.newest),
);

assert.equal(
  preferredSourcesDeeplink(),
  "https://www.google.com/preferences/source?q=y2kase.com",
);
assert.equal(PREFERRED_SOURCES_HOST, "y2kase.com");
assert.equal(ROUTES.insights, "/insights");

assert.ok(
  FAQ_ITEMS.some((item) => item.question.includes("decide a case is MagSafe")),
);
assert.ok(
  FAQ_ITEMS.some((item) => item.question.includes("MagSafe wallets")),
);
const fitFaq = FAQ_ITEMS.find((item) =>
  item.question.includes("iPhone models are compatible"),
);
assert.ok(fitFaq);
assert.match(fitFaq.answer, new RegExp(IPHONE_FIT.newest));
for (const item of FAQ_ITEMS) {
  assert.equal(
    faqAnswerSegments(item.answer)
      .map((segment) => segment.text)
      .join(""),
    item.answer,
  );
}
const magSafeFaq = FAQ_ITEMS.find((item) =>
  item.question.includes("decide a case is MagSafe"),
);
assert.ok(magSafeFaq);
assert.match(magSafeFaq.answer, /How we verify MagSafe/);
assert.ok(
  faqAnswerSegments(magSafeFaq.answer).some(
    (segment) =>
      segment.type === "link" &&
      segment.href === "/blog/how-we-verify-magsafe",
  ),
);

const airpodsMagSafeFaq = FAQ_ITEMS.find((item) =>
  item.question.includes("Are AirPods cases MagSafe"),
);
assert.ok(airpodsMagSafeFaq);
assert.ok(
  faqAnswerSegments(airpodsMagSafeFaq.answer).some(
    (segment) =>
      segment.type === "link" && segment.href === "/products?device=airpods",
  ),
);

console.log("SEO invariants passed.");
