-- ⚠ ESTE ARQUIVO NÃO RODA NO SQL EDITOR DO SUPABASE do jeito que está.
-- Ele guarda as linhas numa tabela TEMPORÁRIA, e o editor não a mantém
-- de um comando para o outro: o irmão dele, o diag_convias.sql, morreu
-- assim em 09/12/2026 (42P01: relation does not exist). O problema que
-- ele media foi resolvido por outro caminho (sql/ligacao_rua_pronta.sql)
-- e ele nunca chegou a ser rodado. Fica como registro do que a aba
-- consulta; precisando medir de novo, o molde que funciona é o do
-- sql/diag_convias.sql — função fechada + SELECT.
--
-- DIAGNÓSTICO DA ABA CADASTRO — só leitura, não muda nada no banco.
-- Roda a mesma consulta que a aba faz, como se fosse a sua conta, e
-- devolve o plano com o tempo de cada passo. Cole o resultado inteiro.
BEGIN;
CREATE TEMP TABLE diag_cadastro (n serial PRIMARY KEY, linha text) ON COMMIT DROP;

INSERT INTO diag_cadastro (linha)
SELECT 'REGRA  ' || tablename || ' . ' || policyname || ' | ' || cmd || ' | ' || permissive || ' | '
       || array_to_string(roles, ',') || ' | ' || COALESCE(qual, '-')
  FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ligacao', 'perfis')
 ORDER BY tablename, policyname;

INSERT INTO diag_cadastro (linha)
SELECT 'LINHAS na ligacao: ' || count(*) || ' | ruas: ' || count(DISTINCT rua) FROM ligacao;

INSERT INTO diag_cadastro (linha)
SELECT 'VIEW   ' || replace(pg_get_viewdef('v_ligacao_rua'::regclass, true), E'\n', ' ');

DO $$
DECLARE r RECORD; linhas text[] := '{}'; uid uuid; t0 timestamptz;
BEGIN
  SELECT id INTO uid FROM perfis WHERE pode_cadastro ORDER BY criado_em LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    t0 := clock_timestamp();
    FOR r IN EXECUTE 'EXPLAIN (ANALYZE, COSTS OFF) SELECT rua, rua_busca, rua_geocall, rua_geocall_busca, ligacoes, menor_numero, maior_numero FROM v_ligacao_rua ORDER BY rua LIMIT 1000' LOOP
      linhas := linhas || ('LISTA  ' || r."QUERY PLAN");
    END LOOP;
    linhas := linhas || ('LISTA  levou ' || round(extract(epoch FROM clock_timestamp() - t0)::numeric, 2) || ' s');
    t0 := clock_timestamp();
    FOR r IN EXECUTE 'EXPLAIN (ANALYZE, COSTS OFF) SELECT rgi, rua, imovel FROM ligacao WHERE (rua_busca = ''JOSE SOLANA'' OR rua_geocall_busca = ''JOSE SOLANA'') ORDER BY imovel LIMIT 400' LOOP
      linhas := linhas || ('BUSCA  ' || r."QUERY PLAN");
    END LOOP;
    linhas := linhas || ('BUSCA  levou ' || round(extract(epoch FROM clock_timestamp() - t0)::numeric, 2) || ' s');
  EXCEPTION WHEN OTHERS THEN
    linhas := linhas || ('ERRO   ' || SQLSTATE || ' ' || SQLERRM);
  END;
  EXECUTE 'RESET ROLE';
  INSERT INTO diag_cadastro (linha) SELECT unnest(linhas);
END $$;

SELECT linha FROM diag_cadastro ORDER BY n;
ROLLBACK;
