#!/usr/bin/env python3
"""Offline callsign lookup for US amateur radio, from the FCC license database.

Look up a US callsign with no internet: name, town, license class and expiry.
You build the database once from the FCC's public license file, then every
lookup is instant and works anywhere, which is the point in the field.

    python callsign.py --build            download the FCC file and build the database
    python callsign.py K4DIA              look up a callsign
    python callsign.py w1aw/4 k4dia       several at once; portable suffixes are fine
    python callsign.py --info             when the database was built and how many calls

On a Mac or Linux, type python3 in place of python.

If the FCC server refuses the download, get the file with your web browser:

    https://data.fcc.gov/download/pub/uls/complete/l_amat.zip

and build from it:

    python callsign.py --build --zip l_amat.zip

The FCC replaces that file every week. Build again whenever you want fresh
data. The database is one file, callsigns.sqlite, kept beside this script.
Put it somewhere else with --db, or by setting CALLSIGN_DB.

The data is the FCC Universal Licensing System amateur file, which is public.
It covers US licenses only, and only those that are active. It needs nothing
but Python.

Copyright (C) 2026 Tony "PapaDark" (K4DIA). https://k4dia.com
Free software under the GNU Affero General Public License, version 3 or later,
with no warranty.
"""

import argparse
import datetime
import io
import os
import pathlib
import re
import sqlite3
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile

__version__ = "1.0"

FCC_URL = "https://data.fcc.gov/download/pub/uls/complete/l_amat.zip"
USER_AGENT = "callsign.py/%s (amateur radio callsign lookup; https://k4dia.com)" % __version__
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB = os.environ.get("CALLSIGN_DB") or os.path.join(HERE, "callsigns.sqlite")

# operator class code and its name
CLASS = {"E": "Amateur Extra", "A": "Advanced", "G": "General",
         "T": "Technician", "P": "Technician Plus", "N": "Novice"}
# license status code and its name (only Active is kept in the database)
STATUS = {"A": "Active", "E": "Expired", "C": "Canceled", "T": "Terminated"}
NEEDED = ("EN.dat", "HD.dat", "AM.dat")


def say(msg):
    print(msg, file=sys.stderr, flush=True)


# Building the database

def fields(line):
    # The FCC files are pipe delimited, one record per line.
    return line.rstrip("\r\n").split("|")


class DirSource:
    """An extracted FCC download: a folder holding EN.dat, HD.dat and AM.dat."""

    def __init__(self, path):
        self.path = path

    def open(self, name):
        for entry in os.listdir(self.path):
            if entry.lower() == name.lower():
                return open(os.path.join(self.path, entry), encoding="latin-1", errors="replace")
        raise FileNotFoundError("%s not found in %s" % (name, self.path))


class ZipSource:
    """The FCC l_amat.zip itself. The three files are read straight out of the
    archive, so nothing else in it is ever written to disk."""

    def __init__(self, path):
        self.zip = zipfile.ZipFile(path)

    def open(self, name):
        for member in self.zip.namelist():
            if os.path.basename(member).lower() == name.lower():
                return io.TextIOWrapper(self.zip.open(member), encoding="latin-1", errors="replace")
        raise FileNotFoundError("%s not found in the zip file" % name)


