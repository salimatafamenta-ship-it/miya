import "server-only";
// Équipements lunettes + lentilles (lib/pec-mixte.ts), côté serveur : lever l'attente d'un dossier lentilles et lancer
// sa demande (bouton « Les lunettes sont facturées », ou passage horaire dès que les lunettes sont facturées), et
// mettre en attente la demande lentilles quand Miya a lu, dans le logiciel, des lunettes accordées mais pas facturées.
// Toute lecture et toute écriture sont limitées au magasin (owner_id). Le lancement passe par missionDepuisSavoir :
// TOUTES les gardes s'appliquent (même opération en cours, demande déjà envoyée, autorisations du magasin, délai).
import type { SupabaseClient } from "@supabase/supabase-js";
import { PARCOURS } from "@/lib/departs";
import { chercherAcces } from "@/lib/missions";
import { missionDepuisSavoir } from "@/lib/savoirs";
import { messageAccesManquant } from "@/lib/versions-action";
import { nomsDuDossier, type PecMission } from "@/lib/contexte-dossier";
import {
  attenteFacturationLunettes, attenteLevee, attenteLunettes, decisionHistorique, dossierFerme, dossierLunettes, identiteDuDossier, lireHistorique,
  ordonnanceLentilles, regleMixte, situationDuDossier, GENRE_ATTENTE_LEVEE, GENRE_ATTENTE_LUNETTES, type AttenteLunettes,
} from "@/lib/pec-mixte";
import { attenteLevable, chargerReglesMixte, dossierLunettesQuiFaitAttendre, etatDesLunettes } from "@/lib/pec-mixte-lecture";

type Db = SupabaseClient;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const jjmmaaaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function noter(db: Db, ownerId: string, dossierId: string, texte: string) {
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte });
}

/**
 * Lance la demande de prise en charge des lentilles d'un dossier (parcours « Lentilles seules » publié, sinon le
 * parcours de vente avec prise en charge), avec l'accès du magasin au site du parcours. Les pièces du dossier partent
 * avec la mission ; un sous-dossier créé depuis un équipement mixte emporte aussi l'ordonnance lentilles rangée dans le
 * dossier principal. Rend l'identifiant de la mission, ou la raison pour laquelle rien n'est parti.
 */
export async function lancerDemandeLentilles(db: Db, ownerId: string, dossier: { id: string; parent_id?: string | null }): Promise<{ missionId: string | null; message: string }> {
  const { data: lus } = await db.from("savoir_faire").select("id, titre, procedure, site, publie, owner_id, statut")
    .in("id", [PARCOURS.lentilles, PARCOURS.vente_pec]).or(`publie.eq.true,owner_id.eq.${ownerId}`);
  const liste = ((lus ?? []) as { id: string; titre: string; procedure: string | null; site: string | null; publie: boolean; owner_id: string | null; statut?: string | null }[])
    .filter((t) => !t.statut || t.statut === "valide");
  const sf = liste.find((t) => t.id === PARCOURS.lentilles) ?? liste.find((t) => t.id === PARCOURS.vente_pec);
  if (!sf) return { missionId: null, message: "Aucun parcours de demande lentilles n'est disponible : confiez la demande à Miya depuis le dossier." };
  const choix = await chercherAcces(db, ownerId, { site: sf.site ?? null });
  if (!choix.acces) return { missionId: null, message: messageAccesManquant(sf.titre, sf.site, choix.motif) };
  // Sous-dossier d'un équipement mixte : l'ordonnance lentilles est restée dans le dossier principal
  let pieces: string[] = [];
  if (dossier.parent_id) {
    const maintenant = new Date().toISOString();
    const [{ data: siens }, { data: duParent }] = await Promise.all([
      db.from("documents").select("id, nom, expire_le").eq("owner_id", ownerId).eq("dossier_id", dossier.id),
      db.from("documents").select("id, nom, expire_le").eq("owner_id", ownerId).eq("dossier_id", dossier.parent_id),
    ]);
    const valables = (l: unknown) => ((Array.isArray(l) ? l : []) as { id: string; nom: string; expire_le?: string | null }[])
      .filter((x) => !x.expire_le || x.expire_le > maintenant);
    const ordonnances = valables(duParent).filter((x) => ordonnanceLentilles(x.nom));
    if (ordonnances.length && !valables(siens).some((x) => ordonnanceLentilles(x.nom))) pieces = [...valables(siens), ...ordonnances].map((x) => x.id).slice(0, 20);
  }
  const missionId = await missionDepuisSavoir(db, ownerId, { id: sf.id, titre: sf.titre, procedure: sf.procedure ?? "", acces_id: choix.acces.id },
    "vente", dossier.id, "", pieces);
  return missionId ? { missionId, message: `Demande lentilles confiée à Miya : ${sf.titre}.` }
    : { missionId: null, message: "Miya n'a pas lancé la demande lentilles : la raison est écrite dans le dossier." };
}

