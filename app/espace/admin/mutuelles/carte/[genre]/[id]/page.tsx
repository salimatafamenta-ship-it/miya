import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { OPTIONS_PLATEFORME } from "@/lib/connaissances";
import { CHAMPS_CARTE, processEnTexte, reponsesDeBase, type Carte, type Process } from "@/lib/cartes-plateformes";
import { LONGUEUR_REPONSE } from "@/lib/reponses-fiche";
import {
  ajouterDocumentationCarte, deplacerConsignesDansCarte, enregistrerCarte, enregistrerConsignesCarte, publierEntreeCommune,
} from "@/app/espace/mutuelles/actions";
import { retirerDocumentation } from "@/app/espace/documentation/actions";
import { DocumentationCarte } from "./DocumentationCarte";

/** Créatrice : la carte d'une plateforme ou d'une mutuelle (habitudes de base, documentation, apprentissage Miya). */
export default async function CartePlateformePage({ params }: { params: Promise<{ genre: string; id: string }> }) {
  const { genre, id } = await params;
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  if (!["plateforme", "mutuelle"].includes(genre) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const champ = genre === "plateforme" ? "plateforme_id" : "mutuelle_id";
  const db = createAdminClient();
  const [e, c, pr, docs, acces, sf, le] = await Promise.all([
    db.from(genre === "plateforme" ? "plateformes_tp" : "mutuelles").select("id, nom, url, publie").eq("id", id).is("owner_id", null).maybeSingle(),
    db.from("cartes_catalogue").select("id, plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes").eq(champ, id).maybeSingle(),
    db.from("process_partages").select("id, nom, etape, mode, email, pieces, details").order("nom"),
    db.from("documentation_plateforme").select("id, titre, url, fichier, nature").eq(champ, id).order("titre"),
    db.from("acces").select("id, nom, consignes").eq("owner_id", user.id).eq(champ, id),
    db.from("savoir_faire").select("id, titre").eq(champ, id).eq("statut", "valide").order("titre"),
    db.from("lecons").select("id, texte").eq(champ, id).eq("statut", "validee"),
  ]);
  if (!e.data) notFound();
  const entree = e.data as { id: string; nom: string; url: string; publie: boolean };
  const carte = (c.data ?? { plateforme_id: null, mutuelle_id: null, reponses: {}, process_pec_id: null, process_facturation_id: null, consignes: "" }) as Carte;
  const process = (pr.data ?? []) as Process[];
  const parId = new Map(process.map((p) => [p.id, p]));
  const r = carte.reponses ?? {};
  const effectif = reponsesDeBase(carte, parId);
  const consignesAcces = ((acces.data ?? []) as { id: string; nom: string; consignes: string | null }[])
    .filter((a) => a.consignes?.trim() && !/^[⭐🔎]/u.test(a.consignes.trim()));
  // Une réponse écrite ailleurs (« La norme ») avec d'autres mots reste proposée telle quelle : sans elle, la liste
  // montrerait « Non renseigné » et un enregistrement l'effacerait
  const choix = (name: string, label: string, options: readonly string[], valeur?: string) => (
    <label>{label}<select name={name} defaultValue={valeur ?? ""}>
      <option value="">Non renseigné</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
      {valeur && !options.includes(valeur) && <option value={valeur}>{valeur}</option>}
    </select></label>
  );

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <Link href="/espace/admin/mutuelles" className="link"><ArrowLeft size={16} aria-hidden /> Mutuelles et plateformes</Link>
          <h1>{entree.nom}</h1>
          <p className="page-sous">Réglage de base pour tous les magasins. Chacun le retrouve dans « Habitudes du magasin » et peut le modifier chez lui : sa version gagne.</p>
        </div>
        <form action={publierEntreeCommune.bind(null, genre, id, !entree.publie)}>
          <span className={`chip ${entree.publie ? "succes" : "attention"}`}>{entree.publie ? "Publiée" : "Brouillon"}</span>{" "}
          <button className="btn secondaire petit">{entree.publie ? <><EyeOff size={16} aria-hidden />Retirer</> : <><Eye size={16} aria-hidden />Publier</>}</button>
        </form>
      </header>

      <section className="carte stack">
        <h2>Habitudes de base</h2>
        {/* Recréé après chaque enregistrement (clé = ce qui est enregistré) : sans cela, React remet les listes sur leur
            valeur du premier affichage alors que les champs « avant_ » ont la nouvelle, et un 2e enregistrement
            annulerait le 1er */}
        <form key={JSON.stringify([r, carte.process_pec_id, carte.process_facturation_id])} action={enregistrerCarte.bind(null, genre, id)} className="stack">
          {/* Ce que le formulaire montre à l'ouverture : seules les réponses changées ici sont écrites, les autres restent */}
          {CHAMPS_CARTE.map((k) => <input key={k} type="hidden" name={`avant_${k}`} value={r[k] ?? ""} />)}
          <input type="hidden" name="avant_process_pec_id" value={carte.process_pec_id ?? ""} />
          <input type="hidden" name="avant_process_facturation_id" value={carte.process_facturation_id ?? ""} />
          <fieldset className="stack"><legend>Prise en charge</legend>
            <label>Process partagé
              <select name="process_pec_id" defaultValue={carte.process_pec_id ?? ""}>
                <option value="">Aucun : je précise ci-dessous</option>
                {process.filter((p) => p.etape === "pec").map((p) => <option key={p.id} value={p.id}>{p.nom} — {processEnTexte(p)}</option>)}
              </select>
            </label>
            <div className="row">
              {choix("canal", "Comment se fait la prise en charge", OPTIONS_PLATEFORME.canal, r.canal)}
              <label>Adresse e-mail (si par e-mail)<input name="email_pec" type="email" maxLength={200} defaultValue={r.email_pec} /></label>
            </div>
            <label>Pièces à joindre<input name="pieces" maxLength={LONGUEUR_REPONSE} defaultValue={r.pieces} placeholder="ex. ordonnance, devis signé, carte mutuelle" /></label>
            {choix("simulation", "Simulation (devis) d'abord sur la plateforme ?", OPTIONS_PLATEFORME.simulation, r.simulation)}
            <label>Verriers ou marques imposés par ce réseau<input name="verriers_imposes" maxLength={LONGUEUR_REPONSE} defaultValue={r.verriers_imposes} placeholder="ex. uniquement Novacel" /></label>
          </fieldset>
          <fieldset className="stack"><legend>Facturation et paiement</legend>
            <label>Process partagé
              <select name="process_facturation_id" defaultValue={carte.process_facturation_id ?? ""}>
                <option value="">Aucun : je précise ci-dessous</option>
                {process.filter((p) => p.etape === "facturation").map((p) => <option key={p.id} value={p.id}>{p.nom} — {processEnTexte(p)}</option>)}
              </select>
            </label>
            {choix("reglement", "Comment le magasin est payé de la part mutuelle", OPTIONS_PLATEFORME.reglement, r.reglement)}
            <label>Ce qu&apos;il faut envoyer après la facture, et comment<input name="facturation" maxLength={LONGUEUR_REPONSE} defaultValue={r.facturation} /></label>
          </fieldset>
          <label>Autre habitude à connaître<textarea name="habitudes" rows={2} maxLength={LONGUEUR_REPONSE} defaultValue={r.habitudes} /></label>
          <p className="muted">Un process partagé choisi remplace ce qui est précisé à la main pour la même étape. Seules les réponses changées ici sont enregistrées : les autres réponses de la fiche dans « La norme » restent.</p>
          <button className="btn primaire">Enregistrer</button>
        </form>
        {Object.keys(effectif).length > 0 && (
          <details><summary>Ce que les magasins verront par défaut</summary>
            <ul className="reponses-sujet">{Object.entries(effectif).map(([k, v]) => <li key={k}><small>{k.replace("_", " ")}</small>{v}</li>)}</ul>
          </details>
        )}
      </section>

      <section className="carte stack">
        <h2>Documentation</h2>
        <p className="muted">Miya peut la lire pendant ses missions sur {entree.nom}, dans tous les magasins.</p>
        <ul className="mutuelles-liste">
          {(docs.data ?? []).map((d) => (
            <li key={d.id} className="mutuelles-ligne row between">
              <span><strong>{d.titre}</strong> <span className="chip">{d.fichier ? "PDF" : "Lien"}</span>
                {d.url && <><br /><a href={d.url} target="_blank" rel="noreferrer" className="muted">{d.url}</a></>}</span>
              <BoutonConfirmer action={retirerDocumentation.bind(null, d.id)} className="btn fantome petit" message={`Retirer « ${d.titre} » ?`}>
                <Trash2 size={16} aria-hidden />Retirer
              </BoutonConfirmer>
            </li>
          ))}
          {!docs.data?.length && <li className="muted">{docs.error ? "Disponible après la mise à jour de la base." : "Aucune documentation."}</li>}
        </ul>
        <DocumentationCarte action={ajouterDocumentationCarte.bind(null, genre, id)} />
      </section>

      <section className="carte stack">
        <h2>Apprentissage Miya</h2>
        <form action={enregistrerConsignesCarte.bind(null, genre, id)} className="stack">
          <label>Consignes de navigation sur {entree.nom}
            <textarea name="consignes" rows={6} maxLength={8000} defaultValue={carte.consignes} placeholder="ex. Menu « Tiers payant » > « Nouvelle demande » ; le n° adhérent se saisit sans espaces" /></label>
          <button className="btn primaire petit">Enregistrer</button>
        </form>
        {consignesAcces.length > 0 && (
          <div className="stack">
            <p><strong>Consignes déjà écrites sur vos accès reliés</strong> (avant, dans « Sites et accès ») :</p>
            <ul className="mutuelles-liste">{consignesAcces.map((a) => <li key={a.id} className="mutuelles-ligne"><strong>{a.nom}</strong><br /><span className="muted pre">{a.consignes}</span></li>)}</ul>
            <form action={deplacerConsignesDansCarte.bind(null, genre, id)}><button className="btn secondaire petit">Les déplacer dans cette carte</button></form>
          </div>
        )}
        <p><strong>Procédures apprises</strong> : {(sf.data ?? []).map((x) => x.titre).join(" · ") || <span className="muted">aucune rattachée</span>}</p>
        <p><strong>Leçons validées</strong> : {(le.data ?? []).length || <span className="muted">aucune rattachée</span>}</p>
        <p className="muted">Pour rattacher une procédure ou une leçon existante, utilisez « Ce que Miya a déjà appris » sur la page Mutuelles et plateformes.</p>
      </section>
    </div>
  );
}
