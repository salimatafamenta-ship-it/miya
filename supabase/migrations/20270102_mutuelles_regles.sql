-- Mutuelles, plateformes de tiers payant et règles communes (Lot 1).
-- Strictement additif : nouvelles tables + 2 colonnes facultatives sur acces. Rien d'existant n'est modifié ni supprimé.
--
-- Principe :
--   * owner_id NULL  = catalogue / règle COMMUNE, gérée par le créateur de Miya (écritures par le serveur uniquement).
--                      Invisible des magasins tant que « publie » est faux (brouillon à valider par le créateur).
--   * owner_id = magasin = élément propre au magasin (ajout libre dans son espace).
--   * Une règle d'un magasin avec origine_id = règle commune est SA VERSION de cette règle (adaptée ou désactivée) :
--     elle gagne toujours. base_version retient la version commune adaptée : si le créateur change la règle commune,
--     le magasin est prévenu (version commune > base_version) et peut comparer.

create table if not exists public.plateformes_tp (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  nom text not null check (length(trim(nom)) between 1 and 120),
  url text not null default '',
  domaines text[] not null default '{}',   -- adresses reconnues (ex. viamedis.net) pour relier les accès du magasin
  note text not null default '',
  a_verifier boolean not null default false,
  publie boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists plateformes_tp_nom_commun_idx on public.plateformes_tp (lower(nom)) where owner_id is null;
create unique index if not exists plateformes_tp_nom_magasin_idx on public.plateformes_tp (owner_id, lower(nom)) where owner_id is not null;

create table if not exists public.mutuelles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  nom text not null check (length(trim(nom)) between 1 and 120),
  url text not null default '',
  domaines text[] not null default '{}',   -- adresses reconnues (ex. viamedis.net) pour relier les accès du magasin
  note text not null default '',
  a_verifier boolean not null default false,
  publie boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists mutuelles_nom_commun_idx on public.mutuelles (lower(nom)) where owner_id is null;
create unique index if not exists mutuelles_nom_magasin_idx on public.mutuelles (owner_id, lower(nom)) where owner_id is not null;

-- Quelle(s) plateforme(s) gère(nt) le tiers payant de quelle mutuelle
create table if not exists public.mutuelle_plateformes (
  mutuelle_id uuid not null references public.mutuelles(id) on delete cascade,
  plateforme_id uuid not null references public.plateformes_tp(id) on delete cascade,
  primary key (mutuelle_id, plateforme_id)
);
create index if not exists mutuelle_plateformes_plateforme_idx on public.mutuelle_plateformes (plateforme_id);

create table if not exists public.regles_mutuelles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  origine_id uuid references public.regles_mutuelles(id) on delete set null,
  titre text not null check (length(trim(titre)) between 1 and 160),
  texte text not null default '' check (length(texte) <= 4000),
  categorie text not null default 'general'
    check (categorie in ('general','pec','facturation','documents','delais','navigation')),
  version integer not null default 1,
  base_version integer,
  desactivee boolean not null default false,
  publie boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- une règle commune n'hérite de rien ; un magasin a au plus une version de chaque règle commune
  check (owner_id is not null or origine_id is null)
);
create unique index if not exists regles_mutuelles_version_magasin_idx
  on public.regles_mutuelles (owner_id, origine_id) where origine_id is not null;
create index if not exists regles_mutuelles_owner_idx on public.regles_mutuelles (owner_id);
create index if not exists regles_mutuelles_origine_idx on public.regles_mutuelles (origine_id);

-- Une règle écrite une fois, cochée pour plusieurs mutuelles et/ou plateformes. Aucune cible = toutes.
create table if not exists public.regle_cibles (
  id uuid primary key default gen_random_uuid(),
  regle_id uuid not null references public.regles_mutuelles(id) on delete cascade,
  mutuelle_id uuid references public.mutuelles(id) on delete cascade,
  plateforme_id uuid references public.plateformes_tp(id) on delete cascade,
  check (num_nonnulls(mutuelle_id, plateforme_id) = 1)
);
create unique index if not exists regle_cibles_mutuelle_idx on public.regle_cibles (regle_id, mutuelle_id) where mutuelle_id is not null;
create unique index if not exists regle_cibles_plateforme_idx on public.regle_cibles (regle_id, plateforme_id) where plateforme_id is not null;
create index if not exists regle_cibles_mutuelle_fk_idx on public.regle_cibles (mutuelle_id);
create index if not exists regle_cibles_plateforme_fk_idx on public.regle_cibles (plateforme_id);

