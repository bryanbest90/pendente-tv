-- ============================================================
-- PRODUÇÃO — A SÉRIE DO GRÁFICO SAI PRONTA (21/12/2026)
--
-- Rode no SQL Editor do Supabase. Rodar de novo é inofensivo.
--
-- POR QUÊ: o gráfico da Produção caía na "contagem antiga" mesmo
-- depois do sql/producao_dia_leve.sql. A medida dele, no banco de
-- verdade, em 21/12/2026: a função levou 12,1 s na primeira vez e
-- 9,0 s na segunda, contra o limite de 8 s da conta logada (em 12/12
-- tinham sido 6,5 s e 3,8 s — a conta cresce com a `execucao`).
-- Deixar a conta mais leve não basta: ela é refeita INTEIRA a cada
-- abertura da aba.
--
-- O CONSERTO é o molde das Reincidências: a conta pesada é feita
-- pelo ROBÔ, uma vez por rodada, e guardada numa tabela
-- (`producao_dia_pronta`). A aba só lê essa tabela, que é pequena.
--   * `producao_dia_refazer()`: refaz a tabela a partir da
--     v_producao_dia. Só a chave de serviço (os robôs) chama. Tem
--     120 s de limite próprio.
--   * `producao_dia_serie(desde)`: a MESMA função que o site já chama,
--     com o mesmo formato de resposta. Agora lê a tabela; se a tabela
--     estiver vazia, lê a view como antes. O site não muda.
--
-- QUEM REFAZ: o robô do pendente (toda rodada, de hora em hora) e o
-- robô de execuções (00:30). São os dois que mudam o que o gráfico
-- conta: entradas e fotos, e execuções.
--
-- A REGRA NÃO MUDA: a tabela é cópia da v_producao_dia, coluna por
-- coluna. A conferência abaixo compara as duas linha a linha antes
-- de valer; se diferirem, NADA é mudado.
--
-- O DESFAZER está no fim do arquivo.
-- ============================================================

-- UMA TRANSAÇÃO SÓ: falhando qualquer conferência, nem a tabela nem as
-- regras dela ficam para trás.
BEGIN;

-- A tabela tem as colunas da view, com os mesmos tipos (nasce dela).
CREATE TABLE IF NOT EXISTS producao_dia_pronta AS
  SELECT * FROM v_producao_dia WITH NO DATA;
ALTER TABLE producao_dia_pronta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON producao_dia_pronta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON producao_dia_pronta TO authenticated;
DROP POLICY IF EXISTS producao_dia_pronta_ler ON producao_dia_pronta;
-- Quem lê é quem já lia a view: as tabelas por baixo dela se abrem
-- para conta liberada.
CREATE POLICY producao_dia_pronta_ler ON producao_dia_pronta
  FOR SELECT TO authenticated USING ((SELECT conta_liberada()));

-- De quando é a tabela. Uma linha só.
CREATE TABLE IF NOT EXISTS producao_pronta_meta (
  id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  refeito_em timestamptz,
  linhas     int,
  levou_ms   int
);
ALTER TABLE producao_pronta_meta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON producao_pronta_meta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON producao_pronta_meta TO authenticated;
DROP POLICY IF EXISTS producao_pronta_meta_ler ON producao_pronta_meta;
CREATE POLICY producao_pronta_meta_ler ON producao_pronta_meta
  FOR SELECT TO authenticated USING ((SELECT conta_liberada()));

-- Onde fica o que a conferência mediu.
CREATE TABLE IF NOT EXISTS producao_pronta_resultado (
  n      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando timestamptz NOT NULL DEFAULT now(),
  texto  text NOT NULL
);
ALTER TABLE producao_pronta_resultado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON producao_pronta_resultado FROM PUBLIC, anon, authenticated;


DO $pronta$
DECLARE
  uid uuid;
  rodada timestamptz := clock_timestamp();
  t0 timestamptz;
  r jsonb;
  so_tabela int; so_view int; n_vista int; n_tab int;
  piso date; pela_funcao jsonb; pela_view jsonb;
  ms_f1 numeric; ms_f2 numeric;
  def_antiga text;
