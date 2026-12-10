-- ============================================================
-- idg_periodo.sql — A ABA IDG LÊ O PERÍODO NUM PEDIDO SÓ
--
-- POR QUÊ (10/12/2026, Bryan: "a aba do IDG também está lerda")
-- O site pedia a v_idg_seguro de mil em mil linhas. O PostgREST refaz
-- a view INTEIRA a cada pedido, e ela passa pela v_execucao_final,
-- que reordena a tabela de execuções toda (232 mil linhas desde a
-- carga de 07/12). Um mês tem 4 a 6 mil serviços: cinco ou seis
-- execuções da mesma conta pesada, uma esperando a outra.
--
-- O QUE FAZ: cria a função idg_periodo(início, fim), que devolve o
-- período inteiro de uma vez. NÃO MEXE NA VIEW nem na conta do IDG:
-- ela só lê a v_idg_seguro que já está no banco, com as colunas que
-- ela tiver. A trava de quem vê (pode_idg) continua na view — a
-- função roda como quem chama.
--
-- O DESFAZER ESTÁ NO SITE: sem esta função ele lê do jeito de sempre.
-- Para tirar:  DROP FUNCTION idg_periodo(date, date);
-- Rodar de novo não faz mal.
-- ============================================================

CREATE OR REPLACE FUNCTION idg_periodo(p_ini date, p_fim date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.dia, v.numero_os, v.cod_tss), '[]'::jsonb)
    FROM v_idg_seguro v
   WHERE v.dia >= p_ini AND v.dia <= p_fim;
$$;

REVOKE ALL ON FUNCTION idg_periodo(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION idg_periodo(date, date) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ── CONFERÊNCIA: o antes e o depois, medidos como a conta de quem vê o IDG ──
-- Função fechada + SELECT, o molde que funciona no SQL Editor.
CREATE OR REPLACE FUNCTION diag_idg() RETURNS TABLE (linha text)
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
DECLARE
  uid uuid; t0 timestamptz; ms1 numeric; ms2 numeric; pag numeric; qtd bigint; n int;
  ini date := date_trunc('month', current_date)::date;
BEGIN
  SELECT id INTO uid FROM perfis WHERE pode_idg LIMIT 1;
  IF uid IS NULL THEN linha := 'ERRO    nenhuma conta tem a caixinha IDG — não há como medir'; RETURN NEXT; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    t0 := clock_timestamp();
    SELECT jsonb_array_length(idg_periodo(ini, current_date)) INTO qtd;
    ms1 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
    t0 := clock_timestamp();
    PERFORM idg_periodo(ini, current_date);
    ms2 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
    t0 := clock_timestamp();
    SELECT count(*) INTO n FROM (SELECT * FROM v_idg_seguro WHERE dia >= ini AND dia <= current_date ORDER BY dia, numero_os, cod_tss LIMIT 1000) q;
    pag := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
    linha := 'PERIODO de ' || ini || ' até hoje: ' || qtd || ' serviços' || CASE WHEN qtd = 0 THEN '  ← ZERO: a trava não reconheceu a conta, a medida NÃO vale' ELSE '' END; RETURN NEXT;
    linha := 'DEPOIS  um pedido só: ' || ms1 || ' ms na primeira vez, ' || ms2 || ' ms na segunda   (o limite da conta logada é 8000 ms)'; RETURN NEXT;
    linha := 'ANTES   ' || ((qtd / 1000)::int + 1) || ' pedidos de mil, ' || pag || ' ms cada com a view já na memória → ~' || round(((qtd / 1000)::int + 1) * pag / 1000, 1) || ' s em fila'; RETURN NEXT;
  EXCEPTION WHEN OTHERS THEN
    linha := 'ERRO    ' || SQLSTATE || ' ' || SQLERRM; RETURN NEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RETURN QUERY SELECT 'QUEM    ' || r || CASE WHEN has_function_privilege(r, 'idg_periodo(date,date)', 'EXECUTE') THEN ' pode chamar' ELSE ' NÃO pode chamar' END
                 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r;
  linha := 'VIEW    v_idg_seguro: ' || regexp_replace(pg_get_viewdef('v_idg_seguro'::regclass, true), '\s+', ' ', 'g'); RETURN NEXT;
  IF to_regclass('public.v_idg') IS NOT NULL THEN
    linha := 'VIEW    v_idg: ' || regexp_replace(pg_get_viewdef('v_idg'::regclass, true), '\s+', ' ', 'g'); RETURN NEXT;
  END IF;
END $$;
REVOKE ALL ON FUNCTION diag_idg() FROM PUBLIC, anon, authenticated;

SELECT linha FROM diag_idg();
