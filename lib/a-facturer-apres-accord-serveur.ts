// Le passage horaire (app/api/cron/route.ts) qui classe « À facturer » les dossiers dont l'accord a passé le délai
// réglé (lib/a-facturer-apres-accord.ts : « Quelques jours après l'accord (du lundi au vendredi) »).
// - Seulement les magasins qui ont cette règle, les ventes qui l'ont choisie et les dossiers dont la tâche « Ventes à
//   facturer » a reçu « Dans X jours » ; chaque magasin à part (owner_id vérifié sur chaque ligne lue, jamais un dossier
//   d'un magasin avec la demande d'un autre).
// - Lecture légère d'abord (quelques clés des champs), décision sur cette lecture ; seul un dossier à classer est relu
//   en entier juste avant d'écrire, et la décision est refaite sur ce qu'il est vraiment.
// - Chaque lecture est faite page par page : la base coupe sans erreur une réponse au-delà de 1000 lignes. Une lecture
//   en échec ou trop longue pour être lue en entier : rien n'est conclu, rien n'est écrit.
// - Même écriture que le suivi de l'étape par Miya (suivreEtapeDossier, lib/robot-champs.ts) : étape et champs écrits
//   seulement si le dossier n'a pas bougé depuis la lecture (même étape, même mise à jour), puis la note « Étape : … →
//   À facturer (…) » dans la conversation du dossier.
// - Aucune facture, aucune mission, aucun envoi : seulement l'étape. Le classement pose aussi la marque « facturation à
//   lancer » (champs.facturation_auto, une seule fois par dossier) : la facturation est lancée juste après, au même passage
//   horaire, selon l'autorisation « Facturer le dossier » du magasin (lib/facturation-apres-classement-serveur.ts).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CORRECTION_ETAPE, ETAPES_AVANT_A_FACTURER, champsAvecClassement, decisionAFacturer, regleAFacturer, regleDuMagasin,
  type CorrectionLue, type DemandeAccord, type FactureLue, type MissionLue,
} from "./a-facturer-apres-accord";
import { champsAvecFacturationALancer } from "./facturation-apres-classement";
import { COLONNES_REGLEE } from "./missions-reglees";

/** Dossiers regardés au plus par lecture, classés au plus par passage ; dossiers par lecture des demandes, factures… */
const DOSSIERS_PAR_LECTURE = 2000, CLASSES_PAR_PASSAGE = 100, PAQUET = 50;
/** La base rend au plus 1000 lignes par réponse ; au-delà de PAGES_MAX pages, la lecture est dite incomplète. */
export const LIGNES_PAR_PAGE = 1000;
const PAGES_MAX = 10;

type Ligne = Record<string, unknown>;
type Reponse = { data: unknown; error: unknown };
/** Un dossier tel que la lecture légère le rend (colonnes de COLONNES_LEGERES). */
export type DossierLeger = {
  id: string; owner_id: string; etape: string | null; updated_at: string | null;
  date_accord?: unknown; numero_facture?: unknown; etape_changee?: unknown; marque?: unknown; reponses?: unknown;
  accord_vente?: unknown; classement_vente?: unknown; changement_vente?: unknown; facture_vente?: unknown;
};
export type BilanAFacturer = { magasins: number; dossiers: number; classes: number };

/** Les seules clés des champs dont la décision a besoin (le dossier entier est relu avant d'écrire). */
const COLONNES_LEGERES = "id, owner_id, etape, updated_at, date_accord:champs->date_accord, numero_facture:champs->numero_facture, " +
  "etape_changee:champs->etape_changee, marque:champs->a_facturer_auto, reponses:champs->reponses_taches, " +
  "accord_vente:champs->vente->fiche->accord->date, classement_vente:champs->vente->fiche->apresAccord->classement, " +
  "changement_vente:champs->vente->changement->le, facture_vente:champs->vente->fiche->facture";

