-- Retour arrière de 20270111_formulaires : retire la table des réglages de formulaires.
-- Sans elle, le site affiche les formulaires d'origine (le code lit « réglages vides » si la table manque).
drop table if exists public.formulaires;
