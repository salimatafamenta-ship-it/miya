// Email que Miya n'a pas pu analyser à la relève (lib/mail.ts, releverEmails) : il est rangé « à traiter », sans
// résumé ni brouillon de réponse, avec une tâche pour l'opticien. Fonctions pures, testées dans tests/email-non-lu.test.ts.

export const CATEGORIE_NON_LU = "non lu par Miya";

/** La ligne « emails » d'un message dont l'analyse a échoué. */
export function emailNonLu(m: { ownerId: string; messageId: string; expediteur: string; sujet: string; recuLe: string | null; contenu: string }) {
  return {
    owner_id: m.ownerId, message_id: m.messageId, expediteur: m.expediteur, sujet: m.sujet, recu_le: m.recuLe,
    categorie: CATEGORIE_NON_LU, resume: "Miya n'a pas pu lire cet email. Ouvrez-le pour le traiter vous-même.",
    action: "À lire par vous", urgence: "normale", contenu: m.contenu,
    reponse_objet: `Re: ${m.sujet}`, reponse: "", statut: "a_traiter" as const,
  };
}

/** La tâche qui signale cet email à l'opticien. */
export function tacheEmailNonLu(m: { expediteur: string; sujet: string; emailId: string }) {
  return {
    type: "email" as const, source: "email" as const,
    titre: `Email que Miya n'a pas pu lire : ${m.sujet || "(sans objet)"}`.slice(0, 200),
    detail: `De : ${m.expediteur || "expéditeur inconnu"}\nMiya n'a pas réussi à analyser cet email. Il est dans vos emails, à lire par vous.`,
    lien: { email_id: m.emailId },
  };
}
