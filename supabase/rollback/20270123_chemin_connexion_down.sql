-- Retour arrière de 20270123_chemin_connexion.sql : retire le champ « Chemin de connexion » des quatre genres et la
-- réponse posée par la migration dans la carte de Korelio (seulement si elle n'a pas été changée depuis). Les autres
-- réponses de la carte restent telles quelles ; la carte elle-même est gardée. Le robot revient alors à l'adresse
-- enregistrée pour tous les sites (réponse absente = comportement d'avant).
-- Attention : les réponses « Chemin de connexion » données depuis dans « La norme » pour d'autres fiches restent dans
-- leurs réponses (sans le champ, elles ne s'affichent plus ; le robot les lirait encore).
delete from public.champs_norme where cle = 'chemin_connexion' and genre in ('plateforme', 'mutuelle', 'verrier', 'autre');

update public.cartes_catalogue
set reponses = reponses - 'chemin_connexion', confirmes = array_remove(confirmes, 'chemin_connexion'), updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3'
  and reponses->>'chemin_connexion' = 'Passer par une recherche Google';
