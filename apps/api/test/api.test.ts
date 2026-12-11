import { afterEach, describe, expect, it } from 'vitest';
import { PHASEN_FOLGE, PHASEN_STUNDE } from '@lerntyp/shared';
import { auth, ereignis, inhalte, neuesSystem, sofortTestEreignisse, type System } from './helpers';

const HINWEIS = 'Nur zur Lernbegleitung – nicht für die Grundschulempfehlung oder Kompass 4.';
type Kind = { alias: string } & Awaited<ReturnType<System['beitritt']>>;
let sys: System | undefined;
afterEach(async () => {
  await sys?.app.close();
  sys = undefined;
});

const post = (s: System, token: string, url: string, payload: unknown) => s.app.inject({ method: 'POST', url, headers: auth(token), payload: payload as object });
const get = (s: System, token: string, url: string) => s.app.inject({ method: 'GET', url, headers: auth(token) });

describe('Ereignis-Upload', () => {
  it('ist idempotent: derselbe Batch zweimal wird einmal gespeichert und als vorhanden gemeldet', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const alias = sys.aliasse[0]!;
    const k = await sys.beitritt(sitzung.code, alias);
    const batch = [
      ereignis(sitzung.id, alias, 0, 'start', 'beitritt'),
      ereignis(sitzung.id, alias, 1, 'lerndetektive', 'audio_check', { ok: true }),
      ereignis(sitzung.id, alias, 2, 'lerndetektive', 'audio_check', { ok: false }),
    ];
    const erst = await post(sys, k.token, '/api/ereignisse', { ereignisse: batch });
    expect(erst.statusCode).toBe(200);
    expect(erst.json()).toMatchObject({ gespeichert: 3, bereits_vorhanden: 0, bestaetigung: [{ alias, bestaetigt_bis: 2, luecken: [] }] });
    const zweit = await post(sys, k.token, '/api/ereignisse', { ereignisse: batch });
    expect(zweit.json()).toMatchObject({ gespeichert: 0, bereits_vorhanden: 3, bereits_vorhanden_ids: batch.map((e) => e.id) });
    expect(await sys.repo.ereignisse({ sitzungIds: [sitzung.id], alias })).toHaveLength(3);
  });

  it('meldet Lücken in der client_seq', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const alias = sys.aliasse[0]!;
    const k = await sys.beitritt(sitzung.code, alias);
    const r = await post(sys, k.token, '/api/ereignisse', {
      ereignisse: [ereignis(sitzung.id, alias, 0, 'start', 'beitritt'), ereignis(sitzung.id, alias, 3, 'lerndetektive', 'audio_check', { ok: true })],
    });
    expect(r.json().bestaetigung[0]).toMatchObject({ bestaetigt_bis: 0, luecken: [1, 2] });
  });

  it('lehnt ein ungültiges Ereignis mit 400 ab und speichert nichts (alles oder nichts)', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const alias = sys.aliasse[0]!;
    const k = await sys.beitritt(sitzung.code, alias);
    const gut = ereignis(sitzung.id, alias, 0, 'start', 'beitritt');
    const schlecht = ereignis(sitzung.id, alias, 1, 'lerndetektive', 'audio_check', { ok: 'ja', freitext: 'x' });
    const r = await post(sys, k.token, '/api/ereignisse', { ereignisse: [gut, schlecht] });
    expect(r.statusCode).toBe(400);
    expect(r.json().fehler).toBe('ungueltiges_ereignis');
    expect(await sys.repo.ereignisse({ sitzungIds: [sitzung.id] })).toHaveLength(0);
    const unbekannt = await post(sys, k.token, '/api/ereignisse', { ereignisse: [ereignis(sitzung.id, alias, 0, 'lerndetektive', 'erfunden', {})] });
    expect(unbekannt.statusCode).toBe(400);
    expect(await sys.repo.ereignisse({ sitzungIds: [sitzung.id] })).toHaveLength(0);
  });

  it('lehnt fremde Aliasse und fremde Sitzungen ab (403) und verlangt ein Kinder-Token (401/403)', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const alias = sys.aliasse[0]!;
    const k = await sys.beitritt(sitzung.code, alias);
    const fremderAlias = await post(sys, k.token, '/api/ereignisse', { ereignisse: [ereignis(sitzung.id, 'Fremd-99', 0, 'start', 'beitritt')] });
    expect(fremderAlias.statusCode).toBe(403);
    const fremdeSitzung = await post(sys, k.token, '/api/ereignisse', { ereignisse: [ereignis('gibt-es-nicht', alias, 0, 'start', 'beitritt')] });
    expect(fremdeSitzung.statusCode).toBe(403);
    expect((await sys.app.inject({ method: 'POST', url: '/api/ereignisse', payload: { ereignisse: [] } })).statusCode).toBe(401);
    const lk = await sys.lehrkraftToken();
    expect((await post(sys, lk, '/api/ereignisse', { ereignisse: [ereignis(sitzung.id, alias, 0, 'start', 'beitritt')] })).statusCode).toBe(403);
  });

  it('materialisiert Antworten (03 §4.5) mit Bedingung und Korrektheit', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const alias = sys.aliasse[0]!;
    const k = await sys.beitritt(sitzung.code, alias);
    const evs = sofortTestEreignisse(sitzung.id, alias, k.teilnehmer.rotation, k.teilnehmer.seed, 'wort');
    expect((await post(sys, k.token, '/api/ereignisse', { ereignisse: evs })).statusCode).toBe(200);
    const db = (sys.repo as unknown as { db: import('better-sqlite3').Database }).db;
    const zeilen = db.prepare('SELECT bedingung, korrekt, test FROM antwort').all() as { bedingung: string | null; korrekt: number; test: string }[];
    expect(zeilen).toHaveLength(evs.length - 1);
    expect(zeilen.every((z) => z.korrekt === 1 && z.test === 'sofort')).toBe(true);
    expect(new Set(zeilen.map((z) => z.bedingung))).toEqual(new Set(['wort', 'bild', 'bild_wort', null]));
  });
});

