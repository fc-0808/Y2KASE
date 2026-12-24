# Analytics bot defense

The Visitors dashboard is first-party operational analytics, not an
authentication or fraud-decision system. A request is counted only after it
passes independent edge, request-integrity, automation and cookie checks.

## Active Vercel controls

The production project denies these hosting ranges on every host. The same
list lives in `ABUSIVE_ANALYTICS_IPV4_CIDRS`.

Vercel IP Blocking allows 10 entries, and nothing wider than a /16. The four
Alibaba /24s below use that list. The October ranges are the custom rule
`Singapore cloud proxy farm`: each /13 and /12 is stored as the /16s it
contains, which is the same set of addresses.

September 2026, Alibaba Cloud Singapore (AS45102), four observed /24s:

- `43.119.100.0/24`
- `43.119.104.0/24`
- `47.82.201.0/24`
- `47.82.202.0/24`

October 2026, the one-page proxy farm moved to Tencent Cloud Singapore
(Aceville PTE LTD, AS132203) and Huawei Cloud Singapore (AS136907). Blocking
each /24 failed as soon as the pool rotated, so the deny is the registry
allocation that contained the traffic. The same deny rule also refuses a
headless Chrome script: a client hint containing `HeadlessChrome`, a
`sec-ch-ua-platform` of `Mac OS X`, or a platform version of `10_15_7`.

- `43.128.0.0/13`, `43.152.0.0/13`, `43.160.0.0/12`
- `101.32.0.0/16`, `129.226.0.0/16`, `150.109.0.0/19`
- `49.0.200.0/21`, `101.44.160.0/20`, `111.119.192.0/18`
- `119.8.160.0/19`, `119.13.96.0/20`
- `124.243.128.0/20`, `124.243.160.0/19`, `159.138.120.0/22`
- `188.239.0.0/20`, `188.239.32.0/20`

Do not widen this to all of AS132203 or AS45102. Those ASNs also announce
ranges outside this incident, including Tencent space a supplier can use.
Do not deny Singapore itself. StarHub, Singtel, M1 and Simba had ordinary
browsing sessions and stay allowed. Tencent China (AS45090) is not in this
list; owner and supplier traffic from CN, TW and HK is already omitted from
reports without being blocked at the edge. The shop admin account and the
iPhone signed into it are also omitted. A US VPN was making that phone look
like a Los Angeles shopper. The phone's JA4 is shared with real iPhone
Chrome, so the fingerprint stays in the reports.

`POST /api/track` also has a fixed-window WAF rule:

- Key: JA4 TLS fingerprint
- Limit: 30 requests per 60 seconds
- Exceeded action: deny for 5 minutes

JA4 is deliberate: an IP-only rule does not constrain a rotating proxy pool.
The endpoint is non-critical, so dropping excess analytics is safer than
allowing a fingerprint to amplify database writes. A crawl that waits several
minutes between pages never reaches this limit. Do not lower it to catch that
pace: one JA4 is shared by every shopper on the same Chrome version.

## Residential catalog crawl

On 2026-11-01 the same Chrome presets reappeared on US consumer ISPs
(AT&T, Comcast, Starlink, T-Mobile, Cox, CenturyLink, Cable One), about one
page every six minutes, mostly `/products`. That is a catalog copy using
rented home connections after the Singapore ranges were denied. Do not deny
those ISPs.

Two edge checks cover it:

- Bot Protection is in challenge mode. A client that claims to be a browser
  but fails Vercel's browser check must pass a JavaScript checkpoint.
- `Challenge scripted Chrome` challenges two cases for one hour. A Chrome
  user agent with no `sec-ch-ua` header is a script. Desktop Chrome
  `148.0.0.0`, `149.0.0.0`, and `150.0.0.0` are the crawler's presets. The
  action is a checkpoint, not a refusal: a real browser on those old versions
  passes once and keeps browsing. The crawler uses a new address and a new
  browser profile every page, so it must pass every time. The version match
  ignores `Mobile`, `Edg/`, `OPR/`, and Ecosia. Stable Chrome on 2026-11-03
  is 157. Googlebot is excluded.

On 2026-11-05 the crawler started sending `sec-ch-ua`, so the missing-header
check no longer matched it. Do not add 155, 156, or 157: those versions have
referrers and second-page sessions. Do not switch the version match back to
deny: from June through September a handful of real desktop sessions used
the same sentence and opened a second page.

On 2026-11-06 a Playwright 1.56 headless Chromium (build 141.0.7390.37)
rotated residential proxies about every three minutes. The user agent and
`sec-ch-ua` claimed Mac Chrome 145. `sec-ch-ua-full-version-list` still said
`HeadlessChrome`. The platform hint was `Mac OS X` and the platform version
was `10_15_7`, both copied from the user-agent sentence. A person's Chrome
sends `macOS` and a dotted OS version, and never the HeadlessChrome brand.
The deny rule refuses that set. Do not match the user-agent phrase
`Mac OS X` by itself: real Mac Chrome 145 still uses that sentence.

## December 2026 hosting-network catalog copy

On 2026-12-24 the catalog copy returned on Windows Chrome 157 and 158,
one page per visitor, through M247 (`AS9009`), Latitude.sh (`AS396356`,
`AS262287`), and a Contabo probe of `/products.json` (`AS40021`). Those
ASNs are VPN and hosting networks. Do not deny them: a real shopper on a
commercial VPN can land there. The custom rule `Challenge catalog scrape
networks` challenges those AS numbers for one hour. A person passes once.
A scraper that changes address every page must pass every time.

Do not add Chrome 157 or 158 to `Challenge scripted Chrome`. Some real
desktop sessions still use 158, and the shop admin browser is on 158.
Challenge outdated desktop Chrome only when it also comes from one of
those hosting networks, which the ASN rule already does.

