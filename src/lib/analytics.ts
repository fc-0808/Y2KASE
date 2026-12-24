import {
  and,
  count,
  countDistinct,
  desc,
  gte,
  isNull,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db, isDbConfigured } from "@/lib/db";
import { pageViews, type NewPageView } from "@/lib/db/schema";
import {
  ANALYTICS_EXCLUDED_IPV4_CIDRS,
  isBotUserAgent,
} from "@/lib/analytics/bot-defense";
import {
  CATALOG_SCRAPE_ASNS,
  PINNED_CATALOG_CHROME_BRANCHES,
  isVietnamResidentialCatalogScrape,
  reviewVisitor,
} from "@/lib/analytics/visitor-review";

// ─────────────────────────────────────────────────────────────────────────────
// Internal-traffic exclusion
//
// Visits originating from these countries (predominantly the store owner and
// suppliers, not real customers — shoppers are mostly US/EU) and from localhost
// IPs (the owner's own dev/preview hits) are filtered out of every reporting
// query so the dashboard reflects genuine shopper traffic. Rows with an unknown
// country/IP are kept (could be a real visitor whose geo simply wasn't resolved).
// ─────────────────────────────────────────────────────────────────────────────

const EXCLUDED_COUNTRIES = ["CN", "TW", "HK"] as const;
const EXCLUDED_IPS = ["::1", "127.0.0.1", "0.0.0.0"] as const;
/**
 * The shop admin account, and the iPhone browser signed into it. A US VPN
 * makes those visits look like Los Angeles shoppers. The JA4 on that phone is
 * shared with real Safari and iPhone Chrome, so it is not an exclusion.
 */
export const DASHBOARD_EXCLUDED_USER_IDS = [
  "PFW51KgPJxLMre7AY0DWPD9BrpKw4YR1",
] as const;
export const DASHBOARD_EXCLUDED_VISITOR_IDS = [
  "3cf803ab-33ed-4efa-b89e-d79e925af48e",
] as const;
const EXCLUDED_CIDR_LIST = ANALYTICS_EXCLUDED_IPV4_CIDRS.join(",");

/**
 * A stored row that is a script, not a shopper.
 * The 148–150 presets and the pinned 154/152 branches are catalog crawls.
 * The crawl rotates the patch number, so the match is the branch, not one build.
 * Headless Chrome and the copied Mac OS X platform hints are the same class.
 */
const pinnedCatalogChromeBranch = PINNED_CATALOG_CHROME_BRANCHES.map(
  (branch) => branch.replaceAll(".", "\\."),
).join("|");
const catalogScrapeAsnList = CATALOG_SCRAPE_ASNS.join(",");

const scriptedVisit = sql`(
  (
    ${pageViews.userAgent} ~ 'Chrome/14[89]\\.0\\.0\\.0|Chrome/150\\.0\\.0\\.0'
    AND ${pageViews.userAgent} !~ 'Mobile|Edg/|OPR/|Ecosia'
    AND coalesce(${pageViews.device}, 'desktop') = 'desktop'
  )
  OR coalesce(${pageViews.userAgent}, '') ILIKE '%HeadlessChrome%'
  OR coalesce(${pageViews.secChUa}, '') ILIKE '%HeadlessChrome%'
  OR coalesce(${pageViews.secChUaFullVersionList}, '') ILIKE '%HeadlessChrome%'
  OR (
    coalesce(${pageViews.secChUaFullVersionList}, '') ~ ${pinnedCatalogChromeBranch}
    AND coalesce(${pageViews.userAgent}, '') !~ 'Mobile|Edg/|OPR/|Ecosia'
    AND coalesce(${pageViews.device}, 'desktop') = 'desktop'
  )
  OR coalesce(${pageViews.secChUaPlatform}, '') ILIKE '%Mac OS X%'
  OR replace(coalesce(${pageViews.secChUaPlatformVersion}, ''), '"', '') = '10_15_7'
  OR (
    coalesce(${pageViews.asn}, '') = ANY (string_to_array(${catalogScrapeAsnList}, ','))
    AND coalesce(${pageViews.device}, 'desktop') = 'desktop'
    AND ${pageViews.userId} IS NULL
    AND (
      SELECT count(*)
      FROM page_views AS hosting_visit
      WHERE hosting_visit.visitor_id = ${pageViews.visitorId}
    ) = 1
  )
  OR (
    ${pageViews.userId} IS NULL
    AND coalesce(${pageViews.device}, 'desktop') = 'desktop'
    AND ${pageViews.userAgent} !~ 'Mobile|Edg/|OPR/|Ecosia'
    AND (
      (
        ${pageViews.userAgent} ~ 'Windows NT'
        AND ${pageViews.userAgent} ~ 'Chrome/15[78]\\.0\\.0\\.0'
        AND (
          ${pageViews.path} = '/products'
          OR ${pageViews.path} LIKE '/products?%'
          OR ${pageViews.path} LIKE '/collections%'
        )
      )
      OR (
        ${pageViews.userAgent} ~ 'Linux x86_64'
        AND ${pageViews.userAgent} ~ 'Chrome/151\\.0\\.0\\.0'
      )
    )
    AND (
      SELECT count(*)
      FROM page_views AS catalog_visit
      WHERE catalog_visit.visitor_id = ${pageViews.visitorId}
    ) = 1
  )
  OR (
    ${pageViews.country} = 'VN'
    AND ${pageViews.userId} IS NULL
    AND coalesce(${pageViews.device}, 'desktop') = 'desktop'
    AND coalesce(${pageViews.userAgent}, '') ~ 'Chrome/'
    AND ${pageViews.userAgent} ~ 'Windows NT|Linux x86_64'
    AND ${pageViews.userAgent} !~ 'Mobile|Edg/|OPR/|Ecosia'
    AND coalesce(${pageViews.acceptLanguage}, '') <> ''
    AND ${pageViews.acceptLanguage} !~* '(^|[,;[:space:]])vi([^a-z]|$)'
  )
)`;

