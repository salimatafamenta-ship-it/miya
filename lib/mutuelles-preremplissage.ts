/**
 * Préremplissage du catalogue commun à partir des sites enregistrés chez Look Optique (adresses publiques uniquement,
 * aucun identifiant ni mot de passe). Tout est inséré en BROUILLON et « à vérifier » : le créateur valide et publie.
 * Les liens mutuelle → plateforme sont laissés à compléter, sauf quand l'adresse les rend évidents.
 */
export type Entree = { nom: string; url: string; domaines: string[]; note?: string };

export const PLATEFORMES_PREREMPLIES: Entree[] = [
  { nom: "Almerys", url: "https://www.almerys.com/site/Login.do", domaines: ["almerys.com", "be-ys.com"] },
  { nom: "Viamedis", url: "https://www.viamedis.net/ViamedisNet/page/accueil/index", domaines: ["viamedis.net", "viamedispro.com", "viamedisb2c.b2clogin.com"] },
  { nom: "SP Santé", url: "https://www.spsante.fr/login", domaines: ["spsante.fr"] },
  { nom: "iSanté", url: "https://www.tp-isante.fr/login", domaines: ["tp-isante.fr"] },
  { nom: "Actil", url: "", domaines: [], note: "Déclarée dans les paramètres du magasin, aucun accès enregistré : adresse à compléter." },
  { nom: "Santéclair", url: "https://services.santeclair.fr/professionnel-sante/connexion", domaines: ["santeclair.fr"] },
  { nom: "TP+", url: "https://www.tpplus.fr/web/", domaines: ["tpplus.fr"] },
  { nom: "Oxantis", url: "https://www.oxantis.net/HmNet/page/accueil/index", domaines: ["oxantis.net", "oxantisb2c.b2clogin.com"] },
  { nom: "Korelio", url: "https://www.korelio.com/koreliopri/tieAccueil.do", domaines: ["korelio.com"] },
  { nom: "Hélium (Gestion Santé)", url: "https://helium.gestion-sante.com/pro/", domaines: ["helium.gestion-sante.com"] },
  { nom: "CGRM", url: "https://monespace.cgrm.fr/professionnels-de-sante", domaines: ["cgrm.fr", "cgrm.com"] },
  { nom: "Le Libre Choix (Evolan)", url: "https://evolan.lelibrechoix.fr/EVS/EVS.do", domaines: ["lelibrechoix.fr"] },
  { nom: "Mercer Pro Santé", url: "https://prosante.mercernet.fr/login", domaines: ["mercernet.fr"] },
  { nom: "Plansanté", url: "https://ps.plansante.com/auth", domaines: ["plansante.com"] },
  { nom: "Partner Area", url: "https://auth.partnerarea.fr/fr_FR/sso/login", domaines: ["partnerarea.fr"], note: "Classement à confirmer (plateforme ou mutuelle)." },
  { nom: "MC602", url: "https://mcvpap.mc602.fr/espacetiers/login-espace_new.php", domaines: ["mc602.fr"], note: "Classement à confirmer (plateforme ou mutuelle)." },
];

export const MUTUELLES_PREREMPLIES: (Entree & { plateformes?: string[] })[] = [
  { nom: "Assurance maladie", url: "https://espacepro.ameli.fr/", domaines: ["ameli.fr", "cramif.fr"], note: "Régime obligatoire (AmeliPro, CRAMIF)." },
  { nom: "APGIS", url: "https://espaceprofessionnel.apgis.com/", domaines: ["apgis.com"] },
  { nom: "AXA", url: "https://connect.axa.fr/", domaines: ["axa.fr"] },
  { nom: "Macif", url: "https://connect.macif.fr/", domaines: ["macif.fr"] },
  { nom: "CCMO", url: "https://espace-ps.ccmo.fr/login", domaines: ["ccmo.fr"] },
  { nom: "Ociane Matmut", url: "https://espace-professionnels-sante.ociane.matmut.fr/accueil", domaines: ["ociane.matmut.fr"] },
  { nom: "Solimut", url: "https://espaceprofessionneldesante.solimut.fr/extranetps/PEC", domaines: ["solimut.fr", "tp-solimut.net", "solimut-mutuelle.fr"] },
  { nom: "Mutuelle Complémentaire d'Alsace (MCA)", url: "https://extranet.mc-alsace.fr/connexion", domaines: ["mc-alsace.fr"] },
  { nom: "Génération", url: "https://professionnel.generation.fr/View/Login.aspx", domaines: ["generation.fr"] },
  { nom: "Groupama", url: "https://www.tpg.groupama.com/tpg/public/login", domaines: ["groupama.com"] },
  { nom: "Mutuelle RATP", url: "https://mutuelleratp.fr/espace-professionnel/connexion/", domaines: ["mutuelleratp.fr"] },
  { nom: "Choralis", url: "", domaines: [], plateformes: ["Le Libre Choix (Evolan)"], note: "Accès via Le Libre Choix (Evolan)." },
];

/** Sites de Look Optique volontairement écartés (ni mutuelle ni plateforme de tiers payant). */
export const EXCLUS_PREREMPLISSAGE = [
  "Adobe Acrobat", "iLovePDF", "vosfactures.fr", "Rhein Vision", "Thelios", "MyEssilorLuxottica", "CDO",
  "esante.gouv.fr (carte e-CPS)", "TecAlliance",
];
