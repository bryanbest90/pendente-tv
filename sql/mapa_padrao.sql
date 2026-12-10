-- ============================================================
-- mapa_padrao.sql — QUEM ENTRA NO SITE JÁ VÊ O MAPA
--
-- (Bryan, 10/12/2026: "quando um usuário é criado, além de enxergar
-- a aba pendente, agora por padrão ele deve enxergar mapa também.
-- Sem isso, ele não está conseguindo ver as reincidências.")
--
-- POR QUE O MAPA DESTRAVA A REINCIDÊNCIA
-- A carteira, o histórico do ponto e a busca nos executados só
-- respondem para "conta liberada", que é a conta com PELO MENOS UMA
-- caixinha marcada. Quem foi autorizado sem caixinha nenhuma entrava
-- e não via dado nenhum. Com o Mapa marcado por padrão, toda conta
-- autorizada já nasce liberada.
--
-- O QUE ESTE ARQUIVO FAZ
--   1. Convite novo já nasce com o Mapa marcado (dá para desmarcar).
--   2. Convites que ainda estão esperando a pessoa se cadastrar
--      ganham o Mapa.
--   3. Quem JÁ tem alguma caixinha e não tinha o Mapa, ganha o Mapa.
--
-- O QUE ELE NÃO FAZ, DE PROPÓSITO
--   · NÃO libera quem se cadastrou SEM convite. O cadastro do site é
--     aberto: qualquer pessoa da internet cria uma conta. Se toda
--     conta nova já nascesse com o Mapa, qualquer pessoa leria a
--     carteira inteira (endereços, OS, nomes das equipes).
--   · NÃO mexe em quem está SEM NENHUMA caixinha hoje. Tirar todas
--     as caixinhas é o jeito de cortar o acesso de alguém; devolver o
--     Mapa a todo mundo reabriria o site para quem você cortou.
--     Essas contas aparecem na lista do fim, marcadas "SEM NADA":
--     para liberar uma delas, é marcar Mapa na aba Admin.
--
-- Rodar de novo não faz mal.
-- ============================================================

ALTER TABLE convite ALTER COLUMN pode_mapa SET DEFAULT true;

UPDATE convite SET pode_mapa = true WHERE usado_em IS NULL AND NOT pode_mapa;

UPDATE perfis p SET pode_mapa = true
 WHERE NOT p.pode_mapa
   AND EXISTS (SELECT 1 FROM jsonb_each(to_jsonb(p)) AS c(chave, valor)
                WHERE (c.chave LIKE 'pode\_%' OR c.chave IN ('admin', 'analise_admin'))
                  AND c.valor = 'true'::jsonb);

-- CONFERÊNCIA: todo mundo que tem conta, e como ficou.
SELECT p.email,
       p.nome,
       CASE WHEN EXISTS (SELECT 1 FROM jsonb_each(to_jsonb(p)) AS c(chave, valor)
                          WHERE (c.chave LIKE 'pode\_%' OR c.chave IN ('admin', 'analise_admin'))
                            AND c.valor = 'true'::jsonb)
            THEN 'liberada' ELSE 'SEM NADA — não vê dado nenhum' END AS situacao,
       p.pode_mapa AS mapa,
       CASE WHEN EXISTS (SELECT 1 FROM convite c WHERE c.email = lower(btrim(p.email)))
            THEN 'sim' ELSE 'não' END AS teve_convite
  FROM perfis p
 ORDER BY 3 DESC, 1;
