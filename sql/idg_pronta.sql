-- ============================================================
-- IDG — A CONTA SAI PRONTA (02/01/2027)
--
-- Rode no SQL Editor do Supabase. Rodar de novo é inofensivo.
--
-- POR QUÊ: medido no banco de verdade em 02/01/2027. A aba IDG levou
-- 14 s para abrir: a `idg_periodo` passou dos 8 s da conta logada
-- (8,3 s, cortada), o site esperou 2 s e a segunda tentativa veio em
-- 4,1 s. O `diag_idg()` do mesmo dia: 10,6 s na primeira vez e 0,8 s
-- na segunda, para um período de DOIS dias. A conta é a mesma para
-- qualquer período — a `v_idg` relê a tabela de execuções inteira — e
-- é refeita a cada abertura da aba.
--
-- O CONSERTO é o molde da Produção (sql/producao_pronta.sql): a conta
-- pesada é feita pelo ROBÔ de execuções, uma vez por rodada, e
-- guardada numa tabela (`idg_pronta`). A aba só lê a tabela.
--   * `idg_refazer()`: refaz a tabela a partir da v_idg. Só a chave de
--     serviço (os robôs) chama. 120 s de limite próprio.
--   * `idg_periodo(início, fim)`: a MESMA função que o site já chama,
--     com a mesma resposta. Agora lê a tabela.
--   * `idg_pronta_estado()`: de quando é a tabela e se ela está valendo
--     (para a aba escrever isso na tela). Só para quem vê o IDG.
--
-- TABELA VELHA NÃO É USADA. Ela só vale se foi refeita há menos de 36
-- HORAS (o robô refaz toda noite; 36 h é uma noite perdida com folga).
-- Mais velha que isso, ou vazia, a função volta a ler a view — devagar
-- e certa, como era. É o que faz a ORDEM NÃO IMPORTAR: rodar este SQL
-- sem atualizar os robôs não congela o IDG, só o deixa rápido por 36 h.
-- A regra mora num lugar só, a `idg_pronta_vale()`.
--
-- A REGRA DO IDG NÃO MUDA: a tabela é cópia da `v_idg` que está no
-- banco, coluna por coluna. A conferência abaixo compara as duas
-- linha a linha, e compara o que a função devolvia ANTES com o que
-- devolve DEPOIS, como a conta de quem vê o IDG. Diferindo, NADA é
-- mudado.
--
-- QUEM VÊ CONTINUA SENDO SÓ QUEM TEM A CAIXINHA IDG (`perfis.pode_idg`),
-- e a trava continua no banco: a tabela só mostra linha a quem tem a
-- caixinha, e a função devolve vazio para quem não tem.
--
-- O QUE MUDA O IDG E QUANDO A TABELA É REFEITA:
--   * as execuções — o robô de execuções refaz a tabela no fim de cada
--     rodada (00:30, e quando for rodado à mão);
--   * a régua (`isap_tss`) e as exceções (`isap_excecao`), mexidas à
--     mão. QUEM MEXER NELAS RODA, DEPOIS:   SELECT idg_refazer();
--   * se um dia a `v_idg` ganhar ou perder coluna: rodar ESTE arquivo
--     de novo (ele recria a tabela no formato da view).
--
-- O DESFAZER está no fim do arquivo.
-- ============================================================

BEGIN;

-- Quem vê o IDG. A MESMA pergunta da v_idg_seguro, numa função, para a
-- regra de leitura da tabela poder usá-la.
CREATE OR REPLACE FUNCTION ve_idg() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM perfis p WHERE p.id = auth.uid() AND p.pode_idg);
$$;
REVOKE ALL ON FUNCTION ve_idg() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ve_idg() TO authenticated, service_role;

-- A tabela nasce da view, com as mesmas colunas e tipos. É dado
-- derivado: recriá-la a cada rodada deste arquivo a mantém no formato
-- da view que estiver no banco.
DROP TABLE IF EXISTS idg_pronta;
CREATE TABLE idg_pronta AS SELECT * FROM v_idg WITH NO DATA;
CREATE INDEX idg_pronta_dia ON idg_pronta (dia);
ALTER TABLE idg_pronta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON idg_pronta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON idg_pronta TO authenticated;
CREATE POLICY idg_pronta_ler ON idg_pronta
  FOR SELECT TO authenticated USING ((SELECT ve_idg()));

