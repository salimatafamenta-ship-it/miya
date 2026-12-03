-- Supprimer un site ne doit jamais supprimer une tâche de Miya : la tâche perd seulement son site
alter table public.savoir_faire drop constraint savoir_faire_acces_id_fkey;
alter table public.savoir_faire add constraint savoir_faire_acces_id_fkey
  foreign key (acces_id) references public.acces(id) on delete set null;
