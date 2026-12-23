import "server-only";
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getAgent, ROUTEUR_SCHEMA, ROUTEUR_SYSTEM, SYSTEM_COMMUN } from "./definitions";
import type { Contexte } from "./types";
import { missionDemo, missionsApresAgent } from "@/lib/missions";
import { inscrireUtilisation, rangerDocumentNomme } from "@/lib/documents-rangement";
import { genreAffirmeParLeNom } from "@/lib/nom-document";
import { utilisation } from "@/lib/utilisations-document";
import { creerTache } from "@/lib/taches-ecriture";
import { verifierOperationVente } from "@/lib/vente-garde";
import { dossierDuClient } from "@/lib/dossier-clos-serveur";
import { champsActifs } from "@/lib/champs-dossier-serveur";
import { champsAppris, clesPourAssistant, type ChampAppris } from "@/lib/champs-appris";
import { CHAMPS_NON_NOTES_ASSISTANT, ecrireSurChampsRelus } from "@/lib/champs-ecriture";
import { valideFactureSansTiersPayant } from "@/lib/vente-suivi";
import { SERVICE_INDISPONIBLE, alerterCreateur } from "@/lib/alerte-createur";
import { connaissancesEnTexte, demanderSiNouveau, sansConnaissances } from "@/lib/connaissances-serveur";
import { chargerDefautsPlateformes } from "@/lib/cartes-plateformes";
import { texteToutesReglesMutuelles } from "@/lib/mutuelles-serveur";

const AGENTS_TIERS_PAYANT = new Set(["devis", "facturation", "paiements", "relance", "derogation", "prise_en_charge"]);
import { sujetsDe } from "@/lib/connaissances";
import { estBudgetAtteint, suivreAppel, type Suivi } from "@/lib/ia/budget";
import { dbBudget } from "@/lib/ia/serveur";
import { adapterParams, chaine, lireRoutage, niveauSuivant, parEscalade, verdictStructure, type Niveau } from "@/lib/ia/routeur";

// Créé au premier appel (lit ANTHROPIC_API_KEY) : l'interface fonctionne même sans clé configurée
let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());
const MODELE = "claude-opus-5-5";

export type Fichier = {
  nom: string; type: string; base64: string;
  /**
   * Document déjà rangé dans le dossier : sa date d'arrivée (`documents.created_at`, "" si inconnue). Absent : document
   * qui arrive maintenant (scan, dépôt, pièce jointe d'un courriel).
   */
  arriveLe?: string;
};
export type Resultat =
  | { ok: true; agentId: string; output: Record<string, unknown>; runId: string | null; dossierId: string | null; missionId?: string | null }
  | { ok: false; agentId: string; error: string };

// Champs ajoutés à tous les agents : rattachement au dossier + note de journal
// Champs du dossier que l'agent a appris, en liste (un champ absent garde sa valeur) : un objet
// à 12 champs « nullable » ferait dépasser la limite de l'API (16 paramètres facultatifs)
// La clé est libre : les 12 champs d'origine et ceux que la créatrice a ajoutés à la fiche (liste active, donnée dans la
// demande) ; tout est trié ensuite (lib/champs-appris.ts)
const CHAMPS_DOSSIER = z.array(z.object({ champ: z.string(), valeur: z.string() }));
const CHAMPS_COMMUNS = { client_dossier: z.string().nullable(), observation: z.string(), champs_dossier: CHAMPS_DOSSIER };

const SUPERVISEUR_SYSTEM = `Tu es le superviseur qualité des assistants d'un magasin d'optique.
Vérifie le résultat produit par un assistant : exactitude par rapport au document et à la demande,
calculs (totaux, répartition Sécu / mutuelle / reste à charge), cohérence de la correction optique,
champs manquants, données inventées, ton des messages, présence d'emoji (interdits). Ne signale que de vrais problèmes.
Style d'écriture (identité Miya) :
- Aucun emoji ni pictogramme Unicode décoratif dans le texte que tu rédiges.
- Vouvoiement, phrases courtes, ton professionnel et chaleureux, sans jargon inutile.
- Tu parles à la première personne (« j'ai préparé », « je n'ai pas trouvé »).
- N'affirme jamais qu'une action a été faite (envoi, enregistrement, paiement) si elle n'est pas confirmée.
- Ne modifie jamais le contenu d'origine d'un document : signale plutôt ce qui doit être vérifié.`;
const SUPERVISION_SCHEMA = z.object({ valide: z.boolean(), problemes: z.array(z.string()) });