def build(source, out_path):
    out_dir = os.path.dirname(os.path.abspath(out_path))
    os.makedirs(out_dir, exist_ok=True)
    tmp = out_path + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    db = sqlite3.connect(tmp)
    db.executescript("""
        PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;
        CREATE TABLE en (usi INTEGER PRIMARY KEY, call TEXT, name TEXT,
                         city TEXT, state TEXT, zip TEXT);
        CREATE TABLE hd (usi INTEGER PRIMARY KEY, status TEXT, expires TEXT);
        CREATE TABLE am (usi INTEGER PRIMARY KEY, class TEXT);
    """)

    def load(name, sql, pick):
        n = 0
        batch = []
        with source.open(name) as fh:
            for line in fh:
                try:
                    row = pick(fields(line))
                except ValueError:          # a damaged line: skip it
                    row = None
                if row is None:
                    continue
                batch.append(row)
                if len(batch) >= 5000:
                    db.executemany(sql, batch)
                    batch.clear()
                n += 1
        if batch:
            db.executemany(sql, batch)
        db.commit()
        return n

    def pick_en(f):
        # EN: 1=system id, 4=call, 7=entity name, 8=first, 10=last, 16=city, 17=state, 18=zip
        if len(f) < 19 or not f[4]:
            return None
        first, last, entity = f[8].strip(), f[10].strip(), f[7].strip()
        name = ("%s %s" % (first, last)).strip() if (first or last) else entity
        return (int(f[1]), f[4].strip().upper(), name.title() if name else "",
                f[16].strip().title(), f[17].strip().upper(), f[18].strip()[:5])

    def pick_hd(f):
        # HD: 1=system id, 5=license status, 8=expiry date
        if len(f) < 9 or f[5] not in STATUS:
            return None
        return (int(f[1]), STATUS[f[5]], f[8].strip())

    def pick_am(f):
        # AM: 1=system id, 5=operator class
        if len(f) < 6:
            return None
        return (int(f[1]), CLASS.get(f[5].strip(), f[5].strip()))

    say("Reading EN.dat (names and addresses)...")
    n_en = load("EN.dat", "INSERT OR IGNORE INTO en VALUES (?,?,?,?,?,?)", pick_en)
    say("Reading HD.dat (license status)...")
    load("HD.dat", "INSERT OR IGNORE INTO hd VALUES (?,?,?)", pick_hd)
    say("Reading AM.dat (operator class)...")
    load("AM.dat", "INSERT OR IGNORE INTO am VALUES (?,?)", pick_am)

    say("Putting the callsign table together...")
    db.executescript("""
        CREATE TABLE calls (
            call TEXT PRIMARY KEY, name TEXT, city TEXT, state TEXT,
            zip TEXT, class TEXT, status TEXT, expires TEXT);
        INSERT OR REPLACE INTO calls
            SELECT en.call, en.name, en.city, en.state, en.zip,
                   COALESCE(am.class,''), COALESCE(hd.status,'Active'),
                   COALESCE(hd.expires,'')
            FROM en
            LEFT JOIN hd ON hd.usi = en.usi
            LEFT JOIN am ON am.usi = en.usi
            WHERE COALESCE(hd.status,'Active') = 'Active';
        DROP TABLE en; DROP TABLE hd; DROP TABLE am;
    """)
    n_calls = db.execute("SELECT COUNT(*) FROM calls").fetchone()[0]
    db.execute("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)")
    db.executemany("INSERT INTO meta VALUES (?,?)", [
        ("built", datetime.date.today().isoformat()),
        ("count", str(n_calls)),
        ("source", "FCC ULS amateur license file (l_amat), public data")])
    db.commit()
    say("Packing the database...")
    db.execute("VACUUM")
    db.commit()
    db.close()
    os.replace(tmp, out_path)
    size_mb = os.path.getsize(out_path) / 1e6
    say("Built %s: %s active callsigns from %s records, %.0f MB."
        % (out_path, format(n_calls, ","), format(n_en, ","), size_mb))


def manual_help(reason):
    return ("%s\n\n"
            "Get the file with your web browser instead:\n"
            "    %s\n"
            "then build from it:\n"
            "    python callsign.py --build --zip l_amat.zip" % (reason, FCC_URL))


