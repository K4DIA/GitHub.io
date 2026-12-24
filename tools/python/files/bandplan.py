#!/usr/bin/env python3
"""US amateur band plan and license privileges (FCC Part 97).

The question before you key up: am I allowed to transmit HERE, in THIS mode, at
what power, with my license class? Give it a frequency and it names the band
and sub band, shows which modes each class may use there, the power limit, and
what operators actually use that spot for. Tell it your class and it answers
for you, and if you are outside your privileges it points to the nearest
frequency in that band you can use. Give it a band and it lays out the whole
band.

    python bandplan.py 14.230 --class general
    python bandplan.py 7.120 --class tech --mode ssb
    python bandplan.py 5.357 --class general
    python bandplan.py 40m --class general        the whole band, edge to edge
    python bandplan.py 3.560 --class extra --json

On a Mac or Linux, type python3 in place of python.

Set MY_CLASS in your environment (tech, general, advanced, extra or novice) and
you can leave --class off.

The privilege table is built from the rules themselves: 47 CFR 97.301 (bands
by class), 97.305 (emission types), 97.307 and 97.313 (standards and power).
The 60 m entries follow the rules that took effect February 13, 2026. The
"used for" lines come from the ARRL band plan, the voluntary agreement on
where each kind of signal goes, and from the dial frequencies where FT8
activity is found.

What it does not cover: the 2200 m and 630 m bands, 219 to 220 MHz, the bands
above 23 cm, and local limits such as the power caps near some military sites.
Rules change. This is a guide, and Part 97 is the authority. It needs nothing
but Python.

Copyright (C) 2026 Tony "PapaDark" (K4DIA). https://k4dia.com
Free software under the GNU Affero General Public License, version 3 or later,
with no warranty. You are the control operator: your license and the rules
apply to everything your station sends.
"""

import argparse
import json
import os

__version__ = "1.0"

# Mode groups the operator cares about. CW is permitted on every amateur
# frequency; DATA (RTTY and digital) only in the CW and data sub bands; PHONE
# and IMAGE only in the phone sub bands.
CW = frozenset({"CW"})
CWD = frozenset({"CW", "DATA"})
PH = frozenset({"CW", "PHONE", "IMAGE"})           # phone sub band (CW yes, data no)
SSB = frozenset({"CW", "PHONE"})                   # Novice and Technician, 28.3 to 28.5: CW and SSB voice only
ALL = frozenset({"CW", "DATA", "PHONE", "IMAGE"})
SIXTY = frozenset({"CW", "DATA", "PHONE"})         # 60 m: phone, RTTY, data and CW

CLASSES = ("N", "T", "G", "A", "E")                 # Novice, Technician, General, Advanced, Extra
_CLASS_NAME = {"N": "Novice", "T": "Technician", "G": "General", "A": "Advanced", "E": "Extra"}
_CLASS_ALIAS = {"technician": "T", "tech": "T", "t": "T", "general": "G", "g": "G",
                "advanced": "A", "adv": "A", "a": "A", "amateur extra": "E",
                "extra": "E", "e": "E", "novice": "N", "n": "N",
                "technician plus": "T", "tech plus": "T"}

# Bands (name, low edge, high edge) in MHz: for naming a frequency and for
# bounding the search for the nearest usable one.
BANDS = [("160m", 1.800, 2.000), ("80m", 3.500, 4.000), ("60m", 5.3305, 5.4064),
         ("40m", 7.000, 7.300), ("30m", 10.100, 10.150), ("20m", 14.000, 14.350),
         ("17m", 18.068, 18.168), ("15m", 21.000, 21.450), ("12m", 24.890, 24.990),
         ("10m", 28.000, 29.700), ("6m", 50.000, 54.000), ("2m", 144.000, 148.000),
         ("1.25m", 222.000, 225.000), ("70cm", 420.000, 450.000),
         ("33cm", 902.000, 928.000), ("23cm", 1240.000, 1300.000)]


def _expand(perclass):
    """{'GAE': CWD, 'T': CW} becomes {'G':CWD,'A':CWD,'E':CWD,'T':CW}."""
    out = {}
    for key, modes in perclass.items():
        for c in key:
            out[c] = frozenset(modes)
    return out


