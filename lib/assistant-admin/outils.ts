import "server-only";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import type { createAdminClient } from "@/lib/supabase/admin";
import { chargerClients, chargerParametres } from "@/lib/pilotage";
import {
  STATUTS_ABONNEMENT, STATUTS_FACTURE, aujourdhui, ajouterJours, etatAcces, prixEffectif, ttc,
} from "@/lib/abonnements";
import {
  opChangerStatut, opCreerFacture, opGenererFacturesDuMois, opMarquerRetards, opModeDemo, opModifierAbonnement,
  opModifierParametres, opProlongerEssai, opStatuerFacture,
} from "@/lib/pilotage-ops";
import { DECLENCHEURS, etapesDe, procedureDepuisEtapes, type Etape } from "@/lib/taches-miya";
import { briquesRetirees, messageGardeFou, verifierEtapes } from "@/lib/taches-graphe";
import { procedureComplete } from "@/lib/savoirs";
import { AGENTS } from "@/lib/agents/definitions";
import { STATUTS_PROSPECT, changerStatutProspect, statistiquesMarketing } from "@/lib/marketing";

type Db = ReturnType<typeof createAdminClient>;
export type Contexte = { db: Db; adminId: string };
/** Ce qu'un outil renvoie au modèle, plus un lien pour la carte affichée dans le chat. */
export type Sortie = { donnees: unknown; lien?: string; ecriture?: boolean };

type Outil<S extends z.ZodType> = {
  nom: string; description: string; schema: S; ecriture: boolean;
  executer: (ctx: Contexte, input: z.infer<S>) => Promise<Sortie>;
  /**
   * Action lourde : renvoie la phrase à confirmer. L'outil n'est alors PAS exécuté quand le modèle l'appelle :
   * le chat affiche « Confirmer / Annuler » et seul le bouton du créateur l'exécute.
   */
  confirmer?: (ctx: Contexte, input: z.infer<S>) => Promise<string | null>;
};
const outil = <S extends z.ZodType>(o: Outil<S>) => o as unknown as Outil<z.ZodType>;

const idMagasin = z.string().uuid().describe("owner_id du magasin (voir lister_clients)");
const etape = z.object({
  texte: z.string().describe("Une action précise à l'écran ; pour une mini-tâche, précision facultative (ex. « si le reste à charge est trop élevé »)"),
  attention: z.string().optional().describe("Point d'attention facultatif"),
  brique: z.string().uuid().optional().describe("id d'une mini-tâche (déclencheur « etape ») réutilisée comme étape : à recopier tel quel en modifiant une tâche"),
}).refine((e) => e.texte.trim() || e.brique, "Une étape a un texte ou une mini-tâche.");
const declencheur = z.enum(DECLENCHEURS.map((d) => d.id) as [string, ...string[]]);

async function nomMagasin(ctx: Contexte, ownerId: string) {
  const { data } = await ctx.db.from("magasins").select("nom").eq("owner_id", ownerId).maybeSingle();
  return data?.nom || "ce magasin";
}

async function siteDe(ctx: Contexte, siteId: string | null | undefined) {
  if (!siteId) return null;
  const { data } = await ctx.db.from("acces").select("id, nom").eq("id", siteId).eq("owner_id", ctx.adminId).maybeSingle();
  if (!data) throw new Error("Site introuvable parmi vos accès (voir lister_sites).");
  return data;
}

/** Étapes propres ; une mini-tâche doit exister (et ne pas être la tâche elle-même). */
async function etapesPropres(ctx: Contexte, brutes: z.infer<typeof etape>[], soi?: string): Promise<Etape[]> {
  const ids = [...new Set(brutes.map((e) => e.brique).filter((b): b is string => !!b))];
  if (ids.includes(soi ?? "")) throw new Error("Une tâche ne peut pas s'utiliser elle-même comme mini-tâche.");
  if (ids.length) {
    const { data } = await ctx.db.from("savoir_faire").select("id").in("id", ids).eq("declencheur", "etape");
    const connues = new Set((data ?? []).map((m) => m.id as string));
    const absente = ids.find((i) => !connues.has(i));
    if (absente) throw new Error(`Mini-tâche introuvable : ${absente} (voir lister_taches_miya, déclencheur « etape »).`);
  }
  return brutes.map((e) => ({
    texte: e.texte.trim(), attention: (e.attention ?? "").trim(), ...(e.brique ? { brique: e.brique } : {}),
  }));
}