/**
 * Une demande lentilles existe-t-elle déjà sur ce dossier (envoyée ou accordée, ou une mission pas encore terminée qui
 * la fait) ? null : lecture impossible (rien n'est lancé au hasard).
 */
async function demandeLentillesDejaLa(db: Db, ownerId: string, dossierId: string): Promise<boolean | null> {
  const e = await etatDesLunettes(db, ownerId, dossierId);
  if (!e) return null;
  return !!e.missionPecEnCours || e.pecs.some((p) => p.statut === "envoyee" || p.statut === "accordee");
}

/**
 * Lève l'attente « facturation des lunettes » d'un dossier lentilles (seulement si le dossier n'a pas changé depuis sa
 * lecture : deux clics, ou le passage horaire en même temps, ne la lèvent qu'une fois), puis lance la demande si
 * `lancer`, sauf doublon (une demande lentilles déjà envoyée, accordée ou en cours sur ce dossier : l'attente est
 * seulement levée, sans nouvelle demande) ou dossier « Clos » / « Sans suite ». L'attente levée est gardée sous un
 * autre genre : rien ne la repose.
 */
export async function leverAttenteLunettes(db: Db, ownerId: string, dossierId: string, o: {
  par: "opticien" | "miya"; motif: string; lancer: boolean; maintenant?: Date;
}): Promise<{ ok: boolean; message: string; missionId?: string | null }> {
  const { data: d } = await db.from("dossiers").select("id, etape, attente, parent_id, updated_at, supprime_le").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (!d || d.supprime_le) return { ok: false, message: "Ce dossier n'existe plus ou n'est pas à votre magasin." };
  const a = attenteFacturationLunettes(d.attente);
  if (!a) return { ok: false, message: "Ce dossier n'attend plus la facturation des lunettes." };
  // Avant de lancer : jamais une deuxième demande lentilles sur ce dossier, jamais une demande pour un dossier fermé
  let lancer = o.lancer;
  let raison = "";
  if (lancer && dossierFerme(d.etape as string | null)) {
    lancer = false;
    raison = " Le dossier est clos ou sans suite : Miya ne lance pas de demande lentilles.";
  } else if (lancer) {
    const deja = await demandeLentillesDejaLa(db, ownerId, dossierId);
    if (deja !== false) {
      lancer = false;
      raison = deja ? " Une demande lentilles existe déjà sur ce dossier : Miya n'en lance pas d'autre."
        : " Miya n'a pas pu vérifier les demandes déjà faites sur ce dossier : rien n'est lancé, confiez la demande depuis le dossier.";
    }
  }
  const le = o.maintenant ?? new Date();
  const levee = attenteLevee(a, { le, par: o.par, motif: `${o.motif}${raison}` });
  // Attente d'un document posée entre-temps : seule l'attente des lunettes qu'elle gardait est retirée
  const brute = objet(d.attente);
  const suite = brute.genre === GENRE_ATTENTE_LUNETTES ? levee : (() => { const { lunettes: _l, ...reste } = brute; return { ...reste, lunettes_levee: levee }; })();
  const { data: ecrit } = await db.from("dossiers").update({ attente: suite, updated_at: le.toISOString() })
    .eq("id", dossierId).eq("owner_id", ownerId).eq("updated_at", d.updated_at).select("id").maybeSingle();
  if (!ecrit) return { ok: false, message: "Le dossier vient de changer : rechargez la page, puis recommencez." };
  await noter(db, ownerId, dossierId, `${o.motif} L'attente de la demande lentilles est levée.${raison}`);
  if (raison) return { ok: true, message: `L'attente est levée.${raison}` };
  if (!lancer) return { ok: true, message: "L'attente est levée : rien n'est lancé. Confiez la demande à Miya depuis le dossier quand vous le souhaitez." };
  const r = await lancerDemandeLentilles(db, ownerId, { id: dossierId, parent_id: d.parent_id as string | null });
  if (!r.missionId) await noter(db, ownerId, dossierId, r.message);
  return { ok: true, message: r.missionId ? `L'attente est levée. ${r.message}` : `L'attente est levée. ${r.message}`, missionId: r.missionId };
}

