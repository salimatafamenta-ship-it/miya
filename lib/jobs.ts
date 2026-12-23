import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appelerClaude, executerAgent } from "@/lib/agents/run";
import { releverEmails } from "@/lib/mail";
import { creerTache } from "@/lib/taches-ecriture";
import { TRANSMISSION_PORTAIL_OPTICIEN } from "@/lib/facture-logiciel";
import { chargerFacturationPortail } from "@/lib/cartes-plateformes";
import { chargerFichesPortail } from "@/lib/facturer-chaine-serveur";
import { passageEnvoisMiya } from "@/lib/envoi-par-miya-serveur";
import {
  cleDossier, dossiersOrdonnanceGardee, facturesPortailFaites, noteOrdonnanceSupprimee, ordonnanceGardee,
  type DossierOrdonnance, type FacturePortailLue, type PecOrdonnance,
} from "@/lib/ordonnance-portail";

const JOUR = 24 * 3600 * 1000;

/**
 * À chaque passage (horaire) : les factures que Miya doit envoyer elle-même (règle du 23/12, lib/envoi-par-miya.ts).
 * Tâches sans doublon (« Ajouter l'accès X dans Sites & accès », « Vérifier sur X que la facture n° … est bien
 * déposée ») et relance automatique de la mission de facturation, UNE seule fois par facture, seulement après une panne
 * passagère (site indisponible, délai dépassé, coupure réseau, robot arrêté en chemin) ; jamais après un arrêt par
 * l'opticien, un CAPTCHA, une prise en main ou un accès manquant. Chaque magasin à part (owner_id).
 */
export async function envoisParMiya(admin: SupabaseClient): Promise<string> {
  return `envois par miya relances:${await passageEnvoisMiya(admin)}`;
}
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Quotidien : passe les factures échues en retard et prépare les relances. */
export async function jobRelances(db: SupabaseClient, ownerId: string) {
  // Une facture pas encore envoyée à la mutuelle, ou au montant à compléter, n'a pas d'échéance : jamais en retard.
  // Une facture à 0,00 € (montant jamais renseigné, par exemple préparée par l'assistant facturation sans prix) n'est
  // jamais en retard ni relancée : il n'y a rien à réclamer
  await db.from("factures").update({ statut: "en_retard" })
    .eq("owner_id", ownerId).in("statut", ["emise", "payee_partiel"]).lt("echeance", aujourdhui()).gt("montant_ttc", 0)
    .or("details->>envoi_mutuelle.is.null,details->>envoi_mutuelle.neq.a_faire");

  // Une facture pas encore déposée sur la plateforme (ou pas encore envoyée) n'est jamais relancée, même si elle avait
  // été passée en retard avant ce réglage : le suivi du paiement ne part que du dépôt
  const { data: retards } = await db.from("factures")
    .select("id, numero, client_nom, montant_ttc, montant_paye")
    .eq("owner_id", ownerId).eq("statut", "en_retard").gt("montant_ttc", 0)
    .or("details->>envoi_mutuelle.is.null,details->>envoi_mutuelle.neq.a_faire").limit(10);

  for (const f of retards ?? []) {
    const { count } = await db.from("taches").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).eq("facture_id", f.id).eq("type", "relance").eq("statut", "a_faire");
    if (count) continue; // une relance est déjà en attente

    const res = await executerAgent(db, ownerId, "relance", {
      facture_id: f.id, ton: "Courtois (1re relance)", destinataire: "Client",
    });
    if (!res.ok) continue;
    const o = res.output as { sms: string; email_objet: string; email_corps: string };
    await creerTache(db, ownerId, {
      type: "relance", source: "planifie", facture_id: f.id,
      titre: `Relancer ${f.client_nom || "le client"} — facture ${f.numero} (${(f.montant_ttc - f.montant_paye).toFixed(2)} €)`,
      detail: `SMS proposé : ${o.sms}`,
      lien: { brouillon: { to: "", subject: o.email_objet, text: o.email_corps }, sms: o.sms, run_id: res.runId },
    });
  }
}

/** Hebdomadaire : synthèse des paiements en attente. */
export async function jobSynthese(db: SupabaseClient, ownerId: string) {
  const res = await executerAgent(db, ownerId, "paiements", { question: "synthèse de la semaine" });
  if (!res.ok) return;
  const o = res.output as { synthese: string; total_du: number };
  await creerTache(db, ownerId, {
    type: "synthese", source: "planifie",
    titre: `Synthèse de la semaine : ${o.total_du.toFixed(2)} € en attente`,
    detail: o.synthese, lien: { run_id: res.runId },
  });
}