/** Procédure lue par le robot : mini-tâches développées. */
async function majProcedure(ctx: Contexte, id: string, etapes: Etape[]) {
  const complete = await procedureComplete(ctx.db, id);
  await ctx.db.from("savoir_faire").update({ procedure: complete?.procedure ?? procedureDepuisEtapes(etapes) }).eq("id", id);
}

export const OUTILS: Outil<z.ZodType>[] = [
  // ------------------------------------------------------------ Lecture
  outil({
    nom: "statistiques_pilotage", ecriture: false, schema: z.object({}),
    description: "Chiffres clés de la plateforme : revenu mensuel, essais, conversion, factures impayées et en retard, activité 30 jours.",
    async executer({ db }) {
      const [clients, p, { data: factures }] = await Promise.all([
        chargerClients(db), chargerParametres(db),
        db.from("factures_abonnement").select("montant_ht, taux_tva, statut, echeance, payee_le").neq("statut", "annulee"),
      ]);
      const jour = aujourdhui();
      const abonnes = clients.filter((c) => c.abonnement?.statut === "actif");
      const impayees = (factures ?? []).filter((f) => f.statut !== "payee");
      return { donnees: {
        date: jour, magasins: clients.length, abonnes: abonnes.length,
        en_essai: clients.filter((c) => (c.abonnement?.statut ?? "essai") === "essai").length,
        essais_finissant_sous_3_jours: clients.filter((c) => c.abonnement?.statut === "essai" && c.abonnement.essai_fin <= ajouterJours(jour, 3)).map((c) => c.nom),
        revenu_mensuel_ht: abonnes.reduce((s, c) => s + prixEffectif(c.abonnement, p.prix_mensuel_ht), 0),
        a_encaisser_ttc: impayees.reduce((s, f) => s + ttc(Number(f.montant_ht), Number(f.taux_tva)), 0),
        factures_en_retard: impayees.filter((f) => f.statut === "en_retard" || f.echeance < jour).length,
        dossiers_30j: clients.reduce((s, c) => s + c.dossiers_30j, 0), missions_30j: clients.reduce((s, c) => s + c.missions_30j, 0),
      }, lien: "/espace/admin/pilotage" };
    },
  }),
  outil({
    nom: "lister_clients", ecriture: false,
    description: "Liste les magasins clients avec leur abonnement, prix, mode, logiciel et activité. Filtre facultatif par statut ou texte.",
    schema: z.object({
      statut: z.enum(STATUTS_ABONNEMENT).optional(),
      recherche: z.string().optional().describe("Nom, email, téléphone, ville ou logiciel"),
    }),
    async executer({ db }, { statut, recherche }) {
      const p = await chargerParametres(db);
      const m = (recherche ?? "").toLowerCase();
      const clients = (await chargerClients(db)).filter((c) =>
        (!statut || (c.abonnement?.statut ?? "essai") === statut) &&
        (!m || [c.nom, c.email, c.telephone, c.adresse, c.logiciel].some((v) => v.toLowerCase().includes(m))));
      return { donnees: clients.slice(0, 100).map((c) => ({
        owner_id: c.owner_id, nom: c.nom, email: c.email, statut: c.abonnement?.statut ?? "essai",
        essai_fin: c.abonnement?.essai_fin ?? null, prix_ht: prixEffectif(c.abonnement, p.prix_mensuel_ht),
        prix_negocie: c.abonnement?.prix_mensuel_ht != null, mode: c.mode_demo ? "démo" : "réel", logiciel: c.logiciel,
        dossiers_30j: c.dossiers_30j, missions_30j: c.missions_30j, derniere_connexion: c.derniere_connexion, inscrit_le: c.created_at,
      })), lien: "/espace/admin/clients" };
    },
  }),
  outil({
    nom: "fiche_client", ecriture: false, schema: z.object({ owner_id: idMagasin }),
    description: "Détail d'un magasin : coordonnées, abonnement, notes internes, installation, factures.",
    async executer({ db }, { owner_id }) {
      const [{ data: m }, { data: a }, { data: factures }, { data: acces }] = await Promise.all([
        db.from("magasins").select("nom, adresse, telephone, email, siret, mode_demo, onboarding_termine, robot, parametres, created_at").eq("owner_id", owner_id).maybeSingle(),
        db.from("abonnements").select("*").eq("owner_id", owner_id).maybeSingle(),
        db.from("factures_abonnement").select("id, numero, periode_debut, montant_ht, taux_tva, statut, echeance, payee_le").eq("owner_id", owner_id).order("periode_debut", { ascending: false }).limit(24),
        db.from("acces").select("nom").eq("owner_id", owner_id),
      ]);
      if (!m) throw new Error("Magasin introuvable.");
      const p = (m.parametres ?? {}) as Record<string, unknown>;
      return { donnees: {
        ...m, parametres: undefined, logiciel: p.logiciel ?? null, abonnement: a, acces_bloque: etatAcces(a).bloque,
        sites: (acces ?? []).map((x) => x.nom), factures,
      }, lien: `/espace/admin/clients/${owner_id}` };
    },
  }),
  outil({
    nom: "lister_factures", ecriture: false,
    description: "Factures d'abonnement (Sola Santé → magasins), filtrables par statut ou magasin.",
    schema: z.object({ statut: z.enum(STATUTS_FACTURE).optional(), owner_id: idMagasin.optional() }),
    async executer({ db }, { statut, owner_id }) {
      let q = db.from("factures_abonnement").select("id, owner_id, numero, periode_debut, montant_ht, taux_tva, statut, emise_le, echeance, payee_le, moyen")
        .order("emise_le", { ascending: false }).limit(200);
      if (statut) q = q.eq("statut", statut);
      if (owner_id) q = q.eq("owner_id", owner_id);
      const [{ data }, { data: mags }] = await Promise.all([q, db.from("magasins").select("owner_id, nom")]);
      const nom = new Map((mags ?? []).map((x) => [x.owner_id, x.nom]));
      return { donnees: (data ?? []).map((f) => ({ ...f, magasin: nom.get(f.owner_id) ?? null, montant_ttc: ttc(Number(f.montant_ht), Number(f.taux_tva)) })), lien: "/espace/admin/facturation" };
    },
  }),
  outil({
    nom: "lister_sites", ecriture: false, schema: z.object({}),
    description: "Vos sites enregistrés (My Easy, Almerys…) avec leur id, à utiliser comme site_id d'une tâche de Miya.",
    async executer({ db, adminId }) {
      const { data } = await db.from("acces").select("id, nom, url").eq("owner_id", adminId).order("nom");
      return { donnees: data ?? [] };
    },
  }),
  outil({
    nom: "lister_taches_miya", ecriture: false, schema: z.object({}),
    description: "Les tâches de Miya écrites par le créateur : titre, site, déclencheur, nombre d'étapes, publiée ou brouillon.",
    async executer({ db, adminId }) {
      const { data } = await db.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure, updated_at")
        .eq("owner_id", adminId).order("updated_at", { ascending: false });
      return { donnees: (data ?? []).map((t) => ({ id: t.id, titre: t.titre, site: t.site, declencheur: t.declencheur, publie: t.publie, nb_etapes: etapesDe(t).length })), lien: "/espace/admin/taches" };
    },
  }),
  outil({
    nom: "lire_tache_miya", ecriture: false, schema: z.object({ id: z.string().uuid() }),
    description: "Détail d'une tâche de Miya : description et étapes avec points d'attention ; une étape avec « brique » utilise la mini-tâche nommée dans « mini_tache ».",
    async executer({ db, adminId }, { id }) {
      const { data: t } = await db.from("savoir_faire").select("*").eq("id", id).eq("owner_id", adminId).maybeSingle();
      if (!t) throw new Error("Tâche introuvable.");
      const etapes = etapesDe(t);
      const ids = etapes.map((e) => e.brique).filter((b): b is string => !!b);
      const { data: minis } = ids.length ? await db.from("savoir_faire").select("id, titre").in("id", ids) : { data: [] };
      const titreMini = new Map((minis ?? []).map((m) => [m.id as string, m.titre as string]));
      return {
        donnees: {
          id: t.id, titre: t.titre, site: t.site, acces_id: t.acces_id, declencheur: t.declencheur, description: t.description, publie: t.publie,
          // brique = lien vers une mini-tâche : à recopier tel quel dans modifier_tache_miya
          etapes: etapes.map((e) => (e.brique ? { ...e, mini_tache: titreMini.get(e.brique) ?? "introuvable" } : e)),
        },
        lien: `/espace/admin/taches/${id}`,
      };
    },
  }),
  outil({
    nom: "lire_parametres", ecriture: false, schema: z.object({}),
    description: "Paramètres de la plateforme : tarif standard, durée d'essai, annonce, émetteur des factures.",
    async executer({ db }) {
      const p = await chargerParametres(db);
      return { donnees: { ...p, emetteur: { ...p.emetteur, iban: p.emetteur.iban ? "renseigné" : "" } }, lien: "/espace/admin/parametres" };
    },
  }),
  outil({
    nom: "lister_lecons", ecriture: false,
    description: "Leçons des assistants (règles injectées dans leurs consignes) : proposées par Claude ou validées.",
    schema: z.object({ statut: z.enum(["proposee", "validee"]).optional() }),
    async executer({ db }, { statut }) {
      let q = db.from("lecons").select("id, agent_id, texte, statut, occurrences").order("created_at", { ascending: false }).limit(100);
      if (statut) q = q.eq("statut", statut);
      const { data } = await q;
      return { donnees: { agents: AGENTS.map((a) => ({ id: a.id, titre: a.titre })), lecons: data ?? [] }, lien: "/espace/admin" };
    },
  }),

  outil({
    nom: "statistiques_marketing", ecriture: false, schema: z.object({}),
    description: "Chiffres du marketing : prospects par statut, source, campagne de pub et liste importée ; demandes du site et inscriptions sur 30 jours.",
    async executer({ db }) { return { donnees: await statistiquesMarketing(db), lien: "/espace/admin/marketing" }; },
  }),
  outil({
    nom: "lister_prospects", ecriture: false,
    description: "Prospects (demandes du site, listes importées) avec coordonnées, statut, provenance et notes. Filtre facultatif.",
    schema: z.object({ statut: z.enum(STATUTS_PROSPECT).optional(), recherche: z.string().optional() }),
    async executer({ db }, { statut, recherche }) {
      let q = db.from("prospects").select("id, email, nom, magasin, telephone, ville, logiciel, source, liste, statut, consentement, utm, notes, created_at").order("created_at", { ascending: false }).limit(100);
      if (statut) q = q.eq("statut", statut);
      const m = (recherche ?? "").replace(/[%_,()*"\\]/g, "").trim();
      if (m) q = q.or(`email.ilike.%${m}%,nom.ilike.%${m}%,magasin.ilike.%${m}%,ville.ilike.%${m}%`);
      const { data } = await q;
      return { donnees: data ?? [], lien: "/espace/admin/marketing" };
    },
  }),

  // ------------------------------------------------------------ Écriture
  outil({
    nom: "changer_statut_prospect", ecriture: true,
    description: "Change le statut d'un prospect (nouveau, contacte, rdv, essai, client, perdu, desinscrit) avec une note facultative (ex. compte rendu d'appel).",
    schema: z.object({ id: z.string().uuid(), statut: z.enum(STATUTS_PROSPECT), note: z.string().optional() }),
    async executer({ db }, { id, statut, note }) {
      await changerStatutProspect(db, id, statut, note);
      return { donnees: { ok: true, statut }, lien: "/espace/admin/marketing" };
    },
  }),
  outil({
    nom: "changer_statut_abonnement", ecriture: true,
    description: "Passe un magasin en essai, abonné (actif → Miya en réel), suspendu ou résilié (→ accès bloqué, retour en démo).",
    schema: z.object({ owner_id: idMagasin, statut: z.enum(STATUTS_ABONNEMENT) }),
    async confirmer(ctx, { owner_id, statut }) {
      if (statut !== "suspendu" && statut !== "resilie") return null;
      return `${statut === "suspendu" ? "Suspendre" : "Résilier"} l'abonnement de « ${await nomMagasin(ctx, owner_id)} » (son accès à Miya sera bloqué)`;
    },
    async executer({ db }, { owner_id, statut }) {
      await opChangerStatut(db, owner_id, statut);
      return { donnees: { ok: true, statut }, lien: `/espace/admin/clients/${owner_id}` };
    },
  }),
  outil({
    nom: "prolonger_essai", ecriture: true,
    description: "Prolonge l'essai gratuit d'un magasin d'un nombre de jours (depuis la fin actuelle, ou aujourd'hui si elle est passée).",
    schema: z.object({ owner_id: idMagasin, jours: z.number().int().min(1).max(90) }),
    async executer({ db }, { owner_id, jours }) {
      return { donnees: { ok: true, essai_fin: await opProlongerEssai(db, owner_id, jours) }, lien: `/espace/admin/clients/${owner_id}` };
    },
  }),
  outil({
    nom: "modifier_abonnement", ecriture: true,
    description: "Modifie le prix négocié (null = tarif standard), la date de fin d'essai (AAAA-MM-JJ) ou les notes internes d'un magasin.",
    schema: z.object({
      owner_id: idMagasin, prix_mensuel_ht: z.number().min(0).nullable().optional(),
      essai_fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note_admin: z.string().optional(),
    }),
    async executer({ db }, { owner_id, ...p }) {
      await opModifierAbonnement(db, owner_id, p);
      return { donnees: { ok: true }, lien: `/espace/admin/clients/${owner_id}` };
    },
  }),
  outil({
    nom: "changer_mode_demo", ecriture: true,
    description: "Met un magasin en mode démo (aucun crédit Claude, l'opticien fait les tâches) ou en réel (Miya fait seule).",
    schema: z.object({ owner_id: idMagasin, demo: z.boolean() }),
    async executer({ db }, { owner_id, demo }) {
      await opModeDemo(db, owner_id, demo);
      return { donnees: { ok: true, mode: demo ? "démo" : "réel" }, lien: `/espace/admin/clients/${owner_id}` };
    },
  }),
  outil({
    nom: "creer_facture", ecriture: true, schema: z.object({ owner_id: idMagasin }),
    description: "Crée la facture d'abonnement du mois en cours pour un magasin (sans doublon).",
    async executer({ db }, { owner_id }) {
      return { donnees: await opCreerFacture(db, owner_id), lien: `/espace/admin/clients/${owner_id}` };
    },
  }),
  outil({
    nom: "generer_factures_du_mois", ecriture: true, schema: z.object({}),
    async confirmer() { return "Créer la facture du mois pour tous les magasins abonnés"; },
    description: "Crée la facture du mois en cours pour tous les magasins abonnés (ceux qui l'ont déjà sont ignorés).",
    async executer({ db }) {
      return { donnees: { creees: await opGenererFacturesDuMois(db) }, lien: "/espace/admin/facturation" };
    },
  }),
  outil({
    nom: "changer_statut_facture", ecriture: true,
    description: "Marque une facture d'abonnement à envoyer, envoyée, payée (avec le moyen), en retard ou annulée.",
    schema: z.object({
      facture_id: z.string().uuid(), statut: z.enum(STATUTS_FACTURE),
      moyen: z.enum(["virement", "prelevement", "carte", "cheque"]).optional(),
    }),
    async confirmer({ db }, { facture_id, statut }) {
      if (statut !== "annulee") return null;
      const { data } = await db.from("factures_abonnement").select("numero").eq("id", facture_id).maybeSingle();
      return `Annuler la facture ${data?.numero ?? ""}`.trim();
    },
    async executer({ db }, { facture_id, statut, moyen }) {
      const f = await opStatuerFacture(db, facture_id, statut, moyen);
      return { donnees: { ok: true, numero: f.numero, statut }, lien: `/espace/admin/facturation/${facture_id}` };
    },
  }),
  outil({
    nom: "reperer_retards", ecriture: true, schema: z.object({}),
    description: "Passe « en retard » les factures non payées dont l'échéance est dépassée.",
    async executer({ db }) {
      return { donnees: { passees_en_retard: await opMarquerRetards(db) }, lien: "/espace/admin/facturation" };
    },
  }),
  outil({
    nom: "creer_tache_miya", ecriture: true,
    description: "Crée une tâche de Miya (brouillon, non publiée) écrite étape par étape. Une étape = une action précise à l'écran, ou une mini-tâche existante réutilisée (champ « brique »).",
    schema: z.object({
      titre: z.string().min(1), site_id: z.string().uuid().nullable().describe("id d'un site de lister_sites, ou null"),
      declencheur, description: z.string().describe("Explication pour l'opticien : ce que fait la tâche, ce qu'il faut avoir avant"),
      etapes: z.array(etape).min(1),
    }),
    async executer(ctx, t) {
      const site = await siteDe(ctx, t.site_id);
      const etapes = await etapesPropres(ctx, t.etapes);
      const { data, error } = await ctx.db.from("savoir_faire").insert({
        owner_id: ctx.adminId, titre: t.titre.trim(), acces_id: site?.id ?? null, site: site?.nom ?? null,
        declencheur: t.declencheur, description: t.description.trim(), origine: "ecrit",
        etapes, procedure: procedureDepuisEtapes(etapes), partage: true, statut: "valide", publie: false,
      }).select("id").single();
      if (error) throw new Error(messageGardeFou(error.message) ?? error.message);
      if (etapes.some((e) => e.brique)) await majProcedure(ctx, data.id, etapes);
      return { donnees: { ok: true, id: data.id, publie: false }, lien: `/espace/admin/taches/${data.id}` };
    },
  }),
  outil({
    nom: "modifier_tache_miya", ecriture: true,
    description: "Modifie une tâche de Miya. Les étapes fournies remplacent toutes les étapes existantes : relire la tâche avant et recopier le champ « brique » des étapes qui utilisent une mini-tâche, sinon le lien est perdu.",
    schema: z.object({
      id: z.string().uuid(), titre: z.string().min(1).optional(), site_id: z.string().uuid().nullable().optional(),
      declencheur: declencheur.optional(), description: z.string().optional(), etapes: z.array(etape).min(1).optional(),
      retirer_mini_taches: z.array(z.string().uuid()).optional()
        .describe("Seulement si le créateur a demandé de retirer des mini-tâches : leurs id. Sinon, toute mini-tâche absente des nouvelles étapes fait refuser la modification."),
    }),
    async executer(ctx, { id, retirer_mini_taches, ...t }) {
      const maj: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (t.titre) maj.titre = t.titre.trim();
      if (t.description !== undefined) maj.description = t.description.trim();
      if (t.declencheur) maj.declencheur = t.declencheur;
      if (t.site_id !== undefined) { const s = await siteDe(ctx, t.site_id); maj.acces_id = s?.id ?? null; maj.site = s?.nom ?? null; }
      const etapes = t.etapes ? await etapesPropres(ctx, t.etapes, id) : null;
      if (etapes) {
        // Garde-fou : une réécriture ne fait jamais disparaître une mini-tâche sans demande explicite
        const { data: avant } = await ctx.db.from("savoir_faire").select("etapes, procedure").eq("id", id).eq("owner_id", ctx.adminId).maybeSingle();
        const perdues = briquesRetirees(avant ? etapesDe(avant) : [], etapes).filter((b) => !(retirer_mini_taches ?? []).includes(b));
        if (perdues.length) throw new Error(`Modification refusée : ${perdues.length} mini-tâche(s) disparaîtraient (${perdues.join(", ")}). Recopiez leur champ « brique » dans les étapes, ou passez leurs id dans retirer_mini_taches si le créateur a demandé de les retirer.`);
        const { data: toutes } = await ctx.db.from("savoir_faire").select("id, titre, etapes, procedure");
        const problemes = verifierEtapes((toutes ?? []).map((r) => ({ id: r.id, titre: r.titre, etapes: etapesDe(r) })), id, etapes);
        if (problemes.length) throw new Error(problemes.join(" "));
        maj.etapes = etapes; maj.procedure = procedureDepuisEtapes(etapes);
      }
      const { data, error } = await ctx.db.from("savoir_faire").update(maj).eq("id", id).eq("owner_id", ctx.adminId).select("id").maybeSingle();
      if (error) throw new Error(messageGardeFou(error.message) ?? error.message);
      if (!data) throw new Error("Tâche introuvable.");
      if (etapes) await majProcedure(ctx, id, etapes);
      return { donnees: { ok: true }, lien: `/espace/admin/taches/${id}` };
    },
  }),
  outil({
    nom: "publier_tache_miya", ecriture: true,
    description: "Publie une tâche (elle apparaît chez les opticiens dans « Demander à Miya ») ou la retire.",
    schema: z.object({ id: z.string().uuid(), publie: z.boolean() }),
    async confirmer({ db }, { id, publie }) {
      if (!publie) return null;
      const { data } = await db.from("savoir_faire").select("titre").eq("id", id).maybeSingle();
      return `Publier la tâche « ${data?.titre ?? "?"} » pour tous les opticiens`;
    },
    async executer({ db, adminId }, { id, publie }) {
      const { data: t } = await db.from("savoir_faire").select("acces_id, etapes, procedure").eq("id", id).eq("owner_id", adminId).maybeSingle();
      if (!t) throw new Error("Tâche introuvable.");
      if (publie && (!t.acces_id || !etapesDe(t).length)) throw new Error("Une tâche publiée doit avoir un site et au moins une étape.");
      await db.from("savoir_faire").update({ publie, updated_at: new Date().toISOString() }).eq("id", id);
      return { donnees: { ok: true, publie }, lien: `/espace/admin/taches/${id}` };
    },
  }),
  outil({
    nom: "modifier_parametres", ecriture: true,
    description: "Modifie le tarif standard HT, la durée d'essai (nouvelles inscriptions), l'annonce affichée à tous les opticiens, ou l'émetteur des factures.",
    schema: z.object({
      prix_mensuel_ht: z.number().min(0).optional(), duree_essai_jours: z.number().int().min(0).max(90).optional(),
      annonce: z.string().max(500).optional(), annonce_active: z.boolean().optional(),
      emetteur: z.object({
        raison_sociale: z.string().optional(), adresse: z.string().optional(), siret: z.string().optional(),
        tva: z.string().optional(), email: z.string().optional(),
      }).optional().describe("L'IBAN se saisit uniquement à la main dans Paramètres"),
    }),
    async confirmer(_ctx, p) {
      return p.prix_mensuel_ht === undefined ? null : `Passer le tarif standard à ${p.prix_mensuel_ht} € HT/mois (nouvelles factures de tous les abonnés sans prix négocié)`;
    },
    async executer({ db }, p) {
      await opModifierParametres(db, { ...p, emetteur: p.emetteur as Record<string, string> | undefined });
      return { donnees: { ok: true }, lien: "/espace/admin/parametres" };
    },
  }),
  outil({
    nom: "ajouter_regle_agent", ecriture: true,
    description: "Ajoute une règle validée aux consignes d'un assistant, appliquée immédiatement dans tous les magasins.",
    schema: z.object({ agent_id: z.enum(AGENTS.map((a) => a.id) as [string, ...string[]]), texte: z.string().min(5) }),
    async executer({ db }, { agent_id, texte }) {
      const { error } = await db.from("lecons").insert({ agent_id, texte, origine: "admin", statut: "validee" });
      if (error) throw new Error(error.message);
      return { donnees: { ok: true }, lien: "/espace/admin" };
    },
  }),
  outil({
    nom: "statuer_lecon", ecriture: true,
    description: "Valide (appliquée partout) ou rejette une leçon proposée par Claude.",
    schema: z.object({ id: z.string().uuid(), statut: z.enum(["validee", "rejetee"]) }),
    async executer({ db }, { id, statut }) {
      const { error } = await db.from("lecons").update({ statut }).eq("id", id);
      if (error) throw new Error(error.message);
      return { donnees: { ok: true }, lien: "/espace/admin" };
    },
  }),
];

export const OUTILS_PAR_NOM = new Map(OUTILS.map((o) => [o.nom, o]));

/** Définitions envoyées à l'API (ordre fixe : le préfixe reste en cache). */
export const DEFINITIONS_OUTILS: Anthropic.Beta.BetaTool[] = OUTILS.map((o) => {
  const { $schema: _ignore, ...schema } = z.toJSONSchema(o.schema) as Record<string, unknown>;
  return {
    name: o.nom,
    description: `${o.ecriture ? "[MODIFIE] " : ""}${o.description}`,
    input_schema: schema as Anthropic.Beta.BetaTool.InputSchema,
    eager_input_streaming: true,
  };
});
