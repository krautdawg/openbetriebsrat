import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../shared/auth.ts';
import { HOSTING_SHAPES, LANDS, type Land, type LocalHoliday } from '../../../shared/br/common.ts';
import type { CouncilSettings as Settings, CouncilSettingsAnswer } from '../../../shared/br/settings.ts';
import { Field } from '../../components/Field.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { webExtension } from '../../extensions.ts';
import { useText } from '../../lang/index.ts';
import { LocalHolidays } from '../CouncilSetup.tsx';

const KEY = ['council-settings'];
const say = (e: unknown) => (e instanceof ApiError ? (e.problem.errors?.[0]?.message ?? [e.problem.title, e.problem.detail].filter(Boolean).join(' ')) : String(e));

/** What deadlines and letters are calculated from, who can read the data, and the two switches of the council. */
export function CouncilSettings({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('br.settings.title'));
  const [note, setNote] = useState<string>();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => api<CouncilSettingsAnswer>('/council/settings') });
  if (!data) return <div className="skeleton" style={{ width: 280 }} />;
  const s = data.settings;
  if (!s) return <p className="muted">{tx('br.notSetUp')}</p>;
  const canWrite = me.permissions.council === 'write';
  return (
    <>
      {note && <p className="alert alert-ok" role="status">{note}</p>}
      <Details key={s.version} s={s} notes={data.hostingNotes} fixed={data.hostingFixed} canWrite={canWrite} setNote={setNote} />
      <Factor s={s} canWrite={canWrite} />
      <Agents s={s} canWrite={canWrite} />
    </>
  );
}