const IMAGES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageType = (typeof IMAGES)[number];

export async function fichierDepuisFile(f: File | null): Promise<Fichier | null> {
  if (!f || f.size === 0) return null;
  const buf = Buffer.from(await f.arrayBuffer());
  return { nom: f.name, type: f.type, base64: buf.toString("base64") };
}

function blocsFichiers(fichiers: Fichier[]): Anthropic.ContentBlockParam[] {
  const blocs: Anthropic.ContentBlockParam[] = [];
  for (const f of fichiers) {
    if ((IMAGES as readonly string[]).includes(f.type)) {
      blocs.push({ type: "image", source: { type: "base64", media_type: f.type as ImageType, data: f.base64 } });
    } else if (f.type === "application/pdf") {
      blocs.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.base64 } });
    }
  }
  return blocs;
}

// L'API refuse un schéma avec plus de 16 paramètres « nullable » (unions). Au-delà, les champs
// nullable en trop deviennent facultatifs (absents = inconnus), puis on remet null à leur place.
const MAX_UNIONS = 16;

function adapterSchema(s: z.ZodType, budget: { reste: number }): z.ZodType {
  if (s instanceof z.ZodObject) {
    const shape: Record<string, z.ZodType> = {};
    for (const [k, v] of Object.entries(s.shape as Record<string, z.ZodType>)) {
      if (v instanceof z.ZodNullable) {
        const inner = adapterSchema(v.unwrap() as z.ZodType, budget);
        shape[k] = budget.reste-- > 0 ? inner.nullable() : inner.optional();
      } else shape[k] = adapterSchema(v, budget);
    }
    return z.object(shape);
  }
  if (s instanceof z.ZodArray) return z.array(adapterSchema(s.element as z.ZodType, budget));
  return s;
}

function remettreNull(s: z.ZodType, v: unknown): unknown {
  if (s instanceof z.ZodNullable) return v === undefined ? null : remettreNull(s.unwrap() as z.ZodType, v);
  if (s instanceof z.ZodObject && v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const [k, f] of Object.entries(s.shape as Record<string, z.ZodType>)) o[k] = remettreNull(f, o[k]);
    return o;
  }
  if (s instanceof z.ZodArray && Array.isArray(v)) return v.map((x) => remettreNull(s.element as z.ZodType, x));
  return v;
}

/**
 * Appel Claude avec sortie structurée validée par le schéma Zod.
 * Modèle choisi par le routeur (réglage de la créatrice, Opus par défaut) ; escalade vers le haut seulement si la
 * sortie est inutilisable ; un refus de sécurité n'est jamais escaladé.
 */
export async function appelerClaude<S extends z.ZodType>(opts: {
  system: string;
  schema: S;
  effort: "low" | "medium" | "high";
  texte: string;
  fichiers: Fichier[];
  /** Rattachement au budget IA (route, opération, magasin). Tout appel est compté, même sans précision. */
  suivi?: Suivi;
  /** Niveau minimal (escalade décidée par le superviseur) : jamais plus bas que le réglage. */
  aPartirDe?: Niveau;
  /** Rempli avec le niveau de modèle qui a produit le résultat. */
  infos?: { niveau?: Niveau };
}): Promise<z.infer<S>> {
  const suivi: Suivi = opts.suivi ?? { route: "autre", categorie: "standard" };
  const niveaux = chaine(suivi.route, await lireRoutage(dbBudget() as unknown as Parameters<typeof lireRoutage>[0]), opts.aPartirDe);
  const params = {
    model: MODELE,
    max_tokens: 16000,
    // Partie stable en premier pour profiter du cache de prompt
    system: [
      { type: "text", text: SYSTEM_COMMUN },
      { type: "text", text: opts.system, cache_control: { type: "ephemeral" } },
    ] as Anthropic.TextBlockParam[],
    output_config: { effort: opts.effort, format: zodOutputFormat(adapterSchema(opts.schema, { reste: MAX_UNIONS - 1 })) },
    messages: [{ role: "user", content: [...blocsFichiers(opts.fichiers), { type: "text", text: opts.texte }] }] as Anthropic.MessageParam[],
  };
  type Reponse = Awaited<ReturnType<ReturnType<typeof anthropic>["messages"]["parse"]>>;
  const { resultat: response, niveau } = await parEscalade<Reponse | { stop_reason: null; parsed_output: null }>(niveaux,
    async (_modele, niv, i) => {
      try {
        return await suivreAppel(dbBudget(), { ...suivi, escalade: (suivi.escalade ?? 0) + i }, adapterParams(params, niv),
          (p) => anthropic().messages.parse(p as Parameters<ReturnType<typeof anthropic>["messages"]["parse"]>[0], { maxRetries: 0 }));
      } catch (e) {
        // Sortie illisible (le SDK n'a pas pu la lire) : résultat inutilisable → modèle suivant. Toute autre erreur remonte.
        if (niv !== "opus" && e instanceof Error && !estBudgetAtteint(e) && !(e instanceof Anthropic.APIError)) return { stop_reason: null, parsed_output: null };
        throw e;
      }
    },
    (r) => verdictStructure(r, (v) => opts.schema.safeParse(remettreNull(opts.schema, structuredClone(v))).success));
  if (opts.infos) opts.infos.niveau = niveau;

  if (response.stop_reason === "refusal") throw new Error("La demande n'a pas pu être traitée par l'assistant.");
  if (response.stop_reason === "max_tokens") throw new Error("Document trop long : réponse incomplète.");
  if (!response.parsed_output) throw new Error("Réponse illisible, réessayez.");
  return remettreNull(opts.schema, response.parsed_output) as z.infer<S>;
}

