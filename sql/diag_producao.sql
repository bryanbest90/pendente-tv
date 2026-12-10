-- ============================================================
-- diag_producao.sql — QUANTO CUSTA ABRIR A ABA PRODUÇÃO
--
-- SÓ MEDE. Não muda view, tabela nem permissão. Cria uma função
-- fechada (ninguém além do dono a chama), roda, e o resultado é a
-- lista de linhas que aparece embaixo. Rodar de novo não faz mal.
--
-- POR QUE EXISTE (10/12/2026)
-- O botão "Relatório do período" demorava dezenas de segundos para
-- aparecer. A causa do BOTÃO estava no site e já foi consertada lá:
-- ele esperava o fim de uma fila de quatro leituras do gráfico. O
-- que este arquivo responde é a outra metade — quanto custa cada
-- uma dessas leituras NO BANCO DE VERDADE. O PostgREST entrega mil
-- linhas por pedido, e cada pedido refaz a view INTEIRA: uma série
-- de 17 mil linhas são 18 execuções da mesma view pesada.
--
-- O QUE EU NÃO SEI DAQUI, E ISTO MEDE
--   · quantas linhas (logo, quantos pedidos) cada série tem hoje;
--   · quanto leva UMA execução de cada view, fria e quente;
--   · se o corte por data que o site passou a pedir (do primeiro
--     dia com foto em diante) diminui só os pedidos ou também o
--     tempo de cada um.
-- No meu Postgres a medida não vale: máquina rápida, tudo na
-- memória (ver a CONVIAS, 0,7 s lá e 9,8 s aqui).
--
-- O MOLDE É O DO diag_convias.sql: função permanente e fechada + um
-- SELECT. Tabela temporária não sobrevive de um comando para o outro
-- no SQL Editor do Supabase.
--
-- SE O EDITOR CORTAR POR TEMPO: é resposta também — me diga que
-- cortou. Quer dizer que a soma das leituras passou do limite do
-- próprio editor.
-- ============================================================

CREATE OR REPLACE FUNCTION diag_producao() RETURNS TABLE (linha text)
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
DECLARE
  uid uuid; t0 timestamptz; ms numeric; qtd bigint; d1 date; d2 date; piso date;
  r RECORD; l text; n int; v text; alvo text;
  ini date := date_trunc('month', current_date)::date;
  series text[] := ARRAY['v_carteira_foto', 'v_producao_dia', 'v_carteira_movimento', 'v_execucao_serie'];
  antes_ped int := 0; antes_ms numeric := 0; depois_ped int := 0; depois_ms numeric := 0;
  pag_ms numeric; ped int;
