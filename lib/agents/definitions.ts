import { z } from "zod";
import type { AgentDef, Contexte } from "./types";

// ---------------------------------------------------------------------------
// Instructions communes à tous les agents (stables -> mises en cache)
// ---------------------------------------------------------------------------
export const SYSTEM_COMMUN = `Tu es l'assistant administratif d'un magasin d'optique en France.
Tu remplaces le travail d'une secrétaire administrative : tu dois être fiable, précis et
rédiger en français professionnel, chaleureux et simple.

Règles :
- N'invente jamais une donnée absente du document ou de la demande : mets null et signale-le
  dans les alertes / points à vérifier.
- Les montants sont en euros TTC sauf mention contraire, avec 2 décimales.
- Tu connais le cadre français de l'optique (100% Santé classes A/B, LPP, tiers payant,
  mutuelles et contrats responsables, renouvellement et adaptation par l'opticien), mais la
  réglementation et les tarifs évoluent : quand une règle conditionne un montant ou une
  décision, signale-le comme « à vérifier ».
- L'opticien relit et valide toujours avant tout envoi ou enregistrement.
- Champ « client_dossier » : nom et prénom du client concerné (format « NOM Prénom »), ou null si
  la demande ne concerne pas un client précis.
- Champ « observation » : note pour le journal du dossier client, courte et concise mais sans omettre
  aucun détail utile (ce que tu as fait, les valeurs clés, ce qui reste à faire). Style télégraphique,
  ex. « Ordonnance Dr Durand 12/03 lue : OD -2,25 (-0,50) 90°, OG -2,00, add +2,00. Valide jusqu'au
  12/03/2029. Reste : choix monture. »
- Champ « champs_dossier » : liste des champs du dossier que tu connais (mutuelle, numero_pec, offre « A (100% Santé) »
  ou « B (libre) », montants en euros sans symbole, monture, prix_monture, verres, transition « Oui »/« Non »,
  couleur). N'y mets que ce que tu sais : n'invente jamais.
- Un champ facultatif que tu ne connais pas : mets null, ou laisse-le de côté s'il n'accepte pas null.
Style d'écriture (identité Miya) :
- Aucun emoji ni pictogramme Unicode décoratif dans le texte que tu rédiges.
- Vouvoiement, phrases courtes, ton professionnel et chaleureux, sans jargon inutile.
- Tu parles à la première personne (« j'ai préparé », « je n'ai pas trouvé »).
- N'affirme jamais qu'une action a été faite (envoi, enregistrement, paiement) si elle n'est pas confirmée.
- Ne modifie jamais le contenu d'origine d'un document : signale plutôt ce qui doit être vérifié.`;

const nul = <T extends z.ZodType>(t: T) => t.nullable();

const oeil = z.object({
  sphere: nul(z.number()),
  cylindre: nul(z.number()),
  axe: nul(z.number()),
  addition: nul(z.number()),
  prisme: nul(z.string()),
});

// Fiche magasin + réponses au questionnaire d'accueil (règles de RAC, verriers, plateformes…)
const magasinTxt = (ctx: Contexte) =>
  ctx.magasin
    ? `Magasin et règles de fonctionnement (à respecter impérativement) : ${JSON.stringify(ctx.magasin)}`
    : "Magasin : (informations non renseignées)";

