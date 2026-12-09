-- ╔══════════════════════════════════════════════════════════════╗
-- ║  RASCUNHO — NÃO RODAR NO SUPABASE.                           ║
-- ╚══════════════════════════════════════════════════════════════╝
-- É o protótipo das views leves do CONVIAS, do jeito que foi testado
-- no Postgres local em 09/12/2026 (64 OS e 31 casos idênticos, 700 ms
-- virando 7 ms). Mora em docs/ e não em sql/ de propósito: foi escrito
-- a partir do sql/convias_casos.sql, e ARQUIVO NO REPOSITÓRIO NÃO É
-- PROVA DA VIEW VIVA. O arquivo de verdade sai depois de ver o
-- resultado do sql/diag_convias.sql, e leva o que este não tem:
--   · a conta de quem tem a caixinha CONVIAS no lugar do uid de teste
--     da linha abaixo;
--   · a recusa quando o "antes" vier vazio ou sobrar diferença;
--   · a cópia das definições antigas, para desfazer.
-- O porquê de cada escolha está no CLAUDE.md, seção
-- CONVIAS — a aba que "não respondia".
BEGIN;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', true);
CREATE TEMP TABLE antes_os   ON COMMIT DROP AS SELECT * FROM v_convias_os;
CREATE TEMP TABLE antes_caso ON COMMIT DROP AS SELECT * FROM v_convias_caso;

CREATE OR REPLACE VIEW v_convias_os WITH (security_invoker = on) AS
WITH marcada AS (
  SELECT DISTINCT ON (n.numero_os)
         n.numero_os, n.tss AS tss_marcado, n.criado_em AS marcada_em
    FROM os_nota n
   WHERE 'CONVIAS' = ANY (n.tags)
   ORDER BY n.numero_os, n.criado_em
)
SELECT m.numero_os, m.tss_marcado, m.marcada_em, e.endereco, e.bairro, e.atc, q.primeira_entrada, p.pde,
       COALESCE(
         mv.caso_chave,
         CASE WHEN e.endereco IS NULL OR btrim(e.endereco) = ''
                THEN 'SEM ENDERECO ' || m.numero_os
              WHEN btrim(regexp_replace(upper(e.endereco), '[^[:alnum:]]+', ' ', 'g'))
                   !~ '[[:space:]][1-9][[:digit:]]*$'
                THEN 'SEM NUMERO ' || m.numero_os
              ELSE btrim(regexp_replace(upper(e.endereco), '[^[:alnum:]]+', ' ', 'g'))
         END
       ) AS caso_chave
  FROM marcada m
  LEFT JOIN LATERAL (
         SELECT e.endereco, e.bairro, e.atc FROM os_entrada e
          WHERE e.numero_os = m.numero_os AND e.origem <> 'inicial'
          ORDER BY (e.endereco IS NULL), (e.bairro IS NULL), e.data_insercao LIMIT 1) e ON true
  LEFT JOIN LATERAL (
         SELECT min(e2.data_insercao) AS primeira_entrada FROM os_entrada e2
          WHERE e2.numero_os = m.numero_os AND e2.origem <> 'inicial') q ON true
  LEFT JOIN LATERAL (
         SELECT x.pde FROM execucao x
          WHERE x.numero_os = m.numero_os AND x.pde IS NOT NULL
          ORDER BY x.dia DESC LIMIT 1) p ON true
  LEFT JOIN convias_os_movida mv ON mv.numero_os = m.numero_os
 WHERE tem_convias();

CREATE OR REPLACE VIEW v_convias_caso WITH (security_invoker = on) AS
WITH servicos AS (
  SELECT o.caso_chave, o.numero_os, e.tss, f.dia AS dia_baixa
    FROM v_convias_os o
    JOIN os_entrada e ON e.numero_os = o.numero_os AND e.origem <> 'inicial'
    LEFT JOIN LATERAL (
           SELECT x.dia FROM v_execucao_final x
            WHERE x.numero_os = e.numero_os AND x.tss = e.tss
           OFFSET 0) f ON true
)
SELECT o.caso_chave,
       max(o.endereco) AS endereco, max(o.bairro) AS bairro, max(o.atc) AS atc,
       count(DISTINCT o.numero_os) AS os_count, count(DISTINCT o.pde) AS pde_count, max(o.pde) AS pde,
       min(o.primeira_entrada) AS primeira_entrada, max(o.marcada_em) AS marcada_em,
       (SELECT max(s.dia_baixa) FROM servicos s WHERE s.caso_chave = o.caso_chave) AS ultima_baixa,
       (EXISTS (SELECT 1 FROM servicos s WHERE s.caso_chave = o.caso_chave AND s.dia_baixa IS NULL)
        OR NOT EXISTS (SELECT 1 FROM servicos s WHERE s.caso_chave = o.caso_chave)) AS em_aberto,
       (o.caso_chave LIKE 'SEM ENDERECO %' OR o.caso_chave LIKE 'SEM NUMERO %') AS agrupamento_falhou
  FROM v_convias_os o
 WHERE tem_convias()
 GROUP BY o.caso_chave;

SELECT 'os: antes '||(SELECT count(*) FROM antes_os)||', depois '||(SELECT count(*) FROM v_convias_os)
    ||', so antes '||(SELECT count(*) FROM (SELECT * FROM antes_os EXCEPT SELECT * FROM v_convias_os) a)
    ||', so depois '||(SELECT count(*) FROM (SELECT * FROM v_convias_os EXCEPT SELECT * FROM antes_os) a);
SELECT 'casos: antes '||(SELECT count(*) FROM antes_caso)||', depois '||(SELECT count(*) FROM v_convias_caso)
    ||', so antes '||(SELECT count(*) FROM (SELECT * FROM antes_caso EXCEPT SELECT * FROM v_convias_caso) a)
    ||', so depois '||(SELECT count(*) FROM (SELECT * FROM v_convias_caso EXCEPT SELECT * FROM antes_caso) a);
SELECT 'com baixa: '||count(ultima_baixa)||', em aberto: '||count(*) FILTER (WHERE em_aberto)||', 2+ OS: '||count(*) FILTER (WHERE os_count>1) FROM v_convias_caso;
COMMIT;
SELECT relname, reloptions FROM pg_class WHERE relname IN ('v_convias_os','v_convias_caso');
SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name='v_convias_caso' AND grantee IN ('anon','authenticated');
