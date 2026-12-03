/**
 * E-mails types de base (mutuelles / plateformes), validés par la créatrice de Miya le 03/12/2026.
 * Chaque opticien peut les modifier dans « Ce que Miya sait › Vos prises en charge » ;
 * sa version remplace celle-ci. Les {champs} sont remplis par Miya avec le dossier.
 */
export type MailType = { id: string; titre: string; quand: string; texte: string };

const SIGNATURE = "Cordialement,\n{Magasin} — {adresse} — {téléphone} — FINESS {n° FINESS}";

export const MAILS_TYPES: MailType[] = [
  {
    id: "mail.hd_control", titre: "HD CONTROL", quand: "Pièces demandées, ou « Votre prise en charge est refusée » (Almerys)",
    texte: `Objet : Demande de prise en charge — {NOM Prénom} — {lunettes/lentilles} — PEC n° {numéro}

Bonjour,

Suite à votre demande concernant la prise en charge n° {numéro} de {NOM Prénom} (n° adhérent {numéro adhérent}), vous trouverez ci-joint :
- le devis normalisé signé du {date de la demande}
- l'ordonnance du {date ordonnance}
- {la demande de prise en charge, si besoin}

Merci de bien vouloir procéder à la validation de ce dossier.

${SIGNATURE}`,
  },
  {
    id: "mail.prix_hors_marche", titre: "PRIX HORS MARCHÉ", quand: "Refus « prix hors marché » ou « prestation inadaptée » : valorisation manuelle",
    texte: `Objet : {NOM Prénom} — {lunettes/lentilles} — demande de valorisation manuelle

Bonjour,

La demande de prise en charge de {NOM Prénom} (n° adhérent {numéro adhérent}) a été refusée pour le motif « {motif} ».
L'équipement correspond à la prescription jointe. Nous vous remercions de bien vouloir étudier le dossier manuellement.

Pièces jointes : ordonnance, refus de prise en charge, demande de prise en charge signée.

${SIGNATURE}`,
  },
  {
    id: "mail.derogation", titre: "Dérogation", quand: "Renouvellement avant 2 ans (changement de correction)",
    texte: `Objet : Demande de dérogation — {NOM Prénom} — évolution de la correction

Bonjour,

Nous sollicitons une dérogation pour {NOM Prénom} (n° adhérent {numéro adhérent}) : la correction a évolué depuis le dernier équipement du {date dernier équipement}.
Vous trouverez ci-joint l'ancienne ordonnance du {date}, la nouvelle ordonnance du {date} et le devis signé.

${SIGNATURE}`,
  },
  {
    id: "mail.annulation", titre: "Annulation de prise en charge", quand: "Annulation impossible sur la plateforme",
    texte: `Objet : Annulation de la prise en charge n° {numéro} — {NOM Prénom}

Bonjour,

Merci d'annuler la prise en charge n° {numéro} du {date} concernant {NOM Prénom} (n° adhérent {numéro adhérent}), motif : {saisie erronée / client renonce / doublon}.

${SIGNATURE}`,
  },
  {
    id: "mail.code_lpp", titre: "Code LPP / saisie incorrecte", quand: "Refus pour code LPP manquant ou saisie incorrecte",
    texte: `Objet : {NOM Prénom} — PEC n° {numéro} — devis corrigé (codes LPP)

Bonjour,

Suite à votre retour, vous trouverez ci-joint le devis normalisé corrigé avec les codes LPP, ainsi que {l'ordonnance / les deux ordonnances}.

${SIGNATURE}`,
  },
  {
    id: "mail.relance_paiement", titre: "Relance de paiement", quand: "Facture non payée 15 jours après l'envoi",
    texte: `Objet : Relance — facture n° {n° facture} du {date facture} — {NOM Prénom}

Bonjour,

Sauf erreur de notre part, la facture n° {n° facture} du {date facture} concernant {NOM Prénom} (n° adhérent {numéro adhérent}, PEC n° {numéro}) d'un montant de {montant} € n'a pas encore été réglée.
Vous la trouverez de nouveau ci-jointe, avec l'accord de prise en charge.

Merci de bien vouloir procéder à son règlement.

${SIGNATURE}`,
  },
];

/** Les e-mails types du magasin (sa version si modifiée, sinon celle de Miya), en texte pour l'IA. */
export function mailsTypesEnTexte(connaissances: Record<string, { valeur?: unknown }> | undefined): string {
  return "E-mails types à utiliser (remplis les {champs} avec le dossier, envoie depuis la boîte du magasin avec les pièces jointes) :\n" +
    MAILS_TYPES.map((m) => {
      const perso = connaissances?.[m.id]?.valeur;
      const texte = typeof perso === "string" && perso.trim() ? perso.trim() : m.texte;
      return `### ${m.titre} — ${m.quand}\n${texte}`;
    }).join("\n\n");
}