def download(dest):
    """Fetch the FCC file to `dest`, saying how far along it is."""
    say("Downloading %s" % FCC_URL)
    req = urllib.request.Request(FCC_URL, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as out:
            total = int(r.headers.get("Content-Length") or 0)
            got, mark = 0, 0
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                out.write(chunk)
                got += len(chunk)
                if got - mark >= 20 * (1 << 20):
                    mark = got
                    say("  %.0f MB" % (got / 1e6) + (" of %.0f MB" % (total / 1e6) if total else ""))
    except urllib.error.HTTPError as e:
        sys.exit(manual_help("The FCC server would not give this script the file (HTTP %s)." % e.code))
    except (urllib.error.URLError, OSError) as e:
        sys.exit(manual_help("The download did not finish: %s" % getattr(e, "reason", e)))
    say("  %.0f MB downloaded." % (got / 1e6))


def do_build(args):
    if args.src:
        if not os.path.isdir(args.src):
            sys.exit("%s is not a folder." % args.src)
        build(DirSource(args.src), args.db)
        return
    if args.zip:
        try:
            src = ZipSource(args.zip)
        except (OSError, zipfile.BadZipFile) as e:
            sys.exit("Could not open %s as a zip file: %s" % (args.zip, e))
        build(src, args.db)
        return
    with tempfile.TemporaryDirectory() as td:
        zpath = os.path.join(td, "l_amat.zip")
        download(zpath)
        try:
            src = ZipSource(zpath)
        except zipfile.BadZipFile:
            sys.exit(manual_help("What came back from the FCC server was not a zip file."))
        try:
            build(src, args.db)
        finally:
            src.zip.close()


# Looking up

def open_db(path):
    if not os.path.exists(path):
        sys.exit("No callsign database at %s.\n"
                 "Build it first:  python callsign.py --build" % path)
    conn = sqlite3.connect(pathlib.Path(path).resolve().as_uri() + "?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def meta(conn):
    try:
        return dict(conn.execute("SELECT k, v FROM meta").fetchall())
    except sqlite3.Error:
        return {}


def find(conn, text):
    """Look a callsign up. Returns (row or None, the cleaned text). A portable
    call such as W1AW/4 or VE3/K4DIA is tried whole, then by its parts."""
    raw = re.sub(r"[^A-Z0-9/]", "", text.upper())
    for t in [raw] + sorted(raw.split("/"), key=len, reverse=True):
        if not t:
            continue
        row = conn.execute("SELECT * FROM calls WHERE call=?", (t,)).fetchone()
        if row:
            return row, raw
    return None, raw


def show(row, raw):
    print("  Callsign : %s" % row["call"] + ("  (from %s)" % raw if row["call"] != raw else ""))
    print("  Name     : %s" % row["name"])
    place = ", ".join(x for x in (row["city"], row["state"]) if x)
    print(("  QTH      : %s %s" % (place, row["zip"])).rstrip())
    print("  Class    : %s" % (row["class"] or "none on record (a club or other station)"))
    print("  License  : %s, expires %s" % (row["status"], row["expires"] or "not given"))


def main():
    ap = argparse.ArgumentParser(
        description="Offline lookup of US amateur callsigns from the FCC license database.",
        epilog="First run:  python callsign.py --build     Then:  python callsign.py K4DIA")
    ap.add_argument("calls", nargs="*", metavar="CALLSIGN", help="one or more callsigns to look up")
    ap.add_argument("--build", action="store_true", help="download the FCC file and build the database")
    ap.add_argument("--zip", metavar="FILE", help="with --build: use an l_amat.zip you already downloaded")
    ap.add_argument("--from", dest="src", metavar="FOLDER",
                    help="with --build: use a folder holding EN.dat, HD.dat and AM.dat")
    ap.add_argument("--db", default=DEFAULT_DB, metavar="FILE",
                    help="where the database lives (default: callsigns.sqlite beside this script)")
    ap.add_argument("--info", action="store_true", help="show when the database was built and how many calls it holds")
    ap.add_argument("--version", action="version", version="callsign " + __version__)
    args = ap.parse_args()

    if args.build or args.zip or args.src:
        do_build(args)
        return
    if not args.calls and not args.info:
        ap.print_help()
        return

    conn = open_db(args.db)
    m = meta(conn)
    if args.info:
        print("  Database : %s" % args.db)
        print("  Built    : %s" % m.get("built", "unknown"))
        print("  Callsigns: %s" % (format(int(m["count"]), ",") if m.get("count", "").isdigit() else "unknown"))
        print("  Source   : %s" % m.get("source", "unknown"))
    for i, text in enumerate(args.calls):
        if i or args.info:
            print()
        row, raw = find(conn, text)
        if row:
            show(row, raw)
        else:
            print("  %s: not in the FCC database. Not a US call, or the license is no longer active."
                  % (raw or text))
    if args.calls and m.get("built"):
        print("\n  FCC data as of %s." % m["built"])


if __name__ == "__main__":
    main()
