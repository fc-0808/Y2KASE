"use client";

import { Expand } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import type { ImageProps } from "next/image";
import { ProductMedia } from "@/components/ProductMedia";

const ProductPhotoViewer = dynamic(
  () =>
    import("@/components/product/ProductPhotoViewer").then(
      (mod) => mod.ProductPhotoViewer,
    ),
  { ssr: false },
);

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2";

/**
 * The tile crops the photo. Tapping it opens the whole file; the title link
 * underneath still opens the product, and the viewer repeats that link.
 *
 * The viewer is a separate chunk and mounts only while it is open, so a long
 * catalog does not keep a dialog, scroll lock, and overlay subscription on
 * every card.
 */
export function ProductCardPhoto({
  src,
  alt,
  productHref,
  fit,
  imageClassName,
  frameClassName,
  sizes,
  loading,
  priority = false,
  fetchPriority,
  children,
}: {
  src: string;
  alt: string;
  productHref: string;
  fit: "cover" | "contain";
  imageClassName?: string;
  frameClassName: string;
  sizes: string;
  loading?: ImageProps["loading"];
  /** Preload. Set only on the card that can be the page's LCP image. */
  priority?: boolean;
  fetchPriority?: ImageProps["fetchPriority"];
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className={`relative shrink-0 ${frameClassName}`}>
        <ProductMedia
          src={src}
          alt={alt}
          sizes={sizes}
          loading={loading}
          priority={priority}
          fetchPriority={fetchPriority}
          fit={fit}
          bare
          className="h-full w-full"
          imageClassName={imageClassName}
        >
          {children}
        </ProductMedia>
        <button
          type="button"
          aria-label={`View entire image of ${alt}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className={`absolute inset-0 cursor-zoom-in ${FOCUS_RING}`}
        >
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 grid size-8 place-items-center rounded-full border border-black/10 bg-white/95 text-[var(--foreground)] shadow-sm transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
            <Expand className="size-3.5" strokeWidth={2.4} aria-hidden />
          </span>
        </button>
      </div>
      {open ? (
        <ProductPhotoViewer
          open
          slides={[{ kind: "image", src, alt }]}
          index={0}
          onIndexChange={() => {}}
          onClose={() => setOpen(false)}
          productHref={productHref}
        />
      ) : null}
    </>
  );
}
