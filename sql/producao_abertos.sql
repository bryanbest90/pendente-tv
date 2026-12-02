-- ============================================================
-- v_producao_abertos — O QUE FOI ABERTO E O QUE ACONTECEU COM ELE
--
-- A PERGUNTA QUE ESTA VIEW RESPONDE
-- "Nas famílias que eu escolher, quantos serviços foram ABERTOS no
-- período e, desses, quais foram executados e por quais equipes."
-- (Bryan, 02/12/2026)
--
-- É UMA PERGUNTA DIFERENTE DA QUE A ABA PRODUÇÃO JÁ RESPONDE, E OS
-- NÚMEROS NÃO SÃO OS MESMOS. Medido em 23 a 30/11/2026, nas quatro
-- famílias de água:
--
--   executados NO PERÍODO (o que a aba Produção conta)      164
--      destes, abertos antes de 23/11                         65
--   abertos no período e executados (o que esta view conta)  109
--      destes, baixados depois de 30/11                       10
--   em comum entre as duas contagens                          99
--
-- As duas estão certas. A aba mede o TRABALHO DO PERÍODO (incluindo
-- serviço velho que a equipe finalmente fechou); esta view mede O
-- DESTINO DO QUE ENTROU (incluindo baixa que aconteceu depois). Uma
-- responde "quanto a equipe produziu naquela semana", a outra "do que
-- chegou naquela semana, quanto já foi resolvido". Trocar uma pela
-- outra numa reunião é discussão garantida, por isso a tela escreve
-- qual das duas está mostrando.
--
-- POR QUE NÃO MEXI NA v_producao_detalhe
-- Era o meu plano de ontem: trazer `familia` para ela e criar uma
-- irmã sem o `executado IS TRUE`. Com a pergunta certa em mãos, nada
-- disso é preciso — a família já vem da `os_entrada`, e o destino de
-- cada serviço já vem da `v_execucao_final`. Esta view NASCE, não
-- substitui ninguém: nenhum número existente se move, e desfazer é um
-- DROP.
--
-- DE ONDE SAI CADA METADE
--   `os_entrada`        o que foi pedido. Ela só cresce: executada a
--                       OS, a linha fica. É a mesma fonte da coluna
--                       Entradas da aba Pendente.
--   `v_execucao_final`  o destino, pela regra da ÚLTIMA BAIXA, que já
--                       foi conferida contra a planilha da Sabesp
--                       (1.796 de 1.796 pares) e já exclui os três
--                       códigos que não matam a OS.
--
-- Contar a baixa crua aqui daria 382 improdutivas em vez de 207 no
-- mesmo período, porque 119 linhas de FJL (fim do dia) e 46 de
-- "continua, serviço não concluído" entrariam como improdutiva. A
-- equipe passou e volta amanhã; isso não é improdutiva dela. Medido
-- em 02/12/2026, e o padrão se repete em set/out/nov: a contagem crua
-- de improdutiva é o DOBRO da certa.
--
-- O FILTRO DE ORIGEM
-- `origem <> 'inicial'` tira as 981 linhas da carga única de agosto,
-- que não são entrada de ninguém. É o mesmo filtro que o site já usa
-- na coluna Entradas. Conferido: a coluna não tem NULL, então o `<>`
-- não engole linha nenhuma (valores: inicial 981, pendente 20.628,
-- foto 8.497).
--
-- O PAR QUE ENTRA DUAS VEZES
-- A chave da `os_entrada` é (OS, TSS, DATA), então um serviço que saiu
-- da carteira e voltou aparece em duas datas — 4 casos em 9.638 em
-- novembro. A view NÃO deduplica de propósito: deduplicar aqui
-- escolheria uma das datas e o serviço desapareceria do período da
-- outra. Quem conta serviços distintos é a tela, que sabe qual é o
-- período escolhido. O relatório mostra os dois números quando eles
-- diferem.
-- ============================================================

CREATE OR REPLACE VIEW v_producao_abertos AS
SELECT e.data_insercao,
       e.numero_os,
       e.tss,
       e.familia,
       e.atc,
       e.unidade,
       e.bairro,
       e.endereco,
       x.dia           AS dia_baixa,
       x.equipe,
       x.executado,
       x.resultado,
       x.cod_resultado,
       -- Três situações, e não duas: "sem baixa" não é improdutiva.
       -- O serviço pode estar na carteira esperando a equipe.
       CASE WHEN x.numero_os IS NULL  THEN 'Sem baixa'
            WHEN x.executado IS TRUE  THEN 'Executado'
            ELSE                           'Não executado'
       END             AS situacao
  FROM os_entrada e
  -- LEFT, não INNER: o serviço sem baixa é a informação mais
  -- importante do relatório. Com INNER ele simplesmente não apareceria
  -- e o total de abertos ficaria menor que a realidade.
  LEFT JOIN v_execucao_final x
         ON x.numero_os = e.numero_os
        AND x.tss       = e.tss
 WHERE e.origem <> 'inicial';

