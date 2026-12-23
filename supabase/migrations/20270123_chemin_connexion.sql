-- « Chemin de connexion » (23/12) : comment Miya arrive sur la page de connexion d'un site. Sur Korelio, ouvrir
-- directement l'adresse enregistrée fait apparaître un contrôle « Je ne suis pas un robot » ; en passant par une
-- recherche Google puis le résultat officiel, la connexion marche. Le robot lit ce réglage (lib/robot-chemin-connexion.ts).
-- Règle générale de la créatrice (qui = 'tous') : un magasin ne règle rien. Réponse vide = « Ouvrir l'adresse
-- enregistrée », exactement comme avant.
-- Strictement additif : un nouveau champ pour les genres plateforme, mutuelle, verrier et autre (rubrique « Connexion »,
-- près de « Chemin jusqu'à l'optique »), et une nouvelle clé dans la carte de Korelio, fusionnée avec ses réponses
-- existantes (aucune autre clé n'est touchée). La réponse est rangée comme celles écrites depuis « La norme » : le
-- libellé du choix, dans reponses.chemin_connexion.

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select g.genre, 'chemin_connexion', 'Chemin de connexion', 'Comment Miya arrive-t-elle sur la page de connexion ?', 'choix',
  array['Ouvrir l''adresse enregistrée', 'Passer par une recherche Google', 'Passer par la page d''accueil du site'], false, 'tous', true,
  -- rangé près de « Chemin jusqu'à l'optique » (même rubrique) quand le genre l'a ; sinon en tête de la rubrique Connexion
  coalesce((select ordre from public.champs_norme where genre = g.genre and cle = 'chemin_optique'), g.ordre),
  coalesce((select nullif(onglet, '') from public.champs_norme where genre = g.genre and cle = 'chemin_optique'), 'Connexion')
from (values ('plateforme', 7), ('mutuelle', 17), ('verrier', 5), ('autre', 30)) as g(genre, ordre)
where not exists (select 1 from public.champs_norme where genre = g.genre and cle = 'chemin_connexion');

-- Korelio (plateforme du catalogue commun) : passer par une recherche Google. Réponse fusionnée, et confirmée (demande de
-- l'opticienne, 23/12). Une réponse déjà donnée dans « La norme » n'est pas remplacée.
update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('chemin_connexion', 'Passer par une recherche Google'),
  confirmes = case when 'chemin_connexion' = any(confirmes) then confirmes else array_append(confirmes, 'chemin_connexion') end,
  updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and coalesce(reponses->>'chemin_connexion', '') = '';

-- Carte absente : elle est créée avec cette seule réponse
insert into public.cartes_catalogue (plateforme_id, reponses, confirmes)
select '8f039bd8-4860-4887-8a08-fde4604f47d3', jsonb_build_object('chemin_connexion', 'Passer par une recherche Google'),
  array['chemin_connexion']
where exists (select 1 from public.plateformes_tp where id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and owner_id is null)
  and not exists (select 1 from public.cartes_catalogue where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3');
