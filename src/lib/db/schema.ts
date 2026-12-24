import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  boolean,
  timestamp,
  jsonb,
  check,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// ─────────────────────────────────────────────────────────────────────────────
// BETTER AUTH TABLES
// These four tables are required by Better Auth's Drizzle adapter.
// Column names follow Better Auth's naming convention exactly (camelCase → DB).
// ─────────────────────────────────────────────────────────────────────────────

export const users = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull(),
    image: text("image"),
    /**
     * RBAC role stored directly on the user row for simplicity.
     * "admin" | "customer" | "anonymous"
     */
    role: text("role").notNull().default("customer"),
    /** Required by Better Auth's anonymous plugin. */
    isAnonymous: boolean("is_anonymous").default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("user_email_idx").on(t.email)],
);

export const sessions = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("session_token_idx").on(t.token),
    index("session_user_idx").on(t.userId),
  ],
);

export const accounts = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    /**
     * Better Auth 1.7 names every credential with a synthetic issuer
     * (`local:credential`, `local:oauth:google`, …). Sign-in looks up
     * email/password rows by this field — omitting it makes every login
     * fail as "Invalid email or password" even when the hash is right.
     */
    issuer: text("issuer").notNull(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("account_user_idx").on(t.userId),
    uniqueIndex("account_issuer_account_id_idx").on(t.issuer, t.accountId),
  ],
);

