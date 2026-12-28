import "server-only";
import { estBudgetAtteint } from "@/lib/ia/budget";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { champsActifs } from "@/lib/champs-dossier-serveur";
import { champsAppris, champsPourAssistant, clesPourAssistant } from "@/lib/champs-appris";
import { CHAMPS_NON_NOTES_MESSAGE, ecrireSurChampsRelus } from "@/lib/champs-ecriture";
import { accesDeLaTacheDuMoment, autresALaReprise, instructionsSitesALaReprise, missionDepuisSavoir } from "@/lib/savoirs";
import { chercherAcces } from "@/lib/missions";
import { messageAccesManquant } from "@/lib/versions-action";
import { AGENTS, getAgent } from "./definitions";
import { appelerClaude, executerAgent, type Fichier } from "./run";
import { alerterCreateur } from "@/lib/alerte-createur";
import { AGENT_CONFIRMATION, confirmationValide, messageConfirmation, questionSuiviPec, reponseSuiviPec, sensibleDeLaDecision, type MissionSuivie, type PecSuivie } from "@/lib/conversation-garde";
import { estUneReprise, instructionsDeReprise } from "@/lib/reprise-mission";
import { messagePecDejaEnvoyee, pecDejaEnvoyee } from "@/lib/garde-mission";
import { alerteOutilsAbsents, blocMoyensMissions, CONSIGNE_MOYENS, outilsAbsents, reponseSansPromesse, texteCommentaire, type AccesNomme, type MissionMoyens, type PieceNommee } from "@/lib/conversation-moyens";
import { jourParis, libelleEtapeDossier } from "@/lib/facture-logiciel";
import { creerTache, fermerTachesDeMission } from "@/lib/taches-ecriture";
import { tacheDeConversation } from "@/lib/taches-conversation";
import { STATUTS_ARRETES } from "@/lib/fiche-dossier";
import { donneesSansReglee, marquerMissionReglee } from "@/lib/missions-reglees";
import { relanceRetenue } from "@/lib/relance-reglee";
import { donneesSansMarquePause, pauseDeLaMission, resultatSansMarquePause, STATUT_EN_PAUSE } from "@/lib/mission-pause";
import { PAUSE_ETAPES } from "@/lib/robot-etapes";
import { champsAvecEtapeChangee, champsAvecEtapeNotee, phraseProposition, propositionTache } from "@/lib/changer-tache";
import { departsDuMagasin } from "@/lib/departs-serveur";
import { ETAPES_FERMEES, factureAFacturerSurPortail, facturesEnTexte, refusFermeture, type FactureDuDossier } from "@/lib/dossier-clos-garde";
import { AGENT_DEPOT_PORTAIL, questionDepot, regleSoiMeme, reponseApresDepot, reponseDepot } from "@/lib/depot-portail";
import { enregistrerEnvoiFacture } from "@/lib/facturer-chaine-serveur";
import { messagePause, mettreEnPauseMission, PAUSABLES } from "@/lib/mission-pause-serveur";
import { nomsDuDossier, type PecMission } from "@/lib/contexte-dossier";
import { ligneSitesDuDossier } from "@/lib/sites-dossier";
import { autresTachesDuCatalogue } from "@/lib/tache-serveur";

