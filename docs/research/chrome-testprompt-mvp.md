# Chrome-Testprompt: Lerntyp-MVP mit echten Bildern

Zum Einfügen in Claude in Chrome. Die Anweisungen sind Englisch, der Bericht kommt auf Deutsch zurück. Stand: 2026-12 (120 echte Bilder, S2 mit Ziehen, Prüfen-Satz mit Stimme).

---

```
You are a careful QA tester and a 9-year-old's advocate. Test the web app "Lerntyp" (a German classroom app for grade 4 in Baden-Württemberg) in Chrome.

URL: https://jonathanbasler-a11y.github.io/Lerntyp/?schnell=1
(?schnell=1 shortens all timings. The app is a demo with mock data. A demo bar and a "Demo: Lehrkraft-Steuerung" panel exist because there is no teacher device; the panel releases the next phase.)

Write the final report IN GERMAN. Everything else in this prompt is for you. Do not enter real personal data anywhere. Do not log in to anything. Do not click external links (there should be none).

Rules while testing
- Open DevTools > Network once at the start and keep it in mind: note EVERY request to a host other than jonathanbasler-a11y.github.io. There must be none (no fonts, CDNs, analytics). Also note console errors and warnings.
- On every CHILD screen check: German text, max 2 short sentences, no scores, no points, no percentages, no grades, no rankings, no comparisons with other children, no words like "Typ", "Niveau", "besser", "schlechter", no streaks, no countdown pressure, no "don't miss" wording, no timer that shames. Report every violation with the exact text.
- Audio: sound must NEVER start by itself. It must only play after tapping a "Vorlesen" button. If sound can't be heard, still verify in Network that the mp3 requests only appear after a tap.
- Pictures: all pictures are real images (not grey placeholders). They must contain no letters or numbers and show one object.

Part 1 - Lerndetektive experiment (child view)
1. Start screen: choose "Ich bin ein Kind", then tap the Lernausweis of an alias (e.g. Fuchs-27). Check only an alias is shown, no real names, no name field.
2. Sound check ("Kannst du mich gut hören?"): tap Vorlesen, answer.
3. Go through the experiment. After each child phase the child waits; use the demo panel "Nächste Phase freigeben" to continue. Phases: beliefs (Überzeugungen), preferences (Vorlieben), guess (Vermutung), learning phase (things shown one by one with picture and/or word and sound), stars/rating, test (recognise things; there is also a delayed test in the follow-up lesson), "Nach vorne" waiting screens, class result.
4. In the learning phase: confirm each thing is shown for the same time, pictures are sharp and not cut off, the word is readable, and Vorlesen works on the screens that have the button. Report any picture that looks like something else than its word, shows text/numbers/people/several objects, or has a busy background (list the word shown).
5. Class result screen: the bar chart must show conditions only as groups, never names or rankings of children. A teacher hint "Nur zur Lernbegleitung - nicht für die Grundschulempfehlung oder Kompass 4." must be on every teacher view that shows child data (check in Part 6).

Part 2 - Strategie-Parcours, three stations (child view)
After the class result, release the Parcours with the demo panel. Stations: Wort-Werkstatt (S1), Satz-Baukasten (S2), Würfel-Baumeister (S3). For EACH station:
a) Planen: pick a goal (1-5 tasks), then a confidence smiley. Only smileys/words, no numbers as grades.
b) Five tasks. In each station do at least one task correctly at once.
c) In ONE task per station answer WRONG on purpose: open "Tipp", then "Noch mehr Hilfe" (the second only works after the first), answer wrong, read the feedback (must be neutral: no red cross, no error sound, no "falsch!"), choose "Noch einmal probieren" and answer right.
d) In ONE task per station open "Musterbeispiel ansehen" (worked example), read it, close it with "Musterbeispiel schließen".
e) Check the Vorlesen button on a task screen and on the hint text. Sound only after tapping.
f) Prüfen screen: the result sentence must compare ONLY with the child's own goal ("Du hast dein Ziel erreicht." or "Du hast N geschafft, du hattest M geplant."). In one station set goal 5 and make one task wrong twice (second wrong answer, then "Weiter") so you see the "Du hast 4 geschafft, du hattest 5 geplant." sentence. There, tap Vorlesen: you should hear it in pieces in this order: "Du hast" - number - "geschafft, du hattest" - number - "geplant." (then the question "Was hat dir geholfen?" and the strategies). Report if a part is missing, out of order, wrong number, or too choppy to understand. Then pick one or more strategy symbols ("Was hat dir geholfen?") or "Nichts davon".

Part 3 - Satz-Baukasten drag-and-drop (S2), extra detail
In S2 test BOTH ways to build a sentence:
- Tap: tap blocks in order; tapped blocks go grey; "Zurück" removes the last block; "Nochmal von vorne" empties; the finished sentence appears only when all blocks are set.
- Drag: press a block in the top row, move it (more than ~10 px) over the dashed "Dein Satz" area, release. The block must follow the finger/mouse, the area highlights, and the block appears at the end of the row. Dropping outside the area must do nothing. A short tap must still work (no accidental drag). Build the same sentence once by tapping and once by dragging: the resulting sentence must be identical.
- Check the instruction text mentions both tapping and dragging.
- If you can, emulate touch (DevTools device toolbar, iPad Air) and drag with touch: the page must not scroll while you drag a block.

Part 4 - Lernprofil ("Mein Lernprofil")
After the third station release the profile phase. Check: three strengths in the past tense describing observed behaviour at a concrete station ("Du hast ..."), one "Lern-Superkraft" with a symbol, one tip. No type labels, no level, no score, no comparison, no number. Vorlesen works. Tap the smiley question "passt das?". Then open the teacher cockpit (demo panel "Lehrkraft-Ansicht"), open the profile of that child and use the print/"zum Mitnehmen" view: only alias, cards, Superkraft and tip; demo bar and buttons must disappear in print preview (Ctrl+P). Go back with the in-app buttons.

Part 5 - Follow-up lesson ("Woche später simulieren")
In the teacher/demo panel choose "Woche später simulieren" and go to the child view again. Run: sound check, delayed test, beliefs again, comparison screen, then the Superkraft question: it must name the SAME Superkraft the profile showed for this child ("Hast du diese Woche deine Lern-Superkraft ausprobiert: <Name>?"), not always "Doppelt merken". Answer, then "Fertig für heute" must appear as a clear end (no further offers, no streaks, no "come back tomorrow" pressure).

Part 6 - Teacher cockpit
Open "Ich bin Lehrkraft". Check: the Grundschulempfehlung/Kompass-4 notice is on every view with child data; results are class/group level; simulated data is marked "Simuliertes Beispiel - kein Forschungsergebnis"; the profile view per child contains words only (no numbers/scores).

Part 7 - Widths
Repeat a short pass (start, one learning screen, one S2 task incl. drag, Prüfen, profile) at: phone 375x667, phone 390x844, iPad 820x1180 portrait and 1180x820 landscape (DevTools device toolbar). Check: no horizontal scroll, buttons at least about 44 px, nothing cut off, the Vorlesen button reachable without covering content, the fixed bottom bar does not cover buttons.

Part 8 - Final checks
- Network: any request to a foreign host? (expected: none). Any 404? Any console error?
- Do any child screens show scores, types or comparisons? (expected: none)
- Reload in the middle of a task: does the app recover sensibly?

Report (in German), structured as:
1. Kurzfazit (3 Sätze): Läuft der komplette Ablauf?
2. Tabelle der Fehler: Nr | Schweregrad (blockierend / stört / klein) | Ort (Bildschirm, Breite) | Beobachtung | Erwartung
3. Bilder: alle Wörter, bei denen das Bild nicht passt oder Text/Zahlen/Personen/Mehrfachobjekte/unruhigen Hintergrund zeigt
4. Audio: was hat funktioniert, was nicht (besonders der zusammengesetzte Prüfen-Satz)
5. Verstöße gegen die Regeln (Fremdhosts, Wertungs-/Typ-Wörter, Autoplay, Druck-Muster) - mit genauem Text
6. Genau 5 Verbesserungsvorschläge aus Sicht eines 9-jährigen Kindes (konkret, kurz, je ein Satz Begründung)
Erfinde nichts: Wenn du etwas nicht prüfen konntest, schreibe das ausdrücklich.
```