BEGIN
  RETURN QUERY
  SELECT 'TAMANHO ' || c.relname || ': ' || c.reltuples::bigint || ' linhas (estimativa), '
         || pg_size_pretty(pg_relation_size(c.oid)) || ' de tabela, '
         || pg_size_pretty(pg_total_relation_size(c.oid)) || ' com índices'
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public'
     AND c.relname IN ('execucao', 'os_entrada', 'pendente_diario_os', 'pendente_historico')
   ORDER BY c.relname;

  RETURN QUERY
  SELECT 'LIMITE  ' || rolname || ': ' || COALESCE(array_to_string(rolconfig, ', '), '(padrão)')
    FROM pg_roles WHERE rolname IN ('authenticated', 'authenticator') ORDER BY rolname;

  SELECT id INTO uid FROM perfis WHERE pode_producao LIMIT 1;
  IF uid IS NULL THEN
    linha := 'ERRO    nenhuma conta tem a caixinha Produção marcada — não há como medir';
    RETURN NEXT; RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  SET LOCAL ROLE authenticated;

  -- ── 1. A PERGUNTA DO BOTÃO: "a view do relatório existe?" ──
  BEGIN
    IF to_regclass('public.v_producao_periodo') IS NULL THEN
      linha := 'BOTAO   a v_producao_periodo NÃO EXISTE — o botão nunca aparece'; RETURN NEXT;
    ELSE
      t0 := clock_timestamp();
      EXECUTE 'SELECT count(*) FROM (SELECT tipo FROM v_producao_periodo LIMIT 1) q' INTO qtd;
      ms := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
      linha := 'BOTAO   a pergunta do botão (1 linha da v_producao_periodo): ' || ms || ' ms'
               || CASE WHEN qtd = 0 THEN '  ← ZERO linhas: a trava não reconheceu a conta, a medida NÃO vale' ELSE '' END;
      RETURN NEXT;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    linha := 'ERRO    botão: ' || SQLSTATE || ' ' || SQLERRM; RETURN NEXT;
  END;

  -- ── 2. AS QUATRO SÉRIES DO GRÁFICO, na ordem em que o site novo as lê ──
  -- Para cada uma: a view inteira (é a primeira leitura, a FRIA) e
  -- depois uma página de mil linhas como o PostgREST pede (a QUENTE).
  FOREACH v IN ARRAY series LOOP
    BEGIN
      IF to_regclass('public.' || v) IS NULL THEN
        linha := 'SERIE   ' || v || ': NÃO EXISTE no banco'; RETURN NEXT; CONTINUE;
      END IF;
      t0 := clock_timestamp();
      EXECUTE format('SELECT count(*), min(dia)::date, max(dia)::date FROM %I', v) INTO qtd, d1, d2;
      ms := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
      ped := (qtd / 1000)::int + 1;
      linha := 'SERIE   ' || v || ': ' || qtd || ' linhas, de ' || COALESCE(d1::text, '-') || ' a '
               || COALESCE(d2::text, '-') || ' → ' || ped || ' pedido(s) de mil. Inteira, 1ª leitura: ' || ms || ' ms';
      RETURN NEXT;
      IF v = 'v_carteira_foto' THEN piso := d1; END IF;

      t0 := clock_timestamp();
      EXECUTE format('SELECT count(*) FROM (SELECT * FROM %I ORDER BY dia, unidade, familia LIMIT 1000) q', v) INTO n;
      pag_ms := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
      linha := 'PAGINA  ' || v || ': uma página de mil, com a view já na memória: ' || pag_ms || ' ms'
               || '   (o limite da conta logada é 8000 ms POR PEDIDO)';
      RETURN NEXT;

      -- o site antigo lia as quatro, inteiras, uma depois da outra
      antes_ped := antes_ped + ped; antes_ms := antes_ms + ped * pag_ms;
      -- o site novo lê a foto inteira e, das outras, só a v_producao_dia cortada
      IF v = 'v_carteira_foto' THEN depois_ped := depois_ped + ped; depois_ms := depois_ms + ped * pag_ms; END IF;

      -- o corte por data, nas duas séries que começam antes da primeira foto
      IF v IN ('v_producao_dia', 'v_execucao_serie') AND piso IS NOT NULL THEN
        EXECUTE format('SELECT count(*) FROM %I WHERE dia >= $1', v) INTO qtd USING piso;
        ped := (qtd / 1000)::int + 1;
        t0 := clock_timestamp(); n := 0;
        FOR r IN EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) SELECT * FROM %I WHERE dia >= %L '
                                || 'ORDER BY dia, unidade, familia LIMIT 1000', v, piso) LOOP
          n := n + 1; l := r."QUERY PLAN";
          IF v = 'v_producao_dia' AND (l ~ ' on (execucao|os_entrada|pendente_diario_os)' OR l LIKE '%Sort Method%'
                                       OR (n <= 2 AND l LIKE '%Buffers:%')) THEN
            linha := 'PLANO   ' || btrim(l); RETURN NEXT;
          END IF;
          IF l LIKE 'Execution Time:%' THEN
            pag_ms := round(replace(replace(l, 'Execution Time:', ''), ' ms', '')::numeric);
          END IF;
        END LOOP;
        linha := 'CORTE   ' || v || ' de ' || piso || ' em diante: ' || qtd || ' linhas → ' || ped
                 || ' pedido(s). Uma página: ' || pag_ms || ' ms';
        RETURN NEXT;
        IF v = 'v_producao_dia' THEN depois_ped := depois_ped + ped; depois_ms := depois_ms + ped * pag_ms; END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      linha := 'ERRO    ' || v || ': ' || SQLSTATE || ' ' || SQLERRM; RETURN NEXT;
    END;
  END LOOP;

  linha := 'CONTA   SITE ANTIGO: ' || antes_ped || ' pedidos em fila ANTES de o botão aparecer, ~'
           || round(antes_ms / 1000, 1) || ' s só de banco (com tudo na memória; frio é mais)';
  RETURN NEXT;
  linha := 'CONTA   SITE NOVO:   o botão não espera ninguém. O gráfico: ' || depois_ped || ' pedidos, ~'
           || round(depois_ms / 1000, 1) || ' s de banco';
  RETURN NEXT;

  -- ── 3. O RESTO DA ABA, no mês corrente (é como ela abre) ──
  FOREACH alvo IN ARRAY ARRAY['v_producao_detalhe|dia', 'v_producao_fora_carteira|dia', 'v_producao_periodo|data'] LOOP
    BEGIN
      v := split_part(alvo, '|', 1);
      IF to_regclass('public.' || v) IS NULL THEN
        linha := 'MES     ' || v || ': NÃO EXISTE no banco'; RETURN NEXT; CONTINUE;
      END IF;
      t0 := clock_timestamp();
      EXECUTE format('SELECT count(*) FROM %I WHERE %I >= $1 AND %I <= $2', v, split_part(alvo, '|', 2), split_part(alvo, '|', 2))
         INTO qtd USING ini, current_date;
      ms := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
      linha := 'MES     ' || v || ' de ' || ini || ' até hoje: ' || qtd || ' linhas → '
               || ((qtd / 1000)::int + 1) || ' pedido(s), ' || ms || ' ms cada'
               || CASE v WHEN 'v_producao_detalhe' THEN '   (o painel de equipes)'
                         WHEN 'v_producao_fora_carteira' THEN '   (o cartão "Fora da carteira")'
                         ELSE '   (o relatório, depois de clicar no botão)' END;
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      linha := 'ERRO    ' || alvo || ': ' || SQLSTATE || ' ' || SQLERRM; RETURN NEXT;
    END;
  END LOOP;

  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  -- ── 4. O QUE ESTÁ VIVO NO BANCO (arquivo no repositório não é prova) ──
  RETURN QUERY
  SELECT 'OPCOES  ' || c.relname || ': ' || COALESCE(array_to_string(c.reloptions, ', '), '(nenhuma)')
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relkind = 'v'
     AND c.relname IN ('v_producao_dia', 'v_execucao_serie', 'v_carteira_movimento', 'v_carteira_foto',
                       'v_producao_sumiram', 'v_entrada_serie', 'v_producao_periodo', 'v_execucao_final')
   ORDER BY c.relname;

  RETURN QUERY
  SELECT 'DEPENDE ' || d.dep || ' lê ' || d.base
    FROM (SELECT DISTINCT dep.relname::text AS dep, base.relname::text AS base
            FROM pg_depend pd
            JOIN pg_rewrite rw ON rw.oid = pd.objid
            JOIN pg_class dep ON dep.oid = rw.ev_class
            JOIN pg_class base ON base.oid = pd.refobjid
           WHERE dep.relname IN ('v_producao_dia', 'v_execucao_serie', 'v_carteira_movimento', 'v_carteira_foto',
                                 'v_producao_sumiram', 'v_entrada_serie', 'v_producao_periodo')
             AND dep.oid <> base.oid) d
   ORDER BY 1;

  FOREACH v IN ARRAY ARRAY['v_producao_dia', 'v_producao_sumiram', 'v_entrada_serie', 'v_execucao_serie',
                           'v_carteira_foto', 'v_carteira_movimento'] LOOP
    IF to_regclass('public.' || v) IS NOT NULL THEN
      linha := 'VIEW ' || v || '   ' || regexp_replace(pg_get_viewdef(to_regclass('public.' || v), true), '\s+', ' ', 'g');
      RETURN NEXT;
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION diag_producao() FROM PUBLIC, anon, authenticated;

SELECT linha FROM diag_producao();
