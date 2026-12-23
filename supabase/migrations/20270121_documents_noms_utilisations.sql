-- Documents : noms clairs, inscription de ce que Miya a envoyé ou utilisé, plus de doublons (demande du 23/12).
-- - genre : ce qu'est le document (clé stable : ordonnance, accord_pec, refus_pec, demande_pec, facture, devis,
--   devis_signe, carte_mutuelle, attestation_vitale, bon_commande, mandat, fiche_atelier, autre ; lib/nom-document.ts) ;
-- - nom_origine : le nom du fichier tel qu'il est arrivé (le nom affiché devient « NOM PRENOM TYPE … ANNEE.ext ») ;
-- - empreinte : sha256 hexadécimal du contenu, pour ne pas ranger deux fois le même fichier dans un dossier ;
-- - utilisations : ce que Miya en a fait (joint, envoyé, lu, déposé dans le logiciel), liste ajoutée au fil de l'eau.
-- Ajouts seulement : aucune donnée existante n'est modifiée ni effacée, les documents déjà enregistrés gardent leur nom.
-- Avant cette migration, le site et le robot écrivent et lisent sans ces colonnes (repli sur colonne absente).
-- Retour arrière : supabase/rollback/20270121_documents_noms_utilisations_down.sql.

alter table public.documents add column if not exists genre text;
alter table public.documents add column if not exists nom_origine text;
alter table public.documents add column if not exists empreinte text;
alter table public.documents add column if not exists utilisations jsonb not null default '[]'::jsonb;

-- Recherche d'un fichier identique dans le même dossier du même magasin (non unique : les doublons déjà présents restent)
create index if not exists documents_empreinte_idx on public.documents (owner_id, dossier_id, empreinte) where empreinte is not null;
