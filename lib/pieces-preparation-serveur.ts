// « À facturer sur les plateformes » : Miya prépare les pièces en arrière-plan (jamais pendant l'affichage de la page).
// Pour chaque ligne du magasin : l'accord pas encore lu pour ses valeurs est lu une fois (lecture seule : n°, montant
// accordé, fin de validité notés dans la fiche ; aucune suite, aucune mission, aucune tâche) ; un document douteux est
// lu une fois et nommé s'il est une pièce de la ligne ; une pièce absente est cherchée dans le logiciel du magasin par
// une mission robot en LECTURE SEULE (une à la fois par dossier, jamais deux fois pour le même manque dans le dossier).
// Ce qui est fait est noté sur la facture (details.lectures_pieces, details.recherche_pieces).
// Appelée après l'affichage de la page (after), par le passage horaire (app/api/cron) et par « chercher à nouveau ».
// Toujours limitée au magasin `ownerId` ; un passage sans magasin (cron) traite chaque magasin à part.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { appelerClaude } from "./agents/run";
import { documentsDuDossier, LISIBLES } from "./agents/commentaire";
import { clientDuTitre, jourParis, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { inscrireUtilisation, lireContexteNom, renommerDocument } from "./documents-rangement";
import { utilisation } from "./utilisations-document";
import { typeDuNom, type GenreDocument, type SujetNom } from "./nom-document";
import { creerMission } from "./missions";
import { lireChaine, type MissionRecherche } from "./facturer-chaine-serveur";
import type { LigneChaine } from "./facturer-chaine";
import { champsActifs } from "./champs-dossier-lecture";
import { champsAppris, type ChampAppris } from "./champs-appris";
import { ecrireSurChampsRelus } from "./champs-ecriture";
import { fermerTachesDeMission } from "./taches-ecriture";
import { attenteApresDocument } from "./pec-mixte";
import {
  apresPanneDeLecture, avecLecture, personnesDuDossier, avecRecherche, donneesRecherche, fusionnerRecherches, instructionsRecherche, LECTURES_PAR_PASSAGE, lecturePropre,
  lireLectures, lireRecherche, nomAvecSigne, pieceReconnue, piecesAChercher, rechercheEnCours, rechercheFinie, RECHERCHES_PAR_PASSAGE,
  rechercheAttendAide, reserverLecture, sansLecturesIllisibles, TITRE_LECTURE_ACCORD, TITRE_LECTURE_PIECES, titreRecherche, TYPE_RECHERCHE_PIECES,
  type LecturePiece, type PieceAttendueLecture,
} from "./pieces-preparation";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** Le compte rendu d'un passage (journal du passage horaire). */
export type BilanPreparation = { magasins: number; accords: number; documents: number; recherches: number; finies: number };

/**
 * Relit la facture juste avant d'écrire et n'écrit que si elle est toujours à déposer (details.envoi_mutuelle « a_faire ») :
 * un « Facturé sur X » cliqué entre-temps n'est jamais défait. `calcul` rend les nouveaux détails, ou null.
 */
async function patcherDetails(db: SupabaseClient, ownerId: string, factureId: string, calcul: (details: unknown) => Record<string, unknown> | null): Promise<boolean> {
  const { data: f } = await db.from("factures").select("details").eq("id", factureId).eq("owner_id", ownerId).maybeSingle();
  if (!f) return false;
  const suite = calcul(f.details);
  if (!suite) return false;
  const { data } = await db.from("factures").update({ details: suite }).eq("id", factureId).eq("owner_id", ownerId)
    .eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire").select("id");
  return !!data?.length;
}

/** Les magasins qui ont au moins une facture à déposer (passage horaire), hors essai. */
async function magasinsAvecLignes(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from("factures").select("owner_id")
    .eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire")
    .not("statut", "in", "(brouillon,annulee)").limit(2000);
  return [...new Set(((data ?? []) as { owner_id: string }[]).map((f) => f.owner_id).filter(Boolean))];
}

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------
const SCHEMA_LECTURE = z.object({
  genre: z.enum(["accord_pec", "refus_pec", "demande_pec", "facture", "ordonnance", "devis", "devis_signe", "carte_mutuelle", "attestation_vitale", "bon_commande", "autre"]),
  numero_facture: z.string().nullable(),
  numero_accord: z.string().nullable(),
  equipement: z.enum(["lunettes", "lentilles", "les_deux", "inconnu"]),
  signe_par_le_client: z.boolean().nullable(),
  meme_client: z.boolean().nullable(),
});
const SYSTEM_LECTURE = "Tu es Miya, l'assistante d'un magasin d'optique. On te donne UN document rangé dans le dossier d'un client. " +
  "Dis seulement ce qu'il est, d'après ce que tu y lis : accord de prise en charge (accord_pec), refus, demande ou accusé de dépôt, " +
  "facture (avec son numéro), ordonnance (lunettes ou lentilles), devis (signé ou non), carte de mutuelle, attestation Vitale, bon de commande, ou autre. " +
  "N'invente rien : une valeur illisible reste vide (null), un équipement non écrit est « inconnu ». meme_client : le document est-il au nom de l'une " +
  "des personnes du dossier indiquées (le client, l'assuré qui porte le contrat, ou un bénéficiaire : un enfant peut être sur la facture ou l'accord de " +
  "son parent) ? false seulement s'il est au nom d'une autre personne que toutes celles-là ; null si aucun nom n'est lisible.";

/**
 * Lit un document douteux (une seule fois) : ce qu'il est, d'après Miya. `illisible` : le fichier ne se lit pas (photo
 * ou PDF seulement, fichier indisponible) ; une panne du service de lecture remonte en exception (lecture refaite plus
 * tard, apresPanneDeLecture).
 */
async function lireDocument(db: SupabaseClient, ownerId: string, doc: { id: string; nom: string; type: string; chemin: string; created_at?: string | null },
  o: { client: string; assure?: string | null; naissance?: string | null; libelle: string; attendu: PieceAttendueLecture }): Promise<LecturePiece | "illisible"> {
  if (!LISIBLES.includes(doc.type)) return "illisible";
  const lus = await documentsDuDossier(db, [doc]);
  if (!lus.fichiers.length) return "illisible";
  const r = await appelerClaude({
    system: SYSTEM_LECTURE, schema: SCHEMA_LECTURE, effort: "low", fichiers: lus.fichiers,
    suivi: { ownerId, route: "pieces_a_deposer", categorie: "simple" },
    texte: `${personnesDuDossier(o)} Pièce attendue pour le dépôt : ${o.libelle}` +
      `${o.attendu.numeros?.length ? ` (facture n° ${o.attendu.numeros.join(" ou ")})` : ""}. Que contient ce document ?`,
  });
  return lecturePropre(r) ?? "illisible";
}

/** Le genre du nom (lib/nom-document.ts) d'une pièce reconnue. */
const GENRE_DU_NOM: Partial<Record<LecturePiece["genre"], GenreDocument>> = {
  accord_pec: "accord_pec", refus_pec: "refus_pec", demande_pec: "demande_pec", facture: "facture", ordonnance: "ordonnance", devis: "devis",
  devis_signe: "devis_signe", carte_mutuelle: "carte_mutuelle", attestation_vitale: "attestation_vitale", bon_commande: "bon_commande",
};

/**
 * Un document douteux reconnu comme une pièce : renommé selon la règle des noms (« NOM PRENOM FACTURE 1234 LUNETTES
 * 2027.pdf »), avec son genre ; « SIGNE » ajouté quand la pièce doit être signée et qu'elle l'est. Une facture ou un
 * accord rangé pour un temps par une recherche de pièces (robot arrêté avant de le nommer) est gardé pour de bon ; une
 * ordonnance reste comme elle est (temporaire si elle l'était).
 */
async function nommerPiece(db: SupabaseClient, ownerId: string, dossierId: string, doc: { id: string; nom: string },
  reconnue: NonNullable<ReturnType<typeof pieceReconnue>>, attendu: PieceAttendueLecture): Promise<string | null> {
  const genre = GENRE_DU_NOM[reconnue.genre];
  if (!genre) return null;
  const sujet: SujetNom = reconnue.numero ? { genre, numero: reconnue.numero } : { genre };
  const contexte = await lireContexteNom(db, ownerId, dossierId);
  let nom = await renommerDocument(db, { ownerId, documentId: doc.id, dossierId, nomActuel: doc.nom, sujet, contexte, equipement: reconnue.equipement });
  if (!nom) {
    // Même nom : le genre seul (sans effet avant la migration du 23/12)
    await db.from("documents").update({ genre }).eq("id", doc.id).eq("owner_id", ownerId).then(() => null, () => null);
    nom = doc.nom;
  }
  if (genre === "facture" || genre === "accord_pec") {
    await db.from("documents").update({ temporaire: false, expire_le: null }).eq("id", doc.id).eq("owner_id", ownerId).eq("temporaire", true).then(() => null, () => null);
  }
  if (attendu.signee && reconnue.signe) {
    const signe = nomAvecSigne(nom, typeDuNom(sujet));
    if (signe !== nom) {
      const { data } = await db.from("documents").update({ nom: signe }).eq("id", doc.id).eq("owner_id", ownerId).eq("nom", nom).select("id");
      if (data?.length) nom = signe;
    }
  }
  return nom;
}

// ---------------------------------------------------------------------------
// Le passage
// ---------------------------------------------------------------------------
/**
 * Prépare les pièces des lignes du magasin `ownerId` (ou de chaque magasin, `ownerId` null : passage horaire avec la
 * connexion d'administration, chaque écriture filtrée par magasin). `factureId` : seulement cette ligne ; `relancer` :
 * « chercher à nouveau » (toutes les pièces encore absentes de cette ligne, même déjà cherchées, et les documents
 * notés illisibles relus) ; `lectures` false : aucune lecture de document (seulement la recherche).
 */
export async function preparerPiecesAFacturer(db: SupabaseClient, ownerId: string | null, o: {
  factureId?: string; relancer?: boolean; lectures?: boolean; maintenant?: Date;
} = {}): Promise<BilanPreparation> {
  const bilan: BilanPreparation = { magasins: 0, accords: 0, documents: 0, recherches: 0, finies: 0 };
  const magasins = ownerId ? [ownerId] : await magasinsAvecLignes(db).catch(() => []);
  for (const owner of magasins) {
    const r = await preparerMagasin(db, owner, o).catch((e) => { console.error("Préparation des pièces :", e); return null; });
    if (!r) continue;
    bilan.magasins++;
    bilan.accords += r.accords; bilan.documents += r.documents; bilan.recherches += r.recherches; bilan.finies += r.finies;
  }
  return bilan;
}

async function preparerMagasin(db: SupabaseClient, ownerId: string, o: { factureId?: string; relancer?: boolean; lectures?: boolean; maintenant?: Date }) {
  const maintenant = o.maintenant ?? new Date();
  const le = maintenant.toISOString();
  const r = { accords: 0, documents: 0, recherches: 0, finies: 0 };
  const chaine = await lireChaine(db, ownerId, jourParis(maintenant), { liens: false });
  // Essai (sans intelligence artificielle) ou documents illisibles : rien n'est fait
  if (!chaine || chaine.preparation.demo || !chaine.documentsLus) return r;
  const prep = chaine.preparation;
  // Une recherche arrêtée par un robot d'avant sur « document manquant » : terminée, le dossier n'attend rien
  if (prep.missionsLues) for (const m of prep.missions.filter((x) => x.brut === "attente_document")) await sortirDeLAttente(db, ownerId, m, le).catch(() => null);
  const statuts: Record<string, string> = Object.fromEntries(prep.missions.map((m) => [m.id, m.statut]));
  const lignes: (LigneChaine & { portailBloc: string })[] = chaine.blocs.flatMap((b) => b.lignes.map((l) => ({ ...l, portailBloc: b.inconnu ? l.portail : b.portail })));
  const aPreparer = lignes.filter((l) => !o.factureId || l.factureId === o.factureId);
  const lecture = prep.lecture && o.lectures !== false && !!process.env.ANTHROPIC_API_KEY;
  // Les dossiers où une recherche tourne déjà : une seule à la fois par dossier (statuts inconnus : aucune nouvelle)
  const enCours = new Set(prep.missions.filter((m) => rechercheEnCours(m.statut) || rechercheAttendAide(m.statut)).map((m) => m.dossier_id));
  // Les documents lus pendant ce passage, toutes lignes confondues : jamais deux lectures du même document
  const lusCePassage = new Set<string>();
  let lectures = 0;

  for (const l of aPreparer) {
    // Ce qui est noté sur la facture, relu au moment de décider
    const { data: f } = await db.from("factures").select("details, numero").eq("id", l.factureId).eq("owner_id", ownerId).maybeSingle();
    if (!f) continue;
    if (o.relancer && o.factureId) await patcherDetails(db, ownerId, l.factureId, (d) => sansLecturesIllisibles(d));

    // 1. Recherche finie : chaque pièce cherchée et toujours absente est notée introuvable (ou pas cherchée). Missions
    // illisibles : rien ne se conclut (une recherche qui tourne n'est jamais dite finie)
    const absentes = new Set(l.preparation.manques.map((m) => m.cle));
    if (prep.missionsLues && await patcherDetails(db, ownerId, l.factureId, (d) => rechercheFinie(d, { missions: statuts, absentes, le }))) r.finies++;

    // 2. L'accord pas encore lu pour ses valeurs : lu une fois, en lecture seule (n°, montant, fin de validité notés
    // dans la fiche ; aucune mission, aucune tâche, aucun autre champ)
    const accordId = l.preparation.accordALire;
    if (lecture && accordId && lectures < LECTURES_PAR_PASSAGE && !lusCePassage.has(accordId)
      && await patcherDetails(db, ownerId, l.factureId, (d) => reserverLecture(d, accordId, "accord", maintenant))) {
      lectures++;
      lusCePassage.add(accordId);
      const issue = await lireAccord(db, ownerId, l.dossierId, accordId).then((ok) => (ok ? "ok" : "illisible"), () => "panne" as const);
      // Noté sur chaque facture du dossier qui attend ce même accord (il n'est pas relu pour l'autre ligne)
      for (const autre of lignes.filter((x) => x.dossierId === l.dossierId && x.preparation.accordALire === accordId)) {
        await patcherDetails(db, ownerId, autre.factureId, (d) => (issue === "panne"
          ? (autre.factureId === l.factureId ? apresPanneDeLecture(d, accordId, "accord", new Date()) : null)
          : avecLecture(d, accordId, { le: new Date().toISOString(), ok: issue === "ok", quoi: "accord" })));
      }
      r.accords++;
    }

    // 3. Les documents douteux : lus une fois ; une pièce de la ligne reconnue (celle attendue ou une autre) est nommée
    for (const a of l.preparation.aLire) {
      if (!lecture || lectures >= LECTURES_PAR_PASSAGE || lusCePassage.has(a.documentId)) continue;
      if (!await patcherDetails(db, ownerId, l.factureId, (d) => reserverLecture(d, a.documentId, "piece", maintenant))) continue;
      lectures++;
      lusCePassage.add(a.documentId);
      const { data: doc } = await db.from("documents").select("id, nom, type, chemin, created_at")
        .eq("id", a.documentId).eq("owner_id", ownerId).eq("dossier_id", l.dossierId).maybeSingle();
      const lu = doc ? await lireDocument(db, ownerId, doc as { id: string; nom: string; type: string; chemin: string; created_at: string },
        { client: l.client, assure: l.assure, naissance: l.naissance, libelle: a.libelle, attendu: a.attendu }).catch(() => "panne" as const) : "illisible" as const;
      // Panne passagère (service de lecture, réseau) : la réservation reste, le document sera relu plus tard
      if (lu === "panne") {
        await patcherDetails(db, ownerId, l.factureId, (d) => apresPanneDeLecture(d, a.documentId, "piece", new Date()));
        continue;
      }
      const lecturePiece = lu === "illisible" ? null : lu;
      // La pièce attendue d'abord, sinon une autre pièce de la ligne (le scan lu pour la facture est l'ordonnance)
      const candidates = [{ libelle: a.libelle, attendu: a.attendu }, ...l.preparation.attendues.filter((x) => x.libelle !== a.libelle)];
      const trouvee = lecturePiece ? candidates.map((c) => ({ c, reconnue: pieceReconnue(lecturePiece, c.attendu) })).find((x) => !!x.reconnue) ?? null : null;
      if (doc && trouvee?.reconnue) await nommerPiece(db, ownerId, l.dossierId, doc as { id: string; nom: string }, trouvee.reconnue, trouvee.c.attendu).catch(() => null);
      await patcherDetails(db, ownerId, l.factureId, (d) => avecLecture(d, a.documentId, { le: new Date().toISOString(), ok: !!lecturePiece, quoi: "piece", ...(lecturePiece ? { lu: lecturePiece } : {}) }));
      // Lu par Miya, pour quoi faire : une seule lecture par document, même pour une autre facture du dossier
      if (doc && lecturePiece) await inscrireUtilisation(db, ownerId, a.documentId, utilisation("lu", { missionTitre: TITRE_LECTURE_PIECES })).catch(() => false);
      if (doc) {
        const quoi = trouvee ? `c’est ${trouvee.c.libelle.toLowerCase()}, rangée sous son nom` : lecturePiece ? `ce n’est pas ${a.libelle.toLowerCase()}` : "je n’ai pas pu le lire";
        await db.from("observations").insert({ owner_id: ownerId, dossier_id: l.dossierId, auteur: "ia", agent_id: "robot",
          texte: `J’ai lu « ${(doc as { nom: string }).nom} » pour le dépôt sur ${l.portailBloc} : ${quoi}.` });
      }
      r.documents++;
    }

    // 4. Les pièces absentes : une mission de recherche dans le logiciel, en lecture seule (jamais deux pour le même
    // manque dans le dossier ; jamais sans savoir si une recherche tourne déjà)
    if (!prep.logiciel || !prep.missionsLues || !prep.recherchesLues || r.recherches >= RECHERCHES_PAR_PASSAGE) continue;
    const manques = l.preparation.manques.map(({ etat: _e, ...p }) => p);
    const dejaCherchees = fusionnerRecherches([lireRecherche(f.details), ...(prep.recherches[l.dossierId] ?? [])]);
    const aChercher = piecesAChercher(manques, { recherche: dejaCherchees, missionEnCours: enCours.has(l.dossierId), logiciel: prep.logiciel, relancer: !!o.relancer });
    // Un document douteux encore à lire : la recherche attend sa lecture (il est peut-être la pièce)
    if (!aChercher.length || (l.preparation.aLire.length && lecture)) continue;
    const missionId = await creerMission(db, ownerId, {
      type: TYPE_RECHERCHE_PIECES, titre: titreRecherche(l.portailBloc, l.client),
      instructions: instructionsRecherche({ client: l.client, naissance: l.naissance || null, numeroFacture: String(f.numero ?? l.numero), dateFacture: l.dateFacture || null,
        portail: l.portailBloc, logiciel: prep.logiciel, pieces: aChercher }),
      // Règles portées par ce que le site écrit (le robot d'avant les applique déjà) : aucun geste qui engage
      // (facturer, télétransmettre, commander, envoyer : « jamais ») et le portail interdit au robot
      donnees: donneesRecherche({ factureId: l.factureId, pieces: aChercher, portail: l.portailBloc, noms: [l.portail], logiciel: prep.logiciel }),
      dossierId: l.dossierId, acces: "logiciel", indiceAcces: null, autonomie: "totale",
    }).catch(() => null);
    enCours.add(l.dossierId);
    // Notée sur chaque facture du dossier encore à déposer qui a le même manque : elle n'est pas cherchée deux fois
    const memeManque = lignes.filter((x) => x.dossierId === l.dossierId && (x.factureId === l.factureId || x.preparation.manques.some((m) => aChercher.some((p) => p.cle === m.cle))));
    for (const x of memeManque) {
      const ici = x.factureId === l.factureId ? aChercher : aChercher.filter((p) => x.preparation.manques.some((m) => m.cle === p.cle));
      await patcherDetails(db, ownerId, x.factureId, (d) => {
        const suite = avecRecherche(d, { pieces: ici, missionId, logiciel: prep.logiciel!, le });
        // Mission pas créée (accès refusé, erreur) : la pièce est dite « pas cherchée », « chercher à nouveau » relance
        if (missionId) return suite;
        const rp = objet(suite.recherche_pieces);
        const cherchees = objet(rp.cherchees);
        for (const p of ici) cherchees[p.cle] = { ...objet(cherchees[p.cle]), fin: le, resultat: "echec" };
        return { ...suite, recherche_pieces: { ...rp, cherchees } };
      });
    }
    if (missionId) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: l.dossierId, auteur: "ia", agent_id: "robot",
        texte: `Je cherche ${aChercher.map((p) => p.libelle.toLowerCase()).join(", ")} dans ${prep.logiciel} pour le dépôt sur ${l.portailBloc} (lecture seule : rien n’est modifié dans le logiciel).` });
      r.recherches++;
    }
  }
  return r;
}

