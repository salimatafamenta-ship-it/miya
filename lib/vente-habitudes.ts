// Ce que « Nouvelle vente » reprend du magasin : ses habitudes (réponses de l'inscription) comme valeurs de départ,
// et ses organismes (plateformes, mutuelles, réseaux) pris dans le catalogue commun de la créatrice.
// Fonctions pures : rien n'est repris d'un autre magasin, ni de la vente précédente.
import { slug } from "./connaissances";
import { AUTONOMIE, RESEAUX, SANS_MUTUELLE, liste, reponsesDepuis, texte } from "./inscription";
import { PLATEFORMES_VENTE } from "./dossiers";
import { accesALaPlateforme, accesAuSiteDeLaMutuelle, trierMutuelles, type AccesOrganisme, type MutuelleProposee } from "./mutuelles-liste";
import {
  CLASSEMENTS, COUVERTURES, DEVIS_SIGNE, PLATEFORME_AUTRE, PLATEFORME_INCONNUE, QUI_FAIT, RESPONSABLES_VERRES, SUITES_APRES_ACCORD,
  dateFr, type ChoixVente, type FicheVente, type QuiFait,
} from "./vente";

type Parametres = Record<string, unknown> | null | undefined;
type IdSuite = (typeof SUITES_APRES_ACCORD)[number]["id"];
type IdClassement = (typeof CLASSEMENTS)[number]["id"];
type IdDevis = (typeof DEVIS_SIGNE)[number]["id"];

export type HabitudesVente = {
  couverture: (typeof COUVERTURES)[number];
  responsable: (typeof RESPONSABLES_VERRES)[number];
  classement: { quand: IdClassement | ""; valeur: string };
  devisSigne: IdDevis | "";
  suites: Record<IdSuite, QuiFait | "">;
  /** « Après l'accord de la mutuelle, que fait Miya ? » (réponse du magasin, telle quelle). */
  apresAccord: string;
  logiciel: string; verrier: string; verriers: string[]; plateformes: string[]; mutuelles: string[]; reseaux: string[];
  /** Plafond de reste à charge du magasin, en % du total net ("" sans réponse). */
  racPlafond: string;
  /** Les valeurs qui viennent d'une réponse du magasin. Les autres sont les valeurs de départ de Miya, inchangées. */
  reprises: string[];
};

const quiFait = (reponse: string): QuiFait | "" => {
  const i = AUTONOMIE.findIndex((a) => a.valeur === reponse);
  return i < 0 ? "" : QUI_FAIT[i].id;
};
const PRUDENCE: Record<QuiFait, number> = { jamais: 0, valider: 1, seule: 2 };

/**
 * Valeurs de départ d'une nouvelle vente pour ce magasin. Sans réponse du magasin, on garde les valeurs de départ
 * actuelles (« Mutuelle avec tiers payant », « Commande en attente ») : aucune habitude n'est inventée.
 */
export function habitudesVente(parametres: Parametres): HabitudesVente {
  const { reponses: r } = reponsesDepuis(parametres ?? {});
  const reprises: string[] = [];
  const repris = <T>(champ: string, valeur: T | undefined | "", defaut: T): T => {
    if (valeur === undefined || valeur === "") return defaut;
    reprises.push(champ);
    return valeur;
  };
  const tp = texte(r.tiers_payant);
  const commande = quiFait(texte(r["auto.commande"]));
  const quand = texte(r.facturer_quand);
  const signe = texte(r.devis_signe);
  const suites = Object.fromEntries(SUITES_APRES_ACCORD.map((s) => {
    const reponses = s.operations.map((o) => quiFait(texte(r[o]))).filter((x): x is QuiFait => !!x);
    // Deux opérations pour une même suite (relance et lettrage) : la réponse la plus prudente vaut pour les deux
    const v = reponses.length === s.operations.length ? [...reponses].sort((a, b) => PRUDENCE[a] - PRUDENCE[b])[0] : "";
    if (v) reprises.push(`suites.${s.id}`);
    return [s.id, v];
  })) as Record<IdSuite, QuiFait | "">;
  const classement: HabitudesVente["classement"] = /^dès/i.test(quand) ? { quand: "accord", valeur: "" }
    : /quelques jours/i.test(quand) ? { quand: "jours", valeur: /^\d{1,2}$/.test(texte(r["facture.jours_apres_accord"])) ? texte(r["facture.jours_apres_accord"]) : "" }
    : /réception/i.test(quand) ? { quand: "reception", valeur: "" }
    : /consigne/i.test(quand) ? { quand: "autorisation", valeur: "" } : { quand: "", valeur: "" };
  if (classement.quand) reprises.push("classement");
  const reseaux = liste(r.reseaux).filter((x) => !/^(aucun|à vérifier)$/i.test(x));
  return {
    couverture: repris("couverture", !tp ? "" : /^(non|sécu uniquement)$/i.test(tp) ? COUVERTURES[2] : COUVERTURES[1], COUVERTURES[1]),
    responsable: repris("responsable", !commande ? "" : commande === "jamais" ? RESPONSABLES_VERRES[1] : RESPONSABLES_VERRES[0], RESPONSABLES_VERRES[3]),
    classement,
    devisSigne: repris<IdDevis | "">("devisSigne", /^toujours/i.test(signe) ? "exige" : /^non/i.test(signe) ? "non_exige" : /^selon/i.test(signe) ? "mutuelle" : "", ""),
    suites, apresAccord: texte(r.apres_accord),
    logiciel: texte(r.logiciel), verrier: texte(r.verrier_principal), verriers: liste(r.verriers),
    // La liste des mutuelles en direct fait foi (l'ancienne réponse « en direct : non » y est déjà relue par reponsesDepuis)
    plateformes: liste(r.plateformes), mutuelles: liste(r.mutuelles).filter((n) => !SANS_MUTUELLE.includes(n)), reseaux,
    racPlafond: /^\d{1,3}$/.test(texte(r["prix.rac_max_pourcent"])) ? texte(r["prix.rac_max_pourcent"]) : "",
    reprises,
  };
}