export const verifications = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// ─────────────────────────────────────────────────────────────────────────────
// ORDERS
// ─────────────────────────────────────────────────────────────────────────────

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    /**
     * Buyer-facing reference, e.g. YK-482913. Random, not the serial id, so the
     * number on the receipt does not reveal how many orders the shop has.
     * Stripe, webhooks, and /admin/orders/[id] keep using `id`.
     */
    orderNumber: text("order_number").notNull(),
    /** Null for guest orders until the customer claims their account. */
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    email: text("email").notNull(),
    /**
     * Buyer phone from Stripe Checkout (`customer_details.phone`).
     * Null until that Checkout Session has been read. An empty string means
     * the session had no number, so the admin order page does not ask again.
     */
    phone: text("phone"),
    /** pending | paid | shipped | delivered | cancelled | refunded */
    status: text("status").notNull().default("pending"),
    /**
     * Staff preview on the customer account. My Orders still shows it.
     * Admin orders, revenue, member spend, and purchase emails skip it.
     */
    adminHidden: boolean("admin_hidden").notNull().default(false),
    subtotalCents: integer("subtotal_cents").notNull(),
    shippingCents: integer("shipping_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    /**
     * Value removed from the gross subtotal by a coupon or bundle.
     * subtotal − discount + shipping + tax = total.
     */
    discountCents: integer("discount_cents").notNull().default(0),
    /** Shopper-facing promo name, e.g. "10% off" or "Buy 2, Get 2 Free". */
    discountLabel: text("discount_label"),
    /** Coupon code when the discount came from one, e.g. "BESTIE10". */
    discountCode: text("discount_code"),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    shippingAddress: jsonb("shipping_address").$type<{
      name: string;
      line1: string;
      line2?: string;
      city: string;
      state?: string;
      postalCode: string;
      country: string;
    }>(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripeSessionId: text("stripe_session_id"),
    /**
     * ISO 3166-1 alpha-2 country code inferred from the shopper's edge geo at
     * checkout start (Vercel `x-vercel-ip-country`). Gives pending/abandoned
     * guest orders a location signal without storing raw IPs (PII). Nullable —
     * unknown in local dev and when geo lookup is unavailable.
     */
    geoCountry: text("geo_country"),
    /** Set when the order-confirmation email is sent — guarantees exactly-once. */
    confirmationEmailSentAt: timestamp("confirmation_email_sent_at", {
      withTimezone: true,
    }),
    /** Carrier tracking number, set when the order ships. */
    trackingNumber: text("tracking_number"),
    /** Carrier name, e.g. "USPS", "DHL". */
    carrier: text("carrier"),
    /** Optional full tracking URL (overrides the carrier-derived link). */
    trackingUrl: text("tracking_url"),
    /** When the order was marked shipped. */
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    /** Set when the shipment-notification email is sent — exactly-once guard. */
    shipmentEmailSentAt: timestamp("shipment_email_sent_at", {
      withTimezone: true,
    }),
    /** Set when an abandoned-cart reminder is sent — prevents duplicate nudges. */
    abandonedEmailSentAt: timestamp("abandoned_email_sent_at", {
      withTimezone: true,
    }),
    /** Set when the post-purchase review-request email is sent — exactly-once. */
    reviewRequestEmailSentAt: timestamp("review_request_email_sent_at", {
      withTimezone: true,
    }),
    /** One follow-up, 10 days later, if the order still has an unreviewed item. */
    reviewRequestReminderSentAt: timestamp("review_request_reminder_sent_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_email_idx").on(t.email),
    index("orders_status_idx").on(t.status),
    uniqueIndex("orders_order_number_idx").on(t.orderNumber),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    productSlug: text("product_slug").notNull(),
    productTitle: text("product_title").notNull(),
    imageUrl: text("image_url"),
    optionValues: jsonb("option_values").$type<Record<string, string>>(),
    quantity: integer("quantity").notNull(),
    unitCents: integer("unit_cents").notNull(),
    /**
     * This row is one of the units Buy 2, Get 2 Free made free. The catalog
     * price stays in `unitCents` so line totals still add up to the gross
     * subtotal; `orders.discount_cents` is what removes it from the charge.
     * Older orders leave this false and keep the quantity they were saved with.
     */
    bundleFree: boolean("bundle_free").notNull().default(false),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);

/**
 * products — the canonical catalog record.
 * Mirrors the `golden_records` table from the legacy SQLite MDM, but normalized.
 */
export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    /** Display price in the store's base currency (see `currency`). */
    price: numeric("price", { precision: 10, scale: 2 }).notNull().default("0"),
    compareAtPrice: numeric("compare_at_price", { precision: 10, scale: 2 }),
    currency: text("currency").notNull().default("USD"),
    materials: text("materials"),
    /** Flat list of marketing/search tags. */
    tags: text("tags").array().notNull().default([]),
    /** active | draft | archived */
    status: text("status").notNull().default("active"),
    featured: boolean("featured").notNull().default(false),
    /**
     * Curated order within the homepage "Bestsellers" rail (ascending). Only
     * meaningful when `featured` is true; null = unordered/legacy. Lets the
     * operator hand-merchandise the rail so it stays stable across uploads.
     */
    featuredPosition: integer("featured_position"),
    totalQuantity: integer("total_quantity").notNull().default(0),
    /** Where the record originated (e.g. "Y2KASEshop"). Provenance for MDM. */
    sourceShops: text("source_shops"),
    /** Legacy Shopify GID, kept so we can reconcile during cutover. */
    legacyShopifyId: text("legacy_shopify_id"),
    /** GPT model used to generate copy, for auditing AI-authored content. */
    aiModel: text("ai_model"),
    /** Canonical brand inferred from the listing photos/context. */
    brandName: text("brand_name"),
    /** Canonical character inferred within the brand family, when present. */
    characterName: text("character_name"),
    /** Confidence reported by the brand classifier. */
    brandConfidence: text("brand_confidence"),
    /** Evidence snippets that justified the brand classifier verdict. */
    brandEvidence: jsonb("brand_evidence").$type<string[]>().notNull().default([]),
    /**
     * Product line for options/pricing. e.g. iphone_case | magnetic_grip |
     * samsung_case | airpod_case | kindle_case | watch_band | sticker
     */
    productType: text("product_type").notNull().default("iphone_case"),
    /** Primary product video URL (R2). Shown on the PDP when set. */
    videoUrl: text("video_url"),
    /**
     * Zero-based slot the video occupies within the ordered image gallery.
     * e.g. 0 = before the first image, 1 = after the first image (default).
     * Null is treated as 1 at render time for backward compatibility.
     */
    videoPosition: integer("video_position"),
    /** Relative folder path under LOCAL_CATALOG_ROOT used at ingest time. */
    sourceFolder: text("source_folder"),
    /**
     * Set when MagSafe was detected with only a weak/low-confidence signal —
     * the product is queued for human confirmation rather than auto-labelled.
     * See `src/lib/catalog/magsafe.ts` and `/admin/products/magsafe-review`.
     */
    needsMagsafeReview: boolean("needs_magsafe_review").notNull().default(false),
    /**
     * Canonical color families this product belongs to (`pink`, `clear`, …).
     * Closed vocabulary from `@/lib/catalog/colors`. Empty until classified.
     * A product may belong to several (a clear case with a pink charm is
     * `clear` AND `pink`); the storefront ORs within the facet.
     */
    colors: text("colors").array().notNull().default([]),
    /**
     * True once an operator has set `colors` by hand. Backfill and ingest
     * reclassification must not overwrite a human decision — the same
     * provenance rule MagSafe uses for a human assertion.
     */
    colorsLocked: boolean("colors_locked").notNull().default(false),
    /**
     * Canonical motif families this product belongs to (`puppy`, `clouds`, …).
     * Closed vocabulary from `@/lib/catalog/motifs`. Empty until classified.
     * Independent of brand: a Hello Kitty bow case can be `bows` *and* Sanrio.
     */
    motifs: text("motifs").array().notNull().default([]),
    /**
     * True once an operator has set `motifs` by hand. Same provenance rule
     * as {@link products.colorsLocked}.
     */
    motifsLocked: boolean("motifs_locked").notNull().default(false),
    /**
     * Operator flag: this listing's photos depict more than one physical
     * product (two cases, a case plus a separately named charm, …). Unlocks
     * {@link products.customStyles} in the admin editors so each product can
     * be a named, priced Style value linked to its photo.
     */
    containsMultipleProducts: boolean("contains_multiple_products")
      .notNull()
      .default(false),
    /**
     * Operator-defined priced-axis values offered alongside the canonical
     * Style bundles. Empty unless {@link products.containsMultipleProducts}
     * is set (or was set when the rows were written). See
     * `src/lib/catalog/custom-styles.ts`.
     */
    customStyles: jsonb("custom_styles")
      .$type<
        {
          id: string;
          label: string;
          price: number;
          imageId: number | null;
        }[]
      >()
      .notNull()
      .default([]),
    /**
     * Per-listing prices for canonical Style bundles ("Case + Charm", …),
     * in {@link products.currency}. Missing keys use that product type's
     * price table.
     */
    stylePrices: jsonb("style_prices")
      .$type<Partial<Record<string, number>>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("products_slug_idx").on(t.slug),
    index("products_status_idx").on(t.status),
    index("products_featured_idx").on(t.featured),
    index("products_brand_idx").on(t.brandName),
    index("products_colors_gin_idx").using("gin", t.colors),
    index("products_motifs_gin_idx").using("gin", t.motifs),
  ],
);

/**
 * Retired product handles.
 *
 * A listing's public URL moves when the handle names a different product than
 * the title (a Cinnamoroll path on an Usahana case, a warehouse code, a
 * design the title no longer describes). The row stores the old handle, not
 * the destination: the redirect always follows `products.slug`, so a second
 * rename cannot form a chain. Shopify and Google both want that one hop to
 * be permanent. See `src/lib/catalog/product-handle.ts`.
 */
