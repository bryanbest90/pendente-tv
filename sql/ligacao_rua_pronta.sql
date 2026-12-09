-- ============================================================
-- A LISTA DE RUAS DO CADASTRO, PRONTA
--
-- O QUE RESOLVE
--
-- Em 09/12/2026, às 10:50, a aba Cadastro abriu com
--   "Cadastro: 500 ... canceling statement due to statement timeout"
-- e minutos depois funcionou sozinha. O banco corta toda consulta de
-- conta logada que passe de 8 segundos, e naquele minuto ele estava
-- ocupado.
--
-- A consulta que estourou é a lista de ruas (a `v_ligacao_rua`): ela
-- AGRUPA A TABELA DE LIGAÇÕES INTEIRA, e a tela a pede em seis páginas
-- — seis contagens completas a cada abertura da aba, para devolver um
-- dado que só muda quando o cadastro da Sabesp é reimportado.
--
-- Este arquivo guarda o resultado dessa conta numa tabela. A tela
-- passa a ler a tabela, que não conta nada.
--
-- QUANDO RODAR DE NOVO
--
-- Sempre que a `ligacao` mudar: depois de reimportar o cadastro, e
-- depois de rodar o `ligacao_apelidos.sql` (que preenche o nome da
-- rua como o GEOCALL escreve). Rodar de novo é inofensivo — ele apaga
-- a tabela e refaz.
--
-- SE NÃO RODAR, nada quebra: a tela procura esta tabela e, não
-- achando, volta sozinha a ler a view, como sempre foi. O desfazer é
-- `DROP TABLE ligacao_rua;`.
--
-- A REGRA DE QUEM LÊ é a da própria `ligacao`: só `pode_cadastro`.
-- (09/12/2026)
-- ============================================================

BEGIN;

DROP TABLE IF EXISTS ligacao_rua;

-- `SELECT *` de propósito: as colunas são as que a view VIVA tem, não
-- as que um arquivo diz que ela tem.
CREATE TABLE ligacao_rua AS SELECT * FROM v_ligacao_rua;

-- A tela lê em páginas, e página sem ordem única repete e pula linha:
-- `rua` sozinha empata quando a mesma rua tem dois apelidos.
ALTER TABLE ligacao_rua ADD COLUMN id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY;
CREATE INDEX ligacao_rua_ordem ON ligacao_rua (rua, id);

ALTER TABLE ligacao_rua ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ligacao_rua FROM PUBLIC, anon, authenticated;
GRANT SELECT ON ligacao_rua TO authenticated;
GRANT ALL    ON ligacao_rua TO service_role;

CREATE POLICY ligacao_rua_ler ON ligacao_rua FOR SELECT TO authenticated
  USING ((SELECT EXISTS (SELECT 1 FROM perfis p WHERE p.id = auth.uid() AND p.pode_cadastro)));

COMMIT;

-- Avisa a camada que atende o site de que existe tabela nova.
NOTIFY pgrst, 'reload schema';


-- ------------------------------------------------------------
-- CONFERIR — as duas colunas de cada par têm de ser IGUAIS
-- ------------------------------------------------------------
SELECT (SELECT count(*) FROM ligacao_rua)                              AS ruas_na_tabela,
       (SELECT count(*) FROM v_ligacao_rua)                            AS ruas_na_view,
       (SELECT sum(ligacoes) FROM ligacao_rua)                         AS ligacoes_somadas,
       (SELECT count(*) FROM ligacao WHERE rua IS NOT NULL AND rua <> '') AS ligacoes_com_rua;
