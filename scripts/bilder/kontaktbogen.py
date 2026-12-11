#!/usr/bin/env python3
"""Kontaktbögen der Lerndetektive-Bilder für die Sichtprüfung (docs/research/bildpruefung-2026-12.md).

Rendert 4 Bögen à 30 Bilder (6×5, Kachel 200 px) mit Item-ID und Wort darunter per ffmpeg-drawtext.
Aufruf: python3 -I scripts/bilder/kontaktbogen.py [--ausgabe ordner] [--schrift datei.ttf]
Es werden keine Bilder verändert.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

WURZEL = Path(__file__).resolve().parents[2]
BILDER = WURZEL / "apps" / "web" / "public" / "bilder"
KACHEL, ZEILE, SPALTEN, PRO_BOGEN = 200, 36, 6, 30


def finde_schrift() -> str:
    try:
        out = subprocess.run(["fc-list", ":", "file"], capture_output=True, text=True, check=True).stdout
        pfade = [z.split(":")[0].strip() for z in out.splitlines() if z.strip()]
    except (OSError, subprocess.CalledProcessError):
        pfade = []
    for bevorzugt in ("DejaVuSans.ttf", "FreeSans.ttf", "Inter-Regular.otf"):
        for p in pfade:
            if p.endswith("/" + bevorzugt):
                return p
    ttf = [p for p in pfade if p.endswith((".ttf", ".otf"))]
    if not ttf:
        sys.exit("Keine Systemschrift gefunden (fc-list); --schrift angeben.")
    return ttf[0]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--ausgabe", default="kontakt")
    ap.add_argument("--schrift")
    a = ap.parse_args()
    schrift = a.schrift or finde_schrift()
    items = json.loads((WURZEL / "data" / "lerndetektive" / "experiment.json").read_text(encoding="utf-8"))["items"]
    ziel = Path(a.ausgabe)
    ziel.mkdir(parents=True, exist_ok=True)
    for b in range(0, len(items), PRO_BOGEN):
        gruppe = items[b : b + PRO_BOGEN]
        nr = b // PRO_BOGEN + 1
        with tempfile.TemporaryDirectory() as tmp:
            args = ["ffmpeg", "-y", "-loglevel", "error"]
            filt, namen = [], []
            for i, it in enumerate(gruppe):
                args += ["-i", str(BILDER / f"{it['id']}.webp")]
                label = Path(tmp) / f"l{i}.txt"
                label.write_text(f"{b + i + 1}. {it['id']}\n{it['wort']}", encoding="utf-8")
                filt.append(
                    f"[{i}:v]scale={KACHEL}:{KACHEL},pad={KACHEL}:{KACHEL + ZEILE * 2 // 2 + 10}:0:0:white,"
                    f"drawtext=fontfile={schrift}:textfile={label}:fontsize=15:fontcolor=black:x=4:y={KACHEL + 2}[t{i}]"
                )
                namen.append(f"[t{i}]")
            h = KACHEL + ZEILE + 10
            layout = "|".join(f"{(i % SPALTEN) * KACHEL}_{(i // SPALTEN) * h}" for i in range(len(gruppe)))
            filt.append("".join(namen) + f"xstack=inputs={len(gruppe)}:layout={layout}:fill=white[o]")
            args += ["-filter_complex", ";".join(filt), "-map", "[o]", "-frames:v", "1", str(ziel / f"bogen{nr}.png")]
            subprocess.run(args, check=True)
        print(f"bogen{nr}.png: {gruppe[0]['id']} … {gruppe[-1]['id']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
