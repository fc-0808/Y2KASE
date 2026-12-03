/**
 * Unique on-page copy for collection landings, plus the internal links that
 * should always appear from that URL.
 *
 * Head terms stay in {@link collectionSeo} so titles cannot drift. This module
 * owns the *body* — the paragraph under the grid that stops a character page
 * from being a templated clone of every other character page, and the related
 * links that point at the PAGE_COPY owner for sibling queries (iPhone, MagSafe,
 * parent brand, flagship guides).
 */

import { IPHONE_FIT } from "@/lib/pricing";
import {
  iphone18FitHeading,
  iphone18FitPath,
  isIphone18CollectionSlug,
} from "@/lib/seo/fit-landings";

export type EditorialLink = { href: string; label: string };

export type CollectionEditorial = {
  /** Visible paragraphs below the product grid. */
  paragraphs: string[];
  /** Indexable related URLs. Keep these off noindex facet paths. */
  related: EditorialLink[];
};

const IPHONE: EditorialLink = {
  href: "/devices/iphone",
  label: "iPhone cases",
};
const MAGNETIC_GRIPS: EditorialLink = {
  href: "/devices/magnetic-grips",
  label: "Magnetic grips",
};
const AIRPODS: EditorialLink = {
  href: "/devices/airpods",
  label: "AirPods cases",
};
const STICKERS: EditorialLink = {
  href: "/stationery/stickers",
  label: "Stickers",
};
const MAGSAFE: EditorialLink = {
  href: "/collections/magsafe",
  label: "MagSafe phone cases",
};
const KAWAII: EditorialLink = {
  href: "/collections/kawaii",
  label: "Kawaii phone cases",
};
const Y2K: EditorialLink = {
  href: "/collections/y2k",
  label: "Y2K phone cases",
};
const INSIGHTS: EditorialLink = {
  href: "/insights",
  label: "What's in the catalog",
};

