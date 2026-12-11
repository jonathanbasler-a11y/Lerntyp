import { useEffect, useState } from 'react';
import type { LiveClient, SitzungInfo } from '../../api/live';
import { symbolFuer } from '../../aliasSymbol';
import { QrCode } from '../../components/QrCode';
import { qrInhalt } from '../../lernausweis-qr';
import { fuelle, t } from '../../text';
import { nachAlias } from './hilfen';

/** „Lernausweise drucken“: je Alias Tiersymbol, Alias und QR-Code (Sitzungscode + Alias, kein Name). */
export function AusweiseDruck({ client, sitzung, hinweis, onHinweis, onZurueck }: { client: LiveClient; sitzung: SitzungInfo; hinweis: string; onHinweis: (h: string) => void; onZurueck: () => void }) {
  const [aliasse, setAliasse] = useState<string[]>([]);

  useEffect(() => {
    let aktiv = true;
    client.teilnehmerListe().then((r) => {
      if (!aktiv) return;
      setAliasse(r.teilnehmer.map((k) => k.alias).sort(nachAlias));
      onHinweis(r.hinweis);
    }, () => undefined);
    return () => {
      aktiv = false;
    };
  }, [client, onHinweis]);

  return (
    <section className="druck-seite druck-ausweise" aria-labelledby="h" data-testid="ausweise-ansicht">
      <div className="no-print druck-leiste">
        <button type="button" className="btn btn-primary" data-testid="druck-knopf" onClick={() => window.print()}>
          {t('ausweise.drucken')}
        </button>
        <button type="button" className="btn btn-quiet" data-testid="druck-zurueck" onClick={onZurueck}>
          {t('ausweise.zurueck')}
        </button>
      </div>
      <h1 id="h" className="no-print">
        {t('ausweise.titel')}
      </h1>
      <ul className="ausweise">
        {aliasse.map((alias) => (
          <li key={alias} className="ausweis" data-testid="ausweis" data-alias={alias}>
            <span className="ausweis-symbol" aria-hidden="true">
              {symbolFuer(alias)}
            </span>
            <strong className="ausweis-alias">{alias}</strong>
            <QrCode inhalt={qrInhalt(sitzung.code, alias)} beschriftung={fuelle(t('ausweise.qr_label'), { alias })} groesse={150} />
            <span className="ausweis-code">{fuelle(t('ausweise.code'), { code: sitzung.code })}</span>
            <span className="ausweis-hinweis">{t('ausweise.kind_hinweis')}</span>
          </li>
        ))}
      </ul>
      <p className="notice no-print" role="note" data-testid="hinweis-lernbegleitung">
        {hinweis}
      </p>
    </section>
  );
}
