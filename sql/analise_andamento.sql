-- ============================================================
-- analise_andamento.sql — quanto de cada pedido já foi julgado
--
-- POR QUE EXISTE
-- Na lista de Pedidos, um pedido inteiramente julgado ficava
-- igualzinho a um que ninguém abriu: mesma moldura, mesmo botão
-- "julgar". Quem volta no dia seguinte não tem como saber onde
-- parou, e acaba reabrindo o que já acabou. (Bryan, 30/11/2026)
--
-- POR QUE NO BANCO, E NÃO NO NAVEGADOR
-- A conta é "quantas fotos deste pedido têm pelo menos um
-- veredito". Fazer isso na tela exigiria baixar as fotos e os
-- vereditos de TODOS os pedidos da lista só para desenhar uma
-- caixinha — e a lista recarrega a cada 20 segundos enquanto há
-- coleta andando. Aqui é uma linha por pedido.
--
-- "JULGADA" É POR FOTO E POR QUALQUER PESSOA, de propósito. A
-- tabela permite que duas pessoas julguem a mesma foto e
-- discordem, e isso é informação. Mas para saber se o PEDIDO
-- acabou, o que importa é não ter sobrado foto sem ninguém ter
-- olhado. Se a regra fosse "julgado por mim", o pedido que o Yuri
-- terminou apareceria como intocado para o Bryan, e os dois
-- julgariam tudo duas vezes.
-- ============================================================

DROP VIEW IF EXISTS v_analise_andamento;

CREATE VIEW v_analise_andamento AS
SELECT f.pedido_id,
       count(*)                AS fotos,
       count(j.foto_id)        AS julgadas,
       max(j.ultimo)           AS ultimo_julgado_em
  FROM analise_foto f
  LEFT JOIN (SELECT foto_id, max(julgado_em) AS ultimo
               FROM analise_veredito
              GROUP BY foto_id) j ON j.foto_id = f.id
 GROUP BY f.pedido_id;

-- O REVOKE vem ANTES do GRANT: o Supabase dá permissão ao anon por
-- padrão, e a aba Análise é restrita. A view só devolve contagens,
-- mas contagem de pedido também é coisa de dentro.
REVOKE ALL ON v_analise_andamento FROM anon;
GRANT SELECT ON v_analise_andamento TO authenticated;


-- ------------------------------------------------------------
-- Conferência
-- ------------------------------------------------------------
-- 1. Cada pedido aparece uma vez, e `fotos` tem de bater com o
--    que a própria analise_pedido gravou no fim da coleta.
--    Diferença aqui é pedido que perdeu foto na gravação.
SELECT p.id, p.dia, p.fotos AS gravado_no_pedido,
       a.fotos AS fotos_na_tabela, a.julgadas,
       CASE WHEN p.fotos IS DISTINCT FROM a.fotos THEN '  <-- confere' END AS aviso
  FROM analise_pedido p
  LEFT JOIN v_analise_andamento a ON a.pedido_id = p.id
 ORDER BY p.id;

-- 2. `julgadas` nunca pode passar de `fotos`. Se passar, o LEFT
--    JOIN está multiplicando linha — era o risco de juntar direto
--    na analise_veredito, que tem uma linha por PESSOA.
SELECT count(*) AS linhas_impossiveis
  FROM v_analise_andamento WHERE julgadas > fotos;
