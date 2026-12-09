-- DIAGNÓSTICO DA ABA CONVIAS — mede, não conserta.
--
-- Por que existe: em 09/12/2026 a aba mostrou "As views não
-- responderam. Rode o sql/convias_casos.sql" algumas vezes, com as
-- views no lugar havia uma semana. A frase estava errada (o site
-- dizia isso para QUALQUER falha), e a causa de verdade não foi
-- medida. A suspeita é demora: a lista da aba relê a tabela de
-- execuções inteira, que foi de ~44 mil para ~232 mil linhas com a
-- carga do histórico de 07/12. No meu banco de teste, com esse
-- volume, ela leva 0,7 s — então SUSPEITA NÃO É PROVA, e este arquivo
-- mede no banco de verdade: roda a consulta da aba como a conta que
-- tem a caixinha CONVIAS, duas vezes, e devolve a definição VIVA das
-- views. Cole o resultado inteiro (umas 60 linhas).
--
-- O QUE ELE DEIXA NO BANCO: uma função, `diag_convias()`, fechada para
-- todo mundo menos o dono e a chave de serviço. Não toca em tabela,
-- view nem regra. Para tirar: DROP FUNCTION diag_convias();
--
-- POR QUE UMA FUNÇÃO, e não "só leitura" como eu tinha prometido: a
-- primeira versão guardava as linhas numa tabela TEMPORÁRIA e lia no
-- fim. Funcionou no meu Postgres e morreu no SQL Editor do Supabase
-- com `42P01: relation "diag_convias" does not exist` — o editor não
-- manteve a tabela temporária de um comando para o outro. Eu não sei
-- por quê, e por isso este arquivo não depende de NADA que precise
-- sobreviver entre dois comandos além do que é permanente. A segunda
-- tentativa, um SELECT só, também não serve: o Postgres recusa EXPLAIN
-- dentro de `query_to_xml` ("not allowed in a non-volatile function").
-- **Molde de diagnóstico para este banco: função fechada + SELECT.**
-- O `sql/diag_cadastro.sql` tem o mesmo defeito da tabela temporária.

CREATE OR REPLACE FUNCTION diag_convias() RETURNS TABLE (linha text)
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
DECLARE
  r RECORD; uid uuid; vez int; n int; t0 timestamptz; l text; qtd bigint;
  consulta text := 'SELECT caso_chave,endereco,bairro,atc,os_count,pde,primeira_entrada,marcada_em,'
                || 'ultima_baixa,em_aberto,agrupamento_falhou FROM v_convias_caso ORDER BY caso_chave';
