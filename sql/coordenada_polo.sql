-- ============================================================
-- A CAIXA DO POLO — qual coordenada do GPS vale
--
-- O export traz até 4 pontos por OS (Admitida, Chegada ao Local,
-- Início da Execução, Fim da Execução). Uma parte deles é erro do
-- aparelho: medido nos 16 meses, o X vai de −53,06 a −41,50 e o Y
-- de −26,15 a −19,94 — isso é do Paraná ao norte de Minas.
--
-- A regra é a mesma já decidida para o mapa de ocorrências:
-- **pino errado é pior que pino nenhum**. Ponto fora do polo vale
-- como "sem coordenada", não como ponto.
--
-- ⚠ ESTA VIEW MARCA, NÃO APAGA. A linha continua na
-- `exec_coordenada` com o X e o Y que o GEOCALL mandou; o que a
-- view acrescenta é a coluna `no_polo`. Se a caixa estiver errada,
-- conserta-se aqui num comando — filtrando na carga seria recarregar
-- 648 mil linhas. É o mesmo motivo pelo qual a `isap_excecao` ficou
-- ligável por UPDATE.  *(Bryan, 08/12/2026: "na leitura, numa view")*
--
-- ── DE ONDE SAEM OS NÚMEROS ──
--
-- Não foram escolhidos: são a caixa que envolve os 51 setores do
-- `src/data/mapaSetores.js`, convertida para lat/lon invertendo a
-- projeção PROJ daquele arquivo —
--
--     lon = x / (PROJ.s * PROJ.K) + PROJ.lonA
--     lat = PROJ.latA - y / PROJ.s
--
-- Essa projeção já tinha sido conferida: 584 dos 622 serviços da
-- carteira de 16/11/2026 caem dentro do desenho do próprio setor, e
-- dos 38 restantes a mediana está a 20 m da divisa. Então o contorno
-- é bom, e a folga abaixo é pequena de propósito.
--
-- ── O QUE FOI MEDIDO, nos 639.636 pontos dos 16 meses ──
--
--   fora da caixa ............... 39.752  (6,21%)
--   …a menos de 2 km da borda ....  1.776  (4,5% dos de fora)
--   …a mais de 10 km ............ 31.963  (80,4% dos de fora)
--   …a mais de 100 km ...........  8.310  (20,9% dos de fora)
--
-- Ou seja: quase nada é "quase dentro". Os de fora estão longe, e o
-- Bryan confirmou em 08/12/2026 que a empresa NUNCA executa fora do
-- polo — então ponto fora é erro, e não serviço.
--
-- ── E O ERRO É POR PONTO, NÃO POR OS ──
--
--   OS com todos os marcos dentro .... 118.430  (92,8%)
--   OS MISTURADAS ....................   7.777  ( 6,1%)
--   OS com todos os marcos fora ......   1.421  ( 1,1%)
--
-- A hipótese natural é que o aparelho erre a OS inteira; a medida diz
-- o contrário — a falha é no MOMENTO, e a OS misturada é o caso mais
-- comum. Por isso o filtro é ponto a ponto: a OS que erra um marco
-- mantém os outros, e só 1,1% das OS perdem a coordenada por inteiro.
-- Jogar a OS fora por causa de um marco ruim custaria 6% delas sem
-- precisar.
-- ============================================================

DROP VIEW IF EXISTS v_exec_coordenada;

CREATE VIEW v_exec_coordenada AS
WITH caixa AS (
  SELECT
    -46.83880::double precision AS lon_min,   -- borda oeste dos setores
    -46.62422::double precision AS lon_max,   -- borda leste
    -23.92132::double precision AS lat_min,   -- borda sul
    -23.65659::double precision AS lat_max,   -- borda norte
    -- Folga para a imprecisão do contorno, não para alcançar serviço
    -- de fora: 1 km. Como a mediana do desvio do desenho é 20 m, 1 km
    -- é cinquenta vezes a imprecisão conhecida. Aumentar isto só faz
    -- sentido se aparecer serviço legítimo sendo recusado — e aí o
    -- certo é conferir o endereço, não esticar a caixa.
    0.0098::double precision AS folga_lon,    -- ~1 km nesta latitude
    0.0090::double precision AS folga_lat     -- ~1 km
)
SELECT c.numero_os,
       c.tipo,
       c.data_detecao,
       c.x,
       c.y,
       c.tempo_deslocamento,
       c.importado_em,
       (c.x IS NOT NULL AND c.y IS NOT NULL
        AND c.x BETWEEN k.lon_min - k.folga_lon AND k.lon_max + k.folga_lon
        AND c.y BETWEEN k.lat_min - k.folga_lat AND k.lat_max + k.folga_lat
       ) AS no_polo
  FROM exec_coordenada c CROSS JOIN caixa k;

