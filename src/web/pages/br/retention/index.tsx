import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Erased, RetentionPage, RetentionProposal } from '../../../../shared/br/retention.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { say } from '../import/index.tsx';
import { CaseRef } from '../shared/CaseRef.tsx';
import '../import/import.css';

const KEY = ['retention'];
const useRetention = (me: Me) => useQuery({ queryKey: KEY, queryFn: () => api<RetentionPage>('/retention'), enabled: me.permissions.cases !== 'none' });

/** /einstellungen/loeschen */
export function Retention({ me }: { me: Me }) {
  const tx = useText();
  const qc = useQueryClient();
  useTitle(tx('br.retention.title'));
  const { data, error: failed } = useRetention(me);
  const [note, setNote] = useState<string>();
  const [error, setError] = useState<string>();
  const [erasing, setErasing] = useState<RetentionProposal>();
  const files = erasing?.reason === 'hiring_files';

  const did = async (text: string) => {
    setNote(text);
    await qc.invalidateQueries();
  };
  async function erase() {
    setError(undefined);
    try {
      const r = await api<Erased>(`/cases/${erasing!.caseId}/erase`, { method: 'POST', body: files ? { only: 'files' } : {} });
      setErasing(undefined);
      await did(tx(files ? 'br.retention.erasedFiles' : r.personAnonymised ? 'br.retention.erasedPerson' : 'br.retention.erased', { number: r.number }));
    } catch (err) {
      setError(say(err));
    }
  }

  return (
    <>
      <section aria-labelledby="retention">
        <h2 id="retention" style={{ marginBottom: 'var(--s-3)' }}>{tx('br.retention.title')}</h2>
        <p className="muted">{tx('br.retention.intro')}</p>
        {note && <p className="alert alert-ok" role="status" style={{ marginTop: 'var(--s-4)' }}>{note}</p>}
        {failed && <div className="alert alert-error" role="alert">{say(failed)}</div>}
        {!data && !failed && <div className="skeleton" style={{ width: 280 }} />}
        {data && !data.proposals.length && <p><b>{tx('br.retention.none')}</b></p>}
        {!!data?.proposals.length && (
          <ul className="uebernahmen">
            {data.proposals.map((p) => <Proposal key={`${p.caseId}${p.version}`} p={p} me={me} did={did} erase={() => { setError(undefined); setErasing(p); }} />)}
          </ul>
        )}
      </section>
      {!!data?.held.length && (
        <section className="section" aria-labelledby="held">
          <h2 id="held">{tx('br.retention.held')}</h2>
          <p className="muted">{tx('br.retention.heldText')}</p>
          <ul className="uebernahmen">
            {data.held.map((h) => <li key={h.caseId}><div><h3><Link to={`/anfragen/${h.caseId}`}>{tx('br.case.ref', { number: h.number })}</Link></h3><p>{h.holdReason}</p></div></li>)}
          </ul>
        </section>
      )}
      {me.permissions.council !== 'none' && <Papers />}
      <Sheet title={erasing ? tx(files ? 'br.retention.askFiles' : 'br.retention.askCase', { number: erasing.number }) : ''} open={!!erasing} onClose={() => setErasing(undefined)}
        footer={<><button className="btn" onClick={() => setErasing(undefined)}>{tx('br.retention.cancel')}</button><button className="btn btn-danger" onClick={() => void erase()}>{tx(files ? 'br.retention.eraseFiles' : 'br.retention.erase')}</button></>}>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <p>{tx(files ? 'br.retention.textFiles' : 'br.retention.textCase')}</p>
      </Sheet>
    </>
  );
}