describe('Beitritt und Rotation', () => {
  it('verteilt die Rotationen über 30 Beitritte gleichmäßig; wiederholter Beitritt ändert nichts', async () => {
    sys = await neuesSystem({ aliasse: 30 });
    const sitzung = await sys.neueSitzung();
    const rot: string[] = [];
    for (const alias of sys.aliasse) rot.push((await sys.beitritt(sitzung.code, alias)).teilnehmer.rotation);
    expect(rot.slice(0, 6)).toEqual(['ROT1', 'ROT2', 'ROT3', 'ROT1', 'ROT2', 'ROT3']);
    for (const r of ['ROT1', 'ROT2', 'ROT3']) expect(rot.filter((x) => x === r)).toHaveLength(10);
    const erneut = await sys.beitritt(sitzung.code, sys.aliasse[1]!);
    expect(erneut.teilnehmer.rotation).toBe('ROT2');
    const s = await sys.repo.sitzung(sitzung.id);
    expect(s?.join_zaehler).toBe(30);
  });

  it('weist unbekannte Codes und Aliasse einheitlich mit 404 ab', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const a = await sys.app.inject({ method: 'POST', url: '/api/beitritt', payload: { sitzungscode: 'ZZZZZZ', alias: sys.aliasse[0] } });
    const b = await sys.app.inject({ method: 'POST', url: '/api/beitritt', payload: { sitzungscode: sitzung.code, alias: 'Nobody-00' } });
    expect([a.statusCode, b.statusCode]).toEqual([404, 404]);
    expect(a.json()).toEqual(b.json());
  });

  it('stellt beim Beitritt auf einem zweiten Tablet den Stand wieder her (Resume)', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const alias = sys.aliasse[0]!;
    const k1 = await sys.beitritt(sitzung.code, alias);
    await post(sys, k1.token, '/api/ereignisse', { ereignisse: [ereignis(sitzung.id, alias, 0, 'start', 'beitritt'), ereignis(sitzung.id, alias, 1, 'lerndetektive', 'audio_check', { ok: true })] });
    const k2 = await sys.beitritt(sitzung.code.toLowerCase(), alias);
    expect(k2.teilnehmer).toEqual(k1.teilnehmer);
    expect(k2.resume).toMatchObject({ naechste_seq: 2, bestaetigt_bis: 1 });
    expect(k2.resume.ereignisse).toHaveLength(2);
    expect(JSON.stringify(k2.resume.ereignisse)).not.toContain('empfangen_am');
  });

  it('übernimmt Rotation und Seed in die Folgestunde und verlangt dafür eine Hauptstunde', async () => {
    sys = await neuesSystem();
    const lk = await sys.lehrkraftToken();
    const ohne = await post(sys, lk, '/api/sitzung', { art: 'folge' });
    expect(ohne.statusCode).toBe(400);
    const haupt = await sys.neueSitzung('haupt', lk);
    const k = await sys.beitritt(haupt.code, sys.aliasse[0]!);
    const folge = await sys.neueSitzung('folge', lk);
    expect(folge.freigabe).toBe(PHASEN_FOLGE[0]);
    const k2 = await sys.beitritt(folge.code, sys.aliasse[0]!);
    expect(k2.teilnehmer).toEqual(k.teilnehmer);
    const s = await sys.repo.sitzung(folge.id);
    expect(s?.bezug_sitzung_id).toBe(haupt.id);
  });
});

