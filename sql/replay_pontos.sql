-- ============================================================
-- REPLAY DO DIA — o ponto de cada baixa, pela NOSSA base
--
-- (Bryan, 29/12/2026: "pode colocar as outras duas modificações" — o
-- Replay do dia e o Modo TV, depois de ver a demonstração.)
--
-- O replay desenha no mapa cada baixa do dia. As baixas o site já lê
-- da `execucao`. O que ele NÃO consegue ler sozinho são as duas coisas
-- que põem o ponto no lugar certo:
--
--   · o ponto do IMÓVEL: a `ligacao` (x, y do cavalete, pelo RGI). O
--     PDE da OS é o RGI. A tabela é fechada a quem não tem o Cadastro;
--   · o SETOR da OS: a `os_setor`, fechada a toda conta logada. É ele
--     que separa as cinco "RUA PARANÁ" quando o imóvel não está no
--     cadastro e o ponto tem de sair da rua (`coord_rua`, que o site
--     já lê e já sabe procurar — src/nucleo.jsx, `acharCoord`).
--
-- Esta função devolve SÓ isso, para as OS que tiveram baixa no dia:
--
--   { "dia": "2026-12-28", "os": 412, "comPonto": 371, "comSetor": 405,
--     "pontos": [ { "os": "2652557979", "x": 327113.4, "y": 7379012.9, "sf": 259 }, ... ] }
--
-- x e y são da `ligacao` (UTM SIRGAS 2000 zona 23S, em metros); quem
-- converte para o desenho é o site. NÃO usa coordenada do GEOCALL.
-- Não devolve RGI, fornecimento, hidrômetro nem nome de ninguém.
--
-- QUEM CHAMA: quem tem a Produção, ou é admin — a mesma regra da tela
-- (o replay mora na aba Produção; no Modo TV ele só aparece para essa
-- conta). O anônimo é barrado pelo REVOKE.
--
-- SEM ESTE ARQUIVO O SITE NÃO QUEBRA: o replay funciona, e o ponto sai
-- só da rua, sem o setor — rua que existe em mais de um setor fica sem
-- ponto, e a tela diz quantas baixas ficaram fora do mapa.
--
-- SEM A `ligacao` OU SEM A `os_setor` A FUNÇÃO TAMBÉM NÃO QUEBRA: cada
-- uma só é lida se existir.
--
-- É UMA TRANSAÇÃO: se o ensaio do fim falhar, nada fica criado.
-- Rodar de novo é inofensivo. Roda DEPOIS do sql/fechar_logado.sql.
--
-- DESFAZER:
--   DROP FUNCTION IF EXISTS public.replay_pontos(date);
--   DROP FUNCTION IF EXISTS public.replay_pontos_interno(date);
-- ============================================================

BEGIN;

-- ── o miolo: sem trava, FECHADO a todo mundo ─────────────────
-- Existe separado para a conferência do fim conseguir rodar no SQL
-- Editor, onde não há usuário logado (o molde do diag_convias).
CREATE OR REPLACE FUNCTION public.replay_pontos_interno(p_dia date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  setores jsonb := '{}'::jsonb;   -- { numero_os: sf }
  imoveis jsonb := '{}'::jsonb;   -- { numero_os: [x, y, setor] }
  n_os    integer := 0;
  saida   jsonb;
BEGIN
  IF p_dia IS NULL THEN
    RETURN jsonb_build_object('dia', NULL, 'os', 0, 'comPonto', 0, 'comSetor', 0, 'pontos', '[]'::jsonb);
  END IF;

  SELECT count(DISTINCT e.numero_os) INTO n_os FROM execucao e WHERE e.dia = p_dia;

  -- O setor de cada OS. Cada comando do plpgsql só é planejado quando
  -- roda, então a tabela que não existe não quebra a função.
  IF to_regclass('public.os_setor') IS NOT NULL THEN
    SELECT COALESCE(jsonb_object_agg(s.numero_os, s.sf), '{}'::jsonb) INTO setores
      FROM os_setor s
     WHERE s.sf IS NOT NULL
       AND s.numero_os IN (SELECT e.numero_os FROM execucao e WHERE e.dia = p_dia);
  END IF;

  -- O ponto do imóvel, pelo PDE. A `ligacao` foi importada de um CSV,
  -- e o importador pode ter engolido o zero da frente do RGI: pergunta
  -- pelas três formas (como está, sem zeros, com dez dígitos). É a
  -- chave primária, então custa o mesmo.
  IF to_regclass('public.ligacao') IS NOT NULL THEN
    SELECT COALESCE(jsonb_object_agg(d.numero_os, jsonb_build_array(l.x, l.y, l.setor)), '{}'::jsonb) INTO imoveis
      FROM (SELECT e.numero_os, max(regexp_replace(e.pde, '\D', '', 'g')) AS pde
              FROM execucao e
             WHERE e.dia = p_dia AND e.pde IS NOT NULL
             GROUP BY e.numero_os) d
      JOIN LATERAL (
             SELECT g.x, g.y, g.setor FROM ligacao g
              WHERE g.rgi = ANY (ARRAY[d.pde, ltrim(d.pde, '0'), lpad(ltrim(d.pde, '0'), 10, '0')])
              LIMIT 1) l ON true
     WHERE d.pde <> '' AND ltrim(d.pde, '0') <> '';
  END IF;

  -- Uma linha por OS que tem alguma das duas coisas. O setor da OS
  -- (os_setor) vence o do cadastro: é o que o GEOCALL diz daquela OS.
  SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'os', k.os,
           'x',  (imoveis -> k.os ->> 0)::float8,
           'y',  (imoveis -> k.os ->> 1)::float8,
           'sf', COALESCE((setores ->> k.os)::int, (imoveis -> k.os ->> 2)::int)
         )) ORDER BY k.os), '[]'::jsonb) INTO saida
    FROM (SELECT jsonb_object_keys(setores) AS os
          UNION
          SELECT jsonb_object_keys(imoveis)) k;

  RETURN jsonb_build_object(
    'dia', p_dia, 'os', n_os,
    'comPonto', (SELECT count(*) FROM jsonb_object_keys(imoveis)),
    'comSetor', (SELECT count(*) FROM jsonb_array_elements(saida) e WHERE e ? 'sf'),
    'pontos', saida);