-- De quando é a tabela. Uma linha só.
CREATE TABLE IF NOT EXISTS idg_pronta_meta (
  id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  refeito_em timestamptz,
  linhas     int,
  levou_ms   int
);
ALTER TABLE idg_pronta_meta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON idg_pronta_meta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON idg_pronta_meta TO authenticated;
DROP POLICY IF EXISTS idg_pronta_meta_ler ON idg_pronta_meta;
CREATE POLICY idg_pronta_meta_ler ON idg_pronta_meta
  FOR SELECT TO authenticated USING ((SELECT ve_idg()));

-- A tabela está valendo? Tem linhas E foi refeita há menos de 36 horas.
-- É a ÚNICA regra de "valendo": a idg_periodo e a idg_pronta_estado
-- perguntam aqui. Só devolve sim ou não.
CREATE OR REPLACE FUNCTION idg_pronta_vale() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM idg_pronta_meta m WHERE m.id = 1 AND m.refeito_em > now() - interval '36 hours')
     AND EXISTS (SELECT 1 FROM idg_pronta);
$$;
REVOKE ALL ON FUNCTION idg_pronta_vale() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION idg_pronta_vale() TO authenticated, service_role;

-- O que a aba escreve na tela: de quando é a conta e se está valendo.
-- Quem não vê o IDG recebe nulo.
CREATE OR REPLACE FUNCTION idg_pronta_estado() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN ve_idg() THEN
    (SELECT jsonb_build_object('refeito_em', m.refeito_em, 'linhas', m.linhas, 'levou_ms', m.levou_ms,
                               'valendo', idg_pronta_vale())
       FROM idg_pronta_meta m WHERE m.id = 1)
  END;
$$;
REVOKE ALL ON FUNCTION idg_pronta_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION idg_pronta_estado() TO authenticated, service_role;

-- Onde fica o que a conferência mediu.
CREATE TABLE IF NOT EXISTS idg_pronta_resultado (
  n      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando timestamptz NOT NULL DEFAULT now(),
  texto  text NOT NULL
);
ALTER TABLE idg_pronta_resultado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON idg_pronta_resultado FROM PUBLIC, anon, authenticated;


DO $pronta$
DECLARE
  uid_sim uuid; uid_nao uuid;
  rodada timestamptz := clock_timestamp();
  t0 timestamptz;
  r jsonb;
  ini date := (date_trunc('month', current_date) - interval '1 month')::date;   -- o mês passado e este
  fim date := current_date;
  antes jsonb; depois jsonb; pelo_nao jsonb; velha jsonb; est jsonb; est_nao jsonb; vale_velha boolean; guardado timestamptz;
  so_tabela int; so_view int; n_tab int; n_vista int; n_vista_nao int := 0;
  so_antes int; so_depois int;
  ms_antes numeric; ms_f1 numeric; ms_f2 numeric;
  def_antiga text;
