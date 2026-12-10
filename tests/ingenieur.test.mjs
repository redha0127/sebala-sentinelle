// Sentinelle et Ingénieur : dépense du mois dans le bilan de 9 h, mention « en pause » dans une alerte rouge.
// Hors ligne : faux GitHub, aucun envoi.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decider, etatVide } from '../etat.mjs'
import { lireEtatIngenieur, validerEtatIngenieur } from '../ingenieur.mjs'

const ok = (id) => ({ id, ok: true, neutre: false, lent: false, code: 'ok', ms: 100, http: 200 })
const ko = (id) => ({ id, ok: false, neutre: false, lent: false, code: 'injoignable', ms: 15000, http: null })
const resultats = (...pannes) => ['site', 'appli', 'api', 'base'].map((id) => (pannes.includes(id) ? ko(id) : ok(id)))
const AVANT_BILAN = '2026-12-10T07:00:00.000Z' // 8 h à Alger
const BILAN = '2026-12-10T08:05:00.000Z'      // 9 h 05 à Alger
const etatJour = () => ({ ...etatVide(), bilan: { ...etatVide().bilan, dernier: '2026-12-10' } })
const etatPublic = (x = {}) => ({ contrat: 1, mis_a_jour: '2026-12-10T07:40:00.000Z', mois: '2026-12', depense_usd: 12.5, plafond_usd: 30, pause: null, ...x })
const faux = (status, corps) => {
  const appels = []
  const http = async (url, opts) => { appels.push({ url, opts }); if (status === 'panne') throw new Error('réseau'); return { status, text: async () => (typeof corps === 'string' ? corps : JSON.stringify(corps)) } }
  return { http, appels }
}
const ENV = { INGENIEUR_DEPOT: 'redha0127/sebala-ingenieur-crm', INGENIEUR_LECTURE_JETON: 'jeton-lecture-essai' }

test('bilan de 9 h : dépense du mois et plafond en une ligne ; pause indiquée ; rien si l\'Ingénieur n\'est pas branché', () => {
  const ing = validerEtatIngenieur(etatPublic(), BILAN)
  const bilan = decider(etatVide(), resultats(), BILAN, { ingenieur: ing }).actions.find((a) => a.bilan).texte
  assert.match(bilan, /\nIngénieur : 12,50 \$ dépensés ce mois-ci, plafond 30 \$\.\n/)
  const pause = validerEtatIngenieur(etatPublic({ depense_usd: 28.5, pause: 'plafond' }), BILAN)
  assert.match(decider(etatVide(), resultats(), BILAN, { ingenieur: pause }).actions.find((a) => a.bilan).texte,
    /Ingénieur : 28,50 \$ dépensés ce mois-ci, plafond 30 \$\. En pause : solde ou plafond \(plafond du mois atteint\)\./)
  assert.doesNotMatch(decider(etatVide(), resultats(), BILAN, { ingenieur: { installe: false } }).actions.find((a) => a.bilan).texte, /Ingénieur/)
  assert.match(decider(etatVide(), resultats(), BILAN, { ingenieur: { installe: true, lisible: false } }).actions.find((a) => a.bilan).texte, /Ingénieur : dépense du mois inconnue/)
})

test('rouge pendant une pause : la panne est signalée comme d\'habitude, avec « Ingénieur en pause : solde ou plafond »', () => {
  const ing = validerEtatIngenieur(etatPublic({ pause: 'solde_vide' }), AVANT_BILAN)
  const { actions } = decider(etatJour(), resultats('site'), AVANT_BILAN, { ingenieur: ing })
  assert.equal(actions.length, 1)
  assert.match(actions[0].texte, /^ROUGE — Santé CRM/)
  assert.match(actions[0].texte, /Le site du CRM ne répond plus/)
  assert.match(actions[0].texte, /\nIngénieur en pause : solde ou plafond \(solde IA vide\)\. Pas de réparation automatique pour l'instant\.\n/)
  // Sans pause, ou sans Ingénieur branché, ou état illisible : message rouge inchangé.
  for (const x of [validerEtatIngenieur(etatPublic(), AVANT_BILAN), { installe: false }, { installe: true, lisible: false }, null]) {
    assert.doesNotMatch(decider(etatJour(), resultats('site'), AVANT_BILAN, { ingenieur: x }).actions[0].texte, /Ingénieur/)
  }
})

test('mois suivant : compteur à zéro, la pause « plafond » est finie ; la pause « solde » reste', () => {
  const vieux = etatPublic({ mois: '2026-11', depense_usd: 29, pause: 'plafond' })
  assert.deepEqual(validerEtatIngenieur(vieux, BILAN), { installe: true, lisible: true, depense: 0, plafond: 30, pause: null })
  assert.equal(validerEtatIngenieur({ ...vieux, pause: 'solde_vide' }, BILAN).pause, 'solde_vide')
})

test('lecture : jeton en lecture seule envoyé seulement à GitHub, fichier anormal = illisible, panne = illisible', async () => {
  const f = faux(200, etatPublic())
  const r = await lireEtatIngenieur(ENV, { http: f.http, maintenant: BILAN })
  assert.deepEqual(r, { installe: true, lisible: true, depense: 12.5, plafond: 30, pause: null })
  assert.equal(f.appels[0].url, 'https://api.github.com/repos/redha0127/sebala-ingenieur-crm/contents/etat-public.json?ref=journal')
  assert.equal(f.appels[0].opts.headers.authorization, 'Bearer jeton-lecture-essai')
  assert.deepEqual(await lireEtatIngenieur({}, { http: f.http }), { installe: false })
  assert.equal(f.appels.length, 1) // pas de réglage = aucun appel
  for (const [status, corps] of [[404, ''], [200, 'pas du json'], [200, etatPublic({ contrat: 2 })], [200, etatPublic({ pause: 'autre' })],
    [200, etatPublic({ depense_usd: -1 })], [200, etatPublic({ mois: 'décembre' })], [200, 'x'.repeat(3000)], ['panne', '']]) {
    assert.equal((await lireEtatIngenieur(ENV, { http: faux(status, corps).http, maintenant: BILAN })).lisible, false, `${status} ${String(corps).slice(0, 40)}`)
  }
  assert.equal((await lireEtatIngenieur({ ...ENV, INGENIEUR_DEPOT: 'pas un dépôt/../x' }, { http: f.http })).lisible, false)
})
