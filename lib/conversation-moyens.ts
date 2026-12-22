// Ce que la mission peut réellement faire, donné à l'assistant de la conversation du dossier (lib/agents/commentaire.ts).
// 21/12 : à « si tu peux pas télécharger, mets-le dans le Drive Google » puis « envoie à Almerys », l'assistant a
// répondu « C'est noté. Je transmets vos consignes au robot… », alors que la mission n'avait ni Drive ni messagerie.
// Ici : la liste des sites et des pièces de chaque mission (des noms seulement, jamais d'identifiant ni de mot de
// passe), la consigne de ne rien promettre d'autre, et le garde-fou sur « je transmets ».
// Testé dans tests/conversation-moyens.test.ts.

export type MissionMoyens = {
  id: string; titre: string; statut: string;
  acces_id?: string | null; autres_acces_ids?: readonly string[] | null; document_ids?: readonly string[] | null;
  /** Mission arrêtée : les accès que sa tâche lui donnera en repartant (site complémentaire ajouté depuis). */
  a_la_relance?: readonly string[] | null;
};
export type AccesNomme = { id: string; nom: string; type?: string | null };
export type PieceNommee = { id: string; nom: string };

const GENRE: Record<string, string> = {
  logiciel: "logiciel", portail_mutuelle: "plateforme", email: "messagerie", verrier: "verrier", monture: "fournisseur",
  administratif: "démarches",
};
const nomAcces = (a: AccesNomme) => (a.type && GENRE[a.type] ? `${a.nom} (${GENRE[a.type]})` : a.nom);

/** Consigne ajoutée aux règles de l'assistant de la conversation. */
export const CONSIGNE_MOYENS = `Ce que le robot peut réellement faire : une mission part avec les sites listés pour elle dans
« Ce que chaque mission peut ouvrir et joindre au départ », et EN COURS DE ROUTE le robot ouvre lui-même tout autre site
enregistré dans « Sites & accès » du magasin (sauf un accès marqué « Je ne l'utilise pas », et la messagerie dans une
facturation où l'envoi de la facture n'est pas permis), avec ce que Miya sait de ce site. Il ne demande aucune
autorisation pour cela. Il joint les pièces listées, plus les documents qu'il récupère lui-même en cours de route (voir
le paragraphe qui suit cette liste : une facture du logiciel, par exemple).
- Si le commentaire demande un site enregistré dans « Sites & accès » : ne dis jamais que la mission n'y a pas accès.
  Transmets la demande en nommant le site ("consigne_mission" à une mission en cours, "relancer_mission" avec la
  consigne pour une mission arrêtée, ou "tache_miya" pour lancer la tâche qui le fait) : le robot l'ouvrira lui-même.
- Seulement si le site ou l'outil n'est pas du tout dans « Sites & accès » (par exemple un Google Drive) : dis-le
  clairement dans « reponse ». N'écris pas « C'est noté », ne promets pas que le robot le fera, et ne mets pas cette
  partie dans la consigne envoyée au robot. Propose d'ajouter l'accès dans « Sites & accès », ou de le faire vous-même.
- Un site noté « à la relance, en plus » vient de la tâche de la mission (site complémentaire ajouté depuis, action
  reliée) : il est donné au robot dès que la mission repart. Si le commentaire demande ce site pour cette mission, relance-la
  ("relancer_mission") au lieu de dire qu'elle n'y a pas accès, et dis que la relance l'emporte.
- Une tâche publiée ouvre aussi ses « sites complémentaires » listés avec elle : ne dis pas qu'elle « n'ouvre que » son site
  principal.
- N'écris « je transmets » que si tu choisis "consigne_mission" ou "relancer_mission" avec une consigne, pour une
  mission qui peut encore la recevoir.`;

/**
 * Ce que le robot fait des pièces pendant une mission (worker/robot.ts, lib/facture-pdf.ts, lib/pieces-reprise.ts) :
 * dit à la conversation pour qu'elle ne refuse pas de relancer une facturation « faute de facture dans les pièces ».
 */
export const PIECES_EN_COURS_DE_MISSION = "Pendant une mission, un document ouvert ou téléchargé sur un site est rangé " +
  "dans les documents du dossier et peut être joint dans la même mission. Dans une mission de facturation, si la facture " +
  "n'est pas déjà dans les documents du dossier, le robot va la chercher dans le logiciel (aperçu ou impression), elle " +
  "est rangée dans le dossier, puis il la joint à l'e-mail ; il n'envoie jamais l'e-mail sans elle. À chaque relance, " +
  "les documents actuels du dossier rejoignent les pièces de la mission. Une facture absente des pièces n'empêche donc " +
  "pas de relancer : si le fil dit le contraire, c'est dépassé.";

/**
 * Le bloc du contexte : pour chaque mission, les sites qu'elle peut ouvrir et les pièces qu'elle peut joindre, puis les
 * sites enregistrés par le magasin. Un accès introuvable (supprimé, ou d'un autre magasin) n'est pas nommé.
 */
