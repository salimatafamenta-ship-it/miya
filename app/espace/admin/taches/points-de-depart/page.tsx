import Link from "next/link";
import { PointsDepart, type ChoixVue, type ParcoursDepart, type PointSaisi } from "./PointsDepart";
import { ActionsAFormer, PretParMagasin, VueOpticien, type LignePret, type ParcoursSuivi } from "./vues";
import { usagesDuPoint } from "./usages";
import "./points.css";
import { estReglesParcours } from "@/lib/parcours";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { conditionsManquantes, type Methode, type PointDepart } from "@/lib/points-depart";
import { formationTache, methodePourMagasin, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { etapesDe } from "@/lib/taches-miya";
import { BROUILLONS, CHOIX_DEPART, PARCOURS, choixDepart, consignesDuChoix, etapeDuChoix, type LigneBrouillon } from "@/lib/departs";
import { suiteDeVente } from "@/lib/vente";
import { ETAPE_LIBELLE } from "@/lib/dossiers";
import { actionsDepart, departDansParcours } from "@/lib/points-depart";
import { gardeMission, operationsDuSavoir } from "@/lib/garde-mission";
import { habitudesVente } from "@/lib/vente-habitudes";
import { lignesRegles, reponsesDesFiches } from "@/lib/versions-action";
import { avecReglagesDeBase, type Connaissances } from "@/lib/connaissances-serveur";
import { chargerDefautsPlateformes } from "@/lib/cartes-plateformes";
import {
  actionsAFormer, bilanParcours, consignesRobot, etapesRetenues, etatDepart, lectureTolerante, lireReglages, obstacleLancement, resoudreCible,
  resumeEtapes, texteRobot, variantesDuChoix, venteDeVariante, venteType, type ActionCatalogue, type ContexteMagasin, type LienVersion,
  type ParcoursRef, type PointRef,
} from "@/lib/departs-createur";

type Params = {
  q?: string; magasin?: string; site?: string; parcours?: string; debut?: string; action?: string;
  vue?: string; choix?: string; plateforme?: string; equipement?: string; type?: string; commande?: string;
};

export default async function PointsDepartPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const sp = await searchParams;
  const { q = "", magasin, site = "", parcours: parcoursVoulu, debut: debutVoulu, action: actionVoulue } = sp;
  const admin = createAdminClient();
  const [{ data: points, error }, { data: taches }, { data: magasins }, { data: liensBruts }] = await Promise.all([
    supabase.from("points_depart").select("*").eq("owner_id", user.id).order("position").order("nom"),
    supabase.from("savoir_faire").select("id, titre, description, declencheur, site, etapes, procedure, publie, updated_at, regles, commun_valide_le")
      .eq("owner_id", user.id).order("titre"),
    admin.from("magasins").select("owner_id, nom").order("nom"),
    supabase.from("methodes_competences").select("*"),
  ]);
  const tachesListe = taches ?? [];
  const minis = tachesListe.filter((t) => t.declencheur === "etape");
  const processus = tachesListe.filter((t) => t.declencheur !== "etape");
  const magasinActif = magasins?.find((m) => m.owner_id === magasin)?.owner_id ?? user.id;
  const nomMagasin = magasins?.find((m) => m.owner_id === magasinActif)?.nom ?? "votre magasin";
  // Les accès du magasin choisi, lus côté serveur et limités à ce magasin (ni identifiant ni mot de passe).
  // Ses réglages (réponses sur ses plateformes, logiciel, autorisations), lus pour ce seul magasin.
  const [accesMagasin, { data: essais }, { data: reglagesMagasin }, defautsPlateformes] = await Promise.all([
    accesDuMagasin(magasinActif),
    admin.from("missions").select("id, type, statut, donnees, resultat, created_at").in("owner_id", [...new Set([user.id, magasinActif])])
      .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
    admin.from("magasins").select("parametres, autonomie").eq("owner_id", magasinActif).maybeSingle(),
    chargerDefautsPlateformes(admin),
  ]);
  const parametresMagasin = (reglagesMagasin?.parametres as Record<string, unknown> | null) ?? null;
  const autonomieMagasin = (reglagesMagasin?.autonomie as string | null) ?? null;
  // Les mêmes réponses que celles que lit missionDepuisSavoir : celles du magasin, sinon le réglage de base de la carte.
  const reponsesMagasin = reponsesDesFiches(avecReglagesDeBase((parametresMagasin?.connaissances ?? {}) as Connaissances, defautsPlateformes));
  const logicielMagasin = typeof parametresMagasin?.logiciel === "string" ? parametresMagasin.logiciel : "";
  const plateformes = accesMagasin.map((a) => a.nom);
  const methodes = (liensBruts ?? []) as Methode[];
  const liens = (liensBruts ?? []) as LienVersion[];
  const formations = (essais ?? []) as EssaiCatalogue[];
  const titres = new Map(tachesListe.map((t) => [t.id as string, t.titre as string]));

  // ------------------------------------------------ Le catalogue, action par action (écrite, essayée)
  // Comme pour le robot (procedureComplete), seules les actions (« etape ») se déplient ; leurs règles validées suivent.
  const catalogue = new Map<string, ActionCatalogue>(minis.map((t) => {
    const statut = formationTache(t, formations).statut;
    return [t.id, { id: t.id, titre: t.titre, site: t.site ?? null, etapes: etapesDe(t), essayee: statut === "test_reussi" || statut === "maitrisee",
      regles: t.commun_valide_le ? lignesRegles(t.regles) : [] }];
  }));
  const parcoursRefs: ParcoursRef[] = processus.map((t) => ({
    id: t.id, titre: t.titre, publie: Boolean(t.publie), declencheur: t.declencheur ?? "manuel", updated_at: t.updated_at,
    nbActions: etapesDe(t).filter((e) => !estReglesParcours(e) && (e.texte.trim() || e.brique)).length,
  }));
  const lignesPoints = (points ?? []) as PointDepart[];
  const pointRefs: PointRef[] = lignesPoints.map((p) => ({ id: p.id, nom: p.nom, actif: p.actif, publie: p.publie, processus_id: p.processus_id }));

  // ------------------------------------------------ Les sept choix, tels que l'opticien les verra
  // Comme « Nouvelle vente » : un choix n'envoie jamais les anciens « points » personnalisés (parcours: false) ; un
  // brouillon relié lance une mission avec son parcours, ses garde-fous et l'action où Miya commence.
  const etapesParId = new Map(processus.map((t) => [t.id as string, etapesDe(t)]));
  const choix: ChoixVue[] = CHOIX_DEPART.map((c) => ({
    id: c.id, numero: c.numero, label: c.label, aide: c.aide, garde: c.garde, groupe: c.groupe, origine: Boolean(c.depart),
    variantes: variantesDuChoix(c).map((v) => {
      const r = resoudreCible(v.cible, parcoursRefs, pointRefs);
      const suite = suiteDeVente(venteDeVariante(v.cle), { lancer: true, parcours: false, echecsDocuments: 0 }).suite;
      const e = etatDepart(r, suite === "mission" ? "mission" : "preparation");
      const ligne = r.point ? lignesPoints.find((x) => x.id === r.point!.id) : undefined;
      const depart = ligne && r.parcours ? departDansParcours(etapesParId.get(r.parcours.id) ?? [], titres, ligne.deja_realise ?? "") : null;
      return {
        cle: v.cle, quand: v.quand, etat: e.etat, raison: e.raison,
        parcours: r.parcours && { id: r.parcours.id, titre: r.parcours.titre, publie: r.parcours.publie },
        avant: r.avant && { id: r.avant.id, titre: r.avant.titre },
        // Le brouillon relié par son identifiant ; « trouve » est faux s'il n'existe plus dans votre catalogue.
        brouillon: v.cible.point ? { id: v.cible.point, trouve: Boolean(r.point) } : null,
        etape: ETAPE_LIBELLE[etapeDuChoix(c.id, { commandePartie: v.commandePartie })] ?? "",
        commence: r.genre === "point" ? (depart?.debut ?? null) : undefined,
        consignes: consignesDuChoix(c.id, { commandePartie: v.commandePartie }),
      };
    }),
  }));
  const relies = new Map<string, string>(CHOIX_DEPART.flatMap((c) => (c.brouillons ?? []).map((b) => [BROUILLONS[b], `Choix ${c.numero} · ${c.label}`] as [string, string])));

  // ------------------------------------------------ Les départs de la créatrice, avec leurs réglages
  const supprimables = lignesPoints.filter((p) => !p.publie && !relies.has(p.id));
  const usages = new Map(await Promise.all(supprimables.map(async (p) => [p.id, await usagesDuPoint(p.id)] as const)));
  const saisis: PointSaisi[] = lignesPoints.map((p) => ({
    id: p.id, nom: p.nom, description: p.description ?? "", objectif: p.objectif ?? "", requis: p.requis ?? [], documents: p.documents ?? [], deja_realise: p.deja_realise ?? "",
    processus_id: p.processus_id, position: p.position ?? 0, contexte: p.contexte ?? "tous", actif: p.actif, publie: p.publie,
    magasins: p.magasins_ids?.length ? p.magasins_ids : p.magasin_id ? [p.magasin_id] : [],
    condition: p.condition_information?.champ ? { champ: p.condition_information.champ, valeur: p.condition_information.valeur } : null,
    etape_entree: p.etape_entree ?? null, reglages: lireReglages(p), relie: relies.get(p.id) ?? null,
    supprimable: usages.get(p.id) === 0,
  }));

  const parcours: ParcoursDepart[] = processus.map((t) => {
    // Les noms exacts que le lancement relit dans « Miya commence à : … » (actionsDepart, departDansParcours).
    const lignesActions = actionsDepart(etapesDe(t), titres);
    const lignes = lignesActions.map((l) => l.etape);
    const miniParId = new Map(minis.map((m) => [m.id, m]));
    return {
      id: t.id, titre: t.titre, declencheur: t.declencheur ?? "manuel", publie: Boolean(t.publie),
      actions: lignesActions.map((l) => l.nom),
      briques: lignes.map((e) => e.brique ?? null),
      // Ce que Miya lit pour proposer les pièces : le texte de l'étape, sa consigne, et les étapes de l'action
      indices: lignes.map((e) => [e.texte, e.attention, e.brique ? titres.get(e.brique) : "", ...(e.brique ? etapesDe(miniParId.get(e.brique) ?? {}).map((x) => `${x.texte} ${x.attention ?? ""}`) : [])].join(" ").toLocaleLowerCase("fr")),
    };
  });
  // Arrivée depuis un parcours ou une action : le point de départ est déjà rempli
  const cible = parcours.find((x) => x.id === parcoursVoulu);
  const rang = cible ? (actionVoulue ? Math.max(0, cible.briques.indexOf(actionVoulue)) : Math.min(Math.max(0, Number.parseInt(debutVoulu ?? "0", 10) || 0), Math.max(0, cible.actions.length - 1))) : 0;
  const depuis = cible ? { parcours: cible.id, debut: rang } : null;

  const choixMagasins = <>{(magasins ?? []).map((m) => <option key={m.owner_id} value={m.owner_id}>{m.nom}</option>)}</>;
  const sitesConnus = [...new Set([...plateformes, ...methodes.map((m) => m.plateforme)])].sort((a, b) => a.localeCompare(b, "fr"));

  // ------------------------------------------------ Voir comme l'opticien
  const c = choixDepart(sp.choix) ?? CHOIX_DEPART[1];
  const equipement = sp.equipement === "Lentilles" ? "Lentilles" : "Lunettes";
  const typeOptique = sp.type === "ra" || sp.type === "derogation" ? sp.type : "ordonnance";
  const commande = sp.commande === "a_passer" || sp.commande === "doute" ? sp.commande : "passee";
  const plateforme = sitesConnus.includes(sp.plateforme ?? "") ? sp.plateforme! : "";
  const cle = c.id === "pec" ? (equipement === "Lentilles" ? "lentilles" : typeOptique === "ordonnance" ? "lunettes" : typeOptique) : c.id === "commande" ? commande : "";
  const variantes = variantesDuChoix(c);
  const variante = variantes.find((v) => v.cle === cle) ?? variantes[0];
  // Le magasin de la créatrice suit ses propres parcours d'abord, même pas encore en service (regleDeVente).
  const proprietaire = magasinActif === user.id;
  const r = resoudreCible(variante.cible, parcoursRefs, pointRefs, { proprietaire });
  const vente = c.id === "pec" ? venteDeVariante(variante.cle) : venteType(equipement, equipement === "Lentilles" ? "ordonnance" : typeOptique);
  const suiteOpticien = suiteDeVente(vente, { lancer: true, parcours: false, echecsDocuments: 0 }).suite;
  const pointSuivi = r.point ? lignesPoints.find((p) => p.id === r.point!.id) : undefined;
  // Ce qui ferait refuser la vente à ce magasin : brouillon qui ne vaut pas pour lui, accès au site du parcours.
  const obstacle = suiteOpticien === "mission" && (r.genre === "point" || r.parcours) ? obstacleLancement({
    magasin: magasinActif, genre: r.genre, brouillon: (pointSuivi ?? null) as LigneBrouillon | null,
    site: (r.parcours && processus.find((t) => t.id === r.parcours!.id)?.site) || null,
    acces: accesMagasin, reponses: reponsesDesFiches(parametresMagasin?.connaissances as Connaissances | undefined), logiciel: logicielMagasin,
  }) : null;
  const etatOpticien = etatDepart(r, suiteOpticien === "mission" ? "mission" : "preparation", { obstacle, proprietaire });
  // Ce que la mission emporterait une fois l'obstacle levé (accès ajouté…) : montré même quand ce magasin bloque.
  const missionPrevue = etatDepart(r, suiteOpticien === "mission" ? "mission" : "preparation", { proprietaire }).etat === "mission";
  // Les mêmes règles que le lancement : version (choisirVersion), accès (choisirAcces), réponses du magasin.
  const ctxMagasin: ContexteMagasin = { magasin: magasinActif, acces: accesMagasin, reponses: reponsesMagasin, logiciel: logicielMagasin };
  const ctx: ContexteMagasin = { ...ctxMagasin, lancement: true, plateforme: plateforme || null };
  const suivis: ParcoursSuivi[] = [r.avant && { ref: r.avant, role: "avant" as const }, r.parcours && { ref: r.parcours, role: "principal" as const }]
    .flatMap((x) => {
      const t = x && processus.find((p) => p.id === x.ref.id);
      if (!x || !t) return [];
      const dejaRealise = x.role === "principal" ? pointSuivi?.deja_realise ?? "" : "";
      const res = etapesRetenues({ id: t.id, etapes: etapesDe(t) }, catalogue, liens, ctx, { vente, dejaRealise });
      const principal = x.role === "principal";
      // Mission : le parcours entier part vers le robot, avec les autorisations du magasin (gardeMission).
      const garde = principal && missionPrevue
        ? gardeMission(operationsDuSavoir({ id: t.id, declencheur: t.declencheur }), parametresMagasin, autonomieMagasin, "vente", t.titre) : null;
      const texte = garde?.creer ? texteRobot({ id: t.id, etapes: etapesDe(t), procedure: t.procedure,
        regles: t.commun_valide_le ? lignesRegles(t.regles) : [] }, catalogue, liens, ctx, { vente, dejaRealise }) : undefined;
      // Au-dessus des étapes : « Où en est le dossier », les garde-fous du choix, le « déjà réalisé », le point de départ
      // et la suite après l'accord réglée par le magasin (creerVente).
      const consignes = principal && missionPrevue
        ? consignesRobot(c.id, { commandePartie: variante.commandePartie, dejaRealise, brouillon: r.genre === "point", parcours: { etapes: etapesDe(t) }, titres,
          ra: variante.cible.depart === "ra", apresAccord: habitudesVente(parametresMagasin).apresAccord })
        : undefined;
      return [{ id: t.id, titre: t.titre, role: x.role, ...res, resume: resumeEtapes(res.etapes), texte, consignes,
        garde: garde && { creer: garde.creer, message: garde.message, consignes: garde.consignes } }];
    });
  const formulaireOpticien = (
    <form className="pt-cas-form" action="/espace/admin/taches/points-de-depart">
      <input type="hidden" name="vue" value="opticien" />
      <label>Où en est le dossier ?<select name="choix" defaultValue={c.id}>
        {CHOIX_DEPART.map((x) => <option key={x.id} value={x.id}>{x.numero}. {x.label}</option>)}
      </select></label>
      <label>Magasin<select name="magasin" defaultValue={magasinActif}>{choixMagasins}</select></label>
      <label>Plateforme<select name="plateforme" defaultValue={plateforme}>
        <option value="">Non précisée · tous les sites du magasin</option>
        {sitesConnus.map((s) => <option key={s}>{s}</option>)}
      </select></label>
      <label>Équipement<select name="equipement" defaultValue={equipement}><option>Lunettes</option><option value="Lentilles">Lentilles seules</option></select></label>
      <label>Prescription (lunettes)<select name="type" defaultValue={typeOptique}>
        <option value="ordonnance">Nouvelle ordonnance</option><option value="ra">Renouvellement adapté (RA)</option><option value="derogation">Dérogation requise</option>
      </select></label>
      <label>La commande est-elle déjà partie ?<select name="commande" defaultValue={commande}>
        <option value="passee">Oui</option><option value="a_passer">Non</option><option value="doute">Je ne sais pas</option>
      </select></label>
      <button className="btn primaire">Voir les étapes</button>
    </form>
  );
  const vueOpticien = (
    <VueOpticien formulaire={formulaireOpticien} titre={`${c.numero}. ${c.label}${variante.quand ? ` · ${variante.quand}` : ""}`}
      etat={etatOpticien.etat} raison={etatOpticien.raison} suivis={suivis} brouillon={r.point ? { nom: r.point.nom } : null} />
  );

  // ------------------------------------------------ Prêt ou pas, par magasin
  // Le magasin s'occupe lui-même de l'opération principale : aucune mission ne serait créée (gardeMission).
  const refusDe = (t: { id: string; titre: string; declencheur: string | null }) => {
    const g = gardeMission(operationsDuSavoir({ id: t.id, declencheur: t.declencheur }), parametresMagasin, autonomieMagasin, "vente", t.titre);
    return g.creer ? null : g.message;
  };
  const lignesPret: LignePret[] = Object.values(PARCOURS).map((id, i) => {
    const t = processus.find((p) => p.id === id);
    return { numero: i + 1, id, titre: t?.titre ?? null,
      bilan: t ? bilanParcours({ id: t.id, titre: t.titre, publie: Boolean(t.publie), etapes: etapesDe(t) }, catalogue, liens,
        { ...ctxMagasin, lancement: Boolean(plateforme), plateforme: plateforme || null }, refusDe(t)) : null };
  });
  const formulaireMagasin = (
    <form className="pt-magasin-form" action="/espace/admin/taches/points-de-depart">
      <input type="hidden" name="vue" value="magasin" />
      <label>Magasin<select name="magasin" defaultValue={magasinActif}>{choixMagasins}</select></label>
      <label>Plateforme<select name="plateforme" defaultValue={plateforme}>
        <option value="">Tous les sites du magasin</option>
        {sitesConnus.map((s) => <option key={s}>{s}</option>)}
      </select></label>
      <button className="btn secondaire">Afficher</button>
    </form>
  );
  // Le tableau d'origine, compétence par compétence, gardé tel quel sous les parcours.
  const plateformesFiltrees = site ? plateformes.filter((p) => p === site) : plateformes;
  const compatibles = minis.map((m) => {
    const selection = methodePourMagasin(m, minis, methodes, plateformesFiltrees, magasinActif);
    const formation = selection.tache ? formationTache(selection.tache, formations) : null;
    return { m, selection, formation };
  });
  const competences = (
    <>
      <form className="champs-2" action="/espace/admin/taches/points-de-depart">
        <input type="hidden" name="vue" value="magasin" /><input type="hidden" name="magasin" value={magasinActif} />
        <label>Nom de la compétence<input name="q" defaultValue={q} /></label>
        <label>Plateforme<select name="site" defaultValue={site}><option value="">Toutes</option>
          {[...new Set(methodes.map((m) => m.plateforme))].map((p) => <option key={p}>{p}</option>)}
        </select></label>
        <button className="btn secondaire">Afficher</button>
      </form>
      <div className="cadre-tableau"><table className="liste-dossiers"><thead><tr><th>Compétence</th><th>Méthode</th><th>État</th><th>Dernier essai</th></tr></thead><tbody>
        {compatibles.filter(({ m, selection }) =>
          (!q || m.titre.toLocaleLowerCase("fr").includes(q.trim().toLocaleLowerCase("fr")))
          && (!site || selection.tache?.site === site || methodes.some((l) => l.competence_id === m.id && l.plateforme === site))
        ).map(({ m, selection, formation }) => (
          <tr key={m.id}><td><Link href={`/espace/admin/taches/${m.id}`}>{m.titre}</Link></td>
            <td>{selection.tache ? <Link href={`/espace/admin/taches/${selection.tache.id}`}>{selection.tache.site ?? "Former Miya"}</Link> : "—"}</td>
            <td>{selection.etat === "incompatible" ? "Méthode incompatible, indisponible ou ambiguë"
              : selection.etat === "acces" ? "Accès compatible manquant"
              : selection.etat === "formation" ? "En attente de formation par plateforme" : formation?.libelle}</td>
            <td>{formation?.date ? new Date(formation.date).toLocaleDateString("fr-FR") : "—"}</td></tr>
        ))}
      </tbody></table></div>
    </>
  );
  const vueMagasin = (
    <PretParMagasin formulaire={formulaireMagasin} lignes={lignesPret} magasin={nomMagasin} competences={competences}
      lienAcces={magasinActif === user.id ? "/espace/acces" : `/espace/admin/clients/${magasinActif}`}
      lienReglages={magasinActif === user.id ? "/espace/reglages" : `/espace/admin/clients/${magasinActif}`} />
  );

  // ------------------------------------------------ Actions à former
  const aFormer = actionsAFormer([...catalogue.values()].filter((a) => minis.some((m) => m.id === a.id)), liens,
    processus.map((t) => ({ id: t.id, titre: t.titre, etapes: etapesDe(t) })));

  const vue = sp.vue === "opticien" || sp.vue === "magasin" || sp.vue === "former" ? sp.vue : "choix";
  return <PointsDepart points={saisis} parcours={parcours} choix={choix} erreur={Boolean(error)} depuis={depuis} vueInitiale={vue}
    reglagesFins={lectureTolerante(conditionsManquantes)} nbAFormer={aFormer.length}
    vues={{ opticien: vueOpticien, magasin: vueMagasin, former: <ActionsAFormer actions={aFormer} /> }} />;
}