-- SÓ `authenticated`. A primeira versão deste arquivo dava GRANT também
-- a `anon`, e isso reabriu para quem NÃO tem login a porta que o
-- `fechar_anonimo.sql` tinha fechado em 04/12/2026: provado de fora em
-- 08/12/2026, com a chave pública do site, as 648 mil coordenadas com
-- o número da OS saíam sem conta nenhuma. View roda com os direitos de
-- quem a criou, então o GRANT nela passa por cima da tabela fechada.
REVOKE ALL ON v_exec_coordenada FROM anon;
GRANT SELECT ON v_exec_coordenada TO authenticated;


-- ------------------------------------------------------------
-- A coordenada que a tela deve usar: uma por OS, do marco mais
-- confiável que existir, e só se estiver no polo.
--
-- A ordem dos marcos não é gosto: "Chegada ao Local" é onde a equipe
-- parou para trabalhar, que é o endereço do serviço. "Admitida" é o
-- registro, que pode ser noutro lugar. Início e Fim ficam no meio —
-- são do serviço, mas podem pegar deslocamento dentro da obra.
--
-- Medido em 08/12/2026: os quatro marcos caem fora na MESMA taxa
-- (5,8% a 6,0%), então esta ordem é por significado, não porque um
-- erre mais que o outro.
-- ------------------------------------------------------------
DROP VIEW IF EXISTS v_exec_os_ponto;

CREATE VIEW v_exec_os_ponto AS
SELECT DISTINCT ON (numero_os)
       numero_os,
       x AS lon,
       y AS lat,
       tipo AS marco,
       data_detecao
  FROM v_exec_coordenada
 WHERE no_polo
 ORDER BY numero_os,
          CASE tipo
            WHEN 'Chegada ao Local'   THEN 1
            WHEN 'Início da Execução' THEN 2
            WHEN 'Fim da Execução'    THEN 3
            WHEN 'Admitida'           THEN 4
            ELSE 9
          END,
          data_detecao;

REVOKE ALL ON v_exec_os_ponto FROM anon;
GRANT SELECT ON v_exec_os_ponto TO authenticated;


-- ============================================================
-- CONFERÊNCIA — rode depois e compare com o que está escrito acima
-- ============================================================
-- Os três números abaixo foram medidos nos 639.636 pontos dos 16
-- meses, rodando EXATAMENTE a regra desta view (caixa + folga de
-- 1 km) sobre os arquivos, antes de ela existir no banco. Então são
-- valor esperado, não estimativa: o que o banco responder tem de
-- bater com eles, a menos do que entrou depois da carga.
--
-- 1. A proporção de fora — esperado 6,09% (38.958 de 639.636).
--    Os 6,21% citados lá em cima são SEM folga; a folga de 1 km
--    recupera 794 pontos, que são os da faixa de 0 a 1 km.
--
-- SELECT count(*) AS pontos,
--        count(*) FILTER (WHERE no_polo)     AS no_polo,
--        count(*) FILTER (WHERE NOT no_polo) AS fora,
--        round(100.0 * count(*) FILTER (WHERE NOT no_polo) / count(*), 2) AS pct_fora
--   FROM v_exec_coordenada;
--
-- 2. Quantas OS ficam SEM ponto nenhum — esperado 1.380 de 127.628
--    (1,08%). As outras 126.248 (98,92%) ficam com coordenada.
--
-- SELECT count(DISTINCT numero_os) AS os_com_coordenada,
--        (SELECT count(DISTINCT numero_os) FROM exec_coordenada) AS os_no_total
--   FROM v_exec_os_ponto;
--
-- 3. De qual marco a tela acabou usando o ponto. Medido:
--
--      Chegada ao Local ... 126.062  (99,9%)
--      Admitida ...........     161  ( 0,1%)
--      Fim da Execução ....      14
--      Início da Execução .      11
--
--    Ou seja: a ordem de preferência quase nunca precisa recuar — em
--    99,9% das OS o ponto vem do marco que É o endereço do serviço.
--    Se um dia "Admitida" subir muito nesta lista, é sinal de que a
--    Chegada parou de ser gravada, e aí o ponto passou a significar
--    outra coisa sem ninguém ter mudado nada.
--
-- SELECT marco, count(*) FROM v_exec_os_ponto GROUP BY 1 ORDER BY 2 DESC;
