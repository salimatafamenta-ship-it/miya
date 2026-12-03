-- Logiciel à deux écrans de connexion (ex. MyEasy) : 1 = interface magasin, 2 = interface utilisateur
alter table public.acces add column if not exists interface smallint check (interface in (1, 2));
grant select (interface), insert (interface), update (interface) on public.acces to authenticated;
