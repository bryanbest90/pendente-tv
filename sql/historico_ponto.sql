-- ============================================================
-- HISTÓRICO DO PONTO — o que já foi feito no mesmo PDE
--
-- Alimenta o botão que fica embaixo do "+" nos modais da aba
-- Pendente: em cada serviço ABERTO, quantas OS aquele mesmo ponto
-- (PDE) já teve, e quais.
--
-- *(Bryan, 08/12/2026: "abaixo do símbolo + que abre nos modais da
-- aba pendente, ter um botão [...] e ele aparece em todos os
-- serviços que temos em aberto, que já teve algum serviço no mesmo
-- PDE".)*
--
-- A REINCIDÊNCIA É PELO PDE, NÃO PELA COORDENADA NEM PELO ENDEREÇO.
-- A carteira traz o PDE no próprio export (`pendente_os.dados->>'PDE'`)
-- e a `execucao` traz o dela; os dois são o mesmo número. Medido em
-- 08/12/2026: 876 dos 920 serviços abertos têm PDE (95%), e 522 deles
-- já tiveram outra OS no mesmo ponto (57%).
--
-- POR QUE UMA FUNÇÃO QUE DEVOLVE UM JSON SÓ, e não uma view:
--   · o PostgREST corta resposta em 1.000 linhas, e um modal grande
--     passa disso fácil (a carteira inteira tem ~900 pontos). Lista
--     cortada aqui viraria "este ponto não tem histórico" — a mentira
--     exata que o botão existe para não contar. Um JSON único não tem
--     linha para cortar.
--   · a trava fica dentro dela.
--
-- QUEM VÊ: toda conta LIBERADA — a mesma `conta_liberada()` que decide
-- quem lê a carteira (sql/fechar_logado.sql). *(Bryan, 09/12/2026:
-- "pode liberar o que fizemos para reincidência para todo mundo que
-- tem login".)* Nasceu só para o admin em 08/12 ("por enquanto só eu
-- vou ver") e foi aberta no dia seguinte.
--
-- "Todo mundo que tem login" é toda conta que alguém liberou no painel
-- Admin. A conta criada no site que ninguém liberou não recebe a
-- carteira do banco (sql/fechar_publico.sql), logo não tem serviço em
-- que o botão apareça — e aqui recebe {} do mesmo jeito, para o banco
-- não dizer mais do que a tela diz.
--
-- NÃO GANHOU CAIXINHA PRÓPRIA no Admin, de propósito: ele pediu para
-- todos, e caixinha que está marcada em todo mundo é só mais uma coisa
-- para esquecer de marcar na conta nova. Se um dia for restringir, aí
-- sim é uma coluna `pode_...` — a `conta_liberada()` já a enxergaria
-- sozinha, e a troca aqui é uma linha.
--
-- O QUE PASSA A APARECER PARA TODOS: data, OS, serviço, o que foi
-- executado (ou o motivo de não ter sido) e a EQUIPE de cada passagem
-- naquele ponto. É o mesmo dado que a aba Etiquetas já mostra a quem
-- tem login, só que organizado pelo ponto.
--
-- ⚠ Roda DEPOIS do `fechar_logado.sql`, que cria a `conta_liberada()`.
--
-- Rodar de novo é inofensivo.
-- ============================================================

-- A busca é por PDE e a tabela tem ~230 mil linhas: sem índice, cada
-- modal aberto varreria a tabela inteira.
CREATE INDEX IF NOT EXISTS idx_execucao_pde ON execucao(pde) WHERE pde IS NOT NULL;

-- `CREATE OR REPLACE`, sem DROP antes: trocar a regra não deixa nem
-- um instante sem a função, e quem está com o site aberto não vê erro.
CREATE OR REPLACE FUNCTION historico_do_ponto(p_pdes text[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  -- { "<pde>": [ {os, dia, tss, tse, fam, eq, ex, res}, ... ], ... }
  -- mais recente primeiro. A tela é que tira a própria OS da conta:
  -- ela sabe de qual linha está falando, a função não.
  SELECT COALESCE(jsonb_object_agg(t.pde, t.linhas), '{}'::jsonb)
    FROM (
      SELECT e.pde,
             jsonb_agg(jsonb_build_object(
               'os',  e.numero_os,
               'dia', e.dia,
               'tss', e.tss,
               'tse', e.tse,
               'fam', e.familia,
               'eq',  e.equipe,
               'ex',  e.executado,
               'res', e.resultado
             ) ORDER BY e.dia DESC, e.numero_os, e.tss) AS linhas
        FROM execucao e
       WHERE (SELECT conta_liberada())
         AND e.pde = ANY(p_pdes)
       GROUP BY e.pde
    ) t;
$$;

-- O REVOKE é o que fecha: o Supabase dá EXECUTE a anon e PUBLIC em
-- toda função nova por padrão.
REVOKE ALL ON FUNCTION historico_do_ponto(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION historico_do_ponto(text[]) TO authenticated;


-- ============================================================
-- CONFERÊNCIA
--
-- ⚠ No SQL Editor esta função devolve {} SEMPRE, e isso é a trava
-- funcionando: ali não existe usuário logado, então `conta_liberada()`
-- é falso. O teste de verdade é abrir um modal da Pendente com a sua
-- conta. O que dá para conferir aqui é que ela existe e para quem:
--
-- SELECT p.proname, r.rolname, has_function_privilege(r.rolname, p.oid, 'EXECUTE') AS pode
--   FROM pg_proc p CROSS JOIN pg_roles r
--  WHERE p.proname = 'historico_do_ponto'
--    AND r.rolname IN ('anon','authenticated');
--
-- Esperado: anon = false, authenticated = true.
-- ============================================================