/** SQL predicate: keep rows that are not internal owner/supplier traffic. */
const humanTraffic = and(
  or(
    isNull(pageViews.country),
    notInArray(pageViews.country, EXCLUDED_COUNTRIES as unknown as string[]),
  ),
  or(
    isNull(pageViews.ip),
    notInArray(pageViews.ip, EXCLUDED_IPS as unknown as string[]),
  ),
  or(
    isNull(pageViews.userId),
    notInArray(pageViews.userId, [...DASHBOARD_EXCLUDED_USER_IDS]),
  ),
  notInArray(pageViews.visitorId, [...DASHBOARD_EXCLUDED_VISITOR_IDS]),
  // Exclude crawler infrastructure and confirmed abuse ranges. Applying the
  // same list at query time repairs historical reports without deleting the
  // raw incident evidence, while /api/track prevents new rows at capture time.
  // The text guard keeps one malformed address from aborting the whole report.
  or(
    isNull(pageViews.ip),
    sql`NOT (
      ${pageViews.ip} ~ '^[0-9]{1,3}([.][0-9]{1,3}){3}$'
      AND ${pageViews.ip}::inet <<= ANY (string_to_array(${EXCLUDED_CIDR_LIST}, ',')::inet[])
    )`,
  ),
  sql`NOT ${scriptedVisit}`,
);

/** Combine the human-traffic filter with an optional extra condition. */
function withHumanGeo(extra?: SQL): SQL {
  return (extra ? and(extra, humanTraffic) : humanTraffic) as SQL;
}

// ─────────────────────────────────────────────────────────────────────────────
// User-Agent parsing
//
// A tiny, dependency-free classifier. We don't need pixel-perfect detection —
// just enough to bucket traffic by device/browser/OS and to flag obvious bots
// so they don't pollute the human-visitor numbers.
// ─────────────────────────────────────────────────────────────────────────────

export type ParsedUA = {
  device: "mobile" | "tablet" | "desktop" | "bot";
  browser: string;
  os: string;
};

