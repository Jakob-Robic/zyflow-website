"use strict";
/**
 * Bike facilities a stay's own website names (storage, e-bike charging, wash, tools, drying
 * room, rental, a bike-friendly label), shown on town and route stay cards as one quiet line
 * under the distance and given to search engines and AI agents as schema.org amenityFeature.
 *
 * Data: content/stay-facilities.json, poi id → facility keys. Only answers judged "yes" from the
 * place's own website are in it; a stay that is not listed simply shows nothing extra.
 * Source: public.poi_website_facilities (app repo, scripts/content-engine/website_facilities.py).
 * Refresh: run this in production and write the result into "places":
 *   select json_object_agg(poi_id, f order by poi_id) from (select poi_id,
 *     json_agg(facility order by facility) f from public.poi_website_facilities
 *     where verdict = 'yes' group by poi_id) s;
 */
const fs = require("fs");
const path = require("path");

const FILE = process.env.STAY_FACILITIES || path.join(__dirname, "..", "..", "content/stay-facilities.json");

/** Card order: what a rider looks for first. */
const ORDER = ["secure_storage", "ebike_charging", "bike_wash", "bike_repair", "drying_room", "bike_rental", "bike_friendly"];

const WORDS = {
  en: {
    secure_storage: "Bike storage",
    ebike_charging: "E-bike charging",
    bike_wash: "Bike wash",
    bike_repair: "Tools",
    drying_room: "Drying room",
    bike_rental: "Bike rental",
    bike_friendly: "Bike-friendly",
  },
  sl: {
    secure_storage: "Kolesarnica",
    ebike_charging: "Polnjenje e-koles",
    bike_wash: "Pranje koles",
    bike_repair: "Orodje",
    drying_room: "Sušilnica",
    bike_rental: "Izposoja koles",
    bike_friendly: "Kolesarjem prijazno",
  },
  de: {
    secure_storage: "Fahrradraum",
    ebike_charging: "E-Bike-Laden",
    bike_wash: "Radwäsche",
    bike_repair: "Werkzeug",
    drying_room: "Trockenraum",
    bike_rental: "Radverleih",
    bike_friendly: "Radfreundlich",
  },
};

let cache = null;
function places() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(FILE, "utf8")).places || {};
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    cache = {};
  }
  return cache;
}

/** Facility keys for one stay, in card order. */
function facilitiesFor(id) {
  const keys = (id && places()[id]) || [];
  return ORDER.filter((key) => keys.includes(key));
}

/**
 * "Bike storage · Bike wash", or "" when the website names none. Each name keeps its words
 * together (no-break spaces), so a long line wraps between facilities, never inside one.
 */
function facilitiesLine(id, lang = "en") {
  const words = WORDS[lang] || WORDS.en;
  return facilitiesFor(id).map((key) => words[key].replace(/ /g, "\u00a0")).join(" · ");
}

/** schema.org amenityFeature for a lodging node; {} when there is nothing to say. */
function amenityFeature(id, lang = "en") {
  const words = WORDS[lang] || WORDS.en;
  const keys = facilitiesFor(id);
  return keys.length
    ? { amenityFeature: keys.map((key) => ({ "@type": "LocationFeatureSpecification", name: words[key], value: true })) }
    : {};
}

module.exports = { facilitiesFor, facilitiesLine, amenityFeature, ORDER, WORDS };
