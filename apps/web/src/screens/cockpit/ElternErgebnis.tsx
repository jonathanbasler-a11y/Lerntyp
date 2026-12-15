import { STATIONEN, dauerJeTeil, indikatoren, type EventEnvelope, type Station, type Strategie } from '@lerntyp/shared';
import { ProfilInhalt } from '../../components/ProfilInhalt';
import { daten } from '../../lerndetektive/daten';
import type { Klasse } from '../../lerndetektive/hooks';
import { anzeigeFuer } from '../../parcours/profil';
import { fuelle, t, type TextKey } from '../../text';

type UAntwort = 'stimmt' | 'stimmt_nicht' | 'weiss_nicht';

/** Verhalten, das als Satz erscheint (Reihenfolge der Anzeige). `geholfen` und `begruendung` stehen separat. */
const SAETZE = ['ziel', 'beispiel', 'hinweis', 'zweiter_versuch', 'begruendung'] as const;

const geholfenListe = (ereignisse: readonly EventEnvelope[], station: Station): string[] => {
  const namen = new Set<Strategie>();
  for (const e of ereignisse) if (e.modul === 'parcours' && e.typ === 'hilfreich_gewaehlt' && e.payload['station'] === station) for (const s of e.payload['strategien'] as Strategie[]) namen.add(s);
  return [...namen].map((s) => t(`strategie.${s}` as TextKey));
};

function dauerText(minuten: number): string {
  if (minuten < 1) return t('eltern.dauer.unter_1');
  return minuten === 1 ? t('eltern.dauer.eine') : fuelle(t('eltern.dauer.minuten'), { n: minuten });
}

/** Letzte Antwort zu einer Aussage und Zeitpunkt. */
function antwortZu(ereignisse: readonly EventEnvelope[], id: string, zeitpunkt: 'vorher' | 'nachher'): UAntwort | null {
  const e = ereignisse.filter((x) => x.modul === 'lerndetektive' && x.typ === 'ueberzeugung_beantwortet' && x.payload['item_id'] === id && x.payload['zeitpunkt'] === zeitpunkt).at(-1);
  return e ? (e.payload['antwort'] as UAntwort) : null;
}

/**
 * „Ergebnis für Eltern“ (nur Demo): ein Blatt pro Alias zum Ausdrucken oder Speichern als PDF.
 * Zeigt Lernprofil, beobachtetes Verhalten in Worten, Dauer je Teil und die Antworten des Kindes.
 * Nie Vorlieben, Erkennungswerte, Ergebnisse der Lerndetektive je Bedingung, Prozente oder Vergleiche.
 */
