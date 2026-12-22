-- Fiche du dossier : la liste des champs, réglable par la créatrice sans code (espace créateur, « Fiche du dossier »).
-- Ajouts seulement : aucune donnée existante n'est modifiée. Les valeurs restent dans dossiers.champs, sous la clé du
-- champ ; les 12 champs d'origine gardent leur clé (mutuelle, numero_pec, offre…), les dossiers restent lisibles.
-- Supprimer un champ = le masquer (actif = false) : ses valeurs déjà enregistrées restent.

create table if not exists public.champs_dossier (
  id uuid primary key default gen_random_uuid(),
  cle text not null unique check (cle ~ '^[a-z0-9_]{1,60}$'),
  nom text not null check (length(nom) between 1 and 120),
  type text not null default 'texte' check (type in ('texte', 'nombre', 'montant', 'date', 'choix', 'oui_non')),
  -- Choix proposés (type « choix »)
  options text[] not null default '{}',
  section text not null default 'autre' check (section in ('equipement', 'prise_en_charge', 'commande', 'facturation', 'autre')),
  -- Dossiers concernés : « tous », ou « lunettes » et / ou « lentilles »
  types_dossier text[] not null default '{tous}' check (cardinality(types_dossier) > 0 and types_dossier <@ array['tous', 'lunettes', 'lentilles']),
  ordre integer not null default 0,
  -- Ce que Miya doit y noter, et où le lire
  consigne text not null default '' check (length(consigne) <= 1000),
  actif boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Lecture : tout compte connecté. Écriture : serveur seulement (la créatrice, après vérification de son rôle).
alter table public.champs_dossier enable row level security;
drop policy if exists champs_dossier_lecture on public.champs_dossier;
create policy champs_dossier_lecture on public.champs_dossier for select to authenticated using (true);
grant select on public.champs_dossier to authenticated;

-- Champs de départ : les 12 d'origine (mêmes clés) puis ceux que Miya doit pouvoir noter.
insert into public.champs_dossier (cle, nom, type, options, section, types_dossier, ordre, consigne) values
  ('mutuelle', 'Mutuelle', 'texte', '{}'::text[], 'prise_en_charge', array['tous'], 10, 'Le nom de la mutuelle du client, lu sur sa carte de tiers payant ou dans le logiciel.'),
  ('numero_pec', 'N° PEC', 'texte', '{}'::text[], 'prise_en_charge', array['tous'], 20, 'Le numéro de la prise en charge (accord ou demande) donné par la plateforme. Jamais un numéro de facture, de vente ou de commande.'),
  ('offre', 'Offre', 'choix', array['A (100% Santé)', 'B (libre)'], 'equipement', array['lunettes'], 30, 'Offre A (100 % Santé) ou B (tarif libre), d''après le devis.'),
  ('montant_total', 'Total TTC', 'montant', '{}'::text[], 'facturation', array['tous'], 40, 'Le total TTC de la vente, lu dans le logiciel.'),
  ('part_secu', 'Part Sécu', 'montant', '{}'::text[], 'facturation', array['tous'], 50, 'La part de la Sécurité sociale, lue dans le logiciel ou sur l''accord.'),
  ('part_mutuelle', 'Part mutuelle', 'montant', '{}'::text[], 'facturation', array['tous'], 60, 'La part de la mutuelle, lue sur l''accord ou dans le logiciel.'),
  ('reste_a_charge', 'Reste à charge', 'montant', '{}'::text[], 'facturation', array['tous'], 70, 'Ce que le client paie lui-même, lu dans le logiciel.'),
  ('monture', 'Monture', 'texte', '{}'::text[], 'equipement', array['lunettes'], 80, 'La monture vendue (marque, modèle), lue dans le logiciel.'),
  ('prix_monture', 'Prix monture', 'montant', '{}'::text[], 'equipement', array['lunettes'], 90, 'Le prix de vente de la monture, lu dans le logiciel.'),
  ('verres', 'Verres', 'texte', '{}'::text[], 'equipement', array['lunettes'], 100, 'Les verres vendus, lus dans le logiciel.'),
  ('transition', 'Transition', 'choix', array['Oui', 'Non'], 'equipement', array['lunettes'], 110, 'Oui si les verres sont photochromiques (Transitions).'),
  ('couleur', 'Couleur', 'texte', '{}'::text[], 'equipement', array['lunettes'], 120, 'La teinte des verres photochromiques.'),
  ('numero_vente', 'N° de vente du logiciel', 'texte', '{}'::text[], 'facturation', array['tous'], 130, 'Le numéro de la vente dans le logiciel de l''opticien. Jamais le numéro de facture ni celui de la prise en charge.'),
  ('numero_facture', 'N° de facture', 'texte', '{}'::text[], 'facturation', array['tous'], 140, 'Le numéro de la facture, lu dans le logiciel une fois la facture faite. Jamais le numéro de vente ni celui de la prise en charge.'),
  ('date_facture', 'Date de facture', 'date', '{}'::text[], 'facturation', array['tous'], 150, 'La date de la facture, lue dans le logiciel.'),
  ('numero_commande', 'N° de commande', 'texte', '{}'::text[], 'commande', array['tous'], 160, 'Le numéro de la commande chez le fournisseur.'),
  ('fournisseur', 'Fournisseur', 'texte', '{}'::text[], 'commande', array['tous'], 170, 'Le verrier ou le fournisseur de lentilles chez qui la commande est passée.'),
  ('date_commande', 'Date de commande', 'date', '{}'::text[], 'commande', array['tous'], 180, 'La date à laquelle la commande a été passée.'),
  ('date_livraison', 'Date de livraison prévue', 'date', '{}'::text[], 'commande', array['tous'], 190, 'La date de livraison annoncée par le fournisseur.'),
  ('statut_commande', 'Statut de la commande', 'choix', array['À commander', 'Commandée', 'Reçue', 'Annulée'], 'commande', array['tous'], 200, 'Où en est la commande. « À commander » tant qu''elle n''est pas passée.'),
  ('date_accord', 'Date de l''accord', 'date', '{}'::text[], 'prise_en_charge', array['tous'], 210, 'La date de l''accord de prise en charge, lue sur l''accord.'),
  ('montant_accorde', 'Montant accordé', 'montant', '{}'::text[], 'prise_en_charge', array['tous'], 220, 'Le montant accordé par la mutuelle, lu sur l''accord.'),
  ('date_validite', 'Date de validité', 'date', '{}'::text[], 'prise_en_charge', array['tous'], 230, 'La date de fin de validité de l''accord, lue sur l''accord.'),
  ('plateforme', 'Plateforme', 'texte', '{}'::text[], 'prise_en_charge', array['tous'], 240, 'La plateforme de tiers payant utilisée pour la demande (Almerys, Viamedis…).'),
  ('lentilles', 'Lentilles (produit)', 'texte', '{}'::text[], 'equipement', array['lentilles'], 250, 'Le nom des lentilles vendues, lu dans le logiciel.'),
  ('quantite_boites', 'Quantité (boîtes)', 'nombre', '{}'::text[], 'equipement', array['lentilles'], 260, 'Le nombre de boîtes vendues.'),
  ('prix_unitaire', 'Prix unitaire', 'montant', '{}'::text[], 'equipement', array['lentilles'], 270, 'Le prix d''une boîte, lu dans le logiciel.'),
  ('verre_droit', 'Verre droit', 'texte', '{}'::text[], 'equipement', array['lunettes'], 280, 'Le verre droit vendu (référence, indice, traitements), lu dans le logiciel.'),
  ('verre_gauche', 'Verre gauche', 'texte', '{}'::text[], 'equipement', array['lunettes'], 290, 'Le verre gauche vendu (référence, indice, traitements), lu dans le logiciel.'),
  ('prix_verres', 'Prix des verres', 'montant', '{}'::text[], 'equipement', array['lunettes'], 300, 'Le prix de vente des deux verres, lu dans le logiciel.')
on conflict (cle) do nothing;
