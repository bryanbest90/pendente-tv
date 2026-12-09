-- ============================================================
-- BUSCA NOS EXECUTADOS — por número da OS ou por endereço, no
-- histórico inteiro de execuções.
--
-- *(Bryan, 09/12/2026: "o que quero agora é que seja possível
-- pesquisar um serviço por OS ou endereço, igual as buscas que já tem
-- no menu principal, porém esse buscará também nos executados, no
-- geocall essa função é hiper lerda".)*
--
-- As buscas da lateral do site só olham a carteira ABERTA, que já está
-- na memória do navegador. O que foi executado mora na `execucao` —
-- ~232 mil linhas desde a carga do histórico (07/12/2026) — e não cabe
-- lá. Então a pergunta vai ao banco, pela `buscar_executados`.
--
-- POR QUE ELA É RÁPIDA, e por que isso não é detalhe: em 09/12/2026 a
-- aba CONVIAS caía porque uma view relia essa tabela inteira (9,8 s
-- com o banco frio, contra o limite de 8 s). Busca por "pedaço do
-- texto" (`LIKE '%PAULO GUILGUER%'`) relê a tabela inteira do mesmo
-- jeito — a não ser que exista um índice de TRIGRAMAS (pg_trgm), que
-- é o que este arquivo cria, um para o endereço e um para o número da
-- OS. Com eles a busca vai direto às linhas que casam.
--
-- O QUE A BUSCA FAZ:
--   · POR OS — o número inteiro; não achando, e havendo 5 dígitos ou
--     mais, aceita o PEDAÇO (os últimos dígitos, que é como se fala a
--     OS no dia a dia). É a mesma regra da busca da lateral.
--   · POR ENDEREÇO — rua, número, ou os dois. A rua é comparada sem
--     acento e sem a palavra do tipo (RUA, AV, AVENIDA…), como na
--     lateral. O número casa exato primeiro; só não havendo nenhum é
--     que aceita o começo (120 acha 1200).
--   · Devolve as 300 passagens mais recentes e diz quantas existem ao
--     todo — rua comprida tem milhares, e lista cortada sem aviso
--     pareceria completa.
--
-- CADA LINHA É UMA PASSAGEM (OS, serviço, dia), inclusive as que não
-- encerram a OS (FIM DO DIA, CONTINUA). Não filtra família: é
-- ferramenta de achar, e esconder aqui seria decidir calado.
--
-- QUEM VÊ: toda conta liberada, a mesma regra da carteira e do
-- histórico do ponto (`conta_liberada()` dentro da função). Conta que
-- ninguém liberou e o anônimo não recebem nada.
--
-- Rodar de novo é inofensivo. Para desfazer:
--   DROP FUNCTION buscar_executados(text, text, text);
--   DROP INDEX execucao_busca_end_trgm, execucao_busca_os_trgm;
--
-- ⚠ CRIAR OS DOIS ÍNDICES PODE LEVAR UM MINUTO OU MAIS. Durante esse
-- tempo a tabela de execuções aceita leitura normalmente e só não
-- aceita GRAVAÇÃO — por isso não rode por volta de 00:30 (robô de
-- execuções) nem no meio de uma importação manual. Se o editor
-- reclamar de tempo esgotado, rode o arquivo de novo: o que já ficou
-- pronto não é refeito.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Texto sem acento e em maiúsculas, para comparar "PÁDUA" com "PADUA".
-- IMMUTABLE de verdade (só translate e upper), senão não pode entrar
-- em índice. É a MESMA expressão no índice e na busca — trocando uma
-- sem trocar a outra, a busca volta a reler a tabela inteira, sem erro.
CREATE OR REPLACE FUNCTION public.busca_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT upper(translate(coalesce(t, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'))
$$;

-- Os índices. O nome do esquema da extensão é lido do banco: no
-- Supabase ela costuma morar em `extensions`, mas pode ter sido
-- instalada em `public` por outro arquivo.
DO $ind$
DECLARE esq text;
BEGIN
  SELECT n.nspname INTO esq FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
   WHERE e.extname = 'pg_trgm';
  IF esq IS NULL THEN RAISE EXCEPTION 'A extensão pg_trgm não está instalada: sem ela a busca releria a tabela inteira. Nada foi criado.'; END IF;
  EXECUTE format('CREATE INDEX IF NOT EXISTS execucao_busca_end_trgm ON public.execucao USING gin (public.busca_norm(logradouro) %I.gin_trgm_ops)', esq);
  EXECUTE format('CREATE INDEX IF NOT EXISTS execucao_busca_os_trgm  ON public.execucao USING gin (numero_os %I.gin_trgm_ops)', esq);
END $ind$;

-- Para o Postgres saber quanto cada trecho de endereço é comum (é com
-- isso que ele escolhe usar o índice). Lê uma amostra; leva segundos.
ANALYZE public.execucao;

CREATE OR REPLACE FUNCTION public.buscar_executados(
  p_os text DEFAULT NULL, p_rua text DEFAULT NULL, p_num text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  teto  constant integer := 300;
  os    text := regexp_replace(coalesce(p_os, ''), '\D', '', 'g');
  num   text := regexp_replace(coalesce(p_num, ''), '\D', '', 'g');
  rua   text := btrim(regexp_replace(busca_norm(p_rua), '\s+', ' ', 'g'));
  ruaq  text;            -- a rua pronta para o LIKE
  modo  text;            -- como casou: 'os', 'os-pedaco', 'endereco', 'endereco-comeco'
  cond  text;            -- o WHERE, montado só com pedaços fixos (ver abaixo)
  exato text; tem boolean;
  saida jsonb; total bigint;
BEGIN
  -- A trava: a mesma da carteira. Sem ela esta função, que roda com
  -- os direitos do dono, entregaria a tabela a qualquer conta criada.
  IF NOT (SELECT conta_liberada()) THEN
    RETURN jsonb_build_object('linhas', '[]'::jsonb, 'total', 0, 'modo', 'negado');
  END IF;

  -- Sem a palavra do tipo, como a busca da lateral: o GEOCALL escreve
  -- RUA, R., AVENIDA e AV para a mesma via.
  rua := btrim(regexp_replace(rua,
    '^(RUA|R|AVENIDA|AV|ALAMEDA|AL|TRAVESSA|TV|PRACA|PC|ESTRADA|EST|RODOVIA|VIELA|VL)\.?\s+', ''));
  -- % e _ digitados pela pessoa são letra, não curinga.
  ruaq := '%' || replace(replace(replace(rua, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  /* O WHERE É MONTADO COMO TEXTO, E ISSO NÃO É INJEÇÃO: `cond` só
     recebe os pedaços fixos escritos aqui embaixo. O que a pessoa
     digitou entra SEMPRE como parâmetro ($1 = OS, $2 = rua, $3 =
     número), nunca colado no texto.

     É assim para o Postgres planejar a consulta sabendo QUAL busca é.
     Com um WHERE só, cheio de "se a rua veio vazia…", ele pode guardar
     um plano genérico que relê a tabela inteira — e a busca que levava
     milissegundos passa a levar segundos, sem erro nenhum. */
  IF os <> '' THEN
    -- ── POR OS ──────────────────────────────────────────────
    IF EXISTS (SELECT 1 FROM execucao WHERE numero_os = os) THEN
      modo := 'os';
      cond := $c$ e.numero_os = $1 $c$;
    ELSIF length(os) < 5 THEN
      RETURN jsonb_build_object('linhas', '[]'::jsonb, 'total', 0, 'modo', 'os-curto');
    ELSE
      modo := 'os-pedaco';
      cond := $c$ e.numero_os LIKE '%' || $1 || '%' $c$;
    END IF;

  ELSIF rua <> '' OR num <> '' THEN
    -- ── POR ENDEREÇO ────────────────────────────────────────
    IF rua <> '' AND length(rua) < 3 THEN
      RETURN jsonb_build_object('linhas', '[]'::jsonb, 'total', 0, 'modo', 'rua-curta');
    END IF;
    modo := 'endereco';
    cond := ' true ';
    IF rua <> '' THEN
      cond := cond || $c$ AND busca_norm(e.logradouro) LIKE $2 $c$;
    END IF;
    IF num <> '' THEN
      -- O robô grava "RUA X, 123 - COMPLEMENTO": o número vem logo
      -- depois de ", ". Exato = seguido de algo que não é dígito.
      cond  := cond || $c$ AND busca_norm(e.logradouro) LIKE '%, ' || $3 || '%' $c$;
      exato := cond || $c$ AND busca_norm(e.logradouro) ~ (',\s*' || $3 || '(\D|$)') $c$;
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM execucao e WHERE ' || exato || ')' INTO tem USING os, ruaq, num;
      IF tem THEN
        cond := exato;
      ELSE
        modo := 'endereco-comeco';      -- 120 acha 1200; 120-A já tinha casado no exato
      END IF;
    END IF;
  ELSE
    RETURN jsonb_build_object('linhas', '[]'::jsonb, 'total', 0, 'modo', 'vazio');
  END IF;

  /* `MATERIALIZED` é uma cerca: primeiro acha as linhas que casam
     (pelo índice), DEPOIS ordena. Sem ela o Postgres pode preferir
     andar pela tabela em ordem de data procurando as 300 primeiras —
     ótimo quando casam milhares, e uma leitura da tabela inteira
     quando casam três. Foi exatamente esse tipo de leitura que
     derrubava a aba CONVIAS. */
  EXECUTE $q$
    WITH casou AS MATERIALIZED (
      SELECT e.numero_os, e.tss, e.tse, e.dia, e.familia, e.equipe, e.executado, e.resultado,
             e.cod_resultado, e.logradouro, e.bairro, e.municipio, e.pde, e.atc, e.status_os, e.observacao
        FROM execucao e WHERE $q$ || cond || $q$
    )
    SELECT (SELECT count(*) FROM casou),
           (SELECT COALESCE(jsonb_agg(x.l ORDER BY x.dia DESC, x.numero_os, x.tss), '[]'::jsonb)
              FROM (SELECT c.dia, c.numero_os, c.tss, jsonb_build_object(
                             'os', c.numero_os, 'tss', c.tss, 'tse', c.tse, 'dia', c.dia, 'fam', c.familia,
                             'eq', c.equipe, 'ex', c.executado, 'res', c.resultado, 'cod', c.cod_resultado,
                             'end', c.logradouro, 'bairro', c.bairro, 'mun', c.municipio, 'pde', c.pde,
                             'atc', c.atc, 'st', c.status_os, 'obs', c.observacao) AS l
                      FROM casou c
                     ORDER BY c.dia DESC, c.numero_os, c.tss
                     LIMIT $q$ || teto || $q$) x)
  $q$ INTO total, saida USING os, ruaq, num;

  RETURN jsonb_build_object('linhas', saida, 'total', total, 'modo', modo, 'teto', teto);
END $$;

-- Fechada desde o nascimento: função nova nasce aberta a "todos", e o
-- anônimo é todos (CLAUDE.md, Permissões no banco).
REVOKE ALL ON FUNCTION public.buscar_executados(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_executados(text, text, text) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- CONFERÊNCIA — um comando só. Veste uma conta de admin (no SQL Editor
-- não há usuário, e a função devolveria vazio), pega a execução mais
-- recente que tenha número no endereço e procura por ela de quatro
-- jeitos, medindo o tempo de cada um.
--
-- O que tem de aparecer: toda linha com "achou" maior que zero e o
-- tempo em poucas dezenas de ms. Tempo de SEGUNDOS quer dizer que o
-- índice não está sendo usado — me mande o resultado.
-- ============================================================
WITH conta AS MATERIALIZED (
  SELECT set_config('request.jwt.claims', json_build_object('sub', p.id, 'role', 'authenticated')::text, true) AS a,
         set_config('request.jwt.claim.sub', p.id::text, true) AS b
    FROM (SELECT id FROM perfis WHERE admin LIMIT 1) p
),
amostra AS MATERIALIZED (
  SELECT e.numero_os,
         btrim(split_part(e.logradouro, ',', 1))                         AS rua,
         substring(e.logradouro FROM ',\s*(\d+)')                        AS num
    FROM execucao e, conta
   WHERE e.logradouro ~ ',\s*\d' AND length(e.numero_os) >= 8 AND length(conta.a) > 0
   ORDER BY e.dia DESC LIMIT 1
),
t0 AS MATERIALIZED (SELECT clock_timestamp() AS t FROM amostra),
b1 AS MATERIALIZED (SELECT buscar_executados(p_os => a.numero_os) AS r, clock_timestamp() AS t FROM amostra a, t0),
b2 AS MATERIALIZED (SELECT buscar_executados(p_os => right(a.numero_os, 6)) AS r, clock_timestamp() AS t FROM amostra a, b1),
b3 AS MATERIALIZED (SELECT buscar_executados(p_rua => a.rua, p_num => a.num) AS r, clock_timestamp() AS t FROM amostra a, b2),
b4 AS MATERIALIZED (SELECT buscar_executados(p_rua => a.rua) AS r, clock_timestamp() AS t FROM amostra a, b3),
b5 AS MATERIALIZED (SELECT buscar_executados(p_num => a.num) AS r, clock_timestamp() AS t FROM amostra a, b4)
SELECT 1 AS n, 'pela OS inteira' AS busca, (b1.r->>'total')::int AS achou,
       round(extract(epoch FROM b1.t - t0.t) * 1000)::int AS ms, b1.r->>'modo' AS modo FROM b1, t0
UNION ALL SELECT 2, 'pelos 6 últimos dígitos da OS', (b2.r->>'total')::int, round(extract(epoch FROM b2.t - b1.t) * 1000)::int, b2.r->>'modo' FROM b2, b1
UNION ALL SELECT 3, 'por rua + número', (b3.r->>'total')::int, round(extract(epoch FROM b3.t - b2.t) * 1000)::int, b3.r->>'modo' FROM b3, b2
UNION ALL SELECT 4, 'só pela rua', (b4.r->>'total')::int, round(extract(epoch FROM b4.t - b3.t) * 1000)::int, b4.r->>'modo' FROM b4, b3
UNION ALL SELECT 5, 'só pelo número (todas as ruas)', (b5.r->>'total')::int, round(extract(epoch FROM b5.t - b4.t) * 1000)::int, b5.r->>'modo' FROM b5, b4
UNION ALL SELECT 6, 'tamanho dos dois índices novos',
       NULL, NULL, pg_size_pretty(pg_relation_size('execucao_busca_end_trgm') + pg_relation_size('execucao_busca_os_trgm'))
                   || ' · banco inteiro: ' || pg_size_pretty(pg_database_size(current_database()))
ORDER BY 1;