const SYSTEM = `Tâche : l'opticien vient d'écrire un commentaire dans le fil d'un dossier client.
Tu es Miya, son assistante : lis le commentaire avec tout le contexte du dossier et AGIS.

Ce que tu peux faire (une seule action principale) :
- "relancer_mission" : une mission du robot sur ce dossier s'est arrêtée (échec, crédits épuisés,
  besoin d'aide, à valider, en pause) et l'opticien veut qu'elle reprenne → donne son id. Une mission en pause
  (statut en_pause, ou « mise en pause par l'opticien ») a été arrêtée volontairement, ou mise en pause par Miya
  au bout de ses étapes (« mise en pause par Miya au bout de ses étapes ») : ne la relance que si l'opticien le
  demande ; elle repart d'où elle s'était arrêtée, sans refaire ce qui est fait.
- "consigne_mission" : une mission est en cours ou attend de l'aide et le commentaire est une
  indication pour le robot (ex. « le n° adhérent est 123 ») → donne son id ; le texte de la consigne
  part au robot.
- "agent" : lancer un assistant (devis, facture, prise en charge, commande de verres…) → donne son
  id et ses entrées. Pour reprendre un assistant qui a échoué, reprends les entrées de la tâche de
  blocage en les complétant avec le commentaire.
- "tache_miya" : lancer une tâche navigateur sur ce dossier → donne son id. Choisis-la dès que l'opticien demande
  quelque chose qu'une tâche de la liste sait faire (« va facturer sur le site »), même si les missions précédentes
  sont terminées : une nouvelle mission part, avec le logiciel, la messagerie et les sites de ce dossier
  (voir « Sites de ce dossier »). Une seule tâche par réponse.
- "mission_reglee" : l'opticien dit avoir fait LUI-MÊME ce qu'une mission arrêtée de ce dossier devait faire
  (statut échec, besoin_humain, attente_document, pause_budget ou en_pause ; ex. « je l'ai facturé sur Mercer », « la PEC
  est faite ») → donne son id. La mission n'est pas relancée, sa carte disparaît de la fiche ; dis-le dans ta
  réponse. Si tu n'es pas sûr de quelle mission il s'agit, choisis "aucune", ne marque rien et demande-lui laquelle.
- "pause_mission" : l'opticien demande d'arrêter, de stopper ou de mettre en pause une mission du robot qui est en cours
  ou en attente sur ce dossier (« arrête la mission du robot », « stoppe Miya ») → donne son id. Miya s'arrête au
  prochain geste, garde ce qui est fait, et la mission pourra reprendre (« Reprendre » sur sa page).
- "aucune" : simple note pour l'équipe, question à laquelle tu réponds, ou demande impossible.

Arrêter une mission ne change JAMAIS l'étape du dossier : l'étape « Clos » n'arrête pas le robot. Ne change l'étape que
si l'opticien demande clairement de changer l'étape elle-même (« passe le dossier en Clos », « dossier terminé, classe-le »).
Jamais « Clos » ni « Sans suite » pour un dossier dont une facture est encore « à facturer sur » une plateforme (voir
« Factures ») : la facture n'est pas finie, laisse l'étape et dis-le.

En plus, si le commentaire le dit clairement : mets à jour les champs du dossier (liste vide = rien à changer),
change l'étape, ajoute une tâche « À faire » pour l'opticien (au plus une : plusieurs étapes vont dans la même
liste ; seulement pour CE dossier et CE client, jamais pour un autre client ; rien qui soit déjà dans « Tâches à faire »).
Une valeur de champ s'écrit comme le champ l'attend (un choix de sa liste, un montant en chiffres, une date JJ/MM/AAAA).
Une mission marquée « (déjà réglée par l'opticien) » : ne la relance jamais et ne lui envoie aucune consigne, sauf si
l'opticien le demande clairement dans son commentaire.

Champ « reponse » : ce que tu écris dans le fil, court, en t'adressant à l'opticien (« Je relance… »,
« C'est noté… »). Si le commentaire est une simple note entre collègues qui ne te demande rien,
mets repondre = false. N'invente jamais une donnée.

${CONSIGNE_MOYENS}
- Exception : quand le site demandé a un accès enregistré dans « Sites & accès » et qu'une tâche de la liste sait
  faire la demande, ne réponds pas que la mission n'y a pas accès (« la mission n'a accès qu'à… ») : lance cette
  tâche ("tache_miya"). Si aucune tâche ne sait le faire, dis-le simplement.`;

const SCHEMA = z.object({
  repondre: z.boolean(),
  reponse: z.string(),
  action: z.enum(["aucune", "relancer_mission", "consigne_mission", "agent", "tache_miya", "mission_reglee", "pause_mission"]),
  mission_id: z.string().nullable(),
  consigne: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_entrees: z.array(z.object({ cle: z.string(), valeur: z.string() })),
  utiliser_documents: z.boolean(),
  tache_miya_id: z.string().nullable(),
  nouvelle_etape: z.enum(ETAPES).nullable(),
  // Liste plutôt qu'objet à champs facultatifs : l'API limite le nombre de paramètres « nullable »
  // Clé libre (champs d'origine et champs ajoutés par la créatrice), triée ensuite par lib/champs-appris.ts
  champs_a_modifier: z.array(z.object({ champ: z.string(), valeur: z.string() })),
  taches_a_creer: z.array(z.string()),
});

const ARRETEES = ["a_valider", "echec", "besoin_humain", STATUT_EN_PAUSE];
/**
 * Qui a mis la mission en pause, dit à l'assistant : Miya au bout de ses étapes (« en_pause » ou son repli), sinon
 * l'opticien pour le repli « besoin_humain » d'une pause (le statut « en_pause » se lit de lui-même).
 */
const notePause = (m: { statut: unknown; pause?: unknown; pause_raison?: unknown }): string => {
  const p = pauseDeLaMission({ statut: m.statut, resultat: { pause: m.pause, raison: m.pause_raison } });
  if (p?.par === PAUSE_ETAPES) return " (mise en pause par Miya au bout de ses étapes)";
  return p && m.statut !== STATUT_EN_PAUSE ? " (mise en pause par l'opticien)" : "";
};
/** Les sites complémentaires d'une tâche publiée (noms enregistrés avec sa première étape), pour la liste des tâches. */
const sitesEnPlus = (v: unknown) => {
  const noms = Array.isArray(v) ? v.filter((n): n is string => typeof n === "string" && !!n.trim()) : [];
  return noms.length ? ` · sites complémentaires : ${noms.join(", ")}` : "";
};
const ACTIVES = ["en_cours", "prise_en_main", "en_attente", "besoin_humain"];
export const LISIBLES = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];

export type Reaction = { missionId?: string | null; erreur?: string };

