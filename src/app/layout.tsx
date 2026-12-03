import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import { VisitorTracker } from "@/components/VisitorTracker";
import { INDEXABLE_ROBOTS } from "@/lib/seo";
import { BRAND_TITLE_TEMPLATE, PAGE_COPY } from "@/lib/seo/copy";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// Brand fonts are @font-face rules in globals.css. next/font stamped a class
// hash into the HTML that the production stylesheet did not define, so the
// variables came out empty and the live site fell back to a thin default.

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: PAGE_COPY.home.title,
    template: BRAND_TITLE_TEMPLATE,
  },
  description: PAGE_COPY.home.description,
  openGraph: {
    type: "website",
    siteName: "Y2KASE",
    url: SITE_URL,
    locale: "en_US",
    title: PAGE_COPY.home.title,
    description: PAGE_COPY.home.socialDescription,
    images: [
      {
        url: "/brand/og.webp",
        width: 1200,
        height: 630,
        alt: "Y2KASE — Kawaii & Y2K Phone Cases",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: PAGE_COPY.home.title,
    description: PAGE_COPY.home.socialDescription,
    images: ["/brand/og.webp"],
  },
  authors: [{ name: SITE_NAME, url: "/about" }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "Shopping",
  referrer: "strict-origin-when-cross-origin",
  robots: INDEXABLE_ROBOTS,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      {
        url: "/brand/app-icon-192.png",
        type: "image/png",
        sizes: "192x192",
      },
    ],
    apple: [
      {
        url: "/brand/app-icon-512.png",
        type: "image/png",
        sizes: "512x512",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false, email: false, address: false },
  pinterest: { richPin: true },
  // Site-ownership verification for search/social platforms. Pinterest reads
  // <meta name="p:domain_verify"> to claim y2kase.com (unlocks Rich Pins,
  // catalog ingestion and the Pinterest tag's full attribution).
  verification: {
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
      ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
      : {}),
    other: {
      "p:domain_verify": "4efb02ceeb9f008aabe77ae8f6fed9d1",
      ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
        ? {
            "msvalidate.01":
              process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION,
          }
        : {}),
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#fdf3fb",
  colorScheme: "light",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const pageRequest = {
    secFetchSite: requestHeaders.get("sec-fetch-site"),
    secFetchMode: requestHeaders.get("sec-fetch-mode"),
    secFetchDest: requestHeaders.get("sec-fetch-dest"),
    secFetchUser: requestHeaders.get("sec-fetch-user"),
  };
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className="h-full antialiased"
    >
      <body className="flex min-h-dvh flex-col">
        {/* Decorative only — see `.bg-ambient` in globals.css for why the brand
            gradients are a fixed layer instead of a body background. */}
        <div className="bg-ambient" aria-hidden="true" />
        {/*
          Listing photos are shot on white. Phone browsers will not run
          mix-blend-mode through a sideways-scrolling row, so the white is
          knocked out of the pixels here. The filter has to live in this
          document — Safari ignores filter:url() that points at another file.
          Near-white (every channel high) becomes transparent; a light pink
          or cream pixel stays, because only the darkest channel is measured.
        */}
        <svg
          aria-hidden="true"
          focusable="false"
          width="0"
          height="0"
          className="pointer-events-none absolute"
        >
          <filter
            id="studio-white-knockout"
            colorInterpolationFilters="sRGB"
            x="0"
            y="0"
            width="100%"
            height="100%"
          >
            <feColorMatrix
              in="SourceGraphic"
              type="matrix"
              values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 0 1"
              result="inv"
            />
            <feColorMatrix
              in="inv"
              type="matrix"
              values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 1 0"
              result="r"
            />
            <feColorMatrix
              in="inv"
              type="matrix"
              values="0 1 0 0 0  0 1 0 0 0  0 1 0 0 0  0 0 0 1 0"
              result="g"
            />
            <feColorMatrix
              in="inv"
              type="matrix"
              values="0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0 1 0"
              result="b"
            />
            <feBlend in="r" in2="g" mode="lighten" result="rg" />
            <feBlend in="rg" in2="b" mode="lighten" result="dist" />
            <feComponentTransfer in="dist" result="mask">
              <feFuncR type="table" tableValues="0 0 0.15 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1" />
              <feFuncG type="table" tableValues="0 0 0.15 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1" />
              <feFuncB type="table" tableValues="0 0 0.15 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1" />
            </feComponentTransfer>
            <feColorMatrix
              in="mask"
              type="matrix"
              values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0"
              result="alpha"
            />
            <feComposite in="SourceGraphic" in2="alpha" operator="in" />
          </filter>
        </svg>
        {children}
        <Analytics />
        <SpeedInsights />
        <VisitorTracker pageRequest={pageRequest} />
      </body>
    </html>
  );
}
