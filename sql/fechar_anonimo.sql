-- ============================================================
-- FECHAR O ANÔNIMO — a porta dos DADOS, não a da tela
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO, e com tempo. Este
-- arquivo é o único do projeto que pode fazer uma tela parar de
-- carregar. O DESFAZER está no fim e devolve exatamente o que havia.
--
-- Pode rodar de uma vez só, do começo ao fim.
--
-- O QUE ISTO RESOLVE
-- Desde 04/12/2026 o site inteiro fica atrás do login. Mas a chave
-- ANÔNIMA continua dentro do código do site — ela é pública por
-- natureza, qualquer um que abra a página a lê — e as tabelas
-- continuam liberadas para ela. Ou seja: o login é uma porta na
-- TELA, não nos dados. Quem souber chamar o endereço do Supabase lê
-- a carteira inteira sem conta nenhuma.
--   (Bryan, 04/12/2026, ao notar que o Pendente abria sem login.)
--
-- O PASSO QUE VEIO ANTES, e sem ele isto quebra o site: todas as 34
-- consultas do site passaram a ir com o TOKEN de quem entrou, e a
-- carga da carteira passou a esperar o login. Está no commit do
-- `usarSessao` em src/supabase.js. Rodando este arquivo num site
-- antigo, a tela fica em "Carregando dados do Supabase…" para
-- sempre.
--
-- O QUE NÃO MUDA: quem está logado continua lendo tudo o que lia. A
-- RLS e os GRANT de `authenticated` ficam como estão. O que sai é
-- só o acesso de quem NÃO entrou.
--
-- A `pendente_meta` FICA ABERTA, de propósito: é uma linha com a
-- hora da última atualização e o total, e é o que o vigia da tela
-- consulta de minuto em minuto. Fechá-la não esconde dado nenhum e
-- custaria mais uma consulta autenticada a cada minuto por pessoa.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Guardar o que o anônimo alcança HOJE
--
-- Numa TABELA, não na tela: o SQL Editor mostra só o resultado do
-- último comando, e uma lista que depende de alguém copiar a tempo
-- não é lista de volta nenhuma. Com ela gravada, o desfazer do fim
-- devolve exatamente o que havia — nem a mais, nem a menos.
-- ------------------------------------------------------------
DROP TABLE IF EXISTS anon_grants_backup;
CREATE TABLE anon_grants_backup AS
SELECT table_name, privilege_type, now() AS tirado_em
  FROM information_schema.role_table_grants
 WHERE grantee = 'anon' AND table_schema = 'public';

REVOKE ALL ON anon_grants_backup FROM anon;


-- ------------------------------------------------------------
-- 2. Fechar
--
-- Tira o acesso do anônimo a TUDO no schema public e devolve só a
-- `pendente_meta`.
--
-- O `ALTER DEFAULT PRIVILEGES` é a parte que se esquece: sem ele, a
-- próxima tabela ou view criada nasce aberta para o anônimo de novo,
-- porque é esse o padrão do Supabase — e aí o buraco volta sozinho,
-- num arquivo de SQL que ninguém vai relacionar com este.
-- ------------------------------------------------------------
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;

-- A exceção, explicada no cabeçalho:
GRANT SELECT ON pendente_meta TO anon;

/* O QUE ESTE ARQUIVO NÃO FECHA, para constar: função que o Postgres
   criou liberada para PUBLIC continua liberada, porque tirar do
   `anon` não tira do PUBLIC. Na prática isso não abre dado: função
   comum roda com os direitos de quem chama, e sem SELECT nas tabelas
   ela não lê nada. As que rodam como dona (SECURITY DEFINER) já têm
   o REVOKE de PUBLIC no arquivo de cada uma — eh_admin(),
   tem_convias(), convias_enfileirar(). Função SECURITY DEFINER nova
   precisa do mesmo cuidado no arquivo dela; aqui não dá para fazer
   em bloco sem risco de derrubar o que o próprio Supabase usa. */


-- ------------------------------------------------------------
-- 3. Conferir que fechou
--
-- Esta é a última linha de propósito: é o resultado que vai aparecer
-- na tela do SQL Editor. Tem de vir UMA linha só, `pendente_meta`.
-- Vindo qualquer outra tabela, o REVOKE não pegou nela.
-- ------------------------------------------------------------
SELECT table_name, privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee = 'anon' AND table_schema = 'public'
 ORDER BY 1, 2;


-- ------------------------------------------------------------
-- 4. A prova de fora, e o teste do site
--
-- No terminal (é a chave anônima, a mesma que está no
-- src/supabase.js — ela é pública, pode colar):
--
--   curl -s 'https://iggnfikqbdgrvfshxhul.supabase.co/rest/v1/pendente_os?select=dados&limit=1' \
--     -H "apikey: <a chave anônima do src/supabase.js>"
--   → tem de responder "permission denied", e não uma linha de dado.
--
-- E DEPOIS: ABRA O SITE E PASSE EM TODAS AS ABAS.
-- Pendente, Carteira, Etiquetas, Mapa, Produção, Itinerário,
-- Cadastro, IDG, Análise, CONVIAS, e o painel Admin. Uma tela que
-- ficar vazia ou parada em "Carregando" é uma consulta que ficou
-- para trás — me diga qual e eu conserto; não é preciso desfazer
-- tudo por causa de uma.
--
-- Os ROBÔS não são afetados: eles usam a chave de SERVIÇO, que passa
-- por cima de tudo isto.
-- ------------------------------------------------------------


-- ============================================================
-- DESFAZER — devolve exatamente o estado de antes
--
-- Lê a tabela gravada no passo 1 e regrava grant por grant. Não é um
-- GRANT SELECT em tudo: as tabelas que já eram fechadas por escolha
-- nossa — `perfis`, `convite`, as do CONVIAS, as do relatório —
-- continuam fechadas, porque elas não estão na lista.
-- ============================================================
-- DO $$
-- DECLARE g RECORD;
-- BEGIN
--   FOR g IN SELECT DISTINCT table_name, privilege_type FROM anon_grants_backup LOOP
--     EXECUTE format('GRANT %s ON %I TO anon', g.privilege_type, g.table_name);
--   END LOOP;
--   RAISE NOTICE 'devolvido';
-- END $$;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;
