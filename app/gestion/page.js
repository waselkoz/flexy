'use client';
// Gestionnaire (admin, grossiste) : soldes, ventes, réseau, demandes, SMS et journal. Pensé pour le téléphone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Flexy, STATUS, TOPUP, MOVE, da, toCents, fmtPhone, when, toast } from '../../lib/client';
import { Login, TxItem, TabBar, Sheet, SmsBubble, Skeleton, ICONS, useCountUp, product } from '../../components/mobile';
import '../app.css';
import './gestion.css';

const F = Flexy('panel');
const ROLE = { admin: 'Admin', grossiste: 'Grossiste', revendeur: 'Revendeur' };
const FILTERS = [['', 'Toutes'], ['PENDING', 'En cours'], ['SUCCESS', 'Réussies'], ['FAILED', 'Échouées']];
const pct = v => Math.round(parseFloat(String(v).replace(',', '.')) * 100);
const pl = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`; // le français garde le singulier pour 0 et 1
const rate = r => `${(r / 100).toLocaleString('fr-FR')} %`;
const initials = n => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function deviceName(ua = '') {
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : 'Appareil';
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'navigateur';
  return `${os}, ${nav}`;
}

// Charge des données et recommence quand une dépendance change (tick = un événement temps réel est arrivé).
function useData(load, deps) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    load().then(x => { if (!off) { setD(x); setErr(''); } }).catch(x => { if (!off) setErr(x.message); });
    return () => { off = true; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return [d, err];
}
const Loading = ({ err }) => <p className={err ? 'error' : 'loading'}>{err || 'Chargement…'}</p>;
const Fact = ({ k, v }) => <div><dt>{k}</dt><dd>{v}</dd></div>;

export default function Gestion() {
  const [phase, setPhase] = useState('boot');
  const [me, setMe] = useState(null);
  const [overview, setOverview] = useState(null);
  const [tab, setTab] = useState('home');
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState(false);
  const [journalUser, setJournalUser] = useState('');
  const [sheet, setSheet] = useState(null);
  const esRef = useRef(null);
  const lastReq = useRef(null);

  const refresh = useCallback(async () => {
    const [m, o] = await Promise.all([F.api('/me'), F.api('/admin/overview')]);
    const n = o.requests.topups + o.requests.devices;
    if (lastReq.current !== null && n > lastReq.current) { toast('Nouvelle demande à traiter', 'ok'); navigator.vibrate?.(60); }
    lastReq.current = n;
    setMe(m);
    setOverview(o);
    setTick(t => t + 1);
  }, []);

  const start = useCallback(async () => {
    const m = await F.api('/me');
    if (!['admin', 'grossiste'].includes(m.role)) {
      F.logout(false);
      throw new Error("Le gestionnaire est réservé aux admins et aux grossistes. Les revendeurs vendent depuis l'app.");
    }
    await refresh();
    setPhase('main');
    let timer;
    esRef.current?.close();
    esRef.current = F.live(() => {
      clearTimeout(timer);
      timer = setTimeout(() => refresh().catch(() => {}), 300);
    }, setLive);
  }, [refresh]);

  useEffect(() => {
    if (!F.token()) setPhase('login');
    else start().catch(x => { setPhase('login'); toast(x.message, 'ko'); });
    return () => esRef.current?.close();
  }, [start]);

  const close = useCallback(() => setSheet(null), []);
  const act = useCallback(async (fn, msg) => {
    try { await fn(); toast(msg, 'ok'); setSheet(null); refresh().catch(() => {}); }
    catch (x) { toast(x.message, 'ko'); }
  }, [refresh]);
  const open = (label, content) => setSheet({ label, content });
  const go = k => { setSheet(null); setTab(k); window.scrollTo(0, 0); };
  const toJournal = id => { setJournalUser(String(id)); go('journal'); };
  const ctx = { me, overview, tick, act, open, close, go, refresh, toJournal };

  return (
    <div className="shell">
      <div className="app">
        {phase === 'boot' && <Skeleton />}
        {phase === 'login' && <Login F={F} onDone={start}
          lead="Gérez votre réseau : soldes, ventes, revendeurs et demandes, en direct."
          demo="Admin : 0550000000, mot de passe admin123. Grossiste : 0660000001, mot de passe gros123."
          footer={<a className="switch-link" href="/">Vous êtes revendeur ? Ouvrir l&apos;app de vente</a>} />}
        {phase === 'main' && me && <>
          <Top me={me} live={live} overview={overview} go={go} onNew={() => open('Nouveau compte', <UserForm {...ctx} />)} />
          {tab === 'home' && <Home {...ctx} />}
          {tab === 'sales' && <Sales {...ctx} />}
          {tab === 'network' && <Network {...ctx} />}
          {tab === 'requests' && <Requests {...ctx} />}
          {tab === 'sms' && <SmsView {...ctx} />}
          {tab === 'journal' && <Journal {...ctx} userId={journalUser} setUserId={setJournalUser} />}
          <TabBar tab={tab} go={go} items={[
            { key: 'home', label: 'Accueil', icon: ICONS.home },
            { key: 'sales', label: 'Ventes', icon: ICONS.list },
            { key: 'network', label: 'Réseau', icon: ICONS.network },
            { key: 'requests', label: 'Demandes', icon: ICONS.bell, badge: overview ? overview.requests.topups + overview.requests.devices : 0 },
            { key: 'sms', label: 'SMS', icon: ICONS.sms },
          ]} />
        </>}
        {sheet && <Sheet label={sheet.label} onClose={close}>{sheet.content}</Sheet>}
      </div>
    </div>
  );
}

function Top({ me, live, overview, go, onNew }) {
  const balance = useCountUp(me.balance);
  return (
    <header className="top">
      <div className="top-row">
        <span className="brand">flexy</span>
        <span className="tag">Gestion</span>
        <span className="shop">{me.name}</span>
        <button className="icon" onClick={() => F.logout()} aria-label="Se déconnecter" title="Se déconnecter">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
        </button>
      </div>
      <div className="rcard">
        <div className="cap-row">
          <p className="cap">Solde disponible</p>
          <span className={`live${live ? ' on' : ''}`}><i />{live ? 'En direct' : 'Hors ligne'}</span>
        </div>
        <p className="balance" aria-live="polite">{da(balance)}</p>
        {overview && <p className="net">Réseau : {da(overview.network.v)} sur {pl(overview.network.n, 'compte')}</p>}
        <p className="strip"><span>{ROLE[me.role]}</span><b>{fmtPhone(me.phone)}</b></p>
      </div>
      <div className="quick">
        <button onClick={onNew}>Nouveau compte</button>
        <button onClick={() => go('journal')}>Journal</button>
      </div>
    </header>
  );
}

function Home({ me, overview: o, tick, act, open, go }) {
  const [txs, err] = useData(() => F.api('/admin/transactions?limit=8'), [tick]);
  if (!o) return <section className="view"><Loading /></section>;
  const done = o.today.ok + o.today.ko, waiting = o.requests.topups + o.requests.devices;
  const total = o.operators.reduce((s, op) => s + op.volume, 0);
  return (
    <section className="view">
      <WeekChart week={o.week} />
      <div className="kpis">
        <div className="kpi"><p>Taux de réussite</p><b>{done ? `${Math.round(o.today.ok / done * 100)} %` : '—'}</b><small>{pl(o.today.ko, 'échouée')}</small></div>
        <div className="kpi"><p>Commissions du jour</p><b>{da(o.commission)}</b><small>Tout le réseau</small></div>
        <div className="kpi"><p>File d&apos;attente</p><b>{o.pending.n}</b><small>{o.pending.n ? `${da(o.pending.amount)} bloqués` : 'Rien en attente'}</small></div>
        <button className="kpi row-btn" onClick={() => go('requests')}><p>Demandes</p><b>{waiting}</b><small>Alimentations et appareils</small></button>
      </div>

      <h2>Opérateurs aujourd&apos;hui</h2>
      <ul className="list">
        {o.operators.map(op => {
          const state = <em className={`op-state${op.up ? ' up' : ''}`}>{op.up ? 'En ligne' : 'En panne'}</em>;
          const share = total ? Math.round(op.volume / total * 100) : 0;
          return (
            <li className="tx" key={op.name}>
              <span className="op-dot" data-op={op.name} aria-hidden="true">{op.name[0]}</span>
              <span className="tx-main">
                <span className="op-line"><b>{op.name}</b><span>{da(op.volume)}</span></span>
                <span className="share" data-op={op.name} aria-hidden="true"><i style={{ width: `${share}%` }} /></span>
                <small>{share} % du volume, {pl(op.n, 'vente')}{op.offers ? ` dont ${pl(op.offers, 'forfait')}` : ''}</small>
              </span>
              {me.role === 'admin' ? (
                <label className="switch">
                  {state}
                  <input type="checkbox" checked={op.up} aria-label={`${op.name} en ligne`} onChange={e => act(
                    () => F.api('/admin/operators', { name: op.name, up: e.target.checked }),
                    e.target.checked ? `${op.name} est de nouveau en ligne` : `Panne de ${op.name} simulée`)} />
                  <span />
                </label>
              ) : state}
            </li>
          );
        })}
      </ul>
      {me.role === 'admin' && <p className="hint">Coupez un opérateur pour montrer la file d&apos;attente : ses recharges patientent, puis partent dès son retour.</p>}

      <div className="section-head"><h2>Dernières recharges</h2><button className="link" onClick={() => go('sales')}>Tout voir</button></div>
      <ul className="list">
        {!txs ? <li><Loading err={err} /></li> : txs.length
          ? txs.map(t => <TxItem key={t.id} t={t} seller onClick={() => open(`Ticket ${t.id}`, <TxSheet t={t} act={act} />)} />)
          : <li className="empty">Aucune recharge pour le moment.</li>}
      </ul>
    </section>
  );
}

// Une seule série : une teinte, pas de légende. Toucher une barre affiche son jour ; chaque barre est un bouton lisible au lecteur d'écran.
function WeekChart({ week }) {
  const last = week.length - 1;
  const [sel, setSel] = useState(last);
  const max = Math.max(...week.map(d => d.volume), 1);
  const dayName = (d, opts) => new Date(d.day).toLocaleDateString('fr-FR', opts);
  const s = week[sel];
  return (
    <figure className="chart">
      <figcaption>
        <span>Volume livré, 7 derniers jours</span>
        <b>{da(s.volume)}</b>
        <small>{sel === last ? "Aujourd'hui" : dayName(s, { weekday: 'long', day: 'numeric', month: 'long' })}, {pl(s.n, 'recharge réussie', 'recharges réussies')}</small>
      </figcaption>
      <div className="bars" role="group" aria-label="Volume par jour">
        {week.map((d, i) => (
          <button key={d.day} aria-pressed={i === sel} onClick={() => setSel(i)} onMouseEnter={() => setSel(i)}
            aria-label={`${i === last ? "Aujourd'hui" : dayName(d, { weekday: 'long', day: 'numeric' })} : ${da(d.volume)}`}>
            <i style={{ height: `${d.volume ? Math.max(3, d.volume / max * 100) : 0}%` }} />
            <span>{i === last ? 'Auj.' : dayName(d, { weekday: 'short' })}</span>
          </button>
        ))}
      </div>
    </figure>
  );
}

function TxSheet({ t, act }) {
  return (
    <>
      <h3 className="sheet-title">Ticket {t.id}</h3>
      <dl className="facts">
        <Fact k="Statut" v={<span className={`st ${t.status}`}>{STATUS[t.status]}</span>} />
        <Fact k="Revendeur" v={t.seller} />
        <Fact k="Numéro" v={fmtPhone(t.phone)} />
        <Fact k="Opérateur" v={t.operator} />
        <Fact k="Produit" v={t.label || product(t)} />
        <Fact k="Montant" v={da(t.amount)} />
        {t.status === 'SUCCESS' && <Fact k="Commission vendeur" v={da(t.commission)} />}
        {t.ref && <Fact k="Réf. opérateur" v={t.ref} />}
        {t.error && <Fact k="Motif" v={t.error} />}
        <Fact k="Essais" v={t.attempts} />
        <Fact k="Créée le" v={new Date(t.created_at).toLocaleString('fr-FR')} />
        <Fact k="Mise à jour" v={new Date(t.updated_at).toLocaleString('fr-FR')} />
      </dl>
      {t.sms && <SmsBubble kind="client" body={t.sms} title={`SMS envoyé au client ${fmtPhone(t.phone)}`} />}
      {t.status === 'FAILED' && (
        <div className="sheet-actions">
          <button className="primary" onClick={() => act(() => F.api(`/admin/transactions/${t.id}/retry`, {}), 'Recharge relancée')}>Relancer la recharge</button>
        </div>
      )}
    </>
  );
}

function Sales({ tick, act, open }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const t = setTimeout(() => setQuery(q), 300); return () => clearTimeout(t); }, [q]);
  const [list, err] = useData(() => F.api(`/admin/transactions?${new URLSearchParams({ status, q: query })}`), [tick, status, query]);
  return (
    <section className="view">
      <input className="search" type="search" placeholder="Numéro, ticket ou revendeur" aria-label="Rechercher une recharge"
        value={q} onChange={e => setQ(e.target.value)} />
      <div className="filters" role="group" aria-label="Filtrer par statut">
        {FILTERS.map(([v, l]) => <button key={v} aria-pressed={status === v} onClick={() => setStatus(v)}>{l}</button>)}
      </div>
      <ul className="list">
        {!list ? <li><Loading err={err} /></li> : list.length
          ? list.map(t => <TxItem key={t.id} t={t} seller onClick={() => open(`Ticket ${t.id}`, <TxSheet t={t} act={act} />)} />)
          : <li className="empty">Aucune recharge ne correspond.</li>}
      </ul>
    </section>
  );
}

function Network(ctx) {
  const { me, tick, open } = ctx;
  const [users, err] = useData(() => F.api('/admin/users'), [tick]);
  if (!users) return <section className="view"><Loading err={err} /></section>;
  const kids = {};
  users.forEach(u => (kids[u.parent_id] ||= []).push(u));
  const rows = [];
  const walk = (u, depth) => { rows.push([u, depth]); (kids[u.id] || []).forEach(c => walk(c, depth + 1)); };
  (kids[me.id] || []).forEach(c => walk(c, 0));
  return (
    <section className="view">
      <div className="section-head">
        <h2>{pl(rows.length, 'compte')} dans votre réseau</h2>
        <button className="link" onClick={() => open('Nouveau compte', <UserForm {...ctx} />)}>Ajouter</button>
      </div>
      <ul className="list">
        {rows.map(([u, depth]) => (
          <li key={u.id}>
            <button className="tx row-btn" style={{ paddingLeft: 14 + depth * 22 }} onClick={() => open(u.name, <UserSheet u={u} {...ctx} />)}>
              <span className={`avatar ${u.role}`} aria-hidden="true">{initials(u.name)}</span>
              <span className="tx-main">
                <b>{u.name}</b>
                <small>{ROLE[u.role]}, {fmtPhone(u.phone)}</small>
                {u.role === 'revendeur' && (
                  <small className={u.daily_limit && u.sold_today >= u.daily_limit ? 'warn' : ''}>
                    Ventes du jour : {da(u.sold_today)}{u.daily_limit ? ` sur ${da(u.daily_limit)}` : ''}
                  </small>
                )}
              </span>
              <span className="tx-side">
                <b>{da(u.balance)}</b>
                {u.active ? <small>Marge {rate(u.rate)}</small> : <span className="st FAILED">{u.pin_fails >= 3 ? 'Bloqué (PIN)' : 'Bloqué'}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function UserSheet({ u, me, act, open, toJournal, close, refresh }) {
  const forms = { me, close, refresh };
  return (
    <>
      <h3 className="sheet-title">{u.name}</h3>
      <dl className="facts">
        <Fact k="Rôle" v={ROLE[u.role]} />
        <Fact k="Téléphone" v={fmtPhone(u.phone)} />
        <Fact k="Solde disponible" v={da(u.balance)} />
        {u.held ? <Fact k="Bloqué pour recharges en cours" v={da(u.held)} /> : null}
        <Fact k="Marge" v={rate(u.rate)} />
        <Fact k="Limite par jour" v={u.daily_limit ? da(u.daily_limit) : 'Aucune'} />
        <Fact k="Ventes du jour" v={da(u.sold_today)} />
        <Fact k="État" v={u.active ? 'Actif' : u.pin_fails >= 3 ? 'Bloqué après 3 PIN erronés' : 'Bloqué'} />
      </dl>
      <div className="sheet-actions">
        {u.parent_id === me.id && <button className="primary" onClick={() => open(`Alimenter ${u.name}`, <FundForm u={u} {...forms} />)}>Alimenter le solde</button>}
        <button className="ghost" onClick={() => open(`Modifier ${u.name}`, <EditForm u={u} {...forms} />)}>Modifier la marge et la limite</button>
        <button className="ghost" onClick={() => toJournal(u.id)}>Voir les mouvements</button>
        <button className={`ghost${u.active ? ' danger' : ''}`}
          onClick={() => act(() => F.api(`/admin/users/${u.id}`, { active: !u.active }, 'PATCH'), u.active ? 'Compte bloqué, SMS envoyé' : 'Compte débloqué, SMS envoyé')}>
          {u.active ? 'Bloquer le compte' : 'Débloquer le compte'}
        </button>
      </div>
    </>
  );
}

function Form({ title, label, msg, submit, close, refresh, children }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function onSubmit(e) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setErr('');
    setBusy(true);
    try { await submit(values); toast(msg, 'ok'); close(); refresh().catch(() => {}); }
    catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  }
  return (
    <form className="sheet-form" noValidate onSubmit={onSubmit}>
      <h3 className="sheet-title">{title}</h3>
      {children}
      <p className="error" role="alert">{err}</p>
      <button className="primary" disabled={busy}>{label}</button>
    </form>
  );
}

function UserForm({ me, close, refresh }) {
  const max = me.role === 'admin' ? 10 : me.rate / 100;
  return (
    <Form title="Nouveau compte" label="Créer le compte" msg="Compte créé, SMS de bienvenue envoyé" close={close} refresh={refresh}
      submit={v => F.api('/admin/users', {
        name: v.name, phone: v.phone.replace(/\D/g, ''), role: v.role, password: v.password, pin: v.pin,
        rate: pct(v.rate), dailyLimit: toCents(v.limit || 0),
      })}>
      <label>Nom du point de vente<input name="name" maxLength={60} required /></label>
      <div className="row2">
        <label>Téléphone<input name="phone" inputMode="numeric" maxLength={14} required /></label>
        <label>Rôle
          <select name="role" defaultValue="revendeur">
            {me.role === 'admin' && <option value="grossiste">Grossiste</option>}
            <option value="revendeur">Revendeur</option>
          </select>
        </label>
      </div>
      <div className="row2">
        <label>Mot de passe<input name="password" minLength={6} required /></label>
        <label>Code PIN<input name="pin" inputMode="numeric" maxLength={4} required /></label>
      </div>
      <div className="row2">
        <label>Marge (%)<input name="rate" inputMode="decimal" defaultValue={Math.min(3, max)} /></label>
        <label>Limite par jour (DA)<input name="limit" inputMode="numeric" defaultValue="50000" /></label>
      </div>
      <p className="hint">Marge maximale : {max.toLocaleString('fr-FR')} %. Limite à 0 : aucune limite.</p>
    </Form>
  );
}

function FundForm({ u, me, close, refresh }) {
  return (
    <Form title={`Alimenter ${u.name}`} label="Transférer" msg={`Solde de ${u.name} alimenté, SMS envoyé`} close={close} refresh={refresh}
      submit={v => F.api('/admin/transfers', { to: u.id, amount: toCents(v.amount), note: v.note })}>
      <p className="hint">Votre solde : {da(me.balance)}. Le montant passe de votre solde au sien.</p>
      <label>Montant (DA)<input name="amount" inputMode="numeric" required /></label>
      <label>Note (facultatif)<input name="note" maxLength={80} placeholder="Ex. paiement en espèces" /></label>
    </Form>
  );
}

function EditForm({ u, close, refresh }) {
  return (
    <Form title={`Modifier ${u.name}`} label="Enregistrer" msg="Compte modifié" close={close} refresh={refresh}
      submit={v => F.api(`/admin/users/${u.id}`, { rate: pct(v.rate), dailyLimit: toCents(v.limit || 0) }, 'PATCH')}>
      <div className="row2">
        <label>Marge (%)<input name="rate" inputMode="decimal" defaultValue={u.rate / 100} /></label>
        <label>Limite par jour (DA)<input name="limit" inputMode="numeric" defaultValue={u.daily_limit / 100} /></label>
      </div>
      <p className="hint">Limite à 0 : aucune limite.</p>
    </Form>
  );
}

function Requests({ tick, act }) {
  const [d, err] = useData(() => Promise.all([F.api('/admin/topups'), F.api('/admin/devices')]), [tick]);
  if (!d) return <section className="view"><Loading err={err} /></section>;
  const [topups, devices] = d;
  const waiting = devices.filter(x => !x.approved), allowed = devices.filter(x => x.approved);
  return (
    <section className="view">
      <h2>Alimentations BaridiMob et CCP</h2>
      <p className="hint">Vérifiez le paiement reçu avant de créditer. Le montant passe de votre solde à celui du demandeur.</p>
      <ul className="list">
        {topups.length ? topups.map(t => (
          <li key={t.id} className="req">
            <div className="req-top">
              <span><strong>{t.name}</strong><small>{t.method} {t.reference}, {when(t.created_at)}</small></span>
              <b>{da(t.amount)}</b>
            </div>
            {t.status === 'PENDING' ? (
              <div className="req-actions">
                <button className="btn-ok" onClick={() => act(() => F.api(`/admin/topups/${t.id}/approve`, {}), `${da(t.amount)} crédités à ${t.name}`)}>Créditer</button>
                <button className="btn-no" onClick={() => act(() => F.api(`/admin/topups/${t.id}/reject`, {}), 'Demande refusée, SMS envoyé')}>Refuser</button>
              </div>
            ) : <span className={`st ${t.status}`}>{TOPUP[t.status]}</span>}
          </li>
        )) : <li className="empty">Aucune demande d&apos;alimentation.</li>}
      </ul>

      <h2>Appareils à valider</h2>
      <ul className="list">
        {waiting.length ? waiting.map(x => (
          <li key={x.id} className="req">
            <div className="req-top"><span><strong>{x.name}</strong><small>{deviceName(x.label)}, {when(x.created_at)}</small></span></div>
            <div className="req-actions">
              <button className="btn-ok" onClick={() => act(() => F.api(`/admin/devices/${x.id}/approve`, {}), 'Appareil autorisé')}>Autoriser</button>
              <button className="btn-no" onClick={() => act(() => F.api(`/admin/devices/${x.id}/revoke`, {}), 'Appareil refusé')}>Refuser</button>
            </div>
          </li>
        )) : <li className="empty">Aucun appareil en attente.</li>}
      </ul>

      <h2>Appareils autorisés</h2>
      <ul className="list">
        {allowed.length ? allowed.map(x => (
          <li key={x.id} className="tx">
            <span className="tx-main"><b>{x.name}</b><small>{deviceName(x.label)}, depuis le {new Date(x.created_at).toLocaleDateString('fr-FR')}</small></span>
            <button className="btn-no" onClick={() => act(() => F.api(`/admin/devices/${x.id}/revoke`, {}), 'Appareil révoqué : sa session est coupée')}>Révoquer</button>
          </li>
        )) : <li className="empty">Aucun appareil autorisé pour le moment.</li>}
      </ul>
    </section>
  );
}

function SmsView({ tick }) {
  const [list, err] = useData(() => F.api('/admin/sms'), [tick]);
  return (
    <section className="view">
      <h2>SMS envoyés</h2>
      <p className="hint">Confirmations envoyées aux clients et aux comptes du réseau, en direct.</p>
      <ul className="sms-list">
        {!list ? <li><Loading err={err} /></li> : list.length ? list.map(s => (
          <li key={s.id}>
            <SmsBubble kind={s.kind} body={s.body} at={s.created_at}
              title={s.kind === 'client' ? `Client ${fmtPhone(s.phone)}, vente de ${s.name}` : `${s.name} (${fmtPhone(s.phone)})`} />
          </li>
        )) : <li className="empty">Aucun SMS pour le moment.</li>}
      </ul>
    </section>
  );
}

function Journal({ tick, userId, setUserId }) {
  const [users] = useData(() => F.api('/admin/users'), []);
  const [list, err] = useData(() => F.api(`/admin/ledger${userId ? `?userId=${userId}` : ''}`), [tick, userId]);
  return (
    <section className="view">
      <h2>Journal des mouvements</h2>
      <p className="hint">Chaque dinar qui bouge laisse une ligne : qui, quand, combien et pourquoi.</p>
      <select className="select" aria-label="Compte" value={userId} onChange={e => setUserId(e.target.value)}>
        <option value="">Tous les comptes</option>
        {users?.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
      <ul className="list">
        {!list ? <li><Loading err={err} /></li> : list.length ? list.map(l => (
          <li className="tx" key={l.id}>
            <span className="tx-main">
              <b>{MOVE[l.type] || l.type}</b>
              <small>{l.name}, {when(l.created_at)}</small>
              {l.note && <small>{l.note}{l.tx_id ? ` (ticket ${l.tx_id})` : ''}</small>}
            </span>
            <span className="tx-side">
              {/* une recharge livrée ne change que le montant bloqué */}
              <b className={l.amount > 0 ? 'plus' : ''}>{l.amount > 0 ? '+' : ''}{da(l.amount || -l.held)}</b>
              <small>Solde {da(l.balance_after)}</small>
            </span>
          </li>
        )) : <li className="empty">Aucun mouvement.</li>}
      </ul>
    </section>
  );
}