export const productSlugRedirects = pgTable(
  "product_slug_redirects",
  {
    /** Old `/products/{slug}` segment. Never also a live `products.slug`. */
    slug: text("slug").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("product_slug_redirects_product_idx").on(t.productId)],
);

/**
 * `product_images.source_filename` marker for the AI-normalized hero thumbnail
 * that the thumbnail-review queue promotes to position 0 (see
 * `src/lib/admin/thumbnails.ts`).
 *
 * It identifies a *derived* catalog asset — a white-background square crop of an
 * existing photo, built for the product grid — rather than an original studio
 * photo. Consumers that reason about authentic product media (notably the social
 * auto-pin drip) must exclude it, so this marker is shared here, next to the
 * column that stores it, instead of being duplicated per call site.
 */
export const NORMALIZED_THUMBNAIL_SOURCE = "thumbnail-normalized";

/**
 * product_images — ordered gallery per product. URLs point at Cloudinary
 * (or the legacy Etsy CDN during migration).
 */
export const productImages = pgTable(
  "product_images",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    cloudinaryPublicId: text("cloudinary_public_id"),
    position: integer("position").notNull().default(0),
    altText: text("alt_text"),
    /** True once GPT vision has analyzed this image to author copy. */
    aiAnalyzed: boolean("ai_analyzed").notNull().default(false),
    /**
     * Which Style option values this image applies to (e.g. "Case + Grip").
     * Empty array = shown for every style (universal angle shot).
     */
    styleTags: text("style_tags").array().notNull().default([]),
    /** Original source filename (without extension) for traceability. */
    sourceFilename: text("source_filename"),
    /**
     * Gallery URL captured the first time this photo is cropped. Later crops
     * replace `url` but leave this alone, so restore returns the ingested
     * bytes. Null means the row still shows that original.
     */
    originalUrl: text("original_url"),
    /**
     * Composite perceptual fingerprint (`v2:` + four 64-bit hex channels) of
     * the image. Used to detect the same product photo re-uploaded after a
     * resize or recompress. See `src/lib/catalog/phash.ts`. Null until
     * computed (ingest or backfill); a 16-char value is a previous algorithm
     * and is rewritten on the next scan.
     */
    phash: text("phash"),
  },
  (t) => [
    index("product_images_product_idx").on(t.productId),
    index("product_images_phash_idx").on(t.phash),
  ],
);

/**
 * thumbnail_proposals — the AI thumbnail-normalization review queue.
 *
 * One row per product. The pipeline scores every gallery image for thumbnail
 * suitability, picks the cleanest, and (when it clears the bar) removes its
 * background and centers it on the unified white surface — storing a preview at
 * `proposalUrl` for a human to Approve / Flag / Skip. Nothing touches the live
 * gallery until approved, so the whole flow is reversible and auditable.
 */
export const thumbnailProposals = pgTable(
  "thumbnail_proposals",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" })
      .unique(),
    /** proposed | approved | flagged | skipped */
    status: text("status").notNull().default("proposed"),
    /** R2 URL of the normalized preview (null when flagged / no clean shot). */
    proposalUrl: text("proposal_url"),
    /**
     * Previews this one replaced, oldest first. Previous pops the tail.
     * Capped in `thumbnail-history` — the column itself is just the stack.
     */
    previousProposalUrls: jsonb("previous_proposal_urls")
      .$type<string[]>()
      .notNull()
      .default([]),
    /** Previews parked by Previous. Redo pops the tail. Cleared by a new preview. */
    nextProposalUrls: jsonb("next_proposal_urls")
      .$type<string[]>()
      .notNull()
      .default([]),
    /** Which product_images row the proposal was derived from. */
    sourceImageId: integer("source_image_id"),
    /** AI thumbnail-suitability score of the selected image (0–1). */
    score: numeric("score", { precision: 4, scale: 3 }),
    /** clean_product | hand_held | has_props | lifestyle | busy */
    category: text("category"),
    /** Short human-readable justification from the vision model. */
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("thumbnail_proposals_status_idx").on(t.status)],
);

/**
 * product_options — variant axes (e.g. "Phone Model", "Style").
 * Values are stored as an ordered JSON array for simplicity.
 */
export const productOptions = pgTable(
  "product_options",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    values: jsonb("values").$type<string[]>().notNull().default([]),
  },
  (t) => [index("product_options_product_idx").on(t.productId)],
);

/**
 * product_variants — concrete purchasable combination with its own SKU,
 * price and inventory. Optional today; populate when we move off a single
 * blended price per product.
 */
export const productVariants = pgTable(
  "product_variants",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sku: text("sku"),
    /** e.g. { "Phone Model": "iPhone 16 Pro Max", "Style": "Case + Charm" } */
    optionValues: jsonb("option_values").$type<Record<string, string>>(),
    price: numeric("price", { precision: 10, scale: 2 }),
    inventory: integer("inventory").notNull().default(0),
  },
  (t) => [index("product_variants_product_idx").on(t.productId)],
);

/**
 * collections — the hierarchical, content-managed browse taxonomy.
 *
 * This is the storefront's *marketing* classification (as opposed to
 * {@link products.productType}, which is the functional discriminator, and the
 * device taxonomy in `src/lib/catalog/devices.ts`, which is derived from the
 * product type). A collection groups products under a buyer-facing theme:
 * a character (Hello Kitty), a brand/IP (Sanrio, Miffy, Tamagotchi) or a genre
 * (Anime, Cartoon).
 *
 * Collections form a tree via `parentId`, so a top-level group like "Sanrio"
 * can contain "Hello Kitty", "Kuromi", "My Melody", … and a product assigned to
 * a leaf is also browsable from its ancestors. The shape mirrors how Shopify
 * collections / CASETiFY co-lab groupings work.
 */