async function chargerContexte(
  db: SupabaseClient, ownerId: string, besoins: string[], input: Record<string, string>,
): Promise<Contexte> {
  const { data: magasin } = await db.from("magasins")
    .select("nom, adresse, siret, numero_adeli, finess, telephone, email, mentions_facture, autonomie, parametres")
    .eq("owner_id", ownerId).maybeSingle();
  const ctx: Contexte = { aujourdhui: new Date().toISOString().slice(0, 10), magasin };

  const champsFacture = "numero, client_nom, date_emission, echeance, montant_ttc, part_secu, part_mutuelle, reste_a_charge, montant_paye, statut";
  if (besoins.includes("impayes")) {
    const { data } = await db.from("factures").select(`${champsFacture}, details`).eq("owner_id", ownerId)
      .in("statut", ["emise", "payee_partiel", "en_retard"]).order("date_emission");
    // Une facture pas encore envoyée à la mutuelle, ou dont le montant reste à compléter, n'est pas un impayé
    ctx.impayes = ((data ?? []) as Record<string, unknown>[]).filter((f) => {
      const d = (f.details ?? {}) as Record<string, unknown>;
      return d.envoi_mutuelle !== "a_faire" && d.montant_a_completer !== true;
    }).map(({ details: _details, ...f }) => f);
  }
  if (besoins.includes("facture") && input.facture_id) {
    const { data } = await db.from("factures").select(`${champsFacture}, details`)
      .eq("owner_id", ownerId).eq("id", input.facture_id).maybeSingle();
    ctx.facture = data;
  }
  if (besoins.includes("pec")) {
    const { data } = await db.from("prises_en_charge")
      .select("numero_pec, client_nom, organisme, plateforme, montant_accorde, statut, date_validite, created_at")
      .eq("owner_id", ownerId).in("statut", ["a_envoyer", "envoyee", "accordee"])
      .order("created_at", { ascending: false }).limit(50);
    ctx.pecs = data ?? [];
  }
  return ctx;
}

/** Retrouve (ou crée) le dossier du client par son nom. */
async function dossierPour(db: SupabaseClient, ownerId: string, nom: string | null, dossierId?: string) {
  if (dossierId) return dossierId;
  if (!nom?.trim()) return null;
  const titre = nom.trim();
  const { data: existe } = await db.from("dossiers").select("id").eq("owner_id", ownerId)
    .ilike("titre", titre).is("parent_id", null).is("supprime_le", null).neq("etape", "clos").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (existe) return existe.id as string;
  const { data: cree } = await db.from("dossiers").insert({ owner_id: ownerId, titre }).select("id").single();
  return (cree?.id as string) ?? null;
}

/**
 * Conserve scans, photos et pièces jointes dans le stockage privé + le dossier, sous un nom clair (genre que le nom
 * d'origine affirme, sinon DOCUMENT : jamais un type sans indice ; « Courrier PEC refusée.pdf » : REFUS PEC,
 * « Reponse_PEC.pdf » : DOCUMENT). Un fichier identique déjà dans le dossier n'est pas
 * recréé. « lu » : le titre de l'assistant qui vient de lire ces fichiers (inscription « Lu par Miya »).
 */