def _seg(lo, hi, perclass, max_w=1500, note=None, unit="PEP"):
    return {"lo": lo, "hi": hi, "by_class": _expand(perclass), "max_w": max_w,
            "unit": unit, "note": note}


_SECONDARY = "Amateurs are secondary on 60 m: do not interfere with other services, and give way to them."
_ERP = "ERP is transmitter PEP times antenna gain over a dipole, so 100 W into a dipole is 100 W ERP."


def _chan60(center_khz):
    """One of the four 60 m channels: 1.5 kHz below the center (the USB dial
    frequency) up to 1.4 kHz above it."""
    lo = round((center_khz - 1.5) / 1000.0, 4)
    hi = round((center_khz + 1.4) / 1000.0, 4)
    return _seg(lo, hi, {"GAE": SIXTY}, max_w=100, unit="ERP",
                note="60 m channel centered on %.1f kHz. USB voice and data: set the dial to %.1f kHz. "
                     "CW: transmit on %.1f kHz. One signal on the channel at a time, no wider than 2.8 kHz. "
                     % (center_khz, center_khz - 1.5, center_khz) + _ERP + " " + _SECONDARY)


# The privilege table. A class missing from a segment has NO privileges there.
SEGMENTS = [
    # 160 m: General and up, all modes.
    _seg(1.800, 2.000, {"GAE": ALL}),
    # 80 m
    _seg(3.500, 3.525, {"E": CWD}),
    _seg(3.525, 3.600, {"GAE": CWD, "NT": CW}),
    _seg(3.600, 3.700, {"E": PH}),
    _seg(3.700, 3.800, {"AE": PH}),
    _seg(3.800, 4.000, {"GAE": PH}),
    # 60 m, by the rules in force since February 13, 2026: four channels at
    # 100 W ERP and one 15 kHz segment at 9.15 W ERP. General and up.
    _chan60(5332.0),
    _chan60(5348.0),
    _seg(5.3515, 5.3665, {"GAE": SIXTY}, max_w=9.15, unit="ERP",
         note="60 m, 5351.5 to 5366.5 kHz: 9.15 W ERP at most (about 15 W EIRP), no wider than 2.8 kHz. "
              "On USB keep the dial at or below 5363.7 kHz so the whole signal stays inside. "
              "The old 100 W channel at 5357.0 kHz is now part of this segment at the lower power. "
              + _ERP + " " + _SECONDARY),
    _chan60(5373.0),
    _chan60(5405.0),
    # 40 m
    _seg(7.000, 7.025, {"E": CWD}),
    _seg(7.025, 7.125, {"GAE": CWD, "NT": CW}),
    _seg(7.125, 7.175, {"AE": PH}),
    _seg(7.175, 7.300, {"GAE": PH}),
    # 30 m: CW and data only, 200 W PEP.
    _seg(10.100, 10.150, {"GAE": CWD}, max_w=200),
    # 20 m
    _seg(14.000, 14.025, {"E": CWD}),
    _seg(14.025, 14.150, {"GAE": CWD}),
    _seg(14.150, 14.175, {"E": PH}),
    _seg(14.175, 14.225, {"AE": PH}),
    _seg(14.225, 14.350, {"GAE": PH}),
    # 17 m
    _seg(18.068, 18.110, {"GAE": CWD}),
    _seg(18.110, 18.168, {"GAE": PH}),
    # 15 m
    _seg(21.000, 21.025, {"E": CWD}),
    _seg(21.025, 21.200, {"GAE": CWD, "NT": CW}),
    _seg(21.200, 21.225, {"E": PH}),
    _seg(21.225, 21.275, {"AE": PH}),
    _seg(21.275, 21.450, {"GAE": PH}),
    # 12 m
    _seg(24.890, 24.930, {"GAE": CWD}),
    _seg(24.930, 24.990, {"GAE": PH}),
    # 10 m: Novice and Technician get CW and data on 28.0 to 28.3, and CW and
    # SSB voice (no AM, FM or image) on 28.3 to 28.5, at 200 W.
    _seg(28.000, 28.300, {"NTGAE": CWD}),
    _seg(28.300, 28.500, {"GAE": PH, "NT": SSB}),
    _seg(28.500, 29.700, {"GAE": PH}),
    # 6 m and up: Technician and above, all modes (CW only at the very bottom
    # of 6 m and 2 m). Novice has 222 to 225 MHz and 1270 to 1295 MHz.
    _seg(50.000, 50.100, {"TGAE": CW}),
    _seg(50.100, 54.000, {"TGAE": ALL}),
    _seg(144.000, 144.100, {"TGAE": CW}),
    _seg(144.100, 148.000, {"TGAE": ALL}),
    _seg(222.000, 225.000, {"NTGAE": ALL}),
    _seg(420.000, 430.000, {"TGAE": ALL},
         note="420 to 430 MHz is closed to amateurs north of Line A, the line that runs near the Canadian border."),
    _seg(430.000, 450.000, {"TGAE": ALL}),
    _seg(902.000, 928.000, {"TGAE": ALL}),
    _seg(1240.000, 1270.000, {"TGAE": ALL}),
    _seg(1270.000, 1295.000, {"NTGAE": ALL}),
    _seg(1295.000, 1300.000, {"TGAE": ALL}),
]