export const collections = pgTable(
  "collections",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /**
     * Which browse dimension this node belongs to — drives where it appears in
     * the mega-menu. "character" = a specific mascot, "brand" = an IP/house of
     * characters (Sanrio), "genre" = a broad theme (Anime, Cartoon),
     * "feature" = a merchandising shelf (New, Best Sellers).
     */
    kind: text("kind").notNull().default("character"),
    /**
     * Extra spellings that should classify a product into this node — "hellokitty",
     * "kitty white". The display name always matches and is not repeated here.
     *
     * Brand and character nodes double as the classification vocabulary, so this
     * is what lets an operator teach the catalogue a new IP without a deploy.
     * Empty for genre/feature nodes, which are curated by hand.
     */
    aliases: text("aliases").array().notNull().default([]),
    /**
     * `config` — mirrors a node in `collections-config.ts`, owned by source
     * control and re-asserted by every taxonomy sync.
     * `custom` — created by an operator at runtime. Never written by the sync,
     * and the only kind that may be deleted from the admin.
     */
    source: text("source").notNull().default("config"),
    /** Self-referential parent for hierarchy. Null = top-level node. */
    parentId: integer("parent_id"),
    /** Manual sort order within a parent (ascending). */
    position: integer("position").notNull().default(0),
    /** Surface in the primary mega-menu / featured rails. */
    featured: boolean("featured").notNull().default(false),
    /** active | draft — drafts are hidden from the storefront. */
    status: text("status").notNull().default("active"),
    /** Tile/thumbnail art for menu + landing cards (R2 or remote CDN). */
    imageUrl: text("image_url"),
    /** Optional emoji used as a lightweight icon when no image is set. */
    icon: text("icon"),
    /** Marketing color (hex) used for landing-page accents. */
    accentColor: text("accent_color"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("collections_slug_idx").on(t.slug),
    index("collections_parent_idx").on(t.parentId),
    index("collections_kind_idx").on(t.kind),
    index("collections_status_idx").on(t.status),
  ],
);

/**
 * product_collections — many-to-many membership join.
 * A product can live in any number of collections; `position` allows curating
 * the order products appear within a single collection.
 */
export const productCollections = pgTable(
  "product_collections",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    collectionId: integer("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    /** Curated order of this product within the collection (ascending). */
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("product_collections_pk").on(t.productId, t.collectionId),
    index("product_collections_collection_idx").on(t.collectionId),
  ],
);

/**
 * reviews — customer product reviews + star ratings.
 *
 * Powers social proof on the PDP and, crucially, the aggregateRating in the
 * Product structured data (the star ratings Google shows in search results).
 * Verified-purchase reviews auto-publish; everything else is held for admin
 * moderation so the storefront can't be spammed.
 */
export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Linked order when we can match the reviewer to a purchase. */
    orderId: integer("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    /** Optional signed-in author. */
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Public display name. */
    authorName: text("author_name").notNull(),
    /** Private — used for verified-purchase matching, never displayed. */
    authorEmail: text("author_email"),
    /** Integer 1–5. */
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body").notNull(),
    /** pending | published | rejected */
    status: text("status").notNull().default("pending"),
    /** True when the reviewer has a matching paid order for this product. */
    verified: boolean("verified").notNull().default(false),
    /**
     * Public shop reply. Shown under the review on the product page.
     * Complaints stay visible; the reply answers them.
     */
    merchantReply: text("merchant_reply"),
    merchantRepliedAt: timestamp("merchant_replied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    index("reviews_product_idx").on(t.productId),
    index("reviews_status_idx").on(t.status),
  ],
);

/**
 * social_creatives — AI-generated marketing assets for the Social Studio.
 *
 * Each row is one generated image plus its platform-tailored caption
 * and hashtags. Creatives move through a moderation lifecycle
 * (draft → approved → published / rejected) so a human reviews every asset
 * before it goes out — the brand-safe pattern top DTC teams use.
 *
 * The product is referenced loosely (set null) and we snapshot the product
 * title so a creative remains meaningful even if the source product is later
 * archived or deleted.
 */