/**
 * Une recherche de pièces mise « En attente de document » par un robot d'avant (il ne connaît pas la recherche en
 * lecture seule) : la mission est terminée (rien trouvé : la pièce sera notée « pas dans le logiciel »), le dossier
 * reprend l'étape qu'il avait (s'il attend encore pour cette mission) et la tâche « Document manquant » est fermée :
 * aucune relance, jamais « sans suite ».
 */
async function sortirDeLAttente(db: SupabaseClient, ownerId: string, m: MissionRecherche, le: string) {
  const { data: faite } = await db.from("missions").update({
    statut: "terminee", updated_at: le, donnees: { ...objet(m.donnees), recherche_robot: { fin: le, rangees: [], document_manquant: true } },
  }).eq("id", m.id).eq("owner_id", ownerId).eq("statut", "attente_document").select("id");
  if (!faite?.length) return;
  const { data: d } = await db.from("dossiers").select("etape, attente").eq("id", m.dossier_id).eq("owner_id", ownerId).maybeSingle();
  const attente = objet(d?.attente);
  if (d?.etape === "attente_document" && attente.mission_id === m.id) {
    const avant = typeof attente.etape_avant === "string" && attente.etape_avant && attente.etape_avant !== "attente_document" ? attente.etape_avant : "pec_a_faire";
    await db.from("dossiers").update({ etape: avant, attente: attenteApresDocument(d.attente), updated_at: le })
      .eq("id", m.dossier_id).eq("owner_id", ownerId).eq("etape", "attente_document");
  }
  await fermerTachesDeMission(db, ownerId, m.id, "Recherche des pièces terminée : rien à ajouter pour elle.").catch(() => 0);
}

