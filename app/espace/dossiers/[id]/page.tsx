import "./dossier.css";
import { Fragment } from "react";
import { SuiviVente } from "./SuiviVente";
import type { SuiviVente as EtatVente } from "@/lib/vente-suivi";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { etapesSuivies, prochaineEtape } from "@/lib/processus/suivi";
import { avancerProcessus, recalculerParcours } from "./processus-actions";
import { entrainementAutorise } from "@/lib/procedures/entrainement";
import { formulaireEtape, refusDuMagasin } from "@/lib/formulaire-etape";
import { sansEmoji } from "@/lib/affichage-texte";
import { OngletsDossier } from "./OngletsDossier";
import { SupprimerDossier } from "./SupprimerDossier";
import { SupprimerDocument } from "./SupprimerDocument";
import { UtilisationsDocument } from "./UtilisationsDocument";
import { colonneAbsente } from "@/lib/documents-rangement";
import { CadreDossier, VersOnglet } from "./CadreDossier";
import { MenuDossier } from "./MenuDossier";
import { ChangerTache } from "./ChangerTache";
import { DepartDiffere } from "./DepartDiffere";
import { PropositionTache } from "./PropositionTache";
import { AttenteLunettes } from "./AttenteLunettes";
import { ApercuConversation, FilMiya, SaisieMiya, type MessageFil } from "./ConversationDossier";
import { FiltresDocuments } from "./FiltresDocuments";
import { InfosDossier } from "./InfosDossier";
import { ChampsDossier, type ChampVu } from "./ChampsDossier";
import { champPourDossier, saisieEnPlace, saisieOpticien, valeurAffichee, valeurDeSaisie, type ChampDossier, type SectionChamp } from "@/lib/champs-dossier";
import { lireChampsDossier } from "@/lib/champs-dossier-serveur";
import { mutuellesProposees } from "@/lib/mutuelles-proposees-serveur";
import { actionDesChamps, complementsChamps, envoiDeLaFacture, lignesDemande } from "@/lib/detail-dossier";
import { CestRegle } from "./CestRegle";
import { ArrowLeft, CheckCheck, ChevronDown, Copy, CornerDownRight, CornerLeftUp, Download, FileText, FileWarning, Hand, MonitorPlay, Pause, Play, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { Tache, type TacheRow } from "@/components/Tache";
import { fermeturesMissionsReglees } from "@/lib/taches-fermeture";
import type { TacheTri } from "@/lib/taches-priorite";
import { BoutonEnvoi } from "@/components/BoutonEnvoi";
import { EnvoyerApresPreparation } from "@/components/EnvoyerApresPreparation";
import { EtatEnvoiMiya, PastilleEnvoiMiya } from "@/components/EtatEnvoiMiya";
import { relancerEnvoi } from "@/app/espace/factures/envoi-miya-actions";
import { suivreEnvoisMiya, type EtatAffiche } from "@/lib/envoi-par-miya-serveur";
import { evaluerEnvoi, lireContexteEnvoi, propsBouton, type MissionLue as MissionEnvoi } from "@/lib/envoi-apres-preparation";
import { estSansEnvoi } from "@/lib/robot-garde";
import { ListePaginee } from "@/components/ListePaginee";
import { PiecesJointes } from "@/components/PiecesJointes";
import { BoutonAide } from "@/components/BoutonAide";
import { questionDuRobot } from "@/lib/question-robot";
import { AGENTS } from "@/lib/agents/definitions";
import { etatEnvoi, LIBELLE_PREUVE } from "@/lib/statut-demande";
import {
  NON_RENSEIGNE, blocageMission, classementDossier, classerDocument, documentsManquants, echeanceDossier, etapesFacture,
  etatDuDossier, etatParcours, euro, jour, libelleReglee, lignesCommande, lignesPaires, missionReglee, phraseCourte, prochaineAction, resolutionBlocage, vuesEquipement, vuesPriseEnCharge, STATUT_PREVUE, STATUT_REGLEE, STATUTS_ARRETES,
  type Blocage, type LigneInfo, type MissionReglee,
} from "@/lib/fiche-dossier";

/** Les colonnes lues pour l'onglet Documents (genre et utilisations en plus quand la base les a). */
const COLONNES_DOCS = "id, nom, type, chemin, source, envoye_logiciel, temporaire, expire_le, created_at";
type DocumentLu = {
  id: string; nom: string; type: string; chemin: string; source: string | null; envoye_logiciel: boolean | null;
  temporaire: boolean | null; expire_le: string | null; created_at: string; genre?: string | null; utilisations?: unknown;
};

const LIBELLE_AGENT = new Map<string, string>([
  ...AGENTS.map((a): [string, string] => [a.id, a.titre]),
  ["suivi_processus", "Suivi du parcours"],
]);

// Miya peut relancer un assistant depuis un commentaire : laisser le temps à Claude
export const maxDuration = 300;
import { ETAPES, ETAPE_LIBELLE, TYPES_DOSSIER } from "@/lib/dossiers";
import { confirmerFacturesEmises, MISSIONS_ARRETEES } from "@/lib/facture-emission";
import { reporterDateDepotTapee } from "@/lib/facturer-chaine-serveur";
import { confirmerFactureDansLogiciel, enregistrerFactureDejaFaite, enregistrerFactureSansPlateforme, marquerFactureEnvoyee, marquerFactureeSurPlateforme, passerFactureSurPlateforme } from "./facture-actions";
import { FormulaireAFacturer } from "./FormulaireAFacturer";
import { dernierNumeroFacturation, envoiMutuelle, estMissionFacturation, factureNonEnvoyee, factureParPortailOpticien, jourParis, libelleEtapeDossier, libelleFactureNonEnvoyee, MONTANT_A_COMPLETER, montantACompleter, peutPasserSurPlateforme, plateformeAFacturer } from "@/lib/facture-logiciel";
import { ETAPES_FERMEES, factureAFacturerSurPortail, type FactureDuDossier } from "@/lib/dossier-clos-garde";
import { avertissementClos } from "@/lib/depot-portail";
import { accordPropose, deNom, plateformeProposee } from "@/lib/facturation-portail";
import { chargerFacturationPortail } from "@/lib/cartes-plateformes";
import { nomsDuDossier, type PecMission } from "@/lib/contexte-dossier";
import "./facture-logiciel.css";
import { DirectDossier } from "@/components/DirectDossier";
import { ajouterDocumentsDossier, ajouterTacheDossier, etatMission, missionActiveDuDossier, changerEtape, creerSousDossier, dupliquerDossier, lancerTacheMiya, majPec, relancerMission, verifierEtReprendreMission } from "../../actions";

const PEC_STATUT: Record<string, string> = {
  a_envoyer: "À envoyer", envoyee: "Envoyée", accordee: "Accordée", refusee: "Refusée",
  annulation_demandee: "Annulation demandée", annulee: "Annulée",
};
const FACTURE_STATUT: Record<string, string> = {
  brouillon: "Brouillon", emise: "À payer", envoyee: "Envoyée", payee_partiel: "Payée en partie", payee: "Payée", en_retard: "En retard", annulee: "Annulée",
};
const MISSION_STATUT: Record<string, string> = {
  a_valider: "à valider", en_attente: "en attente", en_cours: "en cours", prise_en_main: "prise en main",
  terminee: "terminée", echec: "échec", besoin_humain: "besoin de vous", attente_document: "en attente de document", annulee: "annulée", pause_budget: "en pause (budget)",
  [STATUT_EN_PAUSE]: "en pause",
};
const TON_ETAPE: Record<string, string> = { attente_document: "attention", paye: "succes" };

type Evenement = { t: string; qui: string; texte: string; genre: string; lien?: string };

import { pointsDisponibles, type ParcoursPoints, type PlanProcessus } from "@/lib/points-depart";
import { PointsDossier } from "./PointsDossier";
import type { ChoixVente } from "@/lib/vente";
import { questionsAjouteesDuDossier } from "@/lib/formulaire-vente";
import { CLE_DOSSIER_QUESTIONS, reponsesTacheEnregistrees } from "@/lib/formulaire-taches";
import { estPrevue, libellePrevue, lireLancement, maintenantParis } from "@/lib/tache-lancement";
import { pauseDeLaMission, STATUT_EN_PAUSE } from "@/lib/mission-pause";
import { attenteFacturationLunettes, dossierFerme, libelleAttente, prochaineActionAttente } from "@/lib/pec-mixte";

type VenteDossier = ChoixVente & {
  point: { id: string; nom: string; dejaRealise?: string };
  processus: { plan: PlanProcessus; indisponibles: string[] } | null;
};
type MissionLue = {
  id: string; titre: string; statut: string; type: string | null; pec_id: string | null; resultat: unknown;
  created_at: string; updated_at: string | null; journal: unknown; numero: string | null; reprise: { attente_verification?: boolean } | null;
  /** Mission prévue à une date (« Confier une tâche ») : { le, … }. */
  lancement?: unknown;
  /** Lus à plat dans `donnees` : savoir si la mission facture (lib/facture-logiciel.ts). */
  savoir_faire_id?: string | null; vente_choix?: string | null; vente_point?: string | null;
  /** `donnees.reglee` : l'opticien a réglé lui-même ce que la mission devait faire (« C'est réglé »). */
  reglee?: unknown;
};

function ParcoursVente({ plan }: { plan: PlanProcessus }) {
  return <ol>{plan.etapes.map((e, i) => <li key={i}>
    {e.texte}{e.information && <p>À vérifier · {e.information}</p>}{e.exception && <p>Exception · {e.exception}</p>}{e.reussite && <p>Résultat attendu · {e.reussite}</p>}{e.mode === "attente" ? " · Attendre l’opticien" : e.mode === "facultative" ? " · Facultative" : ""}
    {e.attention && <small> · {e.attention}</small>}
    {e.enfant && <ParcoursVente plan={e.enfant} />}
  </li>)}</ol>;
}

/** Lignes « libellé : valeur » ; une information absente s'affiche « non renseigné ». */
function Lignes({ lignes }: { lignes: LigneInfo[] }) {
  return <dl className="lignes-info">{lignes.map((l, i) => <Fragment key={`${l.label}-${i}`}>
    <dt>{l.label}</dt>
    <dd className={l.absent ? "valeur-absente" : undefined}>{l.valeur}{l.detail && <small>{l.detail}</small>}</dd>
  </Fragment>)}</dl>;
}

/** La facture laissée à Miya dont cette mission arrêtée porte l'état (lib/envoi-par-miya.ts). */
type EnvoiDeLaMission = Pick<EtatAffiche, "cas" | "factureId" | "portail" | "accesMotif">;

/**
 * Mission qui attend l'opticien : le motif, l'étape exacte et les commandes qui existent déjà. `envoiMiya` : la mission
 * porte l'état d'une facture que Miya doit envoyer ; « Reprendre » (qui la ferait repartir sans la consigne de ne pas
 * refaire la facture) devient « Relancer l'envoi », « Vérifier le dépôt » (Miya dit l'avoir déposée) ou « Ajouter
 * l'accès X ».
 */
function MissionBloquee({ b, dossierId, envoiMiya }: { b: Blocage; dossierId: string; envoiMiya?: EnvoiDeLaMission | null }) {
  // Une carte courte : le motif en une phrase (deux lignes au plus), le compte rendu complet de Miya sur demande
  const motif = phraseCourte(b.motif, 180);
  const etape = b.etape ? phraseCourte(b.etape, 140) : null;
  const compteRendu = sansEmoji(b.compteRendu).trim();
  // Ce que la carte ne montre pas en entier se lit dans le dépliant : le motif complet (la question de Miya comprise),
  // aussi quand le motif est long (coupé à deux lignes sur téléphone), puis le compte rendu s'il dit autre chose
  const motifComplet = sansEmoji(b.motif).trim();
  const aplati = motifComplet.replace(/\s+/g, " ");
  const motifADeplier = aplati !== motif || motif.length > 70;
  const compteRenduADeplier = !!compteRendu && !aplati.includes(compteRendu.replace(/\s+/g, " "));
  const aDeplier = motifADeplier || compteRenduADeplier;
  // Une mission en pause n'est ni bloquée ni urgente : même carte, sans le ton d'alerte
  const enPause = b.statut === STATUT_EN_PAUSE;
  return <section className={`notice ${enPause ? "" : "attention "}bloc blocage-mission`} aria-label={enPause ? "Mission en pause" : "Mission en attente de votre part"}>
    <strong>{enPause ? <Pause size={18} strokeWidth={1.75} aria-hidden /> : <Hand size={18} strokeWidth={1.75} aria-hidden />} {sansEmoji(b.titre)} · {MISSION_STATUT[b.statut] ?? b.statut}</strong>
    <span className="blocage-motif" title={motif}>{motif}</span>
    {etape && <span className="blocage-etape">Dernière étape notée par Miya : {etape}</span>}
    {aDeplier && <details className="blocage-compte-rendu">
      <summary>Lire le compte rendu de Miya<ChevronDown size={16} strokeWidth={1.75} aria-hidden /></summary>
      {motifADeplier && <p className="pre">{motifComplet}</p>}
      {compteRenduADeplier && <p className="pre">{compteRendu}</p>}
    </details>}
    <div className="actions-ligne">
      {b.commandes.includes("repondre") && <VersOnglet onglet="conversation" saisie className="btn primaire">Répondre à Miya</VersOnglet>}
      {b.commandes.includes("prendre_la_main") && <Link href={`/espace/missions/${b.id}`} className="btn primaire"><Hand size={18} strokeWidth={1.75} aria-hidden />Prendre la main</Link>}
      {b.commandes.includes("ajouter_document") && <VersOnglet onglet="documents" className="btn primaire">Ajouter le document</VersOnglet>}
      {b.commandes.includes("verifier_reprendre") && <form action={verifierEtReprendreMission.bind(null, b.id)}>
        <BoutonEnvoi className="btn primaire" attente="Reprise…"><CheckCheck size={18} strokeWidth={1.75} aria-hidden />J&apos;ai vérifié, reprendre</BoutonEnvoi>
      </form>}
      {b.commandes.includes("valider") && <form action={relancerMission.bind(null, b.id)}>
        <BoutonEnvoi className="btn primaire" attente="Lancement…"><Play size={18} strokeWidth={1.75} aria-hidden />Valider et lancer</BoutonEnvoi>
      </form>}
      {/* Mission d'envoi d'une facture déjà faite : la reprise passe par « Relancer l'envoi » (consigne de ne jamais
          refacturer) ; jamais de reprise quand Miya dit l'avoir déposée (vérification sous la facture) ou que l'accès manque */}
      {b.commandes.includes("reprendre") && (envoiMiya?.cas === "a_envoyer" ? <FormulaireActionProtegee action={relancerEnvoi.bind(null, envoiMiya.factureId)}
        libelle="Relancer l’envoi" attente="Relance…" className="envoi-miya-form" bouton="btn secondaire" />
      : envoiMiya?.cas === "a_verifier" ? <VersOnglet onglet="facturation" className="btn secondaire">Vérifier le dépôt de la facture</VersOnglet>
      : envoiMiya?.cas === "acces_manquant" ? <Link href="/espace/acces" className="btn secondaire">
        {envoiMiya.accesMotif === "non_utilise" ? "Vérifier" : "Ajouter"} l&apos;accès {envoiMiya.portail}</Link>
      : <form action={relancerMission.bind(null, b.id)}>
        <BoutonEnvoi className="btn secondaire" attente="Reprise…"><Play size={18} strokeWidth={1.75} aria-hidden />Reprendre</BoutonEnvoi>
      </form>)}
      {/* L'opticien l'a fait lui-même : la carte disparaît, rien n'est relancé (le statut de la mission ne change pas) */}
      {(STATUTS_ARRETES as readonly string[]).includes(b.statut) && <CestRegle dossierId={dossierId} missionId={b.id} titre={sansEmoji(b.titre)} />}
      <Link href={`/espace/missions/${b.id}`} className="btn fantome"><MonitorPlay size={18} strokeWidth={1.75} aria-hidden />Voir l&apos;écran et les étapes</Link>
    </div>
  </section>;
}

/** Fiche dossier façon Asana : en-tête, parcours, puis six onglets (une rubrique à la fois). */
export default async function DossierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();

  // Facture brouillon dont le logiciel a donné le numéro (mission terminée) : elle devient émise, et le dossier
  // « Facturé », avant la lecture du dossier et de ses factures
  await confirmerFacturesEmises(supabase, user.id, id);
  // Date de dépôt corrigée par l'opticien dans la fiche : reportée sur la facture (date de dépôt et échéance), pour
  // qu'il n'y ait qu'une date de dépôt (lib/date-depot.ts). Refusée (rien de déposé, tapée avant le dépôt…) : elle
  // quitte la fiche et le refus est écrit dans la conversation, jamais gardée pour écraser plus tard le vrai dépôt
  await reporterDateDepotTapee(supabase, user.id, id).catch(() => null);
  // Factures que Miya doit envoyer elle-même (« À envoyer par Miya sur X ») : leur état, et les tâches qui vont avec
  // (accès à ajouter, dépôt à vérifier), avant la lecture des tâches. Une lecture impossible ne montre rien de plus.
  const { etats: etatsEnvoi } = await suivreEnvoisMiya(supabase, user.id, { dossierId: id });
  const { data: d } = await supabase.from("dossiers").select("*").eq("id", id).maybeSingle();
  if (!d) notFound();

  const [{ data: obs }, { data: docs }, { data: tachesLues }, { data: factures }, { data: pecs }, { data: missionsLues }] = await Promise.all([
    supabase.from("observations").select("id, auteur, auteur_nom, agent_id, genre, texte, created_at").eq("dossier_id", id),
    // Genre et inscription (« Envoyé à … », « Lu par Miya… ») : avant la migration du 23/12, relu sans ces deux colonnes
    supabase.from("documents").select(`${COLONNES_DOCS}, genre, utilisations`).eq("dossier_id", id).order("created_at", { ascending: false })
      .then(async (r) => (r.error && colonneAbsente(r.error)
        ? await supabase.from("documents").select(COLONNES_DOCS).eq("dossier_id", id).order("created_at", { ascending: false })
        : r) as { data: DocumentLu[] | null }),
    supabase.from("taches").select("id, titre, detail, type, source, lien, created_at, dossier_id").eq("dossier_id", id).eq("statut", "a_faire"),
    supabase.from("factures").select("id, numero, montant_ttc, montant_paye, part_mutuelle, statut, date_emission, echeance, details, created_at").eq("dossier_id", id),
    supabase.from("prises_en_charge")
      .select("id, organisme, plateforme, numero_pec, montant_demande, montant_accorde, statut, motif, date_validite, details, created_at")
      .eq("dossier_id", id).order("created_at", { ascending: false }),
    // Seuls le numéro de facture et l'état de reprise sont lus dans `donnees` (pas les choix de vente complets)
    supabase.from("missions").select("id, titre, statut, type, pec_id, resultat, created_at, updated_at, journal, numero:donnees->>numero, reprise:donnees->reprise, lancement:donnees->lancement, savoir_faire_id:donnees->>savoir_faire_id, vente_choix:donnees->vente->>choix, vente_point:donnees->vente->point->>id, reglee:donnees->reglee").eq("dossier_id", id),
  ]);
  const idsFactures = (factures ?? []).map((f) => f.id as string);
  const [{ data: sousDossiers }, { data: tachesMiya }, { data: parent }, { data: paiements }, { data: relances }] = await Promise.all([
    supabase.from("dossiers").select("id, type, etape").eq("parent_id", id).order("created_at"),
    // Tâches publiées par le créateur de Miya : les options de l'opticien
    supabase.from("savoir_faire").select("id, titre, site, description").eq("publie", true).order("titre"),
    d.parent_id
      ? supabase.from("dossiers").select("id, titre, type").eq("id", d.parent_id).maybeSingle()
      : Promise.resolve({ data: null as { id: string; titre: string; type: string } | null }),
    idsFactures.length
      ? supabase.from("paiements").select("facture_id, montant, payeur, mode, date_paiement").in("facture_id", idsFactures).order("date_paiement")
      : Promise.resolve({ data: [] as { facture_id: string; montant: number; payeur: string; mode: string; date_paiement: string }[] }),
    idsFactures.length
      ? supabase.from("taches").select("facture_id, titre, statut, created_at").eq("type", "relance").in("facture_id", idsFactures).order("created_at")
      : Promise.resolve({ data: [] as { facture_id: string; titre: string; statut: string; created_at: string }[] }),
  ]);
  // Sous-dossiers « Facturé » : leur facture est-elle envoyée ? (« Facturé · pas encore envoyé » sinon)
  const sousFactures = (sousDossiers ?? []).filter((s) => s.etape === "facture").map((s) => s.id as string);
  const { data: facturesSous } = sousFactures.length
    ? await supabase.from("factures").select("dossier_id, statut, details").eq("owner_id", user.id).in("dossier_id", sousFactures)
    : { data: [] as { dossier_id: string; statut: string; details: unknown }[] };
  // Missions du dossier, de la plus récente à la plus ancienne
  const missions = ((missionsLues ?? []) as MissionLue[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const vente = (d.champs as { vente?: VenteDossier } | null)?.vente;
  const parcours = (d.champs as { parcours_points?: ParcoursPoints } | null)?.parcours_points;
  const processus = parcours?.processus ?? vente?.processus;
  // Le magasin pilote garde le rejeu surveillé et son découpage d'avant ; ailleurs, une étape part en mission ordinaire
  const pilote = entrainementAutorise(user.id);
  const confirmees = new Set((obs ?? []).filter((o) => o.agent_id === "suivi_processus").map((o) => o.id as string));
  const etapesProcessus = processus ? etapesSuivies(id, processus.plan, { pilote, confirmees }) : [];
  // Missions arrêtées que le dossier a dépassées (facture faite, étape plus loin, « C'est réglé ») : la fiche suit
  // l'état réel du dossier, pas la dernière mission arrêtée. Leur statut en base ne change pas.
  // Une étape du parcours réglée compte comme terminée, ici comme dans l'action qui fait avancer le parcours
  // (processus-actions.ts, même règle) : la fiche propose l'étape suivante.
  const reglees = new Map(missions.flatMap((m): [string, MissionReglee][] => {
    const r = missionReglee(m, { etape: d.etape, factures: factures ?? [] });
    return r ? [[m.id, r]] : [];
  }));
  // Les tâches d'état de ces missions (échec, besoin de vous…) ne sont plus montrées ; « À traiter » les ferme
  // (même règle, lib/taches-fermeture.ts)
  const tachesReglees = new Set(fermeturesMissionsReglees((tachesLues ?? []) as TacheTri[],
    new Map([...reglees].map(([idMission, r]) => [idMission, r.raison]))).map((f) => f.id));
  const taches = (tachesLues ?? []).filter((t) => !tachesReglees.has(t.id as string));
  // Missions « Préparer sans envoyer » terminées : bouton « C'est bon, envoyer » (une seule fois, selon les autorisations)
  const { data: preparees } = await supabase.from("missions")
    .select("id, statut, type, titre, donnees, resultat, dossier_id, updated_at")
    .eq("dossier_id", id).eq("owner_id", user.id).eq("statut", "terminee");
  const aEnvoyer = ((preparees ?? []) as MissionEnvoi[]).filter((m) => {
    const dn = m.donnees as Record<string, unknown> | null | undefined;
    return estSansEnvoi(dn) && !dn?.envoi_accorde;
  });
  const envois = (await Promise.all(aEnvoyer.map(async (m) => {
    try { return propsBouton(m, evaluerEnvoi(m, await lireContexteEnvoi(supabase, user.id, m))); } catch { return null; }
  }))).filter((p): p is NonNullable<typeof p> => !!p);
  // Missions prévues à une date : « à valider » tant que leur jour n'est pas venu, affichées « Prévue le … »
  const maintenant = maintenantParis();
  const prevueLe = (m: MissionLue) => (m.statut === "a_valider" && estPrevue({ lancement: m.lancement }, maintenant) ? lireLancement({ lancement: m.lancement }) : null);
  const prevues = missions.flatMap((m) => { const l = prevueLe(m); return l ? [{ id: m.id, titre: m.titre, libelle: libellePrevue(l) }] : []; });

  // Liens de téléchargement temporaires (1 h) vers le stockage privé
  const liens = new Map<string, string>();
  if (docs?.length) {
    const { data } = await supabase.storage.from("documents").createSignedUrls(docs.map((x) => x.chemin), 3600);
    data?.forEach((s, i) => s.signedUrl && liens.set(docs[i].id, s.signedUrl));
  }

  // Fil chronologique : tout ce qui s'est passé sur le dossier, du plus récent au plus ancien
  const fil: Evenement[] = [
    ...(obs ?? []).map((o) => ({
      t: o.created_at, genre: o.genre ?? "note",
      qui: o.auteur === "ia"
        ? `Miya${o.agent_id ? ` · ${LIBELLE_AGENT.get(o.agent_id) ?? o.agent_id.replace(/[_-]+/g, " ")}` : ""}`
        : (o.auteur_nom ?? "Opticien"),
      texte: o.texte,
    })),
    ...missions.map((m) => ({
      t: m.created_at, genre: "mission", qui: "Miya · robot",
      texte: `${m.titre} — ${prevues.find((p) => p.id === m.id)?.libelle.replace(/^Prévue/, "prévue") ?? MISSION_STATUT[m.statut] ?? m.statut}${reglees.has(m.id) ? ` · ${libelleReglee(reglees.get(m.id)!)}` : ""}`, lien: `/espace/missions/${m.id}`,
    })),
    // Le robot attend une réponse : sa question devient un message de Miya dans la conversation
    ...missions.filter((m) => ["prise_en_main", "besoin_humain"].includes(m.statut) && !reglees.has(m.id) && questionDuRobot(m.journal)).map((m) => ({
      t: m.updated_at ?? m.created_at, genre: "note", qui: "Miya · robot",
      texte: `${questionDuRobot(m.journal)}\n(Répondez ici ou sur la page de la mission.)\n/espace/missions/${m.id}`,
    })),
    ...(docs ?? []).map((doc) => ({
      t: doc.created_at, genre: "document", qui: doc.source === "email" ? "Email" : "Scan",
      texte: `Document ajouté : ${doc.nom}`, lien: liens.get(doc.id),
    })),
  ].sort((a, b) => b.t.localeCompare(a.t));
  const messages: MessageFil[] = fil.map((e, i) => {
    const mission = e.texte.match(/\/espace\/missions\/[0-9a-f-]{36}/)?.[0];
    const texteBrut = mission ? e.texte.replace(mission, "").trim() : e.texte;
    const cote = e.genre === "commentaire" ? "moi" : e.qui.startsWith("Miya") && e.genre === "note" ? "miya" : "evenement";
    return {
      cle: `${e.t}-${i}`, cote, genre: e.genre, lien: e.lien, mission,
      qui: cote === "miya" ? "Miya" : e.qui,
      heure: new Date(e.t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }),
      texte: e.qui.startsWith("Miya") && e.genre !== "document" ? sansEmoji(texteBrut) : texteBrut,
    };
  });
  // Date de la dernière réponse de Miya : sert à la pastille de l'onglet Conversation
  const dernierMessage = fil.find((e) => e.qui.startsWith("Miya") && e.genre === "note")?.t ?? null;

  const champs = (d.champs ?? {}) as Record<string, string>;
  const suiviVente = (d.champs as { vente_suivi?: EtatVente } | null)?.vente_suivi ?? {};
  // Réponses aux questions ajoutées par la créatrice dans Nouvelle vente, rangées par onglet (gardées même si la question a disparu depuis)
  const ajoutees = questionsAjouteesDuDossier(d.champs);
  // Réponses aux questions ajoutées des formulaires de tâche (« Dossier existant »), gardées dans le dossier : libellé et valeur, jamais la consigne
  const ajouteesTaches: LigneInfo[] = reponsesTacheEnregistrees((d.champs as Record<string, unknown> | null)?.[CLE_DOSSIER_QUESTIONS])
    .map((r) => ({ label: r.libelle, valeur: r.valeur }));
  const informationsAjoutees = [...(ajoutees["vue-ensemble"] ?? []), ...ajouteesTaches];
  const choixPoints = processus ? [] : await pointsDisponibles(supabase, user.id, "existant");
  const statutProcessus = new Map(missions.map((m) => [m.id, reglees.has(m.id) ? "terminee" : m.statut]));
  // Une étape réglée compte comme terminée (voir `reglees`) : même calcul que l'action qui fait avancer le parcours
  const suivante = prochaineEtape(etapesProcessus, statutProcessus, confirmees);
  // Hors pilote, une étape que le magasin fait lui-même (« Je m’en occupe ») se confirme au lieu de se lancer
  const magasin = processus && suivante?.methode && !suivante.blocage && !pilote
    ? (await supabase.from("magasins").select("autonomie, parametres").eq("owner_id", user.id).maybeSingle()).data : null;
  const refus = processus && suivante && magasin
    ? refusDuMagasin(processus.plan, suivante, magasin.parametres as Record<string, unknown> | null, magasin.autonomie as string | null) : null;
  const formulaire = suivante ? formulaireEtape(suivante, pilote, refus) : null;
  // Une mission prévue à une date est « Mission prévue · Prévue le … », jamais « à valider » ; une mission réglée est finie
  // Une mission en pause (ou son repli « besoin de vous » avant la mise à jour de la base) est vue « en pause »
  const statutVu = (m: MissionLue) => (prevueLe(m) ? STATUT_PREVUE : reglees.has(m.id) ? STATUT_REGLEE : pauseDeLaMission(m) ? STATUT_EN_PAUSE : m.statut);
  const etatDuParcours = etatParcours({ etapes: etapesProcessus, statuts: new Map(missions.map((m) => [m.id, statutVu(m)])), confirmees,
    missionsDossier: missions.map(statutVu), prevues: new Map(prevues.map((p) => [p.id, p.libelle])),
    regleeDerniere: missions[0] ? reglees.get(missions[0].id)?.raison ?? null : null });
  const etapeBloquee = etapesProcessus.find((e) => e.blocage && !confirmees.has(e.id) && statutProcessus.get(e.id) !== "terminee");
  const resolution = etapeBloquee?.blocage ? resolutionBlocage(etapeBloquee.blocage) : null;
  // Mission du robot en cours : son écran s'affiche en direct en haut de la fiche
  // (une mission « besoin de vous » réglée par l'opticien n'est plus suivie en direct)
  const idActif = await missionActiveDuDossier(id);
  const idDirect = idActif && !reglees.has(idActif) ? idActif : null;
  // … ni quelques secondes plus tard, quand l'écran en direct recherche la mission active
  const directIgnorees = missions.filter((m) => m.statut === "besoin_humain" && reglees.has(m.id)).map((m) => m.id);
  const etatDirect = idDirect ? await etatMission(idDirect) : null;

  // Ce qui attend l'opticien : question du robot, missions arrêtées, documents manquants
  const manquants = d.etape === "attente_document" ? documentsManquants(d.attente) : [];
  const question = missions.filter((m) => ["prise_en_main", "besoin_humain"].includes(m.statut) && !reglees.has(m.id)).map((m) => questionDuRobot(m.journal)).find(Boolean) ?? null;
  // Une mission prévue n'attend pas l'opticien : elle attend son jour ; une mission réglée n'attend plus rien
  const blocages = missions.filter((m) => !prevueLe(m)).map((m, i) => blocageMission({ ...m, titre: m.titre, repriseAVerifier: !!m.reprise?.attente_verification },
    { manquants, derniere: i === 0, reglee: reglees.has(m.id) }))
    .filter((b): b is Blocage => !!b);
  // Ce que les champs imposent (commande à passer ou attendue, facture à faire) ; rien tant que Miya travaille en direct
  const selonChamps = idDirect ? null : actionDesChamps({ etape: d.etape, type: d.type, champs: d.champs, pecs: pecs ?? [], factures: factures ?? [] });
  // La facture que Miya doit envoyer elle-même, la plus récente d'abord : « Miya doit envoyer la facture n° … sur X »
  const etatMiya = [...(factures ?? [])].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
    .map((f) => etatsEnvoi.get(f.id as string)).find((e) => !!e) ?? null;
  const envoiMiya = etatMiya?.action ?? null;
  // La mission arrêtée de cet envoi : l'état de la facture dit mieux ce qui reste (« Miya doit envoyer … », accès, vérification).
  // Une mission qui attend la réponse de l'opticien garde la priorité (« Miya attend votre réponse sur le dossier »).
  const missionDeLEnvoi = etatMiya && etatMiya.cas !== "attend_opticien" ? etatMiya.mission?.id ?? null : null;
  // Sur la carte de la mission arrêtée d'une facture que Miya doit envoyer : « Relancer l'envoi », « Vérifier le dépôt de
  // la facture » ou « Ajouter l'accès X » à la place de « Reprendre »
  const envoiDesMissions = new Map([...etatsEnvoi.values()]
    .filter((e): e is EtatAffiche => !!e?.mission && ["a_envoyer", "a_verifier", "acces_manquant"].includes(e.cas))
    .map((e) => [e.mission!.id, { cas: e.cas, factureId: e.factureId, portail: e.portail, accesMotif: e.accesMotif ?? null }] as const));
  // « C'est bon, envoyer » en haut de la fiche : pas pour une facturation préparée dont la facture a son état sous
  // « Facturation » (le bouton y est quand elle est « Préparée par Miya » ; sinon l'état de la facture décide : déposée
  // à vérifier, accès à ajouter…), pour ne jamais proposer deux fois le même envoi ni un second dépôt
  const facturationsPreparees = new Set(aEnvoyer.filter((m) => estMissionFacturation({ type: m.type ?? "", titre: m.titre, donnees: m.donnees })).map((m) => m.id));
  const factureAMiya = [...etatsEnvoi.values()].some((e) => !!e);
  const envoisEnHaut = envois.filter((p) => !(factureAMiya && facturationsPreparees.has(p.missionId)));
  // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : la carte « Où en est le dossier » le dit
  // aussi (jamais pendant l'attente d'un document, ni pour un dossier « Clos » ou « Sans suite »)
  const attenteLunettesDossier = d.etape === "attente_document" || dossierFerme(d.etape) ? null : attenteFacturationLunettes(d.attente);
  const action = prochaineAction({ question: question ? sansEmoji(question) : null, blocage: blocages.find((b) => b.id !== missionDeLEnvoi) ?? null, manquants, envoiMiya,
    etapeSuivante: suivante && !suivante.blocage ? suivante.libelle : null, premiereTache: taches[0]?.titre ?? null,
    selonChamps, etape: d.etape, factures: factures ?? [], attenteLunettes: attenteLunettesDossier ? prochaineActionAttente(attenteLunettesDossier) : null });
  // « Facture déjà faite dans le logiciel » : numéro rendu par la dernière mission de facturation, date du jour
  const numeroPropose = dernierNumeroFacturation(missions.map((m) => ({ ...m, type: m.type ?? "" })), (pecs ?? []).map((p) => String(p.numero_pec ?? "")));
  const aujourdhui = jourParis(new Date());
  // « Facturé sur le logiciel, pas sur la plateforme » : la plateforme que le dossier connaît (réglée « L'opticien
  // facture lui-même » d'abord) et le n° d'accord de sa demande de prise en charge, pré-remplis
  const sansFactureActive = !(factures ?? []).some((f) => f.statut !== "annulee");
  // Aussi pour une facture déjà enregistrée « pas encore envoyée » qui doit en fait être facturée sur la plateforme
  const proposerPortail = sansFactureActive || (factures ?? []).some((f) => peutPasserSurPlateforme(f));
  const plateformePortail = proposerPortail
    ? plateformeProposee(nomsDuDossier(d.champs, ((pecs ?? [])[0] as PecMission | undefined) ?? null), (await chargerFacturationPortail(supabase)) ?? []) : "";
  const accordPortail = proposerPortail ? accordPropose(pecs ?? [], plateformePortail) : "";
  const classementFacture = d.etape === "facture" ? libelleFactureNonEnvoyee(factures ?? []) : null;
  // Mis « Clos » ou « Sans suite » à la main alors qu'une facture reste à facturer sur un portail : un avertissement, sans bloquer
  const aFacturerClos = ETAPES_FERMEES.includes(d.etape as string) ? factureAFacturerSurPortail((factures ?? []) as FactureDuDossier[]) : null;
  const echeance = echeanceDossier({ etape: d.etape, attente: d.attente, pecs: pecs ?? [], factures: factures ?? [] });
  // « Où en est le dossier » : trois lignes courtes calculées ici (état réel, prochaine action, échéance)
  const etatDossier = attenteLunettesDossier
    ? `${libelleAttente(attenteLunettesDossier)}${attenteLunettesDossier.plateforme ? ` (${attenteLunettesDossier.plateforme})` : ""}`
    : etatDuDossier({ etape: d.etape, factures: factures ?? [], pecs: pecs ?? [], resume: d.resume, missions: missions.length,
      champs: d.champs, type: d.type });

  const type = d.type ?? "Lunettes";
  const vues = vuesEquipement({ type: d.type, champs: d.champs, sousDossiers: sousDossiers ?? [], documents: docs ?? [] });
  const vuesPec = vuesPriseEnCharge(d.champs);
  // Demandes regroupées par organisme (historique de chaque organisme, de la plus récente à la plus ancienne)
  const parOrganisme = new Map<string, NonNullable<typeof pecs>>();
  for (const p of pecs ?? []) {
    const cle = `${p.organisme || NON_RENSEIGNE} · ${p.plateforme || "plateforme non renseignée"}`;
    parOrganisme.set(cle, [...(parOrganisme.get(cle) ?? []), p]);
  }
  // Les champs de la fiche (liste réglée par la créatrice, ou les 12 d'origine) : ceux du type de ce dossier, plus tout
  // champ actif qui a déjà une valeur (rien d'enregistré n'est caché). Rangés par rubrique dans les onglets.
  // Champ « Mutuelle » en texte : la liste des mutuelles répertoriées, relue à chaque ouverture (sans elle : le texte libre)
  const [lectureChamps, listeMutuelles] = await Promise.all([lireChampsDossier(supabase), mutuellesProposees(supabase, user.id).catch(() => undefined)]);
  const listeChamps = lectureChamps.champs
    .filter((c) => c.actif && (champPourDossier(c, d.type) || !!String(champs[c.cle] ?? "").trim()));
  // Un champ vide dont la valeur est déjà enregistrée ailleurs (demande, facture, suivi de la vente) l'affiche, avec sa source
  const complements = complementsChamps({ champs: d.champs, pecs: pecs ?? [], factures: factures ?? [] });
  const champVu = (c: ChampDossier): ChampVu => {
    const marque = saisieOpticien(d.champs, c.cle);
    const enregistree = String(champs[c.cle] ?? "").trim();
    // Un champ vidé par l'opticien ne reprend pas la valeur de la demande ou de la facture
    const complement = marque ? undefined : complements[c.cle];
    const valeur = complement && !enregistree ? complement.valeur : champs[c.cle];
    return {
      cle: c.cle, nom: c.nom, type: c.type, options: c.options, saisie: valeurDeSaisie(c, valeur), affichee: valeurAffichee(c, valeur),
      // « Saisi par vous » seulement si la valeur est encore celle que l'opticien a saisie (un assistant a pu l'écrire depuis)
      absent: !String(valeur ?? "").trim(), saisiLe: saisieEnPlace(d.champs, c.cle) ? jour(marque!.le) : null,
      source: complement && valeur === complement.valeur ? complement.source : null,
      ...(c.cle === "mutuelle" && c.type === "texte" && listeMutuelles ? { mutuelles: listeMutuelles } : {}),
    };
  };
  const champsDe = (section: SectionChamp) => listeChamps.filter((c) => c.section === section).map(champVu);
  // Autour des champs : la demande de prise en charge (état, envoi, montant demandé, refus), les paires et la commande
  // de la vente, l'envoi de la facture. Les parts déjà connues restent lisibles dans l'onglet Prise en charge.
  const demande = lignesDemande({ champs: d.champs, pecs: pecs ?? [] });
  const parts: LigneInfo[] = ([["Part Sécu", champs.part_secu], ["Part mutuelle", champs.part_mutuelle], ["Reste à charge", champs.reste_a_charge]] as const)
    .filter(([, v]) => String(v ?? "").trim()).map(([label, v]) => ({ label, valeur: euro(v) }));
  const responsable = String((d.champs as { vente?: { commande?: { responsable?: unknown } } } | null)?.vente?.commande?.responsable ?? "").trim();
  // Les vues « Monture et verres » et « Commande » sont dans les blocs de champs ci-dessous (plus de doublon) ;
  // « Lentilles » reste pour un dossier lunettes qui en a (sous-dossier ou demande à la vente), et pour un dossier
  // lentilles tant que la fiche n'a pas son champ « Lentilles (produit) » (table champs_dossier pas encore en place)
  const vuesSansChamps = vues.filter((v) => v.id === "ordonnance"
    || (v.id === "lentilles" && (d.type !== "Lentilles" || !listeChamps.some((c) => c.cle === "lentilles"))));
  // « Informations du dossier » : les valeurs du résumé (offre, total, parts, reste à charge) se corrigent aussi ici,
  // avec les champs de la rubrique « Autre » ; ceux-ci, une fois remplis, s'ajoutent au résumé
  const CLES_RESUME = ["offre", "montant_total", "part_secu", "part_mutuelle", "reste_a_charge"];
  const champsInfos = listeChamps.filter((c) => CLES_RESUME.includes(c.cle) || c.section === "autre").map(champVu);
  const resumeInfos: LigneInfo[] = [
    { label: "Offre", valeur: champs.offre || NON_RENSEIGNE, absent: !champs.offre },
    { label: "Total TTC", valeur: euro(champs.montant_total), absent: !champs.montant_total },
    { label: "Part Sécu", valeur: euro(champs.part_secu), absent: !champs.part_secu },
    { label: "Part mutuelle", valeur: euro(champs.part_mutuelle), absent: !champs.part_mutuelle },
    ...champsDe("autre").filter((c) => !c.absent).map((c) => ({ label: c.nom, valeur: c.affichee })),
  ];

  return (
    <CadreDossier dossierId={d.id} dernierMessage={dernierMessage}>
      <nav className="fil-dossier" aria-label="Fil d’Ariane">
        <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers</Link>
        <span aria-hidden>/</span>
        {parent && <><Link href={`/espace/dossiers/${parent.id}`} className="retour"><CornerLeftUp size={18} strokeWidth={1.75} aria-hidden />Dossier principal : {parent.titre} ({parent.type})</Link><span aria-hidden>/</span></>}
        <span className="fil-courant">{type}</span>
      </nav>
      <header className="tete-dossier">
        <div>
          <div className="tete-titre">
            <h1>{d.titre}</h1>
            <span className={`chip ${TON_ETAPE[d.etape as string] ?? ""}`}>{libelleEtapeDossier(d.etape, ETAPE_LIBELLE, factures ?? [])}</span>
          </div>
          <p className="tete-sous"><span>{type}</span>{champs.mutuelle && <span>{champs.mutuelle}</span>}</p>
        </div>
        <div className="tete-actions">
          <MenuDossier libelle="Changer d'étape" fermerApresEnvoi>
            <form action={changerEtape}>
              <input type="hidden" name="dossier_id" value={d.id} />
              <label>Nouvelle étape
                <select name="etape" defaultValue={d.etape} aria-label="Étape du dossier">
                  {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
                </select>
              </label>
              <button className="btn primaire">Changer d'étape</button>
            </form>
          </MenuDossier>
          {!vente?.point && <ChangerTache dossierId={d.id} />}
          <form action={dupliquerDossier.bind(null, d.id)} className="seulement-large">
            <button className="btn secondaire"><Copy size={18} strokeWidth={1.75} aria-hidden />Dupliquer</button>
          </form>
          <span className="seulement-large"><BoutonAide dossierId={d.id} /></span>
          <MenuDossier libelle="Plus">
            <form action={dupliquerDossier.bind(null, d.id)} className="seulement-etroit">
              <button className="btn secondaire"><Copy size={18} strokeWidth={1.75} aria-hidden />Dupliquer</button>
            </form>
            <span className="seulement-etroit"><BoutonAide dossierId={d.id} /></span>
            <ChangerTache dossierId={d.id} />
            <SupprimerDossier id={d.id} titre={d.titre} />
          </MenuDossier>
        </div>
      </header>

      <DepartDiffere dossierId={d.id} />
      <PropositionTache dossierId={d.id} etape={d.etape} champs={d.champs} />
      <AttenteLunettes dossierId={d.id} attente={attenteLunettesDossier}
        titreLunettes={parent && (d.attente as { dossier_lunettes?: string } | null)?.dossier_lunettes === parent.id ? parent.titre : null} />
      {!!choixPoints.length && <PointsDossier id={id} points={choixPoints.map(({ id, nom, requis, documents }) => ({ id, nom, requis, documents }))} documents={docs ?? []} />}
      {(vente?.point || processus) && <details className="carte depliable bandeau-parcours">
        <summary>
          <span>{vente?.point ? "Instructions de la vente" : "Parcours du dossier"}</span>
          {(processus || missions.length > 0) && <span className={`chip ${etatDuParcours.ton}`}>{etatDuParcours.libelle}</span>}
          {/* Le nom du départ (« À facturer ») se lirait comme un état : il est toujours précédé de « Départ : » */}
          <span className="bandeau-resume">{vente?.point ? `Départ : ${vente.point.nom} · ${etatDuParcours.detail}` : etatDuParcours.detail}</span>
          <ChevronDown size={20} strokeWidth={1.75} aria-hidden />
        </summary>
        <div className="depliable-corps stack">
          {vente?.point && <ChangerTache dossierId={d.id} />}
          {etapeBloquee?.blocage && resolution && <div className="notice attention parcours-bloque" role="status">
            <FileWarning size={20} strokeWidth={1.75} aria-hidden />
            <span className="notice-texte">Parcours bloqué à « {etapeBloquee.libelle} » : {etapeBloquee.blocage}</span>
            {resolution.href ? <Link href={resolution.href} className="btn primaire">{resolution.libelle}</Link>
              : resolution.onglet ? <VersOnglet onglet={resolution.onglet} saisie={resolution.saisie} className="btn primaire">{resolution.libelle}</VersOnglet>
              : <span className="chip attention">{resolution.libelle}</span>}
            <small className="parcours-recalcul">Ce parcours a été calculé à l’ouverture du dossier : il ne se met pas à jour tout seul. Une fois le problème corrigé, cliquez sur « Recalculer le parcours ».</small>
            <FormulaireActionProtegee action={recalculerParcours.bind(null, id)} libelle="Recalculer le parcours" attente="Recalcul…"
              icone={<RefreshCw size={18} strokeWidth={1.75} aria-hidden />} bouton="btn secondaire" className="parcours-recalculer" />
          </div>}
          {vente?.point && <>
          <p>Départ : {vente.point.nom} · {vente.equipement}{vente.typeOptique && ` · ${vente.typeOptique}`} · {vente.couverture}</p>
          {vente.point.dejaRealise && <p>Déjà réalisé : {vente.point.dejaRealise}</p>}
          {vente.garanties && <p>Garanties à rechercher. {vente.garanties.apres === "validation"
            ? "Attendre la validation de l’opticien après obtention." : "Facturer seulement après obtention et vérification des conditions."}</p>}
          {vente.commande && <div>
            <p>{vente.commande.responsable}</p>
            {vente.commande.paires.length > 0 && <ol>{vente.commande.paires.map((p, i) => <li key={i}>
              {p.source === "ordonnance" ? "Correction de l’ordonnance" : `Autre correction · OD ${Object.values(p.od).filter(Boolean).join(" / ")} · OG ${Object.values(p.og).filter(Boolean).join(" / ")}`}
              { ` · Transition ${p.transition.toLocaleLowerCase("fr")} · ${p.antireflet}` }{p.instructions && ` · ${p.instructions}`}
            </li>)}</ol>}
          </div>}
          </>}
          {processus && <div>
            <strong>{processus.plan.titre}</strong>
            <ParcoursVente plan={processus.plan} />
            {etapesProcessus.length > 0 && <section aria-label="Suivi du processus">
              <h3>Suivi du processus</h3>
              <ol>{etapesProcessus.map((e) => {
                const statut = statutProcessus.get(e.id);
                return <li key={e.id}>
                  {e.libelle} · {confirmees.has(e.id) ? "Confirmée" : statut ? <Link href={`/espace/missions/${e.id}`}>{MISSION_STATUT[statut] ?? statut}{reglees.has(e.id) && ` · ${libelleReglee(reglees.get(e.id)!)}`}</Link>
                    : e.blocage ?? (e.id === suivante?.id ? "Étape suivante" : "À venir")}
                </li>;
              })}</ol>
              {suivante && formulaire && !suivante.blocage && (!statutProcessus.has(suivante.id)
                || ["echec", "annulee", "besoin_humain"].includes(statutProcessus.get(suivante.id) ?? "")) && <FormulaireActionProtegee
                action={avancerProcessus.bind(null, id, suivante.id)}
                libelle={formulaire.bouton}
                attente="Enregistrement…">
                {formulaire.refus && <p className="etape-refus">{formulaire.refus}</p>}
                {statutProcessus.has(suivante.id) && <label><input type="checkbox" name="relire" required /> J’ai vérifié le résultat du précédent essai.</label>}
                {formulaire.reference ? <label>{formulaire.reference.libelle}<input name="reference" required={formulaire.reference.requise} maxLength={200} autoComplete="off" /></label>
                  : <>
                    <label><input type="checkbox" name="confirmer" required /> {formulaire.refus ? "Je confirme avoir fait cette étape moi-même." : "Je confirme avoir vérifié cette étape."}</label>
                    {suivante.mode === "facultative" && <label><input type="checkbox" name="ignorer" /> Marquer cette étape facultative comme passée.</label>}
                  </>}
              </FormulaireActionProtegee>}
            </section>}
            {processus.indisponibles.length > 0 && <p>À former ou à vérifier : {processus.indisponibles.join(", ")}.</p>}
          </div>}
          {vente && <SuiviVente id={id} vente={vente} suivi={suiviVente} documents={docs ?? []} />}
        </div>
      </details>}

      {blocages.slice(0, 3).map((b) => <MissionBloquee key={b.id} b={b} dossierId={d.id} envoiMiya={envoiDesMissions.get(b.id) ?? null} />)}
      {envoisEnHaut.map((p) => <EnvoyerApresPreparation key={p.missionId} {...p} compact />)}

      <OngletsDossier sousDossiers={sousDossiers?.length ?? 0} />

      {d.etape === "attente_document" && d.attente && (
        <p className="notice attention" role="status">
          <FileWarning size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">Il manque : <strong>{((d.attente as { documents?: string[] }).documents ?? []).join(", ")}</strong>
          {" "}— depuis le {new Date((d.attente as { depuis: string }).depuis).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}.
          {" "}Ajoutez-le dans « Documents » : Miya reprend toute seule. Sans document, classé « Sans suite » à J+15.</span>
          <VersOnglet onglet="documents" className="btn secondaire petit">Ajouter le document</VersOnglet>
        </p>
      )}

      {aFacturerClos && (
        <p className="notice attention" role="status">
          <FileWarning size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">{avertissementClos(aFacturerClos.numero, aFacturerClos.plateforme, d.etape as string)}</span>
          <Link href="/espace/facturer-plateformes" className="btn secondaire petit">À facturer sur les plateformes</Link>
        </p>
      )}

      <div className="zone-direct"><DirectDossier dossierId={d.id} initial={idDirect && etatDirect ? { id: idDirect, etat: etatDirect } : null} ignorer={directIgnorees} /></div>
      {/* Toujours présent, montré par dossier.css seulement quand l'écran en direct existe et qu'il est caché */}
      <p className="notice rappel-direct" role="status">
        <MonitorPlay size={20} strokeWidth={1.75} aria-hidden />
        <span className="notice-texte">Une mission de Miya est en cours sur ce dossier.</span>
        <VersOnglet onglet="vue-ensemble" cible=".fiche-dossier .zone-direct" className="btn secondaire petit">Suivre Miya en direct</VersOnglet>
      </p>

      {/* ---------------- Vue d'ensemble ---------------- */}
      <section className="carte resume-dossier ou-en-est" id="vue-ensemble" data-section-dossier="vue-ensemble">
        <div>
          <h2>Où en est le dossier</h2>
          <dl className="ou-en-est-lignes">
            <dt>État</dt><dd title={etatDossier}>{etatDossier}</dd>
            <dt>Prochaine action</dt><dd title={action.texte}>{action.texte}</dd>
            <dt>Échéance</dt><dd className={echeance === NON_RENSEIGNE ? "valeur-absente" : undefined} title={echeance}>{echeance}</dd>
          </dl>
        </div>
        {question ? <VersOnglet onglet="conversation" saisie className="btn primaire">Répondre à Miya</VersOnglet>
          : action.cible === "documents" ? <VersOnglet onglet="documents" className="btn primaire">Ajouter le document</VersOnglet>
          : action.cible === "facturation" ? <VersOnglet onglet="facturation" className="btn secondaire">Voir la facture</VersOnglet> : null}
      </section>

      <div className="vue-colonnes" data-section-dossier="vue-ensemble">
        <div><ApercuConversation messages={messages} /></div>
        <aside aria-label="Informations administratives">
          <InfosDossier resume={<ul className="infos-resume">
            {resumeInfos.map((l) => <li key={l.label}><span>{l.label}</span><span className={l.absent ? "valeur-absente" : undefined}>{l.valeur}</span></li>)}
            <li className="infos-fort"><span>Reste à charge</span><span className={champs.reste_a_charge ? undefined : "valeur-absente"}>{euro(champs.reste_a_charge)}</span></li>
          </ul>}>
            <p className="muted">Remplis par Miya d’après ce qu’elle lit (documents, logiciel, plateformes) : sa lecture passe devant, et elle vous prévient quand elle change une de vos valeurs. Si vous corrigez une valeur, elle en tire une leçon pour les prochains dossiers et ne vous réimpose pas la même lecture. Un état (statut de la commande, Oui / Non…) peut revenir si elle voit un fait nouveau, par exemple un nouveau n° de commande : elle vous le dit.</p>
            <ChampsDossier dossierId={d.id} champs={champsInfos} toujoursOuvert />
            <p className="muted">Les autres champs se lisent et se corrigent dans leur onglet :</p>
            <div className="actions-ligne">
              <VersOnglet onglet="equipements" className="btn secondaire petit">Équipements</VersOnglet>
              <VersOnglet onglet="prise-en-charge" className="btn secondaire petit">Prise en charge</VersOnglet>
              <VersOnglet onglet="facturation" className="btn secondaire petit">Facturation</VersOnglet>
            </div>
          </InfosDossier>

          {informationsAjoutees.length > 0 && <section className="carte">
            <h2>Informations ajoutées</h2>
            <Lignes lignes={informationsAjoutees} />
          </section>}

          <section className="carte">
            <h2>Demander à Miya</h2>
            <Link href={`/espace/confier/dossier?dossier=${d.id}`} className="btn primaire">Confier une tâche sur ce dossier</Link>
            {prevues.length > 0 && <ul className="lignes">{prevues.map((p) => <li key={p.id}>
              <span className="ligne-texte"><strong>{sansEmoji(p.titre)}</strong><small>{p.libelle}</small></span>
              <Link href={`/espace/missions/${p.id}`} className="btn fantome petit">Voir la mission</Link>
            </li>)}</ul>}
            {tachesMiya?.length ? (
              <form action={lancerTacheMiya} className="stack">
                <input type="hidden" name="dossier_id" value={d.id} />
                <select name="tache_id" aria-label="Tâche à lancer" required defaultValue="">
                  <option value="" disabled>Choisir une tâche…</option>
                  {tachesMiya.map((tm) => <option key={tm.id} value={tm.id}>{tm.titre}{tm.site ? ` — ${tm.site}` : ""}</option>)}
                </select>
                <button className="btn secondaire"><Play size={18} strokeWidth={1.75} aria-hidden />Lancer</button>
                <p className="muted">Miya fait la tâche dans le navigateur ; vous la regardez en direct.</p>
              </form>
            ) : <p className="muted">Aucune tâche disponible pour l'instant.</p>}
          </section>

          <section className="carte">
            <h2>À faire · {taches.length}</h2>
            {taches.length ? <ListePaginee className="taches" taille={5} libelle="Tâches du dossier">{(taches as TacheRow[]).map((t) => <Tache key={t.id} t={t} />)}</ListePaginee>
              : <p className="muted">Aucune tâche en attente.</p>}
            <form action={ajouterTacheDossier} className="actions-ligne">
              <input type="hidden" name="dossier_id" value={d.id} />
              <input name="titre" placeholder="Nouvelle tâche (ex. rappeler le client)" required />
              <button className="btn secondaire"><Plus size={18} strokeWidth={1.75} aria-hidden />Tâche</button>
            </form>
          </section>
        </aside>
      </div>

      {/* ---------------- Équipements ---------------- */}
      <section className="carte" id="equipements" data-section-dossier="equipements">
        <h2>Équipements</h2>
        {parent && <Link href={`/espace/dossiers/${parent.id}`} className="retour"><CornerLeftUp size={18} strokeWidth={1.75} aria-hidden />Retour au dossier principal : {parent.titre} ({parent.type})</Link>}
        <p className="fiche-equipement-actuel"><strong>{type}</strong><span className="chip">Dossier affiché</span></p>
        <h3>Sous-dossiers · {sousDossiers?.length ?? 0}</h3>
        <ul className="sous-dossiers">
          {(sousDossiers ?? []).map((s) => (
            <li key={s.id} className="row between">
              <Link href={`/espace/dossiers/${s.id}`}><CornerDownRight size={16} strokeWidth={1.75} aria-hidden /><strong>{s.type}</strong></Link>
              <span className={`chip ${TON_ETAPE[s.etape as string] ?? ""}`}>{libelleEtapeDossier(s.etape, ETAPE_LIBELLE, (facturesSous ?? []).filter((f) => f.dossier_id === s.id))}</span>
            </li>
          ))}
        </ul>
        <form action={creerSousDossier} className="actions-ligne">
          <input type="hidden" name="parent_id" value={d.id} />
          <select name="type" defaultValue="Lentilles" aria-label="Type de sous-dossier">
            {TYPES_DOSSIER.filter((t) => t !== "Lunettes").map((t) => <option key={t}>{t}</option>)}
          </select>
          <button className="btn secondaire"><Plus size={18} strokeWidth={1.75} aria-hidden />Sous-dossier</button>
        </form>
        <div className="vues-courtes">
          {vuesSansChamps.map((v) => <div key={v.id} className="vue-courte"><h3>{v.titre}</h3><Lignes lignes={v.lignes} /></div>)}
          {ajoutees.equipements && <div className="vue-courte"><h3>Informations ajoutées</h3><Lignes lignes={ajoutees.equipements} /></div>}
        </div>
        <div className="vues-courtes">
          <ChampsDossier dossierId={d.id} titre="Équipement vendu" champs={champsDe("equipement")} apres={lignesPaires(d.champs)} />
          <ChampsDossier dossierId={d.id} titre="Suivi de la commande" champs={champsDe("commande")}
            avant={responsable ? [{ label: "Qui commande", valeur: responsable }] : []} apres={lignesCommande(d.champs)} />
        </div>
      </section>

      {/* ---------------- Conversation ---------------- */}
      <section className="carte conversation" id="conversation" data-section-dossier="conversation">
        <h2>Conversation avec Miya</h2>
        {question && <p className="notice attention" role="status"><Hand size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">Miya attend votre réponse : {sansEmoji(question)}</span></p>}
        <FilMiya messages={messages} />
        <SaisieMiya onglet="conversation" />
      </section>

      {/* ---------------- Documents ---------------- */}
      <section className="carte" id="documents" data-section-dossier="documents">
        <h2>Documents · {docs?.length ?? 0}</h2>
        <p className="muted">L'ordonnance est rangée dans les scans de votre logiciel puis supprimée de Miya (5 jours au plus).</p>
        <form action={ajouterDocumentsDossier} className="stack">
          <input type="hidden" name="dossier_id" value={d.id} />
          <PiecesJointes name="fichier" texte="Ajouter des documents (photo ou PDF)" />
          <div className="row between">
            <label className="row muted"><input type="checkbox" name="miya" defaultChecked /> Prévenir Miya</label>
            <BoutonEnvoi className="secondary" attente="Envoi…">Ajouter au dossier</BoutonEnvoi>
          </div>
        </form>
        <FiltresDocuments
          manquants={manquants.map((nom) => <li key={`manquant-${nom}`} className="doc-manquant">
            <span className="pieces-vignette"><FileWarning size={20} strokeWidth={1.75} aria-hidden /></span>
            <div className="stack pieces-info">
              <span className="pieces-nom">{nom}</span>
              <span className="muted">Manquant · demandé par Miya{(d.attente as { depuis?: string } | null)?.depuis ? ` le ${jour((d.attente as { depuis: string }).depuis)}` : ""}. Ajoutez-le ci-dessus.</span>
            </div>
          </li>)}
          documents={(docs ?? []).map((doc) => {
            const lien = liens.get(doc.id);
            const image = doc.type.startsWith("image/");
            const pdf = doc.type === "application/pdf";
            const classe = classerDocument({ nom: doc.nom, source: doc.source, genre: doc.genre ?? null });
            return {
              cle: doc.id, imprimer: classe.aImprimer, signer: classe.aFaireSigner,
              contenu: <>
                <a href={lien} target="_blank" rel="noreferrer" className="pieces-vignette" title="Voir">
                  {image && lien ? <img src={lien} alt={doc.nom} /> : <span>{pdf ? "PDF" : <FileText size={20} strokeWidth={1.75} aria-hidden />}</span>}
                </a>
                <div className="stack pieces-info">
                  <span className="pieces-nom">{doc.nom}
                    {classe.genre && <span className="chip doc-genre">{classe.genre}</span>}
                    {classe.aFaireSigner && <span className="chip attention doc-genre">À faire signer</span>}
                    {!classe.aFaireSigner && classe.aImprimer && <span className="chip doc-genre">À imprimer</span>}
                  </span>
                  <span className="muted">
                    {{ email: "reçu par e-mail", portail: "récupéré sur la plateforme", genere: "créé par Miya" }[doc.source as string] ?? "ajouté"}
                    {" · "}{new Date(doc.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" })}
                    {doc.envoye_logiciel ? " · dans le logiciel" : ""}
                    {doc.temporaire ? (doc.expire_le
                      ? ` · supprimé le ${new Date(doc.expire_le).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}`
                      : " · temporaire") : ""}
                  </span>
                  <UtilisationsDocument utilisations={doc.utilisations} />
                  <span className="row">
                    {lien && <>
                      <a className="btn secondaire petit" href={lien} target="_blank" rel="noreferrer">Voir</a>
                      <a className="btn secondaire petit" href={lien} download={doc.nom}><Download size={16} strokeWidth={1.75} aria-hidden />Télécharger</a>
                    </>}
                    <SupprimerDocument dossierId={d.id} documentId={doc.id} nom={doc.nom} />
                  </span>
                </div>
              </>,
            };
          })} />
        {ajoutees.documents && <><h3>Informations ajoutées</h3><Lignes lignes={ajoutees.documents} /></>}
      </section>

      {/* ---------------- Prise en charge ---------------- */}
      <section className="carte" id="prise-en-charge" data-section-dossier="prise-en-charge">
        <div className="section-tete">
          <h2>Prise en charge</h2>
          <Link href="/espace/agents/prise_en_charge" className="btn secondaire petit"><Plus size={16} strokeWidth={1.75} aria-hidden />Demande ou annulation</Link>
        </div>
        <h3>Demandes · {pecs?.length ?? 0}</h3>
        {[...parOrganisme.entries()].map(([organisme, liste]) => <div key={organisme} className="pec-organisme">
          <h3>{organisme}</h3>
          {liste.map((p) => {
            const mission = missions.find((m) => m.pec_id === p.id);
            const envoi = etatEnvoi({ statut: p.statut, details: p.details },
              mission ? { statut: mission.statut, repriseAVerifier: !!mission.reprise?.attente_verification } : null);
            return <details key={p.id} className="pec">
              <summary>
                <span className={`chip ${{ accordee: "succes", refusee: "danger", a_envoyer: "attention" }[p.statut as string] ?? ""}`}>{PEC_STATUT[p.statut] ?? p.statut}</span>
                {envoi.libelle && <span className={`chip ${envoi.ton}`}>{envoi.libelle}</span>}
                {p.numero_pec && <> · n° {p.numero_pec}</>} · demandé {p.montant_demande ?? "—"} €
                {p.montant_accorde != null && <> · accordé {p.montant_accorde} €</>}
                {p.date_validite && <> · valable jusqu’au {jour(p.date_validite)}</>}
                {p.motif && <span className="muted"> — {p.motif}</span>}
              </summary>
              {envoi.explication && <p className="pec-envoi">{envoi.explication}</p>}
              <p className="pec-envoi">Preuve de dépôt : {envoi.preuve
                ? `${LIBELLE_PREUVE[envoi.preuve.type]} ${envoi.preuve.valeur}${envoi.preuve.date ? ` · le ${jour(envoi.preuve.date)}` : ""}`
                : NON_RENSEIGNE}
                {mission && <> · <Link href={`/espace/missions/${mission.id}`}>mission {MISSION_STATUT[mission.statut] ?? mission.statut}{reglees.has(mission.id) && ` · ${libelleReglee(reglees.get(mission.id)!)}`}</Link></>}</p>
              <form action={majPec} className="stack">
                <input type="hidden" name="pec_id" value={p.id} />
                <label>Nouveau statut
                  <select name="statut" defaultValue={p.statut}>
                    {Object.entries(PEC_STATUT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <div className="row">
                  <label>N° d'accord<input name="numero_pec" defaultValue={p.numero_pec} /></label>
                  <label>Montant accordé (€)<input name="montant_accorde" size={8} /></label>
                  <label>Valable jusqu'au<input name="date_validite" type="date" defaultValue={p.date_validite ?? ""} /></label>
                </div>
                <label>Motif (refus ou annulation)<input name="motif" defaultValue={p.motif} /></label>
                <button className="btn primaire">Mettre à jour</button>
              </form>
            </details>;
          })}
        </div>)}
        {!pecs?.length && <p className="muted">Aucune prise en charge pour ce dossier.</p>}
        <div className="vues-courtes">
          {vuesPec.garanties && <div className="vue-courte"><h3>Garanties</h3><Lignes lignes={vuesPec.garanties} /></div>}
          <ChampsDossier dossierId={d.id} titre="Demande et accord" champs={champsDe("prise_en_charge")} avant={demande.avant} apres={[...demande.apres, ...parts]} />
          {ajoutees["prise-en-charge"] && <div className="vue-courte"><h3>Informations ajoutées</h3><Lignes lignes={ajoutees["prise-en-charge"]} /></div>}
        </div>
      </section>

      {/* ---------------- Facturation et paiements ---------------- */}
      <section className="carte" id="facturation" data-section-dossier="facturation">
        <h2>Facturation et paiements</h2>
        <div className="vues-courtes"><ChampsDossier dossierId={d.id} titre="Vente et facture" champs={champsDe("facturation")} apres={[envoiDeLaFacture(factures ?? [])]} /></div>
        <Lignes lignes={[classementFacture
          ? { label: "Classement", valeur: `Dossier classé « ${classementFacture} »` } : classementDossier(d.etape)]} />
        {factures?.length ? factures.map((f) => {
          const missionFacture = missions.find((m) => m.type === "facturer_logiciel" && m.numero === f.numero) ?? null;
          const aCompleter = montantACompleter(f.details);
          const envoi = envoiMutuelle(f.details);
          const aFacturerSur = plateformeAFacturer(f);
          const portail = factureParPortailOpticien(f.details) ? (f.details as { portail?: { accord?: string; date_delivrance?: string; montant?: number | null } }).portail ?? {} : null;
          // Facture que Miya doit envoyer elle-même : son état remplace « Pas encore envoyée » (jamais dans votre liste)
          const parMiya = f.id ? etatsEnvoi.get(f.id as string) ?? null : null;
          const envoiPrepare = parMiya?.cas === "preparee" ? envois.find((p) => p.missionId === parMiya.mission?.id) : null;
          return <div key={f.id ?? f.numero} className="facture-fiche">
            <div className="facture-tete">
              <strong>{f.numero}</strong>
              {parMiya ? <PastilleEnvoiMiya etat={parMiya} />
                : <span className={`chip ${{ payee: "succes", en_retard: "attention", payee_partiel: "attention" }[f.statut as string] ?? ""}`}>{aFacturerSur ? `À facturer sur ${aFacturerSur}` : f.statut === "emise" && factureNonEnvoyee([f]) ? "Pas encore envoyée" : FACTURE_STATUT[f.statut] ?? f.statut}</span>}
              <small className="muted">{aCompleter ? MONTANT_A_COMPLETER : euro(f.montant_ttc)} · payé {euro(f.montant_paye)}</small>
            </div>
            {parMiya && <EtatEnvoiMiya etat={parMiya} aujourdhui={aujourdhui} envoyer={envoiPrepare ? <EnvoyerApresPreparation {...envoiPrepare} compact /> : undefined} />}
            {/* Sans montant connu (facture faite dans le logiciel), aucun « payé X sur 0,00 € » */}
            <Lignes lignes={etapesFacture(f, {
              paiements: (paiements ?? []).filter((p) => p.facture_id === f.id),
              relances: (relances ?? []).filter((r) => r.facture_id === f.id),
              mission: missionFacture,
            }).map((l) => (aCompleter && l.label === "Règlements" && l.detail ? { ...l, detail: `Total : ${MONTANT_A_COMPLETER.toLowerCase()}` }
              : l.label === "Envoi" && envoi ? { ...l, ...envoi, absent: false } : l))} />
            {/* Ce que l'opticien saisit sur le portail : les valeurs relevées, jamais devinées */}
            {portail && <Lignes lignes={[
              { label: "N° d’accord", valeur: portail.accord || NON_RENSEIGNE, absent: !portail.accord },
              { label: "Date de délivrance", valeur: portail.date_delivrance ? jour(portail.date_delivrance) : NON_RENSEIGNE, absent: !portail.date_delivrance },
              { label: "Montant pris en charge", valeur: portail.montant ? euro(portail.montant) : NON_RENSEIGNE, absent: !portail.montant },
            ]} />}
            {/* Étape 2 : l'opticien a facturé lui-même sur la plateforme */}
            {f.id && aFacturerSur && <details className="facture-confirmer facture-envoyee facture-portail">
              <summary>Facturé sur {aFacturerSur}</summary>
              <p className="muted">À cocher une fois la facture faite par vous sur le site {deNom(aFacturerSur)}. Elle sort alors de la liste <Link href="/espace/facturer-plateformes">« À facturer sur les plateformes »</Link>.</p>
              <FormulaireAFacturer action={marquerFactureeSurPlateforme.bind(null, id, f.id)} libelle="Enregistrer la facturation" attente="Enregistrement…">
                <label>Date de dépôt sur la plateforme
                  <input name="envoyee_le" type="date" required defaultValue={aujourdhui} max={aujourdhui} />
                </label>
              </FormulaireAFacturer>
            </details>}
            {/* Facture enregistrée depuis le logiciel, pas encore envoyée : l'opticien indique l'envoi */}
            {/* Après « Miya dit l'avoir déposée », c'est « C'est déposé » qui l'enregistre */}
            {f.id && !aFacturerSur && !portail && f.statut !== "annulee" && parMiya?.cas !== "a_verifier" && (f.details as { envoi_mutuelle?: string } | null)?.envoi_mutuelle === "a_faire" && <details className="facture-confirmer facture-envoyee">
              <summary>Envoyée à la mutuelle</summary>
              <FormulaireActionProtegee action={marquerFactureEnvoyee.bind(null, id, f.id)} libelle="Enregistrer l’envoi" attente="Enregistrement…">
                <label>Date d’envoi
                  <input name="envoyee_le" type="date" required defaultValue={aujourdhui} max={aujourdhui} />
                </label>
              </FormulaireActionProtegee>
            </details>}
            {/* La même facture, à facturer en fait par l'opticien sur une plateforme (facture retrouvée avant le réglage) ;
                jamais pour une facture qui a un état d'envoi par Miya (Miya l'envoie, dit l'avoir déposée, ou attend une
                réponse) : elle n'entre jamais dans la liste de l'opticien depuis la fiche (pas de double dépôt) */}
            {f.id && peutPasserSurPlateforme(f) && !parMiya && <details className="facture-confirmer facture-envoyee facture-sans-plateforme">
              <summary>Facturé sur le logiciel, pas sur la plateforme</summary>
              <p className="muted">Cette facture est faite dans le logiciel, et c’est vous qui la facturerez sur le site de la plateforme (par exemple Mercer Pro Santé). Elle s’ajoute à la liste <Link href="/espace/facturer-plateformes">« À facturer sur les plateformes »</Link>, sans nouvelle facture. Date de délivrance : celle de la facture.</p>
              <FormulaireAFacturer action={passerFactureSurPlateforme.bind(null, id, f.id)} libelle="À facturer sur la plateforme" attente="Enregistrement…">
                <div className="facture-deja-faite-grille">
                  <label>Plateforme où vous facturerez
                    <input name="plateforme" required maxLength={120} autoComplete="off" defaultValue={plateformePortail} placeholder="Ex. Mercer Pro Santé" />
                  </label>
                  <label>N° d’accord de prise en charge (facultatif)
                    <input name="accord" maxLength={80} autoComplete="off" defaultValue={accordPortail} />
                  </label>
                  <label>Montant pris en charge (facultatif)
                    <input name="part_mutuelle" inputMode="decimal" autoComplete="off" placeholder="Ex. 300,00"
                      defaultValue={Number(f.part_mutuelle) > 0 ? String(f.part_mutuelle).replace(".", ",") : ""} />
                  </label>
                </div>
              </FormulaireAFacturer>
            </details>}
            {/* Facture préparée que le robot n'a pas confirmée (mission arrêtée ou absente) : l'opticien donne le numéro */}
            {f.statut === "brouillon" && f.id && (!missionFacture || MISSIONS_ARRETEES.includes(missionFacture.statut)) && <details className="facture-confirmer">
              <summary>J&apos;ai vérifié, la facture existe dans le logiciel</summary>
              <FormulaireActionProtegee action={confirmerFactureDansLogiciel.bind(null, id, f.id)} libelle="Confirmer la facture" attente="Confirmation…">
                <label>Numéro de la facture dans le logiciel du magasin
                  <input name="numero_logiciel" required maxLength={80} autoComplete="off" />
                </label>
                <label className="case"><input type="checkbox" name="confirme" required /> Je confirme que cette facture existe dans le logiciel du magasin</label>
              </FormulaireActionProtegee>
            </details>}
          </div>;
        }) : <p className="muted">Aucune facture pour ce dossier.</p>}
        {/* Pas encore de facture (une facture préparée par Miya a son propre formulaire ci-dessus) */}
        {sansFactureActive && <details className="facture-confirmer facture-deja-faite facture-sans-plateforme">
          <summary>Facturé sur le logiciel, pas sur la plateforme</summary>
          <p className="muted">La facture est faite dans le logiciel du magasin, et c’est vous qui la facturerez sur le site de la plateforme (par exemple Mercer Pro Santé). Elle s’ajoute à la liste <Link href="/espace/facturer-plateformes">« À facturer sur les plateformes »</Link>.</p>
          <FormulaireAFacturer action={enregistrerFactureSansPlateforme.bind(null, id)} libelle="Enregistrer la facture" attente="Enregistrement…">
            <div className="facture-deja-faite-grille">
              <label>Numéro de la facture
                <input name="numero" required maxLength={80} autoComplete="off" defaultValue={numeroPropose} />
                {numeroPropose && <small className="muted">Numéro rendu par la dernière mission de facturation : vérifiez-le dans le logiciel.</small>}
              </label>
              <label>Date de la facture (date de délivrance)
                <input name="date" type="date" required defaultValue={aujourdhui} max={aujourdhui} />
              </label>
              <label>Plateforme où vous facturerez
                <input name="plateforme" required maxLength={120} autoComplete="off" defaultValue={plateformePortail} placeholder="Ex. Mercer Pro Santé" />
              </label>
              <label>N° d’accord de prise en charge (facultatif)
                <input name="accord" maxLength={80} autoComplete="off" defaultValue={accordPortail} />
              </label>
              <label>Montant pris en charge (facultatif)
                <input name="part_mutuelle" inputMode="decimal" autoComplete="off" placeholder="Ex. 300,00" />
              </label>
              <label>Montant TTC (facultatif)
                <input name="montant_ttc" inputMode="decimal" autoComplete="off" placeholder="Ex. 420,00" />
              </label>
            </div>
          </FormulaireAFacturer>
        </details>}
        {sansFactureActive && <details className="facture-confirmer facture-deja-faite">
          <summary>Facture déjà faite dans le logiciel</summary>
          <p className="muted">La facture existe dans le logiciel du magasin et part par e-mail ou par le logiciel : enregistrez-la ici pour que Miya la connaisse. Si vous devez encore la facturer vous-même sur le site d’une plateforme, utilisez « Facturé sur le logiciel, pas sur la plateforme ».</p>
          <FormulaireActionProtegee action={enregistrerFactureDejaFaite.bind(null, id)} libelle="Enregistrer la facture" attente="Enregistrement…">
            <div className="facture-deja-faite-grille">
              <label>Numéro de la facture
                <input name="numero" required maxLength={80} autoComplete="off" defaultValue={numeroPropose} />
                {numeroPropose && <small className="muted">Numéro rendu par la dernière mission de facturation : vérifiez-le dans le logiciel.</small>}
              </label>
              <label>Date de la facture
                <input name="date" type="date" required defaultValue={aujourdhui} max={aujourdhui} />
              </label>
              <label>Montant TTC (facultatif)
                <input name="montant_ttc" inputMode="decimal" autoComplete="off" placeholder="Ex. 420,00" />
              </label>
              <label>Part mutuelle (facultatif)
                <input name="part_mutuelle" inputMode="decimal" autoComplete="off" placeholder="Ex. 300,00" />
              </label>
            </div>
            <fieldset className="facture-envoi-choix">
              <legend>Déjà envoyée à la mutuelle ?</legend>
              <label className="case"><input type="radio" name="envoyee" value="non" defaultChecked /> Non</label>
              <label className="case"><input type="radio" name="envoyee" value="oui" /> Oui</label>
            </fieldset>
          </FormulaireActionProtegee>
        </details>}
        {ajoutees.facturation && <><h3>Informations ajoutées</h3><Lignes lignes={ajoutees.facturation} /></>}
      </section>
    </CadreDossier>
  );
}
