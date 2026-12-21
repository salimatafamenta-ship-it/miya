// La mission d'une tâche confiée par formulaire (« Dossier existant », « Tâche du magasin ») : ce qui est écrit en
// base, en une seule fois. Fonctions pures : la lecture de la base et l'écriture se font dans lib/tache-serveur.ts.
import { blocAutorisations, instructionsSavoir } from "./garde-mission";
import { MODE_SANS_ENVOI } from "./vente";
import { blocDemande, enTete, type Perimetre, type Resultat } from "./tache-confier";
import { lignesReponses } from "./tache-questions";
import { lignesQuestionsTache, type ReponseAjouteeTache } from "./formulaire-taches";
import { consigneLancement, lireLancement, momentAtteint, repetitionEnClair, statutDeCreation, type Lancement } from "./tache-lancement";

export type DemandeTache = {
  genre: "dossier" | "magasin";
  /** Le parcours ou la tâche publiée ; null pour une demande libre. */
  savoirFaireId: string | null;
  libre?: string;
  dossierId: string | null;
  /** Réponses retenues (reponsesRetenues), par identifiant de question. */
  reponses: Record<string, string>;
  perimetre?: Perimetre | null;
  resultat?: Resultat | null;
  /** « attente » : enregistrée sans départ ; « preparer » : rien n'est envoyé ; « confier » : Miya agit selon les autorisations. */
  mode: "attente" | "preparer" | "confier";
  priorite?: "normale" | "urgente";
  consigne?: string;
  /** Réponses aux questions ajoutées par la créatrice dans l'éditeur de formulaires (lireReponsesTache). */
  questionsAjoutees?: ReponseAjouteeTache[];
};

/** Une tâche du magasin n'a jamais de dossier, quoi que le formulaire envoie. */
export const dossierDeDemande = (d: Pick<DemandeTache, "genre" | "dossierId">): string | null => (d.genre === "dossier" ? d.dossierId : null);

/**
 * La mission identique déjà engagée par le magasin (même empreinte de demande), ou null. Pour préparer la suivante
 * d'une tâche répétée, seule une mission encore prévue (pas partie) compte : celle qui vient de partir ne l'empêche pas.
 */
export function missionIdentique(missions: readonly { id: string; statut: string; donnees: unknown }[], signature: string, suite: boolean): string | null {
  const trouvee = missions.find((m) => {
    const t = (m.donnees as { tache?: { signature?: unknown } } | null)?.tache;
    if (!t || t.signature !== signature) return false;
    if (!suite) return true;
    const l = lireLancement(m.donnees);
    return m.statut === "a_valider" && !!l && !l.parti_le;
  });
  return trouvee?.id ?? null;
}

export const PROCEDURE_LIBRE = "1. Lis la demande de l'opticien ci-dessous et fais seulement ce qu'elle demande, dans les limites des autorisations du magasin.\n" +
  "2. Si la demande est ambiguë ou demande une action non autorisée, arrête-toi et demande à l'opticien (demander_prise_en_main).";

/**
 * La ligne « missions » d'une tâche confiée : statut final (une mission prévue ou « Enregistrer en attente » est
 * « a_valider », jamais « en_attente » avant son jour), consignes prioritaires en tête des instructions (préparer
 * sans envoyer, date de départ), procédure, dossier, bloc unique des autorisations (gardeMission), demande de
 * l'opticien ; et dans « donnees » : la tâche, la demande (pour la suivante d'une répétition), le lancement.
 */
