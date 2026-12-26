/**
 * The travel domain: what a visit is, how visits are ordered, and everything
 * derived from a set of them. Nothing here touches storage or the DOM.
 */
import { COUNTRIES, countryOf, getRegion, REGIONS } from "./regions.js";

export const STATUSES = {
  visited: { id: "visited", label: "Visited", short: "Visited" },
  lived: { id: "lived", label: "Lived there", short: "Lived" },
  transit: { id: "transit", label: "Transited", short: "Transit" },
  wishlist: { id: "wishlist", label: "Want to go", short: "Wishlist" },
};
export const STATUS_IDS = Object.keys(STATUSES);
/** Wishlist is an intention, not a journey — it never counts or animates. */
export const REAL_STATUSES = ["visited", "lived", "transit"];

/**
 * `arc` is how far a route lifts off the surface, as a fraction of the globe's
 * radius — the mode's visual signature. It stays under the atmosphere shell
 * (1.09R) for everything but a long-haul flight, which is meant to soar.
 */
export const MODES = {
  flight: { id: "flight", label: "Flight", glyph: "✈", arc: 0.22, speed: 1 },
  train: { id: "train", label: "Train", glyph: "🚆", arc: 0.06, speed: 0.8 },
  car: { id: "car", label: "Car", glyph: "🚗", arc: 0.04, speed: 0.75 },
  bus: { id: "bus", label: "Bus", glyph: "🚌", arc: 0.04, speed: 0.7 },
  ship: { id: "ship", label: "Ship", glyph: "🚢", arc: 0.025, speed: 0.6 },
  cycle: { id: "cycle", label: "Cycle", glyph: "🚲", arc: 0.02, speed: 0.5 },
  walk: { id: "walk", label: "Walk", glyph: "🚶", arc: 0.015, speed: 0.45 },
};
export const MODE_IDS = Object.keys(MODES);
export const DEFAULT_MODE = "flight";

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const MIN_YEAR = 1900;
export const maxYear = () => new Date().getFullYear();

let seq = 0;
export const newId = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const emptyDoc = () => ({
  format: "travel",
  version: 1,
  profile: { name: "", home: null },
  trips: [],
  visits: [],
  settings: { theme: "aurora" },
});

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

/**
 * Sort key for a visit. Dated visits come first in chronological order; a visit
 * with a year but no month sorts to the start of that year. Undated visits keep
 * their manual `order` and land at the end, because we can't honestly place them.
 */
export function sortKey(visit) {
  if (!visit.year) return [Infinity, visit.order ?? 0];
  return [visit.year * 100 + (visit.month ?? 0), visit.order ?? 0];
}

export function chronological(visits) {
  return [...visits].sort((a, b) => {
    const [ka, oa] = sortKey(a);
    const [kb, ob] = sortKey(b);
    return ka - kb || oa - ob;
  });
}

export const isDated = (v) => Boolean(v.year);

export function formatWhen(visit) {
  if (!visit.year) return "Undated";
  if (!visit.month) return String(visit.year);
  return `${MONTHS[visit.month - 1].slice(0, 3)} ${visit.year}`;
}

// ---------------------------------------------------------------------------
// Geography
// ---------------------------------------------------------------------------

