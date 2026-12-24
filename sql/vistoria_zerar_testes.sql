-- ═══════════════════════════════════════════════════════════════════
-- VISTORIA — devolver para "Aguardando" tudo o que foi acatado ou
-- vistoriado ATÉ AGORA (os testes de 24/12/2026).
--
-- Rodar UMA vez, no SQL Editor. É uma transação só.
--
-- O que faz, para todo vazamento que alguém pegou ou concluiu:
--   1. guarda uma cópia do que havia (tabela fechada vistoria_zerada);
--   2. tira da observação do Pendente a linha "VISTORIA dd/mm ..." e a
--      etiqueta do veículo que a vistoria pôs — o resto da nota fica;
--      nota que era SÓ a vistoria é apagada;
--   3. apaga o registro das fotos da vistoria;
--   4. limpa quem pegou, quem vistoriou, resultado, veículo e observação.
--
-- O que NÃO faz: não mexe em vazamento que ninguém tocou, nem no
-- fechado_em (quem já saiu do GEOCALL continua fora da tela), e não
-- apaga os ARQUIVOS das fotos da pasta — ficam lá sem dono, sem aparecer
-- em tela nenhuma.
--
-- CUIDADO: zera TUDO o que estiver acatado ou vistoriado na hora em que
-- rodar. Depois que o vistoriador de verdade começar, não rodar de novo.
-- ═══════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS vistoria_zerada (
  quando timestamptz NOT NULL DEFAULT now(),
  tipo   text NOT NULL,          -- 'alerta' | 'nota' | 'foto'
  dados  jsonb NOT NULL
);
ALTER TABLE vistoria_zerada ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vistoria_zerada FROM PUBLIC, anon, authenticated;

-- 1. a cópia
INSERT INTO vistoria_zerada (tipo, dados)
SELECT 'alerta', to_jsonb(a) FROM vazamento_alerta a
 WHERE a.acatado_em IS NOT NULL OR a.vistoriado_em IS NOT NULL;

INSERT INTO vistoria_zerada (tipo, dados)
SELECT 'nota', to_jsonb(n) FROM os_nota n
 WHERE n.nota ~ '(^|\n)\s*VISTORIA \d{2}/\d{2} '
   AND n.numero_os IN (SELECT a.numero_os FROM vazamento_alerta a WHERE a.vistoriado_em IS NOT NULL);

INSERT INTO vistoria_zerada (tipo, dados)
SELECT 'foto', to_jsonb(f) FROM vistoria_foto f
 WHERE EXISTS (SELECT 1 FROM vazamento_alerta a
                WHERE a.numero_os = f.numero_os AND a.tss = f.tss
                  AND (a.acatado_em IS NOT NULL OR a.vistoriado_em IS NOT NULL));

-- 2. a observação do Pendente: sai a linha da vistoria e a etiqueta do veículo
UPDATE os_nota n
   SET nota = (SELECT string_agg(l, E'\n')
                 FROM regexp_split_to_table(n.nota, E'\n') AS l
                WHERE btrim(l) <> '' AND btrim(l) !~ '^VISTORIA \d{2}/\d{2} '),
       tags = COALESCE((SELECT array_agg(t) FROM unnest(n.tags) AS t
                         WHERE t NOT IN (SELECT a.veiculo FROM vazamento_alerta a
                                          WHERE a.numero_os = n.numero_os AND a.vistoriado_em IS NOT NULL
                                            AND a.veiculo IS NOT NULL)), '{}')
 WHERE n.nota ~ '(^|\n)\s*VISTORIA \d{2}/\d{2} '
   AND n.numero_os IN (SELECT a.numero_os FROM vazamento_alerta a WHERE a.vistoriado_em IS NOT NULL)
   -- só as que continuam tendo algo depois da limpeza; as outras são apagadas abaixo
   AND (EXISTS (SELECT 1 FROM regexp_split_to_table(n.nota, E'\n') AS l
                 WHERE btrim(l) <> '' AND btrim(l) !~ '^VISTORIA \d{2}/\d{2} ')
        OR EXISTS (SELECT 1 FROM unnest(n.tags) AS t
                    WHERE t NOT IN (SELECT a.veiculo FROM vazamento_alerta a
                                     WHERE a.numero_os = n.numero_os AND a.vistoriado_em IS NOT NULL
                                       AND a.veiculo IS NOT NULL)));

DELETE FROM os_nota n
 WHERE n.nota ~ '(^|\n)\s*VISTORIA \d{2}/\d{2} '
   AND n.numero_os IN (SELECT a.numero_os FROM vazamento_alerta a WHERE a.vistoriado_em IS NOT NULL);

-- 3. o registro das fotos
DELETE FROM vistoria_foto f
 WHERE EXISTS (SELECT 1 FROM vazamento_alerta a
                WHERE a.numero_os = f.numero_os AND a.tss = f.tss
                  AND (a.acatado_em IS NOT NULL OR a.vistoriado_em IS NOT NULL));

-- 4. o estado
UPDATE vazamento_alerta
   SET acatado_em = NULL, acatado_por = NULL, acatado_nome = NULL,
       vistoriado_em = NULL, vistoriado_por = NULL, vistoriado_nome = NULL,
       resultado = NULL, veiculo = NULL, observacao = NULL
 WHERE acatado_em IS NOT NULL OR vistoriado_em IS NOT NULL;

COMMIT;

-- ── Conferência ──
SELECT 'devolvidos para Aguardando: ' || count(*) FILTER (WHERE tipo = 'alerta')
    || ' · notas mexidas: ' || count(*) FILTER (WHERE tipo = 'nota')
    || ' · fotos tiradas: ' || count(*) FILTER (WHERE tipo = 'foto') AS resultado
  FROM vistoria_zerada WHERE quando > now() - interval '5 minutes'
UNION ALL
SELECT 'ainda acatados ou vistoriados (tem de ser 0): ' || count(*)
  FROM vazamento_alerta WHERE acatado_em IS NOT NULL OR vistoriado_em IS NOT NULL
UNION ALL
SELECT 'notas ainda com linha de VISTORIA (tem de ser 0): ' || count(*)
  FROM os_nota WHERE nota ~ '(^|\n)\s*VISTORIA \d{2}/\d{2} ';
