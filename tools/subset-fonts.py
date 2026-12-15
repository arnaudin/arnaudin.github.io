#!/usr/bin/env python3
"""Trim the self-hosted variable fonts down to what the site uses.

Run from the repo root by hand; the site build never runs it:

    python3 -m venv /tmp/fontvenv
    /tmp/fontvenv/bin/pip install fonttools brotli
    /tmp/fontvenv/bin/python tools/subset-fonts.py

Reads the untouched Google Fonts "latin" files in tools/font-sources/ and
writes trimmed copies over fonts/. Commit both the script's output and any
change to this file. The script checks its own output against the source and
writes nothing for a font whose characters, features or axes changed, or whose
glyphs moved by more than rounding (see MAX_POINT_DRIFT) inside the kept ranges.
Takes about a minute.

What it cuts, and why it is safe (measured Dec 2026 across all 48 pages):
  - Inter's weight axis limited to the weights the CSS asks for: 400, 500
    and 600 (italic uses 400 and 500; 600 is kept for bold inside italics).
    Space Grotesk keeps its whole 300-700 range; see FONTS below.
  - Inter's optical-size axis is kept whole (14 to 32). Browsers pick it from
    the font size, so cutting it would change any future Inter text set above
    the largest size in use today.
  - OpenType features nothing turns on: dnom, frac, numr, pnum. tnum stays
    (font-variant-numeric: tabular-nums), as do the default-on ones.
  - Glyph names. Hinting was already absent from the source files.
  - The character set stays exactly as in the source files (ASCII, Latin-1
    and common punctuation). Characters outside it, such as the arrow and the
    non-breaking hyphen, keep falling back to a system font as before.

IBM Plex Mono is left alone: its OFL license reserves the name "Plex", so a
modified copy would need renaming, and trimming saves only about 1.3 KB.

Rerun when:
  - the CSS starts using a weight outside the ranges below (also widen the
    matching font-weight range in _sass/site/base/_fonts.scss), or
  - CSS turns on another OpenType feature (fractions, font-feature-settings), or
  - the source fonts are replaced with a newer release.
"""

import io
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "font-sources"
OUT = ROOT / "fonts"

DROP_FEATURES = {"dnom", "frac", "numr", "pnum"}

# file name -> axis limits. Keep in step with the font-weight ranges in
# _sass/site/base/_fonts.scss.
FONTS = {
    "inter-var.woff2": {"wght": (400, 600), "opsz": (14, 32)},
    "inter-var-italic.woff2": {"wght": (400, 600), "opsz": (14, 32)},
    # Features only. Cutting its weight range to 400-600 saved 2.3 KB but the
    # rounding moved advance widths enough to rewrap a 72 px post title.
    "space-grotesk-var.woff2": {},
}

# Weight / optical-size points to compare between source and output.
CHECK_WGHT = (400, 500, 600)
CHECK_OPSZ = (14, 21, 32)

# Cutting an axis range rescales the stored variation deltas, and font files
# store them as whole units, so points can move by rounding. Measured Dec
# 2026: 2 units on outlines (Inter: 2/2048 em, 0.07 px at 72 px) and 1 unit
# on advance widths. Anything more means something else changed.
MAX_POINT_DRIFT = 2
MAX_ADVANCE_DRIFT = 1


def reload(font):
    """Save and reopen. fontTools' subsetter fails on a freshly instanced
    variable font (gvar entries for glyphs without deltas are missing until the
    table is recompiled), so instancing and subsetting go through this.
    Timestamps are kept from the source so reruns give byte-identical files."""
    font.recalcTimestamp = False
    buf = io.BytesIO()
    font.save(buf)
    buf.seek(0)
    return TTFont(buf, recalcTimestamp=False)