const objet = (v: unknown): Ligne => (v && typeof v === "object" && !Array.isArray(v) ? v as Ligne : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Les champs d'un dossier reconstruits depuis la lecture légère (les clés absentes restent absentes). */
export function champsLegers(d: DossierLeger): Ligne {
  const sans = (o: Ligne) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
  return sans({
    date_accord: d.date_accord, numero_facture: d.numero_facture, etape_changee: d.etape_changee, a_facturer_auto: d.marque,
    reponses_taches: d.reponses,
    vente: {
      fiche: { accord: { date: d.accord_vente ?? null }, apresAccord: { classement: d.classement_vente ?? null }, facture: d.facture_vente ?? null },
      changement: { le: d.changement_vente ?? null },
    },
  });
}

/**
 * Toutes les lignes d'une lecture, page par page. null si une page échoue, ou s'il reste des lignes après `pages`
 * pages (lecture incomplète) ; avec `partiel`, ce qui a été lu est rendu dans ce cas (liste des candidats).
 */
async function toutes<T>(lire: (de: number, a: number) => PromiseLike<Reponse>, pages = PAGES_MAX, partiel = false): Promise<T[] | null> {
  const r: T[] = [];
  for (let p = 0; p < pages; p++) {
    const { data, error } = await lire(p * LIGNES_PAR_PAGE, (p + 1) * LIGNES_PAR_PAGE - 1);
    if (error || !Array.isArray(data)) return null;
    r.push(...(data as T[]));
    if (data.length < LIGNES_PAR_PAGE) return r;
  }
  return partiel ? r : null;
}

type Requete = {
  eq(c: string, v: unknown): Requete; in(c: string, v: unknown[]): Requete; not(c: string, op: string, v: unknown): Requete;
  like(c: string, v: string): Requete; order(c: string, o?: { ascending: boolean }): Requete; range(a: number, b: number): PromiseLike<Reponse>;
};

/**
 * Les lignes d'une table pour ces dossiers, par paquets de dossiers et page par page, en gardant seulement celles du
 * même magasin que leur dossier ; null si une lecture échoue ou reste incomplète (rien n'est conclu).
 */
async function parDossier<T>(db: SupabaseClient, table: string, colonnes: string, dossiers: readonly DossierLeger[],
  affiner: (q: Requete) => Requete = (q) => q): Promise<Map<string, T[]> | null> {
  const magasin = new Map(dossiers.map((d) => [d.id, d.owner_id]));
  const r = new Map<string, T[]>();
  const ids = dossiers.map((d) => d.id);
  for (let i = 0; i < ids.length; i += PAQUET) {
    const paquet = ids.slice(i, i + PAQUET);
    const lignes = await toutes<Ligne>((de, a) =>
      affiner(db.from(table).select(colonnes).in("dossier_id", paquet) as unknown as Requete).order("id").range(de, a));
    if (!lignes) return null;
    for (const l of lignes) {
      const id = texte(l.dossier_id);
      if (!id || magasin.get(id) !== l.owner_id) continue;
      r.set(id, [...(r.get(id) ?? []), l as T]);
    }
  }
  return r;
}

/**
 * Un passage : lit les dossiers candidats (étape d'avant « À facturer », pas à la corbeille), garde ceux dont la règle
 * vaut, lit leurs demandes, factures, changements d'étape faits à la main et missions pas finies, décide sur la lecture
 * légère, puis relit en entier et classe ceux dont le jour est venu.
 */
export async function classerAFacturerApresAccord(db: SupabaseClient, maintenant: Date = new Date()): Promise<BilanAFacturer> {
  const bilan: BilanAFacturer = { magasins: 0, dossiers: 0, classes: 0 };
  const { data: magasins, error: em } = await db.from("magasins").select("owner_id, parametres");
  if (em || !Array.isArray(magasins)) return bilan;
  const parametres = new Map<string, Ligne>();
  for (const m of magasins as Ligne[]) if (texte(m.owner_id)) parametres.set(texte(m.owner_id), objet(m.parametres));
  const avecRegle = [...parametres].filter(([, p]) => regleDuMagasin(p)).map(([id]) => id);
  bilan.magasins = avecRegle.length;

  // Trois lectures, chacune bornée : les dossiers des magasins qui ont la règle, ceux dont la vente a choisi « Dans X
  // jours », et ceux dont la tâche « Ventes à facturer » a reçu « Dans X jours » (même dans un magasin sans règle)
  const avant = () => db.from("dossiers").select(COLONNES_LEGERES).in("etape", [...ETAPES_AVANT_A_FACTURER]).is("supprime_le", null);
  const pages = Math.ceil(DOSSIERS_PAR_LECTURE / LIGNES_PAR_PAGE);
  const lire = (q: () => ReturnType<typeof avant>) => toutes<DossierLeger>((de, a) =>
    q().order("updated_at", { ascending: false }).order("id").range(de, a), pages, true);
  const lectures = await Promise.all([
    avecRegle.length ? lire(() => avant().in("owner_id", avecRegle)) : Promise.resolve([] as DossierLeger[]),
    lire(() => avant().eq("champs->vente->fiche->apresAccord->classement->>quand", "jours")),
    lire(() => avant().contains("champs", { reponses_taches: { "classement.quand": { valeur: "Dans X jours" } } })),
  ]);
  if (lectures.some((l) => !l)) return bilan;
  const parId = new Map<string, DossierLeger>();
  for (const l of lectures) for (const d of l as DossierLeger[]) parId.set(d.id, d);
  const candidats = [...parId.values()].filter((d) => parametres.has(texte(d.owner_id)) && !!regleAFacturer(parametres.get(texte(d.owner_id)), champsLegers(d)));
  bilan.dossiers = candidats.length;
  if (!candidats.length) return bilan;

  const [pecs, factures, corrections, missions] = await Promise.all([
    parDossier<DemandeAccord & Ligne>(db, "prises_en_charge", "id, dossier_id, owner_id, statut, updated_at", candidats),
    parDossier<FactureLue & Ligne>(db, "factures", "id, dossier_id, owner_id, statut", candidats),
    parDossier<CorrectionLue & Ligne>(db, "observations", "id, dossier_id, owner_id, texte, created_at", candidats,
      (q) => q.eq("auteur", "opticien").eq("genre", "correction").like("texte", `${CORRECTION_ETAPE}%`)),
    parDossier<MissionLue & Ligne>(db, "missions", `${COLONNES_REGLEE}, owner_id`, candidats, (q) => q.not("statut", "in", "(terminee,annulee)")),
  ]);
  if (!pecs || !factures || !corrections || !missions) return bilan;
  const lus = (c: DossierLeger) => ({
    pecs: pecs.get(c.id) ?? [], factures: factures.get(c.id) ?? [], corrections: corrections.get(c.id) ?? [], missions: missions.get(c.id) ?? [],
  });

  for (const c of candidats) {
    if (bilan.classes >= CLASSES_PAR_PASSAGE) break;
    // Décision sur la lecture légère : seul un dossier à classer est relu en entier
    const leger = decisionAFacturer({ etape: c.etape, champs: champsLegers(c), ...lus(c) }, regleAFacturer(parametres.get(c.owner_id), champsLegers(c)), maintenant);
    if (!leger.classer) continue;
    // Le dossier entier, relu juste avant d'écrire (une note du robot ou une saisie de l'opticien n'est jamais perdue)
    const { data: d, error: e } = await db.from("dossiers").select("etape, champs, updated_at")
      .eq("id", c.id).eq("owner_id", c.owner_id).is("supprime_le", null).maybeSingle();
    if (e || !d) continue;
    const lu = d as Ligne;
    const decision = decisionAFacturer({ etape: texte(lu.etape), champs: lu.champs, ...lus(c) }, regleAFacturer(parametres.get(c.owner_id), lu.champs), maintenant);
    if (!decision.classer) continue;
    const { data: maj, error: ee } = await db.from("dossiers")
      .update({ etape: "a_facturer", champs: champsAvecFacturationALancer(champsAvecClassement(lu.champs, decision.marque), maintenant), updated_at: maintenant.toISOString() })
      .eq("id", c.id).eq("owner_id", c.owner_id).eq("etape", texte(lu.etape)).eq("updated_at", texte(lu.updated_at)).select("id");
    // Le dossier a bougé entre-temps (l'opticien vient d'enregistrer) : il sera revu au prochain passage
    if (ee || !Array.isArray(maj) || !maj.length) continue;
    await db.from("observations").insert({ owner_id: c.owner_id, dossier_id: c.id, auteur: "ia", agent_id: "robot", texte: decision.note })
      .then(() => null, () => null);
    bilan.classes++;
  }
  return bilan;
}
