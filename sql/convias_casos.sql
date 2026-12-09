-- ╔══════════════════════════════════════════════════════════════╗
-- ║ ⚠ NÃO RODAR DE NOVO SEM LER ISTO (09/12/2026).               ║
-- ╚══════════════════════════════════════════════════════════════╝
-- As duas views deste arquivo estão VIVAS com outra definição desde
-- 09/12/2026: a do sql/convias_views_leves.sql, que devolve o mesmo
-- resultado sem reler a tabela de execuções inteira (a lista da aba
-- levava 9,8 s e era cortada pelo limite de 8 s).
--
-- Rodar ESTE arquivo de novo faz duas coisas ruins: devolve as views
-- pesadas, e — pelos DROP VIEW da linha 63 em diante — derruba a
-- v_convias_linha_tempo, que só volta rodando o sql/convias_etapa.sql.
-- Se precisar mesmo rodar, rode depois o convias_etapa.sql e o
-- convias_views_leves.sql, nessa ordem.
--
-- O texto abaixo fica como registro do PORQUÊ de cada regra das views;
-- as regras são as mesmas nas duas versões.
--
-- ============================================================
-- OS CONVIAS: QUAIS ANDAM JUNTAS
--
-- Rode DEPOIS do sql/convias_acesso.sql.
--
-- O QUE ISTO RESOLVE
-- A prefeitura cobra o BURACO, não a OS. Em 7 dos 43 endereços
-- marcados existe mais de uma OS — na Rua Coronel João Cabanas 123
-- são três —, quase sempre porque houve retrabalho. Um acompanhamento
-- por OS obrigaria a abrir três telas e grampear três relatórios para
-- responder uma cobrança só. (Bryan, 02/12/2026)
--
-- O GRUPO É DERIVADO, NÃO GUARDADO, e isso é o coração do desenho.
-- Grupo guardado em tabela precisa ser atualizado toda vez que uma OS
-- nova é marcada, e alguém esquece. Derivado, ele se atualiza sozinho
-- — e é isso que faz um caso REABRIR sozinho: quando a prefeitura
-- reprova de novo, nasce uma OS nova, o Bryan a marca, ela entra no
-- grupo pelo endereço e o caso volta a aparecer em aberto. Nenhum
-- botão de encerrar, nenhum estado para alguém esquecer de mudar.
--
-- SÓ AS OS MARCADAS ENTRAM
-- No mesmo endereço existem OS sem a tag — a Manoel de Lima 503 tem 5
-- OS e 2 marcadas. Elas ficam de fora de propósito:
--   "A demanda veio através do CONVIAS, então para nós importa
--    somente a partir dessa marcação." (Bryan, 02/12/2026)
--
-- JUNTA POR IGUALDADE EXATA, NUNCA POR SEMELHANÇA
-- A chave é o endereço em maiúsculas com tudo que não é letra ou
-- dígito virando espaço — o NÚMERO INCLUÍDO. Isso é ignorar
-- pontuação, não adivinhar: AVENIDA INTERLAGOS 5423 e 5391 continuam
-- sendo dois casos, como têm de ser. Casamento por semelhança de nome
-- está descartado neste projeto desde o mapa: grupo errado some com a
-- história de um buraco dentro da de outro, e ninguém percebe.
--
-- O `[:alnum:]` preserva acento. A primeira versão usava [^A-Z0-9],
-- que transformava "SÃO" em "S O" e "JOSÉ" em "JOS". Nenhum dos 52
-- endereços de hoje tem acento, então os dois davam o mesmo resultado
-- — mas o que não tem acento hoje tem amanhã, e duas ruas diferentes
-- mutiladas podem virar a mesma chave.
--
-- NÚMEROS ESPERADOS, medidos em 02/12/2026 contra o dado real:
--   52 OS marcadas · 43 casos · 7 casos com 2 ou mais OS
--   0 OS fora da os_entrada
--   1 endereço sem número útil: RUA OLIVIA GUEDES PENTEADO, 0
--   PDE confirma 3 grupos: 0180123459, 0689770340, 0840782438
-- ============================================================

