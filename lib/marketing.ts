import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";

// Prospects (site, listes importées) : partagé par l'espace Admin › Marketing et l'assistant Admin.
type Db = ReturnType<typeof createAdminClient>;

export const STATUTS_PROSPECT = ["nouveau", "contacte", "rdv", "essai", "client", "perdu", "desinscrit"] as const;
export type StatutProspect = (typeof STATUTS_PROSPECT)[number];
export const LIBELLE_PROSPECT: Record<StatutProspect, string> = {
  nouveau: "Nouveau", contacte: "Contacté", rdv: "Rendez-vous", essai: "En essai", client: "Client", perdu: "Perdu", desinscrit: "Désinscrit",
};
export const BADGE_PROSPECT: Record<StatutProspect, string> = {
  nouveau: "etape-devis", contacte: "etape-commande", rdv: "etape-a_facturer", essai: "etape-commande", client: "etape-paye", perdu: "", desinscrit: "etape-pec_a_faire",
};

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const COLONNES: Record<string, string> = {
  email: "email", mail: "email", "e-mail": "email", courriel: "email",
  nom: "nom", contact: "nom", name: "nom", magasin: "magasin", societe: "magasin", "société": "magasin", entreprise: "magasin", enseigne: "magasin",
  telephone: "telephone", "téléphone": "telephone", tel: "telephone", "tél": "telephone", phone: "telephone",
  ville: "ville", city: "ville", logiciel: "logiciel",
};

export type LigneImport = { email: string; nom?: string; magasin?: string; telephone?: string; ville?: string; logiciel?: string };

/** Lit une liste collée : un email par ligne, ou un tableau (CSV, ; ou tabulation) avec une ligne d'en-tête. */
export function lireListe(brut: string): LigneImport[] {
  const lignes = brut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lignes.length) return [];
  const sep = [";", "\t", ","].find((s) => lignes[0].includes(s)) ?? ";";
  const tete = lignes[0].split(sep).map((c) => c.trim().toLowerCase().replace(/^"|"$/g, ""));
  const avecTete = !EMAIL.test(lignes[0]) && tete.some((c) => COLONNES[c] === "email");
  const vus = new Set<string>();
  const sortie: LigneImport[] = [];
  for (const l of avecTete ? lignes.slice(1) : lignes) {
    const cellules = l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    const ligne: Record<string, string> = {};
    if (avecTete) tete.forEach((c, i) => { if (COLONNES[c] && cellules[i]) ligne[COLONNES[c]] = cellules[i].slice(0, 200); });
    const email = (ligne.email ?? l.match(EMAIL)?.[0] ?? "").toLowerCase();
    if (!EMAIL.test(email) || vus.has(email)) continue;
    vus.add(email);
    sortie.push({ ...ligne, email });
  }
  return sortie;
}

/** Ajoute les prospects d'une liste, sans écraser ceux qui existent déjà (ni réinscrire un désinscrit). */
export async function importerProspects(db: Db, lignes: LigneImport[], liste: string) {
  if (!lignes.length) return { ajoutes: 0, deja: 0 };
  const emails = lignes.map((l) => l.email);
  const existants = new Set<string>();
  for (let i = 0; i < emails.length; i += 500) {
    const { data } = await db.from("prospects").select("email").in("email", emails.slice(i, i + 500));
    (data ?? []).forEach((p) => existants.add(p.email));
  }
  const nouveaux = lignes.filter((l) => !existants.has(l.email)).map((l) => ({
    email: l.email, nom: l.nom ?? "", magasin: l.magasin ?? "", telephone: l.telephone ?? "", ville: l.ville ?? "",
    logiciel: l.logiciel ?? "", source: "import", liste: liste.slice(0, 80),
    notes: `${new Date().toLocaleDateString("fr-FR")} — importé (liste « ${liste || "sans nom"} »)`,
  }));
  for (let i = 0; i < nouveaux.length; i += 500) {
    const { error } = await db.from("prospects").insert(nouveaux.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
  return { ajoutes: nouveaux.length, deja: lignes.length - nouveaux.length };
}

export async function changerStatutProspect(db: Db, id: string, statut: StatutProspect, note?: string) {
  if (!STATUTS_PROSPECT.includes(statut)) throw new Error(`Statut inconnu : ${statut}`);
  const { data: p } = await db.from("prospects").select("notes").eq("id", id).maybeSingle();
  if (!p) throw new Error("Prospect introuvable.");
  const ajout = note?.trim() ? `${new Date().toLocaleDateString("fr-FR")} — ${note.trim()}` : "";
  const { error } = await db.from("prospects").update({
    statut, notes: [p.notes, ajout].filter(Boolean).join("\n"), updated_at: new Date().toISOString(),
    ...(statut === "desinscrit" ? { desinscrit_le: new Date().toISOString(), consentement: false } : {}),
  }).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Chiffres du marketing : prospects par statut, par source et par campagne de pub, inscriptions récentes. */
export async function statistiquesMarketing(db: Db) {
  const depuis30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const depuis7 = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ data: prospects }, { count: inscriptions30 }] = await Promise.all([
    db.from("prospects").select("statut, source, utm, liste, created_at").limit(50_000),
    db.from("magasins").select("owner_id", { count: "exact", head: true }).gte("created_at", depuis30),
  ]);
  const l = prospects ?? [];
  const compter = (cle: (p: (typeof l)[number]) => string) => {
    const m = new Map<string, number>();
    for (const p of l) { const k = cle(p) || "—"; m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  return {
    total: l.length,
    nouveaux_7j: l.filter((p) => p.created_at >= depuis7).length,
    demandes_site_30j: l.filter((p) => p.source === "site" && p.created_at >= depuis30).length,
    inscriptions_30j: inscriptions30 ?? 0,
    par_statut: Object.fromEntries(STATUTS_PROSPECT.map((s) => [s, l.filter((p) => p.statut === s).length])) as Record<StatutProspect, number>,
    par_source: compter((p) => p.source),
    par_campagne: compter((p) => {
      const u = (p.utm ?? {}) as Record<string, string>;
      return u.utm_campaign ? `${u.utm_source ?? "?"} · ${u.utm_campaign}` : u.utm_source ?? (u.gclid ? "google" : u.fbclid ? "meta" : "");
    }).filter(([k]) => k !== "—"),
    par_liste: compter((p) => p.liste).filter(([k]) => k !== "—"),
  };
}
