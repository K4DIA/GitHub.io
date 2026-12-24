#!/usr/bin/env python3
"""RF exposure check for an amateur station (FCC OET Bulletin 65, 47 CFR 1.1310).

Every US amateur station has to evaluate its RF exposure. Give this your power,
frequency, antenna gain and mode, and it works out the Maximum Permissible
Exposure (MPE) limit at that frequency, how far people need to be from the
antenna, and whether a given distance passes for the general public. It runs
offline and needs nothing but Python.

    python rfexposure.py 100 14.2
    python rfexposure.py 100 14.2 --mode FT8 --gain 6 --distance 8
    python rfexposure.py 50 146.52 --mode FM --tx 0.3 --distance 3
    python rfexposure.py 1500 28.4 --worst-case

On a Mac or Linux, type python3 in place of python.

Method (the usual amateur estimate, OET 65 Edition 97-01):

    power density  S = P_avg * G * F / (4 * pi * R^2)

P_avg is the time averaged power, G the antenna gain as a plain ratio, R the
distance, and F allows for the ground reflecting the signal back up. F is 2.56
by default, the figure OET 65 takes from the EPA for a typical ground (field
strength times 1.6). Use --worst-case for F = 4, which assumes a perfect
reflection, or --no-ground for F = 1, free space. Setting S equal to the MPE
limit and solving for R gives the minimum distance.

This is an estimate for planning, not a measurement. Close to the antenna, and
around metal that re-radiates, the real field can differ a good deal. When in
doubt, keep people farther away.

Copyright (C) 2026 Tony "PapaDark" (K4DIA). https://k4dia.com
Free software under the GNU Affero General Public License, version 3 or later,
with no warranty. You are the control operator: your license and the rules
apply to everything your station sends.
"""

import argparse
import math
import sys

__version__ = "1.0"

# Duty factor by mode: the share of key-down time spent at full (peak) power.
# Conservative values in wide amateur use (ARRL RF exposure guidance).
MODE_DUTY = {
    "SSB": 0.2, "SSB-proc": 0.5, "CW": 0.4, "AM": 0.5, "FM": 1.0,
    "FT8": 1.0, "JS8": 1.0, "RTTY": 1.0, "PSK31": 1.0, "Digital": 1.0,
}

# The FCC table of limits runs from 0.3 MHz to 100 GHz.
F_MIN_MHZ, F_MAX_MHZ = 0.3, 100000.0


def mpe_s(f_mhz, controlled):
    """MPE power density limit in mW/cm^2 at frequency f (MHz).
    controlled=True is occupational/controlled; False is the general public."""
    f = float(f_mhz)
    if controlled:
        if f < 3.0:    return 100.0
        if f < 30.0:   return 900.0 / (f * f)
        if f < 300.0:  return 1.0
        if f < 1500.0: return f / 300.0
        return 5.0
    else:
        if f < 1.34:   return 100.0
        if f < 30.0:   return 180.0 / (f * f)
        if f < 300.0:  return 0.2
        if f < 1500.0: return f / 1500.0
        return 1.0


def _numeric_gain(gain_dbi):
    return 10.0 ** (float(gain_dbi) / 10.0)


def safe_distance_m(p_avg_w, gain_dbi, f_mhz, controlled, reflect=2.56):
    """Minimum compliant distance (meters), where S falls to the MPE limit."""
    s = mpe_s(f_mhz, controlled)                       # mW/cm^2
    g = _numeric_gain(gain_dbi)
    p_mw = float(p_avg_w) * 1000.0
    if s <= 0 or p_mw <= 0:
        return 0.0
    r_cm = math.sqrt(p_mw * g * reflect / (4.0 * math.pi * s))
    return r_cm / 100.0


def predict_s(p_avg_w, gain_dbi, f_mhz, dist_m, reflect=2.56):
    """Estimated power density (mW/cm^2) at dist_m meters."""
    g = _numeric_gain(gain_dbi)
    r_cm = float(dist_m) * 100.0
    if r_cm <= 0:
        return float("inf")
    return (float(p_avg_w) * 1000.0) * g * reflect / (4.0 * math.pi * r_cm * r_cm)


