-- Mini-tâches : une tâche de Miya peut servir d'étape dans d'autres tâches (declencheur « etape »)
alter table public.savoir_faire drop constraint savoir_faire_declencheur_check;
alter table public.savoir_faire add constraint savoir_faire_declencheur_check
  check (declencheur = any (array['manuel','pec','devis','facturer','ra','etape']));
