-- ============================================================
-- mapa_padrao.sql — TODA CONTA CRIADA JÁ VÊ O PENDENTE E O MAPA
--
-- (Bryan, 10/12/2026: "quero que toda conta criada consiga ver o
-- pendente e o mapa".)
--
-- COMO FUNCIONA
-- O site só entrega dado para "conta liberada", que é a conta com
-- PELO MENOS UMA caixinha marcada. Com o Mapa marcado de nascença,
-- toda conta nova já entra vendo o Pendente, o Mapa e o histórico
-- do ponto (reincidência).
--
-- O QUE ESTE ARQUIVO FAZ
--   1. Toda conta que nascer daqui em diante nasce com o Mapa —
--      com convite ou sem convite.
--   2. NA PRIMEIRA VEZ que roda, dá o Mapa a todas as contas que
--      já existem.
--
-- O QUE ISSO SIGNIFICA (decisão dele, avisado antes)
-- O cadastro do site é aberto. Daqui em diante, qualquer pessoa que
-- criar uma conta vê a carteira, o mapa e o histórico de execuções,
-- e pode escrever nota e etiqueta no Pendente. As outras abas
-- (Produção, IDG, Importar, CONVIAS, Admin...) continuam fechadas:
-- essas dependem da caixinha de cada uma.
--
-- PARA CORTAR ALGUÉM: desmarcar todas as caixinhas na aba Admin.
-- Rodar este arquivo de novo NÃO devolve o Mapa a quem foi cortado
-- (o passo 2 só acontece na primeira vez). Mas a pessoa consegue
-- criar outra conta com outro e-mail.
--
-- PARA DESFAZER (voltar a "conta nova não vê nada"):
--   DROP TRIGGER IF EXISTS trg_perfis_mapa_padrao ON perfis;
--   ALTER TABLE perfis  ALTER COLUMN pode_mapa SET DEFAULT false;
--
-- POR QUE UM GATILHO NA `perfis`, e não mexer na função que cria o
-- perfil (`criar_perfil_novo_usuario`): aquela função escreve
-- `pode_mapa` por extenso, então o DEFAULT da coluna sozinho não
-- pega; e reescrevê-la a partir do arquivo do repositório é apostar
-- que o banco tem a mesma versão. O gatilho vale para qualquer
-- caminho que crie a linha.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION perfil_nasce_com_mapa() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.pode_mapa := true;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION perfil_nasce_com_mapa() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgname = 'trg_perfis_mapa_padrao'
                    AND tgrelid = 'public.perfis'::regclass) THEN
    -- só na primeira vez: as contas que já existem
    UPDATE perfis SET pode_mapa = true WHERE NOT pode_mapa;
    CREATE TRIGGER trg_perfis_mapa_padrao
      BEFORE INSERT ON perfis
      FOR EACH ROW EXECUTE FUNCTION perfil_nasce_com_mapa();
  END IF;
END $$;

ALTER TABLE perfis  ALTER COLUMN pode_mapa SET DEFAULT true;
ALTER TABLE convite ALTER COLUMN pode_mapa SET DEFAULT true;
UPDATE convite SET pode_mapa = true WHERE usado_em IS NULL AND NOT pode_mapa;

COMMIT;

-- CONFERÊNCIA: todas as contas. A primeira coluna tem de dizer "sim".
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger
                          WHERE tgname = 'trg_perfis_mapa_padrao'
                            AND tgrelid = 'public.perfis'::regclass)
            THEN 'sim' ELSE 'NÃO — o gatilho não foi criado' END AS conta_nova_nasce_com_mapa,
       p.email,
       p.nome,
       p.pode_mapa AS mapa,
       CASE WHEN (SELECT count(*) FROM jsonb_each(to_jsonb(p)) AS c(chave, valor)
                   WHERE (c.chave LIKE 'pode\_%' OR c.chave IN ('admin', 'analise_admin'))
                     AND c.valor = 'true'::jsonb) = 0 THEN 'SEM NADA — cortada'
            WHEN (SELECT count(*) FROM jsonb_each(to_jsonb(p)) AS c(chave, valor)
                   WHERE (c.chave LIKE 'pode\_%' OR c.chave IN ('admin', 'analise_admin'))
                     AND c.valor = 'true'::jsonb) = 1 AND p.pode_mapa THEN 'só Pendente e Mapa'
            ELSE 'tem outras abas também' END AS situacao
  FROM perfis p
 ORDER BY 5, 2;
