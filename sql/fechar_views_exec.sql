-- ============================================================
-- FECHAR AS DUAS VIEWS DE COORDENADA PARA QUEM NÃO TEM LOGIN
--
-- O QUE ACONTECEU. Em 08/12/2026 o `sql/coordenada_polo.sql` criou a
-- `v_exec_coordenada` e a `v_exec_os_ponto` com
--     GRANT SELECT ... TO anon, authenticated
-- e isso reabriu, para quem não tem conta, a porta que o
-- `fechar_anonimo.sql` tinha fechado em 04/12/2026.
--
-- PROVADO DE FORA, não lido no arquivo: com a chave pública que está
-- no código do site, as duas views devolveram linha — coordenada,
-- número da OS, data — sem login nenhum. As TABELAS estavam fechadas
-- (o `ALTER DEFAULT PRIVILEGES` do fechar_anonimo funcionou para
-- elas); o buraco foi o GRANT escrito à mão nas views, porque view
-- roda com os direitos de quem a criou e passa por cima da tabela.
--
-- No mesmo teste foram batidas, uma a uma, as 77 tabelas e views que
-- os arquivos deste projeto criam: só estas duas responderam.
--
-- Rodar de novo é inofensivo.
-- ============================================================

REVOKE ALL ON v_exec_coordenada FROM anon;
REVOKE ALL ON v_exec_os_ponto   FROM anon;

-- As políticas de leitura das três tabelas novas nasceram com `anon`
-- no nome. Hoje não têm efeito (o anônimo não tem GRANT nelas), mas
-- voltariam a ter no dia em que alguém desse o GRANT — é a "arma
-- descarregada guardada junto da munição" do CLAUDE.md.
DROP POLICY IF EXISTS exec_coordenada_read ON exec_coordenada;
CREATE POLICY exec_coordenada_read ON exec_coordenada FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS exec_hidrometro_read ON exec_hidrometro;
CREATE POLICY exec_hidrometro_read ON exec_hidrometro FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS exec_recurso_read ON exec_recurso;
CREATE POLICY exec_recurso_read ON exec_recurso FOR SELECT TO authenticated USING (true);


-- ------------------------------------------------------------
-- CONFERÊNCIA 1 — o que o anônimo ainda alcança.
-- Tem de vir UMA linha só: pendente_meta / SELECT. (É a última
-- consulta do bloco de propósito: é o que aparece na tela.)
-- ------------------------------------------------------------
SELECT table_name, privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee = 'anon' AND table_schema = 'public'
 ORDER BY 1, 2;


-- ------------------------------------------------------------
-- CONFERÊNCIA 2 — rode SEPARADA, depois da de cima.
-- Funções que quem NÃO tem login consegue executar. Eu não testei
-- isto de fora de propósito: testar uma função é CHAMÁ-la, e aqui
-- existem funções que apagam (limpar_pendente, limpar_em_rua...).
-- O que importa são as linhas com `dona = true` (SECURITY DEFINER):
-- essas rodam com os direitos de quem criou. As outras rodam com os
-- direitos de quem chama, e sem acesso às tabelas não leem nada.
-- ------------------------------------------------------------
-- SELECT p.proname AS funcao,
--        p.prosecdef AS dona,
--        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_executa
--   FROM pg_proc p
--   JOIN pg_namespace n ON n.oid = p.pronamespace
--  WHERE n.nspname = 'public'
--    AND has_function_privilege('anon', p.oid, 'EXECUTE')
--  ORDER BY p.prosecdef DESC, 1;