/** Les valeurs de l'accord que Miya note dans la fiche du dossier (lecture seule : rien d'autre). */
const CLES_ACCORD = ["numero_pec", "montant_accorde", "date_validite"] as const;
const SCHEMA_ACCORD = z.object({
  est_un_accord: z.boolean().describe("Le document est bien un accord de prise en charge (tiers payant)."),
  numero_pec: z.string().nullable().describe("Le n° de l'accord (n° de prise en charge), tel qu'écrit ; null s'il est illisible ou absent."),
  montant_accorde: z.string().nullable().describe("Le montant accordé par la mutuelle, en euros (ex. 189,90) ; null s'il est illisible ou absent."),
  date_validite: z.string().nullable().describe("La date de fin de validité de l'accord (JJ/MM/AAAA) ; null si elle n'est pas écrite."),
  observation: z.string().describe("Une phrase courte pour la conversation du dossier : ce qui a été relevé."),
});
const SYSTEM_ACCORD = "Tu es Miya, l'assistante d'un magasin d'optique. On te donne l'accord de prise en charge (tiers payant) d'un dossier. " +
  "Relève seulement le n° de l'accord, le montant accordé par la mutuelle et la date de fin de validité de l'accord. " +
  "N'invente rien : une valeur illisible ou absente reste vide (null). Aucune autre information, aucune réponse à préparer.";

