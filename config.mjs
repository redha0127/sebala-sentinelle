// Sentinelle « Santé CRM » : réglages.
// Rien de secret ici : seulement des adresses déjà publiques (le site et l'adresse de la base figurent dans le site
// lui-même). Le jeton du bot Telegram et l'identifiant du canal arrivent par l'environnement (secrets GitHub).

export const CONFIG = Object.freeze({
  site: 'https://crm-leads-graviola.vercel.app',
  // Adresse publique du projet Supabase (aucune clé : on vérifie seulement que le serveur de la base répond).
  base: 'https://hibwhmfumgirkcshdaxh.supabase.co',
  fuseau: 'Africa/Algiers',

  // Une requête plus longue que ça = échec.
  delaiMaxMs: 15_000,
  // Au-delà : « lent » (orange, regroupé dans le bilan du matin, jamais d'alerte immédiate).
  lentMs: 4_000,
  // Un contrôle raté est refait une fois après cette pause avant de crier au rouge (évite les fausses alertes).
  pauseAvantNouvelEssaiMs: 20_000,

  // Rappel si la panne dure, au plus un par heure (anti-avalanche).
  rappelToutesLesMin: 60,
  // Bilan quotidien (la preuve que la sentinelle est vivante) à cette heure locale.
  heureBilan: 9,

  // Battement de cœur du gardien interne (contrat : CONTRAT-BATTEMENT.md). Tant que la session du CRM ne l'a pas
  // ajouté, ce contrôle reste « pas encore installé » et ne sonne jamais.
  battement: Object.freeze({
    chemin: '/api/sante-publique',
    // Le gardien passe toutes les 5 min ; au-delà de 15 min sans passage, il est considéré arrêté.
    retardMaxS: 15 * 60,
    contrat: 1,
  }),
})

// Le contrôle du battement s'active par une variable (GitHub : Settings > Variables > BATTEMENT_ACTIF = 1).
export function battementActif(env = process.env) {
  return env.BATTEMENT_ACTIF === '1'
}
