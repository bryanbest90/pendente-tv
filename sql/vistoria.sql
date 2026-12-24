-- ============================================================
-- VISTORIA DE VAZAMENTO — a telinha do vistoriador (24/12/2026)
--
-- (Bryan, 24/12/2026: "ao invés de enviar pelo whatsapp, um mini app que
--  o vistoriador loga e vê ele mesmo que tem um novo serviço e desse app
--  ele tira as fotos da vistoria ... e lá ele coloca além de observação,
--  se o serviço é resolvível por caminhão, carro ou moto".)
--
-- O que este arquivo faz, e só isto:
--   1. a caixinha `perfis.pode_vistoria` (quem é o vistoriador);
--   2. o ESTADO de cada vazamento na `vazamento_alerta`:
--        pendente  -> ninguém pegou
--        acatado   -> o vistoriador avisou que está indo
--        vistoriado-> tem resultado (é água / não é água / não achei nada)
--        fechado   -> saiu da lista do GEOCALL (quem marca é o robô)
--   3. as fotos da vistoria (tabela + pasta privada `vistoria-fotos`);
--   4. duas rotinas, que são o ÚNICO jeito de o site mudar o estado:
--        vistoria_acatar()   e   vistoria_concluir()
--
-- Quem LÊ: toda conta liberada (a mesma que vê o Pendente) — o escritório
-- precisa ver o que o vistoriador fez. Quem MUDA: quem tem a caixinha
-- Vistoria, ou é admin. O anônimo não lê nem muda. O robô (chave de
-- serviço) passa por cima, como sempre.
--
-- Rodar de novo é inofensivo. É uma transação só: falhando no meio,
-- nada fica aplicado. Precisa do sql/vazamento_alerta.sql já rodado.
--
-- Desfazer está no fim do arquivo, comentado.
-- ============================================================
BEGIN;

-- ---------- 1. a caixinha ----------
ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_vistoria boolean NOT NULL DEFAULT false;

-- "Esta conta faz vistoria?" — a caixinha, ou admin.
CREATE OR REPLACE FUNCTION tem_vistoria() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM perfis p
                  WHERE p.id = auth.uid() AND (p.pode_vistoria OR COALESCE(p.admin, false)));
$$;
REVOKE ALL ON FUNCTION tem_vistoria() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION tem_vistoria() TO authenticated, service_role;

-- ---------- 2. o estado ----------
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS acatado_em      timestamptz;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS acatado_por     uuid;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS acatado_nome    text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS vistoriado_em   timestamptz;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS vistoriado_por  uuid;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS vistoriado_nome text;
-- AGUA = é vazamento de água · NAO_AGUA = é outra coisa (esgoto…) · NADA = não achou nada no local
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS resultado       text;
-- com o que se resolve; só existe quando o resultado é AGUA. São as etiquetas do Pendente.
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS veiculo         text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS observacao      text;
-- a hora do pedido e a hora em que o prazo vence, como DATA (o `tempo_residual`
-- é o texto do instante em que o robô viu, e envelhece; com estas a tela conta sozinha)
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS competencia_em  timestamptz;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS prazo_em        timestamptz;
-- preenchido pelo robô quando o vazamento some da lista do GEOCALL (executado, cancelado…)
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS fechado_em      timestamptz;

ALTER TABLE vazamento_alerta DROP CONSTRAINT IF EXISTS vazamento_alerta_resultado_ok;
ALTER TABLE vazamento_alerta ADD  CONSTRAINT vazamento_alerta_resultado_ok
  CHECK (resultado IS NULL OR resultado IN ('AGUA', 'NAO_AGUA', 'NADA'));
ALTER TABLE vazamento_alerta DROP CONSTRAINT IF EXISTS vazamento_alerta_veiculo_ok;
ALTER TABLE vazamento_alerta ADD  CONSTRAINT vazamento_alerta_veiculo_ok
  CHECK (veiculo IS NULL OR (resultado = 'AGUA' AND veiculo IN ('CAMINHÃO', 'CARRO PEQUENO', 'MOTO')));

