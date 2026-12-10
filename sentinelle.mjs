#!/usr/bin/env node
// Sentinelle « Santé CRM » : un tour de contrôle, puis les messages Telegram nécessaires.
// Lancée toutes les 5 minutes par GitHub Actions (.github/workflows/sentinelle.yml), hors du CRM et hors du Mac.
//
//   node sentinelle.mjs            tour réel (envoie sur Telegram si TELEGRAM_JETON et TELEGRAM_CANAL sont posés)
//   node sentinelle.mjs --essai    tour réel des contrôles, messages seulement affichés (rien n'est envoyé)
//
// Mémoire d'un tour à l'autre : le fichier ETAT_FICHIER (par défaut etat/etat.json), gardé par le cache GitHub.
// Code de sortie : 0 = tour fait (même si le CRM est en panne) ; 1 = la sentinelle n'a pas pu prévenir (Telegram KO).
// Un code 1 fait échouer le tour GitHub, et GitHub envoie alors un e-mail : c'est le filet de la sentinelle elle-même.

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { tourDeControle } from './controles.mjs'
import { decider, etatVide } from './etat.mjs'
import { canalTelegram } from './telegram.mjs'
import { CONTROLES } from './messages.mjs'
import { battementActif } from './config.mjs'

const essai = process.argv.includes('--essai')
const fichier = process.env.ETAT_FICHIER || 'etat/etat.json'

async function lireEtat() {
  try {
    return JSON.parse(await readFile(fichier, 'utf8'))
  } catch {
    return etatVide()
  }
}

async function main() {
  const maintenant = new Date().toISOString()
  const resultats = await tourDeControle()

  // Journal du tour : seulement des noms de contrôles, des codes et des durées.
  for (const c of resultats) {
    const etatTexte = c.neutre ? 'pas encore installé' : c.ok ? (c.lent ? 'LENT' : 'ok') : `PANNE (${c.code}${c.http ? ' ' + c.http : ''})`
    console.log(`${CONTROLES[c.id].titre.padEnd(48)} ${etatTexte.padEnd(28)} ${c.ms} ms`)
  }

  const telegram = canalTelegram(process.env, { essai })
  if (!telegram.actif) console.log(essai ? '\nMode essai : aucun message ne part.' : '\nTelegram non configuré : aucun message ne part.')

  const etatAvant = await lireEtat()
  const { etat, actions } = decider(etatAvant, resultats, maintenant, { battementInstalle: battementActif() })
  let echecs = 0

  for (const a of actions) {
    let r
    if (a.type === 'envoyer') {
      r = await telegram.envoyer(a.texte)
      if (r.ok && a.retenir && etat.incident) etat.incident.messageId = r.messageId
    } else if (a.type === 'modifier') {
      r = await telegram.modifier(etat.incident?.messageId ?? etatAvant.incident?.messageId, a.texte)
      if (!r.ok && r.introuvable) {
        // Message supprimé dans le canal : on en renvoie un nouveau.
        r = await telegram.envoyer(a.texte)
        if (r.ok && etat.incident) etat.incident.messageId = r.messageId
      }
    } else if (a.type === 'repondre') {
      r = await telegram.envoyer(a.texte, { repondreA: etat.incident?.messageId ?? etatAvant.incident?.messageId })
    }
    if (!r?.ok) {
      echecs += 1
      console.error(`Telegram : échec (${a.type}) : ${r?.erreur}`)
    }
  }

  // Sans Telegram (secrets pas encore posés), rien n'est parti : on ne retient rien,
  // sinon le bilan du jour et les pannes seraient notés « envoyés » alors que personne ne les a reçus.
  if (!essai && telegram.actif) {
    await mkdir(dirname(fichier), { recursive: true })
    await writeFile(fichier, JSON.stringify(etat, null, 2))
  }
  console.log(`\nTour terminé : ${resultats.filter((c) => !c.ok && !c.neutre).length} panne(s), ${actions.length} message(s) prévu(s), ${echecs} échec(s) d'envoi.`)
  process.exitCode = echecs ? 1 : 0
}

main().catch((e) => {
  console.error(`Sentinelle : erreur inattendue (${e?.name || 'Erreur'}).`)
  process.exitCode = 1
})
