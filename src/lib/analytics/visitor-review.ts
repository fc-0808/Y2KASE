/**
 * Reads stored visit rows and says which ones are scripts.
 *
 * One row can condemn itself when a header disagrees with a real browser.
 * A shared JA4 is not enough: every person on the same Chrome version shares
 * one. A fingerprint becomes a crawler only when several new visitors use it
 * for a single page, with no referrer and no signed-in user, across several
 * places.
 */

export type VisitorReviewRow = {
  id: number;
  visitorId: string;
  userId?: string | null;
  referrer?: string | null;
  country?: string | null;
  city?: string | null;
  userAgent?: string | null;
  device?: string | null;
  secChUa?: string | null;
  secChUaFullVersionList?: string | null;
  secChUaPlatform?: string | null;
  secChUaPlatformVersion?: string | null;
  ja4Digest?: string | null;
  asn?: string | null;
  path?: string | null;
  acceptLanguage?: string | null;
};

export type VisitorVerdict = {
  id: number;
  crawler: boolean;
  reasons: string[];
};

const CATALOG_CRAWLER_VERSION = /Chrome\/14[89]\.0\.0\.0|Chrome\/150\.0\.0\.0/;
const CATALOG_CRAWLER_EXCEPTION = /Mobile|Edg\/|OPR\/|Ecosia/i;

/**
 * Desktop Chrome branches pinned by the catalog crawl.
 * It started on 154.0.8037.97, then rotated the patch number and added
 * 152.0.7977. Every visit is still one page from a new city. Current
 * shoppers are on a later Chrome, so these branches are not a population.
 * Mobile Chrome on the same branch is left alone.
 */
export const PINNED_CATALOG_CHROME_BRANCHES = [
  "154.0.8037",
  "152.0.7977",
  "148.0.7778",
] as const;

/**
 * Hosting and VPN networks that carried the December 2026 catalog copy.
 * Challenge these at the edge. Do not deny the ASNs: a real shopper on a
 * commercial VPN can land here too.
 */
export const CATALOG_SCRAPE_ASNS = [
  "9009",
  "396356",
  "262287",
  "40021",
] as const;

export function isCatalogScrapeAsn(asn: string | null | undefined): boolean {
  const value = (asn ?? "").trim();
  return (CATALOG_SCRAPE_ASNS as readonly string[]).includes(value);
}

/**
 * December 2026 catalog copy on Vietnamese home ISPs.
 * The visits are desktop Chrome, English-only, one city per address.
 * Real shoppers in Vietnam sent vi-VN on a phone. Do not treat the
 * country or Viettel / FPT / VNPT as hostile.
 */