export const socialCreatives = pgTable(
  "social_creatives",
  {
    id: serial("id").primaryKey(),
    /** Source product (nullable — creative survives product deletion). */
    productId: integer("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    /** Snapshot of the product title at generation time. */
    productTitle: text("product_title"),
    /** Snapshot of the product slug — lets published pins deep-link to the PDP. */
    productSlug: text("product_slug"),
    /**
     * Source catalog image this creative was built from (real product photos
     * only). This is the dedup key for the autonomous Pinterest auto-pin drip:
     * an image with a published/in-flight pinterest creative is never re-pinned.
     * Null for AI-generated creatives (they have no catalog source image).
     */
    sourceImageId: integer("source_image_id").references(
      () => productImages.id,
      { onDelete: "set null" },
    ),
    /** Preset key used to build the image prompt (see lib/social/presets). */
    preset: text("preset").notNull(),
    /** Target platform: pinterest | tiktok | instagram | generic. */
    platform: text("platform").notNull().default("generic"),
    /**
     * What kind of asset this creative is: "image" (a photo pin) or "video"
     * (a video pin). Video creatives set {@link videoUrl} to the source clip and
     * reuse {@link imageUrl} as the cover thumbnail. Drives the publish path and
     * the per-listing dedup for the auto-pin drip (one video pin per product).
     */
    mediaType: text("media_type").notNull().default("image"),
    /**
     * For video creatives: the public R2 URL of the source video that gets
     * uploaded to Pinterest. Null for image creatives.
     */
    videoUrl: text("video_url"),
    /** Public R2 URL of the image (the cover thumbnail for video creatives). */
    imageUrl: text("image_url").notNull(),
    /** The full prompt sent to the image model (audit + regenerate). */
    prompt: text("prompt").notNull(),
    /**
     * Per-pin SEO title. For the Pinterest drip each pin of a listing gets a
     * DISTINCT, keyword-varied title so the listing surfaces for more searches
     * (and pins don't look duplicate). Falls back to the product title when null.
     */
    title: text("title"),
    /** Platform-tailored caption copy. */
    caption: text("caption"),
    /** Hashtags (no leading '#'). */
    hashtags: text("hashtags").array().notNull().default([]),
    /** draft | approved | scheduled | published | rejected */
    status: text("status").notNull().default("draft"),
    /** Image model used. New images use the Cursor image model. */
    model: text("model"),
    /** Approx generation cost in USD cents (for spend tracking). */
    costCents: integer("cost_cents"),
    /** When set + status=scheduled, the publish cron will post at/after this. */
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    /** Target Pinterest board id for publishing. */
    boardId: text("board_id"),
    /** External id returned by the platform after publishing (e.g. pin id). */
    externalId: text("external_id"),
    /** Public URL of the published post. */
    externalUrl: text("external_url"),
    /** Last publish error message, if a publish attempt failed. */
    lastError: text("last_error"),
    /**
     * Number of failed publish attempts. The auto-pin drip retries a failed
     * asset on subsequent runs until this hits the cap, then gives up so one
     * bad asset can never block the daily queue (poison-pill guard).
     */
    attempts: integer("attempts").notNull().default(0),
    /** Cached Pinterest analytics (refreshed from the API). */
    metricImpressions: integer("metric_impressions"),
    metricSaves: integer("metric_saves"),
    metricPinClicks: integer("metric_pin_clicks"),
    metricOutboundClicks: integer("metric_outbound_clicks"),
    metricsUpdatedAt: timestamp("metrics_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    index("social_creatives_status_idx").on(t.status),
    index("social_creatives_product_idx").on(t.productId),
    index("social_creatives_scheduled_idx").on(t.scheduledAt),
    index("social_creatives_source_image_idx").on(t.sourceImageId),
  ],
);

/**
 * social_jobs — generation queue for the Social Studio's batch factory.
 *
 * Batch generation can mean dozens of image calls, which far
 * exceeds a single request's lifetime. So we enqueue one job per
 * (product × preset) and let a cron worker drain the queue a few at a time —
 * the standard queue + worker pattern for long-running AI pipelines. A manual
 * "process now" trigger drains a small bounded batch synchronously for instant
 * feedback.
 */
export const socialJobs = pgTable(
  "social_jobs",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    preset: text("preset").notNull(),
    platform: text("platform").notNull().default("generic"),
    quality: text("quality").notNull().default("medium"),
    extra: text("extra"),
    /** queued | processing | done | failed */
    status: text("status").notNull().default("queued"),
    /** Creative produced when status=done. */
    resultCreativeId: integer("result_creative_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    index("social_jobs_status_idx").on(t.status),
    index("social_jobs_created_idx").on(t.createdAt),
  ],
);

/**
 * social_tokens — encrypted OAuth tokens for social platform integrations.
 *
 * One row per platform (e.g. "pinterest"). The Social Studio reads the access
 * token from here first; falls back to PINTEREST_ACCESS_TOKEN env var.
 * A cron job uses the refresh_token to rotate before expiry so the pipeline
 * never silently stops posting.
 */
export const socialTokens = pgTable("social_tokens", {
  /** Platform identifier, e.g. "pinterest". Primary key. */
  platform: text("platform").primaryKey(),
  accessToken: text("access_token").notNull(),
  /** pinr_ prefix token; used to rotate access token before expiry. */
  refreshToken: text("refresh_token"),
  /** When the access token expires (UTC). */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  /** When the refresh token expires. */
  refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }),
  /** Space-separated scopes granted (e.g. "boards:read pins:read pins:write"). */
  scopes: text("scopes"),
  /** Platform account id / username — for display in the admin. */
  accountId: text("account_id"),
  accountName: text("account_name"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type SocialToken = typeof socialTokens.$inferSelect;

/**
 * pinterest_hygiene_events — audit log for follow drip, board rewrites, and
 * duplicate-pin deletes. Used to cap follows per UTC day without a second
 * round-trip to Pinterest.
 */
export const pinterestHygieneEvents = pgTable(
  "pinterest_hygiene_events",
  {
    id: serial("id").primaryKey(),
    /** follow | follow-skip | board-update | board-create | pin-delete */
    kind: text("kind").notNull(),
    /** Username, board id, or pin id. */
    subject: text("subject").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("pinterest_hygiene_events_kind_created_idx").on(t.kind, t.createdAt),
    index("pinterest_hygiene_events_subject_idx").on(t.subject),
  ],
);

export type PinterestHygieneEvent = typeof pinterestHygieneEvents.$inferSelect;

/**
 * provenance_events — append-only audit log carried over from the MDM pipeline.
 */
export const provenanceEvents = pgTable("provenance_events", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").references(() => products.id, {
    onDelete: "set null",
  }),
  canonicalSlug: text("canonical_slug"),
  eventType: text("event_type").notNull(),
  eventData: jsonb("event_data"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const productsRelations = relations(products, ({ many }) => ({
  images: many(productImages),
  options: many(productOptions),
  variants: many(productVariants),
  collections: many(productCollections),
  reviews: many(reviews),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  product: one(products, {
    fields: [reviews.productId],
    references: [products.id],
  }),
  order: one(orders, { fields: [reviews.orderId], references: [orders.id] }),
  user: one(users, { fields: [reviews.userId], references: [users.id] }),
}));

export const collectionsRelations = relations(collections, ({ one, many }) => ({
  parent: one(collections, {
    fields: [collections.parentId],
    references: [collections.id],
    relationName: "collection_parent",
  }),
  children: many(collections, { relationName: "collection_parent" }),
  products: many(productCollections),
}));

export const productCollectionsRelations = relations(
  productCollections,
  ({ one }) => ({
    product: one(products, {
      fields: [productCollections.productId],
      references: [products.id],
    }),
    collection: one(collections, {
      fields: [productCollections.collectionId],
      references: [collections.id],
    }),
  }),
);

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, {
    fields: [productImages.productId],
    references: [products.id],
  }),
}));

