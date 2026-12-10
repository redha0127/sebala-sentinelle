// Tests hors ligne de la logique des messages (aucun réseau, aucun envoi).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decider, etatVide } from '../etat.mjs'

const ok = (id) => ({ id, ok: true, neutre: false, lent: false, code: 'ok', ms: 100, http: 200 })
const ko = (id, code = 'injoignable', http = null) => ({ id, ok: false, neutre: false, lent: false, code, ms: 15000, http })
const tousOk = () => ['site', 'appli', 'api', 'base'].map(ok).concat([{ id: 'battement', ok: true, neutre: true, code: 'non_installe', ms: 0 }])
const avec = (...pannes) => tousOk().map((c) => pannes.find((p) => p.id === c.id) || c)

// 07:00Z = 08:00 à Alger (avant le bilan de 9 h) ; on part d'un état où le bilan du jour est déjà fait.
const T0 = '2026-12-10T07:00:00.000Z'
const plus = (iso, min) => new Date(Date.parse(iso) + min * 60000).toISOString()
const etatJour = () => ({ ...etatVide(), bilan: { ...etatVide().bilan, dernier: '2026-12-10' } })

test('tout vert : aucun message', () => {
  const { actions } = decider(etatJour(), tousOk(), T0)
  assert.equal(actions.length, 0)
})

test('panne : UN message rouge, retenu pour être modifié plus tard', () => {
  const { etat, actions } = decider(etatJour(), avec(ko('site')), T0)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].type, 'envoyer')
  assert.equal(actions[0].retenir, true)
  assert.match(actions[0].texte, /^ROUGE/)
  assert.match(actions[0].texte, /Le site du CRM ne répond plus/)
  assert.deepEqual(etat.incident.pannes, ['site'])
})

test('panne qui continue : silence, puis un rappel au bout d\'une heure seulement', () => {
  let { etat } = decider(etatJour(), avec(ko('site')), T0)
  etat.incident.messageId = 42
  for (const m of [5, 30, 55]) {
    const r = decider(etat, avec(ko('site')), plus(T0, m))
    assert.equal(r.actions.length, 0, `aucun message à +${m} min`)
    etat = r.etat
  }
  const r = decider(etat, avec(ko('site')), plus(T0, 60))
  assert.deepEqual(r.actions.map((a) => a.type), ['modifier', 'repondre'])
  assert.match(r.actions[1].texte, /Toujours en panne \(depuis 1 h 00\)/)
})

test('nouveau problème pendant une panne : message modifié + courte réponse qui fait sonner', () => {
  const { etat } = decider(etatJour(), avec(ko('site')), T0)
  etat.incident.messageId = 42
  const r = decider(etat, avec(ko('site'), ko('base')), plus(T0, 5))
  assert.deepEqual(r.actions.map((a) => a.type), ['modifier', 'repondre'])
  assert.match(r.actions[1].texte, /Nouveau problème : Le serveur de la base/)
})

test('réglé : message modifié en RÉGLÉ + réponse « Réglé », incident noté pour le bilan', () => {
  const { etat } = decider(etatJour(), avec(ko('api', 'config_absente', 500)), T0)
  etat.incident.messageId = 42
  const r = decider(etat, tousOk(), plus(T0, 25))
  assert.deepEqual(r.actions.map((a) => a.type), ['modifier', 'repondre'])
  assert.match(r.actions[0].texte, /^RÉGLÉ/)
  assert.match(r.actions[0].texte, /durée : 25 min/)
  assert.equal(r.etat.incident, null)
  assert.equal(r.etat.bilan.incidents.length, 1)
})

test('premier envoi raté (pas de numéro de message) : le message rouge est renvoyé au tour suivant', () => {
  const { etat } = decider(etatJour(), avec(ko('site')), T0)
  const r = decider(etat, avec(ko('site')), plus(T0, 5))
  assert.equal(r.actions[0].type, 'envoyer')
  assert.equal(r.actions[0].retenir, true)
})

test('bilan du matin : une seule fois par jour, à partir de 9 h (heure d\'Alger)', () => {
  const veille = { ...etatVide(), bilan: { ...etatVide().bilan, dernier: '2026-12-09' } }
  const avant = decider(veille, tousOk(), '2026-12-10T07:59:00.000Z') // 08:59 à Alger
  assert.equal(avant.actions.length, 0)
  const a9h = decider(avant.etat, tousOk(), '2026-12-10T08:00:00.000Z') // 09:00 à Alger
  assert.equal(a9h.actions.length, 1)
  assert.match(a9h.actions[0].texte, /^VERT — Santé CRM, bilan du matin/)
  const apres = decider(a9h.etat, tousOk(), '2026-12-10T08:05:00.000Z')
  assert.equal(apres.actions.length, 0)
})

test('lenteurs : jamais d\'alerte immédiate, comptées dans le bilan (orange)', () => {
  const lent = tousOk().map((c) => (c.id === 'api' ? { ...c, lent: true, ms: 6000 } : c))
  const veille = { ...etatVide(), bilan: { ...etatVide().bilan, dernier: '2026-12-09' } }
  let r = decider(veille, lent, '2026-12-10T07:00:00.000Z')
  assert.equal(r.actions.length, 0)
  r = decider(r.etat, lent, '2026-12-10T08:00:00.000Z')
  assert.match(r.actions[0].texte, /ORANGE — lenteurs/)
  assert.match(r.actions[0].texte, /Le serveur de connexion : 2 fois/)
})

test('bilan pendant une panne : il ne dit pas VERT', () => {
  const veille = { ...etatVide(), bilan: { ...etatVide().bilan, dernier: '2026-12-09' } }
  const r = decider(veille, avec(ko('site')), '2026-12-10T08:00:00.000Z')
  const bilan = r.actions.find((a) => a.bilan)
  assert.match(bilan.texte, /^ROUGE — Santé CRM, bilan du matin/)
  assert.match(bilan.texte, /Panne EN COURS/)
})

test('le gardien « pas encore installé » ne sonne jamais', () => {
  const { actions } = decider(etatJour(), tousOk(), T0)
  assert.equal(actions.length, 0)
})

test('mémoire abîmée ou d\'une autre version : on repart proprement', () => {
  const { etat } = decider({ version: 99, nimporte: true }, tousOk(), T0)
  assert.equal(etat.version, 1)
})