def trim(src_path, limits):
    font = TTFont(src_path, recalcTimestamp=False)
    unicodes = list(font.getBestCmap())
    features = {
        rec.FeatureTag
        for tag in ("GSUB", "GPOS")
        if tag in font
        for rec in font[tag].table.FeatureList.FeatureRecord
    }
    if limits:
        font = reload(instancer.instantiateVariableFont(font, limits))

    opts = subset.Options()
    opts.layout_features = sorted(features - DROP_FEATURES)
    opts.glyph_names = False
    opts.hinting = False
    opts.name_IDs = ["*"]
    opts.name_languages = ["*"]
    opts.notdef_outline = True
    opts.flavor = "woff2"
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=unicodes)
    sub.subset(font)
    font.flavor = "woff2"
    return reload(font), features


def outlines(font, location):
    """Glyph coordinates and advance widths, keyed by code point, at one
    point in the design space."""
    static = instancer.instantiateVariableFont(font, location, static=True)
    glyf, hmtx = static["glyf"], static["hmtx"]
    result = {}
    for cp, name in static.getBestCmap().items():
        glyph = glyf[name]
        coords = glyph.getCoordinates(glyf)[0] if glyph.numberOfContours else []
        result[cp] = (hmtx[name][0], [tuple(round(v) for v in p) for p in coords])
    return result


def check(src_path, out_font, limits, src_features):
    src = TTFont(src_path)
    problems = []

    if set(out_font.getBestCmap()) != set(src.getBestCmap()):
        problems.append("character set differs from the source")

    axes = {a.axisTag: (a.minValue, a.maxValue) for a in out_font["fvar"].axes}
    for tag, rng in limits.items():
        if axes.get(tag) != tuple(float(v) for v in rng):
            problems.append(f"axis {tag} is {axes.get(tag)}, expected {rng}")

    kept = {
        rec.FeatureTag
        for tag in ("GSUB", "GPOS")
        if tag in out_font
        for rec in out_font[tag].table.FeatureList.FeatureRecord
    }
    if kept != src_features - DROP_FEATURES:
        problems.append(f"features {sorted(kept)} != expected "
                        f"{sorted(src_features - DROP_FEATURES)}")

    hinting = [t for t in ("fpgm", "prep", "cvt ") if t in out_font]
    if hinting:
        problems.append(f"hinting tables left: {hinting}")

    has_opsz = "opsz" in limits
    worst_point = worst_advance = 0
    for w in CHECK_WGHT:
        for o in (CHECK_OPSZ if has_opsz else (None,)):
            loc = {"wght": w, **({"opsz": o} if has_opsz else {})}
            a = outlines(reload(src), dict(loc))
            b = outlines(reload(out_font), dict(loc))
            for cp, (adv, pts) in a.items():
                adv2, pts2 = b[cp]
                if len(pts) != len(pts2):
                    problems.append(f"U+{cp:04X} changed shape at {loc}")
                    continue
                worst_advance = max(worst_advance, abs(adv - adv2))
                for p, q in zip(pts, pts2):
                    worst_point = max(worst_point, abs(p[0] - q[0]), abs(p[1] - q[1]))
    if worst_point > MAX_POINT_DRIFT or worst_advance > MAX_ADVANCE_DRIFT:
        problems.append(f"glyphs moved by up to {worst_point} units, advances "
                        f"by up to {worst_advance}: more than rounding")
    return problems, worst_point, worst_advance


def main():
    import fontTools
    print(f"fontTools {fontTools.version}")
    failed = False
    for name, limits in FONTS.items():
        src_path = SRC / name
        font, features = trim(src_path, limits)
        problems, drift, adv_drift = check(src_path, font, limits, features)
        buf = io.BytesIO()
        font.save(buf)
        before, after = src_path.stat().st_size, len(buf.getvalue())
        if problems:
            failed = True
            print(f"FAIL {name}")
            for p in problems:
                print(f"     {p}")
            continue
        (OUT / name).write_bytes(buf.getvalue())
        print(f"ok   {name}: {before:,} -> {after:,} bytes "
              f"({font['maxp'].numGlyphs} glyphs, axes {limits}, "
              f"rounding drift {drift}/{adv_drift} units)")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