/**
 * L'accord lu par Miya pour ses valeurs (n°, montant accordé, fin de validité), notées dans la fiche du dossier si les
 * champs existent (règles habituelles : une saisie de l'opticien est respectée comme pour toute lecture). LECTURE
 * SEULE : aucune mission, aucune tâche, aucun autre champ, le document n'est ni recopié ni renommé. true : lu ; false :
 * illisible ; exception : panne passagère (relu plus tard).
 */
async function lireAccord(db: SupabaseClient, ownerId: string, dossierId: string, documentId: string): Promise<boolean> {
  const [{ data: doc }, { data: dossier }] = await Promise.all([
    db.from("documents").select("id, nom, type, chemin, created_at").eq("id", documentId).eq("owner_id", ownerId).eq("dossier_id", dossierId).maybeSingle(),
    db.from("dossiers").select("titre").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle(),
  ]);
  if (!doc || !dossier || !LISIBLES.includes(String(doc.type))) return false;
  const lus = await documentsDuDossier(db, [doc as { id: string; nom: string; type: string; chemin: string; created_at: string }]);
  if (!lus.fichiers.length) return false;
  const client = clientDuTitre(String(dossier.titre ?? "")) || String(dossier.titre ?? "");
  const sortie = await appelerClaude({
    system: SYSTEM_ACCORD, schema: SCHEMA_ACCORD, effort: "low", fichiers: lus.fichiers,
    suivi: { ownerId, route: "pieces_a_deposer", categorie: "simple" },
    texte: `Client du dossier : ${client || "inconnu"}. Que dit cet accord ?`,
  });
  if (!sortie.est_un_accord) return false;
  const appris: ChampAppris[] = CLES_ACCORD.flatMap((cle) => (sortie[cle] ? [{ champ: cle, valeur: String(sortie[cle]) }] : []));
  const liste = (await champsActifs(db).catch(() => [])).filter((c) => (CLES_ACCORD as readonly string[]).includes(c.cle));
  const documents = lus.fichiers.map((x) => ({ nom: x.nom, le: x.arriveLe || new Date().toISOString() }));
  const ecriture = appris.length && liste.length
    ? await ecrireSurChampsRelus(db, ownerId, dossierId, (champs) => {
      const lu = champsAppris(champs, liste, appris, "dans le document", { documents });
      return { maj: Object.keys(lu.ecrire).length ? { champs: lu.champs } : null, resultat: lu.notes };
    })
    : null;
  const notes = ecriture?.ok ? ecriture.resultat ?? [] : [];
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
    texte: [`J’ai lu l’accord « ${String(doc.nom)} » : ${sortie.observation}`.trim(), ...notes].filter(Boolean).join("\n") });
  await inscrireUtilisation(db, ownerId, documentId, utilisation("lu", { missionTitre: TITRE_LECTURE_ACCORD })).catch(() => false);
  return true;
}

/** La demande faite à l'assistant pour un accord (« relire », app/espace/facturer-plateformes/actions.ts). */
export const TEXTE_LECTURE_ACCORD = "Accord de prise en charge (tiers payant) de ce dossier. Relève dans la fiche du dossier (champs_dossier) : le n° de l'accord (numero_pec), " +
  "le montant accordé par la mutuelle (montant_accorde), la date de fin de validité de l'accord (date_validite), la plateforme et la mutuelle si elles sont écrites. " +
  "N'invente rien : une valeur illisible reste vide. Aucune réponse à préparer.";
