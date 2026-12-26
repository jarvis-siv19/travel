"""Continuous camera path (v9: no cuts between transports).

The old camera reset each leg to the *previous leg's midpoint* and
pre-blended 45% toward the next leg in its final quarter, so the frame
jumped at every boundary. Now the timeline builds one desired
(center, log-radius) track for the whole film -- hook, every leg, an
explicit transition phase between legs, finale -- and this module
temporally smooths that track (forward+backward exponential passes).
The rendered camera therefore cannot spike: centre and zoom deltas
per frame are bounded by construction, and mode/region changes read
as one fluid zoom-out / fly-over / zoom-in move.
"""
import math
import numpy as np

from .geo import slerp, ease_in_out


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

    def shot(self, leg, t, vehicle_pos):
        """Desired (center, R) while travelling one leg.

        Framing starts on the leg midpoint and eases its bias toward
        vehicle+destination; radius breathes slightly (a touch wider
        at departure/arrival, tightest mid-leg). No reference to the
        previous/next leg -- continuity is the track smoothing's job.
        """
        center = leg["mid"].copy()
        if vehicle_pos is not None:
            bias = 0.38 if leg["mode"] != "flight" else 0.22
            look = slerp(vehicle_pos, leg["b"], 0.35)
            center = slerp(center, look, bias * ease_in_out(t))
        if leg["mode"] == "flight" and leg["sep"] > 0.35:
            axis = np.cross(leg["a"], leg["b"])
            if np.linalg.norm(axis) > 1e-9:
                center = _orbit(center, axis, 0.05 * math.sin(math.pi * t))
        # gentle zoom arc: 12% wider at both ends, tightest in the middle
        R = leg["R"] * (1.0 + 0.12 * (2 * t - 1) ** 2)
        return center / np.linalg.norm(center), R

    def transition(self, prev, nxt, t):
        """Desired (center, R) during the handoff between two legs.

        Centre flies from the arrival point to the next departure
        (usually the same hub), radius bumps *out* first -- wide enough
        to hold both framings -- then settles into the next leg. The
        bump is a raised cosine in log-radius, so zoom velocity is
        zero at both ends of the transition.
        """
        e = ease_in_out(max(0.0, min(1.0, t)))
        center = slerp(prev["b"], nxt["a"], e)
        # next leg's opening framing (its midpoint), approached late
        center = slerp(center, nxt["mid"], 0.55 * e * e)
        log_r = math.log(prev["R"]) * (1 - e) + math.log(nxt["R"]) * e
        # zoom-out bump: bigger when mode/zoom changes a lot
        jump = abs(math.log(nxt["R"] / prev["R"]))
        bump = 0.22 + 0.16 * min(2.0, jump)
        if prev["mode"] != nxt["mode"]:
            bump += 0.10
        log_r += bump * math.sin(math.pi * e) ** 1.5
        return center / np.linalg.norm(center), math.exp(log_r)

    @staticmethod
    def smooth_track(centers, radii, alpha=0.30, passes=2):
        """Forward+backward exponential smoothing of the whole track.

        Bounds per-frame centre/zoom deltas (no boundary spikes) while
        still reaching deep-zoom framings within a leg. Returns lists.
        """
        cs = [c / np.linalg.norm(c) for c in centers]
        lr = [math.log(r) for r in radii]
        for _ in range(passes):
            for i in range(1, len(cs)):
                cs[i] = cs[i - 1] * (1 - alpha) + cs[i] * alpha
                cs[i] /= np.linalg.norm(cs[i])
                lr[i] = lr[i - 1] * (1 - alpha) + lr[i] * alpha
            for i in range(len(cs) - 2, -1, -1):
                cs[i] = cs[i + 1] * (1 - alpha) + cs[i] * alpha
                cs[i] /= np.linalg.norm(cs[i])
                lr[i] = lr[i + 1] * (1 - alpha) + lr[i] * alpha
        return cs, [math.exp(x) for x in lr]

    @staticmethod
    def blend(c0, r0, c1, r1, t):
        t = ease_in_out(max(0.0, min(1.0, t)))
        return slerp(c0, c1, t), math.exp(math.log(r0) * (1 - t) + math.log(r1) * t)
