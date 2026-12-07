import type { Etape } from "../taches-miya";
import type { ActionProcedure, CibleProcedure, IssueProcedure, PlanProcedure } from "./moteur";
import { estLibelleSensible } from "./moteur";
import { CIBLE_UNIQUE, type SessionEntrainement } from "./entrainement";

export type StatutMaitriseEtape =
  | "maitrisee"
  | "validee_non_testee"
  | "deduite_non_testee"
  | "a_montrer"
  | "intervention_humaine"
  | "mini_tache_protegee";

export type TypeEtapeEcrite =
  | "regle_metier"
  | "navigation_onglet"
  | "saisie_recherche"
  | "recherche_elargie"
  | "controle_homonymes"
  | "verification_identite"
  | "mini_tache_protegee"
  | "action_a_montrer";

export type EtapeAnalysee = {
  index: number;
  numero: number;
  texte: string;
  attention?: string;
  brique?: string;
  type: TypeEtapeEcrite;
  statut: StatutMaitriseEtape;
  libelleStatut: string;
  source: "test_sans_ia" | "apprentissage_valide" | "texte_non_teste" | "regle_metier" | "aucune";
  candidatTexte?: { role: CibleProcedure["role"]; nom: string };
  actionApprise?: ActionProcedure;
  messageOpticien: string;
};

export type CorrectionEtape = {
  etapeIndex: number;
  action: ActionProcedure;
  horodatage: string;
  source: "demonstration" | "correction_ciblee";
};

export type EtatApprentissageCumulatif = {
  version: 1;
  planPublie: PlanProcedure | null;
  session: SessionEntrainement | null;
  testReussiSansIA: boolean;
  corrections: Record<number, CorrectionEtape>;
  historique: { horodatage: string; etapeIndex: number; resume: string }[];
};

export const LIBELLE_STATUT_ETAPE: Record<StatutMaitriseEtape, string> = {
  maitrisee: "Maîtrisée (testée sans IA)",
  validee_non_testee: "Apprise (à tester)",
  deduite_non_testee: "Déduite du texte (non testée)",
  a_montrer: "À montrer à Miya",
  intervention_humaine: "Intervention humaine obligatoire",
  mini_tache_protegee: "Mini-tâche protégée (sur autorisation)",
};

/** Extrait un éventuel libellé d’onglet cité dans la procédure écrite, sans jamais le déclarer testé ni maîtrisé. */
export function extraireCibleOngletTexte(texte: string): { role: "tab"; nom: string } | null {
  const guillemets = texte.match(/(?:onglet|menu|rubrique|section)\s+[«"']([^»"']{1,50})[»"']/i);
  if (guillemets?.[1] && !estLibelleSensible(guillemets[1])) {
    return { role: "tab", nom: guillemets[1].trim() };
  }
  const simple = texte.match(/(?:ouvrir|aller\s+dans|cliquer\s+sur)\s+(?:l['’])?(?:onglet|menu|rubrique)\s+([A-ZÀ-Ÿ][A-Za-zÀ-ÿ0-9 -]{1,30})/i);
  if (simple?.[1]) {
    const nom = simple[1].trim().replace(/[.,;:!?]+$/, "");
    if (nom && !estLibelleSensible(nom)) return { role: "tab", nom };
  }
  const parenthese = texte.match(/(?:onglet|menu|rubrique)\s+([A-ZÀ-Ÿ][A-Za-zÀ-ÿ0-9 -]{1,25})/i);
  if (parenthese?.[1]) {
    const nom = parenthese[1].trim().replace(/[.,;:!?)}\]]+$/, "");
    if (nom && !estLibelleSensible(nom)) return { role: "tab", nom };
  }
  return null;
}

