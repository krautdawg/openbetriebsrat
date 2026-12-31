import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { type Absence, type accountInvitation, type CouncilPage, type Mandate, type standInProposal, type Term } from '../../../../shared/br/council.ts';
import { GENDERS, MANDATE_KINDS, type MandateKind, OFFICES } from '../../../../shared/br/common.ts';
import { addDays, maxDate } from '../../../../shared/dates.ts';
import type { StandInProposal } from '../../../../shared/br/standIn.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { ActForm, notOver, Pick, running, useSeat } from './parts.tsx';
import { StandInWords } from './StandInWords.tsx';

const elected = (kind: MandateKind) => kind === 'member' || kind === 'substitute';

/** People with their place on the list or their votes in front, as in the result of the election. */
export function MandateList({ label, rows, term, page, absences = [], free = 0, onOpen }: { label: string; rows: Mandate[]; term: Term; page: CouncilPage; absences?: Absence[]; free?: number; onOpen?: (m: Mandate) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const today = todayLocal();
  const about = (m: Mandate) => {
    const away = absences.find((a) => a.mandateId === m.id && a.startsOn <= today);
    return [
      !elected(m.kind) && tx(`br.council.kind.${m.kind}`),
      ...page.offices.filter((o) => o.mandateId === m.id).map((o) => o.startsOn > today ? tx('br.council.row.officeFrom', { office: tx(`br.office.${o.office}`), day: fmt.day(o.startsOn) }) : tx(`br.office.${o.office}`)),
      m.casesAllowedOn && tx('br.council.row.cases'),
      m.startsOn > today && tx('br.council.row.from', { day: fmt.day(m.startsOn) }),
      m.endsOn && tx('br.council.row.until', { day: fmt.day(m.endsOn) }),
      away && tx('br.council.row.away', { day: fmt.day(away.endsOn) }),
    ].filter(Boolean).join(', ');
  };
  const place = (m: Mandate) => {
    const [big, small] = term.election === 'lists' ? [m.listPlace, m.listLabel ? tx('br.council.row.list', { list: m.listLabel }) : tx('br.council.row.noList')] : [m.votes, tx('br.council.row.votes')];
    return <p className="platz"><b>{big ?? '?'}</b> <span>{small}</span></p>;
  };
  return (
    <ul className="sitze" aria-label={label}>
      {rows.map((m) => (
        <li key={m.id}>
          {elected(m.kind) && place(m)}
          <div className="wer">
            <h3>{onOpen ? <button onClick={() => onOpen(m)}>{m.person.name}</button> : m.person.name}</h3>
            <p>{about(m)}</p>
          </div>
          <p className="zugang">{tx(`br.council.account.${m.account}`)}</p>
        </li>
      ))}
      {Array.from({ length: free }, (_, i) => <li key={i} className="frei"><p className="platz" /><div className="wer"><h3>{tx('br.council.row.free')}</h3></div></li>)}
    </ul>
  );
}

const number = (v: string | undefined) => (v ? Number(v) : null);
/** What decides who follows whom, or the resolutions behind an office account. */
function SeatFields({ kind, term, labels, m, at }: { kind: MandateKind; term: Term; labels: string[]; m?: Mandate; at: (f: string) => string | undefined }) {
  const tx = useText();
  if (kind === 'office') return (
    <>
      <Field label={tx('br.council.field.allowedOn')} name="allowedOn" type="date" max={todayLocal()} required defaultValue={m?.allowedOn ?? ''} hint={tx('br.council.field.allowedOnHint')} error={at('allowedOn')} />
      <Field label={tx('br.council.field.casesAllowedOn')} name="casesAllowedOn" type="date" max={todayLocal()} defaultValue={m?.casesAllowedOn ?? ''} hint={tx('br.council.field.casesAllowedOnHint')} error={at('casesAllowedOn')} />
    </>
  );
  if (!elected(kind)) return null;
  return (
    <>
      {term.election === 'lists' ? (
        <div className="form-row">
          <Field label={tx('br.council.field.list')} name="listLabel" list="lists" maxLength={80} defaultValue={m?.listLabel ?? ''} hint={tx('br.council.field.listHint')} error={at('listLabel')} />
          <Field label={tx('br.council.field.place')} name="listPlace" type="number" min={1} max={500} defaultValue={m?.listPlace ?? ''} hint={tx('br.council.field.placeHint')} error={at('listPlace')} />
          <datalist id="lists">{labels.map((l) => <option key={l} value={l} />)}</datalist>
        </div>
      ) : <Field label={tx('br.council.field.votes')} name="votes" type="number" min={0} defaultValue={m?.votes ?? ''} hint={tx('br.council.field.votesHint')} error={at('votes')} />}
      <Pick label={tx('br.council.field.gender')} name="gender" defaultValue={m?.gender ?? ''} hint={tx('br.council.field.genderHint')} options={[['', tx('br.council.gender.none')], ...GENDERS.map((g) => [g, tx(`br.council.gender.${g}`)] as const)]} />
    </>
  );
}
const seatBody = (f: Record<string, string>, kind: MandateKind, term: Term) => ({
  ...(elected(kind) && { gender: f.gender || null, ...(term.election === 'lists' ? { listLabel: f.listLabel || null, listPlace: number(f.listPlace) } : { votes: number(f.votes) }) }),
  ...(kind === 'office' && { allowedOn: f.allowedOn || null, casesAllowedOn: f.casesAllowedOn || null }),
});
const labelsOf = (rows: Mandate[]) => [...new Set(rows.map((m) => m.listLabel).filter((l) => l !== null))].sort();

/** Enters one person after the other: the sheet stays open until all are in. */
export function AddSheet({ term, page, open, onClose }: { term: Term; page: CouncilPage; open: boolean; onClose: () => void }) {
  const tx = useText();
  const [kind, setKind] = useState<MandateKind>('member');
  const [person, setPerson] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const today = todayLocal(), rows = term.id === page.next?.id ? page.nextMandates : page.mandates;
  // Known from the council of today, or from before: the account stays with the person.
  const known = [...new Map([...page.mandates, ...page.nextMandates].map((m) => [m.person.id, m.person.name])).entries()].filter(([id]) => !rows.some((m) => m.person.id === id && notOver(m, today)));
  const chosen = known.some(([id]) => id === person) ? person : '';
  return (
    <Sheet title={tx('br.council.add')} open={open} onClose={() => { setAdded([]); onClose(); }}>
      {added.length > 0 && <p className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>{tx('br.council.added', { name: added.at(-1)! })}</p>}
      {open && (
        <ActForm key={added.length} label={tx('br.council.add')} submit={tx('br.council.addSubmit')} onCancel={onClose}
          send={(f) => api<Mandate>('/mandates', { method: 'POST', body: { termId: term.id, kind, person: chosen ? { id: chosen } : { lastName: f.lastName, firstName: f.firstName || null }, startsOn: f.startsOn, ...seatBody(f, kind, term) } })}
          done={(m) => setAdded([...added, m.person.name])}>
          {(at) => (
            <>
              <Pick label={tx('br.council.field.kind')} value={kind} onChange={(e) => setKind(e.target.value as MandateKind)} options={MANDATE_KINDS.map((k) => [k, tx(`br.council.kind.${k}`)])} />
              {known.length > 0 && <Pick label={tx('br.council.field.person')} value={chosen} onChange={(e) => setPerson(e.target.value)} options={[['', tx('br.council.field.newPerson')], ...known]} />}
              {!chosen && (
                <div className="form-row">
                  <Field label={tx('br.council.field.firstName')} name="firstName" maxLength={80} error={at('person.firstName')} />
                  <Field label={tx('br.council.field.lastName')} name="lastName" required maxLength={80} error={at('person.lastName')} />
                </div>
              )}
              <SeatFields kind={kind} term={term} labels={labelsOf(rows)} at={at} />
              <Field key={kind} label={tx('br.council.field.startsOn')} name="startsOn" type="date" required min={term.startsOn} defaultValue={kind === 'office' ? maxDate(today, term.startsOn) : term.startsOn} error={at('startsOn')} />
            </>
          )}
        </ActForm>
      )}
    </Sheet>
  );
}

type Act = 'edit' | 'account' | 'office' | 'up' | 'end';

/** One person: the facts, and one action at a time. */
export function MandateSheet({ m, term, page, canWrite, onClose }: { m: Mandate; term: Term; page: CouncilPage; canWrite: boolean; onClose: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const seat = useSeat();
  const [act, setAct] = useState<Act>();
  const [invite, setInvite] = useState<z.infer<typeof accountInvitation>>();
  const [vacancy, setVacancy] = useState<{ proposal: StandInProposal; from: string }>();
  const today = todayLocal(), rows = [...page.mandates, ...page.nextMandates], back = { onCancel: () => setAct(undefined) };
  const acts: Act[] = !canWrite || !notOver(m, today) ? [] : [
    ...(m.kind === 'member' && term.active ? ['office' as const] : []), ...(m.kind === 'substitute' && term.active ? ['up' as const] : []),
    ...(m.account === 'none' || m.account === 'invited' ? ['account' as const] : []), ...(elected(m.kind) || m.kind === 'office' ? ['edit' as const] : []), 'end',
  ];
  const facts: [string, ReactNode][] = [
    [tx('br.council.field.kind'), tx(`br.council.kind.${m.kind}`)],
    ...page.offices.filter((o) => o.mandateId === m.id).map((o): [string, ReactNode] => [tx('br.council.fact.office'), `${tx(`br.office.${o.office}`)}, ${tx(o.endsOn ? 'br.council.fact.span' : 'br.council.fact.since', { from: fmt.day(o.startsOn), to: fmt.day(o.endsOn) })}`]),
    ...(elected(m.kind) ? [[tx('br.council.fact.seat'), seat(m, term.election)], [tx('br.council.field.gender'), tx(`br.council.gender.${m.gender ?? 'none'}`)]] as [string, ReactNode][] : []),
    [tx('br.council.fact.mandate'), tx(m.endsOn ? 'br.council.fact.span' : 'br.council.fact.since', { from: fmt.day(m.startsOn), to: fmt.day(m.endsOn) })],
    ...(m.endReason ? [[tx('br.council.fact.reason'), m.endReason] as [string, ReactNode]] : []),
    ...(m.kind === 'office' ? [[tx('br.council.fact.allowed'), fmt.day(m.allowedOn)], [tx('br.council.fact.cases'), m.casesAllowedOn ? fmt.day(m.casesAllowedOn) : tx('br.council.fact.casesClosed')]] as [string, ReactNode][] : []),
    [tx('br.council.fact.account'), tx(`br.council.account.${m.account}`)],
  ];
  const forms: Record<Act, () => ReactNode> = {
    edit: () => (
      <ActForm {...back} label={tx('br.council.act.edit')} submit={tx('br.council.act.editSubmit')} done={() => setAct(undefined)} send={(f) => api(`/mandates/${m.id}`, { method: 'PATCH', ifMatch: m.version, body: seatBody(f, m.kind, term) })}>
        {(at) => <SeatFields kind={m.kind} term={term} labels={labelsOf(rows)} m={m} at={at} />}
      </ActForm>
    ),
    account: () => (
      <ActForm {...back} label={tx('br.council.act.account')} submit={tx('br.council.act.accountSubmit')} done={(i: z.infer<typeof accountInvitation>) => { setInvite(i); setAct(undefined); }} send={(f) => api<z.infer<typeof accountInvitation>>(`/mandates/${m.id}/account`, { method: 'POST', body: { email: f.email, lang: f.lang } })}>
        {(at) => (
          <>
            <p className="muted">{tx(m.account === 'invited' ? 'br.council.account.again' : m.kind === 'substitute' ? 'br.council.account.substitute' : 'br.council.account.intro')}</p>
            <Field label={tx('br.council.field.email')} name="email" type="email" required autoComplete="off" hint={tx('br.council.field.emailHint')} error={at('email')} />
            <Pick label={tx('br.council.field.lang')} name="lang" defaultValue="de" options={[['de', 'Deutsch'], ['en', 'English']]} />
          </>
        )}
      </ActForm>
    ),
    office: () => (
      <ActForm {...back} label={tx('br.council.act.office')} submit={tx('br.council.act.officeSubmit')} done={() => setAct(undefined)} send={(f) => api('/council-offices', { method: 'POST', body: { mandateId: m.id, office: f.office, startsOn: f.startsOn } })}>
        {(at) => (
          <>
            <fieldset className="choice"><legend>{tx('br.council.fact.office')}</legend>{OFFICES.map((o) => <label key={o}><input type="radio" name="office" value={o} required /><span className="o">{tx(`br.office.${o}`)}</span></label>)}</fieldset>
            <Field label={tx('br.council.field.from')} name="startsOn" type="date" required defaultValue={maxDate(today, m.startsOn)} hint={tx('br.council.field.officeHint')} error={at('startsOn')} />
          </>
        )}
      </ActForm>
    ),
    up: () => <MoveUp {...back} substitutes={[m]} term={term} from={today} done={onClose} />,
    end: () => (
      <ActForm {...back} label={tx('br.council.act.end')} submit={tx('br.council.act.endSubmit')}
        send={(f) => api<{ mandate: Mandate; moveUp: z.infer<typeof standInProposal> | null }>(`/mandates/${m.id}/end`, { method: 'POST', body: { lastDay: f.lastDay, reason: f.reason } })}
        done={(r) => { setAct(undefined); if (r.moveUp && term.active) setVacancy({ proposal: r.moveUp, from: addDays(r.mandate.endsOn!, 1) }); else onClose(); }}>
        {(at) => (
          <>
            <p className="muted">{tx('br.council.act.endIntro')}</p>
            <Field label={tx('br.council.field.lastDay')} name="lastDay" type="date" required min={m.startsOn} defaultValue={maxDate(m.endsOn ?? today, m.startsOn)} error={at('lastDay')} />
            <Field label={tx('br.council.field.reason')} name="reason" required minLength={3} maxLength={300} hint={tx('br.council.field.reasonHint')} error={at('reason')} />
          </>
        )}
      </ActForm>
    ),
  };
  return (
    <Sheet title={vacancy ? tx('br.council.up.title') : m.person.name} open onClose={onClose}>
      {vacancy ? (
        <>
          <section className="sheet-section"><StandInWords proposal={vacancy.proposal} /></section>
          <section className="sheet-section">
            <MoveUp substitutes={page.mandates.filter((x) => x.kind === 'substitute' && running(x, vacancy.from))} proposal={vacancy.proposal} term={term} from={vacancy.from} done={onClose} onCancel={onClose} cancel={tx('br.council.up.later')} />
          </section>
        </>
      ) : (
        <>
          <section className="sheet-section">
            {invite && <InviteLink invite={invite} />}
            <dl className="facts">{facts.map(([k, v], i) => <div key={i} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {canWrite && m.account === 'locked' && <p style={{ marginTop: 'var(--s-3)' }}><Link to="/einstellungen/zugaenge">{tx('br.council.account.unlock')}</Link></p>}
          </section>
          {act ? <section className="sheet-section" key={act}><h3>{tx(`br.council.act.${act}`)}</h3>{forms[act]()}</section>
            : acts.length > 0 && <section className="sheet-section council-acts">{acts.map((a) => <button key={a} className={`btn${a === 'end' ? ' btn-danger' : ''}`} onClick={() => { setInvite(undefined); setAct(a); }}>{tx(a === 'account' && m.account === 'invited' ? 'br.council.act.accountAgain' : `br.council.act.${a}`)}</button>)}</section>}
        </>
      )}
    </Sheet>
  );
}

function InviteLink({ invite }: { invite: z.infer<typeof accountInvitation> }) {
  const tx = useText();
  return (
    <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>
      <p style={{ marginBottom: 'var(--s-2)' }}>{tx(invite.mailed ? 'settings.users.mailed' : 'settings.users.notMailed')}</p>
      <div className="token-once">{invite.inviteLink}</div>
      <button className="btn" style={{ marginTop: 'var(--s-2)' }} onClick={() => void navigator.clipboard?.writeText(invite.inviteLink)}>{tx('settings.users.copyLink')}</button>
    </div>
  );
}

/** A substitute takes a seat for good. With a proposal its reason is filled in; decided by hand, the council writes its own. */
function MoveUp({ substitutes, proposal, term, from, done, onCancel, cancel }: { substitutes: Mandate[]; proposal?: StandInProposal; term: Term; from: string; done: () => void; onCancel: () => void; cancel?: string }) {
  const tx = useText();
  const seat = useSeat();
  const c = proposal?.candidate, fixed = !proposal ? substitutes[0]?.id : c?.mandateId;
  if (!fixed && !substitutes.length) return <button className="btn" onClick={onCancel}>{cancel}</button>;
  return (
    <ActForm label={tx('br.council.act.up')} submit={tx('br.council.act.upSubmit')} done={done} onCancel={onCancel} cancel={cancel} send={(f) => api(`/mandates/${fixed ?? f.who}/move-up`, { method: 'POST', body: { from: f.from, reason: f.reason } })}>
      {(at) => (
        <>
          {!fixed && <Pick label={tx('br.council.up.who')} name="who" required defaultValue="" options={[['', tx('br.council.up.choose')], ...substitutes.map((s) => [s.id, `${s.person.name}, ${seat(s, term.election)}`] as const)]} />}
          <Field label={tx('br.council.field.from')} name="from" type="date" required defaultValue={from} error={at('from')} />
          <Field label={tx('br.council.up.why')} name="reason" required minLength={3} maxLength={300} defaultValue={c ? tx(`br.council.up.${c.rule}`) : ''} hint={tx('br.council.up.whyHint')} error={at('reason')} />
        </>
      )}
    </ActForm>
  );
}
