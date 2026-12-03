/**
 * Admin collection picker order.
 *
 * Originals is the shelf for a design with no character, so it stays first.
 * Sanrio is the house brand: its common characters stay in the order shoppers
 * name them, and the rest of that crew follows alphabetically. Every other
 * brand keeps its characters underneath it and sorts by name.
 */

const NAME_ORDER = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export const ORIGINALS_COLLECTION_SLUG = "originals";
export const SANRIO_COLLECTION_SLUG = "sanrio";

/** Sanrio faces operators file most often, ahead of the rest of the crew. */
export const COMMON_SANRIO_SLUGS = [
  "hello-kitty",
  "kuromi",
  "my-melody",
  "cinnamoroll",
  "pompompurin",
] as const;

export type OrderedCollection = {
  id: number;
  slug: string;
  name: string;
  parentId: number | null;
};

function byName<T extends OrderedCollection>(a: T, b: T): number {
  return NAME_ORDER.compare(a.name, b.name);
}

export function orderCollectionChoices<T extends OrderedCollection>(
  items: readonly T[],
): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const childrenOf = new Map<number | null, T[]>();
  for (const item of items) {
    const parentKey =
      item.parentId != null && byId.has(item.parentId) ? item.parentId : null;
    const list = childrenOf.get(parentKey) ?? [];
    list.push(item);
    childrenOf.set(parentKey, list);
  }

  const rank = new Map<string, number>(
    COMMON_SANRIO_SLUGS.map((slug, index) => [slug, index]),
  );

  function childrenOfParent(parent: T): T[] {
    const kids = (childrenOf.get(parent.id) ?? []).slice();
    if (parent.slug === SANRIO_COLLECTION_SLUG) {
      kids.sort((a, b) => {
        const aRank = rank.get(a.slug);
        const bRank = rank.get(b.slug);
        if (aRank != null && bRank != null) return aRank - bRank;
        if (aRank != null) return -1;
        if (bRank != null) return 1;
        return byName(a, b);
      });
      return kids;
    }
    kids.sort(byName);
    return kids;
  }

  const roots = (childrenOf.get(null) ?? []).slice();
  const originals = roots.filter((item) => item.slug === ORIGINALS_COLLECTION_SLUG);
  const sanrio = roots.filter((item) => item.slug === SANRIO_COLLECTION_SLUG);
  const rest = roots
    .filter(
      (item) =>
        item.slug !== ORIGINALS_COLLECTION_SLUG &&
        item.slug !== SANRIO_COLLECTION_SLUG,
    )
    .sort(byName);

  const ordered: T[] = [];
  for (const root of [...originals, ...sanrio, ...rest]) {
    ordered.push(root);
    ordered.push(...childrenOfParent(root));
  }
  return ordered;
}

export type CollectionChoiceGroup<T> = {
  label: string;
  items: T[];
};

/** Group a picker list: Originals, then Sanrio, then each other brand. */
export function collectionChoiceGroups<T extends OrderedCollection>(
  items: readonly T[],
): CollectionChoiceGroup<T>[] {
  const ordered = orderCollectionChoices(items);
  const byId = new Map(ordered.map((item) => [item.id, item]));
  const groups: CollectionChoiceGroup<T>[] = [];
  let current: CollectionChoiceGroup<T> | null = null;

  for (const item of ordered) {
    const parent =
      item.parentId != null ? byId.get(item.parentId) : undefined;
    const label =
      item.slug === ORIGINALS_COLLECTION_SLUG
        ? "Originals"
        : (parent?.name ?? item.name);
    if (!current || current.label !== label) {
      current = { label, items: [] };
      groups.push(current);
    }
    current.items.push(item);
  }
  return groups;
}
