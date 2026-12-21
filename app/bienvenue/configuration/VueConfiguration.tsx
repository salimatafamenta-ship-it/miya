import Link from "next/link";
import {
  AUTONOMIE, OPERATIONS, etatFiche, etatPage, etatsOrganisme, fichesChoisies, liste, manquantes, memoirePerso, nombreManquantes, pagesInscription, questionsAjoutees,
  reponsesDepuis, SANS_MUTUELLE, tailleGrille, texte,
  type CatalogueInscription, type EtatFiche, type FicheInscription,
} from "@/lib/inscription";
import { slug } from "@/lib/connaissances";
import { etatValidite, texteValidite } from "@/lib/grille-validite";
import { Bandeau } from "../Bandeau";

type Classe = "succes" | "attention" | "";
type Ligne = {
  nom: string; etat: string; classe: Classe; detail?: string; lien?: { href: string; texte: string };
  /** Organisme : fiche, accès et méthode, chacun avec son état (aucun ne vaut pour les autres). */
  etats?: { texte: string; classe: Classe }[];
};
const ETAT_FICHE = { disponible: { texte: "Fiche disponible", classe: "succes" }, absente: { texte: "Fiche à créer par l’équipe Miya", classe: "" } } as const;
const ETAT_ACCES = {
  compte: { texte: "Accès configuré", classe: "succes" }, favori: { texte: "Accès à renseigner (adresse seule)", classe: "attention" }, aucun: { texte: "Accès à renseigner", classe: "attention" },
} as const;
const ETAT_METHODE = {
  essayee: { texte: "Méthode essayée", classe: "succes" }, ecrite: { texte: "Méthode écrite, pas encore essayée", classe: "" }, a_montrer: { texte: "À montrer", classe: "" },
} as const;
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
    const e = etatsOrganisme(f);
    const nonUtilise = etat === "Prête" && /je ne (l['’])?utilise pas|je ne commande pas/i.test(texte(rep[`${f.genre === "verrier" ? "verrier" : "plateforme"}-${slug(f.nom)}.canal`]));
    const manque = [
      etat === "À compléter" ? "des questions de sa fiche sont sans réponse" : "",
      !nonUtilise && e.acces !== "compte" ? "Miya n’a pas votre identifiant pour ce site" : "",
      !nonUtilise && e.methode === "a_montrer" && f.genre !== "verrier" ? "l’équipe Miya doit lui montrer ce site avant le premier dossier" : "",
      !nonUtilise && e.methode === "ecrite" ? "sa méthode n’a pas encore été essayée : le premier dossier sera à vérifier" : "",
    ].filter(Boolean);
    const detail = nonUtilise ? "Vous avez indiqué ne pas l’utiliser." : manque.length ? `Il manque : ${manque.join(" ; ")}.` : undefined;
    return {
      nom: f.nom, etat, classe: CLASSE[etat], detail,
      etats: [
        ETAT_FICHE[e.fiche], ETAT_ACCES[e.acces], ETAT_METHODE[e.methode],
        { texte: etat === "À compléter" ? "Réponses à compléter" : "Réponses complètes", classe: etat === "À compléter" ? "attention" : "succes" },
      ],
      lien: etat === "À compléter" && premiere ? completer(premiere.id) : !nonUtilise && e.acces !== "compte" ? ACCES : undefined,
    };
  };
  // Mutuelles : « Aucune en direct » est une réponse, « À compléter » n'en est pas encore une
  const sansMutuelle = liste(rep.mutuelles).find((n) => SANS_MUTUELLE.includes(n));
  const ligneSansMutuelle: Ligne = sansMutuelle === "Aucune en direct"
    ? { nom: "Aucune en direct", etat: "Complet", classe: "succes" }
    : { nom: "Aucune choisie", etat: sansMutuelle ? "À compléter" : "Facultatif", classe: sansMutuelle ? "attention" : "", lien: completer("2A2") };
  const outilsChoisis = [...liste(rep["stock.fournisseurs"]), ...liste(rep.autres_outils)];
  const organismes: [string, FicheInscription[]][] = [["Plateformes de tiers payant", choisies.plateformes], ["Mutuelles en direct", choisies.mutuelles], ["Verriers", choisies.verriers]];

  // Tarifs
  const sansGrille = choisies.verriers.filter((v) => !tailleGrille(grilles[v.nom]));
  const manqueTarifs = manque(["3B", "3B2"]);

  // Autorisations : une réponse par opération, jamais une réponse globale
  const reponse = (id: string) => AUTONOMIE.find((a) => a.valeur === texte(rep[id]));
  const repondues = OPERATIONS.filter((o) => reponse(o.id));
  const pageOperation = (id: string) => pages.find((p) => p.questions.some((q) => q.id === id))?.id ?? "3C";
  const premiereSansReponse = OPERATIONS.find((o) => !reponse(o.id));

  // Questions ajoutées par l'équipe Miya (formulaire publié) : chacune avec la réponse du magasin.
  // Une réponse à une question qui ne s'affiche plus reste enregistrée : elle est montrée, jamais effacée.
  const ajoutees = pages.flatMap((p) => p.questions.filter((q) => q.id.startsWith("perso.")).map((q) => ({ q, page: p.id })));
  const libelles = { ...memoirePerso(parametres), ...questionsAjoutees(catalogue) };
  const lignesAjoutees: Ligne[] = [
    ...ajoutees.map(({ q, page }): Ligne => {
      const v = texte(rep[q.id]);
      return {
        nom: q.label, etat: v ? "Répondu" : q.facultatif ? "Facultatif" : "À compléter", classe: v ? "succes" : q.facultatif ? "" : "attention",
        detail: v || undefined, lien: { href: `/bienvenue?page=${encodeURIComponent(page)}`, texte: v ? "Modifier" : "Compléter" },
      };
    }),
    ...Object.keys(rep).filter((id) => id.startsWith("perso.") && texte(rep[id]) && !ajoutees.some((x) => x.q.id === id)).sort()
      .map((id): Ligne => ({ nom: libelles[id]?.libelle ?? "Question retirée du formulaire", etat: "Réponse gardée", classe: "",
        detail: `${texte(rep[id])} · Cette question ne vous est plus posée ; votre réponse reste enregistrée.` })),
  ];

  // Robot
  const modeRobot = (m?.robot ?? "cloud") as string;
  const robotVu = (robots ?? []).some((r) => r.mode === modeRobot);

  const lignes: { titre: string; lignes: Ligne[] }[] = [
    {
      titre: "Le magasin",
      lignes: [
        { nom: "Mode", etat: m?.mode_demo ? "Démonstration" : "Réel", classe: "", detail: m?.mode_demo ? "En démonstration, Miya n’envoie rien : elle montre ce qu’elle ferait." : "En réel, Miya agit selon vos autorisations.",
          lien: { href: "/espace/reglages", texte: "Réglages" } },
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
        : titre.startsWith("Mutuelles") ? [ligneSansMutuelle]
        : [{ nom: titre.startsWith("Plateformes") ? "Aucune choisie" : "Aucun choisi", etat: "À compléter", classe: "attention" as const,
            lien: completer(titre.startsWith("Plateformes") ? "2A2" : "2B3") }],
    })),
    {
      // Des noms seulement : aucune méthode n'est écrite pour ces sites, ils restent « À montrer »
      titre: "Fournisseurs de montures et autres outils",
      lignes: outilsChoisis.length
        ? outilsChoisis.map((nom): Ligne => ({ nom, etat: "À montrer", classe: "", detail: "Noté pour Miya. L’équipe Miya doit lui montrer ce site avant qu’elle s’en serve." }))
        : [{ nom: "Aucun choisi", etat: "Facultatif", classe: "", lien: completer("2B3F") }],
    },
    {
      titre: "Les tarifs",
      lignes: [
        ...choisies.verriers.map((v): Ligne => {
          const n = tailleGrille(grilles[v.nom]);
          // Période de validité enregistrée avec la grille : dite ici, avec l'alerte si elle est dépassée
          const periode = texteValidite(grilles[v.nom]?.validite);
          const expiree = etatValidite(grilles[v.nom]?.validite, new Date().toISOString().slice(0, 10)) === "expiree";
          return {
            nom: `Grille de prix · ${v.nom}`, etat: n ? (expiree ? "Plus valable" : `${n} ligne${n > 1 ? "s" : ""}`) : "Pas de grille",
            classe: n ? (expiree ? "attention" : "succes") : "",
            detail: n ? (periode ? `${periode}.${expiree ? " Miya ne s’en sert pas sans votre confirmation." : ""}` : undefined)
              : "Sans grille, Miya reprend seulement les prix déjà fixés sur vos devis.",
            lien: { href: `/bienvenue?page=${encodeURIComponent(`3A:${slug(v.nom)}`)}`, texte: n ? "Modifier" : "Saisir" },
          };
        }),
        {
          nom: "Monture, remises et reste à charge", etat: manqueTarifs.length ? "À compléter" : "Complet", classe: manqueTarifs.length ? "attention" : "succes",
          detail: manqueTarifs.length ? ilManque(manqueTarifs) : undefined, lien: manqueTarifs.length ? completer(manque(["3B"]).length ? "3B" : "3B2") : undefined,
        },
      ],
    },
    ...(lignesAjoutees.length ? [{ titre: "Autres questions de Miya", lignes: lignesAjoutees }] : []),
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
  const sansReponse = nombreManquantes(pages, rep);
  const plusTard = liste((parametres.inscription as { plus_tard?: string[] } | undefined)?.plus_tard).length;

  return (
    <main className="insc insc-config">
      <Bandeau magasin={texte(rep.nom)}>
        <Link className="link insc-quitter" href="/espace">Aller à mon espace</Link>
      </Bandeau>
      <section className="insc-config-corps">
        <div className="insc-titre">
          <div>
            <h1>Configuration du magasin</h1>
            <p className="muted">Ce que Miya a de votre magasin, ligne par ligne, avec ce qui manque et où le compléter.</p>
          </div>
        </div>
        <div className="insc-config-resume">
          <div>
            <h2>{aRegler ? `${aRegler} point${aRegler > 1 ? "s" : ""} à régler` : "Tout est renseigné"}</h2>
            <p className="muted">
              Vos réponses sont enregistrées. Vous pouvez commencer maintenant : avant chaque opération, Miya vous dit ce qui lui manque.
              {sansReponse > 0 ? ` ${sansReponse} question${sansReponse > 1 ? "s" : ""} sans réponse.` : ""}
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
                  <li key={l.nom} className={l.etats ? "organisme" : undefined}>
                    <div>
                      <strong>{l.nom}</strong>
                      {l.etats && <span className="insc-config-etats">{l.etats.map((e) => <span key={e.texte} className={`chip ${e.classe}`}>{e.texte}</span>)}</span>}
                      {l.detail && <small className="muted">{l.detail}</small>}
                    </div>
                    {!l.etats && <span className={`chip ${l.classe}`}>{l.etat}</span>}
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
