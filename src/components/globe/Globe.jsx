import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { featuresFor } from "../../geo.js";
import { interpolateGreatCircle } from "../../travelData.js";
import { MODES } from "../../travelData.js";
import { lonLatToVec3, makePainter } from "./paintEquirect.js";

const R = 100;

/**
 * The 3D globe.
 *
 * Region fills live in a canvas texture rather than in geometry, so recolouring
 * the whole world on a theme or filter change is a repaint, not a rebuild.
 * Arcs, pins and the atmosphere are real 3D objects on top of it.
 */
export default function Globe({
  palette, colorFor, features, legs, pins, selected, hovered,
  onSelect, onHover, focus, showArcs = true, spin = true,
}) {
  const mountRef = useRef(null);
  const world = useRef(null);
  const painter = useRef(null);
  const state = useRef({ palette, colorFor, selected, hovered, spin });

  state.current = { palette, colorFor, selected, hovered, spin };
  const shapes = useMemo(() => features ?? featuresFor(), [features]);

  // ---- scene, built once --------------------------------------------------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // Mobile GPUs choke on a 4k texture plus MSAA; halve it there.
    const small = window.innerWidth < 820 || (navigator.deviceMemory ?? 8) <= 4;
    painter.current = makePainter(small ? 2048 : 4096);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 1, 4000);
    camera.position.set(0, 90, 330);

    const renderer = new THREE.WebGLRenderer({ antialias: !small, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));
    mount.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.42;
    controls.minDistance = 160;
    controls.maxDistance = 560;
    controls.enablePan = false;

    // --- surface
    const texture = new THREE.CanvasTexture(painter.current.surface);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const globe = new THREE.Mesh(
      new THREE.SphereGeometry(R, 96, 64),
      new THREE.MeshBasicMaterial({ map: texture }),
    );
    scene.add(globe);

    // --- atmosphere: a slightly larger inside-out shell with a fresnel falloff
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.09, 64, 48),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(palette.glow) } },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 uColor;
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            float rim = pow(1.0 - abs(dot(vNormal, vView)), 4.5);
            gl_FragColor = vec4(uColor, rim * 0.6);
          }`,
        transparent: true,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    scene.add(atmosphere);

    // --- stars
    const starCount = small ? 900 : 2200;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      // Rejection-free spherical distribution in a shell well behind the globe.
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const r = 900 + Math.random() * 900;
      const s = Math.sqrt(1 - u * u);
      starPos.set([r * s * Math.cos(t), r * u, r * s * Math.sin(t)], i * 3);
    }
    const stars = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(starPos, 3)),
      new THREE.PointsMaterial({ color: palette.star, size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0.7 }),
    );
    scene.add(stars);

    const arcGroup = new THREE.Group();
    const pinGroup = new THREE.Group();
    scene.add(arcGroup, pinGroup);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = mount;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    let raf;
    let idleSince = performance.now();
    const clock = new THREE.Clock();

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const dt = clock.getDelta();

      // Drift back into a slow spin once the user stops interacting, so the
      // globe never sits dead still — but never while they are dragging.
      if (state.current.spin && performance.now() - idleSince > 2600) {
        globe.rotation.y += dt * 0.045;
        pinGroup.rotation.y = arcGroup.rotation.y = globe.rotation.y;
      }
      stars.rotation.y += dt * 0.004;

      for (const child of arcGroup.children) {
        if (child.userData.dash) child.material.dashOffset -= dt * child.userData.speed;
      }

      // Pins are world-space meshes, so without this they swell into blobs as
      // the camera closes in. Scaling by distance keeps them a constant size
      // on screen, the way a map marker should behave.
      const zoom = camera.position.length() / 300;
      for (const pin of pinGroup.children) {
        const pulse = pin.userData.pulse
          ? 1 + Math.sin(clock.elapsedTime * 2.4 + pin.userData.phase) * 0.18
          : 1;
        pin.scale.setScalar(pin.userData.base * pulse * zoom);
      }

      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    const markActive = () => { idleSince = performance.now(); };
    controls.addEventListener("start", markActive);
    controls.addEventListener("change", markActive);

    world.current = {
      scene, camera, renderer, controls, globe, atmosphere, stars,
      arcGroup, pinGroup, texture, raycaster, pointer, mount,
      spinOf: () => globe.rotation.y,
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material?.dispose?.();
      });
      texture.dispose();
      mount.removeChild(renderer.domElement);
      world.current = null;
    };
    // Built once; everything after this is driven by the update effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- repaint the surface on any visual change ---------------------------
  useEffect(() => {
    const w = world.current;
    if (!w || !painter.current) return;
    painter.current.paint({ features: shapes, colorFor, palette, selected, hovered });
    w.texture.needsUpdate = true;
    w.atmosphere.material.uniforms.uColor.value.set(palette.glow);
    w.stars.material.color.set(palette.star);
  }, [shapes, colorFor, palette, selected, hovered]);

  // ---- arcs ---------------------------------------------------------------
  useEffect(() => {
    const w = world.current;
    if (!w) return;
    const group = w.arcGroup;
    group.clear();
    if (!showArcs) return;

    (legs ?? []).forEach((leg, i) => {
      const mode = MODES[leg.mode] ?? MODES.flight;
      // How far the path lifts off the surface is the mode's signature: a
      // flight soars, a walk barely leaves the ground.
      const lift = mode.arc * Math.min(1, leg.km / 12000);
      const points = [];
      const steps = 90;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const [lon, lat] = interpolateGreatCircle(leg.a, leg.b, t);
        const h = R * (1 + lift * Math.sin(Math.PI * t));
        const p = lonLatToVec3(lon, lat, h);
        points.push(new THREE.Vector3(p.x, p.y, p.z));
      }
      const curve = new THREE.CatmullRomCurve3(points);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(220)),
        new THREE.LineDashedMaterial({
          color: new THREE.Color(palette.arc),
          transparent: true,
          opacity: 0.25 + 0.6 * (i / Math.max(1, (legs.length - 1))),
          dashSize: mode.id === "flight" ? 1e6 : 3,
          gapSize: mode.id === "flight" ? 0 : 2.4,
        }),
      );
      line.computeLineDistances();
      line.userData = { dash: mode.id !== "flight", speed: mode.speed * 6 };
      group.add(line);
    });
    group.rotation.y = w.globe.rotation.y;
  }, [legs, showArcs, palette]);

  // ---- pins ---------------------------------------------------------------
  useEffect(() => {
    const w = world.current;
    if (!w) return;
    const group = w.pinGroup;
    group.clear();

    const geo = new THREE.SphereGeometry(1.5, 12, 12);
    for (const pin of pins ?? []) {
      const color = new THREE.Color(pin.color);
      const p = lonLatToVec3(pin.at[0], pin.at[1], R * 1.008);
      const dot = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color }));
      dot.position.set(p.x, p.y, p.z);
      dot.userData = { base: pin.id === selected ? 1.7 : 1 };
      group.add(dot);

      // A soft halo, gently pulsing, so pins read at globe scale.
      const halo = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      halo.position.copy(dot.position);
      halo.userData = { base: pin.id === selected ? 3.6 : 2.4, pulse: true, phase: Math.random() * 6.28 };
      group.add(halo);
    }
    group.rotation.y = w.globe.rotation.y;
  }, [pins, selected]);

  // ---- focus: swing the camera round to a place ---------------------------
  useEffect(() => {
    const w = world.current;
    if (!w || !focus) return;
    const p = lonLatToVec3(focus.at[0], focus.at[1], 1);
    // Undo the globe's idle spin so we aim at where the place actually is now.
    const spinY = w.globe.rotation.y;
    const target = new THREE.Vector3(p.x, p.y, p.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), spinY);

    // Close enough to read the place, far enough that the globe still reads as
    // a globe — flying all the way in loses all sense of where you are.
    const distance = focus.zoom >= 4 ? 215 : focus.zoom >= 2 ? 265 : 320;
    const to = target.clone().multiplyScalar(distance);
    const from = w.camera.position.clone();
    const t0 = performance.now();
    let raf;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 900);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - Math.pow(-2 * t + 2, 3) / 2;
      // Slerp along the sphere rather than through it, so the camera arcs
      // around the globe instead of cutting across the middle.
      const pos = from.clone().normalize().lerp(to.clone().normalize(), e).normalize();
      w.camera.position.copy(pos.multiplyScalar(from.length() + (distance - from.length()) * e));
      w.camera.lookAt(0, 0, 0);
      w.controls.update();
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [focus]);

  // ---- picking ------------------------------------------------------------
  const cast = useCallback((event) => {
    const w = world.current;
    if (!w || !painter.current) return null;
    const rect = w.renderer.domElement.getBoundingClientRect();
    w.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    w.raycaster.setFromCamera(w.pointer, w.camera);
    const [hit] = w.raycaster.intersectObject(w.globe, false);
    if (!hit?.uv) return null;
    return painter.current.pickAtUV(hit.uv.x, hit.uv.y);
  }, []);

  const moved = useRef(false);

  return (
    <div
      ref={mountRef}
      style={{ position: "absolute", inset: 0, cursor: "grab" }}
      onPointerDown={() => { moved.current = false; }}
      onPointerMove={(e) => {
        if (e.buttons) { moved.current = true; return; }
        onHover?.(cast(e), { x: e.clientX, y: e.clientY });
      }}
      onPointerUp={(e) => { if (!moved.current) onSelect?.(cast(e)); }}
      onPointerLeave={() => onHover?.(null)}
    />
  );
}
