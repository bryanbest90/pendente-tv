-- DIAGNÓSTICO DAS ABAS — mede, não conserta.
--
-- A regra do Bryan (11/12/2026): "se a aba estiver habilitada para o
-- usuário, ele tem acesso a TUDO, menos a importar dados".
--
-- Por que existe: a `em_rua` passou uma semana legível só por quem
-- tem Importar, e ninguém viu, porque o banco não recusa — devolve a
-- lista vazia. O `em_rua_ler.sql` consertou aquela; este arquivo
-- procura o MESMO defeito em tudo o que o site usa, de uma vez:
--
--   LEITURA  lê cada tabela e view do site vestindo a conta procurada
--            (o Walber tem todas as abas, menos Importar e Admin — é
--            a conta certa para isso). O que vier vazio ou recusado é
--            lido de novo como uma conta com Importar, para separar
--            "está vazio mesmo" de "só o Importar lê".
--   GRAVACAO lista as regras VIVAS de quem pode gravar em cada tabela
--            que o site grava (nota, itinerário, equipe, análise...).
--   ROTINA   cada rotina do banco que o site chama: quem pode chamar
--            e qual caixinha ela pede por dentro.
--   ARQUIVO  as regras das pastas de fotos (Análise e CONVIAS).
--
-- O QUE ELE DEIXA NO BANCO: uma função, `diag_abas(text)`, fechada
-- para todo mundo menos o dono e a chave de serviço. Não toca em
-- tabela, view nem regra, e não grava nada. Para tirar:
--   DROP FUNCTION diag_abas(text);
--
-- COMO USAR: colar INTEIRO no SQL Editor do Supabase, rodar e mandar
-- de volta o resultado inteiro (é comprido, umas 150 linhas). Pode
-- levar meio minuto: ele abre cada view pesada da Produção e do IDG.

CREATE OR REPLACE FUNCTION diag_abas(p_quem text DEFAULT 'walber') RETURNS TABLE (linha text)
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
DECLARE
  -- tudo o que o site LÊ (src/App.jsx e src/convias.js), com a aba que usa
  fontes text[] := ARRAY[
    'pendente_os|Pendente', 'pendente_meta|Pendente', 'pendente_historico|Pendente', 'pendente_auditoria|Pendente',
    'os_nota|Pendente', 'os_entrada|Pendente', 'v_os_entrada|Pendente', 'v_entrada_serie|Pendente',
    'pendente_diario_os|Carteira', 'em_rua|Carteira', 'execucao|Carteira', 'v_tss_familia|Carteira',
    'os_desfecho|Etiquetas', 'desfecho_tipo|Etiquetas', 'v_execucao_final|Etiquetas',
    'v_pendente_mapa|Mapa', 'coord_rua|Mapa', 'coord_manual|Mapa',
    'v_producao_dia|Produção', 'v_producao_detalhe|Produção', 'v_producao_periodo|Produção',
    'v_producao_sumiram|Produção', 'v_producao_fora_carteira|Produção', 'v_execucao_serie|Produção',
    'v_carteira_movimento|Produção', 'v_carteira_foto|Produção', 'v_lider_frente|Produção', 'v_lider_frente_dia|Produção',
    'equipe|Itinerário', 'canteiro|Itinerário', 'tss_tipo|Itinerário', 'itinerario|Itinerário',
    'v_idg_seguro|IDG', 'isap_tss|IDG',
    'analise_pedido|Análise', 'analise_foto|Análise', 'analise_veredito|Análise', 'v_analise_andamento|Análise',
    'v_convias_caso|CONVIAS', 'v_convias_os|CONVIAS', 'v_convias_linha_tempo|CONVIAS', 'convias_etapa|CONVIAS',
    'convias_foto|CONVIAS', 'convias_os_movida|CONVIAS', 'convias_nota_modelo|CONVIAS', 'convias_relatorio|CONVIAS',
    'convias_relatorio_foto|CONVIAS', 'convias_ordem|CONVIAS', 'convias_coleta|CONVIAS', 'convias_varredura|CONVIAS',
    'ligacao|Cadastro', 'ligacao_rua|Cadastro', 'v_ligacao_rua|Cadastro',
    'perfis|Admin', 'convite|Admin'];
  -- as tabelas em que o site GRAVA
  grava text[] := ARRAY['os_nota', 'coord_manual', 'os_desfecho', 'tss_tipo', 'equipe', 'canteiro', 'itinerario',
    'analise_pedido', 'analise_foto', 'analise_veredito',
    'convias_etapa', 'convias_foto', 'convias_os_movida', 'convias_nota_modelo', 'convias_relatorio',
    'convias_relatorio_foto', 'convias_ordem', 'convias_config',
    'em_rua', 'execucao', 'pendente_os', 'pendente_meta', 'perfis', 'convite'];
  -- as rotinas que o site CHAMA
  rotinas text[] := ARRAY['historico_do_ponto', 'buscar_executados', 'escala_pistas', 'idg_periodo', 'convias_enfileirar',
    'conferir_lote', 'pendente_trocar', 'limpar_pendente', 'limpar_em_rua', 'limpar_execucao', 'registrar_auditoria'];
  -- as funções que servem de trava
  travas text[] := ARRAY['conta_liberada', 'grava_operacao', 'sou_importador', 'tem_convias', 'tem_analise', 'eh_admin'];
  padrao text := '(sou_importador|conta_liberada|grava_operacao|tem_convias|tem_analise|eh_admin|analise_admin|pode_[a-z_]+)';
  uid_a uuid; uid_b uuid; nome_a text; caixas_a text; caixas_b text;
  n int := array_length(fontes, 1);
  res_a text[] := array_fill(NULL::text, ARRAY[array_length(fontes, 1)]);
  res_b text[] := array_fill(NULL::text, ARRAY[array_length(fontes, 1)]);
  i int; t text; aba text; qtd bigint; bons int := 0; r RECORD;