`Deny unused Shopify catalog probes` refuses `/products.json`,
`/collections.json`, and `/cart.json`. This store does not serve those
dumps. `Rate limit catalog HTML by IP` allows 60 `/products` or
`/collections` requests per IP per 60 seconds, then challenges. Do not
key that limit on JA4: real Chrome shoppers share one fingerprint.

## December 2026 Vietnam residential catalog copy

After the hosting networks were challenged, the same one-page catalog walk
continued on Viettel (`AS7552`), FPT (`AS18403`), and VNPT (`AS45899`).
Those are Vietnamese home ISPs, and they are also sold as rotating
residential proxies. Do not deny the country or those ASNs. Real shoppers
in Vietnam arrived on a phone with `vi-VN`.

The scrape visits were desktop Chrome, Windows or Linux, with
`Accept-Language: en-US,en;q=0.9` and no Vietnamese tag. Chrome versions
rotated. The custom rule `Deny Vietnam residential catalog scrape` refuses
that set. A phone, a `vi-VN` browser, Edge, and Opera stay allowed.

Dashboard reporting and `POST /api/track` drop the same rows. A signed-in
visit stays. Do not delete the raw rows.

`page_views.asn` stores `x-vercel-ip-as-number`. `visitors:review` marks a
signed-out desktop visit from those ASNs when that visitor opened only one
page. A VPN shopper who opens a second page stays a shopper. Dashboard
reporting drops the same one-page hosting rows.

The December 24 rows were stored before ASN capture. Dashboard reporting
also drops a signed-out one-page desktop visit when the path is `/products`
or a collection and the user agent is Windows Chrome 157/158 or Linux
Chrome 151. A shopper who opens a product page or the homepage stays in
the count. Do not delete the raw rows.

`npm run visitors:review` reads the latest visits, including CN, TW, and HK,
and prints the rows that match a script. One shared JA4 is not a crawler.
The same fingerprint counts only when at least three visitors each open one
page, send no referrer, stay signed out, and land in three countries or five
cities. A normal Chrome version shares one fingerprint across real shoppers,
and those shoppers have referrers or a second page.

Bot Protection challenges clients that pretend to be a browser. Stripe,
Resend, and Vercel cron do not send a Chrome user agent, so they are not
challenged. Pro allows 40 custom rules. The first rule bypasses
`/api/webhooks/stripe`, `/api/webhooks/resend`, and `/api/cron`. The second
denies SE Ranking, Ahrefs, and Semrush by user agent, including
Semrush's `SiteAuditBot`, whose name does not contain Semrush. Google, Bing, Apple,
and Facebook stay allowed. Do not delete either rule to get back to three.

## Commercial SEO crawlers

SE Ranking (`seranking-backlinks`), Ahrefs, and Semrush build databases they
sell. They do not rank y2kase.com and they do not send shoppers. A walk of
`/products` after the November 2026 resume was 402 requests from SE Ranking,
almost all cache misses. The firewall denies those user agents on every request, including
`SiteAuditBot`. `robots.txt` says the same thing for the next deploy.
Do not widen the deny to Googlebot, Bingbot, Applebot, or Facebook.

Firewall changes are staged before they are live. Always inspect the diff:

```shell
npx vercel@latest firewall ip-blocks list
npx vercel@latest firewall rules list --expand
npx vercel@latest firewall diff
npx vercel@latest firewall publish
```

Attack Mode is the temporary fallback for a new, active site-wide flood. It
challenges legitimate visitors too, so enable it only while investigating and
disable it when targeted controls are live.

## Application controls

`src/app/api/track/route.ts` applies these checks in order:

1. Deny known crawler and confirmed abuse networks before reading the body.
2. Exclude internal fresh-visit QA sessions.
3. Require the current tracker marker, JSON, same-origin Fetch Metadata and a
   matching Origin/Host.
4. Enforce a streaming 2 KiB body limit.
5. Use the maintained `isbot` corpus plus positive automation signals
   (`navigator.webdriver` and contradictory platform/mobile hints).
6. Apply per-IP, per-/24 or /64, per-fingerprint and per-visitor backstops.
7. Require an HMAC-proven HttpOnly visitor cookie before persistence.

The first valid beacon sets `y2k_vid` and `y2k_vproof` but is not counted.
`VisitorTracker` immediately retries it. This preserves a real first page view
while preventing one-shot requests and caller-invented UUIDs from becoming
unique visitors.

`ANALYTICS_COOKIE_SECRET` is optional and falls back to
`BETTER_AUTH_SECRET`. Rotating it is safe: browsers keep their visitor ID,
receive a new proof, and retry before the next view is recorded.

The in-process rate limits are defense in depth, not global enforcement.
Vercel WAF owns the global limit. The local map is hard-capped so high-cardinality
keys cannot exhaust a worker.

## Reporting and incident data

Confirmed abuse ranges are filtered both at capture and in reporting. This
immediately repairs dashboard totals after deployment while preserving raw
rows for incident analysis. Do not delete raw rows during an active incident.

When adding a range:

1. Confirm a shared fingerprint, burst pattern and hosting ASN from raw data.
2. Add the narrowest justified CIDR to Vercel IP Blocking.
3. Add the CIDR to `ABUSIVE_ANALYTICS_IPV4_CIDRS` in
   `src/lib/analytics/bot-defense.ts`. Capture and reporting both match that
   list, so historical rows drop out of the dashboard without a delete.
4. Run `npm run analytics:check`, `npm run typecheck`, `npm run lint`, and
   `npm run build`.
5. Verify that rejected traffic stops while normal Vercel Web Analytics
   continues.
