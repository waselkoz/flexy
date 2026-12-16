// Outils navigateur partagés par l'app revendeur et le panel : API, formats, temps réel.
// Rien ne touche localStorage à l'import : le module est aussi évalué au rendu serveur.

export function Flexy(space) {
  const KEY = `flexy.token.${space}`;
  const token = () => localStorage[KEY];
  // crypto.randomUUID exige HTTPS ; getRandomValues marche aussi sur le Wi-Fi local en HTTP.
  const device = () => (localStorage['flexy.device'] ||=
    Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));

  async function api(path, body, method = body ? 'POST' : 'GET') {
    const res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token() && { Authorization: `Bearer ${token()}` }) },
      body: body && JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ error: 'Réponse illisible du serveur' }));
    if (res.status === 401 && token()) logout();
    if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
    return data;
  }

  async function login(phone, password) {
    const r = await api('/login', { phone, password, device: device(), label: navigator.userAgent });
    localStorage[KEY] = r.token;
    return r.user;
  }
  function logout(reload = true) {
    delete localStorage[KEY];
    if (reload) location.reload();
  }

  // Temps réel par interrogation toutes les 2,5 s (le serveur peut tourner sur plusieurs instances),
  // en pause quand l'onglet est caché. Rend un objet avec close(), comme un EventSource.
  function live(handler, onState) {
    let cursor = null, timer, closed = false;
    async function poll() {
      if (!document.hidden) {
        try {
          const r = await api(`/events${cursor === null ? '' : `?after=${cursor}`}`);
          if (closed) return;
          cursor = r.last;
          r.events.forEach(e => handler(e.type, e.data));
          onState?.(true);
        } catch {
          onState?.(false);
        }
      }
      if (!closed) timer = setTimeout(poll, 2500);
    }
    poll();
    return { close() { closed = true; clearTimeout(timer); } };
  }

  return { api, login, logout, live, token };
}

export const OPS = { '05': 'Ooredoo', '06': 'Mobilis', '07': 'Djezzy' };
export const STATUS = { PENDING: 'En cours', SUCCESS: 'Réussie', FAILED: 'Échouée' };
export const TOPUP = { PENDING: 'En attente', APPROVED: 'Créditée', REJECTED: 'Refusée' };
export const MOVE = {
  HOLD: 'Montant bloqué', DEBIT: 'Recharge livrée', RELEASE: 'Montant rendu', COMMISSION: 'Commission',
  TRANSFER_IN: 'Alimentation reçue', TRANSFER_OUT: 'Alimentation envoyée', STOCK: 'Stock opérateurs',
};
export const da = c => `${(c / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} DA`;
export const toCents = v => Math.round(parseFloat(String(v).replace(/\s/g, '').replace(',', '.')) * 100);
export const fmtPhone = p => String(p).replace(/(\d{2})(?=\d)/g, '$1 ');

export function when(t) {
  const d = new Date(t), today = new Date().toDateString() === d.toDateString();
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return today ? hm : `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${hm}`;
}

export function toast(msg, kind = '') {
  let el = document.getElementById('toast');
  if (!el) {
    el = Object.assign(document.createElement('div'), { id: 'toast', role: 'status' });
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  el.textContent = msg;
  el.className = `show ${kind}`;
  clearTimeout(el.t);
  el.t = setTimeout(() => (el.className = ''), 3800);
}