function Details({ s, notes, fixed, canWrite, setNote }: { s: Settings; notes: CouncilSettingsAnswer['hostingNotes']; fixed: CouncilSettingsAnswer['hostingFixed']; canWrite: boolean; setNote: (note?: string) => void }) {
  const tx = useText();
  const qc = useQueryClient();
  const [land, setLand] = useState<Land>(s.land);
  const [local, setLocal] = useState<LocalHoliday[]>(s.localHolidays);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const field = (name: string) => error?.fieldError(name);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(undefined);
    setNote(undefined);
    try {
      const r = await api<CouncilSettingsAnswer>('/council/settings', { method: 'PATCH', ifMatch: s.version, body: {
        employerName: f.employerName, establishment: f.establishment, land, localHolidays: local, overTwenty: f.overTwenty === 'yes', hostingShape: f.hostingShape,
        officeClosesAt: f.officeClosesAt, inviteDays: f.inviteDays === '' ? null : Number(f.inviteDays), rulesAdoptedOn: f.rulesAdoptedOn || null, videoClauseOn: f.videoClauseOn || null,
      } });
      setNote(r.movedCases ? tx(r.movedCases === 1 ? 'br.settings.moved.one' : 'br.settings.moved.many', { count: r.movedCases }) : tx('br.settings.saved'));
      qc.setQueryData(KEY, r);
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 412) {
        await qc.invalidateQueries({ queryKey: KEY });
        setNote(tx('br.settings.changed'));
      } else setError(err instanceof ApiError ? err : new ApiError({ type: 'unknown', title: tx('br.setup.failed'), status: 0 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form council-form" onSubmit={save} noValidate aria-labelledby="council">
      <div>
        <h2 id="council">{tx('br.settings.title')}</h2>
        <p className="muted">{tx('br.settings.intro')}</p>
      </div>
      {error && <div className="alert alert-error" role="alert">{say(error)}</div>}
      <fieldset className="form" disabled={!canWrite}>
        <div className="form-row">
          <Field label={tx('br.setup.employer')} name="employerName" defaultValue={s.employerName} required error={field('employerName')} />
          <Field label={tx('br.setup.establishment')} name="establishment" defaultValue={s.establishment} required error={field('establishment')} />
        </div>
        <div className="field">
          <label htmlFor="land">{tx('br.setup.land')}</label>
          <select id="land" className="select" value={land} onChange={(e) => { setLand(e.target.value as Land); setLocal([]); }}>
            {LANDS.map((l) => <option key={l} value={l}>{tx(`br.land.${l}`)}</option>)}
          </select>
          <p className="muted">{tx('br.setup.land.intro')}</p>
        </div>
        <LocalHolidays land={land} value={local} onChange={setLocal} />
        <fieldset className="choice">
          <legend>{tx('br.setup.voters.title')}</legend>
          {(['yes', 'no'] as const).map((v) => <label key={v}><input type="radio" name="overTwenty" value={v} defaultChecked={s.overTwenty === (v === 'yes')} /><span className="o">{tx(`br.setup.voters.${v}`)}</span></label>)}
        </fieldset>
        <Field label={tx('br.settings.closesAt')} name="officeClosesAt" type="time" defaultValue={s.officeClosesAt} required hint={tx('br.settings.closesAtHint')} error={field('officeClosesAt')} />
        <h3>{tx('br.settings.rules')}</h3>
        <p className="muted">{tx('br.settings.rulesIntro')}</p>
        <div className="form-row">
          <Field label={tx('br.settings.rulesAdoptedOn')} name="rulesAdoptedOn" type="date" defaultValue={s.rulesAdoptedOn ?? ''} error={field('rulesAdoptedOn')} />
          <Field label={tx('br.settings.inviteDays')} name="inviteDays" type="number" min={0} max={30} defaultValue={s.inviteDays ?? ''} error={field('inviteDays')} />
        </div>
        <Field label={tx('br.settings.videoClauseOn')} name="videoClauseOn" type="date" defaultValue={s.videoClauseOn ?? ''} error={field('videoClauseOn')} />
        <fieldset className="choice">
          <legend>{tx('br.settings.hosting')}</legend>
          {HOSTING_SHAPES.filter((h) => !fixed || h === fixed).map((h) => <label key={h}><input type="radio" name="hostingShape" value={h} defaultChecked={(fixed ?? s.hostingShape) === h} /><span className="o">{tx(`br.hosting.${h}`)}</span><span className="d">{notes[h]}</span></label>)}
        </fieldset>
        {canWrite && <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.settings.save')}</button></div>}
      </fieldset>
    </form>
  );
}

/** PUT with a fresh confirmation; api() asks for it. */
function useSwitch(path: string) {
  const qc = useQueryClient();
  const [error, setError] = useState<string>();
  const send = async (body: object) => {
    setError(undefined);
    try { qc.setQueryData(KEY, await api<CouncilSettingsAnswer>(path, { method: 'PUT', body })); } catch (e) { setError(say(e)); }
  };
  return { error, send };
}

function Factor({ s, canWrite }: { s: Settings; canWrite: boolean }) {
  const tx = useText();
  const { error, send } = useSwitch('/council/factor');
  return (
    <section className="section" aria-labelledby="factor">
      <h2 id="factor">{tx('br.settings.factor')}</h2>
      <p className="muted">{tx('br.settings.factorIntro')}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <p className="state"><b>{tx(s.factorForCases ? 'br.settings.factorOn' : 'br.settings.factorOff')}</b></p>
      {canWrite && !(s.factorForCases && webExtension.hiddenSettings.includes('/council/factor')) && <div className="actions-row"><button className="btn" onClick={() => void send({ required: !s.factorForCases })}>{tx(s.factorForCases ? 'br.settings.factorRelease' : 'br.settings.factorRequire')}</button></div>}
    </section>
  );
}

function Agents({ s, canWrite }: { s: Settings; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const { error, send } = useSwitch('/council/agents');
  return (
    <section className="section" aria-labelledby="council-agents">
      <h2 id="council-agents">{tx('br.settings.agents')}</h2>
      <p className="muted">{tx('br.settings.agentsIntro')}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <p className="state"><b>{s.agents ? tx('br.settings.agentsOn', { day: fmt.date(s.agents.enabledAt), resolution: fmt.day(s.agents.resolutionOn) }) : tx('br.settings.agentsOff')}</b></p>
      {canWrite && s.agents && <div className="actions-row"><button className="btn" onClick={() => void send({ enabled: false })}>{tx('br.settings.agentsDisable')}</button></div>}
      {canWrite && !s.agents && (
        <form className="form council-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void send({ enabled: true, resolutionOn: f.get('resolutionOn'), understood: f.get('understood') === 'on' }); }}>
          <Field label={tx('br.settings.agentsResolution')} name="resolutionOn" type="date" required />
          <label className="check"><input type="checkbox" name="understood" required /> {tx('br.settings.agentsUnderstood')}</label>
          <div className="actions-row"><button className="btn">{tx('br.settings.agentsEnable')}</button></div>
        </form>
      )}
    </section>
  );
}
