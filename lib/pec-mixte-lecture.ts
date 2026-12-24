// Lectures en base pour les équipements lunettes + lentilles (lib/pec-mixte.ts) : les règles des fiches du catalogue,
// l'attente d'un dossier, et le dossier lunettes du même client. Toute lecture d'un dossier est limitée au magasin
// (owner_id). Une lecture impossible ne change jamais rien à ce qui se faisait avant (règles absentes = comme avant).
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CLES_PEC_MIXTE, attenteFacturationLunettes, blocageLentilles, cleBeneficiaire, conditionRemplie, decisionVente, dossierLunettes, memeBeneficiaire,
  naissanceDuDossier, regleEnVigueur, regleMixte, situationDuDossier, type AttenteLunettes, type CarteMixte, type EtatLunettes, type RegleMixte,
  type SituationMixte,
} from "./pec-mixte";
import { plateformeUniqueVia, viaDeLaMutuelle, type LienMutuellePlateforme } from "./via-mutuelle";
import { missionMemeOperation, STATUTS_EN_COURS } from "./garde-mission";

type Db = Pick<SupabaseClient, "from">;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const rempli = (v: unknown) => (Array.isArray(v) ? v.some((x) => String(x ?? "").trim()) : String(v ?? "").trim() !== "");

/** Une lecture qui ne lève jamais : une erreur (ou une exception) devient { error }. */
const sansException = (lire: () => PromiseLike<{ data?: unknown; error?: unknown }>) =>
  Promise.resolve().then(lire).then((r) => r ?? { data: null, error: "vide" }, (error: unknown) => ({ data: null, error: error ?? "erreur" }));

/**
 * Les cartes du catalogue commun qui ont au moins un des quatre réglages (plateformes, puis mutuelles), avec leur nom ;
 * et, pour chaque mutuelle du catalogue qui passe par UNE seule plateforme, une entrée qui le dit (`passe_par`), comme
 * pour « Qui facture sur le portail ». Règle générale de la créatrice : la réponse d'un magasin ne compte pas.
 * null si la lecture échoue (l'appelant ne change alors rien) ; [] si rien n'est réglé.
 */