export const thumbnailProposalsRelations = relations(
  thumbnailProposals,
  ({ one }) => ({
    product: one(products, {
      fields: [thumbnailProposals.productId],
      references: [products.id],
    }),
  }),
);

export const productOptionsRelations = relations(productOptions, ({ one }) => ({
  product: one(products, {
    fields: [productOptions.productId],
    references: [products.id],
  }),
}));

export const productVariantsRelations = relations(
  productVariants,
  ({ one }) => ({
    product: one(products, {
      fields: [productVariants.productId],
      references: [products.id],
    }),
  }),
);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ProductImage = typeof productImages.$inferSelect;
export type ProductOption = typeof productOptions.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type Collection = typeof collections.$inferSelect;
export type NewCollection = typeof collections.$inferInsert;
export type ProductCollection = typeof productCollections.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type NewReview = typeof reviews.$inferInsert;

export type ProductWithRelations = Product & {
  images: ProductImage[];
  options: ProductOption[];
  variants: ProductVariant[];
};

// ─────────────────────────────────────────────────────────────────────────────
// EMAIL SUBSCRIBERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * email_subscribers — captures emails from the welcome pop-up and any future
 * subscription entry-points. Used for marketing campaigns and discount delivery.
 *
 * Keeps a `status` column so we can honour unsubscribe requests without losing
 * the record (for legal/GDPR compliance logging). `status = 'active'` is the
 * sendable audience; consent ledger columns are audit evidence, not a second
 * eligibility gate.
 */
export const emailSubscribers = pgTable(
  "email_subscribers",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    /** Optional — collected when the user provides their name. */
    name: text("name"),
    /** Where the subscription originated. e.g. "popup" | "footer" | "checkout" */
    source: text("source").notNull().default("popup"),
    /** The discount/promo code issued to this subscriber. */
    discountCode: text("discount_code"),
    /** active | unsubscribed */
    status: text("status").notNull().default("active"),
    /** Versioned disclosure plus privacy-minimized evidence of explicit opt-in. */
    consentVersion: text("consent_version"),
    consentRecordedAt: timestamp("consent_recorded_at", { withTimezone: true }),
    consentIpHash: text("consent_ip_hash"),
    consentUserAgent: text("consent_user_agent"),
    consentLocale: text("consent_locale"),
    consentCountry: text("consent_country"),
    subscribedAt: timestamp("subscribed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resubscribedAt: timestamp("resubscribed_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    /** customer_one_click | admin | provider_opt_out | bounce | complaint | suppressed */
    unsubscribeReason: text("unsubscribe_reason"),
  },
  (t) => [
    uniqueIndex("email_subscribers_email_idx").on(t.email),
    index("email_subscribers_status_idx").on(t.status),
    check(
      "email_subscribers_status_check",
      sql`${t.status} in ('active', 'unsubscribed')`,
    ),
    check(
      "email_subscribers_country_check",
      sql`${t.consentCountry} is null or char_length(${t.consentCountry}) = 2`,
    ),
    check(
      "email_subscribers_unsubscribe_reason_check",
      sql`${t.unsubscribeReason} is null or ${t.unsubscribeReason} in ('customer_one_click', 'admin', 'provider_opt_out', 'bounce', 'complaint', 'suppressed')`,
    ),
  ],
);

export type EmailSubscriber = typeof emailSubscribers.$inferSelect;

// ─────────────────────────────────────────────────────────────────────────────
// MARKETING CAMPAIGNS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * marketing_campaigns — durable control plane for subscriber broadcasts.
 *
 * Resend remains the delivery provider, but this table owns the human-review
 * workflow and idempotency boundary. In particular, persisting the provider's
 * broadcast id before sending lets a retry inspect/reuse the same broadcast
 * instead of creating a duplicate send.
 */
