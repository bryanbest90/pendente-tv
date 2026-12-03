-- ============================================================
-- QUEM VÊ A ABA CONVIAS
--
-- Roda uma vez, no SQL Editor. Acrescenta uma coluna e uma função;
-- não apaga nada e não mexe em nenhuma tela existente.
--
-- POR QUE NO BANCO E NÃO SÓ NA TELA: esconder a aba não impede
-- ninguém de chamar o banco direto com a chave que está dentro do
-- bundle do site. É a mesma razão da aba IDG, protegida pela
-- v_idg_seguro, e da Análise, protegida pela tem_analise().
--
-- O QUE ESTA PERMISSÃO ABRE, quando as próximas tarefas existirem:
-- os casos de CONVIAS, a linha do tempo de cada OS marcada, as fotos
-- dessas OS e a criação de etapas à mão. Hoje, sozinha, ela não abre
-- nada — é só a chave que as próximas portas vão usar.
--
-- "Só eu vejo, por enquanto." (Bryan, 02/12/2026)
-- ============================================================

-- ---------- 1. a permissão ----------
ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_convias BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN perfis.pode_convias IS
  'Pode ver a aba CONVIAS: casos, linha do tempo, fotos e etapas à mão.';


-- ---------- 2. a função que as políticas vão chamar ----------
-- SECURITY DEFINER porque ela precisa ler a `perfis` de quem chamou,
-- e a `perfis` tem RLS que só deixa a pessoa ver a própria linha —
-- dentro de uma política, essa leitura entraria em recursão.
-- STABLE porque o valor não muda no meio de uma consulta.
-- O `SET search_path = public` fecha a porta clássica de uma função
-- DEFINER: sem ele, quem controla o search_path escolhe qual tabela
-- `perfis` a função vai ler.
CREATE OR REPLACE FUNCTION tem_convias() RETURNS BOOLEAN
  LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT COALESCE((SELECT pode_convias FROM perfis WHERE id = auth.uid()), false);
$$;

-- O REVOKE vem antes do GRANT, e não é enfeite: o Supabase concede
-- EXECUTE a `anon` e `public` em toda função nova por DEFAULT
-- PRIVILEGES. Dar GRANT para `authenticated` não fecha nada — é o
-- REVOKE que fecha.
REVOKE ALL ON FUNCTION tem_convias() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION tem_convias() TO authenticated;


-- ---------- 3. quem é ----------
-- Tire os -- da linha abaixo, ponha o seu e-mail e rode junto.
-- UPDATE perfis SET pode_convias = true WHERE email = 'bmdeodato@gmail.com';


-- ============================================================
-- CONFERÊNCIA
-- O SQL Editor do Supabase mostra só o resultado da ÚLTIMA consulta
-- do bloco. Rode um bloco de cada vez.
-- ============================================================

-- (A) Tem de aparecer só você, com pode_convias = true.
SELECT email, nome, pode_convias FROM perfis WHERE pode_convias;

-- (B) A chave anônima não executa a função: tem de vir VAZIO.
-- SELECT grantee, privilege_type
--   FROM information_schema.role_routine_grants
--  WHERE routine_name = 'tem_convias' AND grantee IN ('anon','PUBLIC');


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP FUNCTION IF EXISTS tem_convias();
-- ALTER TABLE perfis DROP COLUMN IF EXISTS pode_convias;