export async function chargerReglesMixte(db: Db): Promise<CarteMixte[] | null> {
  try {
    const [c, pl, mu, li] = await Promise.all([
      sansException(() => db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses, confirmes")),
      sansException(() => db.from("plateformes_tp").select("id, nom").is("owner_id", null)),
      sansException(() => db.from("mutuelles").select("id, nom").is("owner_id", null)),
      sansException(() => db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id")),
    ]);
    if (c.error || pl.error || !Array.isArray(c.data) || !Array.isArray(pl.data)) return null;
    type Lue = { plateforme_id: string | null; mutuelle_id: string | null; reponses: unknown; confirmes?: string[] | null };
    const cartes = c.data as Lue[];
    const nomsP = new Map<string, string>((pl.data as { id: string; nom: string }[]).map((x) => [x.id, x.nom]));
    const nomsM = new Map<string, string>((!mu.error && Array.isArray(mu.data) ? mu.data as { id: string; nom: string }[] : []).map((x) => [x.id, x.nom]));
    const liens = (!li.error && Array.isArray(li.data) ? li.data : []) as LienMutuellePlateforme[];
    const regle = (x: Lue) => CLES_PEC_MIXTE.some((k) => rempli(objet(x.reponses)[k]));
    const plateformes: CarteMixte[] = cartes.filter((x) => x.plateforme_id && regle(x) && nomsP.has(x.plateforme_id))
      .map((x) => ({ plateforme_id: x.plateforme_id, nom: nomsP.get(x.plateforme_id as string) ?? null, reponses: x.reponses }));
    const mutuelles: CarteMixte[] = [];
    for (const [id, nom] of nomsM) {
      const carte = cartes.find((x) => x.mutuelle_id === id);
      const via = plateformeUniqueVia({ via: viaDeLaMutuelle(objet(carte?.reponses), id, liens, nomsP, carte?.confirmes) });
      if (carte && regle(carte)) mutuelles.push({ mutuelle_id: id, nom, reponses: carte.reponses, ...(via ? { passe_par: via } : {}) });
      else if (via) mutuelles.push({ mutuelle_id: id, nom, reponses: {}, passe_par: via });
    }
    return [...plateformes, ...mutuelles];
  } catch { return null; }
}

/** L'attente « facturation des lunettes » d'un dossier du magasin, ou null (aucune, ou lecture impossible). */
export async function lireAttenteLunettes(db: Db, ownerId: string, dossierId: string): Promise<AttenteLunettes | null> {
  try {
    const { data, error } = await db.from("dossiers").select("attente").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
    if (error || !data) return null;
    return attenteFacturationLunettes((data as { attente?: unknown }).attente);
  } catch { return null; }
}

/** Ce que le site sait du dossier lunettes (demandes, mission de demande en cours, factures, étape). null : illisible. */
export async function etatDesLunettes(db: Db, ownerId: string, dossierId: string, etape?: string | null): Promise<EtatLunettes | null> {
  const [p, m, f] = await Promise.all([
    sansException(() => db.from("prises_en_charge").select("statut").eq("owner_id", ownerId).eq("dossier_id", dossierId)),
    sansException(() => db.from("missions").select("id, type, statut, donnees").eq("owner_id", ownerId).eq("dossier_id", dossierId).in("statut", [...STATUTS_EN_COURS])),
    sansException(() => db.from("factures").select("statut, details, date_emission").eq("owner_id", ownerId).eq("dossier_id", dossierId)),
  ]);
  if (p.error || m.error || f.error) return null;
  const missions = (Array.isArray(m.data) ? m.data : []) as { id: string; type: string; statut: string; donnees?: unknown }[];
  return {
    pecs: (Array.isArray(p.data) ? p.data : []) as { statut?: string | null }[],
    // Une mission qui demande la prise en charge, en cours ou qui attend son tour (même opération que « envoyer_pec »)
    missionPecEnCours: !!missionMemeOperation(missions, { type: "envoyer_pec" }),
    factures: (Array.isArray(f.data) ? f.data : []) as EtatLunettes["factures"], etape: etape ?? null,
  };
}

export type DossierLunettesTrouve = { id: string; titre: string; etat: EtatLunettes };

/**
 * Le dossier lunettes du même client, cette année civile, dont la demande de prise en charge fait attendre celle des
 * lentilles (blocageLentilles) : le plus récent. null si aucun, ou si une lecture échoue (rien n'est bloqué au hasard).
 */
export async function dossierLunettesQuiFaitAttendre(db: Db, ownerId: string, o: {
  titre: string; naissance?: string; regle: RegleMixte; maintenant: Date; sauf?: string | null;
}): Promise<DossierLunettesTrouve | null> {
  if (!cleBeneficiaire(o.titre)) return null;
  const debutAnnee = `${new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" }).format(o.maintenant)}-01-01`;
  try {
    const { data, error } = await db.from("dossiers").select("id, titre, type, etape, champs, created_at")
      .eq("owner_id", ownerId).is("supprime_le", null).gte("created_at", debutAnnee)
      .order("created_at", { ascending: false }).limit(300);
    if (error || !Array.isArray(data)) return null;
    const candidats = (data as { id: string; titre: string; type: string | null; etape: string | null; champs: unknown }[])
      .filter((d) => d.id !== o.sauf && dossierLunettes(d.type) && !["clos", "sans_suite"].includes(String(d.etape ?? ""))
        && memeBeneficiaire({ titre: o.titre, naissance: o.naissance }, { titre: d.titre, naissance: naissanceDuDossier(d.champs) }));
    for (const d of candidats.slice(0, 5)) {
      const etat = await etatDesLunettes(db, ownerId, d.id, d.etape);
      if (!etat) return null;
      if (blocageLentilles(o.regle, etat)) return { id: d.id, titre: d.titre, etat };
    }
    return null;
  } catch { return null; }
}

export type PlanVenteMixte =
  | { decision: "comme_avant"; regle: RegleMixte | null }
  | { decision: "mixte" | "enfant_en_attente"; regle: RegleMixte }
  /** Lentilles d'un client dont la demande lunettes est faite à part et pas encore facturée : le dossier est lié et attend. */
  | { decision: "lentilles_en_attente"; regle: RegleMixte; lunettes: DossierLunettesTrouve };

/**
 * Ce que la vente fait selon la plateforme (lib/pec-mixte.ts, decisionVente) et, pour des lentilles seules (ligne
 * lentilles d'un lot, lentilles ajoutées plus tard), selon le dossier lunettes du même client. Sans règle en vigueur, ou
 * lecture impossible : « comme_avant ».
 */
export async function planVenteMixte(db: Db, ownerId: string, v: {
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] }; equipement: string; avecLentilles: boolean;
  titre: string; naissance?: string; maintenant: Date;
}): Promise<PlanVenteMixte> {
  const lunettes = v.equipement !== "Lentilles";
  if (!(lunettes && v.avecLentilles) && v.equipement !== "Lentilles") return { decision: "comme_avant", regle: null };
  const cartes = await chargerReglesMixte(db);
  const regle = cartes ? regleMixte(v.noms, cartes) : null;
  if (!regle) return { decision: "comme_avant", regle: null };
  if (lunettes) {
    const d = decisionVente(regle, { lunettes: true, lentilles: v.avecLentilles });
    return { decision: d, regle } as PlanVenteMixte;
  }
  const trouve = await dossierLunettesQuiFaitAttendre(db, ownerId, { titre: v.titre, naissance: v.naissance, regle, maintenant: v.maintenant });
  return trouve ? { decision: "lentilles_en_attente", regle, lunettes: trouve } : { decision: "comme_avant", regle };
}