const FREQUENCE: Record<string, number> = {
  tri_emails: 0.9 * 3600 * 1000, // toutes les heures
  relances_impayes: JOUR,
  synthese_hebdo: 7 * JOUR,
};

/** Appelé par /api/cron : exécute les tâches planifiées arrivées à échéance. */
export async function executerTachesPlanifiees(admin: SupabaseClient) {
  const { data: planifs } = await admin.from("taches_planifiees").select("*").eq("actif", true);
  // Mode démo : aucune tâche automatique (elles utilisent Claude)
  const { data: demos } = await admin.from("magasins").select("owner_id").eq("mode_demo", true);
  const enDemo = new Set((demos ?? []).map((d) => d.owner_id as string));
  const bilan: string[] = [];
  for (const p of planifs ?? []) {
    if (enDemo.has(p.owner_id)) continue;
    const derniere = p.derniere_execution ? new Date(p.derniere_execution).getTime() : 0;
    if (Date.now() - derniere < FREQUENCE[p.type]) continue;
    try {
      if (p.type === "tri_emails") await releverEmails(p.owner_id);
      if (p.type === "relances_impayes") await jobRelances(admin, p.owner_id);
      if (p.type === "synthese_hebdo") await jobSynthese(admin, p.owner_id);
      await admin.from("taches_planifiees").update({ derniere_execution: new Date().toISOString() }).eq("id", p.id);
      bilan.push(`${p.type}:ok`);
    } catch (e) {
      bilan.push(`${p.type}:erreur`);
      console.error(p.type, p.owner_id, e);
    }
  }
  return bilan;
}

// ---------------------------------------------------------------------------
// Amélioration continue : transforme les retours de tous les magasins en
// leçons anonymisées (statut « proposee », à valider par l'administrateur).
// ---------------------------------------------------------------------------
const LECONS_SCHEMA = z.object({
  lecons: z.array(z.object({ agent_id: z.string(), texte: z.string(), occurrences: z.number() })),
});

export async function distillerLecons(admin: SupabaseClient) {
  const { data: retours } = await admin.from("retours")
    .select("id, agent_id, correct, commentaire, correction").eq("traite", false).eq("correct", false).limit(200);
  if (!retours?.length) return 0;

  const { data: existantes } = await admin.from("lecons").select("agent_id, texte").neq("statut", "rejetee");

  const { lecons } = await appelerClaude({
    system: `Tu améliores des assistants IA utilisés par des opticiens. À partir des retours négatifs
(erreurs signalées, rejets de mutuelles, blocages), écris des leçons courtes, générales et actionnables
pour éviter que l'erreur se reproduise, par assistant (agent_id).
RÈGLE ABSOLUE : les leçons sont partagées entre tous les magasins. Elles ne doivent contenir AUCUNE
donnée personnelle ni identifiante (nom de patient, de client, de magasin, numéro de dossier, date
de naissance, montant d'un cas précis). Ne répète pas une leçon déjà existante.`,
    schema: LECONS_SCHEMA,
    effort: "high",
    suivi: { route: "job:lecons", categorie: "job" },
    texte: `Leçons existantes :\n${JSON.stringify(existantes ?? [])}\n\nRetours à analyser :\n${JSON.stringify(
      retours.map((r) => ({ agent_id: r.agent_id, probleme: r.commentaire, ce_qu_il_fallait_faire: r.correction })),
    )}`,
    fichiers: [],
  });

  if (lecons.length) await admin.from("lecons").insert(lecons.map((l) => ({ ...l, statut: "proposee" })));
  await admin.from("retours").update({ traite: true }).in("id", retours.map((r) => r.id));
  return lecons.length;
}

/**
 * Ordonnances que le robot n'a pas pu mettre dans les scans du logiciel du magasin :
 * Miya les garde 5 jours, prévient l'opticien (tâche « à scanner avant le JJ/MM »), puis les supprime.
 */
