-- ============================================================
-- FECHAR A SEGUNDA PORTA — a conta logada que ninguém liberou
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO. O DESFAZER está no fim.
-- ⚠ Roda DEPOIS do `fechar_funcoes.sql` (já rodado em 09/12/2026).
--
-- O QUE ESTAVA ABERTO
--
-- O cadastro do site é aberto desde 04/12/2026: quem chega ao endereço
-- cria conta e vira "logado" na mesma hora. A tela não mostra nada a
-- essa conta enquanto ninguém a libera no Admin — mas a tela é só a
-- primeira tranca. Por fora dela, direto no banco, a conta recém-criada:
--
--   · APAGAVA A CARTEIRA, chamando `limpar_pendente()` (e o EM RUA de
--     um dia, a foto de um dia, execuções de um período);
--   · GRAVAVA E APAGAVA em seis tabelas — canteiro, equipe,
--     itinerario, tss_tipo, os_nota, ouvidoria;
--   · LIA vinte tabelas, a `execucao` inteira entre elas.
--
-- Medido pelas conferências (2) e (3) do `conferencia_auditoria.sql` e
-- reproduzido num Postgres local: uma conta sem permissão nenhuma
-- zerou a carteira de teste.
--
-- A REGRA QUE PASSA A VALER, e ela é a que a TELA já aplicava:
--
--   conta que ninguém liberou ........ não lê e não grava nada
--   qualquer conta liberada .......... lê; grava NOTA (quem vê o
--                                      Pendente sempre pôde anotar)
--   Produção ou Importar ............. grava itinerário, equipe,
--                                      canteiro e tipo de serviço
--                                      (são as telas do Itinerário e
--                                      da Produção, que já pediam
--                                      `pode_producao`)
--   Importar ......................... grava ouvidoria; pode chamar as
--                                      rotinas que limpam antes de
--                                      importar um arquivo
--   robôs (chave de serviço) ......... tudo, como sempre
--
-- ⚠ UMA DIFERENÇA DO QUE FOI COMBINADO, e é de propósito. O Bryan
-- aprovou "itinerário, equipes, canteiro e tipos só para quem tem
-- Importar". Lendo o site, essas quatro são gravadas pela aba
-- Itinerário e pela Produção, que abrem para quem tem `pode_producao`
-- — o gerente. Com "só Importar" ele abriria a tela e levaria erro ao
-- salvar. Ficou "Produção OU Importar", que é exatamente quem já
-- consegue chegar ao botão.
--
-- NADA MUDA para quem já usa o site: toda conta liberada tem pelo
-- menos uma caixinha marcada. O que muda é para a conta que ninguém
-- liberou — e para os robôs não muda nada, porque a chave de serviço
-- passa por cima destas regras.
-- (09/12/2026)
-- ============================================================


-- TUDO OU NADA. Do BEGIN ao COMMIT é uma coisa só: se qualquer linha
-- falhar, o banco volta ao que era antes da primeira — não existe
-- "rodou pela metade". Nesse caso o SQL Editor mostra o erro em
-- vermelho; me mande o texto dele.
BEGIN;

-- ------------------------------------------------------------
-- 1. Guardar o que existe hoje (o desfazer do fim lê daqui)
--
-- `IF NOT EXISTS`, sem DROP: rodando duas vezes, o retrato que fica é
-- o da primeira — o de antes do conserto.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS politicas_backup_09dez AS
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check, now() AS tirado_em
  FROM pg_policies
 WHERE schemaname = 'public';

REVOKE ALL ON politicas_backup_09dez FROM PUBLIC, anon, authenticated;


-- ------------------------------------------------------------
-- 2. As duas perguntas que as regras passam a fazer
-- ------------------------------------------------------------

-- "Alguém liberou esta conta para alguma coisa?"
--
-- Olha TODA coluna de permissão do perfil (as `pode_...`, `admin` e
-- `analise_admin`), sem escrever a lista: é a mesma ideia do
-- `PERMISSOES` do site, que existe para a lista não ser escrita três
-- vezes. Permissão nova que nascer amanhã já conta, sem mexer aqui.
CREATE OR REPLACE FUNCTION conta_liberada() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM perfis p, LATERAL jsonb_each(to_jsonb(p)) AS c(chave, valor)
     WHERE p.id = auth.uid()
       AND (c.chave LIKE 'pode\_%' OR c.chave IN ('admin', 'analise_admin'))
       AND c.valor = 'true'::jsonb);