export function ligneMissionTache(o: {
  ownerId: string; demande: DemandeTache; titre: string; signature: string;
  accesId: string; autresAcces: readonly string[]; documentIds: readonly string[];
  savoirFaireId: string | null; procedure: string; contexteDossier?: string | null;
  autorisations: readonly string[]; methodes?: readonly string[]; vente?: Record<string, unknown> | null; versions?: readonly string[];
  statutGarde: "en_attente" | "a_valider"; lancement: Lancement | null; maintenant: { date: string; heure: string }; instant: string;
  /** Les réponses telles qu'écrites pour le robot (concilierReponses) ; par défaut, celles de la demande. */
  reponsesEcrites?: Record<string, string>;
}) {
  const d = o.demande;
  const enAttente = d.mode === "attente";
  const statut = enAttente ? "a_valider" as const : statutDeCreation(o.statutGarde, o.lancement, o.maintenant);
  const prevue = !enAttente && o.lancement && !momentAtteint(o.lancement, o.maintenant) ? o.lancement : null;
  const lancement: Lancement | null = enAttente || !o.lancement ? null
    : { ...o.lancement, apres: o.statutGarde, ...(prevue ? {} : { parti_le: o.instant }) };
  const sansEnvoi = d.mode === "preparer" || d.resultat === "analyser" || d.resultat === "preparer";
  const tete = enTete({ sansEnvoi, lancement: prevue ? consigneLancement(prevue) : null });
  const libre = (d.libre ?? "").trim();
  const instructions = (tete ? `${tete}\n\n` : "") + instructionsSavoir({
    titre: o.titre, procedure: o.procedure, contexte: o.contexteDossier ?? undefined, source: "dossier", autorisations: o.autorisations, methodes: o.methodes,
  }) + blocDemande({
    genre: d.genre, libre: o.savoirFaireId ? undefined : libre || undefined, perimetre: d.perimetre, resultat: d.resultat ?? null,
    reponses: lignesReponses(o.reponsesEcrites ?? d.reponses), consigne: d.consigne, priorite: d.priorite,
    repetition: o.lancement?.frequence ? repetitionEnClair(o.lancement) : undefined,
    ajoutees: lignesQuestionsTache(d.questionsAjoutees),
  });
  const ligne = {
    owner_id: o.ownerId, acces_id: o.accesId, autres_acces_ids: [...o.autresAcces], type: "executer_savoir_faire", dossier_id: dossierDeDemande(d),
    document_ids: [...o.documentIds], titre: o.titre, instructions, statut,
    donnees: {
      ...(o.savoirFaireId ? { savoir_faire_id: o.savoirFaireId } : {}), origine: o.lancement?.frequence ? "planifie" : "manuel",
      ...(o.vente ? { vente: o.vente } : {}), ...(o.versions?.length ? { versions: [...o.versions] } : {}),
      ...(sansEnvoi ? { sans_envoi: true, mode: MODE_SANS_ENVOI } : {}),
      ...(lancement ? { lancement } : {}),
      ...(d.questionsAjoutees?.length ? { questionsAjoutees: d.questionsAjoutees } : {}),
      tache: { signature: o.signature, demande: d, en_attente: enAttente },
    },
  };
  return { ligne, prevue, lancement };
}

/** Début du bloc d'autorisations écrit par blocAutorisations (lib/garde-mission.ts). */
const TETE_AUTORISATIONS = blocAutorisations(["-"]).split("\n")[1];
/** Point d'insertion d'un bloc absent : la dernière phrase d'instructionsSavoir. */
const APRES_AUTORISATIONS = "Si une étape ne correspond pas à ce que tu vois à l'écran";

/**
 * Remplace le bloc d'autorisations des instructions par celui du jour du départ : un seul bloc, jamais deux. Un bloc
 * absent est inséré à sa place habituelle (avant la dernière phrase de la procédure), sinon à la fin.
 */
export function remplacerAutorisations(instructions: string, consignes: readonly string[]): string {
  const bloc = blocAutorisations(consignes);
  const lignes = instructions.split("\n");
  const debut = lignes.indexOf(TETE_AUTORISATIONS);
  if (debut > 0 && lignes[debut - 1] === "") {
    let fin = debut + 1;
    while (fin < lignes.length && lignes[fin].startsWith("- ")) fin++;
    // Le texte est « avant\n » + « \nTête :\n- …\n » + « après » : seul le bloc du milieu change
    const avant = lignes.slice(0, debut - 1).join("\n");
    const apres = lignes.slice(fin).join("\n");
    return `${avant}\n${bloc}${apres}`;
  }
  if (!bloc) return instructions;
  const i = instructions.lastIndexOf(APRES_AUTORISATIONS);
  return i >= 0 ? `${instructions.slice(0, i)}${bloc}${instructions.slice(i)}` : `${instructions}\n${bloc}`;
}
