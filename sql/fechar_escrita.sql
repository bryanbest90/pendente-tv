-- ============================================================
-- FECHAR A ESCRITA — a porta que o login abriu sem querer
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO. O DESFAZER está no fim.
--
-- O QUE ISTO RESOLVE
--
-- Hoje QUALQUER CONTA LOGADA pode apagar a tabela de execuções. Não é
-- exagero de linguagem: a política é
--
--   CREATE POLICY execucao_write ON execucao
--     FOR ALL TO authenticated USING (true) WITH CHECK (true);
--
-- "FOR ALL" é SELECT, INSERT, UPDATE e DELETE; "USING (true)" é
-- "qualquer linha, para qualquer um". E desde 04/12/2026 o cadastro é
-- aberto: quem chega ao endereço do site cria uma conta com e-mail e
-- senha e vira `authenticated` na mesma hora.
--
-- O comentário que escrevemos naquele dia dizia: "Sem convite, a conta
-- nasce sem permissão nenhuma e a pessoa não vê nada: é por isso que
-- deixar o cadastro aberto não abre porta." **A primeira metade é
-- verdade e a segunda não.** As caixinhas do painel Admin decidem o
-- que a pessoa VÊ; elas não decidem o que ela pode ESCREVER. Ver e
-- escrever são duas trancas diferentes, e só a primeira foi posta.
--
-- A `execucao` é a base do IDG, da Produção, do cartão "fora da
-- carteira" e da ferramenta de reincidência que está sendo desenhada.
-- São quatro meses de baixas que o robô levaria dias para refazer — e
-- os meses sem PDE não voltariam iguais.
--
-- O MESMO VALE para `os_desfecho` e `mapa_desfecho`, pelo mesmo
-- motivo e com a mesma política.
--
-- QUEM ESCREVE DE VERDADE, e por isso nada quebra:
--   · os robôs, com a chave de SERVIÇO, que passa por cima de RLS;
--   · a importação manual do site, que já exige `pode_importar` na
--     tela — aqui a exigência passa a existir também no banco.
-- (07/12/2026)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Guardar o que existe hoje
--
-- Numa tabela, não na tela: o SQL Editor só mostra o último resultado,
-- e o desfazer do fim lê daqui.
-- ------------------------------------------------------------
DROP TABLE IF EXISTS politicas_backup_07dez;
CREATE TABLE politicas_backup_07dez AS
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check, now() AS tirado_em
  FROM pg_policies
 WHERE schemaname = 'public'
   AND tablename IN ('execucao','os_desfecho','mapa_desfecho');

REVOKE ALL ON politicas_backup_07dez FROM anon, authenticated;


-- ------------------------------------------------------------
-- 2. Separar LER de ESCREVER
--
-- Ler continua aberto a quem entrou — é o que as abas usam. Escrever
-- passa a pedir `pode_importar`, que é a mesma função que já protege a
-- `coord_manual` e o `pendente_os` (sql/acesso.sql).
-- ------------------------------------------------------------

-- execucao
DROP POLICY IF EXISTS execucao_write ON execucao;
DROP POLICY IF EXISTS execucao_escrita ON execucao;
CREATE POLICY execucao_escrita ON execucao
  FOR ALL TO authenticated
  USING (sou_importador()) WITH CHECK (sou_importador());

-- os_desfecho
DROP POLICY IF EXISTS os_desfecho_write ON os_desfecho;
DROP POLICY IF EXISTS os_desfecho_escrita ON os_desfecho;
CREATE POLICY os_desfecho_escrita ON os_desfecho
  FOR ALL TO authenticated
  USING (sou_importador()) WITH CHECK (sou_importador());

-- mapa_desfecho (tabela de configuração: quem classifica é quem importa)
DROP POLICY IF EXISTS mapa_desfecho_write ON mapa_desfecho;
DROP POLICY IF EXISTS mapa_desfecho_escrita ON mapa_desfecho;
CREATE POLICY mapa_desfecho_escrita ON mapa_desfecho
  FOR ALL TO authenticated
  USING (sou_importador()) WITH CHECK (sou_importador());


-- ------------------------------------------------------------
-- 3. Conferir
--
-- Esta é a última consulta de propósito: é o que vai aparecer na tela.
-- As três linhas de escrita têm de mostrar `sou_importador()` em
-- `qual`, e nenhuma pode mostrar `true`.
-- ------------------------------------------------------------
SELECT tablename, policyname, cmd, qual
  FROM pg_policies
 WHERE schemaname = 'public'
   AND tablename IN ('execucao','os_desfecho','mapa_desfecho')
 ORDER BY tablename, policyname;


-- ------------------------------------------------------------
-- 4. E DEPOIS, TESTE O QUE PODIA QUEBRAR
--
--   · Produção, IDG, Etiquetas e Carteira continuam abrindo? (leitura)
--   · A importação de execuções pelo site, com a sua conta, continua
--     gravando? (escrita com pode_importar)
--   · A rodada seguinte do robo-execucoes gravou normalmente?
--     (chave de serviço — não deveria nem sentir)
--
-- Qualquer uma que falhar, me diga qual: o desfazer abaixo devolve o
-- estado anterior em um comando, mas é provável que o certo seja
-- ajustar uma política, não abrir tudo de novo.
-- ------------------------------------------------------------


-- ============================================================
-- DESFAZER — devolve exatamente as políticas de antes
-- ============================================================
-- DO $$
-- DECLARE p RECORD;
-- BEGIN
--   FOR p IN SELECT * FROM politicas_backup_07dez LOOP
--     EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p.policyname, p.tablename);
--     EXECUTE format('CREATE POLICY %I ON %I FOR %s TO %s USING (%s)%s',
--       p.policyname, p.tablename,
--       CASE p.cmd WHEN '*' THEN 'ALL' ELSE p.cmd END,
--       array_to_string(p.roles, ','),
--       COALESCE(p.qual,'true'),
--       CASE WHEN p.with_check IS NULL THEN '' ELSE ' WITH CHECK ('||p.with_check||')' END);
--   END LOOP;
--   RAISE NOTICE 'politicas devolvidas';
-- END $$;
-- DROP POLICY IF EXISTS execucao_escrita      ON execucao;
-- DROP POLICY IF EXISTS os_desfecho_escrita   ON os_desfecho;
-- DROP POLICY IF EXISTS mapa_desfecho_escrita ON mapa_desfecho;


-- ============================================================
-- O QUE ESTE ARQUIVO NÃO FECHA, para constar
-- ============================================================
-- · `canteiro` e `os_nota` continuam abertos a quem entrou, e isso é
--   escolha: a nota é escrita por gente do campo e o canteiro é do
--   itinerário, que não tem dono. Se um dia incomodar, a troca é a
--   mesma de cima.
-- · O cadastro continua aberto. Fechá-lo seria exigir convite para
--   criar conta — dá para fazer, mas aí o "primeiro acesso" deixa de
--   funcionar para quem você ainda não autorizou, e isso é uma decisão
--   sua, não um conserto.
