/**
 * Ce que la créatrice a appris à Miya sur les plateformes / mutuelles du catalogue, pour les sites d'une mission :
 * procédures de navigation partagées, leçons validées et documentation. Rattaché à la plateforme (et non plus au nom
 * du site tapé par le magasin) : tous les magasins dont l'accès est relié à cette plateforme en profitent.
 * Tolérant : avant la mise à jour de la base, tout renvoie vide et l'ancien fonctionnement (par nom de site) continue.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

export type DocumentationMission = { id: string; titre: string; url: string | null; fichier: string | null; nature: string };
export type SavoirsCatalogue = {
  procedures: { id: string; titre: string; procedure: string }[];
  lecons: string[];
  documents: DocumentationMission[];
  /** Consignes de navigation écrites par la créatrice dans la carte de la plateforme / mutuelle. */
  consignes: string[];
};

// Un objet neuf à chaque fois : le robot complète la liste des documents d'une mission (site ouvert en route,
// consulter_fiche) ; un objet partagé la ferait passer d'une mission, et d'un magasin, à l'autre.
const vide = (): SavoirsCatalogue => ({ procedures: [], lecons: [], documents: [], consignes: [] });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Filtre PostgREST « plateforme_id dans P OU mutuelle_id dans M » (identifiants vérifiés). */
export function filtreCatalogue(plateformes: string[], mutuelles: string[]) {
  const p = plateformes.filter((x) => UUID.test(x));
  const m = mutuelles.filter((x) => UUID.test(x));
  const parties = [
    ...(p.length ? [`plateforme_id.in.(${p.join(",")})`] : []),
    ...(m.length ? [`mutuelle_id.in.(${m.join(",")})`] : []),
  ];
  return parties.length ? parties.join(",") : null;
}

export async function savoirsCatalogue(db: Db, ownerId: string, accesIds: string[]): Promise<SavoirsCatalogue> {
  try {
    if (!accesIds.length) return vide();
    const { data: liens, error } = await db.from("acces").select("plateforme_id, mutuelle_id").eq("owner_id", ownerId).in("id", accesIds);
    if (error) return vide();
    const filtre = filtreCatalogue(
      (liens ?? []).map((l: { plateforme_id: string | null }) => l.plateforme_id).filter(Boolean),
      (liens ?? []).map((l: { mutuelle_id: string | null }) => l.mutuelle_id).filter(Boolean),
    );
    if (!filtre) return vide();
    const [p, l, d, c] = await Promise.all([
      db.from("savoir_faire").select("id, titre, procedure").eq("statut", "valide").eq("partage", true).or(filtre).limit(30),
      db.from("lecons").select("texte").eq("statut", "validee").or(filtre).limit(50),
      db.from("documentation_plateforme").select("id, titre, url, fichier, nature").or(filtre).order("titre").limit(20),
      db.from("cartes_catalogue").select("consignes").or(filtre).limit(10),
    ]);
    return {
      procedures: p.error ? [] : (p.data ?? []).filter((x: { procedure: string | null }) => x.procedure),
      lecons: l.error ? [] : (l.data ?? []).map((x: { texte: string }) => x.texte),
      documents: d.error ? [] : (d.data ?? []) as DocumentationMission[],
      consignes: c.error ? [] : (c.data ?? []).map((x: { consignes: string }) => x.consignes).filter((x: string) => x?.trim()),
    };
  } catch { return vide(); }
}

/** Liste courte remise à Miya : elle ouvre seulement le document utile (lire_documentation), pas tous. */
export function documentationEnTexte(docs: DocumentationMission[]) {
  if (!docs.length) return "";
  return "Documentation de la plateforme (préparée par l'équipe Miya ; ouvre seulement celle dont tu as besoin avec lire_documentation) :\n" +
    docs.map((x) => `- [${x.id}] ${x.titre} (${x.fichier ? "PDF" : "page web"})`).join("\n");
}