const BODIES: Record<string, CollectionEditorial> = {
  sanrio: {
    paragraphs: [
      `Sanrio phone cases at Y2KASE cover the characters people actually search for — Hello Kitty, Kuromi, My Melody, Cinnamoroll and the rest of the crew — on iPhone 18 Pro and iPhone 18 Pro Max, and on ${IPHONE_FIT.throughShort}. There is no base iPhone 18 case. Each character has its own landing page so a Kuromi shopper is not stuck filtering a mixed Sanrio grid.`,
      "Designs run from classic red-bow Hello Kitty to darker Kuromi palettes. Cases marked MagSafe snap to chargers and wallets; unmarked cases are sold as regular snap-on covers. A magnetic ring holder is a separate collection. Charms and grips are sold as styles on the product page, not as a separate Sanrio-only SKU.",
    ],
    related: [
      {
        href: iphone18FitPath("sanrio"),
        label: iphone18FitHeading("Sanrio"),
      },
      { href: "/collections/hello-kitty", label: "Hello Kitty phone cases" },
      { href: "/collections/kuromi", label: "Kuromi phone cases" },
      { href: "/collections/my-melody", label: "My Melody phone cases" },
      { href: "/blog/sanrio-phone-case-guide", label: "Sanrio character guide" },
      IPHONE,
      MAGSAFE,
    ],
  },
  "hello-kitty": {
    paragraphs: [
      `Hello Kitty phone cases here are the classic Sanrio look: red bow, clean lines, and the easy-to-gift palette people expect. iPhone 18 Pro cases and iPhone 18 Pro Max cases are cut for that lineup — there is no base iPhone 18 — along with ${IPHONE_FIT.dash}. Pick the exact model on the product page so the camera opening matches.`,
      "If you want the rest of the Sanrio universe, start from the Sanrio collection rather than mixing Hello Kitty with Kuromi on this URL — this page is only for Hello Kitty. MagSafe-marked Hello Kitty cases snap to MagSafe chargers; others do not.",
    ],
    related: [
      {
        href: iphone18FitPath("hello-kitty"),
        label: iphone18FitHeading("Hello Kitty"),
      },
      { href: "/collections/sanrio", label: "All Sanrio phone cases" },
      { href: "/collections/kuromi", label: "Kuromi phone cases" },
      { href: "/blog/sanrio-phone-case-guide", label: "Sanrio character guide" },
      IPHONE,
      MAGSAFE,
    ],
  },
  kuromi: {
    paragraphs: [
      "Kuromi phone cases are the Sanrio option with an edge — purple, black, and punk-pastel instead of the red-bow Hello Kitty look. Every case on this page is filed as Kuromi, so you are not scrolling past My Melody to find her.",
      `Available for iPhone 18 Pro Max and iPhone 18 Pro — there is no base iPhone 18 — and for ${IPHONE_FIT.throughShort}. MagSafe-labelled Kuromi cases have a reviewed magnet ring; if MagSafe is not marked, treat it as a regular case. Charms and grips attach from the style selector on each product.`,
    ],
    related: [
      {
        href: iphone18FitPath("kuromi"),
        label: iphone18FitHeading("Kuromi"),
      },
      { href: "/collections/sanrio", label: "All Sanrio phone cases" },
      { href: "/collections/hello-kitty", label: "Hello Kitty phone cases" },
      { href: "/blog/sanrio-phone-case-guide", label: "Sanrio character guide" },
      IPHONE,
      MAGSAFE,
    ],
  },
  "my-melody": {
    paragraphs: [
      "My Melody phone cases are the soft-pink Sanrio lane — cottagecore, bows, and a gentler palette than Kuromi. This page is My Melody only; sister characters live on their own collections under Sanrio.",
      `iPhone 18 Pro and iPhone 18 Pro Max have their own page. Earlier phones on this collection run ${IPHONE_FIT.dash}. Use the MagSafe badge on the product, not the character, to decide whether a charger or wallet will snap on.`,
    ],
    related: [
      { href: "/collections/sanrio", label: "All Sanrio phone cases" },
      { href: "/collections/kuromi", label: "Kuromi phone cases" },
      { href: "/blog/sanrio-phone-case-guide", label: "Sanrio character guide" },
      IPHONE,
      MAGSAFE,
    ],
  },
  cinnamoroll: {
    paragraphs: [
      `Cinnamoroll phone cases are the pastel-blue Sanrio sky-pup look — calmer than Hello Kitty, softer than Kuromi. iPhone 18 Pro and iPhone 18 Pro Max have their own page. Earlier phones here run ${IPHONE_FIT.throughShort}, with MagSafe called out per product after review.`,
    ],
    related: [
      { href: "/collections/sanrio", label: "All Sanrio phone cases" },
      { href: "/blog/sanrio-phone-case-guide", label: "Sanrio character guide" },
      IPHONE,
      MAGSAFE,
    ],
  },
  miffy: {
    paragraphs: [
      `Miffy cases follow Dick Bruna's simple bunny — graphic, a little Dutch-modern, and less busy than Sanrio character art. iPhone 18 Pro and iPhone 18 Pro Max cases have their own page. This collection is the whole Miffy line: iPhone cases for ${IPHONE_FIT.dash}, plus AirPods cases and other devices when they are in stock.`,
      "MagSafe compatibility is a product-level mark on iPhone cases, not a Miffy-wide promise, and it does not apply to AirPods. If you want character cases more generally, the character index and kawaii collection sit alongside this page.",
    ],
    related: [KAWAII, IPHONE, MAGSAFE, INSIGHTS],
  },
  tamagotchi: {
    paragraphs: [
      `Tamagotchi phone cases bring the original digital-pet shell language — chunky pixels, device nostalgia, early-2000s color — onto ${IPHONE_FIT.throughShort}. iPhone 18 Pro and iPhone 18 Pro Max have their own page. They sit next to our Y2K collection rather than replacing it: Tamagotchi is the character, Y2K is the broader finish and era.`,
    ],
    related: [Y2K, IPHONE, MAGSAFE, INSIGHTS],
  },
  pompompurin: {
    paragraphs: [
      "Pompompurin phone cases are Sanrio's pudding dog — the yellow beret, the brown floppy ears, and a warmer palette than Cinnamoroll. This page is only Pompompurin, so you are not filtering a mixed Sanrio grid.",
      `iPhone 18 Pro and iPhone 18 Pro Max have their own page. Earlier phones here run ${IPHONE_FIT.throughShort}. Pompompurin AirPods stay on this collection.`,
    ],
    related: [
      { href: "/collections/sanrio", label: "All Sanrio phone cases" },
      { href: "/collections/cinnamoroll", label: "Cinnamoroll phone cases" },
      IPHONE,
      MAGSAFE,
    ],
  },
  rilakkuma: {
    paragraphs: [
      `Rilakkuma phone cases are San-X's relaxed bear — honey browns, lazy poses, and the Korilakkuma / Kiiroitori friends when we stock them as their own child pages. Fit is ${IPHONE_FIT.dash}, Pro and Pro Max.`,
    ],
    related: [KAWAII, IPHONE, MAGSAFE],
  },
  kawaii: {
    paragraphs: [
      "Kawaii phone cases is the umbrella for the cute, pastel, character-forward side of Y2KASE — not a synonym for Sanrio, and not the same query as Y2K. Sanrio, Miffy and originals all appear here when they read as kawaii; chrome and holographic Y2K finishes have their own collection.",
      `Shop ${IPHONE_FIT.dash} cases, then narrow by MagSafe or by a specific character if you already know who you want.`,
    ],
    related: [
      { href: "/collections/sanrio", label: "Sanrio phone cases" },
      { href: "/collections/originals", label: "Original phone cases" },
      Y2K,
      IPHONE,
      MAGSAFE,
      INSIGHTS,
    ],
  },
  y2k: {
    paragraphs: [
      "Y2K phone cases at Y2KASE means early-2000s finishes: holographic, chrome, glitter, Tamagotchi energy — not every cute character case in the catalog. If you want Hello Kitty specifically, use that character page; this one is for the era and the shine.",
      `${IPHONE_FIT.throughShort}, including Pro and Pro Max. MagSafe is labelled per case after the merchandising review described in our MagSafe notes.`,
    ],
    related: [
      { href: "/collections/tamagotchi", label: "Tamagotchi phone cases" },
      { href: "/blog/best-y2k-phone-cases-2026", label: "Y2K case trends" },
      { href: "/blog/how-we-verify-magsafe", label: "How we verify MagSafe" },
      KAWAII,
      IPHONE,
      MAGSAFE,
    ],
  },
  magsafe: {
    paragraphs: [
      "MagSafe phone cases on this page snap to MagSafe chargers and wallets. The magnet is often only a flat disc. A raised ring holder is a different shop — see Magnetic Ring Holder — and a MagSafe case does not have to include one. Unmarked cases stay off this URL so a shopper is not guessing.",
      `Alignment follows Apple's MagSafe layout on ${IPHONE_FIT.throughShort} (including Pro and Pro Max). Wallets and chargers from other brands still vary; the badge means the case can snap, not that it has a ring holder.`,
    ],
    related: [
      { href: "/collections/magnetic-ring", label: "Magnetic ring holders" },
      MAGNETIC_GRIPS,
      { href: "/blog/how-we-verify-magsafe", label: "How we verify MagSafe" },
      IPHONE,
      KAWAII,
      INSIGHTS,
    ],
  },
  "magnetic-ring": {
    paragraphs: [
      "These iPhone cases have a raised magnetic ring holder on the back — a hoop you can see, often with a character in the middle. Every case here is MagSafe, because that ring sits on the magnet. The MagSafe collection is wider: most MagSafe cases have only a flat magnet and no ring holder.",
      "Pop sockets, kickstand flaps, camera rings and printed circles are not this shop. If the photos do not show the raised hoop, the case stays on the MagSafe page or off both.",
    ],
    related: [MAGSAFE, IPHONE, KAWAII, INSIGHTS],
  },
  originals: {
    paragraphs: [
      "Original phone cases are Y2KASE designs that are not tied to a licensed character — clouds, bows, animals, holographic finishes without a Sanrio or Disney mark. Licensed IP is filed on its own brand or character page so this collection cannot accidentally mix a Hello Kitty case in.",
    ],
    related: [KAWAII, Y2K, IPHONE, MAGSAFE, INSIGHTS],
  },
  chiikawa: {
    paragraphs: [
      `Chiikawa phone cases are Nagano's little creatures on iPhone 18 Pro and iPhone 18 Pro Max, and on ${IPHONE_FIT.throughShort}. There is no base iPhone 18 case. This collection also stocks Chiikawa AirPods cases — those are a different product, so the card says which one you are looking at.`,
    ],
    related: [IPHONE, MAGSAFE, KAWAII],
  },
  anime: {
    paragraphs: [
      "Anime phone cases collect manga- and anime-inspired designs that are not already filed under a more specific licensed brand page. If a case is clearly Sanrio, Pokémon or Chiikawa, it lives there; this page is the remaining anime look.",
    ],
    related: [
      { href: "/collections/pokemon", label: "Pokémon phone cases" },
      KAWAII,
      IPHONE,
      MAGSAFE,
    ],
  },
};

