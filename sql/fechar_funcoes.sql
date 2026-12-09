-- ============================================================
-- FECHAR AS FUNÇÕES PARA QUEM NÃO TEM LOGIN
--
-- ⚠ RODE COM O SITE ABERTO NUMA ABA DO LADO. O DESFAZER está no fim.
--
-- O QUE ESTAVA ABERTO, E COMO FOI PROVADO
--
-- Em 09/12/2026 a conferência (2) do `conferencia_auditoria.sql`
-- voltou com 29 funções que quem NÃO tem login consegue chamar, e
-- entre elas as que apagam:
--
--   limpar_pendente()          apaga a carteira inteira
--   limpar_diario_dia(dia)     apaga a foto de um dia
--   limpar_em_rua(dia)         apaga o EM RUA de um dia
--   limpar_execucao_antiga(…)  apaga execuções de um período
--
-- Todas rodam "como dono" (SECURITY DEFINER), ou seja, passam por cima
-- das travas das tabelas. Com a chave pública que vai dentro do site,
-- uma requisição bastava:  POST /rest/v1/rpc/limpar_pendente
--
-- Provei de fora SEM chamar nenhuma das que apagam: com a chave
-- pública, `sou_importador()` respondeu 200, e a `historico_do_ponto`
-- — a única que nasceu com `REVOKE ... FROM PUBLIC` — respondeu 401.
-- É a mesma porta para todas.
--
-- POR QUE O `fechar_anonimo.sql` NÃO FECHOU ISTO
--
-- Ele fez `REVOKE ALL ON ALL FUNCTIONS ... FROM anon`. Só que toda
-- função do Postgres nasce liberada para PUBLIC ("todo mundo"), e o
-- anônimo é todo mundo: tirar o nome dele da lista não muda nada
-- enquanto a lista disser "todos". É a pegadinha clássica do
-- Postgres — e o `acesso.sql` já avisava dela desde outubro, numa
-- PARTE 2 que ficou comentada e nunca foi rodada.
--
-- O QUE ESTE ARQUIVO FAZ, E O QUE ELE NÃO MUDA
--
-- Para cada função nossa que hoje está liberada a "todos":
--   1. escreve por extenso que a conta LOGADA e os ROBÔS podem chamar
--      (eles já podiam, por serem "todos" — nada muda para eles);
--   2. tira o "todos".
-- O resultado é que só o anônimo perde. Quem está logado e os robôs
-- continuam exatamente como estavam.
--
-- FICAM DE FORA, de propósito:
--   · funções de gatilho — não dá para chamá-las de fora (o Postgres
--     recusa), e mexer nelas arriscaria o cadastro de conta nova;
--   · funções de extensão (`unaccent`) — tirar acento não é risco;
--   · funções que JÁ não estavam liberadas a todos — essas alguém
--     fechou de propósito, e este arquivo não reabre nada.
--
-- O QUE ISTO **NÃO** RESOLVE: quem cria uma conta no site vira
-- "logado" na hora, e continua podendo chamar as mesmas funções. Essa
-- é a segunda porta, e o conserto dela exige olhar o corpo de cada
-- função — vai no arquivo seguinte. Este aqui fecha a porta maior, a
-- que não pedia nem conta.
-- (09/12/2026)
-- ============================================================


-- ------------------------------------------------------------
-- 1. Guardar o que existe hoje (o desfazer do fim lê daqui)
--
-- `IF NOT EXISTS`, e sem DROP antes, de propósito: rodando o arquivo
-- uma segunda vez, um backup refeito guardaria o estado JÁ FECHADO, e
-- o desfazer não teria mais o que devolver. O retrato é o da primeira
-- vez, e fica.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS funcoes_backup_09dez AS
SELECT p.oid::regprocedure::text AS funcao,
       p.proacl::text            AS acl_antes,
       (p.proacl IS NULL OR EXISTS (
          SELECT 1 FROM aclexplode(p.proacl) a
           WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')) AS era_de_todos,
       now() AS tirado_em
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public';

REVOKE ALL ON funcoes_backup_09dez FROM PUBLIC, anon, authenticated;


-- ------------------------------------------------------------
-- 2. Tirar o "todos" — e só ele
-- ------------------------------------------------------------
DO $$
DECLARE f RECORD; n INT := 0;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS assinatura
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prokind IN ('f','p')                       -- função ou procedimento
       AND p.prorettype <> 'trigger'::regtype           -- gatilho fica como está
       AND NOT EXISTS (SELECT 1 FROM pg_depend d        -- extensão fica como está
                        WHERE d.objid = p.oid AND d.deptype = 'e')
       AND (p.proacl IS NULL OR EXISTS (                -- só as liberadas a "todos"
              SELECT 1 FROM aclexplode(p.proacl) a
               WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'))
  LOOP
    -- A ORDEM IMPORTA: primeiro escreve quem pode, depois tira o
    -- "todos". Na ordem inversa haveria um instante em que nem o site
    -- nem os robôs conseguiriam chamar nada.
    EXECUTE format('GRANT EXECUTE ON ROUTINE %s TO authenticated, service_role', f.assinatura);
    EXECUTE format('REVOKE EXECUTE ON ROUTINE %s FROM PUBLIC, anon', f.assinatura);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'funcoes fechadas para o anonimo: %', n;
END $$;


-- ------------------------------------------------------------
-- 3. CONFERIR — tem de voltar VAZIO
--
-- É a mesma pergunta da conferência (2), sem os gatilhos e sem a
-- extensão, que ficaram de fora de propósito. Qualquer linha aqui é
-- função que o anônimo ainda chama.
-- ------------------------------------------------------------
SELECT p.proname AS funcao_ainda_aberta,
       pg_get_function_identity_arguments(p.oid) AS argumentos
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.prorettype <> 'trigger'::regtype
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
   AND has_function_privilege('anon', p.oid, 'EXECUTE')
 ORDER BY 1;


-- ------------------------------------------------------------
-- 4. E DEPOIS, O QUE PODIA QUEBRAR
--
--   · O site abre, faz login e mostra a carteira?
--   · A aba CONVIAS abre e o botão "varrer agora" responde?
--   · O botão do histórico do ponto (o número roxo) continua abrindo?
--   · A rodada seguinte do robô do pendente (minuto 50) gravou?
--
-- Qualquer uma que falhar, me diga qual antes de desfazer: é mais
-- provável faltar UMA liberação do que precisar abrir tudo de novo.
-- ------------------------------------------------------------


-- ============================================================
-- DESFAZER — devolve o "todos" às funções que o tinham
-- ============================================================
-- DO $$
-- DECLARE f RECORD;
-- BEGIN
--   FOR f IN SELECT funcao FROM funcoes_backup_09dez WHERE era_de_todos LOOP
--     BEGIN
--       EXECUTE format('GRANT EXECUTE ON ROUTINE %s TO PUBLIC', f.funcao);
--     EXCEPTION WHEN undefined_function THEN NULL;   -- função que deixou de existir
--     END;
--   END LOOP;
--   RAISE NOTICE 'devolvido';
-- END $$;
