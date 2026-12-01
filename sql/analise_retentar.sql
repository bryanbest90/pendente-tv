-- ============================================================
-- analise_retentar.sql — deixar o site pôr de volta na fila um
-- pedido de fotos que falhou
--
-- POR QUE FALTAVA
-- A `analise_pedido` tinha política de SELECT e de INSERT, e mais
-- nenhuma. Quem atualiza o pedido é o robô, que usa a chave secreta e
-- passa por cima do RLS — então ninguém tinha percebido que o
-- navegador não conseguia atualizar nada.
--
-- E a falta aparece do pior jeito possível: um UPDATE que o RLS
-- esconde não dá erro. O PostgREST responde 200 com lista vazia,
-- porque "nenhuma linha visível foi alterada" não é falha nenhuma
-- para ele. O botão de tentar de novo clicava, voltava na hora e não
-- acontecia nada. (Bryan, 01/12/2026)
--
-- O QUE A POLÍTICA PERMITE, E SÓ ISSO
-- Pegar um pedido que está em "falhou" e devolvê-lo para "na_fila".
-- O `USING` olha a linha como ela está e exige falhou; o
-- `WITH CHECK` olha como ela vai ficar e exige na_fila. Então daqui
-- ninguém reabre um pedido pronto, nem marca um como pronto sem o
-- robô ter feito o trabalho.
-- ============================================================

DROP POLICY IF EXISTS analise_pedido_retentar ON analise_pedido;

CREATE POLICY analise_pedido_retentar ON analise_pedido
  FOR UPDATE TO authenticated
  USING      (tem_analise() AND estado = 'falhou')
  WITH CHECK (tem_analise() AND estado = 'na_fila');


-- ------------------------------------------------------------
-- Conferência
-- ------------------------------------------------------------
-- As políticas que a tabela tem agora: têm de ser três, uma de cada
-- comando (SELECT, INSERT, UPDATE).
SELECT policyname, cmd, qual, with_check
  FROM pg_policies
 WHERE tablename = 'analise_pedido'
 ORDER BY cmd;
