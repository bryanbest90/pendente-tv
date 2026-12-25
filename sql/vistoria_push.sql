-- ═══════════════════════════════════════════════════════════════════
-- VISTORIA — notificação no celular do vistoriador ("estilo WhatsApp").
--
-- (Bryan, 25/12/2026: "no celular do vistoriador, aparecer uma
--  notificação estilo whatsapp quando sair uma vistoria nova".)
--
-- Rodar UMA vez no SQL Editor (pode rodar de novo). Depois, na nuvem:
--   bash nuvem/vistoria_push.sh
--
-- Duas tabelas, as duas FECHADAS para a conta logada (só as rotinas
-- abaixo e a chave de serviço do robô mexem nelas):
--   vistoria_push_chave  a chave PÚBLICA de envio (o robô publica; a
--                        particular nunca sai da máquina da nuvem)
--   vistoria_push        um registro por CELULAR que ativou a notificação
--
-- O "endereço" do celular (endpoint) é o que permite mandar notificação
-- para ele: por isso ninguém lê a tabela pelo site, nem a própria conta.
-- ═══════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS vistoria_push_chave (
  id        int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  publica   text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE vistoria_push_chave ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vistoria_push_chave FROM PUBLIC, anon, authenticated;
GRANT ALL ON vistoria_push_chave TO service_role;   -- o robô publica a chave

CREATE TABLE IF NOT EXISTS vistoria_push (
  endpoint     text PRIMARY KEY,
  p256dh       text NOT NULL,
  auth         text NOT NULL,
  user_id      uuid NOT NULL,
  nome         text,
  aparelho     text,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  ultimo_envio timestamptz,
  ultimo_erro  text
);
ALTER TABLE vistoria_push ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vistoria_push FROM PUBLIC, anon, authenticated;
GRANT ALL ON vistoria_push TO service_role;         -- o robô lê os celulares e tira os que sumiram

-- A chave pública, para o site assinar o celular. NULL = o robô ainda não publicou.
CREATE OR REPLACE FUNCTION vistoria_push_chave_publica() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN tem_vistoria() THEN (SELECT publica FROM vistoria_push_chave WHERE id = 1) END;
$$;
REVOKE ALL ON FUNCTION vistoria_push_chave_publica() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION vistoria_push_chave_publica() TO authenticated, service_role;

-- Liga a notificação NESTE celular para a conta que está logada nele.
-- Se o celular já estava no nome de outra conta (trocou de login), passa
-- para esta: quem recebe é quem está usando o aparelho.
CREATE OR REPLACE FUNCTION vistoria_push_ligar(p_endpoint text, p_p256dh text, p_auth text, p_aparelho text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_eu uuid := auth.uid(); v_nome text;
BEGIN
  IF v_eu IS NULL OR NOT tem_vistoria() THEN
    RAISE EXCEPTION 'esta conta não tem a caixinha Vistoria' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_endpoint, '') !~ '^https://' OR COALESCE(p_p256dh, '') = '' OR COALESCE(p_auth, '') = '' THEN
    RAISE EXCEPTION 'o celular não mandou os dados da notificação' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(NULLIF(btrim(p.nome), ''), p.email) INTO v_nome FROM perfis p WHERE p.id = v_eu;
  INSERT INTO vistoria_push (endpoint, p256dh, auth, user_id, nome, aparelho)
  VALUES (p_endpoint, p_p256dh, p_auth, v_eu, v_nome, left(p_aparelho, 200))
  ON CONFLICT (endpoint) DO UPDATE
    SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_id = EXCLUDED.user_id,
        nome = EXCLUDED.nome, aparelho = EXCLUDED.aparelho, ultimo_erro = NULL;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION vistoria_push_ligar(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION vistoria_push_ligar(text, text, text, text) TO authenticated;

-- Desliga NESTE celular. Só quem tem o endereço do aparelho (o próprio
-- aparelho) consegue chamar com ele; por isso basta estar logado.
CREATE OR REPLACE FUNCTION vistoria_push_desligar(p_endpoint text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sem login' USING ERRCODE = '42501'; END IF;
  DELETE FROM vistoria_push WHERE endpoint = p_endpoint;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION vistoria_push_desligar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION vistoria_push_desligar(text) TO authenticated;

COMMIT;

-- ── Conferência: as cinco linhas têm de terminar em "certo" ──
SELECT 'anônimo lê os celulares? ' || CASE WHEN has_table_privilege('anon', 'vistoria_push', 'SELECT') THEN 'SIM — ERRADO' ELSE 'não (certo)' END AS conferencia
UNION ALL SELECT 'conta logada lê os celulares direto? ' || CASE WHEN has_table_privilege('authenticated', 'vistoria_push', 'SELECT') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'conta logada lê a tabela da chave direto? ' || CASE WHEN has_table_privilege('authenticated', 'vistoria_push_chave', 'SELECT') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'anônimo liga notificação? ' || CASE WHEN has_function_privilege('anon', 'vistoria_push_ligar(text,text,text,text)', 'EXECUTE') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'anônimo pega a chave? ' || CASE WHEN has_function_privilege('anon', 'vistoria_push_chave_publica()', 'EXECUTE') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'chave publicada pelo robô: ' || CASE WHEN EXISTS (SELECT 1 FROM vistoria_push_chave) THEN 'sim' ELSE 'ainda não — rode na nuvem: bash nuvem/vistoria_push.sh' END
UNION ALL SELECT 'celulares com a notificação ativada: ' || (SELECT count(*) FROM vistoria_push);

-- Desfazer:
--   DROP FUNCTION IF EXISTS vistoria_push_ligar(text,text,text,text), vistoria_push_desligar(text), vistoria_push_chave_publica();
--   DROP TABLE IF EXISTS vistoria_push, vistoria_push_chave;
