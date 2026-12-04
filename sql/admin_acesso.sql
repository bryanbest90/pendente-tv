-- ============================================================
-- PAINEL ADMIN — quem entra, e quem vê o quê
--
-- Rode DEPOIS do sql/producao.sql (que criou a `perfis`).
--
-- O QUE ISTO RESOLVE
-- Hoje dar acesso a alguém é entrar no painel do Supabase, criar o
-- usuário e rodar um UPDATE na mão em `perfis`. Funciona para uma
-- pessoa por mês; não funciona para uma equipe.
--   "Preciso de um painel admin, principalmente para criar logins e
--    nele poder selecionar qual login consegue enxergar o que."
--   (Bryan, 04/12/2026)
--
-- COMO O LOGIN NASCE, e por que não é o admin que digita a senha:
-- criar usuário pelo Supabase exige a chave de SERVIÇO, e ela não
-- pode estar dentro do site — o site roda no navegador de quem abrir
-- a página. Então o caminho é o contrário: o admin AUTORIZA um
-- e-mail (com as permissões já marcadas) e a pessoa entra no site,
-- escolhe a própria senha e já cai com tudo liberado.
--   (Bryan, 04/12/2026: "você autoriza o e-mail, a pessoa cria a
--    senha")
-- De quebra, ninguém da empresa precisa saber a senha de ninguém.
--
-- ⚠ UMA COISA TEM DE SER MUDADA NO PAINEL DO SUPABASE, e sem ela o
-- primeiro acesso trava no último passo: em
-- Authentication → Sign In / Providers → Email, DESLIGUE
-- "Confirm email". O próprio sql/producao.sql já avisava que o
-- e-mail de confirmação "nunca chega" neste projeto — ligado, a
-- pessoa cria a senha e fica esperando um e-mail que não vem.
-- Desligar não abre brecha: quem se cadastra sem convite entra sem
-- permissão NENHUMA, e continua sem ver nada.
-- ============================================================

-- ------------------------------------------------------------
-- 1. A permissão de admin
--
-- `eh_admin()` é SECURITY DEFINER pelo mesmo motivo do
-- `tem_convias()`: ela é usada DENTRO das políticas da própria
-- `perfis`, e uma função que lê a tabela respeitando a RLS da tabela
-- entraria em recursão. Rodando como dona, ela passa por baixo e a
-- política decide uma vez só.
-- ------------------------------------------------------------
ALTER TABLE perfis ADD COLUMN IF NOT EXISTS admin BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN perfis.admin IS
  'Vê a aba Admin: lista todo mundo, muda permissão e autoriza e-mail novo.';

CREATE OR REPLACE FUNCTION eh_admin() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT admin FROM perfis WHERE id = auth.uid()), false);
$$;
REVOKE ALL ON FUNCTION eh_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION eh_admin() TO authenticated, service_role;

-- O PRIMEIRO ADMIN TEM DE SER DADO AQUI: ninguém se promove sozinho,
-- então sem isto a aba Admin não teria como ser aberta pela primeira
-- vez.
UPDATE perfis SET admin = true WHERE lower(email) = 'bmdeodato@gmail.com';

/* E SE ESSE E-MAIL NÃO FOR O DA CONTA, o UPDATE acima não acha
   ninguém e o arquivo roda inteiro, sem erro, deixando o sistema sem
   admin nenhum — a aba simplesmente não aparece e não há pista do
   porquê. Foi o que aconteceu na primeira vez (04/12/2026).
   Então: não havendo admin nenhum depois do UPDATE, promove a conta
   MAIS ANTIGA, que é a de quem montou o sistema. Só dispara quando o
   painel ficaria inutilizável, e avisa quem foi. */
DO $$
DECLARE quem TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM perfis WHERE admin) THEN
    UPDATE perfis SET admin = true
     WHERE id = (SELECT id FROM perfis ORDER BY criado_em, email LIMIT 1)
    RETURNING email INTO quem;
    RAISE NOTICE 'Nenhum admin existia; promovi a conta mais antiga: %', quem;
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. O admin enxerga e edita todo mundo
--
-- A política de ler o próprio perfil CONTINUA, e é ela que faz o site
-- funcionar para quem não é admin. A de admin é somada, não trocada.
--
-- Não existe política de INSERT: linha de `perfis` nasce pelo gatilho
-- do usuário novo, e mais nada. Admin que pudesse inserir linha
-- poderia inventar perfil para um id que não é de ninguém.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS perfis_admin_ler   ON perfis;
DROP POLICY IF EXISTS perfis_admin_mudar ON perfis;
CREATE POLICY perfis_admin_ler ON perfis
  FOR SELECT TO authenticated USING (eh_admin());
CREATE POLICY perfis_admin_mudar ON perfis
  FOR UPDATE TO authenticated USING (eh_admin()) WITH CHECK (eh_admin());

/* O ÚLTIMO ADMIN NÃO PODE SE DESLIGAR, e isto não é zelo exagerado:
   a aba Admin é o único lugar que dá permissão, e dar permissão é o
   único jeito de voltar a ter admin. Zerando a lista, o conserto
   seria no painel do Supabase na mão — justamente o trabalho que
   este arquivo veio tirar. */
