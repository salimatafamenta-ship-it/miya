/**
 * Lecture des mutuelles / plateformes / règles pour un magasin. Fonctionne avec la session du magasin (RLS :
 * commun publié + ses propres éléments) comme avec le client serveur, toujours filtré par magasin.
 * Tolérant : si les tables n'existent pas encore (migration non appliquée), tout renvoie vide, rien ne casse.
 */
import { aComparer, reglesEffectives, reglesEnTexte, suggererEntree, type Cible, type Regle, type RegleEffective } from "./mutuelles";
import { slug } from "./connaissances";
import { avecReglagesDeBase, type Connaissances } from "./connaissances-serveur";
import { chargerDefautsPlateformes } from "./cartes-plateformes";

// Client Supabase quelconque (session, serveur ou robot) : seule l'interface de requête est utilisée
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

const COLONNES_REGLE = "id, owner_id, origine_id, titre, texte, categorie, version, base_version, desactivee, publie";
export type EntreeCat = { id: string; owner_id: string | null; nom: string; url: string; domaines: string[]; note: string; a_verifier: boolean; publie: boolean };

export async function chargerCatalogue(db: Db, ownerId: string) {
  const [p, m, l] = await Promise.all([
    db.from("plateformes_tp").select("id, owner_id, nom, url, domaines, note, a_verifier, publie")
      .or(`and(owner_id.is.null,publie.eq.true),owner_id.eq.${ownerId}`).order("nom"),
    db.from("mutuelles").select("id, owner_id, nom, url, domaines, note, a_verifier, publie")
      .or(`and(owner_id.is.null,publie.eq.true),owner_id.eq.${ownerId}`).order("nom"),
    db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id"),
  ]);
  if (p.error || m.error) return { plateformes: [] as EntreeCat[], mutuelles: [] as EntreeCat[], liens: [] as { mutuelle_id: string; plateforme_id: string }[], disponible: false };
  return {
    plateformes: (p.data ?? []) as EntreeCat[], mutuelles: (m.data ?? []) as EntreeCat[],
    liens: (l.data ?? []) as { mutuelle_id: string; plateforme_id: string }[], disponible: true,
  };
}

export async function chargerRegles(db: Db, ownerId: string): Promise<{ regles: RegleEffective[]; disponible: boolean }> {
  const [c, l] = await Promise.all([
    db.from("regles_mutuelles").select(COLONNES_REGLE).is("owner_id", null).eq("publie", true).order("titre"),
    db.from("regles_mutuelles").select(COLONNES_REGLE).eq("owner_id", ownerId).order("titre"),
  ]);
  if (c.error || l.error) return { regles: [], disponible: false };
  const ids = [...(c.data ?? []), ...(l.data ?? [])].map((r: Regle) => r.id);
  const { data: cibles } = ids.length
    ? await db.from("regle_cibles").select("regle_id, mutuelle_id, plateforme_id").in("regle_id", ids)
    : { data: [] };
  return { regles: reglesEffectives((c.data ?? []) as Regle[], (l.data ?? []) as Regle[], (cibles ?? []) as Cible[]), disponible: true };
}

export async function nbReglesAComparer(db: Db, ownerId: string) {
  try { return aComparer((await chargerRegles(db, ownerId)).regles); } catch { return 0; }
}

/**
 * Texte des règles à remettre à Miya pour une mission : celles des mutuelles / plateformes reliées aux sites
 * de la mission, plus les règles valables pour toutes les mutuelles. Vide si rien ne s'applique.
 */
export async function texteReglesMutuelles(db: Db, ownerId: string, accesIds: string[]) {
  try {
    const [{ regles }, cat, liensAcces] = await Promise.all([
      chargerRegles(db, ownerId), chargerCatalogue(db, ownerId),
      accesIds.length ? db.from("acces").select("plateforme_id, mutuelle_id").eq("owner_id", ownerId).in("id", accesIds) : { data: [] },
    ]);
    if (!regles.length) return "";
    const sites = (liensAcces.error ? [] : liensAcces.data ?? []) as { plateforme_id: string | null; mutuelle_id: string | null }[];
    const mutuelleIds = sites.map((s) => s.mutuelle_id).filter((x): x is string => !!x);
    const plateformeIds = sites.map((s) => s.plateforme_id).filter((x): x is string => !!x);
    // Une mutuelle gérée par la plateforme du site est aussi concernée (et inversement)
    for (const l of cat.liens) {
      if (plateformeIds.includes(l.plateforme_id) && !mutuelleIds.includes(l.mutuelle_id)) mutuelleIds.push(l.mutuelle_id);
    }
    for (const l of cat.liens) {
      if (mutuelleIds.includes(l.mutuelle_id) && !plateformeIds.includes(l.plateforme_id)) plateformeIds.push(l.plateforme_id);
    }
    const noms = new Map([...cat.plateformes, ...cat.mutuelles].map((x) => [x.id, x.nom]));
    return reglesEnTexte(regles, noms, mutuelleIds, plateformeIds);
  } catch { return ""; }
}

/** Pour les assistants (devis, facturation, prise en charge…) : toutes les règles actives, chacune avec ses mutuelles. */
export async function texteToutesReglesMutuelles(db: Db, ownerId: string) {
  try {
    const [{ regles }, cat] = await Promise.all([chargerRegles(db, ownerId), chargerCatalogue(db, ownerId)]);
    if (!regles.length) return "";
    const noms = new Map([...cat.plateformes, ...cat.mutuelles].map((x) => [x.id, x.nom]));
    return reglesEnTexte(regles, noms, cat.mutuelles.map((x) => x.id), cat.plateformes.map((x) => x.id));
  } catch { return ""; }
}

/**
 * Comment ce magasin fait une prise en charge pour cette plateforme / mutuelle : sa réponse dans « Habitudes du
 * magasin », sinon le réglage de base de la carte (équipe Miya). Par défaut : sur la plateforme (inchangé).
 */
export async function modeEnvoiPourPec(db: Db, ownerId: string, plateforme: string, organisme: string) {
  const parDefaut = { mode: "plateforme" as const, email: "", pieces: "", note: "", nom: plateforme };
  try {
    const cat = await chargerCatalogue(db, ownerId);
    if (!cat.disponible) return parDefaut;
    const m = suggererEntree({ nom: organisme }, [], cat.mutuelles) ?? suggererEntree({ nom: plateforme }, [], cat.mutuelles);
    const p = suggererEntree({ nom: plateforme }, cat.plateformes, []);
    const [base, { data: mag }] = await Promise.all([
      chargerDefautsPlateformes(db),
      db.from("magasins").select("parametres").eq("owner_id", ownerId).maybeSingle(),
    ]);
    const c = avecReglagesDeBase(((mag?.parametres as Record<string, unknown> | null)?.connaissances ?? {}) as Connaissances, base);
    const val = (nom: string, k: string) => { const v = c[`plateforme-${slug(nom)}.${k}`]?.valeur; return Array.isArray(v) ? v.join(", ") : String(v ?? ""); };
    // La mutuelle d'abord (plus précise), puis la plateforme
    const noms = [m && cat.mutuelles.find((x) => x.id === m.id)?.nom, p && cat.plateformes.find((x) => x.id === p.id)?.nom, plateforme]
      .filter((x): x is string => !!x);
    const nom = noms.find((n) => val(n, "canal")) ?? noms[0] ?? plateforme;
    if (val(nom, "canal") !== "Par email") return { ...parDefaut, nom };
    return { mode: "email" as const, email: val(nom, "email_pec"), pieces: val(nom, "pieces"), note: val(nom, "habitudes"), nom };
  } catch { return parDefaut; }
}
