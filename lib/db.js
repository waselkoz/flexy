// Connexion Postgres partagée par toutes les instances du serveur.
// DATABASE_URL = postgres://… : Supabase (pooler en mode transaction, port 6543) ou tout Postgres.
// DATABASE_URL = pglite:memory ou pglite:<dossier> : Postgres embarqué, pour les tests et une démo hors ligne.
// Les requêtes s'écrivent avec des ? : ils deviennent $1, $2… ici.
const { AsyncLocalStorage } = require('node:async_hooks');

const G = globalThis.__flexyDb ??= { conn: null };
const inTx = new AsyncLocalStorage();
const numbered = text => { let i = 0; return text.replace(/\?/g, () => `$${++i}`); };

// Limite la concurrence par connexion : Supavisor (pooler Supabase) bloque en ClientRead si postgres.js pipeline.
function limit(max) {
  let active = 0;
  const q = [];
  const next = () => {
    while (active < max && q.length) {
      active++;
      const { fn, resolve, reject } = q.shift();
      Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next(); });
    }
  };
  return fn => new Promise((resolve, reject) => { q.push({ fn, resolve, reject }); next(); });
}

function fromPostgresJs(url) {
  const m = require('postgres');
  const postgres = m.default ?? m; // sous Next (bundler), le module ESM arrive avec .default
  const remote = !/localhost|127\.0\.0\.1/.test(url) && !/sslmode=/i.test(url);
  const max = 3;
  // COUNT et SUM sortent en bigint/numeric : on les lit en nombres JS (les montants restent loin de 2^53).
  const sql = postgres(url, {
    prepare: false,
    max,
    idle_timeout: 20,
    max_lifetime: 60 * 10,
    connect_timeout: 15,
    ...(remote ? { ssl: 'require' } : {}),
    onnotice: () => {},
    types: { num: { to: 1700, from: [20, 1700], serialize: String, parse: Number } },
  });
  const poolGate = limit(max);
  const wrap = (s, gate) => ({
    query: (text, params = []) => gate(async () => { const r = await s.unsafe(text, params); return { rows: r, count: r.count }; }),
    exec: text => gate(() => s.unsafe(text)),
  });
  return { ...wrap(sql, poolGate), begin: fn => poolGate(() => sql.begin(tx => fn(wrap(tx, limit(1))))) };
}

async function fromPglite(where) {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite(where === 'memory' ? undefined : where);
  const parsers = { 20: Number, 1700: Number };
  const wrap = s => ({
    query: async (text, params = []) => { const r = await s.query(text, params, { parsers }); return { rows: r.rows, count: r.affectedRows ?? 0 }; },
    exec: text => s.exec(text),
  });
  return { ...wrap(pg), begin: fn => pg.transaction(tx => fn(wrap(tx))) };
}

function conn() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL manquant : chaîne de connexion Postgres (Supabase, pooler en mode transaction).');
  return G.conn ??= url.startsWith('pglite:') ? fromPglite(url.slice(7)) : Promise.resolve(fromPostgresJs(url));
}

const current = async () => inTx.getStore() ?? conn();
const query = async (text, params = []) => (await current()).query(numbered(text), params);
const exec = async text => (await current()).exec(text);

// Transaction. Appelée dans une autre, elle devient un point de sauvegarde : son échec n'annule qu'elle.
async function tx(fn) {
  const t = inTx.getStore();
  if (t) {
    const sp = `sp${++t.depth}`;
    await t.query(`SAVEPOINT ${sp}`);
    try { const r = await fn(); await t.query(`RELEASE SAVEPOINT ${sp}`); return r; } catch (e) { await t.query(`ROLLBACK TO SAVEPOINT ${sp}`); throw e; }
  }
  return (await conn()).begin(c => inTx.run(Object.assign(c, { depth: 0 }), fn));
}

module.exports = { query, exec, tx };
