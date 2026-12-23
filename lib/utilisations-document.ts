// L'inscription sous chaque document : ce que Miya en a fait (demande de l'opticienne, 23/12 : « à côté de chaque doc
// qu'elle a envoyé à la mutuelle ou utilisé, elle met une inscription, comme ça je peux vérifier réellement ce qu'elle
// a envoyé »). Colonne documents.utilisations (jsonb, liste ajoutée au fil de l'eau, 30 entrées au plus).
// Fonctions pures : tests/utilisations-document.test.ts. L'écriture en base est dans lib/documents-rangement.ts.

/** joint : mis dans un sélecteur de fichiers ; envoye : envoi confirmé ; lu : lu par Miya ; depose_logiciel : dans le logiciel. */
export const QUOI_UTILISATION = ["joint", "envoye", "lu", "depose_logiciel"] as const;
export type QuoiUtilisation = (typeof QUOI_UTILISATION)[number];
export type Utilisation = { le: string; quoi: QuoiUtilisation; site: string | null; mission_id: string | null; mission_titre: string | null };

/** Entrées gardées au plus : les plus récentes. */
export const MAX_UTILISATIONS = 30;

const texte = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** La liste enregistrée, relue prudemment (une entrée illisible est ignorée ; colonne absente : liste vide). */
export function lireUtilisations(v: unknown): Utilisation[] {
  if (!Array.isArray(v)) return [];
  const r: Utilisation[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const quoi = o.quoi as QuoiUtilisation;
    const le = texte(o.le, 40);
    if (!QUOI_UTILISATION.includes(quoi) || !le || Number.isNaN(new Date(le).getTime())) continue;
    r.push({ le, quoi, site: texte(o.site) || null, mission_id: texte(o.mission_id, 60) || null, mission_titre: texte(o.mission_titre, 160) || null });
  }
  return r;
}

/** Une adresse e-mail n'est jamais gardée dans l'inscription. */
const sansAdresse = (t: string) => t.replace(/\S+@\S+/g, "").replace(/\s*[-–—|·]\s*$/g, "").replace(/^\s*[-–—|·]\s*/g, "").replace(/\s+/g, " ").trim();

/** La messagerie du magasin (Gmail, Outlook…), d'après le nom de son site ou le titre de son onglet. */
export function estMessagerie(site: unknown): boolean {
  const s = String(site ?? "").toLowerCase();
  return s === "e-mail" || /@|\bgmail\b|\boutlook\b|\bhotmail\b|\byahoo\b|\bmessagerie\b|\bwebmail\b|\bthunderbird\b/.test(s);
}

/** Le nom de site écrit dans l'inscription : « e-mail » pour une messagerie (jamais l'adresse), sinon le nom du site. */
export function siteDUtilisation(site: { nom?: string | null; type?: string | null } | null | undefined): string | null {
  if (!site) return null;
  if (site.type === "email" || estMessagerie(site.nom)) return "e-mail";
  return sansAdresse(texte(site.nom)) || null;
}

/** Une entrée, datée de maintenant. */
export function utilisation(quoi: QuoiUtilisation, o: { site?: string | null; missionId?: string | null; missionTitre?: string | null; le?: string } = {}): Utilisation {
  return { le: o.le ?? new Date().toISOString(), quoi, site: texte(o.site) || null, mission_id: o.missionId ?? null, mission_titre: texte(o.missionTitre, 160) || null };
}

/**
 * La liste avec une entrée de plus (les 30 plus récentes). Une même chose sur le même site pour la même mission n'est
 * inscrite qu'une fois. Rend null si rien ne change.
 */
export function avecUtilisation(actuelles: unknown, u: Utilisation): Utilisation[] | null {
  const liste = lireUtilisations(actuelles);
  if (u.mission_id && liste.some((x) => x.quoi === u.quoi && x.mission_id === u.mission_id && (x.site ?? "") === (u.site ?? ""))) return null;
  return [...liste, u].slice(-MAX_UTILISATIONS);
}

/** Texte comparable d'un nom de fichier affiché par un site : minuscules, tirets bas et espaces multiples lus comme une espace. */
const pourComparer = (t: string) => t.toLowerCase().replace(/[_\s]+/g, " ").trim();

/**
 * Le nom de ce fichier joint est-il affiché à l'écran (liste des pièces d'un formulaire, pièces d'un e-mail) ? Le nom
 * avec ou sans son extension ; un nom trop court pour être sûr (moins de 8 caractères) ne compte pas.
 */
export function nomVisible(cheminOuNom: string, texteEcran: string): boolean {
  const nom = pourComparer(String(cheminOuNom ?? "").split(/[\\/]/).pop() ?? "");
  const sansExt = nom.replace(/\.[a-z0-9]{1,5}$/, "");
  if (sansExt.length < 8) return false;
  const ecran = pourComparer(String(texteEcran ?? ""));
  return ecran.includes(nom) || ecran.includes(sansExt);
}

