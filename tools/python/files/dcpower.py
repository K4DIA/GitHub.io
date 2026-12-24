#!/usr/bin/env python3
"""DC power planner for a portable station: runtime, voltage drop, wire gauge.

Three answers you need before you leave the house:

  runtime       how long the battery lasts at your average draw, counting only
                the part of its capacity you can really use for its chemistry
                (you do not get to drain lead acid to zero);
  voltage drop  what the power lead costs you: volts lost, volts left at the
                radio, and watts turned to heat, for a gauge, length and current
                (a drop that browns out the finals mid contact is a real field
                failure);
  minimum gauge the thinnest wire that keeps the drop under your limit.

    python dcpower.py
    python dcpower.py --ah 50 --load 6 --awg 10 --length 12
    python dcpower.py --ah 100 --chem AGM --load 22 --awg 8 --length 15 --max-drop 2

On a Mac or Linux, type python3 in place of python.

For --load use your AVERAGE current. A 100 W radio draws about 20 A on voice
peaks and 1 to 2 A on receive, so an hour of casual SSB averages 5 to 8 A.
For the voltage drop check, run it again with your PEAK transmit current,
because that is when the drop bites.

All from public formulas: the resistivity of copper, the AWG diameter rule,
and the round trip drop V = I x R. It needs nothing but Python.

Copyright (C) 2026 Tony "PapaDark" (K4DIA). https://k4dia.com
Free software under the GNU Affero General Public License, version 3 or later,
with no warranty. You are the control operator: your license and the rules
apply to everything your station sends.
"""

import argparse
import math

__version__ = "1.0"

# Usable share of rated capacity by chemistry (the depth of discharge you can
# take again and again without hurting the battery).
CHEM_USABLE = {
    "LiFePO4": 0.95, "Li-ion": 0.90, "AGM": 0.60, "Gel": 0.55, "Lead-acid": 0.50,
}
FT_PER_M = 3.280839895
RHO_CU = 0.0172            # copper resistivity, ohm*mm^2/m (20 C)


def awg_ohm_per_m(awg):
    """DC resistance of solid copper wire, ohms per meter, from the AWG rule."""
    d_mm = 0.127 * 92.0 ** ((36.0 - float(awg)) / 39.0)   # conductor diameter, mm
    area_mm2 = math.pi * (d_mm / 2.0) ** 2
    return RHO_CU / area_mm2


def dc_drop(load_a, length_ft, awg, v_nom):
    """Round trip DC drop over a power lead. length_ft is the ONE WAY run."""
    length_m = float(length_ft) / FT_PER_M
    r = awg_ohm_per_m(awg) * length_m * 2.0           # there and back
    vd = float(load_a) * r
    return {
        "r_ohm": r, "vdrop": vd,
        "pct": (100.0 * vd / v_nom) if v_nom else 0.0,
        "v_rig": v_nom - vd, "watts_lost": float(load_a) ** 2 * r,
    }


# Sizes people actually buy: 4/0 to 1/0, then the even gauges.
STD_AWG = [-3, -2, -1, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]


def min_awg(load_a, length_ft, v_nom, max_pct):
    """Thinnest standard AWG whose drop stays within max_pct. None if even 4/0
    cannot hold it: shorten the run or double up the conductors."""
    vmax = v_nom * float(max_pct) / 100.0
    best = None
    for awg in STD_AWG:              # thick to thin
        if dc_drop(load_a, length_ft, awg, v_nom)["vdrop"] <= vmax:
            best = awg
    return best


def awg_label(awg):
    return {-3: "4/0", -2: "3/0", -1: "2/0", 0: "1/0"}.get(awg, str(awg)) + " AWG"


def runtime_h(ah, usable_frac, load_a):
    if load_a <= 0:
        return float("inf")
    return (float(ah) * float(usable_frac)) / float(load_a)