export function parseUserAgent(ua: string | null | undefined): ParsedUA {
  const s = ua ?? "";
  if (isBotUserAgent(s)) {
    return { device: "bot", browser: "Bot", os: "Bot" };
  }

  const isTablet = /ipad|tablet|(android(?!.*mobile))/i.test(s);
  const isMobile = /mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(s);
  const device: ParsedUA["device"] = isTablet
    ? "tablet"
    : isMobile
      ? "mobile"
      : "desktop";

  let browser = "Unknown";
  if (/edg\//i.test(s)) browser = "Edge";
  else if (/opr\/|opera/i.test(s)) browser = "Opera";
  else if (/samsungbrowser/i.test(s)) browser = "Samsung Internet";
  else if (/chrome|crios/i.test(s)) browser = "Chrome";
  else if (/firefox|fxios/i.test(s)) browser = "Firefox";
  else if (/safari/i.test(s)) browser = "Safari";

  let os = "Unknown";
  if (/windows nt/i.test(s)) os = "Windows";
  else if (/iphone|ipad|ipod/i.test(s)) os = "iOS";
  else if (/mac os x/i.test(s)) os = "macOS";
  else if (/android/i.test(s)) os = "Android";
  else if (/linux/i.test(s)) os = "Linux";

  return { device, browser, os };
}

// ─────────────────────────────────────────────────────────────────────────────
// Recording
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Persist a single page view. Best-effort: analytics must never break a page,
 * so callers should not await this in the critical path and we swallow errors.
 */
export async function recordPageView(input: NewPageView): Promise<void> {
  if (!isDbConfigured()) return;
  try {
    await db.insert(pageViews).values(input);
  } catch (err) {
    console.error(
      "[analytics] failed to record page view:",
      err instanceof Error ? err.message : err,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Reporting (admin)
// ─────────────────────────────────────────────────────────────────────────────

export type VisitorOverview = {
  totalViews: number;
  uniqueVisitors: number;
  viewsToday: number;
  uniqueToday: number;
  views7d: number;
  unique7d: number;
};

export type RecentVisit = {
  id: number;
  visitorId: string;
  userId: string | null;
  path: string;
  referrer: string | null;
  landingQuery: string | null;
  ip: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  latitude: string | null;
  longitude: string | null;
  timezone: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  userAgent: string | null;
  secChUa: string | null;
  secChUaMobile: string | null;
  secChUaPlatform: string | null;
  secChUaFullVersionList: string | null;
  secChUaPlatformVersion: string | null;
  secChUaArch: string | null;
  secChUaModel: string | null;
  secChUaBitness: string | null;
  secFetchSite: string | null;
  secFetchMode: string | null;
  secFetchDest: string | null;
  secFetchUser: string | null;
  acceptLanguage: string | null;
  ja4Digest: string | null;
  asn: string | null;
  /** Previous page view from the same visitor id, if any. */
  previousAt: Date | null;
  createdAt: Date;
};

export function isCatalogCrawlerVisit(input: {
  userAgent: string | null | undefined;
  device?: string | null;
  secChUa?: string | null;
  secChUaFullVersionList?: string | null;
  secChUaPlatform?: string | null;
  secChUaPlatformVersion?: string | null;
  country?: string | null;
  userId?: string | null;
  acceptLanguage?: string | null;
}): boolean {
  return (
    reviewVisitor({ id: 0, visitorId: "", ...input }).crawler ||
    isVietnamResidentialCatalogScrape(input)
  );
}

/** Major version from a Chrome-family user agent, for the visitors table. */
export function chromeMajorVersion(ua: string | null | undefined): string | null {
  const match = /(?:Chrome|CriOS|Edg|OPR)\/(\d+)/.exec(ua ?? "");
  return match?.[1] ?? null;
}

export type DailyTrafficReading = {
  /** Hong Kong calendar day, YYYY-MM-DD. */
  day: string;
  visitors: number;
};

export type CountRow = { label: string; value: number };
export type DailyPoint = { date: string; views: number; uniques: number };

/** Returns midnight of the current day in Hong Kong Time (UTC+8). */
const startOfToday = () => {
  const hkDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date()); // e.g. "2026-06-07"
  return new Date(`${hkDate}T00:00:00+08:00`);
};
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

const EMPTY_OVERVIEW: VisitorOverview = {
  totalViews: 0,
  uniqueVisitors: 0,
  viewsToday: 0,
  uniqueToday: 0,
  views7d: 0,
  unique7d: 0,
};

export async function getVisitorOverview(): Promise<VisitorOverview> {
  if (!isDbConfigured()) return EMPTY_OVERVIEW;

  const today = startOfToday();
  const weekAgo = daysAgo(7);

  const [[all], [todayRow], [weekRow]] = await Promise.all([
    db
      .select({
        views: count(),
        uniques: countDistinct(pageViews.visitorId),
      })
      .from(pageViews)
      .where(withHumanGeo()),
    db
      .select({
        views: count(),
        uniques: countDistinct(pageViews.visitorId),
      })
      .from(pageViews)
      .where(withHumanGeo(gte(pageViews.createdAt, today))),
    db
      .select({
        views: count(),
        uniques: countDistinct(pageViews.visitorId),
      })
      .from(pageViews)
      .where(withHumanGeo(gte(pageViews.createdAt, weekAgo))),
  ]);

  return {
    totalViews: all?.views ?? 0,
    uniqueVisitors: all?.uniques ?? 0,
    viewsToday: todayRow?.views ?? 0,
    uniqueToday: todayRow?.uniques ?? 0,
    views7d: weekRow?.views ?? 0,
    unique7d: weekRow?.uniques ?? 0,
  };
}

export async function getRecentVisits(limit = 100): Promise<RecentVisit[]> {
  if (!isDbConfigured()) return [];
  return db
    .select({
      id: pageViews.id,
      visitorId: pageViews.visitorId,
      userId: pageViews.userId,
      path: pageViews.path,
      referrer: pageViews.referrer,
      landingQuery: pageViews.landingQuery,
      ip: pageViews.ip,
      country: pageViews.country,
      region: pageViews.region,
      city: pageViews.city,
      latitude: pageViews.latitude,
      longitude: pageViews.longitude,
      timezone: pageViews.timezone,
      device: pageViews.device,
      browser: pageViews.browser,
      os: pageViews.os,
      userAgent: pageViews.userAgent,
      secChUa: pageViews.secChUa,
      secChUaMobile: pageViews.secChUaMobile,
      secChUaPlatform: pageViews.secChUaPlatform,
      secChUaFullVersionList: pageViews.secChUaFullVersionList,
      secChUaPlatformVersion: pageViews.secChUaPlatformVersion,
      secChUaArch: pageViews.secChUaArch,
      secChUaModel: pageViews.secChUaModel,
      secChUaBitness: pageViews.secChUaBitness,
      secFetchSite: pageViews.secFetchSite,
      secFetchMode: pageViews.secFetchMode,
      secFetchDest: pageViews.secFetchDest,
      secFetchUser: pageViews.secFetchUser,
      acceptLanguage: pageViews.acceptLanguage,
      ja4Digest: pageViews.ja4Digest,
      asn: pageViews.asn,
      previousAt: sql<Date | null>`(
        SELECT max(older.created_at)
        FROM page_views AS older
        WHERE older.visitor_id = page_views.visitor_id
          AND older.created_at < page_views.created_at
      )`,
      createdAt: pageViews.createdAt,
    })
    .from(pageViews)
    .where(withHumanGeo())
    .orderBy(desc(pageViews.createdAt))
    .limit(limit);
}

export async function getTopPages(limit = 8): Promise<CountRow[]> {
  if (!isDbConfigured()) return [];
  const rows = await db
    .select({ label: pageViews.path, value: count() })
    .from(pageViews)
    .where(withHumanGeo(gte(pageViews.createdAt, daysAgo(30))))
    .groupBy(pageViews.path)
    .orderBy(desc(count()))
    .limit(limit);
  return rows.map((r) => ({ label: r.label, value: r.value }));
}

export async function getTopCountries(limit = 8): Promise<CountRow[]> {
  if (!isDbConfigured()) return [];
  const rows = await db
    .select({ label: pageViews.country, value: count() })
    .from(pageViews)
    .where(
      withHumanGeo(
        and(
          gte(pageViews.createdAt, daysAgo(30)),
          sql`${pageViews.country} is not null`,
        ),
      ),
    )
    .groupBy(pageViews.country)
    .orderBy(desc(count()))
    .limit(limit);
  return rows.map((r) => ({ label: r.label ?? "Unknown", value: r.value }));
}

export async function getDeviceBreakdown(): Promise<CountRow[]> {
  if (!isDbConfigured()) return [];
  const rows = await db
    .select({ label: pageViews.device, value: count() })
    .from(pageViews)
    .where(withHumanGeo(gte(pageViews.createdAt, daysAgo(30))))
    .groupBy(pageViews.device)
    .orderBy(desc(count()));
  return rows.map((r) => ({ label: r.label ?? "Unknown", value: r.value }));
}

const hkDay = sql`(${pageViews.createdAt} at time zone 'Asia/Hong_Kong')::date`;

/** Hong Kong daily shopper totals, newest first. Scripted visits are already removed. */
export async function getDailyTrafficReading(
  days = 10,
): Promise<DailyTrafficReading[]> {
  if (!isDbConfigured()) return [];
  const today = startOfToday();
  const since = new Date(today.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      day: sql<string>`to_char(${hkDay}, 'YYYY-MM-DD')`,
      visitors: countDistinct(pageViews.visitorId),
    })
    .from(pageViews)
    .where(withHumanGeo(gte(pageViews.createdAt, since)))
    .groupBy(hkDay);

  const byDay = new Map(rows.map((row) => [row.day, Number(row.visitors)]));
  const out: DailyTrafficReading[] = [];
  for (let i = 0; i < days; i++) {
    const key = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Hong_Kong",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(today.getTime() - i * 24 * 60 * 60 * 1000));
    out.push({ day: key, visitors: byDay.get(key) ?? 0 });
  }
  return out;
}

/** Daily views + uniques for the last `days` days, oldest → newest. */
export async function getDailyViews(days = 14): Promise<DailyPoint[]> {
  if (!isDbConfigured()) return [];
  const since = daysAgo(days);
  const rows = await db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${pageViews.createdAt}), 'YYYY-MM-DD')`,
      views: count(),
      uniques: countDistinct(pageViews.visitorId),
    })
    .from(pageViews)
    .where(withHumanGeo(gte(pageViews.createdAt, since)))
    .groupBy(sql`date_trunc('day', ${pageViews.createdAt})`)
    .orderBy(sql`date_trunc('day', ${pageViews.createdAt})`);

  // Fill gaps so the chart has a continuous axis.
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: DailyPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = daysAgo(i);
    const key = d.toISOString().slice(0, 10);
    const hit = byDay.get(key);
    out.push({
      date: key,
      views: hit?.views ?? 0,
      uniques: hit?.uniques ?? 0,
    });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Range-aware traffic trend (powers the admin chart's time-range selector)
// ─────────────────────────────────────────────────────────────────────────────

export type TrendRangeKey = "7d" | "14d" | "30d" | "90d" | "12m";

export type TrendPoint = {
  /** Stable bucket key (YYYY-MM-DD or YYYY-MM). */
  key: string;
  /** Compact axis label. */
  short: string;
  /** Full label for tooltips. */
  full: string;
  views: number;
  uniques: number;
};

export const TREND_RANGES: { key: TrendRangeKey; label: string }[] = [
  { key: "7d", label: "7 days" },
  { key: "14d", label: "14 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "12m", label: "12 months" },
];

const MONTH_FMT = new Intl.DateTimeFormat("en-US", { month: "short" });
const MONTH_YEAR_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
});
const DAY_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

/**
 * Unified visitor trend for the dashboard chart. Short ranges bucket by day;
 * the 12-month range buckets by calendar month. Gaps are zero-filled so the
 * axis is continuous. Always filtered to genuine human traffic.
 */
export async function getViewsTrend(range: TrendRangeKey): Promise<TrendPoint[]> {
  if (!isDbConfigured()) return [];

  if (range === "12m") {
    const since = new Date();
    since.setMonth(since.getMonth() - 11, 1);
    since.setHours(0, 0, 0, 0);

    const rows = await db
      .select({
        bucket: sql<string>`to_char(date_trunc('month', ${pageViews.createdAt}), 'YYYY-MM')`,
        views: count(),
        uniques: countDistinct(pageViews.visitorId),
      })
      .from(pageViews)
      .where(withHumanGeo(gte(pageViews.createdAt, since)))
      .groupBy(sql`date_trunc('month', ${pageViews.createdAt})`);

    const byBucket = new Map(rows.map((r) => [r.bucket, r]));
    const out: TrendPoint[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const hit = byBucket.get(key);
      out.push({
        key,
        short: MONTH_FMT.format(d),
        full: MONTH_YEAR_FMT.format(d),
        views: hit?.views ?? 0,
        uniques: hit?.uniques ?? 0,
      });
    }
    return out;
  }

  const days = range === "7d" ? 7 : range === "14d" ? 14 : range === "30d" ? 30 : 90;
  const series = await getDailyViews(days);
  return series.map((p) => {
    const d = new Date(`${p.date}T00:00:00`);
    return {
      key: p.date,
      short: DAY_FMT.format(d),
      full: DAY_FMT.format(d),
      views: p.views,
      uniques: p.uniques,
    };
  });
}
