-- ════════════════════════════════════════════════════════════════
-- CADASTRO — o nome digitado na criação da conta vai para o perfil
-- (27/12/2026)
--
-- (Bryan: "um registro simples, nome, email e confirmar senha".) A
-- tela de criar conta passou a pedir o NOME. O site o manda junto com
-- o cadastro, e ele fica guardado na conta (auth.users); este arquivo
-- o copia para `perfis.nome`, que é o que o Admin, a vistoria e as
-- notas mostram.
--
-- UM GATILHO NA `perfis`, e não mexer na função que cria o perfil
-- (`criar_perfil_novo_usuario`) — o mesmo motivo do mapa_padrao.sql:
-- reescrevê-la pelo arquivo do repositório é apostar que o banco tem
-- a mesma versão. O gatilho só PREENCHE NOME VAZIO: o nome que veio do
-- convite, ou que alguém acertou à mão, não é trocado.
--
-- Rodar de novo não faz mal. Para desfazer:
--   DROP TRIGGER IF EXISTS trg_perfis_nome_do_cadastro ON perfis;
-- ════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION perfil_nome_do_cadastro() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n text;
BEGIN
  IF NULLIF(btrim(COALESCE(NEW.nome, '')), '') IS NULL THEN
    SELECT NULLIF(btrim(regexp_replace(left(raw_user_meta_data->>'nome', 80), '\s+', ' ', 'g')), '')
      INTO n FROM auth.users WHERE id = NEW.id;
    IF n IS NOT NULL THEN NEW.nome := n; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION perfil_nome_do_cadastro() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_perfis_nome_do_cadastro ON perfis;
CREATE TRIGGER trg_perfis_nome_do_cadastro BEFORE INSERT ON perfis
  FOR EACH ROW EXECUTE FUNCTION perfil_nome_do_cadastro();

-- as contas que já existem e têm o nome guardado na conta mas não no perfil
UPDATE perfis p
   SET nome = NULLIF(btrim(regexp_replace(left(u.raw_user_meta_data->>'nome', 80), '\s+', ' ', 'g')), '')
  FROM auth.users u
 WHERE u.id = p.id
   AND NULLIF(btrim(COALESCE(p.nome, '')), '') IS NULL
   AND NULLIF(btrim(COALESCE(u.raw_user_meta_data->>'nome', '')), '') IS NOT NULL;

COMMIT;

-- CONFERÊNCIA: a primeira linha tem de dizer "sim". Depois, as contas:
-- quem está "sem nome" foi criado antes de a tela pedir o nome.
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_perfis_nome_do_cadastro'
                           AND tgrelid = 'public.perfis'::regclass)
            THEN 'sim' ELSE 'NÃO — o gatilho não foi criado' END AS conta_nova_nasce_com_nome,
       p.email, COALESCE(NULLIF(btrim(p.nome), ''), '— sem nome —') AS nome,
       CASE WHEN u.email_confirmed_at IS NULL THEN 'NÃO confirmou o e-mail' ELSE 'confirmado' END AS email_confirmado
  FROM perfis p LEFT JOIN auth.users u ON u.id = p.id
 ORDER BY p.criado_em DESC NULLS LAST;