def compute(power_w, f_mhz, gain_dbi=2.15, mode="SSB", duty=None,
            tx_fraction=0.5, distance_m=None, reflect=2.56):
    """The whole evaluation as a dictionary. `duty` overrides the mode factor."""
    mode_duty = duty if duty is not None else MODE_DUTY.get(mode, 1.0)
    tx = max(0.0, min(1.0, float(tx_fraction)))
    p_avg = float(power_w) * float(mode_duty) * tx

    out = {
        "power_w": float(power_w), "f_mhz": float(f_mhz), "gain_dbi": float(gain_dbi),
        "mode": mode, "mode_duty": mode_duty, "tx_fraction": tx,
        "avg_power_w": round(p_avg, 2), "reflect": float(reflect),
    }
    for cat, controlled in (("controlled", True), ("uncontrolled", False)):
        d_m = safe_distance_m(p_avg, gain_dbi, f_mhz, controlled, reflect)
        out[cat] = {
            "mpe_mw_cm2": round(mpe_s(f_mhz, controlled), 4),
            "distance_m": round(d_m, 2), "distance_ft": round(d_m * 3.28084, 1),
        }
    if distance_m is not None and float(distance_m) > 0:
        s = predict_s(p_avg, gain_dbi, f_mhz, distance_m, reflect)
        unc = mpe_s(f_mhz, False)
        out["at_distance"] = {
            "distance_m": float(distance_m),
            "s_mw_cm2": round(s, 4),
            "pct_of_public_mpe": round(100.0 * s / unc, 1) if unc else None,
            "public_pass": bool(s <= unc),
        }
    return out


def _fmt(d):
    ground = {1.0: "free space, no ground reflection", 2.56: "typical ground reflection, x2.56",
              4.0: "worst case ground reflection, x4"}.get(d["reflect"], "reflection x%g" % d["reflect"])
    print("RF exposure estimate (FCC OET 65)")
    print("  Station   : %g W PEP on %.3f MHz, antenna gain %g dBi"
          % (d["power_w"], d["f_mhz"], d["gain_dbi"]))
    print("  Operating : %s (duty %g), transmitting %d%% of the time"
          % (d["mode"], d["mode_duty"], round(d["tx_fraction"] * 100)))
    print("  Average   : %.1f W, %s" % (d["avg_power_w"], ground))
    print()
    for cat in ("uncontrolled", "controlled"):
        c = d[cat]
        label = "General public (uncontrolled)" if cat == "uncontrolled" else "You and your household (controlled)"
        print("  %-36s limit %8g mW/cm2   keep at least %.2f m (%.1f ft) away"
              % (label, c["mpe_mw_cm2"], c["distance_m"], c["distance_ft"]))
    if "at_distance" in d:
        a = d["at_distance"]
        verdict = "PASS" if a["public_pass"] else "OVER THE LIMIT"
        print()
        print("  At %.2f m: %g mW/cm2, which is %g%% of the public limit: %s"
              % (a["distance_m"], a["s_mw_cm2"], a["pct_of_public_mpe"], verdict))
    print()
    print("  An estimate for planning, not a measurement. When unsure, add distance.")


def main():
    ap = argparse.ArgumentParser(
        description="RF exposure (MPE) estimate for an amateur station, by FCC OET Bulletin 65.",
        epilog="Example: python rfexposure.py 100 14.2 --mode FT8 --gain 6 --distance 8")
    ap.add_argument("power_w", type=float, help="transmitter power, watts PEP")
    ap.add_argument("freq_mhz", type=float, help="operating frequency, MHz")
    ap.add_argument("--gain", type=float, default=2.15, help="antenna gain in dBi (default 2.15, a dipole)")
    ap.add_argument("--mode", default="SSB", choices=list(MODE_DUTY), help="mode, which sets the duty factor (default SSB)")
    ap.add_argument("--duty", type=float, default=None, help="set the duty factor yourself, 0 to 1")
    ap.add_argument("--tx", type=float, default=0.5,
                    help="share of the time you are transmitting, 0 to 1 (default 0.5: equal time talking and listening)")
    ap.add_argument("--distance", type=float, default=None, help="distance to the nearest person, meters (adds a pass or fail)")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--no-ground", action="store_true", help="free space: leave out the ground reflection")
    g.add_argument("--worst-case", action="store_true", help="assume a perfect ground reflection (x4 in place of x2.56)")
    ap.add_argument("--version", action="version", version="rfexposure " + __version__)
    a = ap.parse_args()
    if a.power_w < 0:
        ap.error("power cannot be negative")
    if not F_MIN_MHZ <= a.freq_mhz <= F_MAX_MHZ:
        ap.error("the FCC limits cover 0.3 MHz to 100000 MHz; %g MHz is outside them" % a.freq_mhz)
    if a.duty is not None and not 0 <= a.duty <= 1:
        ap.error("--duty must be between 0 and 1")
    if not 0 <= a.tx <= 1:
        ap.error("--tx must be between 0 and 1")
    reflect = 1.0 if a.no_ground else 4.0 if a.worst_case else 2.56
    _fmt(compute(a.power_w, a.freq_mhz, a.gain, a.mode, a.duty, a.tx, a.distance, reflect))


if __name__ == "__main__":
    main()
