-- Étend le registre existant sans réécrire les ressources ni les savoir-faire.
alter table public.documentation_plateforme
  alter column acces_id drop not null,
  alter column url drop not null,
  add column nature text not null default 'officiel'
    check (nature in ('officiel', 'manuel', 'guide', 'tutoriel', 'catalogue', 'reglementation', 'formation')),
  add column plateforme text check (length(plateforme) <= 120),
  add column famille_metier text check (famille_metier is null or famille_metier in ('connexion', 'clients', 'ordonnances', 'devis',
    'tiers_payant', 'derogations', 'commandes', 'facturation', 'paiements', 'documents', 'stock')),
  add column savoir_faire_id uuid references public.savoir_faire(id) on delete set null,
  add column portee text not null default 'magasin' check (portee in ('magasin', 'generale')),
  add column fichier text,
  add constraint documentation_support check (
    (url is not null and fichier is null) or
    (url is null and fichier is not null and fichier = owner_id::text || '/' || id::text || '.pdf')
  ),
  add constraint documentation_generale_sans_compte
    check (portee <> 'generale' or acces_id is null);

update public.documentation_plateforme d set plateforme = left(a.nom, 120)
from public.acces a where a.id = d.acces_id and a.owner_id = d.owner_id;
alter table public.documentation_plateforme drop constraint documentation_plateforme_acces_id_fkey;
alter table public.documentation_plateforme add constraint documentation_plateforme_acces_id_fkey
  foreign key (acces_id) references public.acces(id) on delete set null;

drop policy documentation_proprietaire on public.documentation_plateforme;
create policy documentation_lecture on public.documentation_plateforme for select to authenticated
using (owner_id = (select auth.uid()) or (portee = 'generale' and (
  savoir_faire_id is null or exists (
    select 1 from public.savoir_faire s where s.id = savoir_faire_id and s.partage and s.publie and s.statut = 'valide'
  )
)));
create policy documentation_insertion on public.documentation_plateforme for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and (portee = 'magasin' or (select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin')
  and (acces_id is null or exists (
    select 1 from public.acces a where a.id = acces_id and a.owner_id = (select auth.uid())
  ))
  and (savoir_faire_id is null or exists (
    select 1 from public.savoir_faire s where s.id = savoir_faire_id and (
      documentation_plateforme.portee = 'magasin'
      or (s.owner_id = (select auth.uid()) and s.partage and s.publie and s.statut = 'valide')
    )
  ))
);
create policy documentation_retrait on public.documentation_plateforme for delete to authenticated
using (owner_id = (select auth.uid()));
revoke update on public.documentation_plateforme from authenticated, anon;

create index documentation_plateforme_nom_idx on public.documentation_plateforme (plateforme);
create index documentation_savoir_faire_idx on public.documentation_plateforme (savoir_faire_id);
create unique index documentation_fichier_idx on public.documentation_plateforme (fichier) where fichier is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bibliotheque-miya', 'bibliotheque-miya', false, 3145728, array['application/pdf']);

create policy bibliotheque_miya_depot on storage.objects for insert to authenticated
with check (
  bucket_id = 'bibliotheque-miya'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy bibliotheque_miya_lecture on storage.objects for select to authenticated
using (bucket_id = 'bibliotheque-miya' and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or exists (select 1 from public.documentation_plateforme d where d.fichier = name)
));
create policy bibliotheque_miya_retrait on storage.objects for delete to authenticated
using (
  bucket_id = 'bibliotheque-miya'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