export const marketingCampaigns = pgTable(
  "marketing_campaigns",
  {
    /** UUID generated by the composer and reused across every retry. */
    id: text("id").primaryKey(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    campaignType: text("campaign_type").notNull().default("announcement"),
    subject: text("subject").notNull(),
    previewText: text("preview_text").notNull(),
    eyebrow: text("eyebrow").notNull(),
    heading: text("heading").notNull(),
    body: text("body").notNull(),
    ctaLabel: text("cta_label").notNull(),
    ctaUrl: text("cta_url").notNull(),
    heroImageUrl: text("hero_image_url"),
    heroImageAlt: text("hero_image_alt"),
    promoCode: text("promo_code"),
    /** draft | preparing | queued | scheduled | sent | cancelled | failed */
    status: text("status").notNull().default("draft"),
    /** Hash of every field that affects the rendered email. */
    contentHash: text("content_hash").notNull(),
    /** Must equal content_hash before a production launch is allowed. */
    testedContentHash: text("tested_content_hash"),
    lastTestSentAt: timestamp("last_test_sent_at", { withTimezone: true }),
    reviewedContentHash: text("reviewed_content_hash"),
    reviewedBy: text("reviewed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    preparedAudienceHash: text("prepared_audience_hash"),
    preparedRecipientCount: integer("prepared_recipient_count"),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    launchedBy: text("launched_by").references(() => users.id, {
      onDelete: "set null",
    }),
    launchAttemptId: text("launch_attempt_id"),
    launchStartedAt: timestamp("launch_started_at", { withTimezone: true }),
    launchedAt: timestamp("launched_at", { withTimezone: true }),
    resendBroadcastId: text("resend_broadcast_id"),
    resendSegmentId: text("resend_segment_id"),
    resendTopicId: text("resend_topic_id"),
    recipientCount: integer("recipient_count"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("marketing_campaigns_resend_broadcast_idx").on(
      t.resendBroadcastId,
    ),
    index("marketing_campaigns_status_idx").on(t.status),
    index("marketing_campaigns_created_idx").on(t.createdAt),
    check(
      "marketing_campaigns_status_check",
      sql`${t.status} in ('draft', 'preparing', 'queued', 'scheduled', 'sent', 'cancelled', 'failed')`,
    ),
    check(
      "marketing_campaigns_recipient_count_check",
      sql`(${t.recipientCount} is null or ${t.recipientCount} >= 0) and (${t.preparedRecipientCount} is null or ${t.preparedRecipientCount} >= 0)`,
    ),
  ],
);

export type MarketingCampaign = typeof marketingCampaigns.$inferSelect;

/**
 * marketing_send_events — per-inbox log for Club cadence.
 *
 * Campaign Studio snapshots a list and Resend delivers the broadcast; this
 * table is how we know *who* heard from us and *when*, so the next campaign
 * can honour the 20-hour quiet window and the welcome series can stay
 * exactly-once. Kinds are marketing-stream only (never receipts / magic links).
 */
export const marketingSendEvents = pgTable(
  "marketing_send_events",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    /** campaign | welcome | welcome-followup | abandoned-cart | review-request */
    kind: text("kind").notNull(),
    /**
     * Idempotency facet inside a kind: campaign UUID, welcome step ("1"|"2"|"3"),
     * or `order-{id}` for cart/review flows.
     */
    stepKey: text("step_key").notNull(),
    campaignId: text("campaign_id").references(() => marketingCampaigns.id, {
      onDelete: "set null",
    }),
    providerMessageId: text("provider_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("marketing_send_events_idempotency_idx").on(
      t.email,
      t.kind,
      t.stepKey,
    ),
    index("marketing_send_events_email_sent_idx").on(t.email, t.sentAt),
    index("marketing_send_events_kind_sent_idx").on(t.kind, t.sentAt),
    check(
      "marketing_send_events_kind_check",
      sql`${t.kind} in ('campaign', 'welcome', 'welcome-followup', 'abandoned-cart', 'review-request')`,
    ),
  ],
);

export type MarketingSendEvent = typeof marketingSendEvents.$inferSelect;

/** Successfully processed Resend webhook ids for replay-safe idempotency. */
export const resendWebhookEvents = pgTable(
  "resend_webhook_events",
  {
    id: text("id").primaryKey(),
    eventType: text("event_type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("resend_webhook_events_processed_idx").on(t.processedAt)],
);

// ─────────────────────────────────────────────────────────────────────────────
// VISITOR ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * page_views — first-party, privacy-conscious web analytics.
 *
 * One row per page view, captured by a lightweight client beacon
 * (`/api/track`). The server enriches each event with the visitor's IP and
 * approximate geolocation (derived from Vercel's edge headers in production),
 * a derived device/browser/OS, and a first-party `visitor_id` cookie used to
 * count *unique* visitors without third-party fingerprinting.
 *
 * This is the same model used by self-hosted analytics (Plausible, Fathom,
 * Umami): no external tracker and the data stays in our own database. Known
 * crawlers and abuse are filtered at capture and reporting time; no analytics
 * system should claim that every remaining request is provably human.
 */
export const pageViews = pgTable(
  "page_views",
  {
    id: serial("id").primaryKey(),
    /** Anonymous first-party visitor id (cookie). Powers unique-visitor counts. */
    visitorId: text("visitor_id").notNull(),
    /** Set when the visitor is a logged-in user at view time. */
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Pathname visited, e.g. "/products/hello-kitty-case". */
    path: text("path").notNull(),
    /** Document referrer, when present. */
    referrer: text("referrer"),
    /**
     * Allowlisted landing-page attribution (utm fields and click-id
     * presence). Browsers only send an origin for Google, Instagram, and
     * the other off-site referrers, so the campaign lives here.
     */
    landingQuery: text("landing_query"),
    /** Best-effort client IP (first hop of x-forwarded-for). */
    ip: text("ip"),
    country: text("country"),
    region: text("region"),
    city: text("city"),
    latitude: numeric("latitude", { precision: 9, scale: 6 }),
    longitude: numeric("longitude", { precision: 9, scale: 6 }),
    timezone: text("timezone"),
    /** Raw User-Agent string for auditing. */
    userAgent: text("user_agent"),
    /**
     * Browser-written client hints and fetch metadata. A script can copy
     * User-Agent; these are what Chrome attaches itself. Absent on old rows.
     */
    secChUa: text("sec_ch_ua"),
    secChUaMobile: text("sec_ch_ua_mobile"),
    secChUaPlatform: text("sec_ch_ua_platform"),
    /** High-entropy hints. Chrome sends these only after Accept-CH. */
    secChUaFullVersionList: text("sec_ch_ua_full_version_list"),
    secChUaPlatformVersion: text("sec_ch_ua_platform_version"),
    secChUaArch: text("sec_ch_ua_arch"),
    secChUaModel: text("sec_ch_ua_model"),
    secChUaBitness: text("sec_ch_ua_bitness"),
    secFetchSite: text("sec_fetch_site"),
    secFetchMode: text("sec_fetch_mode"),
    secFetchDest: text("sec_fetch_dest"),
    secFetchUser: text("sec_fetch_user"),
    acceptLanguage: text("accept_language"),
    /** TLS fingerprint from Vercel. Identifies the program, not the person. */
    ja4Digest: text("ja4_digest"),
    /** Client ASN from Vercel `x-vercel-ip-as-number`. Absent on old rows. */
    asn: text("asn"),
    /** Derived from UA: mobile | tablet | desktop | bot. */
    device: text("device"),
    browser: text("browser"),
    os: text("os"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("page_views_created_idx").on(t.createdAt),
    index("page_views_visitor_idx").on(t.visitorId),
    index("page_views_path_idx").on(t.path),
    index("page_views_country_idx").on(t.country),
  ],
);

export type PageView = typeof pageViews.$inferSelect;
export type NewPageView = typeof pageViews.$inferInsert;

// ─────────────────────────────────────────────────────────────────────────────
// BLOG (AI content engine)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * blog_posts — the database-backed half of the blog.
 *
 * The blog has two content sources that render side-by-side: hand-authored MDX
 * files in `src/content/blog` (the editorial flagship posts) and these rows,
 * which the AI content engine generates on a schedule to grow organic search
 * coverage. Every generated article is grounded in the real catalog and links
 * back to live collections/products, so the blog compounds both SEO reach and
 * on-site conversion.
 *
 * Posts move through a moderation lifecycle (draft → published, plus archived)
 * exactly like `social_creatives` — the brand-safe, human-in-the-loop pattern.
 * When BLOG_AUTOPUBLISH is enabled the generator publishes directly; otherwise
 * a human approves each draft in the admin console.
 */
export const blogPosts = pgTable(
  "blog_posts",
  {
    id: serial("id").primaryKey(),
    /** URL slug — unique across the whole blog (also guards against dupes). */
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    /** Meta description (<=160 chars) for <head> + OG. */
    description: text("description").notNull(),
    /** Card + RSS summary. */
    excerpt: text("excerpt").notNull(),
    /** Article body as constrained Markdown (see src/components/Markdown.tsx). */
    body: text("body").notNull(),
    /** Cover image URL (R2/remote or a /public path). Nullable → gradient hero. */
    cover: text("cover"),
    /**
     * In-body figures — real catalog photography keyed to the article's
     * sections (see src/lib/blog/media.ts and the PostFigure type). Stored
     * structurally rather than as Markdown image syntax so the renderer never
     * has to trust a URL that came out of a model.
     */
    images: jsonb("images").$type<
      {
        url: string;
        alt: string;
        caption?: string;
        href?: string;
        section: number;
      }[]
    >(),
    tags: text("tags").array().notNull().default([]),
    author: text("author").notNull().default("The Y2KASE Team"),
    /** draft | published | archived */
    status: text("status").notNull().default("draft"),
    /** Optional FAQ block → FAQPage rich result on the post. */
    faq: jsonb("faq").$type<{ question: string; answer: string }[]>(),
    /** The target keyword / search intent this post was written for. */
    keyword: text("keyword"),
    /** ai | manual — provenance for auditing AI-authored content. */
    source: text("source").notNull().default("ai"),
    /** Model used to author the copy. */
    model: text("model"),
    /** Manual reading-time override (minutes); computed from body when null. */
    readingMinutes: integer("reading_minutes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set the first time the post is published — drives ordering + JSON-LD. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("blog_posts_slug_idx").on(t.slug),
    index("blog_posts_status_idx").on(t.status),
    index("blog_posts_published_idx").on(t.publishedAt),
  ],
);

/**
 * blog_topics — the content backlog / generation queue.
 *
 * The generation cron claims one queued topic per run (atomically, so
 * overlapping invocations never double-generate), writes an article, and marks
 * the topic done. When the queue runs low the planner tops it up automatically
 * from the live catalog (collections + product themes), so the blog keeps
 * publishing without manual input — while the admin can still hand-queue
 * high-value keywords. Mirrors the `social_jobs` queue + worker pattern.
 */
export const blogTopics = pgTable(
  "blog_topics",
  {
    id: serial("id").primaryKey(),
    /** The headline / target keyword to write about. */
    title: text("title").notNull(),
    /** Optional angle / extra guidance for the writer. */
    angle: text("angle"),
    /** Optional collection slug to feature + link (grounds the article). */
    collectionSlug: text("collection_slug"),
    /** queued | processing | done | failed | skipped */
    status: text("status").notNull().default("queued"),
    /** Higher runs first. */
    priority: integer("priority").notNull().default(0),
    /** auto (planner) | manual (admin) */
    source: text("source").notNull().default("auto"),
    /** The post produced when status=done. */
    resultPostId: integer("result_post_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("blog_topics_title_idx").on(t.title),
    index("blog_topics_status_idx").on(t.status),
    index("blog_topics_priority_idx").on(t.priority),
  ],
);

export type BlogPost = typeof blogPosts.$inferSelect;
export type NewBlogPost = typeof blogPosts.$inferInsert;
export type BlogTopic = typeof blogTopics.$inferSelect;
export type NewBlogTopic = typeof blogTopics.$inferInsert;

export type User = typeof users.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;

export type OrderWithItems = Order & { items: OrderItem[] };

// ─── auth table relations ───────────────────────────────────────────────────
export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  orders: many(orders),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

// ─── order relations ─────────────────────────────────────────────────────────
export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  items: many(orderItems),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));
