-- Un nouveau départ choisit un état d'entrée du dossier, indépendamment de l'ancien aiguillage.
alter table public.points_depart
  add column if not exists etape_entree text
  check (etape_entree is null or etape_entree in (
    'pec_a_faire', 'attente_document', 'devis', 'commande', 'a_facturer', 'facture'
  ));
