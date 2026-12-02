import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { aujourdhui, ajouterJours, type Abonnement } from "@/lib/abonnements";

/** Garde des pages de pilotage : créateur uniquement. Renvoie le client serveur (sans RLS). */
export async function adminDb() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}

export type LigneClient = {
  owner_id: string; nom: string; email: string; telephone: string; adresse: string; created_at: string;
  mode_demo: boolean; onboarding_termine: boolean; logiciel: string;
  abonnement: Abonnement | null;
  dossiers_30j: number; missions_30j: number; derniere_connexion: string | null;
};

/** Tous les magasins avec leur abonnement, leur activité sur 30 jours et la dernière connexion. */
export async function chargerClients(db: ReturnType<typeof createAdminClient>): Promise<LigneClient[]> {
  const depuis = `${ajouterJours(aujourdhui(), -30)}T00:00:00Z`;
  const [{ data: magasins }, { data: abonnements }, { data: dossiers }, { data: missions }, utilisateurs] = await Promise.all([
    db.from("magasins").select("owner_id, nom, email, telephone, adresse, created_at, mode_demo, onboarding_termine, parametres").order("created_at", { ascending: false }),
    db.from("abonnements").select("*"),
    db.from("dossiers").select("owner_id").gte("created_at", depuis).limit(20000),
    db.from("missions").select("owner_id").gte("created_at", depuis).limit(20000),
    db.auth.admin.listUsers({ perPage: 1000 }),
  ]);
  const compte = (l: { owner_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of l ?? []) m.set(r.owner_id, (m.get(r.owner_id) ?? 0) + 1);
    return m;
  };
  const nbDossiers = compte(dossiers), nbMissions = compte(missions);
  const abos = new Map((abonnements ?? []).map((a) => [a.owner_id, a as Abonnement]));
  const users = new Map((utilisateurs.data?.users ?? []).map((u) => [u.id, u]));
  // Le compte créateur (rôle admin) sans magasin réel n'est pas un client
  const estClient = (m: { owner_id: string; onboarding_termine: boolean }) =>
    users.get(m.owner_id)?.app_metadata?.role !== "admin" || m.onboarding_termine;
  return (magasins ?? []).filter(estClient).map((m) => {
    const p = (m.parametres ?? {}) as Record<string, unknown>;
    const u = users.get(m.owner_id);
    return {
      owner_id: m.owner_id, nom: m.nom || "(sans nom)", email: m.email || u?.email || "", telephone: m.telephone,
      adresse: m.adresse, created_at: m.created_at, mode_demo: m.mode_demo, onboarding_termine: m.onboarding_termine,
      logiciel: String(p.logiciel ?? "") || "—",
      abonnement: abos.get(m.owner_id) ?? null,
      dossiers_30j: nbDossiers.get(m.owner_id) ?? 0, missions_30j: nbMissions.get(m.owner_id) ?? 0,
      derniere_connexion: u?.last_sign_in_at ?? null,
    };
  });
}

export async function chargerParametres(db: ReturnType<typeof createAdminClient>) {
  const { data } = await db.from("plateforme_parametres").select("*").eq("id", 1).maybeSingle();
  return {
    prix_mensuel_ht: Number(data?.prix_mensuel_ht ?? 990),
    duree_essai_jours: Number(data?.duree_essai_jours ?? 14),
    annonce: (data?.annonce as string) ?? "",
    annonce_active: !!data?.annonce_active,
    emetteur: (data?.emetteur ?? {}) as Record<string, string>,
  };
}
