// « À facturer sur les plateformes » : Miya prépare les pièces en arrière-plan (jamais pendant l'affichage de la page).
// Pour chaque ligne du magasin : l'accord pas encore lu est lu une fois (assistant « Traiter un email ou un courrier »,
// comme « relire ») ; un document douteux est lu une fois et nommé s'il est la pièce ; une pièce absente est cherchée
// dans le logiciel du magasin par une mission robot en LECTURE SEULE (une à la fois par dossier, jamais deux fois pour
// le même manque). Ce qui est fait est noté sur la facture (details.lectures_pieces, details.recherche_pieces).
// Appelée après l'affichage de la page (after), par le passage horaire (app/api/cron) et par « chercher à nouveau ».
// Toujours limitée au magasin `ownerId` ; un passage sans magasin (cron) traite chaque magasin à part.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { appelerClaude, executerAgent } from "./agents/run";
import { documentsDuDossier, LISIBLES } from "./agents/commentaire";
import { clientDuTitre, jourParis, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { inscrireUtilisation, lireContexteNom, renommerDocument } from "./documents-rangement";
import { utilisation } from "./utilisations-document";
import { typeDuNom, type GenreDocument, type SujetNom } from "./nom-document";
import { creerMission } from "./missions";
import { lireChaine } from "./facturer-chaine-serveur";
import type { LigneChaine } from "./facturer-chaine";
import {
  aLireMaintenant, avecLecture, avecRecherche, instructionsRecherche, LECTURES_PAR_PASSAGE, lecturePropre, lireLectures, lireRecherche,
  nomAvecSigne, ouChercher, pieceReconnue, piecesAChercher, rechercheEnCours, rechercheFinie, RECHERCHES_PAR_PASSAGE, TITRE_LECTURE_PIECES,
  titreRecherche, TYPE_RECHERCHE_PIECES, type LecturePiece, type PieceAttendueLecture,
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
  "N'invente rien : une valeur illisible reste vide (null), un équipement non écrit est « inconnu ». meme_client : le document est-il au nom du client indiqué " +
  "(ou d'un bénéficiaire de son dossier) ? null si aucun nom n'est lisible.";

/** Lit un document douteux (une seule fois) : ce qu'il est, d'après Miya ; null si le fichier ne se lit pas. */
async function lireDocument(db: SupabaseClient, ownerId: string, doc: { id: string; nom: string; type: string; chemin: string; created_at?: string | null },
  o: { client: string; libelle: string; attendu: PieceAttendueLecture }): Promise<LecturePiece | null> {
  if (!LISIBLES.includes(doc.type)) return null;
  const lus = await documentsDuDossier(db, [doc]);
  if (!lus.fichiers.length) return null;
  const r = await appelerClaude({
    system: SYSTEM_LECTURE, schema: SCHEMA_LECTURE, effort: "low", fichiers: lus.fichiers,
    suivi: { ownerId, route: "pieces_a_deposer", categorie: "simple" },
    texte: `Client du dossier : ${o.client || "inconnu"}. Pièce attendue pour le dépôt : ${o.libelle}` +
      `${o.attendu.numeros?.length ? ` (facture n° ${o.attendu.numeros.join(" ou ")})` : ""}. Que contient ce document ?`,
  });
  return lecturePropre(r);
}

/** Le genre du nom (lib/nom-document.ts) d'une pièce reconnue. */
const GENRE_DU_NOM: Partial<Record<LecturePiece["genre"], GenreDocument>> = {
  accord_pec: "accord_pec", refus_pec: "refus_pec", demande_pec: "demande_pec", facture: "facture", ordonnance: "ordonnance", devis: "devis",
  devis_signe: "devis_signe", carte_mutuelle: "carte_mutuelle", attestation_vitale: "attestation_vitale", bon_commande: "bon_commande",
};

/**
 * Un document douteux reconnu comme la pièce : renommé selon la règle des noms (« NOM PRENOM FACTURE 5419 LUNETTES
 * 2026.pdf »), avec son genre ; « SIGNE » ajouté quand la pièce doit être signée et qu'elle l'est.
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
 * « chercher à nouveau » (toutes les pièces encore absentes de cette ligne, même déjà cherchées) ; `lectures` false :
 * aucune lecture de document (seulement la recherche).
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
  const statuts: Record<string, string> = Object.fromEntries(prep.missions.map((m) => [m.id, m.statut]));
  const lignes: (LigneChaine & { portailBloc: string })[] = chaine.blocs.flatMap((b) => b.lignes.map((l) => ({ ...l, portailBloc: b.inconnu ? l.portail : b.portail })))
    .filter((l) => !o.factureId || l.factureId === o.factureId);
  const lecture = prep.lecture && o.lectures !== false && !!process.env.ANTHROPIC_API_KEY;
  // Les dossiers où une recherche tourne déjà : une seule à la fois par dossier
  const enCours = new Set(prep.missions.filter((m) => rechercheEnCours(m.statut)).map((m) => m.dossier_id));
  let lectures = 0;

  for (const l of lignes) {
    // Ce qui est noté sur la facture, relu au moment de décider
    const { data: f } = await db.from("factures").select("details, numero").eq("id", l.factureId).eq("owner_id", ownerId).maybeSingle();
    if (!f) continue;
    const notees = lireLectures(f.details);

    // 1. Recherche finie : chaque pièce cherchée et toujours absente est notée introuvable (ou pas cherchée)
    const absentes = new Set(l.preparation.manques.map((m) => m.cle));
    if (await patcherDetails(db, ownerId, l.factureId, (d) => rechercheFinie(d, { missions: statuts, absentes, le }))) r.finies++;

    // 2. L'accord pas encore lu : lu une fois (comme « relire »), sinon « Accord illisible »
    const accordId = l.preparation.accordALire;
    if (lecture && accordId && lectures < LECTURES_PAR_PASSAGE && aLireMaintenant(notees[accordId], maintenant)) {
      if (!await patcherDetails(db, ownerId, l.factureId, (d) => avecLecture(d, accordId, { le, ok: false, quoi: "accord", en_cours: true }))) continue;
      lectures++;
      const ok = await lireAccord(db, ownerId, l.dossierId, accordId).catch(() => false);
      await patcherDetails(db, ownerId, l.factureId, (d) => avecLecture(d, accordId, { le: new Date().toISOString(), ok, quoi: "accord" }));
      r.accords++;
    }

    // 3. Les documents douteux : lus une fois ; la pièce reconnue est nommée, sinon elle n'est pas comptée
    for (const a of l.preparation.aLire) {
      if (!lecture || lectures >= LECTURES_PAR_PASSAGE || !aLireMaintenant(notees[a.documentId], maintenant)) continue;
      if (!await patcherDetails(db, ownerId, l.factureId, (d) => avecLecture(d, a.documentId, { le, ok: false, quoi: "piece", en_cours: true }))) continue;
      lectures++;
      const { data: doc } = await db.from("documents").select("id, nom, type, chemin, created_at")
        .eq("id", a.documentId).eq("owner_id", ownerId).eq("dossier_id", l.dossierId).maybeSingle();
      const lu = doc ? await lireDocument(db, ownerId, doc as { id: string; nom: string; type: string; chemin: string; created_at: string },
        { client: l.client, libelle: a.libelle, attendu: a.attendu }).catch(() => null) : null;
      const reconnue = lu ? pieceReconnue(lu, a.attendu) : null;
      if (doc && reconnue) await nommerPiece(db, ownerId, l.dossierId, doc as { id: string; nom: string }, reconnue, a.attendu).catch(() => null);
      await patcherDetails(db, ownerId, l.factureId, (d) => avecLecture(d, a.documentId, { le: new Date().toISOString(), ok: !!lu, quoi: "piece", ...(lu ? { lu } : {}) }));
      // Lu par Miya, pour quoi faire : une seule lecture par document, même pour une autre facture du dossier
      if (doc && lu) await inscrireUtilisation(db, ownerId, a.documentId, utilisation("lu", { missionTitre: TITRE_LECTURE_PIECES })).catch(() => false);
      if (doc) {
        const quoi = reconnue ? `c’est bien ${a.libelle.toLowerCase()}, rangée sous son nom` : lu ? `ce n’est pas ${a.libelle.toLowerCase()}` : "je n’ai pas pu le lire";
        await db.from("observations").insert({ owner_id: ownerId, dossier_id: l.dossierId, auteur: "ia", agent_id: "robot",
          texte: `J’ai lu « ${(doc as { nom: string }).nom} » pour le dépôt sur ${l.portailBloc} : ${quoi}.` });
      }
      r.documents++;
    }

    // 4. Les pièces absentes : une mission de recherche dans le logiciel, en lecture seule (jamais deux pour le même manque)
    if (!prep.logiciel || r.recherches >= RECHERCHES_PAR_PASSAGE) continue;
    const manques = l.preparation.manques.map(({ etat: _e, ...p }) => p);
    const aChercher = piecesAChercher(manques, { recherche: lireRecherche(f.details), missionEnCours: enCours.has(l.dossierId), logiciel: prep.logiciel, relancer: !!o.relancer });
    // Un document douteux encore à lire : la recherche attend sa lecture (il est peut-être la pièce)
    if (!aChercher.length || (l.preparation.aLire.length && lecture)) continue;
    const missionId = await creerMission(db, ownerId, {
      type: TYPE_RECHERCHE_PIECES, titre: titreRecherche(l.portailBloc, l.client),
      instructions: instructionsRecherche({ client: l.client, naissance: l.naissance || null, numeroFacture: String(f.numero ?? l.numero), dateFacture: l.dateFacture || null,
        portail: l.portailBloc, logiciel: prep.logiciel, pieces: aChercher }),
      donnees: { facture_id: l.factureId, pieces: aChercher, portail: l.portailBloc, logiciel: prep.logiciel, lecture_seule: true, ou: ouChercher(prep.logiciel) },
      dossierId: l.dossierId, acces: "logiciel", indiceAcces: null, autonomie: "totale",
    }).catch(() => null);
    enCours.add(l.dossierId);
    await patcherDetails(db, ownerId, l.factureId, (d) => {
      const suite = avecRecherche(d, { pieces: aChercher, missionId, logiciel: prep.logiciel!, le });
      // Mission pas créée (accès refusé, erreur) : la pièce est dite « pas cherchée », « chercher à nouveau » relance
      if (missionId) return suite;
      const rp = objet(suite.recherche_pieces);
      const cherchees = objet(rp.cherchees);
      for (const p of aChercher) cherchees[p.cle] = { ...objet(cherchees[p.cle]), fin: le, resultat: "echec" };
      return { ...suite, recherche_pieces: { ...rp, cherchees } };
    });
    if (missionId) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: l.dossierId, auteur: "ia", agent_id: "robot",
        texte: `Je cherche ${aChercher.map((p) => p.libelle.toLowerCase()).join(", ")} dans ${prep.logiciel} pour le dépôt sur ${l.portailBloc} (lecture seule : rien n’est modifié dans le logiciel).` });
      r.recherches++;
    }
  }
  return r;
}

/** L'accord lu par l'assistant « Traiter un email ou un courrier » (il note n°, montant et fin de validité dans la fiche). */
async function lireAccord(db: SupabaseClient, ownerId: string, dossierId: string, documentId: string): Promise<boolean> {
  const [{ data: doc }, { data: dossier }] = await Promise.all([
    db.from("documents").select("id, nom, type, chemin, created_at").eq("id", documentId).eq("owner_id", ownerId).eq("dossier_id", dossierId).maybeSingle(),
    db.from("dossiers").select("titre").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle(),
  ]);
  if (!doc || !dossier || !LISIBLES.includes(String(doc.type))) return false;
  const lus = await documentsDuDossier(db, [doc as { id: string; nom: string; type: string; chemin: string; created_at: string }]);
  if (!lus.fichiers.length) return false;
  const r = await executerAgent(db, ownerId, "courrier", {
    client: clientDuTitre(String(dossier.titre ?? "")) || String(dossier.titre ?? ""),
    texte: TEXTE_LECTURE_ACCORD,
  }, lus.fichiers, { dossierId, conserver: false, documentsLus: lus.ids });
  return r.ok;
}

/** La demande faite à l'assistant pour un accord (la même que « relire », app/espace/facturer-plateformes/actions.ts). */
export const TEXTE_LECTURE_ACCORD = "Accord de prise en charge (tiers payant) de ce dossier. Relève dans la fiche du dossier (champs_dossier) : le n° de l'accord (numero_pec), " +
  "le montant accordé par la mutuelle (montant_accorde), la date de fin de validité de l'accord (date_validite), la plateforme et la mutuelle si elles sont écrites. " +
  "N'invente rien : une valeur illisible reste vide. Aucune réponse à préparer.";
