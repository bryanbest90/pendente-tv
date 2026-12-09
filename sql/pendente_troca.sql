-- ============================================================
-- A CARTEIRA PASSA A SER TROCADA DE UMA VEZ SÓ.
--
-- O DEFEITO QUE ISTO FECHA (CLAUDE.md, Dados — "a carteira é trocada em
-- TRÊS PASSOS, e quem lê no meio lê pedaço"): o robô apagava a
-- `pendente_os`, inseria de 500 em 500 e só no fim gravava o
-- `pendente_meta`. Três pedidos separados; quem abrisse o site nesses
-- segundos recebia 12 serviços de 920 com cara de carteira inteira. Em
-- 08/12/2026 o site ganhou a conferência contra o `total_rows` — "o
-- cinto, não o freio". Este arquivo é o freio.
--
-- COMO: a função `pendente_trocar(p_linhas, p_total)` recebe a carteira
-- inteira num pedido só e, dentro de UMA transação, apaga a antiga,
-- grava a nova e atualiza o `pendente_meta`. Quem estiver lendo vê a
-- carteira antiga inteira até o instante em que a nova está pronta
-- inteira. Não existe mais "o meio".
--
-- O tamanho do pedido não é novidade: o `conferir_lote` já recebe a
-- carteira inteira num pedido só, toda hora, desde outubro.
--
-- QUATRO ESCOLHAS QUE NÃO SÃO DESCUIDO:
--
--   1. `DELETE ... WHERE true`, e NÃO `TRUNCATE` (que é o que o
--      `limpar_pendente` usa). TRUNCATE não respeita quem já estava
--      lendo: a tabela aparece VAZIA para uma leitura que começou
--      antes. Com DELETE a leitura antiga continua vendo as linhas
--      antigas. O preço: o `id` deixa de recomeçar do 1 a cada rodada,
--      e não há nada no site nem nos robôs que dependa disso (a leitura
--      ordena por `id`, não conta a partir dele). O `WHERE true` existe
--      porque o banco recusa DELETE sem WHERE para a conta dos robôs.
--   2. Carteira VAZIA é recusada, e contagem que não bate também. O
--      remetente diz quantas linhas mandou; chegando outro número, o
--      pedido veio cortado e a carteira anterior fica.
--   3. A trava é a mesma do `limpar_pendente`, de duas peças: sem
--      identidade é o robô e passa; com identidade precisa da
--      permissão Importar; e é o `REVOKE ... FROM PUBLIC, anon` que
--      impede o anônimo — que também vem sem identidade — de chegar ao
--      corpo.
--   4. O ENSAIO. Antes de valer, o próprio arquivo troca a carteira de
--      verdade POR ELA MESMA, confere que saiu idêntica e na mesma
--      ordem, confere as três recusas — e DESFAZ o ensaio inteiro. Se
--      qualquer conferência falhar, a função não é nem criada. Nada do
--      ensaio fica no banco: nem linha, nem hora do `pendente_meta`.
--
-- O ROBÔ E O SITE TÊM O DESFAZER DENTRO DELES: sem esta função no banco
-- eles gravam em três passos, como sempre. Então a ordem não importa —
-- rodar este arquivo antes ou depois de atualizar o robô dá no mesmo.
-- Para voltar atrás: DROP FUNCTION pendente_trocar(jsonb, integer);
--
-- NÃO RODE ENTRE OS MINUTOS :48 E :58 — é quando o robô está gravando
-- pelo caminho antigo, e o ensaio se recusa a rodar com a carteira pela
-- metade (ele avisa e não muda nada; é só rodar de novo).
-- ============================================================

-- O diário das trocas. Uma linha por carteira gravada: quando, quantos
-- serviços, quanto levou, quem mandou. É o que faltou em 09/12/2026
-- para responder "a rodada das 12:50 gravou?" sem ter de ir ao log da
-- máquina dos robôs.
CREATE TABLE IF NOT EXISTS pendente_troca_log (
  n      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando timestamptz NOT NULL DEFAULT clock_timestamp(),
  total  integer,
  ms     integer,
  quem   text,
  obs    text
);
ALTER TABLE pendente_troca_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pendente_troca_log FROM PUBLIC, anon, authenticated;

DO $instalar$
DECLARE
  n_antes bigint; n_meta bigint; meta_antes timestamptz; meta_no_ensaio timestamptz; meta_depois timestamptz;
  ass_antes text; ass_ensaio text; ass_depois text;
  carga jsonb; ordem_ok boolean; devolveu integer; total_meta integer;
  recusou_total boolean; recusou_vazia boolean; recusou_conta boolean; intacta_apos_recusas boolean;
  entradas_antes bigint; entradas_ensaio bigint;
  t0 timestamptz; ms integer; erro text; falhas text := '';
  q_ass text := 'SELECT count(*) || '':'' || COALESCE(md5(string_agg(md5(dados::text), '''' ORDER BY id)), ''-'') FROM pendente_os';
BEGIN
  -- ── A função ──────────────────────────────────────────────────
  EXECUTE $f$
    CREATE OR REPLACE FUNCTION public.pendente_trocar(p_linhas jsonb, p_total integer)
    RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $corpo$
    DECLARE
      n integer;
      t0 timestamptz := clock_timestamp();
    BEGIN
      IF auth.uid() IS NOT NULL AND NOT sou_importador() THEN
        RAISE EXCEPTION 'sem permissão: gravar a carteira exige a permissão Importar';
      END IF;
      IF p_linhas IS NULL OR jsonb_typeof(p_linhas) <> 'array' THEN
        RAISE EXCEPTION 'pendente_trocar: esperava a lista de serviços, veio %', COALESCE(jsonb_typeof(p_linhas), 'nada');
      END IF;
      n := jsonb_array_length(p_linhas);
      IF n = 0 THEN
        RAISE EXCEPTION 'pendente_trocar: carteira VAZIA recusada — a anterior fica no lugar';
      END IF;
      IF p_total IS DISTINCT FROM n THEN
        RAISE EXCEPTION 'pendente_trocar: chegaram % linhas e o remetente disse % — pedido cortado, a carteira anterior fica', n, p_total;
      END IF;

      -- Um escritor de cada vez: robô e importação manual não se cruzam.
      PERFORM pg_advisory_xact_lock(hashtext('pendente_trocar'));

      DELETE FROM pendente_os WHERE true;
      INSERT INTO pendente_os (dados)
      SELECT e.linha FROM jsonb_array_elements(p_linhas) WITH ORDINALITY AS e(linha, ordem)
       ORDER BY e.ordem;

      UPDATE pendente_meta SET updated_at = clock_timestamp(), total_rows = n WHERE id = 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'pendente_trocar: o pendente_meta não tem a linha id=1 — nada foi trocado';
      END IF;

      INSERT INTO pendente_troca_log (total, ms, quem)
      VALUES (n, round(extract(epoch FROM clock_timestamp() - t0) * 1000)::integer,
              COALESCE(auth.uid()::text, 'robô'));
      RETURN n;
    END
    $corpo$
  $f$;
  REVOKE ALL ON FUNCTION public.pendente_trocar(jsonb, integer) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.pendente_trocar(jsonb, integer) TO authenticated, service_role;

  -- ── O estado de agora ─────────────────────────────────────────
  SELECT count(*) INTO n_antes FROM pendente_os;
  SELECT updated_at, total_rows INTO meta_antes, n_meta FROM pendente_meta WHERE id = 1;
  IF n_antes = 0 OR n_antes IS DISTINCT FROM n_meta THEN
    RAISE EXCEPTION 'A carteira está pela metade agora (% linhas na tabela, % no pendente_meta): o robô deve estar gravando. NADA FOI MUDADO — rode de novo daqui a um minuto.',
      n_antes, COALESCE(n_meta::text, 'nada');
  END IF;
  EXECUTE q_ass INTO ass_antes;
  SELECT count(*) INTO entradas_antes FROM os_entrada;

  -- ── O ENSAIO: troca a carteira por ela mesma, confere, DESFAZ ──
  -- Tudo o que acontece dentro deste BEGIN é desfeito pelo RAISE do
  -- fim (é para isso que ele existe). Só as variáveis sobrevivem.
  BEGIN
    SELECT jsonb_agg(dados ORDER BY id) INTO carga FROM pendente_os;

    t0 := clock_timestamp();
    devolveu := pendente_trocar(carga, n_antes::integer);
    ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000)::integer;

    EXECUTE q_ass INTO ass_ensaio;
    SELECT (SELECT jsonb_agg(dados ORDER BY id) FROM pendente_os) = carga INTO ordem_ok;
    SELECT updated_at, total_rows INTO meta_no_ensaio, total_meta FROM pendente_meta WHERE id = 1;
    SELECT count(*) INTO entradas_ensaio FROM os_entrada;

    -- As três recusas. Cada uma tem de levantar erro E não tocar em nada.
    BEGIN PERFORM pendente_trocar(carga, n_antes::integer + 1); recusou_total := false;
    EXCEPTION WHEN OTHERS THEN recusou_total := true; END;
    BEGIN PERFORM pendente_trocar('[]'::jsonb, 0); recusou_vazia := false;
    EXCEPTION WHEN OTHERS THEN recusou_vazia := true; END;
    -- uma conta logada que ninguém liberou (um id que não existe na perfis)
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e5a1', true);
    PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000e5a1","role":"authenticated"}', true);
    BEGIN PERFORM pendente_trocar(carga, n_antes::integer); recusou_conta := false;
    EXCEPTION WHEN OTHERS THEN recusou_conta := true; END;
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
    SELECT (SELECT jsonb_agg(dados ORDER BY id) FROM pendente_os) = carga INTO intacta_apos_recusas;

    RAISE EXCEPTION 'ENSAIO_DESFEITO';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ENSAIO_DESFEITO' THEN erro := SQLSTATE || ' ' || SQLERRM; END IF;
  END;

  -- ── Depois do ensaio: tem de estar tudo como antes ────────────
  EXECUTE q_ass INTO ass_depois;
  SELECT updated_at INTO meta_depois FROM pendente_meta WHERE id = 1;

  IF erro IS NOT NULL THEN falhas := falhas || E'\n· o ensaio levantou erro: ' || erro; END IF;
  IF erro IS NULL THEN
    IF devolveu IS DISTINCT FROM n_antes::integer THEN falhas := falhas || E'\n· a função devolveu ' || COALESCE(devolveu::text, 'nada') || ' e a carteira tem ' || n_antes; END IF;
    IF split_part(ass_ensaio, ':', 1) IS DISTINCT FROM n_antes::text THEN falhas := falhas || E'\n· depois da troca a carteira ficou com ' || split_part(ass_ensaio, ':', 1) || ' linhas, e eram ' || n_antes; END IF;
    IF ordem_ok IS NOT TRUE THEN falhas := falhas || E'\n· a carteira não saiu idêntica, ou saiu fora de ordem'; END IF;
    IF total_meta IS DISTINCT FROM n_antes::integer THEN falhas := falhas || E'\n· o pendente_meta ficou com total ' || COALESCE(total_meta::text, 'nada'); END IF;
    IF meta_no_ensaio IS NOT DISTINCT FROM meta_antes THEN falhas := falhas || E'\n· o pendente_meta não mudou de hora — o site não seria avisado'; END IF;
    IF recusou_total IS NOT TRUE THEN falhas := falhas || E'\n· ACEITOU um pedido com a contagem errada'; END IF;
    IF recusou_vazia IS NOT TRUE THEN falhas := falhas || E'\n· ACEITOU uma carteira vazia'; END IF;
    IF recusou_conta IS NOT TRUE THEN falhas := falhas || E'\n· ACEITOU uma conta logada sem a permissão Importar'; END IF;
    IF intacta_apos_recusas IS NOT TRUE THEN falhas := falhas || E'\n· uma recusa mexeu na carteira'; END IF;
  END IF;
  IF ass_depois IS DISTINCT FROM ass_antes OR meta_depois IS DISTINCT FROM meta_antes THEN
    falhas := falhas || E'\n· O ENSAIO NÃO FOI DESFEITO POR INTEIRO (carteira ou pendente_meta diferentes de antes)';
  END IF;

  IF falhas <> '' THEN
    RAISE EXCEPTION E'O ensaio da troca de uma vez NÃO passou. NADA FOI MUDADO — a função não foi criada e a carteira está como estava.%', falhas;
  END IF;

  INSERT INTO pendente_troca_log (total, ms, quem, obs) VALUES
    (n_antes, ms, 'ENSAIO', '1. Ensaio com a carteira de verdade: ' || n_antes || ' serviços trocados por eles mesmos — idênticos e na mesma ordem'),
    (n_antes, ms, 'ENSAIO', '2. A troca inteira levou ' || ms || ' ms (o limite da conta dos robôs é 8000 ms)'),
    (n_antes, ms, 'ENSAIO', '3. O pendente_meta foi avisado dentro da mesma troca (total ' || total_meta || ')'),
    (n_antes, ms, 'ENSAIO', '4. Recusou: contagem errada, carteira vazia e conta logada sem a permissão Importar — sem tocar na carteira'),
    (n_antes, ms, 'ENSAIO', '5. Entradas novas que o gatilho gravaria com a mesma carteira: ' || (entradas_ensaio - entradas_antes) || ' (tem de ser 0)'),
    (n_antes, ms, 'ENSAIO', '6. O ensaio foi desfeito: a carteira e a hora do pendente_meta estão exatamente como antes');

  -- O PostgREST só enxerga função nova depois de reler o esquema.
  PERFORM pg_notify('pgrst', 'reload schema');
END $instalar$;

-- ============================================================
-- CONFERÊNCIA — seis linhas do ensaio. Se em vez delas vier um erro em
-- vermelho, nada foi mudado: me mande o texto inteiro.
--
-- A linha 2 é a que eu preciso ver: o tempo da troca no banco de
-- verdade. Acima de uns 4000 ms eu quero saber antes de confiar.
-- ============================================================
SELECT obs AS resultado
  FROM pendente_troca_log
 WHERE quem = 'ENSAIO'
   AND quando >= (SELECT max(quando) - interval '5 seconds' FROM pendente_troca_log WHERE quem = 'ENSAIO')
 ORDER BY n;

-- Depois, para ver as trocas de verdade (uma linha por rodada do robô):
--   SELECT quando, total, ms, quem FROM pendente_troca_log
--    WHERE quem <> 'ENSAIO' ORDER BY n DESC LIMIT 30;
