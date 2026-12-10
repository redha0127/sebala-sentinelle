// Sentinelle « Santé CRM » : les contrôles, faits de l'extérieur, sans compte et sans clé.
// Aucun contrôle ne lit une donnée client : on regarde seulement si les portes du CRM répondent.
// Chaque contrôle rend { id, ok, neutre, lent, ms, code, http } ; `code` vient d'une liste fermée (voir messages.mjs).

import { CONFIG, battementActif } from './config.mjs'

async function chrono(http, url, options = {}) {
  const debut = Date.now()
  try {
    const rep = await http(url, {
      redirect: 'follow',
      ...options,
      headers: { 'user-agent': 'sentinelle-sante-crm/1', 'cache-control': 'no-cache', ...(options.headers || {}) },
      signal: AbortSignal.timeout(CONFIG.delaiMaxMs),
    })
    const texte = await rep.text()
    return { rep, texte, ms: Date.now() - debut }
  } catch {
    return { rep: null, texte: '', ms: Date.now() - debut }
  }
}

function resultat(id, { ok, code, ms = 0, http = null, neutre = false }) {
  return { id, ok, neutre, code, ms, http, lent: ok && ms > CONFIG.lentMs }
}

// 1. La page d'accueil du CRM s'affiche-t-elle ? (et renvoie l'adresse du fichier de l'application)
export async function controleSite(http = fetch) {
  const { rep, texte, ms } = await chrono(http, CONFIG.site + '/')
  if (!rep) return { ...resultat('site', { ok: false, code: 'injoignable', ms }), script: null }
  if (rep.status !== 200) return { ...resultat('site', { ok: false, code: 'http', ms, http: rep.status }), script: null }
  const script = (texte.match(/src="(\/assets\/[^"]+\.js)"/) || [])[1] || null
  if (!texte.includes('id="root"') || !script) return { ...resultat('site', { ok: false, code: 'page_vide', ms, http: 200 }), script: null }
  return { ...resultat('site', { ok: true, code: 'ok', ms, http: 200 }), script }
}

// 2. Le fichier de l'application (le programme que le téléphone télécharge) est-il bien là ?
//    On demande seulement son « en-tête » (HEAD) : la taille du fichier, sans le télécharger (1,7 Mo).
//    Avec un contrôle par minute, le télécharger à chaque fois consommerait la bande passante du site pour rien.
//    Si le serveur ne donne pas la taille, on retombe sur le téléchargement complet.
export async function controleAppli(script, http = fetch) {
  if (!script) return resultat('appli', { ok: false, code: 'fichier_absent' })
  const tete = await chrono(http, CONFIG.site + script, { method: 'HEAD', headers: { 'accept-encoding': 'identity' } })
  const taille = Number(tete.rep?.headers?.get?.('content-length'))
  if (tete.rep && tete.rep.status === 200 && Number.isFinite(taille) && taille > 0) {
    if (taille < 50_000) return resultat('appli', { ok: false, code: 'fichier_absent', ms: tete.ms, http: 200 })
    return resultat('appli', { ok: true, code: 'ok', ms: tete.ms, http: 200 })
  }
  const { rep, texte, ms } = await chrono(http, CONFIG.site + script)
  if (!rep) return resultat('appli', { ok: false, code: 'injoignable', ms })
  if (rep.status !== 200) return resultat('appli', { ok: false, code: 'http', ms, http: rep.status })
  if (texte.length < 50_000) return resultat('appli', { ok: false, code: 'fichier_absent', ms, http: 200 })
  return resultat('appli', { ok: true, code: 'ok', ms, http: 200 })
}

