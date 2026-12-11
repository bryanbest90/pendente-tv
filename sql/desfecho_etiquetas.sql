-- ETIQUETAS: quem tem a aba passa a poder CLASSIFICAR À MÃO.
--
-- A regra do Bryan (11/12/2026): "se a aba estiver habilitada para o
-- usuário, ele tem acesso a tudo, menos a importar dados".
--
-- O QUE O `diag_abas.sql` ACHOU FORA DESSA REGRA, medido no banco:
--
--     REGRA os_desfecho | os_desfecho_escrita | ALL | quando: sou_importador()
--
-- e mais nenhuma regra de gravação nessa tabela. Só que a aba
-- Etiquetas mostra o botão "classificar" (o que aconteceu com a OS que
-- saiu da carteira sem baixa) para QUALQUER conta logada que tenha a
-- aba. Quem tem Etiquetas e não tem Importar clica, escolhe, salva — e
-- leva erro do banco. Fui eu que fechei assim em 08/12
-- (`fechar_escrita.sql`: "quem classifica é quem importa"), olhando o
-- banco e não a tela.
--
-- O QUE ESTE ARQUIVO FAZ: duas regras novas na `os_desfecho`, para
-- quem tem a caixinha Etiquetas:
--   · criar uma classificação À MÃO (origem = 'manual');
--   · mudar uma classificação, deixando-a À MÃO.
-- O que NÃO muda: a regra de quem importa continua igual; apagar
-- continua só para quem importa; e ninguém além de quem importa (e do
-- robô) grava linha 'auto' — é ela que o classificador automático
-- reescreve, e uma 'auto' falsa seria apagada ou confundida com ele.
--
-- É um bloco só: ou acontece inteiro, ou não acontece. Antes de valer
-- ele ENSAIA no banco de verdade, vestindo uma conta com Etiquetas e
-- sem Importar, e desfaz o ensaio:
--   · cria uma classificação à mão e muda de ideia (os dois caminhos
--     do botão) — tem de passar;
--   · tenta gravar uma linha 'auto' — tem de ser recusada;
--   · tenta apagar — não pode apagar nada;
--   · uma conta sem caixinha nenhuma tenta classificar — recusada.
-- Falhando qualquer uma, levanta erro e nada muda.
--
-- COMO USAR: colar inteiro no SQL Editor do Supabase, rodar e mandar o
-- resultado inteiro. As linhas ROTINA e COLUNAS do fim não têm a ver
-- com a Etiquetas: são duas rotinas que o diagnóstico mostrou
-- diferentes do que o repositório diz, e eu preciso LER o que está no
-- banco antes de escrever qualquer conserto para elas.
--
-- DESFAZER:
--   DROP POLICY IF EXISTS os_desfecho_classificar   ON os_desfecho;
--   DROP POLICY IF EXISTS os_desfecho_reclassificar ON os_desfecho;

