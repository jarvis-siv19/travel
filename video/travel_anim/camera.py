"""Continuous camera path.

The camera never hard-stops at leg boundaries: each leg's shot blends
from the previous framing, looks ahead toward the vehicle/destination,
anticipates the next leg's zoom in its final quarter, and drifts
gently (slow orbit) during long flights.
"""
import math
import numpy as np

from .geo import slerp, ease_in_out, angle_between


def leg_radius(leg):
    """Target globe radius (px) for a leg: deep zoom land, wide flights."""
    span = 2 * math.sin(leg["sep"] / 2)
    if leg["mode"] == "flight":
        return float(min(4500, max(430, 640 / max(span, 0.008))))
    return float(min(40000, max(1500, 760 / max(span, 0.004))))


def _orbit(center, axis, ang):
    axis = axis / np.linalg.norm(axis)
    return (center * math.cos(ang) + np.cross(axis, center) * math.sin(ang)
            + axis * float(np.dot(axis, center)) * (1 - math.cos(ang)))


class Camera:
    def __init__(self, legs):
        self.legs = legs
        for leg in legs:
            leg["R"] = leg_radius(leg)

    def leg_frame(self, idx, t, vehicle_pos):
        """(center_vec, radius) at leg idx, raw progress t in [0,1]."""
        leg = self.legs[idx]
        prev = self.legs[idx - 1] if idx > 0 else leg
        # arrive at this leg's framing in first 38%, continuous from prev
        arrive = ease_in_out(min(1.0, t / 0.38))
        center = slerp(prev["mid"], leg["mid"], arrive)
        log_r = math.log(prev["R"]) * (1 - arrive) + math.log(leg["R"]) * arrive
        # look-ahead: bias framing toward vehicle + destination as leg runs
        if vehicle_pos is not None:
            bias = 0.38 * ease_in_out(t) if leg["mode"] != "flight" else 0.22 * ease_in_out(t)
            look = slerp(vehicle_pos, leg["b"], 0.35)
            center = slerp(center, look, bias * arrive)
        # gentle orbit drift on long flights
        if leg["mode"] == "flight" and leg["sep"] > 0.35:
            axis = np.cross(leg["a"], leg["b"])
            if np.linalg.norm(axis) > 1e-9:
                center = _orbit(center, axis, 0.05 * math.sin(math.pi * t))
        # anticipate next leg: pre-move/pre-zoom in final 25%
        if idx + 1 < len(self.legs) and t > 0.75:
            nxt = self.legs[idx + 1]
            k = ease_in_out((t - 0.75) / 0.25) * 0.45
            center = slerp(center, nxt["mid"], k)
            log_r = log_r * (1 - k) + math.log(nxt["R"]) * k
        return center / np.linalg.norm(center), math.exp(log_r)

    @staticmethod
    def blend(c0, r0, c1, r1, t):
        t = ease_in_out(max(0.0, min(1.0, t)))
        return slerp(c0, c1, t), math.exp(math.log(r0) * (1 - t) + math.log(r1) * t)