$$;

-- "Esta conta mexe na operação?" — quem abre o Itinerário e a Produção.
CREATE OR REPLACE FUNCTION grava_operacao() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM perfis p
                  WHERE p.id = auth.uid() AND (p.pode_producao OR p.pode_importar));
$$;

REVOKE ALL ON FUNCTION conta_liberada(), grava_operacao() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION conta_liberada(), grava_operacao() TO authenticated, service_role;


-- ------------------------------------------------------------
-- 3. As rotinas que apagam
--
-- O corpo de cada uma é o que estava VIVO no banco em 09/12/2026
-- (lido com pg_get_functiondef, não copiado de arquivo). O que entra
-- é só a pergunta do começo.
--
-- A TRAVA É DE DUAS PEÇAS, a mesma do `convias_enfileirar`: quem vem
-- SEM identidade é o robô (chave de serviço) e passa; quem vem COM
-- identidade precisa do `pode_importar`. O anônimo também vem sem
-- identidade — e é o `REVOKE ... FROM PUBLIC, anon` que o impede de
-- chegar até aqui. Uma peça sem a outra não fecha nada.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.limpar_pendente()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT sou_importador() THEN
    RAISE EXCEPTION 'sem permissão: limpar a carteira exige a permissão Importar';
  END IF;
  TRUNCATE pendente_os RESTART IDENTITY;
END;
$$;

CREATE OR REPLACE FUNCTION public.limpar_em_rua(p_dia date DEFAULT CURRENT_DATE)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT sou_importador() THEN
    RAISE EXCEPTION 'sem permissão: limpar o EM RUA exige a permissão Importar';
  END IF;
  DELETE FROM em_rua WHERE dia = p_dia;
END;
$$;