-- Le magasin relie ses accès à une plateforme ou au portail d'une mutuelle (facultatif)
alter table public.acces add column if not exists plateforme_id uuid references public.plateformes_tp(id) on delete set null;
alter table public.acces add column if not exists mutuelle_id uuid references public.mutuelles(id) on delete set null;
create index if not exists acces_plateforme_idx on public.acces (plateforme_id) where plateforme_id is not null;
create index if not exists acces_mutuelle_idx on public.acces (mutuelle_id) where mutuelle_id is not null;

-- RLS : lecture du commun PUBLIÉ + de ses propres éléments ; écriture de ses propres éléments seulement.
alter table public.plateformes_tp enable row level security;
alter table public.mutuelles enable row level security;
alter table public.mutuelle_plateformes enable row level security;
alter table public.regles_mutuelles enable row level security;
alter table public.regle_cibles enable row level security;

drop policy if exists plateformes_tp_lecture on public.plateformes_tp;
create policy plateformes_tp_lecture on public.plateformes_tp for select to authenticated
  using ((owner_id is null and publie) or owner_id = (select auth.uid()));
drop policy if exists plateformes_tp_ecriture on public.plateformes_tp;
create policy plateformes_tp_ecriture on public.plateformes_tp for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists mutuelles_lecture on public.mutuelles;
create policy mutuelles_lecture on public.mutuelles for select to authenticated
  using ((owner_id is null and publie) or owner_id = (select auth.uid()));
drop policy if exists mutuelles_ecriture on public.mutuelles;
create policy mutuelles_ecriture on public.mutuelles for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists mutuelle_plateformes_lecture on public.mutuelle_plateformes;
create policy mutuelle_plateformes_lecture on public.mutuelle_plateformes for select to authenticated
  using (exists (select 1 from public.mutuelles m where m.id = mutuelle_id));
drop policy if exists mutuelle_plateformes_ecriture on public.mutuelle_plateformes;
create policy mutuelle_plateformes_ecriture on public.mutuelle_plateformes for all to authenticated
  using (exists (select 1 from public.mutuelles m where m.id = mutuelle_id and m.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.mutuelles m where m.id = mutuelle_id and m.owner_id = (select auth.uid()))
    and exists (select 1 from public.plateformes_tp p where p.id = plateforme_id));

drop policy if exists regles_mutuelles_lecture on public.regles_mutuelles;
create policy regles_mutuelles_lecture on public.regles_mutuelles for select to authenticated
  using ((owner_id is null and publie) or owner_id = (select auth.uid()));
drop policy if exists regles_mutuelles_ecriture on public.regles_mutuelles;
create policy regles_mutuelles_ecriture on public.regles_mutuelles for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists regle_cibles_lecture on public.regle_cibles;
create policy regle_cibles_lecture on public.regle_cibles for select to authenticated
  using (exists (select 1 from public.regles_mutuelles r where r.id = regle_id));
drop policy if exists regle_cibles_ecriture on public.regle_cibles;
create policy regle_cibles_ecriture on public.regle_cibles for all to authenticated
  using (exists (select 1 from public.regles_mutuelles r where r.id = regle_id and r.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.regles_mutuelles r where r.id = regle_id and r.owner_id = (select auth.uid()))
    and (mutuelle_id is null or exists (select 1 from public.mutuelles m where m.id = mutuelle_id))
    and (plateforme_id is null or exists (select 1 from public.plateformes_tp p where p.id = plateforme_id)));

grant select, insert, update, delete on public.plateformes_tp, public.mutuelles, public.mutuelle_plateformes,
  public.regles_mutuelles, public.regle_cibles to authenticated;