function classifierEtapeEcrite(etape: Etape): {
  type: TypeEtapeEcrite;
  candidatTexte?: { role: CibleProcedure["role"]; nom: string };
} {
  const texte = `${etape.texte ?? ""} ${etape.attention ?? ""}`.trim();
  if (etape.brique) return { type: "mini_tache_protegee" };
  if (/homonyme|plusieurs\s+r[ée]sultats|r[ée]sultats?\s+multiples|jamais\s+au\s+hasard|doublon/i.test(texte)) {
    return { type: "controle_homonymes" };
  }
  if (/historique|ne\s+pas\s+remplacer|compl[ée]ment\s+m[ée]tier|r[èe]gle\s+transversale|pr[ée]server/i.test(texte)) {
    return { type: "regle_metier" };
  }
  if (/v[ée]rifier\s+(?:l['’])?identit[ée]|date\s+de\s+naissance|ouvrir\s+la\s+fiche/i.test(texte)) {
    return { type: "verification_identite" };
  }
  if (/(?:onglet|menu|rubrique)\s+/i.test(texte)) {
    const candidat = extraireCibleOngletTexte(texte) ?? undefined;
    return { type: "navigation_onglet", candidatTexte: candidat };
  }
  if (/[ée]largir|recherche\s+d[ée]taill[ée]e|crit[èe]res?\s+alternatifs?|recherche\s+avanc[ée]e/i.test(texte)) {
    return { type: "recherche_elargie" };
  }
  if (/recherch(?:er|e)\s+(?:simple|par\s+nom|le\s+client|un\s+client)|saisir\s+le\s+nom/i.test(texte)) {
    return { type: "saisie_recherche" };
  }
  return { type: "action_a_montrer" };
}

/**
 * Analyse chaque étape de la procédure écrite et la confronte aux apprentissages réellement validés/testés.
 * Règle absolue : une action déduite du texte n’est JAMAIS présentée comme testée ou maîtrisée.
 */
export function analyserProcedureEcrite(
  etapes: readonly Etape[],
  options: {
    plan?: PlanProcedure | null;
    testReussiSansIA?: boolean;
    corrections?: Readonly<Record<number, CorrectionEtape>>;
  } = {},
): EtapeAnalysee[] {
  const plan = options.plan ?? null;
  const testReussi = options.testReussiSansIA === true && !!plan;
  const corrections = options.corrections ?? {};
  const navPlan = plan?.etapes.find((a) => a.type === "cliquer");
  const saisiePlan = plan?.etapes.find((a) => a.type === "saisir");
  const recherchePlan = plan?.etapes.find((a) => a.type === "rechercher");

  return etapes.map((etape, index) => {
    const { type, candidatTexte } = classifierEtapeEcrite(etape);
    const correction = corrections[index];

    if (type === "mini_tache_protegee") {
      return {
        index, numero: index + 1, texte: etape.texte, attention: etape.attention, brique: etape.brique,
        type, statut: "mini_tache_protegee", libelleStatut: LIBELLE_STATUT_ETAPE.mini_tache_protegee,
        source: "regle_metier",
        messageOpticien: "Mini-tâche sensible protégée : Miya s’arrête ici pendant les tests et ne crée jamais de fiche client sans autorisation.",
      };
    }

    if (type === "regle_metier" || type === "controle_homonymes" || type === "verification_identite") {
      const message = type === "controle_homonymes"
        ? "Règle métier active : si plusieurs clients apparaissent, Miya s’arrête immédiatement et vous demande de choisir (jamais au hasard, jamais de doublon)."
        : type === "verification_identite"
          ? "Contrôle humain : vérifier le nom, le prénom et la date de naissance avant toute action."
          : "Règle métier permanente : ne jamais écraser les coordonnées par du vide et préserver l’historique.";
      return {
        index, numero: index + 1, texte: etape.texte, attention: etape.attention,
        type, statut: "intervention_humaine", libelleStatut: LIBELLE_STATUT_ETAPE.intervention_humaine,
        source: "regle_metier",
        messageOpticien: message,
      };
    }

    if (correction) {
      const statut: StatutMaitriseEtape = testReussi ? "maitrisee" : "validee_non_testee";
      return {
        index, numero: index + 1, texte: etape.texte, attention: etape.attention,
        type, statut, libelleStatut: LIBELLE_STATUT_ETAPE[statut],
        source: testReussi ? "test_sans_ia" : "apprentissage_valide",
        actionApprise: correction.action,
        messageOpticien: testReussi
          ? `Action apprise et testée avec succès sans IA (« ${correction.action.cible.nom} »).`
          : `Correction enregistrée (« ${correction.action.cible.nom} »). Lancez « Tester Miya » pour confirmer la maîtrise.`,
      };
    }

    if (type === "navigation_onglet") {
      if (navPlan) {
        const statut: StatutMaitriseEtape = testReussi ? "maitrisee" : "validee_non_testee";
        return {
          index, numero: index + 1, texte: etape.texte, attention: etape.attention,
          type, statut, libelleStatut: LIBELLE_STATUT_ETAPE[statut],
          source: testReussi ? "test_sans_ia" : "apprentissage_valide",
          actionApprise: navPlan,
          messageOpticien: testReussi
            ? `Navigation apprise et testée (« ${navPlan.cible.nom} »).`
            : `Navigation apprise (« ${navPlan.cible.nom} »), en attente d’un test réussi.`,
        };
      }
      if (candidatTexte) {
        return {
          index, numero: index + 1, texte: etape.texte, attention: etape.attention,
          type, statut: "deduite_non_testee", libelleStatut: LIBELLE_STATUT_ETAPE.deduite_non_testee,
          source: "texte_non_teste", candidatTexte,
          messageOpticien: `Onglet « ${candidatTexte.nom} » repéré dans la procédure écrite, mais pas encore testé sur le site. Montrez-le ou lancez « Miya fait, je la corrige ».`,
        };
      }
    }

    if (type === "saisie_recherche") {
      if (saisiePlan && recherchePlan) {
        const statut: StatutMaitriseEtape = testReussi ? "maitrisee" : "validee_non_testee";
        return {
          index, numero: index + 1, texte: etape.texte, attention: etape.attention,
          type, statut, libelleStatut: LIBELLE_STATUT_ETAPE[statut],
          source: testReussi ? "test_sans_ia" : "apprentissage_valide",
          actionApprise: saisiePlan,
          messageOpticien: testReussi
            ? `Recherche apprise et testée sans IA (champ « ${saisiePlan.cible.nom} », bouton « ${recherchePlan.cible.nom} »).`
            : `Champ « ${saisiePlan.cible.nom} » et bouton « ${recherchePlan.cible.nom} » appris. Lancez « Tester Miya » pour valider.`,
        };
      }
      return {
        index, numero: index + 1, texte: etape.texte, attention: etape.attention,
        type, statut: "a_montrer", libelleStatut: LIBELLE_STATUT_ETAPE.a_montrer,
        source: "aucune",
        messageOpticien: "Miya ne connaît pas encore le champ et le bouton exacts de recherche sur MyEasy. Cliquez sur « Je montre à Miya » ou « Miya fait, je la corrige » pour les lui montrer une seule fois.",
      };
    }

    if (type === "recherche_elargie") {
      return {
        index, numero: index + 1, texte: etape.texte, attention: etape.attention,
        type, statut: "a_montrer", libelleStatut: LIBELLE_STATUT_ETAPE.a_montrer,
        source: "aucune",
        messageOpticien: "Étape de secours si la recherche simple ne trouve rien. Montrez cette étape uniquement lorsque vous en avez besoin.",
      };
    }

    return {
      index, numero: index + 1, texte: etape.texte, attention: etape.attention,
      type, statut: "a_montrer", libelleStatut: LIBELLE_STATUT_ETAPE.a_montrer,
      source: "aucune",
      messageOpticien: "Action pas encore montrée à Miya. Elle vous passera la main à cette étape.",
    };
  });
}

/**
 * Fusionne une correction ciblée sur une étape précise tout en conservant intactes toutes les étapes déjà validées.
 */
export function fusionnerCorrectionEtape(
  etatPrecedent: EtatApprentissageCumulatif | null | undefined,
  correction: CorrectionEtape,
  session?: SessionEntrainement | null,
): EtatApprentissageCumulatif {
  const base: EtatApprentissageCumulatif = etatPrecedent ?? {
    version: 1,
    planPublie: null,
    session: null,
    testReussiSansIA: false,
    corrections: {},
    historique: [],
  };
  const corrections = { ...base.corrections, [correction.etapeIndex]: correction };
  const resume = correction.action.type === "cliquer"
    ? `Étape ${correction.etapeIndex + 1} apprise : cliquer sur « ${correction.action.cible.nom} »`
    : correction.action.type === "saisir"
      ? `Étape ${correction.etapeIndex + 1} apprise : saisir la référence dans « ${correction.action.cible.nom} »`
      : correction.action.type === "rechercher"
        ? `Étape ${correction.etapeIndex + 1} apprise : lancer la recherche avec « ${correction.action.cible.nom} »`
        : `Étape ${correction.etapeIndex + 1} apprise : vérifier « ${correction.action.cible.nom} »`;
  return {
    version: 1,
    planPublie: base.planPublie,
    session: session ?? base.session,
    testReussiSansIA: false, // Toute nouvelle correction doit être re-testée avant d’être déclarée maîtrisée
    corrections,
    historique: [...base.historique.slice(-19), { horodatage: correction.horodatage, etapeIndex: correction.etapeIndex, resume }],
  };
}

export function resumerEtatApprentissage(analyse: readonly EtapeAnalysee[]) {
  const comptes = {
    total: analyse.length,
    maitrisees: analyse.filter((e) => e.statut === "maitrisee").length,
    aTester: analyse.filter((e) => e.statut === "validee_non_testee").length,
    deduitesNonTestees: analyse.filter((e) => e.statut === "deduite_non_testee").length,
    aMontrer: analyse.filter((e) => e.statut === "a_montrer").length,
    interventionsHumaines: analyse.filter((e) => e.statut === "intervention_humaine" || e.statut === "mini_tache_protegee").length,
  };
  const prochaineAMontrer = analyse.find((e) => e.statut === "a_montrer" || e.statut === "deduite_non_testee") ?? null;
  return { ...comptes, prochaineAMontrer };
}

/** Traduit tout blocage technique en explication compréhensible par un opticien, sans jargon informatique. */
export function messageBlocageOpticien(
  code: IssueProcedure | "non_maitrisee" | "robot_obsolete" | "demonstration_incomplete",
  detail?: string,
): string {
  switch (code) {
    case "page_blanche":
      return "La page du logiciel est restée blanche dans Miya Live. Vérifiez votre connexion sur le navigateur du magasin et la mise à jour du robot avant de reprendre.";
    case "session_invalide":
      return "Le logiciel n’est pas connecté sur le bon compte magasin ou la page a changé. Connectez-vous puis rendez la main à Miya.";
    case "resultat_ambigu":
      return "Plusieurs clients correspondent à cette recherche. Par sécurité (pas de choix au hasard ni de doublon), Miya vous passe la main pour choisir la bonne fiche.";
    case "information_manquante":
      return "Il manque le nom ou la référence fictive à rechercher. Renseignez ce champ puis relancez le test.";
    case "interface_modifiee":
      return detail
        ? `Miya n’a pas reconnu l’écran attendu (${detail}). Prenez la main pour lui montrer uniquement cette étape ; vos étapes précédentes seront conservées.`
        : "Miya n’a pas retrouvé le bouton ou le champ attendu sur cette page. Prenez la main pour lui montrer uniquement cette étape.";
    case "non_maitrisee":
      return detail
        ? `Étape pas encore maîtrisée : ${detail}. Prenez la main pour montrer uniquement cette action à Miya (aucun crédit IA utilisé).`
        : "Cette étape n’est pas encore maîtrisée. Montrez uniquement l’action manquante à Miya (sans IA payante) ou demandez une assistance IA explicitement.";
    case "interrompue":
      return "Test arrêté à votre demande. Aucune action supplémentaire n’a été exécutée.";
    case "robot_obsolete":
      return "Le robot en ligne utilise une ancienne version. Mettez à jour le robot pour profiter du nouvel apprentissage progressif.";
    case "demonstration_incomplete":
      return "Miya n’a pas encore repéré le champ de recherche, le bouton et la liste de résultats. Saisissez une référence fictive, lancez la recherche puis cliquez sur « Rendre la main ».";
    default:
      return "Miya s’est arrêtée par précaution et attend votre guidage.";
  }
}

export function decrireZoneResultats(resultat: string, role?: "region" | "table"): string {
  if (resultat === CIBLE_UNIQUE) return role === "table" ? "tableau des résultats (détecté automatiquement)" : "zone de résultats (détectée automatiquement)";
  return resultat;
}
