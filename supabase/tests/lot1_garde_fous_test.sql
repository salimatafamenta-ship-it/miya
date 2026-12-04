-- Tests des garde-fous du lot 1. À exécuter APRÈS le texte de la migration, dans la même requête :
-- tout se passe dans une seule transaction qui est TOUJOURS annulée à la fin (exception finale),
-- donc aucune donnée réelle n'est modifiée. Les tâches de test sont fictives.
do $$
declare
  r text[] := '{}';
  proprio uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; h uuid;
  n int; n2 int; ok boolean; msg text; j jsonb;
  function_err text;
begin
  select owner_id into proprio from public.savoir_faire limit 1;

  -- T1 : sauvegarde initiale = toutes les tâches
  select count(*) into n from public.savoir_faire_versions where motif = 'Sauvegarde avant le lot 1';
  select count(*) into n2 from public.savoir_faire;
  r := r || format('T1 sauvegarde %s/%s %s', n, n2, case when n = n2 then 'OK' else 'ECHEC' end);

  -- T2 : les vraies tâches passent toutes la vérification (aucun faux refus)
  begin
    update public.savoir_faire set etapes = etapes;
    r := r || 'T2 donnees reelles acceptees OK'::text;
  exception when others then r := r || ('T2 ECHEC ' || sqlerrm); end;

  -- Tâches fictives : a → b → c
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST c', '', '[{"texte":"geste"}]', 'etape', 'ecrit', 'valide', false) returning id into c;
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST b', '', jsonb_build_array(jsonb_build_object('texte','', 'brique', c::text)), 'etape', 'ecrit', 'valide', false) returning id into b;
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST a', '', jsonb_build_array(jsonb_build_object('texte','', 'brique', b::text)), 'manuel', 'ecrit', 'valide', false) returning id into a;
  r := r || 'T3 creation a->b->c OK'::text;

  -- T4 : boucle indirecte c → a refusée
  begin
    update public.savoir_faire set etapes = jsonb_build_array(jsonb_build_object('texte','', 'brique', a::text)) where id = c;
    r := r || 'T4 ECHEC boucle acceptee'::text;
  exception when others then r := r || ('T4 boucle refusee OK : ' || sqlerrm); end;

  -- T5 : auto-référence refusée
  begin
    update public.savoir_faire set etapes = jsonb_build_array(jsonb_build_object('texte','', 'brique', a::text)) where id = a;
    r := r || 'T5 ECHEC auto-reference acceptee'::text;
  exception when others then r := r || ('T5 auto-reference refusee OK'); end;

  -- T6 : référence inexistante refusée
  begin
    update public.savoir_faire set etapes = '[{"texte":"","brique":"00000000-0000-0000-0000-000000000000"}]' where id = a;
    r := r || 'T6 ECHEC reference manquante acceptee'::text;
  exception when others then r := r || ('T6 reference manquante refusee OK'); end;

  -- T7 : profondeur. a→b→c = 2 niveaux. On empile d→e→f→g→h au-dessus de c pour dépasser 6.
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST d', '', '[{"texte":"x"}]', 'etape', 'ecrit', 'valide', false) returning id into d;
  update public.savoir_faire set etapes = jsonb_build_array(jsonb_build_object('texte','', 'brique', d::text)) where id = c; -- a→b→c→d : 3
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST e', '', jsonb_build_array(jsonb_build_object('texte','', 'brique', a::text)), 'etape', 'ecrit', 'valide', false) returning id into e; -- 4
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST f', '', jsonb_build_array(jsonb_build_object('texte','', 'brique', e::text)), 'etape', 'ecrit', 'valide', false) returning id into f; -- 5
  insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
  values (proprio, 'TEST g', '', jsonb_build_array(jsonb_build_object('texte','', 'brique', f::text)), 'etape', 'ecrit', 'valide', false) returning id into g; -- 6 : autorisé
  r := r || 'T7a 6 niveaux acceptes OK'::text;
  begin
    insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
    values (proprio, 'TEST h', '', jsonb_build_array(jsonb_build_object('texte','', 'brique', g::text)), 'manuel', 'ecrit', 'valide', false) returning id into h;
    r := r || 'T7b ECHEC 7 niveaux acceptes'::text;
  exception when others then r := r || ('T7b 7 niveaux refuses OK : ' || sqlerrm); end;
  -- …et par le bas : ajouter un niveau sous d (le plus profond) est aussi refusé
  begin
    insert into public.savoir_faire (owner_id, titre, procedure, etapes, declencheur, origine, statut, partage)
    values (proprio, 'TEST feuille', '', '[{"texte":"y"}]', 'etape', 'ecrit', 'valide', false) returning id into h;
    update public.savoir_faire set etapes = jsonb_build_array(jsonb_build_object('texte','', 'brique', h::text)) where id = d;
    r := r || 'T7c ECHEC 7 niveaux par le bas acceptes'::text;
  exception when others then r := r || ('T7c 7 niveaux par le bas refuses OK'); end;

  -- T8 : suppression d'une mini-tâche utilisée refusée, puis possible une fois libérée
  begin
    delete from public.savoir_faire where id = b;
    r := r || 'T8a ECHEC suppression acceptee'::text;
  exception when others then r := r || ('T8a suppression refusee OK : ' || sqlerrm); end;
  select count(*) into n from public.savoir_faire where id = b;
  r := r || format('T8b mini-tache toujours la : %s', case when n = 1 then 'OK' else 'ECHEC' end);

  -- T9 : versions — une modification d'étapes crée une version, une suppression aussi
  select count(*) into n from public.savoir_faire_versions where savoir_faire_id = g;
  update public.savoir_faire set titre = 'TEST g modifiee' where id = g;
  select count(*) into n2 from public.savoir_faire_versions where savoir_faire_id = g;
  r := r || format('T9a version creee a la modification %s', case when n2 = n + 1 then 'OK' else 'ECHEC' end);
  update public.savoir_faire set publie = not coalesce(publie, false) where id = g;
  select count(*) into n from public.savoir_faire_versions where savoir_faire_id = g;
  r := r || format('T9b pas de version pour publier/retirer %s', case when n = n2 then 'OK' else 'ECHEC' end);
  delete from public.savoir_faire where id = g; -- g n'est utilisée par personne
  select count(*) into n from public.savoir_faire_versions where savoir_faire_id = g and motif = 'Avant suppression';
  r := r || format('T9c version gardee a la suppression %s', case when n = 1 then 'OK' else 'ECHEC' end);

  -- T10 : horloge — un seul passage par heure d'horloge, et l'heure suivante n'est jamais sautée
  update public.cron_passages set dernier = date_trunc('hour', now()) + interval '1 second' where id = 1;
  j := public.prendre_passage_cron();
  r := r || format('T10a meme heure : %s %s', j->>'passage', case when (j->>'passage')::boolean = false then 'OK' else 'ECHEC' end);
  update public.cron_passages set dernier = date_trunc('hour', now()) - interval '1 second' where id = 1;
  j := public.prendre_passage_cron();
  r := r || format('T10b heure suivante meme 1 s apres : %s %s', j->>'passage', case when (j->>'passage')::boolean then 'OK' else 'ECHEC' end);
  j := public.prendre_passage_cron();
  r := r || format('T10c deuxieme appel : %s %s', j->>'passage', case when (j->>'passage')::boolean = false then 'OK' else 'ECHEC' end);

  -- T11 : mode réel par l'API directe, sans abonnement actif, refusé (compte non créateur simulé)
  if exists (select 1 from public.abonnements where statut <> 'actif') then
    update public.magasins set mode_demo = true where owner_id = (select owner_id from public.abonnements where statut <> 'actif' limit 1);
    perform set_config('request.jwt.claims', json_build_object('sub', (select owner_id from public.abonnements where statut <> 'actif' limit 1), 'role', 'authenticated', 'app_metadata', json_build_object())::text, true);
    begin
      update public.magasins set mode_demo = false where owner_id = (select owner_id from public.abonnements where statut <> 'actif' limit 1);
      r := r || 'T11 ECHEC mode reel accepte'::text;
    exception when others then r := r || ('T11 mode reel refuse OK'); end;
    -- Le compte créateur garde le droit (règle existante)
    perform set_config('request.jwt.claims', json_build_object('sub', (select owner_id from public.abonnements where statut <> 'actif' limit 1), 'role', 'authenticated', 'app_metadata', json_build_object('role','admin'))::text, true);
    begin
      update public.magasins set mode_demo = false where owner_id = (select owner_id from public.abonnements where statut <> 'actif' limit 1);
      r := r || 'T11b createur garde le droit OK'::text;
    exception when others then r := r || ('T11b ECHEC ' || sqlerrm); end;
    perform set_config('request.jwt.claims', '', true);
  else
    r := r || 'T11 non teste (aucun abonnement non actif)'::text;
  end if;

  raise exception 'RESULTATS_ANNULES %', array_to_string(r, E'\n');
end $$;
