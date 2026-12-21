-- Formulaires réglés par la créatrice dans son espace (« Former Miya » › « Formulaires »).
-- Une ligne par formulaire (« inscription » aujourd'hui) : la version publiée (celle que voient les opticiens),
-- le brouillon de la créatrice et la version précédente (pour « Revenir à la version précédente »).
-- Ajout seulement : aucune table existante n'est modifiée, aucune donnée n'est touchée.
-- Sécurité : RLS activée SANS aucune règle. Seul le serveur (clé de service) lit et écrit ; les opticiens
-- reçoivent la version publiée par le serveur, jamais directement.

create table if not exists public.formulaires (
  cle text primary key check (cle ~ '^[a-z0-9_-]{1,40}$'),
  publie jsonb not null default '{}'::jsonb,
  brouillon jsonb not null default '{}'::jsonb,
  precedent jsonb,
  publie_le timestamptz,
  precedent_le timestamptz,
  modifie_le timestamptz not null default now(),
  created_at timestamptz not null default now()
);

comment on table public.formulaires is
  'Réglages des formulaires par la créatrice (titres, ordre, choix, questions ajoutées). Lu et écrit par le serveur seulement.';
comment on column public.formulaires.publie is 'Version publiée : celle que les opticiens voient.';
comment on column public.formulaires.brouillon is 'Brouillon de la créatrice, enregistré à chaque geste.';
comment on column public.formulaires.precedent is 'Version publiée avant la dernière publication (« Revenir à la version précédente »).';

alter table public.formulaires enable row level security;
revoke all on public.formulaires from anon, authenticated;