export function ElternErgebnis({ klasse, alias, onZurueck }: { klasse: Klasse; alias: string; onZurueck: () => void }) {
  const eigene = klasse.ereignisse.filter((e) => e.teilnehmer_alias === alias);
  const anzeige = anzeigeFuer(eigene);
  const ind = indikatoren(eigene);
  const dauer = dauerJeTeil(eigene);
  const passt = eigene.filter((e) => e.modul === 'profil' && e.typ === 'profil_passt').at(-1);
  const smiley = passt ? Number(passt.payload['smiley']) : null;
  const sk = eigene.filter((e) => e.modul === 'profil' && e.typ === 'superkraft_ausprobiert').at(-1);
  const skAntwort = sk ? (sk.payload['antwort'] as 'ja' | 'ein_bisschen' | 'nein') : null;
  const datum = new Date().toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const uText = (a: UAntwort | null) => (a ? t(`kind.u.${a}` as TextKey) : t('eltern.antworten.offen'));

  return (
    <section className="druck-seite" aria-labelledby="h" data-testid="eltern-ansicht">
      <div className="no-print druck-leiste">
        <button type="button" className="btn btn-primary" data-testid="eltern-pdf" onClick={() => window.print()}>
          {t('eltern.pdf')}
        </button>
        <button type="button" className="btn btn-quiet" data-testid="eltern-zurueck" onClick={onZurueck}>
          {t('eltern.zurueck')}
        </button>
      </div>
      <article className="druck-blatt eltern-blatt" data-testid="eltern-blatt">
        <h1 id="h">{t('eltern.titel')}</h1>
        <p className="druck-alias" data-testid="eltern-alias">
          {fuelle(t('eltern.alias_datum'), { alias, datum })}
        </p>
        <p className="eltern-hinweis" data-testid="eltern-demo-hinweis">
          {t('eltern.demo_hinweis')}
        </p>
        <p className="eltern-hinweis" role="note" data-testid="eltern-hinweis">
          {t('hinweis.lernbegleitung')}
        </p>

        <h2>{t('profil.titel')}</h2>
        <ProfilInhalt anzeige={anzeige} ueberschrift="h3" />

        <h2>{t('eltern.beobachtet.titel')}</h2>
        <p className="hint">{t('eltern.beobachtet.einleitung')}</p>
        <div data-testid="eltern-beobachtet">
          {STATIONEN.map((s) => {
            const saetze = SAETZE.filter((v) => ind[v][s]).map((v) => ({
              id: v,
              text: t(`eltern.beobachtet.${v}` as TextKey),
            }));
            const geholfen = geholfenListe(eigene, s);
            if (geholfen.length > 0)
              saetze.push({
                id: 'geholfen' as (typeof SAETZE)[number],
                text: fuelle(t('eltern.beobachtet.geholfen'), {
                  liste: geholfen.join(', '),
                }),
              });
            return (
              <div key={s} data-station={s}>
                <h3>{t(`parcours.station.${s}.titel` as TextKey)}</h3>
                {saetze.length === 0 ? (
                  <p className="hint">{t('eltern.beobachtet.keine')}</p>
                ) : (
                  <ul className="eltern-saetze">
                    {saetze.map((z) => (
                      <li key={z.id} data-verhalten={z.id}>
                        {z.text}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {dauer.length > 0 && (
          <>
            <h2>{t('eltern.dauer.titel')}</h2>
            <ul className="eltern-dauer" data-testid="eltern-dauer">
              {dauer.map((d) => (
                <li key={d.teil} data-teil={d.teil}>
                  <span>{t(`eltern.dauer.${d.teil}` as TextKey)}</span>
                  <strong>{dauerText(d.minuten)}</strong>
                </li>
              ))}
            </ul>
          </>
        )}

        <h2>{t('eltern.antworten.titel')}</h2>
        <div data-testid="eltern-antworten">
          <h3>{t('profil.passt')}</h3>
          <p>{smiley ? t(`profil.smiley.${smiley}` as TextKey) : t('eltern.antworten.keine_passt')}</p>
          <h3>{t('eltern.antworten.aussagen')}</h3>
          <ul className="eltern-aussagen">
            {daten.ueberzeugungen.map((u) => (
              <li key={u.id}>
                <span>{u.text}</span>
                <span>
                  {fuelle(t('eltern.antworten.vorher_nachher'), {
                    vorher: uText(antwortZu(eigene, u.id, 'vorher')),
                    nachher: uText(antwortZu(eigene, u.id, 'nachher')),
                  })}
                </span>
              </li>
            ))}
          </ul>
          <h3>{t('eltern.antworten.superkraft')}</h3>
          <p>{skAntwort ? t(`kind.superkraft.${skAntwort}` as TextKey) : t('eltern.antworten.keine_superkraft')}</p>
        </div>

        <h2>{t('eltern.notizen.titel')}</h2>
        {(['eltern.notizen.bilder', 'eltern.notizen.gehakt', 'eltern.notizen.sonst'] as const).map((k) => (
          <div key={k} className="eltern-notiz">
            <h3>{t(k)}</h3>
            <div className="eltern-zeile" />
            <div className="eltern-zeile" />
            <div className="eltern-zeile" />
          </div>
        ))}
      </article>
    </section>
  );
}
