-- DIAGNÓSTICO DA ABA CARTEIRA — mede, não conserta.
--
-- Por que existe: em 11/12/2026 a aba Carteira trazia os dados no
-- login do Bryan e não trazia no do Walber. Daqui eu não enxergo o
-- banco nem a tela dele, e o site não ajuda: as quatro leituras da aba
-- desistem CALADAS quando o banco recusa (e quando o banco devolve
-- zero linhas por causa de uma regra, nem recusa existe — vem 200 e
-- uma lista vazia).
--
-- A suspeita, que este arquivo confirma ou derruba: alguma das tabelas
-- que a aba lê não tem a regra de leitura para "qualquer conta
-- liberada", e o Bryan lê por OUTRA regra (a de quem tem Importar),
-- que o Walber não tem. SUSPEITA NÃO É PROVA — por isso ele lê cada
-- fonte da aba vestindo a conta do Walber e, ao lado, uma conta que
-- tem Importar, e depois lista as regras VIVAS dessas tabelas.
--
-- O QUE ELE DEIXA NO BANCO: uma função, `diag_carteira(text)`, fechada
-- para todo mundo menos o dono e a chave de serviço. Não toca em
-- tabela, view nem regra. Para tirar: DROP FUNCTION diag_carteira(text);
--
-- COMO USAR: colar o arquivo INTEIRO no SQL Editor do Supabase, rodar,
-- e mandar de volta o resultado inteiro (umas 40 linhas). Se a conta
-- não for achada pelo nome, trocar o 'walber' da última linha por um
-- pedaço do e-mail dele.

CREATE OR REPLACE FUNCTION diag_carteira(p_quem text DEFAULT 'walber') RETURNS TABLE (linha text)
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
DECLARE
  hoje   date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  ids    uuid[];  nomes text[];  caixas text[];
  i      int;     k int;         qtd bigint;
  rot    text[];  sqls text[];
  tabs   text[] := ARRAY['pendente_os','pendente_diario_os','em_rua','execucao','perfis'];
  v      text;