def compute(ah=20.0, chem="LiFePO4", load_a=8.0, awg=12, length_ft=6.0,
            v_nom=13.2, max_pct=3.0):
    usable = CHEM_USABLE.get(chem, 0.9)
    d = dc_drop(load_a, length_ft, awg, v_nom)
    rt = runtime_h(ah, usable, load_a)
    ma = min_awg(load_a, length_ft, v_nom, max_pct)
    warn = []
    if d["v_rig"] < 11.5:
        warn.append("Voltage at the radio is under 11.5 V. The finals may fold back, or the radio may reset on transmit.")
    if d["pct"] > max_pct:
        warn.append("The drop of %.1f%% is over your %g%% limit. Use " % (d["pct"], max_pct)
                    + (awg_label(ma) if ma is not None else "heavier wire or a shorter run") + ".")
    if rt == float("inf"):
        hm = "no load"
    else:
        mins = int(round(rt * 60))
        hm = "%d h %02d m" % (mins // 60, mins % 60)
    return {
        "battery": {"ah": float(ah), "chem": chem, "usable_frac": usable,
                    "usable_ah": round(float(ah) * usable, 1)},
        "load_a": float(load_a), "v_nom": float(v_nom),
        "runtime_h": None if rt == float("inf") else round(rt, 2),
        "runtime_hm": hm,
        "wire": {"awg": awg, "length_ft": float(length_ft),
                 "vdrop": round(d["vdrop"], 3), "pct": round(d["pct"], 2),
                 "v_rig": round(d["v_rig"], 2), "watts_lost": round(d["watts_lost"], 1)},
        "max_pct": float(max_pct),
        "min_awg": ma, "min_awg_label": (awg_label(ma) if ma is not None else None),
        "warnings": warn,
    }


def _fmt(d):
    b = d["battery"]; w = d["wire"]
    print("DC power plan")
    print("  Battery      : %g Ah %s, of which %.1f Ah is usable" % (b["ah"], b["chem"], b["usable_ah"]))
    print("  Load         : %.1f A average at %.1f V" % (d["load_a"], d["v_nom"]))
    print("  Runtime      : %s" % d["runtime_hm"])
    print()
    print("  Power lead   : %s, %g ft one way" % (awg_label(w["awg"]), w["length_ft"]))
    print("  Voltage drop : %.3f V (%.1f%%), leaving %.2f V at the radio" % (w["vdrop"], w["pct"], w["v_rig"]))
    print("  Lost as heat : %.1f W" % w["watts_lost"])
    print("  Thinnest wire that keeps the drop under %g%%: %s"
          % (d["max_pct"], d["min_awg_label"] or "heavier than 4/0, so shorten the run"))
    print("  (That is for voltage drop alone. The wire and its fuse must also be rated")
    print("  to carry the current.)")
    for x in d["warnings"]:
        print()
        print("  WARNING: " + x)


def main():
    ap = argparse.ArgumentParser(
        description="Battery runtime, DC voltage drop and wire gauge for a portable station.",
        epilog="Example: python dcpower.py --ah 50 --load 6 --awg 10 --length 12")
    ap.add_argument("--ah", type=float, default=20.0, help="battery capacity, amp hours (default 20)")
    ap.add_argument("--chem", default="LiFePO4", choices=list(CHEM_USABLE), help="battery chemistry (default LiFePO4)")
    ap.add_argument("--load", type=float, default=8.0, help="average current draw, amps (default 8)")
    ap.add_argument("--awg", type=int, default=12, help="power lead gauge, AWG (default 12; use 0, -1, -2, -3 for 1/0 to 4/0)")
    ap.add_argument("--length", type=float, default=6.0, help="one way length of the power lead, feet (default 6)")
    ap.add_argument("--volts", type=float, default=13.2, help="battery voltage (default 13.2)")
    ap.add_argument("--max-drop", type=float, default=3.0, help="largest drop you will accept, percent (default 3)")
    ap.add_argument("--version", action="version", version="dcpower " + __version__)
    a = ap.parse_args()
    if a.ah <= 0 or a.volts <= 0 or a.length < 0 or a.load < 0 or a.max_drop <= 0:
        ap.error("capacity, voltage and the drop limit must be above zero; load and length cannot be negative")
    if not -3 <= a.awg <= 40:
        ap.error("--awg must be between -3 (4/0) and 40")
    _fmt(compute(a.ah, a.chem, a.load, a.awg, a.length, a.volts, a.max_drop))


if __name__ == "__main__":
    main()