describe('Stand und Freigabe', () => {
  it('liefert den Stand an Kind und Lehrkraft; Freigabe nur für die Lehrkraft und nur gültige Phasen', async () => {
    sys = await neuesSystem();
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    const k = await sys.beitritt(sitzung.code, sys.aliasse[0]!);
    expect(sitzung.freigabe).toBe(PHASEN_STUNDE[0]);
    expect((await sys.app.inject({ method: 'POST', url: '/api/freigabe', headers: auth(k.token), payload: { sitzung: sitzung.id, freigabe: 'lernen' } })).statusCode).toBe(403);
    expect((await post(sys, lk, '/api/freigabe', { sitzung: sitzung.id, freigabe: 'superkraft' })).statusCode).toBe(400);
    expect((await post(sys, lk, '/api/freigabe', { sitzung: sitzung.id, freigabe: 'lernen' })).statusCode).toBe(200);
    const kindStand = await get(sys, k.token, '/api/stand');
    expect(kindStand.json()).toMatchObject({ stunde: 'haupt', sitzung: sitzung.id, freigabe: 'lernen' });
    expect(kindStand.json().code).toBeUndefined();
    const lkStand = await get(sys, lk, `/api/stand?sitzung=${sitzung.id}`);
    expect(lkStand.json()).toMatchObject({ freigabe: 'lernen', code: sitzung.code });
    expect((await get(sys, k.token, '/api/stand?sitzung=anderes')).statusCode).toBe(403);
  });
});

