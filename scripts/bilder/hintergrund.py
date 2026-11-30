"""Macht einen einheitlichen, getönten Hintergrund rein weiß (docs/07).

Für jedes <id>.png im Ordner: Ist der Bildrand überwiegend eine einzige Farbe (z. B. grau,
beige, hellgrün), werden alle mit dem Rand verbundenen Pixel in dieser Farbe weiß. Bilder mit
Szene am Rand (Gras, Wasser, Muster) oder bereits weißem Hintergrund bleiben unverändert.
Benötigt Pillow und numpy.

Aufruf:
  npm run bilder:hintergrund -- art/ausgabe                      (überschreibt die PNGs)
  npm run bilder:hintergrund -- art/ausgabe --ziel art/weiss     (schreibt in anderen Ordner)
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

RAND = 6            # Breite des Rand-Streifens in Pixeln
TOLERANZ = 24       # max. Abweichung je Farbkanal zur Randfarbe
ANTEIL_MIN = 0.85   # so viel des Rands muss die Randfarbe haben
WEISS_AB = 244      # Randfarbe gilt als schon weiß, wenn alle Kanäle darüber liegen


def bearbeite(bild: np.ndarray) -> tuple[np.ndarray | None, str]:
    h, w, _ = bild.shape
    rand = np.concatenate([bild[:RAND].reshape(-1, 3), bild[-RAND:].reshape(-1, 3),
                           bild[:, :RAND].reshape(-1, 3), bild[:, -RAND:].reshape(-1, 3)])
    farbe = np.median(rand, axis=0)
    if (farbe >= WEISS_AB).all():
        return None, "schon weiß"
    passt = (np.abs(rand.astype(int) - farbe).max(axis=1) <= TOLERANZ).mean()
    if passt < ANTEIL_MIN:
        return None, f"Rand nicht einheitlich ({passt:.0%})"

    kandidat = np.abs(bild.astype(int) - farbe).max(axis=2) <= TOLERANZ
    flaeche = np.zeros_like(kandidat)
    flaeche[0, :], flaeche[-1, :], flaeche[:, 0], flaeche[:, -1] = (
        kandidat[0, :], kandidat[-1, :], kandidat[:, 0], kandidat[:, -1])
    while True:  # mit dem Rand verbundene Fläche wachsen lassen
        neu = flaeche.copy()
        neu[1:] |= flaeche[:-1]
        neu[:-1] |= flaeche[1:]
        neu[:, 1:] |= flaeche[:, :-1]
        neu[:, :-1] |= flaeche[:, 1:]
        neu &= kandidat
        if (neu == flaeche).all():
            break
        flaeche = neu

    # weicher Übergang: Pixel direkt an der Fläche anteilig aufhellen
    nachbar = np.zeros_like(flaeche)
    nachbar[1:] |= flaeche[:-1]
    nachbar[:-1] |= flaeche[1:]
    nachbar[:, 1:] |= flaeche[:, :-1]
    nachbar[:, :-1] |= flaeche[:, 1:]
    saum = nachbar & ~flaeche
    abstand = np.abs(bild.astype(int) - farbe).max(axis=2)
    alpha = np.clip(1 - (abstand - TOLERANZ) / (2 * TOLERANZ), 0, 1)[..., None]

    out = bild.astype(float)
    out[flaeche] = 255
    out[saum] = out[saum] * (1 - alpha[saum]) + 255 * alpha[saum]
    return out.round().astype(np.uint8), f"{flaeche.mean():.0%} der Fläche weiß"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("ordner")
    ap.add_argument("--ziel", help="Ausgabeordner (Standard: überschreiben)")
    a = ap.parse_args()
    quelle = Path(a.ordner)
    ziel = Path(a.ziel) if a.ziel else quelle
    ziel.mkdir(parents=True, exist_ok=True)
    geaendert = 0
    for datei in sorted(quelle.glob("*.png")):
        bild = np.asarray(Image.open(datei).convert("RGB"))
        neu, info = bearbeite(bild)
        if neu is not None:
            Image.fromarray(neu).save(ziel / datei.name)
            geaendert += 1
        elif ziel != quelle:
            Image.fromarray(bild).save(ziel / datei.name)
        print(f"{datei.stem}: {info}")
    print(f"{geaendert} Bilder geändert")


if __name__ == "__main__":
    main()