export function blocMoyensMissions(missions: readonly MissionMoyens[], acces: readonly AccesNomme[], pieces: readonly PieceNommee[]): string {
  const parId = new Map(acces.map((a) => [a.id, a]));
  const pieceParId = new Map(pieces.map((p) => [p.id, p.nom]));
  const lignes = missions.filter((m) => m.statut !== "annulee").map((m) => {
    const ids = [...new Set([m.acces_id, ...(m.autres_acces_ids ?? [])].filter((x): x is string => !!x))];
    const sites = ids.map((id) => parId.get(id)).filter((a): a is AccesNomme => !!a).map(nomAcces);
    const jointes = (m.document_ids ?? []).map((id) => pieceParId.get(id)).filter((n): n is string => !!n);
    const relance = (m.a_la_relance ?? []).filter((id) => !ids.includes(id)).map((id) => parId.get(id)).filter((a): a is AccesNomme => !!a).map(nomAcces);
    return `- id ${m.id} · ${m.titre} (statut ${m.statut}) : sites ${sites.join(", ") || "aucun"}${relance.length ? ` ; à la relance, en plus : ${relance.join(", ")}` : ""} ; pièces ${jointes.join(", ") || "aucune"}`;
  });
  const enregistres = acces.map(nomAcces);
  return [
    `Ce que chaque mission peut ouvrir et joindre au départ :\n${lignes.join("\n") || "aucune mission"}`,
    PIECES_EN_COURS_DE_MISSION,
    `Sites enregistrés dans « Sites & accès » du magasin : ${enregistres.join(", ") || "aucun"}`,
  ].join("\n");
}

/** Outils courants qu'une opticienne peut demander, et ce qui, dans les accès, les rend possibles. */
const OUTILS: { nom: string; demande: RegExp; present: (a: AccesNomme) => boolean }[] = [
  { nom: "Google Drive", demande: /\bdrive\b/i, present: (a) => /drive/i.test(a.nom) },
  { nom: "Dropbox", demande: /\bdropbox\b/i, present: (a) => /dropbox/i.test(a.nom) },
  { nom: "la messagerie du magasin", demande: /\b(gmail|e-?mail|mail|messagerie|courriel|outlook)\b/i, present: (a) => a.type === "email" || /gmail|mail|outlook/i.test(a.nom) },
];

/**
 * Les outils nommés par le commentaire que le magasin n'a pas du tout dans « Sites & accès » (rien si aucune mission
 * n'est concernée) : rappelés à l'assistant pour qu'il le dise au lieu de le promettre.
 */
export function outilsAbsents(commentaire: string, missions: readonly MissionMoyens[], acces: readonly AccesNomme[]): string[] {
  const actives = missions.filter((m) => m.statut !== "annulee");
  if (!actives.length) return [];
  // Le robot ouvre lui-même en cours de route tout site du magasin : un outil manque seulement s'il n'est pas du tout
  // dans « Sites & accès »
  return OUTILS.filter((o) => o.demande.test(commentaire) && !acces.some(o.present)).map((o) => o.nom);
}

/** La ligne d'alerte ajoutée au texte envoyé à l'IA, ou "". */
export function alerteOutilsAbsents(outils: readonly string[]): string {
  return outils.length
    ? `ATTENTION : le commentaire demande ${outils.join(" et ")}, qui n'est pas dans « Sites & accès » du magasin. Dis-le clairement, ne le promets pas.`
    : "";
}

const PROMESSE = /\bje (vous |lui )?(les |la |le |l'|l’)?(transmets|transmettrai|fais suivre)\b|\btransmise?s? au robot\b/i;

/**
 * La réponse écrite dans la conversation : si elle dit transmettre au robot alors qu'aucune consigne n'est partie
 * (`commandes_mission`), elle est remplacée par ce qui s'est réellement passé.
 */
export function reponseSansPromesse(reponse: string, transmise: boolean): string {
  if (transmise || !PROMESSE.test(reponse)) return reponse;
  return "Je n'ai rien transmis au robot : aucune mission de ce dossier ne peut recevoir cette consigne maintenant. " +
    "Dites-moi ce que vous voulez lancer, ou faites-le vous-même ; s'il manque un site, ajoutez-le dans « Sites & accès ».";
}

/** Le texte complet envoyé à l'IA : contexte, commentaire, et l'alerte sur les outils absents. */
export function texteCommentaire(contexte: string, commentaire: string, o: { confirme?: boolean; alerte?: string } = {}): string {
  return `${contexte}\n\nNOUVEAU COMMENTAIRE DE L'OPTICIEN :\n${commentaire}` + (o.confirme
    ? "\n\nL'opticien confirme la demande juste avant ton message « Confirmation nécessaire » : exécute cette demande-là, et elle seule." : "")
    + (o.alerte ? `\n\n${o.alerte}` : "");
}
