// Sentinelle : lecture de l'état de l'Ingénieur (dépense du mois, plafond, pause), pour le bilan de 9 h et pour la
// mention « Ingénieur en pause » dans une alerte rouge.
//
// Source : le petit fichier `etat-public.json` que l'Ingénieur tient à jour sur la branche « journal » de son dépôt
// privé (montants, un mois, un mot ; rien de secret, rien sur les clients). Lu avec un jeton GitHub en LECTURE SEULE,
// limité à ce seul dépôt (secret INGENIEUR_LECTURE_JETON ; dépôt dans la variable INGENIEUR_DEPOT).
// Sans ces réglages : rien n'est lu, rien n'est affiché (l'Ingénieur n'est pas encore branché).
// Une lecture ratée n'empêche JAMAIS la sentinelle de prévenir d'une panne.

export const RAISONS_PAUSE = Object.freeze({
  plafond: 'plafond du mois atteint',
  solde_vide: 'solde IA vide',
  plafond_anthropic: 'plafond de la console Anthropic atteint',
})

const moisUtc = (iso) => new Date(iso).toISOString().slice(0, 7)
const montant = (x) => Number.isFinite(x) && x >= 0 && x <= 100_000

// Rend { installe: false } | { installe: true, lisible: false } | { installe: true, lisible: true, depense, plafond, pause }.
export function validerEtatIngenieur(x, maintenantIso) {
  const illisible = { installe: true, lisible: false }
  if (!x || typeof x !== 'object' || x.contrat !== 1) return illisible
  if (typeof x.mois !== 'string' || !/^\d{4}-\d{2}$/.test(x.mois)) return illisible
  if (!montant(x.depense_usd) || !montant(x.plafond_usd)) return illisible
  if (x.pause !== null && !Object.hasOwn(RAISONS_PAUSE, x.pause)) return illisible
  // Fichier d'un mois précédent : le compteur est reparti à zéro et la pause « plafond » est finie.
  // (Une pause « solde » ou « console », elle, dure jusqu'à ce que l'Ingénieur constate que c'est réglé.)
  if (x.mois !== moisUtc(maintenantIso)) return { installe: true, lisible: true, depense: 0, plafond: x.plafond_usd, pause: x.pause === 'plafond' ? null : x.pause }
  return { installe: true, lisible: true, depense: x.depense_usd, plafond: x.plafond_usd, pause: x.pause }
}

export async function lireEtatIngenieur(env, { http = fetch, maintenant = new Date().toISOString() } = {}) {
  const depot = env.INGENIEUR_DEPOT
  const jeton = env.INGENIEUR_LECTURE_JETON
  if (!depot || !jeton) return { installe: false }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(depot)) return { installe: true, lisible: false }
  try {
    const r = await http(`https://api.github.com/repos/${depot}/contents/etat-public.json?ref=journal`, {
      headers: { authorization: `Bearer ${jeton}`, accept: 'application/vnd.github.raw+json', 'user-agent': 'sebala-sentinelle', 'x-github-api-version': '2022-11-28' },
      signal: AbortSignal.timeout(10_000),
    })
    if (r.status !== 200) return { installe: true, lisible: false }
    const texte = await r.text()
    if (texte.length > 2_000) return { installe: true, lisible: false }
    return validerEtatIngenieur(JSON.parse(texte), maintenant)
  } catch {
    return { installe: true, lisible: false }
  }
}
