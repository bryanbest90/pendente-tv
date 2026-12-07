-- ============================================================
-- FECHAR A ESCRITA — a porta que o login abriu sem querer
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO. O DESFAZER está no fim.
--
-- O QUE ISTO RESOLVE — E O QUE EU ERREI AO ESCREVER ESTE ARQUIVO
--
-- ⚠ A PRIMEIRA VERSÃO DESTE CABEÇALHO ESTAVA ERRADA, e fica
-- registrado: eu disse que qualquer conta logada podia apagar a tabela
-- de EXECUÇÕES. Não podia. O `sql/acesso.sql` já tinha fechado aquela
-- porta (política `execucao_importador`, com `sou_importador()`); eu li
-- a política permissiva no `sql/execucao.sql`, que é mais antigo, e
-- tratei o arquivo como se fosse o banco — o erro contra o qual o
-- CLAUDE.md avisa desde 23/11.
--
-- O QUE ESTAVA MESMO ABERTO, medido na `politicas_backup_07dez`:
--
--   os_desfecho    ALL TO authenticated USING (true)
--   mapa_desfecho  ALL TO authenticated USING (true)
--
-- Duas tabelas, não três. São as do desfecho — o que classifica o não
-- executado em Improdutiva, Cancelada, Erro de base — e alimentam a aba
-- Etiquetas. Desde 04/12/2026 o cadastro é aberto: quem chega ao
-- endereço do site cria conta e vira `authenticated` na mesma hora.
-- Então "qualquer conta" ali queria dizer qualquer pessoa.
--
-- A LIÇÃO, que vale mais que o conserto: as caixinhas do painel Admin
-- decidem o que a pessoa VÊ; quem decide o que ela pode ESCREVER é a
-- política de cada tabela. São duas trancas. E a conferência tem de
-- pedir `roles` — sem ele, uma política `USING (true)` aparece na tela
-- sem dizer que vale só para `anon`.
--
-- QUEM ESCREVE DE VERDADE, e por isso nada quebrou:
--   · os robôs, com a chave de SERVIÇO, que passa por cima de RLS;
--   · a importação manual do site, que já exigia `pode_importar` na
--     tela — aqui a exigência passou a existir também no banco.
--
-- JÁ FOI RODADO em 07/12/2026. Rodar de novo é inofensivo.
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

-- execucao — NÃO se cria política nova aqui: a regra dela é a
-- `execucao_importador` do `sql/acesso.sql`, que já existia e já
-- exigia `sou_importador()`. O que sai daqui são duas sobras:
--   · `execucao_write`, a permissiva que o `sql/execucao.sql` escreve
--     (se alguém rodar aquele arquivo de novo, ela volta — e este
--     DROP é o que a tira);
--   · `execucao_anon_write`, que vale só para `anon` e hoje não tem
--     efeito, mas volta a ter no dia em que alguém rodar um dos oito
--     arquivos que dão GRANT a anon;
--   · `execucao_escrita`, que a primeira versão deste arquivo criou
--     idêntica à do acesso.sql — regra repetida é regra que diverge.
DROP POLICY IF EXISTS execucao_write      ON execucao;
DROP POLICY IF EXISTS execucao_anon_write ON execucao;
DROP POLICY IF EXISTS execucao_escrita    ON execucao;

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
-- Têm de sobrar SEIS linhas: `execucao_importador`,
-- `os_desfecho_escrita` e `mapa_desfecho_escrita` com
-- `sou_importador()` em `qual`, mais as três de leitura (SELECT).
-- Nenhuma linha de escrita pode mostrar `true`.
--
-- O `roles` está no SELECT de propósito: sem ele, uma política que
-- vale só para `anon` aparece como `true` e parece um buraco aberto.
-- ------------------------------------------------------------
SELECT tablename, policyname, cmd, roles, qual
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
