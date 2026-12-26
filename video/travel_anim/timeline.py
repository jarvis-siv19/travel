"""Timeline: hook -> legs -> finale, with motion feel per vehicle.

Per frame yields a dict: center, R, completed, leg, progress (eased),
cum_km, hook, finale_t, vehicle{pos,alt,tangent,bank,bob,scale}.

Smoothness (v7, fixing the v6 'shaky car'):
- heading is a chord between points ahead/behind on the path (look-ahead
  window scaled to leg length), never a single polyline segment tangent;
- per-leg headings are precomputed for every frame and temporally
  smoothed (forward+backward exponential pass), so turn rate is gradual;
- banking derives from the smoothed heading change, low gain on land,
  capped, and itself smoothed -- no shear flipping;
- no bob/vibration on car/bus/road (it read as shaking at 30 fps);
  train keeps a barely-there low-frequency sway.
"""
import math
import numpy as np

from .geo import vec, slerp, ease_in_out, ease_cruise
from .camera import Camera


def leg_frames(leg):
    if leg["mode"] == "flight":
        return int(min(52, max(28, 26 + leg["km"] / 170)))
    return int(min(54, max(34, 32 + leg["km"] / 200)))


def _chord_tangent(path, prog, window):
    """Heading from a chord spanning +/-window of progress: stable even
    where the underlying polyline has a vertex."""
    p0, _, _ = path.position(max(0.0, prog - window))
    p1, _, _ = path.position(min(1.0, prog + window))
    pos, _, _ = path.position(prog)
    t = p1 - p0
    t = t - pos * float(np.dot(t, pos))
    n = np.linalg.norm(t)
    if n < 1e-12:
        return path.position(prog)[2]
    return t / n


def _smooth_series(vecs, alpha):
    """Forward+backward exponential smoothing of a vector series."""
    out = [vecs[0].copy()]
    for v in vecs[1:]:
        out.append(out[-1] * (1 - alpha) + v * alpha)
    for i in range(len(out) - 2, -1, -1):
        out[i] = out[i] * (1 - alpha) + out[i + 1] * alpha
    return [v / max(1e-12, np.linalg.norm(v)) for v in out]


class Timeline:
    def __init__(self, legs):
        self.legs = legs
        self.camera = Camera(legs)
        for leg in legs:
            leg["frames"] = leg_frames(leg)
            self._precompute_motion(leg)

    def _precompute_motion(self, leg):
        """Smoothed per-frame tangents + banking for one leg (deterministic,
        so test-frame extraction and full render agree)."""
        n = leg["frames"]
        # look-ahead window: ~10 km of travel, clamped to leg fraction
        window = max(0.015, min(0.09, 16.0 / max(leg["km"], 1.0)))
        raw, poss = [], []
        for i in range(n):
            prog = ease_cruise(i / (n - 1)) if n > 1 else 1.0
            raw.append(_chord_tangent(leg["path"], prog, window))
            poss.append(leg["path"].position(prog)[0])
        alpha = 0.45 if leg["mode"] == "flight" else 0.22
        tangents = _smooth_series(raw, alpha)
        # re-project smoothed tangents onto the local tangent plane
        clean = []
        for t, pos in zip(tangents, poss):
            t = t - pos * float(np.dot(t, pos))
            clean.append(t / max(1e-12, np.linalg.norm(t)))
        leg["_tangents"] = clean
        # banking from smoothed heading change per frame, low land gain
        gain = {"flight": 14.0, "train": 3.0}.get(leg["mode"], 4.0)
        cap = 1.0 if leg["mode"] == "flight" else 0.35
        banks = [0.0] * n
        for i in range(n):
            a = clean[max(0, i - 2)]; b = clean[min(n - 1, i + 2)]
            turn = float(np.dot(np.cross(a, b), poss[i]))
            banks[i] = max(-cap, min(cap, turn * gain))
        # smooth banking series too (scalar forward+backward)
        for _ in range(2):
            banks = [banks[0]] + [banks[i - 1] * 0.5 + banks[i] * 0.5
                                  for i in range(1, n)]
            banks = [banks[i] * 0.5 + banks[i + 1] * 0.5
                     for i in range(n - 1)] + [banks[-1]]
        leg["_banks"] = banks

    def _vehicle(self, leg, prog, frame_i):
        pos, alt, _ = leg["path"].position(prog)
        i = max(0, min(leg["frames"] - 1, frame_i))
        tangent = leg["_tangents"][i]
        bank = leg["_banks"][i]
        speed = math.sin(math.pi * max(0.0, min(1.0, prog))) ** 0.5
        # no vibration on road vehicles (v6 shake); train: faint slow sway
        bob = math.sin(frame_i * 0.35) * 0.4 * speed if leg["mode"] == "train" else 0.0
        if leg["mode"] == "flight":
            scale = 0.82 + min(0.55, alt * 2.6)
        else:
            scale = 1.0 + 0.05 * speed
        return {"pos": pos, "alt": alt, "tangent": tangent,
                "bank": bank, "bob": bob, "scale": scale}

    def frames(self):
        legs = self.legs
        # hook: far earth, slow rotate, punch in to first leg
        hook_n = 84
        start_c, first = vec(18, 60), legs[0]
        for i in range(hook_n):
            t = i / (hook_n - 1)
            if t < 0.55:
                c = slerp(start_c, vec(16, 72), ease_in_out(t / 0.55))
                R = 330 + 40 * ease_in_out(t / 0.55)
                yield dict(center=c, R=R, completed=[], leg=None, progress=0,
                           cum=0, hook=True, finale_t=None, vehicle=None)
            else:
                tt = (t - 0.55) / 0.45
                c, R = Camera.blend(vec(16, 72), 370, first["mid"], first["R"], tt)
                yield dict(center=c, R=R, completed=[], leg=None, progress=0,
                           cum=0, hook=False, finale_t=None, vehicle=None)
        cum, completed = 0.0, []
        for idx, leg in enumerate(legs):
            n = leg["frames"]
            for i in range(n):
                t = i / (n - 1) if n > 1 else 1.0
                prog = ease_cruise(t)
                vehicle = self._vehicle(leg, prog, i)
                center, R = self.camera.leg_frame(idx, t, vehicle["pos"])
                yield dict(center=center, R=R, completed=list(completed), leg=leg,
                           progress=prog, cum=cum + leg["km"] * prog,
                           hook=False, finale_t=None, vehicle=vehicle)
            cum += leg["km"]; completed.append(leg)
        # finale pull-out to full earth
        fin_n = 135
        last = legs[-1]
        for i in range(fin_n):
            t = i / (fin_n - 1)
            c, R = Camera.blend(last["mid"], last["R"], vec(22, 40), 430, min(1, t / 0.6))
            yield dict(center=c, R=R, completed=list(completed), leg=None, progress=0,
                       cum=cum, hook=False, finale_t=min(1, t / 0.75), vehicle=None)
