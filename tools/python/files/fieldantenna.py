#!/usr/bin/env python3
"""Field antenna calculator: cutting lengths for wire antennas, and beam headings.

Give it a frequency or a band and it prints cutting dimensions for the wire
antennas people actually put up in the field: dipole, inverted V, end fed half
wave, quarter wave vertical, NVIS, J pole and random wire, with a feed line
choke. It also gives the great circle heading and distance between two
Maidenhead grid squares, for pointing an antenna.

    python fieldantenna.py 14.230              every antenna type for 14.230 MHz
    python fieldantenna.py 40m                 a band's usual phone frequency
    python fieldantenna.py 7.1 --type dipole   one type only
    python fieldantenna.py --heading EM12 JO01 heading and distance, grid to grid
    python fieldantenna.py --heading JO01 --from FM02   the same, another way

On a Mac or Linux, type python3 in place of python.

Set MY_GRID in your environment and --heading needs only the far grid.

The lengths come from the classic 468/f rule, which already allows for end
effect. They are starting points. Cut long and trim to resonance.

It needs nothing but Python.

Copyright (C) 2026 Tony "PapaDark" (K4DIA). https://k4dia.com
Free software under the GNU Affero General Public License, version 3 or later,
with no warranty. You are the control operator: your license and the rules
apply to everything your station sends.
"""

import argparse
import math
import os
import sys

__version__ = "1.0"

# Band and its usual operating frequency (MHz)
BANDS = {
    "160m": 1.900, "80m": 3.800, "60m": 5.357, "40m": 7.150, "30m": 10.120,
    "20m": 14.225, "17m": 18.120, "15m": 21.300, "12m": 24.940, "10m": 28.400,
    "6m": 50.150, "2m": 146.520, "1.25m": 223.500, "70cm": 446.000,
}

C = 299.792458  # wavelength in meters = C / frequency in MHz

# Random wire lengths (feet) that stay clear of a high impedance on every HF
# band, from the tables in common use for end fed random wires.
RANDOM_WIRE_FT = [29, 35.5, 41, 58, 71, 84, 107, 119, 148, 203, 347, 407, 423]


def ft_m(feet):
    return f"{feet:7.2f} ft ({feet * 0.3048:6.2f} m)"


def parse_freq(arg):
    a = arg.lower()
    if a in BANDS:
        return BANDS[a]
    try:
        f = float(a)
    except ValueError:
        sys.exit(f"Not a frequency or band: {arg} (bands: {', '.join(BANDS)})")
    if not 0.1 <= f <= 1300:
        sys.exit(f"Frequency out of range: {f} MHz")
    return f


def print_antennas(f, only=None, vf=0.95):
    wl_m = C / f
    half_ft = 468.0 / f  # classic cutting formula, includes end effect
    quarter_ft = 234.0 / f

    def want(name):
        return only is None or only == name

    print(f"\n=== Field antennas for {f:.3f} MHz  (wavelength {wl_m:.2f} m) ===")
    print(f"The 468/f lengths already include the usual end effect factor of {vf:.2f}.")
    print("Cut LONG and tune by trimming. An antenna analyzer or the radio's SWR meter")
    print("saves wire. Without one, trim 1% at a time and check again.\n")

    if want("dipole"):
        print("HALF-WAVE DIPOLE (flat top, fed center with coax or ladder line)")
        print(f"  Total length : {ft_m(half_ft)}")
        print(f"  Each leg     : {ft_m(half_ft / 2)}")
        print(f"  Ideal height : {ft_m(wl_m / 2 / 0.3048)} (half a wavelength). Lower works and raises the angle.\n")

    if want("invv"):
        legs = half_ft / 2 * 0.96  # ~4% shorter for typical 90-120 deg apex
        print("INVERTED V (one support, the usual field antenna)")
        print(f"  Each leg     : {ft_m(legs)}  (about 4% shorter than a flat dipole)")
        print("  Apex angle   : 90 to 120 degrees, ends at least 8 ft above ground")
        print(f"  Apex height  : {ft_m(quarter_ft)} or more\n")

    if want("efhw"):
        print("END FED HALF WAVE (one wire and a 49:1 transformer, multiband on harmonics)")
        print(f"  Wire length  : {ft_m(half_ft)}")
        print("  Feed with a 49:1 transformer and add a counterpoise of about 0.05 wavelength")
        print(f"  Counterpoise : {ft_m(half_ft * 0.05 * 2)}")
        if f < 8:
            print(f"  The same wire also works on {f*2:.1f}, {f*3:.1f} and {f*4:.1f} MHz")
        print()

    if want("vertical"):
        print("QUARTER WAVE VERTICAL (a wire up a tree or pole, with radials)")
        print(f"  Radiator     : {ft_m(quarter_ft)}")
        print(f"  Radials      : 4 or more, each {ft_m(quarter_ft)}, on or near the ground. More is better.")
        print("  A good DX antenna: low take off angle\n")

    if want("nvis"):
        print("NVIS, near vertical incidence skywave (regional, 0 to 300 mi, best on 40 m and 80 m)")
        print("  Antenna      : a dipole or inverted V cut as above")
        print(f"  Height       : {ft_m(wl_m * 0.10 / 0.3048)} to {ft_m(wl_m * 0.20 / 0.3048)}  (0.1 to 0.2 wavelength, LOW on purpose)")
        print("  Optional     : reflector wire 5% longer on the ground below\n")

    if want("jpole"):
        e = 0.95
        print("J POLE (VHF and UHF, ladder line or copper pipe)")
        print(f"  Radiator (3/4 wl): {ft_m(wl_m * 0.75 * e / 0.3048)}")
        print(f"  Stub     (1/4 wl): {ft_m(wl_m * 0.25 * e / 0.3048)}")
        print(f"  Feed tap near {ft_m(wl_m * 0.02 / 0.3048)} up from the bottom. Adjust for lowest SWR.\n")

    if want("random"):
        print("RANDOM WIRE (with a 9:1 transformer and a tuner). Avoid multiples of a half wave:")
        good = [w for w in RANDOM_WIRE_FT if w >= quarter_ft * 0.5]
        print("  Good lengths : " + ", ".join(f"{w:g} ft" for w in good[:8]))
        print(f"  Counterpoise : {ft_m(quarter_ft)} (or the coax shield to a ground stake)\n")

    if want("choke"):
        turns = 8 if f < 10 else 5
        print("FEED LINE CHOKE (keeps RF off the coax; put it at the feed point)")
        print(f"  {turns} turns of coax, about 6 in (15 cm) across, taped into a coil\n")


