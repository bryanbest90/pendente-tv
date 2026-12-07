-- ============================================================
-- v_tss_familia — de que família é cada serviço
--
-- POR QUE EXISTE. A tela precisava de um mapa TSS → família e o
-- montava no navegador, lendo a `pendente_diario_os` de mil em mil
-- com `order=dia.desc` e parando quando juntasse 200 chaves.
--
-- Três defeitos nessa leitura, e o terceiro é o que importa:
--   1. `dia` repete milhares de vezes, então a ordenação NÃO é única —
--      e sem ordem única o PostgREST repete e omite linhas entre as
--      páginas (a regra do projeto desde 14/10/2026);
--   2. parar em 200 chaves faz o mapa depender de quais linhas
--      chegaram primeiro;
--   3. junto, isso quer dizer que a família de um serviço podia
--      simplesmente não estar no mapa — e aí a tela mostra o serviço
--      sem família, ou com a de outro, sem erro nenhum aparecer.
--
-- Aqui a conta é do banco e devolve UMA linha por serviço: umas
-- centenas, não milhares. Vale a família MAIS RECENTE, porque o
-- GEOCALL troca a família do mesmo serviço de vez em quando (está
-- documentado no CLAUDE.md: "o GEOCALL acerta o nome e erra a
-- família"), e a de hoje é a que a tela deve mostrar.
--
-- O site continua funcionando sem esta view: ele tenta aqui primeiro
-- e, não existindo, volta ao caminho antigo. Rodar isto é melhoria,
-- não obrigação.
-- (07/12/2026)
-- ============================================================

-- DROP na frente porque `CREATE OR REPLACE VIEW` só acrescenta coluna
-- no fim: mudando a ordem das colunas um dia, o 42P16 apareceria no
-- SQL Editor e a view ficaria como estava — com o site já pedindo a
-- forma nova. É a regra do projeto desde 19/11/2026.
DROP VIEW IF EXISTS v_tss_familia;
CREATE VIEW v_tss_familia AS
SELECT DISTINCT ON (d.tss)
       d.tss,
       d.familia,
       d.dia AS visto_em
  FROM pendente_diario_os d
 WHERE d.tss IS NOT NULL AND btrim(d.tss) <> ''
   AND d.familia IS NOT NULL AND btrim(d.familia) <> ''
 ORDER BY d.tss, d.dia DESC;

GRANT SELECT ON v_tss_familia TO authenticated;
REVOKE ALL ON v_tss_familia FROM anon;


-- ============================================================
-- CONFERÊNCIA — rode junto, não depois
-- ============================================================

-- A) QUANTOS SERVIÇOS EXISTEM, e cabem numa página de mil?
--    Passando de 1.000, o site precisa paginar aqui também — hoje ele
--    lê de uma vez só porque a resposta é algumas centenas.
--
-- SELECT count(*) AS servicos FROM v_tss_familia;

-- B) NENHUM SERVIÇO PODE APARECER DUAS VEZES. Tem de dar zero.
--
-- SELECT count(*) AS repetidos FROM (
--   SELECT tss FROM v_tss_familia GROUP BY tss HAVING count(*) > 1) t;

-- C) O QUE O MAPA ANTIGO PERDIA. Compare o total acima com as 200
--    chaves em que a leitura do navegador parava: a diferença é o
--    número de serviços que podiam aparecer sem família na tela.
--
-- SELECT count(DISTINCT tss) AS no_banco FROM pendente_diario_os;

-- D) SERVIÇOS QUE JÁ TROCARAM DE FAMÍLIA — é o motivo do DISTINCT ON
--    pegar a mais recente, e vale olhar de vez em quando.
--
-- SELECT tss, count(DISTINCT familia) AS familias,
--        string_agg(DISTINCT familia, ' | ') AS quais
--   FROM pendente_diario_os
--  WHERE tss IS NOT NULL AND familia IS NOT NULL
--  GROUP BY tss HAVING count(DISTINCT familia) > 1
--  ORDER BY 2 DESC, 1 LIMIT 30;
