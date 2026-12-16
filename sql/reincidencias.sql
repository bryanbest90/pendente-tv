-- ============================================================
-- REINCIDÊNCIAS — as ruas que mais pedem vazamento de água e esgoto
--
-- "preciso de uma aba que vamos chamar de reincidências... ruas que já
--  tiveram muitas reclamações de vazamento de água, ou de esgoto, o
--  intuito é mostrar para Sabesp que nesses lugares, compensa trocar a
--  rede, porque fazer reparo não está compensando"
--                                               (Bryan, 16/12/2026)
--
-- Rode inteiro no SQL Editor do Supabase. Pode rodar de novo: ele só
-- refaz o pacote. O resultado é uma tabela de conferência.
--
-- O QUE ELE CRIA
--   1. a caixinha `perfis.pode_reincidencias` (aba Admin);
--   2. `os_setor`: o setor (SF) de cada OS — ver "A RUA", abaixo;
--   3. `reincidencia_pronta`: UMA linha, com o pacote que a aba lê;
--   4. `reincidencias_refazer()`: relê a `execucao` e refaz o pacote —
--      quem chama é o robô de execuções, no fim de cada rodada;
--   5. `reincidencias_dados()`: entrega o pacote a quem tem a caixinha.
--
-- POR QUE UM PACOTE PRONTO, E NÃO UMA VIEW
-- A `execucao` tem ~240 mil linhas, e toda view que a relê a cada
-- abertura de aba já estourou o limite de 8 segundos da conta logada
-- com o banco frio (CONVIAS, Cadastro, Produção, IDG — dezembro/2026).
-- O dado daqui só muda quando o robô de execuções grava, uma vez por
-- noite. Então a conta pesada é feita UMA vez, por quem gravou, e a
-- aba lê uma linha. Ela diz de quando é o pacote e fica âmbar quando
-- ele envelhece — se o robô parar de refazer, a tela avisa.
--
-- O QUE ENTRA
-- OS das famílias VAZAMENTO DE ÁGUA (água) e DESOBSTRUÇÃO + CONSERTO
-- DE ESGOTO (esgoto). Medido nos 16 exports (ago/2025 a nov/2026):
-- 26.447 OS em 3.634 ruas; 272 ruas com 20 ou mais.
--
-- UMA LINHA POR OS, não por passagem: a OS que teve FIM DO DIA três
-- vezes é um pedido só. A data é a de COMPETÊNCIA (quando o pedido foi
-- aceito), que é quando alguém reclamou.
--
-- O DESFECHO, e por que ele é a metade que importa:
--   R  reparo na REDE    (REPARO DE REDE, DESOBSTRUIDA REDE…)
--   M  reparo no RAMAL   (TROCA/REPARO DE RAMAL, SUPRIMIDO RAMAL…)
--   O  outro serviço executado (cavalete, hidrante — 30 em 26 mil)
--   S  sem execução      (TRATA-SE DE OUTRO SERVIÇO, DUPLICIDADE,
--                         NADA CONSTA…)
-- 56% das OS terminam SEM execução, e um terço delas é "trata-se de
-- outro serviço" — em 28% desses casos o mesmo imóvel ganha outra OS
-- em até dez dias. Então "pedidos" conta o mesmo vazamento mais de uma
-- vez, e o número que sustenta "reparar não compensa" é o de REPAROS.
-- A aba mostra os dois.
--
-- A RUA É O NOME + O MUNICÍPIO + O LUGAR, e o lugar é o SETOR.
-- Só pelo nome, ruas diferentes somam juntas: "RUA SAO PAULO" são três
-- em São Paulo, "RUA TRES" são sete, todas começando no nº 1 — e o
-- "trecho com mais reparos" delas seria a soma de ruas que nem se
-- encostam. É o número que vai para a Sabesp; não pode ser esse.
--
-- O que NÃO separa, medido nos 16 meses:
--   * o BAIRRO: na mesma rua, imóveis vizinhos vêm com bairros
--     diferentes (Giuseppe Tartini: V PETRONITA e JD S BERNARDO do nº 9
--     ao 890, intercalados). Separar por bairro corta a rua de verdade
--     ao meio — o trecho dela caía de 25 reparos para 14.
--   * a COORDENADA das OS (`exec_coordenada`): é onde o PDA estava
--     quando a equipe apertou "cheguei". Metade cai a menos de 50 m do
--     imóvel, mas uma em cada sete cai a mais de 1 km — e um ponto
--     errado basta para emendar duas ruas ou partir uma ao meio.
--
-- O que separa é o SETOR (a coluna SF do relatório): estável por
-- endereço (383 endereços em 66 mil com mais de um), a Tartini inteira
-- num setor só, e as três "RUA SAO PAULO" em setores que não se
-- encostam. A `execucao` não guarda o SF — por isso a `os_setor`. O
-- robô de execuções a alimenta a cada rodada, e o passado entra pelo
-- CSV dos 16 meses (Table Editor → os_setor → Import data from CSV).
--
-- A aba junta os setores VIZINHOS da mesma rua (uma avenida atravessa
-- vários) e separa os que não se encostam. SEM A `os_setor` PREENCHIDA
-- NADA QUEBRA: todo setor chega vazio, as ruas de mesmo nome somam
-- juntas como antes, e a aba diz isso em cima da lista.
--
-- A `os_setor` guarda também a INICIATIVA (cliente ou administrativa).
-- A aba ainda não a usa; é guardada agora porque o relatório traz e a
-- `execucao` joga fora — e buscar o passado depois custa outra carga.
-- ============================================================