/** La condition de déblocage d'une attente, relue sur le dossier lunettes (sans dossier lunettes : jamais toute seule). */
export async function attenteLevable(db: Db, ownerId: string, a: AttenteLunettes): Promise<{ remplie: boolean; le: string | null; titre?: string } | null> {
  if (!a.dossier_lunettes) return { remplie: false, le: null };
  const { data: d, error } = await db.from("dossiers").select("id, titre, etape").eq("id", a.dossier_lunettes).eq("owner_id", ownerId).maybeSingle();
  if (error) return null;
  if (!d) return { remplie: false, le: null };
  const etat = await etatDesLunettes(db, ownerId, d.id as string, d.etape as string | null);
  if (!etat) return null;
  return { ...conditionRemplie(a.condition, etat), titre: d.titre as string };
}

export type PecMixteMission = { attente: AttenteLunettes | null; regle: RegleMixte | null; situation: SituationMixte };

/**
 * Pour une mission d'un dossier qui peut faire une demande de prise en charge : l'attente « facturation des lunettes »
 * du dossier, et la règle en vigueur de sa plateforme (La norme) avec la situation du dossier (mixte, lentilles,
 * lunettes). null : dossier illisible ; règle null : aucune règle en vigueur (tout reste comme avant). `regle: false` :
 * l'attente seulement (mission qui ne fait pas de demande).
 */
export async function pecMixteDeLaMission(db: Db, ownerId: string, dossierId: string,
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] }, o: { regle?: boolean } = {}): Promise<PecMixteMission | null> {
  try {
    const { data: d, error } = await db.from("dossiers").select("type, attente, champs").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
    if (error || !d) return null;
    const lu = d as { type?: string | null; attente?: unknown; champs?: unknown };
    const situation = situationDuDossier({ type: lu.type, vente: objet(lu.champs).vente });
    const attente = attenteFacturationLunettes(lu.attente);
    if (attente || o.regle === false) return { attente, regle: null, situation };
    const cartes = await chargerReglesMixte(db);
    const regle = cartes ? regleMixte(noms, cartes) : null;
    return { attente: null, regle: regleEnVigueur(regle) ? regle : null, situation };
  } catch { return null; }
}
