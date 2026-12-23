// Miya remplit les champs de la fiche du dossier : outil « noter_dossier » du robot et valeurs rendues par
// « terminer_mission ». Le robot écrit dans la base avec sa propre connexion (comme pour une demande de prise en charge,
// worker/robot.ts) ; tout passe par ici, avec les mêmes contrôles :
// - la mission est encore en cours (ou vient de se terminer, pour son compte rendu) et le dossier est du même magasin ;
// - seules les clés de la liste des champs actifs (table `champs_dossier`, lib/champs-dossier.ts) qui concernent ce type
//   de dossier sont acceptées, avec une valeur du bon type (montant, date, choix de la liste, Oui / Non) ;
// - rien de secret (identifiant, mot de passe, code) n'entre dans le dossier ;
// - ce que Miya lit passe devant une valeur saisie par l'opticien, et elle le dit dans la conversation ; elle ne lui
//   réimpose pas une lecture qu'il a déjà corrigée, sauf un état (statut, Oui / Non…) remis grâce à un fait nouveau
//   (ecritureMiya, lib/champs-dossier.ts) ;
// - chaque écriture est gardée dans `champs.historique_champs`, et une note courte part dans la conversation ;
// - puis l'étape du dossier suit les faits (lib/etape-suivie.ts).
// Les fonctions pures sont testées dans tests/robot-champs.test.ts, les écritures avec un faux client.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CLE_HISTORIQUE, champPourDossier, cleReservee, depasserSaisie, ecritureMiya, estChampEtat, leverRefus, lireSaisie, memeValeur, saisieEnPlace,
  valeurAffichee, TYPES_CHAMP_DOSSIER, type ChampDossier, type ContexteLecture, type DocumentLu, type EcritureMiya,
} from "./champs-dossier";
import { lireChampsDossier } from "./champs-dossier-lecture";
import { CLE_ETAPE_SUIVIE, etapeSelonFaits, type DemandeFait, type EtapeSuivie, type FactureFait } from "./etape-suivie";

export { CLE_HISTORIQUE };
export const HISTORIQUE_MAX = 100;
const NOTES_MAX = 40;

