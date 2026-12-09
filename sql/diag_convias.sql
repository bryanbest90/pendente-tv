-- DIAGNÓSTICO DA ABA CONVIAS — só leitura, não muda nada no banco.
--
-- Por que existe: em 09/12/2026 a aba mostrou "As views não
-- responderam. Rode o sql/convias_casos.sql" algumas vezes, com as
-- views no lugar havia uma semana. A frase estava errada (o site
-- dizia isso para QUALQUER falha), e a causa de verdade não foi
-- medida. A suspeita é demora: a lista da aba relê a tabela de
-- execuções inteira, que foi de ~20 mil para ~230 mil linhas com a
-- carga do histórico de 07/12. No meu banco de teste, com esse
-- volume, ela leva 0,2 s — então SUSPEITA NÃO É PROVA, e este arquivo
-- mede no banco de verdade.
--
-- Ele roda a mesma consulta que a aba faz, como se fosse a conta que
-- tem a caixinha CONVIAS, duas vezes seguidas (a segunda mostra
-- quanto o banco ganha por já ter a tabela na memória), e devolve
-- também a definição VIVA das views — arquivo no repositório não é
-- prova do que está no banco, e é sobre a viva que o conserto vai ser
-- escrito. Cole o resultado inteiro.
BEGIN;
CREATE TEMP TABLE diag_convias (n serial PRIMARY KEY, linha text) ON COMMIT DROP;

INSERT INTO diag_convias (linha)
SELECT 'TAMANHO ' || c.relname || ': ' || c.reltuples::bigint || ' linhas (estimativa), '
       || pg_size_pretty(pg_relation_size(c.oid)) || ' de tabela, '
       || pg_size_pretty(pg_total_relation_size(c.oid)) || ' com índices'
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relname IN ('execucao', 'os_entrada', 'os_nota', 'convias_os_movida')
 ORDER BY c.relname;

INSERT INTO diag_convias (linha)
SELECT 'MARCADAS ' || count(DISTINCT numero_os) || ' OS com a etiqueta CONVIAS'
  FROM os_nota WHERE 'CONVIAS' = ANY (tags);

INSERT INTO diag_convias (linha)
SELECT 'LIMITE  ' || rolname || ': ' || COALESCE(array_to_string(rolconfig, ', '), '(padrão)')
  FROM pg_roles WHERE rolname IN ('authenticated', 'authenticator', 'anon') ORDER BY rolname;

INSERT INTO diag_convias (linha)
SELECT 'MEMORIA shared_buffers=' || current_setting('shared_buffers')
       || ' work_mem=' || current_setting('work_mem')
       || ' versão=' || current_setting('server_version');

INSERT INTO diag_convias (linha)
SELECT 'INDICE  ' || tablename || ' | ' || indexdef
  FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('execucao', 'os_entrada', 'os_nota')
 ORDER BY tablename, indexname;

INSERT INTO diag_convias (linha)
SELECT 'REGRA   ' || tablename || ' . ' || policyname || ' | ' || cmd || ' | '
       || array_to_string(roles, ',') || ' | ' || COALESCE(qual, '-')
  FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('execucao', 'os_entrada', 'os_nota', 'convias_os_movida')
 ORDER BY tablename, policyname;

-- As colunas, na ordem — é o que decide se dá para trocar a view no lugar.
INSERT INTO diag_convias (linha)
SELECT 'COLUNAS ' || table_name || ': ' || string_agg(column_name || ' ' || data_type, ', ' ORDER BY ordinal_position)
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name IN ('v_convias_os', 'v_convias_caso', 'v_execucao_final')
 GROUP BY table_name ORDER BY table_name;

-- Quem depende delas: derrubar uma view derruba junto quem a lê.
INSERT INTO diag_convias (linha)
SELECT DISTINCT 'DEPENDE ' || dep.relname || ' lê ' || base.relname
  FROM pg_depend d
  JOIN pg_rewrite r ON r.oid = d.objid
  JOIN pg_class dep ON dep.oid = r.ev_class
  JOIN pg_class base ON base.oid = d.refobjid
 WHERE base.relname IN ('v_convias_os', 'v_convias_caso', 'v_execucao_final')
   AND dep.oid <> base.oid;

INSERT INTO diag_convias (linha)
SELECT 'OPCOES  ' || c.relname || ': ' || COALESCE(array_to_string(c.reloptions, ', '), '(nenhuma)')
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relname IN ('v_convias_os', 'v_convias_caso', 'v_execucao_final')
 ORDER BY c.relname;

INSERT INTO diag_convias (linha)
SELECT 'VIEW v_convias_os      ' || replace(pg_get_viewdef('v_convias_os'::regclass, true), E'\n', ' ');
INSERT INTO diag_convias (linha)
SELECT 'VIEW v_convias_caso    ' || replace(pg_get_viewdef('v_convias_caso'::regclass, true), E'\n', ' ');
INSERT INTO diag_convias (linha)
SELECT 'VIEW v_execucao_final  ' || replace(pg_get_viewdef('v_execucao_final'::regclass, true), E'\n', ' ');
INSERT INTO diag_convias (linha)
SELECT 'FUNCAO  ' || replace(pg_get_functiondef('tem_convias()'::regprocedure), E'\n', ' ');

DO $$
DECLARE
  r RECORD; linhas text[] := '{}'; uid uuid; t0 timestamptz; vez int;
  consulta text := 'SELECT caso_chave,endereco,bairro,atc,os_count,pde,primeira_entrada,marcada_em,'
                || 'ultima_baixa,em_aberto,agrupamento_falhou FROM v_convias_caso ORDER BY caso_chave';
BEGIN
  SELECT id INTO uid FROM perfis WHERE pode_convias LIMIT 1;
  IF uid IS NULL THEN
    linhas := linhas || 'ERRO    nenhuma conta tem a caixinha CONVIAS marcada';
  ELSE
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      FOR vez IN 1..2 LOOP
        t0 := clock_timestamp();
        FOR r IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) ' || consulta LOOP
          -- o plano inteiro só da primeira vez; da segunda basta o tempo
          IF vez = 1 THEN linhas := linhas || ('PLANO   ' || r."QUERY PLAN"); END IF;
        END LOOP;
        linhas := linhas || ('TEMPO   ' || vez || 'ª vez: '
                  || round(extract(epoch FROM clock_timestamp() - t0)::numeric, 2) || ' s'
                  || CASE WHEN vez = 1 THEN '   (o limite da conta logada é 8 s)' ELSE '' END);
      END LOOP;
      /* A conta de baixo é a mesma que a Produção, o IDG e a Carteira
         pagam: todas leem a v_execucao_final, e ela relê a tabela de
         execuções inteira. Se a aba CONVIAS está pesada por causa dos
         230 mil, as outras também ficaram — este número diz quanto. */
      t0 := clock_timestamp();
      EXECUTE 'SELECT count(*) FROM v_execucao_final' INTO vez;
      linhas := linhas || ('BASE    v_execucao_final inteira: ' || vez || ' linhas em '
                || round(extract(epoch FROM clock_timestamp() - t0)::numeric, 2) || ' s');
    EXCEPTION WHEN OTHERS THEN
      linhas := linhas || ('ERRO    ' || SQLSTATE || ' ' || SQLERRM);
    END;
    EXECUTE 'RESET ROLE';
  END IF;
  INSERT INTO diag_convias (linha) SELECT unnest(linhas);
END $$;

SELECT linha FROM diag_convias ORDER BY n;
ROLLBACK;
