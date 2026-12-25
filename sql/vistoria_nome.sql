-- ════════════════════════════════════════════════════════════════
-- VISTORIA — o nome do vistoriador nunca fica em branco (25/12/2026)
--
-- O cartão mostrava "Vistoriador: —": as rotinas copiam `perfis.nome`,
-- e conta criada sem convite não tem nome. Aqui um gatilho preenche o
-- nome que faltar (o nome da conta; sem ele, o começo do e-mail), e as
-- vistorias já feitas são acertadas. Não mexe nas rotinas: vale com ou
-- sem o `vistoria_trava.sql`. Rodar de novo não faz mal.
-- Para aparecer o nome por extenso: preencher `perfis.nome` da conta.
-- ════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION vistoria_nome_de(p_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT upper(COALESCE(NULLIF(btrim(nome), ''), NULLIF(split_part(email, '@', 1), '')))
    FROM perfis WHERE id = p_id
$$;
REVOKE ALL ON FUNCTION vistoria_nome_de(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION vistoria_nome_de(uuid) TO service_role;

CREATE OR REPLACE FUNCTION vistoria_nome_preencher() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.acatado_por IS NOT NULL AND NULLIF(btrim(COALESCE(NEW.acatado_nome, '')), '') IS NULL THEN
    NEW.acatado_nome := vistoria_nome_de(NEW.acatado_por);
  END IF;
  IF NEW.vistoriado_por IS NOT NULL AND NULLIF(btrim(COALESCE(NEW.vistoriado_nome, '')), '') IS NULL THEN
    NEW.vistoriado_nome := vistoria_nome_de(NEW.vistoriado_por);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION vistoria_nome_preencher() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_vistoria_nome ON vazamento_alerta;
CREATE TRIGGER trg_vistoria_nome BEFORE UPDATE ON vazamento_alerta
  FOR EACH ROW EXECUTE FUNCTION vistoria_nome_preencher();

-- as que já estão sem nome (o gatilho preenche ao tocar na linha)
UPDATE vazamento_alerta SET numero_os = numero_os
 WHERE (acatado_por IS NOT NULL AND NULLIF(btrim(COALESCE(acatado_nome, '')), '') IS NULL)
    OR (vistoriado_por IS NOT NULL AND NULLIF(btrim(COALESCE(vistoriado_nome, '')), '') IS NULL);

COMMIT;

-- CONFERÊNCIA: as duas primeiras linhas têm de dar 0.
SELECT 'vistoriados sem nome (tem de ser 0)' AS o_que, count(*)::text AS valor
  FROM vazamento_alerta WHERE vistoriado_por IS NOT NULL AND NULLIF(btrim(COALESCE(vistoriado_nome, '')), '') IS NULL
UNION ALL
SELECT 'acatados sem nome (tem de ser 0)', count(*)::text
  FROM vazamento_alerta WHERE acatado_por IS NOT NULL AND NULLIF(btrim(COALESCE(acatado_nome, '')), '') IS NULL
UNION ALL
SELECT 'OS ' || numero_os || ' vistoriada por', vistoriado_nome
  FROM vazamento_alerta WHERE vistoriado_em IS NOT NULL;
