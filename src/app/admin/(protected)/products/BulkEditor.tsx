"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  X,
  Check,
  Loader2,
  Layers,
  Smartphone,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowDownAZ,
  Play,
  ExternalLink,
  Eraser,
  Eye,
  EyeOff,
  Flag,
  Images,
  Magnet,
  Redo2,
  SkipForward,
  Wand2,
  Undo2,
  Upload,
  Users,
  SquarePen,
  TriangleAlert,
  Sparkles,
  Crop,
  Trash2,
} from "lucide-react";
import {
  STYLES,
  AIRPODS_STYLES,
  IPHONE_GENERATIONS,
  IPHONE_MODELS,
  defaultModels,
  defaultModelRangeFromId,
  stylesForAddons,
  addonsFromStyles,
  orderStyles,
  orderModels,
  modelsForGenerationRange,
  summarizeModels,
  normalizeImageStyleTags,
  displayedStylePrices,
  getStylePrice,
  STORE_CURRENCY,
  usesIphoneStyleTable,
} from "@/lib/pricing";
import { compareFilenamesNatural } from "@/lib/utils";
import { compatibilityAxisFor } from "@/lib/catalog/product-types";
import {
  editorCanonicalStyles,
  hasCompatibilityAxis,
  hasPriceAxis,
  summarizeCompatibility,
} from "@/lib/catalog/offered-options";
import { StyleTagPicker, StyleCoverageHint } from "./StyleTagPicker";
import { StylePriceSelect } from "./StylePriceSelect";
import { DeviceFitPicker } from "./DeviceFitPicker";
import {
  CustomVariationsEditor,
  mediaTagStyles,
} from "./CustomVariationsEditor";
import {
  assignProductsToCollection,
  bulkSetMagsafe,
  bulkUpdateProducts,
  getBulkCatalogOptions,
  getBulkEditProducts,
  bulkSaveProducts,
  removeProductsFromCollection,
  setMagneticRingHolders,
  type BulkCatalogOptions,
  type BulkCatalogState,
  type BulkEditProduct,
  type PerProductSave,
} from "./actions";
import { regenerateListingIdentity } from "./[id]/actions";
import { collectionChoiceGroups } from "@/lib/catalog/collection-order";
import { BulkCatalogEditor } from "./BulkCatalogEditor";
import {
  setImageVariationTag,
  syncCustomDraftMedia,
  taggingStylesFor,
  validateCustomStylesDraft,
  type CustomStyle,
} from "@/lib/catalog/custom-styles";
import { detectProductImageStyles } from "./[id]/actions";
import { ImageCropStudio } from "./ImageCropStudio";
import { ThumbnailCropModal } from "./thumbnails/ThumbnailCropModal";
import {
  NORMALIZED_THUMBNAIL_FILENAME,
  actionsForThumbnailPhase,
  primaryThumbnailAction,
  thumbnailActionBlock,
  thumbnailStudioPhase,
  type ThumbnailProposalView,
  type ThumbnailStudioAction,
} from "@/lib/admin/thumbnail-studio";
import {
  adjustThumbnailCrop,
  aiCleanupThumbnail,
  aiRemoveThumbnailArtifact,
  approveThumbnailProposal,
  decideThumbnailProposal,
  generateThumbnailProposal,
  redoThumbnail,
  removeThumbnailBackground,
  restorePreviousThumbnail,
} from "./actions";

type Mode = "all" | "each";

type MediaItem =
  | {
      kind: "image";
      id: number;
      url: string;
      filename: string | null;
      styleTags: string[];
      /** Ingested URL once this photo has been cropped. Null while it is original. */
      originalUrl: string | null;
    }
  | { kind: "video"; url: string };

type Draft = {
  isIphoneCase: boolean;
  videoUrl: string | null;
  media: MediaItem[];
  styles: string[];
  models: string[];
  containsMultipleProducts: boolean;
  customStyles: CustomStyle[];
  /** Display strings for canonical bundle prices, keyed by style name. */
  stylePrices: Record<string, string>;
  catalog: BulkCatalogState;
};

export function BulkEditor({
  productIds,
  caseCount,
  onClose,
  onSaved,
}: {
  productIds: number[];
  caseCount: number;
  onClose: () => void;
  onSaved: (result: { ok: boolean; message: string }) => void;
}) {
  const [mode, setMode] = useState<Mode>("all");
  const count = productIds.length;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeAction = useRef<() => void>(() => onCloseRef.current());

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl border border-[var(--border)] bg-[var(--card)] shadow-2xl sm:rounded-3xl">
        {/* header + mode switch */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-lg font-black">Bulk edit variations</h2>
            <p className="text-xs text-[var(--foreground)]/60">
              {count} selected · {caseCount} iPhone case
              {caseCount === 1 ? "" : "s"} — styles, device fit, MagSafe,
              brand, character and collections.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--muted)] p-1">
            <ModeTab
              active={mode === "all"}
              onClick={() => setMode("all")}
              icon={<Users className="h-4 w-4" />}
              label="Same for all"
            />
            <ModeTab
              active={mode === "each"}
              onClick={() => setMode("each")}
              icon={<SquarePen className="h-4 w-4" />}
              label="Edit individually"
            />
          </div>

          <button
            onClick={() => closeAction.current()}
            className="grid h-9 w-9 place-items-center rounded-full hover:bg-[var(--muted)]"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === "all" ? (
          <SameForAllPanel
            productIds={productIds}
            caseCount={caseCount}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : (
          <IndividualWorkspace
            productIds={productIds}
            onClose={onClose}
            onSaved={onSaved}
            bindClose={(action) => {
              closeAction.current = action;
            }}
          />
        )}
      </div>
    </div>
  );
}

function ModeTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
        active ? "bg-[var(--primary)] text-white" : "hover:bg-[var(--card)]"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MODE 1 — Same for all (one set of styles/models applied to every selection)
// ─────────────────────────────────────────────────────────────────────────────
function SameForAllPanel({
  productIds,
  caseCount,
  onClose,
  onSaved,
}: {
  productIds: number[];
  caseCount: number;
  onClose: () => void;
  onSaved: (result: { ok: boolean; message: string }) => void;
}) {
  const [doStyles, setDoStyles] = useState(false);
  const [doModels, setDoModels] = useState(false);
  const [styles, setStyles] = useState<string[]>(() =>
    stylesForAddons({ hasGrip: false, hasCharm: false }),
  );
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    displayedStylePrices(STYLES, STORE_CURRENCY),
  );
  const [models, setModels] = useState<string[]>(() => defaultModels());
  const [pending, startTransition] = useTransition();

  const canApply =
    (doStyles || doModels) && (!doModels || models.length > 0) && !pending;

  function handleApply() {
    startTransition(async () => {
      const res = await bulkUpdateProducts({
        productIds,
        ...(doStyles
          ? { styles: { mode: "manual", styles }, stylePrices: prices }
          : {}),
        ...(doModels ? { models: orderModels(models) } : {}),
      });
      onSaved(res);
    });
  }

  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {caseCount === 0 && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-700">
            None of the selected products are iPhone cases — style and iPhone
            model changes only apply to iPhone cases. Use{" "}
            <span className="font-semibold">Edit individually</span> to change
            AirPods (or other) device fit.
          </p>
        )}

        <SectionCard
          icon={<Layers className="h-4 w-4" />}
          title="Style variations"
          enabled={doStyles}
          onToggle={() => setDoStyles((v) => !v)}
        >
          <StyleVariationPicker
            styles={styles}
            prices={prices}
            currency={STORE_CURRENCY}
            onChange={(next) => {
              setStyles(next);
              setPrices((prev) => fillStylePrices(next, STORE_CURRENCY, prev));
            }}
            onPriceChange={(style, price) =>
              setPrices((prev) => ({ ...prev, [style]: price }))
            }
          />
        </SectionCard>

        <SectionCard
          icon={<Smartphone className="h-4 w-4" />}
          title="iPhone model availability"
          enabled={doModels}
          onToggle={() => setDoModels((v) => !v)}
        >
          <ModelAvailabilityPicker selected={models} onChange={setModels} />
        </SectionCard>

        <SharedCatalogApply productIds={productIds} />

        <div className="rounded-2xl border border-[var(--border)] p-3.5">
          <p className="text-sm font-bold">Publishing</p>
          <p className="mt-1 text-xs text-[var(--foreground)]/60">
            Puts every product in this selection on the store, or takes them
            back to draft.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await bulkUpdateProducts({
                    productIds,
                    status: "active",
                  });
                  onSaved(res);
                })
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
            >
              <Eye className="h-4 w-4" />
              Publish {productIds.length}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await bulkUpdateProducts({
                    productIds,
                    status: "draft",
                  });
                  onSaved(res);
                })
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold hover:border-[var(--primary)] disabled:opacity-40"
            >
              <EyeOff className="h-4 w-4" />
              Unpublish
            </button>
          </div>
        </div>
      </div>

      <FooterBar
        onClose={onClose}
        primaryLabel={`Apply to ${productIds.length} product${productIds.length === 1 ? "" : "s"}`}
        onPrimary={handleApply}
        disabled={!canApply}
        pending={pending}
      />
    </>
  );
}