# What operators actually do where. Part 97 above says what is legal. The
# ARRL band plan (arrl.org/band-plan) is the voluntary agreement on where each
# kind of signal goes, and almost everyone keeps to it. Ranges are (lo, hi, use).
# A single frequency has lo == hi and counts within SPOT_KHZ of it. FT8 lines
# are the default dial frequencies in WSJT-X, where FT8 activity is found.
SPOT_KHZ = 3.0
PRACTICE = [
    (1.800, 1.810, "Digital modes"), (1.810, 1.810, "CW QRP"), (1.840, 1.840, "FT8"),
    (1.800, 1.843, "CW"), (1.843, 2.000, "SSB, SSTV and other wide modes"),
    (1.910, 1.910, "SSB QRP"), (1.995, 2.000, "Experimental"), (1.999, 2.000, "Beacons"),
    (3.570, 3.600, "RTTY and data"), (3.573, 3.573, "FT8"), (3.590, 3.590, "RTTY and data DX"),
    (3.790, 3.800, "DX window"), (3.845, 3.845, "SSTV"), (3.885, 3.885, "AM calling frequency"),
    (5.357, 5.357, "FT8"),
    (7.040, 7.040, "RTTY and data DX"), (7.074, 7.074, "FT8"), (7.080, 7.125, "RTTY and data"),
    (7.171, 7.171, "SSTV"), (7.290, 7.290, "AM calling frequency"),
    (10.130, 10.140, "RTTY"), (10.136, 10.136, "FT8"), (10.140, 10.150, "Packet"),
    (14.070, 14.095, "RTTY and digital"), (14.074, 14.074, "FT8"), (14.095, 14.0995, "Packet"),
    (14.100, 14.100, "NCDXF beacons: keep clear"), (14.1005, 14.112, "Packet"),
    (14.230, 14.230, "SSTV"), (14.286, 14.286, "AM calling frequency"),
    (18.100, 18.100, "FT8"), (18.100, 18.105, "RTTY"), (18.105, 18.110, "Packet"),
    (21.070, 21.110, "RTTY and data"), (21.074, 21.074, "FT8"), (21.340, 21.340, "SSTV"),
    (24.915, 24.915, "FT8"), (24.920, 24.925, "RTTY"), (24.925, 24.930, "Packet"),
    (28.000, 28.070, "CW"), (28.070, 28.150, "RTTY"), (28.074, 28.074, "FT8"),
    (28.150, 28.190, "CW"), (28.200, 28.300, "Beacons"), (28.300, 29.300, "Phone"),
    (28.680, 28.680, "SSTV"), (29.000, 29.200, "AM"), (29.300, 29.510, "Satellites"),
    (29.520, 29.590, "Repeater inputs"), (29.600, 29.600, "FM simplex calling"),
    (29.610, 29.700, "Repeater outputs"),
    (50.000, 50.100, "CW and beacons"), (50.060, 50.080, "Beacons"), (50.100, 50.300, "SSB and CW"),
    (50.100, 50.125, "DX window"), (50.125, 50.125, "SSB calling"), (50.300, 50.600, "All modes"),
    (50.313, 50.313, "FT8"), (50.600, 50.800, "Non-voice (data)"), (50.620, 50.620, "Packet calling"),
    (50.800, 51.000, "Radio remote control"), (51.000, 51.100, "Pacific DX window"),
    (51.120, 51.480, "Repeater inputs"), (51.500, 51.600, "Simplex"), (51.620, 51.980, "Repeater outputs"),
    (52.000, 52.480, "Repeater inputs"), (52.500, 52.980, "Repeater outputs"),
    (52.525, 52.525, "Primary FM simplex"), (52.540, 52.540, "Secondary FM simplex"),
    (53.000, 53.480, "Repeater inputs"), (53.500, 53.980, "Repeater outputs"),
    (144.000, 144.050, "EME (CW)"), (144.050, 144.100, "CW and weak signal"),
    (144.100, 144.200, "EME and weak-signal SSB"), (144.174, 144.174, "FT8"),
    (144.200, 144.200, "SSB national calling frequency"), (144.200, 144.275, "SSB"),
    (144.275, 144.300, "Beacons"), (144.300, 144.500, "Satellites"), (144.500, 144.600, "Linear translator inputs"),
    (144.600, 144.900, "FM repeater inputs"), (144.900, 145.100, "Weak signal and FM simplex (packet on 145.01 to 145.09)"),
    (145.100, 145.200, "Linear translator outputs"), (145.200, 145.500, "FM repeater outputs"),
    (145.500, 145.800, "Experimental"), (145.800, 146.000, "Satellites only"),
    (146.010, 146.370, "Repeater inputs"), (146.400, 146.580, "FM simplex"),
    (146.520, 146.520, "National simplex calling frequency"), (146.610, 146.970, "Repeater outputs"),
    (147.000, 147.390, "Repeater outputs"), (147.420, 147.570, "FM simplex"), (147.600, 147.990, "Repeater inputs"),
    (222.000, 222.150, "Weak signal"), (222.100, 222.100, "SSB and CW calling"),
    (222.150, 222.250, "Local option"), (222.250, 223.380, "Repeater inputs"), (223.400, 223.520, "FM simplex"),
    (223.520, 223.640, "Digital and packet"), (223.640, 223.700, "Links and control"),
    (223.710, 223.850, "Local option"), (223.850, 224.980, "Repeater outputs"),
    (420.000, 432.000, "ATV and links"), (432.000, 432.070, "EME"), (432.070, 432.100, "Weak-signal CW"),
    (432.100, 432.100, "70 cm calling frequency"), (432.100, 432.300, "Weak signal, mixed modes"),
    (432.300, 432.400, "Beacons"), (432.400, 433.000, "Weak signal, mixed modes"),
    (433.000, 435.000, "Repeater links"), (435.000, 438.000, "Satellites only"),
    (438.000, 444.000, "ATV and repeater links"), (442.000, 445.000, "Repeaters (local option)"),
    (445.000, 447.000, "Links, repeaters and simplex"), (446.000, 446.000, "National simplex frequency"),
    (447.000, 450.000, "Repeaters (local option)"),
]


