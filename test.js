// Vérifie les règles d'argent : blocage, débit, commissions, remboursement, limites, PIN, journal.
// Tourne sur un Postgres embarqué en mémoire (PGlite) : ni réseau ni Supabase.
process.env.DATABASE_URL = 'pglite:memory';
delete process.env.JWT_SECRET;
const assert = require('node:assert/strict');
const c = require('./lib/core');

async function main() {
  await c.ready();
  const admin = await c.user(await c.insertUser({ role: 'admin', name: 'Admin', phone: '0550000000', password: 'admin123' }));
  await c.atomic(() => c.move(admin.id, 1_000_000_00, 'STOCK'));
  const g = await c.createUser(admin, { role: 'grossiste', name: 'Gros', phone: '0660000001', password: 'secret1', pin: '1111', rate: 400 });
  const r = await c.createUser(await c.user(g.id), { role: 'revendeur', name: 'Rev', phone: '0770000001', password: 'secret1', pin: '1234', rate: 300, dailyLimit: 3000_00 });
  const sell = (amount, pin = '1234', phone = '0661234567') => c.createRecharge(r, { phone, amount, pin });
  const bal = async id => { const u = await c.user(id); return [u.balance, u.held]; };

  await c.transfer(await c.user(admin.id), g.id, 10_000_00);
  await c.transfer(await c.user(g.id), r.id, 2000_00);
  await assert.rejects(c.transfer(await c.user(admin.id), r.id, 100_00), /directs/, 'admin ne saute pas le grossiste');

  // Blocage avant envoi
  const t1 = await sell(1000_00);
  assert.equal(t1.status, 'PENDING');
  assert.deepEqual(await bal(r.id), [1000_00, 1000_00]);

  // Jamais plus que le solde : la recharge refusée ne laisse aucune trace
  await assert.rejects(sell(1500_00), /Solde insuffisant/);
  assert.equal((await c.myTx(r)).length, 1);

  // Succès : débit confirmé + 3 % au revendeur + 1 % au grossiste
  await c.settle(t1.id, true, { ref: 'X' });
  assert.deepEqual(await bal(r.id), [1030_00, 0]);
  assert.equal((await c.user(g.id)).balance, 8000_00 + 10_00);
  assert.equal(await c.settle(t1.id, false, {}), null, 'une réponse en double est ignorée');
  const sms1 = await c.all('SELECT kind, phone FROM sms WHERE tx_id = ? ORDER BY id', t1.id);
  assert.deepEqual(sms1.map(s => [s.kind, s.phone]), [['client', '0661234567'], ['compte', '0770000001']], 'SMS au client puis au revendeur');
  assert.match((await c.listTx(await c.user(g.id), {}))[0].sms, /rechargée de 1.000 DA/);

  // Échec : montant débloqué
  const t2 = await sell(500_00, '1234', '0771234567');
  await c.settle(t2.id, false, { error: 'KO' });
  assert.deepEqual(await bal(r.id), [1030_00, 0]);

  // Relance d'une recharge échouée : re-bloque le montant
  assert.equal((await c.retry(await c.user(g.id), t2.id)).status, 'PENDING');
  assert.equal((await c.user(r.id)).held, 500_00);
  await c.settle(t2.id, false, { error: 'KO' });

  // Forfait : le prix vient du catalogue serveur, pas du montant envoyé
  const t3 = await c.createRecharge(r, { phone: '0661234567', amount: 1, pin: '1234', offer: 'mob-pass-6' });
  assert.deepEqual([t3.amount, t3.offer, t3.operator], [500_00, 'mob-pass-6', 'Mobilis']);
  await assert.rejects(c.createRecharge(r, { phone: '0661234567', amount: 150_00, pin: '1234', offer: 'djz-net-150' }), /n'existe pas chez Mobilis/);
  await c.settle(t3.id, true, { ref: 'Y' });
  assert.equal((await c.user(r.id)).balance, 1030_00 - 500_00 + 15_00);
  assert.match((await c.listTx(await c.user(g.id), {}))[0].sms, /Pass 6 Go .* est activé/);

  // File d'attente : une recharge réservée par une instance n'est pas reprise par une autre
  const t4 = await sell(100_00, '1234', '0661111100'); // finit par 00 : l'opérateur refuse
  await Promise.all([c.pump(t4.id), c.pump(t4.id)]);
  const [{ attempts, status }] = await c.all('SELECT attempts, status FROM transactions WHERE id = ?', t4.id);
  assert.deepEqual([attempts, status], [1, 'FAILED'], 'un seul envoi, puis échec et remboursement');
  assert.deepEqual(await bal(r.id), [545_00, 0]);

  // Opérateur en panne : la recharge attend, puis part à son retour
  await c.setOperator(admin, 'Mobilis', false);
  const t5 = await sell(100_00, '1234', '0661111111');
  await c.pump(t5.id);
  assert.equal((await c.all('SELECT status FROM transactions WHERE id = ?', t5.id))[0].status, 'PENDING');
  await c.setOperator(admin, 'Mobilis', true);
  await c.sweep();
  assert.notEqual((await c.all('SELECT status FROM transactions WHERE id = ?', t5.id))[0].status, 'PENDING');

  // Limite journalière (les échecs ne comptent pas)
  await c.transfer(await c.user(g.id), r.id, 5000_00);
  await assert.rejects(sell(2100_00), /Limite journalière/);

  // PIN : 3 erreurs bloquent le compte
  await assert.rejects(sell(100_00, '0000'), /2 essai/);
  await assert.rejects(sell(100_00, '0000'), /1 essai/);
  await assert.rejects(sell(100_00, '0000'), /compte bloqué/);
  assert.equal((await c.user(r.id)).active, 0);

  // Le journal explique chaque centime
  for (const id of [admin.id, g.id, r.id]) {
    const [{ s, h }] = await c.all('SELECT SUM(amount) s, COALESCE(SUM(held), 0) h FROM ledger WHERE user_id = ?', id);
    assert.deepEqual([s, h], await bal(id), `journal du compte ${id}`);
  }

  // Hiérarchie
  await assert.rejects(c.createUser(await c.user(g.id), { role: 'revendeur', name: 'R2', phone: '0770000002', password: 'secret1', pin: '1234', rate: 500 }), /Marge/);
  await assert.rejects(c.createUser(await c.user(g.id), { role: 'grossiste', name: 'G2', phone: '0660000002', password: 'secret1', pin: '1234', rate: 100 }), /Rôle/);

  // Référence BaridiMob réutilisée = refus
  await c.updateUser(await c.user(g.id), r.id, { active: true });
  await c.requestTopup(await c.user(r.id), { amount: 2000_00, method: 'BaridiMob', reference: 'BM-1234' });
  await assert.rejects(c.requestTopup(await c.user(r.id), { amount: 2000_00, method: 'BaridiMob', reference: 'BM-1234' }), /déjà été utilisée/);

  // Événements : le grossiste voit ceux de son revendeur, pas l'inverse
  const { last } = await c.events(await c.user(g.id));
  await c.transfer(await c.user(g.id), r.id, 100_00);
  await new Promise(res => setTimeout(res, 1100)); // un événement sort une fois vieux d'une seconde
  assert.ok((await c.events(await c.user(g.id), last)).events.some(e => e.type === 'balance'));
  assert.equal((await c.events(await c.user(r.id), last)).events.filter(e => e.type === 'balance').length, 1);
  assert.equal((await c.events(admin, last)).events.length > 0, true, "l'admin voit tout son réseau");

  // Données de démo : se créent une fois, sur une base vide seulement
  assert.equal(await c.seed(), false);

  console.log('OK : toutes les règles du portefeuille tiennent.');
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
