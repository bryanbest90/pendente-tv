-- ============================================================
-- v_producao_periodo — ABERTOS E BAIXADOS NO PERÍODO,
--                      POR FAMÍLIA, SERVIÇO E EQUIPE
--
-- A PERGUNTA
-- "Quantos foram abertos nesse período e quantos foram executados
-- nesse período — não importando se foram abertos ou não nesse mesmo
-- período — e também selecionando as famílias." (Bryan, 02/12/2026)
--
-- São DOIS LADOS INDEPENDENTES, e é de propósito. O serviço aberto em
-- 20/11 e executado em 25/11 conta na execução da semana e não na
-- abertura; o aberto em 28/11 e ainda na carteira conta na abertura e
-- em execução nenhuma. As duas colunas não têm de fechar entre si, e
-- querer que fechem é o erro: medido em 23 a 30/11/2026, nas quatro
-- famílias de água, 334 abertos e 371 baixas, com 99 serviços em
-- comum.
--
-- (Cheguei a escrever uma primeira versão que seguia a COORTE — o
-- destino do que entrou. Não era o pedido: lá os executados davam 109
-- em vez de 164, porque deixavam de fora o serviço velho que a equipe
-- fechou na semana, que é justamente o trabalho dela.)
--
-- POR QUE A TSS ESTÁ NO AGRUPAMENTO
-- Porque a exclusão de famílias deste projeto é pelo NOME DO SERVIÇO,
-- não pela família — o GEOCALL acerta o nome e erra a família. Quem
-- decide é a `familiaTssVisivel` do site, a mesma das outras abas, e
-- ela precisa das duas colunas. Sem a TSS aqui, a tela teria de
-- excluir por família, e aí GARANTIA sumiria inteira levando junto o
-- "VERIFICAR SERVIÇO EM GARANTIA OP", que é nosso desde 18/11/2026.
-- Medido em novembro de 2026: excluindo por família somem 6 famílias
-- e GARANTIA sobrevive só por causa da TSS liberada.
--
-- Custa linhas: 4.785 por mês sem a TSS, 8.716 com ela. Ainda é
-- metade das 18.537 cruas, e é o preço de a regra ser UMA SÓ. Repetir
-- as listas de exclusão aqui dentro em SQL seria a terceira cópia da
-- mesma regra, e regra copiada é regra que diverge.
--
-- POR QUE AGREGADA, E NÃO UMA LINHA POR SERVIÇO
-- Porque a tela precisa ser instantânea ao marcar e desmarcar
-- família. Medido em 02/12/2026, um mês inteiro com todas as
-- famílias: 18.537 linhas cruas contra 4.785 agrupadas, 3,9 vezes
-- menos — 19 requisições de mil viram 5. O detalhe serviço a serviço
-- NÃO desapareceu: ele é buscado direto da `os_entrada` e da
-- `v_execucao_final` no clique da planilha, já filtrado pelas
-- famílias marcadas (nas quatro de água, um mês dá 998 + 1.024
-- linhas, duas requisições).
--
-- DE ONDE SAI CADA LADO
--   abertos   `os_entrada`, pela DATA DE INSERÇÃO. É a mesma fonte da
--             coluna Entradas da aba Pendente, com o mesmo filtro de
--             origem.
--   baixados  `v_execucao_final`, pelo DIA DA BAIXA e pela regra da
--             ÚLTIMA BAIXA, que já foi conferida contra a planilha da
--             Sabesp (1.796 de 1.796 pares) e já exclui os três
--             códigos que não encerram a OS.
--
-- Contar a baixa crua aqui daria 382 improdutivas em vez de 207 na
-- mesma semana, porque entrariam 119 linhas de FJL (fim do dia) e 46
-- de "continua, serviço não concluído". A equipe passou e volta
-- amanhã; isso não é improdutiva dela. O padrão se repete em set, out
-- e nov: a contagem crua de improdutiva é o DOBRO da certa.
--
-- UMA DIFERENÇA PEQUENA E CONHECIDA CONTRA O PAINEL DA PRODUÇÃO
-- O painel de equipes conta a baixa crua com `executado IS TRUE`;
-- aqui conta-se a última baixa de cada par. Nos executados isso dá 4
-- a 6 de diferença por mês inteiro — menos de um décimo de 1% —, e
-- são as OS que a equipe executou em dois dias diferentes, que o
-- painel conta duas vezes de propósito ("duas passagens"). Nas quatro
-- famílias de água, na semana de 23 a 30/11, as duas contagens dão o
-- MESMO 164. A tela escreve isso no rodapé em vez de esconder.
--
-- O FILTRO DE ORIGEM
-- `origem <> 'inicial'` tira as 981 linhas da carga única de agosto,
-- que não são entrada de ninguém. Conferido: a coluna não tem NULL,
-- então o `<>` não engole linha nenhuma (inicial 981, pendente
-- 20.628, foto 8.497).
-- ============================================================

/* O DROP VEM NA FRENTE, E É A TERCEIRA VEZ QUE ESTE PROJETO APRENDE
   ISSO. `CREATE OR REPLACE VIEW` só acrescenta coluna NO FIM: pôr a
   `tss` antes da `atc` levanta o 42P16 ("cannot change name of view
   column"). Já aconteceu na v_idg em 16/10, na v_producao_dia em
   19/11 e aqui em 02/12.

   E o erro é a parte barata. O caro é quando ele NÃO aparece: a view
   fica como estava, o site já publicado pede a coluna nova, a busca
   falha e a tela volta calada ao que era. Com o DROP, a ordem das
   colunas deixa de importar.

   Derrubar é seguro: nenhuma outra view ou tela depende desta — quem
   a usa é só o botão do relatório, que some sozinho enquanto ela não
   existir. */
