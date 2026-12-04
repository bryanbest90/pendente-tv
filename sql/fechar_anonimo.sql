-- ============================================================
-- FECHAR O ANÔNIMO — a porta dos DADOS, não a da tela
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO, e com tempo. Este
-- arquivo é o único do projeto que pode fazer uma tela parar de
-- carregar. O DESFAZER está no fim e devolve tudo em um comando.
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
-- 1. O que o anônimo alcança hoje
--
-- RODE SÓ ISTO PRIMEIRO, e guarde o resultado: é a sua lista de
-- volta se algo parar. O desfazer do fim regrava tudo, mas saber o
-- que havia antes vale mais que confiar num comando.
-- ------------------------------------------------------------
SELECT table_name, string_agg(privilege_type, ',' ORDER BY privilege_type) AS hoje
  FROM information_schema.role_table_grants
 WHERE grantee = 'anon' AND table_schema = 'public'
 GROUP BY table_name ORDER BY table_name;


-- ------------------------------------------------------------
-- 2. Fechar
--
-- Descomente o bloco inteiro e rode. Ele tira o acesso do anônimo a
-- TUDO no schema public e devolve só a `pendente_meta`.
--
-- O `ALTER DEFAULT PRIVILEGES` é a parte que se esquece: sem ele, a
-- próxima tabela ou view criada nasce aberta para o anônimo de novo,
-- porque é esse o padrão do Supabase — e aí o buraco volta sozinho,
-- num arquivo de SQL que ninguém vai relacionar com este.
-- ------------------------------------------------------------
-- REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon;
-- REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
-- REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;
--
-- A exceção, explicada no cabeçalho:
-- GRANT SELECT ON pendente_meta TO anon;


-- ------------------------------------------------------------
-- 3. Conferir que fechou
--
-- A primeira tem de devolver SÓ a pendente_meta. A segunda é a
-- prova de fora: copie o comando e rode num terminal — ele usa a
-- chave anônima, como um estranho usaria.
-- ------------------------------------------------------------
-- SELECT table_name FROM information_schema.role_table_grants
--  WHERE grantee='anon' AND table_schema='public' ORDER BY 1;

--   curl -s 'https://iggnfikqbdgrvfshxhul.supabase.co/rest/v1/pendente_os?select=dados&limit=1' \
--     -H "apikey: <a chave anônima, que está no src/supabase.js>"
--   → tem de responder 401/permission denied, e não uma linha de dado.


-- ------------------------------------------------------------
-- 4. E DEPOIS: ABRA O SITE E PASSE EM TODAS AS ABAS.
--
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
-- DESFAZER — devolve o estado de antes, em um comando
-- ============================================================
-- GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;
--
-- ⚠ Isto devolve SELECT a tudo. As tabelas que já eram fechadas por
-- escolha nossa — `perfis`, `convite`, as do CONVIAS, as do
-- relatório — têm de ser fechadas de novo rodando os arquivos delas:
-- convias_acesso.sql, convias_casos.sql, convias_etapa.sql,
-- convias_foto.sql, convias_coleta.sql, convias_relatorio.sql e
-- admin_acesso.sql. Por isso a conferência (1) lá em cima vale: com
-- a lista do que estava aberto, dá para devolver só o que era.