DO $$
DECLARE
  uid uuid; cod text; falha text;
  criou boolean := false; mudou boolean := false;
  recusou_auto boolean := false; apagadas int := -1; recusou_estranho boolean := false;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'os_desfecho' AND column_name = 'origem') THEN
    RAISE EXCEPTION 'a os_desfecho não tem a coluna origem neste banco. Nada foi mudado.';
  END IF;

  DROP POLICY IF EXISTS os_desfecho_classificar   ON os_desfecho;
  DROP POLICY IF EXISTS os_desfecho_reclassificar ON os_desfecho;
  CREATE POLICY os_desfecho_classificar ON os_desfecho FOR INSERT TO authenticated
    WITH CHECK (origem = 'manual'
                AND (SELECT EXISTS (SELECT 1 FROM perfis p WHERE p.id = auth.uid() AND p.pode_etiquetas)));
  CREATE POLICY os_desfecho_reclassificar ON os_desfecho FOR UPDATE TO authenticated
    USING ((SELECT EXISTS (SELECT 1 FROM perfis p WHERE p.id = auth.uid() AND p.pode_etiquetas)))
    WITH CHECK (origem = 'manual'
                AND (SELECT EXISTS (SELECT 1 FROM perfis p WHERE p.id = auth.uid() AND p.pode_etiquetas)));

  -- ── O ENSAIO ────────────────────────────────────────────────────
  SELECT p.id INTO uid FROM perfis p
   WHERE p.pode_etiquetas AND NOT p.pode_importar ORDER BY p.criado_em LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'não há conta com Etiquetas e sem Importar para ensaiar. Nada foi mudado.';
  END IF;
  SELECT t.codigo INTO cod FROM desfecho_tipo t ORDER BY t.ordem LIMIT 1;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    SET LOCAL ROLE authenticated;

    -- o botão: a primeira vez cria, a segunda (mesma OS, serviço e dia) muda
    INSERT INTO os_desfecho (numero_os, tss, dia, desfecho, origem, status_os)
    VALUES ('ENSAIO-11DEZ', 'ENSAIO', DATE '2000-01-01', cod, 'manual', '(ensaio)')
    ON CONFLICT (numero_os, tss, dia) DO UPDATE SET desfecho = EXCLUDED.desfecho, origem = EXCLUDED.origem;
    criou := true;
    INSERT INTO os_desfecho (numero_os, tss, dia, desfecho, origem, status_os, observacao)
    VALUES ('ENSAIO-11DEZ', 'ENSAIO', DATE '2000-01-01', cod, 'manual', '(ensaio)', 'mudei de ideia')
    ON CONFLICT (numero_os, tss, dia) DO UPDATE SET observacao = EXCLUDED.observacao, origem = EXCLUDED.origem;
    mudou := true;

    BEGIN
      INSERT INTO os_desfecho (numero_os, tss, dia, desfecho, origem)
      VALUES ('ENSAIO-11DEZ-AUTO', 'ENSAIO', DATE '2000-01-01', cod, 'auto');
    EXCEPTION WHEN insufficient_privilege THEN recusou_auto := true;
    END;

    DELETE FROM os_desfecho WHERE numero_os = 'ENSAIO-11DEZ';
    GET DIAGNOSTICS apagadas = ROW_COUNT;
    RESET ROLE;

    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', '00000000-0000-0000-0000-00000000dead', 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000dead', true);
    SET LOCAL ROLE authenticated;
    BEGIN
      INSERT INTO os_desfecho (numero_os, tss, dia, desfecho, origem)
      VALUES ('ENSAIO-11DEZ-ESTRANHO', 'ENSAIO', DATE '2000-01-01', cod, 'manual');
    EXCEPTION WHEN insufficient_privilege THEN recusou_estranho := true;
    END;
    RESET ROLE;

    -- o ensaio SEMPRE termina em erro: é o que desfaz as linhas de teste
    RAISE EXCEPTION 'FIM_DO_ENSAIO';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'FIM_DO_ENSAIO' THEN falha := SQLSTATE || ' ' || SQLERRM; END IF;
  END;

  IF falha IS NOT NULL OR NOT criou OR NOT mudou THEN
    RAISE EXCEPTION 'quem tem Etiquetas ainda não consegue classificar (%). Nada foi mudado.', COALESCE(falha, 'sem erro, mas não gravou');
  END IF;
  IF NOT recusou_auto THEN
    RAISE EXCEPTION 'quem tem Etiquetas conseguiu gravar linha ''auto'' — a regra abriu demais. Nada foi mudado.';
  END IF;
  IF apagadas <> 0 THEN
    RAISE EXCEPTION 'quem tem Etiquetas conseguiu apagar % classificação(ões) — a regra abriu demais. Nada foi mudado.', apagadas;
  END IF;
  IF NOT recusou_estranho THEN
    RAISE EXCEPTION 'conta sem caixinha nenhuma conseguiu classificar — a regra abriu demais. Nada foi mudado.';
  END IF;
  IF EXISTS (SELECT 1 FROM os_desfecho WHERE numero_os LIKE 'ENSAIO-11DEZ%') THEN
    RAISE EXCEPTION 'o ensaio deixou linha de teste na tabela. Nada foi mudado.';
  END IF;
END $$;

SELECT q.linha FROM (
  SELECT 1 AS ord, p.policyname::text AS nome,
         'REGRA   os_desfecho | ' || p.policyname || ' | ' || p.cmd || ' | para ' || array_to_string(p.roles, ',')
         || ' | quando: ' || COALESCE(regexp_replace(p.qual, '\s+', ' ', 'g'), '(sempre)')
         || CASE WHEN p.with_check IS NOT NULL AND p.with_check IS DISTINCT FROM p.qual
                 THEN ' | ao gravar: ' || regexp_replace(p.with_check, '\s+', ' ', 'g') ELSE '' END AS linha
    FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'os_desfecho'
  UNION ALL
  SELECT 2, 'ensaio', 'ENSAIO  passou: quem tem Etiquetas cria e muda classificação à mão; linha ''auto'', apagar e conta sem caixinha foram recusados; nada de teste ficou na tabela'
  UNION ALL
  -- o que está no banco, por extenso, das duas rotinas que não batem com o repositório
  SELECT 3, pr.proname || pg_get_function_identity_arguments(pr.oid),
         'ROTINA  ' || regexp_replace(pg_get_functiondef(pr.oid), '\s+', ' ', 'g')
    FROM pg_proc pr JOIN pg_namespace ns ON ns.oid = pr.pronamespace
   WHERE ns.nspname = 'public' AND pr.proname IN ('convias_enfileirar', 'limpar_execucao')
  UNION ALL
  SELECT 4, pr.proname || pg_get_function_identity_arguments(pr.oid),
         'QUEMCHAMA ' || pr.proname || ': ' || COALESCE(pr.proacl::text, '(padrão: todos)')
    FROM pg_proc pr JOIN pg_namespace ns ON ns.oid = pr.pronamespace
   WHERE ns.nspname = 'public' AND pr.proname IN ('convias_enfileirar', 'limpar_execucao')
  UNION ALL
  SELECT 5, c.table_name::text,
         'COLUNAS ' || c.table_name || ': ' || string_agg(c.column_name || ' ' || c.data_type, ', ' ORDER BY c.ordinal_position)
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name IN ('convias_coleta', 'convias_varredura')
   GROUP BY c.table_name
) q
ORDER BY q.ord, q.nome;
