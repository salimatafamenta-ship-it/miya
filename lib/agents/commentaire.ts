import "server-only";
import { estBudgetAtteint } from "@/lib/ia/budget";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CHAMPS_IDS, ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { missionDepuisSavoir } from "@/lib/savoirs";
import { chercherAcces } from "@/lib/missions";
import { messageAccesManquant } from "@/lib/versions-action";
import { AGENTS, getAgent } from "./definitions";
import { appelerClaude, executerAgent, type Fichier } from "./run";
import { alerterCreateur } from "@/lib/alerte-createur";

const SYSTEM = `Tâche : l'opticien vient d'écrire un commentaire dans le fil d'un dossier client.
Tu es Miya, son assistante : lis le commentaire avec tout le contexte du dossier et AGIS.

Ce que tu peux faire (une seule action principale) :
- "relancer_mission" : une mission du robot sur ce dossier s'est arrêtée (échec, crédits épuisés,
  besoin d'aide, à valider) et l'opticien veut qu'elle reprenne → donne son id.
- "consigne_mission" : une mission est en cours ou attend de l'aide et le commentaire est une
  indication pour le robot (ex. « le n° adhérent est 123 ») → donne son id ; le texte de la consigne
  part au robot.
- "agent" : lancer un assistant (devis, facture, prise en charge, commande de verres…) → donne son
  id et ses entrées. Pour reprendre un assistant qui a échoué, reprends les entrées de la tâche de
  blocage en les complétant avec le commentaire.
- "tache_miya" : lancer une tâche navigateur publiée → donne son id.
- "aucune" : simple note pour l'équipe, question à laquelle tu réponds, ou demande impossible.

En plus, si le commentaire le dit clairement : mets à jour les champs du dossier (liste vide = rien à changer),
change l'étape, ajoute des tâches « À faire » pour l'opticien.

Champ « reponse » : ce que tu écris dans le fil, court, en t'adressant à l'opticien (« Je relance… »,
« C'est noté… »). Si le commentaire est une simple note entre collègues qui ne te demande rien,
mets repondre = false. N'invente jamais une donnée.`;

const SCHEMA = z.object({
  repondre: z.boolean(),
  reponse: z.string(),
  action: z.enum(["aucune", "relancer_mission", "consigne_mission", "agent", "tache_miya"]),
  mission_id: z.string().nullable(),
  consigne: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_entrees: z.array(z.object({ cle: z.string(), valeur: z.string() })),
  utiliser_documents: z.boolean(),
  tache_miya_id: z.string().nullable(),
  nouvelle_etape: z.enum(ETAPES).nullable(),
  // Liste plutôt qu'objet à champs facultatifs : l'API limite le nombre de paramètres « nullable »
  champs_a_modifier: z.array(z.object({ champ: z.enum(CHAMPS_IDS as [string, ...string[]]), valeur: z.string() })),
  taches_a_creer: z.array(z.string()),
});