const KIND_FALLBACK_RELATED: EditorialLink[] = [IPHONE, MAGSAFE, KAWAII];

function uniqueRelated(links: EditorialLink[]): EditorialLink[] {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.href)) return false;
    seen.add(link.href);
    return true;
  });
}

/**
 * Body copy + related links for a collection landing. Curated slugs get
 * unique paragraphs; everyone else gets a short, name-specific fallback so
 * we never emit another "Shop {name} — kawaii, Y2K and holographic" clone
 * as the only on-page text.
 */
export function collectionEditorial(input: {
  slug: string;
  name: string;
  kind?: string | null;
  parent?: { slug: string; name: string } | null;
  stockedDeviceIds?: string[];
}): CollectionEditorial {
  const curated = BODIES[input.slug];
  const base = curated
    ? editorialFromCurated(curated, input.parent)
    : editorialFallback(input);

  return withIphone18FitLink(
    withDeviceRelated(base, input.stockedDeviceIds, input.slug),
    input,
  );
}

/** The character page points at its iPhone 18 URL when that page can have stock. */
function withIphone18FitLink(
  editorial: CollectionEditorial,
  input: { slug: string; name: string; stockedDeviceIds?: string[] },
): CollectionEditorial {
  if (!isIphone18CollectionSlug(input.slug)) return editorial;
  const ids = input.stockedDeviceIds;
  if (ids && ids.length > 0 && !ids.includes("iphone")) return editorial;
  const href = iphone18FitPath(input.slug);
  if (editorial.related.some((link) => link.href === href)) return editorial;
  return {
    paragraphs: editorial.paragraphs,
    related: uniqueRelated([
      { href, label: iphone18FitHeading(input.name) },
      ...editorial.related,
    ]),
  };
}

