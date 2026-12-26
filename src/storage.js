/**
 * Local storage, .travel export, and the one door everything imported has to
 * pass through.
 *
 * There is no backend. This file is the entire persistence layer.
 */
import { isRegion, resolveRegion } from "./regions.js";
import {
  DEFAULT_MODE, MIN_YEAR, MODE_IDS, STATUS_IDS, emptyDoc, maxYear, newId, rankStatus,
} from "./travelData.js";
import { DEFAULT_THEME, THEME_IDS } from "./themes.js";

const KEY = "travel.passport.v1";
export const FILE_EXT = ".travel";
export const FORMAT_VERSION = 1;

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { doc } = normalizeImport(JSON.parse(raw));
    return doc;
  } catch {
    return null;
  }
}

export function save(doc) {
  try {
    localStorage.setItem(KEY, JSON.stringify(doc));
    return true;
  } catch {
    // Quota or private-mode failure. The caller surfaces this — losing writes
    // silently is the one thing a local-only app must never do.
    return false;
  }
}

export const clear = () => localStorage.removeItem(KEY);

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function toFile(doc) {
  return JSON.stringify(
    { ...doc, format: "travel", version: FORMAT_VERSION, exportedAt: new Date().toISOString() },
    null,
    2,
  );
}

export function download(filename, text, mime = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Give the browser a tick to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const suggestFilename = (doc, ext = FILE_EXT) => {
  const who = (doc.profile?.name || "my").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const date = new Date().toISOString().slice(0, 10);
  return `${who}-travels-${date}${ext}`;
};

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

const clampInt = (value, lo, hi) => {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

const str = (v, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Accept anything, return something the app can safely render — plus a report
 * of what had to change. Used for file import *and* AI import, so there is
 * exactly one place where untrusted data becomes app state.
 *
 * AI output names places in prose ("Kerala", "Paris"), so an unrecognised code
 * gets a second chance through the name resolver before being dropped, and
 * anything still unmatched is handed back for the user to fix rather than lost.
 */
export function normalizeImport(input) {
  const report = {
    visits: 0, trips: 0, dropped: [], merged: 0, resolved: [], unmatched: [], notes: [],
  };
  const raw = input && typeof input === "object" ? input : {};

  if (raw.version && Number(raw.version) > FORMAT_VERSION) {
    report.notes.push(
      `This file was written by a newer version of the app (v${raw.version}). Anything it added has been ignored.`,
    );
  }

  const doc = emptyDoc();

  // ---- profile
  doc.profile.name = str(raw.profile?.name, 80);
  const home = resolvePlace(raw.profile?.home, report, "home");
  doc.profile.home = home;

  // ---- settings
  const theme = str(raw.settings?.theme, 40);
  doc.settings.theme = THEME_IDS.includes(theme) ? theme : DEFAULT_THEME;

  // ---- trips
  const tripIds = new Set();
  for (const t of Array.isArray(raw.trips) ? raw.trips : []) {
    if (!t || typeof t !== "object") continue;
    const name = str(t.name, 120).trim();
    if (!name) continue;
    const id = typeof t.id === "string" && t.id && !tripIds.has(t.id) ? t.id : newId("t");
    tripIds.add(id);
    doc.trips.push({ id, name, color: str(t.color, 24) || null });
  }
  report.trips = doc.trips.length;

  // ---- visits
  const seen = new Map(); // place|year|month -> index, to merge duplicates
  const visitIds = new Set();
  const year = maxYear();

  for (const v of Array.isArray(raw.visits) ? raw.visits : []) {
    if (!v || typeof v !== "object") continue;

    const place = resolvePlace(v.place ?? v.region ?? v.name, report, "visit");
    if (!place) continue;

    const status = STATUS_IDS.includes(v.status) ? v.status : "visited";
    const y = clampInt(v.year, MIN_YEAR, year);
    const m = clampInt(v.month, 1, 12);

    const visit = {
      id: typeof v.id === "string" && v.id && !visitIds.has(v.id) ? v.id : newId("v"),
      place,
      status,
      year: y,
      // A month without a year says nothing on a timeline, so drop it.
      month: y ? m : null,
      mode: MODE_IDS.includes(v.mode) ? v.mode : DEFAULT_MODE,
      tripId: null,
      notes: str(v.notes, 2000),
      order: clampInt(v.order, 0, 1e6) ?? doc.visits.length,
    };

    const tripId = typeof v.tripId === "string" ? v.tripId : null;
    if (tripId && tripIds.has(tripId)) visit.tripId = tripId;
    else if (tripId) report.notes.push(`A visit pointed at a trip that isn't in the file; it's now untripped.`);

    const key = `${visit.place}|${visit.year ?? ""}|${visit.month ?? ""}`;
    const existing = seen.get(key);
    if (existing !== undefined) {
      // Same place, same month: one visit. Keep the richer record.
      const prev = doc.visits[existing];
      prev.notes = prev.notes || visit.notes;
      prev.tripId = prev.tripId ?? visit.tripId;
      // The stronger claim wins, same rule as byPlace: merging a wishlist
      // entry into a visited one must not downgrade the visit.
      if (rankStatus(visit.status) > rankStatus(prev.status)) {
        prev.status = visit.status;
        prev.mode = visit.mode;
      }
      report.merged += 1;
      continue;
    }
    seen.set(key, doc.visits.length);
    visitIds.add(visit.id);
    doc.visits.push(visit);
  }

  // Trips nobody references are noise on the filter bar.
  const used = new Set(doc.visits.map((v) => v.tripId).filter(Boolean));
  const emptyTrips = doc.trips.filter((t) => !used.has(t.id));
  if (emptyTrips.length) {
    doc.trips = doc.trips.filter((t) => used.has(t.id));
    report.notes.push(`Removed ${emptyTrips.length} trip(s) with no visits in them.`);
  }

  doc.visits.forEach((v, i) => { v.order = i; });
  report.visits = doc.visits.length;
  report.trips = doc.trips.length;
  return { doc, report };
}

/**
 * ISO code, or a place name we can resolve to one. Records how the match was
 * made so the UI can say "we read Paris as France" and let the user correct it.
 */
function resolvePlace(value, report, context) {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();

  const code = text.toUpperCase();
  if (isRegion(code)) return code;

  const { id, via } = resolveRegion(text);
  if (!id) {
    const bucket = context === "home" ? report.notes : report.unmatched;
    if (context === "home") bucket.push(`Couldn't place your home ("${text}"), so it's unset.`);
    else if (!report.unmatched.includes(text)) bucket.push(text);
    return null;
  }
  if (via !== "exact") report.resolved.push({ from: text, to: id, via });
  return id;
}

/** Did this import change anything the user should look at? */
export const reportIsInteresting = (r) =>
  r.merged > 0 || r.unmatched.length > 0 || r.resolved.length > 0 || r.notes.length > 0;

export function parseFile(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That doesn't look like a .travel file — it isn't valid JSON.");
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return normalizeImport(parsed);
  throw new Error("That file doesn't contain a travel document.");
}