function SharedCatalogApply({ productIds }: { productIds: number[] }) {
  const [options, setOptions] = useState<BulkCatalogOptions | null>(null);
  const [magsafe, setMagsafe] = useState<"on" | "off" | "">("");
  const [ring, setRing] = useState<"on" | "off" | "">("");
  const [brandId, setBrandId] = useState("");
  const [characterId, setCharacterId] = useState("");
  const [applyBrand, setApplyBrand] = useState(false);
  const [collectionId, setCollectionId] = useState("");
  const [collectionMode, setCollectionMode] = useState<"add" | "remove">("add");
  const [query, setQuery] = useState("");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [ok, setOk] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getBulkCatalogOptions().then((next) => {
      if (!cancelled) setOptions(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const characters =
    options?.brands.find((brand) => brand.id === brandId)?.characters ?? [];
  const collections = (options?.collections ?? []).filter((collection) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      collection.pathLabel.toLowerCase().includes(needle) ||
      collection.name.toLowerCase().includes(needle)
    );
  });
  const collectionGroups = collectionChoiceGroups(collections);
  const ready =
    magsafe !== "" || ring !== "" || applyBrand || collectionId !== "";

  function apply() {
    setMessage(null);
    startTransition(async () => {
      const notes: string[] = [];
      if (magsafe !== "") {
        const res = await bulkSetMagsafe(productIds, magsafe === "on");
        if (!res.ok) {
          setOk(false);
          setMessage(res.message);
          return;
        }
        notes.push(res.message);
      }
      if (ring !== "") {
        const res = await setMagneticRingHolders(productIds, ring === "on");
        if (!res.ok) {
          setOk(false);
          setMessage(res.message);
          return;
        }
        notes.push(res.message);
      }
      const chosen = options?.collections.find(
        (collection) => collection.id === Number(collectionId),
      );
      const identityCollection =
        collectionMode === "add" &&
        chosen &&
        (chosen.slug === "originals" ||
          chosen.kind === "brand" ||
          chosen.kind === "character");
      if (applyBrand && !identityCollection) {
        const brand = options?.brands.find((item) => item.id === brandId);
        const character = brand?.characters.find((item) => item.id === characterId);
        const results = await Promise.all(
          productIds.map((id) =>
            regenerateListingIdentity(id, {
              brandId: brandId || null,
              brandName: brand?.name ?? null,
              characterId: characterId || null,
              characterName: character?.name ?? null,
            }),
          ),
        );
        const failed = results.find((result) => !result.ok);
        if (failed) {
          setOk(false);
          setMessage(failed.message);
          return;
        }
        notes.push(
          `Updated the name, description, and collections on ${productIds.length} product${productIds.length === 1 ? "" : "s"}.`,
        );
      }
      if (collectionId && identityCollection && chosen) {
        const parent =
          chosen.parentId == null
            ? null
            : options?.collections.find((item) => item.id === chosen.parentId);
        const results = await Promise.all(
          productIds.map((id) =>
            regenerateListingIdentity(id, {
              brandId:
                chosen.slug === "originals"
                  ? null
                  : chosen.kind === "brand"
                    ? chosen.slug
                    : (parent?.slug ?? null),
              brandName:
                chosen.slug === "originals"
                  ? null
                  : chosen.kind === "brand"
                    ? chosen.name
                    : (parent?.name ?? null),
              characterId: chosen.kind === "character" ? chosen.slug : null,
              characterName: chosen.kind === "character" ? chosen.name : null,
            }),
          ),
        );
        const failed = results.find((result) => !result.ok);
        if (failed) {
          setOk(false);
          setMessage(failed.message);
          return;
        }
        notes.push(
          `Updated ${productIds.length} listing${productIds.length === 1 ? "" : "s"} for ${chosen.name}.`,
        );
      } else if (collectionId) {
        const id = Number(collectionId);
        const res =
          collectionMode === "add"
            ? await assignProductsToCollection(productIds, id)
            : await removeProductsFromCollection(productIds, id);
        if (!res.ok) {
          setOk(false);
          setMessage(res.message);
          return;
        }
        notes.push(res.message);
      }
      setOk(true);
      setMessage(notes.join(" "));
    });
  }

  return (
    <div className="rounded-2xl border border-[var(--border)] p-3.5">
      <p className="text-sm font-bold">Catalog for every selected product</p>
      <p className="mt-1 text-xs text-[var(--foreground)]/60">
        MagSafe, the ring holder, and the brand, character, or collection.
        Choosing a brand, character, or character collection also rewrites the
        name and description. Leave a control blank to leave that field alone.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold">
          MagSafe
          <select
            value={magsafe}
            onChange={(event) => setMagsafe(event.target.value as "on" | "off" | "")}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
          >
            <option value="">Leave unchanged</option>
            <option value="on">Turn on</option>
            <option value="off">Turn off</option>
          </select>
        </label>
        <label className="text-xs font-semibold">
          Ring holder
          <select
            value={ring}
            onChange={(event) => setRing(event.target.value as "on" | "off" | "")}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
          >
            <option value="">Leave unchanged</option>
            <option value="on">Turn on (also marks MagSafe)</option>
            <option value="off">Turn off</option>
          </select>
        </label>
        <label className="text-xs font-semibold">
          Brand
          <select
            value={brandId}
            onChange={(event) => {
              setBrandId(event.target.value);
              setCharacterId("");
              setApplyBrand(true);
            }}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
          >
            <option value="">No brand</option>
            {(options?.brands ?? []).map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold">
          Character
          <select
            value={characterId}
            onChange={(event) => {
              setCharacterId(event.target.value);
              setApplyBrand(true);
            }}
            disabled={!brandId}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm disabled:opacity-50"
          >
            <option value="">Brand only</option>
            {characters.map((character) => (
              <option key={character.id} value={character.id}>
                {character.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs font-semibold">
        <input
          type="checkbox"
          checked={applyBrand}
          onChange={(event) => setApplyBrand(event.target.checked)}
        />
        Apply this brand and character
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search collections"
          className="w-36 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
        />
        <select
          value={collectionId}
          onChange={(event) => setCollectionId(event.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
        >
          <option value="">Collection</option>
          {collectionGroups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.items.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select
          value={collectionMode}
          onChange={(event) =>
            setCollectionMode(event.target.value as "add" | "remove")
          }
          className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
        >
          <option value="add">Add</option>
          <option value="remove">Remove</option>
        </select>
      </div>
      <button
        type="button"
        onClick={apply}
        disabled={!ready || pending}
        className="mt-3 rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
      >
        {pending
          ? "Applying…"
          : `Apply catalog to ${productIds.length} product${productIds.length === 1 ? "" : "s"}`}
      </button>
      {message && (
        <p className={`mt-2 text-xs font-semibold ${ok ? "text-green-600" : "text-red-500"}`}>
          {message}
        </p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MODE 2 — Edit individually (master-detail workspace, one Save All)
// ─────────────────────────────────────────────────────────────────────────────
function IndividualWorkspace({
  productIds,
  onClose,
  onSaved,
  bindClose,
}: {
  productIds: number[];
  onClose: () => void;
  onSaved: (result: { ok: boolean; message: string }) => void;
  bindClose: (action: () => void) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [meta, setMeta] = useState<Record<number, BulkEditProduct>>({});
  const [catalogOptions, setCatalogOptions] = useState<BulkCatalogOptions>({
    brands: [],
    collections: [],
  });
  const [order, setOrder] = useState<number[]>([]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  // Serialized baseline per product → cheap dirty detection.
  const [baseline, setBaseline] = useState<Record<number, string>>({});
  const [activeId, setActiveId] = useState<number | null>(null);
  const [cropTarget, setCropTarget] = useState<{
    productId: number;
    imageId: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [undoCount, setUndoCount] = useState(0);
  const [viewer, setViewer] = useState<{ url: string; title: string } | null>(
    null,
  );
  const savingRef = useRef(false);
  const saveQueued = useRef(false);
  const inflightSave = useRef<Promise<void> | null>(null);
  const autosaveHold = useRef(0);
  const saveGen = useRef(0);
  const failedSave = useRef<string | null>(null);
  const undoStack = useRef<{ id: number; draft: Draft }[]>([]);
  const lastUndoAt = useRef(0);
  const draftsRef = useRef(drafts);
  const baselineRef = useRef(baseline);
  const orderRef = useRef(order);
  const metaRef = useRef(meta);
  draftsRef.current = drafts;
  baselineRef.current = baseline;
  orderRef.current = order;
  metaRef.current = meta;
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    getBulkEditProducts(productIds)
      .then((result) => {
        if (cancelled) return;
        const rows = result.products;
        setCatalogOptions(result.catalog);
        // Preserve the operator's selection order.
        const byId = new Map(rows.map((r) => [r.id, r]));
        const ordered = productIds.filter((id) => byId.has(id));
        const nextMeta: Record<number, BulkEditProduct> = {};
        const nextDrafts: Record<number, Draft> = {};
        const nextBaseline: Record<number, string> = {};
        for (const id of ordered) {
          const p = byId.get(id)!;
          nextMeta[id] = p;
          const draft = draftFromProduct(p);
          nextBaseline[id] = serializeDraft(draft);
          nextDrafts[id] = {
            ...draft,
            media: sortMediaByStyle(draft.media),
          };
        }
        setMeta(nextMeta);
        setOrder(ordered);
        setDrafts(nextDrafts);
        setBaseline(nextBaseline);
        setChecked(new Set(ordered));
        setActiveId(ordered[0] ?? null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productIds]);

  const dirtyIds = useMemo(
    () =>
      new Set(
        order.filter(
          (id) => drafts[id] && serializeDraft(drafts[id]) !== baseline[id],
        ),
      ),
    [order, drafts, baseline],
  );

  function updateActive(patch: Partial<Draft>) {
    if (activeId == null) return;
    const current = drafts[activeId];
    if (!current) return;
    const now = Date.now();
    const previous = undoStack.current[undoStack.current.length - 1];
    const sameBurst =
      previous?.id === activeId && now - lastUndoAt.current < 700;
    if (!sameBurst) {
      undoStack.current.push({ id: activeId, draft: structuredClone(current) });
      if (undoStack.current.length > 40) undoStack.current.shift();
      setUndoCount(undoStack.current.length);
    }
    lastUndoAt.current = now;
    setDrafts((prev) => ({
      ...prev,
      [activeId]: { ...prev[activeId], ...patch },
    }));
  }

  function undo() {
    const entry = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!entry) return;
    setDrafts((prev) => ({ ...prev, [entry.id]: entry.draft }));
    setActiveId(entry.id);
    setSaveError(null);
    failedSave.current = null;
  }

  function syncMediaToCustom(
    media: MediaItem[],
    previous: CustomStyle[],
    custom: CustomStyle[],
    canonical: string[],
  ): MediaItem[] {
    const images = media.filter(
      (m): m is Extract<MediaItem, { kind: "image" }> => m.kind === "image",
    );
    const tags = syncCustomDraftMedia({
      imageIds: images.map((image) => image.id),
      tagsByImageId: Object.fromEntries(
        images.map((image) => [image.id, image.styleTags]),
      ),
      previous,
      next: custom,
      canonical,
    });
    return media.map((item) =>
      item.kind === "image"
        ? { ...item, styleTags: tags[item.id] ?? [] }
        : item,
    );
  }

  function handleCustomStyles(next: CustomStyle[], flagged = true) {
    if (activeId == null) return;
    const current = drafts[activeId];
    if (!current) return;
    const custom = flagged ? next : [];
    updateActive({
      containsMultipleProducts: flagged,
      customStyles: custom,
      media: syncMediaToCustom(
        current.media,
        current.customStyles,
        custom,
        current.styles,
      ),
    });
  }

  function handleMedia(media: MediaItem[]) {
    if (activeId == null) return;
    const current = drafts[activeId];
    if (!current) return;
    const prevTag = new Map(
      current.media
        .filter(
          (item): item is Extract<MediaItem, { kind: "image" }> =>
            item.kind === "image",
        )
        .map((item) => [item.id, item.styleTags[0] ?? null]),
    );
    const changed = media.find(
      (item) =>
        item.kind === "image" &&
        (item.styleTags[0] ?? null) !== (prevTag.get(item.id) ?? null),
    );
    const images = media.filter(
      (item): item is Extract<MediaItem, { kind: "image" }> =>
        item.kind === "image",
    );
    const remainingIds = new Set(images.map((image) => image.id));
    const customStyles = current.customStyles.map((style) =>
      style.imageId != null && !remainingIds.has(style.imageId)
        ? { ...style, imageId: null }
        : style,
    );
    if (!changed || changed.kind !== "image") {
      updateActive({ media, customStyles });
      return;
    }
    const result = setImageVariationTag({
      imageId: changed.id,
      style: changed.styleTags[0] ?? null,
      customStyles: current.customStyles,
      imageIds: images.map((image) => image.id),
      tagsByImageId: Object.fromEntries(
        images.map((image) => [image.id, image.styleTags]),
      ),
      offered: taggingStylesFor(current.styles, current.customStyles),
    });
    updateActive({
      media: sortMediaByStyle(
        media.map((item) =>
          item.kind === "image"
            ? { ...item, styleTags: result.tagsByImageId[item.id] ?? [] }
            : item,
        ),
      ),
      customStyles: result.customStyles.map((style) =>
        style.imageId != null && !remainingIds.has(style.imageId)
          ? { ...style, imageId: null }
          : style,
      ),
    });
  }

  function commitImageEdit(
    productId: number,
    imageId: number,
    next: { url: string; originalUrl: string | null },
  ) {
    setDrafts((prev) => {
      const current = prev[productId];
      if (!current) return prev;
      return {
        ...prev,
        [productId]: {
          ...current,
          media: replaceImageBytes(current.media, imageId, next),
        },
      };
    });
    // A crop is already stored. Fold the new URL into the baseline so it
    // does not show up as an unsaved draft, and leave every other edit dirty.
    setBaseline((prev) => {
      const raw = prev[productId];
      if (!raw) return prev;
      try {
        const parsed = JSON.parse(raw) as { media?: MediaItem[] };
        if (!Array.isArray(parsed.media)) return prev;
        parsed.media = replaceImageBytes(parsed.media, imageId, next);
        return { ...prev, [productId]: JSON.stringify(parsed) };
      } catch {
        return prev;
      }
    });
  }

  function selectProduct(id: number) {
    setActiveId(id);
    setCropTarget((current) => (current?.productId === id ? current : null));
  }

  function openCrop(imageId: number) {
    if (activeId == null) return;
    const item = drafts[activeId]?.media.find(
      (m) => m.kind === "image" && m.id === imageId,
    );
    if (!item || item.kind !== "image") return;
    setCropTarget({ productId: activeId, imageId: item.id });
  }

  function persistDirty(): Promise<void> {
    if (autosaveHold.current > 0 || savingRef.current) {
      saveQueued.current = true;
      return inflightSave.current ?? Promise.resolve();
    }
    const run = writeDirty();
    inflightSave.current = run;
    return run;
  }

  async function writeDirty() {
    const currentDrafts = draftsRef.current;
    const currentBaseline = baselineRef.current;
    const ids = orderRef.current.filter(
      (id) =>
        currentDrafts[id] &&
        serializeDraft(currentDrafts[id]) !== currentBaseline[id],
    );
    if (ids.length === 0) return;
    const signature = ids
      .map((id) => `${id}:${serializeDraft(currentDrafts[id])}`)
      .join("|");
    if (failedSave.current === signature) return;

    for (const id of ids) {
      const draft = currentDrafts[id];
      const productType = metaRef.current[id]?.productType;
      if (!draft?.containsMultipleProducts || !productType) continue;
      const validated = validateCustomStylesDraft(draft.customStyles, {
        productType,
      });
      if (!validated.ok) {
        failedSave.current = signature;
        selectProduct(id);
        setSaveError(validated.message);
        return;
      }
    }

    failedSave.current = null;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const gen = ++saveGen.current;
    try {
      const res = await bulkSaveProducts(
        ids.map((id) => toPerProductSave(id, currentDrafts[id])),
      );
      if (gen !== saveGen.current) return;
      if (!res.ok) {
        failedSave.current = signature;
        const detail =
          res.failed.length > 0
            ? res.failed.map((failure) => failure.message).join(" ")
            : res.message;
        setSaveError(detail || "Save failed.");
        return;
      }
      setBaseline((prev) => {
        const next = { ...prev };
        for (const id of ids) {
          const now = draftsRef.current[id];
          if (now && serializeDraft(now) === serializeDraft(currentDrafts[id])) {
            next[id] = serializeDraft(now);
          }
        }
        return next;
      });
    } catch (err) {
      if (gen === saveGen.current) {
        failedSave.current = signature;
        setSaveError(err instanceof Error ? err.message : "Save failed.");
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
      inflightSave.current = null;
      if (saveQueued.current) {
        saveQueued.current = false;
        await persistDirty();
      }
    }
  }

  useEffect(() => {
    if (loading) return;
    const pending = order.some(
      (id) =>
        drafts[id] && serializeDraft(drafts[id]) !== baseline[id],
    );
    if (!pending) return;
    const timer = window.setTimeout(() => {
      void persistDirty();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [loading, drafts, baseline, order]);

  async function beginThumbnailEdit() {
    autosaveHold.current += 1;
    if (inflightSave.current) await inflightSave.current;
  }

  function endThumbnailEdit() {
    autosaveHold.current = Math.max(0, autosaveHold.current - 1);
    if (saveQueued.current || autosaveHold.current === 0) {
      saveQueued.current = false;
      void persistDirty();
    }
  }

  function openThumbnail(url: string, title: string) {
    setViewer({ url, title });
  }

  async function refreshThumbnail(productId: number) {
    const result = await getBulkEditProducts([productId]);
    const next = result.products[0];
    if (!next) return;
    setMeta((prev) => ({ ...prev, [productId]: next }));
    const fresh = draftFromProduct(next);
    setDrafts((prev) => {
      const current = prev[productId];
      if (!current) return prev;
      const tags = new Map(
        current.media.flatMap((item) =>
          item.kind === "image" ? [[item.id, item.styleTags] as const] : [],
        ),
      );
      const media = sortMediaByStyle(
        fresh.media.map((item) =>
          item.kind === "image" && tags.has(item.id)
            ? { ...item, styleTags: tags.get(item.id) ?? item.styleTags }
            : item,
        ),
      );
      return { ...prev, [productId]: { ...current, media, videoUrl: fresh.videoUrl } };
    });
    setBaseline((prev) => {
      const raw = prev[productId];
      if (!raw) return prev;
      try {
        const parsed = JSON.parse(raw) as { media?: MediaItem[] };
        const current = draftsRef.current[productId];
        const tags = new Map(
          (current?.media ?? []).flatMap((item) =>
            item.kind === "image" ? [[item.id, item.styleTags] as const] : [],
          ),
        );
        parsed.media = sortMediaByStyle(
          fresh.media.map((item) =>
            item.kind === "image" && tags.has(item.id)
              ? { ...item, styleTags: tags.get(item.id) ?? item.styleTags }
              : item,
          ),
        );
        return { ...prev, [productId]: JSON.stringify(parsed) };
      } catch {
        return prev;
      }
    });
  }

  function closeEditor() {
    void (async () => {
      await persistDirty();
      router.refresh();
      onClose();
    })();
  }

  useEffect(() => {
    bindClose(closeEditor);
    return () => bindClose(onClose);
  });

  function toggleChecked(id: number) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function setVisibility(status: "active" | "draft") {
    const ids = order.filter((id) => checked.has(id));
    if (ids.length === 0 || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      if (status === "active") {
        const dirty = ids.filter((id) => dirtyIds.has(id) && drafts[id]);
        if (dirty.length > 0) {
          const saved = await bulkSaveProducts(
            dirty.map((id) => toPerProductSave(id, drafts[id]!)),
          );
          if (!saved.ok) {
            setSaveError(saved.message);
            return;
          }
        }
      }
      const res = await bulkUpdateProducts({ productIds: ids, status });
      if (!res.ok) {
        setSaveError(res.message);
        return;
      }
      onSaved(res);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Publish failed.");
    } finally {
      savingRef.current = false;
      setSaving(false);
      if (saveQueued.current) {
        saveQueued.current = false;
        void persistDirty();
      }
    }
  }

  const cropImage =
    cropTarget == null
      ? null
      : (drafts[cropTarget.productId]?.media.find(
          (item): item is Extract<MediaItem, { kind: "image" }> =>
            item.kind === "image" && item.id === cropTarget.imageId,
        ) ?? null);
  const active = activeId != null ? drafts[activeId] : null;
  const activeMeta = activeId != null ? meta[activeId] : null;

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-[var(--foreground)]/60">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading products…
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-red-500">
        {loadError}
      </div>
    );
  }

  return (
    <>
      <div className="flex min-h-0 flex-1">
        {/* ── Product list (master) ─────────────────────────────────────── */}
        <aside className="w-64 shrink-0 overflow-y-auto border-r border-[var(--border)] sm:w-80">
          <label className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-[11px] font-semibold text-[var(--foreground)]/60">
            <input
              type="checkbox"
              checked={order.length > 0 && checked.size === order.length}
              ref={(el) => {
                if (el) {
                  el.indeterminate =
                    checked.size > 0 && checked.size < order.length;
                }
              }}
              onChange={(event) =>
                setChecked(event.target.checked ? new Set(order) : new Set())
              }
            />
            Select to publish
            {checked.size > 0 ? ` · ${checked.size}` : ""}
          </label>
          <ul>
            {order.map((id) => {
              const p = meta[id];
              const d = drafts[id];
              const isActive = id === activeId;
              const isDirty = dirtyIds.has(id);
              return (
                <li key={id} className="flex items-stretch border-b border-[var(--border)]">
                  <label className="grid place-items-center px-2">
                    <input
                      type="checkbox"
                      checked={checked.has(id)}
                      aria-label={`Select ${p.title} to publish`}
                      onChange={() => toggleChecked(id)}
                    />
                  </label>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => selectProduct(id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        selectProduct(id);
                      }
                    }}
                    className={`flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 py-2.5 pr-3 text-left transition ${
                      isActive
                        ? "bg-[var(--primary)]/8"
                        : "hover:bg-[var(--muted)]/50"
                    }`}
                  >
                    <ThumbnailPair
                      current={p.currentThumbnailUrl}
                      proposed={p.proposedThumbnailUrl}
                      proposedStatus={p.proposedThumbnailStatus}
                      size="sm"
                      onEnlarge={openThumbnail}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug">
                        {p.title}
                      </p>
                      <FeaturePills
                        status={p.status}
                        magsafe={d.catalog.magsafe}
                        ring={d.catalog.magneticRing}
                        multi={d.containsMultipleProducts}
                        brand={brandFeatureLabel(
                          catalogOptions,
                          d.catalog.brandId,
                          d.catalog.characterId,
                        )}
                        dense
                      />
                      <p className="mt-1 text-[11px] text-[var(--foreground)]/50">
                        {p.productType === "iphone_case"
                          ? summarizeModels(d.models)
                          : hasCompatibilityAxis(p.productType)
                            ? summarizeCompatibility(p.productType, d.models)
                            : p.productTypeLabel}
                      </p>
                    </div>
                    {isDirty && (
                      <span
                        title="Unsaved changes"
                        className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]"
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* ── Active product editor (detail) ────────────────────────────── */}
        <div className="min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {active && activeMeta ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="line-clamp-2 text-base font-black leading-snug">
                    {activeMeta.title}
                  </h3>
                    <FeaturePills
                      status={activeMeta.status}
                      magsafe={active.catalog.magsafe}
                      ring={active.catalog.magneticRing}
                      multi={active.containsMultipleProducts}
                      brand={brandFeatureLabel(
                        catalogOptions,
                        active.catalog.brandId,
                        active.catalog.characterId,
                      )}
                    />
                    <p className="mt-1 text-xs text-[var(--foreground)]/55">
                      /{activeMeta.slug} ·{" "}
                      {active.media.filter((m) => m.kind === "image").length}{" "}
                      images
                      {active.videoUrl ? " · 1 video" : ""}
                    </p>
                </div>
                <Link
                  href={`/products/${activeMeta.slug}`}
                  target="_blank"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                >
                  View <ExternalLink className="h-3 w-3" />
                </Link>
              </div>

              {activeMeta.mediaWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{activeMeta.mediaWarning}</p>
                </div>
              )}

              <CustomVariationsEditor
                flagged={active.containsMultipleProducts}
                onFlagChange={(flagged) =>
                  handleCustomStyles(
                    flagged ? active.customStyles : [],
                    flagged,
                  )
                }
                customStyles={active.customStyles}
                onCustomStylesChange={(next) => handleCustomStyles(next, true)}
                images={active.media
                  .filter(
                    (item): item is Extract<MediaItem, { kind: "image" }> =>
                      item.kind === "image",
                  )
                  .map((item) => ({
                    id: item.id,
                    url: item.url,
                    filename: item.filename,
                  }))}
                productType={activeMeta.productType}
                currency={activeMeta.currency}
                offeredStyles={active.styles}
                stylePrices={active.stylePrices}
                onEditPhoto={(image) => openCrop(image.id)}
              />

              {usesIphoneStyleTable(activeMeta.productType) ? (
                <>
                  <div
                    className={`grid gap-3 ${
                      activeMeta.productType === "iphone_case"
                        ? "lg:grid-cols-2"
                        : ""
                    }`}
                  >
                    <div className="rounded-2xl border border-[var(--border)] p-3.5">
                      <p className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                        <Layers className="h-4 w-4" /> Style variations
                      </p>
                      <StyleVariationPicker
                        styles={active.styles}
                        prices={active.stylePrices}
                        currency={activeMeta.currency}
                        productType={activeMeta.productType}
                        requireCaseOnly={active.customStyles.length === 0}
                        onChange={(styles) => {
                          const offered = taggingStylesFor(
                            styles,
                            active.customStyles,
                          );
                          updateActive({
                            styles,
                            stylePrices: fillStylePrices(
                              styles,
                              activeMeta.currency,
                              active.stylePrices,
                              activeMeta.productType,
                            ),
                            media: active.media.map((m) =>
                              m.kind === "image"
                                ? {
                                    ...m,
                                    styleTags: normalizeImageStyleTags(
                                      m.styleTags,
                                      offered,
                                    ),
                                  }
                                : m,
                            ),
                          });
                        }}
                        onPriceChange={(style, price) =>
                          updateActive({
                            stylePrices: { ...active.stylePrices, [style]: price },
                          })
                        }
                      />
                    </div>
                    {activeMeta.productType === "iphone_case" && (
                    <div className="rounded-2xl border border-[var(--border)] p-3.5">
                      <p className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                        <Smartphone className="h-4 w-4" /> iPhone models
                      </p>
                      <ModelAvailabilityPicker
                        selected={active.models}
                        onChange={(models) => updateActive({ models })}
                      />
                    </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {hasPriceAxis(activeMeta.productType) && (
                    <div className="rounded-2xl border border-[var(--border)] p-3.5">
                      <p className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                        <Layers className="h-4 w-4" /> Style variations
                      </p>
                      <StyleVariationPicker
                        styles={active.styles}
                        prices={active.stylePrices}
                        allowGrip={false}
                        currency={activeMeta.currency}
                        requireCaseOnly={active.customStyles.length === 0}
                        onChange={(styles) => {
                          const offered = taggingStylesFor(
                            styles,
                            active.customStyles,
                          );
                          updateActive({
                            styles,
                            stylePrices: fillStylePrices(
                              styles,
                              activeMeta.currency,
                              active.stylePrices,
                            ),
                            media: active.media.map((m) =>
                              m.kind === "image"
                                ? {
                                    ...m,
                                    styleTags: normalizeImageStyleTags(
                                      m.styleTags,
                                      offered,
                                    ),
                                  }
                                : m,
                            ),
                          });
                        }}
                        onPriceChange={(style, price) =>
                          updateActive({
                            stylePrices: { ...active.stylePrices, [style]: price },
                          })
                        }
                      />
                    </div>
                  )}
                  {hasCompatibilityAxis(activeMeta.productType) ? (
                    <div className="rounded-2xl border border-[var(--border)] p-3.5">
                      <p className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                        <Smartphone className="h-4 w-4" />{" "}
                        {compatibilityAxisFor(activeMeta.productType)?.name ??
                          "Device fit"}
                      </p>
                      <p className="mb-2.5 text-xs text-[var(--foreground)]/60">
                        Which devices this listing ships for. Shoppers pick one;
                        the price stays the same.
                      </p>
                      <DeviceFitPicker
                        productType={activeMeta.productType}
                        selected={active.models}
                        onChange={(models) => updateActive({ models })}
                      />
                    </div>
                  ) : (
                    !hasPriceAxis(activeMeta.productType) &&
                    active.customStyles.length === 0 && (
                      <p className="rounded-xl bg-[var(--muted)] px-3 py-2 text-xs text-[var(--foreground)]/60">
                        This product has no style or device-fit axes — only media
                        order can be edited here, unless you flag it as more than
                        one product and add named variations.
                      </p>
                    )
                  )}
                </>
              )}

              <BulkCatalogEditor
                productId={activeMeta.id}
                productType={activeMeta.productType}
                options={catalogOptions}
                value={active.catalog}
                onChange={(catalog) => {
                  const turningRingOn =
                    catalog.magneticRing && !active.catalog.magneticRing;
                  updateActive({
                    catalog,
                    ...(turningRingOn
                      ? {
                          stylePrices: ringHolderStylePrices(
                            activeMeta.currency,
                            active.stylePrices,
                          ),
                        }
                      : {}),
                  });
                }}
                onOptionsChange={setCatalogOptions}
                onTitleApplied={(title) =>
                  setMeta((prev) => ({
                    ...prev,
                    [activeMeta.id]: { ...prev[activeMeta.id], title },
                  }))
                }
              />

              <BulkThumbnailTools
                product={activeMeta}
                onChanged={() => refreshThumbnail(activeMeta.id)}
                onBegin={beginThumbnailEdit}
                onEnd={endThumbnailEdit}
                onEnlarge={openThumbnail}
              />

              <div className="rounded-2xl border border-[var(--border)] p-3.5">
                <MediaOrderEditor
                  productId={activeId!}
                  media={active.media}
                  styles={mediaTagStyles(
                    hasPriceAxis(activeMeta.productType) ? active.styles : [],
                    active.customStyles,
                  )}
                  preserveLabels={new Set(
                    active.customStyles.map((row) => row.label),
                  )}
                  preserveImageIds={
                    new Set(
                      active.customStyles
                        .map((row) => row.imageId)
                        .filter((id): id is number => id != null),
                    )
                  }
                  onChange={handleMedia}
                  onCrop={openCrop}
                />
              </div>
            </div>
          ) : (
            <p className="py-24 text-center text-sm text-[var(--foreground)]/60">
              Select a product to edit.
            </p>
          )}
        </div>
      </div>

      {cropTarget && cropImage && (
        <ImageCropStudio
          productId={cropTarget.productId}
          imageId={cropImage.id}
          url={cropImage.url}
          filename={cropImage.filename}
          originalUrl={cropImage.originalUrl}
          onClose={() => setCropTarget(null)}
          onApplied={(next) =>
            commitImageEdit(cropTarget.productId, cropImage.id, next)
          }
        />
      )}

      <FooterBar
        onClose={closeEditor}
        closeLabel="Close"
        primaryLabel={
          saveError
            ? "Retry save"
            : saving || dirtyIds.size > 0
              ? "Saving…"
              : "Saved"
        }
        onPrimary={() => {
          failedSave.current = null;
          void persistDirty();
        }}
        disabled={!saveError && (dirtyIds.size === 0 || saving)}
        pending={saving || (dirtyIds.size > 0 && !saveError)}
        error={saveError}
        note="Changes save automatically"
        extra={
          <>
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={undo}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" />
              Undo
            </button>
            <button
              type="button"
              disabled={checked.size === 0 || saving}
              onClick={() => void setVisibility("active")}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--primary)] px-4 py-2 text-sm font-bold text-[var(--primary)] disabled:opacity-40"
            >
              <Eye className="h-4 w-4" />
              Publish {checked.size > 0 ? checked.size : ""}
            </button>
          </>
        }
      />
      {viewer && (
        <ThumbnailLightbox
          url={viewer.url}
          title={viewer.title}
          onClose={() => setViewer(null)}
        />
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared: Style picker
// ─────────────────────────────────────────────────────────────────────────────
function fillStylePrices(
  styles: readonly string[],
  currency: string,
  current: Record<string, string>,
  productType?: string,
): Record<string, string> {
  const next = { ...current };
  for (const style of styles) {
    if (!next[style]) {
      next[style] = getStylePrice(style, currency, productType).toFixed(2);
    }
  }
  return next;
}

function StyleVariationPicker({
  styles,
  prices,
  onChange,
  onPriceChange,
  allowGrip = true,
  currency = STORE_CURRENCY,
  requireCaseOnly = true,
  productType,
}: {
  styles: string[];
  prices: Record<string, string>;
  onChange: (styles: string[]) => void;
  onPriceChange: (style: string, price: string) => void;
  allowGrip?: boolean;
  currency?: string;
  /** When false, Case Only may be turned off (a custom variation carries the listing). */
  requireCaseOnly?: boolean;
  /** `iphone_duo_case` prices from the Duo ladder. */
  productType?: string;
}) {
  const addons = useMemo(() => addonsFromStyles(styles), [styles]);
  const manualStyles = allowGrip ? STYLES : AIRPODS_STYLES;

  function setAddons(next: { hasGrip: boolean; hasCharm: boolean }) {
    onChange(
      stylesForAddons({
        hasGrip: allowGrip ? next.hasGrip : false,
        hasCharm: next.hasCharm,
      }),
    );
  }
  function toggleManual(style: string) {
    const next = styles.includes(style)
      ? styles.filter((s) => s !== style)
      : [...styles, style];
    if (requireCaseOnly) {
      const withCase = next.includes("Case Only") ? next : [...next, "Case Only"];
      onChange(orderStyles(withCase));
      return;
    }
    onChange(orderStyles(next));
  }

  return (
    <>
      <p className="text-xs text-[var(--foreground)]/60">
        Pick which add-ons ship, then choose a price for each bundle. A price
        left at the catalog default stays on the shared table.
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {allowGrip && (
          <Toggle
            label="Includes grip"
            checked={addons.hasGrip}
            onChange={(v) =>
              setAddons({ hasGrip: v, hasCharm: addons.hasCharm })
            }
          />
        )}
        <Toggle
          label="Includes charm"
          checked={addons.hasCharm}
          onChange={(v) =>
            setAddons({
              hasGrip: allowGrip ? addons.hasGrip : false,
              hasCharm: v,
            })
          }
        />
      </div>

      <div className="mt-2.5 rounded-xl bg-[var(--muted)] p-2.5">
        <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--foreground)]/40">
          Offered styles
        </p>
        <ul className="space-y-1.5">
          {styles.map((s) => (
            <li key={s} className="flex items-center justify-between gap-2">
              <span className="min-w-0 text-[11px] font-semibold">{s}</span>
              <label className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[var(--foreground)]/45">
                <span>{currency}</span>
                <StylePriceSelect
                  style={s}
                  currency={currency}
                  productType={productType}
                  value={prices[s] ?? ""}
                  onChange={(price) => onPriceChange(s, price)}
                />
              </label>
            </li>
          ))}
        </ul>
      </div>

      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-semibold text-[var(--primary)]">
          Customize manually
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-1">
          {manualStyles.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={styles.includes(s)}
                disabled={s === "Case Only" && requireCaseOnly}
                onChange={() => toggleManual(s)}
              />
              {s}
            </label>
          ))}
        </div>
      </details>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared: iPhone model picker
// ─────────────────────────────────────────────────────────────────────────────
function ModelAvailabilityPicker({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (models: string[]) => void;
}) {
  const [rangeFrom, setRangeFrom] = useState(defaultModelRangeFromId);
  const [rangeTo, setRangeTo] = useState(
    IPHONE_GENERATIONS[IPHONE_GENERATIONS.length - 1].id,
  );
  const set = useMemo(() => new Set(selected), [selected]);

  function toggleModel(model: string) {
    const next = new Set(set);
    if (next.has(model)) next.delete(model);
    else next.add(model);
    onChange(orderModels([...next]));
  }
  function toggleGeneration(models: string[], on: boolean) {
    const next = new Set(set);
    for (const m of models) {
      if (on) next.add(m);
      else next.delete(m);
    }
    onChange(orderModels([...next]));
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--muted)] p-2.5">
        <span className="text-xs font-semibold">Range</span>
        <select
          value={rangeFrom}
          onChange={(e) => setRangeFrom(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"
        >
          {IPHONE_GENERATIONS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <span className="text-xs">to</span>
        <select
          value={rangeTo}
          onChange={(e) => setRangeTo(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"
        >
          {IPHONE_GENERATIONS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => onChange(modelsForGenerationRange(rangeFrom, rangeTo))}
          className="rounded-full bg-[var(--primary)] px-2.5 py-1 text-xs font-bold text-white hover:opacity-90"
        >
          Set
        </button>
        <button
          type="button"
          onClick={() => onChange([...IPHONE_MODELS])}
          className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--primary)]"
        >
          All
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {IPHONE_GENERATIONS.map((gen) => {
          const have = gen.models.filter((m) => set.has(m)).length;
          const allOn = have === gen.models.length;
          return (
            <div
              key={gen.id}
              className="rounded-xl border border-[var(--border)] p-2"
            >
              <label className="flex items-center gap-1.5 border-b border-[var(--border)] pb-1.5 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = have > 0 && !allOn;
                  }}
                  onChange={() => toggleGeneration(gen.models, !allOn)}
                />
                {gen.label}
              </label>
              <div className="mt-1.5 space-y-1">
                {gen.models.map((m) => (
                  <label
                    key={m}
                    className="flex items-center gap-1.5 text-[11px]"
                  >
                    <input
                      type="checkbox"
                      checked={set.has(m)}
                      onChange={() => toggleModel(m)}
                    />
                    <span className="truncate">{m.replace("iPhone ", "")}</span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-2 text-xs font-semibold text-[var(--foreground)]/70">
        {selected.length === 0
          ? "⚠ Select at least one model"
          : `${summarizeModels(selected)} · ${selected.length} model${selected.length === 1 ? "" : "s"}`}
      </p>
    </>
  );
}

/**
 * A ring holder is priced like a grip. Case + Charm takes the grip-and-charm
 * price (USD 39.99) and Case Only takes the grip price (USD 34.99).
 */
function ringHolderStylePrices(
  currency: string,
  current: Record<string, string>,
): Record<string, string> {
  return {
    ...current,
    "Case + Charm": getStylePrice("Case + Grip + Charm", currency).toFixed(2),
    "Case Only": getStylePrice("Case + Grip", currency).toFixed(2),
  };
}

/** Gallery order: fullest bundle first, then simpler styles, then unassigned photos. */
function styleSortRank(tags: readonly string[]): number {
  const tag = tags[0];
  if (!tag) return STYLES.length + 1;
  const index = (STYLES as readonly string[]).indexOf(tag);
  return index === -1 ? STYLES.length : index;
}

function sortMediaByStyle(media: MediaItem[]): MediaItem[] {
  const videoAt = media.findIndex((item) => item.kind === "video");
  const images = media.filter(
    (item): item is Extract<MediaItem, { kind: "image" }> => item.kind === "image",
  );
  const sorted = images
    .map((image, index) => ({ image, index }))
    .sort((a, b) => {
      const aHero = a.image.filename === NORMALIZED_THUMBNAIL_FILENAME ? 0 : 1;
      const bHero = b.image.filename === NORMALIZED_THUMBNAIL_FILENAME ? 0 : 1;
      if (aHero !== bHero) return aHero - bHero;
      const rank =
        styleSortRank(a.image.styleTags) - styleSortRank(b.image.styleTags);
      return rank !== 0 ? rank : a.index - b.index;
    })
    .map((entry) => entry.image);
  if (videoAt < 0) return sorted;
  const out: MediaItem[] = [...sorted];
  out.splice(Math.min(videoAt, out.length), 0, media[videoAt]!);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared: Media order + per-image style tagging
// ─────────────────────────────────────────────────────────────────────────────
function MediaOrderEditor({
  productId,
  media,
  styles,
  onChange,
  preserveLabels,
  preserveImageIds,
  onCrop,
}: {
  productId: number;
  media: MediaItem[];
  styles: string[];
  onChange: (media: MediaItem[]) => void;
  onCrop: (imageId: number) => void;
  /** Style tags that Detect must not overwrite (linked custom variations). */
  preserveLabels?: ReadonlySet<string>;
  /** Photos a custom row already owns — Detect must not retag them. */
  preserveImageIds?: ReadonlySet<number>;
}) {
  const imageCount = media.filter((item) => item.kind === "image").length;
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  function move(from: number, to: number) {
    if (to < 0 || to >= media.length || from === to) return;
    const next = [...media];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }
  function sortByFilename() {
    const videoIdx = media.findIndex((m) => m.kind === "video");
    const imgs = media.filter(
      (m): m is Extract<MediaItem, { kind: "image" }> => m.kind === "image",
    );
    imgs.sort((a, b) => compareFilenamesNatural(a.filename, b.filename));
    const out: MediaItem[] = [...imgs];
    if (videoIdx >= 0) out.splice(Math.min(videoIdx, out.length), 0, media[videoIdx]);
    onChange(out);
  }
  /** Single-select: assigning a style replaces the image's previous one. */
  function setImageStyle(imageId: number, styleTags: string[]) {
    onChange(
      media.map((m) =>
        m.kind === "image" && m.id === imageId ? { ...m, styleTags } : m,
      ),
    );
  }
  function removeImage(imageId: number) {
    if (imageCount <= 1) return;
    onChange(media.filter((m) => !(m.kind === "image" && m.id === imageId)));
  }

  async function detectStyles() {
    setDetecting(true);
    setDetectMessage(null);
    try {
      const res = await detectProductImageStyles(productId, styles);
      setDetectMessage({ ok: res.ok, message: res.message });
      if (!res.ok) return;
      onChange(
        media.map((m) => {
          if (m.kind !== "image") return m;
          if (preserveImageIds?.has(m.id)) return m;
          if (m.styleTags[0] && preserveLabels?.has(m.styleTags[0])) return m;
          const tags = res.tags[m.id];
          if (!tags) return m;
          return {
            ...m,
            styleTags: normalizeImageStyleTags(tags, styles),
          };
        }),
      );
    } catch (err) {
      setDetectMessage({
        ok: false,
        message: err instanceof Error ? err.message : "Detection failed.",
      });
    } finally {
      setDetecting(false);
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-bold">
            <Images className="h-4 w-4" /> Media order &amp; per-image styles
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--foreground)]/50">
            Top to bottom: Case + Grip + Charm, Case + Grip, Case + Charm, Case
            Only, Grip Only, Charm Only. Photos with no style follow those.
          </p>
          {styles.length > 0 && (
            <StyleCoverageHint
              styles={styles}
              tagsByImage={media
                .filter(
                  (m): m is Extract<MediaItem, { kind: "image" }> =>
                    m.kind === "image",
                )
                .map((m) => m.styleTags)}
            />
          )}
          {detectMessage && (
            <p
              className={`mt-1 text-[11px] font-semibold ${
                detectMessage.ok ? "text-green-600" : "text-red-500"
              }`}
            >
              {detectMessage.message}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5">
          {styles.length > 0 && (
            <button
              type="button"
              onClick={detectStyles}
              disabled={detecting}
              className="flex items-center justify-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--primary)] disabled:opacity-50"
            >
              {detecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {detecting ? "Detecting…" : "Detect"}
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange(sortMediaByStyle(media))}
            className="flex items-center justify-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--primary)]"
          >
            <ArrowDownAZ className="h-3.5 w-3.5" /> By style
          </button>
          <button
            type="button"
            onClick={sortByFilename}
            className="flex items-center justify-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--primary)]"
          >
            <ArrowDownAZ className="h-3.5 w-3.5" /> By name
          </button>
        </div>
      </div>

      <ul className="space-y-2">
        {media.map((item, index) => {
          const key =
            item.kind === "video" ? `video-${item.url}` : `img-${item.id}`;
          return (
            <li
              key={key}
              draggable
              onDragStart={() => setDragIndex(index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null) move(dragIndex, index);
                setDragIndex(null);
              }}
              onDragEnd={() => setDragIndex(null)}
              className={`flex gap-2.5 rounded-xl border p-2 transition ${
                dragIndex === index
                  ? "border-[var(--primary)] opacity-60"
                  : "border-[var(--border)]"
              }`}
            >
              <div className="flex flex-col items-center justify-center gap-0.5 text-[var(--foreground)]/40">
                <button
                  type="button"
                  onClick={() => move(index, index - 1)}
                  disabled={index === 0}
                  className="rounded p-0.5 hover:text-[var(--primary)] disabled:opacity-30"
                  aria-label="Move up"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <GripVertical className="h-3.5 w-3.5 cursor-grab" />
                <button
                  type="button"
                  onClick={() => move(index, index + 1)}
                  disabled={index === media.length - 1}
                  className="rounded p-0.5 hover:text-[var(--primary)] disabled:opacity-30"
                  aria-label="Move down"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-[var(--muted)]">
                {item.kind === "video" ? (
                  <>
                    <video
                      src={item.url}
                      className="h-full w-full object-cover"
                      muted
                      playsInline
                      preload="metadata"
                    />
                    <span className="absolute inset-0 grid place-items-center bg-black/30">
                      <Play className="h-4 w-4 fill-white text-white" />
                    </span>
                  </>
                ) : (
                  <Image
                    src={item.url}
                    alt={item.filename ?? "Product image"}
                    fill
                    sizes="80px"
                    className="object-cover"
                  />
                )}
                <span className="absolute left-1 top-1 rounded-full bg-black/60 px-1.5 text-[10px] font-bold text-white">
                  {index + 1}
                </span>
                {item.kind === "image" && (
                  <button
                    type="button"
                    draggable={false}
                    onDragStart={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onCrop(item.id);
                    }}
                    className="absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-white text-[var(--foreground)] shadow ring-1 ring-black/10"
                    aria-label={`Crop ${item.filename ?? "photo"}`}
                    title="Crop and rotate"
                  >
                    <Crop className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="min-w-0 flex-1">
                {item.kind === "video" ? (
                  <p className="text-xs font-semibold">
                    Product video
                    <span className="ml-1.5 font-normal text-[var(--foreground)]/50">
                      (plays in this slot)
                    </span>
                  </p>
                ) : (
                  <>
                    <p className="truncate text-[11px] text-[var(--foreground)]/50">
                      {item.filename ?? `image #${item.id}`}
                    </p>
                    {styles.length > 0 && (
                      <div className="mt-1">
                        <StyleTagPicker
                          size="sm"
                          styles={styles}
                          value={item.styleTags}
                          label={item.filename ?? `image #${item.id}`}
                          onChange={(styleTags) =>
                            setImageStyle(item.id, styleTags)
                          }
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
              {item.kind === "image" && (
                <button
                  type="button"
                  draggable={false}
                  onDragStart={(event) => event.preventDefault()}
                  onClick={(event) => {
                    event.stopPropagation();
                    removeImage(item.id);
                  }}
                  disabled={imageCount <= 1}
                  className="shrink-0 self-start rounded-full p-1.5 text-[var(--foreground)]/40 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                  aria-label={`Delete ${item.filename ?? "photo"}`}
                  title={
                    imageCount <= 1
                      ? "Keep at least one photo"
                      : "Delete photo"
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared small UI
// ─────────────────────────────────────────────────────────────────────────────
function FooterBar({
  onClose,
  primaryLabel,
  onPrimary,
  disabled,
  pending,
  note,
  error,
  extra,
  closeLabel = "Cancel",
}: {
  onClose: () => void;
  primaryLabel: string;
  onPrimary: () => void;
  disabled: boolean;
  pending: boolean;
  note?: string;
  error?: string | null;
  extra?: React.ReactNode;
  closeLabel?: string;
}) {
  return (
    <div className="border-t border-[var(--border)] px-5 py-4">
      {error && (
        <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-sm font-semibold hover:bg-[var(--muted)]"
          >
            {closeLabel}
          </button>
          {note && (
            <span className="text-xs text-[var(--foreground)]/55">{note}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {extra}
        <button
          type="button"
          onClick={onPrimary}
          disabled={disabled}
          className="flex items-center gap-2 rounded-full bg-[var(--primary)] px-5 py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-40"
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Check className="h-4 w-4" />
          )}
          {primaryLabel}
        </button>
        </div>
      </div>
    </div>
  );
}

function SectionCard({
  icon,
  title,
  enabled,
  onToggle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  enabled: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 transition ${
        enabled
          ? "border-[var(--primary)] bg-[var(--primary)]/[0.03]"
          : "border-[var(--border)]"
      }`}
    >
      <label className="flex cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          checked={enabled}
          onChange={onToggle}
          className="h-4 w-4"
        />
        <span className="flex items-center gap-1.5 font-bold">
          {icon}
          {title}
        </span>
      </label>
      {enabled && <div className="mt-3">{children}</div>}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:border-[var(--primary)]"
    >
      {label}
      <span
        className={`relative h-5 w-9 rounded-full transition ${
          checked ? "bg-[var(--primary)]" : "bg-[var(--border)]"
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Draft helpers
// ─────────────────────────────────────────────────────────────────────────────
function proposedThumbLabel(status: string | null): string {
  if (status === "approved") return "Generated";
  if (status === "flagged") return "Flagged";
  return "Proposed";
}

function ThumbnailPair({
  current,
  proposed,
  proposedStatus,
  size,
  onEnlarge,
}: {
  current: string | null;
  proposed: string | null;
  proposedStatus: string | null;
  size: "sm" | "md" | "lg";
  onEnlarge: (url: string, title: string) => void;
}) {
  const approved = proposedStatus === "approved" && Boolean(proposed);
  const shownCurrent = approved ? proposed : current;
  const showProposed = Boolean(proposed && proposed !== current && !approved);
  return (
    <div className="flex shrink-0 gap-1.5">
      <ThumbFigure
        url={shownCurrent}
        label="Current"
        size={size}
        onEnlarge={onEnlarge}
      />
      {showProposed && (
        <ThumbFigure
          url={proposed}
          label={proposedThumbLabel(proposedStatus)}
          size={size}
          proposed
          onEnlarge={onEnlarge}
        />
      )}
    </div>
  );
}

function ThumbFigure({
  url,
  label,
  size,
  proposed = false,
  onEnlarge,
}: {
  url: string | null;
  label: string;
  size: "sm" | "md" | "lg";
  proposed?: boolean;
  onEnlarge: (url: string, title: string) => void;
}) {
  const anchor = useRef<HTMLElement>(null);
  const [popout, setPopout] = useState<{ top: number; left: number } | null>(null);

  function placePopout() {
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect || !url) return;
    const width = 288;
    const height = 360;
    const gap = 10;
    let left = rect.right + gap;
    if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - gap);
    let top = rect.top + rect.height / 2 - height / 2;
    top = Math.min(Math.max(8, top), window.innerHeight - height - 8);
    setPopout({ top, left });
  }

  return (
    <figure
      ref={anchor}
      className="flex flex-col items-center gap-1"
      onMouseEnter={placePopout}
      onMouseLeave={() => setPopout(null)}
    >
      {url ? (
        <button
          type="button"
          title={`${label} thumbnail`}
          onClick={() => onEnlarge(url, `${label} thumbnail`)}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <ProductThumb url={url} size={size} proposed={proposed} />
        </button>
      ) : (
        <ProductThumb url={null} size={size} />
      )}
      <figcaption
        className={`text-[9px] font-bold uppercase tracking-wide ${
          proposed ? "text-amber-700" : "text-[var(--foreground)]/45"
        }`}
      >
        {label}
      </figcaption>
      {popout && url && (
        <div
          className="pointer-events-none fixed z-[80] overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/10"
          style={{ top: popout.top, left: popout.left, width: 288, height: 360 }}
        >
          <div className="relative h-full w-full p-3">
            <Image
              src={url}
              alt=""
              fill
              sizes="288px"
              className="object-contain p-3"
            />
          </div>
          <span
            className={`absolute left-3 top-3 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
              proposed
                ? "bg-amber-100 text-amber-800"
                : "bg-white/90 text-[var(--foreground)]/70 ring-1 ring-black/5"
            }`}
          >
            {label}
          </span>
        </div>
      )}
    </figure>
  );
}

function brandFeatureLabel(
  options: BulkCatalogOptions,
  brandId: string,
  characterId: string,
): string | null {
  const brand = options.brands.find((item) => item.id === brandId);
  if (!brand) return null;
  const character = brand.characters.find((item) => item.id === characterId);
  if (character && character.name !== brand.name) {
    return `${brand.name} / ${character.name}`;
  }
  return brand.name;
}

function ProductThumb({
  url,
  size,
  proposed = false,
}: {
  url: string | null;
  size: "sm" | "md" | "lg";
  proposed?: boolean;
}) {
  const box =
    size === "lg" ? "h-44 w-36" : size === "md" ? "h-16 w-16" : "h-12 w-12";
  return (
    <div
      className={`relative ${box} shrink-0 overflow-hidden rounded-lg bg-white ring-1 ${
        proposed ? "ring-amber-300" : "ring-[var(--border)]"
      }`}
    >
      {url && (
        <Image
          src={url}
          alt=""
          fill
          sizes={size === "lg" ? "144px" : size === "md" ? "64px" : "56px"}
          className="object-contain"
        />
      )}
    </div>
  );
}

function FeaturePills({
  status,
  magsafe,
  ring,
  multi,
  brand,
  dense = false,
}: {
  status: string;
  magsafe: boolean;
  ring: boolean;
  multi: boolean;
  brand: string | null;
  dense?: boolean;
}) {
  const text = dense ? "text-[10px]" : "text-[11px]";
  const live = status === "active";
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-bold ring-1 ring-inset ${text} ${
          live
            ? "bg-green-50 text-green-700 ring-green-600/20"
            : status === "archived"
              ? "bg-gray-100 text-gray-600 ring-gray-500/20"
              : "bg-amber-50 text-amber-700 ring-amber-600/20"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            live ? "bg-green-500" : status === "archived" ? "bg-gray-400" : "bg-amber-500"
          }`}
        />
        {live ? "Live" : status === "archived" ? "Archived" : "Draft"}
      </span>
      {ring && (
        <span
          className={`inline-flex items-center rounded-full bg-fuchsia-50 px-1.5 py-0.5 font-semibold text-fuchsia-700 ring-1 ring-inset ring-fuchsia-600/20 ${text}`}
        >
          Ring holder
        </span>
      )}
      {magsafe && (
        <span
          className={`inline-flex items-center gap-1 rounded-full bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20 ${text}`}
        >
          <Magnet className="h-3 w-3" />
          MagSafe
        </span>
      )}
      {multi && (
        <span
          className={`inline-flex items-center rounded-full bg-fuchsia-50 px-1.5 py-0.5 font-semibold text-fuchsia-700 ring-1 ring-inset ring-fuchsia-600/20 ${text}`}
        >
          Multi-product
        </span>
      )}
      {brand && (
        <span
          title={brand}
          className={`inline-flex max-w-full items-center truncate rounded-full bg-[var(--muted)] px-1.5 py-0.5 font-semibold text-[var(--foreground)]/65 ring-1 ring-inset ring-black/5 ${text}`}
        >
          {brand}
        </span>
      )}
    </p>
  );
}

const THUMB_UPLOAD_MAX_BYTES = 15 * 1024 * 1024;

const THUMB_ACTION_LABEL: Record<ThumbnailStudioAction, string> = {
  generate: "Generate",
  approve: "Approve",
  regenerate: "Regenerate",
  restorePrevious: "Previous",
  redo: "Redo",
  removeBackground: "Remove BG",
  removeTag: "Remove Tag",
  adjust: "Adjust",
  flag: "Flag",
  skip: "Skip",
  upload: "Upload",
};

function BulkThumbnailTools({
  product,
  onChanged,
  onBegin,
  onEnd,
  onEnlarge,
}: {
  product: BulkEditProduct;
  onChanged: () => Promise<void>;
  onBegin: () => Promise<void>;
  onEnd: () => void;
  onEnlarge: (url: string, title: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);
  const proposal: ThumbnailProposalView | null = product.proposedThumbnailStatus
    ? {
        status: product.proposedThumbnailStatus,
        proposalUrl: product.proposedThumbnailUrl,
        previousCount: product.proposalPreviousCount,
        nextCount: product.proposalNextCount,
        score: null,
        category: null,
        reason: null,
      }
    : null;
  const phase = thumbnailStudioPhase(proposal);
  const currentUrl = product.currentThumbnailUrl;
  const proposalUrl = product.proposedThumbnailUrl;
  const approved = product.proposedThumbnailStatus === "approved";
  const actions = actionsForThumbnailPhase(phase).filter(
    (action) => !(approved && action === "approve"),
  );
  const primary = approved ? "regenerate" : primaryThumbnailAction(phase);
  const history = {
    previous: product.proposalPreviousCount,
    next: product.proposalNextCount,
  };
  const replaced = useRef<string | null>(null);

  useEffect(() => {
    if (!approved || !proposalUrl || proposalUrl === currentUrl) return;
    const key = `${product.id}:${proposalUrl}`;
    if (replaced.current === key) return;
    replaced.current = key;
    void run("Update thumbnail", () => approveThumbnailProposal(product.id, false));
    // The approved preview is applied once. A later photo change gets a new key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approved, currentUrl, product.id, proposalUrl]);

  async function run(
    label: string,
    fn: () => Promise<{ ok: boolean; message: string }>,
  ) {
    setBusy(true);
    setActive(label);
    setFailed(null);
    setMessage(null);
    await onBegin();
    try {
      const res = await fn();
      if (!res.ok) {
        setFailed(res.message || `${label} failed.`);
        return;
      }
      setMessage(
        label === "Update thumbnail"
          ? null
          : res.message.trim() || `${label} complete.`,
      );
      await onChanged();
    } catch (err) {
      setFailed(err instanceof Error ? err.message : `${label} failed.`);
    } finally {
      setBusy(false);
      setActive(null);
      onEnd();
    }
  }

  function perform(action: ThumbnailStudioAction) {
    if (thumbnailActionBlock(action, currentUrl, proposalUrl, history)) return;
    const label =
      action === "regenerate" && phase === "flagged"
        ? "Remove hand"
        : THUMB_ACTION_LABEL[action];
    switch (action) {
      case "generate":
        void run(label, () => generateThumbnailProposal(product.id));
        return;
      case "approve":
        void run(label, () => approveThumbnailProposal(product.id, false));
        return;
      case "regenerate":
        void run(label, () => aiCleanupThumbnail(product.id));
        return;
      case "restorePrevious":
        void run(label, () => restorePreviousThumbnail(product.id));
        return;
      case "redo":
        void run(label, () => redoThumbnail(product.id));
        return;
      case "removeBackground":
        void run(label, () => removeThumbnailBackground(product.id));
        return;
      case "removeTag":
        void run(label, () => aiRemoveThumbnailArtifact(product.id));
        return;
      case "adjust":
        if (proposalUrl) setCropping(true);
        return;
      case "flag":
        void run(label, () => decideThumbnailProposal(product.id, "flagged"));
        return;
      case "skip":
        void run(label, () => decideThumbnailProposal(product.id, "skipped"));
        return;
      case "upload":
        fileRef.current?.click();
        return;
    }
  }

  function upload(file: File) {
    if (!file.type.startsWith("image/")) {
      setFailed("Please choose an image file.");
      return;
    }
    if (file.size > THUMB_UPLOAD_MAX_BYTES) {
      setFailed("Image is too large (max 15 MB).");
      return;
    }
    setBusy(true);
    setActive("Upload");
    setFailed(null);
    setMessage(null);
    void (async () => {
      await onBegin();
      try {
        const body = new FormData();
        body.append("productId", String(product.id));
        body.append("file", file);
        const res = await fetch("/api/admin/thumbnails/upload", {
          method: "POST",
          body,
        });
        const json = (await res.json().catch(() => null)) as {
          ok: boolean;
          message: string;
        } | null;
        if (!json?.ok) {
          setFailed(json?.message || "Upload failed.");
          return;
        }
        setMessage(json.message || "Upload complete.");
        await onChanged();
      } catch {
        setFailed("Upload failed.");
      } finally {
        setBusy(false);
        setActive(null);
        onEnd();
      }
    })();
  }

  return (
    <div className="rounded-2xl border border-[var(--border)] p-3">
      <p className="text-sm font-bold">Thumbnails</p>
      <p className="mt-0.5 text-xs text-[var(--foreground)]/55">
        Rest on a thumbnail to enlarge it. Approve makes the generated image the
        current listing thumbnail.
      </p>
      <div className="mt-3">
        <ThumbnailPair
          current={product.currentThumbnailUrl}
          proposed={product.proposedThumbnailUrl}
          proposedStatus={product.proposedThumbnailStatus}
          size="lg"
          onEnlarge={onEnlarge}
        />
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {actions.map((action) => {
          const label =
            action === "regenerate" && phase === "flagged"
              ? "Remove hand"
              : THUMB_ACTION_LABEL[action];
          const block = thumbnailActionBlock(
            action,
            currentUrl,
            proposalUrl,
            history,
          );
          const filled = action === primary;
          return (
            <button
              key={action}
              type="button"
              disabled={busy || Boolean(block)}
              title={block ?? label}
              onClick={() => perform(action)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
                filled
                  ? "bg-[var(--primary)] text-white"
                  : "border border-[var(--border)] hover:border-[var(--primary)]"
              }`}
            >
              {active === label ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ThumbActionIcon action={action} />
              )}
              {label}
            </button>
          );
        })}
      </div>
      {failed && (
        <p className="mt-2 text-xs font-semibold text-red-600">{failed}</p>
      )}
      {message && (
        <p className="mt-2 text-xs font-semibold text-green-700">{message}</p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload(file);
          event.currentTarget.value = "";
        }}
      />
      {cropping && proposalUrl && (
        <ThumbnailCropModal
          url={proposalUrl}
          title={product.title}
          busy={busy}
          onCancel={() => setCropping(false)}
          onApply={(rect) => {
            setCropping(false);
            void run("Adjust", () => adjustThumbnailCrop(product.id, rect));
          }}
        />
      )}
    </div>
  );
}

function ThumbActionIcon({ action }: { action: ThumbnailStudioAction }) {
  const className = "h-3.5 w-3.5";
  switch (action) {
    case "generate":
    case "removeTag":
      return <Sparkles className={className} />;
    case "approve":
      return <Check className={className} />;
    case "regenerate":
      return <Wand2 className={className} />;
    case "restorePrevious":
      return <Undo2 className={className} />;
    case "redo":
      return <Redo2 className={className} />;
    case "removeBackground":
      return <Eraser className={className} />;
    case "adjust":
      return <Crop className={className} />;
    case "flag":
      return <Flag className={className} />;
    case "skip":
      return <SkipForward className={className} />;
    case "upload":
      return <Upload className={className} />;
  }
}

function ThumbnailLightbox({
  url,
  title,
  onClose,
}: {
  url: string;
  title: string;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] max-w-[min(92vw,48rem)] flex-col gap-3"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 text-white">
          <p className="line-clamp-1 text-sm font-bold">{title}</p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 hover:bg-white/10"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={title}
          className="max-h-[78vh] w-auto max-w-full rounded-xl bg-white object-contain"
        />
      </div>
    </div>
  );
}

function draftFromProduct(p: BulkEditProduct): Draft {
  const isIphoneCase = p.productType === "iphone_case";
  const priced = hasPriceAxis(p.productType);
  const styles = priced
    ? editorCanonicalStyles(
        p.productType,
        p.availableStyles,
        p.customStyles.length,
      )
    : [];
  const customStyles = p.customStyles;
  const tagStyles = taggingStylesFor(styles, customStyles);
  // Legacy rows can carry several tags per image (the classifier used to tag
  // inclusively). Collapse on the way in so the control never renders two
  // active pills; the baseline is taken from the normalized draft below, so
  // this doesn't flag every such product as unsaved the moment it loads.
  const imgs: MediaItem[] = p.images.map((i) => ({
    kind: "image",
    id: i.id,
    url: i.url,
    filename: i.filename,
    styleTags: normalizeImageStyleTags(i.styleTags, tagStyles),
    originalUrl: i.originalUrl,
  }));
  let media = imgs;
  if (p.videoUrl) {
    const slot = Math.max(0, Math.min(p.videoPosition ?? 1, imgs.length));
    media = [
      ...imgs.slice(0, slot),
      { kind: "video", url: p.videoUrl },
      ...imgs.slice(slot),
    ];
  }
  return {
    isIphoneCase,
    videoUrl: p.videoUrl,
    media,
    styles,
    models: p.availableModels,
    containsMultipleProducts: p.containsMultipleProducts,
    customStyles: p.customStyles,
    stylePrices: displayedStylePrices(
      usesIphoneStyleTable(p.productType) ? STYLES : AIRPODS_STYLES,
      p.currency,
      p.stylePrices,
      p.productType,
    ),
    catalog: {
      magsafe: p.magsafe,
      magneticRing: p.magneticRing,
      brandId: p.brandId,
      characterId: p.characterId,
      collectionIds: p.collectionIds,
      colors: p.colors,
      motifs: p.motifs,
    },
  };
}

function replaceImageBytes(
  media: MediaItem[],
  imageId: number,
  next: { url: string; originalUrl: string | null },
): MediaItem[] {
  return media.map((item) =>
    item.kind === "image" && item.id === imageId
      ? { ...item, url: next.url, originalUrl: next.originalUrl }
      : item,
  );
}

function serializeDraft(d: Draft): string {
  return JSON.stringify({
    media: d.media,
    styles: d.styles,
    models: d.models,
    containsMultipleProducts: d.containsMultipleProducts,
    customStyles: d.customStyles,
    stylePrices: d.stylePrices,
    catalog: d.catalog,
  });
}

function toPerProductSave(productId: number, d: Draft): PerProductSave {
  const imageOrder = d.media
    .filter((m): m is Extract<MediaItem, { kind: "image" }> => m.kind === "image")
    .map((m) => m.id);
  const videoIdx = d.media.findIndex((m) => m.kind === "video");
  const videoSlot =
    videoIdx === -1
      ? null
      : d.media.slice(0, videoIdx).filter((m) => m.kind === "image").length;
  const styleTags: Record<number, string[]> = {};
  for (const m of d.media) {
    if (m.kind === "image") styleTags[m.id] = m.styleTags;
  }
  return {
    productId,
    imageOrder,
    videoSlot,
    styleTags,
    availableStyles: d.styles,
    availableModels: d.models,
    containsMultipleProducts: d.containsMultipleProducts,
    customStyles: d.customStyles,
    stylePrices: d.stylePrices,
    catalog: d.catalog,
  };
}