CREATE OR REPLACE FUNCTION perfis_guarda_ultimo_admin() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.admin AND NOT NEW.admin
     AND (SELECT count(*) FROM perfis WHERE admin) <= 1 THEN
    RAISE EXCEPTION 'não dá para tirar o último admin — promova outra pessoa antes';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_perfis_ultimo_admin ON perfis;
CREATE TRIGGER trg_perfis_ultimo_admin
  BEFORE UPDATE ON perfis
  FOR EACH ROW EXECUTE FUNCTION perfis_guarda_ultimo_admin();


-- ------------------------------------------------------------
-- 2b. Carteira, Etiquetas e Mapa passam a ter permissão
--
-- Elas eram abertas a todo mundo porque o site inteiro era aberto.
-- Com o login na frente e o cadastro livre, conta nova caía vendo as
-- quatro abas, e o combinado era outro:
--   "enxergará apenas a aba pendente" (Bryan, 04/12/2026)
-- A Pendente continua sendo a única que todo mundo vê.
--
-- ⚠ O UPDATE MARCA TRUE PARA QUEM JÁ ESTAVA USANDO O SITE, e isso
-- não é detalhe: sem ele, todo mundo perderia três abas no instante
-- em que este arquivo rodasse. Permissão nova fecha para quem vem
-- depois, nunca para quem já estava dentro.
--
-- QUEM É "JÁ ESTAVA USANDO": quem tem ALGUMA outra permissão marcada.
-- A primeira versão daqui usava a hora do cadastro (`criado_em <
-- now() - 2 min`), e isso estava errado para o dia em que o arquivo
-- ia mesmo rodar: a conta de teste do Rogério foi criada HOJE, horas
-- atrás, e entraria na faixa — recebendo de presente justamente as
-- três abas que o Bryan reclamou de ver ("ele ainda enxerga mais que
-- somente a aba pendente", 04/12/2026). Relógio não sabe quem é
-- usuário; permissão sabe.
--
-- Conta antiga que não tinha permissão nenhuma fica sem as três, e
-- isso é o certo: ela nunca foi liberada para nada. A conferência (E)
-- no fim lista quem ficou de fora, para não haver surpresa — são dois
-- cliques na aba Admin.
-- ------------------------------------------------------------
ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_carteira  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_etiquetas BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_mapa      BOOLEAN NOT NULL DEFAULT false;
UPDATE perfis SET pode_carteira = true, pode_etiquetas = true, pode_mapa = true
 WHERE pode_producao OR pode_importar OR pode_cadastro
    OR pode_idg OR pode_analise OR analise_admin OR pode_convias OR admin;

-- ------------------------------------------------------------
-- 3. Os convites
--
-- Uma linha por e-mail autorizado, com as permissões já escolhidas.
-- É o que transforma "a pessoa se cadastrou" em "a pessoa entrou
-- vendo o que devia".
--
-- O E-MAIL FICA EM MINÚSCULAS, sempre. Quem digita o convite escreve
-- de um jeito e quem se cadastra escreve de outro, e aí o convite não
-- casa — a pessoa entra sem permissão nenhuma e ninguém entende por
-- quê. A coluna é gerada em minúsculas na entrada, e a busca também.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convite (
  email           TEXT PRIMARY KEY,
  nome            TEXT,
  pode_carteira   BOOLEAN NOT NULL DEFAULT false,
  pode_etiquetas  BOOLEAN NOT NULL DEFAULT false,
  pode_mapa       BOOLEAN NOT NULL DEFAULT false,
  pode_producao   BOOLEAN NOT NULL DEFAULT false,
  pode_importar   BOOLEAN NOT NULL DEFAULT false,
  pode_cadastro   BOOLEAN NOT NULL DEFAULT false,
  pode_idg        BOOLEAN NOT NULL DEFAULT false,
  pode_analise    BOOLEAN NOT NULL DEFAULT false,
  analise_admin   BOOLEAN NOT NULL DEFAULT false,
  pode_convias    BOOLEAN NOT NULL DEFAULT false,
  admin           BOOLEAN NOT NULL DEFAULT false,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_por_nome TEXT,
  usado_em        TIMESTAMPTZ,
  CONSTRAINT convite_email_minusculo CHECK (email = lower(btrim(email)))
);

ALTER TABLE convite ADD COLUMN IF NOT EXISTS pode_carteira  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE convite ADD COLUMN IF NOT EXISTS pode_etiquetas BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE convite ADD COLUMN IF NOT EXISTS pode_mapa      BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE convite ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS convite_admin ON convite;
CREATE POLICY convite_admin ON convite
  FOR ALL TO authenticated USING (eh_admin()) WITH CHECK (eh_admin());
REVOKE ALL ON convite FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON convite TO authenticated;


-- ------------------------------------------------------------
-- 4. O gatilho do usuário novo passa a olhar o convite
--
-- Substitui a função do sql/producao.sql. O que ela fazia continua
-- valendo: usuário sem convite entra com TUDO falso, vendo nada. O
-- que muda é que, havendo convite para aquele e-mail, as permissões
-- dele já entram na linha — e o convite fica marcado como usado, para
-- a lista de pendentes dizer a verdade.
--
-- ⚠ O USUÁRIO SEM CONVITE NÃO É RECUSADO, de propósito. Recusar
-- significaria levantar erro aqui dentro, e isso desfaz a criação do
-- usuário — inclusive a feita pelo painel do Supabase, que é como
-- todas as contas de hoje nasceram. Quebrar o caminho antigo para
-- fechar uma porta que já não dá em lugar nenhum (sem permissão não
-- se vê nada) seria mau negócio. A aba Admin mostra essas contas
-- numa lista à parte.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION criar_perfil_novo_usuario()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c convite%ROWTYPE;
BEGIN
  SELECT * INTO c FROM convite WHERE email = lower(btrim(NEW.email));

  INSERT INTO perfis (id, email, nome, pode_carteira, pode_etiquetas, pode_mapa,
                      pode_producao, pode_importar, pode_cadastro,
                      pode_idg, pode_analise, analise_admin, pode_convias, admin)
  VALUES (NEW.id, NEW.email, c.nome,
          COALESCE(c.pode_carteira,false), COALESCE(c.pode_etiquetas,false),
          COALESCE(c.pode_mapa,false),
          COALESCE(c.pode_producao,false), COALESCE(c.pode_importar,false),
          COALESCE(c.pode_cadastro,false),  COALESCE(c.pode_idg,false),
          COALESCE(c.pode_analise,false),   COALESCE(c.analise_admin,false),
          COALESCE(c.pode_convias,false),   COALESCE(c.admin,false))
  ON CONFLICT (id) DO NOTHING;

  IF c.email IS NOT NULL THEN
    UPDATE convite SET usado_em = now() WHERE email = c.email;
  END IF;
  RETURN NEW;
END $$;


-- ============================================================
-- CONFERÊNCIA — uma de cada vez
-- ============================================================

-- (A) QUEM É ADMIN HOJE. É a única conferência ligada, e de
--     propósito: o SQL Editor mostra só o resultado do último
--     comando, e esta é a pergunta que decide se a aba vai aparecer.
--     Tem de haver pelo menos um `admin = true`, e ele tem de ser o
--     SEU e-mail de login — se não for, marque o certo:
--       UPDATE perfis SET admin = true WHERE email = 'o-seu@email';
SELECT email, nome, admin, pode_carteira, pode_etiquetas, pode_mapa,
       pode_producao, pode_idg, pode_analise, pode_convias
  FROM perfis ORDER BY admin DESC, email;

-- (B) O último admin está protegido: esta linha tem de DAR ERRO
--     enquanto houver um só.
-- UPDATE perfis SET admin = false WHERE email = 'bmdeodato@gmail.com';

-- (C) O convite aplica as permissões no primeiro acesso. Monte um
--     caso de mentira e desfaça:
-- BEGIN;
--   INSERT INTO convite (email, nome, pode_producao, pode_convias)
--   VALUES ('teste@exemplo.com', 'Teste', true, true);
--   INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'TESTE@exemplo.com');
--   SELECT email, pode_producao, pode_convias, pode_idg FROM perfis
--    WHERE email ILIKE 'teste@exemplo.com';     -- producao e convias TRUE, idg FALSE
--   SELECT email, usado_em IS NOT NULL AS usado FROM convite WHERE email='teste@exemplo.com';
-- ROLLBACK;

