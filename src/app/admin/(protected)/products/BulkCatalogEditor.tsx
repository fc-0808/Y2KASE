"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2, Magnet, Palette, Plus, Shapes, Sparkles, Tags, X } from "lucide-react";
import { COLOR_FAMILIES, type ColorFamilySlug } from "@/lib/catalog/colors";
import { collectionChoiceGroups } from "@/lib/catalog/collection-order";
import { MOTIF_FAMILIES, type MotifFamilySlug } from "@/lib/catalog/motifs";
import { productTypeOffersMagSafe } from "@/lib/catalog/devices";
import { createBrand, getBulkCatalogOptions, type BulkCatalogOptions, type BulkCatalogState } from "./actions";
import {
  applyListingEnrichment,
  proposeListingFromPhotos,
  regenerateListingIdentity,
  type EnrichmentProposal,
} from "./[id]/actions";

type IdentityInput = {
  brandId: string | null;
  brandName: string | null;
  characterId: string | null;
  characterName: string | null;
  unmatchedName?: string | null;
};

/**
 * The classification controls from the single product page: MagSafe, the ring
 * holder, brand and character, collection membership, colors and motifs.
 */
export function BulkCatalogEditor({
  productId,
  productType,
  options,
  value,
  onChange,
  onOptionsChange,
  onTitleApplied,
}: {
  productId: number;
  productType: string;
  options: BulkCatalogOptions;
  value: BulkCatalogState;
  onChange: (next: BulkCatalogState) => void;
  onOptionsChange: (next: BulkCatalogOptions) => void;
  onTitleApplied?: (title: string) => void;
}) {
  const offersMagSafe = productTypeOffersMagSafe(productType);
  const valueRef = useRef(value);
  valueRef.current = value;
  const [filingNote, setFilingNote] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const characters = useMemo(
    () => options.brands.find((brand) => brand.id === value.brandId)?.characters ?? [],
    [options.brands, value.brandId],
  );
  const selectedCollections = options.collections.filter((collection) =>
    value.collectionIds.includes(collection.id),
  );

  function patch(next: Partial<BulkCatalogState>) {
    onChange({ ...value, ...next });
  }

  function setBrand(brandId: string) {
    patch({ brandId, characterId: "" });
  }

  function toggleCollection(id: number, member: boolean) {
    const ids = new Set(value.collectionIds);
    if (member) ids.add(id);
    else ids.delete(id);
    patch({ collectionIds: [...ids] });
  }

  function toggleColor(slug: ColorFamilySlug) {
    const colors = value.colors.includes(slug)
      ? value.colors.filter((color) => color !== slug)
      : [...value.colors, slug];
    patch({ colors });
  }

  async function commitIdentity(input: IdentityInput) {
    setFilingNote({
      ok: true,
      message: "Updating the name, description, and collections…",
    });
    try {
      const res = await regenerateListingIdentity(productId, input);
      setFilingNote({ ok: res.ok, message: res.message });
      if (!res.ok) return;
      onChange({
        ...valueRef.current,
        brandId: res.brandId ?? "",
        characterId: res.characterId ?? "",
        collectionIds: res.collectionIds,
      });
      if (res.title) onTitleApplied?.(res.title);
      onOptionsChange(await getBulkCatalogOptions());
    } catch (err) {
      setFilingNote({
        ok: false,
        message: err instanceof Error ? err.message : "Could not update the listing.",
      });
    }
  }

  async function fileCollection(id: number) {
    const collection = options.collections.find((item) => item.id === id);
    if (!collection) return;
    if (collection.slug === "originals") {
      await commitIdentity({
        brandId: null,
        brandName: null,
        characterId: null,
        characterName: null,
      });
      return;
    }
    if (collection.kind === "brand") {
      await commitIdentity({
        brandId: collection.slug,
        brandName: collection.name,
        characterId: null,
        characterName: null,
      });
      return;
    }
    if (collection.kind === "character" && collection.parentId != null) {
      const parent = options.collections.find((item) => item.id === collection.parentId);
      if (parent?.kind === "brand") {
        await commitIdentity({
          brandId: parent.slug,
          brandName: parent.name,
          characterId: collection.slug,
          characterName: collection.name,
        });
        return;
      }
    }
    toggleCollection(id, true);
  }

  async function unfileCollection(id: number) {
    const collection = options.collections.find((item) => item.id === id);
    if (collection?.kind === "character" && collection.slug === value.characterId) {
      const brand = options.brands.find((item) => item.id === value.brandId);
      await commitIdentity({
        brandId: value.brandId || null,
        brandName: brand?.name ?? null,
        characterId: null,
        characterName: null,
      });
      return;
    }
    if (
      (collection?.kind === "brand" && collection.slug === value.brandId) ||
      collection?.slug === "originals"
    ) {
      await commitIdentity({
        brandId: null,
        brandName: null,
        characterId: null,
        characterName: null,
      });
      return;
    }
    toggleCollection(id, false);
  }

  function toggleMotif(slug: MotifFamilySlug) {
    const motifs = value.motifs.includes(slug)
      ? value.motifs.filter((motif) => motif !== slug)
      : [...value.motifs, slug];
    patch({ motifs });
  }

  return (
    <div className="rounded-2xl border border-[var(--border)] p-3.5">
      <p className="mb-3 flex items-center gap-1.5 text-sm font-bold">
        <Tags className="h-4 w-4" /> Catalog
      </p>
      <div className="space-y-4">
        <ListingActions
          productId={productId}
          options={options}
          value={value}
          characters={characters}
          onCommitIdentity={(input) => commitIdentity(input)}
          onOptionsChange={onOptionsChange}
          onUseEnrichment={(next) => {
            patch({
              brandId: next.brandId,
              characterId: next.characterId,
              collectionIds: next.collectionIds,
            });
            onTitleApplied?.(next.title);
          }}
        />
        {filingNote && (
          <p
            className={`-mt-2 text-[11px] font-semibold ${
              filingNote.ok ? "text-green-600" : "text-red-500"
            }`}
          >
            {filingNote.message}
          </p>
        )}
        {offersMagSafe && (
          <div className="grid gap-2 sm:grid-cols-2">
            <SwitchRow
              label="MagSafe"
              hint="Marks the case MagSafe and files it in that collection."
              checked={value.magsafe}
              onChange={(magsafe) =>
                patch(
                  magsafe
                    ? { magsafe: true }
                    : { magsafe: false, magneticRing: false },
                )
              }
            />
            <SwitchRow
              label="Ring holder"
              hint="A raised ring on the back. Turning this on also marks MagSafe and sets Case + Charm to 39.99 and Case Only to 34.99."
              checked={value.magneticRing}
              onChange={(magneticRing) =>
                patch(
                  magneticRing
                    ? { magneticRing: true, magsafe: true }
                    : { magneticRing: false },
                )
              }
            />
          </div>
        )}

        <BrandFields
          options={options}
          value={value}
          characters={characters}
          onBrand={setBrand}
          onCharacter={(characterId) => patch({ characterId })}
          onCommitIdentity={(input) => commitIdentity(input)}
          onOptionsChange={onOptionsChange}
        />

        <CollectionPicker
          options={options.collections}
          selected={selectedCollections}
          onAdd={(id) => void fileCollection(id)}
          onRemove={(id) => void unfileCollection(id)}
        />

        <ChipGroup
          icon={<Palette className="h-3.5 w-3.5" />}
          title="Colors"
          items={COLOR_FAMILIES.map((family) => ({
            id: family.slug,
            label: family.label,
          }))}
          selected={value.colors}
          onToggle={(id) => toggleColor(id as ColorFamilySlug)}
        />
        <ChipGroup
          icon={<Shapes className="h-3.5 w-3.5" />}
          title="Motifs"
          items={MOTIF_FAMILIES.map((family) => ({
            id: family.slug,
            label: family.label,
          }))}
          selected={value.motifs}
          onToggle={(id) => toggleMotif(id as MotifFamilySlug)}
        />
      </div>
    </div>
  );
}

