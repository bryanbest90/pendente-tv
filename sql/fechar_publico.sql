-- ============================================================
-- FECHAR O QUE ESTAVA ESCRITO "PARA TODOS"
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO. O DESFAZER está no fim.
-- ⚠ Roda DEPOIS do `fechar_logado.sql` (já rodado em 09/12/2026): usa
--   as funções `conta_liberada()` e `sou_importador()`.
-- ⚠ Rode FORA do intervalo entre o minuto 50 e o 58 — é quando o robô
--   do pendente grava a carteira.
--
-- O QUE A CONFERÊNCIA DO `fechar_logado.sql` MOSTROU
--
-- Vinte regras escritas para "todos" (`public`) com a condição `true`.
-- A conferência (3) não as via: ela procurava regra escrita para
-- `authenticated`, e "todos" não tem esse nome — mas inclui a conta
-- logada. São dois grupos, e eles são coisas bem diferentes.
--
-- GRUPO 1 — as quatro tabelas do coração do Pendente
--
--   pendente_os          ler, inserir, apagar
--   pendente_meta        ler, inserir, alterar
--   pendente_historico   ler, inserir, alterar
--   pendente_diario_os   ler, inserir, alterar, apagar
--
-- Uma conta criada no site que ninguém liberou lia a carteira inteira
-- e podia apagá-la, apagar a foto de qualquer dia e reescrever o
-- histórico do gráfico. Os nomes das regras contam como nasceram:
-- "Insert via service key". A chave de serviço dos robôs passa por
-- cima de regra — nunca precisou de uma. A regra que foi criada "para
-- o robô" abriu a porta para todo o resto.
--
-- O que fica:
--   · ler ............. conta liberada (a `pendente_meta` continua
--                       respondendo a todos: é ela que o site lê
--                       ANTES do login, para saber a hora da carteira)
--   · gravar .......... só Importar, e só em `pendente_os` e
--                       `pendente_meta` — é o que o botão de subir a
--                       carteira à mão usa
--   · histórico e foto  ninguém pelo site; só os robôs. O site nunca
--                       gravou nelas.
--
-- GRUPO 2 — sete tabelas que NÃO SÃO do Pendente
--
--   ordens_servico, usuarios, equipes, itinerarios, fornecedores,
--   reaberturas, logs — cada uma com a regra `anon_all`: tudo, para
--   todos.
--
-- São do sistema de CONTROLE DE REPOSIÇÃO (`bryanbest90/
-- controle-reposicao`), que usa ESTE MESMO banco. Lendo o código dele:
-- entra com a chave pública, sem login do Supabase, e confere usuário
-- e senha lendo a tabela `usuarios` — onde a senha está em texto puro.
--
-- Duas consequências, e a primeira é um estrago meu:
--
--   (a) O `fechar_anonimo.sql` tirou do anônimo o acesso a TODAS as
--       tabelas do banco, e essas sete foram junto. Eu escrevi aquele
--       arquivo olhando só o Pendente; não conferi que outro sistema
--       morava no mesmo banco. Desde então o controle de reposição
--       não consegue ler nem entrar. Conferido de fora em 09/12: as
--       sete devolvem 401 a quem não tem login.
--
--   (b) Antes disso, qualquer pessoa com a chave que vai dentro do
--       site lia as senhas da `usuarios`. E HOJE, qualquer conta
--       criada no Pendente ainda lê — porque "todos" inclui o logado.
--
-- O QUE ESTE ARQUIVO FAZ COM ELAS: só tira o acesso da conta LOGADA
-- do Pendente, que nunca teve motivo para tocá-las. As regras
-- `anon_all` ficam como estão. Isso não muda nada para o controle de
-- reposição: ele entra como anônimo, não como logado.
--
-- O QUE ELE **NÃO** DECIDE: se o controle de reposição volta a
-- funcionar. Religar é devolver ao anônimo o acesso a essas sete
-- tabelas — e isso reabre as senhas para qualquer um. É decisão do
-- Bryan, e depende de o sistema ainda estar em uso.
-- (09/12/2026)
-- ============================================================

-- TUDO OU NADA: se qualquer linha falhar, nada fica aplicado.
BEGIN;

-- ------------------------------------------------------------
-- 1. Guardar o que a conta logada tinha nas sete tabelas
--    (as políticas já estão guardadas na `politicas_backup_09dez`,
--    tirada pelo `fechar_logado.sql` antes de qualquer mudança)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS grants_backup_09dez AS
SELECT table_name::text, privilege_type::text, now() AS tirado_em
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND grantee = 'authenticated'
   AND table_name IN ('ordens_servico','usuarios','equipes','itinerarios',
                      'fornecedores','reaberturas','logs');

REVOKE ALL ON grants_backup_09dez FROM PUBLIC, anon, authenticated;


-- ------------------------------------------------------------
-- 2. GRUPO 1 — sai toda regra "para todos, sem condição"
--
-- Por condição e não por nome: os nomes têm acento e espaço
-- ("Permitir deleção pendente_os"), e digitá-los errado deixaria a
-- regra no lugar sem erro nenhum. A ÚNICA que fica é a leitura da
-- `pendente_meta`.
-- ------------------------------------------------------------
DO $$
DECLARE p RECORD; n INT := 0;
BEGIN
  FOR p IN
    SELECT tablename, policyname, cmd
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN ('pendente_os','pendente_meta','pendente_historico','pendente_diario_os')
       AND roles = ARRAY['public']::name[]
       AND COALESCE(qual, 'true') = 'true'
       AND COALESCE(with_check, 'true') = 'true'
       AND NOT (tablename = 'pendente_meta' AND cmd = 'SELECT')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I', p.policyname, p.tablename);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'regras "para todos" retiradas: %', n;