BEGIN
  -- ── As duas contas ──────────────────────────────────────────────
  SELECT p.id, COALESCE(NULLIF(btrim(p.nome), ''), split_part(p.email, '@', 1), '(sem nome)'),
         COALESCE((SELECT string_agg(e.key, ', ' ORDER BY e.key) FROM jsonb_each(to_jsonb(p)) e
                    WHERE (e.key LIKE 'pode\_%' OR e.key IN ('admin', 'analise_admin')) AND e.value = 'true'::jsonb), 'NENHUMA')
    INTO uid_a, nome_a, caixas_a
    FROM perfis p
   WHERE p.nome ILIKE '%' || p_quem || '%' OR p.email ILIKE '%' || p_quem || '%'
   ORDER BY p.criado_em LIMIT 1;
  IF uid_a IS NULL THEN
    linha := 'ERRO    não achei conta com "' || p_quem || '" no nome nem no e-mail — troque o texto da última linha do arquivo';
    RETURN NEXT; RETURN;
  END IF;
  SELECT p.id,
         (SELECT string_agg(e.key, ', ' ORDER BY e.key) FROM jsonb_each(to_jsonb(p)) e
           WHERE (e.key LIKE 'pode\_%' OR e.key IN ('admin', 'analise_admin')) AND e.value = 'true'::jsonb)
    INTO uid_b, caixas_b
    FROM perfis p WHERE p.pode_importar AND p.id <> uid_a ORDER BY p.admin DESC, p.criado_em LIMIT 1;

  linha := 'CONTA   PROCURADA  ' || nome_a || ' — caixinhas: ' || caixas_a; RETURN NEXT;
  linha := 'CONTA   COMPARACAO (com Importar) — caixinhas: ' || COALESCE(caixas_b, 'NÃO HÁ conta com Importar para comparar'); RETURN NEXT;

  -- ── LEITURA, vestindo a conta procurada ─────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid_a::text, true);
  SET LOCAL ROLE authenticated;
  FOR i IN 1 .. n LOOP
    t := split_part(fontes[i], '|', 1);
    BEGIN
      EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I LIMIT 1) q', t) INTO qtd;
      res_a[i] := CASE WHEN qtd > 0 THEN 'ok' ELSE 'VAZIO' END;
    EXCEPTION WHEN OTHERS THEN
      res_a[i] := 'RECUSADO ' || SQLSTATE || ' ' || left(SQLERRM, 90);
    END;
  END LOOP;
  RESET ROLE;

  -- só o que veio vazio ou recusado é lido de novo, como a conta com Importar
  IF uid_b IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid_b::text, true);
    SET LOCAL ROLE authenticated;
    FOR i IN 1 .. n LOOP
      CONTINUE WHEN res_a[i] = 'ok';
      t := split_part(fontes[i], '|', 1);
      BEGIN
        EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I LIMIT 1) q', t) INTO qtd;
        res_b[i] := CASE WHEN qtd > 0 THEN 'LÊ' ELSE 'vazio também' END;
      EXCEPTION WHEN OTHERS THEN
        res_b[i] := 'recusado também (' || SQLSTATE || ')';
      END;
    END LOOP;
    RESET ROLE;
  END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  FOR i IN 1 .. n LOOP
    t := split_part(fontes[i], '|', 1); aba := split_part(fontes[i], '|', 2);
    IF res_a[i] = 'ok' THEN bons := bons + 1; CONTINUE; END IF;
    linha := 'LEITURA ' || rpad(t, 26) || ' (' || aba || ') → ' || nome_a || ': ' || res_a[i]
             || ' · conta com Importar: ' || COALESCE(res_b[i], '?')
             || CASE WHEN res_b[i] = 'LÊ' THEN '   ← DIFERENÇA' ELSE '' END;
    RETURN NEXT;
  END LOOP;
  linha := 'LEITURA ' || bons || ' de ' || n || ' fontes: ' || nome_a || ' lê normalmente (não listadas)';
  RETURN NEXT;

  -- ── GRAVAÇÃO: as regras vivas de quem grava ─────────────────────
  RETURN QUERY
  SELECT 'GRAVA   ' || c.relname || ': conta logada tem permissão de'
         || CASE WHEN has_table_privilege('authenticated', c.oid, 'INSERT') THEN ' criar' ELSE '' END
         || CASE WHEN has_table_privilege('authenticated', c.oid, 'UPDATE') THEN ' mudar' ELSE '' END
         || CASE WHEN has_table_privilege('authenticated', c.oid, 'DELETE') THEN ' apagar' ELSE '' END
         || CASE WHEN NOT (has_table_privilege('authenticated', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'UPDATE')
                           OR has_table_privilege('authenticated', c.oid, 'DELETE')) THEN ' NADA' ELSE '' END
         || CASE WHEN c.relrowsecurity THEN '' ELSE ' · REGRAS POR LINHA DESLIGADAS' END
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY (grava)
   ORDER BY c.relname;

  RETURN QUERY
  SELECT 'REGRA   ' || p.tablename || ' | ' || p.policyname || ' | ' || p.cmd || ' | para ' || array_to_string(p.roles, ',')
         || ' | quando: ' || COALESCE(regexp_replace(p.qual, '\s+', ' ', 'g'), '(sempre)')
         || CASE WHEN p.with_check IS NOT NULL AND p.with_check IS DISTINCT FROM p.qual
                 THEN ' | ao gravar: ' || regexp_replace(p.with_check, '\s+', ' ', 'g') ELSE '' END
    FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.tablename = ANY (grava) AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     AND p.roles && ARRAY['authenticated', 'public']::name[]
   ORDER BY p.tablename, p.policyname;

  -- ── As views: qual trava cada uma tem por dentro ────────────────
  RETURN QUERY
  SELECT 'VIEW    ' || c.relname || ' — pede: '
         || COALESCE((SELECT string_agg(DISTINCT m[1], ', ') FROM regexp_matches(pg_get_viewdef(c.oid, true), padrao, 'g') m), 'nada por dentro')
         || CASE WHEN c.reloptions IS NOT NULL THEN ' · ' || array_to_string(c.reloptions, ', ') ELSE ' · roda como dona' END
         || CASE WHEN has_table_privilege('authenticated', c.oid, 'SELECT') THEN '' ELSE ' · CONTA LOGADA SEM PERMISSÃO DE LER' END
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relkind = 'v'
     AND c.relname IN (SELECT split_part(f, '|', 1) FROM unnest(fontes) f)
   ORDER BY c.relname;

  -- ── As rotinas que o site chama ─────────────────────────────────
  RETURN QUERY
  SELECT 'ROTINA  ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') — conta logada '
         || CASE WHEN has_function_privilege('authenticated', p.oid, 'EXECUTE') THEN 'pode chamar' ELSE 'NÃO pode chamar' END
         || ' · pede por dentro: '
         || COALESCE((SELECT string_agg(DISTINCT m[1], ', ') FROM regexp_matches(p.prosrc, padrao, 'g') m), 'nada')
         || CASE WHEN p.prosecdef THEN ' · roda como dona' ELSE ' · roda como quem chama' END
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname = ANY (rotinas)
   ORDER BY p.proname;
  RETURN QUERY
  SELECT 'ROTINA  ' || x || ' NÃO EXISTE no banco'
    FROM unnest(rotinas) x
   WHERE NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
                      WHERE ns.nspname = 'public' AND p.proname = x)
   ORDER BY 1;

  -- ── As travas, por extenso ──────────────────────────────────────
  RETURN QUERY
  SELECT 'TRAVA   ' || p.proname || '() = ' || regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname = ANY (travas)
   ORDER BY p.proname;

  -- ── As pastas de fotos ──────────────────────────────────────────
  BEGIN
    FOR r IN SELECT p.policyname, p.cmd, p.roles, p.qual, p.with_check
               FROM pg_policies p WHERE p.schemaname = 'storage' AND p.tablename = 'objects' ORDER BY p.policyname LOOP
      linha := 'ARQUIVO ' || r.policyname || ' | ' || r.cmd || ' | para ' || array_to_string(r.roles, ',')
               || ' | quando: ' || COALESCE(regexp_replace(r.qual, '\s+', ' ', 'g'), '(sempre)')
               || CASE WHEN r.with_check IS NOT NULL AND r.with_check IS DISTINCT FROM r.qual
                       THEN ' | ao gravar: ' || regexp_replace(r.with_check, '\s+', ' ', 'g') ELSE '' END;
      RETURN NEXT;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    linha := 'ARQUIVO não consegui ler as regras das pastas: ' || SQLSTATE || ' ' || SQLERRM; RETURN NEXT;
  END;
END $$;

-- Fechada desde o nascimento (ver CLAUDE.md, Permissões).
REVOKE ALL ON FUNCTION diag_abas(text) FROM PUBLIC, anon, authenticated;

SELECT linha FROM diag_abas('walber');
