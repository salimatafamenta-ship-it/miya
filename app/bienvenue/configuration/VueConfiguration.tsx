import Link from "next/link";
import {
  AUTONOMIE, OPERATIONS, etatFiche, etatPage, fichesChoisies, liste, manquantes, pagesInscription, reponsesDepuis, tailleGrille, texte,
  type CatalogueInscription, type EtatFiche, type FicheInscription,
} from "@/lib/inscription";
import { slug } from "@/lib/connaissances";

type Ligne = { nom: string; etat: string; classe: "succes" | "attention" | ""; detail?: string; lien?: { href: string; texte: string } };
const CLASSE: Record<EtatFiche, Ligne["classe"]> = { "Prête": "succes", "À compléter": "attention", "Accès à renseigner": "attention", "À montrer": "" };
const completer = (page: string) => ({ href: `/bienvenue?page=${encodeURIComponent(page)}`, texte: "Compléter" });
const ACCES = { href: "/espace/acces", texte: "Sites et accès" };
/** « Il manque : A, B, C et 4 autres réponses. » : court, pour rester lisible. */
const ilManque = (labels: string[]) => {
  const noms = labels.map((l) => l.replace(/\s*[?:]\s*$/, ""));
  const reste = noms.length - 3;
  return `Il manque : ${noms.slice(0, 3).join(", ")}${reste > 0 ? ` et ${reste} autre${reste > 1 ? "s" : ""} réponse${reste > 1 ? "s" : ""}` : ""}.`;
};

export type MagasinConfiguration = {
  parametres: Record<string, unknown> | null; nom?: string | null; adresse?: string | null; siret?: string | null; numero_adeli?: string | null;
  finess?: string | null; telephone?: string | null; email?: string | null; mode_demo?: boolean | null; robot?: string | null;
};

/**
 * « Configuration du magasin » : ce que Miya a de ce magasin, ligne par ligne, avec ce qui manque et où le
 * compléter. Aucun accès n'est affiché : seulement s'il existe.
 */