function EnrichmentCard({
  proposal,
  busy,
  onChange,
  onDismiss,
  onUse,
}: {
  proposal: EnrichmentProposal;
  busy: boolean;
  onChange: (next: EnrichmentProposal) => void;
  onDismiss: () => void;
  onUse: () => void;
}) {
  if (proposal.unmatchedName) {
    return (
      <div className="mt-2 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px]">
        <p className="font-semibold text-amber-900">
          {proposal.unmatchedName} is not a collection yet. Use this to create
          it and file this product there.
        </p>
        <ProposalFields proposal={proposal} onChange={onChange} />
        <ProposalActions busy={busy} proposal={proposal} onUse={onUse} onDismiss={onDismiss} />
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3">
      <p className="text-[11px] font-semibold text-[var(--foreground)]/70">
        Proposal for {proposal.brandName}
        {proposal.characterName ? ` · ${proposal.characterName}` : ""}. Device
        fit and MagSafe stay as they are.
      </p>
      <ProposalFields proposal={proposal} onChange={onChange} />
      <p className="text-[11px] text-[var(--foreground)]/60">
        {proposal.collections.length > 0
          ? `Files under ${proposal.collections.map((collection) => collection.name).join(", ")}.`
          : "Use this creates the collection if it is missing, then files this product there."}
      </p>
      <ProposalActions busy={busy} proposal={proposal} onUse={onUse} onDismiss={onDismiss} />
    </div>
  );
}

function ProposalFields({
  proposal,
  onChange,
}: {
  proposal: EnrichmentProposal;
  onChange: (next: EnrichmentProposal) => void;
}) {
  return (
    <>
      <label className="block text-[11px] font-semibold">
        Title
        <textarea
          value={proposal.title ?? ""}
          rows={2}
          onChange={(event) => onChange({ ...proposal, title: event.target.value })}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--primary)]"
        />
      </label>
      <label className="block text-[11px] font-semibold">
        Description
        <textarea
          value={proposal.description ?? ""}
          rows={3}
          onChange={(event) =>
            onChange({ ...proposal, description: event.target.value })
          }
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--primary)]"
        />
      </label>
    </>
  );
}