/** Miya lit un commentaire laissé sur un dossier et agit en conséquence. */
export async function reagirAuCommentaire(
  db: SupabaseClient, ownerId: string, dossierId: string, commentaire: string,
): Promise<Reaction> {
  const dire = (texte: string, agentId = "commentaire") =>
    db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: agentId, texte });

  const { data: mag } = await db.from("magasins").select("mode_demo").eq("owner_id", ownerId).maybeSingle();
  if (mag?.mode_demo) {
    await dire("Mode démo actif : je ne lis pas les commentaires. Désactivez-le dans Réglages pour que j'agisse.");
    return {};
  }

  const { data: d } = await db.from("dossiers").select("titre, type, etape, champs, resume").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (!d) return {};

  // « Où en est ma PEC ? » : le dernier résultat enregistré, sans relancer la demande ni appeler l'IA
  if (questionSuiviPec(commentaire)) {
    const { data: pec } = await db.from("prises_en_charge")
      .select("id, statut, numero_pec, organisme, plateforme, montant_demande, montant_accorde, date_validite, motif, details, updated_at")
      .eq("dossier_id", dossierId).eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const { data: mission } = pec
      ? await db.from("missions").select("statut, resultat, donnees").eq("pec_id", pec.id).eq("owner_id", ownerId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle()
      : { data: null };
    await dire(reponseSuiviPec((pec as PecSuivie | null) ?? null, (mission as MissionSuivie | null) ?? null));
    return {};
  }
  const titreDossier = d.titre as string;
  // La créatrice (rôle posé par le serveur) peut aussi lancer ses tâches non publiées, sur un dossier de son magasin
  const createur = await estCreatrice(db, ownerId);
  // Ses tâches non publiées proposables : la même règle que l'écran « Confier » (autresTachesDossier) : ni version d'une
  // action, ni brouillon « point de départ », ni proposition non validée
  const aFormerIds = createur ? new Set((await autresTachesDuCatalogue(ownerId, true)).aFormer.map((t) => t.id)) : new Set<string>();
  const [{ data: obs }, { data: missions }, { data: taches }, { data: docs }, { data: savoirs }, { data: dernierePec }] = await Promise.all([
    db.from("observations").select("auteur, agent_id, texte, created_at").eq("dossier_id", dossierId)
      .order("created_at", { ascending: false }).limit(20),
    db.from("missions").select("id, titre, statut, type, created_at, updated_at, acces_id, autres_acces_ids, document_ids, reglee:donnees->reglee, savoir_faire_id:donnees->>savoir_faire_id, pause:resultat->>pause, pause_raison:resultat->>raison").eq("dossier_id", dossierId).eq("owner_id", ownerId)
      .order("created_at", { ascending: false }).limit(10),
    db.from("taches").select("titre, detail, type").eq("dossier_id", dossierId).eq("statut", "a_faire"),
    db.from("documents").select("id, nom, type, chemin, created_at").eq("dossier_id", dossierId).order("created_at", { ascending: false }).limit(10),
    // Avec les noms de leurs sites complémentaires (première étape) : la conversation ne dit plus qu'une tâche « n'ouvre
    // que » son site principal quand elle en ouvre d'autres
    createur
      ? db.from("savoir_faire").select("id, titre, site, description, publie, owner_id, sites:etapes->0->sites").or(`publie.eq.true,owner_id.eq.${ownerId}`)
      : db.from("savoir_faire").select("id, titre, site, description, publie, owner_id, sites:etapes->0->sites").eq("publie", true),
    db.from("prises_en_charge").select("organisme, plateforme").eq("dossier_id", dossierId).eq("owner_id", ownerId)
      .order("created_at", { ascending: false }).limit(1),
  ]);

  // Ce que les missions peuvent ouvrir et joindre : des noms seulement (jamais identifiant ni mot de passe)
  const idsPieces = [...new Set((missions ?? []).flatMap((m) => (m.document_ids ?? []) as string[]))];
  const [{ data: accesMagasin }, { data: piecesMissions }, { data: facturesDossier }] = await Promise.all([
    db.from("acces").select("id, nom, type").eq("owner_id", ownerId).order("nom"),
    idsPieces.length ? db.from("documents").select("id, nom").eq("owner_id", ownerId).in("id", idsPieces) : Promise.resolve({ data: [] as PieceNommee[] }),
    // Étape « Facturé » : la facture est-elle envoyée ? (« Facturé · pas encore envoyé » sinon). Toute étape : une
    // facture encore à facturer sur une plateforme (ligne « Factures », et jamais « Clos » tant qu'elle n'est pas faite)
    db.from("factures").select("numero, statut, details, created_at").eq("dossier_id", dossierId).eq("owner_id", ownerId),
  ]);
  // « Je l'ai réglé moi-même » sur un dossier dont une facture est encore à facturer sur un portail : UNE question
  // (« Déposé sur X ? »), puis « Facturé sur X » à la date donnée, ou « Pas encore » noté (lib/depot-portail.ts). Réponse
  // pas comprise : le message suit le chemin habituel.
  if (await depotSurPortail()) return {};
  // Pour une mission arrêtée (qui peut être relancée) : les sites que sa tâche lui donnera en repartant (site
  // complémentaire ajouté depuis sa création), des accès de ce magasin seulement. Trois missions au plus.
  const enPlus = new Map<string, string[]>();
  await Promise.all((missions ?? []).filter((x) => ARRETEES.includes(x.statut as string) && x.savoir_faire_id).slice(0, 3).map(async (m) => {
    const actuels = new Set([m.acces_id, ...((m.autres_acces_ids ?? []) as string[])].filter(Boolean));
    const ids = (await accesDeLaTacheDuMoment(db, ownerId, { donnees: { savoir_faire_id: m.savoir_faire_id }, dossier_id: dossierId, acces_id: m.acces_id as string | null }))
      .filter((id) => !actuels.has(id));
    if (ids.length) enPlus.set(m.id as string, ids);
  }));
  const moyens = (missions ?? []).map((m) => ({ ...m, a_la_relance: enPlus.get(m.id as string) ?? null })) as MissionMoyens[];
  const accesNommes = (accesMagasin ?? []) as AccesNomme[];

  // La liste des champs de la fiche (réglée par la créatrice) : clés que Miya peut remplir
  const listeChamps = await champsActifs(db);
  const contexte = [
    `Dossier : ${d.titre} (${d.type ?? "Lunettes"}), étape « ${libelleEtapeDossier(d.etape, ETAPE_LIBELLE, (facturesDossier ?? []) as { statut: string; details: unknown }[])} ».`,
    `Résumé : ${d.resume || "—"}`,
    `Factures : ${facturesEnTexte((facturesDossier ?? []) as FactureDuDossier[])}`,
    `Champs : ${JSON.stringify(champsPourAssistant(d.champs))}`,
    `Champs de la fiche (clés possibles de « champs_a_modifier », avec ce que chacun attend) :\n${clesPourAssistant(listeChamps, (d.type as string | null) ?? null) || "—"}`,
    `Fil (du plus récent au plus ancien) :\n${(obs ?? []).map((o) => `- ${o.created_at.slice(0, 16)} ${o.auteur === "ia" ? `Miya (${o.agent_id ?? ""})` : "Opticien"} : ${o.texte}`).join("\n") || "—"}`,
    `Missions du robot :\n${(missions ?? []).map((m) => `- id ${m.id} · ${m.titre} · statut ${m.statut}${notePause(m)}${m.reglee ? " (déjà réglée par l'opticien)" : ""} · maj ${String(m.updated_at ?? m.created_at).slice(0, 16)}`).join("\n") || "aucune"}`,
    blocMoyensMissions(moyens, accesNommes, (piecesMissions ?? []) as PieceNommee[]),
    `Tâches à faire :\n${(taches ?? []).map((t) => `- [${t.type}] ${t.titre}${t.detail ? ` — ${String(t.detail).slice(0, 600)}` : ""}`).join("\n") || "aucune"}`,
    `Documents joints : ${(docs ?? []).map((x) => x.nom).join(", ") || "aucun"}`,
    `Assistants disponibles :\n${AGENTS.map((a) => `- ${a.id} : ${a.titre} — entrées : ${a.champs.map((c) => `${c.name}${c.options ? ` (${c.options.join(" | ")})` : ""}`).join(", ") || "aucune"}`).join("\n")}`,
    `Tâches navigateur publiées :\n${(savoirs ?? []).filter((s) => s.publie || aFormerIds.has(s.id as string)).map((s) => `- id ${s.id} : ${s.titre}${s.site ? ` (${s.site})` : ""}${sitesEnPlus(s.sites)}${s.publie ? "" : " — à former, créatrice seule : Miya la fait seule, selon les autorisations du magasin ; pour une action sur une plateforme ou une mutuelle, elle propose ensuite ses étapes à la créatrice"}`).join("\n") || "aucune"}`,
    ligneSitesDuDossier(nomsDuDossier(d.champs, ((dernierePec ?? [])[0] as PecMission | undefined) ?? null), accesNommes),
  ].join("\n\n");

  // « Je confirme » juste après une demande de confirmation de Miya : valable pour cette demande seulement
  const confirme = confirmationValide(commentaire, obs ?? []);
  let r: z.infer<typeof SCHEMA>;
  try {
    r = await appelerClaude({
      system: SYSTEM, schema: SCHEMA, effort: "medium", fichiers: [],
      suivi: { ownerId, route: "commentaire", categorie: "commentaire" },
      texte: texteCommentaire(contexte, commentaire, { confirme, alerte: alerteOutilsAbsents(outilsAbsents(commentaire, moyens, accesNommes)) }),
    });
  } catch (e) {
    const panne = (e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) || e instanceof Anthropic.AuthenticationError;
    if (panne) await alerterCreateur("IA indisponible : crédits épuisés ou clé invalide", `${e instanceof Error ? e.message : String(e)}\nRechargez les crédits sur console.anthropic.com (Billing).`);
    const msg = panne || estBudgetAtteint(e)
      ? "Je suis momentanément indisponible : l'équipe Miya a été prévenue. Réécrivez votre message dans quelques minutes."
      : "Je n'ai pas pu lire votre message. Réessayez dans un instant.";
    // Le détail technique va au créateur, jamais à l'opticien
    if (!panne) await alerterCreateur("Miya n'a pas pu lire un message de dossier", `${e instanceof Error ? e.message : String(e)}`.slice(0, 1500));
    await dire(`${msg}`);
    return { erreur: msg };
  }

  // Annuler une PEC, annuler une commande, modifier une facture déjà émise : rien n'est fait sans « Je confirme ».
  // « mission_reglee » ne fait rien partir : « j'ai annulé la PEC moi-même » marque la mission, sans confirmation ;
  // « pause_mission » n'annule rien (la mission reprend où elle s'est arrêtée) : pas de confirmation non plus
  const sensible = r.action === "mission_reglee" || r.action === "pause_mission" ? null : sensibleDeLaDecision(commentaire, {
    action: r.action, agentId: r.agent_id, consigne: r.consigne,
    entrees: Object.fromEntries(r.agent_entrees.map((e) => [e.cle, e.valeur])),
    tacheTitre: r.action === "tache_miya" ? (savoirs ?? []).find((x) => x.id === r.tache_miya_id)?.titre ?? null : null,
    typeMission: (missions ?? []).find((m) => m.id === r.mission_id)?.type ?? null,
  });
  if (sensible && !confirme) {
    await dire(messageConfirmation(sensible), AGENT_CONFIRMATION);
    return {};
  }

  // Champs, étape, tâches : ce que le commentaire dit clairement
  const etapeDemandee = r.nouvelle_etape && r.nouvelle_etape !== d.etape ? r.nouvelle_etape : null;
  // Jamais « Clos » ni « Sans suite » tant qu'une facture du dossier reste à facturer sur une plateforme : factures
  // relues juste avant d'écrire (lecture impossible : le dossier reste ouvert aussi). Le reste de la réponse s'applique.
  const refusEtape = etapeDemandee && ETAPES_FERMEES.includes(etapeDemandee) ? await refusDeFermer(etapeDemandee) : null;
  const nouvelleEtape = refusEtape ? null : etapeDemandee;
  let proposition = "";
  if (r.champs_a_modifier.some((c) => c.valeur.trim()) || nouvelleEtape) {
    // Les champs sont relus juste avant d'écrire (la réponse de l'IA prend plusieurs secondes, pendant lesquelles
    // l'opticien a pu enregistrer des informations, le suivi de la vente ou changer de tâche), et l'écriture ne passe
    // que si le dossier n'a pas bougé depuis : sinon relu et recalculé, rien d'écrit entre-temps n'est perdu
    const ecriture = await ecrireSurChampsRelus(db, ownerId, dossierId, (champsFrais) => {
      // Ce que l'opticien écrit dans son message est SA valeur : elle s'écrit, même sur une valeur saisie avant dans la
      // fiche, et elle est marquée comme saisie par lui
      const { ecrire: appris, notes, champs: champsDuMessage } = champsAppris(champsFrais, listeChamps, r.champs_a_modifier,
        "dans votre message", { parOpticien: true });
      let champs: Record<string, unknown> | null = Object.keys(appris).length ? champsDuMessage : null;
      // Étape changée sur un dossier qui a une vente : noté (la fiche propose la tâche qui entre à cette étape), et la
      // réponse le propose en une phrase. Miya ne lance rien elle-même : l'opticien choisit « Changer de tâche ».
      const champsNotes = nouvelleEtape ? champsAvecEtapeChangee(champs ?? champsFrais, d.etape as string | null, nouvelleEtape, "conversation", new Date()) : null;
      if (champsNotes) champs = champsNotes;
      // Dossier sans vente : le changement est noté quand même (sans proposition de tâche), pour que Miya ne revienne
      // jamais d'elle-même sur un retour en arrière demandé ici (classement « À facturer » après l'accord)
      else if (nouvelleEtape) champs = champsAvecEtapeNotee(champs ?? champsFrais, d.etape as string | null, nouvelleEtape, "conversation", new Date()) ?? champs;
      const maj = { ...(champs ? { champs } : {}), ...(nouvelleEtape ? { etape: nouvelleEtape } : {}) };
      return { maj: Object.keys(maj).length ? maj : null, resultat: { notes, champsNotes } };
    });
    if (ecriture.ok) {
      if (ecriture.resultat.notes.length) await dire(ecriture.resultat.notes.join("\n"));
      if (ecriture.ecrit && nouvelleEtape && ecriture.resultat.champsNotes) {
        const p = propositionTache(ecriture.resultat.champsNotes, nouvelleEtape, await departsDuMagasin(ownerId));
        if (p) proposition = phraseProposition(p, ETAPE_LIBELLE[nouvelleEtape] ?? nouvelleEtape);
      }
      if (!ecriture.ecrit) await db.from("dossiers").update({ updated_at: new Date().toISOString() }).eq("id", dossierId).eq("owner_id", ownerId);
    } else if (ecriture.raison !== "absent") await dire(CHAMPS_NON_NOTES_MESSAGE);
  } else {
    await db.from("dossiers").update({ updated_at: new Date().toISOString() }).eq("id", dossierId).eq("owner_id", ownerId);
  }
  // Au plus UNE tâche par réponse, rattachée à ce dossier, sans reprendre une tâche déjà ouverte du dossier ;
  // « Pour information » sauf si l'opticien a demandé un rappel (lib/taches-conversation.ts)
  // « C'est réglé » dit dans la conversation : pas de nouvelle tâche pour ça
  const aCreer = r.action === "mission_reglee" ? null : tacheDeConversation(r.taches_a_creer, commentaire, (taches ?? []).map((t) => String(t.titre ?? "")));
  if (aCreer) await creerTache(db, ownerId, { ...aCreer, type: "autre", source: "agent", dossier_id: dossierId });
  // Action retenue par un garde-fou : Miya a déjà dit pourquoi, sa réponse prévue (« Je lance… ») n'est pas écrite
  let retenue = false;
  // Une consigne réellement partie au robot (commandes_mission) : seule condition pour écrire « je transmets »
  let transmise = false;
  const res = await agir(r);
  // La réponse va dans la conversation, avec le lien pour suivre la mission en direct
  const lien = res.missionId ? `\n/espace/missions/${res.missionId}` : "";
  const base = (r.repondre && r.reponse.trim()) || lien ? reponseSansPromesse(r.reponse.trim(), transmise) || "C'est parti." : "";
  // Étape refusée : la réponse prévue (« Je passe le dossier en Clos ») n'est pas écrite, le refus la remplace
  if (refusEtape) await dire(`${refusEtape}${retenue ? "" : lien}`);
  else if (!retenue && (base || proposition)) await dire(`${[base, proposition].filter(Boolean).join(" ")}${lien}`);
  else if (retenue && proposition) await dire(proposition);
  return res;

  /** La question « Déposé sur X ? », ou l'enregistrement de sa réponse : true quand Miya a répondu ici. */
  async function depotSurPortail(): Promise<boolean> {
    const aFacturer = factureAFacturerSurPortail((facturesDossier ?? []) as FactureDuDossier[]);
    const fil = obs ?? [];
    if (!aFacturer || fil[0]?.auteur !== "opticien") return false;
    const precedent = fil[1];
    if (precedent?.auteur === "ia" && precedent.agent_id === AGENT_DEPOT_PORTAIL) {
      const r = String(precedent.texte ?? "").includes(`n° ${aFacturer.numero} `) ? reponseDepot(commentaire, jourParis(new Date())) : null;
      if (!r) return false;
      if (r.genre === "pas_encore") { await dire(reponseApresDepot(aFacturer.plateforme, aFacturer.numero, r)); return true; }
      const { data: lignes } = await db.from("factures").select("id").eq("owner_id", ownerId).eq("dossier_id", dossierId)
        .eq("numero", aFacturer.numero).not("statut", "in", "(brouillon,annulee)").limit(2);
      const fait = lignes?.length === 1
        ? await enregistrerEnvoiFacture(db, ownerId, { dossierId, factureId: lignes[0].id as string, date: r.date, attendu: "portail" })
        : { ok: false, message: `Je n'ai pas retrouvé la facture n° ${aFacturer.numero} : utilisez « Facturé sur ${aFacturer.plateforme} » dans la fiche du dossier.` };
      await dire(fait.ok ? reponseApresDepot(aFacturer.plateforme, aFacturer.numero, r) : fait.message);
      return true;
    }
    if (commentaire.length > 200 || !regleSoiMeme(commentaire, aFacturer.plateforme)) return false;
    await dire(questionDepot(aFacturer.plateforme, aFacturer.numero), AGENT_DEPOT_PORTAIL);
    return true;
  }

  /** Le refus de fermer le dossier (facture encore à facturer sur une plateforme, ou factures illisibles), ou null. */
  async function refusDeFermer(etape: string): Promise<string | null> {
    const { data, error } = await db.from("factures").select("numero, statut, details, created_at").eq("dossier_id", dossierId).eq("owner_id", ownerId);
    if (error) return "Je n'ai pas pu vérifier les factures de ce dossier : je le laisse ouvert. Réessayez dans un instant.";
    return refusFermeture(etape, (data ?? []) as FactureDuDossier[]);
  }

  async function agir(r: z.infer<typeof SCHEMA>): Promise<Reaction> {
    const mission = (missions ?? []).find((m) => m.id === r.mission_id);
    switch (r.action) {
      case "relancer_mission": {
        if (!mission || !ARRETEES.includes(mission.statut)) break;
        // Mission réglée par l'opticien : le message automatique des documents ajoutés ne la relance pas
        const retenueReglee = relanceRetenue(mission, commentaire);
        if (retenueReglee) { await dire(retenueReglee); retenue = true; return {}; }
        // Reprise refusée (facture que Miya dit avoir déposée, accès manquant, facture déjà envoyée…) : Miya dit pourquoi
        const refusReprise = await reprendre(mission.id, ARRETEES);
        if (refusReprise) { await dire(refusReprise); retenue = true; return {}; }
        if (r.consigne?.trim()) {
          const { error } = await db.from("commandes_mission").insert({ mission_id: mission.id, type: "consigne", donnees: { texte: r.consigne.trim() } });
          transmise = !error;
        }
        return { missionId: mission.id };
      }
      case "consigne_mission": {
        if (!mission || !ACTIVES.includes(mission.statut)) break;
        const retenueReglee = relanceRetenue(mission, commentaire);
        if (retenueReglee) { await dire(retenueReglee); retenue = true; return {}; }
        const { error } = await db.from("commandes_mission").insert({ mission_id: mission.id, type: "consigne", donnees: { texte: (r.consigne || commentaire).trim() } });
        transmise = !error;
        const refusReprise = mission.statut === "besoin_humain" ? await reprendre(mission.id, ["besoin_humain"]) : null;
        if (refusReprise) { await dire(refusReprise); retenue = true; return {}; }
        return { missionId: mission.id };
      }
      case "agent": {
        const agent = r.agent_id ? getAgent(r.agent_id) : undefined;
        if (!agent) break;
        const entrees = Object.fromEntries(r.agent_entrees.map((e) => [e.cle, e.valeur]));
        // Une demande de prise en charge déjà envoyée ou accordée : pas de nouvelle demande, c'est dit dans le fil
        if (agent.id === "prise_en_charge" && !/annul/i.test(entrees.operation ?? "")) {
          const { data: pecs } = await db.from("prises_en_charge").select("statut, numero_pec, organisme")
            .eq("dossier_id", dossierId).eq("owner_id", ownerId).order("created_at", { ascending: false });
          const envoyee = pecDejaEnvoyee(pecs ?? []);
          if (envoyee) { await dire(messagePecDejaEnvoyee(envoyee), "robot"); retenue = true; return {}; }
        }
        const lus = r.utiliser_documents || agent.fichier === "requis" ? await documentsDuDossier(db, docs ?? []) : { fichiers: [], ids: [] };
        const res = await executerAgent(db, ownerId, agent.id, { client: titreDossier, ...entrees }, lus.fichiers, { dossierId, conserver: false, documentsLus: lus.ids });
        if (!res.ok) { await dire(`${agent.titre} : ${res.error}`); return { erreur: res.error }; }
        return { missionId: res.missionId ?? null };
      }
      case "pause_mission": {
        // La mission nommée si elle est en cours ou en attente ; sinon la seule mission du dossier dans ce cas. Jamais une
        // autre au hasard : plusieurs, ou aucune, et Miya le dit sans rien arrêter. L'étape du dossier ne change pas ici.
        const pausables = (missions ?? []).filter((m) => PAUSABLES.includes(m.statut as string) && !m.reglee);
        const cible = mission && PAUSABLES.includes(mission.statut as string) ? mission : pausables.length === 1 ? pausables[0] : null;
        if (!cible) {
          await dire(pausables.length
            ? "Je n'ai rien mis en pause : plusieurs missions du robot travaillent sur ce dossier. Dites-moi laquelle arrêter, ou utilisez « Mettre en pause » sur sa page."
            : "Je n'ai rien mis en pause : aucune mission du robot n'est en cours ni en attente sur ce dossier.");
          retenue = true;
          return {};
        }
        const issue = await mettreEnPauseMission(db, ownerId, { id: cible.id as string, statut: cible.statut as string });
        await dire(`${messagePause(String(cible.titre ?? ""), issue)}\n/espace/missions/${cible.id}`);
        retenue = true;
        return {};
      }
      case "mission_reglee": {
        // Seulement une mission arrêtée de CE dossier et de CE magasin ; sinon rien n'est marqué et Miya demande laquelle
        if (!mission || !(STATUTS_ARRETES as readonly string[]).includes(mission.statut)) {
          await dire("Je n'ai rien marqué comme réglé : je ne sais pas de quelle mission arrêtée vous parlez. Dites-moi laquelle, ou utilisez « C'est réglé » sur sa carte dans la fiche.");
          retenue = true;
          return {};
        }
        const fait = await marquerMissionReglee(db, ownerId, dossierId, mission.id);
        if (!fait.ok) { await dire(fait.message); retenue = true; return {}; }
        // La réponse de Miya le dit ; sans réponse prévue, une phrase claire
        if (!r.repondre || !r.reponse.trim()) {
          await dire(`C'est noté : « ${fait.titre} » est réglée, je ne la relance pas.`);
          retenue = true;
        }
        return {};
      }
      case "tache_miya": {
        const { data: lue } = await db.from("savoir_faire").select("id, titre, procedure, site, publie, owner_id")
          .eq("id", r.tache_miya_id ?? "").maybeSingle();
        // Publiée : pour tous. Non publiée : la créatrice seule, sa propre tâche, sur ce dossier de son magasin (« à former »)
        const aFormer = !!lue && !lue.publie && createur && lue.owner_id === ownerId && aFormerIds.has(lue.id as string);
        const sf = lue && (lue.publie || aFormer) ? { id: lue.id as string, titre: lue.titre as string, procedure: lue.procedure as string, site: lue.site as string | null } : null;
        if (!sf) break;
        // Même recherche d'accès que « Demander à Miya » : les accès de ce magasin seulement, jamais un autre au hasard
        const choix = await chercherAcces(db, ownerId, { site: sf.site });
        if (!choix.acces) { await dire(messageAccesManquant(sf.titre, sf.site, choix.motif)); retenue = true; break; }
        // La mission emporte le dossier (informations, pièces, choix de la vente) et les autorisations du magasin
        // (les sites du dossier s'ajoutent dans missionDepuisSavoir ; « à former » : la consigne d'apprentissage en tête)
        const id = await missionDepuisSavoir(db, ownerId, { ...sf, acces_id: choix.acces.id }, "manuel", dossierId, "", [], undefined,
          aFormer ? { aFormer: true } : {});
        // Pas de mission (le magasin s'en occupe, ou la demande est déjà envoyée) : le motif est déjà dans le fil
        if (!id) retenue = true;
        return { missionId: id };
      }
    }
    return {};
  }

  /**
   * Remet une mission arrêtée dans la file, une seule fois : le statut est relu et revérifié au moment de l'écrire
   * (une réponse, un document ajouté et « Prévenir Miya » arrivant ensemble ne font qu'une reprise). Une mission
   * déjà commencée reçoit en tête la consigne de reprise prudente. Mission de facturation, facture déjà faite : la même
   * garde que « Reprendre » (lib/envoi-par-miya-serveur.ts) ; rend le refus (rien n'est écrit), sinon null.
   */
  async function reprendre(id: string, depuis: string[]): Promise<string | null> {
    const { data: m } = await db.from("missions").select("statut, instructions, journal, donnees, resultat, type, titre, acces_id, autres_acces_ids, dossier_id").eq("id", id).eq("owner_id", ownerId).maybeSingle();
    if (!m || !depuis.includes(m.statut as string)) return null;
    const { noterRepriseEnvoi, repriseEnvoiFacture } = await import("@/lib/envoi-par-miya-serveur");
    const envoi = await repriseEnvoiFacture(db, ownerId, { ...m, id, type: m.type as string, dossier_id: (m.dossier_id as string | null) ?? null });
    if (envoi.genre === "refus") return envoi.message;
    // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : une demande de prise en charge ne repart pas
    const { refusRepriseLunettes } = await import("@/lib/pec-mixte-lecture");
    const attenteLunettes = await refusRepriseLunettes(db, ownerId, { ...m, dossier_id: (m.dossier_id as string | null) ?? null });
    if (attenteLunettes) return attenteLunettes;
    // Une mission qui repart n'est plus « réglée » : donnees.reglee est retiré, rien d'autre ; ni « en pause » : la marque
    // de pause est retirée aussi
    const sansRegleeLue = donneesSansReglee(m.donnees);
    const sansMarque = donneesSansMarquePause(sansRegleeLue ?? m.donnees);
    const sansReglee = sansMarque !== (sansRegleeLue ?? m.donnees) ? sansMarque : sansRegleeLue;
    const resultat = resultatSansMarquePause(m.resultat);
    // Mission de facturation sans la messagerie du magasin : elle la reçoit à la reprise (comme relancerMission)
    const autresAvant = (m.autres_acces_ids ?? []) as string[];
    // et les sites que sa tâche donne aujourd'hui au magasin (site complémentaire ajouté depuis la création)
    const autres = await autresALaReprise(db, ownerId, { type: m.type as string, titre: m.titre as string, donnees: m.donnees,
      dossier_id: (m.dossier_id as string | null) ?? null, acces_id: (m.acces_id as string | null) ?? null, autres_acces_ids: autresAvant });
    // Le site du dossier relu aujourd'hui (plateforme, ou mutuelle dont le magasin a l'accès) : où aller, sans rien demander
    const instructionsLues = estUneReprise(m) ? instructionsDeReprise(m.instructions as string | null) : (m.instructions as string | null);
    const instructionsSites = await instructionsSitesALaReprise(db, ownerId, { donnees: m.donnees, dossier_id: (m.dossier_id as string | null) ?? null,
      acces_id: (m.acces_id as string | null) ?? null }, instructionsLues);
    // Facture déjà faite : la consigne d'envoi seul en tête, une seule fois (et la trace du dépôt relancé)
    const { donneesALaReprise, instructionsALaReprise } = await import("@/lib/envoi-par-miya");
    const instructions = instructionsALaReprise(envoi, instructionsSites);
    const { data: repartie } = await db.from("missions").update({
      statut: "en_attente", tentatives: 0, updated_at: new Date().toISOString(),
      ...(estUneReprise(m) || instructions !== m.instructions ? { instructions } : {}),
      ...(autres.join() !== autresAvant.join() ? { autres_acces_ids: autres } : {}),
      ...(sansReglee ? { donnees: sansReglee } : {}),
      ...(envoi.genre === "depot" ? { donnees: donneesALaReprise(envoi, sansReglee ?? m.donnees, new Date().toISOString()) } : {}),
      ...(resultat !== m.resultat ? { resultat } : {}),
    }).eq("id", id).eq("owner_id", ownerId).eq("statut", m.statut).select("id");
    // Une demande de pause restée sans suite (même un clic resté sans effet avant) ne remet pas en pause la mission qui repart
    if (repartie?.length) {
      await db.from("commandes_mission").update({ traite: true }).eq("mission_id", id).eq("type", "pause").eq("traite", false);
    }
    // Mission relancée : ses anciennes tâches (échec, aide, prise en main) sont fermées, pas supprimées
    if (repartie?.length) await fermerTachesDeMission(db, ownerId, id, "La mission a été relancée depuis la conversation du dossier.");
    if (repartie?.length && envoi.genre === "depot") await noterRepriseEnvoi(db, ownerId, (m.dossier_id as string | null) ?? dossierId, envoi);
    return null;
  }
}