-- O DROP vem na frente mesmo sendo view nova: ela deixa de ser nova
-- no instante em que alguém roda este arquivo pela primeira vez, e
-- CREATE OR REPLACE VIEW só acrescenta coluna no fim. Este projeto já
-- levou três erros 42P16 por isso.
--
-- ⚠ RODOU ESTE ARQUIVO DE NOVO? RODE O sql/convias_etapa.sql LOGO
--   DEPOIS. A v_convias_linha_tempo é construída em cima da
--   v_convias_os, então derrubar esta derruba aquela junto. Sem o
--   segundo arquivo, a aba abre a lista de casos e não abre nenhum
--   caso.
--
--   Por que derrubar a dependente aqui em vez de usar CASCADE: o
--   CASCADE faz a mesma coisa CALADO. Escrito, o erro de "a view não
--   existe" vira um aviso que você lê antes; calado, ele vira uma
--   tela quebrada que alguém descobre amanhã. (02/12/2026)
DROP VIEW IF EXISTS v_convias_linha_tempo;
DROP VIEW IF EXISTS v_convias_caso;
DROP VIEW IF EXISTS v_convias_os;

-- ------------------------------------------------------------
-- 1. Os ajustes à mão — a exceção, e só ela
--
-- Vazia, o agrupamento é 100% automático. Ela existe para quando o
-- endereço mentir (complemento que varia, número errado digitado) e
-- para separar duas cobranças diferentes no mesmo lugar, que hoje
-- caem no mesmo caso porque ainda não guardamos o protocolo.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_os_movida (
  numero_os   TEXT PRIMARY KEY,
  caso_chave  TEXT NOT NULL,
  movida_por  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  movida_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE convias_os_movida ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS convias_movida_ler    ON convias_os_movida;
DROP POLICY IF EXISTS convias_movida_mexer  ON convias_os_movida;
CREATE POLICY convias_movida_ler   ON convias_os_movida
  FOR SELECT TO authenticated USING (tem_convias());
CREATE POLICY convias_movida_mexer ON convias_os_movida
  FOR ALL    TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());

GRANT SELECT, INSERT, UPDATE, DELETE ON convias_os_movida TO authenticated;
REVOKE ALL ON convias_os_movida FROM anon;