// Compte rendu du robot qui dit que le scan de l'ordonnance n'a pas pu être fait
const SCAN_RATE = /(scan|numéris)[^.]{0,60}(pas|impossible|échou|non fait)|(pas pu|impossible|n'ai pas|échec)[^.]{0,60}(scan|numéris)/i;

/** Le délai de conservation habituel d'une ordonnance temporaire (jours), celui de la tâche « à scanner avant le … ». */
const JOURS_CONSERVATION = 5;
/** Documents temporaires lus par étape et par passage : pages de 200, au plus 5 pages (les plus récents d'abord). */
const PAR_PAGE = 200, PAGES_TEMPORAIRES = 5;

type DocTemporaire = { id: string; owner_id: string; dossier_id: string | null; nom: string; created_at: string; chemin?: string; expire_le?: string | null };

/**
 * Les documents temporaires d'une étape, page par page, les plus récents d'abord : les ordonnances gardées pour un dépôt
 * (qui restent d'un passage à l'autre) n'occupent jamais toute la fenêtre, les nouvelles sont toujours traitées.
 */
async function documentsTemporaires(lire: (de: number, a: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<DocTemporaire[]> {
  const docs: DocTemporaire[] = [];
  const vus = new Set<string>();
  for (let page = 0; page < PAGES_TEMPORAIRES; page++) {
    const { data, error } = await lire(page * PAR_PAGE, (page + 1) * PAR_PAGE - 1);
    if (error) break;
    const lus = (data ?? []) as DocTemporaire[];
    for (const d of lus) if (!vus.has(d.id)) { vus.add(d.id); docs.push(d); }
    if (lus.length < PAR_PAGE) break;
  }
  return docs;
}

/**
 * Les ordonnances temporaires à garder pour l'instant (lib/ordonnance-portail.ts) : leur dossier a une facture « à
 * facturer par vous sur X » (émise ou encore brouillon) et X demande l'ordonnance pour ce dossier (fiche du portail, et
 * pièces ajoutées par la fiche de la mutuelle du dossier : la même décision que la page « À facturer sur les
 * plateformes »), ou le dossier n'a pas encore de facture mais sa règle dit que l'opticien facturera lui-même sur X
 * (gardée au plus JOURS_CONSERVATION jours depuis son arrivée). Elles restent jusqu'au clic « Facturé sur X », puis la
 * règle d'habitude reprend au passage suivant. Lecture impossible : rien n'est supprimé à ce passage (au suivant, si
 * elle réussit). Factures, dossiers et prises en charge lus avec leur magasin (jamais confondus d'un magasin à l'autre).
 */
async function ordonnancesGardees(admin: SupabaseClient, docs: readonly DocTemporaire[]): Promise<(d: DocTemporaire) => boolean> {
  const ids = [...new Set(docs.map((d) => d.dossier_id).filter((x): x is string => typeof x === "string" && !!x))];
  if (!ids.length) return () => false;
  const toutGarder = (d: DocTemporaire) => typeof d.dossier_id === "string" && !!d.dossier_id;
  const factures: FacturePortailLue[] = [], dossiers: DossierOrdonnance[] = [], pecs: PecOrdonnance[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const paquet = ids.slice(i, i + 200);
    const [f, d, p] = await Promise.all([
      admin.from("factures").select("owner_id, dossier_id, statut, details").in("dossier_id", paquet),
      admin.from("dossiers").select("id, owner_id, champs, etape").in("id", paquet),
      admin.from("prises_en_charge").select("owner_id, dossier_id, organisme, plateforme, statut, created_at").in("dossier_id", paquet),
    ]);
    if (f.error || d.error || p.error) return toutGarder;
    factures.push(...((f.data ?? []) as FacturePortailLue[]));
    dossiers.push(...((d.data ?? []) as DossierOrdonnance[]));
    pecs.push(...((p.data ?? []) as PecOrdonnance[]));
  }
  const [fiches, cartes] = await Promise.all([chargerFichesPortail(admin), chargerFacturationPortail(admin)]);
  const gardes = dossiersOrdonnanceGardee(factures, fiches, { dossiers, pecs, cartes });
  const maintenant = Date.now();
  return (d) => ordonnanceGardee(d, gardes, maintenant, JOURS_CONSERVATION);
}

/** Les dossiers de ces documents dont une facture a été facturée par l'opticien sur un portail (vide si la lecture échoue). */
async function facturesDeposees(admin: SupabaseClient, docs: readonly { owner_id?: unknown; dossier_id?: unknown }[]) {
  const ids = [...new Set(docs.map((d) => d.dossier_id).filter((x): x is string => typeof x === "string" && !!x))];
  const factures: FacturePortailLue[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from("factures").select("owner_id, dossier_id, statut, details").in("dossier_id", ids.slice(i, i + 200))
      .eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "envoyee");
    if (error) return new Map<string, { plateforme: string; envoyeeLe: string }>();
    factures.push(...((data ?? []) as FacturePortailLue[]));
  }
  return facturesPortailFaites(factures);
}

export async function ordonnancesTemporaires(admin: SupabaseClient) {
  const ECHECS = ["echec", "besoin_humain", "annulee", "attente_document"];
  let alertes = 0, supprimees = 0;

  // 1. Pas archivées : mission échouée, ou aucune mission depuis 24 h → 5 jours de garde + alerte
  const docs = await documentsTemporaires((de, a) => admin.from("documents")
    .select("id, owner_id, dossier_id, nom, created_at").eq("temporaire", true).is("expire_le", null)
    .order("created_at", { ascending: false }).order("id", { ascending: true }).range(de, a));
  const garderEtape1 = await ordonnancesGardees(admin, docs);
  for (const d of docs) {
    const { data: missions } = await admin.from("missions").select("type, statut, resultat")
      .eq("owner_id", d.owner_id).contains("document_ids", [d.id]);
    // Une mission de vente terminée a fait l'étape « Scan » ; l'archivage terminé est géré par le robot
    const venteFinie = (x: { type: string; statut: string }) => x.statut === "terminee" && x.type !== "archiver_document";
    const enCours = (missions ?? []).some((x) => !ECHECS.includes(x.statut as string) && !venteFinie(x));
    if (enCours) continue;
    const scannee = (missions ?? []).some((x) => venteFinie(x)
      && !SCAN_RATE.test(String((x.resultat as { resume?: string } | null)?.resume ?? "")));
    if (scannee) {
      // Facture encore à facturer sur un portail qui demande l'ordonnance : gardée jusqu'au clic « Facturé sur X »
      if (garderEtape1(d)) continue;
      const { data: doc } = await admin.from("documents").select("chemin").eq("id", d.id).maybeSingle();
      if (doc) await admin.storage.from("documents").remove([doc.chemin as string]);
      await admin.from("documents").delete().eq("id", d.id);
      if (d.dossier_id) {
        await admin.from("observations").insert({ owner_id: d.owner_id, dossier_id: d.dossier_id, auteur: "ia", agent_id: "robot",
          texte: `« ${d.nom} » scannée dans le logiciel par Miya, puis supprimée de Miya.` });
      }
      supprimees++;
      continue;
    }
    const vieux = Date.now() - new Date(d.created_at as string).getTime() > JOUR;
    if (!missions?.length && !vieux) continue;
    const expire = new Date(Date.now() + JOURS_CONSERVATION * JOUR);
    const jjmm = expire.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });
    await admin.from("documents").update({ expire_le: expire.toISOString() }).eq("id", d.id);
    // Une tâche par document (lien.document_id, nommé dans le titre) : deux documents du même dossier sont
    // signalés tous les deux, et un second passage du cron ne recrée pas la tâche d'un document
    const nom = String(d.nom ?? "");
    await creerTache(admin, d.owner_id as string, {
      dossier_id: d.dossier_id as string | null, type: "autre", source: "agent",
      titre: `Ordonnance à scanner dans le logiciel avant le ${jjmm}${nom ? ` : ${nom.length > 60 ? `${nom.slice(0, 59)}…` : nom}` : ""}`,
      detail: `Miya n'a pas réussi à mettre « ${d.nom} » dans les scans de la fiche client. ` +
        `Elle la garde jusqu'au ${jjmm}, puis la supprime : scannez-la dans le logiciel avant cette date.`,
      lien: { document_id: d.id },
    });
    alertes++;
  }

  // 2. Délai dépassé : suppression du fichier et note dans le dossier (les derniers arrivés à échéance d'abord : ceux
  // gardés pour un dépôt, échus depuis longtemps, ne bloquent pas les autres)
  const expires = await documentsTemporaires((de, a) => admin.from("documents")
    .select("id, owner_id, dossier_id, nom, chemin, expire_le, created_at").eq("temporaire", true).lt("expire_le", new Date().toISOString())
    .order("expire_le", { ascending: false }).order("id", { ascending: true }).range(de, a));
  const garderEtape2 = await ordonnancesGardees(admin, expires);
  // Gardée au-delà des 5 jours pour un dépôt sur un portail, puis « Facturé sur X » : la note dit pourquoi elle part maintenant
  const deposees = await facturesDeposees(admin, expires);
  for (const d of expires) {
    // Facture encore à facturer sur un portail qui demande l'ordonnance : gardée jusqu'au clic « Facturé sur X »
    if (garderEtape2(d)) continue;
    await admin.storage.from("documents").remove([d.chemin as string]);
    await admin.from("documents").delete().eq("id", d.id);
    if (d.dossier_id) {
      await admin.from("observations").insert({ owner_id: d.owner_id, dossier_id: d.dossier_id, auteur: "ia", agent_id: "robot",
        texte: noteOrdonnanceSupprimee(String(d.nom ?? ""), { expireLe: d.expire_le as string | null, facture: deposees.get(cleDossier(d.owner_id, d.dossier_id)) }) });
    }
    supprimees++;
  }
  return `ordonnances:${alertes} alerte(s), ${supprimees} supprimee(s)`;
}