const ARRETEES = ["a_valider", "echec", "besoin_humain"];
const ACTIVES = ["en_cours", "prise_en_main", "en_attente", "besoin_humain"];
const LISIBLES = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];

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

  const { data: d } = await db.from("dossiers").select("titre, type, etape, champs, resume").eq("id", dossierId).maybeSingle();
  if (!d) return {};
  const titreDossier = d.titre as string;
  const [{ data: obs }, { data: missions }, { data: taches }, { data: docs }, { data: savoirs }] = await Promise.all([
    db.from("observations").select("auteur, agent_id, texte, created_at").eq("dossier_id", dossierId)
      .order("created_at", { ascending: false }).limit(20),
    db.from("missions").select("id, titre, statut, type, created_at, updated_at").eq("dossier_id", dossierId)
      .order("created_at", { ascending: false }).limit(10),
    db.from("taches").select("titre, detail, type").eq("dossier_id", dossierId).eq("statut", "a_faire"),
    db.from("documents").select("nom, type, chemin").eq("dossier_id", dossierId).order("created_at", { ascending: false }).limit(10),
    db.from("savoir_faire").select("id, titre, site, description").eq("publie", true),
  ]);

  const contexte = [
    `Dossier : ${d.titre} (${d.type ?? "Lunettes"}), étape « ${ETAPE_LIBELLE[d.etape] ?? d.etape} ».`,
    `Résumé : ${d.resume || "—"}`,
    `Champs : ${JSON.stringify(d.champs ?? {})}`,
    `Fil (du plus récent au plus ancien) :\n${(obs ?? []).map((o) => `- ${o.created_at.slice(0, 16)} ${o.auteur === "ia" ? `Miya (${o.agent_id ?? ""})` : "Opticien"} : ${o.texte}`).join("\n") || "—"}`,
    `Missions du robot :\n${(missions ?? []).map((m) => `- id ${m.id} · ${m.titre} · statut ${m.statut} · maj ${String(m.updated_at ?? m.created_at).slice(0, 16)}`).join("\n") || "aucune"}`,
    `Tâches à faire :\n${(taches ?? []).map((t) => `- [${t.type}] ${t.titre}${t.detail ? ` — ${String(t.detail).slice(0, 600)}` : ""}`).join("\n") || "aucune"}`,
    `Documents joints : ${(docs ?? []).map((x) => x.nom).join(", ") || "aucun"}`,
    `Assistants disponibles :\n${AGENTS.map((a) => `- ${a.id} : ${a.titre} — entrées : ${a.champs.map((c) => `${c.name}${c.options ? ` (${c.options.join(" | ")})` : ""}`).join(", ") || "aucune"}`).join("\n")}`,
    `Tâches navigateur publiées :\n${(savoirs ?? []).map((s) => `- id ${s.id} : ${s.titre}${s.site ? ` (${s.site})` : ""}`).join("\n") || "aucune"}`,
  ].join("\n\n");

  let r: z.infer<typeof SCHEMA>;
  try {
    r = await appelerClaude({
      system: SYSTEM, schema: SCHEMA, effort: "medium", fichiers: [],
      suivi: { ownerId, route: "commentaire", categorie: "commentaire" },
      texte: `${contexte}\n\nNOUVEAU COMMENTAIRE DE L'OPTICIEN :\n${commentaire}`,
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

  // Champs, étape, tâches : ce que le commentaire dit clairement
  const appris = Object.fromEntries(r.champs_a_modifier.filter((c) => c.valeur.trim()).map((c) => [c.champ, c.valeur.trim()]));
  const maj: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (Object.keys(appris).length) maj.champs = { ...((d.champs as Record<string, string>) ?? {}), ...appris };
  if (r.nouvelle_etape && r.nouvelle_etape !== d.etape) maj.etape = r.nouvelle_etape;
  await db.from("dossiers").update(maj).eq("id", dossierId);
  for (const titre of r.taches_a_creer.filter((t) => t.trim())) {
    await db.from("taches").insert({ owner_id: ownerId, dossier_id: dossierId, titre, type: "autre", source: "agent" });
  }
  const res = await agir(r);
  // La réponse va dans la conversation, avec le lien pour suivre la mission en direct
  const lien = res.missionId ? `\n/espace/missions/${res.missionId}` : "";
  if ((r.repondre && r.reponse.trim()) || lien) await dire(`${r.reponse.trim() || "C'est parti."}${lien}`);
  return res;

  async function agir(r: z.infer<typeof SCHEMA>): Promise<Reaction> {
    const mission = (missions ?? []).find((m) => m.id === r.mission_id);
    switch (r.action) {
      case "relancer_mission": {
        if (!mission || !ARRETEES.includes(mission.statut)) break;
        await db.from("missions").update({ statut: "en_attente", tentatives: 0, updated_at: new Date().toISOString() }).eq("id", mission.id);
        if (r.consigne?.trim()) await db.from("commandes_mission").insert({ mission_id: mission.id, type: "consigne", donnees: { texte: r.consigne.trim() } });
        return { missionId: mission.id };
      }
      case "consigne_mission": {
        if (!mission || !ACTIVES.includes(mission.statut)) break;
        await db.from("commandes_mission").insert({ mission_id: mission.id, type: "consigne", donnees: { texte: (r.consigne || commentaire).trim() } });
        if (mission.statut === "besoin_humain") {
          await db.from("missions").update({ statut: "en_attente", tentatives: 0, updated_at: new Date().toISOString() }).eq("id", mission.id);
        }
        return { missionId: mission.id };
      }
      case "agent": {
        const agent = r.agent_id ? getAgent(r.agent_id) : undefined;
        if (!agent) break;
        const entrees = Object.fromEntries(r.agent_entrees.map((e) => [e.cle, e.valeur]));
        const fichiers = r.utiliser_documents || agent.fichier === "requis" ? await documentsDuDossier(db, docs ?? []) : [];
        const res = await executerAgent(db, ownerId, agent.id, { client: titreDossier, ...entrees }, fichiers, { dossierId, conserver: false });
        if (!res.ok) { await dire(`${agent.titre} : ${res.error}`); return { erreur: res.error }; }
        return { missionId: res.missionId ?? null };
      }
      case "tache_miya": {
        const { data: sf } = await db.from("savoir_faire").select("id, titre, procedure, site")
          .eq("id", r.tache_miya_id ?? "").eq("publie", true).maybeSingle();
        if (!sf) break;
        // Même recherche d'accès que « Demander à Miya » : les accès de ce magasin seulement, jamais un autre au hasard
        const choix = await chercherAcces(db, ownerId, { site: sf.site });
        if (!choix.acces) { await dire(messageAccesManquant(sf.titre, sf.site, choix.motif)); break; }
        // La mission emporte le dossier (informations, pièces, choix de la vente) et les autorisations du magasin
        return { missionId: await missionDepuisSavoir(db, ownerId, { ...sf, acces_id: choix.acces.id }, "manuel", dossierId) };
      }
    }
    return {};
  }
}

/** Documents du dossier lisibles par Claude (photos, PDF), pour relancer un assistant. */
async function documentsDuDossier(db: SupabaseClient, docs: { nom: string; type: string; chemin: string }[]): Promise<Fichier[]> {
  const fichiers: Fichier[] = [];
  for (const doc of docs.filter((x) => LISIBLES.includes(x.type)).slice(0, 4)) {
    const { data } = await db.storage.from("documents").download(doc.chemin);
    if (data && data.size < 8_000_000) fichiers.push({ nom: doc.nom, type: doc.type, base64: Buffer.from(await data.arrayBuffer()).toString("base64") });
  }
  return fichiers;
}