-- security_invoker: a view consulta com a permissão de quem chama, e
-- não com a do dono. É o padrão das outras views desta aba.
ALTER VIEW v_producao_abertos SET (security_invoker = on);

/* O REVOKE VEM ANTES DO GRANT, E NÃO É ENFEITE.
   O Supabase concede SELECT a `anon` em todo objeto novo do schema
   public por DEFAULT PRIVILEGES. Então a view nasce aberta, e dar
   GRANT para `authenticated` não fecha nada — é o REVOKE que fecha.
   A aba Produção é restrita. */
REVOKE ALL ON v_producao_abertos FROM anon;
GRANT SELECT ON v_producao_abertos TO authenticated;


-- ============================================================
-- CONFERÊNCIA — rode junto, não depois
-- ============================================================

-- A) O NÚMERO DO RELATÓRIO QUE JÁ ESTÁ NA MÃO DO GERENTE.
--    23 a 30/11/2026, quatro famílias de água. Tem de dar:
--      abertos 334 · pedidos 334 · executados e improdutivos somando
--      279 · sem baixa 55 (este cresce ou diminui com o tempo, porque
--      a baixa pode chegar depois — ver (C)).
SELECT count(DISTINCT numero_os || '|' || tss) AS abertos,
       count(*)                                AS pedidos,
       count(*) FILTER (WHERE situacao = 'Executado')     AS executados,
       count(*) FILTER (WHERE situacao = 'Não executado') AS improdutivos,
       count(*) FILTER (WHERE situacao = 'Sem baixa')     AS sem_baixa,
       count(DISTINCT equipe)                             AS equipes
  FROM v_producao_abertos
 WHERE data_insercao BETWEEN '2026-11-23' AND '2026-11-30'
   AND familia IN ('VAZAMENTO DE ÁGUA','OUTROS SERVIÇOS DE ÁGUA',
                   'RAMAL DE ÁGUA','REDE DE ÁGUA');

-- B) O JOIN NÃO MULTIPLICOU LINHA? A view tem de ter exatamente o
--    mesmo número de linhas que a `os_entrada` sem a carga inicial.
--    Qualquer sobra significa par repetido na `v_execucao_final`, e aí
--    todo número acima está inflado.
SELECT (SELECT count(*) FROM v_producao_abertos)                       AS na_view,
       (SELECT count(*) FROM os_entrada WHERE origem <> 'inicial')      AS na_tabela,
       (SELECT count(*) FROM v_producao_abertos)
     - (SELECT count(*) FROM os_entrada WHERE origem <> 'inicial')      AS sobra;  -- 0

-- C) O "SEM BAIXA" É UM NÚMERO QUE ANDA, e é bom ver isso de olho.
--    A baixa de um serviço aberto em 23/11 pode chegar em dezembro.
--    Em 01/12/2026 este recorte tinha 85 sem baixa; em 02/12, 55 —
--    o robô de execuções rodou no meio. Não é defeito: é a razão de o
--    relatório estampar a data e a hora em que foi gerado.
SELECT dia_baixa, count(*) AS baixas
  FROM v_producao_abertos
 WHERE data_insercao BETWEEN '2026-11-23' AND '2026-11-30'
   AND familia IN ('VAZAMENTO DE ÁGUA','OUTROS SERVIÇOS DE ÁGUA',
                   'RAMAL DE ÁGUA','REDE DE ÁGUA')
   AND dia_baixa > '2026-11-30'
 GROUP BY 1 ORDER BY 1;

-- D) O PAR QUE ENTROU DUAS VEZES — os 4 casos de novembro, para
--    olhar com os olhos e confirmar que são reabertura.
SELECT numero_os, tss, array_agg(data_insercao ORDER BY data_insercao) AS datas
  FROM v_producao_abertos
 WHERE data_insercao BETWEEN '2026-11-01' AND '2026-11-30'
 GROUP BY 1,2 HAVING count(*) > 1
 ORDER BY 1;


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP VIEW v_producao_abertos;
-- O botão do relatório desaparece sozinho da aba Produção e o resto
-- continua igual — nenhuma outra tela depende desta view.
