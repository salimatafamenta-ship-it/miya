-- La norme (Former Miya) : les champs de chaque genre de fiche, réglables par la créatrice, et les fiches des
-- logiciels, verriers et autres sites (les plateformes et mutuelles gardent leurs tables et leurs cartes).
-- Ajouts seulement : aucune donnée existante n'est modifiée. Les réponses des plateformes / mutuelles restent
-- dans cartes_catalogue.reponses, sous la clé du champ.

create table if not exists public.champs_norme (
  id uuid primary key default gen_random_uuid(),
  genre text not null check (genre in ('logiciel', 'plateforme', 'mutuelle', 'verrier', 'autre')),
  cle text not null check (cle ~ '^[a-z0-9_]{1,60}$'),
  nom text not null check (length(nom) between 1 and 120),
  question text not null default '' check (length(question) <= 300),
  type text not null default 'texte' check (type in ('texte', 'choix', 'oui_non', 'etapes', 'carnet')),
  options text[] not null default '{}',
  plusieurs boolean not null default false,
  -- tous : règle générale, l'opticien ne voit pas la question ; defaut : réponse de la norme, modifiable par
  -- l'opticien ; opticien : pas de réponse dans la norme, l'opticien répond.
  qui text not null default 'defaut' check (qui in ('tous', 'defaut', 'opticien')),
  -- Fiches concernées : vide = toutes les fiches du genre ; sinon la liste (ex. « p:<uuid> », « f:<uuid> »).
  fiches text[] not null default '{}',
  ordre integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (genre, cle)
);

create table if not exists public.fiches_norme (
  id uuid primary key default gen_random_uuid(),
  genre text not null check (genre in ('logiciel', 'verrier', 'autre')),
  nom text not null check (length(nom) between 1 and 120),
  reponses jsonb not null default '{}'::jsonb,
  publie boolean not null default false,
  updated_at timestamptz not null default now()
);
create unique index if not exists fiches_norme_nom_idx on public.fiches_norme (genre, lower(nom));

-- Lecture : tout magasin connecté lit les champs et les fiches publiées. Écriture : serveur seulement (créatrice).
alter table public.champs_norme enable row level security;
alter table public.fiches_norme enable row level security;
drop policy if exists champs_norme_lecture on public.champs_norme;
create policy champs_norme_lecture on public.champs_norme for select to authenticated using (true);
drop policy if exists fiches_norme_lecture on public.fiches_norme;
create policy fiches_norme_lecture on public.fiches_norme for select to authenticated using (publie);
grant select on public.champs_norme, public.fiches_norme to authenticated;

-- Champs de départ : ceux qui existent déjà dans Miya (mêmes clés, mêmes listes), en « par défaut » comme aujourd'hui.
insert into public.champs_norme (genre, cle, nom, question, type, options, qui, ordre)
select g, v.cle, v.nom, v.question, v.type, v.options, v.qui, v.ordre
from unnest(array['plateforme', 'mutuelle']) g, (values
  ('canal', 'Prise en charge', 'Comment se fait la prise en charge ?', 'choix', array['Sur son site (portail)', 'Depuis mon logiciel (PEC électronique)', 'Par email', 'Je ne l''utilise pas'], 'defaut', 10),
  ('email_pec', 'Adresse e-mail des prises en charge', 'Si la prise en charge se fait par e-mail', 'texte', '{}'::text[], 'defaut', 20),
  ('pieces', 'Pièces à joindre', 'Quelles pièces faut-il joindre ?', 'texte', '{}'::text[], 'defaut', 30),
  ('simulation', 'Simulation', 'Simulation (devis) d''abord sur la plateforme ?', 'choix', array['Oui, toujours', 'Non', 'Seulement si je n''ai pas le tableau de garanties'], 'defaut', 40),
  ('verriers_imposes', 'Verriers imposés', 'Verriers ou marques imposés par ce réseau ?', 'texte', '{}'::text[], 'defaut', 50),
  ('reglement', 'Facturation', 'Comment le magasin est payé de la part mutuelle ?', 'choix', array['Automatiquement après télétransmission', 'En déposant la facture sur le portail', 'En envoyant la facture par email', 'Autre'], 'defaut', 60),
  ('facturation', 'Après la facture', 'Que faut-il envoyer après la facture, et comment ?', 'texte', '{}'::text[], 'defaut', 70),
  ('habitudes', 'Refus et cas particuliers', 'À remplir au fil de l''eau', 'carnet', '{}'::text[], 'defaut', 80)
) as v(cle, nom, question, type, options, qui, ordre)
on conflict (genre, cle) do nothing;

insert into public.champs_norme (genre, cle, nom, question, type, options, qui, ordre) values
  ('verrier', 'canal', 'Façon de commander', 'Comment commandez-vous chez ce verrier ?', 'choix', array['Depuis mon logiciel (EDI)', 'Sur leur site', 'Par email', 'Par téléphone / commercial', 'Je ne commande pas chez eux'], 'opticien', 10),
  ('verrier', 'compte', 'N° de compte client', 'N° de compte client chez ce verrier', 'texte', '{}', 'opticien', 20),
  ('verrier', 'prix', 'Grille tarifaire', 'Grille de prix négociée ou remise habituelle ?', 'texte', '{}', 'opticien', 30),
  ('verrier', 'controle_facture', 'Contrôle des factures', 'Contrôler leurs factures avec vos commandes ?', 'oui_non', '{}', 'opticien', 40),
  ('verrier', 'habitudes', 'Refus et cas particuliers', 'À remplir au fil de l''eau', 'carnet', '{}', 'defaut', 50)
on conflict (genre, cle) do nothing;

-- Fiches de départ : les logiciels et les verriers que Miya connaît déjà par leur nom (aucune réponse reprise).
insert into public.fiches_norme (genre, nom)
select 'logiciel', n from unnest(array['MyEasy', 'Cosium', 'Optimum', 'Winoptic']) n
union all
select 'verrier', n from unnest(array['Essilor', 'Novacel', 'Hoya', 'Zeiss', 'BBGR', 'Optieyes / OMZ', 'Ophtalmic', 'Mega Optic', 'Shamir', 'Rodenstock',
  'Nikon', 'Digital Vision', 'Mont Royal', 'Hephilens']) n
on conflict do nothing;