const libelle = (l: readonly { id: string; label: string }[], id: string) => l.find((x) => x.id === id)?.label ?? id;
export const libelleClassement = (c: { quand: string; valeur: string }) =>
  c.quand === "jours" ? `${c.valeur || "quelques"} jour(s) après l’accord, du lundi au vendredi`
    : c.quand === "date" ? `le ${dateFr(c.valeur)}`
    : c.quand === "autre" ? c.valeur || "autre condition" : libelle(CLASSEMENTS, c.quand).toLocaleLowerCase("fr");

export type EcartHabitude = { champ: string; label: string; vente: string; habitude: string };

/**
 * Ce que l'opticien a changé pour cette vente par rapport aux habitudes de son magasin (« exception pour cette
 * vente »). Une valeur laissée vide suit l'habitude : ce n'est pas une exception. Le réglage du magasin ne change jamais.
 */
export function ecartsHabitudes(h: HabitudesVente, vente: ChoixVente, fiche: FicheVente, envoye: { responsable?: boolean } = {}): EcartHabitude[] {
  const ecarts: EcartHabitude[] = [];
  const noter = (champ: string, label: string, v: string, hab: string) => { if (v && hab && v !== hab) ecarts.push({ champ, label, vente: v, habitude: hab }); };
  if (h.reprises.includes("couverture")) noter("couverture", "Financement", vente.couverture, h.couverture);
  // « Qui commande » non envoyé (sous-page non proposée) : la valeur par défaut n'est pas un choix de l'opticien
  if (h.reprises.includes("responsable") && vente.commande && envoye.responsable !== false) noter("responsable", "Qui commande", vente.commande.responsable, h.responsable);
  const c = fiche.apresAccord.classement;
  if (c.quand && h.classement.quand && (c.quand !== h.classement.quand || (c.quand === "jours" && c.valeur !== h.classement.valeur)))
    ecarts.push({ champ: "classement", label: "Classement « À facturer »", vente: libelleClassement(c), habitude: libelleClassement(h.classement) });
  noter("devisSigne", "Devis signé pour facturer", libelle(DEVIS_SIGNE, fiche.apresAccord.devis.exige), libelle(DEVIS_SIGNE, h.devisSigne));
  for (const s of SUITES_APRES_ACCORD) {
    const v = fiche.apresAccord.suites[s.id], hab = h.suites[s.id];
    if (v && hab && v !== hab) ecarts.push({ champ: `suites.${s.id}`, label: s.label, vente: libelle(QUI_FAIT, v), habitude: libelle(QUI_FAIT, hab) });
  }
  const e = fiche.exceptions;
  if (e.racPlafond && e.racPlafond !== h.racPlafond)
    ecarts.push({ champ: "racPlafond", label: "Plafond de reste à charge", vente: `${e.racPlafond} %`, habitude: h.racPlafond ? `${h.racPlafond} %` : "non réglé" });
  if (e.budget) ecarts.push({ champ: "budget", label: "Budget du devis", vente: `${e.budget} €`, habitude: "aucun" });
  if (e.validerAvantEnvoi) ecarts.push({ champ: "validerAvantEnvoi", label: "Validation avant envoi", vente: "demandée pour cette vente", habitude: "selon les autorisations du magasin" });
  return ecarts;
}

// ---------------------------------------------------------------------------------------------------- Organismes

