// Envoi Telegram (bot « Santé CRM »). Partagé par la sentinelle et l'agent Sécurité.
// Le jeton arrive par l'environnement (TELEGRAM_JETON) et n'est JAMAIS affiché, même en cas d'erreur.
// Sans jeton (ou avec --essai), rien ne part : le texte est seulement affiché à l'écran.

export function canalTelegram(env = process.env, { essai = false, http = fetch, sortie = console.log } = {}) {
  const jeton = env.TELEGRAM_JETON
  const canal = env.TELEGRAM_CANAL
  const actif = !essai && Boolean(jeton && canal)

  async function appel(methode, corps) {
    let rep
    try {
      rep = await http(`https://api.telegram.org/bot${jeton}/${methode}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: canal, ...corps }),
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      return { ok: false, description: 'Telegram injoignable' }
    }
    const json = await rep.json().catch(() => null)
    // Seule la description renvoyée par Telegram est gardée (jamais l'adresse, qui contient le jeton).
    return json && typeof json === 'object' ? json : { ok: false, description: `réponse illisible (code ${rep.status})` }
  }

  return {
    actif,
    async envoyer(texte, { repondreA = null, silencieux = false } = {}) {
      if (!actif) {
        sortie(`\n--- [essai : message NON envoyé${repondreA ? ' (réponse)' : ''}] ---\n${texte}\n---`)
        return { ok: true, messageId: null, essai: true }
      }
      const corps = { text: texte, disable_web_page_preview: true, disable_notification: silencieux }
      if (repondreA) corps.reply_parameters = { message_id: repondreA, allow_sending_without_reply: true }
      const r = await appel('sendMessage', corps)
      return r.ok ? { ok: true, messageId: r.result?.message_id ?? null } : { ok: false, erreur: r.description || 'erreur inconnue' }
    },
    async modifier(messageId, texte) {
      if (!actif) {
        sortie(`\n--- [essai : message n°${messageId} NON modifié] ---\n${texte}\n---`)
        return { ok: true, essai: true }
      }
      const r = await appel('editMessageText', { message_id: messageId, text: texte, disable_web_page_preview: true })
      if (r.ok || /message is not modified/i.test(r.description || '')) return { ok: true }
      return { ok: false, erreur: r.description || 'erreur inconnue', introuvable: /not found|can't be edited/i.test(r.description || '') }
    },
  }
}
