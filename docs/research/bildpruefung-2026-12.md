# Bildprüfung der Lerndetektive-Bilder (Stand 2026-12)

Methode: `python3 -I scripts/bilder/kontaktbogen.py` erzeugt vier Kontaktbögen (je 30 Bilder, ID und Wort darunter). Alle vier Bögen wurden angesehen, unklare Bilder zusätzlich in 400 px. Geprüft wurde nach den Kriterien aus `art/lerndetektive-prompts.json` (`pruefung`): Buchstaben/Zahlen/schriftähnliche Kringel, Personen/Hände/Gesichter, mehr als ein Gegenstand, nicht schlichter Hintergrund, vermutlich abweichende Benennung durch Viertklässler in Baden-Württemberg. Kein Bild wurde verändert. Die Einschätzungen sind Sichtprüfung, keine Kindertests; das Benennungsrisiko sollte der Benennungstest (`?benennen=1`) bestätigen.

Keines der 120 Bilder enthält erkennbare Buchstaben oder Zahlen. Personen (echte Gesichter, Hände) kommen nicht vor.

## Befunde (15)

| ID | Wort | Problem | Vorschlag neuer Prompt (Zusatz `nicht` jeweils: text, letters, numbers, people) |
|---|---|---|---|
| bruecke | Brücke | Hintergrund nicht schlicht: ganze Flusslandschaft mit Bäumen, Wasser und Ufersteinen; Bild füllt die Fläche | `a small stone bridge with one round arch, seen from the side, isolated on a plain white background, no trees, no water, no landscape` |
| handschuh | Handschuh | Spiralförmige Zeichnung in der Handfläche, wirkt wie eine Hand; Kinder könnten „Hand“ sagen | `one single knitted wool glove in plain solid red, five fingers, lying flat, plain white background, no pattern on the palm` (nicht: hand, skin) |
| puppe | Puppe | Gesicht mit Augen und Wangen, wirkt wie eine kleine Person; Zahl der Stoffnähte/Fäden unruhig | `a cloth rag doll toy with yellow yarn hair, simple button eyes only, no mouth, sitting, plain white background` (nicht: face details, child, girl) |
| glocke | Glocke | Mehrere Dinge: Glocke mit Rohren/Gestänge und Funkeln; Glocke erst auf den zweiten Blick erkennbar | `one single golden hand bell with a small clapper, hanging alone, plain white background, no frame, no pipes, no sparkles` |
| schaukel | Schaukel | Krakelige Strichlinien als Hintergrund/Boden, viel Rauschen | `one single wooden playground swing with a plank seat on two ropes, hanging from a simple wooden frame, plain white background, no ground, no grass` |
| tafel | Tafel | Wirkt wie eine Staffelei („Staffelei“, „Tafel auf Ständer“); Boden/Parkett im Hintergrund | `a large empty green school chalkboard in a plain brown wooden frame, front view, hanging, plain white background, no easel, no floor` |
| wolke | Wolke | Gesicht (Augen, Wangen) macht aus der Wolke eine Figur | `a white fluffy cloud with a clear soft grey outline, plain white background, no face, no eyes` (nicht: face, eyes, smile) |
| brot | Brot | Rundes Brötchen auf Teller; viele Kinder sagen „Brötchen“ (BW: „Weckle“, „Wecken“) | `a long loaf of bread cut in two thick slices at one end, golden crust, plain white background, no plate` |
| gurke | Gurke | Zwei große Blätter füllen die Fläche; Form könnte als „Raupe“/„Schote“ gelesen werden | `one single long dark green cucumber with small bumps, horizontal, side view, slightly cut at one end showing pale inside, plain white background, no leaves` |
| mond | Mond | Gelbe Sichel mit Schattenlinie, ähnelt dem Bild „Banane“; ohne dunklen Himmel unklar | `a pale yellow crescent moon with two tiny stars next to it, plain white background, soft grey outline` (nicht: banana, face) |
| stern | Stern | Hintergrund nicht schlicht: Kreis mit blauer Scheibe, Strahlen und Linien um den Stern | `one single yellow five-pointed star with a thin dark outline, plain white background, no circle, no rays, no sparkles` |
| krone | Krone | Verzierter goldener Kreis als Hintergrund; viele feine, schriftähnliche Ornamente | `a golden crown with five points and three round red jewels, plain white background, no ornamental circle, no filigree` |
| teller | Teller | Weißer Teller auf weißem Grund, kaum Kontrast; wirkt wie „Schüssel“/„Spiegel“ | `one single empty white dinner plate with a thin blue rim, seen from slightly above, plain light grey shadow below, plain white background` |
| flasche | Flasche | Türkis-weiße Streifen als Hintergrund (Tisch/Regal), Flasche halb abgeschnitten, Kork unklar | `one single empty clear glass bottle with a narrow neck and a cork, standing, fully visible, plain white background, no table, no stripes` |
| uhr | Uhr | Kreisförmiges Baumring-Muster auf dem Zifferblatt (schriftähnliche Linien); keine Ziffern vorhanden | `a round wall clock with a plain white dial, two hands and only twelve plain short lines instead of numerals, nothing else on the dial, plain white background` (nicht: pattern, rings, numerals) |

Hinweis: Die Vorschläge nutzen bewusst „plain white background“ und „one single“, wie die übrigen Prompts. Seeds pro Bild beibehalten oder um 1 erhöhen, wenn die Komposition gleich bleibt.

ohne Befund: 105 Bilder