function ProposalActions({
  busy,
  proposal,
  onUse,
  onDismiss,
}: {
  busy: boolean;
  proposal: EnrichmentProposal;
  onUse: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="flex gap-2">
      <button
        type="button"
        disabled={busy || !proposal.title?.trim() || !proposal.description?.trim()}
        onClick={onUse}
        className="rounded-full bg-[var(--primary)] px-3 py-1 text-xs font-bold text-white disabled:opacity-40"
      >
        {busy ? "Saving…" : "Use this"}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        className="rounded-full px-2 py-1 text-[11px] font-semibold text-[var(--foreground)]/60"
      >
        Dismiss
      </button>
    </div>
  );
}

function ListingActions({
  productId,
  options,
  value,
  characters,
  onCommitIdentity,
  onOptionsChange,
  onUseEnrichment,
}: {
  productId: number;
  options: BulkCatalogOptions;
  value: BulkCatalogState;
  characters: { id: string; name: string }[];
  onCommitIdentity: (input: IdentityInput) => Promise<void>;
  onOptionsChange: (next: BulkCatalogOptions) => void;
  onUseEnrichment: (next: {
    title: string;
    brandId: string;
    characterId: string;
    collectionIds: number[];
  }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [hint, setHint] = useState("");
  const [enrichment, setEnrichment] = useState<EnrichmentProposal | null>(null);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(null);

  async function enrich(name: string) {
    setDetecting(true);
    setEnrichment(null);
    setNote(null);
    try {
      await onCommitIdentity({
        brandId: null,
        brandName: null,
        characterId: null,
        characterName: null,
        unmatchedName: name,
      });
      setHint("");
    } catch (err) {
      setNote({
        ok: false,
        message: err instanceof Error ? err.message : "Detection failed.",
      });
    } finally {
      setDetecting(false);
    }
  }

  async function detect() {
    const named = hint.trim();
    if (named) {
      await enrich(named);
      return;
    }
    setDetecting(true);
    setEnrichment(null);
    setNote(null);
    try {
      const res = await proposeListingFromPhotos(productId);
      setNote({ ok: res.ok, message: res.message });
      const proposal = res.proposal;
      const confident =
        res.confidence === "high" || res.confidence === "medium";
      if (
        proposal?.brandId &&
        proposal.title &&
        proposal.description &&
        confident
      ) {
        const applied = await applyListingEnrichment(productId, {
          title: proposal.title,
          description: proposal.description,
          brandId: proposal.brandId,
          characterId: proposal.characterId,
          name: proposal.name,
        });
        setNote({ ok: applied.ok, message: applied.message });
        if (!applied.ok || !applied.title || !applied.brandId) {
          setEnrichment(proposal);
          return;
        }
        onOptionsChange(await getBulkCatalogOptions());
        onUseEnrichment({
          title: applied.title,
          brandId: applied.brandId,
          characterId: applied.characterId ?? "",
          collectionIds: applied.collectionIds,
        });
        return;
      }
      setEnrichment(proposal);
    } catch (err) {
      setNote({
        ok: false,
        message: err instanceof Error ? err.message : "Detection failed.",
      });
    } finally {
      setDetecting(false);
    }
  }

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/30 p-3">
      <p className="text-xs font-bold">Listing</p>
      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--foreground)]/55">
        Rewrites the product name, description, and collections. Detect uses the
        product name and the photo file names. Update listing uses the brand
        and character selected below.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          value={hint}
          onChange={(event) => setHint(event.target.value)}
          placeholder="Name, e.g. Sailor Moon"
          aria-label="Name for Detect"
          className="min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--background)] px-3 py-1 text-[11px] outline-none focus:border-[var(--primary)]"
        />
        <button
          type="button"
          onClick={() => void detect()}
          disabled={detecting}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--primary)] disabled:opacity-50"
        >
          {detecting ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Sparkles className="h-3 w-3" />
          )}
          {hint.trim() ? "Detect with this name" : "Detect from photos"}
        </button>
        <button
          type="button"
          onClick={() => {
            const brand = options.brands.find((item) => item.id === value.brandId);
            const character = characters.find((item) => item.id === value.characterId);
            setDetecting(true);
            void onCommitIdentity({
              brandId: value.brandId || null,
              brandName: brand?.name ?? null,
              characterId: value.characterId || null,
              characterName: character?.name ?? null,
            }).finally(() => setDetecting(false));
          }}
          disabled={detecting}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50"
        >
          Update listing
        </button>
      </div>
      {enrichment && (
        <EnrichmentCard
          proposal={enrichment}
          busy={busy || detecting}
          onChange={setEnrichment}
          onDismiss={() => setEnrichment(null)}
          onUse={async () => {
            if (!enrichment.title || !enrichment.description) return;
            if (!enrichment.brandId && !enrichment.name) return;
            setBusy(true);
            setNote(null);
            try {
              const res = await applyListingEnrichment(productId, {
                title: enrichment.title,
                description: enrichment.description,
                brandId: enrichment.brandId,
                characterId: enrichment.characterId,
                name: enrichment.name,
              });
              setNote({ ok: res.ok, message: res.message });
              if (!res.ok || !res.title || !res.brandId) return;
              onOptionsChange(await getBulkCatalogOptions());
              onUseEnrichment({
                title: res.title,
                brandId: res.brandId,
                characterId: res.characterId ?? "",
                collectionIds: res.collectionIds,
              });
              setEnrichment(null);
              setHint("");
            } catch (err) {
              setNote({
                ok: false,
                message: err instanceof Error ? err.message : "Could not apply that.",
              });
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      {note && (
        <p
          className={`mt-2 text-[11px] font-semibold ${
            note.ok ? "text-green-600" : "text-red-500"
          }`}
        >
          {note.message}
        </p>
      )}
    </div>
  );
}

function BrandFields({
  options,
  value,
  characters,
  onBrand,
  onCharacter,
  onCommitIdentity,
  onOptionsChange,
}: {
  options: BulkCatalogOptions;
  value: BulkCatalogState;
  characters: { id: string; name: string }[];
  onBrand: (brandId: string) => void;
  onCharacter: (characterId: string) => void;
  onCommitIdentity: (input: IdentityInput) => Promise<void>;
  onOptionsChange: (next: BulkCatalogOptions) => void;
}) {
  const [adding, setAdding] = useState<"brand" | "character" | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(null);

  async function addEntry(kind: "brand" | "character") {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await createBrand({
        name: trimmed,
        aliases: "",
        parentBrandId: kind === "character" ? value.brandId : null,
      });
      if (!res.ok) {
        setNote({ ok: false, message: res.message });
        return;
      }
      if (kind === "brand") {
        const brands = [
          ...options.brands,
          { id: res.slug, name: trimmed, characters: [] },
        ].sort((a, b) => a.name.localeCompare(b.name));
        onOptionsChange({ ...options, brands });
        onBrand(res.slug);
        void onCommitIdentity({
          brandId: res.slug,
          brandName: trimmed,
          characterId: null,
          characterName: null,
        });
      } else {
        const brands = options.brands.map((brand) =>
          brand.id === value.brandId
            ? {
                ...brand,
                characters: [...brand.characters, { id: res.slug, name: trimmed }],
              }
            : brand,
        );
        onOptionsChange({ ...options, brands });
        onCharacter(res.slug);
        const brand = options.brands.find((item) => item.id === value.brandId);
        void onCommitIdentity({
          brandId: value.brandId || null,
          brandName: brand?.name ?? null,
          characterId: res.slug,
          characterName: trimmed,
        });
      }
      setName("");
      setAdding(null);
      setNote({
        ok: true,
        message: kind === "brand" ? `Added ${trimmed}.` : `Added ${trimmed} under this brand.`,
      });
    } catch (err) {
      setNote({
        ok: false,
        message: err instanceof Error ? err.message : "Could not add that.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-xs font-semibold">
          Brand
          <select
            value={value.brandId}
            onChange={(event) => {
              const brandId = event.target.value;
              onBrand(brandId);
              const brand = options.brands.find((item) => item.id === brandId);
              void onCommitIdentity({
                brandId: brandId || null,
                brandName: brand?.name ?? null,
                characterId: null,
                characterName: null,
              });
            }}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
          >
            <option value="">No brand</option>
            {options.brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold">
          Character
          <select
            value={value.characterId}
            onChange={(event) => {
              const characterId = event.target.value;
              onCharacter(characterId);
              const brand = options.brands.find((item) => item.id === value.brandId);
              const character = characters.find((item) => item.id === characterId);
              void onCommitIdentity({
                brandId: value.brandId || null,
                brandName: brand?.name ?? null,
                characterId: characterId || null,
                characterName: character?.name ?? null,
              });
            }}
            disabled={!value.brandId || characters.length === 0}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)] disabled:opacity-50"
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
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setAdding(adding === "brand" ? null : "brand");
            setName("");
          }}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--primary)]"
        >
          <Plus className="h-3 w-3" /> New brand
        </button>
        <button
          type="button"
          disabled={!value.brandId}
          onClick={() => {
            setAdding(adding === "character" ? null : "character");
            setName("");
          }}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--primary)] disabled:opacity-40"
        >
          <Plus className="h-3 w-3" /> New character
        </button>
      </div>
      {adding && (
        <div className="mt-2 flex gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={adding === "brand" ? "Brand name" : "Character name"}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
          />
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void addEntry(adding)}
            className="rounded-full bg-[var(--primary)] px-3 text-xs font-bold text-white disabled:opacity-40"
          >
            {busy ? "Adding…" : "Add"}
          </button>
        </div>
      )}
      {note && (
        <p
          className={`mt-2 text-[11px] font-semibold ${
            note.ok ? "text-green-600" : "text-red-500"
          }`}
        >
          {note.message}
        </p>
      )}
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={hint}
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] px-3 py-2 text-left text-sm font-semibold hover:border-[var(--primary)]"
    >
      <span className="flex items-center gap-1.5">
        <Magnet className="h-3.5 w-3.5" />
        {label}
      </span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition ${
          checked ? "bg-[var(--primary)]" : "bg-[var(--border)]"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? "translate-x-4" : ""
          }`}
        />
      </span>
    </button>
  );
}

function CollectionPicker({
  options,
  selected,
  onAdd,
  onRemove,
}: {
  options: BulkCatalogOptions["collections"];
  selected: BulkCatalogOptions["collections"];
  onAdd: (id: number) => void;
  onRemove: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [pick, setPick] = useState("");
  const groups = useMemo(() => {
    const chosen = new Set(selected.map((collection) => collection.id));
    const needle = query.trim().toLowerCase();
    const available = options.filter((collection) => {
      if (chosen.has(collection.id)) return false;
      if (!needle) return true;
      return (
        collection.pathLabel.toLowerCase().includes(needle) ||
        collection.name.toLowerCase().includes(needle)
      );
    });
    return collectionChoiceGroups(available);
  }, [options, query, selected]);

  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold">Collections</p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {selected.length === 0 && (
          <span className="text-[11px] text-[var(--foreground)]/45">
            Not filed in a collection.
          </span>
        )}
        {selected.map((collection) => (
          <button
            key={collection.id}
            type="button"
            onClick={() => onRemove(collection.id)}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--muted)] px-2 py-0.5 text-[11px] font-semibold hover:text-[var(--primary)]"
            title={`Remove from ${collection.pathLabel}`}
          >
            {collection.pathLabel}
            <X className="h-3 w-3" />
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search collections"
          className="w-36 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
        />
        <select
          value={pick}
          onChange={(event) => setPick(event.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
        >
          <option value="">Add a collection</option>
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.items.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          type="button"
          disabled={!pick}
          onClick={() => {
            onAdd(Number(pick));
            setPick("");
          }}
          className="rounded-full bg-[var(--primary)] px-3 text-xs font-bold text-white disabled:opacity-40"
        >
          Add
        </button>
      </div>
    </div>
  );
}

function ChipGroup({
  icon,
  title,
  items,
  selected,
  onToggle,
}: {
  icon: ReactNode;
  title: string;
  items: { id: string; label: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}) {
  const chosen = new Set(selected);
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold">
        {icon}
        {title}
      </p>
      <div className="flex flex-wrap gap-1">
        {items.map((item) => {
          const on = chosen.has(item.id);
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(item.id)}
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                on
                  ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                  : "border-[var(--border)] text-[var(--foreground)]/70 hover:border-[var(--primary)]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