describe('Lehrkraft-Zugang', () => {
  const lehrkraftRouten: [string, string, unknown?][] = [
    ['POST', '/api/sitzung', { art: 'haupt' }],
    ['GET', '/api/sitzungen'],
    ['POST', '/api/freigabe', { sitzung: 'x', freigabe: 'lernen' }],
    ['PATCH', '/api/teilnehmer/Fuchs-27/einwilligung', { consent_research: true }],
    ['GET', '/api/cockpit/teilnehmer'],
    ['GET', '/api/cockpit/live'],
    ['GET', '/api/cockpit/klassenergebnis'],
    ['GET', '/api/cockpit/profil/Fuchs-27'],
  ];

  it('verlangt auf allen Lehrkraft-Routen ein Token (401) und weist Kinder-Tokens ab (403)', async () => {
    sys = await neuesSystem();
    const sitzung = await sys.neueSitzung();
    const k = await sys.beitritt(sitzung.code, sys.aliasse[0]!);
    for (const [method, url, payload] of lehrkraftRouten) {
      const ohne = await sys.app.inject({ method: method as 'GET', url, ...(payload ? { payload: payload as object } : {}) });
      expect(ohne.statusCode, `${method} ${url} ohne Token`).toBe(401);
      const kindToken = await sys.app.inject({ method: method as 'GET', url, headers: auth(k.token), ...(payload ? { payload: payload as object } : {}) });
      expect(kindToken.statusCode, `${method} ${url} mit Kinder-Token`).toBe(403);
      const kaputt = await sys.app.inject({ method: method as 'GET', url, headers: auth('abc.def'), ...(payload ? { payload: payload as object } : {}) });
      expect(kaputt.statusCode, `${method} ${url} mit ungültigem Token`).toBe(401);
    }
  });

  it('meldet mit falschem Code nicht an und lässt Code mit Leerzeichen/Kleinschreibung zu', async () => {
    sys = await neuesSystem();
    const falsch = await sys.app.inject({ method: 'POST', url: '/api/lehrkraft/anmeldung', payload: { zugangscode: 'AAAA-BBBB-CCCC-DDDD' } });
    expect(falsch.statusCode).toBe(401);
    const locker = await sys.app.inject({ method: 'POST', url: '/api/lehrkraft/anmeldung', payload: { zugangscode: ` ${sys.zugangscode.toLowerCase().replaceAll('-', ' ')} ` } });
    expect(locker.statusCode).toBe(200);
  });

  it('weist ein abgelaufenes Token ab', async () => {
    sys = await neuesSystem({ config: { lehrkraftTokenSekunden: 1 } });
    const lk = await sys.lehrkraftToken();
    expect((await get(sys, lk, '/api/cockpit/teilnehmer')).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 2100));
    expect((await get(sys, lk, '/api/cockpit/teilnehmer')).statusCode).toBe(401);
  });

  it('begrenzt Anmeldeversuche (Rate-Limit)', async () => {
    sys = await neuesSystem({ config: { rateLimit: { global: 100000, anmeldung: 3, beitritt: 100000, ereignisse: 100000 } } });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await sys.app.inject({ method: 'POST', url: '/api/lehrkraft/anmeldung', payload: { zugangscode: 'AAAA-BBBB-CCCC-DDDD' } })).statusCode);
    expect(codes).toEqual([401, 401, 401, 429, 429]);
  });

  it('schützt Einwilligungen: Standard false, setzbar, unbekannter Alias 404', async () => {
    sys = await neuesSystem();
    const lk = await sys.lehrkraftToken();
    const alias = sys.aliasse[2]!;
    const liste = (await get(sys, lk, '/api/cockpit/teilnehmer')).json();
    expect(liste.hinweis).toBe(HINWEIS);
    expect(liste.teilnehmer).toHaveLength(30);
    expect(liste.teilnehmer.every((t: { consent_research: boolean }) => t.consent_research === false)).toBe(true);
    const r = await sys.app.inject({ method: 'PATCH', url: `/api/teilnehmer/${alias}/einwilligung`, headers: auth(lk), payload: { consent_research: true } });
    expect(r.json()).toMatchObject({ alias, consent_research: true, hinweis: HINWEIS });
    const danach = (await get(sys, lk, '/api/cockpit/teilnehmer')).json().teilnehmer.find((t: { alias: string }) => t.alias === alias);
    expect(danach.consent_research).toBe(true);
    expect((await sys.app.inject({ method: 'PATCH', url: '/api/teilnehmer/Nobody-00/einwilligung', headers: auth(lk), payload: { consent_research: true } })).statusCode).toBe(404);
  });
});