BEGIN
  RETURN QUERY
  SELECT 'TAMANHO ' || c.relname || ': ' || c.reltuples::bigint || ' linhas (estimativa), '
         || pg_size_pretty(pg_relation_size(c.oid)) || ' de tabela, '
         || pg_size_pretty(pg_total_relation_size(c.oid)) || ' com índices'
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relname IN ('execucao', 'os_entrada', 'os_nota', 'convias_os_movida')
   ORDER BY c.relname;

  RETURN QUERY
  SELECT 'MARCADAS ' || count(DISTINCT numero_os) || ' OS com a etiqueta CONVIAS'
    FROM os_nota WHERE 'CONVIAS' = ANY (tags);

  RETURN QUERY
  SELECT 'LIMITE  ' || rolname || ': ' || COALESCE(array_to_string(rolconfig, ', '), '(padrão)')
    FROM pg_roles WHERE rolname IN ('authenticated', 'authenticator') ORDER BY rolname;

  linha := 'MEMORIA shared_buffers=' || current_setting('shared_buffers') || ' work_mem='
           || current_setting('work_mem') || ' versão=' || current_setting('server_version');
  RETURN NEXT;

  -- ── Os tempos, como a conta que tem a caixinha ──────────────────
  SELECT id INTO uid FROM perfis WHERE pode_convias LIMIT 1;
  IF uid IS NULL THEN
    linha := 'ERRO    nenhuma conta tem a caixinha CONVIAS marcada — não há como medir';
    RETURN NEXT;
  ELSE
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    SET LOCAL ROLE authenticated;
    BEGIN
      FOR vez IN 1..2 LOOP
        t0 := clock_timestamp(); n := 0;
        FOR r IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) ' || consulta LOOP
          n := n + 1; l := r."QUERY PLAN";
          /* Do plano, só o que diz onde o tempo foi: as leituras das
             duas tabelas grandes e as ordenações (as que dizem "Disk"
             foram para o disco). E só da primeira vez. */
          IF vez = 1 AND (l ~ ' on (execucao|os_entrada)' OR l LIKE '%Sort Method%'
                          OR l LIKE '%CTE Scan on servicos%' OR (n <= 2 AND l LIKE '%Buffers:%')) THEN
            linha := 'PLANO   ' || btrim(l); RETURN NEXT;
          END IF;
          IF l LIKE 'Execution Time:%' THEN
            linha := 'TEMPO   ' || vez || 'ª vez:' || replace(l, 'Execution Time:', '')
                     || CASE WHEN vez = 1 THEN '   (o limite da conta logada é 8000 ms)' ELSE '' END;
            RETURN NEXT;
          END IF;
        END LOOP;
      END LOOP;

      EXECUTE 'SELECT count(*) FROM (' || consulta || ') q' INTO qtd;
      linha := 'CASOS   a consulta devolve ' || qtd || ' caso(s) para essa conta'
               || CASE WHEN qtd = 0 THEN '  ← ZERO: a medida acima NÃO vale, a trava não reconheceu a conta' ELSE '' END;
      RETURN NEXT;

      /* A conta que a Produção, o IDG e a Carteira também pagam:
         todas leem a v_execucao_final, e ela relê a execucao inteira. */
      t0 := clock_timestamp();
      EXECUTE 'SELECT count(*) FROM v_execucao_final' INTO qtd;
      linha := 'BASE    v_execucao_final inteira: ' || qtd || ' linhas em '
               || round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000) || ' ms';
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      linha := 'ERRO    ' || SQLSTATE || ' ' || SQLERRM; RETURN NEXT;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
  END IF;

  -- ── O que o conserto precisa saber antes de ser escrito ─────────
  RETURN QUERY
  SELECT 'INDICE  ' || tablename || ' | ' || indexdef
    FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('execucao', 'os_entrada')
   ORDER BY tablename, indexname;

  -- As colunas, na ordem — é o que decide se dá para trocar a view no lugar.
  RETURN QUERY
  SELECT 'COLUNAS ' || table_name || ': '
         || string_agg(column_name || ' ' || data_type, ', ' ORDER BY ordinal_position)
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name IN ('v_convias_os', 'v_convias_caso')
   GROUP BY table_name ORDER BY table_name;

  -- Quem depende delas: derrubar uma view derruba junto quem a lê.
  RETURN QUERY
  SELECT 'DEPENDE ' || d.dep || ' lê ' || d.base
    FROM (SELECT DISTINCT dep.relname::text AS dep, base.relname::text AS base
            FROM pg_depend pd
            JOIN pg_rewrite rw ON rw.oid = pd.objid
            JOIN pg_class dep ON dep.oid = rw.ev_class
            JOIN pg_class base ON base.oid = pd.refobjid
           WHERE base.relname IN ('v_convias_os', 'v_convias_caso') AND dep.oid <> base.oid) d
   ORDER BY 1;

  RETURN QUERY
  SELECT 'OPCOES  ' || c.relname || ': ' || COALESCE(array_to_string(c.reloptions, ', '), '(nenhuma)')
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relname IN ('v_convias_os', 'v_convias_caso', 'v_execucao_final')
   ORDER BY c.relname;

  -- A definição VIVA. É sobre ela, e não sobre o arquivo do
  -- repositório, que o conserto vai ser escrito.
  linha := 'VIEW v_convias_os      ' || regexp_replace(pg_get_viewdef('v_convias_os'::regclass, true), '\s+', ' ', 'g');
  RETURN NEXT;
  linha := 'VIEW v_convias_caso    ' || regexp_replace(pg_get_viewdef('v_convias_caso'::regclass, true), '\s+', ' ', 'g');
  RETURN NEXT;
  linha := 'VIEW v_execucao_final  ' || regexp_replace(pg_get_viewdef('v_execucao_final'::regclass, true), '\s+', ' ', 'g');
  RETURN NEXT;
  linha := 'FUNCAO  ' || regexp_replace(pg_get_functiondef('tem_convias()'::regprocedure), '\s+', ' ', 'g');
  RETURN NEXT;
END $$;

-- Fechada desde o nascimento: função nova no Postgres nasce aberta a
-- "todos", e o anônimo é todos (ver CLAUDE.md, Permissões).
REVOKE ALL ON FUNCTION diag_convias() FROM PUBLIC, anon, authenticated;

SELECT linha FROM diag_convias();
