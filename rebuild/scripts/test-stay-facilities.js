"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { tempDir } = require("./test-temp");

const file = path.join(tempDir("stay-fac-"), "f.json");
fs.writeFileSync(file, JSON.stringify({ places: { a: ["bike_rental", "secure_storage", "bike_friendly"], b: ["unknown_key"] } }));
process.env.STAY_FACILITIES = file;
const { facilitiesLine, amenityFeature, ORDER, WORDS } = require("./stay-facilities");

test("card line follows the rider's order, in the page language", () => {
  const plain = (id, lang) => facilitiesLine(id, lang).replace(/\u00a0/g, " ");
  assert.strictEqual(plain("a", "en"), "Bike storage · Bike rental · Bike-friendly");
  assert.strictEqual(plain("a", "sl"), "Kolesarnica · Izposoja koles · Kolesarjem prijazno");
  assert.ok(!/Bike rental/.test(facilitiesLine("a", "en")), "words inside one facility do not break apart");
});

test("a stay with nothing known (or unknown keys) shows nothing and gets no amenityFeature", () => {
  assert.strictEqual(facilitiesLine("missing", "en"), "");
  assert.strictEqual(facilitiesLine("b", "en"), "");
  assert.deepStrictEqual(amenityFeature("missing", "en"), {});
});

test("amenityFeature uses the same words as the card", () => {
  const { amenityFeature: list } = amenityFeature("a", "en");
  assert.deepStrictEqual(list.map((f) => f.name), ["Bike storage", "Bike rental", "Bike-friendly"]);
  assert.ok(list.every((f) => f["@type"] === "LocationFeatureSpecification" && f.value === true));
});

test("every facility has a word in every language", () => {
  for (const lang of Object.keys(WORDS)) for (const key of ORDER) assert.ok(WORDS[lang][key], `${lang}.${key}`);
});

test("the published data uses only known facility keys", () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "content/stay-facilities.json"), "utf8"));
  for (const [id, keys] of Object.entries(data.places)) {
    assert.match(id, /^[0-9a-f-]{36}$/);
    for (const key of keys) assert.ok(ORDER.includes(key), `${id}: ${key}`);
  }
});