END $$;

REVOKE ALL ON FUNCTION public.replay_pontos_interno(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replay_pontos_interno(date) TO service_role;

-- ── a porta: quem tem a Produção, ou é admin ─────────────────
-- `to_jsonb(p)` para a pergunta não depender de a coluna existir.
CREATE OR REPLACE FUNCTION public.replay_pontos(p_dia date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM perfis p
        WHERE p.id = auth.uid()
          AND ((to_jsonb(p) ->> 'pode_producao') = 'true' OR (to_jsonb(p) ->> 'admin') = 'true')) THEN
    RETURN jsonb_build_object('negado', true, 'pontos', '[]'::jsonb);
  END IF;
  RETURN replay_pontos_interno(p_dia);
END $$;

-- O REVOKE é o que fecha: toda função nasce aberta a PUBLIC.
REVOKE ALL ON FUNCTION public.replay_pontos(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replay_pontos(date) TO authenticated, service_role;

-- ── o ensaio: roda no último dia com baixa; falhando, nada fica ──
DO $ensaio$
DECLARE d date; r jsonb; t0 timestamptz := clock_timestamp(); p jsonb;
BEGIN
  SELECT max(dia) INTO d FROM execucao WHERE dia < current_date;
  IF d IS NULL THEN SELECT max(dia) INTO d FROM execucao; END IF;
  r := replay_pontos_interno(d);
  IF jsonb_typeof(r -> 'pontos') <> 'array' THEN
    RAISE EXCEPTION 'A função não devolveu a lista de pontos. Nada foi criado.';
  END IF;
  -- cada ponto tem a OS, e x e y vêm juntos ou não vêm
  FOR p IN SELECT * FROM jsonb_array_elements(r -> 'pontos') LOOP
    IF NOT (p ? 'os') OR ((p ? 'x') <> (p ? 'y')) THEN
      RAISE EXCEPTION 'Ponto mal formado: %. Nada foi criado.', p;
    END IF;
  END LOOP;
  -- sem identidade (é o caso do SQL Editor) a porta tem de negar
  IF (replay_pontos(d) ->> 'negado') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'A função respondeu sem ninguém logado. Nada foi criado.';
  END IF;
  IF has_function_privilege('anon', 'public.replay_pontos(date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.replay_pontos_interno(date)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.replay_pontos_interno(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A função ficou aberta a quem não devia. Nada foi criado.';
  END IF;
  RAISE NOTICE 'ensaio do dia %: % OS, % com o ponto do imóvel, % com setor, em % ms',
    d, r ->> 'os', r ->> 'comPonto', r ->> 'comSetor',
    round(extract(epoch FROM clock_timestamp() - t0) * 1000);
END $ensaio$;

COMMIT;

-- ============================================================
-- CONFERÊNCIA — é este resultado que interessa
--   os              quantas OS tiveram baixa no dia
--   ponto_do_imovel quantas acharam o imóvel no cadastro (pelo PDE)
--   com_setor       quantas têm o setor (para o ponto sair da rua certa)
--   sem_nada        nem uma coisa nem outra: o ponto depende só do nome da rua
-- ============================================================
SELECT d.dia,
       (r ->> 'os')::int                                   AS os,
       (r ->> 'comPonto')::int                             AS ponto_do_imovel,
       (r ->> 'comSetor')::int                             AS com_setor,
       (r ->> 'os')::int - jsonb_array_length(r -> 'pontos') AS sem_nada,
       to_regclass('public.ligacao')  IS NOT NULL          AS tem_ligacao,
       to_regclass('public.os_setor') IS NOT NULL          AS tem_os_setor
  FROM (SELECT dia FROM (SELECT DISTINCT dia FROM execucao WHERE dia < current_date) x ORDER BY dia DESC LIMIT 5) d
 CROSS JOIN LATERAL replay_pontos_interno(d.dia) AS r
 ORDER BY d.dia DESC;