-- Esta era `LANGUAGE sql`; virou plpgsql só para caber o IF. O INSERT
-- é o mesmo, letra por letra.
CREATE OR REPLACE FUNCTION public.registrar_auditoria(v jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT sou_importador() THEN
    RAISE EXCEPTION 'sem permissão: registrar a conferência exige a permissão Importar';
  END IF;
  INSERT INTO pendente_auditoria (total, veredito, motivo, detalhe)
  VALUES ((v->>'total')::INT,
          CASE WHEN (v->>'ok')::BOOLEAN THEN 'ok' ELSE 'recusado' END,
          nullif(v->>'motivo',''), v);
END;
$$;

REVOKE ALL ON FUNCTION limpar_pendente(), limpar_em_rua(date), registrar_auditoria(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION limpar_pendente(), limpar_em_rua(date), registrar_auditoria(jsonb)
  TO authenticated, service_role;

-- As duas que o SITE NUNCA CHAMA ficam só para os robôs. Por nome, e
-- não por assinatura: se houver mais de uma versão, fecha todas.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS assinatura
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname IN ('limpar_diario_dia', 'limpar_execucao_antiga')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.assinatura);
  END LOOP;
END $$;

-- FICARAM COMO ESTAVAM, e é consciente:
--   · `limpar_execucao`        já levanta erro para qualquer um
--                              (desativar_robo_antigo.sql);
--   · `conferir_lote`          só confere um arquivo, não grava;
--   · `classificar_dia`, `classificar_tudo`, `atualizar_tss_familia`
--                              refazem uma conta a partir do que já
--                              está no banco — chamadas por quem não
--                              devia, gastam máquina e não perdem dado.
--                              Fechá-las pede ver quem as chama por
--                              dentro, e isso não foi olhado.


-- ------------------------------------------------------------
-- 4. ESCREVER — as seis tabelas
--
-- `(SELECT funcao())` e não `funcao()`: com o SELECT em volta o
-- Postgres faz a pergunta UMA vez por consulta; sem ele, uma vez por
-- LINHA. Na `execucao`, de 230 mil linhas, é a diferença entre não
-- sentir e a aba demorar.
-- ------------------------------------------------------------

-- Nota e etiqueta: qualquer conta liberada (é quem vê o Pendente).
DROP POLICY IF EXISTS os_nota_write ON os_nota;
CREATE POLICY os_nota_write ON os_nota FOR ALL TO authenticated
  USING ((SELECT conta_liberada())) WITH CHECK ((SELECT conta_liberada()));

-- Itinerário, equipe, canteiro, tipo de serviço: Produção ou Importar.
DROP POLICY IF EXISTS itinerario_write ON itinerario;
CREATE POLICY itinerario_write ON itinerario FOR ALL TO authenticated
  USING ((SELECT grava_operacao())) WITH CHECK ((SELECT grava_operacao()));

DROP POLICY IF EXISTS equipe_write ON equipe;
CREATE POLICY equipe_write ON equipe FOR ALL TO authenticated
  USING ((SELECT grava_operacao())) WITH CHECK ((SELECT grava_operacao()));

DROP POLICY IF EXISTS canteiro_write ON canteiro;
CREATE POLICY canteiro_write ON canteiro FOR ALL TO authenticated
  USING ((SELECT grava_operacao())) WITH CHECK ((SELECT grava_operacao()));

DROP POLICY IF EXISTS tss_tipo_write ON tss_tipo;
CREATE POLICY tss_tipo_write ON tss_tipo FOR ALL TO authenticated
  USING ((SELECT grava_operacao())) WITH CHECK ((SELECT grava_operacao()));

-- Ouvidoria: o site não grava nela; quem grava é o robô. Fica com
-- Importar para o caso de uma carga manual.
DROP POLICY IF EXISTS ouvidoria_write ON ouvidoria;
CREATE POLICY ouvidoria_write ON ouvidoria FOR ALL TO authenticated
  USING ((SELECT sou_importador())) WITH CHECK ((SELECT sou_importador()));


-- As regras que JÁ pediam `sou_importador()` ganham o mesmo SELECT em
-- volta. Não muda quem pode: muda quantas vezes a pergunta é feita.
--
-- Importa por causa do item 5. Hoje a leitura da `execucao` é `true`,
-- e o Postgres nem olha a outra regra da tabela. Trocada a leitura, a
-- conta que NÃO foi liberada passa a cair na regra do importador — e
-- sem o SELECT ela seria perguntada 230 mil vezes por consulta. Medido
-- num Postgres local com 600 mil linhas: 12 segundos com as duas
-- regras perguntando linha a linha, 2 segundos só com a nova
-- embrulhada, e 0,05 segundo com as duas — o mesmo de uma tabela sem
-- regra nenhuma. Uma conta sem permissão não lê nada, mas faria o
-- banco trabalhar à toa; e a conta liberada sentiria a aba mais lenta.
--
-- Só toca política cujo texto é EXATAMENTE `sou_importador()`: é troca
-- de forma, e o que tiver outra regra fica como está.
DO $$
DECLARE p RECORD; n INT := 0;
BEGIN
  FOR p IN
    SELECT tablename, policyname, cmd, roles, qual, with_check
      FROM pg_policies
     WHERE schemaname = 'public'
       AND (qual = 'sou_importador()' OR with_check = 'sou_importador()')
       AND COALESCE(qual, 'sou_importador()') = 'sou_importador()'
       AND COALESCE(with_check, 'sou_importador()') = 'sou_importador()'
  LOOP
    EXECUTE format('DROP POLICY %I ON %I', p.policyname, p.tablename);
    EXECUTE format('CREATE POLICY %I ON %I FOR %s TO %s%s%s',
      p.policyname, p.tablename, p.cmd, array_to_string(p.roles, ','),
      CASE WHEN p.qual IS NULL THEN '' ELSE ' USING ((SELECT sou_importador()))' END,
      CASE WHEN p.with_check IS NULL THEN '' ELSE ' WITH CHECK ((SELECT sou_importador()))' END);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'regras do importador reescritas: %', n;
END $$;


-- ------------------------------------------------------------
-- 5. LER — as vinte tabelas que respondiam a qualquer conta
--
-- Só troca política de LEITURA cuja regra é `true` e que vale para
-- conta logada. Política com regra própria (a do IDG, a do CONVIAS)
-- não é tocada, e nenhuma tabela fora desta lista é tocada: a lista é
-- o que a conferência (3) mostrou, e eu só mexo no que vi.
-- A política nova vale só para `authenticated` — o `anon` que vinha
-- junto em várias delas era a "arma descarregada" do CLAUDE.md.
-- ------------------------------------------------------------
DO $$
DECLARE p RECORD; n INT := 0;
BEGIN
  FOR p IN
    SELECT tablename, policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND cmd = 'SELECT'
       AND qual = 'true'
       AND 'authenticated' = ANY(roles)
       AND tablename IN ('canteiro','coord_manual','coord_rua','desfecho_tipo','equipe',
                         'exec_coordenada','exec_hidrometro','exec_recurso','execucao',
                         'isap_excecao','isap_tss','itinerario','mapa_desfecho','os_desfecho',
                         'os_entrada','os_nota','ouvidoria','pendente_auditoria',
                         'tss_familia','tss_tipo')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I', p.policyname, p.tablename);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING ((SELECT conta_liberada()))',
                   p.policyname, p.tablename);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'politicas de leitura trocadas: %', n;
