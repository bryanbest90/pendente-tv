-- ============================================================
-- frente_das_equipes.sql — de que frente é cada pessoa que baixou
--
-- O PROBLEMA QUE ISTO RESOLVE
-- A tela de pedir fotos (aba Análise) lista quem deu a baixa, e esse
-- nome vem da `execucao.equipe`: é a PESSOA — "JOSUE RODRIGUES DE
-- SOUSA". O cadastro de frentes é por TURMA, na tabela `equipe` —
-- "SAN INT - VAZAMENTO - JOSUE RODRIGUES". São dois universos de nome,
-- e a tela cruzava um com o outro direto: das 20 equipes de 01/11,
-- ZERO casavam, e todas caíam em "sem frente". (Bryan, 01/12/2026)
--
-- POR QUE NÃO SE CASA PELO NOME
-- Porque o nome mente, e não dá para saber quando. Medido nos pares
-- de verdade:
--     AILSON DA SILVA ARAUJO       -> SAN INT - VAZAMENTO - GUSTAVO
--     LUIS HENRIQUE VIEIRA FALCAO  -> SAN INT - VAZAMENTO - ROBERT
--     JOSE SERGIO FERREIRA         -> MOTO-ME CVV - JEAN CARLOS
--     FERNANDA DE SOUZA INACIO     -> SAN INT-PROG - TIAGO ALVES (PROVISORIO)
-- É a mesma regra que já está escrita para as ruas do mapa:
-- casamento por semelhança de nome está descartado, porque errar o
-- vínculo é pior que não ter vínculo.
--
-- ONDE O VÍNCULO EXISTE DE VERDADE
-- No Resumo do Dia. A `em_rua` grava, na MESMA LINHA, a turma
-- (`equipe`) e a pessoa que a lidera (`lider`) — e o `lider` vem
-- escrito igualzinho ao nome da execução, e o `equipe` igualzinho ao
-- `equipe.nome` do cadastro: 57 das 89 turmas casam EXATO, e nenhuma
-- precisa de normalização. Então a ponte é um JOIN, não um palpite.
--
-- POR QUE NO BANCO
-- A `em_rua` tem 25 mil linhas. Fazer essa conta no navegador seria
-- baixar tudo isso toda vez que a aba abre.
-- ============================================================

DROP VIEW IF EXISTS v_lider_frente_dia;
DROP VIEW IF EXISTS v_lider_frente;

-- `cadastrada` separa duas coisas que "sem frente" misturava: a turma
-- que está no cadastro mas sem frente marcada (é só marcar) e a que
-- não está lá de jeito nenhum (precisa ser criada). Sem essa coluna a
-- tela oferecia um seletor que não gravava nada. (01/12/2026)

-- ── 1. A turma de cada pessoa NAQUELE dia ───────────────────
-- É a resposta mais certa que existe: a tela pede as fotos de um dia,
-- e a turma daquele dia está gravada. Pessoa que liderou duas turmas
-- no mesmo dia fica com a que levou mais serviço.
CREATE VIEW v_lider_frente_dia AS
WITH c AS (
  SELECT r.dia,
         btrim(r.lider)  AS lider,
         btrim(r.equipe) AS turma,
         count(*)        AS servicos
    FROM em_rua r
   WHERE coalesce(btrim(r.lider), '')  <> ''
     AND coalesce(btrim(r.equipe), '') <> ''
     -- NOME DE GENTE TEM LETRA. Em 27/08/2026 o robô do Resumo do Dia
     -- leu uma tabela de totais como se fossem equipes e gravou 14
     -- linhas em que TUDO é número — lider "121", equipe "7", os "42".
     -- Elas viravam 13 turmas de mentira no alto desta tela, com nome
     -- "1", "4", "25". Conferido: a trava descarta exatamente essas 14
     -- linhas e nenhum nome de verdade. (01/12/2026)
     AND btrim(r.lider)  ~ '[A-Za-zÀ-ÿ]'
     AND btrim(r.equipe) ~ '[A-Za-zÀ-ÿ]'
   GROUP BY 1, 2, 3
)
SELECT DISTINCT ON (c.dia, c.lider)
       c.dia, c.lider, c.turma, e.tipo AS frente, c.servicos,
       (e.nome IS NOT NULL) AS cadastrada
  FROM c
  LEFT JOIN equipe e ON e.nome = c.turma
 ORDER BY c.dia, c.lider, c.servicos DESC, c.turma;

-- ── 2. A turma de sempre, para quando o dia não tem resumo ──
-- O Resumo do Dia falha às vezes (falhou em 30/11), e dia sem resumo
-- deixaria a tela inteira sem frente. Aqui a pessoa fica com a turma
-- MAIS RECENTE — e não com a mais frequente —, porque quem mudou de
-- turma tem de aparecer na turma nova; o número de serviços só
-- desempata quando a data empata.
CREATE VIEW v_lider_frente AS
WITH c AS (
  SELECT btrim(lider)  AS lider,
         btrim(equipe) AS turma,
         count(*)      AS servicos,
         max(dia)      AS ultimo_dia
    FROM em_rua
   WHERE coalesce(btrim(lider), '')  <> ''
     AND coalesce(btrim(equipe), '') <> ''
     AND btrim(lider)  ~ '[A-Za-zÀ-ÿ]'      -- ver a nota na view do dia
     AND btrim(equipe) ~ '[A-Za-zÀ-ÿ]'
   GROUP BY 1, 2
)
SELECT DISTINCT ON (c.lider)
       c.lider, c.turma, e.tipo AS frente, c.servicos, c.ultimo_dia,
       (e.nome IS NOT NULL) AS cadastrada
  FROM c
  LEFT JOIN equipe e ON e.nome = c.turma
 ORDER BY c.lider, c.ultimo_dia DESC, c.servicos DESC, c.turma;

-- A aba Análise é restrita; o REVOKE vem antes porque o Supabase dá
-- permissão ao anon por padrão.
REVOKE ALL ON v_lider_frente_dia FROM anon;
REVOKE ALL ON v_lider_frente     FROM anon;
GRANT SELECT ON v_lider_frente_dia TO authenticated;
GRANT SELECT ON v_lider_frente     TO authenticated;


-- ------------------------------------------------------------
-- Conferência
-- ------------------------------------------------------------
-- 1. Uma linha por pessoa, sem repetir.
SELECT count(*) AS lideres, count(DISTINCT lider) AS distintos FROM v_lider_frente;

-- 2. Quem ficou sem frente, e por quê: turma que não está no cadastro
--    da tabela `equipe`. Estes são os nomes para o Bryan marcar uma
--    vez — não são defeito da view.
SELECT lider, turma, ultimo_dia
  FROM v_lider_frente WHERE frente IS NULL ORDER BY ultimo_dia DESC;

-- 3. Nenhuma pessoa pode ter duas turmas no mesmo dia.
SELECT dia, lider, count(*) FROM v_lider_frente_dia
 GROUP BY 1,2 HAVING count(*) > 1;