export type NoteChamp = { cle: string; valeur: unknown };
export type EntreeHistorique = {
  cle: string; avant: string; apres: string; par: "miya"; source: string; le: string; mission?: string;
  /** Ancienne règle : valeur lue par Miya mais gardée telle que l'opticien l'avait saisie (plus écrite aujourd'hui). */
  gardee?: boolean;
  /** La valeur remplacée était celle que l'opticien avait saisie. */
  opticien?: boolean;
  /**
   * Champ d'état : la valeur que l'opticien avait corrigée (`refusee`, le `corrigee_le`) est remise grâce à un fait
   * nouveau (`raison`). Sa correction reste ainsi lisible dans l'historique.
   */
  remise?: { refusee: string; raison: string; corrigee_le: string };
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Ce que Miya ne note jamais dans un dossier : identifiant de connexion, mot de passe, code reçu, jeton. */
const SECRET = /mot\s*de\s*passe|password|passwd|\bmdp\b|identifiant\s+de\s+connexion|\blogin\b|\btoken\b|\bjeton\b|\bsecret\b|code\s+(sms|re[cç]u|d'acc[eè]s|de\s+connexion|de\s+v[eé]rification|confidentiel)|\botp\b|\bpin\b|\bcvv\b|\biban\b/i;
export function ressembleSecret(cle: string, valeur: string): boolean {
  if (SECRET.test(cle.replace(/_/g, " ")) || SECRET.test(valeur)) return true;
  // Une longue suite de caractères sans espace, mêlant lettres et chiffres, ressemble à un jeton ou à une clé
  return /^[A-Za-z0-9_\-+/=.]{32,}$/.test(valeur) && /\d/.test(valeur) && /[A-Za-z]/.test(valeur);
}

/** Ce que l'IA a passé à « noter_dossier », relu prudemment : des paires clé → valeur, et d'où elles viennent. */
export function lireNotesOutil(input: unknown): { notes: NoteChamp[]; source: string } {
  const i = objet(input);
  const liste = Array.isArray(i.valeurs) ? i.valeurs : [];
  const notes = liste.slice(0, NOTES_MAX).map((x) => objet(x)).filter((x) => typeof x.cle === "string")
    .map((x) => ({ cle: String(x.cle).trim().toLowerCase(), valeur: x.valeur }));
  const source = texte(i.source).replace(/\s+/g, " ").slice(0, 120) || "pendant la mission";
  return { notes, source };
}

/** Les champs qui prouvent qu'une demande, une commande ou une facture est partie (lib/etape-suivie.ts s'en sert). */
const CHAMPS_D_ENVOI = ["numero_pec", "numero_commande", "numero_facture", "statut_commande"];
/**
 * Pendant une mission où rien ne peut partir (« préparer sans envoyer », opération refusée par les réglages du
 * magasin), ces champs ne se notent pas : ils feraient croire à un envoi et avancer l'étape. Le reste se note.
 */
export function notesSiRienParti(notes: readonly NoteChamp[], rienNePart: boolean): { notes: NoteChamp[]; ecartees: string[] } {
  if (!rienNePart) return { notes: [...notes], ecartees: [] };
  const gardees = notes.filter((n) => !CHAMPS_D_ENVOI.includes(n.cle));
  const cles = notes.filter((n) => CHAMPS_D_ENVOI.includes(n.cle)).map((n) => n.cle);
  return { notes: gardees, ecartees: cles.length ? [`Non noté (${[...new Set(cles)].join(", ")}) : rien n'est parti pendant cette mission, ces champs ne se remplissent pas. Dis-le dans ton compte rendu.`] : [] };
}

/** Une valeur rendue par l'IA mise en texte pour la vérifier comme une saisie (nombre, Oui / Non, choix sans accent). */
function brutPour(c: ChampDossier, v: unknown): string {
  if (typeof v === "boolean") return c.type === "oui_non" ? (v ? "Oui" : "Non") : "";
  if (typeof v === "number") return Number.isFinite(v) ? (c.type === "montant" || c.type === "nombre" ? String(v).replace(".", ",") : String(v)) : "";
  const t = texte(v).replace(/\s+/g, " ");
  if (c.type === "choix") return c.options.find((o) => sansAccent(o) === sansAccent(t)) ?? t;
  return t;
}

export type ChampNote = {
  cle: string; nom: string; avant: string; apres: string;
  /** La valeur remplacée était celle que l'opticien avait saisie (ou il avait vidé le champ) : la note le dit. */
  opticien?: boolean;
  /** Un état que l'opticien avait corrigé, remis grâce à un fait nouveau : la phrase qui le dit, avec la raison. */
  remise?: string;
};
export type IssueNotes = {
  /** Les champs du dossier après les notes (toutes les autres clés restent telles quelles). */
  champs: Record<string, unknown>;
  ecrits: ChampNote[];
  /** Lectures que l'opticien a déjà corrigées : sa correction est gardée, rien n'est dit (noms des champs, rendus à l'IA). */
  corriges: string[];
  /** Ce qui n'a pas été noté, et pourquoi (rendu à l'IA). */
  refus: string[];
  /** Valeurs déjà notées, identiques (rien à écrire). */
  inchanges: string[];
};

/**
 * Applique les notes de Miya aux champs du dossier. N'accepte que les clés de la liste des champs ACTIFS qui concernent
 * ce type de dossier, jamais une clé réservée ; chaque valeur est vérifiée selon son type (lireSaisie). Une valeur vide
 * n'efface rien. Ce que Miya lit passe devant une valeur saisie par l'opticien, sauf une lecture qu'il a déjà corrigée
 * (ecritureMiya) ; la note de la conversation dit quelle valeur de l'opticien a été remplacée. Chaque écriture entre
 * dans l'historique.
 * Champs d'état (statut, Oui / Non…) dont la lecture a été corrigée : décidés en dernier, quand toutes les autres
 * valeurs de cette lecture sont connues ; un fait nouveau (autre valeur nouvelle de cette lecture, de la même mission
 * créée après la correction, ou documents arrivés après : `missionCreeeLe`, `documents`) remet la valeur, et c'est dit.
 */
export function noterDansChamps(avant: unknown, liste: readonly ChampDossier[], typeDossier: string | null | undefined, notes: readonly NoteChamp[],
  o: { source: string; quand: Date; mission?: string; missionCreeeLe?: string | null; documents?: readonly DocumentLu[] }): IssueNotes {
  const champs: Record<string, unknown> = { ...objet(avant) };
  const historique: EntreeHistorique[] = (Array.isArray(champs[CLE_HISTORIQUE]) ? champs[CLE_HISTORIQUE] as unknown[] : [])
    .map(objet).filter((h) => typeof h.cle === "string") as EntreeHistorique[];
  const r: IssueNotes = { champs, ecrits: [], corriges: [], refus: [], inchanges: [] };
  const le = o.quand.toISOString();
  const trace = (h: Omit<EntreeHistorique, "par" | "source" | "le" | "mission">) =>
    historique.push({ ...h, par: "miya", source: o.source, le, ...(o.mission ? { mission: o.mission } : {}) });
  let historiqueChange = false;
  const ecrire = (c: ChampDossier, valeur: string, decision: EcritureMiya) => {
    const actuelle = texte(champs[c.cle]);
    const opticien = !!saisieEnPlace(champs, c.cle);
    // La valeur de l'opticien est remplacée : sa saisie est dépassée (plus « Saisi par vous », ses refus restent)
    if (opticien) depasserSaisie(champs, c.cle, o.quand);
    // État remis grâce à un fait nouveau : la valeur sort de ses refus, sa correction reste dans l'historique
    if (decision.remise) leverRefus(champs, c, valeur);
    champs[c.cle] = valeur;
    const remise = decision.remise ? { refusee: decision.remise.refusee, raison: decision.remise.raison, corrigee_le: decision.remise.corrigeeLe } : null;
    trace({ cle: c.cle, avant: actuelle, apres: valeur, ...(opticien ? { opticien: true } : {}), ...(remise ? { remise } : {}) });
    historiqueChange = true;
    r.ecrits.push({ cle: c.cle, nom: c.nom, avant: actuelle, apres: valeur, ...(opticien ? { opticien: true } : {}),
      ...(decision.remise && decision.note ? { remise: decision.note } : {}) });
  };
  const etatsCorriges: { c: ChampDossier; valeur: string }[] = [];
  for (const n of notes) {
    const c = liste.find((x) => x.cle === n.cle && x.actif);
    if (!c || cleReservee(n.cle)) { r.refus.push(`« ${n.cle} » : ce champ n'existe pas dans la fiche du dossier.`); continue; }
    if (!champPourDossier(c, typeDossier)) { r.refus.push(`« ${c.nom} » : ce champ ne concerne pas ce type de dossier.`); continue; }
    const brut = brutPour(c, n.valeur);
    if (!brut) { r.refus.push(`« ${c.nom} » : valeur vide, rien n'est effacé.`); continue; }
    if (ressembleSecret(c.cle, brut)) { r.refus.push(`« ${c.nom} » : rien de secret (identifiant, mot de passe, code) n'entre dans le dossier.`); continue; }
    const actuelle = texte(champs[c.cle]);
    const lue = lireSaisie(c, brut, actuelle);
    if (!lue.ok) { r.refus.push(lue.message); continue; }
    if (!lue.valeur) continue;
    // La même valeur, même écrite autrement (« 189,90 » lu, « 189.90 » en place) : rien à écrire
    if (lue.valeur === actuelle || memeValeur(c, lue.valeur, actuelle)) { r.inchanges.push(c.nom); continue; }
    const decision = ecritureMiya(champs, c, lue.valeur, o.source);
    if (!decision.ecrire) {
      // Lecture déjà corrigée : un champ d'état attend la fin de la lecture (fait nouveau ?), les autres restent corrigés
      if (estChampEtat(c)) etatsCorriges.push({ c, valeur: lue.valeur }); else r.corriges.push(c.nom);
      continue;
    }
    ecrire(c, lue.valeur, decision);
  }
  if (etatsCorriges.length) {
    // Les autres valeurs nouvelles de cette lecture (déjà écrites ci-dessus), la mission et les documents d'où elle vient
    const contexte: ContexteLecture = {
      autres: r.ecrits.map((e) => ({ ...liste.find((x) => x.cle === e.cle)!, valeur: e.apres })),
      mission: o.mission ? { id: o.mission, creeeLe: o.missionCreeeLe ?? null } : null,
      documents: o.documents ?? [], liste,
    };
    for (const { c, valeur } of etatsCorriges) {
      const decision = ecritureMiya(champs, c, valeur, o.source, contexte);
      if (decision.ecrire) ecrire(c, valeur, decision); else r.corriges.push(c.nom);
    }
  }
  if (historiqueChange) champs[CLE_HISTORIQUE] = historique.slice(-HISTORIQUE_MAX);
  return r;
}

/**
 * « Miya a noté : N° de vente 14265, Total TTC 300,00 € (lu dans le logiciel). » Une valeur déjà remplie qui change
 * est citée (« Reste à charge 0,00 € (avant : 120,00 €) ») : l'opticien voit ce qui a été remplacé. Quand c'était SA
 * valeur, une phrase le dit à la fin : « Vous aviez mis 14256 pour « N° de vente » : si c'est une erreur, corrigez-le
 * dans la fiche. » Un état que l'opticien avait corrigé, remis grâce à un fait nouveau, a sa propre phrase, avec la
 * raison : « J'ai remis « Commandée » dans Statut de la commande : nouveau n° de commande 1234 (vous aviez mis
 * « Annulée »). Si c'est une erreur, corrigez-le dans la fiche. »
 */
export function noteConversation(ecrits: readonly ChampNote[], liste: readonly ChampDossier[], source: string): string | null {
  if (!ecrits.length) return null;
  const vue = (e: ChampNote, v: string) => { const c = liste.find((x) => x.cle === e.cle); return c ? valeurAffichee(c, v) : v; };
  const notes = ecrits.filter((e) => !e.remise);
  const remises = ecrits.map((e) => e.remise).filter((p): p is string => !!p);
  const parties = notes.map((e) => `${e.nom} ${vue(e, e.apres)}${e.avant && !e.opticien ? ` (avant : ${vue(e, e.avant)})` : ""}`);
  const vos = notes.filter((e) => e.opticien)
    .map((e) => (e.avant ? `vous aviez mis ${vue(e, e.avant)} pour « ${e.nom} »` : `vous aviez vidé « ${e.nom} »`));
  const fin = vos.length ? ` ${vos.join(" ; ").replace(/^v/, "V")} : si c'est une erreur, corrigez-le dans la fiche.` : "";
  const note = parties.length
    ? `Miya a noté : ${parties.join(", ")}${source ? ` (${/^(lu|vu|relev|trouv|pendant|d'apr|selon)/i.test(source) ? source : `lu ${source}`})` : ""}.${fin}`
    : "";
  return [note, ...remises].filter(Boolean).join(" ");
}

/** La lecture vient-elle d'un document (« dans le document joint », « sur le bon de commande PDF »…) ? */
export const lectureDansUnDocument = (source: string) => /document|pi[eè]ce jointe|\bpdf\b|bon de commande|\bscan|\bphoto|fichier/i.test(source);

const DESCRIPTION_TYPE: Record<keyof typeof TYPES_CHAMP_DOSSIER, (c: ChampDossier) => string> = {
  texte: () => "texte", nombre: () => "nombre", montant: () => "montant en euros (ex. 300,50)", date: () => "date JJ/MM/AAAA",
  choix: (c) => `un choix parmi : ${c.options.join(" / ")}`, oui_non: () => "Oui ou Non",
};

/**
 * Le passage des consignes du robot sur la fiche du dossier : les champs actifs qui concernent ce dossier (clé, nom,
 * type, consigne de la créatrice, valeur actuelle), et comment les noter. Vide si aucun champ ne concerne le dossier.
 */
export function texteChampsPourRobot(liste: readonly ChampDossier[], typeDossier: string | null | undefined, champsDossier: unknown): string {
  const champs = liste.filter((c) => c.actif && !cleReservee(c.cle) && champPourDossier(c, typeDossier));
  if (!champs.length) return "";
  const valeurs = objet(champsDossier);
  const lignes = champs.map((c) => {
    const v = texte(valeurs[c.cle]);
    const etat = v ? `actuellement : ${valeurAffichee(c, v)}${saisieEnPlace(valeurs, c.cle) ? " (saisi par l'opticien)" : ""}` : "vide";
    return `- ${c.cle} · ${c.nom} · ${DESCRIPTION_TYPE[c.type](c)} · ${etat}${c.consigne ? `\n  ${c.consigne}` : ""}`;
  });
  return "FICHE DU DOSSIER : dès que tu lis une de ces informations (logiciel, plateforme, document), note-la avec noter_dossier " +
    "(clé → valeur, et où tu l'as lue). N'invente rien et ne note jamais rien de secret (identifiant, mot de passe, code). " +
    "Un numéro va dans SON champ : un n° de facture n'est jamais un n° de prise en charge, ni un n° de vente ou de commande. " +
    "Si tu lis une valeur différente de celle de la fiche, même saisie par l'opticien, note-la : ta lecture passe devant et " +
    "l'opticien est prévenu (une valeur qu'il a déjà corrigée n'est pas reprise ; un état — liste de choix, Oui / Non — " +
    "qu'il a corrigé n'est repris que si tu notes en même temps un fait nouveau, comme un autre n° ou une autre date). " +
    "Une règle « Noter dans le champ « … » (clé) » se fait avec noter_dossier, sur cette clé.\n" +
    `${lignes.join("\n")}\n\n`;
}

// ---------------------------------------------------------------- Écritures (connexion du robot)

export type MissionDuDossier = { id: string; owner_id: string; dossier_id: string | null };
export type IssueNoterDossier = {
  ok: boolean;
  /** Réponse rendue à l'IA. */
  texte: string;
  ecrits: ChampNote[];
  /** Phrases écrites dans la conversation du dossier. */
  notes: string[];
  etape: EtapeSuivie | null;
};
/** Statuts d'une mission qui peut encore noter : en cours, ou prise en main par l'opticien. */
export const MISSION_EN_COURS = ["en_cours", "prise_en_main"];

async function ecrireNote(db: SupabaseClient, ownerId: string, dossierId: string, t: string) {
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: t });
}

/**
 * Les documents de la mission (même magasin), avec leur date d'arrivée dans le dossier, quand la lecture dit venir d'un
 * document : un état que l'opticien a corrigé peut être remis si TOUS sont arrivés après sa correction (faitNouveau).
 * Lecture impossible : aucun document (rien n'est remis à ce titre).
 */
async function documentsDeLaMission(db: SupabaseClient, ownerId: string, ids: unknown, source: string): Promise<DocumentLu[]> {
  const liste = [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))];
  if (!liste.length || !lectureDansUnDocument(source)) return [];
  const { data, error } = await db.from("documents").select("nom, created_at").eq("owner_id", ownerId).in("id", liste);
  const lus = !error && Array.isArray(data) ? data as { nom?: unknown; created_at?: unknown }[] : [];
  // Un document de la mission qui manque (supprimé, autre magasin) : on ne sait pas d'où vient la lecture
  if (lus.length !== liste.length) return [];
  return lus.map((d) => ({ le: typeof d.created_at === "string" ? d.created_at : "", ...(typeof d.nom === "string" && d.nom ? { nom: d.nom } : {}) }));
}

/**
 * « noter_dossier » : contrôle la mission (en cours, ou parmi `statuts`) et le dossier (même magasin), écrit les valeurs
 * acceptées dans `dossiers.champs` (le dossier est relu au moment d'écrire : ce que l'opticien a saisi entre-temps n'est
 * jamais perdu), ajoute la note dans la conversation, puis fait suivre l'étape. Rien n'est écrit si un contrôle échoue.
 * La date de création de la mission et ses documents servent à reconnaître un fait nouveau sur un état corrigé.
 */
export async function noterDossier(db: SupabaseClient, m: MissionDuDossier, notes: readonly NoteChamp[], source: string,
  o: { statuts?: readonly string[]; liste?: readonly ChampDossier[]; quand?: Date } = {}): Promise<IssueNoterDossier> {
  const vide = (t: string): IssueNoterDossier => ({ ok: false, texte: t, ecrits: [], notes: [], etape: null });
  if (!m.dossier_id) return vide("Cette mission n'est liée à aucun dossier : rien n'est noté.");
  if (!notes.length) return vide("Aucune valeur à noter : donne des paires clé → valeur.");
  const { data: mission } = await db.from("missions").select("statut, created_at, document_ids").eq("id", m.id).eq("owner_id", m.owner_id).maybeSingle();
  if (!mission || !(o.statuts ?? MISSION_EN_COURS).includes(String(mission.statut))) return vide("La mission n'est plus en cours : rien n'est noté.");
  const liste = o.liste ?? (await lireChampsDossier(db)).champs.filter((c) => c.actif);
  const missionCreeeLe = typeof mission.created_at === "string" ? mission.created_at : null;
  const documents = await documentsDeLaMission(db, m.owner_id, mission.document_ids, source).catch(() => []);
  for (let essai = 0; essai < 3; essai++) {
    const { data: d } = await db.from("dossiers").select("type, champs, updated_at").eq("id", m.dossier_id).eq("owner_id", m.owner_id).maybeSingle();
    if (!d) return vide("Ce dossier n'est pas accessible : rien n'est noté.");
    const r = noterDansChamps(d.champs, liste, d.type as string | null, notes, { source, quand: o.quand ?? new Date(), mission: m.id, missionCreeeLe, documents });
    const aEcrire = r.ecrits.length > 0;
    if (aEcrire) {
      const { data: maj, error } = await db.from("dossiers").update({ champs: r.champs, updated_at: new Date().toISOString() })
        .eq("id", m.dossier_id).eq("owner_id", m.owner_id).eq("updated_at", d.updated_at).select("id");
      if (error) return vide("L'enregistrement dans le dossier n'a pas marché : continue la mission, rien n'est noté.");
      // Le dossier a changé entre la lecture et l'écriture (l'opticien vient d'enregistrer) : relu, puis nouvel essai
      if (!maj?.length) continue;
    }
    const phrases = [noteConversation(r.ecrits, liste, source)].filter((x): x is string => !!x);
    for (const p of phrases) await ecrireNote(db, m.owner_id, m.dossier_id, p);
    const etape = r.ecrits.length ? await suivreEtapeDossier(db, m.owner_id, m.dossier_id).catch(() => null) : null;
    const reponse = [
      r.ecrits.length ? `Noté : ${r.ecrits.map((e) => e.nom).join(", ")}.` : "",
      r.inchanges.length ? `Déjà noté : ${r.inchanges.join(", ")}.` : "",
      r.corriges.length ? `Gardé tel que l'opticien l'a corrigé (il avait déjà corrigé cette lecture, ne la note plus ; un état ne revient qu'avec un fait nouveau noté en même temps) : ${r.corriges.join(", ")}.` : "",
      r.refus.length ? `Pas noté : ${r.refus.join(" ")}` : "",
      etape?.note ?? "",
    ].filter(Boolean).join(" ");
    return { ok: r.ecrits.length > 0 || r.inchanges.length > 0 || r.corriges.length > 0, texte: reponse || "Rien n'a été noté.", ecrits: r.ecrits, notes: phrases, etape };
  }
  return vide("Le dossier change en ce moment : réessaie noter_dossier dans un instant.");
}

/**
 * Le dernier changement d'étape fait à la main par l'opticien (menu de la fiche ou glisser-déposer : la correction
 * « Correction — Étape : … » écrite par changerEtape, app/espace/actions.ts), ou null.
 */
async function dernierChangementManuel(db: SupabaseClient, ownerId: string, dossierId: string): Promise<string | null | undefined> {
  const { data, error } = await db.from("observations").select("texte, created_at").eq("dossier_id", dossierId).eq("owner_id", ownerId)
    .eq("auteur", "opticien").eq("genre", "correction").order("created_at", { ascending: false }).limit(50);
  if (error) return undefined; // lecture impossible : on ne sait pas, rien n'est conclu
  const l = (Array.isArray(data) ? data : []) as { texte?: unknown; created_at?: unknown }[];
  const c = l.find((o) => typeof o.texte === "string" && o.texte.startsWith("Correction — Étape :"));
  return typeof c?.created_at === "string" ? c.created_at : null;
}

/**
 * Les factures payées reçoivent la date de leur dernier paiement (table `paiements`, même magasin) : c'est le
 * paiement, pas la facture, qui fait passer à « Payé ». null si la lecture échoue.
 */
async function avecPaiements(db: SupabaseClient, ownerId: string, factures: FactureFait[]): Promise<FactureFait[] | null> {
  const ids = factures.filter((f) => f.statut === "payee" && typeof f.id === "string" && f.id).map((f) => f.id as string);
  if (!ids.length) return factures;
  const { data, error } = await db.from("paiements").select("facture_id, date_paiement, created_at").eq("owner_id", ownerId).in("facture_id", ids);
  if (error) return null;
  const dernier = new Map<string, { date_paiement?: unknown; created_at?: unknown }>();
  for (const p of (Array.isArray(data) ? data : []) as { facture_id?: unknown; date_paiement?: unknown; created_at?: unknown }[]) {
    if (typeof p.facture_id !== "string") continue;
    const avant = dernier.get(p.facture_id);
    if (!avant || String(p.created_at ?? "") > String(avant.created_at ?? "")) dernier.set(p.facture_id, p);
  }
  return factures.map((f) => {
    const p = typeof f.id === "string" ? dernier.get(f.id) : undefined;
    return p ? { ...f, payee_le: typeof p.date_paiement === "string" ? p.date_paiement : null, paiement_le: typeof p.created_at === "string" ? p.created_at : null } : f;
  });
}

/**
 * L'étape du dossier suit les faits (lib/etape-suivie.ts) : lit le dossier, ses demandes de prise en charge et ses
 * factures (même magasin), écrit la nouvelle étape et les faits comptés, puis la note « Étape : … → … (…) ».
 * L'écriture ne passe que si le dossier n'a pas bougé depuis la lecture (même étape, même mise à jour).
 */
export async function suivreEtapeDossier(db: SupabaseClient, ownerId: string, dossierId: string): Promise<EtapeSuivie | null> {
  for (let essai = 0; essai < 3; essai++) {
    // La table `factures` n'a que `created_at` pour date (ni `updated_at` ni `payee_le`, qui sont ceux des
    // factures d'abonnement) : une colonne inconnue ferait échouer toute la lecture.
    const [lu, lp, lf] = await Promise.all([
      db.from("dossiers").select("etape, champs, updated_at").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle(),
      db.from("prises_en_charge").select("id, statut, numero_pec, details, updated_at").eq("dossier_id", dossierId).eq("owner_id", ownerId),
      db.from("factures").select("id, numero, statut, details, created_at").eq("dossier_id", dossierId).eq("owner_id", ownerId),
    ]);
    // Une lecture qui échoue ne prouve pas l'absence de fait : on ne conclut rien, on n'écrit rien
    if (lu.error || lp.error || lf.error) return null;
    const d = lu.data;
    if (!d) return null;
    const factures = await avecPaiements(db, ownerId, (lf.data ?? []) as FactureFait[]);
    if (!factures) return null;
    const changementManuel = await dernierChangementManuel(db, ownerId, dossierId);
    if (changementManuel === undefined) return null;
    const r = etapeSelonFaits({ etape: d.etape as string, champs: d.champs, pecs: (lp.data ?? []) as DemandeFait[], factures, changementManuel });
    if (!r) return null;
    const champs = { ...objet(d.champs), [CLE_ETAPE_SUIVIE]: { vus: r.vus, le: new Date().toISOString() } };
    const { data: maj, error } = await db.from("dossiers").update({ champs, ...(r.etape ? { etape: r.etape } : {}), updated_at: new Date().toISOString() })
      .eq("id", dossierId).eq("owner_id", ownerId).eq("etape", d.etape).eq("updated_at", d.updated_at).select("id");
    if (error) return null;
    if (!maj?.length) continue;
    if (r.note) await ecrireNote(db, ownerId, dossierId, r.note);
    return r;
  }
  return null;
}