/** Une pièce jointe sur un site pendant la mission : son document, son fichier, et si l'IA l'a choisie (choisir_pieces). */
export type PieceJointe = { id: string; fichier: string; choisie: boolean };

/**
 * Au moment d'un geste d'envoi sur un site : les pièces jointes qui partent vraiment. Une pièce choisie par l'IA
 * (choisir_pieces) part ; une pièce jointe par défaut (un champ à plusieurs fichiers reçoit toutes les pièces de la
 * mission, l'IA retire celles en trop) ne part que si son nom est encore affiché à l'écran. Sinon elle reste « Joint
 * … — envoi non confirmé » : jamais un envoi affirmé sans indice.
 */
export function piecesEnvoyees(joints: readonly PieceJointe[], texteEcran: string): string[] {
  return [...new Set(joints.filter((j) => j.choisie || nomVisible(j.fichier, texteEcran)).map((j) => j.id))];
}

/**
 * Fin d'une mission dont l'envoi est confirmé : les pièces jointes pendant cette mission sur un des sites d'envoi
 * deviennent « envoyées ». Rend, pour chaque document, les sites à inscrire (sans ceux déjà inscrits). « retenues » :
 * par site, les documents qui partaient au moment du geste d'envoi (piecesEnvoyees) ; une pièce jointe puis retirée,
 * ou jointe dans un brouillon abandonné, n'y est pas et n'est pas inscrite « envoyée ».
 */
export function envoisAInscrire(docs: readonly { id: string; utilisations?: unknown }[], missionId: string, sites: readonly string[],
  retenues?: ReadonlyMap<string, ReadonlySet<string>>): { id: string; site: string }[] {
  const cles = new Set(sites.map((s) => siteDUtilisation({ nom: s })).filter((s): s is string => !!s));
  const r: { id: string; site: string }[] = [];
  for (const d of docs) {
    const liste = lireUtilisations(d.utilisations).filter((u) => u.mission_id === missionId);
    const joints = new Set(liste.filter((u) => u.quoi === "joint" && u.site && cles.has(u.site)).map((u) => u.site as string));
    for (const site of joints) {
      if (retenues && !retenues.get(site)?.has(d.id)) continue;
      if (!liste.some((u) => u.quoi === "envoye" && u.site === site)) r.push({ id: d.id, site });
    }
  }
  return r;
}

const jjmm = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });
const heure = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", "h");
/** Le titre court de la mission (« Facturation — MARTIN Sophie » : « Facturation »). */
const titreCourt = (t: string | null) => { const c = String(t ?? "").split(/\s[—–-]\s/)[0].trim(); return c.length > 40 ? `${c.slice(0, 39)}…` : c; };

/** La phrase d'une entrée, telle qu'elle s'affiche sous le document. */
export function phraseUtilisation(u: Utilisation, o: { envoiConfirme?: boolean } = {}): string {
  const d = new Date(u.le);
  const quand = `le ${jjmm(d)} à ${heure(d)}`;
  const mail = estMessagerie(u.site);
  const site = u.site ?? "";
  switch (u.quoi) {
    case "envoye": {
      const t = titreCourt(u.mission_titre);
      return `${mail ? "Envoyé par e-mail" : site ? `Envoyé à ${site}` : "Envoyé"} ${quand}${t ? ` · ${t}` : ""}`;
    }
    case "joint":
      return `${mail ? "Joint à un e-mail" : site ? `Joint sur ${site}` : "Joint"} ${quand}${o.envoiConfirme ? "" : " — envoi non confirmé"}`;
    case "lu":
      return `Lu par Miya ${quand}`;
    case "depose_logiciel":
      return `${site ? `Déposé dans ${site}` : "Déposé dans le logiciel"} le ${jjmm(d)}`;
  }
}

/**
 * Les lignes affichées sous un document : la plus récente d'abord, 3 au plus, et le nombre d'autres (« et N autres »).
 * Une pièce jointe dont l'envoi a été confirmé (ou le dépôt dans le logiciel) sur le même site pour la même mission
 * n'est montrée qu'une fois (« Envoyé à … », « Déposé dans … »).
 */
export function lignesUtilisations(v: unknown, max = 3): { lignes: string[]; autres: number } {
  const liste = lireUtilisations(v);
  const envoyes = new Set(liste.filter((u) => (u.quoi === "envoye" || u.quoi === "depose_logiciel") && u.mission_id)
    .map((u) => `${u.mission_id ?? ""}|${u.site ?? ""}`));
  const vues = liste
    .filter((u) => !(u.quoi === "joint" && envoyes.has(`${u.mission_id ?? ""}|${u.site ?? ""}`)))
    .sort((a, b) => b.le.localeCompare(a.le));
  return { lignes: vues.slice(0, max).map((u) => phraseUtilisation(u)), autres: Math.max(0, vues.length - max) };
}
