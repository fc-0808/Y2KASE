import assert from "node:assert/strict";
import test from "node:test";
import { classifyBrandContext } from "../src/lib/catalog/brands";
import {
  characterDestination,
  characterTags,
  isNamedCharacter,
  listingForCharacter,
} from "../src/lib/catalog/character-import";

test("plain prints are not imported", () => {
  assert.equal(isNamedCharacter("Originals", "Originals"), false);
  assert.equal(isNamedCharacter("Sanrio", "Hello Kitty"), true);
});

test("the device stays the parent and the type matches the device", () => {
  assert.deepEqual(
    characterDestination("Apple Duo Cases", "Sanrio", "Hello Kitty", "bow"),
    ["Apple Duo Cases", "Sanrio", "Hello Kitty", "bow"],
  );
  assert.deepEqual(
    characterDestination("iphone Cases", "Miffy", "Miffy", "face"),
    ["iphone Cases", "Miffy", "face"],
  );
  const duo = listingForCharacter({
    sourceFolder: "x",
    device: "Apple Duo Cases",
    franchise: "Sanrio",
    character: "Hello Kitty",
  });
  assert.equal(duo.productType, "iphone_duo_case");
  assert.equal(duo.title, "Hello Kitty iPhone Duo Case");
  const phone = listingForCharacter({
    sourceFolder: "x",
    device: "iphone Cases",
    franchise: "Disney",
    character: "Olaf",
  });
  assert.equal(phone.productType, "iphone_case");
});

test("the pinned tags classify the character, including the new ones", () => {
  assert.equal(
    classifyBrandContext(characterTags("Sanrio", "Hello Kitty")).character,
    "Hello Kitty",
  );
  assert.equal(
    classifyBrandContext(characterTags("Peanuts", "Peanuts")).character,
    "Snoopy",
  );
  assert.equal(
    classifyBrandContext(["Disney / Marie / crown cat"]).character,
    "Marie",
  );
  assert.equal(classifyBrandContext(["Disney / Olaf / snow"]).character, "Olaf");
  assert.equal(
    classifyBrandContext(characterTags("Xiaoman", "Xiaoman")).character,
    "Xiaoman",
  );
  assert.equal(
    classifyBrandContext(["San-X / Sumikko Gurashi / seal"]).brand,
    "Sumikko Gurashi",
  );
});
