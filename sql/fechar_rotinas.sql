-- ============================================================
-- AS TRÊS ROTINAS DE RECÁLCULO QUE FICARAM ABERTAS EM 09/12/2026.
--
-- O `sql/fechar_logado.sql` deixou de fora, de propósito, quatro
-- funções que qualquer conta logada ainda podia chamar:
-- `classificar_dia`, `classificar_tudo`, `atualizar_tss_familia` e
-- `conferir_lote`. O motivo escrito lá: "refazem conta, não perdem
-- dado; fechá-las pede ver quem as chama por dentro". Este arquivo é
-- esse olhar — e ele é feito NO BANCO, na hora de rodar, não no
-- repositório.
--
-- O QUE EU LI NO SITE E NOS ROBÔS ANTES:
--   · `classificar_dia`, `classificar_tudo`, `atualizar_tss_familia`:
--     ninguém chama. O site só as CITA, num texto de ajuda que manda
--     rodar no SQL Editor; os robôs não as usam. Ficam só para o dono
--     do banco e para a chave de serviço.
--   · `conferir_lote`: é chamada pelo robô do pendente e pela
--     importação manual do site, a cada carteira. ESTA FICA COMO ESTÁ,
--     e não por esquecimento: ela só responde "este arquivo parece
--     certo ou torto" — não devolve dado da base e não grava. Pôr uma
--     trava nela exigiria reescrever o corpo, que existe em duas
--     versões no repositório (`pendente_conferencia.sql` e
--     `os_entrada_lote_historico.sql`), e errar ali para a conferência
--     de TODA carteira. O risco de mexer é maior que o de deixar.
--
-- A TRAVA DE NÃO QUEBRAR NADA: tirar o acesso da conta logada só é
-- seguro se nenhuma OUTRA função, que a conta logada alcança e que roda
-- com os direitos de quem chama, usar a rotina por dentro — senão um
-- botão do site que hoje funciona passaria a dar erro. O bloco abaixo
-- procura isso no banco vivo (função, gatilho e view). Achando, NÃO
-- fecha aquela rotina e a conferência do fim diz quem a segura.
--
-- Rodar de novo é inofensivo. Para desfazer uma delas:
--   GRANT EXECUTE ON FUNCTION nome(argumentos) TO authenticated;
-- ============================================================
DO $fechar$
DECLARE
  alvo text[] := ARRAY['classificar_dia', 'classificar_tudo', 'atualizar_tss_familia'];
  f RECORD; presa boolean;
BEGIN
  FOR f IN
    SELECT p.oid, p.proname, p.oid::regprocedure AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = ANY (alvo)
  LOOP
    SELECT EXISTS (
             -- outra função (ou função de gatilho) que a conta logada
             -- alcança, que roda como quem chama, e que cita a rotina
             SELECT 1 FROM pg_proc c JOIN pg_namespace cn ON cn.oid = c.pronamespace
              WHERE cn.nspname = 'public'
                AND NOT (c.proname = ANY (alvo))
                AND NOT c.prosecdef
                AND has_function_privilege('authenticated', c.oid, 'EXECUTE')
                AND c.prosrc ~* ('\m' || f.proname || '\M'))
        OR EXISTS (
             -- ou uma view que a conta logada lê
             SELECT 1 FROM pg_views v
              WHERE v.schemaname = 'public'
                AND has_table_privilege('authenticated', format('%I.%I', v.schemaname, v.viewname), 'SELECT')
                AND v.definition ~* ('\m' || f.proname || '\M'))
      INTO presa;
    IF NOT presa THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.assinatura);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.assinatura);
    END IF;
  END LOOP;
END $fechar$;

-- ============================================================
-- CONFERÊNCIA — lida direto do banco, sem depender do bloco de cima.
-- As três primeiras têm de dizer "FECHADA"; a `conferir_lote` tem de
-- dizer "aberta de propósito". Se alguma das três disser "FICOU
-- ABERTA", a coluna ao lado diz quem a usa por dentro — me mande.
-- Nenhuma pode aparecer com "anônimo chama: true".
-- ============================================================
SELECT p.oid::regprocedure::text AS rotina,
       CASE WHEN p.proname = 'conferir_lote' THEN 'aberta de propósito (só responde certo/torto)'
            WHEN has_function_privilege('authenticated', p.oid, 'EXECUTE') THEN 'FICOU ABERTA'
            ELSE 'FECHADA para a conta logada' END AS estado,
       has_function_privilege('anon', p.oid, 'EXECUTE')         AS "anônimo chama",
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS "robôs chamam",
       COALESCE((SELECT string_agg(c.oid::regprocedure::text, ', ')
                   FROM pg_proc c JOIN pg_namespace cn ON cn.oid = c.pronamespace
                  WHERE cn.nspname = 'public' AND c.oid <> p.oid
                    AND c.proname NOT IN ('classificar_dia', 'classificar_tudo', 'atualizar_tss_familia')
                    AND NOT c.prosecdef
                    AND has_function_privilege('authenticated', c.oid, 'EXECUTE')
                    AND c.prosrc ~* ('\m' || p.proname || '\M')), '—') AS "quem a usa por dentro"
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('classificar_dia', 'classificar_tudo', 'atualizar_tss_familia', 'conferir_lote')
 ORDER BY 1;
