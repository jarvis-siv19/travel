/**
 * Builds the committed geometry + region registry from Natural Earth.
 *
 * Run once with `npm run geo`; the output lands in src/data/ and is committed,
 * so the app build itself never touches the network.
 *
 *   admin-0 110m  -> countries.topo.json   (ISO 3166-1 alpha-2 ids)
 *   admin-1 50m   -> subdivisions.topo.json (ISO 3166-2 ids, IN + US only)
 *   both          -> regions.json          (name, level, parent, centroid, continent)
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cache = join(root, ".geo-cache");
const outGeo = join(root, "src/data/geo");
const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson";

// Countries that get subdivision-level detail. Adding one here is the only
// change needed to make its states clickable — the pipeline does the rest.
const SUBDIVIDED = ["IN", "US"];

const sources = {
  // 50m rather than 110m: the coarser set silently omits micro-states like
  // Singapore, Malta and the Maldives, which is unacceptable for a travel map.
  admin0: `${NE}/ne_50m_admin_0_countries.geojson`,
  admin1: `${NE}/ne_10m_admin_1_states_provinces.geojson`,
};

async function fetchCached(name, url) {
  // Key the cache on the URL, not just the name — otherwise changing which
  // Natural Earth resolution we pull silently reuses the old download.
  const tag = createHash("sha1").update(url).digest("hex").slice(0, 8);
  const file = join(cache, `${name}-${tag}.geojson`);
  if (existsSync(file)) {
    console.log(`  ${name}: cached`);
    return file;
  }
  console.log(`  ${name}: downloading…`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

const mapshaper = (args) =>
  run(join(root, "node_modules/.bin/mapshaper"), args, { maxBuffer: 1 << 30 });

async function main() {
  await mkdir(cache, { recursive: true });
  await mkdir(outGeo, { recursive: true });

  console.log("Sources");
  const admin0 = await fetchCached("admin0", sources.admin0);
  const admin1 = await fetchCached("admin1", sources.admin1);

  // ---- Countries -----------------------------------------------------------
  // Natural Earth uses -99 for a handful of disputed/small entities; fall back
  // to the sovereign code so nothing silently vanishes from the map.
  console.log("Countries");
  const countriesTmp = join(cache, "countries.json");
  await mapshaper([
    admin0,
    "-filter", 'ISO_A2_EH !== "-99" && NAME !== "Antarctica"',
    "-each", 'id = ISO_A2_EH, name = NAME_EN || NAME, continent = CONTINENT, region = SUBREGION',
    "-filter-fields", "id,name,continent,region",
    "-simplify", "12%", "keep-shapes",
    "-clean",
    "-o", countriesTmp, "format=geojson", "precision=0.01",
  ]);

  // ---- Subdivisions --------------------------------------------------------
  console.log("Subdivisions");
  const subsTmp = join(cache, "subdivisions.json");
  const inList = SUBDIVIDED.map((c) => `"${c}"`).join(",");
  await mapshaper([
    admin1,
    "-filter", `[${inList}].indexOf(iso_a2) > -1 && iso_3166_2 && iso_3166_2 !== "-99"`,
    "-each", 'id = iso_3166_2, name = name_en || name, parent = iso_a2, type = type_en',
    "-filter-fields", "id,name,parent,type",
    "-simplify", "6%", "keep-shapes",
    "-clean",
    "-o", subsTmp, "format=geojson", "precision=0.01",
  ]);

  // ---- Registry ------------------------------------------------------------
  // Centroids come from mapshaper's inner-point calculation, which stays inside
  // the polygon — important for places like Norway or Florida where the true
  // centroid falls in the sea and arcs would launch from open water.
  console.log("Registry");
  const registry = {};

  for (const [file, level] of [[countriesTmp, "country"], [subsTmp, "subdivision"]]) {
    const pointsFile = join(cache, `pts-${level}.json`);
    await mapshaper([file, "-points", "inner", "-o", pointsFile, "format=geojson", "precision=0.0001"]);
    const pts = JSON.parse(await readFile(pointsFile, "utf8"));
    const shapes = JSON.parse(await readFile(file, "utf8"));

    const centroid = new Map(
      pts.features.map((f) => [f.properties.id, f.geometry.coordinates.map((n) => +n.toFixed(4))]),
    );

    for (const f of shapes.features) {
      const p = f.properties;
      registry[p.id] = {
        id: p.id,
        name: p.name,
        level,
        ...(level === "country"
          ? { continent: p.continent, region: p.region }
          : { parent: p.parent, type: p.type }),
        at: centroid.get(p.id) ?? [0, 0],
      };
    }
  }

  // ---- TopoJSON ------------------------------------------------------------
  console.log("TopoJSON");
  await mapshaper([countriesTmp, "-o", join(outGeo, "countries.topo.json"), "format=topojson", "precision=0.01"]);
  await mapshaper([subsTmp, "-o", join(outGeo, "subdivisions.topo.json"), "format=topojson", "precision=0.01"]);
  await writeFile(join(root, "src/data/regions.json"), JSON.stringify(registry, null, 0) + "\n");

  const counts = Object.values(registry).reduce((acc, r) => {
    acc[r.level] = (acc[r.level] || 0) + 1;
    return acc;
  }, {});
  console.log(`\nDone — ${counts.country} countries, ${counts.subdivision} subdivisions`);
  await rm(join(cache, "pts-country.json"), { force: true });
  await rm(join(cache, "pts-subdivision.json"), { force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
