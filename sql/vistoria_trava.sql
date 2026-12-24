-- ════════════════════════════════════════════════════════════════
--  VISTORIA — DOIS VISTORIADORES NÃO PEGAM O MESMO SERVIÇO
--  (Bryan, 24/12/2026: "o que podemos fazer para dois vistoriadores
--   não pegarem o mesmo serviço?")
--
--  Rode DEPOIS do sql/vistoria.sql. Pode rodar de novo sem medo.
--
--  O que estava frouxo: o "Estou indo" do segundo vistoriador passava
--  por cima do primeiro, calado — o serviço trocava de dono e os dois
--  iam ao mesmo endereço. E qualquer um desfazia ou concluía o serviço
--  do outro.
--
--  O que passa a valer, e quem manda é o BANCO (a tela só mostra):
--   · QUEM TOCA PRIMEIRO FICA. O segundo recebe "FULANO já pegou este
--     serviço". Os dois toques no mesmo segundo: o banco atende um de
--     cada vez, e o segundo já encontra o serviço com dono.
--   · SÓ QUEM PEGOU SOLTA ("não vou mais") — ou um administrador, para
--     o caso de o vistoriador pegar e sumir.
--   · SÓ QUEM PEGOU CONCLUI. Serviço que ninguém pegou pode ser
--     concluído direto (fica no nome de quem concluiu). Corrigir uma
--     vistoria pronta: quem a fez, ou um administrador.
-- ════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION vistoria_acatar(p_os text, p_tss text, p_desfazer boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v vazamento_alerta; v_adm boolean; v_eu uuid := auth.uid();
BEGIN
  IF NOT tem_vistoria() THEN RAISE EXCEPTION 'esta conta não faz vistoria' USING ERRCODE = '42501'; END IF;
  v_adm := COALESCE((SELECT admin FROM perfis WHERE id = v_eu), false);
  IF p_desfazer THEN
    UPDATE vazamento_alerta a SET acatado_em = NULL, acatado_por = NULL, acatado_nome = NULL
     WHERE a.numero_os = p_os AND a.tss = p_tss AND a.vistoriado_em IS NULL
       AND (a.acatado_por = v_eu OR v_adm)
    RETURNING a.* INTO v;
  ELSE
    -- O WHERE é a trava: dois pedidos ao mesmo tempo esperam um pelo
    -- outro nesta linha, e o segundo relê a condição já com o dono.
    UPDATE vazamento_alerta a SET acatado_em = COALESCE(a.acatado_em, now()), acatado_por = v_eu,
           acatado_nome = (SELECT nome FROM perfis WHERE id = v_eu)
     WHERE a.numero_os = p_os AND a.tss = p_tss AND a.vistoriado_em IS NULL
       AND (a.acatado_por IS NULL OR a.acatado_por = v_eu)
    RETURNING a.* INTO v;
  END IF;
  IF NOT FOUND THEN
    SELECT * INTO v FROM vazamento_alerta a WHERE a.numero_os = p_os AND a.tss = p_tss;
    IF NOT FOUND THEN RAISE EXCEPTION 'vazamento não encontrado' USING ERRCODE = 'P0002'; END IF;
    IF v.vistoriado_em IS NOT NULL THEN RAISE EXCEPTION 'este serviço já foi vistoriado' USING ERRCODE = 'P0001'; END IF;
    IF p_desfazer THEN RAISE EXCEPTION 'só % (ou um administrador) pode soltar este serviço', COALESCE(v.acatado_nome, 'quem pegou') USING ERRCODE = 'P0001'; END IF;
    RAISE EXCEPTION '% já pegou este serviço', COALESCE(v.acatado_nome, 'outro vistoriador') USING ERRCODE = 'P0001';
  END IF;
  RETURN to_jsonb(v);
END $$;

CREATE OR REPLACE FUNCTION vistoria_concluir(p_os text, p_tss text, p_resultado text, p_veiculo text, p_observacao text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v vazamento_alerta; v_veic text := NULLIF(btrim(COALESCE(p_veiculo, '')), ''); v_adm boolean; v_eu uuid := auth.uid();
BEGIN
  IF NOT tem_vistoria() THEN RAISE EXCEPTION 'esta conta não faz vistoria' USING ERRCODE = '42501'; END IF;
  v_adm := COALESCE((SELECT admin FROM perfis WHERE id = v_eu), false);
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
         vistoriado_por  = v_eu,
         vistoriado_nome = (SELECT nome FROM perfis WHERE id = v_eu),
         acatado_em      = COALESCE(a.acatado_em, now()),
         acatado_por     = COALESCE(a.acatado_por, v_eu),
         acatado_nome    = COALESCE(a.acatado_nome, (SELECT nome FROM perfis WHERE id = v_eu))
   WHERE a.numero_os = p_os AND a.tss = p_tss
     AND (v_adm OR CASE WHEN a.vistoriado_em IS NOT NULL THEN a.vistoriado_por = v_eu
                        ELSE a.acatado_por IS NULL OR a.acatado_por = v_eu END)
  RETURNING a.* INTO v;
  IF NOT FOUND THEN
    SELECT * INTO v FROM vazamento_alerta a WHERE a.numero_os = p_os AND a.tss = p_tss;
    IF NOT FOUND THEN RAISE EXCEPTION 'vazamento não encontrado' USING ERRCODE = 'P0002'; END IF;
    IF v.vistoriado_em IS NOT NULL THEN
      RAISE EXCEPTION 'esta vistoria é de % — só quem fez (ou um administrador) corrige', COALESCE(v.vistoriado_nome, 'outro vistoriador') USING ERRCODE = 'P0001'; END IF;
    RAISE EXCEPTION '% já pegou este serviço', COALESCE(v.acatado_nome, 'outro vistoriador') USING ERRCODE = 'P0001';
  END IF;
  RETURN to_jsonb(v);
END $$;

REVOKE ALL ON FUNCTION vistoria_acatar(text, text, boolean), vistoria_concluir(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION vistoria_acatar(text, text, boolean), vistoria_concluir(text, text, text, text, text) TO authenticated, service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- ── Conferência (só lê) — as três linhas têm de dizer "certo" ──
SELECT 'trava do Estou indo instalada? ' || CASE WHEN pg_get_functiondef('vistoria_acatar(text,text,boolean)'::regprocedure) LIKE '%já pegou este serviço%' THEN 'sim (certo)' ELSE 'NÃO — ERRADO' END AS conferencia
UNION ALL SELECT 'trava do Concluir instalada? ' || CASE WHEN pg_get_functiondef('vistoria_concluir(text,text,text,text,text)'::regprocedure) LIKE '%já pegou este serviço%' THEN 'sim (certo)' ELSE 'NÃO — ERRADO' END
UNION ALL SELECT 'anônimo chama alguma das duas? ' || CASE WHEN has_function_privilege('anon', 'vistoria_acatar(text,text,boolean)', 'EXECUTE')
         OR has_function_privilege('anon', 'vistoria_concluir(text,text,text,text,text)', 'EXECUTE') THEN 'SIM — ERRADO' ELSE 'não (certo)' END;

-- ── Desfazer: rodar de novo o sql/vistoria.sql (ele recria as duas rotinas sem a trava).
