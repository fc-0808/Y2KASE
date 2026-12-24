/**
 * Offline regression checks for the first-party analytics trust boundary.
 *
 * The production incident behind these assertions used one ordinary-looking
 * Chrome UA, hundreds of rotating addresses and a new cookie on every request.
 * These checks pin every independent layer that now prevents that pattern from
 * becoming "unique visitors" again.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { reviewVisitors } from "../src/lib/analytics/visitor-review";
import {
  ABUSIVE_ANALYTICS_IPV4_CIDRS,
  analyticsFingerprintKey,
  analyticsNetworkKey,
  analyticsRequestRejection,
  automationRejection,
  isBotUserAgent,
  isExcludedAnalyticsIp,
  isValidVisitorId,
  normalizeClientIp,
} from "../src/lib/analytics/bot-defense";
import {
  ANALYTICS_MARKER_HEADER,
  ANALYTICS_MARKER_VALUE,
  ANALYTICS_VISITOR_COOKIE,
  ANALYTICS_VISITOR_PROOF_COOKIE,
} from "../src/lib/analytics/protocol";
import {
  createVisitorProof,
  verifyVisitorProof,
} from "../src/lib/analytics/visitor-cookie";
import { SERVER_VISITOR_COOKIES } from "../src/lib/preview/visitor-state";

const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";

function browserHeaders(overrides: Record<string, string> = {}): Headers {
  return new Headers({
    [ANALYTICS_MARKER_HEADER]: ANALYTICS_MARKER_VALUE,
    "content-type": "application/json",
    "content-length": "128",
    origin: "https://y2kase.com",
    host: "y2kase.com",
    "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "cors",
    "sec-fetch-dest": "empty",
    "sec-ch-ua-platform": '"macOS"',
    "sec-ch-ua-mobile": "?0",
    ...overrides,
  });
}

// ── Network intelligence ─────────────────────────────────────────────────────

assert.deepEqual(ABUSIVE_ANALYTICS_IPV4_CIDRS, [
  "43.119.100.0/24",
  "43.119.104.0/24",
  "47.82.201.0/24",
  "47.82.202.0/24",
  "43.128.0.0/13",
  "43.152.0.0/13",
  "43.160.0.0/12",
  "101.32.0.0/16",
  "129.226.0.0/16",
  "150.109.0.0/19",
  "49.0.200.0/21",
  "101.44.160.0/20",
  "111.119.192.0/18",
  "119.8.160.0/19",
  "119.13.96.0/20",
  "124.243.128.0/20",
  "124.243.160.0/19",
  "159.138.120.0/22",
  "188.239.0.0/20",
  "188.239.32.0/20",
]);
for (const ip of [
  "43.119.100.1",
  "43.119.104.254",
  "47.82.201.68",
  "47.82.202.200",
  "::ffff:43.119.100.141",
  // Tencent Cloud Singapore allocation boundaries.
  "43.128.0.1",
  "43.135.255.254",
  "43.152.0.1",
  "43.159.255.1",
  "43.160.0.1",
  "43.175.255.1",
  "101.32.115.9",
  "129.226.198.4",
  "150.109.12.8",
  "150.109.31.255",
  // Huawei Cloud Singapore allocation boundaries.
  "111.119.192.1",
  "111.119.255.254",
  "188.239.15.9",
  "188.239.41.9",
  "49.0.203.4",
]) {
  assert.equal(isExcludedAnalyticsIp(ip), true, `${ip} must be excluded`);
}
for (const adjacent of [
  "43.119.99.255",
  "43.119.101.1",
  "43.119.105.1",
  "47.82.200.255",
  "47.82.203.1",
  "43.127.255.255",
  "43.136.0.1",
  "43.151.255.255",
  "43.176.0.1",
  "101.31.255.255",
  "101.33.0.1",
  "150.109.32.1",
  "111.119.191.255",
  "112.0.0.1",
  "188.239.16.1",
  "188.239.31.255",
  "188.239.48.1",
  // Singapore consumer ISPs reviewed on 2026-10-31 and left open.
  "202.156.24.168",
  "118.200.187.155",
  "58.96.230.191",
  "119.234.56.118",
  "119.56.68.182",
  "39.109.243.236",
  "210.10.76.93",
]) {
  assert.equal(
    isExcludedAnalyticsIp(adjacent),
    false,
    `${adjacent} is outside the confirmed hosting ranges`,
  );
}
assert.equal(isExcludedAnalyticsIp("66.249.66.1"), true, "Googlebot range");
assert.equal(isExcludedAnalyticsIp("not-an-ip"), false);
assert.equal(normalizeClientIp("999.1.1.1"), null);

assert.equal(analyticsNetworkKey("43.119.100.141"), "v4:43.119.100.0/24");
assert.equal(
  analyticsNetworkKey("::ffff:43.119.100.141"),
  "v4:43.119.100.0/24",
);
assert.equal(
  analyticsNetworkKey("2001:db8:abcd:12::1"),
  "v6:2001:0db8:abcd:0012/64",
);
assert.equal(
  analyticsNetworkKey("2001:0db8:abcd:0012:ffff::2"),
  "v6:2001:0db8:abcd:0012/64",
);

// ── User-Agent and browser integrity ─────────────────────────────────────────

assert.equal(isBotUserAgent(MAC_CHROME), false);
for (const bot of [
  "Googlebot/2.1 (+http://www.google.com/bot.html)",
  "Mozilla/5.0 HeadlessChrome/145.0.0.0",
  "Playwright/1.55",
  "python-requests/2.32",
  "",
]) {
  assert.equal(isBotUserAgent(bot), true, `${bot || "(empty UA)"} must be a bot`);
}

assert.equal(analyticsRequestRejection(browserHeaders()), null);
assert.equal(
  analyticsRequestRejection(
    browserHeaders({ [ANALYTICS_MARKER_HEADER]: "stale" }),
  ),
  "missing_marker",
);
assert.equal(
  analyticsRequestRejection(browserHeaders({ "content-type": "text/plain" })),
  "invalid_content_type",
);
assert.equal(
  analyticsRequestRejection(browserHeaders({ "content-length": "2049" })),
  "invalid_content_length",
);
assert.equal(
  analyticsRequestRejection(
    browserHeaders({
      origin: "https://evil.example",
      "sec-fetch-site": "cross-site",
    }),
  ),
  "cross_site",
);
assert.equal(
  analyticsRequestRejection(
    browserHeaders({ origin: "https://evil.example" }),
  ),
  "origin_mismatch",
);
assert.equal(
  analyticsRequestRejection(browserHeaders({ "sec-fetch-dest": "document" })),
  "invalid_fetch_destination",
);

assert.equal(
  automationRejection({
    headers: browserHeaders(),
    userAgent: MAC_CHROME,
    webdriver: false,
    runtimePlatform: "MacIntel",
  }),
  null,
);
assert.equal(
  automationRejection({
    headers: browserHeaders(),
    userAgent: MAC_CHROME,
    webdriver: true,
    runtimePlatform: "MacIntel",
  }),
  "webdriver",
);
assert.equal(
  automationRejection({
    headers: browserHeaders({ "sec-ch-ua-platform": '"Linux"' }),
    userAgent: MAC_CHROME,
    webdriver: false,
    runtimePlatform: "Linux x86_64",
  }),
  "client_hint_platform_mismatch",
);
assert.equal(
  automationRejection({
    headers: browserHeaders(),
    userAgent: MAC_CHROME,
    webdriver: false,
    runtimePlatform: "Linux x86_64",
  }),
  "runtime_platform_mismatch",
);
assert.equal(
  automationRejection({
    headers: browserHeaders({
      "sec-ch-ua-full-version-list":
        '"HeadlessChrome";v="141.0.7390.37", "Chromium";v="141.0.7390.37"',
    }),
    userAgent: MAC_CHROME,
    webdriver: false,
    runtimePlatform: "MacIntel",
  }),
  "headless_chrome",
);
assert.equal(
  automationRejection({
    headers: browserHeaders({ "sec-ch-ua-platform": "Mac OS X" }),
    userAgent: MAC_CHROME,
    webdriver: false,
    runtimePlatform: "MacIntel",
  }),
  "headless_chrome",
);
assert.equal(
  automationRejection({
    headers: browserHeaders({ "sec-ch-ua-platform-version": '"10_15_7"' }),
    userAgent: MAC_CHROME,
    webdriver: false,
    runtimePlatform: "MacIntel",
  }),
  "headless_chrome",
);

const macShopper = {
  id: 1,
  visitorId: "shopper",
  userAgent: MAC_CHROME,
  device: "desktop",
  secChUaPlatform: '"macOS"',
  secChUaPlatformVersion: '"15.7.0"',
  country: "US",
  referrer: "https://www.google.com/",
};
assert.equal(reviewVisitors([macShopper])[0]?.crawler, false);
const pinnedCatalogChrome = {
  id: 9,
  visitorId: "pinned-catalog",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
  device: "desktop",
  secChUaFullVersionList:
    '"Chromium";v="154.0.8037.97", "Google Chrome";v="154.0.8037.97", "Not A(Brand";v="99.0.0.0"',
  secChUaPlatform: '"Windows"',
  country: "EC",
  referrer: null,
};
assert.equal(reviewVisitors([pinnedCatalogChrome])[0]?.crawler, true);
assert.match(
  reviewVisitors([pinnedCatalogChrome])[0]?.reasons.join(" ") ?? "",
  /154\.0\.8037/,
);
const rotatedCatalogChrome = {
  ...pinnedCatalogChrome,
  id: 11,
  visitorId: "rotated-catalog",
  secChUaFullVersionList:
    '"Chromium";v="154.0.8037.94", "Google Chrome";v="154.0.8037.94", "Not A(Brand";v="99.0.0.0"',
};
assert.equal(reviewVisitors([rotatedCatalogChrome])[0]?.crawler, true);
const linuxCatalogChrome = {
  ...pinnedCatalogChrome,
  id: 12,
  visitorId: "linux-catalog",
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36",
  secChUaFullVersionList:
    '"Chromium";v="152.0.7977.83", "Not?A_Brand";v="24.0.0.0", "Google Chrome";v="152.0.7977.83"',
  referrer: "https://y2kase.com/products?tag=miffy",
};
assert.equal(reviewVisitors([linuxCatalogChrome])[0]?.crawler, true);
const mobileCatalogChrome = {
  ...pinnedCatalogChrome,
  id: 13,
  visitorId: "mobile-chrome",
  device: "mobile",
  userAgent:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36",
  secChUaFullVersionList:
    '"Chromium";v="154.0.8037.57", "Google Chrome";v="154.0.8037.57"',
  secChUaPlatform: '"Android"',
  referrer: "https://www.google.com/",
};
assert.equal(reviewVisitors([mobileCatalogChrome])[0]?.crawler, false);
const currentDesktopChrome = {
  ...pinnedCatalogChrome,
  id: 10,
  visitorId: "current-chrome",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  secChUaFullVersionList:
    '"Chromium";v="158.0.7204.101", "Google Chrome";v="158.0.7204.101"',
  referrer: "https://www.google.com/",
};
assert.equal(reviewVisitors([currentDesktopChrome])[0]?.crawler, false);
const hostingOnePageScrape = {
  ...currentDesktopChrome,
  id: 14,
  visitorId: "m247-catalog",
  asn: "9009",
  path: "/products",
  referrer: "https://www.google.com/",
};
assert.equal(reviewVisitors([hostingOnePageScrape])[0]?.crawler, true);
assert.match(
  reviewVisitors([hostingOnePageScrape])[0]?.reasons.join(" ") ?? "",
  /catalog-scrape hosting network/,
);
const hostingShopper = [
  { ...hostingOnePageScrape, id: 15, visitorId: "vpn-shopper", path: "/products" },
  { ...hostingOnePageScrape, id: 16, visitorId: "vpn-shopper", path: "/products/hello-kitty" },
];
assert.equal(reviewVisitors(hostingShopper).every((row) => row.crawler), false);
const comcastOnePage = {
  ...hostingOnePageScrape,
  id: 17,
  visitorId: "comcast-shopper",
  asn: "7922",
  path: "/products/hello-kitty",
};
assert.equal(reviewVisitors([comcastOnePage])[0]?.crawler, false);
const historicalCatalogScrape = {
  ...currentDesktopChrome,
  id: 18,
  visitorId: "dec24-catalog",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  path: "/products",
  referrer: "https://www.google.com/",
};
assert.equal(reviewVisitors([historicalCatalogScrape])[0]?.crawler, true);
assert.match(
  reviewVisitors([historicalCatalogScrape])[0]?.reasons.join(" ") ?? "",
  /Chrome 157\/158 catalog visit/,
);
const historicalCollectionScrape = {
  ...historicalCatalogScrape,
  id: 19,
  visitorId: "dec24-collection",
  path: "/collections/sanrio",
};
assert.equal(reviewVisitors([historicalCollectionScrape])[0]?.crawler, true);
const vietnamResidentialScrape = {
  ...currentDesktopChrome,
  id: 20,
  visitorId: "vn-residential-catalog",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  country: "VN",
  path: "/products",
  referrer: "https://y2kase.com/products?tag=moon_stickers",
  acceptLanguage: "en-US,en;q=0.9",
  secChUaFullVersionList:
    '"Chromium";v="140.0.7339.129", "Google Chrome";v="140.0.7339.129"',
};
assert.equal(reviewVisitors([vietnamResidentialScrape])[0]?.crawler, true);
assert.match(
  reviewVisitors([vietnamResidentialScrape])[0]?.reasons.join(" ") ?? "",
  /Vietnam desktop Chrome/,
);
const vietnamPhoneShopper = {
  ...vietnamResidentialScrape,
  id: 21,
  visitorId: "vn-phone-shopper",
  device: "mobile",
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5_0 like Mac OS X) AppleWebKit/605.1.15 " +
    "(KHTML, like Gecko) GSA/450.3.1031991735 Mobile/15E148 Safari/",
  secChUaPlatform: '"iOS"',
  secChUaFullVersionList: null,
  acceptLanguage: "vi-VN,vi;q=0.9",
  referrer: "https://chatgpt.com/",
};
assert.equal(reviewVisitors([vietnamPhoneShopper])[0]?.crawler, false);
const vietnamDesktopVietnamese = {
  ...vietnamResidentialScrape,
  id: 22,
  visitorId: "vn-desktop-vi",
  acceptLanguage: "vi-VN,vi;q=0.9,en-US;q=0.8",
};
assert.equal(reviewVisitors([vietnamDesktopVietnamese])[0]?.crawler, false);
const usEnglishDesktop = {
  ...vietnamResidentialScrape,
  id: 23,
  visitorId: "us-english-desktop",
  country: "US",
  referrer: "https://www.google.com/",
};
assert.equal(reviewVisitors([usEnglishDesktop])[0]?.crawler, false);
const headless = [
  ["PS", 1],
  ["CL", 2],
  ["OM", 3],
].map(([country, id]) => ({
  id: Number(id),
  visitorId: `bot-${id}`,
  userAgent: MAC_CHROME,
  device: "desktop",
  secChUaFullVersionList: '"HeadlessChrome";v="141.0.7390.37"',
  secChUaPlatform: "Mac OS X",
  secChUaPlatformVersion: '"10_15_7"',
  ja4Digest: "t13d_same",
  country: String(country),
  referrer: null,
}));
const reviewed = reviewVisitors(headless);
assert.equal(reviewed.every((row) => row.crawler), true);
assert.match(reviewed[0]?.reasons.join(" ") ?? "", /Headless Chrome/);
assert.match(reviewed[0]?.reasons.join(" ") ?? "", /Same fingerprint/);

// ── Signed visitor-cookie handshake ──────────────────────────────────────────

const previousSecret = process.env.ANALYTICS_COOKIE_SECRET;
process.env.ANALYTICS_COOKIE_SECRET = "offline-analytics-defense-test-secret";
try {
  const visitorId = randomUUID();
  const proof = createVisitorProof(visitorId);
  assert.equal(isValidVisitorId(visitorId), true);
  assert.equal(verifyVisitorProof(visitorId, proof), true);
  assert.equal(verifyVisitorProof(randomUUID(), proof), false);
  assert.equal(verifyVisitorProof(visitorId, `${proof.slice(0, -1)}x`), false);
  assert.equal(verifyVisitorProof("attacker-controlled-id", proof), false);
} finally {
  if (previousSecret === undefined) {
    delete process.env.ANALYTICS_COOKIE_SECRET;
  } else {
    process.env.ANALYTICS_COOKIE_SECRET = previousSecret;
  }
}

assert.ok(SERVER_VISITOR_COOKIES.includes(ANALYTICS_VISITOR_COOKIE));
assert.ok(SERVER_VISITOR_COOKIES.includes(ANALYTICS_VISITOR_PROOF_COOKIE));

// The anomaly bucket is stable for one browser fingerprint and changes when a
// material signal changes. It is deliberately not a persistent user identity.
assert.equal(
  analyticsFingerprintKey([MAC_CHROME, "SG", '"Chromium"', '"macOS"']),
  analyticsFingerprintKey([MAC_CHROME, "SG", '"Chromium"', '"macOS"']),
);
assert.notEqual(
  analyticsFingerprintKey([MAC_CHROME, "SG", '"Chromium"', '"macOS"']),
  analyticsFingerprintKey([MAC_CHROME, "US", '"Chromium"', '"macOS"']),
);

// ── Integration ordering ─────────────────────────────────────────────────────

const reporting = readFileSync("src/lib/analytics.ts", "utf8");
assert.match(
  reporting,
  /PINNED_CATALOG_CHROME_BRANCHES/,
  "dashboard reporting must exclude the pinned catalog Chrome branches",
);
assert.match(
  reporting,
  /CATALOG_SCRAPE_ASNS/,
  "dashboard reporting must exclude one-page visits from catalog-scrape hosting networks",
);
assert.match(
  reporting,
  /Chrome\/15\[78\]/,
  "dashboard reporting must exclude the December 24 Chrome 157/158 catalog walk",
);
assert.match(
  reporting,
  /country.*= 'VN'/,
  "dashboard reporting must exclude the Vietnam residential catalog scrape",
);

const route = readFileSync("src/app/api/track/route.ts", "utf8");
assert.ok(
  route.indexOf("isExcludedAnalyticsIp(ip)") <
    route.indexOf("readBeaconBody(req)"),
  "known abuse must be dropped before its body is parsed",
);
assert.ok(
  route.indexOf("verifyVisitorProof(visitorId, proof)") <
    route.indexOf("recordPageView({"),
  "an unsigned visitor id must never reach persistence",
);
assert.doesNotMatch(
  route,
  /await req\.json\(\)/,
  "the route must retain its streaming body-size guard",
);

const tracker = readFileSync("src/components/VisitorTracker.tsx", "utf8");
assert.match(tracker, /ANALYTICS_VISITOR_SEEDED_HEADER/);
assert.match(tracker, /credentials: "same-origin"/);
assert.match(tracker, /navigator\.webdriver === true/);

console.log("✓ analytics bot-defense invariants passed");
