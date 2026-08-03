/**
 * Turns the committed TopoJSON into GeoJSON features once, and caches the
 * result. Both the flat map and the globe read from here, so they always
 * agree on what shape a place is.
 */
import { feature } from "topojson-client";
import countriesTopo from "./data/geo/countries.topo.json";
import subdivisionsTopo from "./data/geo/subdivisions.topo.json";

const collect = (topo) => {
  const key = Object.keys(topo.objects)[0];
  return feature(topo, topo.objects[key]).features.map((f) => ({
    ...f,
    id: f.properties.id,
  }));
};

export const COUNTRY_FEATURES = collect(countriesTopo);
export const SUBDIVISION_FEATURES = collect(subdivisionsTopo);
export const ALL_FEATURES = [...COUNTRY_FEATURES, ...SUBDIVISION_FEATURES];

const byId = new Map(ALL_FEATURES.map((f) => [f.id, f]));
export const featureOf = (id) => byId.get(id) ?? null;

/**
 * What to draw at a given detail level. When a country is expanded we draw its
 * subdivisions instead of the country itself, so the two never overlap and a
 * click lands unambiguously on one place.
 */
export function featuresFor(expanded = []) {
  const open = new Set(expanded);
  const out = COUNTRY_FEATURES.filter((f) => !open.has(f.id));
  for (const f of SUBDIVISION_FEATURES) {
    if (open.has(f.properties.parent)) out.push(f);
  }
  return out;
}

/** Bounding box [[minLon, minLat], [maxLon, maxLat]] of a feature. */
export function bboxOf(id) {
  const f = featureOf(id);
  if (!f) return null;
  let minLon = 180, minLat = 90, maxLon = -180, maxLat = -90;
  const walk = (coords) => {
    if (typeof coords[0] === "number") {
      minLon = Math.min(minLon, coords[0]);
      maxLon = Math.max(maxLon, coords[0]);
      minLat = Math.min(minLat, coords[1]);
      maxLat = Math.max(maxLat, coords[1]);
      return;
    }
    coords.forEach(walk);
  };
  walk(f.geometry.coordinates);
  return [[minLon, minLat], [maxLon, maxLat]];
}