/** Le compte connecté est-il la créatrice, sur son propre magasin ? Lecture impossible (client serveur) : non. */
async function estCreatrice(db: SupabaseClient, ownerId: string): Promise<boolean> {
  try {
    const { data } = await db.auth.getUser();
    return data.user?.id === ownerId && data.user?.app_metadata?.role === "admin";
  } catch {
    return false;
  }
}

/**
 * Documents du dossier lisibles par Claude (photos, PDF), pour relancer un assistant ; ids : ceux qui seront lus. Chacun
 * garde sa date d'arrivée dans le dossier : une relecture de documents déjà là n'est pas un fait nouveau pour un état que
 * l'opticien a corrigé.
 */
export async function documentsDuDossier(db: SupabaseClient, docs: { id?: string; nom: string; type: string; chemin: string; created_at?: string | null }[]): Promise<{ fichiers: Fichier[]; ids: string[] }> {
  const fichiers: Fichier[] = [], ids: string[] = [];
  for (const doc of docs.filter((x) => LISIBLES.includes(x.type)).slice(0, 4)) {
    const { data } = await db.storage.from("documents").download(doc.chemin);
    if (data && data.size < 8_000_000) {
      fichiers.push({ nom: doc.nom, type: doc.type, base64: Buffer.from(await data.arrayBuffer()).toString("base64"), arriveLe: doc.created_at ?? "" });
      if (doc.id) ids.push(doc.id);
    }
  }
  return { fichiers, ids };
}