-- ---------- 1. A caixinha ----------
-- Na primeira rodada marca quem é admin. Rodar de novo não remarca
-- quem foi desmarcado. O nome começa com `pode_`, então a
-- `conta_liberada()` já a conta como permissão.
DO $$
DECLARE primeira boolean;
BEGIN
  SELECT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'perfis'
                        AND column_name = 'pode_reincidencias') INTO primeira;
  ALTER TABLE public.perfis ADD COLUMN IF NOT EXISTS pode_reincidencias boolean NOT NULL DEFAULT false;
  IF primeira THEN
    UPDATE public.perfis SET pode_reincidencias = true WHERE admin;
  END IF;
END $$;


-- ---------- 2. O setor de cada OS ----------
-- Uma linha por OS. `iniciativa`: 'C' cliente, 'A' administrativa.
CREATE TABLE IF NOT EXISTS public.os_setor (
  numero_os  text PRIMARY KEY,
  sf         int,
  iniciativa text
);
-- Fechada: quem escreve é o robô (chave de serviço) e quem lê é a
-- rotina de refazer. Conta logada e anônimo não chegam aqui.
ALTER TABLE public.os_setor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.os_setor FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.os_setor TO service_role;


-- ---------- 3. O pacote pronto ----------
CREATE TABLE IF NOT EXISTS public.reincidencia_pronta (
  id         int PRIMARY KEY CHECK (id = 1),
  gerado_em  timestamptz NOT NULL,
  levou_ms   int,
  os         int,
  ruas       int,
  dados      json NOT NULL      -- texto, não jsonb: ver a rotina de refazer
);
-- Fechada para todo mundo: quem lê é a função de baixo, que confere a
-- caixinha. Os robôs (chave de serviço) passam por cima de RLS.
-- `dados` é json (texto) e não jsonb: ver a rotina de refazer.
ALTER TABLE public.reincidencia_pronta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reincidencia_pronta FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.reincidencia_pronta TO service_role;


