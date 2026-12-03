-- ============================================================
-- CONVIAS: A LINHA DO TEMPO DE CADA OS
--
-- Rode DEPOIS do sql/convias_casos.sql.
--
-- Junta num lugar só as etapas que o GEOCALL conhece e as que ele não
-- tem — a vistoria do motoboy, que acontece ANTES de a OS existir e
-- que ninguém registra em sistema nenhum hoje.
--
-- ⚠ DUAS EXCEÇÕES CONSCIENTES A REGRAS DESTE PROJETO MORAM AQUI.
--   Leia as duas antes de "corrigir" qualquer coisa nesta view.
--
-- EXCEÇÃO 1 — ESTA VIEW LÊ A `execucao` CRUA, NÃO A `v_execucao_final`.
-- `FJL` (fim do dia), `901200` (continua, serviço não concluído) e
-- `902900` (imóvel fechado, reprogramar) NÃO encerram a OS, e por isso
-- o resto do Pendente-TV os exclui de toda contagem — está escrito no
-- CLAUDE.md desde 16/10/2026 e continua valendo em todas as outras
-- telas. AQUI ELES ENTRAM, porque são exatamente o que prova que a
-- equipe esteve no local. Na OS 2638681294 são três passagens (26/09,
-- 28/09 e 30/09) antes de o serviço sair. Tirá-las daqui faria o
-- relatório que vai para a prefeitura mostrar menos trabalho do que
-- foi feito.
--
-- EXCEÇÃO 2 — A OS APARECE INTEIRA, COM TODOS OS SEUS SERVIÇOS.
-- A unidade do negócio neste projeto é o par (numero_os, tss), e a
-- marcação de CONVIAS é por par. Mas 17 das 52 OS marcadas têm mais de
-- um serviço, e a marcada é muitas vezes o NIVELAR POÇO DE
-- INSPEÇÃO/VISITA enquanto a MESMA OS carrega o REPOR ASFALTO.
-- Filtrar pelo par marcado esconderia justamente a reposição do
-- pavimento, que é o que a prefeitura cobra. Medido em 02/12/2026.
--
-- O QUE UMA ETAPA DO GEOCALL É, para efeito de chave
-- A `execucao` não tem id próprio; a chave natural é
-- (numero_os, tss, dia). Consequência: duas passagens da mesma equipe
-- no MESMO dia e serviço viram uma linha só. Medido nas 52 OS
-- marcadas: 61 linhas, 61 chaves — não acontece hoje. Mexer nessa
-- chave afetaria o IDG, a Produção e a v_producao_detalhe, e está
-- fora do tamanho deste projeto. A tela escreve que a contagem é por
-- dia.
--
-- A `execucao` COMEÇA EM 01/09/2026 — agosto está vazio (medido: 0
-- linhas). Só 4 das 52 OS marcadas começam antes disso, e 3 delas têm
-- baixa gravada. A view devolve `antes_da_base` para a tela avisar,
-- em vez de deixar parecer que a equipe nunca foi.
--
-- NÚMERO ESPERADO, medido em 02/12/2026:
--   OS 2638681294 → 6 etapas, 3 delas sem execução
--   OS 2639493812 → os dois serviços da OS aparecem
-- ============================================================

DROP VIEW IF EXISTS v_convias_linha_tempo;

-- ------------------------------------------------------------
-- 1. As etapas criadas à mão
--
-- A vistoria vem antes da OS, mas pendura NUMA OS e não no endereço:
--   "Pode ser que antes da prefeitura reclamar já tenhamos feito algo
--    no local." (Bryan, 02/12/2026)
-- Quem criou e quando não são digitados: é o que faz a etapa valer
-- como prova depois.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_etapa (
  id               BIGSERIAL PRIMARY KEY,
  numero_os        TEXT NOT NULL,
  nome             TEXT NOT NULL,
  data             DATE,
  texto            TEXT,
  criado_por       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  criado_por_nome  TEXT,
  criado_em        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT convias_etapa_tem_nome CHECK (length(btrim(nome)) > 0)
);
CREATE INDEX IF NOT EXISTS convias_etapa_os_idx ON convias_etapa (numero_os, data);

-- ------------------------------------------------------------
-- 2. A ordem, quando alguém arrasta
--
-- Só existe linha para quem foi arrastado. Sem linha, a tela ordena
-- por data — que é o certo na maioria das vezes. Guardar a ordem de
-- todas as etapas sempre obrigaria a escrever no banco toda vez que
-- uma etapa nova chegasse do GEOCALL.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_ordem (
  numero_os    TEXT NOT NULL,
  etapa_chave  TEXT NOT NULL,
  posicao      INT  NOT NULL,
  mexido_por   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  mexido_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (numero_os, etapa_chave)
);