// 3. Le serveur de connexion répond-il, avec sa configuration ?
//    On envoie une demande VIDE (ni identifiant ni mot de passe) : le serveur doit la refuser poliment (400).
//    Il ne touche pas la base et n'écrit rien. 500 = configuration du serveur absente : plus personne ne peut se connecter.
export async function controleConnexion(http = fetch) {
  const { rep, texte, ms } = await chrono(http, CONFIG.site + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  if (!rep) return resultat('api', { ok: false, code: 'injoignable', ms })
  const json = lireJson(texte)
  if (rep.status === 400 && json?.error === 'BAD_REQUEST') return resultat('api', { ok: true, code: 'ok', ms, http: 400 })
  if (rep.status === 500 && json?.error === 'SERVER_ERROR') return resultat('api', { ok: false, code: 'config_absente', ms, http: 500 })
  if (!json) return resultat('api', { ok: false, code: 'fonctions_absentes', ms, http: rep.status })
  return resultat('api', { ok: false, code: 'http', ms, http: rep.status })
}

// 4. Le serveur de la base (Supabase) répond-il ? Sans clé, il doit refuser poliment (401) : c'est la preuve qu'il est
//    allumé et que le projet n'est pas en pause. Ça ne prouve pas que les tables répondent : c'est le battement qui le fera.
export async function controleBase(http = fetch) {
  const { rep, texte, ms } = await chrono(http, CONFIG.base + '/auth/v1/health')
  if (!rep) return resultat('base', { ok: false, code: 'injoignable', ms })
  if (rep.status === 200 || rep.status === 401) {
    if (lireJson(texte)) return resultat('base', { ok: true, code: 'ok', ms, http: rep.status })
  }
  if (rep.status === 540) return resultat('base', { ok: false, code: 'en_pause', ms, http: 540 })
  return resultat('base', { ok: false, code: 'http', ms, http: rep.status })
}

// 5. Le battement de cœur du gardien interne (contrat : CONTRAT-BATTEMENT.md).
export async function controleBattement(http = fetch, env = process.env, maintenant = Date.now()) {
  if (!battementActif(env)) return resultat('battement', { ok: true, neutre: true, code: 'non_installe' })
  const { rep, texte, ms } = await chrono(http, CONFIG.site + CONFIG.battement.chemin)
  if (!rep) return resultat('battement', { ok: false, code: 'injoignable', ms })
  const b = lireJson(texte)
  // Une adresse inconnue renvoie la page d'accueil (200, HTML) : il faut donc vérifier le contenu, pas seulement le 200.
  if (!b || b.service !== 'sebala-crm' || b.contrat !== CONFIG.battement.contrat) {
    return resultat('battement', { ok: false, code: 'contrat_invalide', ms, http: rep.status })
  }
  if (rep.status === 503 || b.base !== 'ok') return resultat('battement', { ok: false, code: 'base_ko', ms, http: rep.status })
  const passage = Date.parse(b.gardien?.dernier_passage || '')
  const ageS = Number.isFinite(passage) ? Math.round((maintenant - passage) / 1000) : Infinity
  if (ageS > CONFIG.battement.retardMaxS) return { ...resultat('battement', { ok: false, code: 'gardien_arrete', ms, http: rep.status }), ageS }
  return { ...resultat('battement', { ok: true, code: 'ok', ms, http: rep.status }), version: typeof b.version === 'string' ? b.version.slice(0, 12) : null }
}

function lireJson(texte) {
  try {
    const v = JSON.parse(texte)
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}

// Un tour complet. Un contrôle raté est refait une fois après une pause, pour ne pas sonner sur un simple hoquet.
export async function tourDeControle({ http = fetch, env = process.env, attendre = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const tour = async () => {
    const site = await controleSite(http)
    const [appli, api, base, battement] = await Promise.all([
      controleAppli(site.script, http),
      controleConnexion(http),
      controleBase(http),
      controleBattement(http, env),
    ])
    return [site, appli, api, base, battement]
  }
  let r = await tour()
  if (r.some((c) => !c.ok)) {
    await attendre(CONFIG.pauseAvantNouvelEssaiMs)
    const second = await tour()
    // Rouge seulement si le contrôle a raté DEUX fois de suite.
    // Un contrôle réussi au premier essai garde ce résultat ; un contrôle raté prend celui du second essai.
    r = r.map((c, i) => (c.ok ? c : second[i]))
  }
  return r.map(({ script, ...c }) => c)
}
