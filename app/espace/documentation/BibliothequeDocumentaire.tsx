import Link from "next/link";
import { Download, ExternalLink, FileText } from "lucide-react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { FAMILLES_METIER, titreFamille, urlDocumentation } from "@/lib/catalogue-miya";
import { NATURES_DOCUMENTATION, type DocumentationMiya } from "@/lib/documentation-miya";
import { ajouterDocumentation, retirerDocumentation } from "./actions";

type Choix = { id: string; nom: string };
type Tache = { id: string; titre: string; declencheur: string };
type Contexte = { accesId?: string; tacheId?: string; plateforme?: string };

export function FormulaireDocumentation({ acces, taches, admin, contexte = {} }: {
  acces: Choix[]; taches: Tache[]; admin: boolean; contexte?: Contexte;
}) {
  return <details className="depliable">
    <summary className="btn secondaire">Ajouter une ressource</summary>
    <div className="depliable-corps">
      <FormulaireActionProtegee action={ajouterDocumentation} libelle="Ajouter à la bibliothèque" attente="Enregistrement…">
        <div className="champs-2">
          <label>Titre<input name="titre" required maxLength={150} /></label>
          <label>Catégorie<select name="nature">{Object.entries(NATURES_DOCUMENTATION).map(([v, libelle]) =>
            <option key={v} value={v}>{libelle}</option>)}</select></label>
          <label>Provenance<input name="source" required maxLength={150} placeholder="Éditeur, organisme ou formateur" /></label>
          <label>Édition ou version<input name="edition" maxLength={80} /></label>
          <label>Vérifié le<input name="verifie_le" type="date" /></label>
          <label>Famille métier<select name="famille_metier"><option value="">Aucune</option>
            {Object.entries(FAMILLES_METIER).map(([id, libelle]) => <option key={id} value={id}>{libelle}</option>)}
          </select></label>
        </div>
        <fieldset className="champs-2"><legend>Support de la ressource</legend>
          <label>Lien HTTPS<input name="url" type="url" maxLength={2000} /></label>
          <label>ou fichier PDF <span className="muted">(3 Mo maximum)</span><input name="fichier" type="file" accept=".pdf,application/pdf" /></label>
        </fieldset>
        <div className="champs-2">
          <label>Plateforme<input name="plateforme" defaultValue={contexte.plateforme} maxLength={120} /></label>
          <label>Accès du magasin<select name="acces_id" defaultValue={contexte.accesId ?? ""}>
            <option value="">Aucun accès privé associé</option>
            {acces.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
          </select></label>
          <label>Processus ou mini-tâche<select name="savoir_faire_id" defaultValue={contexte.tacheId ?? ""}>
            <option value="">Aucun rattachement</option>
            {taches.map((t) => <option key={t.id} value={t.id}>{t.declencheur === "etape" ? "Mini-tâche" : "Processus"} · {t.titre}</option>)}
          </select></label>
          {admin && <label>Visibilité<select name="portee">
            <option value="magasin">Privée · mon magasin uniquement</option>
            <option value="generale">Générale · tous les magasins</option>
          </select></label>}
        </div>
        <p className="muted">Joignez uniquement des ressources que vous pouvez utiliser et partager. Aucun dossier patient ni identifiant de connexion.</p>
      </FormulaireActionProtegee>
    </div>
  </details>;
}

export function ListeDocumentation({ documents, owner, taches = [] }: {
  documents: DocumentationMiya[]; owner: string; taches?: Tache[];
}) {
  const titres = new Map(taches.map((t) => [t.id, t.titre]));
  if (!documents.length) return <p>Aucune ressource documentaire.</p>;
  return <ul className="groupe-reglages">{documents.map((doc) => {
    const url = doc.url && urlDocumentation(doc.url);
    return <li key={doc.id} className="reglage stack">
      <div className="row">
        <FileText size={20} aria-hidden />
        <strong>{doc.titre}</strong>
        <span className="chip">{doc.portee === "generale" ? "Générale" : "Magasin"}</span>
      </div>
      <p className="muted">{[
        NATURES_DOCUMENTATION[doc.nature], doc.source, doc.edition && `Version ${doc.edition}`,
        doc.verifie_le && `Vérifié le ${new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" }).format(new Date(doc.verifie_le))}`,
        doc.plateforme, doc.famille_metier && titreFamille(doc.famille_metier),
        doc.savoir_faire_id && titres.get(doc.savoir_faire_id),
      ].filter(Boolean).join(" · ")}</p>
      <div className="actions-ligne">
        {doc.fichier ? <Link href={`/espace/documentation/${doc.id}/telecharger`} className="btn secondaire petit" prefetch={false}>
          <Download size={16} aria-hidden />Télécharger le PDF
        </Link> : url && <a className="btn secondaire petit" href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} aria-hidden />Ouvrir la ressource
        </a>}
        {owner === doc.owner_id && <BoutonConfirmer action={retirerDocumentation.bind(null, doc.id)} className="btn fantome petit"
          message={`Retirer la ressource « ${doc.titre} » de la bibliothèque ?`}>Retirer</BoutonConfirmer>}
      </div>
    </li>;
  })}</ul>;
}
