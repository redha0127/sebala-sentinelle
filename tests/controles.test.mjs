// Tests hors ligne des contrôles : le réseau est remplacé par de fausses réponses.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controleSite, controleAppli, controleConnexion, controleBase, controleBattement, tourDeControle } from '../controles.mjs'

const rep = (status, texte) => ({ status, text: async () => texte })
const faux = (table) => async (url, opt = {}) => {
  for (const [motif, r] of table) if (url.includes(motif) && (!r.methode || r.methode === (opt.method || 'GET'))) {
    if (r.panne) throw new Error('réseau')
    return rep(r.status, r.texte)
  }
  throw new Error('adresse non prévue : ' + url)
}
const PAGE = '<html><div id="root"></div><script type="module" crossorigin src="/assets/index-AbC123.js"></script></html>'
const GROS = 'x'.repeat(60_000)
const ACTIF = { BATTEMENT_ACTIF: '1' }
const NOW = Date.parse('2026-12-10T10:00:00Z')

test('site : page normale = ok et adresse du programme trouvée', async () => {
  const r = await controleSite(faux([['vercel.app/', { status: 200, texte: PAGE }]]))
  assert.equal(r.ok, true)
  assert.equal(r.script, '/assets/index-AbC123.js')
})

test('site : page sans application = page_vide ; aucune réponse = injoignable ; 502 = http', async () => {
  assert.equal((await controleSite(faux([['vercel.app/', { status: 200, texte: '<html>vide</html>' }]]))).code, 'page_vide')
  assert.equal((await controleSite(faux([['vercel.app/', { panne: true }]]))).code, 'injoignable')
  const r = await controleSite(faux([['vercel.app/', { status: 502, texte: 'Bad gateway' }]]))
  assert.equal(r.code, 'http')
  assert.equal(r.http, 502)
})

test('programme : présent = ok ; trop petit ou absent = fichier_absent', async () => {
  assert.equal((await controleAppli('/assets/a.js', faux([['/assets/a.js', { status: 200, texte: GROS }]]))).ok, true)
  assert.equal((await controleAppli('/assets/a.js', faux([['/assets/a.js', { status: 200, texte: 'court' }]]))).code, 'fichier_absent')
  assert.equal((await controleAppli(null)).code, 'fichier_absent')
})

test('programme : la taille lue dans l\'en-tête suffit, sans télécharger le fichier', async () => {
  const appels = []
  const http = (longueur, status = 200) => async (url, opt = {}) => {
    appels.push(opt.method || 'GET')
    if (opt.method === 'HEAD') return { status, headers: { get: (n) => (n === 'content-length' ? longueur : null) }, text: async () => '' }
    return { status: 200, headers: { get: () => null }, text: async () => GROS }
  }
  assert.equal((await controleAppli('/assets/a.js', http('1760840'))).ok, true)
  assert.deepEqual(appels, ['HEAD'])
  assert.equal((await controleAppli('/assets/a.js', http('1200'))).code, 'fichier_absent')
  // Sans taille dans l'en-tête : on retombe sur le téléchargement complet.
  appels.length = 0
  assert.equal((await controleAppli('/assets/a.js', http(null))).ok, true)
  assert.deepEqual(appels, ['HEAD', 'GET'])
  // En-tête 404 : on vérifie par le téléchargement, qui dira la vraie erreur.
  appels.length = 0
  assert.equal((await controleAppli('/assets/a.js', http('1760840', 404))).ok, true)
  assert.deepEqual(appels, ['HEAD', 'GET'])
})

test('connexion : refus poli 400 = ok ; 500 = clé de réglage absente ; page HTML = fonctions absentes', async () => {
  const api = (status, texte) => faux([['/api/login', { status, texte, methode: 'POST' }]])
  assert.equal((await controleConnexion(api(400, '{"error":"BAD_REQUEST"}'))).ok, true)
  assert.equal((await controleConnexion(api(500, '{"error":"SERVER_ERROR"}'))).code, 'config_absente')
  assert.equal((await controleConnexion(api(200, PAGE))).code, 'fonctions_absentes')
})

test('connexion : la demande envoyée est VIDE (aucun identifiant, aucun mot de passe)', async () => {
  let corps = null
  await controleConnexion(async (url, opt) => { corps = opt.body; return rep(400, '{"error":"BAD_REQUEST"}') })
  assert.equal(corps, '{}')
})

test('base : refus poli 401 en JSON = ok ; 540 = en pause ; 503 = http', async () => {
  const b = (status, texte) => faux([['supabase.co', { status, texte }]])
  assert.equal((await controleBase(b(401, '{"message":"No API key found in request"}'))).ok, true)
  assert.equal((await controleBase(b(540, 'paused'))).code, 'en_pause')
  assert.equal((await controleBase(b(503, 'down'))).code, 'http')
})

test('battement : non activé = neutre, ne sonne jamais', async () => {
  const r = await controleBattement(faux([]), {})
  assert.equal(r.neutre, true)
  assert.equal(r.code, 'non_installe')
})

test('battement : la page d\'accueil (200 HTML) n\'est PAS prise pour un battement', async () => {
  const r = await controleBattement(faux([['/api/sante-publique', { status: 200, texte: PAGE }]]), ACTIF, NOW)
  assert.equal(r.code, 'contrat_invalide')
})

test('battement : récent = ok ; vieux de 20 min = gardien arrêté ; base KO = base_ko', async () => {
  const b = (corps, status = 200) => faux([['/api/sante-publique', { status, texte: JSON.stringify(corps) }]])
  const base = { service: 'sebala-crm', contrat: 1, base: 'ok', etat: 'vert', version: 'abc1234' }
  assert.equal((await controleBattement(b({ ...base, gardien: { dernier_passage: '2026-12-10T09:56:00Z' } }), ACTIF, NOW)).ok, true)
  assert.equal((await controleBattement(b({ ...base, gardien: { dernier_passage: '2026-12-10T09:40:00Z' } }), ACTIF, NOW)).code, 'gardien_arrete')
  assert.equal((await controleBattement(b({ ...base, base: 'ko', gardien: { dernier_passage: '2026-12-10T09:56:00Z' } }, 503), ACTIF, NOW)).code, 'base_ko')
  assert.equal((await controleBattement(b({ ...base, gardien: {} }), ACTIF, NOW)).code, 'gardien_arrete')
})

test('tour : un simple hoquet (raté puis réussi) ne donne PAS de rouge', async () => {
  let n = 0
  const http = async (url, opt = {}) => {
    if (url.endsWith('vercel.app/')) { n += 1; if (n === 1) throw new Error('hoquet'); return rep(200, PAGE) }
    if (url.includes('/assets/')) return rep(200, GROS)
    if (url.includes('/api/login')) return rep(400, '{"error":"BAD_REQUEST"}')
    if (url.includes('supabase.co')) return rep(401, '{"message":"x"}')
    throw new Error('?')
  }
  const r = await tourDeControle({ http, env: {}, attendre: async () => {} })
  assert.equal(r.filter((c) => !c.ok).length, 0)
})

test('tour : deux échecs de suite = rouge', async () => {
  const http = async (url) => {
    if (url.includes('supabase.co')) throw new Error('panne')
    if (url.endsWith('vercel.app/')) return rep(200, PAGE)
    if (url.includes('/assets/')) return rep(200, GROS)
    if (url.includes('/api/login')) return rep(400, '{"error":"BAD_REQUEST"}')
    throw new Error('?')
  }
  const r = await tourDeControle({ http, env: {}, attendre: async () => {} })
  assert.deepEqual(r.filter((c) => !c.ok).map((c) => c.id), ['base'])
})
