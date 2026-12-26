"""Satellite globe renderer: texture-mapped orthographic sphere, atmosphere,
borders/labels at deep zoom, progressive route trails, pins, vehicles."""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .geo import vec
from .vehicles import vehicle_img, shadow_img

WHITE = (255, 255, 255)


def cam_matrix(center):
    f = center / np.linalg.norm(center)
    lon = math.atan2(f[1], f[0]); lat = math.asin(max(-1, min(1, f[2])))
    r = np.array([-math.sin(lon), math.cos(lon), 0.0])
    u = np.array([-math.sin(lat) * math.cos(lon), -math.sin(lat) * math.sin(lon), math.cos(lat)])
    return np.stack([r, u, f])


class Globe:
    def __init__(self, cfg, base_dir, font_fn):
        st = cfg["style"]
        self.W, self.H = st["width"], st["height"]
        self.CX, self.CY = self.W // 2, int(self.H * 0.469)
        self.colors = {k: tuple(v) for k, v in st["colors"].items()}
        self.font = font_fn
        tex = os.path.join(base_dir, cfg["assets"]["earth_texture"])
        self.TEX = np.asarray(Image.open(tex).convert("RGB")).astype(np.float32)
        self.TH, self.TW = self.TEX.shape[:2]
        self.places = cfg["places"]
        self.place_vecs = {n: vec(p["lat"], p["lon"]) for n, p in self.places.items()}
        self.rings, self.ring_meta = self._load_borders(
            os.path.join(base_dir, cfg["assets"]["borders"]))
        self.BG = self._starfield()

    def _starfield(self):
        random.seed(7)
        bg = Image.new("RGB", (self.W, self.H), (4, 7, 16))
        d = ImageDraw.Draw(bg)
        for _ in range(700):
            x, y = random.uniform(0, self.W), random.uniform(0, self.H)
            r, b = random.uniform(0.6, 2.0), random.randint(60, 220)
            d.ellipse([x - r, y - r, x + r, y + r], fill=(b, b, min(255, b + 30)))
        return bg.filter(ImageFilter.GaussianBlur(0.6))

    def _load_borders(self, path):
        rings, meta = [], []
        if not os.path.exists(path):
            return rings, meta
        gj = json.load(open(path))
        for feat in gj["features"]:
            geom = feat.get("geometry") or {}
            polys = ([geom["coordinates"]] if geom.get("type") == "Polygon"
                     else geom.get("coordinates", []) if geom.get("type") == "MultiPolygon" else [])
            for poly in polys:
                for ring in poly[:1]:
                    pts = ring[::2]
                    if len(pts) < 4:
                        continue
                    arr = np.array([vec(lat, lon) for lon, lat in pts], dtype=np.float32)
                    rings.append(arr)
                    c = arr.mean(axis=0); n = np.linalg.norm(c)
                    c = c / n if n > 1e-9 else arr[0]
                    meta.append((c.astype(np.float32),
                                 float(np.arccos(np.clip((arr @ c).min(), -1, 1)))))
        return rings, meta

    def _layer(self, center, R):
        W, H, CX, CY = self.W, self.H, self.CX, self.CY
        x0, x1 = max(0, int(CX - R)), min(W, int(CX + R) + 1)
        y0, y1 = max(0, int(CY - R)), min(H, int(CY + R) + 1)
        bw, bh = x1 - x0, y1 - y0
        scale = min(1.0, math.sqrt(300000 / max(1, bw * bh)))
        sw, sh = max(2, int(bw * scale)), max(2, int(bh * scale))
        xs = (np.arange(sw, dtype=np.float32) + 0.5) / scale + x0
        ys = (np.arange(sh, dtype=np.float32) + 0.5) / scale + y0
        U, V = np.meshgrid((xs - CX) / R, (CY - ys) / R)
        r2 = U * U + V * V
        Z = np.sqrt(np.clip(1 - r2, 0, 1))
        M = cam_matrix(center).astype(np.float32)
        nx = U * M[0, 0] + V * M[1, 0] + Z * M[2, 0]
        ny = U * M[0, 1] + V * M[1, 1] + Z * M[2, 1]
        nz = U * M[0, 2] + V * M[1, 2] + Z * M[2, 2]
        lat = np.arcsin(np.clip(nz, -1, 1)); lon = np.arctan2(ny, nx)
        tx = (lon + math.pi) / (2 * math.pi) * (self.TW - 1)
        ty = (math.pi / 2 - lat) / math.pi * (self.TH - 1)
        tx0 = np.floor(tx).astype(np.int32); ty0 = np.floor(ty).astype(np.int32)
        tx1 = np.minimum(tx0 + 1, self.TW - 1); ty1 = np.minimum(ty0 + 1, self.TH - 1)
        fx, fy = (tx - tx0)[..., None], (ty - ty0)[..., None]
        T = self.TEX
        col = (T[ty0, tx0] * (1 - fx) * (1 - fy) + T[ty0, tx1] * fx * (1 - fy)
               + T[ty1, tx0] * (1 - fx) * fy + T[ty1, tx1] * fx * fy)
        dot = np.clip(-0.45 * U + 0.35 * V + 0.82 * Z, 0, 1)
        col = col * (0.52 + 0.62 * dot)[..., None]
        gray = col.mean(axis=2, keepdims=True)
        col = np.clip(gray + (col - gray) * 1.18, 0, 255) * 1.04
        rim = np.clip(1 - Z, 0, 1) ** 3
        col[..., 0] += rim * 30; col[..., 1] += rim * 90; col[..., 2] += rim * 170
        out = np.zeros((sh, sw, 4), dtype=np.uint8)
        out[..., :3] = np.clip(col, 0, 255).astype(np.uint8)
        out[..., 3] = (np.clip((1 - np.sqrt(r2)) * R * scale + 0.5, 0, 1) * 255).astype(np.uint8)
        img = Image.fromarray(out, "RGBA")
        if R > 2800:
            # sharpen the small layer, not the full frame (same look,
            # ~6x cheaper than unsharp after upscale)
            img = img.filter(ImageFilter.UnsharpMask(radius=1.6, percent=95, threshold=1))
        if scale < 1.0:
            img = img.resize((bw, bh), Image.BILINEAR)
        return img, (x0, y0)

    def _project(self, M, R, pts3):
        p = np.asarray(pts3) @ M.T
        return p, self.CX + R * p[:, 0], self.CY - R * p[:, 1]

    def _borders_labels(self, img, center, R, current):
        M = cam_matrix(center)
        d = ImageDraw.Draw(img, "RGBA")
        cam = center / np.linalg.norm(center)
        frame_ang = math.asin(min(1.0, 1250.0 / R)) + 0.05
        for arr, (rc, rrad) in zip(self.rings, self.ring_meta):
            if math.acos(max(-1, min(1, float(rc @ cam)))) > frame_ang + rrad:
                continue
            p, xs, ys = self._project(M, R, arr)
            valid = (p[:, 2] > 0.02) & (xs > -80) & (xs < self.W + 80) & (ys > -80) & (ys < self.H + 80)
            if valid.sum() < 2:
                continue
            idx = np.flatnonzero(np.diff(np.concatenate(([0], valid.view(np.int8), [0]))))
            for a, b in zip(idx[0::2], idx[1::2]):
                if b - a > 1:
                    d.line(list(zip(xs[a:b].tolist(), ys[a:b].tolist())),
                           fill=(255, 255, 255, 95), width=2)
        skip = {current["from"], current["to"]} if current else set()
        placed, f = [], self.font(27, 700)
        for name, v in self.place_vecs.items():
            if name in skip:
                continue
            p = v @ M.T
            if p[2] < 0.05:
                continue
            x, y = self.CX + R * p[0], self.CY - R * p[1]
            if not (30 < x < self.W - 30 and 330 < y < 1500):
                continue
            if any(abs(x - px) < 150 and abs(y - py) < 44 for px, py in placed):
                continue
            placed.append((x, y))
            d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 255, 255, 220))
            self._pill_label(d, x, y, name, 235)


    def _flag(self, d, x, y, w, h, country, alpha=255):
        """Tiny clean flag: IN/US/AU/SG/AE/DE simplified patterns."""
        if not country:
            return
        def rect(box, col):
            d.rectangle(box, fill=col + (alpha,))
        if country == "IN":
            rect([x, y, x + w, y + h / 3], (255, 153, 51))
            rect([x, y + h / 3, x + w, y + 2 * h / 3], (255, 255, 255))
            rect([x, y + 2 * h / 3, x + w, y + h], (19, 136, 8))
            r = h / 6
            d.ellipse([x + w / 2 - r, y + h / 2 - r, x + w / 2 + r, y + h / 2 + r],
                      outline=(0, 0, 128, alpha), width=2)
        elif country == "US":
            for i in range(7):
                rect([x, y + i * h / 7, x + w, y + (i + 1) * h / 7],
                     (179, 34, 52) if i % 2 == 0 else (255, 255, 255))
            rect([x, y, x + w * 0.45, y + h * 4 / 7], (60, 59, 110))
            for r_ in range(3):
                for c_ in range(4):
                    cx, cy = x + 4 + c_ * w * 0.11, y + 3 + r_ * h * 0.17
                    d.ellipse([cx - 1.6, cy - 1.6, cx + 1.6, cy + 1.6], fill=(255, 255, 255, alpha))
        elif country == "AU":
            rect([x, y, x + w, y + h], (0, 36, 125))
            rect([x, y, x + w * 0.45, y + h / 2], (60, 59, 110))
            for sx, sy in [(0.7, 0.25), (0.82, 0.5), (0.7, 0.75), (0.25, 0.75)]:
                cx, cy = x + w * sx, y + h * sy
                d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=(255, 255, 255, alpha))
        elif country == "SG":
            rect([x, y, x + w, y + h / 2], (239, 51, 64))
            rect([x, y + h / 2, x + w, y + h], (255, 255, 255))
        elif country == "AE":
            rect([x, y, x + w, y + h / 3], (0, 122, 61))
            rect([x, y + h / 3, x + w, y + 2 * h / 3], (255, 255, 255))
            rect([x, y + 2 * h / 3, x + w, y + h], (0, 0, 0))
            d.polygon([(x, y), (x + w * 0.35, y + h / 2), (x, y + h)], fill=(206, 17, 38, alpha))
        elif country == "DE":
            rect([x, y, x + w, y + h / 3], (0, 0, 0))
            rect([x, y + h / 3, x + w, y + 2 * h / 3], (221, 0, 0))
            rect([x, y + 2 * h / 3, x + w, y + h], (255, 204, 0))
        d.rectangle([x, y, x + w, y + h], outline=(255, 255, 255, min(alpha, 120)), width=1)

    def _pill_label(self, d, x, y, name, alpha=255):
        """Dark pill badge: flag + city name, anchored right of point (x,y)."""
        if alpha <= 8:
            return
        label = name.split(" (")[0]
        f = self.font(29, 700)
        tw = d.textlength(label, font=f)
        country = (self.places.get(name) or {}).get("country")
        fw = 34 if country else 0
        pw, ph = int(tw + fw + 34), 46
        px, py = x + 16, y - ph / 2
        if px + pw > self.W - 12:
            px = x - 16 - pw
        d.rounded_rectangle([px, py, px + pw, py + ph], radius=13,
                            fill=(10, 16, 30, int(alpha * 0.92)),
                            outline=(255, 255, 255, int(alpha * 0.55)), width=2)
        tx = px + 14
        if country:
            self._flag(d, tx, py + 11, 32, 24, country, alpha)
            tx += fw + 6
        d.text((tx, py + 7), label, font=f, fill=(255, 255, 255, alpha))

    def _pin(self, d, x, y, col, pulse=0.0, label=None, label_alpha=255):
        if pulse > 0:
            rr = 16 + 54 * pulse
            d.ellipse([x - rr, y - rr, x + rr, y + rr],
                      outline=col + (int(200 * (1 - pulse)),), width=5)
        d.ellipse([x - 11, y - 11, x + 11, y + 11], fill=(255, 255, 255, 255),
                  outline=col + (255,), width=5)
        d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=col + (255,))
        if label and label_alpha > 8:
            self._pill_label(d, x, y, label, label_alpha)

    def _trail(self, d, M, R, leg, progress, alpha, width, fading=False, color=None):
        pts = leg["path"].sampled(progress, max_points=260)
        p, xs, ys = self._project(M, R, pts)
        col = color or self.colors[leg["mode"]]
        xy = [(float(x), float(y)) for x, y, q in zip(xs, ys, p) if q[2] > 0.012]
        if len(xy) < 2:
            return
        if fading:
            # progressive trail: bright head, fading tail, glow underlay
            d.line(xy, fill=col + (70,), width=width + 11, joint="curve")
            n = len(xy)
            bands = 14
            for b in range(bands):
                i0 = int(b * (n - 1) / bands); i1 = int((b + 1) * (n - 1) / bands)
                if i1 <= i0:
                    continue
                a = int(alpha * (0.25 + 0.75 * ((b + 1) / bands) ** 1.5))
                d.line(xy[i0:i1 + 1], fill=col + (a,), width=width, joint="curve")
        else:
            d.line(xy, fill=col + (alpha,), width=width, joint="curve")

    def draw(self, center, R, completed, current=None, progress=0.0, vehicle=None,
             multicolor=False, vehicles=None):
        """vehicles: [{leg, progress, vehicle, alpha}] for handoffs;
        falls back to the single current/vehicle pair."""
        img = self.BG.copy()
        d = ImageDraw.Draw(img, "RGBA")
        if R < 2600:
            for k, alpha in [(1.16, 22), (1.09, 36), (1.04, 54)]:
                gr = R * k
                d.ellipse([self.CX - gr, self.CY - gr, self.CX + gr, self.CY + gr],
                          fill=(50, 130, 240, alpha))
        layer, xy = self._layer(center, R)
        img.paste(layer, xy, layer)
        if R > 2400:
            self._borders_labels(img, center, R, current)
        M = cam_matrix(center)
        d = ImageDraw.Draw(img, "RGBA")
        comp_alpha = 115 if R < 3000 else max(28, int(115 * 3000 / R))
        cam = center / np.linalg.norm(center)
        frame_ang = math.asin(min(1.0, 1400.0 / R)) + 0.6
        palette = [(244,114,182),(56,189,248),(251,146,60),(52,211,153),
                   (250,204,21),(167,139,250),(248,113,113),(45,212,191)]
        for i, leg in enumerate(completed):
            if float(leg["mid"] @ cam) < math.cos(frame_ang + leg["sep"] / 2):
                continue  # nowhere near frame; skip projection cost
            if multicolor:
                self._trail(d, M, R, leg, 1.0, 215, 4, color=palette[i % len(palette)])
            else:
                self._trail(d, M, R, leg, 1.0, comp_alpha, 4)
        entries = vehicles
        if entries is None and current is not None:
            entries = [dict(leg=current, progress=progress, vehicle=vehicle, alpha=1.0)]
        for entry in entries or []:
            leg, prog = entry["leg"], entry["progress"]
            alpha = max(0.0, min(1.0, entry.get("alpha", 1.0)))
            if alpha <= 0.01:
                continue
            col = self.colors[leg["mode"]]
            # origin label fades out, destination fades in + arrival pulse;
            # both scaled by the leg's handoff alpha
            for pt, name, la, pulse in [
                    (leg["a"], leg["from"], int(255 * alpha * max(0, 1 - prog * 2.2)), 0.0),
                    (leg["b"], leg["to"], int(255 * alpha * min(1, prog * 1.6)),
                     max(0.0, (prog - 0.88) / 0.12))]:
                pp = pt @ M.T
                if pp[2] > 0.02:
                    self._pin(d, self.CX + R * pp[0], self.CY - R * pp[1], col,
                              pulse=pulse * alpha, label=name, label_alpha=la)
            self._trail(d, M, R, leg, prog, int(255 * alpha), 7, fading=True)
            veh = entry.get("vehicle")
            if veh is not None:
                pos = veh["pos"] * (1 + veh["alt"])
                pp = pos @ M.T
                if pp[2] > 0.0:
                    hx, hy = self.CX + R * pp[0], self.CY - R * pp[1]
                    tip = (veh["pos"] + veh["tangent"] * 0.02) @ M.T
                    tx, ty = self.CX + R * tip[0], self.CY - R * tip[1]
                    angle = math.degrees(math.atan2(tx - hx, -(ty - hy)))
                    sp = vehicle_img(leg["mode"], angle, veh.get("scale", 1.0),
                                     bank=veh.get("bank", 0.0))
                    if alpha < 0.999:
                        sp = sp.copy()
                        sp.putalpha(sp.getchannel("A").point(
                            lambda a: int(a * alpha)))
                    sep = 10 + veh["alt"] * 260
                    sh = shadow_img(sp, alpha=int((120 - min(70, veh["alt"] * 220)) * alpha),
                                    blur=int(6 + veh["alt"] * 40))
                    img.paste(sh, (int(hx - sp.width / 2 + sep * 0.6),
                                   int(hy - sp.height / 2 + sep)), sh)
                    bob = veh.get("bob", 0.0)
                    img.paste(sp, (int(hx - sp.width / 2),
                                   int(hy - sp.height / 2 + bob)), sp)
        return img