-- Texto sem acento, em maiúsculas e com um espaço só. É a chave da rua
-- e do bairro: "Avenida  Atlântica" e "AVENIDA ATLANTICA" são a mesma.
CREATE OR REPLACE FUNCTION public.reinc_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(upper(translate(coalesce(t, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')), '\s+', ' ', 'g'))
$$;
REVOKE ALL ON FUNCTION public.reinc_norm(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reinc_norm(text) TO authenticated, service_role;


-- ---------- 4. Refazer o pacote ----------
-- UMA passada pela `execucao` (o filtro de família vem primeiro e é
-- MATERIALIZED, para as quatro leituras de baixo não a relerem).
--
-- O endereço da `execucao` é "RUA X, 123 - C/1" numa coluna só; é o
-- robô que monta assim. Medido nos exports: o nome da rua nunca tem
-- vírgula e o número é sempre só dígitos — então a rua é o que vem
-- antes da primeira vírgula.
--
-- O pacote é compacto de propósito: a rua, o bairro, o serviço e o
-- resultado vão uma vez cada, numa lista, e cada OS leva só a posição.
-- São ~26 mil OS; com o nome da rua repetido em cada uma o pacote
-- teria 4 MB em vez de 1.
CREATE OR REPLACE FUNCTION public.reincidencias_refazer() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  t0   timestamptz := clock_timestamp();
  d    json;
  n_os int;
  n_ru int;
  ms   int;
BEGIN
  WITH linhas AS MATERIALIZED (
    SELECT e.numero_os, e.tss, e.dia, e.resultado, e.executado, e.pde, e.atc,
           e.municipio, e.bairro, e.logradouro, e.data_competencia, e.data_execucao,
           upper(coalesce(e.cod_resultado, '')) AS cod,
           CASE WHEN e.familia = 'VAZAMENTO DE ÁGUA' THEN 0 ELSE 1 END AS g
      FROM execucao e
     -- O nome EXATO que o GEOCALL manda, e não reinc_norm(familia): a
     -- comparação exata lê as 240 mil linhas em 34 ms; normalizando
     -- cada uma, 600 (medido com os 16 meses de verdade).
     WHERE e.familia IN ('VAZAMENTO DE ÁGUA', 'DESOBSTRUÇÃO', 'CONSERTO DE ESGOTO')
  ),
  -- a última passagem da OS dá o endereço, o serviço e o grupo
  ult AS (
    SELECT DISTINCT ON (numero_os) numero_os, g, tss, pde, atc, municipio, bairro, logradouro, resultado AS res_ult
      FROM linhas ORDER BY numero_os, data_execucao DESC NULLS LAST, dia DESC, tss
  ),
  -- a última passagem EXECUTADA diz o que foi feito
  feito AS (
    SELECT DISTINCT ON (numero_os) numero_os, tss AS tss_feito, resultado AS res_feito
      FROM linhas WHERE executado IS TRUE
     ORDER BY numero_os, data_execucao DESC NULLS LAST, dia DESC, tss
  ),
  -- sem execução: o motivo que ENCERROU (FIM DO DIA, CONTINUA e IMÓVEL
  -- FECHADO/REPROGRAMAR não encerram — são os três códigos de sempre)
  fim AS (
    SELECT DISTINCT ON (numero_os) numero_os, resultado AS res_fim
      FROM linhas WHERE executado IS NOT TRUE AND cod NOT IN ('FJL', '901200', '902900')
     ORDER BY numero_os, data_execucao DESC NULLS LAST, dia DESC, tss
  ),
  datas AS (
    SELECT numero_os,
           -- 'UTC', E NÃO 'America/Sao_Paulo'. O robô manda a hora do
           -- GEOCALL sem fuso ("2026-07-29T02:46:00") e o banco a guarda
           -- como se fosse UTC: o relógio gravado JÁ É o de São Paulo.
           -- Convertendo para São Paulo o pedido das 02:46 cairia às
           -- 23:46 do dia anterior — 145 das 27 mil OS mudavam de dia.
           coalesce(min((data_competencia AT TIME ZONE 'UTC')::date), min(dia)) AS pedido
      FROM linhas GROUP BY numero_os
  ),
  por_os AS (
    SELECT u.numero_os, u.g, u.atc, nullif(u.pde, '') AS pde, d.pedido,
           coalesce(f.tss_feito, u.tss) AS tss,
           coalesce(f.res_feito, m.res_fim, u.res_ult, '(sem resultado)') AS res,
           CASE WHEN f.numero_os IS NULL THEN 3
                WHEN reinc_norm(f.res_feito) ~ '\mREDE\M' THEN 0
                WHEN reinc_norm(f.res_feito) ~ 'RAMAL|CONEXAO|LIGACAO' THEN 1
                ELSE 2 END AS d,
           reinc_norm(u.municipio) AS mun_k,
           reinc_norm(split_part(u.logradouro, ',', 1)) AS rua_k,
           reinc_norm(u.bairro) AS bai_k,
           -- o número da porta; mais de 6 dígitos é lixo de digitação
           nullif(substring(u.logradouro from ',\s*(\d{1,6})(?!\d)'), '')::int AS num,
           z.sf,
           CASE z.iniciativa WHEN 'C' THEN 1 WHEN 'A' THEN 0 END AS ini
      FROM ult u
      JOIN datas d USING (numero_os)
      LEFT JOIN feito f USING (numero_os)
      LEFT JOIN fim m USING (numero_os)
      LEFT JOIN os_setor z USING (numero_os)
     WHERE btrim(coalesce(u.logradouro, '')) <> ''
  ),
  d_mun AS (SELECT mun_k, (row_number() OVER (ORDER BY mun_k) - 1)::int AS i FROM por_os GROUP BY mun_k),
  d_rua AS (SELECT mun_k, rua_k, (row_number() OVER (ORDER BY mun_k, rua_k) - 1)::int AS i FROM por_os GROUP BY mun_k, rua_k),
  d_bai AS (SELECT bai_k, (row_number() OVER (ORDER BY bai_k) - 1)::int AS i FROM por_os GROUP BY bai_k),
  d_tss AS (SELECT tss, (row_number() OVER (ORDER BY tss) - 1)::int AS i FROM por_os GROUP BY tss),
  d_res AS (SELECT res, (row_number() OVER (ORDER BY res) - 1)::int AS i FROM por_os GROUP BY res)
  -- O pacote é montado como TEXTO, de propósito. Como jsonb as 27 mil
  -- OS ocupavam 4,1 MB e levavam 3 s para montar; como texto são 1,6 MB
  -- e a leitura da aba vira a cópia de uma coluna. Só o número da OS e
  -- o PDE são texto, e os dois passam pelo to_json (aspas e escape).
  SELECT ('{"v":1'
          || ',"gerado_em":' || to_json(now())::text
          || ',"de":'  || coalesce((SELECT to_char(min(pedido), 'YYYYMMDD') FROM por_os), 'null')
          || ',"ate":' || coalesce((SELECT to_char(max(pedido), 'YYYYMMDD') FROM por_os), 'null')
          || ',"exec_de":'  || coalesce((SELECT to_char(min(dia), 'YYYYMMDD') FROM linhas), 'null')
          || ',"exec_ate":' || coalesce((SELECT to_char(max(dia), 'YYYYMMDD') FROM linhas), 'null')
          || ',"mun":' || (SELECT coalesce(jsonb_agg(mun_k ORDER BY i), '[]')::text FROM d_mun)
          || ',"rua":' || (SELECT coalesce(jsonb_agg(jsonb_build_array(m.i, r.rua_k) ORDER BY r.i), '[]')::text
                             FROM d_rua r JOIN d_mun m USING (mun_k))
          || ',"bai":' || (SELECT coalesce(jsonb_agg(bai_k ORDER BY i), '[]')::text FROM d_bai)
          || ',"tss":' || (SELECT coalesce(jsonb_agg(tss ORDER BY i), '[]')::text FROM d_tss)
          || ',"res":' || (SELECT coalesce(jsonb_agg(res ORDER BY i), '[]')::text FROM d_res)
          -- [rua, número, dia do pedido, grupo, desfecho, serviço, resultado, bairro, atc, OS, PDE, setor, iniciativa]
          || ',"os":[' || coalesce((
               SELECT string_agg('[' || r.i || ',' || coalesce(o.num::text, 'null') || ','
                                 || to_char(o.pedido, 'YYYYMMDD') || ',' || o.g || ',' || o.d || ','
                                 || t.i || ',' || s.i || ',' || b.i || ',' || coalesce(o.atc::text, 'null') || ','
                                 || to_json(o.numero_os)::text || ',' || coalesce(to_json(o.pde)::text, 'null') || ','
                                 || coalesce(o.sf::text, 'null') || ',' || coalesce(o.ini::text, 'null') || ']',
                                 ',' ORDER BY r.i, o.num NULLS LAST, o.pedido, o.numero_os)
                 FROM por_os o
                 JOIN d_rua r USING (mun_k, rua_k)
                 JOIN d_bai b USING (bai_k)
                 JOIN d_tss t USING (tss)
                 JOIN d_res s USING (res)), '')
          || ']}')::json,
         (SELECT count(*) FROM por_os)::int,
         (SELECT count(*) FROM d_rua)::int
    INTO d, n_os, n_ru;

  ms   := (extract(epoch FROM clock_timestamp() - t0) * 1000)::int;

  -- PACOTE VAZIO NÃO SUBSTITUI PACOTE BOM. Se a `execucao` estiver
  -- vazia no instante da leitura (uma carga pela metade), a aba ficaria
  -- em branco até a rodada seguinte, com cara de "não há reincidência".
  IF n_os = 0 AND EXISTS (SELECT 1 FROM reincidencia_pronta WHERE os > 0) THEN
    RAISE EXCEPTION 'reincidencias_refazer: a execucao veio sem nenhuma OS de vazamento ou esgoto; o pacote anterior foi mantido';
  END IF;

  INSERT INTO reincidencia_pronta (id, gerado_em, levou_ms, os, ruas, dados)
  VALUES (1, now(), ms, n_os, n_ru, d)
  ON CONFLICT (id) DO UPDATE
     SET gerado_em = excluded.gerado_em, levou_ms = excluded.levou_ms,
         os = excluded.os, ruas = excluded.ruas, dados = excluded.dados;

  RETURN jsonb_build_object('os', n_os, 'ruas', n_ru, 'levou_ms', ms);
END $$;

-- O LIMITE DE TEMPO É DA PRÓPRIA ROTINA. Pela API o robô herda o
-- limite de 8 s da conexão, e com o banco frio uma passada pela
-- `execucao` já levou mais que isso (CONVIAS, 09/12/2026: 9,8 s). O
-- PostgREST aplica o `statement_timeout` escrito na função antes de
-- chamá-la ("hoisted function settings"), então ela tem dois minutos.
ALTER FUNCTION public.reincidencias_refazer() SET statement_timeout TO '120s';

-- Só os robôs (e o dono, no SQL Editor). A conta logada não refaz: o
-- limite de 8 s dela vale para a consulta inteira, e uma rotina que
-- pode ser cortada no meio não é botão que se dê a ninguém.
REVOKE ALL ON FUNCTION public.reincidencias_refazer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reincidencias_refazer() TO service_role;


-- ---------- 5. Ler o pacote ----------
-- A trava é a caixinha, e mora aqui dentro: esconder a aba na tela não
-- protegeria uma função que a chave do navegador alcança. Sem a
-- caixinha devolve `{}` — o mesmo que a `historico_do_ponto` faz.
-- STABLE: é chamada por GET, e ganha a segunda chance do site quando o
-- banco demora.
CREATE OR REPLACE FUNCTION public.reincidencias_dados() RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN NOT (SELECT EXISTS (SELECT 1 FROM perfis f
                              WHERE f.id = auth.uid() AND (f.pode_reincidencias OR f.admin)))
      THEN '{}'::json
    -- com a caixinha e sem pacote: a tela diz que falta gerar, em vez
    -- de dizer que a conta não tem acesso
    ELSE coalesce((SELECT p.dados FROM reincidencia_pronta p WHERE p.id = 1), '{"vazio":true}'::json)
  END;
$$;
REVOKE ALL ON FUNCTION public.reincidencias_dados() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reincidencias_dados() TO authenticated, service_role;


-- ---------- 6. O primeiro pacote, e a conferência ----------
SELECT public.reincidencias_refazer();
NOTIFY pgrst, 'reload schema';

-- A conferência mede também se o PDE das OS casa com o RGI do cadastro
-- de ligações (`ligacao`). É o que decide o passo seguinte: casando, a
-- rua passa a ser a do cadastro (um código por rua de verdade, com
-- posição em metros) e as ruas de mesmo nome deixam de se misturar.
-- Só lê; se a tabela `ligacao` não existir, diz isso e segue.
CREATE OR REPLACE FUNCTION public.reinc_conferencia() RETURNS TABLE (ordem int, item text, valor text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  p     reincidencia_pronta%ROWTYPE;
  com_pde int; casa int; casa_sem_zero int; mesma_rua int; ruas_2cod int;
  dj    jsonb;
  base  text := '(SELECT x->>10 AS pde, $1->''rua''->((x->>0)::int)->>1 AS rua
                    FROM jsonb_array_elements($1->''os'') x WHERE x->>10 IS NOT NULL)';
BEGIN
  SELECT * INTO p FROM reincidencia_pronta WHERE id = 1;
  dj := p.dados::jsonb;
  RETURN QUERY SELECT 1, 'pacote gerado em', to_char(p.gerado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');
  RETURN QUERY SELECT 2, 'OS de vazamento e esgoto', p.os::text;
  RETURN QUERY SELECT 3, 'ruas (pelo nome)', p.ruas::text;
  RETURN QUERY
    SELECT 3, 'OS com o setor conhecido',
           count(*) FILTER (WHERE o->>11 IS NOT NULL)::text || ' de ' || count(*)::text
           || CASE WHEN count(*) FILTER (WHERE o->>11 IS NOT NULL) < count(*) * 0.9
                   THEN ' — FALTA IMPORTAR O CSV DOS SETORES na tabela os_setor (ruas de mesmo nome estão somadas)'
                   ELSE '' END
      FROM jsonb_array_elements(dj->'os') o;
  RETURN QUERY SELECT 4, 'execuções lidas', (dj->>'exec_de') || ' a ' || (dj->>'exec_ate');
  RETURN QUERY SELECT 5, 'refazer levou (ms)', p.levou_ms::text;
  RETURN QUERY SELECT 6, 'tamanho do pacote (KB)', (length(p.dados::text) / 1024)::text;
  RETURN QUERY
    SELECT 7, 'por desfecho', string_agg(x.rot || ' ' || x.n, ' · ' ORDER BY x.k)
      FROM (SELECT (o->>4)::int AS k,
                   (ARRAY['reparo na rede', 'reparo no ramal', 'outro executado', 'sem execução'])[(o->>4)::int + 1] AS rot,
                   count(*) AS n
              FROM jsonb_array_elements(dj->'os') o GROUP BY 1, 2) x;
  RETURN QUERY
    SELECT 8, 'as 5 ruas com mais pedidos',
           string_agg(x.rua || ' (' || x.n || ')', ' · ' ORDER BY x.n DESC)
      FROM (SELECT dj->'rua'->((o->>0)::int)->>1 AS rua, count(*) AS n
              FROM jsonb_array_elements(dj->'os') o GROUP BY 1 ORDER BY 2 DESC LIMIT 5) x;
  RETURN QUERY
    SELECT 9, 'vê a aba', coalesce(string_agg(coalesce(f.nome, f.email), ', ' ORDER BY f.email), '(ninguém)')
      FROM perfis f WHERE f.pode_reincidencias OR f.admin;

  IF to_regclass('public.ligacao') IS NULL THEN
    RETURN QUERY SELECT 10, 'cadastro de ligações', 'a tabela ligacao não existe neste banco';
    RETURN;
  END IF;
  -- Sem tabela temporária, de propósito: no SQL Editor do Supabase ela
  -- já sumiu de um comando para o outro (diag_convias, 09/12/2026).
  -- Cada pergunta abre o pacote de novo; são 26 mil OS, leva nada.
  SELECT count(*) INTO com_pde FROM jsonb_array_elements(dj->'os') o WHERE o->>10 IS NOT NULL;
  EXECUTE 'SELECT count(*) FROM ' || base || ' o WHERE EXISTS (SELECT 1 FROM ligacao l WHERE l.rgi = o.pde)'
     INTO casa USING dj;
  EXECUTE 'SELECT count(*) FROM ' || base || ' o WHERE NOT EXISTS (SELECT 1 FROM ligacao l WHERE l.rgi = o.pde)
              AND EXISTS (SELECT 1 FROM ligacao l WHERE l.rgi = ltrim(o.pde, ''0''))'
     INTO casa_sem_zero USING dj;
  EXECUTE 'SELECT count(*) FROM ' || base || ' o JOIN ligacao l ON l.rgi IN (o.pde, ltrim(o.pde, ''0''))
            WHERE coalesce(l.rua_busca, '''') <> '''' AND reinc_norm(o.rua) LIKE ''%'' || reinc_norm(l.rua_busca) || ''%'''
     INTO mesma_rua USING dj;
  EXECUTE 'SELECT count(*) FROM (SELECT o.rua FROM ' || base || ' o JOIN ligacao l ON l.rgi IN (o.pde, ltrim(o.pde, ''0''))
            GROUP BY o.rua HAVING count(DISTINCT l.codlog) > 1) x'
     INTO ruas_2cod USING dj;
  RETURN QUERY SELECT 10, 'OS com PDE', com_pde::text || ' de ' || p.os::text;
  RETURN QUERY SELECT 11, 'PDE que é um RGI do cadastro', casa::text || ' (+' || casa_sem_zero::text || ' sem o zero da frente)';
  RETURN QUERY SELECT 12, '…e o cadastro diz a mesma rua', mesma_rua::text;
  RETURN QUERY SELECT 13, 'ruas (pelo nome) com mais de um código de rua no cadastro', ruas_2cod::text;
END $$;
REVOKE ALL ON FUNCTION public.reinc_conferencia() FROM PUBLIC, anon, authenticated;

SELECT item, valor FROM public.reinc_conferencia() ORDER BY ordem;