export function isVietnamResidentialCatalogScrape(visit: {
  country?: string | null;
  userId?: string | null;
  userAgent?: string | null;
  device?: string | null;
  acceptLanguage?: string | null;
}): boolean {
  if ((visit.country ?? "").trim().toUpperCase() !== "VN") return false;
  if (visit.userId) return false;
  if (CATALOG_CRAWLER_EXCEPTION.test(visit.userAgent ?? "")) return false;
  if (visit.device && visit.device !== "desktop") return false;
  const ua = visit.userAgent ?? "";
  if (!/Chrome\//.test(ua)) return false;
  if (!/Windows NT|Linux x86_64/i.test(ua)) return false;
  const language = (visit.acceptLanguage ?? "").trim();
  if (!language) return false;
  return !vietnameseLanguage(language);
}

function vietnameseLanguage(value: string): boolean {
  return /(?:^|[,;\s])vi\b/i.test(value);
}

export function isPinnedCatalogChrome(visit: {
  userAgent?: string | null;
  device?: string | null;
  secChUaFullVersionList?: string | null;
}): boolean {
  const full = visit.secChUaFullVersionList ?? "";
  const branch = PINNED_CATALOG_CHROME_BRANCHES.find((item) =>
    full.includes(`${item}.`),
  );
  if (!branch) return false;
  if (CATALOG_CRAWLER_EXCEPTION.test(visit.userAgent ?? "")) return false;
  return !visit.device || visit.device === "desktop";
}

export function reviewVisitor(visit: VisitorReviewRow): VisitorVerdict {
  const reasons: string[] = [];
  const hints = `${visit.secChUa ?? ""} ${visit.secChUaFullVersionList ?? ""} ${visit.userAgent ?? ""}`;
  if (/HeadlessChrome/i.test(hints)) {
    reasons.push("Headless Chrome in the client hints");
  }
  if (/Mac OS X/i.test(visit.secChUaPlatform ?? "")) {
    reasons.push("Platform hint is Mac OS X, copied from the user agent");
  }
  if (plain(visit.secChUaPlatformVersion) === "10_15_7") {
    reasons.push("Platform version 10_15_7 is copied from the user agent");
  }
  if (isOldDesktopChromePreset(visit)) {
    reasons.push("Desktop Chrome 148–150 preset");
  }
  const pinnedBranch = PINNED_CATALOG_CHROME_BRANCHES.find((branch) =>
    (visit.secChUaFullVersionList ?? "").includes(`${branch}.`),
  );
  if (pinnedBranch && isPinnedCatalogChrome(visit)) {
    reasons.push(`Pinned catalog Chrome ${pinnedBranch}`);
  }
  const versionGap = chromeVersionGap(visit);
  if (versionGap) reasons.push(versionGap);
  const platformGap = platformGapReason(visit);
  if (platformGap) reasons.push(platformGap);
  if (isVietnamResidentialCatalogScrape(visit)) {
    reasons.push("Vietnam desktop Chrome visit with no Vietnamese language");
  }
  return { id: visit.id, crawler: reasons.length > 0, reasons };
}

export function reviewVisitors(visits: VisitorReviewRow[]): VisitorVerdict[] {
  const verdicts = new Map(visits.map((visit) => [visit.id, reviewVisitor(visit)]));
  const pagesByVisitor = new Map<string, number>();
  for (const visit of visits) {
    pagesByVisitor.set(visit.visitorId, (pagesByVisitor.get(visit.visitorId) ?? 0) + 1);
  }
  for (const visit of visits) {
    const pages = pagesByVisitor.get(visit.visitorId) ?? 0;
    const verdict = verdicts.get(visit.id);
    if (!verdict) continue;
    if (isOnePageHostingCatalogScrape(visit, pages)) {
      const reason = "One-page desktop visit from a catalog-scrape hosting network";
      if (!verdict.reasons.includes(reason)) verdict.reasons.push(reason);
      verdict.crawler = true;
    }
    if (isOnePageCatalogChromeScrape(visit, pages)) {
      const reason = "One-page desktop Chrome 157/158 catalog visit";
      if (!verdict.reasons.includes(reason)) verdict.reasons.push(reason);
      verdict.crawler = true;
    }
  }
  for (const ids of crawlerClusters(visits)) {
    const members = visits.filter((visit) => ids.has(visit.id));
    const countries = new Set(members.map((visit) => visit.country).filter(Boolean));
    const cities = new Set(members.map((visit) => visit.city).filter(Boolean));
    const where =
      countries.size >= 3
        ? `${countries.size} countries`
        : `${cities.size} cities`;
    const reason = `Same fingerprint on ${ids.size} one-page visits in ${where}, none with a referrer`;
    for (const id of ids) {
      const verdict = verdicts.get(id);
      if (!verdict || verdict.reasons.includes(reason)) continue;
      verdict.reasons.push(reason);
      verdict.crawler = true;
    }
  }
  return visits.map((visit) => verdicts.get(visit.id)!);
}

function crawlerClusters(visits: VisitorReviewRow[]): Array<Set<number>> {
  const byFingerprint = new Map<string, VisitorReviewRow[]>();
  for (const visit of visits) {
    const fingerprint = visit.ja4Digest?.trim();
    if (!fingerprint) continue;
    const group = byFingerprint.get(fingerprint) ?? [];
    group.push(visit);
    byFingerprint.set(fingerprint, group);
  }

  const clusters: Array<Set<number>> = [];
  for (const group of byFingerprint.values()) {
    const byVisitor = new Map<string, VisitorReviewRow[]>();
    for (const visit of group) {
      const rows = byVisitor.get(visit.visitorId) ?? [];
      rows.push(visit);
      byVisitor.set(visit.visitorId, rows);
    }
    const people = [...byVisitor.values()];
    if (people.length < 3) continue;
    if (people.some((rows) => rows.length > 1)) continue;
    if (people.some((rows) => rows.some((row) => row.userId))) continue;
    if (people.some((rows) => rows.some((row) => (row.referrer ?? "").trim()))) continue;
    const countries = new Set(people.map((rows) => rows[0]?.country).filter(Boolean));
    const cities = new Set(people.map((rows) => rows[0]?.city).filter(Boolean));
    const spreadOut = countries.size >= 3 || (people.length >= 5 && cities.size >= 5);
    if (!spreadOut) continue;
    clusters.push(new Set(people.map((rows) => rows[0]!.id)));
  }
  return clusters;
}

function isOnePageHostingCatalogScrape(
  visit: VisitorReviewRow,
  pages: number,
): boolean {
  if (!isCatalogScrapeAsn(visit.asn)) return false;
  if (visit.userId) return false;
  if (pages !== 1) return false;
  if (CATALOG_CRAWLER_EXCEPTION.test(visit.userAgent ?? "")) return false;
  return !visit.device || visit.device === "desktop";
}

/**
 * December 24 catalog copy. The rows were stored before ASN capture, so the
 * hosting-network check cannot see them. Real Chrome 157/158 shoppers that
 * week landed on a product page or the homepage, not a one-page catalog walk.
 */
function isOnePageCatalogChromeScrape(
  visit: VisitorReviewRow,
  pages: number,
): boolean {
  if (visit.userId) return false;
  if (pages !== 1) return false;
  if (CATALOG_CRAWLER_EXCEPTION.test(visit.userAgent ?? "")) return false;
  if (visit.device && visit.device !== "desktop") return false;
  const ua = visit.userAgent ?? "";
  if (/Linux x86_64/i.test(ua) && /Chrome\/151\.0\.0\.0/.test(ua)) return true;
  return (
    /Windows NT/i.test(ua) &&
    /Chrome\/15[78]\.0\.0\.0/.test(ua) &&
    isCatalogWalkPath(visit.path)
  );
}

function isCatalogWalkPath(path: string | null | undefined): boolean {
  const value = path ?? "";
  return value === "/products" || value.startsWith("/products?") || value.startsWith("/collections");
}

function isOldDesktopChromePreset(visit: VisitorReviewRow): boolean {
  const ua = visit.userAgent ?? "";
  if (!CATALOG_CRAWLER_VERSION.test(ua)) return false;
  if (CATALOG_CRAWLER_EXCEPTION.test(ua)) return false;
  return !visit.device || visit.device === "desktop";
}

function chromeVersionGap(visit: VisitorReviewRow): string | null {
  const listed = majorFromFullList(visit.secChUaFullVersionList ?? "");
  const claimed = majorFromUserAgent(visit.userAgent ?? "");
  if (listed == null || claimed == null || Math.abs(listed - claimed) < 2) return null;
  return `Full version list says ${listed} while the user agent says ${claimed}`;
}

function platformGapReason(visit: VisitorReviewRow): string | null {
  const hinted = family(visit.secChUaPlatform ?? "");
  const claimed = family(visit.userAgent ?? "");
  if (!hinted || !claimed || hinted === claimed) return null;
  if (
    (claimed === "android" && hinted === "linux") ||
    (claimed === "ios" && hinted === "macos")
  ) {
    return null;
  }
  return "Platform hint disagrees with the user agent";
}

function majorFromFullList(value: string): number | null {
  const brands = [...value.matchAll(/"([^"]+)";v="(\d+)/g)];
  const chrome = brands.find(
    (brand) => /chrome/i.test(brand[1] ?? "") && !/headless/i.test(brand[1] ?? ""),
  );
  const headless = brands.find((brand) => /headlesschrome/i.test(brand[1] ?? ""));
  const version = headless?.[2] ?? chrome?.[2];
  return version ? Number(version) : null;
}

function majorFromUserAgent(value: string): number | null {
  const match = /Chrome\/(\d+)/.exec(value);
  return match ? Number(match[1]) : null;
}

function family(value: string): string | null {
  const text = plain(value).toLowerCase();
  if (!text) return null;
  if (/iphone|ipad|ipod|\bios\b/.test(text)) return "ios";
  if (/android/.test(text)) return "android";
  if (/cros|chrome\s?os/.test(text)) return "chromeos";
  if (/mac|darwin/.test(text)) return "macos";
  if (/windows|win64|win32/.test(text)) return "windows";
  if (/linux/.test(text)) return "linux";
  return null;
}

function plain(value: string | null | undefined): string {
  return (value ?? "").replaceAll('"', "").trim();
}