/**
 * Passage horaire : chaque dossier lentilles qui attend la facturation (ou le paiement) d'un dossier lunettes de Miya
 * est débloqué dès que la condition est remplie, puis sa demande part, sauf doublon (une demande déjà envoyée ou
 * accordée sur ce dossier, ou une mission qui la fait : l'attente est seulement levée). « Autre condition », ou des
 * lunettes faites hors de Miya : jamais tout seul. Rend le nombre de dossiers débloqués.
 */
export async function debloquerLentillesEnAttente(admin: Db, maintenant = new Date()): Promise<number> {
  const { data, error } = await admin.from("dossiers").select("id, owner_id, parent_id, etape, attente")
    .eq("attente->>genre", GENRE_ATTENTE_LUNETTES).is("supprime_le", null).limit(200);
  if (error || !Array.isArray(data)) return 0;
  let debloques = 0;
  for (const d of data as { id: string; owner_id: string; parent_id: string | null; etape?: string | null; attente: unknown }[]) {
    const a = attenteFacturationLunettes(d.attente);
    if (!a) continue;
    // Dossier lentilles passé « Clos » ou « Sans suite » : l'attente est levée sans rien lancer, avec une note
    if (dossierFerme(d.etape)) {
      const r = await leverAttenteLunettes(admin, d.owner_id, d.id, { par: "miya", lancer: false, maintenant,
        motif: "Le dossier lentilles est clos ou sans suite : Miya ne lancera pas sa demande de prise en charge." });
      if (r.ok) debloques++;
      continue;
    }
    if (!a.dossier_lunettes || a.condition === "autre" || !a.condition) continue;
    const cond = await attenteLevable(admin, d.owner_id, a);
    if (!cond?.remplie) continue;
    const enfant = await etatDesLunettes(admin, d.owner_id, d.id);
    if (!enfant) continue;
    const quand = cond.le ? ` le ${jjmmaaaa(cond.le)}` : "";
    const quoi = a.condition === "paiement" ? `Lunettes payées${quand}` : `Lunettes facturées${quand}`;
    const doublon = enfant.missionPecEnCours || enfant.pecs.some((p) => p.statut === "envoyee" || p.statut === "accordee");
    const r = await leverAttenteLunettes(admin, d.owner_id, d.id, {
      par: "miya", lancer: !doublon, maintenant,
      motif: doublon ? `${quoi} (dossier « ${cond.titre ?? "lunettes"} ») : une demande lentilles existe déjà sur ce dossier, Miya n'en lance pas d'autre.`
        : `${quoi} (dossier « ${cond.titre ?? "lunettes"} ») : Miya lance la demande de prise en charge des lentilles.`,
    });
    if (r.ok) debloques++;
  }
  return debloques;
}

