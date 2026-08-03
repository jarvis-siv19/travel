import { geoEquirectangular, geoPath } from "d3-geo";

/**
 * Paints the world into an equirectangular canvas — the globe's surface texture.
 *
 * The same painter fills a second, lower-resolution canvas where each region is
 * coloured by index. A raycast against the sphere gives a UV, and a UV is a
 * direct lookup into that buffer, so picking on the globe costs one pixel read
 * and needs no spherical geometry at all.
 */
export function makePainter(width = 4096) {
  const height = width / 2;
  const hitWidth = 2048;

  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;

  const hit = document.createElement("canvas");
  hit.width = hitWidth;
  hit.height = hitWidth / 2;

  const project = (w, h) =>
    geoEquirectangular().scale(w / (2 * Math.PI)).translate([w / 2, h / 2]);

  let order = [];

  function paint({ features, colorFor, palette, selected, hovered }) {
    const ctx = surface.getContext("2d");
    const hctx = hit.getContext("2d", { willReadFrequently: true });
    const path = geoPath(project(width, height), ctx);
    const hpath = geoPath(project(hit.width, hit.height), hctx);

    ctx.fillStyle = palette.ocean;
    ctx.fillRect(0, 0, width, height);
    hctx.clearRect(0, 0, hit.width, hit.height);

    // Latitude shading: a subtle cool-to-warm gradient so the sphere reads as a
    // sphere even where no land is drawn.
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "rgba(255,255,255,0.05)");
    grad.addColorStop(0.5, "rgba(255,255,255,0)");
    grad.addColorStop(1, "rgba(255,255,255,0.05)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    order = features;

    features.forEach((f, i) => {
      ctx.beginPath();
      path(f);
      ctx.fillStyle = colorFor(f.id) ?? palette.land;
      ctx.fill();

      const isSelected = f.id === selected;
      const isHovered = f.id === hovered;
      ctx.strokeStyle = isSelected ? palette.accent : isHovered ? palette.ink : palette.landLine;
      ctx.lineWidth = isSelected ? 6 : isHovered ? 4 : 1.4;
      ctx.stroke();

      const id = i + 1;
      hctx.beginPath();
      hpath(f);
      hctx.fillStyle = `rgb(${id & 255},${(id >> 8) & 255},${(id >> 16) & 255})`;
      hctx.fill();
      // Widen the hit shape slightly so micro-states stay clickable at this
      // resolution — Monaco is under a pixel wide otherwise.
      hctx.strokeStyle = hctx.fillStyle;
      hctx.lineWidth = 3;
      hctx.stroke();
    });

    return surface;
  }

  /** uv (0..1, origin bottom-left as three.js reports it) -> region id. */
  function pickAtUV(u, v) {
    const x = Math.floor(u * hit.width);
    const y = Math.floor((1 - v) * hit.height);
    if (x < 0 || y < 0 || x >= hit.width || y >= hit.height) return null;
    const [r, g, b, a] = hit.getContext("2d", { willReadFrequently: true })
      .getImageData(x, y, 1, 1).data;
    if (!a) return null;
    return order[(r | (g << 8) | (b << 16)) - 1]?.id ?? null;
  }

  return { surface, paint, pickAtUV };
}

/** [lon, lat] -> a point on a sphere of the given radius. */
export function lonLatToVec3(lon, lat, radius, out = { x: 0, y: 0, z: 0 }) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  out.x = -radius * Math.sin(phi) * Math.cos(theta);
  out.y = radius * Math.cos(phi);
  out.z = radius * Math.sin(phi) * Math.sin(theta);
  return out;
}
