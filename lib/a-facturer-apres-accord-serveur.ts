// Le passage horaire (app/api/cron/route.ts) qui classe « À facturer » les dossiers dont l'accord a passé le délai
// réglé (lib/a-facturer-apres-accord.ts : « Quelques jours après l'accord (du lundi au vendredi) »).
// - Seulement les magasins qui ont cette règle, et les ventes qui l'ont choisie pour elles-mêmes ; chaque magasin à part
//   (owner_id vérifié sur chaque ligne lue, jamais un dossier d'un magasin avec la demande d'un autre).
// - Même écriture que le suivi de l'étape par Miya (suivreEtapeDossier, lib/robot-champs.ts) : étape et champs écrits
//   seulement si le dossier n'a pas bougé depuis la lecture (même étape, même mise à jour), puis la note « Étape : … →
//   À facturer (…) » dans la conversation du dossier. Une lecture en échec : rien n'est conclu, rien n'est écrit.
// - Aucune facture, aucune mission, aucun envoi : seulement l'étape.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ETAPES_AVANT_A_FACTURER, champsAvecClassement, decisionAFacturer, regleAFacturer, regleDuMagasin,
  type CorrectionLue, type DemandeAccord, type FactureLue,
} from "./a-facturer-apres-accord";

/** Dossiers regardés au plus par passage, et classés au plus par passage. */
const DOSSIERS_PAR_PASSAGE = 2000, CLASSES_PAR_PASSAGE = 100, PAQUET = 200;

type Ligne = Record<string, unknown>;
type DossierLu = {
  id: string; owner_id: string; etape: string | null; updated_at: string | null;
  classement_vente: unknown; marque: unknown;
};
export type BilanAFacturer = { magasins: number; dossiers: number; classes: number };

const objet = (v: unknown): Ligne => (v && typeof v === "object" && !Array.isArray(v) ? v as Ligne : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Les lignes d'une table pour ces dossiers (avec des égalités en plus), par paquets, en gardant seulement celles du même
 * magasin que leur dossier ; null si une lecture échoue (rien n'est conclu).
 */
async function parDossier<T>(db: SupabaseClient, table: string, colonnes: string, dossiers: readonly DossierLu[],
  egal: Readonly<Record<string, string>> = {}): Promise<Map<string, T[]> | null> {
  const magasin = new Map(dossiers.map((d) => [d.id, d.owner_id]));
  const r = new Map<string, T[]>();
  const ids = dossiers.map((d) => d.id);
  for (let i = 0; i < ids.length; i += PAQUET) {
    let q = db.from(table).select(colonnes).in("dossier_id", ids.slice(i, i + PAQUET));
    for (const [col, val] of Object.entries(egal)) q = q.eq(col, val);
    const { data, error } = await q;
    if (error) return null;
    for (const l of (Array.isArray(data) ? data : []) as unknown as Ligne[]) {
      const id = texte(l.dossier_id);
      if (!id || magasin.get(id) !== l.owner_id) continue;
      r.set(id, [...(r.get(id) ?? []), l as T]);
    }
  }
  return r;
}

/**
 * Un passage : lit les dossiers candidats (étape d'avant « À facturer », pas à la corbeille, pas encore classés par
 * Miya), garde ceux dont la règle vaut (vente, sinon magasin), lit leurs demandes, factures et changements d'étape faits
 * à la main, puis classe ceux dont le jour est venu.
 */
export async function classerAFacturerApresAccord(db: SupabaseClient, maintenant: Date = new Date()): Promise<BilanAFacturer> {
  const bilan: BilanAFacturer = { magasins: 0, dossiers: 0, classes: 0 };
  const { data: magasins, error: em } = await db.from("magasins").select("owner_id, parametres");
  if (em || !Array.isArray(magasins)) return bilan;
  const parametres = new Map<string, Ligne>();
  for (const m of magasins as Ligne[]) if (texte(m.owner_id)) parametres.set(texte(m.owner_id), objet(m.parametres));
  bilan.magasins = [...parametres.values()].filter((p) => regleDuMagasin(p)).length;

  // Colonnes légères : la règle de la vente et la marque suffisent pour trier ; le dossier entier est relu avant d'écrire
  const { data, error } = await db.from("dossiers")
    .select("id, owner_id, etape, updated_at, classement_vente:champs->vente->fiche->apresAccord->classement, marque:champs->a_facturer_auto")
    .in("etape", [...ETAPES_AVANT_A_FACTURER]).is("supprime_le", null).order("updated_at", { ascending: false }).limit(DOSSIERS_PAR_PASSAGE);
  if (error || !Array.isArray(data)) return bilan;
  const candidats = (data as unknown as DossierLu[]).filter((d) => {
    if (!parametres.has(texte(d.owner_id)) || (d.marque !== null && d.marque !== undefined)) return false;
    return !!regleAFacturer(parametres.get(texte(d.owner_id)), { vente: { fiche: { apresAccord: { classement: d.classement_vente } } } });
  });
  bilan.dossiers = candidats.length;
  if (!candidats.length) return bilan;

  const [pecs, factures, corrections] = await Promise.all([
    parDossier<DemandeAccord & Ligne>(db, "prises_en_charge", "dossier_id, owner_id, statut, updated_at", candidats),
    parDossier<FactureLue & Ligne>(db, "factures", "dossier_id, owner_id, statut", candidats),
    parDossier<CorrectionLue & Ligne>(db, "observations", "dossier_id, owner_id, texte, created_at", candidats, { auteur: "opticien", genre: "correction" }),
  ]);
  if (!pecs || !factures || !corrections) return bilan;

  for (const c of candidats) {
    if (bilan.classes >= CLASSES_PAR_PASSAGE) break;
    // Le dossier entier, relu juste avant d'écrire (une note du robot ou une saisie de l'opticien n'est jamais perdue)
    const { data: d, error: e } = await db.from("dossiers").select("etape, champs, updated_at")
      .eq("id", c.id).eq("owner_id", c.owner_id).is("supprime_le", null).maybeSingle();
    if (e || !d) continue;
    const lu = d as Ligne;
    const regle = regleAFacturer(parametres.get(c.owner_id), lu.champs);
    const decision = decisionAFacturer({
      etape: texte(lu.etape), champs: lu.champs, pecs: pecs.get(c.id) ?? [], factures: factures.get(c.id) ?? [], corrections: corrections.get(c.id) ?? [],
    }, regle, maintenant);
    if (!decision.classer) continue;
    const { data: maj, error: ee } = await db.from("dossiers")
      .update({ etape: "a_facturer", champs: champsAvecClassement(lu.champs, decision.marque), updated_at: maintenant.toISOString() })
      .eq("id", c.id).eq("owner_id", c.owner_id).eq("etape", texte(lu.etape)).eq("updated_at", texte(lu.updated_at)).select("id");
    // Le dossier a bougé entre-temps (l'opticien vient d'enregistrer) : il sera revu au prochain passage
    if (ee || !Array.isArray(maj) || !maj.length) continue;
    await db.from("observations").insert({ owner_id: c.owner_id, dossier_id: c.id, auteur: "ia", agent_id: "robot", texte: decision.note })
      .then(() => null, () => null);
    bilan.classes++;
  }
  return bilan;
}