DROP VIEW IF EXISTS v_producao_periodo;

CREATE VIEW v_producao_periodo AS

-- ── lado 1: o que foi PEDIDO, pela data de inserção ──
SELECT 'aberto'::text        AS tipo,
       e.data_insercao       AS data,
       e.familia,
       e.tss,
       e.atc,
       NULL::text            AS equipe,   -- o pedido chega antes de haver equipe
       count(*)              AS qtd
  FROM os_entrada e
 WHERE e.origem <> 'inicial'
 GROUP BY 2, 3, 4, 5

UNION ALL

-- ── lado 2: o que foi BAIXADO, pelo dia da baixa ──
-- O CASE joga NULL junto com FALSE em 'nao_executado'. Conferido em
-- 02/12/2026: a coluna `executado` não tem NULL nenhum na base. Se um
-- dia tiver, aparece como não executado, que é o lado conservador —
-- nunca infla a produção da equipe.
SELECT CASE WHEN x.executado IS TRUE THEN 'executado' ELSE 'nao_executado' END,
       x.dia,
       x.familia,
       x.tss,
       x.atc,
       x.equipe,
       count(*)
  FROM v_execucao_final x
 GROUP BY 1, 2, 3, 4, 5, 6;

ALTER VIEW v_producao_periodo SET (security_invoker = on);

/* O REVOKE VEM ANTES DO GRANT, E NÃO É ENFEITE.
   O Supabase concede SELECT a `anon` em todo objeto novo do schema
   public por DEFAULT PRIVILEGES. A view nasce aberta, e dar GRANT
   para `authenticated` não fecha nada — é o REVOKE que fecha. A aba
   Produção é restrita. */
REVOKE ALL ON v_producao_periodo FROM anon;
GRANT SELECT ON v_producao_periodo TO authenticated;


-- ============================================================
-- CONFERÊNCIA — rode junto, não depois
-- ============================================================

-- A) OS NÚMEROS DO RELATÓRIO QUE JÁ ESTÁ NA MÃO DO GERENTE.
--    23 a 30/11/2026, quatro famílias de água. Tem de dar:
--      abertos 334 · executados 164 · nao_executados 207 · equipes 32
--    (Nas quatro famílias de água a exclusão do site não tira nada —
--     medido: 998 de 998 abertos e 1.024 de 1.024 baixas passam no
--     mês inteiro. Por isso o SQL cru bate com a tela aqui.)
SELECT sum(qtd) FILTER (WHERE tipo = 'aberto')         AS abertos,
       sum(qtd) FILTER (WHERE tipo = 'executado')      AS executados,
       sum(qtd) FILTER (WHERE tipo = 'nao_executado')  AS nao_executados,
       count(DISTINCT equipe)                          AS equipes
  FROM v_producao_periodo
 WHERE data BETWEEN '2026-11-23' AND '2026-11-30'
   AND familia IN ('VAZAMENTO DE ÁGUA','OUTROS SERVIÇOS DE ÁGUA',
                   'RAMAL DE ÁGUA','REDE DE ÁGUA');

-- B) O AGRUPAMENTO NÃO PERDEU NEM INVENTOU LINHA.
--    A soma da view tem de bater, nos dois lados, com a contagem
--    direta das tabelas. Sobra de um só já significa erro de GROUP BY.
SELECT (SELECT sum(qtd) FROM v_producao_periodo
         WHERE tipo = 'aberto' AND data BETWEEN '2026-11-01' AND '2026-11-30')  AS abertos_view,
       (SELECT count(*) FROM os_entrada
         WHERE origem <> 'inicial'
           AND data_insercao BETWEEN '2026-11-01' AND '2026-11-30')             AS abertos_tabela,
       (SELECT sum(qtd) FROM v_producao_periodo
         WHERE tipo <> 'aberto' AND data BETWEEN '2026-11-01' AND '2026-11-30') AS baixas_view,
       (SELECT count(*) FROM v_execucao_final
         WHERE dia BETWEEN '2026-11-01' AND '2026-11-30')                       AS baixas_tabela;
-- esperado: 9642 · 9642 · 8895 · 8895

-- C) O TAMANHO, para saber o que a tela baixa.
--    Um mês inteiro, todas as famílias: por volta de 8.716 linhas.
SELECT count(*) AS linhas_de_um_mes
  FROM v_producao_periodo
 WHERE data BETWEEN '2026-11-01' AND '2026-11-30';

-- D) A DIFERENÇA CONHECIDA CONTRA O PAINEL DE EQUIPES, de olho.
--    A primeira coluna é a desta view; a segunda é a regra do painel.
--    Esperado: igual ou 4 a 6 a menos no mês, nunca mais.
SELECT (SELECT sum(qtd) FROM v_producao_periodo
         WHERE tipo = 'executado' AND data BETWEEN '2026-11-01' AND '2026-11-30') AS aqui,
       (SELECT count(*) FROM execucao
         WHERE executado IS TRUE AND dia BETWEEN '2026-11-01' AND '2026-11-30')   AS no_painel;


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP VIEW v_producao_periodo;
-- O botão do relatório some sozinho da aba Produção e o resto
-- continua igual — nenhuma outra tela depende desta view.
