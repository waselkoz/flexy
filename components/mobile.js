'use client';
// Briques d'interface partagées par l'app revendeur et le gestionnaire.
import { useEffect, useRef, useState } from 'react';
import { STATUS, da, fmtPhone, when } from '../lib/client';

export function Login({ F, onDone, lead, demo, footer }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const f = e.currentTarget;
    setErr('');
    setBusy(true);
    try { await F.login(f.phone.value, f.password.value); await onDone(); }
    catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  }
  return (
    <main className="login">
      <p className="brand">flexy</p>

      <p className="lead">{lead}</p>
      <form onSubmit={submit}>
        <label>Numéro de téléphone<input name="phone" inputMode="numeric" autoComplete="username" required /></label>
        <label>Mot de passe<input name="password" type="password" autoComplete="current-password" required /></label>
        <p className="error" role="alert">{err}</p>
        <button className="primary" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
      </form>
      <p className="demo">{demo}</p>
      {footer}
    </main>
  );
}

// "Pass 6 Go (6 Go, valable 7 jours)" devient "Pass 6 Go" ; le crédit garde son nom, "Crédit Flexy".
export const product = t => (t.label ? t.label.split(' (')[0] : t.operator);

export function TxItem({ t, seller, onClick }) {
  const body = <>
    <span className="op-dot" data-op={t.operator} aria-hidden="true">{t.operator[0]}</span>
    <span className="tx-main">
      <b>{fmtPhone(t.phone)}</b>
      <small>{seller ? `${t.seller}, ` : ''}{t.offer ? <><em className="tag-offer">{product(t)}</em> </> : `${product(t)}, `}{when(t.created_at)}</small>
      {t.error && <small className={t.status === 'FAILED' ? 'err-line' : ''}>{t.error}</small>}
    </span>
    <span className="tx-side"><b>{da(t.amount)}</b><span className={`st ${t.status}`}>{STATUS[t.status]}</span></span>
  </>;
  return onClick
    ? <li><button className="tx row-btn" onClick={onClick}>{body}</button></li>
    : <li className="tx">{body}</li>;
}

export function TabBar({ items, tab, go }) {
  return (
    <nav className="tabs" aria-label="Navigation" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map(({ key, label, icon, badge }) => (
        <button key={key} onClick={() => go(key)} aria-current={tab === key ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg>
          {label}
          {badge ? <span className="tab-badge" aria-label={`${badge} en attente`}>{badge}</span> : null}
        </button>
      ))}
    </nav>
  );
}

export function Sheet({ label, onClose, children }) {
  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheet" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet-panel scroll" role="dialog" aria-modal="true" aria-label={label}>
        <button className="sheet-close" onClick={onClose} aria-label="Fermer">×</button>
        {children}
      </div>
    </div>
  );
}

export function SmsBubble({ phone, body, at, title, kind = '' }) {
  return (
    <div className={`sms ${kind}`}>
      <p className="sms-head">{title || `SMS au ${fmtPhone(phone)}`}{at ? `, ${when(at)}` : ''}</p>
      <p className="bubble">{body}</p>
      <p className="sms-state">Envoyé</p>
    </div>
  );
}

// Le solde défile jusqu'à sa nouvelle valeur : on voit l'argent bouger après une vente ou une alimentation.
export function useCountUp(value, ms = 650) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || matchMedia('(prefers-reduced-motion: reduce)').matches) { from.current = value; setShown(value); return; }
    let raf, t0;
    const step = t => {
      t0 ??= t;
      const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
      from.current = Math.round(start + (value - start) * e);
      setShown(from.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

export function Skeleton() {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Chargement">
      <div className="skel-top"><span className="skel" style={{ width: 90, height: 22 }} /><span className="skel card-skel" /></div>
      <div className="view">{[0, 1, 2].map(i => <span key={i} className="skel" style={{ height: 64, marginBottom: 10 }} />)}</div>
    </div>
  );
}

const svg = d => <path d={d} />;
export const ICONS = {
  sell: svg('M13 2 4 14h7l-1 8 9-12h-7l1-8z'),
  history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  wallet: <><path d="M3 7a2 2 0 0 1 2-2h12v3M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2H5a2 2 0 0 1-2-1z" /><path d="M16 14h2" /></>,
  home: svg('M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z'),
  list: svg('M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'),
  network: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  bell: svg('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0'),
  sms: svg('M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'),
};
