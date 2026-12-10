// Sentinelle « Santé CRM » : décide QUOI envoyer, à partir des résultats et de la mémoire du tour précédent.
// Fonction pure (aucun réseau) : testée hors ligne (tests/etat.test.mjs).
//
// Règles :
//  - une panne = UN seul message, modifié à chaque changement (anti-avalanche) ;
//  - nouveau problème pendant une panne : message modifié + une courte réponse (pour que le téléphone sonne) ;
//  - panne qui dure : un rappel par heure au plus ;
//  - réglé : le message est modifié en « RÉGLÉ » + une courte réponse « Réglé » (une modification seule ne fait pas sonner) ;
//  - lenteurs : jamais d'alerte immédiate, comptées pour le bilan du matin ;
//  - bilan du matin : une fois par jour, à partir de l'heure prévue (avec la dépense du mois de l'Ingénieur) ;
//  - Ingénieur en pause (solde ou plafond) : la panne est signalée comme d'habitude, avec la mention de la pause.

import { CONFIG } from './config.mjs'
import { texteRouge, texteRegle, texteRappel, texteNouveau, texteRegleCourt, texteBilan, jourLocal, heureLocaleNombre } from './messages.mjs'

export function etatVide() {
  return { version: 1, incident: null, bilan: { dernier: null, tours: 0, lents: {}, incidents: [] } }
}

export function normaliser(etat) {
  if (!etat || etat.version !== 1) return etatVide()
  return { ...etatVide(), ...etat, bilan: { ...etatVide().bilan, ...(etat.bilan || {}) } }
}

// Rend { etat, actions } ; chaque action : { type: 'envoyer' | 'modifier' | 'repondre', texte, retenir? }.
// 'modifier' et 'repondre' visent le message de l'incident en cours (son numéro est dans etat.incident.messageId).
export function decider(etatAvant, resultats, maintenant, { battementInstalle = false, ingenieur = null } = {}) {
  const etat = structuredClone(normaliser(etatAvant))
  const actions = []
  const pannes = resultats.filter((c) => !c.ok && !c.neutre)
  const signature = (liste) => liste.map((c) => `${c.id}:${c.code}:${c.http ?? ''}`).sort().join('|')

  // Statistiques du bilan.
  etat.bilan.tours += 1
  for (const c of resultats) if (c.lent) etat.bilan.lents[c.id] = (etat.bilan.lents[c.id] || 0) + 1

  const inc = etat.incident
  if (pannes.length && !inc) {
    etat.incident = { depuis: maintenant, messageId: null, pannes: pannes.map((c) => c.id), signature: signature(pannes), dernierRappel: maintenant }
    actions.push({ type: 'envoyer', texte: texteRouge(etat.incident, pannes, maintenant, ingenieur), retenir: true })
  } else if (pannes.length && inc) {
    const nouveaux = pannes.map((c) => c.id).filter((id) => !inc.pannes.includes(id))
    const change = signature(pannes) !== inc.signature
    inc.pannes = [...new Set([...inc.pannes, ...pannes.map((c) => c.id)])]
    inc.signature = signature(pannes)
    if (!inc.messageId) {
      // Le premier envoi avait échoué : on renvoie le message complet.
      actions.push({ type: 'envoyer', texte: texteRouge(inc, pannes, maintenant, ingenieur), retenir: true })
      inc.dernierRappel = maintenant
    } else if (change) {
      actions.push({ type: 'modifier', texte: texteRouge(inc, pannes, maintenant, ingenieur) })
      if (nouveaux.length) actions.push({ type: 'repondre', texte: texteNouveau(nouveaux) })
    } else if (Date.parse(maintenant) - Date.parse(inc.dernierRappel) >= CONFIG.rappelToutesLesMin * 60_000) {
      actions.push({ type: 'modifier', texte: texteRouge(inc, pannes, maintenant, ingenieur) })
      actions.push({ type: 'repondre', texte: texteRappel(inc, maintenant) })
      inc.dernierRappel = maintenant
    }
  } else if (!pannes.length && inc) {
    if (inc.messageId) {
      actions.push({ type: 'modifier', texte: texteRegle(inc, maintenant) })
      actions.push({ type: 'repondre', texte: texteRegleCourt(inc, maintenant) })
    } else {
      actions.push({ type: 'envoyer', texte: texteRegle(inc, maintenant) })
    }
    etat.bilan.incidents.push({ debut: inc.depuis, fin: maintenant, pannes: inc.pannes })
    etat.incident = null
  }

  // Bilan du matin : une fois par jour local, à partir de l'heure prévue.
  const jour = jourLocal(maintenant)
  if (heureLocaleNombre(maintenant) >= CONFIG.heureBilan && etat.bilan.dernier !== jour) {
    actions.push({ type: 'envoyer', texte: texteBilan(etat.bilan, maintenant, battementInstalle, etat.incident, ingenieur), bilan: true })
    etat.bilan = { dernier: jour, tours: 0, lents: {}, incidents: [] }
  }

  return { etat, actions }
}
