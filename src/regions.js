/**
 * The region registry: every place you can mark, keyed by ISO code.
 *
 * Countries are ISO 3166-1 alpha-2 ("JP"), subdivisions are ISO 3166-2
 * ("IN-KL", "US-CA"). Those codes are the contract with the .travel file —
 * they are stable, so an export from today still opens years from now.
 */
import registry from "./data/regions.json";
import aliases from "./data/aliases.json";

export const REGIONS = registry;

export const ALL_IDS = Object.keys(registry);
export const COUNTRIES = ALL_IDS.filter((id) => registry[id].level === "country")
  .sort((a, b) => registry[a].name.localeCompare(registry[b].name));
export const SUBDIVISIONS = ALL_IDS.filter((id) => registry[id].level === "subdivision")
  .sort((a, b) => registry[a].name.localeCompare(registry[b].name));

/** Countries that have subdivision-level detail, in registry order. */
export const SUBDIVIDED_COUNTRIES = [...new Set(SUBDIVISIONS.map((id) => registry[id].parent))];

export const CONTINENTS = [...new Set(COUNTRIES.map((id) => registry[id].continent))]
  .filter(Boolean).sort();

export const getRegion = (id) => registry[id] ?? null;
export const isRegion = (id) => Boolean(registry[id]);
export const regionName = (id) => registry[id]?.name ?? id;

/** The country a place belongs to — itself, if it already is one. */
export const countryOf = (id) => {
  const r = registry[id];
  if (!r) return null;
  return r.level === "country" ? id : r.parent;
};

export const subdivisionsOf = (countryId) =>
  SUBDIVISIONS.filter((id) => registry[id].parent === countryId);

/**
 * Flag emoji, computed from the alpha-2 code rather than shipped as images:
 * 'J','P' -> U+1F1EF U+1F1F5. Subdivisions borrow their country's flag.
 */
export function flagOf(id) {
  const cc = countryOf(id);
  if (!cc || cc.length !== 2) return "";
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

// ---------------------------------------------------------------------------
// Name resolution — used by search and, more importantly, by AI import, where
// what comes back is prose place names rather than ISO codes.
// ---------------------------------------------------------------------------

const normalize = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** normalized name -> id. Subdivisions are indexed last so a country wins ties. */
const nameIndex = new Map();
const addName = (name, id) => {
  const key = normalize(name);
  if (key && !nameIndex.has(key)) nameIndex.set(key, id);
};

for (const id of COUNTRIES) addName(registry[id].name, id);
for (const id of SUBDIVISIONS) addName(registry[id].name, id);
for (const id of ALL_IDS) addName(id, id);
// "Kerala, India" / "California, US" — qualified forms people naturally write.
for (const id of SUBDIVISIONS) {
  const r = registry[id];
  addName(`${r.name} ${registry[r.parent]?.name ?? ""}`, id);
  addName(`${r.name} ${r.parent}`, id);
}
for (const [name, id] of Object.entries(aliases.places)) addName(name, id);
for (const [city, id] of Object.entries(aliases.cities)) addName(city, id);

const CITY_KEYS = new Set(Object.keys(aliases.cities).map(normalize));

/**
 * Resolve free text to a region id. Returns { id, via } where `via` is how the
 * match was made — 'exact' | 'city' | 'prefix' | null — so import can tell you
 * "we read Paris as France" instead of quietly guessing.
 */
export function resolveRegion(input) {
  const key = normalize(input);
  if (!key) return { id: null, via: null };

  const hit = nameIndex.get(key);
  if (hit) return { id: hit, via: CITY_KEYS.has(key) ? "city" : "exact" };

  // "kerala india" typed as "india kerala", or trailing words like "state".
  const trimmed = key.replace(/\b(state|province|region|city|of|the)\b/g, " ").replace(/\s+/g, " ").trim();
  if (trimmed !== key && nameIndex.has(trimmed)) return { id: nameIndex.get(trimmed), via: "exact" };

  // A prefix is good enough only when it points at exactly one place. Several
  // keys can share it ("california", "california us") — what matters is that
  // they all resolve to the same region, not that there is only one of them.
  const targets = new Set();
  for (const k of nameIndex.keys()) {
    if (k.startsWith(key)) targets.add(nameIndex.get(k));
    if (targets.size > 1) break;
  }
  if (targets.size === 1) return { id: [...targets][0], via: "prefix" };

  return { id: null, via: null };
}

/** Ranked search over names, ISO codes and continents, for the search box. */
export function searchRegions(query, limit = 40) {
  const key = normalize(query);
  if (!key) return [];
  const scored = [];
  for (const id of ALL_IDS) {
    const r = registry[id];
    const name = normalize(r.name);
    let score = null;
    if (name === key || normalize(id) === key) score = 0;
    else if (name.startsWith(key)) score = 1;
    else if (normalize(id).startsWith(key)) score = 2;
    else if (name.includes(key)) score = 3;
    else if (r.level === "country" && normalize(r.continent).includes(key)) score = 4;
    if (score !== null) scored.push([score, r.name, id]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))
    .slice(0, limit)
    .map(([, , id]) => id);
}