-- ---------- 3. as fotos ----------
CREATE TABLE IF NOT EXISTS vistoria_foto (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  numero_os    text NOT NULL,
  tss          text NOT NULL,
  caminho      text NOT NULL UNIQUE,            -- caminho dentro da pasta vistoria-fotos
  bytes        int,
  enviado_por  uuid DEFAULT auth.uid(),
  enviado_nome text,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (numero_os, tss) REFERENCES vazamento_alerta (numero_os, tss) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS vistoria_foto_os ON vistoria_foto (numero_os, tss);

ALTER TABLE vistoria_foto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vistoria_foto FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON vistoria_foto TO authenticated;
DROP POLICY IF EXISTS vistoria_foto_ler    ON vistoria_foto;
DROP POLICY IF EXISTS vistoria_foto_subir  ON vistoria_foto;
DROP POLICY IF EXISTS vistoria_foto_apagar ON vistoria_foto;
CREATE POLICY vistoria_foto_ler    ON vistoria_foto FOR SELECT TO authenticated USING ((SELECT conta_liberada()));
CREATE POLICY vistoria_foto_subir  ON vistoria_foto FOR INSERT TO authenticated WITH CHECK ((SELECT tem_vistoria()));
CREATE POLICY vistoria_foto_apagar ON vistoria_foto FOR DELETE TO authenticated USING ((SELECT tem_vistoria()));

-- A pasta é PRIVADA: a foto só abre por link assinado, pedido por quem está logado.
INSERT INTO storage.buckets (id, name, public) VALUES ('vistoria-fotos', 'vistoria-fotos', false)
ON CONFLICT (id) DO UPDATE SET public = false;
DROP POLICY IF EXISTS vistoria_fotos_ler    ON storage.objects;
DROP POLICY IF EXISTS vistoria_fotos_subir  ON storage.objects;
DROP POLICY IF EXISTS vistoria_fotos_apagar ON storage.objects;
CREATE POLICY vistoria_fotos_ler    ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'vistoria-fotos' AND (SELECT conta_liberada()));
CREATE POLICY vistoria_fotos_subir  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'vistoria-fotos' AND (SELECT tem_vistoria()));
CREATE POLICY vistoria_fotos_apagar ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'vistoria-fotos' AND (SELECT tem_vistoria()));

-- ---------- 4. as duas rotinas ----------
-- A conta logada NÃO tem UPDATE na vazamento_alerta: o estado só muda
-- por aqui, e cada rotina confere quem chama.

