-- ============================================================
-- RÉGUA DO IDG — os prazos que faltavam (arquivo DEFINITIVO de novembro)
--
-- (Bryan, 21/12/2026: "vamos então rodar o sql dos prazos que não
--  tínhamos e agora temos ... preciso também que esses prazos apareçam
--  na aba carteira".)
--
-- Rode no SQL Editor do Supabase. Pode rodar mais de uma vez.
--
-- O QUE FAZ
--   * Acrescenta à régua os 33 serviços que a Sabesp passou a contar em
--     novembro e que a nossa régua não tinha (fresar e recapear,
--     sinalização viária, hidrômetro vazando, vazamento não visível...).
--     Prazo, frente e unidade vêm do arquivo ISAP DEFINITIVO de
--     01 a 30/11/2026 — é o prazo do contrato, não um palpite.
--   * READEQUAR CAVALETE (1380): de 5 para 10 dias, como no arquivo.
--
-- O NOME É O DO GEOCALL, não o do arquivo da Sabesp: a carteira acha o
-- prazo pelo nome do serviço (tss_busca = sem acento, maiúsculo), e o
-- nome que chega nela é o do GEOCALL. Os 34 foram conferidos contra o
-- export de execuções: sem acento, os nomes dos dois lados são iguais.
--
-- ONDE ISSO MUDA
--   * IDG: esses serviços passam a entrar no índice (a v_idg só conta o
--     que casa com a régua pelo código).
--   * Pendente: deixam de usar o prazo do GEOCALL e passam a usar o do
--     contrato — tempo que falta, cor, contagem de fora do prazo,
--     Projeção. Precisa de F5 na página (a régua é lida uma vez).
--   * Robô do pendente: passa a gravar o histórico com o prazo novo na
--     rodada seguinte. O passado do gráfico de prazo NÃO muda.
--
-- O resultado diz, serviço por serviço, se ele era NOVO, se já estava
-- igual ou se MUDOU (e qual era o prazo antes). Arquivo no repositório
-- não é prova do que está no banco: por isso a comparação é feita com
-- o que o banco tem agora.
-- ============================================================

CREATE TABLE IF NOT EXISTS isap_regua_resultado (
  n     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  linha text NOT NULL
);
ALTER TABLE isap_regua_resultado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON isap_regua_resultado FROM PUBLIC, anon, authenticated;
DELETE FROM isap_regua_resultado WHERE true;

DO $regua$
DECLARE
  r       record;
  antes   record;
  novos   int := 0;
  iguais  int := 0;
  mudou   int := 0;
  total0  int;
BEGIN
  SELECT count(*) INTO total0 FROM isap_tss;

  FOR r IN
    SELECT * FROM (VALUES
    (1530, 'TROCAR PE DE CAVALETE PREVENTIVO', 'ISAPa', 7, 'DC', 4),
    (2020, 'HIDRÔMETRO INCLINADO', 'ISAPa', 48, 'HS', 2),
    (2060, 'HIDROMETRO VAZANDO', 'ISAPa', 48, 'HS', 11),
    (2550, 'LIGAÇÃO DE ÁGUA EM CAVALETE MULTIPLO', 'ISAPa', 7, 'DC', 2),
    (2650, 'SUBSTITUIR LIGAÇÃO DE AGUA E RELIGAR', 'ISAPa', 7, 'DC', 2),
    (2800, 'PASSAR RAMAL DE ÁGUA PARA NOVA REDE', 'ISAPa', 7, 'DC', 1),
    (2820, 'REGULARIZAR RAMAL DE ÁGUA DESVIADO', 'ISAPa', 24, 'HS', 1),
    (2845, 'TROCAR RAMAL DE ÁGUA - VAZ NÃO VISIVEL', 'ISAPa', 96, 'HS', 2),
    (3040, 'DESCOBRIR VÁLVULA DE REDE DE ÁGUA', 'ISAPa', 7, 'DC', 1),
    (3220, 'TROCAR CAIXA DE PARADA', 'ISAPa', 7, 'DC', 1),
    (3570, 'VAZAMENTO DE ÁGUA NÃO VISÍVEL CAVALETE', 'ISAPa', 96, 'HS', 1),
    (3580, 'VAZAMENTO DE ÁGUA NÃO VISÍVEL RAMAL', 'ISAPa', 96, 'HS', 5),
    (3590, 'VAZAMENTO DE ÁGUA NÃO VISÍVEL REDE', 'ISAPa', 96, 'HS', 1),
    (4050, 'SUPRIMIR LIG AGUA DEMOLIÇÃO/UNIFICAÇÃO', 'ISAPa', 7, 'DC', 3),
    (4720, 'RESTABELECER LIGAÇÃO SERVIÇOS ADICIONAIS', 'ISAPa', 24, 'HS', 3),
    (5010, 'LIGAÇÃO DE ESGOTO', 'ISAPe', 7, 'DC', 3),
    (5330, 'CONSTRUIR POÇO DE VISITA', 'ISAPe', 10, 'DC', 4),
    (5410, 'TROCAR TAMPÃO DE POÇO DE INSPEÇÃO/VISITA', 'ISAPe', 10, 'DC', 1),
    (7000, 'ATERRAR VALA', 'ISAPr', 24, 'HS', 1),
    (7140, 'RETIRAR ENTULHO', 'ISAPr', 12, 'HS', 2),
    (7182, 'TROCAR SOLO RETRABALHO', 'ISAPr', 24, 'HS', 2),
    (7300, 'RECOMPOR SINALIZAÇÃO VIARIA HORIZONTAL', 'ISAPr', 72, 'HS', 10),
    (7305, 'RECOMPOR SINALIZAÇÃO VIARIA HORIZONT INV', 'ISAPr', 72, 'HS', 6),
    (7360, 'REPOR ASFALTO ECOLOGICO', 'ISAPr', 3, 'DC', 1),
    (7370, 'REPOR ASFALTO ECOLOGICO INV', 'ISAPr', 3, 'DC', 2),
    (7530, 'REPOR GRAMA INV', 'ISAPr', 3, 'DC', 1),
    (7580, 'REPOR PARALELO', 'ISAPr', 3, 'DC', 1),
    (7705, 'REPOR PASSEIO OPOSTO CIMENTADO INV', 'ISAPr', 24, 'HS', 2),
    (7730, 'REPOR PASSEIO OPOSTO ESPECIAL', 'ISAPr', 7, 'DC', 1),
    (7825, 'REPOR SARJETA INV', 'ISAPr', 3, 'DC', 5),
    (7850, 'FRESAR E RECAPEAR PAVIMENTO ASFALTICO', 'ISAPr', 3, 'DC', 5),
    (7851, 'FRESAR E RECAPEAR PAV ASF RETRABALHO', 'ISAPr', 3, 'DC', 2),
    (7855, 'FRESAR RECAPEAR PAVIMENTO ASFALTICO INV', 'ISAPr', 3, 'DC', 12),
    (1380, 'READEQUAR CAVALETE', 'ISAPa', 10, 'DC', 4)
    ) AS t(cod_tss, tss, indicador, prazo, tipo_prazo, vezes)
  LOOP
    SELECT indicador, prazo, tipo_prazo, tss INTO antes FROM isap_tss WHERE cod_tss = r.cod_tss;
    IF NOT FOUND THEN
      novos := novos + 1;
      INSERT INTO isap_regua_resultado (linha) VALUES
        (format('NOVO     %s %s — %s, %s %s', r.cod_tss, r.tss, r.indicador, r.prazo, r.tipo_prazo));
    ELSIF antes.indicador = r.indicador AND antes.prazo = r.prazo AND antes.tipo_prazo = r.tipo_prazo THEN
      iguais := iguais + 1;
    ELSE
      mudou := mudou + 1;
      INSERT INTO isap_regua_resultado (linha) VALUES
        (format('MUDOU    %s %s — era %s, %s %s; agora %s, %s %s', r.cod_tss, r.tss,
                antes.indicador, antes.prazo, antes.tipo_prazo, r.indicador, r.prazo, r.tipo_prazo));
    END IF;

    INSERT INTO isap_tss (cod_tss, tss, indicador, prazo, tipo_prazo, vezes)
    VALUES (r.cod_tss, r.tss, r.indicador, r.prazo, r.tipo_prazo, r.vezes)
    ON CONFLICT (cod_tss) DO UPDATE
      SET tss = EXCLUDED.tss, indicador = EXCLUDED.indicador, prazo = EXCLUDED.prazo,
          tipo_prazo = EXCLUDED.tipo_prazo, atualizado = now();

    -- o nome de busca da carteira, refeito para estes (não só os vazios)
    UPDATE isap_tss SET tss_busca = upper(unaccent(tss)) WHERE cod_tss = r.cod_tss;
  END LOOP;

  INSERT INTO isap_regua_resultado (linha) VALUES
    (format('RESUMO   %s novos · %s mudaram · %s já estavam iguais · a régua foi de %s para %s serviços',
            novos, mudou, iguais, total0, (SELECT count(*) FROM isap_tss)));
END
$regua$;

SELECT linha AS resultado FROM isap_regua_resultado ORDER BY (linha LIKE 'RESUMO%') DESC, n;

-- ============================================================
-- PARA DESFAZER: voltar o 1380 para 5 dias e apagar os novos.
--   UPDATE isap_tss SET prazo = 5, atualizado = now() WHERE cod_tss = 1380;
--   DELETE FROM isap_tss WHERE cod_tss IN
--     (1530,2020,2060,2550,2650,2800,2820,2845,3040,3220,3570,3580,3590,4050,4720,
--      5010,5330,5410,7000,7140,7182,7300,7305,7360,7370,7530,7580,7705,7730,7825,
--      7850,7851,7855);
--   (só se o resultado tiver dito NOVO para eles)
-- ============================================================
