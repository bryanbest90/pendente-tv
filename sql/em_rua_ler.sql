-- EM RUA: toda conta liberada passa a LER. Hoje só lê quem tem Importar.
--
-- O DEFEITO (Bryan, 11/12/2026: "no meu login a aba carteira está
-- carregando os dados, no login do walber não"). Medido no banco de
-- verdade pelo `sql/diag_carteira.sql`:
--
--     em_rua de hoje, lida como o Walber ........   0 linhas
--     em_rua de hoje, lida como conta com Importar  310 linhas
--
-- e as regras vivas da tabela eram só estas:
--
--     em_rua_anon_select / insert / delete   para anon
--     em_rua_importador   ALL   para authenticated   quando sou_importador()
--
-- Ou seja: NUNCA existiu regra de leitura para a conta logada. Até
-- 04/12 isso não aparecia, porque o site lia com a chave anônima e a
-- regra do anônimo deixava. Nesse dia as leituras passaram a ir com o
-- token de quem entrou e o anônimo foi fechado — e a `em_rua` ficou
-- legível só por quem tem Importar, que lê pela regra de GRAVAR.
-- O `fechar_logado.sql` não pegou: ele trocou as regras em que
-- "qualquer conta lia", e aqui não havia regra nenhuma para trocar.
--
-- E o banco não recusa: devolve 200 com a lista vazia. Por isso a aba
-- do Walber mostrava "EM RUA: não importado", Equipes 0 e Na rua 0,
-- como se o robô não tivesse rodado.
--
-- O QUE ESTE ARQUIVO FAZ: UMA regra nova, só de leitura, igual à das
-- outras tabelas (`conta_liberada()`, embrulhada em SELECT). Não mexe
-- em quem grava, nem nas regras do anônimo.
--
-- É um bloco só: ou acontece inteiro, ou não acontece. Antes de valer
-- ele CONFERE vestindo contas de verdade, e dando errado levanta erro
-- e nada muda:
--   · uma conta com Carteira e SEM Importar tem de ler a tabela inteira;
--   · uma conta que não existe (sem caixinha nenhuma) tem de ler ZERO.
--
-- COMO USAR: colar inteiro no SQL Editor do Supabase e rodar. Depois o
-- Walber dá F5 na página.
--
-- DESFAZER:  DROP POLICY IF EXISTS em_rua_ler ON em_rua;

DO $$
DECLARE
  uid uuid; total bigint; visto bigint;
BEGIN
  IF to_regprocedure('public.conta_liberada()') IS NULL THEN
    RAISE EXCEPTION 'conta_liberada() não existe neste banco — rode o sql/fechar_logado.sql antes. Nada foi mudado.';
  END IF;

  DROP POLICY IF EXISTS em_rua_ler ON em_rua;
  CREATE POLICY em_rua_ler ON em_rua FOR SELECT TO authenticated
    USING ((SELECT conta_liberada()));

  SELECT count(*) INTO total FROM em_rua;

  -- (1) conta liberada, sem Importar: tem de ler tudo
  SELECT p.id INTO uid FROM perfis p
   WHERE p.pode_carteira AND NOT p.pode_importar ORDER BY p.criado_em LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'não há conta com Carteira e sem Importar para conferir. Nada foi mudado.';
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO visto FROM em_rua;
  RESET ROLE;
  IF visto <> total THEN
    RAISE EXCEPTION 'conta com Carteira e sem Importar lê % de % linhas — a regra não resolveu. Nada foi mudado.', visto, total;
  END IF;

  -- (2) conta sem caixinha nenhuma (um id que não existe): tem de ler zero
  uid := '00000000-0000-0000-0000-00000000dead';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO visto FROM em_rua;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF visto <> 0 THEN
    RAISE EXCEPTION 'conta sem caixinha nenhuma lê % linhas da em_rua — a regra abriu demais. Nada foi mudado.', visto;
  END IF;
END $$;

-- ── O resultado, e o que mais pode estar no mesmo caso ──────────────
-- REGRA: as regras da em_rua como ficaram (tem de aparecer a em_rua_ler).
-- OUTRA: toda tabela em que a conta logada tem permissão de ler mas
--        NENHUMA regra deixa ler quem é só "conta liberada". Muitas são
--        fechadas de propósito (perfis, IDG, CONVIAS...). Esta lista NÃO
--        muda nada — é para eu ler e dizer se alguma está no caso da
--        em_rua. Mande o resultado inteiro.
SELECT q.linha FROM (
  SELECT 1 AS ord, p.policyname::text AS nome,
         'REGRA   em_rua | ' || p.policyname || ' | ' || p.cmd || ' | para ' || array_to_string(p.roles, ',')
         || ' | quando: ' || COALESCE(regexp_replace(p.qual, '\s+', ' ', 'g'), '(sempre)') AS linha
    FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'em_rua'
  UNION ALL
  SELECT 2, c.relname::text,
         'OUTRA   ' || c.relname || ' — quem lê: '
         || COALESCE(string_agg(p.policyname || ' [' || COALESCE(regexp_replace(p.qual, '\s+', ' ', 'g'), 'sempre') || ']',
                                ' ; ' ORDER BY p.policyname),
                     'NINGUÉM (nenhuma regra de leitura para conta logada)')
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    LEFT JOIN pg_policies p
           ON p.schemaname = 'public' AND p.tablename = c.relname
          AND p.cmd IN ('SELECT', 'ALL')
          AND p.roles && ARRAY['authenticated', 'public']::name[]
   WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
     AND has_table_privilege('authenticated', c.oid, 'SELECT')
   GROUP BY c.relname
  HAVING NOT COALESCE(bool_or(p.qual ILIKE '%conta_liberada%' OR btrim(p.qual) = 'true'), false)
) q
ORDER BY q.ord, q.nome;
