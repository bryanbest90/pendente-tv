-- ============================================================
-- escala_logins.sql — QUE SERVIÇO CADA LOGIN FAZ
--
-- (Bryan, 11/12/2026: "a questão dos logins aqui é muito confusa...
-- o dono do login é demitido, a Sabesp não cancela o login dele nem
-- cria um novo pra quem assumir, daí quem usa o login é de uma equipe
-- que executa serviço diferente... primeiro passo, dar uma solução
-- para selecionar os logins que vão fazer determinados serviços".)
--
-- O NOME DO LOGIN NÃO DIZ MAIS O QUE ELE FAZ. "SAN INT - VAZAMENTO -
-- GUSTAVO" pode estar hoje na mão de quem faz desobstrução. Então o
-- que o login faz passa a ser MARCADO na tela (janela "Logins e
-- serviços" da aba Itinerário), por FAMÍLIA — a mesma família do
-- Pendente e do Mapa —, e a tela mostra ao lado o que o login
-- realmente levou para a rua nos últimos dias, para marcar olhando o
-- fato e não o nome.
--
-- O QUE ESTE ARQUIVO FAZ
--   1. Uma coluna nova na `equipe`: `familias`. Vazia (NULL) quer
--      dizer "ainda não marquei" — o login continua valendo pelo
--      cadastro antigo (frentes) até ser marcado. Nada muda sozinho.
--   2. A função `escala_pistas`, que resume o Resumo do Dia
--      (`em_rua`): para cada login, quem o está usando, até que dia
--      foi para a rua, se o login trocou de mão, e quantos de cada
--      serviço levou (na janela toda e nos últimos 5 dias).
--
-- NÃO APAGA NEM ALTERA nada do que existe. Rodar de novo não faz mal.
-- ============================================================

ALTER TABLE equipe ADD COLUMN IF NOT EXISTS familias      TEXT[];
ALTER TABLE equipe ADD COLUMN IF NOT EXISTS tss_extra     TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE equipe ADD COLUMN IF NOT EXISTS tss_bloqueado TEXT[] NOT NULL DEFAULT '{}';

-- A janela dos últimos p_dias dias é contada a partir do ÚLTIMO dia
-- que o Resumo do Dia gravou, e não de hoje: o resumo falha às vezes,
-- e contando de hoje um buraco de três dias faria todo login parecer
-- parado.
CREATE OR REPLACE FUNCTION escala_pistas(p_dias int DEFAULT 15)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH ref AS (
    SELECT max(dia) AS ate FROM em_rua
  ), base AS (
    SELECT btrim(r.equipe) AS login, btrim(r.lider) AS lider, r.dia, btrim(r.tss) AS tss
      FROM em_rua r, ref
     WHERE r.dia > ref.ate - greatest(1, least(p_dias, 90))
       -- nome de gente e de turma tem letra (ver frente_das_equipes.sql:
       -- em 27/08 o robô gravou uma tabela de totais como se fosse equipe)
       AND btrim(coalesce(r.equipe, '')) ~ '[A-Za-zÀ-ÿ]'
  ), por_login AS (
    SELECT login, max(dia) AS ultimo_dia, count(DISTINCT dia) AS dias, count(*) AS total
      FROM base GROUP BY 1
  ), usando AS (       -- quem levou mais serviço com o login no último dia dele
    SELECT DISTINCT ON (b.login) b.login, b.lider
      FROM base b JOIN por_login p ON p.login = b.login AND p.ultimo_dia = b.dia
     WHERE coalesce(b.lider, '') ~ '[A-Za-zÀ-ÿ]'
     GROUP BY b.login, b.lider
     ORDER BY b.login, count(*) DESC, b.lider
  ), desde AS (        -- desde quando esse nome usa o login, e se antes era outro
    SELECT u.login,
           min(b.dia) FILTER (WHERE b.lider = u.lider) AS lider_desde,
           bool_or(b.lider IS DISTINCT FROM u.lider AND coalesce(b.lider, '') ~ '[A-Za-zÀ-ÿ]') AS trocou
      FROM usando u JOIN base b ON b.login = u.login
     GROUP BY 1
  ), servicos AS (     -- [quantos na janela inteira, quantos nos últimos 5 dias de resumo]
    SELECT login, jsonb_object_agg(tss, jsonb_build_array(n, recente)) AS tss
      FROM (SELECT b.login, b.tss, count(*) AS n,
                   count(*) FILTER (WHERE b.dia > ref.ate - 5) AS recente
              FROM base b, ref
             WHERE coalesce(b.tss, '') <> '' GROUP BY 1, 2) x
     GROUP BY 1
  )
  SELECT jsonb_build_object(
           'ate',  (SELECT ate FROM ref),
           'dias', greatest(1, least(p_dias, 90)),
           'logins', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                       'login', p.login, 'lider', u.lider, 'lider_desde', d.lider_desde,
                       'trocou', COALESCE(d.trocou, false), 'ultimo_dia', p.ultimo_dia,
                       'dias', p.dias, 'total', p.total, 'tss', COALESCE(s.tss, '{}'::jsonb))
                     ORDER BY p.login)
                FROM por_login p
                LEFT JOIN usando   u ON u.login = p.login
                LEFT JOIN desde    d ON d.login = p.login
                LEFT JOIN servicos s ON s.login = p.login), '[]'::jsonb));
$$;

-- Roda como quem chama: quem não lê a `em_rua` recebe a lista vazia.
REVOKE ALL ON FUNCTION escala_pistas(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION escala_pistas(int) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- CONFERÊNCIA (aqui no editor, que lê tudo): quantos logins foram
-- para a rua nos últimos 15 dias de resumo, e quantos deles não
-- estão no cadastro de equipes — esses a tela cadastra ao marcar.
-- ------------------------------------------------------------
SELECT (p->>'ate')                                       AS resumo_do_dia_ate,
       jsonb_array_length(p->'logins')                   AS logins_na_rua_15_dias,
       (SELECT count(*) FROM jsonb_array_elements(p->'logins') l
         WHERE NOT EXISTS (SELECT 1 FROM equipe e WHERE e.nome = l->>'login')) AS fora_do_cadastro,
       (SELECT count(*) FROM equipe WHERE ativa)          AS equipes_ativas_no_cadastro,
       (SELECT count(*) FROM equipe WHERE familias IS NOT NULL) AS logins_ja_marcados
  FROM (SELECT escala_pistas(15) AS p) x;
