// Sentinelle « Santé CRM » : TOUS les textes envoyés sur Telegram.
// Règle : un message n'est fait QUE de ces phrases fixes, d'heures, de durées et de codes HTTP.
// Aucune donnée client ne peut donc y entrer (les contrôles n'en lisent d'ailleurs aucune).

import { CONFIG } from './config.mjs'
import { RAISONS_PAUSE } from './ingenieur.mjs'

export const CONTROLES = Object.freeze({
  site: { titre: 'Le site du CRM', bloque: 'les commerciales ne peuvent plus ouvrir le CRM.' },
  appli: { titre: "Le programme du CRM (fichier téléchargé par le téléphone)", bloque: "le CRM s'ouvre sur une page blanche." },
  api: { titre: 'Le serveur de connexion', bloque: 'plus personne ne peut se connecter au CRM.' },
  base: { titre: 'Le serveur de la base de données (Supabase)', bloque: "aucune fiche, aucun appel, aucune vente ne peut être enregistré." },
  battement: { titre: 'Le gardien interne du CRM', bloque: "plus aucune surveillance ni réparation automatique à l'intérieur du CRM (commandes, alertes)." },
})

const EXPLICATIONS = Object.freeze({
  injoignable: 'ne répond plus du tout (aucune réponse en 15 secondes).',
  http: 'répond par une erreur (code {http}).',
  page_vide: "répond, mais la page est vide (la mise en ligne est peut-être cassée).",
  fichier_absent: "est introuvable ou incomplet (la mise en ligne est peut-être cassée).",
  config_absente: "répond, mais une clé de ses réglages manque : il refuse toutes les connexions.",
  fonctions_absentes: "ne répond pas comme prévu : les fonctions du serveur semblent absentes.",
  en_pause: 'est en pause (projet Supabase suspendu).',
  contrat_invalide: "ne donne pas de nouvelles au bon format (adresse absente ou modifiée).",
  base_ko: "signale que la base de données ne répond plus.",
  gardien_arrete: "n'a plus tourné depuis plus de 15 minutes.",
})

export function explication(c) {
  return (EXPLICATIONS[c.code] || 'ne répond pas comme prévu.').replace('{http}', String(c.http ?? '?'))
}

export function heure(iso) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: CONFIG.fuseau, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
}

export function jourLocal(iso) {
  // AAAA-MM-JJ dans le fuseau du CRM.
  return new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}

export function heureLocaleNombre(iso) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: CONFIG.fuseau, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)))
}

export function duree(debutIso, finIso) {
  const min = Math.max(0, Math.round((Date.parse(finIso) - Date.parse(debutIso)) / 60000))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  return `${h} h ${String(min % 60).padStart(2, '0')}`
}

function lignesPannes(pannes) {
  return pannes.map((c) => `• ${CONTROLES[c.id].titre} ${explication(c)}\n  Ce que ça bloque : ${CONTROLES[c.id].bloque}`).join('\n\n')
}

// Montant en dollars, à la française (« 12,50 $ », « 30 $ »).
const usd = (x) => `${Number(x).toFixed(2).replace('.', ',').replace(/,00$/, '')} $`

// Ligne « Ingénieur en pause » (alerte rouge) : seulement si l'état de l'Ingénieur a été lu et qu'il est en pause.
export function lignePause(ingenieur) {
  return ingenieur?.lisible && ingenieur.pause
    ? `Ingénieur en pause : solde ou plafond (${RAISONS_PAUSE[ingenieur.pause]}). Pas de réparation automatique pour l'instant.`
    : null
}

// Ligne du bilan de 9 h : dépense du mois et plafond (rien si l'Ingénieur n'est pas encore branché).
export function ligneBudget(ingenieur) {
  if (!ingenieur?.installe) return null
  if (!ingenieur.lisible) return 'Ingénieur : dépense du mois inconnue (son état n\'a pas pu être lu).'
  const pause = ingenieur.pause ? ` En pause : solde ou plafond (${RAISONS_PAUSE[ingenieur.pause]}).` : ''
  return `Ingénieur : ${usd(ingenieur.depense)} dépensés ce mois-ci, plafond ${usd(ingenieur.plafond)}.${pause}`
}

