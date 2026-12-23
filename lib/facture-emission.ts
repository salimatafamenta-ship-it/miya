// Une facture préparée par Miya n'est « émise » qu'une fois créée dans le logiciel du magasin (cahier : « Un accord ne
// vaut ni commande, ni facture »). Elle naît en brouillon (lib/missions.ts, bloc facturation) ; elle passe « émise »
// quand la mission « Facturer et télétransmettre » est terminée avec le numéro attribué par le logiciel.
// confirmerFacturesEmises le fait : le robot à jour l'appelle dès la fin de la mission de facturation, pour son dossier
// et son magasin (lib/facture-fin-mission.ts ; le robot du 7 décembre ne le fait pas) ; le site l'appelle aussi, en
// secours, à l'ouverture du dossier et de « À facturer sur les plateformes », et à chaque passage de app/api/cron.
// Sans numéro du logiciel, l'opticien confirme lui-même la facture depuis la fiche du dossier
// (app/espace/dossiers/[id]/facture-actions.ts).
// Testé dans tests/facture-emission.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { numeroValable } from "./robot-resultat";
import { numeroDuResultat } from "./numero-resultat";
import { completerMontantsFactures, controlerFacturesSaisies, ETAPES_AVANT_FACTURE, plateformeAFacturer, retrouverFacturesLogiciel, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { accordPropose, donneesAvecReglePortail, ficheIdDeRegle, idsHorsPortail, instructionsAvecFacturationPortail, portailSansRobot, regleFacturationPortail, type ReglePortail } from "./facturation-portail";
import { chargerFacturationPortail } from "./cartes-plateformes";
import { nomsDuDossier, type PecMission } from "./contexte-dossier";
import { classerFacturesPortail } from "./classement-portail-passage";

/** Étapes du dossier qui précèdent la facture : seules celles-ci passent à « Facturé · attente paiement ». */
export { ETAPES_AVANT_FACTURE };

import { FACTURE_PREPAREE } from "./fiche-dossier";
export { FACTURE_PREPAREE };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();

/**
 * Numéro de facture du logiciel, lu dans le compte rendu de la mission : d'abord `resultat.numero_facture` (robot
 * actuel), puis `resultat.numero` (champ de terminer_mission des deux robots, seul rendu par l'ancien). Un numéro vide,
 * une formule d'attente ou la simple recopie de la référence Miya ne prouvent pas que le logiciel a créé la facture.
 */
export function numeroFactureLogiciel(resultat: unknown, numeroMiya: string): string | null {
  const r = objet(resultat);
  if (r.succes === false) return null;
  const n = numeroDuResultat(resultat, "numero_facture")?.numero ?? null;
  if (!n) return null;
  return compact(n) === compact(numeroMiya) ? null : n;
}

export type FactureBrouillon = {
  id: string; owner_id?: string | null; numero: string; dossier_id: string | null;
  date_emission?: string | null; echeance?: string | null; details?: unknown;
};
export type MissionFacturation = {
  id: string; owner_id?: string | null; dossier_id: string | null; statut: string;
  /** `donnees.numero` : la référence Miya de la facture. */
  numero: string | null; resultat?: unknown;
};
export type Emission = {
  id: string; owner_id: string | null; dossier_id: string | null; numero: string; numeroLogiciel: string;
  /** Mission qui a donné le numéro, ou null quand l'opticien a confirmé lui-même la facture. */
  missionId: string | null;
  maj: { statut: "emise"; date_emission: string; echeance: string | null; details: Record<string, unknown> };
};

const JOUR = 86_400_000;
const decaler = (date: string, jours: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + jours * JOUR).toISOString().slice(0, 10);

/**
 * La mise à jour qui émet une facture brouillon. Le numéro du logiciel et la date sont ajoutés à `details` (rien n'est
 * retiré). Pas de suivi du paiement avant l'envoi (demande du 23/12) : une facture dont l'envoi à la mutuelle est noté
 * « à faire » (`details.envoi_mutuelle = "a_faire"`, plateforme où l'opticien facture lui-même) n'a pas d'échéance ; le
 * délai et les relances partiront de « Facturé sur … » ou de « Envoyée à la mutuelle ». Une facture préparée par Miya
 * dont rien ne dit l'envoi (« Facturer et télétransmettre » : la mission la crée et la télétransmet dans le logiciel)
 * garde l'échéance d'avant, avec le même délai compté à partir du jour de l'émission, comme avant ce réglage.
 */
export function emissionDe(f: FactureBrouillon, numeroLogiciel: string, aujourdhui: string, missionId: string | null): Emission {
  const delai = f.date_emission && f.echeance
    ? Math.round((new Date(`${f.echeance}T00:00:00Z`).getTime() - new Date(`${f.date_emission}T00:00:00Z`).getTime()) / JOUR)
    : null;
  const d = objet(f.details);
  // Envoi à la mutuelle noté « à faire » : ni échéance, ni retard, ni relance avant l'envoi
  const nonEnvoyee = d.envoi_mutuelle === "a_faire";
  // Plateforme où l'opticien facture lui-même : la date de délivrance est celle de la facture quand rien d'autre n'a été relevé
  const portail = d.transmission === TRANSMISSION_PORTAIL_OPTICIEN && d.envoi_mutuelle === "a_faire";
  const delivrance = portail && !(typeof objet(d.portail).date_delivrance === "string" && (objet(d.portail).date_delivrance as string).trim());
  return {
    id: f.id, owner_id: f.owner_id ?? null, dossier_id: f.dossier_id, numero: f.numero, numeroLogiciel, missionId,
    maj: {
      statut: "emise", date_emission: aujourdhui,
      echeance: nonEnvoyee ? null : delai != null && Number.isFinite(delai) ? decaler(aujourdhui, Math.max(0, delai)) : f.echeance ?? null,
      details: { ...d, numero_logiciel: numeroLogiciel, emise_le: aujourdhui,
        ...(missionId ? { mission_facturation: missionId } : { confirmee_par: "opticien" }),
        ...(delivrance ? { portail: { ...objet(d.portail), date_delivrance: aujourdhui } } : {}) },
    },
  };
}

/**
 * Les `details` d'une facture préparée par Miya pour un dossier dont la plateforme est réglée « L'opticien facture
 * lui-même sur le portail » : la facture attendra l'étape 2 (« Facturé sur <Plateforme> ») et entrera dans la liste
 * « À facturer sur les plateformes ». N° d'accord : celui de la demande du dossier ; montant : la part mutuelle prévue ;
 * date de délivrance : celle de l'émission (vide tant que la facture n'est pas émise). Sans règle : inchangés.
 */
export function detailsAvecPortail(details: Record<string, unknown>, regle: ReglePortail | null, accord: string, emiseLe: string | null,
  /** La fiche de La norme qui a donné la règle (ficheIdDeRegle) : la liste rattache la facture à cette fiche. */ ficheId: string | null = null): Record<string, unknown> {
  if (!regle) return details;
  const part = Number(details.part_mutuelle);
  return { ...details, envoi_mutuelle: "a_faire", transmission: TRANSMISSION_PORTAIL_OPTICIEN,
    portail: { plateforme: regle.plateforme, accord, date_delivrance: emiseLe ?? "", montant: Number.isFinite(part) && part > 0 ? part : null,
      ...(ficheId ? { fiche_id: ficheId } : {}) } };
}

/**
 * L'opticien confirme lui-même une facture préparée (mission terminée sans numéro, en échec, ou facture créée à la
 * main) : il donne le numéro attribué par le logiciel, qui ne peut être ni vide ni la référence Miya.
 */
export function emissionParOpticien(f: FactureBrouillon, saisi: string, aujourdhui: string): Emission | { erreur: string } {
  const numero = numeroValable(saisi);
  if (!numero) return { erreur: "Indiquez le numéro de la facture tel qu'il apparaît dans le logiciel du magasin (au moins 3 caractères, dont un chiffre)." };
  if (compact(numero) === compact(f.numero)) return { erreur: `${f.numero} est la référence de Miya : indiquez le numéro que le logiciel a attribué à la facture.` };
  return emissionDe(f, numero, aujourdhui, null);
}

/** Factures brouillon que le logiciel a confirmées (mission terminée avec un numéro du logiciel). */
export function facturesAEmettre(factures: readonly FactureBrouillon[], missions: readonly MissionFacturation[], aujourdhui: string): Emission[] {
  const sortie: Emission[] = [];
  for (const f of factures) {
    if (!f.dossier_id) continue;
    const confirmee = missions.find((m) => m.statut === "terminee" && m.numero === f.numero && m.dossier_id === f.dossier_id
      && (!m.owner_id || !f.owner_id || m.owner_id === f.owner_id) && numeroFactureLogiciel(m.resultat, f.numero));
    if (!confirmee) continue;
    sortie.push(emissionDe(f, numeroFactureLogiciel(confirmee.resultat, f.numero) as string, aujourdhui, confirmee.id));
  }
  return sortie;
}

/**
 * Applique une émission : la facture (seulement si elle est encore en brouillon, dans le magasin `proprietaire`),
 * puis le dossier « Facturé · attente paiement » s'il n'est pas déjà plus loin, et une note dans le dossier.
 * Rend false si la facture n'était plus en brouillon (déjà émise par un autre passage).
 */
export async function appliquerEmission(db: SupabaseClient, e: Emission, proprietaire: string): Promise<boolean> {
  const { data: maj } = await db.from("factures").update(e.maj)
    .eq("id", e.id).eq("owner_id", proprietaire).eq("statut", "brouillon").select("id");
  if (!maj?.length) return false;
  if (!e.dossier_id) return true;
  await db.from("dossiers").update({ etape: "facture" })
    .eq("id", e.dossier_id).eq("owner_id", proprietaire).in("etape", ETAPES_AVANT_FACTURE);
  const aFacturerSur = plateformeAFacturer({ statut: "emise", details: e.maj.details });
  await db.from("observations").insert({
    owner_id: proprietaire, dossier_id: e.dossier_id, auteur: "ia", agent_id: "robot",
    texte: (e.missionId
      ? `Facture ${e.numero} créée dans le logiciel du magasin (n° ${e.numeroLogiciel}) : elle est maintenant émise.`
      : `Facture ${e.numero} confirmée par l'opticien dans le logiciel du magasin (n° ${e.numeroLogiciel}) : elle est maintenant émise.`)
      + (aFacturerSur ? ` À facturer par vous sur ${aFacturerSur} (liste « À facturer sur les plateformes »).` : ""),
  });
  return true;
}

/**
 * Passe « émise » les factures brouillon dont la mission de facturation est terminée avec un numéro du logiciel, puis
 * enregistre les factures que le robot a faites dans le logiciel sans facture préparée (retrouverFacturesLogiciel), puis
 * complète les factures « Montant à compléter » dont les montants sont maintenant connus (completerMontantsFactures), et
 * contrôle les factures enregistrées par l'opticien avec leur montant (controlerFacturesSaisies), et classe dans « À
 * facturer sur les plateformes » celles que l'opticien doit déposer lui-même (classerFacturesPortail).
 * Une seule fois par facture : la mise à jour ne vise que les factures encore en brouillon (ou encore à compléter).
 * `ownerId` nul : tous les magasins (client administrateur du passage quotidien) ; chaque écriture reste limitée au
 * magasin de la facture. Les brouillons les plus récents passent d'abord (200 au plus par passage).
 */
export async function confirmerFacturesEmises(db: SupabaseClient, ownerId: string | null, dossierId?: string | null): Promise<number> {
  const emises = await emettreBrouillons(db, ownerId, dossierId);
  // Facture faite par le robot dans le logiciel sans facture préparée par Miya (mission de facturation arrêtée avec
  // son numéro) : elle est enregistrée telle quelle (lib/facture-logiciel.ts). Une erreur ici n'arrête pas le reste.
  const retrouvees = await retrouverFacturesLogiciel(db, ownerId, dossierId).catch(() => 0);
  // Montant à compléter : lu sur la facture par la mission, ou repris de la fiche du dossier (lib/montants-facture.ts)
  const completees = await completerMontantsFactures(db, ownerId, dossierId).catch(() => 0);
  // Factures enregistrées par l'opticien avec leur montant : part Sécu et reste à charge restés à 0 repris de la fiche
  // quand elle dit le même total et la même part mutuelle, sinon un écart à vérifier (jamais le total ni la part saisis)
  const controlees = await controlerFacturesSaisies(db, ownerId, dossierId).catch(() => 0);
  // Classement « À facturer sur les plateformes » de toute facture du logiciel que l'opticien doit déposer lui-même
  // (seulement : fiche « L'opticien facture lui-même sur le portail », ou portail sans robots), échéance retirée avant
  // l'envoi, puis vérification que la facture est réellement dans la liste (lib/classement-portail-passage.ts). Jamais
  // pour un arrêt de mission ni une facture « préparée sans envoyer » : celles-là restent à Miya (précision du 23/12).
  const classees = await classerFacturesPortail(db, ownerId, dossierId).catch(() => 0);
  return emises + retrouvees + completees + controlees + classees;
}

async function emettreBrouillons(db: SupabaseClient, ownerId: string | null, dossierId?: string | null): Promise<number> {
  let qf = db.from("factures").select("id, owner_id, numero, dossier_id, date_emission, echeance, details")
    .eq("statut", "brouillon").not("dossier_id", "is", null);
  if (ownerId) qf = qf.eq("owner_id", ownerId);
  if (dossierId) qf = qf.eq("dossier_id", dossierId);
  const { data: factures, error } = await qf.order("created_at", { ascending: false }).limit(200);
  if (error || !factures?.length) return 0;
  const dossiers = [...new Set(factures.map((f) => f.dossier_id as string))];
  let qm = db.from("missions").select("id, owner_id, dossier_id, statut, resultat, numero:donnees->>numero")
    .eq("type", "facturer_logiciel").eq("statut", "terminee").in("dossier_id", dossiers);
  if (ownerId) qm = qm.eq("owner_id", ownerId);
  const { data: missions } = await qm;
  const aEmettre = facturesAEmettre(factures as FactureBrouillon[], (missions ?? []) as MissionFacturation[], new Date().toISOString().slice(0, 10));
  let emises = 0;
  for (const e of aEmettre) {
    const proprietaire = e.owner_id ?? ownerId;
    if (proprietaire && await appliquerEmission(db, e, proprietaire)) emises++;
  }
  return emises;
}

/**
 * Consigne et règle « Qui facture sur le portail » ajoutées à une mission pas encore commencée, du magasin `ownerId`.
 * Portail d'une mutuelle qui n'accepte pas les robots (Ociane Matmut) : il est aussi retiré des sites de la mission
 * (jamais le logiciel ni la messagerie ; lecture des accès impossible : les sites restent, la consigne le protège).
 */
async function ajouterReglePortail(db: SupabaseClient, ownerId: string, missionId: string, regle: ReglePortail): Promise<void> {
  const PAS_COMMENCEE = ["a_valider", "en_attente"];
  const { data: m } = await db.from("missions").select("instructions, donnees, statut, autres_acces_ids").eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (!m || !PAS_COMMENCEE.includes(m.statut as string)) return;
  let sites: { autres_acces_ids: string[] } | Record<string, never> = {};
  const avant = Array.isArray(m.autres_acces_ids) ? (m.autres_acces_ids as string[]) : [];
  if (portailSansRobot(regle) && avant.length) {
    const { data: acces, error } = await db.from("acces").select("id, nom, type, url").eq("owner_id", ownerId).in("id", avant);
    if (!error && Array.isArray(acces)) {
      const apres = idsHorsPortail(avant, acces as { id: string; nom: string | null; type: string | null; url: string | null }[], regle);
      if (apres.length !== avant.length) sites = { autres_acces_ids: apres };
    }
  }
  await db.from("missions").update({
    instructions: instructionsAvecFacturationPortail(m.instructions as string | null, regle),
    donnees: donneesAvecReglePortail(m.donnees, regle) ?? m.donnees,
    ...sites,
  }).eq("id", missionId).eq("owner_id", ownerId).in("statut", PAS_COMMENCEE);
}

/** Statuts d'une mission de facturation qui n'avance plus : l'opticien peut alors confirmer la facture lui-même. */
export const MISSIONS_ARRETEES = ["terminee", "echec", "annulee"];

/**
 * La facture préparée qui empêche d'en créer une seconde pour le dossier : un brouillon dont la mission « Facturer et
 * télétransmettre » existe encore (non annulée). Un brouillon sans mission n'attend rien et ne bloque pas.
 */
export function factureEnAttente(
  brouillons: readonly { numero: string }[], missions: readonly { statut: string; numero: string | null }[],
): { numero: string; statutMission: string } | null {
  for (const b of brouillons) {
    const m = missions.find((x) => x.numero === b.numero && x.statut !== "annulee");
    if (m) return { numero: b.numero, statutMission: m.statut };
  }
  return null;
}

/**
 * Refus d'une nouvelle facture pour un dossier qui a déjà une facture émise (ni brouillon, ni annulée), avec ou sans
 * tiers payant. Une facture refaite dans le logiciel s'enregistre par « Facture déjà faite dans le logiciel ».
 */
export const MESSAGE_FACTURE_EMISE = "Une facture a déjà été émise pour ce dossier. Vérifiez son état dans Miya Finance.";

/** Ce que Miya écrit dans le dossier quand une facture préparée attend encore et qu'aucune autre n'est créée. */
export function messageFactureEnAttente(numero: string, statutMission: string): string {
  const debut = `${FACTURE_PREPAREE} : la facture ${numero} n'a pas encore le numéro du logiciel, aucune nouvelle facture n'a été créée.`;
  if (statutMission === "terminee") {
    return `${debut} La mission « Facturer et télétransmettre » s'est terminée sans ce numéro : vérifiez la facture dans le logiciel du magasin, puis indiquez son numéro dans l'onglet « Facturation et paiements » du dossier.`;
  }
  if (statutMission === "echec") {
    return `${debut} La mission « Facturer et télétransmettre » a échoué : relancez-la depuis la page Missions, ou, si vous avez créé la facture vous-même, indiquez son numéro dans l'onglet « Facturation et paiements » du dossier.`;
  }
  return `${debut} La mission « Facturer et télétransmettre » est en cours : la facture sera émise quand le logiciel lui aura donné son numéro.`;
}

/**
 * Vente sans tiers payant dont les garanties sont vérifiées (`champs.vente.garanties`) : la base exige que sa facture
 * soit émise avant la mission (déclencheur verifier_mission_vente, migration 20261227_vente_protections) et contrôle
 * elle-même les montants. Ces dossiers gardent donc l'émission immédiate d'avant.
 */
export function venteAvecGaranties(champs: unknown): boolean {
  const g = objet(objet(champs).vente).garanties;
  return g !== undefined && g !== null;
}

/**
 * Prépare la facture d'un dossier puis lance sa mission (`lancer`, qui rend l'identifiant de la mission ou null).
 * - Une facture préparée attend encore sa mission : rien n'est créé, l'opticien est prévenu dans le dossier.
 * - Sinon la facture est créée en brouillon ; si aucune mission ne part (« Je m'en occupe », accès au logiciel
 *   manquant…), le brouillon est retiré : personne ne lui donnerait jamais son numéro du logiciel.
 * - Vente avec garanties vérifiées : facture émise et dossier « Facturé » tout de suite, comme avant.
 */
export async function preparerFacture(db: SupabaseClient, ownerId: string, p: {
  dossierId: string | null; client: string; donnees: Record<string, unknown>;
}, lancer: (numero: string) => Promise<string | null>): Promise<string | null> {
  const { dossierId, donnees: o } = p;
  let garanties = false;
  // Plateforme du dossier réglée « L'opticien facture lui-même sur le portail » (La norme) : règle et n° d'accord
  let portail: ReglePortail | null = null;
  let accord = "";
  let ficheId: string | null = null;
  if (dossierId) {
    const [{ data: brouillons }, { data: missions }, { data: dossier }, { data: pecs }, emises] = await Promise.all([
      db.from("factures").select("numero").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("statut", "brouillon"),
      db.from("missions").select("statut, numero:donnees->>numero").eq("owner_id", ownerId).eq("dossier_id", dossierId)
        .eq("type", "facturer_logiciel").neq("statut", "annulee"),
      db.from("dossiers").select("champs").eq("owner_id", ownerId).eq("id", dossierId).maybeSingle(),
      db.from("prises_en_charge").select("organisme, plateforme, numero_pec, statut, created_at").eq("owner_id", ownerId).eq("dossier_id", dossierId)
        .order("created_at", { ascending: false }).limit(20),
      db.from("factures").select("numero, statut").eq("owner_id", ownerId).eq("dossier_id", dossierId).not("statut", "in", "(brouillon,annulee)"),
    ]);
    const attente = factureEnAttente((brouillons ?? []) as { numero: string }[], (missions ?? []) as { statut: string; numero: string | null }[]);
    if (attente) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
        texte: messageFactureEnAttente(attente.numero, attente.statutMission) });
      return null;
    }
    // Une facture déjà émise : ni seconde facture ni seconde mission « Facturer et télétransmettre » (lecture en échec :
    // rien n'est créé non plus, jamais de facture à l'aveugle)
    const dejaEmise = ((emises.data ?? []) as { numero?: string | null }[])[0];
    if (emises.error || dejaEmise) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
        texte: emises.error ? "Je n'ai pas pu vérifier si ce dossier a déjà une facture : aucune nouvelle facture n'a été préparée. Réessayez dans un instant."
          : `${MESSAGE_FACTURE_EMISE.replace("pour ce dossier", `pour ce dossier${dejaEmise?.numero ? ` (n° ${dejaEmise.numero})` : ""}`)} Aucune nouvelle facture n'a été préparée.` });
      return null;
    }
    garanties = venteAvecGaranties(dossier?.champs);
    if (dossier) {
      const cartes = await chargerFacturationPortail(db);
      portail = regleFacturationPortail(nomsDuDossier(dossier.champs, ((pecs ?? [])[0] as PecMission | undefined) ?? null), cartes ?? []);
      if (portail) accord = accordPropose((pecs ?? []) as Parameters<typeof accordPropose>[0], portail.plateforme);
      ficheId = ficheIdDeRegle(portail, cartes ?? []);
    }
  }
  const annee = new Date().getFullYear();
  const { count } = await db.from("factures").select("id", { count: "exact", head: true })
    .eq("owner_id", ownerId).gte("date_emission", `${annee}-01-01`);
  const numero = `F-${annee}-${String((count ?? 0) + 1).padStart(4, "0")}`;
  const echeance = new Date(Date.now() + Number(o.echeance_jours ?? 30) * JOUR).toISOString().slice(0, 10);
  const { data: facture } = await db.from("factures").insert({
    owner_id: ownerId, dossier_id: dossierId, numero, client_nom: String(o.client_nom ?? p.client),
    montant_ttc: o.total_ttc, part_secu: o.part_secu, part_mutuelle: o.part_mutuelle,
    reste_a_charge: o.reste_a_charge, echeance: portail ? null : echeance,
    details: detailsAvecPortail(o, portail, accord, garanties ? new Date().toISOString().slice(0, 10) : null, ficheId),
    statut: garanties ? "emise" : "brouillon",
  }).select("id").single();
  if (!facture) return null;

  const missionId = await lancer(numero);
  // La mission « Facturer et télétransmettre » d'un tel dossier reçoit la consigne (ne jamais facturer sur le portail)
  // et la règle (garde-fou du robot), écrites juste après sa création, tant que le robot ne l'a pas commencée
  if (portail && missionId) await ajouterReglePortail(db, ownerId, missionId, portail);
  if (garanties) {
    if (dossierId) await db.from("dossiers").update({ etape: "facture" }).eq("id", dossierId).eq("owner_id", ownerId);
  } else if (!missionId) {
    await db.from("factures").delete().eq("id", facture.id).eq("owner_id", ownerId).eq("statut", "brouillon");
    if (dossierId) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
        texte: `La facture ${numero} préparée par Miya n'a pas été gardée : aucune mission ne la créera dans le logiciel du magasin.` });
    }
  }
  // Brouillon avec sa mission : le dossier reste à son étape jusqu'au numéro du logiciel (confirmerFacturesEmises)
  return missionId;
}
