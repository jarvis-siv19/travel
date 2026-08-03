/**
 * Every colour in the app, in five palettes. Applied as CSS custom properties
 * on <html>, so components style themselves with var(--…) and never import
 * a palette directly.
 */
export const THEMES = {
  aurora: {
    id: "aurora",
    label: "Aurora",
    colors: {
      bg: "#050914",
      bgPanel: "rgba(12, 19, 38, 0.82)",
      bgRaised: "#111a30",
      ink: "#e8eeff",
      inkDim: "#8b9ac0",
      inkFaint: "#5a678c",
      line: "rgba(140, 165, 220, 0.16)",
      accent: "#5eead4",
      accentInk: "#04231e",
      ocean: "#071023",
      land: "#16223e",
      landLine: "#243356",
      visited: "#5eead4",
      lived: "#f0abfc",
      transit: "#7dd3fc",
      wishlist: "#fbbf24",
      arc: "#7dd3fc",
      glow: "#38bdf8",
      star: "#cbd5f5",
    },
  },
  midnight: {
    id: "midnight",
    label: "Midnight",
    colors: {
      bg: "#03050c",
      bgPanel: "rgba(9, 13, 28, 0.85)",
      bgRaised: "#0d1326",
      ink: "#dfe6f7",
      inkDim: "#7f8cb0",
      inkFaint: "#4e5a7c",
      line: "rgba(120, 140, 200, 0.14)",
      accent: "#818cf8",
      accentInk: "#0b0a2a",
      ocean: "#04070f",
      land: "#131a33",
      landLine: "#20294a",
      visited: "#818cf8",
      lived: "#f472b6",
      transit: "#38bdf8",
      wishlist: "#facc15",
      arc: "#a5b4fc",
      glow: "#6366f1",
      star: "#c7d2fe",
    },
  },
  passport: {
    id: "passport",
    label: "Passport",
    colors: {
      bg: "#141210",
      bgPanel: "rgba(28, 24, 20, 0.86)",
      bgRaised: "#211c17",
      ink: "#f2e7d5",
      inkDim: "#b09b7c",
      inkFaint: "#7c6a52",
      line: "rgba(190, 160, 115, 0.2)",
      accent: "#d9a441",
      accentInk: "#241a06",
      ocean: "#10100f",
      land: "#2b2419",
      landLine: "#3d3323",
      visited: "#d9a441",
      lived: "#c2410c",
      transit: "#8aa17a",
      wishlist: "#7c6a52",
      arc: "#d9a441",
      glow: "#b45309",
      star: "#e8d5ac",
    },
  },
  terrain: {
    id: "terrain",
    label: "Terrain",
    colors: {
      bg: "#07120e",
      bgPanel: "rgba(12, 26, 21, 0.84)",
      bgRaised: "#102019",
      ink: "#e3f2e6",
      inkDim: "#88a894",
      inkFaint: "#587466",
      line: "rgba(130, 190, 155, 0.16)",
      accent: "#4ade80",
      accentInk: "#052012",
      ocean: "#06110f",
      land: "#14261d",
      landLine: "#20372a",
      visited: "#4ade80",
      lived: "#fb923c",
      transit: "#67e8f9",
      wishlist: "#fde047",
      arc: "#86efac",
      glow: "#22c55e",
      star: "#d9f99d",
    },
  },
  daylight: {
    id: "daylight",
    label: "Daylight",
    light: true,
    colors: {
      bg: "#f4f6fb",
      bgPanel: "rgba(255, 255, 255, 0.9)",
      bgRaised: "#ffffff",
      ink: "#111a2e",
      inkDim: "#5a6785",
      inkFaint: "#8d99b3",
      line: "rgba(20, 40, 90, 0.12)",
      accent: "#0ea5e9",
      accentInk: "#ffffff",
      ocean: "#dce7f5",
      land: "#ffffff",
      landLine: "#b9c6dd",
      visited: "#0ea5e9",
      lived: "#c026d3",
      transit: "#0891b2",
      wishlist: "#ea580c",
      arc: "#0284c7",
      glow: "#38bdf8",
      star: "#94a3b8",
    },
  },
};

export const THEME_IDS = Object.keys(THEMES);
export const DEFAULT_THEME = "aurora";

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function applyTheme(id) {
  const theme = THEMES[id] ?? THEMES[DEFAULT_THEME];
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.colors)) {
    root.style.setProperty(`--${kebab(key)}`, value);
  }
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.light ? "light" : "dark";
  return theme;
}

/** Raw palette for canvas/WebGL, which can't read CSS custom properties. */
export const paletteOf = (id) => (THEMES[id] ?? THEMES[DEFAULT_THEME]).colors;

export const statusColor = (themeId, status) =>
  paletteOf(themeId)[status] ?? paletteOf(themeId).visited;

const parseHex = (hex) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const n = parseInt(full.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Blend two hex colours, `t` of the way from a to b.
 *
 * Canvas and WebGL can't read CSS `color-mix()` — an unparseable fillStyle is
 * silently ignored and the previous one is reused, which paints regions the
 * wrong colour rather than failing loudly. So mixing happens here instead.
 */
export function mix(a, b, t) {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const at = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${at(r1, r2)}, ${at(g1, g2)}, ${at(b1, b2)})`;
}