# Maidenhead grids and beam headings

_GRID_FIELD = "ABCDEFGHIJKLMNOPQR"          # first pair: A-R
_GRID_SUBSQ = "ABCDEFGHIJKLMNOPQRSTUVWX"    # optional 5th/6th: A-X


def grid_to_latlon(grid):
    g = grid.strip().upper()
    if len(g) < 4 or g[0] not in _GRID_FIELD or g[1] not in _GRID_FIELD \
            or not g[2:4].isdigit() \
            or (len(g) >= 6 and (g[4] not in _GRID_SUBSQ or g[5] not in _GRID_SUBSQ)):
        sys.exit(f"Invalid grid square: {grid} (e.g. EM12 or EM12fv)")
    lon = (ord(g[0]) - 65) * 20 - 180 + int(g[2]) * 2
    lat = (ord(g[1]) - 65) * 10 - 90 + int(g[3])
    if len(g) >= 6:
        lon += (ord(g[4]) - 65) * 5.0 / 60 + 2.5 / 60
        lat += (ord(g[5]) - 65) * 2.5 / 60 + 1.25 / 60
    else:
        lon += 1.0
        lat += 0.5
    return lat, lon


def my_grid():
    """Your own grid square, from the MY_GRID environment variable."""
    return (os.environ.get("MY_GRID") or "").strip() or None


def heading(grid_from, grid_to):
    lat1, lon1 = grid_to_latlon(grid_from)
    lat2, lon2 = grid_to_latlon(grid_to)
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)

    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    az = (math.degrees(math.atan2(y, x)) + 360) % 360

    d = 6371.0 * math.acos(
        max(-1, min(1, math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl))))

    print(f"\n=== Beam heading {grid_from.upper()} -> {grid_to.upper()} ===")
    print(f"  Short path : {az:5.1f} deg true   ({d:8.0f} km, {d * 0.621371:8.0f} mi)")
    print(f"  Long path  : {(az + 180) % 360:5.1f} deg true   ({40030 - d:8.0f} km)")
    print("  Point a beam along the short path. A dipole goes broadside to it,")
    print("  so the wire runs at right angles to the heading.\n")


def main():
    ap = argparse.ArgumentParser(
        description="Cutting lengths for field wire antennas, and beam headings between grid squares.",
        epilog="Examples: python fieldantenna.py 40m   |   python fieldantenna.py --heading EM12 JO01")
    ap.add_argument("freq", nargs="?", help="frequency in MHz, or a band (40m, 20m, 2m and so on)")
    ap.add_argument("--type", choices=["dipole", "invv", "efhw", "vertical",
                                       "nvis", "jpole", "random", "choke"],
                    help="show only one antenna type")
    ap.add_argument("--heading", nargs="+", metavar="GRID",
                    help="beam heading: FROM and TO grids, or just TO with --from or MY_GRID set")
    ap.add_argument("--from", dest="origin", metavar="GRID", help="your own grid square, for --heading with one grid")
    ap.add_argument("--version", action="version", version="fieldantenna " + __version__)
    args = ap.parse_args()

    if args.heading:
        if len(args.heading) == 2:
            heading(args.heading[0], args.heading[1])
        elif len(args.heading) == 1:
            src = args.origin or my_grid()
            if not src:
                sys.exit("Give two grids, or your own with --from, or set MY_GRID.")
            heading(src, args.heading[0])
        else:
            sys.exit("--heading takes one or two grid squares")
        return

    if not args.freq:
        ap.print_help()
        return
    print_antennas(parse_freq(args.freq), only=args.type)


if __name__ == "__main__":
    main()