def practice(f):
    """What operators use this frequency for, by the ARRL band plan: the
    narrowest range that covers it, and any spot frequency within a few kHz."""
    lanes, spots = [], []
    for lo, hi, use in PRACTICE:
        if lo == hi:
            d = abs(f - lo) * 1000
            if d <= SPOT_KHZ:
                spots.append({"freq": lo, "use": use, "off_khz": round(d, 1)})
        elif lo <= f < hi:
            lanes.append((hi - lo, use))
    lane = min(lanes)[1] if lanes else None
    if lane is None:
        seg = _seg_for(f)
        if seg and seg["unit"] == "PEP":
            modes = set().union(*seg["by_class"].values())
            if "PHONE" in modes and f < 30:
                lane = "Phone (SSB voice)"
            elif modes <= CWD and f < 30:
                lane = "CW (data keeps to its own windows)"
    return {"use": lane, "spots": sorted(spots, key=lambda s: s["off_khz"])}


_MODE_ALIAS = {
    "cw": "CW", "usb": "PHONE", "lsb": "PHONE", "ssb": "PHONE", "am": "PHONE",
    "fm": "PHONE", "phone": "PHONE", "voice": "PHONE", "dv": "PHONE",
    "rtty": "DATA", "psk": "DATA", "psk31": "DATA", "ft8": "DATA", "ft4": "DATA",
    "js8": "DATA", "data": "DATA", "digital": "DATA", "dig": "DATA", "packet": "DATA",
    "sstv": "IMAGE", "image": "IMAGE", "fax": "IMAGE", "ft8/js8": "DATA",
}