-- ------------------------------------------------------------
-- 2. Uma linha por OS marcada
-- ------------------------------------------------------------
CREATE VIEW v_convias_os AS
WITH marcada AS (
  -- A nota é por par (OS, TSS), mas a tag vale para a OS: hoje são 52
  -- notas, 52 pares e 52 OS distintas. O DISTINCT ON protege contra o
  -- dia em que alguém marcar dois serviços da mesma OS.
  SELECT DISTINCT ON (n.numero_os)
         n.numero_os, n.tss AS tss_marcado, n.criado_em AS marcada_em
    FROM os_nota n
   WHERE 'CONVIAS' = ANY (n.tags)
   ORDER BY n.numero_os, n.criado_em
),
ent AS (
  -- O endereço sai da os_entrada, que é a viva. Medido: preenchida em
  -- 52 de 52, e concorda com a da nota em 51. A da nota fica congelada
  -- no dia em que a nota foi escrita.
  --
  -- A ORDEM PREFERE A LINHA COMPLETA, não a mais antiga. A primeira
  -- entrada de uma OS às vezes vem com o bairro vazio e a segunda
  -- vem com ele preenchido — na tela isso virava "—" em sete casos,
  -- incluindo a Manoel de Lima 503 e a Coronel João Cabanas 123.
  -- Pego no screenshot da maquete, com dado real, em 02/12/2026.
  -- A data de entrada NÃO vem daqui por isso: ela é o min() mais
  -- abaixo, senão escolher a linha mais completa mudaria a data.
  SELECT DISTINCT ON (e.numero_os)
         e.numero_os, e.endereco, e.bairro, e.atc
    FROM os_entrada e
   WHERE e.origem <> 'inicial'
   ORDER BY e.numero_os, (e.endereco IS NULL), (e.bairro IS NULL), e.data_insercao
),
quando AS (
  SELECT numero_os, min(data_insercao) AS primeira_entrada
    FROM os_entrada WHERE origem <> 'inicial' GROUP BY numero_os
),
pde AS (
  -- Só para CONFIRMAR o grupo na tela, nunca para formá-lo: só existe
  -- para OS que já teve baixa (24 das 52).
  SELECT DISTINCT ON (x.numero_os) x.numero_os, x.pde
    FROM execucao x WHERE x.pde IS NOT NULL
   ORDER BY x.numero_os, x.dia DESC
)
SELECT m.numero_os,
       m.tss_marcado,
       m.marcada_em,
       e.endereco,
       e.bairro,
       e.atc,
       q.primeira_entrada,
       p.pde,
       COALESCE(
         mv.caso_chave,                       -- 1º: o ajuste à mão manda
         -- 2º: OS sem endereço vira caso de uma OS só. NUNCA some da
         --     lista: sumir calada é o pior desfecho possível aqui.
         CASE WHEN e.endereco IS NULL OR btrim(e.endereco) = ''
                THEN 'SEM ENDERECO ' || m.numero_os
              -- 3º: endereço sem número útil também vira caso próprio.
              --     "RUA OLIVIA GUEDES PENTEADO, 0" existe na base, e
              --     agrupar por "rua sem número" juntaria buracos
              --     diferentes num caso só.
              WHEN btrim(regexp_replace(upper(e.endereco), '[^[:alnum:]]+', ' ', 'g'))
                   !~ '[[:space:]][1-9][[:digit:]]*$'
                THEN 'SEM NUMERO ' || m.numero_os
              ELSE btrim(regexp_replace(upper(e.endereco), '[^[:alnum:]]+', ' ', 'g'))
         END
       ) AS caso_chave
  FROM marcada m
  LEFT JOIN ent e      ON e.numero_os = m.numero_os
  LEFT JOIN quando q   ON q.numero_os = m.numero_os
  LEFT JOIN pde p  ON p.numero_os  = m.numero_os
  LEFT JOIN convias_os_movida mv ON mv.numero_os = m.numero_os
 /* ⚠ A TRAVA DA ABA ESTÁ NESTA LINHA, e não em esconder o botão.
    View não tem RLS, e `security_invoker = on` só repassa a RLS das
    tabelas de baixo — e a `execucao`, a `os_entrada` e a `os_nota`
    são liberadas para todo mundo. Sem este WHERE, QUALQUER PESSOA
    COM LOGIN no site lê a lista inteira de endereços cobrados pela
    prefeitura com um curl, mesmo sem a aba aparecer para ela.
    É o mesmo cuidado da v_idg_seguro. (03/12/2026) */
 WHERE tem_convias();


-- ------------------------------------------------------------
-- 3. Uma linha por caso
--
-- `em_aberto` é derivado, e é a razão de não existir botão de
-- encerrar: o caso está em aberto enquanto alguma OS dele tiver
-- serviço pedido que ainda não recebeu baixa que encerre. A
-- v_execucao_final é quem sabe o que encerra — ela já exclui os três
-- códigos que não matam a OS e já foi conferida contra a planilha da
-- Sabesp.
-- ------------------------------------------------------------
CREATE VIEW v_convias_caso AS
WITH servicos AS (
  -- Todos os serviços pedidos das OS marcadas, com a baixa final de
  -- cada um ao lado quando existir.
  SELECT o.caso_chave, o.numero_os, e.tss, f.dia AS dia_baixa
    FROM v_convias_os o
    JOIN os_entrada e ON e.numero_os = o.numero_os AND e.origem <> 'inicial'
    LEFT JOIN v_execucao_final f
           ON f.numero_os = e.numero_os AND f.tss = e.tss
)
SELECT o.caso_chave,
       max(o.endereco)                  AS endereco,
       max(o.bairro)                    AS bairro,
       max(o.atc)                       AS atc,
       count(DISTINCT o.numero_os)      AS os_count,
       count(DISTINCT o.pde)            AS pde_count,
       max(o.pde)                       AS pde,
       min(o.primeira_entrada)          AS primeira_entrada,
       max(o.marcada_em)                AS marcada_em,
       (SELECT max(s.dia_baixa) FROM servicos s WHERE s.caso_chave = o.caso_chave)
                                        AS ultima_baixa,
       -- Em aberto se falta baixa OU se não conhecemos serviço nenhum.
       -- A segunda metade não é detalhe: a OS que não está na
       -- os_entrada não tem serviço para olhar, e sem ela o caso
       -- aparecia como FECHADO — "não sei nada sobre isto" virando
       -- "isto acabou" é o pior erro que esta tela pode cometer.
       -- Pego no Postgres local em 02/12/2026, antes de ir para o ar.
       (EXISTS (SELECT 1 FROM servicos s
                 WHERE s.caso_chave = o.caso_chave AND s.dia_baixa IS NULL)
        OR NOT EXISTS (SELECT 1 FROM servicos s
                        WHERE s.caso_chave = o.caso_chave))
                                        AS em_aberto,
       -- Quando o endereço não serviu para agrupar, a tela avisa em vez
       -- de deixar o caso parecer um caso normal de uma OS só.
       (o.caso_chave LIKE 'SEM ENDERECO %' OR o.caso_chave LIKE 'SEM NUMERO %')
                                        AS agrupamento_falhou
  FROM v_convias_os o
 WHERE tem_convias()            -- a mesma trava, de novo: ver a nota acima
 GROUP BY o.caso_chave;


