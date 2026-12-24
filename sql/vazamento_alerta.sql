-- ============================================================
-- VAZAMENTO DE ÁGUA NOVO — a tabela que acende a janelinha (23/12/2026)
--
-- O robô de vistoria vai olhar o GEOCALL (ATO 32 = Interlagos + Grajau,
-- e ATO 24 = Embu Guaçu) e, achando um VAZAMENTO DE ÁGUA novo, grava
-- aqui. O site só LÊ, de minuto em minuto, e acende a janelinha estilo
-- MSN. Rodar isto não liga o robô — só prepara o cantinho onde ele
-- escreve. Rodar de novo é inofensivo.
--
-- Quem escreve: o robô (chave de serviço, que passa por cima da RLS).
-- Quem lê: qualquer conta liberada (a mesma que vê o Pendente).
-- O anônimo NÃO lê (a chave que vai dentro do site não alcança).
-- ============================================================

CREATE TABLE IF NOT EXISTS vazamento_alerta (
  numero_os      text NOT NULL,
  tss            text NOT NULL,
  familia        text,
  ato            text,            -- '32' (Interlagos+Grajau) ou '24' (Embu Guaçu)
  atc            int,
  endereco       text,
  numero         text,
  complemento    text,
  bairro         text,
  municipio      text,
  cep            text,
  pde            text,
  solicitante    text,            -- Nome Solicitante (quem abriu a OS)
  telefone       text,            -- Telefone Solicitante — dá para ligar antes
  latitude       double precision,-- do "Visualizar OS"; abre o ponto no mapa
  longitude      double precision,
  tempo_residual text,            -- o que o GEOCALL mostra, se vier
  detectado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (numero_os, tss)
);
-- a janelinha pede só os recentes; o índice deixa isso barato
CREATE INDEX IF NOT EXISTS vazamento_alerta_detectado ON vazamento_alerta (detectado_em DESC);

-- A tabela pode já existir da primeira versão (só endereço básico). Estas
-- colunas vêm do "Visualizar OS" e são inofensivas de rodar de novo.
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS complemento text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS cep         text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS pde         text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS solicitante text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS telefone    text;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS latitude    double precision;
ALTER TABLE vazamento_alerta ADD COLUMN IF NOT EXISTS longitude   double precision;

ALTER TABLE vazamento_alerta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vazamento_alerta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON vazamento_alerta TO authenticated;   -- gravar é só a chave de serviço (o robô)
DROP POLICY IF EXISTS vazamento_alerta_ler ON vazamento_alerta;
CREATE POLICY vazamento_alerta_ler ON vazamento_alerta
  FOR SELECT TO authenticated USING ((SELECT conta_liberada()));

NOTIFY pgrst, 'reload schema';

-- ── Conferência (só lê): o anônimo não enxerga, a conta liberada sim ──
SELECT 'anônimo lê? ' || CASE WHEN has_table_privilege('anon','vazamento_alerta','SELECT')
                              THEN 'SIM — ERRADO' ELSE 'não (certo)' END AS conferencia
UNION ALL
SELECT 'conta logada lê? ' || CASE WHEN has_table_privilege('authenticated','vazamento_alerta','SELECT')
                                   THEN 'sim (certo)' ELSE 'NÃO — ERRADO' END
UNION ALL
SELECT 'política de leitura existe? ' || CASE WHEN EXISTS(
         SELECT 1 FROM pg_policies WHERE tablename='vazamento_alerta' AND policyname='vazamento_alerta_ler')
         THEN 'sim (certo)' ELSE 'NÃO — ERRADO' END;

-- ── Para ver a janelinha com um vazamento de mentira, SEM robô:
-- abra o site com  ?testealerta=1  no fim do endereço. Não grava nada.
-- Se quiser testar o caminho real do banco, dá para inserir uma linha
-- de teste e apagar depois:
--   INSERT INTO vazamento_alerta (numero_os,tss,familia,ato,endereco,numero,bairro,municipio,tempo_residual)
--   VALUES ('TESTE9999','VAZAMENTO DE ÁGUA LEITO PAVIMENTADO','VAZAMENTO DE ÁGUA','32','RUA DE TESTE','100','JD TESTE','SÃO PAULO','23h,40m');
--   -- depois:  DELETE FROM vazamento_alerta WHERE numero_os='TESTE9999';

-- ── Desfazer tudo (tira a tabela):
--   DROP TABLE IF EXISTS vazamento_alerta;  NOTIFY pgrst, 'reload schema';
