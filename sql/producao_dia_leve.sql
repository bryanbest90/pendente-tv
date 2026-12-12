-- ============================================================
-- producao_dia_leve.sql — O GRÁFICO DA PRODUÇÃO VOLTA À CONTAGEM
--                         COMPLETA, NUMA LEITURA SÓ
--
-- POR QUÊ (11/12/2026)
-- O Bryan comparou o gráfico com o relatório do período: VAZAMENTO DE
-- ÁGUA em 10/12 dava 39 baixas no relatório e 36 no gráfico. O gráfico
-- estava, calado, na contagem ANTIGA (a que só compara duas fotos),
-- porque a contagem completa (`v_producao_dia`) não chegava do banco.
--
-- A MEDIDA (sql/diag_producao.sql, rodado em 11/12/2026):
--   · a `v_producao_dia` passa CINCO vezes pela tabela de execuções
--     (180 mil linhas cada vez) e duas pelas fotos da carteira;
--   · uma página de mil linhas leva de 2,7 s a 8,7 s, conforme a
--     medida, contra o limite de 8 s da conta logada;
--   · e o site pedia SETE páginas em fila — cada uma refaz a view
--     inteira. Uma que passe do limite derruba a série toda.
--
-- O QUE ESTE ARQUIVO FAZ — duas coisas, e nenhuma muda número:
--
-- 1. A `v_producao_dia` passa a calcular cada pedaço UMA vez. Ela lia
--    a série de execuções duas vezes e a lista dos que sumiram duas
--    vezes; agora guarda cada uma e reaproveita. São três passadas
--    pela tabela de execuções em vez de cinco, e uma pelas fotos em
--    vez de duas. AS REGRAS NÃO FORAM COPIADAS: ela continua lendo a
--    `v_execucao_serie`, a `v_producao_sumiram`, a `v_entrada_serie`,
--    a `v_carteira_foto` e a `v_execucao_final`, como antes.
--
-- 2. A função `producao_dia_serie(desde)` devolve a série inteira num
--    pedido só. Um pedido em vez de sete. Ela só LÊ a view — não tem
--    conta própria — e roda como quem chama.
--
-- A CONFERÊNCIA MORA AQUI DENTRO, e é por DADO: o bloco guarda tudo o
-- que a view devolve hoje, troca, e compara linha a linha. Sobrando
-- uma diferença, levanta erro e NADA é mudado. Depois confere que a
-- função devolve exatamente o que a view tem.
--
-- TUDO ACONTECE NUM COMANDO SÓ (o bloco DO), o molde do
-- convias_views_leves.sql: nada depende de dois comandos conversarem,
-- a não ser por uma tabela permanente e fechada.
--
-- O DESFAZER ESTÁ NO SITE E NO FIM DESTE ARQUIVO: sem a função o site
-- lê a view em páginas, como antes; e a definição antiga da view fica
-- guardada na `producao_views_backup_11dez`.
--
-- Rodar de novo é inofensivo.
-- ============================================================

CREATE TABLE IF NOT EXISTS producao_views_backup_11dez (
  n      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando timestamptz NOT NULL DEFAULT now(),
  nome   text NOT NULL,
  texto  text NOT NULL
);
ALTER TABLE producao_views_backup_11dez ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON producao_views_backup_11dez FROM PUBLIC, anon, authenticated;


-- ── A FUNÇÃO: a série inteira num pedido só ──────────────────
-- `OFFSET 0` é uma cerca: sem ela o Postgres empurra o filtro de data
-- para dentro da view e pode escolher um plano pior que o da view
-- inteira (medido: 8,7 s a página com o filtro, 2,7 s sem). Com a
-- cerca a view é calculada uma vez e o corte por data vem depois.
--
-- STABLE, para o PostgREST aceitar GET — e GET é o que ganha a segunda
-- chance do site quando o banco demora.
--
-- Ela é criada DENTRO do bloco abaixo, de propósito: falhando qualquer
-- conferência, a função some junto com o resto, e não fica uma função
-- nova em cima de uma view que não foi trocada.