export function texteRouge(incident, pannes, maintenant, ingenieur = null) {
  const pause = lignePause(ingenieur)
  return [
    'ROUGE — Santé CRM',
    `Problème vu par la sentinelle extérieure depuis ${heure(incident.depuis)}.`,
    '',
    lignesPannes(pannes),
    '',
    ...(pause ? [pause, ''] : []),
    'Pris en charge : la sentinelle refait le contrôle toutes les 5 minutes. Ce message sera mis à jour dès que ce sera réglé.',
    "Ton geste : aucun pour l'instant. Si ça dure plus de 30 minutes, ouvre le CRM sur ton téléphone pour confirmer.",
    `Mis à jour à ${heure(maintenant)}.`,
  ].join('\n')
}

export function texteRegle(incident, maintenant) {
  const titres = incident.pannes.map((id) => `• ${CONTROLES[id].titre}`).join('\n')
  return [
    'RÉGLÉ — Santé CRM',
    `Panne de ${heure(incident.depuis)} à ${heure(maintenant)} (durée : ${duree(incident.depuis, maintenant)}).`,
    '',
    titres,
    '',
    'Tout répond à nouveau.',
  ].join('\n')
}

export function texteRappel(incident, maintenant) {
  return `Toujours en panne (depuis ${duree(incident.depuis, maintenant)}). Prochain rappel dans 1 heure si rien ne change.`
}

export function texteNouveau(ids) {
  return `Nouveau problème : ${ids.map((id) => CONTROLES[id].titre).join(', ')}. Le message ci-dessus est à jour.`
}

export function texteRegleCourt(incident, maintenant) {
  return `Réglé à ${heure(maintenant)} : tout répond à nouveau (panne de ${duree(incident.depuis, maintenant)}).`
}

export function texteBilan(bilan, maintenant, battementInstalle, incidentEnCours = null, ingenieur = null) {
  const incidents = bilan.incidents || []
  const lents = Object.entries(bilan.lents || {}).filter(([, n]) => n > 0)
  const toutVert = incidents.length === 0 && !incidentEnCours
  const lignes = [
    incidentEnCours ? 'ROUGE — Santé CRM, bilan du matin' : toutVert ? 'VERT — Santé CRM, bilan du matin' : 'Bilan du matin — Santé CRM',
    `Contrôles faits depuis le dernier bilan : ${bilan.tours || 0}.`,
  ]
  if (incidentEnCours) lignes.push(`Panne EN COURS depuis ${heure(incidentEnCours.depuis)} : ${incidentEnCours.pannes.map((id) => CONTROLES[id].titre).join(', ')}.`)
  if (incidents.length === 0) lignes.push(incidentEnCours ? 'Aucune autre panne.' : "Aucune panne vue de l'extérieur.")
  else {
    lignes.push(`Pannes : ${incidents.length}.`)
    for (const i of incidents.slice(-5)) lignes.push(`• ${heure(i.debut)} → ${heure(i.fin)} (${duree(i.debut, i.fin)}) : ${i.pannes.map((id) => CONTROLES[id].titre).join(', ')}`)
  }
  if (lents.length) {
    lignes.push('', 'ORANGE — lenteurs (plus de 4 secondes) :')
    for (const [id, n] of lents) lignes.push(`• ${CONTROLES[id].titre} : ${n} fois`)
  }
  if (!battementInstalle) lignes.push('', "Le gardien interne n'est pas encore branché : la sentinelle surveille seulement les portes du CRM.")
  const budget = ligneBudget(ingenieur)
  if (budget) lignes.push('', budget)
  lignes.push('', `Si ce bilan n'arrive pas un matin, la sentinelle elle-même est arrêtée. (${heure(maintenant)})`)
  return lignes.join('\n')
}