function Proposal({ p, me, did, erase }: { p: RetentionProposal; me: Me; did: (text: string) => Promise<void>; erase: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [keeping, setKeeping] = useState(false);
  const [error, setError] = useState<string>();
  const canWrite = me.permissions.cases === 'write', canErase = me.permissions.council === 'write';

  async function send(e: FormEvent<HTMLFormElement>, work: (value: string) => Promise<string>) {
    e.preventDefault();
    setError(undefined);
    try {
      await did(await work(String(new FormData(e.currentTarget).get('value') ?? '')));
    } catch (err) {
      setError(say(err));
    }
  }
  const keep = async (reason: string) => {
    const r = await api<RetentionProposal>(`/cases/${p.caseId}/keep`, { method: 'POST', body: { reason } });
    return tx('br.retention.kept', { number: r.number, day: fmt.day(r.dueOn) });
  };
  const saveDay = async (dismissedOn: string) => {
    await api(`/cases/${p.caseId}`, { method: 'PATCH', ifMatch: p.version, body: { dismissedOn: dismissedOn || null } });
    return tx('br.retention.daySaved');
  };
  return (
    <li>
      <div>
        <CaseRef row={{ id: p.caseId, number: p.number, kind: p.kind, initials: null }} />
        <p>{tx(`br.retention.reason.${p.reason}`, { closed: fmt.day(p.closedOn), due: fmt.day(p.dueOn) })}</p>
        {!canErase && <p>{tx('br.retention.chairErases')}</p>}
      </div>
      <div className="actions-row" style={{ marginTop: 0 }}>
        {canWrite && !keeping && <button className="btn" onClick={() => setKeeping(true)}>{tx('br.retention.keep')}</button>}
        {canErase && !keeping && <button className="btn btn-danger" onClick={erase}>{tx(p.reason === 'hiring_files' ? 'br.retention.eraseFiles' : 'br.retention.erase')}</button>}
      </div>
      {error && !keeping && <div className="alert alert-error" role="alert">{error}</div>}
      {p.reason === 'dismissal_day_missing' && canWrite && !keeping && (
        <form className="form" onSubmit={(e) => void send(e, saveDay)}>
          <Field label={tx('br.retention.dismissedOn')} name="value" type="date" required />
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn">{tx('br.retention.saveDay')}</button></div>
        </form>
      )}
      {keeping && (
        <form className="form" onSubmit={(e) => void send(e, keep)}>
          <Field label={tx('br.retention.keepReason')} name="value" minLength={3} maxLength={300} required autoFocus hint={tx('br.retention.keepHint')} error={error} />
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary">{tx('br.retention.keepSave')}</button>
            <button type="button" className="btn" onClick={() => { setKeeping(false); setError(undefined); }}>{tx('br.retention.cancel')}</button>
          </div>
        </form>
      )}
    </li>
  );
}

function Papers() {
  const tx = useText();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { data, error } = useQuery({ queryKey: ['register-text'], queryFn: () => api<{ text: string }>('/council/register-text'), enabled: open });
  return (
    <section className="section" aria-labelledby="papers">
      <h2 id="papers">{tx('br.retention.papers')}</h2>
      <p className="muted">{tx('br.retention.papersText')}</p>
      <div className="actions-row">
        <a className="btn" href="/api/v1/council/concept.pdf" target="_blank" rel="noreferrer">{tx('br.retention.concept')}</a>
        {!open && <button className="btn" onClick={() => setOpen(true)}>{tx('br.retention.register')}</button>}
      </div>
      {error && <div className="alert alert-error" role="alert">{say(error)}</div>}
      {data && (
        <div className="field" style={{ marginTop: 'var(--s-5)', maxWidth: 720 }}>
          <label htmlFor="register-text">{tx('br.retention.registerLabel')}</label>
          <textarea id="register-text" className="input textarea registertext" readOnly lang="de" value={data.text} />
          <div className="actions-row"><button className="btn" onClick={() => void navigator.clipboard.writeText(data.text).then(() => setCopied(true))}>{tx(copied ? 'br.retention.copied' : 'br.retention.copy')}</button></div>
        </div>
      )}
    </section>
  );
}

/** Overview: how many closed cases are due for erasure; nothing when there are none. */
export function RetentionLine({ me }: { me: Me }) {
  const tx = useText();
  const count = useRetention(me).data?.proposals.length ?? 0;
  if (!count) return null;
  return (
    <section className="section" aria-label={tx('br.retention.title')}>
      <p>{tx(count === 1 ? 'br.retention.line.one' : 'br.retention.line.many', { count })} <Link to="/einstellungen/loeschen">{tx('br.retention.look')}</Link></p>
    </section>
  );
}