-- (E) Quem NÃO ganhou Carteira/Etiquetas/Mapa no 2b — contas que não
--     tinham permissão nenhuma. A conta de teste tem de estar aqui; se
--     aparecer alguém que usa o site de verdade, libere pela aba Admin.
--     (A conferência (A), que já roda acima, mostra isso por pessoa.)
-- SELECT email, nome, criado_em FROM perfis
--  WHERE NOT (pode_carteira OR pode_etiquetas OR pode_mapa) ORDER BY criado_em;

-- (D) Quem entrou sem convite nenhum (contas antigas, ou alguém que
--     se cadastrou por conta própria). Nenhuma delas vê nada.
-- SELECT p.email, p.criado_em FROM perfis p
--  WHERE NOT EXISTS (SELECT 1 FROM convite c WHERE c.email = lower(p.email))
--  ORDER BY p.criado_em DESC;


-- ============================================================
-- DESFAZER
-- ============================================================
-- A aba some do site e tudo volta a ser pelo painel do Supabase.
-- DROP TRIGGER IF EXISTS trg_perfis_ultimo_admin ON perfis;
-- DROP FUNCTION IF EXISTS perfis_guarda_ultimo_admin();
-- DROP POLICY IF EXISTS perfis_admin_ler ON perfis;
-- DROP POLICY IF EXISTS perfis_admin_mudar ON perfis;
-- DROP TABLE IF EXISTS convite;
-- DROP FUNCTION IF EXISTS eh_admin();
-- ALTER TABLE perfis DROP COLUMN IF EXISTS admin;