-- ------------------------------------------------------------
-- 3. A linha do tempo
--
-- Só das OS marcadas: a view entra pela v_convias_os, e não pela
-- execucao inteira. Sem isso, a aba CONVIAS seria uma porta para a
-- base de execuções toda.
-- ------------------------------------------------------------
CREATE VIEW v_convias_linha_tempo AS
WITH alvo AS (
  /* A trava da aba, como nas outras duas views: view não tem RLS, e a
     `execucao` é liberada para todo mundo. Sem isto, qualquer login
     lê a linha do tempo inteira. Ver a nota no sql/convias_casos.sql.
     (03/12/2026) */
  SELECT numero_os, primeira_entrada FROM v_convias_os WHERE tem_convias()
),
geocall AS (
  SELECT a.numero_os,
         x.numero_os || '|' || x.tss || '|' || x.dia::text  AS etapa_chave,
         'geocall'::text   AS origem,
         x.dia             AS data,
         x.tss,
         x.tse,
         x.equipe,
         x.resultado,
         x.cod_resultado,
         x.executado,
         x.observacao      AS texto,
         NULL::bigint      AS etapa_id,
         NULL::text        AS criado_por_nome,
         NULL::timestamptz AS criado_em
    FROM alvo a
    JOIN execucao x ON x.numero_os = a.numero_os   -- ⚠ EXCEÇÃO 1 e 2: ver o topo
),
manual AS (
  SELECT a.numero_os,
         'M' || e.id::text AS etapa_chave,
         'manual'::text    AS origem,
         e.data,
         NULL::text        AS tss,
         e.nome            AS tse,      -- o nome ocupa o lugar do TSE na tela
         NULL::text        AS equipe,
         NULL::text        AS resultado,
         NULL::text        AS cod_resultado,
         NULL::boolean     AS executado,
         e.texto,
         e.id              AS etapa_id,
         e.criado_por_nome,
         e.criado_em
    FROM alvo a
    JOIN convias_etapa e ON e.numero_os = a.numero_os
),
tudo AS (
  SELECT * FROM geocall
  UNION ALL
  SELECT * FROM manual
)
SELECT t.*,
       o.posicao,
       -- A tela avisa em vez de deixar parecer que a equipe nunca foi.
       (a.primeira_entrada < DATE '2026-09-01') AS antes_da_base
  FROM tudo t
  JOIN alvo a ON a.numero_os = t.numero_os
  LEFT JOIN convias_ordem o
         ON o.numero_os = t.numero_os AND o.etapa_chave = t.etapa_chave;


-- ------------------------------------------------------------
-- 4. Permissões
-- O REVOKE vem antes do GRANT: o Supabase dá acesso ao anon por
-- DEFAULT PRIVILEGES, então criar já deixa ao alcance da chave que
-- está dentro do bundle do site.
-- ------------------------------------------------------------
ALTER TABLE convias_etapa ENABLE ROW LEVEL SECURITY;
ALTER TABLE convias_ordem ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS convias_etapa_tudo ON convias_etapa;
DROP POLICY IF EXISTS convias_ordem_tudo ON convias_ordem;
CREATE POLICY convias_etapa_tudo ON convias_etapa
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());
CREATE POLICY convias_ordem_tudo ON convias_ordem
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());

ALTER VIEW v_convias_linha_tempo SET (security_invoker = on);

GRANT SELECT, INSERT, UPDATE, DELETE ON convias_etapa, convias_ordem TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE convias_etapa_id_seq TO authenticated;
GRANT SELECT ON v_convias_linha_tempo TO authenticated;
REVOKE ALL ON convias_etapa, convias_ordem, v_convias_linha_tempo FROM anon;
REVOKE ALL ON SEQUENCE convias_etapa_id_seq FROM anon;


-- ============================================================
-- CONFERÊNCIA — um bloco de cada vez
-- ============================================================

-- (A) A OS de referência. Tem de dar 6 etapas, 3 sem execução.
SELECT count(*)                                    AS etapas,
       count(*) FILTER (WHERE executado IS TRUE)   AS executadas,
       count(*) FILTER (WHERE executado IS FALSE)  AS sem_execucao
  FROM v_convias_linha_tempo WHERE numero_os = '2638681294';

-- (B) As três passagens que o resto do site não conta têm de estar aqui.
-- SELECT data, equipe, resultado, cod_resultado
--   FROM v_convias_linha_tempo
--  WHERE numero_os = '2638681294' AND executado IS FALSE ORDER BY data;

-- (C) EXCEÇÃO 2: a OS inteira. A 2639493812 tem de trazer os dois
--     serviços dela, não só o marcado.
-- SELECT DISTINCT tss FROM v_convias_linha_tempo WHERE numero_os = '2639493812';

-- (D) Nenhuma etapa repetida, em nenhuma OS: as duas colunas têm de
--     ser iguais. Diferença significa chave de etapa mal montada.
-- SELECT count(*) AS linhas, count(DISTINCT numero_os || etapa_chave) AS chaves
--   FROM v_convias_linha_tempo;

-- (E) A aba não virou porta para a base inteira: só OS marcadas.
-- SELECT count(DISTINCT numero_os) AS os_na_linha_tempo,
--        (SELECT count(*) FROM v_convias_os) AS os_marcadas
--   FROM v_convias_linha_tempo;


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP VIEW IF EXISTS v_convias_linha_tempo;
-- DROP TABLE IF EXISTS convias_ordem;
-- DROP TABLE IF EXISTS convias_etapa;
