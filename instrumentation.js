// Au démarrage de chaque instance : tables, puis données de démo si la base est vide.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const core = (await import('./lib/core.js')).default;
  // Une erreur ici bloquerait toutes les requêtes : on la journalise, l'API renverra l'erreur.
  try { if (await core.seed()) console.log('Données de démonstration créées.'); } catch (e) { console.error('Démarrage :', e); }
}