BEGIN
  linha := 'DIA     hoje para o banco é ' || hoje || ' (a aba lê ontem, anteontem e o dia antes, e o "na rua" de hoje)';
  RETURN NEXT;

  -- ── As contas: a(s) procurada(s) e UMA de comparação, com Importar ──
  SELECT array_agg(q.id ORDER BY q.ord, q.nome), array_agg(q.nome ORDER BY q.ord, q.nome),
         array_agg(q.caixas ORDER BY q.ord, q.nome)
    INTO ids, nomes, caixas
    FROM (
      SELECT p.id, 0 AS ord,
             'PROCURADA  ' || COALESCE(NULLIF(btrim(p.nome), ''), split_part(p.email, '@', 1), '(sem nome)') AS nome,
             COALESCE((SELECT string_agg(e.key, ', ' ORDER BY e.key) FROM jsonb_each(to_jsonb(p)) e
                        WHERE (e.key LIKE 'pode\_%' OR e.key IN ('admin', 'analise_admin')) AND e.value = 'true'::jsonb),
                      'NENHUMA') AS caixas
        FROM perfis p
       WHERE p.nome ILIKE '%' || p_quem || '%' OR p.email ILIKE '%' || p_quem || '%'
      UNION ALL
      SELECT x.id, 1, 'COMPARACAO (uma conta com Importar)', x.caixas
        FROM (SELECT p.id,
                     (SELECT string_agg(e.key, ', ' ORDER BY e.key) FROM jsonb_each(to_jsonb(p)) e
                       WHERE (e.key LIKE 'pode\_%' OR e.key IN ('admin', 'analise_admin')) AND e.value = 'true'::jsonb) AS caixas
                FROM perfis p
               WHERE p.pode_importar AND NOT (p.nome ILIKE '%' || p_quem || '%' OR p.email ILIKE '%' || p_quem || '%')
               ORDER BY p.admin DESC, p.criado_em LIMIT 1) x
    ) q;

  IF ids IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(nomes) n WHERE n LIKE 'PROCURADA%') THEN
    linha := 'ERRO    não achei conta com "' || p_quem || '" no nome nem no e-mail — troque o texto da última linha do arquivo';
    RETURN NEXT;
  END IF;

  -- ── O que a aba lê (e a aba Pendente, de controle) ──────────────
  rot := ARRAY['conta_liberada() diz', 'pendente_os (aba Pendente, controle)',
               'pendente_diario_os de ' || (hoje - 1), 'pendente_diario_os de ' || (hoje - 2),
               'pendente_diario_os de ' || (hoje - 3), 'pendente_diario_os inteira',
               'em_rua de ' || hoje, 'em_rua inteira',
               'v_tss_familia', 'v_execucao_publica (3 dias)', 'execucao (3 dias)', 'execucao inteira'];
  sqls := ARRAY['SELECT conta_liberada()::int', 'SELECT count(*) FROM pendente_os',
               format('SELECT count(*) FROM pendente_diario_os WHERE dia = %L', hoje - 1),
               format('SELECT count(*) FROM pendente_diario_os WHERE dia = %L', hoje - 2),
               format('SELECT count(*) FROM pendente_diario_os WHERE dia = %L', hoje - 3),
               'SELECT count(*) FROM pendente_diario_os',
               format('SELECT count(*) FROM em_rua WHERE dia = %L', hoje), 'SELECT count(*) FROM em_rua',
               'SELECT count(*) FROM v_tss_familia',
               format('SELECT count(*) FROM v_execucao_publica WHERE dia >= %L AND dia <= %L', hoje - 3, hoje),
               format('SELECT count(*) FROM execucao WHERE dia >= %L AND dia <= %L', hoje - 3, hoje),
               'SELECT count(*) FROM execucao'];

  FOR i IN 1 .. COALESCE(array_length(ids, 1), 0) LOOP
    linha := 'CONTA   ' || nomes[i] || ' — caixinhas: ' || caixas[i];
    RETURN NEXT;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', ids[i], 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', ids[i]::text, true);
    SET LOCAL ROLE authenticated;
    FOR k IN 1 .. array_length(rot, 1) LOOP
      BEGIN
        EXECUTE sqls[k] INTO qtd;
        linha := '  LE    ' || rpad(rot[k], 40) || ' → '
                 || CASE WHEN k = 1 THEN CASE WHEN qtd = 1 THEN 'SIM, é conta liberada' ELSE 'NÃO  ← o banco não reconhece esta conta como liberada' END
                         ELSE qtd || ' linha(s)' || CASE WHEN qtd = 0 THEN '  ← ZERO' ELSE '' END END;
      EXCEPTION WHEN OTHERS THEN
        linha := '  LE    ' || rpad(rot[k], 40) || ' → RECUSADO ' || SQLSTATE || ' ' || SQLERRM;
      END;
      RETURN NEXT;
    END LOOP;
    RESET ROLE;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  -- ── As regras VIVAS. É sobre elas, e não sobre os arquivos do
  --    repositório, que o conserto vai ser escrito. ────────────────
  RETURN QUERY
  SELECT 'TABELA  ' || c.relname || ': ' || CASE c.relkind WHEN 'v' THEN 'view' WHEN 'r' THEN 'tabela' ELSE c.relkind::text END
         || CASE WHEN c.relkind = 'r' THEN ' · regras por linha ' || CASE WHEN c.relrowsecurity THEN 'ligadas' ELSE 'DESLIGADAS' END ELSE '' END
         || ' · conta logada tem permissão de ler: ' || CASE WHEN has_table_privilege('authenticated', c.oid, 'SELECT') THEN 'sim' ELSE 'NÃO' END
         || CASE WHEN c.reloptions IS NOT NULL THEN ' · opções: ' || array_to_string(c.reloptions, ', ') ELSE '' END
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relname = ANY (tabs || ARRAY['v_tss_familia', 'v_execucao_publica'])
   ORDER BY c.relname;

  RETURN QUERY
  SELECT 'REGRA   ' || p.tablename || ' | ' || p.policyname || ' | ' || p.cmd || ' | para ' || array_to_string(p.roles, ',')
         || ' | quando: ' || COALESCE(regexp_replace(p.qual, '\s+', ' ', 'g'), '(sempre)')
    FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.tablename = ANY (tabs)
   ORDER BY p.tablename, p.policyname;

  FOREACH v IN ARRAY ARRAY['v_tss_familia', 'v_execucao_publica'] LOOP
    IF to_regclass('public.' || v) IS NULL THEN
      linha := 'VIEW    ' || v || ' NÃO EXISTE';
    ELSE
      linha := 'VIEW    ' || v || '  ' || regexp_replace(pg_get_viewdef(to_regclass('public.' || v), true), '\s+', ' ', 'g');
    END IF;
    RETURN NEXT;
  END LOOP;

  IF to_regprocedure('public.conta_liberada()') IS NULL THEN
    linha := 'FUNCAO  conta_liberada() NÃO EXISTE';
  ELSE
    linha := 'FUNCAO  ' || regexp_replace(pg_get_functiondef('public.conta_liberada()'::regprocedure), '\s+', ' ', 'g');
  END IF;
  RETURN NEXT;
END $$;

-- Fechada desde o nascimento: função nova no Postgres nasce aberta a
-- "todos", e o anônimo é todos (ver CLAUDE.md, Permissões).
REVOKE ALL ON FUNCTION diag_carteira(text) FROM PUBLIC, anon, authenticated;

SELECT linha FROM diag_carteira('walber');