export async function conserverFichiers(
  db: SupabaseClient, ownerId: string, dossierId: string | null, fichiers: Fichier[], source: "scan" | "email",
  o: { lu?: string | null } = {},
): Promise<string[]> {
  const ids: string[] = [];
  for (const f of fichiers) {
    const doc = await rangerDocumentNomme(db, {
      ownerId, dossierId, contenu: Buffer.from(f.base64, "base64"), mime: f.type || "application/octet-stream", nomOrigine: f.nom, source,
      sujet: { genre: genreAffirmeParLeNom(f.nom) ?? "autre" }, utilisation: o.lu ? utilisation("lu", { missionTitre: o.lu }) : null,
    });
    if (doc && !ids.includes(doc.id)) ids.push(doc.id);
  }
  return ids;
}

/**
 * Exécute un agent, le fait superviser, l'enregistre, l'inscrit au journal du
 * dossier client et conserve les documents. `db` est le client de l'opticien
 * (RLS) ou le client serveur des tâches planifiées : tout filtre sur ownerId.
 */
export async function executerAgent(
  db: SupabaseClient,
  ownerId: string,
  agentId: string,
  input: Record<string, string>,
  fichiers: Fichier[] = [],
  opts: {
    dossierId?: string; source?: "scan" | "email"; conserver?: boolean; operationId?: string;
    /** Documents déjà rangés dont les fichiers sont lus ici : inscrits « Lu par Miya » une fois la lecture faite. */
    documentsLus?: readonly string[];
  } = {},
): Promise<Resultat> {
  // Un passage (routeur + assistant + superviseur) = une opération pour le plafond de dépense
  const operationId = opts.operationId ?? randomUUID();
  const agent = getAgent(agentId);
  if (!agent) return { ok: false, agentId, error: "Assistant inconnu." };
  const operationSensible = agentId === "facturation" || agentId === "commande_verres" ? agentId : null;
  let dossierVerifie = opts.dossierId;
  // Rattacher le nom à un dossier existant sans en créer un avant la vérification. Facture pour un client dont le seul
  // dossier est clos avec une facture en cours : refusée en nommant ce dossier (pas de second dossier ni de doublon)
  if (operationSensible && !dossierVerifie && input.client?.trim()) {
    const trouve = await dossierDuClient(db, ownerId, input.client);
    if (trouve.erreur) return { ok: false, agentId, error: "Impossible de vérifier le dossier client." };
    if (trouve.id) dossierVerifie = trouve.id;
    else if (operationSensible === "facturation" && trouve.refus) return { ok: false, agentId, error: trouve.refus };
  }
  const garde = operationSensible && dossierVerifie ? await verifierOperationVente(db, ownerId, dossierVerifie, operationSensible) : null;
  if (garde?.erreur) return { ok: false, agentId, error: garde.erreur };
  // Première fois sur ce sujet (ex. première PEC Almerys) : la fenêtre de questions s'ouvrira pour l'opticien
  await demanderSiNouveau(db, ownerId, sujetsDe({
    agentId, plateforme: [input.plateforme, input.mutuelle, input.organisme].filter(Boolean).join(" "), verrier: input.verrier,
  }));
  if (agent.fichier === "requis" && fichiers.length === 0)
    return { ok: false, agentId, error: "Ajoutez une photo ou un PDF." };

  // Mode démo : aucun appel à Claude, aucun crédit consommé
  const { data: demo } = await db.from("magasins").select("mode_demo").eq("owner_id", ownerId).maybeSingle();
  if (demo?.mode_demo) {
    if (!agent.directe) {
      return { ok: false, agentId, error: "Mode démo actif : cet assistant a besoin de l'intelligence artificielle. Désactivez le mode démo dans Réglages pour l'utiliser." };
    }
    const missionId = await missionDemo(db, ownerId, agentId, agent.titre, input);
    if (!missionId) return { ok: false, agentId, error: "Ajoutez d'abord le site concerné dans Sites et accès." };
    return { ok: true, agentId, output: { mode: "démo" }, runId: null, dossierId: null, missionId };
  }

  try {
    const ctx = await chargerContexte(db, ownerId, agent.besoins, input);

    // Leçons validées, partagées entre tous les magasins (amélioration continue)
    const { data: lecons } = await db.from("lecons").select("texte")
      .eq("agent_id", agentId).eq("statut", "validee").order("created_at");
    const system = lecons?.length
      ? `${agent.system}\n\nLeçons tirées des retours (à appliquer) :\n${lecons.map((l) => `- ${l.texte}`).join("\n")}`
      : agent.system;

    const regles = (ctx.magasin?.parametres ?? {}) as Record<string, unknown>;
    const contraintes = garde?.garanties
      ? `\n\nVente sans tiers payant. Total TTC vérifié : ${(garde.garanties.remboursementCentimes + garde.garanties.resteCentimes) / 100} EUR. Le remboursement est une estimation à verser ultérieurement au client : ce n'est pas une PEC ni un règlement à recevoir par le magasin. Sur la facture, indique tiers_payant « aucun », part_secu 0, part_mutuelle 0 et reste_a_charge égal au total TTC.`
      : "";
    // Règles mutuelles / tiers payant : seulement pour les assistants qui en ont besoin
    const reglesMutuelles = AGENTS_TIERS_PAYANT.has(agentId) ? await texteToutesReglesMutuelles(db, ownerId) : "";
    // Les champs de la fiche du dossier (liste réglée par la créatrice) : les clés possibles de « champs_dossier »
    const listeChamps = await champsActifs(db);
    const clesFiche = clesPourAssistant(listeChamps);
    const texte = `Règles du magasin (questionnaire d'accueil) : ${JSON.stringify(sansConnaissances(regles))}\n${connaissancesEnTexte(regles, await chargerDefautsPlateformes(db))}${reglesMutuelles ? `\n\n${reglesMutuelles}` : ""}\n\n${agent.prompt(input, ctx)}${contraintes}${clesFiche ? `\n\nChamps de la fiche du dossier (clés possibles de « champs_dossier », avec ce que chacun attend ; une valeur s'écrit comme le champ l'attend) :\n${clesFiche}` : ""}`;
    const infos: { niveau?: Niveau } = {};
    const produire = async (aPartirDe?: Niveau, rang = 0) => (await appelerClaude({
      // Actions directes : préparation rapide, le robot vérifie de toute façon sur la plateforme
      system, schema: agent.schema.extend(CHAMPS_COMMUNS), effort: agent.directe ? "low" : agent.effort, texte, fichiers,
      suivi: { ownerId, operationId, route: `agent:${agentId}`, categorie: "agent", escalade: rang }, aPartirDe, infos,
    })) as Record<string, unknown>;
    let output = await produire();

    // Supervision : un second passage de Claude contrôle le résultat.
    // Pas pour les actions directes : le robot part tout de suite et vérifie sur la plateforme.
    if (agent.id !== "courrier" && !agent.directe) {
      const superviser = () => appelerClaude({
        system: SUPERVISEUR_SYSTEM, schema: SUPERVISION_SCHEMA, effort: "medium", fichiers,
        suivi: { ownerId, operationId, route: `superviseur:${agentId}`, categorie: "agent" },
        texte: `Tâche de l'assistant « ${agent.titre} » :\n${agent.system}\n\nDemande :\n${texte}\n\nRésultat :\n${JSON.stringify(output)}`,
      });
      let controle = await superviser();
      // Résultat d'un modèle moins cher rejeté par le superviseur : refait sur le modèle suivant (vers le haut seulement)
      for (let rang = 1; !controle.valide && infos.niveau && niveauSuivant(infos.niveau); rang++) {
        output = await produire(niveauSuivant(infos.niveau)!, rang);
        controle = await superviser();
      }
      output.supervision = controle;
      if (!controle.valide) {
        output.points_a_verifier = [
          ...((output.points_a_verifier as string[] | undefined) ?? []),
          ...controle.problemes.map((p) => `Contrôle : ${p}`),
        ];
      }
    }

    // Le nom lu par l'assistant peut différer de celui saisi : même contrôle avant de créer un dossier pour une facture
    if (operationSensible === "facturation" && !dossierVerifie && String(output.client_dossier ?? "").trim()) {
      const lu = await dossierDuClient(db, ownerId, String(output.client_dossier));
      if (lu.erreur) return { ok: false, agentId, error: "Impossible de vérifier le dossier client." };
      if (!lu.id && lu.refus) return { ok: false, agentId, error: lu.refus };
    }
    const dossierId = await dossierPour(db, ownerId, output.client_dossier as string | null, dossierVerifie);
    if (operationSensible && dossierId) {
      // Relire la décision après le modèle : l’opticien peut retirer son accord pendant l’attente.
      const actuelle = await verifierOperationVente(db, ownerId, dossierId, operationSensible);
      if (actuelle.erreur) return { ok: false, agentId, error: actuelle.erreur };
      if (actuelle.garanties && !valideFactureSansTiersPayant(output, actuelle.garanties)) {
        return { ok: false, agentId, error: "La facture proposée ne correspond pas au total vérifié ou au règlement sans tiers payant. Aucune facture n’a été émise." };
      }
    }

    const { data: run } = await db.from("agent_runs").insert({
      owner_id: ownerId, agent_id: agentId, dossier_id: dossierId, facture_id: input.facture_id || null,
      input: { ...input, fichiers: fichiers.map((f) => f.nom) }, output,
    }).select("id").single();

    if (dossierId) {
      // Ce que Miya lit dans un document passe devant une valeur saisie par l'opticien (sauf une lecture qu'il a déjà
      // corrigée ; un état corrigé revient avec un fait nouveau, par exemple des documents tous arrivés après la
      // correction) : quand elle la remplace, l'observation le dit. Sans document, ce n'est pas une lecture : une valeur
      // saisie par l'opticien est gardée
      const avecDocument = fichiers.length > 0;
      const arrivesMaintenant = new Date().toISOString();
      const documents = fichiers.map((f) => ({ nom: f.nom, le: f.arriveLe ?? arrivesMaintenant }));
      const resume = String(output.observation ?? "").slice(0, 500);
      // Champs relus juste avant d'écrire, écriture seulement si le dossier n'a pas bougé (sinon relu et recalculé) :
      // une saisie, une marque ou l'historique écrits pendant la lecture du document ne sont jamais perdus
      const ecriture = await ecrireSurChampsRelus(db, ownerId, dossierId, (champs) => {
        const lus = champsAppris(champs, listeChamps, (output.champs_dossier ?? []) as ChampAppris[],
          avecDocument ? "dans le document" : "par l'assistant", { garderSaisies: !avecDocument, documents });
        return { maj: Object.keys(lus.ecrire).length ? { champs: lus.champs, resume } : null, resultat: lus.notes };
      });
      // Écriture impossible : rien n'a été noté, aucune phrase « j'ai mis … » ; la conversation le dit
      const notes = ecriture.ok ? ecriture.resultat : ecriture.raison === "absent" ? [] : [CHAMPS_NON_NOTES_ASSISTANT];
      // Rien à écrire dans les champs (ou écriture impossible) : le résumé du dossier est mis à jour seul
      if (!ecriture.ok || !ecriture.ecrit) {
        await db.from("dossiers").update({ updated_at: new Date().toISOString(), resume }).eq("id", dossierId).eq("owner_id", ownerId);
      }
      await db.from("observations").insert({
        owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: agentId,
        texte: [String(output.observation ?? ""), ...notes].filter(Boolean).join("\n"),
      });
    }
    // Les ordonnances ne sont jamais stockées : lues par Claude puis oubliées
    const contientOrdonnance = agent.conserverDocuments === false || output.contient_ordonnance === true;
    if (opts.conserver !== false && !contientOrdonnance && fichiers.length) {
      await conserverFichiers(db, ownerId, dossierId, fichiers, opts.source ?? "scan", { lu: agent.titre });
    }
    for (const id of new Set(opts.documentsLus ?? [])) {
      await inscrireUtilisation(db, ownerId, id, utilisation("lu", { missionTitre: agent.titre })).catch(() => false);
    }
    // Ce que Claude fait ensuite lui-même sur le web : PEC, commandes, archivage dans le
    // logiciel (l'ordonnance y est déposée puis supprimée de la plateforme)
    const missionId = await missionsApresAgent(db, ownerId, {
      agentId, output, runId: run?.id ?? null, dossierId, fichiers, magasin: ctx.magasin, contientOrdonnance,
    });
    // Action directe : les points à vérifier sont traités sur place par le robot (ou avec l'opticien en direct)
    if (!agent.directe || !missionId) {
      await tacheSiBesoin(db, ownerId, agent.titre, output, run?.id ?? null, dossierId, input.facture_id);
    }
    return { ok: true, agentId, output, runId: run?.id ?? null, dossierId, missionId };
  } catch (e) {
    await db.from("agent_runs").insert({ owner_id: ownerId, agent_id: agentId, input, statut: "erreur" });
    await creerTache(db, ownerId, {
      type: "blocage", source: "agent", dossier_id: opts.dossierId ?? null,
      titre: `${agent.titre} : je n'ai pas pu terminer`,
      detail: `${e instanceof Error ? e.message : "Erreur inconnue"}\nDemande : ${JSON.stringify(input).slice(0, 500)}`,
    });
    // Panne de l'IA (crédits, clé) : message neutre pour l'opticien, vraie raison pour le créateur
    if ((e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) || e instanceof Anthropic.AuthenticationError) {
      await alerterCreateur("IA indisponible : crédits épuisés ou clé invalide",
        `${e instanceof Error ? e.message : String(e)}\nRechargez les crédits sur console.anthropic.com (Billing) ou vérifiez ANTHROPIC_API_KEY sur Vercel.`);
    }
    const message =
      estBudgetAtteint(e)
        ? (e.raison === "operation"
          ? "Cette demande a atteint son plafond de dépense : je me suis arrêtée proprement. Rien n'a été envoyé ; vous pouvez la relancer."
          : SERVICE_INDISPONIBLE)
      : e instanceof Anthropic.APIError && /credit balance/i.test(e.message)
        ? SERVICE_INDISPONIBLE
      : e instanceof Anthropic.RateLimitError ? "Trop de demandes en même temps, réessayez dans une minute."
      : e instanceof Anthropic.AuthenticationError ? SERVICE_INDISPONIBLE
      : e instanceof Anthropic.APIError ? `Service Miya momentanément indisponible (${e.status}), réessayez dans quelques minutes.`
      : e instanceof Error ? e.message
      : "Erreur inconnue.";
    return { ok: false, agentId, error: message };
  }
}

