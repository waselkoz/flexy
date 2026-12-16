'use client';
// App revendeur : vendre du crédit ou un forfait, suivre ses ventes, alimenter son solde.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Flexy, OPS, TOPUP, MOVE, da, toCents, fmtPhone, when, toast } from '../lib/client';
import { Login, TxItem, TabBar, SmsBubble, Skeleton, ICONS, useCountUp } from '../components/mobile';
import CATALOG from '../lib/catalog.json';
import './app.css';

const F = Flexy('app');
const OPERATORS = ['Djezzy', 'Mobilis', 'Ooredoo'];

export default function App() {
  const [phase, setPhase] = useState('boot');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('sell');
  const [receipt, setReceipt] = useState(null);
  // Le client au comptoir voit l'écran : solde, commission et limite restent masqués sauf à la demande du vendeur.
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    if (hidden) return;
    const t = setTimeout(() => setHidden(true), 20000);
    return () => clearTimeout(t);
  }, [hidden]);
  const receiptRef = useRef(null);
  const topupRef = useRef(null);
  const esRef = useRef(null);
  receiptRef.current = receipt;

  const refresh = useCallback(async () => {
    const [me, txs, topups, moves] = await Promise.all([F.api('/me'), F.api('/recharges'), F.api('/topups'), F.api('/ledger')]);
    const prev = topupRef.current;
    if (prev) for (const t of topups) {
      if (prev[t.id] === 'PENDING' && t.status !== 'PENDING') {
        toast(`Demande de ${da(t.amount)} ${t.status === 'APPROVED' ? 'créditée' : 'refusée'}`, t.status === 'APPROVED' ? 'ok' : 'ko');
      }
    }
    topupRef.current = Object.fromEntries(topups.map(t => [t.id, t.status]));
    // Les événements arrivent avec ~1 s de retard : le ticket suit la liste fraîche pour ne pas la contredire.
    const cur = receiptRef.current;
    const fresh = cur && txs.find(t => t.id === cur.tx.id);
    if (fresh && fresh.status !== cur.tx.status) setReceipt({ tx: fresh, hit: true });
    setData({ me, txs, topups, moves });
    return me;
  }, []);

  const start = useCallback(async () => {
    const me = await refresh();
    setPhase('main');
    let timer;
    esRef.current?.close();
    esRef.current = F.live((type, d) => {
      if (type === 'tx' && d.user_id === me.id) {
        const cur = receiptRef.current;
        if (cur && cur.tx.id === d.id) setReceipt({ tx: d, hit: d.status !== cur.tx.status });
        if (d.status === 'SUCCESS') { toast(`${d.offer ? d.label.split(' (')[0] : da(d.amount)} livré au ${fmtPhone(d.phone)}`, 'ok'); navigator.vibrate?.(60); }
        if (d.status === 'FAILED') { toast(`Vente vers ${fmtPhone(d.phone)} échouée : montant rendu`, 'ko'); navigator.vibrate?.([80, 60, 80]); }
      }
      if (type === 'balance') toast('Votre solde a été alimenté', 'ok');
      clearTimeout(timer);
      timer = setTimeout(() => refresh().catch(() => {}), 250);
    });
  }, [refresh]);

  useEffect(() => {
    if (!F.token()) setPhase('login');
    else start().catch(x => { setPhase('login'); toast(x.message, 'ko'); });
    return () => esRef.current?.close();
  }, [start]);

  const go = name => { setTab(name); window.scrollTo(0, 0); };

  return (
    <div className="shell">
      <div className="app">
        {phase === 'boot' && <Skeleton />}
        {phase === 'login' && <Login F={F} onDone={start}
          demo="Compte de démo : 0770000001, mot de passe rev123, code PIN 1234."
          footer={<a className="switch-link" href="/gestion">Vous êtes grossiste ou admin ? Ouvrir le gestionnaire</a>} />}
        {phase === 'main' && data && <>
          <Header me={data.me} hidden={hidden} setHidden={setHidden} />
          {tab === 'sell' && <Sell me={data.me} txs={data.txs} hidden={hidden} receipt={receipt} setReceipt={setReceipt} refresh={refresh} goHistory={() => go('history')} />}
          {tab === 'history' && <History txs={data.txs} />}
          {tab === 'account' && <Account me={data.me} topups={data.topups} moves={data.moves} refresh={refresh} />}
          <TabBar tab={tab} go={go} items={[
            { key: 'sell', label: 'Vendre', icon: ICONS.sell },
            { key: 'history', label: 'Historique', icon: ICONS.history },
            { key: 'account', label: 'Solde', icon: ICONS.wallet },
          ]} />
        </>}
      </div>
    </div>
  );
}

