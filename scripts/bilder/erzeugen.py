"""Erzeugt Lerndetektive-Bilder über die HTTP-API eines laufenden lokalen ComfyUI.

Liest Stil und Modell-Einstellungen aus .art-style.json und die Items aus
art/lerndetektive-prompts.json. Schreibt je Item art/ausgabe/<id>.png (1024x1024).
Alle Items nutzen die feste Seed aus .art-style.json; ein Item mit eigenem Feld
"seed" (nur für einzeln verworfene Bilder) nutzt stattdessen diese.
Nur Standardbibliothek; ComfyUI muss laufen (http://127.0.0.1:8188, auf der GPU).

Beispiele:
  npm run bilder:erzeugen -- --start 0 --anzahl 5
  npm run bilder:erzeugen -- --ids bruecke buch
"""
import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ids", nargs="*", default=[], help="nur diese Item-IDs")
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--anzahl", type=int, default=5)
    ap.add_argument("--ausgabe", default="art/ausgabe")
    ap.add_argument("--api", default="http://127.0.0.1:8188")
    ap.add_argument("--kandidaten", type=int, default=0,
                    help="statt einer Datei je Item N Kandidaten <id>__<seed>.png mit Seed, Seed+1, …")
    a = ap.parse_args()

    stil = json.loads((REPO / ".art-style.json").read_text(encoding="utf-8"))
    daten = json.loads((REPO / stil["projekt"]["prompts"]).read_text(encoding="utf-8"))
    cfg = stil["erzeugung"]
    seed = stil["projekt"]["seed_fest"]
    breite, hoehe = (int(x) for x in stil["projekt"]["aufloesung"].split("x"))

    alle = daten["items"]
    if a.ids:
        bekannt = {i["id"] for i in alle}
        fehlend = [i for i in a.ids if i not in bekannt]
        if fehlend:
            sys.exit(f"Unbekannte IDs: {', '.join(fehlend)}")
        items = [i for i in alle if i["id"] in a.ids]
    else:
        items = alle[a.start:a.start + a.anzahl]

    # Fremdbilder (art/bildquellen.json) nie überschreiben; nur Kandidaten dürfen noch erzeugt werden.
    quellen = REPO / "art/bildquellen.json"
    fremd = {b["id"] for b in json.loads(quellen.read_text(encoding="utf-8"))["bilder"]} if quellen.exists() else set()
    if not a.kandidaten:
        for i in items:
            if i["id"] in fremd:
                print(f"{i['id']}: übersprungen (Fremdbild, siehe art/bildquellen.json)", flush=True)
        items = [i for i in items if i["id"] not in fremd]

    ziel = REPO / a.ausgabe
    ziel.mkdir(parents=True, exist_ok=True)

    def post(pfad: str, body: dict) -> dict:
        req = urllib.request.Request(a.api + pfad, json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(req))

    def get(pfad: str) -> dict:
        return json.load(urllib.request.urlopen(a.api + pfad))

    auftraege = []
    for it in items:
        s0 = it.get("seed", seed)
        if a.kandidaten:
            auftraege += [(it, s0 + k, f"{it['id']}__{s0 + k}.png") for k in range(a.kandidaten)]
        else:
            auftraege.append((it, s0, f"{it['id']}.png"))

    for it, item_seed, dateiname in auftraege:
        pos = stil["prompt_vorlage"].replace("{prompt}", it["prompt"])
        neg = ", ".join(dict.fromkeys(it.get("nicht", []) + stil["negativ_basis"].split(", ")))
        wf = {
            "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": cfg["modell"]}},
            "2": {"class_type": "CLIPTextEncode", "inputs": {"text": pos, "clip": ["1", 1]}},
            "3": {"class_type": "CLIPTextEncode", "inputs": {"text": neg, "clip": ["1", 1]}},
            "4": {"class_type": "EmptyLatentImage",
                  "inputs": {"width": breite, "height": hoehe, "batch_size": 1}},
            "5": {"class_type": "KSampler", "inputs": {
                "model": ["1", 0], "positive": ["2", 0], "negative": ["3", 0],
                "latent_image": ["4", 0], "seed": item_seed, "steps": cfg["steps"], "cfg": cfg["cfg"],
                "sampler_name": cfg["sampler"], "scheduler": cfg["scheduler"], "denoise": 1.0}},
            "6": {"class_type": "VAEDecode", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
            "7": {"class_type": "SaveImage",
                  "inputs": {"images": ["6", 0], "filename_prefix": f"lerndetektive/{it['id']}"}},
        }
        pid = post("/prompt", {"prompt": wf, "client_id": str(uuid.uuid4())})["prompt_id"]
        t0 = time.time()
        while True:
            hist = get(f"/history/{pid}").get(pid)
            status = (hist or {}).get("status", {})
            if status.get("completed"):
                break
            if status.get("status_str") == "error":
                sys.exit(f"{it['id']}: ComfyUI-Fehler {status}")
            if time.time() - t0 > 600:
                sys.exit(f"{it['id']}: Zeitüberschreitung")
            time.sleep(0.5)
        bild = hist["outputs"]["7"]["images"][0]
        q = urllib.parse.urlencode({"filename": bild["filename"], "subfolder": bild["subfolder"],
                                    "type": bild["type"]})
        datei = ziel / dateiname
        datei.write_bytes(urllib.request.urlopen(f"{a.api}/view?{q}").read())
        print(f"{it['id']}: {time.time() - t0:.1f} s -> {datei}", flush=True)


if __name__ == "__main__":
    main()