/**
 * Passage horaire : une mission terminée où Miya a lu, dans le logiciel, des lunettes accordées mais pas encore
 * facturées (resultat.historique_equipements), sur une plateforme qui fait attendre la deuxième demande :
 * - dossier de lentilles : il attend (lié au dossier lunettes de Miya du même client s'il existe ; sinon, déblocage à la main) ;
 * - équipement mixte : un sous-dossier lentilles lié, qui attend la facturation des lunettes de ce dossier.
 * Chaque mission n'est lue qu'une fois (donnees.historique_traite). Rend le nombre de dossiers mis en attente.
 */
export async function appliquerHistoriqueEquipements(admin: Db, maintenant = new Date()): Promise<number> {
  const depuis = new Date(maintenant.getTime() - 3 * 86400_000).toISOString();
  const { data, error } = await admin.from("missions").select("id, owner_id, dossier_id, resultat, donnees, updated_at")
    .eq("statut", "terminee").eq("resultat->>historique_equipements", "lunettes_accordees_non_facturees")
    .is("donnees->historique_traite", null).not("dossier_id", "is", null).gte("updated_at", depuis).limit(100);
  if (error || !Array.isArray(data) || !data.length) return 0;
  const cartes = await chargerReglesMixte(admin);
  if (!cartes) return 0;
  let poses = 0;
  for (const m of data as { id: string; owner_id: string; dossier_id: string; resultat: unknown; donnees: unknown; updated_at: string }[]) {
    // Marquée lue d'abord (seulement si elle ne l'était pas) : deux passages ne la traitent jamais deux fois
    const { data: marquee } = await admin.from("missions").update({ donnees: { ...objet(m.donnees), historique_traite: maintenant.toISOString() } })
      .eq("id", m.id).eq("owner_id", m.owner_id).is("donnees->historique_traite", null).select("id").maybeSingle();
    if (!marquee) continue;
    const [{ data: d }, { data: pecs }] = await Promise.all([
      admin.from("dossiers").select("id, titre, type, etape, champs, attente, parent_id, supprime_le, updated_at").eq("id", m.dossier_id).eq("owner_id", m.owner_id).maybeSingle(),
      admin.from("prises_en_charge").select("statut, organisme, plateforme").eq("owner_id", m.owner_id).eq("dossier_id", m.dossier_id).order("created_at", { ascending: false }),
    ]);
    if (!d || d.supprime_le || dossierFerme(d.etape as string | null)) continue;
    const regle = regleMixte(nomsDuDossier(d.champs, ((pecs ?? [])[0] as PecMission | undefined) ?? null), cartes);
    const situation = situationDuDossier({ type: d.type as string | null, vente: objet(d.champs).vente });
    const decision = decisionHistorique({ historique: lireHistorique(m.resultat), regle, situation, pecs: (pecs ?? []) as { statut?: string | null }[] });
    if (decision === "rien" || !regle) continue;
    if (decision === "attente_lentilles") {
      // Déjà en attente des lunettes : rien. Attente levée avant (clic trop tôt, facture mal lue) : Miya a vu dans le
      // logiciel que les lunettes ne sont pas facturées, l'attente revient. Attente d'un document : l'attente des
      // lunettes est rangée dedans (elle revient avec le document). Toute autre attente : une note, rien d'écrit.
      if (attenteFacturationLunettes(d.attente)) continue;
      const brute = objet(d.attente);
      const levee = brute.genre === GENRE_ATTENTE_LEVEE;
      const document = !levee && !!d.attente && Array.isArray(brute.documents);
      if (d.attente && !levee && !document) {
        await noter(admin, m.owner_id, d.id as string, "Miya a trouvé dans le logiciel des lunettes accordées mais pas encore facturées : la demande lentilles " +
          `ne doit partir qu'après leur facturation sur ${regle.plateforme}.`);
        continue;
      }
      // Le dossier lunettes de Miya du même client (son dossier principal, sinon un dossier lunettes de l'année) : la
      // facturation de celui-ci débloque ; sinon les lunettes ont été faites hors de Miya, l'opticien débloque lui-même
      let lunettes: string | null = null;
      if (d.parent_id) {
        const { data: p } = await admin.from("dossiers").select("id, type").eq("id", d.parent_id).eq("owner_id", m.owner_id).maybeSingle();
        if (p && dossierLunettes(p.type as string | null)) lunettes = p.id as string;
      }
      if (!lunettes) {
        const trouve = await dossierLunettesQuiFaitAttendre(admin, m.owner_id, { titre: d.titre as string, identite: identiteDuDossier(d.champs), regle, maintenant,
          sauf: d.id as string, cartes });
        lunettes = trouve?.id ?? null;
      }
      const attente = attenteLunettes({ regle, dossierLunettes: lunettes, source: "historique", maintenant, missionId: m.id });
      // Écrite seulement si le dossier n'a pas changé depuis sa lecture
      const ecrire = admin.from("dossiers").update({ attente: document ? { ...brute, lunettes: attente } : attente, updated_at: maintenant.toISOString() })
        .eq("id", d.id).eq("owner_id", m.owner_id);
      const { data: pose } = await (d.attente ? ecrire.eq("updated_at", d.updated_at as string) : ecrire.is("attente", null)).select("id").maybeSingle();
      if (!pose) continue;
      await noter(admin, m.owner_id, d.id as string, `Miya a trouvé dans le logiciel des lunettes accordées mais pas encore facturées : sur ${regle.plateforme}, ` +
        `la demande lentilles attend leur facturation. ${lunettes ? "Elle partira toute seule dès que les lunettes seront facturées." : "Cliquez « Les lunettes sont facturées » quand c'est le cas."}`);
      poses++;
      continue;
    }
    // Équipement mixte : un sous-dossier lentilles lié, qui attend (jamais deux fois ; l'attente du dossier principal,
    // document ou autre, ne compte pas : le sous-dossier est nouveau)
    const { data: enfants } = await admin.from("dossiers").select("id, attente").eq("owner_id", m.owner_id).eq("parent_id", d.id).eq("type", "Lentilles").is("supprime_le", null);
    if ((enfants ?? []).some((e) => {
      const at = objet(e.attente);
      return at.genre === GENRE_ATTENTE_LUNETTES || objet(at.avant).genre === GENRE_ATTENTE_LUNETTES;
    })) continue;
    const champs = objet(d.champs);
    const vente = objet(champs.vente);
    const attente: AttenteLunettes = attenteLunettes({ regle, dossierLunettes: d.id as string, source: "historique", maintenant, missionId: m.id });
    const { data: enfant } = await admin.from("dossiers").insert({
      owner_id: m.owner_id, titre: d.titre, type: "Lentilles", etape: "pec_a_faire", parent_id: d.id, attente,
      champs: {
        ...(champs.mutuelle ? { mutuelle: champs.mutuelle } : {}),
        ...(Object.keys(vente).length ? { vente: { ...vente, equipement: "Lentilles", typeOptique: null, commande: null, avecLentilles: false, mixte: false, processus: null } } : {}),
      },
    }).select("id").maybeSingle();
    if (!enfant) continue;
    await noter(admin, m.owner_id, d.id as string, `Miya a trouvé dans le logiciel des lunettes déjà accordées mais pas encore facturées : sur ${regle.plateforme}, ` +
      "la demande lentilles ne peut pas partir avec elles. Un sous-dossier lentilles est créé : sa demande partira dès que les lunettes de ce dossier seront facturées.");
    await noter(admin, m.owner_id, enfant.id as string, `En attente de facturation des lunettes (${regle.plateforme}) : la demande lentilles partira dès que les lunettes du dossier principal seront facturées.`);
    poses++;
  }
  return poses;
}

/** Passage horaire : historique lu par Miya, puis déblocages. Rend le bilan en une ligne. */
export async function suivreLentillesEnAttente(admin: Db, maintenant = new Date()): Promise<string> {
  const poses = await appliquerHistoriqueEquipements(admin, maintenant).catch(() => -1);
  const debloques = await debloquerLentillesEnAttente(admin, maintenant).catch(() => -1);
  return `lentilles en attente:${poses < 0 ? "erreur" : poses} posees, ${debloques < 0 ? "erreur" : debloques} debloquees`;
}
