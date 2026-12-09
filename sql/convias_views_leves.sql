-- ============================================================
-- CONVIAS — as views da aba deixam de reler a tabela de execuções
-- inteira para responder sobre 72 OS.
--
-- MEDIDO NO BANCO DE VERDADE em 09/12/2026 (sql/diag_convias.sql):
--
--     1ª vez   9.800 ms      ← o limite da conta logada é 8.000 ms
--     2ª vez   1.412 ms
--
-- É por isso que a aba falhava "algumas vezes": com a tabela fora da
-- memória a lista passa do limite e o banco a corta; com ela na
-- memória, passa folgado. Dos 9,8 s, 7,3 s eram UMA leitura — a
-- `execucao` inteira, 185 mil linhas, em ordem de índice, só para
-- achar o PDE de 72 OS. Antes de 07/12 a tabela tinha ~44 mil linhas
-- e isso não aparecia.
--
-- O QUE MUDA: as duas views passam a ir buscar, para cada OS marcada,
-- só as linhas daquela OS (`LEFT JOIN LATERAL` por `numero_os`, que é
-- o começo da chave da `execucao` e da `os_entrada`). O RESULTADO É O
-- MESMO, e este arquivo não aceita outra coisa: ele guarda o que as
-- views devolvem antes, troca, compara linha a linha, e se sobrar uma
-- diferença DESFAZ TUDO e mostra qual foi.
--
-- As definições trocadas são as VIVAS, lidas do banco pelo
-- diagnóstico — conferi que são as mesmas do sql/convias_casos.sql.
--
-- TRÊS ESCOLHAS QUE NÃO SÃO DESCUIDO:
--
--   1. `CREATE OR REPLACE VIEW`, sem `DROP`. A regra do DROP (CLAUDE.md,
--      IDG/ISAP) não serve aqui: a `v_convias_linha_tempo` lê a
--      `v_convias_os`, e derrubar uma leva a outra. As colunas ficam
--      idênticas, na mesma ordem — é o que o REPLACE exige.
--   2. `WITH (security_invoker = on)` no próprio CREATE. Sem isso o
--      `CREATE OR REPLACE` APAGA as opções da view, e ela passaria a
--      rodar como dona, por cima das regras das tabelas.
--   3. `OFFSET 0` no LATERAL da `v_execucao_final`. Sem ele o Postgres
--      desfaz o LATERAL, volta à junção comum e relê a tabela inteira
--      — o plano fica igual ao de antes, sem erro nenhum.
--
-- A regra de "o que encerra a OS" continua vindo da `v_execucao_final`,
-- sem cópia: regra copiada é regra que diverge.
--
-- TUDO ACONTECE NUM COMANDO SÓ (o bloco DO). O editor do Supabase não
-- manteve uma tabela temporária de um comando para o outro em 09/12, e
-- eu não sei por quê; então nada aqui depende de dois comandos
-- conversarem, a não ser por uma tabela permanente e fechada, que
-- guarda as definições antigas e o resultado da conferência.
--
-- Rodar de novo é inofensivo: troca o novo pelo novo, compara, e não
-- escreve por cima da cópia das definições antigas.
-- ============================================================

CREATE TABLE IF NOT EXISTS convias_views_backup_09dez (
  n      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando timestamptz NOT NULL DEFAULT now(),
  nome   text NOT NULL,
  texto  text NOT NULL
);
ALTER TABLE convias_views_backup_09dez ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON convias_views_backup_09dez FROM PUBLIC, anon, authenticated;