# Voice modes a Novice or Technician may NOT use on 28.3 to 28.5 MHz, where
# only single sideband phone is allowed.
_NOT_SSB = {"am", "fm", "dv"}


def norm_class(c):
    return _CLASS_ALIAS.get(str(c or "").strip().lower())


def norm_mode(m):
    return _MODE_ALIAS.get(str(m or "").strip().lower())


def band_for(f):
    for name, lo, hi in BANDS:
        if lo <= f <= hi:
            return name, lo, hi
    return None, None, None


def band_by_name(text):
    """'40m', '40 M' or '70cm' gives that band's (name, lo, hi), else None."""
    t = str(text or "").strip().lower().replace(" ", "")
    for name, lo, hi in BANDS:
        if t == name:
            return name, lo, hi
    return None


def _seg_for(f):
    for s in SEGMENTS:
        if s["lo"] <= f < s["hi"]:
            return s
    # the very top edge of a band or channel
    for s in SEGMENTS:
        if s["lo"] <= f <= s["hi"]:
            return s
    return None


def _max_power(seg, cls, f):
    mw = seg["max_w"]
    if cls in ("N", "T") and f < 30.0:              # Novice and Technician on HF: 200 W PEP
        mw = min(mw, 200)
    if cls == "N" and 222.0 <= f <= 225.0:          # Novice on 1.25 m: 25 W PEP
        mw = min(mw, 25)
    if cls == "N" and 1270.0 <= f <= 1295.0:        # Novice on 23 cm: 5 W PEP
        mw = min(mw, 5)
    return mw


def _nearest_allowed(f, cls, band_lo, band_hi):
    """Closest frequency within the same band where `cls` may transmit."""
    best = None
    for s in SEGMENTS:
        if s["hi"] < band_lo or s["lo"] > band_hi:
            continue
        if cls not in s["by_class"]:
            continue
        pt = min(max(f, s["lo"]), s["hi"])          # closest point of this segment to f
        d = abs(pt - f)
        if best is None or d < best[0]:
            best = (d, pt, s)
    if not best:
        return None
    _d, pt, s = best
    return {"freq": round(pt, 4), "modes": sorted(s["by_class"][cls])}


def lookup(freq_mhz, cls=None, mode=None):
    f = float(freq_mhz)
    cls = norm_class(cls)
    raw_mode = str(mode or "").strip().lower()
    want = norm_mode(mode)
    band, blo, bhi = band_for(f)
    out = {"freq": f, "band": band, "in_band": band is not None,
           "class": cls, "class_name": _CLASS_NAME.get(cls),
           "mode": want, "notes": []}
    if band is None:
        out["allowed"] = False
        out["notes"].append("Not inside a US amateur band. Do not transmit here.")
        return out
    seg = _seg_for(f)
    out["segment"] = {"lo": seg["lo"], "hi": seg["hi"]} if seg else None
    out["practice"] = practice(f)
    out["by_class"] = {c: sorted(seg["by_class"][c]) if seg and c in seg["by_class"] else []
                       for c in CLASSES}
    if seg is None:
        # Inside the band's outer edges but between its channels (60 m).
        out["allowed"] = False
        out["nearest"] = _nearest_allowed(f, cls or "E", blo, bhi)
        out["notes"].append("%s MHz falls between the 60 m channels. Nobody may transmit here." % _mhz(f))
        return out
    if seg["note"]:
        out["notes"].append(seg["note"])
    out["limit_w"] = seg["max_w"]
    out["power_unit"] = seg["unit"]
    if not cls:
        out["notes"].append("Give your license class with --class for a yes or no answer of your own.")
        out["allowed"] = None
        return out
    my = sorted(seg["by_class"].get(cls, set()))
    out["your_modes"] = my
    out["allowed"] = bool(my)
    out["max_power_w"] = _max_power(seg, cls, f) if my else None
    if not my:
        out["nearest"] = _nearest_allowed(f, cls, blo, bhi)
        out["notes"].append("%s has no privileges at %s MHz." % (_CLASS_NAME[cls], _mhz(f)))
        return out
    ssb_only = seg["by_class"][cls] == SSB
    if ssb_only:
        out["notes"].append("%s phone here is single sideband only: no AM, FM or image." % _CLASS_NAME[cls])
    if want:
        out["mode_ok"] = want in seg["by_class"][cls] and not (ssb_only and raw_mode in _NOT_SSB)
        if not out["mode_ok"]:
            if ssb_only and raw_mode in _NOT_SSB:
                pass                                 # the note above already says why
            elif want == "DATA" and "CW" in my:
                out["notes"].append("Data (RTTY and digital) is not allowed in this sub band. "
                                    "Use a CW and data sub band.")
            elif want == "PHONE":
                out["notes"].append("Phone is not allowed in this sub band. "
                                    "Move up to the phone segment.")
            else:
                out["notes"].append("%s is not permitted for %s here." % (want.title(), _CLASS_NAME[cls]))
    return out