const R_EARTH_KM = 6371;
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in km between two [lon, lat] pairs. */
export function distanceKm(a, b) {
  if (!a || !b) return 0;
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Point at fraction t along the great circle from a to b (spherical lerp).
 * Used by both the globe arcs and the flat map so a journey traces the same
 * path in either view.
 */
export function interpolateGreatCircle(a, b, t) {
  const [lon1, lat1] = [rad(a[0]), rad(a[1])];
  const [lon2, lat2] = [rad(b[0]), rad(b[1])];
  const d =
    2 *
    Math.asin(
      Math.min(1, Math.sqrt(
        Math.sin((lat2 - lat1) / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2,
      )),
    );
  if (d < 1e-9) return [a[0], a[1]];
  const A = Math.sin((1 - t) * d) / Math.sin(d);
  const B = Math.sin(t * d) / Math.sin(d);
  const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
  const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
  const z = A * Math.sin(lat1) + B * Math.sin(lat2);
  return [
    (Math.atan2(y, x) * 180) / Math.PI,
    (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI,
  ];
}

export const locationOf = (placeId) => getRegion(placeId)?.at ?? null;

// ---------------------------------------------------------------------------
// Derived state
// ---------------------------------------------------------------------------

/** placeId -> { visits, status, first, last, count } for every marked place. */
export function byPlace(visits) {
  const map = new Map();
  for (const v of chronological(visits)) {
    let entry = map.get(v.place);
    if (!entry) {
      entry = { place: v.place, visits: [], status: v.status, first: null, last: null, count: 0 };
      map.set(v.place, entry);
    }
    entry.visits.push(v);
    // The strongest claim on a place wins its colour: lived > visited > transit
    // > wishlist, so one layover doesn't downgrade somewhere you lived.
    if (rankStatus(v.status) > rankStatus(entry.status)) entry.status = v.status;
    if (v.status !== "wishlist") {
      entry.count += 1;
      if (isDated(v)) {
        entry.first ??= v;
        entry.last = v;
      }
    }
  }
  return map;
}

const STATUS_RANK = { wishlist: 0, transit: 1, visited: 2, lived: 3 };
export const rankStatus = (s) => STATUS_RANK[s] ?? 0;

export function stats(doc) {
  const real = doc.visits.filter((v) => REAL_STATUSES.includes(v.status));
  const places = new Set(real.map((v) => v.place));
  const countries = new Set([...places].map(countryOf).filter(Boolean));
  const continents = new Set(
    [...countries].map((c) => REGIONS[c]?.continent).filter(Boolean),
  );

  const ordered = chronological(real).filter(isDated);
  let distance = 0;
  for (let i = 1; i < ordered.length; i++) {
    distance += distanceKm(locationOf(ordered[i - 1].place), locationOf(ordered[i].place));
  }

  const home = doc.profile?.home;
  let furthest = null;
  if (home && locationOf(home)) {
    for (const p of places) {
      const km = distanceKm(locationOf(home), locationOf(p));
      if (!furthest || km > furthest.km) furthest = { place: p, km };
    }
  }

  const years = ordered.map((v) => v.year);
  return {
    visits: real.length,
    places: places.size,
    countries: countries.size,
    continents: continents.size,
    subdivisions: [...places].filter((p) => getRegion(p)?.level === "subdivision").length,
    worldPct: (countries.size / COUNTRIES.length) * 100,
    distanceKm: Math.round(distance),
    furthest,
    wishlist: doc.visits.filter((v) => v.status === "wishlist").length,
    span: years.length ? { from: years[0], to: years[years.length - 1] } : null,
    undated: real.filter((v) => !isDated(v)).length,
  };
}

/** Visited-country count per continent, for the breakdown rail. */
export function continentBreakdown(visits) {
  const seen = new Set(
    visits.filter((v) => REAL_STATUSES.includes(v.status)).map((v) => countryOf(v.place)),
  );
  const out = new Map();
  for (const id of COUNTRIES) {
    const c = REGIONS[id].continent;
    if (!c) continue;
    const row = out.get(c) ?? { continent: c, visited: 0, total: 0 };
    row.total += 1;
    if (seen.has(id)) row.visited += 1;
    out.set(c, row);
  }
  return [...out.values()].sort((a, b) => b.visited - a.visited || a.continent.localeCompare(b.continent));
}

/**
 * The legs of a journey: consecutive dated visits, each with the mode used to
 * arrive at its destination. This is what the globe animates and the video records.
 */
export function legsOf(visits) {
  const ordered = chronological(
    visits.filter((v) => REAL_STATUSES.includes(v.status) && isDated(v)),
  );
  const legs = [];
  for (let i = 1; i < ordered.length; i++) {
    const from = ordered[i - 1];
    const to = ordered[i];
    if (from.place === to.place) continue;
    const a = locationOf(from.place);
    const b = locationOf(to.place);
    if (!a || !b) continue;
    legs.push({
      id: `${from.id}->${to.id}`,
      from: from.place,
      to: to.place,
      fromVisit: from,
      toVisit: to,
      mode: to.mode ?? DEFAULT_MODE,
      km: distanceKm(a, b),
      a,
      b,
    });
  }
  return legs;
}
