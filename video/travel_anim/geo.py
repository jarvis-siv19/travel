"""Spherical geometry: lat/lon <-> unit vectors, slerp, easing, arc-length paths."""
import math
import numpy as np


def vec(lat, lon):
    la, lo = math.radians(lat), math.radians(lon)
    return np.array([math.cos(la) * math.cos(lo),
                     math.cos(la) * math.sin(lo), math.sin(la)], dtype=np.float64)


def latlon(v):
    v = v / np.linalg.norm(v)
    return math.degrees(math.asin(max(-1, min(1, v[2])))), math.degrees(math.atan2(v[1], v[0]))


def haversine_km(a, b):
    (la1, lo1), (la2, lo2) = a, b
    p1, p2 = math.radians(la1), math.radians(la2)
    dp, dl = math.radians(la2 - la1), math.radians(lo2 - lo1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def slerp(a, b, t):
    d = max(-1.0, min(1.0, float(np.dot(a, b))))
    th = math.acos(d)
    if th < 1e-9:
        return a.copy()
    return (math.sin((1 - t) * th) * a + math.sin(t * th) * b) / math.sin(th)


def angle_between(a, b):
    return math.acos(max(-1.0, min(1.0, float(np.dot(a / np.linalg.norm(a),
                                                     b / np.linalg.norm(b))))))


# ---- easing curves (motion feel lives here) ----
def ease_in_out(t):
    return t * t * (3 - 2 * t)


def ease_cruise(t):
    """Accelerate, long cruise, decelerate into arrival.

    Piecewise: smootherstep remapped so mid-leg speed is near-constant
    (cruise) while both ends still ease. Derivative is smooth enough
    that vehicles don't jerk at leg boundaries.
    """
    t = max(0.0, min(1.0, t))
    # blend a little linear (cruise) with smootherstep (soft ends);
    # end derivative is 0.18, so departures/arrivals do not lurch
    s = t * t * t * (t * (t * 6 - 15) + 10)
    return 0.18 * t + 0.82 * s


def ease_out(t):
    return 1 - (1 - t) ** 3


class Path:
    """Arc-length parameterised polyline on the unit sphere.

    points: (N,3) unit vectors; altitude: (N,) fractional lift above surface.
    position(t) returns (unit_vec, altitude, tangent_vec) with t in [0,1]
    measured by arc length, so constant t-rate = constant ground speed.
    """

    def __init__(self, points, altitude=None):
        pts = np.asarray(points, dtype=np.float64)
        pts = pts / np.linalg.norm(pts, axis=1, keepdims=True)
        # drop consecutive duplicates
        keep = [0]
        for i in range(1, len(pts)):
            if np.dot(pts[i], pts[keep[-1]]) < 0.9999999:
                keep.append(i)
        if keep[-1] != len(keep) and len(pts) - 1 not in keep:
            keep.append(len(pts) - 1)
        self.pts = pts[keep]
        self.alt = (np.zeros(len(self.pts)) if altitude is None
                    else np.asarray(altitude, dtype=np.float64)[keep])
        seg = np.arccos(np.clip(np.sum(self.pts[:-1] * self.pts[1:], axis=1), -1, 1))
        self.cum = np.concatenate([[0.0], np.cumsum(seg)])
        self.length = float(self.cum[-1]) if len(self.cum) else 0.0

    def position(self, t):
        if len(self.pts) == 1 or self.length == 0:
            return self.pts[0].copy(), float(self.alt[0]), np.array([0.0, 0.0, 1.0])
        d = max(0.0, min(1.0, t)) * self.length
        i = int(np.searchsorted(self.cum, d, side="right")) - 1
        i = max(0, min(i, len(self.pts) - 2))
        seg_len = self.cum[i + 1] - self.cum[i]
        f = 0.0 if seg_len <= 0 else (d - self.cum[i]) / seg_len
        pos = slerp(self.pts[i], self.pts[i + 1], f)
        alt = float(self.alt[i] * (1 - f) + self.alt[i + 1] * f)
        tangent = self.pts[i + 1] - self.pts[i]
        tangent = tangent - pos * float(np.dot(tangent, pos))
        n = np.linalg.norm(tangent)
        tangent = tangent / n if n > 1e-12 else np.array([0.0, 0.0, 1.0])
        return pos, alt, tangent

    def sampled(self, t_end=1.0, max_points=240):
        """Polyline points (lifted) up to arc fraction t_end, for trail drawing."""
        if t_end >= 1.0:
            cached = getattr(self, "_full_cache", None)
            if cached is not None and cached[0] == max_points:
                return cached[1]
            result = self._sampled_uncached(1.0, max_points)
            self._full_cache = (max_points, result)
            return result
        return self._sampled_uncached(t_end, max_points)

    def _sampled_uncached(self, t_end=1.0, max_points=240):
        if len(self.pts) < 2:
            return self.pts * (1 + self.alt[:, None])
        d_end = max(0.0, min(1.0, t_end)) * self.length
        idx = np.searchsorted(self.cum, d_end, side="right")
        pts = list(self.pts[:idx])
        alts = list(self.alt[:idx])
        pos, alt, _ = self.position(t_end)
        pts.append(pos); alts.append(alt)
        pts = np.array(pts); alts = np.array(alts)
        if len(pts) > max_points:
            sel = np.linspace(0, len(pts) - 1, max_points).astype(int)
            pts, alts = pts[sel], alts[sel]
        return pts * (1 + alts[:, None])