/** Crée une tâche « À faire » quand l'agent ne peut pas conclure seul. */
async function tacheSiBesoin(
  db: SupabaseClient, ownerId: string, titreAgent: string, o: Record<string, unknown>,
  runId: string | null, dossierId: string | null, factureId?: string,
) {
  const points = [
    ...((o.points_a_verifier as string[] | undefined) ?? []),
    ...((o.alertes as string[] | undefined) ?? []),
    ...((o.champs_manquants as string[] | undefined) ?? []).map((c) => `Champ manquant : ${c}`),
  ];
  const incertain = o.niveau_confiance === "faible" || o.recevable === "a_verifier";
  if (!points.length && !incertain) return;
  await creerTache(db, ownerId, {
    type: "verification", source: "agent", dossier_id: dossierId, facture_id: factureId || null,
    titre: `${titreAgent}${o.client_dossier ? ` (${o.client_dossier})` : ""} : ${points.length || 1} point(s) à vérifier`,
    detail: (incertain ? ["Résultat incertain : merci de relire avant d'utiliser."] : []).concat(points).join("\n"),
    lien: { run_id: runId },
  });
}

/** Dépôt libre sur l'accueil : Claude choisit l'assistant puis l'exécute. */
export async function traiterDepot(
  db: SupabaseClient, ownerId: string, texte: string, fichiers: Fichier[],
): Promise<Resultat> {
  const { data: demo } = await db.from("magasins").select("mode_demo").eq("owner_id", ownerId).maybeSingle();
  if (demo?.mode_demo) {
    return { ok: false, agentId: "", error: "Mode démo actif : la zone de dépôt a besoin de l'intelligence artificielle. Utilisez les tuiles Facture, Prise en charge, RA ou Commande, ou désactivez le mode démo dans Réglages." };
  }
  const operationId = randomUUID();
  try {
    const route = await appelerClaude({
      system: ROUTEUR_SYSTEM, schema: ROUTEUR_SCHEMA, effort: "low", fichiers,
      suivi: { ownerId, operationId, route: "routeur", categorie: "agent" },
      texte: `Demande de l'opticien : ${texte || "(aucun texte, voir document joint)"}`,
    });
    const input = Object.fromEntries(route.champs.map((c) => [c.nom, c.valeur]));
    if (route.agent === "courrier" && !input.texte) input.texte = texte;
    return executerAgent(db, ownerId, route.agent, input, fichiers, { operationId });
  } catch (e) {
    if (estBudgetAtteint(e)) return { ok: false, agentId: "", error: SERVICE_INDISPONIBLE };
    return { ok: false, agentId: "", error: e instanceof Error ? e.message : "Erreur inconnue." };
  }
}