BEGIN
  SELECT id INTO uid_sim FROM perfis WHERE pode_idg LIMIT 1;
  IF uid_sim IS NULL THEN
    RAISE EXCEPTION 'Nenhuma conta tem a caixinha IDG marcada: não há como conferir. NADA FOI MUDADO.';
  END IF;
  SELECT id INTO uid_nao FROM perfis WHERE NOT pode_idg LIMIT 1;

  -- A função de hoje fica guardada (para o desfazer) — só a primeira,
  -- a que lia a view.
  SELECT pg_get_functiondef('idg_periodo(date,date)'::regprocedure) INTO def_antiga;
  INSERT INTO idg_pronta_resultado (quando, texto)
  SELECT rodada, 'DEFINIÇÃO ANTERIOR DA idg_periodo:' || E'\n' || def_antiga
   WHERE NOT EXISTS (SELECT 1 FROM idg_pronta_resultado WHERE texto LIKE 'DEFINIÇÃO ANTERIOR%');

  -- ── 0. O ANTES: o que a conta de quem vê o IDG recebe pela VIEW ──
  -- (não pela função de hoje: rodando este arquivo pela segunda vez ela
  -- já leria a tabela, e a comparação não provaria nada)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid_sim, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid_sim::text, true);
  SET LOCAL ROLE authenticated;
  t0 := clock_timestamp();
  SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.dia, v.numero_os, v.cod_tss), '[]'::jsonb) INTO antes
    FROM v_idg_seguro v WHERE v.dia >= ini AND v.dia <= fim;
  ms_antes := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF jsonb_array_length(antes) = 0 THEN
    RAISE EXCEPTION 'De % a % a v_idg_seguro não devolveu NENHUM serviço à conta que vê o IDG: a conferência não provaria nada. NADA FOI MUDADO.', ini, fim;
  END IF;

  -- ── 1. Quem refaz a tabela ───────────────────────────────────
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION idg_refazer() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
    DECLARE t0 timestamptz := clock_timestamp(); apagadas int; novas int; ms int;
    BEGIN
      DELETE FROM idg_pronta WHERE true;   -- WHERE: o banco carrega o safeupdate
      GET DIAGNOSTICS apagadas = ROW_COUNT;
      INSERT INTO idg_pronta SELECT * FROM v_idg;
      GET DIAGNOSTICS novas = ROW_COUNT;
      /* Conta que volta vazia não apaga uma tabela cheia: é sinal de
         que alguma coisa por baixo quebrou, e o IDG de ontem é melhor
         que um IDG em branco. O erro desfaz o DELETE. */
      IF novas = 0 AND apagadas > 0 THEN
        RAISE EXCEPTION 'A v_idg voltou VAZIA; a tabela pronta (% linhas) ficou como estava.', apagadas;
      END IF;
      ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
      INSERT INTO idg_pronta_meta (id, refeito_em, linhas, levou_ms) VALUES (1, now(), novas, ms)
        ON CONFLICT (id) DO UPDATE SET refeito_em = EXCLUDED.refeito_em, linhas = EXCLUDED.linhas, levou_ms = EXCLUDED.levou_ms;
      RETURN jsonb_build_object('linhas', novas, 'levou_ms', ms);
    END $fn$;
  $f$;
  EXECUTE 'ALTER FUNCTION idg_refazer() SET statement_timeout TO ''120s''';
  EXECUTE 'REVOKE ALL ON FUNCTION idg_refazer() FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT EXECUTE ON FUNCTION idg_refazer() TO service_role';

  -- ── 2. Enche a tabela agora ──────────────────────────────────
  r := idg_refazer();

  -- ── 3. A tabela é a view? Linha a linha, nos dois sentidos ───
  SELECT count(*) INTO n_tab FROM idg_pronta;
  IF n_tab = 0 THEN
    RAISE EXCEPTION 'A v_idg veio VAZIA: a conferência não provaria nada. NADA FOI MUDADO.';
  END IF;
  SELECT count(*) INTO so_tabela FROM (SELECT * FROM idg_pronta EXCEPT ALL SELECT * FROM v_idg) x;
  SELECT count(*) INTO so_view   FROM (SELECT * FROM v_idg EXCEPT ALL SELECT * FROM idg_pronta) x;
  IF so_tabela > 0 OR so_view > 0 THEN
    RAISE EXCEPTION 'A tabela pronta NÃO é igual à v_idg (% linhas só na tabela, % só na view). NADA FOI MUDADO.', so_tabela, so_view;
  END IF;

  -- ── 4. A função que o site chama passa a ler a tabela ────────
  -- Mesmo nome, mesmos parâmetros, mesma resposta. Quem não tem a
  -- caixinha recebe vazio (como sempre recebeu). Tabela vazia ou velha
  -- (idg_pronta_vale) = lê a view, como antes.
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION idg_periodo(p_ini date, p_fim date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SET search_path = public AS $fn$
    BEGIN
      IF NOT ve_idg() THEN RETURN '[]'::jsonb; END IF;
      IF idg_pronta_vale() THEN
        RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.dia, v.numero_os, v.cod_tss), '[]'::jsonb)
                  FROM idg_pronta v
                 WHERE v.dia >= p_ini AND v.dia <= p_fim);
      END IF;
      RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.dia, v.numero_os, v.cod_tss), '[]'::jsonb)
                FROM v_idg_seguro v
               WHERE v.dia >= p_ini AND v.dia <= p_fim);
    END $fn$;
  $f$;
  EXECUTE 'REVOKE ALL ON FUNCTION idg_periodo(date, date) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION idg_periodo(date, date) TO authenticated, service_role';

  IF has_function_privilege('anon', 'idg_refazer()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'idg_refazer()', 'EXECUTE') THEN
    RAISE EXCEPTION 'A idg_refazer ficou chamável por quem não é robô. NADA FOI MUDADO.';
  END IF;
  IF has_function_privilege('anon', 'idg_periodo(date,date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A idg_periodo ficou chamável pelo anônimo. NADA FOI MUDADO.';
  END IF;
  IF has_function_privilege('anon', 'idg_pronta_estado()', 'EXECUTE') OR has_function_privilege('anon', 'idg_pronta_vale()', 'EXECUTE')
     OR has_function_privilege('anon', 've_idg()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Uma das rotinas novas ficou chamável pelo anônimo. NADA FOI MUDADO.';
  END IF;
  IF has_table_privilege('anon', 'idg_pronta', 'SELECT') OR has_table_privilege('anon', 'idg_pronta_meta', 'SELECT') THEN
    RAISE EXCEPTION 'A tabela pronta ficou legível para o anônimo. NADA FOI MUDADO.';
  END IF;
  IF has_table_privilege('authenticated', 'idg_pronta', 'INSERT') OR has_table_privilege('authenticated', 'idg_pronta', 'UPDATE')
     OR has_table_privilege('authenticated', 'idg_pronta', 'DELETE') THEN
    RAISE EXCEPTION 'A conta logada ficou podendo escrever na tabela pronta. NADA FOI MUDADO.';
  END IF;

  -- ── 5. Como a conta que VÊ o IDG, do jeito que o site chama ──
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid_sim, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid_sim::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n_vista FROM idg_pronta;
  t0 := clock_timestamp(); depois := idg_periodo(ini, fim);
  ms_f1 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  t0 := clock_timestamp(); PERFORM idg_periodo(ini, fim);
  ms_f2 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  est := idg_pronta_estado();
  RESET ROLE;

  -- ── 5b. Tabela VELHA (37 h) não pode ser usada ───────────────
  -- Envelhece a marca, estraga uma linha da tabela de propósito e
  -- pergunta de novo: a resposta tem de vir da VIEW (igual ao "antes"),
  -- não da tabela estragada. Depois desfaz as duas coisas.
  SELECT refeito_em INTO guardado FROM idg_pronta_meta WHERE id = 1;
  UPDATE idg_pronta_meta SET refeito_em = now() - interval '37 hours' WHERE id = 1;
  DELETE FROM idg_pronta WHERE dia >= ini;
  vale_velha := idg_pronta_vale();
  SET LOCAL ROLE authenticated;
  velha := idg_periodo(ini, fim);
  RESET ROLE;
  PERFORM idg_refazer();
  UPDATE idg_pronta_meta SET refeito_em = guardado WHERE id = 1;
  UPDATE idg_pronta_meta SET refeito_em = now() WHERE id = 1 AND guardado IS NULL;

  -- ── 6. Como uma conta que NÃO tem a caixinha ─────────────────
  IF uid_nao IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid_nao, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid_nao::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n_vista_nao FROM idg_pronta;
    pelo_nao := idg_periodo(ini, fim);
    est_nao := idg_pronta_estado();
    RESET ROLE;
  END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  /* A conta que vê tem de ENXERGAR a tabela inteira. Sem isto, uma
     regra de leitura errada passaria calada: a função devolveria
     menos linhas, ou acharia a tabela "vazia" e cairia na view —
     certo e devagar, como antes, e ninguém saberia. */
  IF n_vista IS DISTINCT FROM n_tab THEN
    RAISE EXCEPTION 'A conta que vê o IDG enxerga % de % linhas da tabela pronta: a regra de leitura está errada. NADA FOI MUDADO.', n_vista, n_tab;
  END IF;
  IF uid_nao IS NOT NULL AND (n_vista_nao <> 0 OR jsonb_array_length(pelo_nao) <> 0) THEN
    RAISE EXCEPTION 'Uma conta SEM a caixinha IDG enxerga % linhas da tabela e recebe % da função. NADA FOI MUDADO.', n_vista_nao, jsonb_array_length(pelo_nao);
  END IF;

  IF uid_nao IS NOT NULL AND est_nao IS NOT NULL THEN
    RAISE EXCEPTION 'Uma conta SEM a caixinha IDG recebe o estado da tabela pronta (%). NADA FOI MUDADO.', est_nao;
  END IF;
  IF est IS NULL OR (est->>'valendo') IS DISTINCT FROM 'true' OR (est->>'linhas')::int IS DISTINCT FROM n_tab THEN
    RAISE EXCEPTION 'Recém-refeita, a tabela não aparece como valendo para quem vê o IDG (%). NADA FOI MUDADO.', est;
  END IF;
  IF vale_velha OR velha IS DISTINCT FROM antes THEN
    RAISE EXCEPTION 'Tabela de 37 horas: valendo = %, e a função devolveu % serviços (a view tem %). Tabela velha não pode ser usada. NADA FOI MUDADO.',
      vale_velha, jsonb_array_length(velha), jsonb_array_length(antes);
  END IF;
  IF NOT idg_pronta_vale() OR (SELECT count(*) FROM idg_pronta) <> n_tab THEN
    RAISE EXCEPTION 'Depois do ensaio da tabela velha ela não voltou ao que era. NADA FOI MUDADO.';
  END IF;

  -- O que a função devolve agora é o que a view devolvia? Serviço a serviço.
  SELECT count(*) INTO so_antes  FROM (SELECT e FROM jsonb_array_elements(antes) e  EXCEPT ALL SELECT e FROM jsonb_array_elements(depois) e) x;
  SELECT count(*) INTO so_depois FROM (SELECT e FROM jsonb_array_elements(depois) e EXCEPT ALL SELECT e FROM jsonb_array_elements(antes) e) x;
  IF so_antes > 0 OR so_depois > 0 OR jsonb_array_length(depois) <> jsonb_array_length(antes) THEN
    RAISE EXCEPTION 'De % a %, a função devolvia % serviços pela view e devolve % pela tabela (% só antes, % só depois). NADA FOI MUDADO.',
      ini, fim, jsonb_array_length(antes), jsonb_array_length(depois), so_antes, so_depois;
  END IF;
  IF depois IS DISTINCT FROM antes THEN
    RAISE EXCEPTION 'De % a %, os mesmos % serviços vêm em OUTRA ORDEM pela tabela. NADA FOI MUDADO.', ini, fim, jsonb_array_length(depois);
  END IF;

  INSERT INTO idg_pronta_resultado (quando, texto) VALUES
    (rodada, '1. Tabela pronta: ' || n_tab || ' serviços, iguais aos da v_idg, linha a linha. Refeita em ' || (r->>'levou_ms') || ' ms.'),
    (rodada, '2. De ' || ini || ' a ' || fim || ', como a conta que vê o IDG: ' || jsonb_array_length(depois)
             || ' serviços, os mesmos da view e na mesma ordem. Pela view: ' || ms_antes || ' ms. Pela tabela: '
             || ms_f1 || ' ms na primeira vez, ' || ms_f2 || ' ms na segunda   (o limite é 8000 ms)'),
    (rodada, '3. Conta sem a caixinha IDG: ' || CASE WHEN uid_nao IS NULL THEN 'não há nenhuma para provar'
             ELSE 'enxerga 0 linhas e recebe 0 serviços' END || '. Refazer: só os robôs. Anônimo: nada.'),
    (rodada, '4. Tabela de 37 horas (ensaiada e desfeita): a função a ignorou e leu a view — certo. Ela só vale por 36 horas depois de refeita.');
END $pronta$;

NOTIFY pgrst, 'reload schema';
COMMIT;


-- ============================================================
-- CONFERÊNCIA — quatro linhas. A 2 tem de mostrar os tempos "pela
-- tabela" bem abaixo de 8000. Se aparecer um ERRO com "NADA FOI
-- MUDADO", me mande o texto inteiro.
-- ============================================================
SELECT texto AS resultado
  FROM idg_pronta_resultado
 WHERE quando = (SELECT max(quando) FROM idg_pronta_resultado WHERE texto ~ '^[0-9]\.')
   AND texto ~ '^[0-9]\.'
 ORDER BY n;


-- ============================================================
-- DESFAZER — tire os "--". Com a tabela vazia a função volta a ler a
-- view a cada pedido (devagar, como era). Os robôs, sem a
-- idg_refazer, só avisam no log e seguem.
-- ============================================================
-- DROP FUNCTION IF EXISTS idg_refazer();
-- DELETE FROM idg_pronta WHERE true;
-- DELETE FROM idg_pronta_meta WHERE true;
-- NOTIFY pgrst, 'reload schema';