function editorialFromCurated(
  curated: CollectionEditorial,
  parent?: { slug: string; name: string } | null,
): CollectionEditorial {
  const parentLink =
    parent &&
    !curated.related.some((link) => link.href === `/collections/${parent.slug}`)
      ? [
          {
            href: `/collections/${parent.slug}`,
            label: `${parent.name} phone cases`,
          },
        ]
      : [];
  return {
    paragraphs: curated.paragraphs,
    related: uniqueRelated([...parentLink, ...curated.related]),
  };
}

function editorialFallback(input: {
  slug: string;
  name: string;
  kind?: string | null;
  parent?: { slug: string; name: string } | null;
}): CollectionEditorial {
  const parent = input.parent;
  const paragraphs = [
    parent
      ? `${input.name} phone cases at Y2KASE sit under ${parent.name}. This page is only ${input.name} — ${IPHONE_FIT.throughShort}, including Pro and Pro Max — so you are not filtering a mixed ${parent.name} grid.`
      : `${input.name} phone cases at Y2KASE are built for ${IPHONE_FIT.throughShort}, including Pro and Pro Max. MagSafe is labelled on the product after review, not assumed from the collection name.`,
  ];

  const related: EditorialLink[] = [];
  if (parent) {
    related.push({
      href: `/collections/${parent.slug}`,
      label: `${parent.name} phone cases`,
    });
  }
  related.push(...KIND_FALLBACK_RELATED);
  return { paragraphs, related: uniqueRelated(related) };
}

/**
 * Related links follow the stocked mix: AirPods-only pages must not point
 * shoppers at MagSafe, and a collection that actually sells AirPods should
 * name `/devices/airpods` — the URL that owns that query.
 */
function withDeviceRelated(
  editorial: CollectionEditorial,
  stockedDeviceIds: string[] | undefined,
  slug: string,
): CollectionEditorial {
  const ids = stockedDeviceIds ?? [];
  const airpodsOnly = ids.length === 1 && ids[0] === "airpods";
  let related = editorial.related;
  if (airpodsOnly) {
    related = related.filter((link) => link.href !== MAGSAFE.href);
  }
  if (ids.includes("airpods") && slug !== "magsafe") {
    related = uniqueRelated([AIRPODS, ...related]);
  }
  if (ids.includes("stickers") && slug !== "magsafe") {
    related = uniqueRelated([STICKERS, ...related]);
  }
  return { paragraphs: editorial.paragraphs, related };
}
