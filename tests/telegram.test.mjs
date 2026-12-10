// Tests hors ligne de l'envoi Telegram (faux serveur Telegram, aucun message réel).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canalTelegram } from '../telegram.mjs'

const JETON = '123456:FAUX-JETON-DE-TEST'
const env = { TELEGRAM_JETON: JETON, TELEGRAM_CANAL: '-1001' }
const rep = (json, status = 200) => ({ status, json: async () => json })

test('sans jeton : rien ne part, le texte est seulement affiché', async () => {
  const lignes = []
  const t = canalTelegram({}, { http: async () => assert.fail('aucun appel réseau'), sortie: (l) => lignes.push(l) })
  assert.equal(t.actif, false)
  const r = await t.envoyer('bonjour')
  assert.equal(r.ok, true)
  assert.match(lignes[0], /NON envoyé/)
})

test('mode essai : rien ne part même avec un jeton', async () => {
  const t = canalTelegram(env, { essai: true, http: async () => assert.fail('aucun appel réseau'), sortie: () => {} })
  assert.equal(t.actif, false)
})

test('envoi : numéro du message rendu ; réponse liée au message d\'origine', async () => {
  const appels = []
  const t = canalTelegram(env, { http: async (url, opt) => { appels.push(JSON.parse(opt.body)); return rep({ ok: true, result: { message_id: 77 } }) } })
  assert.deepEqual(await t.envoyer('rouge'), { ok: true, messageId: 77 })
  await t.envoyer('réglé', { repondreA: 77 })
  assert.equal(appels[1].reply_parameters.message_id, 77)
  assert.equal(appels[0].chat_id, '-1001')
})

test('modification : « message is not modified » compte comme réussi ; message supprimé = introuvable', async () => {
  const t1 = canalTelegram(env, { http: async () => rep({ ok: false, description: 'Bad Request: message is not modified' }, 400) })
  assert.equal((await t1.modifier(5, 'x')).ok, true)
  const t2 = canalTelegram(env, { http: async () => rep({ ok: false, description: 'Bad Request: message to edit not found' }, 400) })
  const r = await t2.modifier(5, 'x')
  assert.equal(r.ok, false)
  assert.equal(r.introuvable, true)
})

test('erreurs : le jeton n\'apparaît JAMAIS dans ce qui est rendu', async () => {
  const t1 = canalTelegram(env, { http: async () => { throw new Error(`échec vers https://api.telegram.org/bot${JETON}/sendMessage`) } })
  const r1 = await t1.envoyer('x')
  assert.equal(JSON.stringify(r1).includes(JETON), false)
  const t2 = canalTelegram(env, { http: async () => ({ status: 502, json: async () => { throw new Error('pas du JSON') } }) })
  const r2 = await t2.envoyer('x')
  assert.equal(r2.ok, false)
  assert.equal(JSON.stringify(r2).includes(JETON), false)
})