DO $conserto$
DECLARE
  uid uuid;
  rodada timestamptz := clock_timestamp();
  t0 timestamptz;
  ms_antes numeric; ms_1 numeric; ms_2 numeric; ms_lt_antes numeric; ms_lt_depois numeric;
  os_antes jsonb; os_depois jsonb; caso_antes jsonb; caso_depois jsonb;
  lt_antes text; lt_depois text;
  dif text; qtd bigint; v text;
  q_os   text := 'SELECT jsonb_agg(to_jsonb(o) ORDER BY o.numero_os) FROM v_convias_os o';
  q_caso text := 'SELECT jsonb_agg(to_jsonb(c) ORDER BY c.caso_chave) FROM v_convias_caso c';
  q_lt   text := 'SELECT count(*) || '' etapas, assinatura '' || COALESCE(md5(string_agg(md5(to_jsonb(l)::text), '''' '
              || 'ORDER BY l.numero_os, l.etapa_chave)), ''-'') FROM v_convias_linha_tempo l';
  q_aba  text := 'SELECT count(*) FROM (SELECT caso_chave,endereco,bairro,atc,os_count,pde,primeira_entrada,'
              || 'marcada_em,ultima_baixa,em_aberto,agrupamento_falhou FROM v_convias_caso ORDER BY caso_chave) q';
BEGIN
  /* No SQL Editor não existe usuário, `tem_convias()` é falso e as
     views devolvem ZERO linhas — comparar zero com zero não prova
     nada. Então o bloco veste a conta de quem tem a caixinha, só
     enquanto ele roda. */
  SELECT id INTO uid FROM perfis WHERE pode_convias LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Nenhuma conta tem a caixinha CONVIAS marcada: não há como conferir. Nada foi mudado.';
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);

  -- ── 1. O que as views devolvem HOJE ───────────────────────────
  t0 := clock_timestamp();
  EXECUTE q_caso INTO caso_antes;
  ms_antes := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  EXECUTE q_os INTO os_antes;
  t0 := clock_timestamp();
  EXECUTE q_lt INTO lt_antes;
  ms_lt_antes := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);

  IF os_antes IS NULL OR caso_antes IS NULL THEN
    RAISE EXCEPTION 'As views vieram VAZIAS antes da troca: a conferência não provaria nada. Nada foi mudado.';
  END IF;

  -- ── 2. A cópia das definições antigas (só na primeira vez) ────
  INSERT INTO convias_views_backup_09dez (nome, texto)
  SELECT x.nome, pg_get_viewdef(x.nome::regclass, true)
    FROM unnest(ARRAY['v_convias_os', 'v_convias_caso']) AS x(nome)
   WHERE NOT EXISTS (SELECT 1 FROM convias_views_backup_09dez b WHERE b.nome = x.nome);

  -- ── 3. A troca ────────────────────────────────────────────────
  EXECUTE $v$
    CREATE OR REPLACE VIEW v_convias_os WITH (security_invoker = on) AS
    WITH marcada AS (
      SELECT DISTINCT ON (n.numero_os)
             n.numero_os, n.tss AS tss_marcado, n.criado_em AS marcada_em
        FROM os_nota n
       WHERE 'CONVIAS' = ANY (n.tags)
       ORDER BY n.numero_os, n.criado_em
    )
    SELECT m.numero_os,
           m.tss_marcado,
           m.marcada_em,
           e.endereco,
           e.bairro,
           e.atc,
           q.primeira_entrada,
           p.pde,
           COALESCE(
             mv.caso_chave,                       -- 1º: o ajuste à mão manda
             CASE WHEN e.endereco IS NULL OR btrim(e.endereco) = ''
                    THEN 'SEM ENDERECO ' || m.numero_os
                  WHEN btrim(regexp_replace(upper(e.endereco), '[^[:alnum:]]+', ' ', 'g'))
                       !~ '[[:space:]][1-9][[:digit:]]*$'
                    THEN 'SEM NUMERO ' || m.numero_os
                  ELSE btrim(regexp_replace(upper(e.endereco), '[^[:alnum:]]+', ' ', 'g'))
             END
           ) AS caso_chave
      FROM marcada m
      /* Cada LATERAL abaixo lê só as linhas DESTA OS, pelo começo da
         chave da tabela. Antes eram três passadas pela `os_entrada`
         inteira e uma pela `execucao` inteira (7,3 s das 9,8 medidas
         em 09/12/2026). A ordem de escolha é a mesma de antes. */
      LEFT JOIN LATERAL (
             SELECT e.endereco, e.bairro, e.atc
               FROM os_entrada e
              WHERE e.numero_os = m.numero_os AND e.origem <> 'inicial'
              ORDER BY (e.endereco IS NULL), (e.bairro IS NULL), e.data_insercao
              LIMIT 1) e ON true
      LEFT JOIN LATERAL (
             SELECT min(e2.data_insercao) AS primeira_entrada
               FROM os_entrada e2
              WHERE e2.numero_os = m.numero_os AND e2.origem <> 'inicial') q ON true
      LEFT JOIN LATERAL (
             SELECT x.pde
               FROM execucao x
              WHERE x.numero_os = m.numero_os AND x.pde IS NOT NULL
              ORDER BY x.dia DESC
              LIMIT 1) p ON true
      LEFT JOIN convias_os_movida mv ON mv.numero_os = m.numero_os
     /* ⚠ A TRAVA DA ABA ESTÁ NESTA LINHA, e não em esconder o botão.
        Ver a nota no sql/convias_casos.sql. (03/12/2026) */
     WHERE tem_convias()
  $v$;

  EXECUTE $v$
    CREATE OR REPLACE VIEW v_convias_caso WITH (security_invoker = on) AS
    WITH servicos AS (
      SELECT o.caso_chave, o.numero_os, e.tss, f.dia AS dia_baixa
        FROM v_convias_os o
        JOIN os_entrada e ON e.numero_os = o.numero_os AND e.origem <> 'inicial'
        /* A regra de "o que encerra" continua sendo a da
           v_execucao_final, sem cópia. O LATERAL só faz o Postgres
           perguntar a ela por UMA OS de cada vez — e o OFFSET 0 é o
           que o impede de desfazer isso e reler a tabela inteira.
           NÃO TIRAR o OFFSET 0: sem ele não dá erro, só volta a
           demorar. */
        LEFT JOIN LATERAL (
               SELECT x.dia
                 FROM v_execucao_final x
                WHERE x.numero_os = e.numero_os AND x.tss = e.tss
               OFFSET 0) f ON true
    )
    SELECT o.caso_chave,
           max(o.endereco)                  AS endereco,
           max(o.bairro)                    AS bairro,
           max(o.atc)                       AS atc,
           count(DISTINCT o.numero_os)      AS os_count,
           count(DISTINCT o.pde)            AS pde_count,
           max(o.pde)                       AS pde,
           min(o.primeira_entrada)          AS primeira_entrada,
           max(o.marcada_em)                AS marcada_em,
           (SELECT max(s.dia_baixa) FROM servicos s WHERE s.caso_chave = o.caso_chave)
                                            AS ultima_baixa,
           (EXISTS (SELECT 1 FROM servicos s
                     WHERE s.caso_chave = o.caso_chave AND s.dia_baixa IS NULL)
            OR NOT EXISTS (SELECT 1 FROM servicos s
                            WHERE s.caso_chave = o.caso_chave))
                                            AS em_aberto,
           (o.caso_chave LIKE 'SEM ENDERECO %' OR o.caso_chave LIKE 'SEM NUMERO %')
                                            AS agrupamento_falhou
      FROM v_convias_os o
     WHERE tem_convias()            -- a mesma trava, de novo
     GROUP BY o.caso_chave
  $v$;

  -- ── 4. A conferência: o que elas devolvem AGORA ───────────────
  EXECUTE q_os   INTO os_depois;
  EXECUTE q_caso INTO caso_depois;
  t0 := clock_timestamp();
  EXECUTE q_lt   INTO lt_depois;
  ms_lt_depois := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);

  IF os_depois IS DISTINCT FROM os_antes THEN
    SELECT string_agg(format('OS %s — antes: %s — depois: %s', k, COALESCE(a::text, '(não existia)'),
                             COALESCE(d::text, '(sumiu)')), E'\n')
      INTO dif
      FROM (SELECT COALESCE(a->>'numero_os', d->>'numero_os') AS k, a, d
              FROM jsonb_array_elements(os_antes) a
              FULL JOIN jsonb_array_elements(os_depois) d ON a->>'numero_os' = d->>'numero_os'
             WHERE a IS DISTINCT FROM d
             ORDER BY 1 LIMIT 4) x;
    RAISE EXCEPTION E'A v_convias_os nova NÃO devolve o mesmo que a antiga. NADA FOI MUDADO. As primeiras diferenças:\n%', dif;
  END IF;

  IF caso_depois IS DISTINCT FROM caso_antes THEN
    SELECT string_agg(format('caso %s — antes: %s — depois: %s', k, COALESCE(a::text, '(não existia)'),
                             COALESCE(d::text, '(sumiu)')), E'\n')
      INTO dif
      FROM (SELECT COALESCE(a->>'caso_chave', d->>'caso_chave') AS k, a, d
              FROM jsonb_array_elements(caso_antes) a
              FULL JOIN jsonb_array_elements(caso_depois) d ON a->>'caso_chave' = d->>'caso_chave'
             WHERE a IS DISTINCT FROM d
             ORDER BY 1 LIMIT 4) x;
    RAISE EXCEPTION E'A v_convias_caso nova NÃO devolve o mesmo que a antiga. NADA FOI MUDADO. As primeiras diferenças:\n%', dif;
  END IF;

  IF lt_depois IS DISTINCT FROM lt_antes THEN
    RAISE EXCEPTION 'A linha do tempo (v_convias_linha_tempo) mudou com a troca — antes: %; depois: %. NADA FOI MUDADO.',
      lt_antes, lt_depois;
  END IF;

  -- As opções e as permissões têm de ter sobrevivido à troca.
  FOREACH v IN ARRAY ARRAY['v_convias_os', 'v_convias_caso'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = v::regclass
                      AND 'security_invoker=on' = ANY (c.reloptions)) THEN
      RAISE EXCEPTION 'A % ficou sem security_invoker. NADA FOI MUDADO.', v;
    END IF;
    IF has_table_privilege('anon', v, 'SELECT') THEN
      RAISE EXCEPTION 'A % ficou legível para o anônimo. NADA FOI MUDADO.', v;
    END IF;
    IF NOT has_table_privilege('authenticated', v, 'SELECT') THEN
      RAISE EXCEPTION 'A % ficou sem leitura para a conta logada. NADA FOI MUDADO.', v;
    END IF;
  END LOOP;

  -- ── 5. O tempo novo, como a conta logada, duas vezes ──────────
  SET LOCAL ROLE authenticated;
  t0 := clock_timestamp(); EXECUTE q_aba INTO qtd;
  ms_1 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  t0 := clock_timestamp(); EXECUTE q_aba INTO qtd;
  ms_2 := round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  IF qtd IS DISTINCT FROM jsonb_array_length(caso_antes) THEN
    RAISE EXCEPTION 'Como conta logada a lista devolve % casos, e eram %. NADA FOI MUDADO.',
      qtd, jsonb_array_length(caso_antes);
  END IF;

  INSERT INTO convias_views_backup_09dez (quando, nome, texto) VALUES
    (rodada, 'RESULTADO', '1. OS marcadas: ' || jsonb_array_length(os_antes) || ' antes, '
                          || jsonb_array_length(os_depois) || ' depois — idênticas, linha a linha'),
    (rodada, 'RESULTADO', '2. Casos: ' || jsonb_array_length(caso_antes) || ' antes, '
                          || jsonb_array_length(caso_depois) || ' depois — idênticos, linha a linha'),
    (rodada, 'RESULTADO', '3. Linha do tempo: ' || lt_depois || ' — a mesma de antes'),
    (rodada, 'RESULTADO', '4. Lista da aba: ' || ms_antes || ' ms antes da troca; ' || ms_1 || ' ms e '
                          || ms_2 || ' ms depois (o limite é 8000 ms)'),
    (rodada, 'RESULTADO', '5. Linha do tempo inteira: ' || ms_lt_antes || ' ms antes; ' || ms_lt_depois || ' ms depois'),
    (rodada, 'RESULTADO', '6. security_invoker ligado nas duas; anônimo sem leitura; conta logada com leitura');
END $conserto$;

-- A função do diagnóstico já fez o que tinha de fazer.
DROP FUNCTION IF EXISTS diag_convias();

-- ============================================================
-- CONFERÊNCIA — o que o bloco acima mediu. Seis linhas; a 1, a 2 e a 3
-- têm de dizer "idênticas"/"a mesma", e a 4 tem de mostrar os dois
-- tempos de depois bem abaixo de 8000.
--
-- Se em vez disto aparecer um ERRO em vermelho começando por
-- "A v_convias_... nova NÃO devolve o mesmo", nada foi mudado: me
-- mande o texto do erro inteiro.
-- ============================================================
SELECT texto AS resultado
  FROM convias_views_backup_09dez
 WHERE nome = 'RESULTADO'
   AND quando = (SELECT max(quando) FROM convias_views_backup_09dez WHERE nome = 'RESULTADO')
 ORDER BY n;

-- ============================================================
-- DESFAZER — volta às definições que estavam no banco antes deste
-- arquivo, guardadas na convias_views_backup_09dez. Tire os "--".
--
-- DO $$
-- DECLARE r RECORD;
-- BEGIN
--   FOR r IN SELECT nome, texto FROM convias_views_backup_09dez
--             WHERE nome IN ('v_convias_os', 'v_convias_caso') ORDER BY nome DESC LOOP
--     EXECUTE format('CREATE OR REPLACE VIEW %I WITH (security_invoker = on) AS %s', r.nome, r.texto);
--   END LOOP;
-- END $$;
-- ============================================================