BEGIN
  SELECT id INTO uid FROM perfis WHERE pode_producao LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Nenhuma conta tem a caixinha Produção marcada: não há como conferir. Nada foi mudado.';
  END IF;

  -- A função de hoje fica guardada (para o desfazer).
  SELECT pg_get_functiondef('producao_dia_serie(date)'::regprocedure) INTO def_antiga;
  INSERT INTO producao_pronta_resultado (quando, texto)
  SELECT rodada, 'DEFINIÇÃO ANTERIOR DA producao_dia_serie:' || E'\n' || def_antiga
   WHERE NOT EXISTS (SELECT 1 FROM producao_pronta_resultado WHERE texto LIKE 'DEFINIÇÃO ANTERIOR%');

  -- ── 1. Quem refaz a tabela ───────────────────────────────────
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION producao_dia_refazer() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
    DECLARE t0 timestamptz := clock_timestamp(); apagadas int; novas int; ms int;
    BEGIN
      DELETE FROM producao_dia_pronta WHERE true;   -- WHERE: o banco carrega o safeupdate
      GET DIAGNOSTICS apagadas = ROW_COUNT;
      INSERT INTO producao_dia_pronta SELECT * FROM v_producao_dia;
      GET DIAGNOSTICS novas = ROW_COUNT;
      /* Conta que volta vazia não apaga uma tabela cheia: é sinal de
         que alguma coisa por baixo quebrou, e o gráfico de ontem é
         melhor que um gráfico em branco. O erro desfaz o DELETE. */
      IF novas = 0 AND apagadas > 0 THEN
        RAISE EXCEPTION 'A v_producao_dia voltou VAZIA; a tabela pronta (% linhas) ficou como estava.', apagadas;
      END IF;
      ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
      INSERT INTO producao_pronta_meta (id, refeito_em, linhas, levou_ms) VALUES (1, now(), novas, ms)
        ON CONFLICT (id) DO UPDATE SET refeito_em = EXCLUDED.refeito_em, linhas = EXCLUDED.linhas, levou_ms = EXCLUDED.levou_ms;
      RETURN jsonb_build_object('linhas', novas, 'levou_ms', ms);
    END $fn$;
  $f$;
  -- Os robôs fazem várias passadas pela `execucao`: 120 s, não os 8 s da conexão.
  EXECUTE 'ALTER FUNCTION producao_dia_refazer() SET statement_timeout TO ''120s''';
  EXECUTE 'REVOKE ALL ON FUNCTION producao_dia_refazer() FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT EXECUTE ON FUNCTION producao_dia_refazer() TO service_role';

  -- ── 2. Enche a tabela agora ──────────────────────────────────
  r := producao_dia_refazer();

  -- ── 3. A tabela é a view? Linha a linha, nos dois sentidos ───
  SELECT count(*) INTO so_tabela FROM (SELECT * FROM producao_dia_pronta EXCEPT ALL SELECT * FROM v_producao_dia) x;
  SELECT count(*) INTO so_view   FROM (SELECT * FROM v_producao_dia EXCEPT ALL SELECT * FROM producao_dia_pronta) x;
  SELECT count(*) INTO n_tab FROM producao_dia_pronta;
  IF n_tab = 0 THEN
    RAISE EXCEPTION 'A v_producao_dia veio VAZIA: a conferência não provaria nada. NADA FOI MUDADO.';
  END IF;
  IF so_tabela > 0 OR so_view > 0 THEN
    RAISE EXCEPTION 'A tabela pronta NÃO é igual à view (% linhas só na tabela, % só na view). NADA FOI MUDADO.', so_tabela, so_view;
  END IF;

  -- ── 4. A função que o site chama passa a ler a tabela ────────
  -- Mesmo nome, mesmo parâmetro, mesmo formato. Tabela vazia (o robô
  -- nunca rodou, ou alguém a esvaziou) = lê a view, como antes.
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION producao_dia_serie(p_desde date DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql STABLE SET search_path = public AS $fn$
    BEGIN
      IF EXISTS (SELECT 1 FROM producao_dia_pronta) THEN
        RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'dia', v.dia, 'unidade', v.unidade, 'familia', v.familia,
                   'entraram', v.entraram, 'executados', v.executados,
                   'nao_executados', v.nao_executados, 'sumiram', v.sumiram,
                   'baixa_chegou', v.baixa_chegou)
                 ORDER BY v.dia, v.unidade, v.familia), '[]'::jsonb)
                  FROM producao_dia_pronta v
                 WHERE p_desde IS NULL OR v.dia >= p_desde);
      END IF;
      RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'dia', v.dia, 'unidade', v.unidade, 'familia', v.familia,
                 'entraram', v.entraram, 'executados', v.executados,
                 'nao_executados', v.nao_executados, 'sumiram', v.sumiram,
                 'baixa_chegou', v.baixa_chegou)
               ORDER BY v.dia, v.unidade, v.familia), '[]'::jsonb)
                FROM (SELECT * FROM v_producao_dia OFFSET 0) v
               WHERE p_desde IS NULL OR v.dia >= p_desde);
    END $fn$;
  $f$;
  EXECUTE 'REVOKE ALL ON FUNCTION producao_dia_serie(date) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION producao_dia_serie(date) TO authenticated, service_role';

  IF has_function_privilege('anon', 'producao_dia_refazer()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'producao_dia_refazer()', 'EXECUTE') THEN
    RAISE EXCEPTION 'A producao_dia_refazer ficou chamável por quem não é robô. NADA FOI MUDADO.';
  END IF;
  IF has_table_privilege('anon', 'producao_dia_pronta', 'SELECT') THEN
    RAISE EXCEPTION 'A tabela pronta ficou legível para o anônimo. NADA FOI MUDADO.';
  END IF;

  -- ── 5. A função como a conta logada, do jeito que o site chama ─
  SELECT min(dia) INTO piso FROM pendente_diario_os;
  IF piso IS NULL THEN SELECT min(dia) INTO piso FROM producao_dia_pronta; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'dia', v.dia, 'unidade', v.unidade, 'familia', v.familia,
           'entraram', v.entraram, 'executados', v.executados,
           'nao_executados', v.nao_executados, 'sumiram', v.sumiram,
           'baixa_chegou', v.baixa_chegou)
         ORDER BY v.dia, v.unidade, v.familia), '[]'::jsonb)
    INTO pela_view FROM v_producao_dia v WHERE v.dia >= piso;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n_vista FROM producao_dia_pronta;
  t0 := clock_timestamp(); pela_funcao := producao_dia_serie(piso);
  ms_f1 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  t0 := clock_timestamp(); PERFORM producao_dia_serie(piso);
  ms_f2 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  /* A conta logada tem de ENXERGAR a tabela inteira. Sem isto, uma
     regra de leitura errada passaria calada: a função acharia a tabela
     "vazia", cairia na view e devolveria o certo — devagar, como antes,
     e ninguém saberia que o conserto não está valendo. */
  IF n_vista IS DISTINCT FROM n_tab THEN
    RAISE EXCEPTION 'A conta logada enxerga % de % linhas da tabela pronta: a regra de leitura está errada. NADA FOI MUDADO.', n_vista, n_tab;
  END IF;
  IF jsonb_array_length(pela_funcao) = 0 THEN
    RAISE EXCEPTION 'Como conta logada a função devolve ZERO linhas de % em diante. NADA FOI MUDADO.', piso;
  END IF;
  IF pela_funcao IS DISTINCT FROM pela_view THEN
    RAISE EXCEPTION 'Como conta logada a função devolve % linhas e a view tem % de % em diante, ou o conteúdo difere. NADA FOI MUDADO.',
      jsonb_array_length(pela_funcao), jsonb_array_length(pela_view), piso;
  END IF;

  INSERT INTO producao_pronta_resultado (quando, texto) VALUES
    (rodada, '1. Tabela pronta: ' || n_tab || ' linhas, iguais às da v_producao_dia, linha a linha. Refeita em '
             || (r->>'levou_ms') || ' ms.'),
    (rodada, '2. A função, como conta logada, de ' || piso || ' em diante: ' || jsonb_array_length(pela_funcao)
             || ' linhas, iguais às da view. UM pedido: ' || ms_f1 || ' ms na primeira vez, ' || ms_f2
             || ' ms na segunda   (o limite é 8000 ms)'),
    (rodada, '3. Refazer: só os robôs. Tabela: anônimo sem leitura, conta liberada lê.');
END $pronta$;

NOTIFY pgrst, 'reload schema';
COMMIT;


-- ============================================================
-- CONFERÊNCIA — três linhas. A 2 tem de mostrar os dois tempos bem
-- abaixo de 8000. Se aparecer um ERRO com "NADA FOI MUDADO", me
-- mande o texto inteiro.
-- ============================================================
SELECT texto AS resultado
  FROM producao_pronta_resultado
 WHERE quando = (SELECT max(quando) FROM producao_pronta_resultado WHERE texto ~ '^[0-9]\.')
   AND texto ~ '^[0-9]\.'
 ORDER BY n;


-- ============================================================
-- DESFAZER — tire os "--". A função volta a ler a view a cada
-- pedido (a definição de antes está na producao_pronta_resultado,
-- primeira linha). Os robôs, sem a producao_dia_refazer, só avisam
-- no log e seguem.
-- ============================================================
-- DELETE FROM producao_dia_pronta WHERE true;      -- já basta: tabela vazia = a função lê a view
-- DROP FUNCTION IF EXISTS producao_dia_refazer();
-- NOTIFY pgrst, 'reload schema';