DO $conserto$
DECLARE
  uid uuid;
  rodada timestamptz := clock_timestamp();
  t0 timestamptz;
  ms_antes numeric; ms_depois numeric; ms_f1 numeric; ms_f2 numeric;
  antes jsonb; depois jsonb; pela_funcao jsonb; pela_view jsonb;
  piso date; dif text; n_antes int; n_piso int;
  q_tudo text := 'SELECT jsonb_agg(to_jsonb(v) ORDER BY v.dia, v.unidade, v.familia) FROM v_producao_dia v';
  /* O que a função tem de devolver, tirado direto da view: as mesmas
     oito colunas, na mesma ordem, do piso em diante. */
  q_view text := 'SELECT COALESCE(jsonb_agg(jsonb_build_object(''dia'', v.dia, ''unidade'', v.unidade, '
              || '''familia'', v.familia, ''entraram'', v.entraram, ''executados'', v.executados, '
              || '''nao_executados'', v.nao_executados, ''sumiram'', v.sumiram, ''baixa_chegou'', v.baixa_chegou) '
              || 'ORDER BY v.dia, v.unidade, v.familia), ''[]''::jsonb) '
              || 'FROM (SELECT * FROM v_producao_dia OFFSET 0) v WHERE v.dia >= $1';
BEGIN
  SELECT id INTO uid FROM perfis WHERE pode_producao LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Nenhuma conta tem a caixinha Produção marcada: não há como conferir. Nada foi mudado.';
  END IF;

  -- ── 1. O que a view devolve HOJE ──────────────────────────────
  t0 := clock_timestamp();
  EXECUTE q_tudo INTO antes;
  ms_antes := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  IF antes IS NULL OR jsonb_array_length(antes) = 0 THEN
    RAISE EXCEPTION 'A v_producao_dia veio VAZIA antes da troca: a conferência não provaria nada. Nada foi mudado.';
  END IF;
  n_antes := jsonb_array_length(antes);

  -- ── 2. A cópia da definição antiga (só na primeira vez) ───────
  INSERT INTO producao_views_backup_11dez (nome, texto)
  SELECT 'v_producao_dia', pg_get_viewdef('v_producao_dia'::regclass, true)
   WHERE NOT EXISTS (SELECT 1 FROM producao_views_backup_11dez b WHERE b.nome = 'v_producao_dia');

  -- ── 3. A troca ────────────────────────────────────────────────
  /* `CREATE OR REPLACE ... WITH (security_invoker = on)`, e não DROP:
     as colunas ficam idênticas, então o REPLACE passa e as permissões
     da view sobrevivem. O `WITH` é obrigatório — sem ele o REPLACE
     APAGA as opções e a view passaria a rodar como dona, por cima das
     regras das tabelas.

     `AS MATERIALIZED` é o conserto inteiro: cada pedaço é calculado
     uma vez e guardado, em vez de refeito em cada lugar onde aparece.
     E, guardado, o filtro de data de quem lê não entra mais nele —
     a view custa o mesmo com ou sem corte. */
  EXECUTE $v$
    CREATE OR REPLACE VIEW v_producao_dia WITH (security_invoker = on) AS
    WITH
    en AS MATERIALIZED (
      SELECT dia, unidade, familia, entradas FROM v_entrada_serie
    ),
    xs AS MATERIALIZED (
      SELECT dia, unidade, familia, executados, nao_executados FROM v_execucao_serie
    ),
    cf AS MATERIALIZED (
      SELECT dia, unidade, familia, total, no_prazo, fora_prazo FROM v_carteira_foto
    ),
    sumiu AS MATERIALIZED (
      SELECT dia, unidade, familia, count(*)::int AS sumiram
        FROM v_producao_sumiram
       GROUP BY 1, 2, 3
    ),
    /* Dia sem baixa nenhuma não tem barra — nem de zero (19/11/2026).
       Conta TODA baixa do dia, inclusive a de família ou ATC vazios:
       por isso lê a v_execucao_final, e não a série acima. */
    cob AS MATERIALIZED (
      SELECT dia, count(*) AS baixas FROM v_execucao_final GROUP BY 1
    ),
    chaves AS (
      SELECT dia, unidade, familia FROM en
      UNION
      SELECT dia, unidade, familia FROM xs
      UNION
      SELECT dia, unidade, familia FROM cf
      UNION
      SELECT dia, unidade, familia FROM sumiu
    )
    SELECT k.dia,
           k.unidade,
           k.familia,
           COALESCE(e.entradas, 0) AS entraram,
           CASE WHEN COALESCE(b.baixas, 0::bigint) > 0 THEN COALESCE(x.executados, 0)     ELSE NULL::integer END AS executados,
           CASE WHEN COALESCE(b.baixas, 0::bigint) > 0 THEN COALESCE(x.nao_executados, 0) ELSE NULL::integer END AS nao_executados,
           CASE WHEN COALESCE(b.baixas, 0::bigint) > 0 THEN COALESCE(s.sumiram, 0)        ELSE NULL::integer END AS sumiram,
           COALESCE(b.baixas, 0::bigint) > 0 AS baixa_chegou,
           c.total AS carteira,
           c.no_prazo,
           c.fora_prazo
      FROM chaves k
      LEFT JOIN en    e ON e.dia = k.dia AND e.unidade = k.unidade AND e.familia = k.familia
      LEFT JOIN xs    x ON x.dia = k.dia AND x.unidade = k.unidade AND x.familia = k.familia
      LEFT JOIN cf    c ON c.dia = k.dia AND c.unidade = k.unidade AND c.familia = k.familia
      LEFT JOIN sumiu s ON s.dia = k.dia AND s.unidade = k.unidade AND s.familia = k.familia
      LEFT JOIN cob   b ON b.dia = k.dia
     WHERE k.unidade IS NOT NULL
       AND k.familia IS NOT NULL
  $v$;

  -- ── 3b. A função ──────────────────────────────────────────────
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION producao_dia_serie(p_desde date DEFAULT NULL) RETURNS jsonb
    LANGUAGE sql STABLE SET search_path = public AS $fn$
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'dia', v.dia, 'unidade', v.unidade, 'familia', v.familia,
                 'entraram', v.entraram, 'executados', v.executados,
                 'nao_executados', v.nao_executados, 'sumiram', v.sumiram,
                 'baixa_chegou', v.baixa_chegou)
               ORDER BY v.dia, v.unidade, v.familia), '[]'::jsonb)
        FROM (SELECT * FROM v_producao_dia OFFSET 0) v
       WHERE p_desde IS NULL OR v.dia >= p_desde;
    $fn$;
  $f$;
  EXECUTE 'REVOKE ALL ON FUNCTION producao_dia_serie(date) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION producao_dia_serie(date) TO authenticated, service_role';

  -- ── 4. A conferência: o que ela devolve AGORA ─────────────────
  t0 := clock_timestamp();
  EXECUTE q_tudo INTO depois;
  ms_depois := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);

  IF depois IS DISTINCT FROM antes THEN
    SELECT string_agg(format('%s — antes: %s — depois: %s', k, COALESCE(a::text, '(não existia)'),
                             COALESCE(d::text, '(sumiu)')), E'\n')
      INTO dif
      FROM (SELECT COALESCE(a->>'dia', d->>'dia') || ' ' || COALESCE(a->>'unidade', d->>'unidade') || ' '
                   || COALESCE(a->>'familia', d->>'familia') AS k, a, d
              FROM jsonb_array_elements(antes) a
              FULL JOIN jsonb_array_elements(COALESCE(depois, '[]'::jsonb)) d
                ON a->>'dia' = d->>'dia' AND a->>'unidade' = d->>'unidade' AND a->>'familia' = d->>'familia'
             WHERE a IS DISTINCT FROM d
             ORDER BY 1 LIMIT 4) x;
    RAISE EXCEPTION E'A v_producao_dia nova NÃO devolve o mesmo que a antiga (% linhas antes, % depois). NADA FOI MUDADO. As primeiras diferenças:\n%',
      n_antes, COALESCE(jsonb_array_length(depois), 0), dif;
  END IF;

  -- As opções e as permissões têm de ter sobrevivido à troca.
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'v_producao_dia'::regclass
                    AND 'security_invoker=on' = ANY (c.reloptions)) THEN
    RAISE EXCEPTION 'A v_producao_dia ficou sem security_invoker. NADA FOI MUDADO.';
  END IF;
  IF has_table_privilege('anon', 'v_producao_dia', 'SELECT') THEN
    RAISE EXCEPTION 'A v_producao_dia ficou legível para o anônimo. NADA FOI MUDADO.';
  END IF;
  IF NOT has_table_privilege('authenticated', 'v_producao_dia', 'SELECT') THEN
    RAISE EXCEPTION 'A v_producao_dia ficou sem leitura para a conta logada. NADA FOI MUDADO.';
  END IF;
  IF has_function_privilege('anon', 'producao_dia_serie(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A producao_dia_serie ficou chamável pelo anônimo. NADA FOI MUDADO.';
  END IF;
  IF NOT has_function_privilege('authenticated', 'producao_dia_serie(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A conta logada não consegue chamar a producao_dia_serie. NADA FOI MUDADO.';
  END IF;

  -- ── 5. A função, como a conta logada, do jeito que o site chama ──
  -- O piso é o primeiro dia com foto: é o que o site manda.
  SELECT min(dia) INTO piso FROM pendente_diario_os;
  IF piso IS NULL THEN piso := (antes->0->>'dia')::date; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  SET LOCAL ROLE authenticated;
  t0 := clock_timestamp(); pela_funcao := producao_dia_serie(piso);
  ms_f1 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  t0 := clock_timestamp(); PERFORM producao_dia_serie(piso);
  ms_f2 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  EXECUTE q_view INTO pela_view USING piso;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  n_piso := jsonb_array_length(pela_funcao);
  IF n_piso = 0 THEN
    RAISE EXCEPTION 'Como conta logada a função devolve ZERO linhas de % em diante. NADA FOI MUDADO.', piso;
  END IF;
  IF pela_funcao IS DISTINCT FROM pela_view THEN
    RAISE EXCEPTION 'A função devolve % linhas e a view tem % de % em diante, ou o conteúdo difere. NADA FOI MUDADO.',
      n_piso, jsonb_array_length(pela_view), piso;
  END IF;
  /* E o que a conta logada recebe tem de ser o que o dono vê: se as
     regras de leitura escondessem alguma linha dela, o gráfico sairia
     menor sem erro nenhum. */
  IF n_piso IS DISTINCT FROM (SELECT count(*) FROM jsonb_array_elements(depois) d WHERE (d->>'dia')::date >= piso) THEN
    RAISE EXCEPTION 'A conta logada recebe % linhas e o banco tem % de % em diante: alguma regra de leitura esconde linha dela. NADA FOI MUDADO.',
      n_piso, (SELECT count(*) FROM jsonb_array_elements(depois) d WHERE (d->>'dia')::date >= piso), piso;
  END IF;

  INSERT INTO producao_views_backup_11dez (quando, nome, texto) VALUES
    (rodada, 'RESULTADO', '1. v_producao_dia: ' || n_antes || ' linhas antes, ' || jsonb_array_length(depois)
                          || ' depois — idênticas, linha a linha'),
    (rodada, 'RESULTADO', '2. A view inteira: ' || ms_antes || ' ms antes da troca; ' || ms_depois || ' ms depois'),
    (rodada, 'RESULTADO', '3. A função, como conta logada, de ' || piso || ' em diante: ' || n_piso
                          || ' linhas, iguais às da view. UM pedido: ' || ms_f1 || ' ms na primeira vez, '
                          || ms_f2 || ' ms na segunda   (o limite é 8000 ms; antes eram '
                          || ((n_piso / 1000) + 1) || ' pedidos em fila)'),
    (rodada, 'RESULTADO', '4. security_invoker ligado; anônimo sem leitura e sem a função; conta logada com as duas');
END $conserto$;

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- CONFERÊNCIA — o que o bloco acima mediu. Quatro linhas: a 1 tem de
-- dizer "idênticas", e a 3 tem de mostrar os dois tempos bem abaixo
-- de 8000.
--
-- Se em vez disto aparecer um ERRO em vermelho com "NADA FOI MUDADO",
-- é isso mesmo: me mande o texto do erro inteiro.
-- ============================================================
SELECT texto AS resultado
  FROM producao_views_backup_11dez
 WHERE nome = 'RESULTADO'
   AND quando = (SELECT max(quando) FROM producao_views_backup_11dez WHERE nome = 'RESULTADO')
 ORDER BY n;

-- ============================================================
-- DESFAZER — volta à definição que estava no banco antes deste
-- arquivo, guardada na producao_views_backup_11dez. Tire os "--".
-- O site volta sozinho a ler a view em páginas.
-- ============================================================
-- DO $$
-- DECLARE t text;
-- BEGIN
--   SELECT texto INTO t FROM producao_views_backup_11dez WHERE nome = 'v_producao_dia' ORDER BY n LIMIT 1;
--   IF t IS NULL THEN RAISE EXCEPTION 'Não há definição guardada.'; END IF;
--   EXECUTE 'CREATE OR REPLACE VIEW v_producao_dia WITH (security_invoker = on) AS ' || t;
-- END $$;
-- DROP FUNCTION IF EXISTS producao_dia_serie(date);
-- NOTIFY pgrst, 'reload schema';
