-- ============================================================
-- CONFERÊNCIA DA AUDITORIA DE 08/12/2026 — SÓ LEITURA
-- ============================================================
-- Nada aqui altera o banco: são quatro SELECTs, para rodar um de
-- cada vez no SQL Editor e colar o resultado de volta.
--
-- Existem porque eu só enxergo o banco de fora, com a chave pública
-- do site. De fora dá para provar o que o ANÔNIMO alcança (foi assim
-- que achei as duas views de coordenada abertas), mas não dá para
-- ver o que uma CONTA LOGADA alcança — e com o cadastro aberto desde
-- 04/12, "conta logada" é qualquer pessoa que criar uma.


-- ── 1. O que quem NÃO tem login consegue ler ou gravar ─────────
-- ESPERADO, depois de rodar o fechar_views_exec.sql: só a
-- pendente_meta (é ela que o site lê antes do login, para saber a
-- hora da carteira). Qualquer outra linha é porta aberta.
SELECT table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS pode
  FROM information_schema.role_table_grants
 WHERE grantee = 'anon' AND table_schema = 'public'
 GROUP BY table_name
 ORDER BY table_name;


-- ── 2. Funções que quem NÃO tem login consegue chamar ──────────
-- Eu não testei isto de fora de propósito: chamar uma função para
-- ver se ela responde pode ser justamente apagar dado.
-- A coluna que importa é `roda_como_dono`: função com `true` passa
-- por cima de todas as travas das tabelas. O ideal é esta lista vir
-- vazia, ou só com funções que conferem a pessoa por dentro.
SELECT p.proname                         AS funcao,
       pg_get_function_identity_arguments(p.oid) AS argumentos,
       p.prosecdef                       AS roda_como_dono
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND has_function_privilege('anon', p.oid, 'EXECUTE')
 ORDER BY p.prosecdef DESC, p.proname;


-- ── 3. Tabelas em que QUALQUER conta logada lê ou grava ────────
-- É a pergunta que ficou aberta em 07/12: as caixinhas do Admin
-- decidem o que a pessoa VÊ na tela, mas quem decide o que ela
-- alcança no banco é a política de cada tabela. `regra = true` com
-- `para_quem` contendo authenticated quer dizer "toda conta nova".
-- O `roles` está aqui porque sem ele a conferência engana (07/12).
SELECT tablename  AS tabela,
       policyname AS politica,
       cmd        AS acao,
       roles      AS para_quem,
       qual       AS regra_ler,
       with_check AS regra_gravar
  FROM pg_policies
 WHERE schemaname = 'public'
   AND 'authenticated' = ANY(roles)
   AND (qual = 'true' OR with_check = 'true')
 ORDER BY (cmd <> 'SELECT') DESC, tablename, policyname;


-- ── 4. A carteira está inteira agora? ──────────────────────────
-- O site passou a comparar estes dois números a cada leitura e a
-- avisar quando não batem. `falta` tem de ser 0. Se der diferente
-- de 0 FORA de uma rodada do robô (ele roda de hora em hora, perto
-- do minuto 54), aí é defeito e não a troca em andamento.
SELECT (SELECT count(*)    FROM pendente_os)               AS linhas_na_carteira,
       (SELECT total_rows  FROM pendente_meta WHERE id = 1) AS total_anunciado,
       (SELECT total_rows  FROM pendente_meta WHERE id = 1)
         - (SELECT count(*) FROM pendente_os)              AS falta,
       (SELECT updated_at  FROM pendente_meta WHERE id = 1) AS gravado_em;