export function VueConfiguration({ catalogue, magasin: m, robots }: { catalogue: CatalogueInscription; magasin: MagasinConfiguration | null; robots: { mode: string | null }[] }) {
  const parametres = (m?.parametres ?? {}) as Record<string, unknown>;
  const { reponses: rep, grilles } = reponsesDepuis(parametres, (m ?? {}) as unknown as Record<string, string | null>);
  const pages = pagesInscription(catalogue, rep);
  const choisies = fichesChoisies(catalogue, rep);
  const page = (id: string) => pages.find((p) => p.id === id);
  const manque = (ids: string[]) => ids.flatMap((id) => { const p = page(id); return p ? manquantes(p, rep).map((q) => q.label) : []; });

  // Identité
  const manqueIdentite = manque(["1A", "1B"]);
  const premiereIdentite = ["1A", "1B"].find((id) => { const p = page(id); return p && etatPage(p, rep) === "a_completer"; }) ?? "1A";
  const manqueReferent = manque(["1C", "1D"]);
  const premiereReferent = ["1C", "1D"].find((id) => { const p = page(id); return p && etatPage(p, rep) === "a_completer"; }) ?? "1C";

  // Logiciel
  const logiciel = texte(rep.logiciel);
  const ficheLogiciel = catalogue.logiciels.find((l) => slug(l.nom) === slug(logiciel));
  const accesLogiciel = ficheLogiciel?.acces ?? "aucun";

  const ligneFiche = (f: FicheInscription): Ligne => {
    const etat = etatFiche(catalogue, f, rep);
    const premiere = pages.find((p) => p.fiche === f.nom && p.onglet === 2);
    const detail =
      etat === "À compléter" ? "Des questions de sa fiche sont sans réponse."
      : etat === "Accès à renseigner" ? "Miya n’a pas votre identifiant pour ce site."
      : etat === "À montrer" ? "Miya n’a pas encore appris ce site : l’équipe Miya doit le lui montrer avant le premier dossier."
      : undefined;
    return {
      nom: f.nom, etat, classe: CLASSE[etat], detail,
      lien: etat === "À compléter" && premiere ? completer(premiere.id) : etat === "Accès à renseigner" ? ACCES : undefined,
    };
  };
  const organismes: [string, FicheInscription[]][] = [["Plateformes de tiers payant", choisies.plateformes], ["Mutuelles en direct", choisies.mutuelles], ["Verriers", choisies.verriers]];

  // Tarifs
  const sansGrille = choisies.verriers.filter((v) => !tailleGrille(grilles[v.nom]));
  const manqueTarifs = manque(["3B", "3B2"]);

  // Autorisations : une réponse par opération, jamais une réponse globale
  const reponse = (id: string) => AUTONOMIE.find((a) => a.valeur === texte(rep[id]));
  const repondues = OPERATIONS.filter((o) => reponse(o.id));
  const pageOperation = (id: string) => pages.find((p) => p.questions.some((q) => q.id === id))?.id ?? "3C";
  const premiereSansReponse = OPERATIONS.find((o) => !reponse(o.id));

  // Robot
  const modeRobot = (m?.robot ?? "cloud") as string;
  const robotVu = (robots ?? []).some((r) => r.mode === modeRobot);

  const lignes: { titre: string; lignes: Ligne[] }[] = [
    {
      titre: "Le magasin",
      lignes: [
        { nom: "Mode", etat: m?.mode_demo ? "Démonstration" : "Réel", classe: "", detail: m?.mode_demo ? "En démonstration, Miya n’envoie rien : elle montre ce qu’elle ferait." : "En réel, Miya agit selon vos autorisations." },
        {
          nom: "Identité", etat: manqueIdentite.length ? "À compléter" : "Complète", classe: manqueIdentite.length ? "attention" : "succes",
          detail: manqueIdentite.length ? `${ilManque(manqueIdentite)} Miya en a besoin avant un devis ou une facture.` : [texte(rep.nom), texte(rep.ville)].filter(Boolean).join(" · "),
          lien: manqueIdentite.length ? completer(premiereIdentite) : undefined,
        },
        {
          nom: "Référent, horaires et alertes", etat: manqueReferent.length ? "À compléter" : "Complet", classe: manqueReferent.length ? "attention" : "succes",
          detail: manqueReferent.length ? ilManque(manqueReferent) : undefined,
          lien: manqueReferent.length ? completer(premiereReferent) : undefined,
        },
      ],
    },
    {
      titre: "Le logiciel",
      lignes: [
        !logiciel
          ? { nom: "Logiciel", etat: "À compléter", classe: "attention", detail: "Vous n’avez pas encore indiqué votre logiciel.", lien: completer("2A") }
          : {
              nom: logiciel,
              etat: accesLogiciel === "compte" ? "Accès enregistré" : "Accès à renseigner", classe: accesLogiciel === "compte" ? "succes" : "attention",
              detail: accesLogiciel === "compte" ? (texte(rep.logiciel_url) || undefined) : "Miya ne peut pas ouvrir votre logiciel sans votre identifiant et votre mot de passe.",
              lien: accesLogiciel === "compte" ? undefined : ACCES,
            },
        ...(manque(["2B1", "2B4"]).length
          ? [{ nom: "Vos façons de faire dans le logiciel", etat: "À compléter", classe: "attention" as const, detail: ilManque(manque(["2B1", "2B4"])), lien: completer(manque(["2B1"]).length ? "2B1" : "2B4") }]
          : []),
      ],
    },
    ...organismes.map(([titre, fiches]) => ({
      titre,
      lignes: fiches.length ? fiches.map(ligneFiche)
        : [{ nom: "Aucun choisi", etat: titre.startsWith("Mutuelles") ? "Facultatif" : "À compléter", classe: (titre.startsWith("Mutuelles") ? "" : "attention") as Ligne["classe"],
            lien: completer(titre.startsWith("Plateformes") ? "2A" : titre.startsWith("Mutuelles") ? "2B2" : "2B3") }],
    })),
    {
      titre: "Les tarifs",
      lignes: [
        ...choisies.verriers.map((v): Ligne => {
          const n = tailleGrille(grilles[v.nom]);
          return {
            nom: `Grille de prix · ${v.nom}`, etat: n ? `${n} ligne${n > 1 ? "s" : ""}` : "Pas de grille", classe: n ? "succes" : "",
            detail: n ? undefined : "Sans grille, Miya reprend seulement les prix déjà fixés sur vos devis.",
            lien: { href: `/bienvenue?page=${encodeURIComponent(`3A:${slug(v.nom)}`)}`, texte: n ? "Modifier" : "Saisir" },
          };
        }),
        {
          nom: "Monture, remises et reste à charge", etat: manqueTarifs.length ? "À compléter" : "Complet", classe: manqueTarifs.length ? "attention" : "succes",
          detail: manqueTarifs.length ? ilManque(manqueTarifs) : undefined, lien: manqueTarifs.length ? completer(manque(["3B"]).length ? "3B" : "3B2") : undefined,
        },
      ],
    },
    {
      titre: "Les autorisations",
      lignes: [
        {
          nom: `${repondues.length} opération${repondues.length > 1 ? "s" : ""} sur ${OPERATIONS.length} avec une réponse`,
          etat: repondues.length === OPERATIONS.length ? "Complet" : "À compléter", classe: repondues.length === OPERATIONS.length ? "succes" : "attention",
          detail: repondues.length === OPERATIONS.length ? undefined : "Sans réponse, Miya ne fait pas l’opération seule : elle vous demande avant.",
          lien: premiereSansReponse ? completer(pageOperation(premiereSansReponse.id)) : undefined,
        },
        ...OPERATIONS.map((o): Ligne => ({ nom: o.label, etat: reponse(o.id)?.court ?? "Sans réponse", classe: "", lien: { href: `/bienvenue?page=${pageOperation(o.id)}`, texte: "Modifier" } })),
      ],
    },
    {
      titre: "Le robot",
      lignes: [{
        nom: modeRobot === "local" ? "Robot sur votre ordinateur" : "Robot de Miya",
        etat: robotVu ? "Disponible" : "Pas de signal", classe: robotVu ? "succes" : "attention",
        detail: robotVu ? undefined : modeRobot === "local" ? "Le robot de votre ordinateur ne répond pas : ouvrez-le avant de confier un dossier."
          : "Le robot de Miya ne répond pas en ce moment. Un dossier confié attendra son retour.",
        lien: { href: "/espace/robot", texte: "Voir le robot" },
      }],
    },
  ];
  const aRegler = lignes.flatMap((g) => g.lignes).filter((l) => l.classe === "attention").length;
  const plusTard = liste((parametres.inscription as { plus_tard?: string[] } | undefined)?.plus_tard).length;

  return (
    <main className="insc insc-config">
      <header className="insc-tete">
        <span className="site-wordmark">miya</span>
        <h1>Configuration du magasin</h1>
      </header>
      <section className="insc-config-corps">
        <div className="insc-config-resume">
          <div>
            <h2>{aRegler ? `${aRegler} point${aRegler > 1 ? "s" : ""} à régler` : "Tout est renseigné"}</h2>
            <p className="muted">
              Vos réponses sont enregistrées. Vous pouvez commencer maintenant : avant chaque opération, Miya vous dit ce qui lui manque.
              {plusTard > 0 ? ` ${plusTard} page${plusTard > 1 ? "s" : ""} laissée${plusTard > 1 ? "s" : ""} pour plus tard.` : ""}
            </p>
          </div>
          <div className="row">
            <Link className="btn secondary" href="/bienvenue?reprendre=1">Compléter mes réglages</Link>
            <Link className="btn secondary" href="/espace/acces">Vérifier mes accès</Link>
            <Link className="btn" href="/espace/vente">Créer ma première vente</Link>
          </div>
        </div>
        <div className="insc-config-groupes">
          {lignes.map((g) => (
            <section key={g.titre} className="insc-config-groupe">
              <h3>{g.titre}</h3>
              <ul>
                {g.lignes.map((l) => (
                  <li key={l.nom}>
                    <div><strong>{l.nom}</strong>{l.detail && <small className="muted">{l.detail}</small>}</div>
                    <span className={`chip ${l.classe}`}>{l.etat}</span>
                    {l.lien ? <Link className="btn secondary petit" href={l.lien.href}>{l.lien.texte}</Link> : <span />}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </main>
  );
}