def band_map(freq_mhz, cls=None):
    """The band a frequency sits in and every privilege segment across it.

    For drawing or listing the whole band at once: where CW and data end and
    phone begins, and which stretches this license class may use. Outside the
    amateur bands it returns the edges of the gap the frequency is in.
    """
    f = float(freq_mhz)
    cls = norm_class(cls)
    band, blo, bhi = band_for(f)
    out = {"freq": f, "band": band, "in_band": band is not None,
           "class": cls, "class_name": _CLASS_NAME.get(cls), "segments": []}
    if band is None:
        out["gap"] = {"lo": max((hi for _n, _lo, hi in BANDS if hi < f), default=None),
                      "hi": min((lo for _n, lo, _hi in BANDS if lo > f), default=None)}
        return out
    out["lo"], out["hi"] = blo, bhi
    for s in SEGMENTS:
        if s["hi"] <= blo or s["lo"] >= bhi:
            continue
        by = s["by_class"]
        modes = set()
        for m in by.values():
            modes |= m
        out["segments"].append({
            "lo": s["lo"], "hi": s["hi"],
            "modes": sorted(modes),                       # what anyone may use here
            "classes": "".join(c for c in CLASSES if c in by),
            "yours": sorted(by.get(cls, ())) if cls else None,
            "max_w": _max_power(s, cls, s["lo"]) if cls else s["max_w"],
            "power_unit": s["unit"],
            "note": s["note"],
        })
    return out


# Command line

def _mhz(x):
    """7.0 as '7.000', 5.3305 as '5.3305': three decimals, four when needed."""
    t = "%.4f" % x
    return t[:-1] if t.endswith("0") else t


def _wrap(text, indent="  ", width=78):
    import textwrap
    return "\n".join(textwrap.wrap(text, width=width, initial_indent=indent,
                                   subsequent_indent=indent + "  "))


def _fmt(r):
    print("\n=== Band plan and privileges, %s MHz ===" % _mhz(r["freq"]))
    if not r["in_band"]:
        print("  NOT a US amateur band. Do not transmit here.")
        return
    seg = r.get("segment")
    if seg:
        print("  Band: %s   Sub band: %s to %s MHz" % (r["band"], _mhz(seg["lo"]), _mhz(seg["hi"])))
    else:
        print("  Band: %s" % r["band"])
    pr = r.get("practice") or {}
    if pr.get("use"):
        print("  Used for: %s (ARRL band plan)" % pr["use"])
    for sp in pr.get("spots") or []:
        print("  Near %s MHz: %s" % (_mhz(sp["freq"]), sp["use"]))
    if seg:
        print("  Limit here: %g W %s" % (r["limit_w"], r["power_unit"]))
        print("  Privileges here by class:")
        for c in CLASSES:
            m = r["by_class"].get(c) or []
            print("    %-11s: %s" % (_CLASS_NAME[c], ", ".join(m) if m else "none"))
    if r.get("class") and seg:
        if r["allowed"]:
            print("\n  YOU (%s): allowed. %s, up to %g W %s"
                  % (r["class_name"], ", ".join(r["your_modes"]), r["max_power_w"], r["power_unit"]))
            if r.get("mode") and "mode_ok" in r:
                print("  Mode %s: %s" % (r["mode"].title(), "OK" if r["mode_ok"] else "NOT allowed here"))
        else:
            print("\n  YOU (%s): NOT allowed at %s MHz." % (r["class_name"], _mhz(r["freq"])))
    n = r.get("nearest")
    if n:
        print("  Nearest usable frequency in %s: %s MHz (%s)." % (r["band"], _mhz(n["freq"]), ", ".join(n["modes"])))
    if r["notes"]:
        print()
    for note in r["notes"]:
        print(_wrap("Note: " + note))
    print()