END $$;

-- LER: conta liberada.
DROP POLICY IF EXISTS pendente_os_ler ON pendente_os;
CREATE POLICY pendente_os_ler ON pendente_os FOR SELECT TO authenticated
  USING ((SELECT conta_liberada()));

DROP POLICY IF EXISTS pendente_historico_ler ON pendente_historico;
CREATE POLICY pendente_historico_ler ON pendente_historico FOR SELECT TO authenticated
  USING ((SELECT conta_liberada()));

DROP POLICY IF EXISTS pendente_diario_os_ler ON pendente_diario_os;
CREATE POLICY pendente_diario_os_ler ON pendente_diario_os FOR SELECT TO authenticated
  USING ((SELECT conta_liberada()));

-- GRAVAR: só Importar, e só onde o botão de subir a carteira grava.
-- (O apagar da carteira não passa por aqui: é o `limpar_pendente()`,
-- que já pede Importar por dentro.)
DROP POLICY IF EXISTS pendente_os_importador ON pendente_os;
CREATE POLICY pendente_os_importador ON pendente_os FOR ALL TO authenticated
  USING ((SELECT sou_importador())) WITH CHECK ((SELECT sou_importador()));

DROP POLICY IF EXISTS pendente_meta_importador ON pendente_meta;
CREATE POLICY pendente_meta_importador ON pendente_meta FOR ALL TO authenticated
  USING ((SELECT sou_importador())) WITH CHECK ((SELECT sou_importador()));

-- `pendente_historico` e `pendente_diario_os` ficam SEM regra de
-- gravar, de propósito: o site nunca gravou nelas, e os robôs não
-- precisam de regra.


-- ------------------------------------------------------------
-- 3. GRUPO 2 — a conta logada do Pendente sai das sete tabelas
-- ------------------------------------------------------------
DO $$
DECLARE t text; n INT := 0;
BEGIN
  FOREACH t IN ARRAY ARRAY['ordens_servico','usuarios','equipes','itinerarios',
                           'fornecedores','reaberturas','logs'] LOOP
    IF to_regclass('public.' || quote_ident(t)) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON %I FROM authenticated', t);
      n := n + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'tabelas do controle de reposicao fechadas para a conta logada: %', n;
END $$;

COMMIT;


-- ------------------------------------------------------------
-- 4. CONFERIR — o que AINDA responde a uma conta que ninguém liberou
--
-- Agora só mostra regra aberta em tabela que a conta logada REALMENTE
-- alcança (regra aberta em tabela sem permissão não abre nada, e
-- encheria a lista de linhas que não são porta).
--
-- TEM DE VOLTAR UMA LINHA SÓ: a leitura da `pendente_meta`.
-- ------------------------------------------------------------
SELECT pol.tablename::text AS tabela,
       pol.policyname::text AS regra,
       pol.cmd AS acao,
       array_to_string(pol.roles, ',') AS para_quem
  FROM pg_policies pol
  JOIN pg_class c ON c.relname = pol.tablename
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = pol.schemaname
 WHERE pol.schemaname = 'public'
   AND (pol.qual = 'true' OR pol.with_check = 'true')
   AND pol.roles && ARRAY['authenticated','public']::name[]
   AND has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
 ORDER BY 1, 2;


-- ------------------------------------------------------------
-- 5. E DEPOIS, TESTE O QUE PODIA QUEBRAR
--
--   · O site abre ANTES do login e mostra a tela de entrar?
--   · Depois do login, o Pendente mostra a carteira e o gráfico?
--   · Carteira, Etiquetas e Produção abrem com dado? (leem a foto)
--   · A rodada seguinte do robô do pendente (minuto 50) gravou?
--
-- Qualquer uma que falhar, me diga qual antes de desfazer.
-- ------------------------------------------------------------


-- ============================================================
-- DESFAZER
-- ============================================================
-- BEGIN;
-- DROP POLICY IF EXISTS pendente_os_ler          ON pendente_os;
-- DROP POLICY IF EXISTS pendente_os_importador   ON pendente_os;
-- DROP POLICY IF EXISTS pendente_meta_importador ON pendente_meta;
-- DROP POLICY IF EXISTS pendente_historico_ler   ON pendente_historico;
-- DROP POLICY IF EXISTS pendente_diario_os_ler   ON pendente_diario_os;
-- DO $$
-- DECLARE p RECORD; g RECORD;
-- BEGIN
--   FOR p IN SELECT * FROM politicas_backup_09dez
--             WHERE tablename IN ('pendente_os','pendente_meta','pendente_historico','pendente_diario_os')
--   LOOP
--     EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p.policyname, p.tablename);
--     EXECUTE format('CREATE POLICY %I ON %I FOR %s TO %s%s%s',
--       p.policyname, p.tablename, p.cmd, array_to_string(p.roles, ','),
--       CASE WHEN p.qual IS NULL THEN '' ELSE ' USING ('||p.qual||')' END,
--       CASE WHEN p.with_check IS NULL THEN '' ELSE ' WITH CHECK ('||p.with_check||')' END);
--   END LOOP;
--   FOR g IN SELECT * FROM grants_backup_09dez LOOP
--     EXECUTE format('GRANT %s ON %I TO authenticated', g.privilege_type, g.table_name);
--   END LOOP;
--   RAISE NOTICE 'devolvido';
-- END $$;
-- COMMIT;