describe('Cockpit', () => {
  const VERBOTEN = /score|punkt|prozent|percent|quote|korrekt|richtig|falsch|rang|rank|note|d_prime|rt_ms|ergebnis|wert/i;
  const schluessel = (o: unknown, pfad: string[] = []): string[] =>
    o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [[...pfad, k].join('.'), ...schluessel(v, [...pfad, k])]) : [];

  it('Live-Fortschritt zeigt Schritt, Hilfe und Pause, aber keine Punkte, Prozente oder Ergebnisse', async () => {
    sys = await neuesSystem({ aliasse: 6 });
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    await sys.freigabe(lk, sitzung.id, 'sofort_test');
    const kinder: Kind[] = [];
    for (const alias of sys.aliasse) kinder.push({ alias, ...(await sys.beitritt(sitzung.code, alias)) });
    const [a, b] = kinder;
    await post(sys, a!.token, '/api/ereignisse', { ereignisse: sofortTestEreignisse(sitzung.id, a!.alias, a!.teilnehmer.rotation, a!.teilnehmer.seed, 'bild') });
    await post(sys, b!.token, '/api/ereignisse', {
      ereignisse: [ereignis(sitzung.id, b!.alias, 0, 'start', 'beitritt'), ereignis(sitzung.id, b!.alias, 1, 'start', 'hilfe_angefordert')],
    });
    const r = await get(sys, lk, `/api/cockpit/live?sitzung=${sitzung.id}`);
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.hinweis).toBe(HINWEIS);
    expect(body.beigetreten).toBe(6);
    expect(body.teilnehmer).toHaveLength(6);
    const zeileB = body.teilnehmer.find((z: { alias: string }) => z.alias === b!.alias);
    expect(zeileB.hilfe).toBe(true);
    const zeileA = body.teilnehmer.find((z: { alias: string }) => z.alias === a!.alias);
    expect(zeileA.schritt).toEqual(expect.any(String));
    expect(zeileA.schritt).not.toBe('unbekannt');
    const keys: string[] = body.teilnehmer.flatMap((z: object) => schluessel(z));
    expect(new Set(keys)).toEqual(new Set(['alias', 'schritt', 'hilfe', 'pausiert', 'ton_problem', 'letzte_aktivitaet']));
    expect(keys.filter((k) => VERBOTEN.test(k))).toEqual([]);
    expect(JSON.stringify(body.teilnehmer)).not.toMatch(/\d+(\.\d+)?%/);
  });

  it('erzwingt die Mindestgruppe 5 im Klassenergebnis', async () => {
    sys = await neuesSystem({ aliasse: 6 });
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    const kinder: Kind[] = [];
    for (const alias of sys.aliasse) kinder.push({ alias, ...(await sys.beitritt(sitzung.code, alias)) });
    const sende = async (k: Kind) =>
      post(sys!, k.token, '/api/ereignisse', { ereignisse: sofortTestEreignisse(sitzung.id, k.alias, k.teilnehmer.rotation, k.teilnehmer.seed, 'wort') });

    // Vor der Freigabe: nichts sichtbar.
    for (const k of kinder.slice(0, 4)) await sende(k);
    const vorher = (await get(sys, lk, `/api/cockpit/klassenergebnis?sitzung=${sitzung.id}`)).json();
    expect(vorher).toMatchObject({ sichtbar: false, ergebnis: null, grund: 'noch_nicht_freigegeben', hinweis: HINWEIS });

    await sys.freigabe(lk, sitzung.id, 'ergebnis');
    const vier = (await get(sys, lk, `/api/cockpit/klassenergebnis?sitzung=${sitzung.id}`)).json();
    expect(vier).toMatchObject({ sichtbar: true, n_kinder: 4, ergebnis: null, vergleich: null, grund: 'zu_wenige_kinder', mindestgruppe: 5 });

    await sende(kinder[4]!);
    const fuenf = (await get(sys, lk, `/api/cockpit/klassenergebnis?sitzung=${sitzung.id}`)).json();
    expect(fuenf.n_kinder).toBe(5);
    expect(fuenf.ergebnis.alle.n).toBe(5);
    expect(fuenf.ergebnis.alle.mittel.wort).not.toBeNull();
    // Alle 5 vermuten „wort“: keine Aufteilung möglich.
    expect(fuenf.ergebnis.nachVermutung).toBeNull();
    expect(fuenf.grund).toBeNull();
  });

  it('teilt nach Vermutung nur auf, wenn jede Gruppe mindestens 5 Kinder hat', async () => {
    sys = await neuesSystem({ aliasse: 11 });
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    await sys.freigabe(lk, sitzung.id, 'ergebnis');
    let i = 0;
    for (const alias of sys.aliasse) {
      const k = await sys.beitritt(sitzung.code, alias);
      const v = i++ < 5 ? 'wort' : i <= 10 ? 'bild' : 'bild_wort';
      await post(sys, k.token, '/api/ereignisse', { ereignisse: sofortTestEreignisse(sitzung.id, alias, k.teilnehmer.rotation, k.teilnehmer.seed, v) });
    }
    const r = (await get(sys, lk, `/api/cockpit/klassenergebnis?sitzung=${sitzung.id}`)).json();
    expect(r.n_kinder).toBe(11);
    // 5 + 5 + 1: das einzelne Kind „bild_wort“ landet in „andere“ (n = 1 < 5) ⇒ keine Aufteilung.
    expect(r.ergebnis.nachVermutung).toBeNull();
  });

  it('Einzelprofil liefert Karten, Superkraft und Indikatoren, aber keine Lerndetektive-Ergebnisse', async () => {
    sys = await neuesSystem({ aliasse: 3 });
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    const alias = sys.aliasse[0]!;
    const k = await sys.beitritt(sitzung.code, alias);
    const aufgabe = inhalte.parcours.s1.aufgaben[0]!.id;
    await post(sys, k.token, '/api/ereignisse', {
      ereignisse: [
        ...sofortTestEreignisse(sitzung.id, alias, k.teilnehmer.rotation, k.teilnehmer.seed, 'bild', 0),
        ereignis(sitzung.id, alias, 100, 'parcours', 'ziel_gesetzt', { station: 's1', ziel: 3 }),
        ereignis(sitzung.id, alias, 101, 'parcours', 'aufgabe_gezeigt', { station: 's1', aufgabe_id: aufgabe }),
        ereignis(sitzung.id, alias, 102, 'parcours', 'beispiel_geoeffnet', { station: 's1', aufgabe_id: aufgabe }),
      ],
    });
    const r = await get(sys, lk, `/api/cockpit/profil/${alias}`);
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.hinweis).toBe(HINWEIS);
    expect(body.profil.karten_ids.length).toBeGreaterThan(0);
    expect(inhalte.karten.superkraft).toHaveProperty(body.profil.superkraft);
    expect(body.indikatoren.ziel.s1).toBe(true);
    expect(body.indikatoren.beispiel.s1).toBe(true);
    expect(Object.keys(body).sort()).toEqual(['alias', 'hinweis', 'indikatoren', 'profil']);
    const text = JSON.stringify(body);
    for (const verboten of ['vorliebe', 'vermutung', 'korrigiert', 'trefferquote', 'd_prime', 'sofort', 'verzoegert', 'rt_ms', 'wort', 'bild']) expect(text, verboten).not.toContain(verboten);
    expect((await get(sys, lk, '/api/cockpit/profil/Nobody-00')).statusCode).toBe(404);
  });
});