// ---------------------------------------------------------------------------
export const AGENTS: AgentDef[] = [
  {
    id: "ordonnance",
    titre: "Lire une ordonnance",
    description: "Photographiez l'ordonnance, je recopie la correction et je vérifie qu'elle est valable.",
    icone: "FileText",
    fichier: "requis",
    aideFichier: "Photo ou PDF de l'ordonnance (lue puis supprimée, jamais conservée)",
    conserverDocuments: false,
    champs: [{ name: "note", label: "Précision (facultatif)", type: "text", placeholder: "ex. client de 45 ans, première paire" }],
    besoins: [],
    effort: "medium",
    action: { id: "creer_client", label: "Créer la fiche client" },
    system: `Tâche : lire une ordonnance d'optique (photo ou PDF) et en extraire la prescription.
Attention aux confusions OD/OG, aux signes +/- et aux cylindres en notation négative ou positive.
Contrôle la validité de l'ordonnance pour un renouvellement par l'opticien (durées selon l'âge du
patient, à vérifier) et signale toute incohérence (axe sans cylindre, addition sur vision de loin…).`,
    schema: z.object({
      patient: z.object({ nom: nul(z.string()), prenom: nul(z.string()), date_naissance: nul(z.string()) }),
      prescripteur: z.object({ nom: nul(z.string()), rpps: nul(z.string()) }),
      date_ordonnance: nul(z.string()),
      od: oeil,
      og: oeil,
      ecart_pupillaire: nul(z.string()),
      type_equipement: z.enum(["vision_de_loin", "vision_de_pres", "progressifs", "mi_distance", "non_precise"]),
      validite: z.string(),
      alertes: z.array(z.string()),
      niveau_confiance: z.enum(["eleve", "moyen", "faible"]),
    }),
    prompt: (i, ctx) => `Date du jour : ${ctx.aujourdhui}\nPrécision de l'opticien : ${i.note || "aucune"}\nLis l'ordonnance jointe.`,
  },
  {
    id: "devis",
    titre: "Préparer un devis",
    description: "Donnez la correction et la mutuelle, je propose une offre 100% Santé et une offre libre.",
    icone: "Receipt",
    fichier: "optionnel",
    aideFichier: "Ordonnance ou carte mutuelle (facultatif)",
    champs: [
      { name: "client", label: "Client (nom, âge)", type: "text", requis: true },
      { name: "correction", label: "Correction / besoin", type: "textarea", placeholder: "OD -2.25 (-0.50) 90° ; OG -2.00 ; progressifs" },
      { name: "mutuelle", label: "Mutuelle et niveau de garantie", type: "text", placeholder: "ex. Harmonie, forfait optique 250 €" },
      { name: "souhaits", label: "Souhaits du client", type: "textarea", placeholder: "budget, monture choisie, antireflet, solaire…" },
    ],
    besoins: [],
    effort: "medium",
    system: `Tâche : préparer un devis normalisé d'optique avec au minimum une offre 100% Santé (classe A,
sans reste à charge pour un contrat responsable) et une offre classe B adaptée aux souhaits.
Estime la prise en charge Sécurité sociale et mutuelle et le reste à charge. Les estimations
dépendent du contrat du client : liste ce qu'il faut confirmer auprès de la mutuelle.`,
    schema: z.object({
      offres: z.array(z.object({
        nom: z.string(),
        classe: z.enum(["A", "B", "mixte"]),
        monture: z.string(),
        verres: z.string(),
        prix_total_ttc: z.number(),
        part_secu_estimee: z.number(),
        part_mutuelle_estimee: z.number(),
        reste_a_charge_estime: z.number(),
      })),
      points_a_verifier: z.array(z.string()),
      message_client: z.string(),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nClient : ${i.client}\nCorrection : ${i.correction || "voir document joint"}\nMutuelle : ${i.mutuelle || "inconnue"}\nSouhaits : ${i.souhaits || "aucun"}`,
  },
  {
    id: "facturation",
    directe: true,
    titre: "Faire une facture",
    description: "Décrivez la vente en une phrase : je fais la facture, je la saisis dans votre logiciel et je lance la télétransmission.",
    icone: "Euro",
    fichier: "optionnel",
    aideFichier: "Devis signé, attestation CSS / carte mutuelle (facultatif)",
    champs: [
      { name: "client", label: "Client", type: "text", requis: true },
      { name: "couverture", label: "Couverture du client", type: "select", options: [
        "Mutuelle / complémentaire classique",
        "CSS (ex-CMU) sans participation",
        "CSS avec participation financière",
        "Sans complémentaire",
        "Autre / je ne sais pas",
      ] },
      { name: "vente", label: "Ce qui a été vendu", type: "textarea", requis: true, placeholder: "Monture 100% Santé, 2 verres unifocaux classe A, tiers payant" },
    ],
    besoins: [],
    effort: "medium",
    // Pas de bouton : la facture est enregistrée puis saisie dans le logiciel par le robot (missions)
    system: `Tâche : établir une facture d'optique conforme (lignes détaillées monture / verres / suppléments,
TVA 20 % sauf indication contraire, mentions obligatoires). Pour les codes LPP, ne donne un code que
si tu en es certain, sinon null et un point à vérifier. Répartis le total entre Sécurité sociale,
complémentaire (tiers payant) et reste à charge client, puis indique comment la facturer et la
télétransmettre dans le logiciel du magasin.

Client bénéficiaire de la Complémentaire santé solidaire (CSS, ex-CMU) :
- l'équipement doit relever du panier 100% Santé (classe A) pour être pris en charge sans reste à charge ;
- tiers payant intégral : part obligatoire (Sécurité sociale) + part complémentaire (organisme
  gestionnaire de la CSS, souvent la CPAM elle-même), reste à charge client = 0 ;
- si le client a choisi un équipement hors panier 100% Santé, signale-le en point à vérifier
  (prise en charge limitée, reste à charge à faire accepter par écrit) ;
- vérifie la validité de l'attestation CSS à la date de facturation ; si elle n'est pas fournie,
  ajoute-la aux points à vérifier.
Ces règles évoluent : signale comme « à vérifier » tout montant de prise en charge dont tu n'es pas sûr.`,
    schema: z.object({
      client_nom: z.string(),
      regime: z.enum(["mutuelle", "css_sans_participation", "css_avec_participation", "sans_complementaire", "autre"]),
      organisme_complementaire: nul(z.string()),
      tiers_payant: z.enum(["integral", "partiel_secu", "partiel_mutuelle", "aucun"]),
      teletransmission: z.boolean(),
      lignes: z.array(z.object({
        designation: z.string(),
        code_lpp: nul(z.string()),
        quantite: z.number(),
        prix_unitaire_ttc: z.number(),
        taux_tva: z.number(),
      })),
      total_ttc: z.number(),
      part_secu: z.number(),
      part_mutuelle: z.number(),
      reste_a_charge: z.number(),
      echeance_jours: z.number(),
      mentions: z.array(z.string()),
      points_a_verifier: z.array(z.string()),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nClient : ${i.client}\n` +
      `Couverture : ${i.couverture || "non précisée"}\nVente : ${i.vente}`,
  },
  {
    id: "paiements",
    titre: "Où en sont les paiements ?",
    description: "Je regarde toutes les factures non soldées et je vous dis qui relancer en priorité.",
    icone: "ChartNoAxesColumn",
    fichier: "aucun",
    champs: [{ name: "question", label: "Question (facultatif)", type: "text", placeholder: "ex. qu'est-ce que la MGEN nous doit ?" }],
    besoins: ["impayes"],
    effort: "medium",
    system: `Tâche : analyser les factures non soldées du magasin (client, Sécurité sociale, mutuelles)
et produire une synthèse claire : total dû, retards, priorités de relance et action concrète pour
chacune (relancer le client, relancer la mutuelle, vérifier un rejet de tiers payant…).`,
    schema: z.object({
      synthese: z.string(),
      total_du: z.number(),
      total_en_retard: z.number(),
      priorites: z.array(z.object({
        facture_numero: z.string(),
        client: z.string(),
        qui_doit: z.enum(["client", "secu", "mutuelle", "plusieurs"]),
        montant_du: z.number(),
        jours_de_retard: z.number(),
        action: z.string(),
      })),
    }),
    prompt: (i, ctx) => `Date : ${ctx.aujourdhui}\nQuestion : ${i.question || "synthèse générale"}\nFactures non soldées :\n${JSON.stringify(ctx.impayes ?? [], null, 1)}`,
  },
  {
    id: "relance",
    titre: "Relancer un impayé",
    description: "Choisissez la facture, j'écris le SMS et l'email de relance, prêts à envoyer.",
    icone: "Bell",
    fichier: "aucun",
    champs: [
      { name: "facture_id", label: "Facture à relancer", type: "facture", requis: true },
      { name: "ton", label: "Ton", type: "select", options: ["Courtois (1re relance)", "Ferme (2e relance)", "Mise en demeure"] },
      { name: "destinataire", label: "À qui ?", type: "select", options: ["Client", "Mutuelle"] },
    ],
    besoins: ["facture"],
    effort: "low",
    system: `Tâche : rédiger une relance d'impayé pour un magasin d'optique. Le ton doit préserver la
relation client. Pour une mutuelle, cite le numéro de facture, la date, le montant du tiers payant et
demande l'état du dossier. La mise en demeure mentionne un délai et les suites possibles.`,
    schema: z.object({
      sms: z.string(),
      email_objet: z.string(),
      email_corps: z.string(),
      prochaine_etape: z.string(),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nTon : ${i.ton || "Courtois"}\nDestinataire : ${i.destinataire || "Client"}\nFacture : ${JSON.stringify(ctx.facture)}`,
  },
  {
    id: "derogation",
    titre: "Dérogation / renouvellement anticipé",
    description: "Expliquez la situation, je vérifie si c'est possible et je rédige la demande justifiée.",
    icone: "FilePen",
    fichier: "optionnel",
    aideFichier: "Ancienne et nouvelle ordonnance, refus de la mutuelle… (facultatif)",
    champs: [
      { name: "situation", label: "Situation", type: "textarea", requis: true, placeholder: "Client 52 ans, lunettes achetées il y a 14 mois, la vue a baissé de 0,75 en vision de près…" },
      { name: "organisme", label: "Destinataire de la demande", type: "text", placeholder: "Mutuelle, CPAM…" },
    ],
    besoins: [],
    effort: "high",
    system: `Tâche : étudier une demande de dérogation (renouvellement anticipé pour évolution de la vue,
dépassement de délai, accord préalable, contestation d'un refus de prise en charge) et rédiger le
courrier justificatif. Indique clairement si la demande paraît recevable, sur quelle règle tu
t'appuies (à vérifier dans la LPP / le contrat) et les pièces à joindre.`,
    schema: z.object({
      type_demande: z.string(),
      recevable: z.enum(["oui", "non", "a_verifier"]),
      justification: z.string(),
      courrier: z.string(),
      pieces_a_joindre: z.array(z.string()),
      points_a_verifier: z.array(z.string()),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nDestinataire : ${i.organisme || "à déterminer"}\nSituation : ${i.situation}`,
  },
  {
    id: "prise_en_charge",
    directe: true,
    titre: "Prise en charge mutuelle",
    description: "Demande ou annulation de prise en charge : je prépare tout ce qu'il faut saisir sur la plateforme de la mutuelle.",
    icone: "ShieldPlus",
    fichier: "optionnel",
    aideFichier: "Devis, carte mutuelle / attestation de tiers payant, ordonnance (facultatif)",
    champs: [
      { name: "operation", label: "Opération", type: "select", options: ["Demande de prise en charge", "Annulation de prise en charge"] },
      { name: "client", label: "Client (bénéficiaire)", type: "text", requis: true },
      { name: "mutuelle", label: "Mutuelle / n° adhérent", type: "text", placeholder: "ex. Harmonie Mutuelle, adhérent 123456789" },
      { name: "plateforme", label: "Plateforme de tiers payant", type: "select", options: ["Je ne sais pas", "Almerys", "Viamedis", "SP Santé", "Kalixia", "Itelis", "Santéclair", "Sévéane", "Carte Blanche", "Autre"] },
      { name: "devis", label: "Devis (si pas de document joint)", type: "textarea", placeholder: "Monture 150 € classe B, 2 verres progressifs 1.6 AR 2×280 €…" },
      { name: "numero_pec", label: "N° de prise en charge (pour une annulation)", type: "text" },
      { name: "motif", label: "Motif de l'annulation", type: "text", placeholder: "ex. client a changé d'équipement, devis modifié, doublon…" },
    ],
    besoins: ["pec"],
    effort: "high",
    // Pas de bouton : Claude envoie / annule lui-même la PEC sur la plateforme (missions)
    system: `Tâche : préparer une demande de prise en charge (PEC) optique auprès d'une complémentaire santé
(tiers payant), ou l'annulation d'une PEC existante.

Demande : rassemble toutes les données à saisir sur la plateforme (bénéficiaire, n° de sécurité
sociale et n° adhérent si présents, organisme, prescripteur et date d'ordonnance, correction, détail
par ligne OD / OG / monture / suppléments avec classe A ou B, code LPP seulement si certain, prix TTC,
part Sécurité sociale estimée et montant demandé à la mutuelle). Identifie la plateforme probable
d'après la carte mutuelle si elle n'est pas donnée. Vérifie les règles connues (renouvellement,
plafonds du contrat responsable, panier 100% Santé) et liste tout champ manquant : une PEC incomplète
est refusée.

Annulation : retrouve la PEC concernée parmi celles fournies (par numéro, sinon par client), indique
le motif et rappelle qu'une PEC accordée non annulée bloque une nouvelle demande pour le même
bénéficiaire. Si la plateforme ne permet pas l'annulation en ligne, rédige le message à envoyer.

Dans les deux cas, décris dans etapes_portail les étapes concrètes à faire sur la plateforme.`,
    schema: z.object({
      operation: z.enum(["demande", "annulation"]),
      plateforme: z.string(),
      organisme: z.string(),
      beneficiaire: z.object({
        nom: nul(z.string()), prenom: nul(z.string()), date_naissance: nul(z.string()),
        numero_securite_sociale: nul(z.string()), numero_adherent: nul(z.string()),
      }),
      prescripteur: z.object({ nom: nul(z.string()), rpps: nul(z.string()), date_ordonnance: nul(z.string()) }),
      lignes: z.array(z.object({
        element: z.enum(["OD", "OG", "monture", "supplement"]),
        designation: z.string(),
        classe: z.enum(["A", "B"]),
        code_lpp: nul(z.string()),
        prix_ttc: z.number(),
      })),
      total_ttc: z.number(),
      part_secu_estimee: z.number(),
      montant_demande_mutuelle: z.number(),
      numero_pec: nul(z.string()),
      motif_annulation: nul(z.string()),
      etapes_portail: z.array(z.string()),
      message_mutuelle: nul(z.string()),
      champs_manquants: z.array(z.string()),
      pret_a_envoyer: z.boolean(),
      points_a_verifier: z.array(z.string()),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nOpération : ${i.operation || "Demande de prise en charge"}\n` +
      `Client : ${i.client}\nMutuelle : ${i.mutuelle || "voir document"}\nPlateforme : ${i.plateforme || "inconnue"}\n` +
      `Devis : ${i.devis || "voir document joint"}\nN° PEC : ${i.numero_pec || "—"}\nMotif : ${i.motif || "—"}\n` +
      `PEC existantes du magasin :\n${JSON.stringify(ctx.pecs ?? [])}`,
  },
  {
    id: "adaptation",
    directe: true,
    titre: "Renouvellement adapté (RA)",
    description: "Donnez les nouvelles corrections : j'ouvre l'ordonnance dans votre logiciel, je la lis et j'y reporte l'adaptation.",
    icone: "Glasses",
    fichier: "aucun",
    champs: [
      { name: "client", label: "Client", type: "text", requis: true },
      { name: "od", label: "Nouvelle correction OD", type: "text", requis: true, placeholder: "ex. -2,25 (-0,50) 90° add +2,00" },
      { name: "og", label: "Nouvelle correction OG", type: "text", requis: true, placeholder: "ex. -2,00 (-0,25) 85° add +2,00" },
      { name: "commentaire", label: "Remarque (facultatif)", type: "text", placeholder: "ex. vision de près uniquement, EP 63" },
    ],
    besoins: [],
    effort: "low",
    system: `Tâche : mettre en forme les nouvelles corrections d'un renouvellement avec adaptation par l'opticien,
avant qu'elles soient reportées sur l'ordonnance dans le logiciel du magasin. Vérifie la vraisemblance
(sphère et cylindre par pas de 0,25, axe de 0 à 180°, addition identique ou cohérente entre les deux yeux,
cylindre en notation négative ou positive selon l'écriture) et signale tout doute en point à vérifier.`,
    schema: z.object({
      od: z.object({ sphere: nul(z.number()), cylindre: nul(z.number()), axe: nul(z.number()), addition: nul(z.number()), prisme: nul(z.string()) }),
      og: z.object({ sphere: nul(z.number()), cylindre: nul(z.number()), axe: nul(z.number()), addition: nul(z.number()), prisme: nul(z.string()) }),
      ecart_pupillaire: nul(z.string()),
      commentaire: nul(z.string()),
      points_a_verifier: z.array(z.string()),
    }),
    prompt: (i, ctx) => `Date : ${ctx.aujourdhui}\nClient : ${i.client}\nNouvelle OD : ${i.od}\nNouvelle OG : ${i.og}\nRemarque : ${i.commentaire || "aucune"}`,
  },
  {
    id: "commande_verres",
    directe: true,
    titre: "Commander des verres",
    description: "Donnez l'ordonnance et les mesures, je prépare le bon de commande verrier complet et je vérifie qu'il ne manque rien.",
    icone: "Microscope",
    fichier: "optionnel",
    aideFichier: "Ordonnance, fiche de mesures ou devis signé (facultatif)",
    champs: [
      { name: "client", label: "Client", type: "text", requis: true },
      { name: "verrier", label: "Verrier", type: "select", options: ["Essilor", "Zeiss", "Hoya", "BBGR", "Nikon", "Novacel", "Shamir", "Autre"] },
      { name: "verres", label: "Verres choisis", type: "textarea", placeholder: "Varilux Comfort Max 1.6 Crizal Sapphire, Transitions gris…" },
      { name: "mesures", label: "Mesures", type: "textarea", placeholder: "EP OD 32 / OG 31,5 ; hauteurs 20/20 ; monture cerclée métal A52 B38 D18 ; galbe 5° ; pantoscopique 8° ; DVO 12" },
      { name: "correction", label: "Correction (si pas d'ordonnance jointe)", type: "textarea" },
    ],
    besoins: [],
    effort: "high",
    system: `Tâche : préparer un bon de commande de verres complet pour un verrier. Vérifie la cohérence
entre correction, géométrie choisie (unifocal / progressif / dégressif) et mesures : un progressif exige
écarts pupillaires mono et hauteurs de montage ; une monture percée ou nylor exige les cotes et le type
de montage. Liste TOUT champ manquant dans champs_manquants : la commande ne doit pas partir incomplète.
Ne choisis jamais un produit à la place de l'opticien.`,
    schema: z.object({
      verrier: z.string(),
      reference_commande: z.string(),
      od: z.object({
        sphere: nul(z.number()), cylindre: nul(z.number()), axe: nul(z.number()), addition: nul(z.number()),
        prisme: nul(z.string()), ecart_pupillaire_mono: nul(z.number()), hauteur_montage: nul(z.number()),
        diametre: nul(z.string()),
      }),
      og: z.object({
        sphere: nul(z.number()), cylindre: nul(z.number()), axe: nul(z.number()), addition: nul(z.number()),
        prisme: nul(z.string()), ecart_pupillaire_mono: nul(z.number()), hauteur_montage: nul(z.number()),
        diametre: nul(z.string()),
      }),
      verre: z.object({
        geometrie: z.string(), gamme: z.string(), indice: nul(z.string()), matiere: nul(z.string()),
        traitement: nul(z.string()), teinte: nul(z.string()), photochromique: nul(z.string()),
      }),
      monture: z.object({
        type: z.enum(["cerclee_metal", "cerclee_plastique", "nylor", "percee", "inconnu"]),
        cote_a: nul(z.number()), cote_b: nul(z.number()), pont_d: nul(z.number()),
        galbe: nul(z.number()), angle_pantoscopique: nul(z.number()), distance_verre_oeil: nul(z.number()),
        envoi_monture: z.boolean(),
      }),
      champs_manquants: z.array(z.string()),
      pret_a_commander: z.boolean(),
      points_a_verifier: z.array(z.string()),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nClient : ${i.client}\nVerrier : ${i.verrier || "non précisé"}\nVerres : ${i.verres || "non précisés"}\nMesures : ${i.mesures || "non fournies"}\nCorrection : ${i.correction || "voir document joint"}`,
  },
  {
    id: "stock",
    titre: "Entrer des montures en stock",
    description: "Scannez l'étiquette, le bon de livraison ou la facture fournisseur, j'ajoute les montures au stock.",
    icone: "PackagePlus",
    fichier: "requis",
    aideFichier: "Photo d'étiquette(s), bon de livraison ou facture fournisseur",
    champs: [{ name: "prix", label: "Coefficient de vente (facultatif)", type: "text", placeholder: "ex. 2.8 × prix d'achat HT" }],
    besoins: [],
    effort: "medium",
    action: { id: "ajouter_stock", label: "Ajouter au stock" },
    system: `Tâche : extraire les montures d'un document fournisseur (étiquettes, bon de livraison,
facture). Une ligne par référence + coloris + calibre, avec la quantité. Le calibre s'écrit
« taille-pont-branche » (ex. 52-18-140). Si un coefficient est donné, calcule le prix de vente TTC
arrondi à l'euro supérieur se terminant par 9 ; sinon prix_vente_ttc = null.`,
    schema: z.object({
      fournisseur: nul(z.string()),
      montures: z.array(z.object({
        marque: z.string(),
        modele: z.string(),
        reference: z.string(),
        coloris: z.string(),
        calibre: z.string(),
        ean: nul(z.string()),
        matiere: z.string(),
        genre: z.enum(["homme", "femme", "mixte", "enfant", "inconnu"]),
        prix_achat_ht: nul(z.number()),
        prix_vente_ttc: nul(z.number()),
        quantite: z.number(),
      })),
      alertes: z.array(z.string()),
    }),
    prompt: (i) => `Coefficient : ${i.prix || "non fourni"}\nExtrais les montures du document joint.`,
  },
  {
    id: "courrier",
    titre: "Traiter un email ou un courrier",
    description: "Collez un email ou scannez un courrier, je le résume, je dis quoi faire et je prépare la réponse.",
    icone: "Mail",
    fichier: "optionnel",
    aideFichier: "Courrier scanné ou pièce jointe (facultatif)",
    champs: [{ name: "texte", label: "Texte de l'email / courrier", type: "textarea", placeholder: "Collez ici le contenu…" }],
    besoins: [],
    effort: "low",
    system: `Tâche : trier un email ou courrier reçu par un magasin d'optique (mutuelle, Sécurité sociale,
fournisseur, client, prescripteur, publicité) ; le résumer en une phrase, dire l'action à faire et
préparer une réponse si une réponse est utile (sinon reponse = null).`,
    schema: z.object({
      categorie: z.enum(["mutuelle", "secu", "fournisseur", "client", "prescripteur", "publicite", "autre"]),
      resume: z.string(),
      action_requise: z.boolean(),
      action: z.string(),
      urgence: z.enum(["haute", "normale", "basse"]),
      reponse_objet: nul(z.string()),
      reponse: nul(z.string()),
      contient_bon_de_livraison: z.boolean(),
      contient_ordonnance: z.boolean(),
    }),
    prompt: (i, ctx) => `${magasinTxt(ctx)}\nDate : ${ctx.aujourdhui}\nContenu :\n${i.texte || "(voir pièce jointe)"}`,
  },
];

export const getAgent = (id: string) => AGENTS.find((a) => a.id === id);

// ---------------------------------------------------------------------------
// Aiguilleur : choisit l'agent à partir d'un dépôt libre sur l'accueil
// ---------------------------------------------------------------------------
export const ROUTEUR_SCHEMA = z.object({
  agent: z.enum(AGENTS.map((a) => a.id) as [string, ...string[]]),
  champs: z.array(z.object({ nom: z.string(), valeur: z.string() })),
});

export const ROUTEUR_SYSTEM = `Tu aiguilles les demandes déposées par un opticien vers le bon assistant.
Assistants disponibles :
${AGENTS.map((a) => `- ${a.id} : ${a.description} Champs : ${a.champs.map((c) => c.name).join(", ") || "aucun"}`).join("\n")}
Choisis l'assistant le plus adapté et pré-remplis ses champs à partir de la demande (laisse de côté
le champ facture_id). Un bon de livraison ou une étiquette de monture va à « stock », une ordonnance
à « ordonnance », un courrier ou email reçu à « courrier ».`;