/** Une fiche du catalogue. `owner_id` renseigné : fiche ajoutée par le magasin lui-même (sinon catalogue commun). */
type Entree = { id: string; nom: string; owner_id?: string | null; url?: string | null; domaines?: readonly string[] | null };
export type CatalogueOrganismes = { plateformes: readonly Entree[]; mutuelles: readonly Entree[]; liens: readonly { mutuelle_id: string; plateforme_id: string }[] };
export type OrganismesVente = {
  plateformes: { nom: string; duMagasin: boolean }[];
  /** Toutes les mutuelles répertoriées, celles du magasin (ou dont il a l'accès) d'abord, puis par ordre alphabétique. */
  mutuelles: MutuelleProposee[];
  reseaux: { nom: string; duMagasin: boolean }[];
  /** Valeurs à poster pour « Je ne sais pas / À identifier » et « Autre » (nom lu sur la carte dans `plateforme_autre`). */
  inconnue: string; autre: string;
  /** false : le catalogue commun est vide ou illisible, la liste fixe d'origine sert de repli. */
  catalogue: boolean;
};

const uniques = (noms: readonly string[]) => { const vus = new Set<string>(); return noms.filter((n) => n.trim() && !vus.has(slug(n)) && vus.add(slug(n))); };
const magasinDabord = <T extends { nom: string; duMagasin: boolean }>(l: T[]) =>
  [...l].sort((a, b) => Number(b.duMagasin) - Number(a.duMagasin) || a.nom.localeCompare(b.nom, "fr"));

/**
 * La plateforme d'une mutuelle d'après le catalogue : proposée seulement si la mutuelle y figure sous ce nom exact
 * et n'est reliée qu'à une seule plateforme. Sinon null : la plateforme reste « À identifier », rien n'est deviné.
 */
export function plateformePourMutuelle(nom: string, cat: CatalogueOrganismes): string | null {
  const m = cat.mutuelles.filter((x) => slug(x.nom) === slug(nom));
  if (m.length !== 1) return null;
  const ids = [...new Set(cat.liens.filter((l) => l.mutuelle_id === m[0].id).map((l) => l.plateforme_id))];
  return ids.length === 1 ? cat.plateformes.find((p) => p.id === ids[0])?.nom ?? null : null;
}

/**
 * Les organismes proposés dans la rubrique « Mutuelle et prise en charge » : toutes les plateformes et toutes les
 * mutuelles du catalogue commun (y compris les mutuelles en direct), celles du magasin en premier ; les réseaux de
 * soins à part. Catalogue vide : la liste fixe d'origine sert de repli, sans les réseaux.
 * `acces` (accès du magasin, sans identifiant ni mot de passe) : chaque mutuelle dit si le magasin a l'accès à son site
 * ou à sa plateforme dans « Sites & accès » ; une mutuelle dont il a l'accès passe en tête avec celles du magasin.
 */
export function organismesVente(cat: CatalogueOrganismes | null | undefined, parametres: Parametres, acces: readonly AccesOrganisme[] = []): OrganismesVente {
  const h = habitudesVente(parametres);
  const duMagasin = (noms: string[], nom: string) => noms.some((n) => slug(n) === slug(nom));
  const estReseau = (nom: string) => RESEAUX.some((r) => slug(r) === slug(nom));
  const catalogue = !!cat && cat.plateformes.length > 0;
  const base = catalogue ? cat!.plateformes.map((p) => p.nom)
    : PLATEFORMES_VENTE.filter((p) => p !== PLATEFORME_INCONNUE && p !== PLATEFORME_AUTRE && !estReseau(p));
  // Une plateforme que le magasin a ajoutée lui-même à l'inscription reste proposée, même hors catalogue
  const plateformes = uniques([...base, ...h.plateformes.filter((p) => !estReseau(p))]).map((nom) => ({ nom, duMagasin: duMagasin(h.plateformes, nom) }));
  const fiche = (nom: string) => (cat?.mutuelles ?? []).find((m) => slug(m.nom) === slug(nom));
  const fichePlateforme = (nom: string) => (cat?.plateformes ?? []).find((p) => slug(p.nom) === slug(nom)) ?? { nom };
  const mutuelles: MutuelleProposee[] = uniques([...(cat?.mutuelles ?? []).map((m) => m.nom), ...h.mutuelles]).map((nom) => {
    const f = fiche(nom);
    const plateforme = cat ? plateformePourMutuelle(nom, cat) : null;
    return {
      // Mutuelle du magasin : réponse de son inscription, ou fiche qu'il a ajoutée lui-même au catalogue
      nom, duMagasin: duMagasin(h.mutuelles, nom) || !!f?.owner_id, plateforme,
      ...(acces.length ? {
        acces: accesAuSiteDeLaMutuelle(f ?? { nom }, acces),
        accesPlateforme: !!plateforme && accesALaPlateforme(fichePlateforme(plateforme), acces),
      } : {}),
    };
  });
  const reseaux = uniques([...RESEAUX.filter((r) => !/^(aucun|à vérifier)$/i.test(r)), ...h.reseaux]).map((nom) => ({ nom, duMagasin: duMagasin(h.reseaux, nom) }));
  return { plateformes: magasinDabord(plateformes), mutuelles: trierMutuelles(mutuelles), reseaux: magasinDabord(reseaux), inconnue: PLATEFORME_INCONNUE, autre: PLATEFORME_AUTRE, catalogue };
}