-- "Estou indo" (ou desfazer). Não mexe em vazamento já vistoriado.
CREATE OR REPLACE FUNCTION vistoria_acatar(p_os text, p_tss text, p_desfazer boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v vazamento_alerta;
BEGIN
  IF NOT tem_vistoria() THEN RAISE EXCEPTION 'esta conta não faz vistoria' USING ERRCODE = '42501'; END IF;
  UPDATE vazamento_alerta a SET
         acatado_em   = CASE WHEN p_desfazer THEN NULL ELSE now() END,
         acatado_por  = CASE WHEN p_desfazer THEN NULL ELSE auth.uid() END,
         acatado_nome = CASE WHEN p_desfazer THEN NULL ELSE (SELECT nome FROM perfis WHERE id = auth.uid()) END
   WHERE a.numero_os = p_os AND a.tss = p_tss AND a.vistoriado_em IS NULL
  RETURNING a.* INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'vazamento não encontrado, ou já vistoriado' USING ERRCODE = 'P0002'; END IF;
  RETURN to_jsonb(v);
END $$;

-- Concluir a vistoria. Exige o resultado; sendo água, exige o veículo;
-- e exige ao menos UMA foto já enviada. Pode ser chamada de novo para
-- corrigir (grava por cima).
CREATE OR REPLACE FUNCTION vistoria_concluir(p_os text, p_tss text, p_resultado text, p_veiculo text, p_observacao text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v vazamento_alerta; v_veic text := NULLIF(btrim(COALESCE(p_veiculo, '')), '');
BEGIN
  IF NOT tem_vistoria() THEN RAISE EXCEPTION 'esta conta não faz vistoria' USING ERRCODE = '42501'; END IF;
  IF p_resultado IS NULL OR p_resultado NOT IN ('AGUA', 'NAO_AGUA', 'NADA') THEN
    RAISE EXCEPTION 'escolha o resultado da vistoria' USING ERRCODE = '22023'; END IF;
  IF p_resultado = 'AGUA' AND (v_veic IS NULL OR v_veic NOT IN ('CAMINHÃO', 'CARRO PEQUENO', 'MOTO')) THEN
    RAISE EXCEPTION 'sendo vazamento de água, diga se é caminhão, carro ou moto' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM vistoria_foto f WHERE f.numero_os = p_os AND f.tss = p_tss) THEN
    RAISE EXCEPTION 'envie ao menos uma foto antes de concluir' USING ERRCODE = '22023'; END IF;
  UPDATE vazamento_alerta a SET
         resultado       = p_resultado,
         veiculo         = CASE WHEN p_resultado = 'AGUA' THEN v_veic END,
         observacao      = NULLIF(btrim(COALESCE(p_observacao, '')), ''),
         vistoriado_em   = now(),
         vistoriado_por  = auth.uid(),
         vistoriado_nome = (SELECT nome FROM perfis WHERE id = auth.uid()),
         acatado_em      = COALESCE(a.acatado_em, now()),
         acatado_por     = COALESCE(a.acatado_por, auth.uid()),
         acatado_nome    = COALESCE(a.acatado_nome, (SELECT nome FROM perfis WHERE id = auth.uid()))
   WHERE a.numero_os = p_os AND a.tss = p_tss
  RETURNING a.* INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'vazamento não encontrado' USING ERRCODE = 'P0002'; END IF;
  RETURN to_jsonb(v);
END $$;

REVOKE ALL ON FUNCTION vistoria_acatar(text, text, boolean), vistoria_concluir(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION vistoria_acatar(text, text, boolean), vistoria_concluir(text, text, text, text, text) TO authenticated, service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- ── Conferência (só lê) ──────────────────────────────────────
SELECT 'caixinha pode_vistoria existe? ' || CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
         WHERE table_name = 'perfis' AND column_name = 'pode_vistoria') THEN 'sim (certo)' ELSE 'NÃO — ERRADO' END AS conferencia
UNION ALL SELECT 'colunas de estado na vazamento_alerta: ' || count(*)::text || ' de 12'
  FROM information_schema.columns WHERE table_name = 'vazamento_alerta'
   AND column_name IN ('acatado_em','acatado_por','acatado_nome','vistoriado_em','vistoriado_por','vistoriado_nome','resultado','veiculo','observacao','fechado_em','competencia_em','prazo_em')
UNION ALL SELECT 'anônimo chama vistoria_concluir? ' || CASE WHEN has_function_privilege('anon', 'vistoria_concluir(text,text,text,text,text)', 'EXECUTE') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'anônimo chama vistoria_acatar? '   || CASE WHEN has_function_privilege('anon', 'vistoria_acatar(text,text,boolean)', 'EXECUTE') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'conta logada muda a vazamento_alerta direto? ' || CASE WHEN has_table_privilege('authenticated', 'vazamento_alerta', 'UPDATE') THEN 'SIM — ERRADO' ELSE 'não, só pelas rotinas (certo)' END
UNION ALL SELECT 'anônimo lê as fotos da vistoria? ' || CASE WHEN has_table_privilege('anon', 'vistoria_foto', 'SELECT') THEN 'SIM — ERRADO' ELSE 'não (certo)' END
UNION ALL SELECT 'pasta vistoria-fotos é privada? ' || COALESCE((SELECT CASE WHEN public THEN 'NÃO — ERRADO' ELSE 'sim (certo)' END FROM storage.buckets WHERE id = 'vistoria-fotos'), 'NÃO EXISTE — ERRADO')
UNION ALL SELECT 'contas com a caixinha Vistoria: ' || count(*)::text FROM perfis WHERE pode_vistoria;

-- ── Desfazer tudo ────────────────────────────────────────────
-- (as fotos já enviadas ficam na pasta; apagar a pasta é pelo painel do Supabase)
--   DROP FUNCTION IF EXISTS vistoria_concluir(text,text,text,text,text);
--   DROP FUNCTION IF EXISTS vistoria_acatar(text,text,boolean);
--   DROP TABLE IF EXISTS vistoria_foto;
--   DROP POLICY IF EXISTS vistoria_fotos_ler ON storage.objects;
--   DROP POLICY IF EXISTS vistoria_fotos_subir ON storage.objects;
--   DROP POLICY IF EXISTS vistoria_fotos_apagar ON storage.objects;
--   ALTER TABLE vazamento_alerta DROP COLUMN IF EXISTS acatado_em, DROP COLUMN IF EXISTS acatado_por, DROP COLUMN IF EXISTS acatado_nome,
--     DROP COLUMN IF EXISTS vistoriado_em, DROP COLUMN IF EXISTS vistoriado_por, DROP COLUMN IF EXISTS vistoriado_nome,
--     DROP COLUMN IF EXISTS resultado, DROP COLUMN IF EXISTS veiculo, DROP COLUMN IF EXISTS observacao, DROP COLUMN IF EXISTS fechado_em,
--     DROP COLUMN IF EXISTS competencia_em, DROP COLUMN IF EXISTS prazo_em;
--   DROP FUNCTION IF EXISTS tem_vistoria();
--   ALTER TABLE perfis DROP COLUMN IF EXISTS pode_vistoria;
--   NOTIFY pgrst, 'reload schema';