const EYE = <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>;
const EYE_OFF = <path d="M3 3l18 18M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />;
const Svg = ({ children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

function Header({ me, hidden, setHidden }) {
  const { sold, commission } = me.today;
  const balance = useCountUp(me.balance);
  return (
    <header className="top">
      <div className="top-row">
        <span className="brand">flexy</span>
        <span className="shop">{me.name}</span>
        <button className="icon" onClick={() => setHidden(h => !h)} aria-pressed={!hidden}
          aria-label={hidden ? 'Afficher le solde et les gains' : 'Masquer le solde et les gains'} title={hidden ? 'Afficher' : 'Masquer'}>
          <Svg>{hidden ? EYE : EYE_OFF}</Svg>
        </button>
        <button className="icon" onClick={() => F.logout()} aria-label="Se déconnecter" title="Se déconnecter">
          <Svg><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></Svg>
        </button>
      </div>
      <div className="rcard">
        <p className="cap">Solde disponible</p>
        {hidden ? (
          <button className="scratch" onClick={() => setHidden(false)}>
            <span>Toucher pour afficher</span><Svg>{EYE}</Svg>
          </button>
        ) : <>
          <p className="balance" aria-live="polite">{da(balance)}</p>
          {me.held ? <p className="held">{da(me.held)} bloqués pour les ventes en cours</p> : null}
          <p className="strip"><span>{me.parent ? `Chez ${me.parent}` : 'Revendeur'}</span><b>{fmtPhone(me.phone)}</b></p>
        </>}
      </div>
      {!hidden && (
        <div className="quota">
          <div className="track" aria-hidden="true"><i style={{ width: me.daily_limit ? `${Math.min(100, sold / me.daily_limit * 100)}%` : 0 }} /></div>
          <dl>
            <div><dt>Vendu aujourd&apos;hui</dt><dd>{da(sold)}{me.daily_limit ? ` sur ${da(me.daily_limit)}` : ''}</dd></div>
            <div><dt>Commission du jour</dt><dd className="gain">+{da(commission)}</dd></div>
          </dl>
        </div>
      )}
    </header>
  );
}

function Sell({ me, txs, hidden, receipt, setReceipt, refresh, goHistory }) {
  const [phone, setPhone] = useState('');
  const [mode, setMode] = useState('credit');
  const [amount, setAmount] = useState('');
  const [offerId, setOfferId] = useState('');
  const [err, setErr] = useState('');
  const [pinOpen, setPinOpen] = useState(false);
  const phoneRef = useRef(null);
  const op = OPS[phone.slice(0, 2)], cat = op ? CATALOG[op] : null;
  const offer = mode === 'offers' ? cat?.offers.find(o => o.id === offerId) : null;
  const a = mode === 'offers' ? offer?.price ?? 0 : Number(amount) || 0;
  const phoneOk = /^0[567]\d{8}$/.test(phone);
  const amountOk = mode === 'offers' ? !!offer : a >= 50 && a <= 10000;
  const short = a * 100 > me.balance;
  const recent = [...new Set(txs.map(t => t.phone))].slice(0, 6);
  const what = offer ? offer.name : cat ? `Crédit ${cat.credit}` : 'Crédit';

  let line = '', warn = false;
  if (mode === 'credit' && a && (a < 50 || a > 10000)) { line = 'Montant : de 50 à 10 000 DA'; warn = true; }
  else if (a && short) { line = hidden ? 'Solde insuffisant pour cette vente' : `Solde insuffisant : ${da(me.balance)} disponibles`; warn = true; }
  else if (phone.length >= 2 && !op) { line = 'Le numéro doit commencer par 05, 06 ou 07'; warn = true; }
  else if (!phoneOk) line = 'Saisissez le numéro du client';
  else if (!amountOk) line = mode === 'offers' ? 'Choisissez un forfait' : 'Choisissez un montant';
  else line = `${what} pour le ${fmtPhone(phone)}${hidden ? '' : `, commission +${da(Math.floor(a * 100 * me.rate / 10000))}`}`;

  const pickOperator = name => {
    const pre = CATALOG[name].prefix;
    setPhone(p => (p.length > 2 ? pre + p.slice(2) : pre));
    setErr('');
    phoneRef.current?.focus();
  };

  async function sell(pin) {
    const tx = await F.api('/recharges', { phone, pin, ...(offer ? { offer: offer.id } : { amount: a * 100 }) });
    setPinOpen(false);
    setReceipt({ tx, hit: false });
    refresh().catch(() => {});
  }
  function newSale(prefill) {
    setReceipt(null);
    setErr('');
    setPhone(prefill ? prefill.phone : '');
    setMode(prefill?.offer ? 'offers' : 'credit');
    setOfferId(prefill?.offer ?? '');
    setAmount(prefill && !prefill.offer ? String(prefill.amount / 100) : '');
    setTimeout(() => phoneRef.current?.focus());
  }

  return (
    <section className="view">
      {receipt ? <Receipt {...receipt} hidden={hidden} onNew={newSale} /> : (
        <form className="composer" autoComplete="off" noValidate onSubmit={e => { e.preventDefault(); if (phoneOk && amountOk && !short) setPinOpen(true); }}>
          <div className="ops" role="group" aria-label="Opérateur">
            {OPERATORS.map(name => (
              <button type="button" key={name} className="op-tile" data-op={name} aria-pressed={op === name}
                data-dim={op && op !== name ? '' : undefined} onClick={() => pickOperator(name)}>
                <b>{name}</b>
                <span lang="ar" dir="rtl">{CATALOG[name].ar}</span>
                <small>{CATALOG[name].prefix}, {CATALOG[name].credit}</small>
              </button>
            ))}
          </div>

          <label htmlFor="phone">Numéro du client</label>
          <div className="phone-field" data-op={op}>
            <input id="phone" ref={phoneRef} inputMode="numeric" placeholder="07 70 12 34 56" maxLength={14}
              value={fmtPhone(phone)} onChange={e => { setPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setErr(''); }} />
            {phone && <button type="button" className="clear" aria-label="Effacer le numéro" onClick={() => { setPhone(''); phoneRef.current?.focus(); }}>×</button>}
          </div>
          {!phone && recent.length > 0 && (
            <div className="recent" role="group" aria-label="Clients récents">
              {recent.map(p => (
                <button type="button" key={p} data-op={OPS[p.slice(0, 2)]} onClick={() => setPhone(p)}><i aria-hidden="true" />{fmtPhone(p)}</button>
              ))}
            </div>
          )}

          <div className="seg mode" role="radiogroup" aria-label="Produit">
            <label><input type="radio" name="mode" checked={mode === 'credit'} onChange={() => setMode('credit')} /><span>{cat ? `Crédit ${cat.credit}` : 'Crédit'}</span></label>
            <label><input type="radio" name="mode" checked={mode === 'offers'} onChange={() => setMode('offers')} /><span>Forfaits</span></label>
          </div>

          {mode === 'credit' ? <>
            <div className="chips" role="group" aria-label="Montant">
              {(cat?.amounts ?? [100, 200, 500, 1000, 2000]).map(v => (
                <button type="button" key={v} aria-pressed={a === v} onClick={() => setAmount(String(v))}>{v.toLocaleString('fr-FR')}</button>
              ))}
            </div>
            <div className="amount-field">
              <input inputMode="numeric" placeholder="Autre montant" aria-label="Autre montant en dinars"
                value={amount} onChange={e => { setAmount(e.target.value.replace(/\D/g, '').slice(0, 5)); setErr(''); }} />
              <span>DA</span>
            </div>
          </> : cat ? (
            <div className="offers" role="radiogroup" aria-label={`Forfaits ${op}`} data-op={op}>
              {cat.offers.map(o => (
                <label key={o.id} className="offer">
                  <input type="radio" name="offer" value={o.id} checked={offerId === o.id} onChange={() => setOfferId(o.id)} />
                  <span className="offer-kind">{o.kind}</span>
                  <b>{o.name}</b>
                  <small>{o.detail}</small>
                  <span className="offer-price">{da(o.price * 100)}</span>
                </label>
              ))}
            </div>
          ) : <p className="offers-empty">Choisissez l&apos;opérateur ou saisissez le numéro pour voir ses forfaits.</p>}

          <p className="error" role="alert">{err}</p>
          <div className="sellbar">
            <p className={warn ? 'warn' : ''} aria-live="polite">{line}</p>
            <button className="primary" disabled={!phoneOk || !amountOk || short}>{amountOk ? `Vendre ${da(a * 100)}` : 'Vendre'}</button>
          </div>
        </form>
      )}
      <div className="section-head"><h2>Dernières ventes</h2><button className="link" onClick={goHistory}>Tout voir</button></div>
      <ul className="list">
        {txs.length ? txs.slice(0, 5).map(t => <TxItem key={t.id} t={t} />)
          : <li className="empty">Aucune vente pour le moment. Choisissez un opérateur pour commencer.</li>}
      </ul>
      {pinOpen && <PinSheet what={what} amount={a * 100} phone={phone} onSubmit={sell} onClose={() => setPinOpen(false)}
        onOther={msg => { setPinOpen(false); setErr(msg); }} />}
    </section>
  );
}

function PinSheet({ what, amount, phone, onSubmit, onClose, onOther }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const firstKey = useRef(null);

  const press = useCallback(k => {
    if (busy) return;
    if (k === 'x') return onClose();
    setErr('');
    setPin(p => (k === 'b' ? p.slice(0, -1) : (p + k).slice(0, 4)));
  }, [busy, onClose]);

  useEffect(() => { firstKey.current?.focus(); }, []);
  useEffect(() => {
    const onKey = e => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('b');
      else if (e.key === 'Escape') press('x');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [press]);
  useEffect(() => {
    if (pin.length !== 4) return;
    setBusy(true);
    onSubmit(pin)
      .catch(x => {
        if (!/PIN/.test(x.message)) return onOther(x.message);
        setPin('');
        setErr(x.message);
        setShake(s => s + 1);
      })
      .finally(() => setBusy(false));
  }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="sheet" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="pinTitle">
        <p id="pinTitle" className="pin-title">Code PIN pour vendre <b>{what}</b> à <b>{da(amount)}</b> au <b>{fmtPhone(phone)}</b></p>
        <div key={shake} className={`dots${busy ? ' busy' : ''}${shake ? ' shake' : ''}`} aria-hidden="true">
          {[0, 1, 2, 3].map(i => <i key={i} className={i < pin.length ? 'on' : ''} />)}
        </div>
        <p className="error" role="alert">{err}</p>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => (
            <button key={k} ref={k === '1' ? firstKey : null} onClick={() => press(k)}>{k}</button>
          ))}
          <button className="muted" onClick={() => press('x')}>Annuler</button>
          <button onClick={() => press('0')}>0</button>
          <button className="muted" onClick={() => press('b')} aria-label="Effacer">⌫</button>
        </div>
      </div>
    </div>
  );
}

function Receipt({ tx: t, hit, hidden, onNew }) {
  const note = {
    PENDING: t.error ? `Nouvel essai automatique (${t.error})` : "Envoi à l'opérateur…",
    SUCCESS: t.offer ? 'Forfait activé sur la ligne du client.' : 'Crédit livré au client.',
    FAILED: `${t.error}. ${da(t.amount)} rendus à votre solde.`,
  }[t.status];
  return (
    <>
      <div className="ticket-wrap">
        <article className={`ticket ${t.status}`} data-op={t.operator} aria-live="polite">
          <header><span className="brand">flexy</span><span>Ticket {t.id}</span></header>
          <dl>
            <div><dt>Date</dt><dd>{new Date(t.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</dd></div>
            <div><dt>Opérateur</dt><dd>{t.operator}</dd></div>
            <div><dt>Numéro</dt><dd>{fmtPhone(t.phone)}</dd></div>
            <div className="product"><dt>Produit</dt><dd>{t.label || t.operator}</dd></div>
            <div className="total"><dt>Montant</dt><dd>{da(t.amount)}</dd></div>
            {t.status === 'SUCCESS' && <>
              <div><dt>Réf. opérateur</dt><dd>{t.ref}</dd></div>
              {!hidden && <div><dt>Commission</dt><dd>+{da(t.commission)}</dd></div>}
            </>}
          </dl>
          <p className={`stamp${hit ? ' hit' : ''}`}>{{ PENDING: 'En cours', SUCCESS: t.offer ? 'Activé' : 'Rechargé', FAILED: 'Échec' }[t.status]}</p>
          <p className="note">{note}</p>
        </article>
      </div>
      {t.sms && <SmsBubble phone={t.phone} body={t.sms} title={`SMS de confirmation envoyé au ${fmtPhone(t.phone)}`} />}
      <div className="receipt-actions">
        <button className="primary" onClick={() => onNew()}>Nouvelle vente</button>
        {t.status === 'FAILED' && <button className="ghost" onClick={() => onNew(t)}>Réessayer ce numéro</button>}
      </div>
    </>
  );
}

function History({ txs }) {
  const days = [];
  for (const t of txs) {
    const d = new Date(t.created_at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    if (days.at(-1)?.d !== d) days.push({ d, list: [], sold: 0 });
    days.at(-1).list.push(t);
    if (t.status === 'SUCCESS') days.at(-1).sold += t.amount;
  }
  return (
    <section className="view">
      <h2>Historique des ventes</h2>
      {days.length ? days.map(({ d, list, sold }) => (
        <div className="day-group" key={d}>
          <p className="day"><span>{d}</span><span>{da(sold)} livrés</span></p>
          <ul className="list">{list.map(t => <TxItem key={t.id} t={t} />)}</ul>
        </div>
      )) : <ul className="list"><li className="empty">Aucune vente. Vos ventes apparaîtront ici, jour par jour.</li></ul>}
    </section>
  );
}

function Account({ me, topups, moves, refresh }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const f = e.currentTarget;
    setErr('');
    setBusy(true);
    try {
      await F.api('/topups', { amount: toCents(f.amount.value), method: f.method.value, reference: f.reference.value });
      f.reset();
      toast('Demande envoyée à votre grossiste');
      refresh().catch(() => {});
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <section className="view">
      <form className="card" noValidate onSubmit={submit}>
        <h2>Alimenter mon solde</h2>
        <p className="hint">Payez <b>{me.parent || 'votre grossiste'}</b> par BaridiMob ou CCP, puis saisissez la référence du reçu. Votre solde est crédité dès sa validation.</p>
        <div className="seg" role="radiogroup" aria-label="Moyen de paiement">
          <label><input type="radio" name="method" value="BaridiMob" defaultChecked /><span>BaridiMob</span></label>
          <label><input type="radio" name="method" value="CCP" /><span>CCP</span></label>
        </div>
        <label>Montant payé (DA)<input name="amount" inputMode="numeric" required /></label>
        <label>Référence du paiement<input name="reference" maxLength={40} required /></label>
        <p className="error" role="alert">{err}</p>
        <button className="primary" disabled={busy}>Envoyer la demande</button>
      </form>
      <h2>Mes demandes</h2>
      <ul className="list">
        {topups.length ? topups.map(t => (
          <li className="tx" key={t.id}>
            <span className="tx-main"><b>{da(t.amount)}</b><small>{t.method} {t.reference}, {when(t.created_at)}</small></span>
            <span className={`st ${t.status}`}>{TOPUP[t.status]}</span>
          </li>
        )) : <li className="empty">Aucune demande. Après un paiement BaridiMob ou CCP, envoyez sa référence ci-dessus.</li>}
      </ul>
      <h2>Mouvements du solde</h2>
      <ul className="list">
        {moves.length ? moves.slice(0, 40).map(l => (
          <li className="tx" key={l.id}>
            <span className="tx-main">
              <b>{MOVE[l.type] || l.type}</b>
              <small>{l.note}{l.tx_id ? ` (ticket ${l.tx_id})` : ''}, {when(l.created_at)}</small>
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