END $$;


COMMIT;


-- ------------------------------------------------------------
-- 6. CONFERIR — o que AINDA responde a uma conta que ninguém liberou
--
-- É o último SELECT de propósito: é o que aparece na tela. Cole o
-- resultado de volta, venha o que vier.
--
-- Não espero que venha vazio. A conferência (3) só olhava política
-- escrita para `authenticated`; esta olha também as escritas para
-- "todos" (`public`) e as tabelas que nem têm tranca ligada — dois
-- lugares que eu ainda não vi. A `pendente_meta` TEM de aparecer: é
-- ela que o site lê antes do login.
-- ------------------------------------------------------------
SELECT '1 politica com regra aberta' AS tipo,
       tablename::text AS onde,
       policyname || ' — ' || cmd || ' — para ' || array_to_string(roles, ',') AS detalhe
  FROM pg_policies
 WHERE schemaname = 'public'
   AND (qual = 'true' OR with_check = 'true')
   AND roles && ARRAY['authenticated','public']::name[]
UNION ALL
SELECT '2 tabela SEM tranca ligada',
       c.relname::text,
       'conta logada pode: ' || string_agg(DISTINCT g.privilege_type, ', ')
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN information_schema.role_table_grants g
    ON g.table_schema = 'public' AND g.table_name = c.relname
   AND g.grantee IN ('authenticated', 'PUBLIC')
 WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
 GROUP BY c.relname
UNION ALL
SELECT '3 rotina que apaga, aberta a conta logada',
       p.proname::text,
       pg_get_function_identity_arguments(p.oid)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('limpar_diario_dia', 'limpar_execucao_antiga')
   AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
 ORDER BY 1, 2;


-- ------------------------------------------------------------
-- 7. E DEPOIS, TESTE O QUE PODIA QUEBRAR
--
--   · Pendente, Carteira, Etiquetas, Mapa, Produção abrem com dado?
--   · Gravar e apagar uma nota numa OS funciona?
--   · Itinerário: salvar o dia funciona? (com a sua conta)
--   · A rodada seguinte do robô do pendente (minuto 50) gravou?
--
-- Qualquer uma que falhar, me diga qual antes de desfazer: é mais
-- provável faltar UMA liberação do que precisar abrir tudo de novo.
-- ------------------------------------------------------------


-- ============================================================
-- DESFAZER — devolve as políticas de antes, uma a uma
--
-- Só as das tabelas mexidas aqui. As três rotinas voltam ao que eram
-- tirando o IF do começo de cada uma — o corpo está acima.
-- ============================================================
-- DO $$
-- DECLARE p RECORD;
-- BEGIN
--   FOR p IN SELECT * FROM politicas_backup_09dez
--             WHERE tablename IN ('canteiro','coord_manual','coord_rua','desfecho_tipo','equipe',
--                                 'exec_coordenada','exec_hidrometro','exec_recurso','execucao',
--                                 'isap_excecao','isap_tss','itinerario','mapa_desfecho','os_desfecho',
--                                 'os_entrada','os_nota','ouvidoria','pendente_auditoria',
--                                 'tss_familia','tss_tipo')
--                OR qual = 'sou_importador()' OR with_check = 'sou_importador()'
--   LOOP
--     EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p.policyname, p.tablename);
--     EXECUTE format('CREATE POLICY %I ON %I FOR %s TO %s%s%s',
--       p.policyname, p.tablename, p.cmd, array_to_string(p.roles, ','),
--       CASE WHEN p.qual IS NULL THEN '' ELSE ' USING ('||p.qual||')' END,
--       CASE WHEN p.with_check IS NULL THEN '' ELSE ' WITH CHECK ('||p.with_check||')' END);
--   END LOOP;
--   RAISE NOTICE 'politicas devolvidas';
-- END $$;
