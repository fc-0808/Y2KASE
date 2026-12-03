/**
 * Fill the character-import drafts with titles and descriptions taken from
 * the product photos. Device coverage and the character name come from the
 * listing-title contract, not from a free-typed string.
 *
 *   npx tsx scripts/enrich-character-imports.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { and, eq, inArray } from "drizzle-orm";
import { db } from "../src/lib/db";
import {
  collections,
  productCollections,
  productImages,
  productOptions,
  products,
} from "../src/lib/db/schema";
import { matchCollectionSlugs } from "../src/lib/catalog/collections-config";
import {
  composeListingTitle,
  headFromDescriptor,
  listingIp,
} from "../src/lib/catalog/listing-title";
import { MAGSAFE_LINE, MAGSAFE_TAG } from "../src/lib/catalog/magsafe";
import { productTypeOffersMagSafe } from "../src/lib/catalog/devices";
import { MODEL_OPTION_NAME, STYLE_OPTION_NAME, stylesForAddons } from "../src/lib/pricing";

type Copy = {
  descriptor: string;
  description: string;
  materials: string;
  colors: string[];
  motifs: string[];
  extraTags?: string[];
  hasGrip?: boolean;
  hasCharm?: boolean;
  magsafe?: boolean;
  brand?: string;
  character?: string | null;
  multiple?: boolean;
};

const COPY: Record<number, Copy> = {
  547: {
    descriptor: "Music Trio",
    description:
      "A clear case with a burgundy bumper, printed with three Hello Kitties: one with a speech bubble, one in headphones, and one in a chef hat, above the line HELLO: MUSIC. A red beaded charm strap with a bow and a Kitty outline hangs from the side.",
    materials: "clear polycarbonate shell with a burgundy bumper and beaded charm strap",
    colors: ["red", "clear"],
    motifs: ["bows"],
    hasCharm: true,
  },
  548: {
    descriptor: "Breakfast Heart Grip",
    description:
      "A light blue case printed with Rilakkuma, Korilakkuma and Kiiroitori at breakfast, under a squishy heart-shaped grip with Rilakkuma's face. A pearl and blue-star charm strap hangs from the side.",
    materials: "clear polycarbonate shell with a heart grip and beaded charm strap",
    colors: ["blue"],
    motifs: ["bear", "food", "stars"],
    hasGrip: true,
    hasCharm: true,
  },
  549: {
    descriptor: "Coffee Morning",
    description:
      "A clear blue case printed with Mickey, Minnie, Donald, and Chip and Dale in pajamas, holding coffee cups among snowflakes. A pearl and blue-star charm strap hangs from the side.",
    materials: "clear polycarbonate shell with a blue bumper and beaded charm strap",
    colors: ["blue", "clear"],
    motifs: ["stars", "food"],
    hasCharm: true,
  },
  550: {
    descriptor: "Crown Bow Embroidery",
    description:
      "A pink leatherette case with an embroidered Marie wearing a gold crown and a large pink bow, surrounded by hearts and stars. A pink gingham flower charm hangs from the bottom.",
    materials: "embroidered leatherette shell with a gingham flower charm",
    colors: ["pink"],
    motifs: ["bows", "hearts", "stars", "cat"],
    hasCharm: true,
  },
  551: {
    descriptor: "Fork Dessert",
    description:
      "A clear case with a burgundy bumper. Xiaoman stands in a dessert apron beside an oversized fork, above a close-up of her face in flower glasses. A red beaded charm strap hangs from the side.",
    materials: "clear polycarbonate shell with a burgundy bumper and beaded charm strap",
    colors: ["red", "clear"],
    motifs: ["dolls", "florals", "stars", "food"],
    hasCharm: true,
  },
  552: {
    descriptor: "Strawberry Stripe",
    description:
      "A glittery pink case covered with My Melody in a strawberry hood, on striped and polka-dot panels with stars and paw prints. A pink beaded charm strap with a strawberry hangs from the side.",
    materials: "glitter polycarbonate shell with a beaded charm strap",
    colors: ["pink"],
    motifs: ["fruit", "stars", "bows"],
    hasCharm: true,
  },
  553: {
    descriptor: "Envelope Girl Ring",
    description:
      "The cover photo is a silver MagSafe case of Xiaoman hugging a white bunny, printed with envelopes, strawberries and the line Everything will be ok. The same supplier folder also includes two other prints: Crayon Shin-chan in pajamas, and Snoopy ice skating.",
    materials: "glitter polycarbonate shell with a MagSafe ring",
    colors: ["silver", "clear"],
    motifs: ["dolls", "hearts", "stars", "fruit"],
    magsafe: true,
    multiple: true,
    extraTags: ["Shin-chan", "Snoopy"],
  },
  554: {
    descriptor: "Pink Pigtail Ring",
    description:
      "A pink MagSafe case with Xiaoman in pigtails and a polka-dot dress, framed by bows, cherries and the line May good luck always be with you. The gallery includes other colorways of the same girl, including a black lace print.",
    materials: "leatherette MagSafe shell in a clear bumper",
    colors: ["pink"],
    motifs: ["dolls", "bows", "hearts", "fruit"],
    magsafe: true,
    multiple: true,
  },
  555: {
    descriptor: "Snowflake Ring",
    description:
      "A clear MagSafe case with a lavender card printed with Olaf, snowflakes and pine trees, and a large Olaf in the ring. A pearl and blue-star charm strap hangs from the side.",
    materials: "clear polycarbonate shell with a MagSafe ring and beaded charm strap",
    colors: ["blue", "white", "clear"],
    motifs: ["stars"],
    hasCharm: true,
    magsafe: true,
  },
  556: {
    descriptor: "Sleeping Snow",
    description:
      "A pale blue glitter case of Cinnamoroll asleep on a pillow, with a clear window of more Cinnamorolls, houses and stars. A pearl and blue-star charm strap hangs from the side.",
    materials: "glitter polycarbonate shell with a beaded charm strap",
    colors: ["blue"],
    motifs: ["stars", "clouds"],
    hasCharm: true,
  },
  557: {
    descriptor: "Silicone Bow",
    description:
      "A white silicone case shaped like Hello Kitty, with raised ears, a pink bow, little arms and feet, and a raised Hello Kitty logo. A pink beaded charm strap with a strawberry hangs from the side.",
    materials: "silicone shell with a beaded charm strap",
    colors: ["white", "pink"],
    motifs: ["bows", "cat"],
    hasCharm: true,
  },
  558: {
    descriptor: "Melody Flip",
    description:
      "A black flip case with brushed silver panels: the top reads Kitty & Melody, the middle is a line drawing of Hello Kitty, and the bottom is My Melody. A black, white and pearl charm strap hangs from the side.",
    materials: "black flip shell with brushed metal panels and a beaded charm strap",
    colors: ["black", "silver"],
    motifs: ["bows"],
    hasCharm: true,
    extraTags: ["My Melody"],
  },
  559: {
    descriptor: "Line Repeat",
    description:
      "A clear case filled with black line-art Miffy faces on white, plus a small Miffy tab and a LOVELY MIFFY label. An iridescent beaded charm strap hangs from the side.",
    materials: "clear polycarbonate shell with a beaded charm strap",
    colors: ["white", "clear"],
    motifs: ["bunny", "patterns"],
    hasCharm: true,
  },
  560: {
    descriptor: "Apple Orchard",
    description:
      "A clear case with a burgundy bumper, printed with Hello Kitty in an apple orchard: trees, baskets of apples, flowers and a picnic. A red beaded charm strap with a bow and a Kitty outline hangs from the side.",
    materials: "clear polycarbonate shell with a burgundy bumper and beaded charm strap",
    colors: ["red", "green"],
    motifs: ["fruit", "bows", "bear"],
    hasCharm: true,
  },
  561: {
    descriptor: "Polka Dot Glasses",
    description:
      "A white MagSafe case with black polka dots and Xiaoman's face in red glasses inside the ring. Cherries and stars sit by the camera. A black and pearl charm strap hangs from the side.",
    materials: "leatherette MagSafe shell with a beaded charm strap",
    colors: ["white", "black"],
    motifs: ["patterns", "fruit", "dolls", "stars"],
    hasCharm: true,
    magsafe: true,
  },
  562: {
    descriptor: "Winter Hat",
    description:
      "A light blue case with a close-up of Snoopy in a glittery winter hat and earmuffs, surrounded by snowflakes. A pearl and blue-star charm strap hangs from the side.",
    materials: "polycarbonate shell with a beaded charm strap",
    colors: ["blue"],
    motifs: ["stars"],
    hasCharm: true,
  },
  563: {
    descriptor: "Pastel Bunnies",
    description:
      "A white iPhone Duo case covered with small Miffy bunnies in pastel clothes, around a pink ring window. A pink beaded charm strap with a bow and a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink", "white"],
    motifs: ["bunny"],
  },
  564: {
    descriptor: "Carousel",
    description:
      "A pink iPhone Duo case with Hello Kitty on a rocking horse and riding a carousel, among stars and bows. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["stars", "bows"],
  },
  565: {
    descriptor: "Bath Time",
    description:
      "A cream iPhone Duo case of Cinnamoroll in the bath, drawn in soft blue line art with rubber ducks and the words wash up. A pearl and blue-star charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["white", "blue"],
    motifs: ["stars"],
  },
  566: {
    descriptor: "Green Polka Face",
    description:
      "A white iPhone Duo case with green polka dots and a large Shin-chan in an orange shirt and blue striped hat. A red beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["green", "white"],
    motifs: ["patterns"],
  },
  567: {
    descriptor: "Friends Picnic",
    description:
      "A pale pink iPhone Duo case with Winnie the Pooh, Piglet, Dumbo, Bambi and other Disney friends around the word HAPPY. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["animals", "stars"],
  },
  568: {
    descriptor: "Apple Polka Dots",
    description:
      "A white iPhone Duo case with red polka dots, red bows, and Hello Kitty holding apples. A red beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["white", "red"],
    motifs: ["fruit", "bows"],
  },
  569: {
    descriptor: "Star Hat",
    description:
      "A pink iPhone Duo case with Hello Kitty in a tall pink star hat, standing on a cushion among stars and bows. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["stars", "bows"],
  },
  570: {
    descriptor: "Happy Day",
    description:
      "A pink iPhone Duo case scattered with Hello Kitty faces, bows, hearts and the words Happy Day and Luck. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["bows", "hearts", "bear"],
  },
  571: {
    descriptor: "Gingham Bow",
    description:
      "A pink iPhone Duo case with a close-up of Hello Kitty and a large gingham bow, on a blue polka-dot ground. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink", "blue"],
    motifs: ["bows", "patterns"],
  },
  572: {
    descriptor: "Glasses",
    description:
      "A lilac gingham iPhone Duo case with Hello Kitty in pink glasses and a blue polka-dot bow, among small flowers. A purple glitter bead strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["purple", "pink"],
    motifs: ["bows", "florals"],
  },
  573: {
    descriptor: "Leopard Print",
    description:
      "A pink iPhone Duo case covered in purple leopard spots and Hello Kitty faces with pink bows. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink", "purple"],
    motifs: ["patterns", "bows", "cat"],
  },
  574: {
    descriptor: "Tiny Dress Repeat",
    description:
      "A white iPhone Duo case filled with tiny Hello Kitties in blue dresses, with bows, stars and paw prints. A pink beaded charm strap is photographed on the side.",
    materials: "clear polycarbonate shell",
    colors: ["pink", "white"],
    motifs: ["bows", "stars"],
  },
  575: {
    descriptor: "Heart Tea Party",
    description:
      "A pale pink iPhone Duo case with My Melody and My Sweet Piano inside a heart, at a tea party with cakes and strawberries. A pink beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["hearts", "bows", "food"],
  },
  576: {
    descriptor: "Moon and Stars",
    description:
      "A white iPhone Duo case with Snoopy and Woodstock around a large blue moon and outlined stars. A pearl and blue-star charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["blue", "white"],
    motifs: ["stars"],
  },
  577: {
    descriptor: "Friends Scatter",
    description:
      "A white and pink iPhone Duo case scattered with My Melody, a squirrel, a mouse and a pink sheep, with bows and hearts. A pink beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["bows", "hearts", "animals"],
  },
  578: {
    descriptor: "Maid Dress",
    description:
      "A pink iPhone Duo case with My Melody in a maid dress and bonnet, beside My Sweet Piano, cakes and a teacup. A pink beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["bows", "food"],
  },
  579: {
    descriptor: "Striped Bow",
    description:
      "A pink iPhone Duo case with a close-up of My Melody and a large red-and-white striped bow. A pink beaded charm strap with a strawberry is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink", "red"],
    motifs: ["bows"],
  },
  580: {
    descriptor: "Outfit Scatter",
    description:
      "A pink iPhone Duo case with Miffy in several outfits, including a hood, headphones and a blue dress, among bows and stars. A pink beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["bunny", "bows", "stars"],
  },
  581: {
    descriptor: "Pink Beret",
    description:
      "A pink iPhone Duo case covered with Snoopy in berets and pajamas, with Woodstock, clouds and hearts. A pink beaded charm strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["pink"],
    motifs: ["hearts", "clouds"],
  },
  582: {
    descriptor: "Coconut Drink",
    description:
      "A light blue iPhone Duo case with a large Stitch drinking from a coconut, a pink flower on one ear. A blue glitter bead strap is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["blue"],
    motifs: ["fruit", "florals"],
  },
  583: {
    descriptor: "Face Window",
    description:
      "A white iPhone Duo case shaped as Miffy's face, with dot eyes and an X mouth, and a clear window of tiny bunnies, stars, a bear and an apple.",
    materials: "printed polycarbonate shell with a clear window",
    colors: ["white"],
    motifs: ["bunny", "stars", "fruit", "bear"],
  },
  584: {
    descriptor: "Friends Living Room",
    description:
      "A pink gingham iPhone Duo case showing Hello Kitty, My Melody, Kuromi, Pompompurin, Pochacco and Hangyodon together in a living room. A pink beaded charm strap is photographed on the side.",
    materials: "leatherette shell",
    colors: ["pink"],
    motifs: ["stars"],
    extraTags: ["My Melody", "Kuromi", "Pompompurin", "Pochacco"],
  },
  585: {
    descriptor: "Friends in Dresses",
    description:
      "A silver-framed iPhone Duo case, shown open, with Hello Kitty and Miffy in dresses on a white panel and again with friends on a blue panel. A pink beaded charm strap is photographed on the side.",
    materials: "leatherette shell on a silver frame",
    colors: ["white", "blue", "pink"],
    motifs: ["bows"],
    extraTags: ["Miffy"],
  },
  586: {
    descriptor: "Bear Friends",
    description:
      "A clear iPhone Duo case with a burgundy bumper, printed with Miffy in hats and dresses among teddy bears and stars. A pink beaded charm strap is photographed on the side.",
    materials: "clear polycarbonate shell with a burgundy bumper",
    colors: ["pink", "red"],
    motifs: ["bunny", "bear", "stars"],
  },
  587: {
    descriptor: "Black and White Bows",
    description:
      "A clear iPhone Duo case with a black bumper, printed in black and white with Hello Kitty, bows, stars and a small bear. A black and pearl charm strap is photographed beside it.",
    materials: "clear polycarbonate shell with a black bumper",
    colors: ["black", "white"],
    motifs: ["bows", "stars", "bear"],
  },
  588: {
    descriptor: "Baker Desserts",
    description:
      "A butter-yellow iPhone Duo case of Miffy baking, with bread, a cherry tart and the line Miffy likes making desserts. A cream bead strap with a puppy charm is photographed on the side.",
    materials: "printed polycarbonate shell",
    colors: ["yellow"],
    motifs: ["food", "bunny", "stars"],
  },
  589: {
    descriptor: "Chick Window",
    description:
      "A butter-yellow iPhone Duo case covered with Kiiroitori chicks, with a large chick window and the name Kiiroitori. A cream bead strap with a puppy charm is photographed on the side.",
    materials: "printed polycarbonate shell with a clear window",
    colors: ["yellow"],
    motifs: ["animals", "stars"],
    brand: "Rilakkuma",
    character: "Kiiroitori",
    extraTags: ["Kiiroitori"],
  },
  590: {
    descriptor: "Blue Gingham Winter",
    description:
      "A clear iPhone Duo case with a blue gingham ground, Snoopy and Woodstock in winter hats and scarves, and a snowman. A pearl and blue-star charm strap is photographed on the side.",
    materials: "clear polycarbonate shell",
    colors: ["blue"],
    motifs: ["stars", "patterns"],
  },
  591: {
    descriptor: "Carousel Horse",
    description:
      "A clear pink iPhone Duo case with Hello Kitty riding a white carousel horse under a striped canopy, among hearts and stars. A pink beaded charm strap is photographed on the side.",
    materials: "clear polycarbonate shell",
    colors: ["pink"],
    motifs: ["stars", "hearts", "bows"],
  },
  592: {
    descriptor: "Snowflake Shaker",
    description:
      "A clear iPhone Duo case with blue snowflakes and a heart-shaped Miffy shaker filled with tiny charms. A pearl and blue-star charm strap is photographed on the side.",
    materials: "clear polycarbonate shell with a shaker charm",
    colors: ["blue", "white"],
    motifs: ["stars", "bunny"],
  },
  593: {
    descriptor: "Apple Dream",
    description:
      "A clear iPhone Duo case with Miffy sitting on slices of a pale blue apple, among stars. A pearl and blue-star charm strap is photographed on the side.",
    materials: "clear polycarbonate shell",
    colors: ["blue", "white"],
    motifs: ["fruit", "stars", "bunny"],
  },
  594: {
    descriptor: "Seal Window",
    description:
      "A cream iPhone Duo case with a round seal face and a window of tiny pastel seals and ghosts. A cream bead strap with a puppy charm is photographed on the side.",
    materials: "printed polycarbonate shell with a clear window",
    colors: ["beige", "white"],
    motifs: ["animals"],
  },
  595: {
    descriptor: "Star Collage",
    description:
      "A clear iPhone Duo case collaging Miffy and Cinnamoroll on clouds, in a film strip and under holographic stars. A pearl and blue-star charm strap is photographed on the side.",
    materials: "clear polycarbonate shell",
    colors: ["blue", "pink"],
    motifs: ["stars", "clouds", "bunny"],
    extraTags: ["Cinnamoroll"],
  },
};

function fitLine(productType: string): string {
  if (productType === "iphone_duo_case") return "Made for iPhone Duo.";
  if (productType === "iphone_case") {
    return "Fits iPhone 15, 16, 17 and 18, including Pro and Pro Max.";
  }
  return "";
}

async function main() {
  const ids = Object.keys(COPY).map(Number);
  const rows = await db.query.products.findMany({
    where: inArray(products.id, ids),
    columns: {
      id: true,
      productType: true,
      brandName: true,
      characterName: true,
      tags: true,
      sourceFolder: true,
    },
    with: {
      options: { columns: { name: true, values: true } },
      images: { columns: { id: true, position: true } },
    },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const allCollections = await db.query.collections.findMany({
    columns: { id: true, slug: true },
  });
  const collectionId = new Map(allCollections.map((row) => [row.slug, row.id]));

  for (const id of ids) {
    const copy = COPY[id];
    const row = byId.get(id);
    if (!copy || !row) throw new Error(`Missing product ${id}`);

    const brand = copy.brand ?? row.brandName;
    const character = copy.character === undefined ? row.characterName : copy.character;
    const magsafe = Boolean(copy.magsafe) && productTypeOffersMagSafe(row.productType);
    const models =
      row.options.find((option) => option.name === MODEL_OPTION_NAME)?.values ?? [];
    const tags = Array.from(
      new Set([...(row.tags ?? []), ...(copy.extraTags ?? []), ...(magsafe ? [MAGSAFE_TAG] : [])]),
    );
    const facts = {
      ip: listingIp(brand, character),
      ipConfirmed: true,
      ipEvidence: [row.sourceFolder ?? "", ...tags],
      productTypeId: row.productType,
      models,
      magsafe,
    };
    const title = composeListingTitle(headFromDescriptor(copy.descriptor, facts), facts).title;
    const description = [copy.description, fitLine(row.productType), magsafe ? MAGSAFE_LINE : ""]
      .filter(Boolean)
      .join("\n\n");

    await db
      .update(products)
      .set({
        title,
        description,
        materials: copy.materials,
        colors: copy.colors,
        motifs: copy.motifs,
        colorsLocked: true,
        motifsLocked: true,
        tags,
        brandName: brand,
        characterName: character,
        containsMultipleProducts: Boolean(copy.multiple),
        updatedAt: new Date(),
      })
      .where(eq(products.id, id));

    if (row.productType === "iphone_case") {
      const styles = stylesForAddons({
        hasGrip: Boolean(copy.hasGrip),
        hasCharm: Boolean(copy.hasCharm),
      });
      await db
        .update(productOptions)
        .set({ values: styles })
        .where(and(eq(productOptions.productId, id), eq(productOptions.name, STYLE_OPTION_NAME)));
    }

    const hero = [...row.images].sort((a, b) => a.position - b.position)[0];
    if (hero) {
      await db
        .update(productImages)
        .set({ altText: title.slice(0, 120) })
        .where(eq(productImages.id, hero.id));
    }

    const slugs = matchCollectionSlugs({
      tags,
      title,
      sourceFolder: row.sourceFolder,
    });
    const links = slugs
      .map((slug) => collectionId.get(slug))
      .filter((value): value is number => typeof value === "number")
      .map((collectionId) => ({ productId: id, collectionId }));
    if (links.length > 0) {
      await db.insert(productCollections).values(links).onConflictDoNothing();
    }

    console.log(`#${id} ${title}`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
