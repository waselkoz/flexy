// FLEXY : API REST + JWT. Une seule table de routes, servie par app/api/[...path]/route.js.
const crypto = require('node:crypto');
const { after } = require('next/server');
const core = require('./core');
const { Fail } = core;

const TTL = 12 * 3600;

// ---------- JWT (HS256) ----------
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const mac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
function sign(key, payload) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...payload, exp: Math.floor(Date.now() / 1000) + TTL })}`;
  return `${body}.${mac(key, body).toString('base64url')}`;
}
function verify(key, token) {
  const [h, p, s] = String(token ?? '').split('.');
  if (!s) return null;
  const got = Buffer.from(s, 'base64url'), want = mac(key, `${h}.${p}`);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  return payload.exp > Date.now() / 1000 ? payload : null;
}
async function auth(token) {
  const p = verify(await core.secret(), token);
  const u = p && await core.user(p.sub);
  if (!u) throw new Fail('Session expirée : reconnectez-vous', 401);
  if (!await core.deviceOk(u, p.dev)) throw new Fail('Appareil non autorisé : reconnectez-vous', 401);
  if (!u.active) throw new Fail('Compte bloqué : contactez votre grossiste', 403);
  return u;
}

// Travail lancé après l'envoi de la réponse (recharges en file). Si l'instance s'arrête avant, sweep() le reprend.
const later = fn => after(() => fn().catch(e => console.error(e)));

// ---------- Routes ----------
const PANEL = ['admin', 'grossiste'];
const routes = [];
const route = (method, pattern, roles, fn) =>
  routes.push({ method, re: new RegExp(`^${pattern.replace(/:\w+/g, '(\\d+)')}$`), roles, fn });

route('POST', '/api/login', null, async (_, b) => {
  const u = await core.login(b);
  return { token: sign(await core.secret(), { sub: u.id, dev: String(b.device ?? '') }), user: u };
});
route('GET', '/api/me', 'any', u => core.me(u));
route('GET', '/api/events', 'any', (u, _, __, q) => core.events(u, q.after));
route('GET', '/api/recharges', 'any', u => core.myTx(u));
route('POST', '/api/recharges', 'any', async (u, b) => {
  const tx = await core.createRecharge(u, b);
  later(() => core.pump(tx.id));
  return tx;
});
route('GET', '/api/topups', 'any', u => core.myTopups(u));
route('POST', '/api/topups', 'any', (u, b) => core.requestTopup(u, b));
route('GET', '/api/ledger', 'any', u => core.ledger(u, { userId: u.id }));

route('GET', '/api/admin/overview', PANEL, u => core.overview(u));
route('GET', '/api/admin/users', PANEL, u => core.listUsers(u));
route('POST', '/api/admin/users', PANEL, (u, b) => core.createUser(u, b));
route('PATCH', '/api/admin/users/:id', PANEL, (u, b, [id]) => core.updateUser(u, id, b));
route('POST', '/api/admin/transfers', PANEL, (u, b) => core.transfer(u, b.to, b.amount, b.note));
route('GET', '/api/admin/transactions', PANEL, (u, _, __, q) => core.listTx(u, q));
route('POST', '/api/admin/transactions/:id/retry', PANEL, async (u, _, [id]) => {
  const tx = await core.retry(u, id);
  later(() => core.pump(tx.id));
  return tx;
});
route('GET', '/api/admin/ledger', PANEL, (u, _, __, q) => core.ledger(u, q));
route('GET', '/api/admin/topups', PANEL, u => core.listTopups(u));
route('POST', '/api/admin/topups/:id/approve', PANEL, (u, _, [id]) => core.decideTopup(u, id, true));
route('POST', '/api/admin/topups/:id/reject', PANEL, (u, _, [id]) => core.decideTopup(u, id, false));
route('GET', '/api/admin/devices', PANEL, u => core.listDevices(u));
route('POST', '/api/admin/devices/:id/approve', PANEL, (u, _, [id]) => core.decideDevice(u, id, true));
route('POST', '/api/admin/devices/:id/revoke', PANEL, (u, _, [id]) => core.decideDevice(u, id, false));
route('POST', '/api/admin/operators', ['admin'], async (u, b) => {
  const ops = await core.setOperator(u, b.name, b.up);
  if (b.up) later(core.sweep); // les recharges en attente chez cet opérateur repartent
  return ops;
});
route('GET', '/api/admin/sms', PANEL, u => core.listSms(u));

async function readJson(req) {
  const text = await req.text();
  if (text.length > 1e4) throw new Fail('Requête trop volumineuse', 413);
  try { const v = text ? JSON.parse(text) : {}; return v && typeof v === 'object' ? v : {}; } catch { throw new Fail('JSON invalide'); }
}

let swept = 0;
async function handle(req) {
  try {
    const url = new URL(req.url);
    let params = null;
    const r = routes.find(r => r.method === req.method && (params = url.pathname.match(r.re)));
    if (!r) throw new Fail('Route inconnue', 404);
    const ids = params.slice(1).map(Number);
    if (ids.some(id => id >= 2 ** 31)) throw new Fail('Introuvable', 404);
    await core.ready();
    // Les apps ouvertes interrogent l'API en continu : de quoi relancer régulièrement la file d'attente.
    if (Date.now() - swept > 5000) { swept = Date.now(); later(core.sweep); }
    let u = null;
    if (r.roles) {
      u = await auth(req.headers.get('authorization')?.replace(/^Bearer /, ''));
      if (r.roles !== 'any' && !r.roles.includes(u.role)) throw new Fail('Accès réservé', 403);
    }
    const body = req.method === 'GET' ? {} : await readJson(req);
    return Response.json(await r.fn(u, body, ids, Object.fromEntries(url.searchParams)));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return Response.json({ error: e instanceof Fail ? e.message : 'Erreur serveur' + (e.code ? ` (${e.code})` : '') }, { status: e.status || 500 });
  }
}

module.exports = { handle };
