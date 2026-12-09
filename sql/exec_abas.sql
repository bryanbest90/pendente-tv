-- ============================================================
-- ABAS EXTRAS DO RELATÓRIO DE EXECUÇÕES
--
-- O export do GEOCALL traz 4 abas:
--   1. Execução       — já mora na tabela `execucao`
--   2. Coordenadas    — GPS medido no campo em cada etapa
--   3. Hidrômetros    — troca/instalação de hidrômetro
--   4. Recursos       — funcionários que executaram
--
-- Os exports diários do robô só têm a aba 1; as outras só vêm
-- no export mensal do GEOCALL. 4 dos 20 arquivos históricos
-- não têm essas abas, e isso é esperado.
--
-- As três tabelas: leitura para quem tem login (NUNCA para `anon` —
-- política de anônimo dormente é arma descarregada guardada junto da
-- munição, ver CLAUDE.md), escrita só para importador, `importado_em` em toda
-- linha. A carga é por upsert (merge-duplicates), nunca apaga.
--
-- ⚠ RODE ESTE ARQUIVO INTEIRO NO SQL EDITOR DO SUPABASE.
--   Ele cria as 3 tabelas, os índices e as políticas.
--   Rodar de novo é inofensivo (tudo é IF NOT EXISTS / IF EXISTS).
--
-- (08/12/2026)
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. COORDENADAS — GPS medido no campo
--
-- Cada etapa da OS registra até 4 pontos GPS:
--   Admitida, Chegada ao Local, Início da Execução, Fim da Execução
--
-- Chave: (numero_os, tipo, data_detecao).
-- O export repete a mesma linha uma vez por TSS — 99,9% das
-- duplicatas são idênticas. Os 13 casos com GPS levemente
-- diferente (de 648 mil grupos) ficam com o primeiro valor.
-- As 13 mil linhas sem data (1,3%) não entram: sem data não
-- há chave.
--
-- X e Y são as coordenadas brutas do GEOCALL. Em São Paulo,
-- X costuma ser longitude (~-46) e Y latitude (~-23), mas
-- o nome no relatório é genérico — guardar como veio, sem
-- trocar.
-- ────────────────────────────────────────────────────────────
DROP VIEW IF EXISTS v_exec_coordenada;

CREATE TABLE IF NOT EXISTS exec_coordenada (
  numero_os       TEXT           NOT NULL,
  tipo            TEXT           NOT NULL,   -- Admitida | Chegada ao Local | Início da Execução | Fim da Execução
  data_detecao    TIMESTAMPTZ    NOT NULL,
  x               DOUBLE PRECISION,          -- longitude (ou easting)
  y               DOUBLE PRECISION,          -- latitude  (ou northing)
  tempo_deslocamento INT,                    -- minutos
  importado_em    TIMESTAMPTZ    NOT NULL DEFAULT now(),
  PRIMARY KEY (numero_os, tipo, data_detecao)
);

CREATE INDEX IF NOT EXISTS idx_exec_coord_os    ON exec_coordenada(numero_os);
CREATE INDEX IF NOT EXISTS idx_exec_coord_data  ON exec_coordenada(data_detecao);

ALTER TABLE exec_coordenada ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exec_coordenada_read ON exec_coordenada;
CREATE POLICY exec_coordenada_read ON exec_coordenada
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS exec_coordenada_write ON exec_coordenada;
CREATE POLICY exec_coordenada_write ON exec_coordenada
  FOR ALL TO authenticated
  USING (sou_importador()) WITH CHECK (sou_importador());


-- ────────────────────────────────────────────────────────────
-- 2. HIDRÔMETROS — troca e instalação
--
-- Chave: id_os (identificador único do GEOCALL).
-- 100% das duplicatas dentro de um arquivo são idênticas —
-- a mesma troca repetida por TSS.
-- ────────────────────────────────────────────────────────────
DROP VIEW IF EXISTS v_exec_hidrometro;

CREATE TABLE IF NOT EXISTS exec_hidrometro (
  id_os              TEXT        NOT NULL PRIMARY KEY,
  numero_os          TEXT        NOT NULL,
  ultima_leitura     TIMESTAMPTZ,            -- Data/Hora da Última Leitura
  hidro_instalado    TEXT,
  leitura_instalada  TEXT,
  lacre_instalado    TEXT,
  hidro_removido     TEXT,
  leitura_removida   TEXT,
  lacre_removido     TEXT,
  ano                INT,
  importado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_exec_hidro_os  ON exec_hidrometro(numero_os);
CREATE INDEX IF NOT EXISTS idx_exec_hidro_ano ON exec_hidrometro(ano);

ALTER TABLE exec_hidrometro ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exec_hidrometro_read ON exec_hidrometro;
CREATE POLICY exec_hidrometro_read ON exec_hidrometro
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS exec_hidrometro_write ON exec_hidrometro;
CREATE POLICY exec_hidrometro_write ON exec_hidrometro
  FOR ALL TO authenticated
  USING (sou_importador()) WITH CHECK (sou_importador());


-- ────────────────────────────────────────────────────────────
-- 3. RECURSOS — funcionários que executaram
--
-- Chave: (id_os, matricula).
-- 100% das duplicatas dentro de um arquivo são idênticas.
-- ────────────────────────────────────────────────────────────
DROP VIEW IF EXISTS v_exec_recurso;

CREATE TABLE IF NOT EXISTS exec_recurso (
  id_os           TEXT        NOT NULL,
  numero_os       TEXT        NOT NULL,
  matricula       TEXT        NOT NULL,
  equipe          TEXT,
  tempo_execucao  TEXT,                      -- formato variável no GEOCALL, guardar como veio
  importado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id_os, matricula)
);

CREATE INDEX IF NOT EXISTS idx_exec_recurso_os     ON exec_recurso(numero_os);
CREATE INDEX IF NOT EXISTS idx_exec_recurso_equipe ON exec_recurso(equipe);

ALTER TABLE exec_recurso ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exec_recurso_read ON exec_recurso;
CREATE POLICY exec_recurso_read ON exec_recurso
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS exec_recurso_write ON exec_recurso;
CREATE POLICY exec_recurso_write ON exec_recurso
  FOR ALL TO authenticated
  USING (sou_importador()) WITH CHECK (sou_importador());


-- ────────────────────────────────────────────────────────────
-- CONFERÊNCIA depois de rodar
-- ────────────────────────────────────────────────────────────
-- SELECT 'coordenada' AS tab, count(*) FROM exec_coordenada
-- UNION ALL SELECT 'hidrometro', count(*) FROM exec_hidrometro
-- UNION ALL SELECT 'recurso', count(*) FROM exec_recurso;
