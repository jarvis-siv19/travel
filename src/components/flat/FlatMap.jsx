import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { featuresFor } from "../../geo.js";
import { interpolateGreatCircle } from "../../travelData.js";

/**
 * The flat map.
 *
 * Picking is done with an offscreen colour buffer: every region is filled with
 * a colour encoding its index, and a pointer lookup is a single pixel read.
 * That is exact for concave shapes and stays O(1) as the map gets denser —
 * point-in-polygon over 280 features on every mousemove would not.
 */
export default function FlatMap({
  palette, colorFor, features, legs, pins, selected, hovered,
  onSelect, onHover, focus, showArcs = true,
}) {
  const canvasRef = useRef(null);
  const hitRef = useRef(document.createElement("canvas"));
  const wrapRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const drag = useRef(null);
  const drawn = useRef([]);

  const shapes = useMemo(() => features ?? featuresFor(), [features]);

  // ---- sizing -------------------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: Math.max(1, width), h: Math.max(1, height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const projection = useMemo(() => {
    if (!size.w || !size.h) return null;
    return geoNaturalEarth1().fitExtent(
      [[16, 16], [size.w - 16, size.h - 16]],
      { type: "Sphere" },
    );
  }, [size.w, size.h]);

  // ---- focus: ease the view onto a place ----------------------------------
  useEffect(() => {
    if (!focus || !projection) return;
    const pt = projection(focus.at);
    if (!pt) return;
    const k = focus.zoom ?? 2.6;
    const target = { k, x: size.w / 2 - pt[0] * k, y: size.h / 2 - pt[1] * k };
    const from = { ...view };
    const t0 = performance.now();
    let raf;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 620);
      const e = 1 - Math.pow(1 - t, 3);
      setView({
        k: from.k + (target.k - from.k) * e,
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
      });
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // Only re-run when the focus request itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, projection]);

  // ---- draw ---------------------------------------------------------------
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !projection || !size.w) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const hit = hitRef.current;
    hit.width = size.w;
    hit.height = size.h;
    const hctx = hit.getContext("2d", { willReadFrequently: true });
    hctx.clearRect(0, 0, size.w, size.h);

    for (const c of [ctx, hctx]) {
      c.save();
      c.translate(view.x, view.y);
      c.scale(view.k, view.k);
    }

    const path = geoPath(projection, ctx);
    const hpath = geoPath(projection, hctx);

    // Ocean + globe outline
    ctx.beginPath();
    path({ type: "Sphere" });
    ctx.fillStyle = palette.ocean;
    ctx.fill();
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1 / view.k;
    ctx.stroke();

    // Graticule, fading out as you zoom in so it never fights the borders
    ctx.beginPath();
    path(geoGraticule10());
    ctx.strokeStyle = palette.landLine;
    ctx.globalAlpha = 0.22 / Math.max(1, view.k * 0.7);
    ctx.lineWidth = 0.5 / view.k;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Regions
    drawn.current = shapes;
    shapes.forEach((f, i) => {
      const fill = colorFor(f.id);
      ctx.beginPath();
      path(f);
      ctx.fillStyle = fill ?? palette.land;
      ctx.fill();

      const isSelected = f.id === selected;
      const isHovered = f.id === hovered;
      ctx.strokeStyle = isSelected ? palette.accent : isHovered ? palette.ink : palette.landLine;
      ctx.lineWidth = (isSelected ? 2 : isHovered ? 1.5 : 0.5) / view.k;
      ctx.stroke();

      // index -> rgb, offset by one so a transparent read means "no region"
      const id = i + 1;
      hctx.beginPath();
      hpath(f);
      hctx.fillStyle = `rgb(${id & 255},${(id >> 8) & 255},${(id >> 16) & 255})`;
      hctx.fill();
    });

    // Arcs between consecutive visits
    if (showArcs && legs?.length) {
      ctx.lineCap = "round";
      legs.forEach((leg, i) => {
        const points = [];
        for (let s = 0; s <= 48; s++) points.push(interpolateGreatCircle(leg.a, leg.b, s / 48));
        ctx.beginPath();
        path({ type: "LineString", coordinates: points });
        ctx.strokeStyle = palette.arc;
        ctx.globalAlpha = 0.18 + 0.5 * (i / Math.max(1, legs.length - 1));
        ctx.lineWidth = 1.4 / view.k;
        ctx.setLineDash(leg.mode === "flight" ? [] : [4 / view.k, 4 / view.k]);
        ctx.stroke();
      });
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // Pins
    for (const pin of pins ?? []) {
      const pt = projection(pin.at);
      if (!pt) continue;
      const r = (pin.id === selected ? 5 : 3.2) / view.k;
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], r * 2.6, 0, Math.PI * 2);
      ctx.fillStyle = pin.color;
      ctx.globalAlpha = 0.16;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
      ctx.fillStyle = pin.color;
      ctx.fill();
      ctx.strokeStyle = palette.bg;
      ctx.lineWidth = 1 / view.k;
      ctx.stroke();
    }

    ctx.restore();
    hctx.restore();
  }, [projection, size, view, shapes, colorFor, palette, selected, hovered, legs, pins, showArcs]);

  useEffect(() => { draw(); }, [draw]);

  // ---- interaction --------------------------------------------------------
  const pick = useCallback((event) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(event.clientX - rect.left);
    const y = Math.round(event.clientY - rect.top);
    if (x < 0 || y < 0 || x >= size.w || y >= size.h) return null;
    const [r, g, b, a] = hitRef.current.getContext("2d", { willReadFrequently: true })
      .getImageData(x, y, 1, 1).data;
    if (!a) return null;
    const index = (r | (g << 8) | (b << 16)) - 1;
    return drawn.current[index]?.id ?? null;
  }, [size.w, size.h]);

  const onPointerDown = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, ox: view.x, oy: view.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (drag.current) {
      const dx = e.clientX - drag.current.x;
      const dy = e.clientY - drag.current.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
      setView((v) => ({ ...v, x: drag.current.ox + dx, y: drag.current.oy + dy }));
      return;
    }
    const id = pick(e);
    onHover?.(id, { x: e.clientX, y: e.clientY });
  };

  const onPointerUp = (e) => {
    const wasDrag = drag.current?.moved;
    drag.current = null;
    if (!wasDrag) onSelect?.(pick(e));
  };

  const onWheel = (e) => {
    e.preventDefault();
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    setView((v) => {
      const k = Math.min(14, Math.max(1, v.k * Math.exp(-e.deltaY * 0.0016)));
      const ratio = k / v.k;
      return { k, x: mx - (mx - v.x) * ratio, y: my - (my - v.y) * ratio };
    });
  };

  // Wheel must be a non-passive native listener to be preventable.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const handler = (e) => onWheel(e);
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  });

  return (
    <div ref={wrapRef} style={{ position: "absolute", inset: 0 }}>
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height: "100%", cursor: drag.current ? "grabbing" : "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => onHover?.(null)}
      />
    </div>
  );
}