describe('Schema und Header', () => {
  it('enthält keine Spalte für Namen oder Geburtsdaten', async () => {
    sys = await neuesSystem({ aliasse: 1 });
    const db = (sys.repo as unknown as { db: import('better-sqlite3').Database }).db;
    const tabellen = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    expect(tabellen).toEqual(expect.arrayContaining(['klasse', 'sitzung', 'teilnehmer', 'ereignis', 'antwort', 'beitritt']));
    const verboten = /name|vorname|nachname|geburt|birth|email|mail|ip|geraet|device/i;
    const erlaubt = new Set(['klasse.name_intern']); // nicht personenbezogene Klassenbezeichnung wie „4a“
    const spalten: string[] = [];
    for (const t of tabellen) {
      for (const c of db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]) spalten.push(`${t}.${c.name}`);
    }
    expect(spalten.filter((s) => verboten.test(s.split('.')[1]!) && !erlaubt.has(s) && s !== 'schema_migrationen.name')).toEqual([]);
    expect(spalten.filter((s) => s.startsWith('teilnehmer.'))).toEqual(
      ['id', 'klasse_id', 'alias', 'rotation', 'seed', 'consent_research', 'consent_gesetzt_am', 'erstellt_am'].map((c) => `teilnehmer.${c}`),
    );
  });

  it('setzt Sicherheits-Header auch bei Fehlern und kein CORS ohne konfigurierte Origin', async () => {
    sys = await neuesSystem();
    const r = await sys.app.inject({ method: 'GET', url: '/api/gibts-nicht', headers: { origin: 'https://fremd.example' } });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('erlaubt CORS nur für die konfigurierte Origin', async () => {
    sys = await neuesSystem({ config: { corsOrigin: 'https://app.example' } });
    const ok = await sys.app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://app.example' } });
    expect(ok.headers['access-control-allow-origin']).toBe('https://app.example');
    // Die erlaubte Origin ist fest; einer fremden Origin wird sie nie zugesprochen (der Browser blockt).
    const fremd = await sys.app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://fremd.example' } });
    expect(fremd.headers['access-control-allow-origin']).not.toBe('https://fremd.example');
  });
});