def _fmt_band(m):
    cls = m.get("class")
    print("\n=== %s band, %s to %s MHz ===" % (m["band"], _mhz(m["lo"]), _mhz(m["hi"])))
    if cls:
        print("  Shown for: %s" % m["class_name"])
    print()
    w = max(len(_mhz(s["hi"])) for s in m["segments"])
    for s in m["segments"]:
        span = "%*s to %*s" % (w, _mhz(s["lo"]), w, _mhz(s["hi"]))
        who = ", ".join(_CLASS_NAME[c] for c in s["classes"])
        if cls:
            yours = ", ".join(s["yours"]) if s["yours"] else "not yours"
            power = ("%g W %s" % (s["max_w"], s["power_unit"])) if s["yours"] else ""
            print("  %s   %-24s %s" % (span, yours, power))
        else:
            print("  %s   %-24s %g W %s" % (span, ", ".join(s["modes"]), s["max_w"], s["power_unit"]))
            print("  %s   open to: %s" % (" " * len(span), who))
    notes = []
    for s in m["segments"]:
        if s["note"] and s["note"] not in notes:
            notes.append(s["note"])
    if m["band"] == "60m":
        notes = ["60 m is four channels (USB dial 5330.5, 5346.5, 5371.5 and 5403.5 kHz) at 100 W ERP, and "
                 "one segment, 5351.5 to 5366.5 kHz, at 9.15 W ERP. Nothing in between. Signals no wider than "
                 "2.8 kHz. " + _ERP + " " + _SECONDARY]
    if notes:
        print()
    for note in notes:
        print(_wrap("Note: " + note))
    print()


def main():
    ap = argparse.ArgumentParser(
        description="US amateur band plan and license privileges (FCC Part 97).",
        epilog="Examples: python bandplan.py 14.230 --class general   |   python bandplan.py 40m")
    ap.add_argument("freq", help="frequency in MHz (14.230), or a band (40m, 2m, 70cm) to see all of it")
    ap.add_argument("--class", dest="cls", default=None,
                    help="license class: novice, tech, general, advanced or extra (or set MY_CLASS)")
    ap.add_argument("--mode", default=None, help="mode to check: cw, ssb, am, fm, ft8, rtty, sstv and so on")
    ap.add_argument("--json", action="store_true", help="print the answer as JSON")
    ap.add_argument("--version", action="version", version="bandplan " + __version__)
    args = ap.parse_args()
    cls = args.cls or os.environ.get("MY_CLASS")
    if cls and not norm_class(cls):
        ap.error("unknown license class %r: use novice, tech, general, advanced or extra" % cls)
    if args.mode and not norm_mode(args.mode):
        ap.error("unknown mode %r: try cw, ssb, am, fm, ft8, rtty, data or sstv" % args.mode)
    band = band_by_name(args.freq)
    if band:
        m = band_map(band[1], cls=cls)
        print(json.dumps(m, indent=1)) if args.json else _fmt_band(m)
        return
    try:
        f = float(args.freq)
    except ValueError:
        ap.error("%r is not a frequency in MHz or a band name such as 40m" % args.freq)
    r = lookup(f, cls=cls, mode=args.mode)
    if args.json:
        print(json.dumps(r, indent=1))
    else:
        _fmt(r)


if __name__ == "__main__":
    main()