-- A aba é restrita. O REVOKE vem antes do GRANT porque o Supabase dá
-- SELECT ao anon em todo objeto novo do schema public por DEFAULT
-- PRIVILEGES — o GRANT não fecha nada, o REVOKE fecha.
ALTER VIEW v_convias_os   SET (security_invoker = on);
ALTER VIEW v_convias_caso SET (security_invoker = on);
REVOKE ALL ON v_convias_os, v_convias_caso FROM anon;
GRANT SELECT ON v_convias_os, v_convias_caso TO authenticated;


-- ============================================================
-- CONFERÊNCIA — um bloco de cada vez
-- O SQL Editor mostra só o resultado da ÚLTIMA consulta do bloco.
-- ============================================================

-- (A) Os três números. Tem de dar 52, 43, 7.
SELECT (SELECT count(*) FROM v_convias_os)                                  AS os_marcadas,
       (SELECT count(*) FROM v_convias_caso)                                AS casos,
       (SELECT count(*) FROM v_convias_caso WHERE os_count > 1)             AS casos_com_2_ou_mais;

-- (B) Os 7 casos com mais de uma OS, com as OS de cada um.
-- SELECT c.caso_chave, c.os_count, c.pde,
--        (SELECT string_agg(o.numero_os, ', ' ORDER BY o.numero_os)
--           FROM v_convias_os o WHERE o.caso_chave = c.caso_chave) AS os
--   FROM v_convias_caso c WHERE c.os_count > 1 ORDER BY c.caso_chave;

-- (C) O NÚMERO SEPARA os casos: Interlagos 5423 e 5391 têm de aparecer
--     como duas linhas. Se virar uma só, a normalização comeu o número.
-- SELECT caso_chave, os_count FROM v_convias_caso
--  WHERE caso_chave LIKE 'AVENIDA INTERLAGOS%' ORDER BY caso_chave;

-- (D) O agrupamento que falhou. Hoje tem de dar 1, e ser a
--     RUA OLIVIA GUEDES PENTEADO, 0 (OS 2647502971).
-- SELECT caso_chave, endereco, os_count FROM v_convias_caso
--  WHERE agrupamento_falhou ORDER BY caso_chave;

-- (E) Nenhuma OS marcada se perdeu no caminho: a soma dos casos tem de
--     ser igual ao total de OS marcadas.
-- SELECT (SELECT sum(os_count) FROM v_convias_caso)  AS soma_dos_casos,
--        (SELECT count(*) FROM os_nota WHERE 'CONVIAS' = ANY(tags)) AS notas_com_a_tag;


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP VIEW IF EXISTS v_convias_caso;
-- DROP VIEW IF EXISTS v_convias_os;
-- DROP TABLE IF EXISTS convias_os_movida;
