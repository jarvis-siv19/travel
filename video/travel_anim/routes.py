"""Route geometry per leg.

- flight: great-circle arc with a smooth altitude profile (climb/cruise/descent)
- car/bus/road: REAL road geometry from OSRM (cached to disk; polite fetching)
- train: smooth curved path (rail geometry isn't on the public OSRM demo)
- fallback: great-circle, logged, never silent
"""
import json, math, os, time, urllib.request
import numpy as np

from .geo import vec, slerp, Path

OSRM = "https://router.project-osrm.org/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=simplified&geometries=geojson"
LAND_MODES = {"car", "bus", "road"}


class RouteCache:
    """JSON cache: 'A|B' -> [[lon,lat],...] simplified OSRM polyline."""

    def __init__(self, path):
        self.path = path
        self.data = {}
        if path and os.path.exists(path):
            try:
                self.data = json.load(open(path))
            except Exception:
                self.data = {}
        self.fetched = 0
        self.failed = []

    def save(self):
        if self.path:
            os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
            json.dump(self.data, open(self.path, "w"))

    def get(self, a_name, b_name, a_ll, b_ll, fetch=False):
        key = f"{a_name}|{b_name}"
        rev = f"{b_name}|{a_name}"
        if key in self.data:
            return self.data[key]
        if rev in self.data:
            return list(reversed(self.data[rev]))
        if not fetch:
            return None
        url = OSRM.format(lon1=a_ll[1], lat1=a_ll[0], lon2=b_ll[1], lat2=b_ll[0])
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "travel-anim/1.0 (personal reel)"})
            with urllib.request.urlopen(req, timeout=25) as r:
                payload = json.load(r)
            coords = payload["routes"][0]["geometry"]["coordinates"]
            if len(coords) < 2:
                raise ValueError("empty geometry")
            self.data[key] = coords
            self.fetched += 1
            time.sleep(0.35)  # be polite to the demo server
            return coords
        except Exception as e:  # rate limit / no route / network: fall back, report
            self.failed.append((key, str(e)[:120]))
            return None


def _resample_ll(coords, max_points=420):
    if len(coords) <= max_points:
        return coords
    idx = np.linspace(0, len(coords) - 1, max_points).astype(int)
    return [coords[i] for i in idx]


def _smooth_path(pts, subdiv=480, chaikin_iters=4):
    """Smooth a sparse polyline so vehicle motion doesn't jerk at vertices.

    OSRM 'simplified' geometry can have as few as ~14 points for a whole
    leg; following it raw makes heading jump tens of degrees in one frame
    at each vertex (the v6 'shaky car'). Fix: subdivide by arc length to
    even spacing, then Chaikin corner-cutting (endpoints pinned), which
    rounds corners at the subdivision scale without drifting off-route.
    Returns an arc-length Path over the smoothed points.
    """
    raw = Path(np.asarray(pts, dtype=np.float64))
    if raw.length == 0 or len(raw.pts) < 3:
        return raw
    n = max(48, min(subdiv, int(raw.length / 0.001)))  # ~6 km spacing: corners round at this scale
    ts = np.linspace(0, 1, n)
    sm = np.array([raw.position(float(t))[0] for t in ts])
    for _ in range(chaikin_iters):
        q = 0.75 * sm[:-1] + 0.25 * sm[1:]
        r = 0.25 * sm[:-1] + 0.75 * sm[1:]
        nxt = np.empty((2 * len(sm), 3))
        nxt[0], nxt[-1] = sm[0], sm[-1]
        nxt[1:-1:2], nxt[2:-1:2] = q, r
        sm = nxt / np.linalg.norm(nxt, axis=1, keepdims=True)
    # pin exact endpoints again after corner cutting
    sm[0], sm[-1] = raw.pts[0], raw.pts[-1]
    return Path(sm)


def build_path(leg, places, cache, fetch=False):
    """Returns (Path, source_str). source in {osrm, flight-arc, rail-curve, fallback}."""
    a_ll = (places[leg["from"]]["lat"], places[leg["from"]]["lon"])
    b_ll = (places[leg["to"]]["lat"], places[leg["to"]]["lon"])
    a, b = vec(*a_ll), vec(*b_ll)
    mode = leg["mode"]
    sep = math.acos(max(-1, min(1, float(np.dot(a, b)))))

    if mode == "flight":
        n = max(40, int(sep / 0.01))
        ts = np.linspace(0, 1, n)
        peak = 0.015 + 0.19 * math.sin(sep / 2)
        # altitude: smooth climb, flat-ish cruise, descent (sin^0.8 profile)
        alt = peak * np.sin(np.pi * ts) ** 0.8
        pts = np.array([slerp(a, b, float(t)) for t in ts])
        return Path(pts, alt), "flight-arc"

    if mode in LAND_MODES:
        coords = cache.get(leg["from"], leg["to"], a_ll, b_ll, fetch=fetch)
        if coords:
            coords = _resample_ll(coords)
            # pin exact endpoints (OSRM snaps to nearest road), then smooth
            pts = [a] + [vec(lat, lon) for lon, lat in coords] + [b]
            return _smooth_path(pts), "osrm"
        print(f"  [fallback] no OSRM geometry for {leg['from']} -> {leg['to']}; great-circle")
        n = max(24, int(sep / 0.008))
        pts = np.array([slerp(a, b, float(t)) for t in np.linspace(0, 1, n)])
        return Path(pts), "fallback"

    if mode == "train":
        # smooth rail-ish curve: slerp with a gentle perpendicular bow
        n = max(32, int(sep / 0.008))
        ts = np.linspace(0, 1, n)
        mid = slerp(a, b, 0.5)
        side = np.cross(a, b)
        sn = np.linalg.norm(side)
        bow = 0.06 * sep  # radians of lateral bow at midpoint
        pts = []
        for t in ts:
            p = slerp(a, b, float(t))
            if sn > 1e-9:
                # rotate p toward side direction by bow*sin(pi t) (small-angle)
                p = p + (side / sn) * (bow * math.sin(math.pi * t)) * 0.35
                p = p / np.linalg.norm(p)
            pts.append(p)
        return Path(np.array(pts)), "rail-curve"

    n = max(24, int(sep / 0.008))
    return Path(np.array([slerp(a, b, float(t)) for t in np.linspace(0, 1, n)])), "fallback"
