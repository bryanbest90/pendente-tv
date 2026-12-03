-- ============================================================
-- CONVIAS: AS FOTOS, E COMO SE PEDE A COLETA
--
-- Rode DEPOIS do sql/convias_etapa.sql.
--
-- POR QUE AS FOTOS NÃO VÃO PARA A `analise_foto`
-- O robô, a fila e o código de coleta são reaproveitados inteiros —
-- um caminho paralelo seria a mesma regra em dois lugares. Mas o
-- DESTINO não dá para reaproveitar: a leitura da `analise_foto` é
-- liberada por `tem_analise()`, e a aba CONVIAS é mais apertada que
-- isso.
--   "A Suzana pode ver as fotos de CONVIAS? Não, por enquanto só eu."
--   (Bryan, 02/12/2026)
-- Tabela e bucket próprios, com política ligada a `tem_convias()`.
-- No robô isso é um parâmetro — o destino sai do tipo do pedido —,
-- não uma segunda cópia do código.
--
-- POR QUE A FILA CONTINUA SENDO A MESMA
-- Porque fila é ordem de chegada, e duas filas para o mesmo robô
-- disputariam a mesma sessão do GEOCALL. O `analise_pedido` ganha o
-- tipo do pedido; o robô continua pegando o mais antigo da fila,
-- qualquer que seja o tipo.
-- ============================================================

-- ------------------------------------------------------------
-- 1. As fotos
--
-- `etapa_chave` é a mesma do sql/convias_etapa.sql: para o GEOCALL,
-- `numero_os|tss|dia`; para uma etapa criada à mão, 'M' + o id dela.
-- É o que faz a foto cair embaixo da etapa certa na tela.
--
-- A chave única inclui a etapa E o arquivo: o nome do arquivo do
-- GEOCALL é o relógio (foto_121816653 é 12:18:16.653), então duas
-- fotos do mesmo segundo em etapas diferentes continuam sendo duas.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_foto (
  id            BIGSERIAL PRIMARY KEY,
  numero_os     TEXT NOT NULL,

  /* `etapa_chave` é VAZIA quando o robô trouxe a foto, e preenchida
     quando alguém subiu escolhendo a etapa na tela.

     VAZIA, E NÃO NULA, por um motivo bem concreto: em SQL NULL nunca
     é igual a NULL, então uma chave única com coluna nula deixaria a
     mesma foto entrar de novo a cada coleta repetida. Dava para
     resolver com um índice de expressão (COALESCE), mas aí o
     `on_conflict` do PostgREST não acha o índice e o upsert do robô
     falha na primeira rodada. String vazia resolve os dois.

     POR QUE O ROBÔ DEIXA NULA: ele lê a tela do GEOCALL, que entrega
     o serviço e o resultado da etapa mas NÃO a data — e a chave de
     uma etapa é (OS, serviço, dia). Inventar a data para montar a
     chave poria a foto embaixo da passagem errada, e passagem errada
     num relatório que vai para a prefeitura é pior que foto solta. É
     a mesma regra do mapa deste projeto: pino errado é pior que pino
     nenhum.

     Então a tela liga foto e etapa por (tss, tse), e só quando o par
     casa com UMA etapa daquela OS. Casando com duas — o mesmo serviço
     feito em dois dias —, as fotos aparecem num bloco "fotos desta
     OS", visíveis e sem dono, em vez de chutadas numa delas. */
  etapa_chave   TEXT NOT NULL DEFAULT '',
  tss           TEXT,
  tse           TEXT,

  arquivo       TEXT NOT NULL,
  caminho       TEXT NOT NULL,           -- caminho dentro do bucket
  -- A miniatura, como na Análise: a grade abre dezenas de fotos de
  -- uma vez, e sem ela cada abertura baixa megabytes de original.
  caminho_min   TEXT,

  /* 'geocall' = veio do PDA, no campo. 'album' = alguém subiu num
     álbum do Google e o robô baixou de lá; pode ser de outro dia.
     'manual' = subida aqui pelo site. As três não valem o mesmo, e a
     tela marca qual é qual — mesma regra que a aba Análise já usa. */
  origem        TEXT NOT NULL DEFAULT 'geocall'
                CHECK (origem IN ('geocall','album','manual')),

  tirada_em     TIME,
  bytes         INT,
  enviada_por   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* Chave única de colunas, não de expressão: é o que o `on_conflict`
   do PostgREST consegue achar quando o robô regrava a mesma coleta. */
ALTER TABLE convias_foto DROP CONSTRAINT IF EXISTS convias_foto_unica;
/* O `tse` ENTRA NA CHAVE porque a `etapa_chave` é vazia em toda foto
   do robô: sem ele a chave vira (OS, arquivo), e duas etapas da mesma
   OS com um arquivo de nome igual perdiam a segunda CALADAS. Na
   analise_foto o `tse` está na chave exatamente por isso. (03/12/2026) */
ALTER TABLE convias_foto ADD CONSTRAINT convias_foto_unica
  UNIQUE (numero_os, etapa_chave, tse, arquivo);
CREATE INDEX IF NOT EXISTS convias_foto_os_idx
  ON convias_foto (numero_os, etapa_chave, tirada_em);

ALTER TABLE convias_foto ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS convias_foto_tudo ON convias_foto;
CREATE POLICY convias_foto_tudo ON convias_foto
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());

GRANT SELECT, INSERT, UPDATE, DELETE ON convias_foto TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE convias_foto_id_seq TO authenticated;
REVOKE ALL ON convias_foto FROM anon;
REVOKE ALL ON SEQUENCE convias_foto_id_seq FROM anon;


-- ------------------------------------------------------------
-- 2. O bucket
--
-- Privado. Quem lê é quem tem a permissão, e a foto chega na tela por
-- URL assinada — link de bucket público vaza para fora da empresa
-- assim que alguém copia o endereço.
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('convias-fotos', 'convias-fotos', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS convias_fotos_ler    ON storage.objects;
DROP POLICY IF EXISTS convias_fotos_subir  ON storage.objects;
DROP POLICY IF EXISTS convias_fotos_apagar ON storage.objects;

CREATE POLICY convias_fotos_ler ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'convias-fotos' AND tem_convias());

CREATE POLICY convias_fotos_subir ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'convias-fotos' AND tem_convias());

CREATE POLICY convias_fotos_apagar ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'convias-fotos' AND tem_convias());


-- ------------------------------------------------------------
-- 3. O pedido de coleta por OS
--
-- A `analise_pedido` nasceu para "este dia, estas equipes". Um pedido
-- de CONVIAS tem uma OS e não tem dia nem equipe.
-- ------------------------------------------------------------
ALTER TABLE analise_pedido ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'dia';
ALTER TABLE analise_pedido ADD COLUMN IF NOT EXISTS numero_os TEXT;
ALTER TABLE analise_pedido ALTER COLUMN dia DROP NOT NULL;

ALTER TABLE analise_pedido DROP CONSTRAINT IF EXISTS analise_pedido_tipo_conhecido;
ALTER TABLE analise_pedido ADD CONSTRAINT analise_pedido_tipo_conhecido
  CHECK (tipo IN ('dia','convias'));

/* AS TRAVAS ANTIGAS NÃO SÃO AFROUXADAS — ELAS PASSAM A VALER POR TIPO.
   Afrouxar sem condicionar abriria a porta para pedido de HOJE na aba
   Análise, que é justamente o que o CHECK original impede: "o dia de
   hoje não entra: ele ainda não acabou, e etapa que fecha às 17h
   apareceria como inexistente numa análise feita ao meio-dia". */
ALTER TABLE analise_pedido DROP CONSTRAINT IF EXISTS analise_pedido_dia_passado;
ALTER TABLE analise_pedido ADD CONSTRAINT analise_pedido_dia_passado CHECK (
  CASE WHEN tipo = 'dia'
       THEN dia IS NOT NULL AND dia < CURRENT_DATE
       ELSE true END
);

ALTER TABLE analise_pedido DROP CONSTRAINT IF EXISTS analise_pedido_tem_equipe;
ALTER TABLE analise_pedido ADD CONSTRAINT analise_pedido_tem_equipe CHECK (
  CASE WHEN tipo = 'dia'
       THEN cardinality(equipes) > 0
       ELSE true END
);

ALTER TABLE analise_pedido DROP CONSTRAINT IF EXISTS analise_pedido_convias_tem_os;
ALTER TABLE analise_pedido ADD CONSTRAINT analise_pedido_convias_tem_os CHECK (
  CASE WHEN tipo = 'convias'
       THEN numero_os IS NOT NULL AND length(btrim(numero_os)) > 0
       ELSE true END
);

/* DOIS CLIQUES IMPACIENTES VIRAM DUAS COLETAS DE VINTE MINUTOS no
   GEOCALL. O índice do tipo 'dia' já existia; este é o irmão dele
   para o tipo 'convias'. */
CREATE UNIQUE INDEX IF NOT EXISTS analise_pedido_convias_sem_repetir_idx
  ON analise_pedido (numero_os)
  WHERE tipo = 'convias' AND estado IN ('na_fila','coletando');

-- Quem pode pedir coleta de CONVIAS é quem tem a aba. A política de
-- INSERT que já existe é de quem tem a Análise, então esta é a irmã.
DROP POLICY IF EXISTS analise_pedido_convias_criar ON analise_pedido;
CREATE POLICY analise_pedido_convias_criar ON analise_pedido
  FOR INSERT TO authenticated
  WITH CHECK (tipo = 'convias' AND tem_convias());

-- Ler o próprio pedido de CONVIAS, para a tela saber que ele está na
-- fila e não oferecer o botão de novo.
DROP POLICY IF EXISTS analise_pedido_convias_ler ON analise_pedido;
CREATE POLICY analise_pedido_convias_ler ON analise_pedido
  FOR SELECT TO authenticated
  USING (tipo = 'convias' AND tem_convias());

REVOKE ALL ON analise_pedido FROM anon;


-- ============================================================
-- CONFERÊNCIA — um bloco de cada vez
-- ============================================================

-- ⚠ TODAS AS CONFERÊNCIAS DESTE ARQUIVO ESTÃO COMENTADAS DE
--   PROPÓSITO, e as que dão erro têm de ser rodadas SOZINHAS.
--
--   O SQL Editor do Supabase manda o conteúdo todo numa consulta só,
--   e várias instruções numa consulta só rodam numa TRANSAÇÃO: um
--   erro no fim desfaz tudo o que veio antes. Com a conferência (A)
--   solta aqui embaixo, rodar este arquivo criava a tabela, o bucket,
--   as três políticas e as colunas novas — e jogava tudo fora no
--   último comando, sem avisar. Depois a aba reclamava de tabela que
--   não existe e ninguém ligava uma coisa à outra. (03/12/2026)

-- (A) As travas antigas CONTINUAM valendo para a Análise: este INSERT
--     tem de FALHAR com "analise_pedido_dia_passado". Rode SOZINHO.
-- INSERT INTO analise_pedido (dia, equipes) VALUES (CURRENT_DATE, ARRAY['QUALQUER']);

-- (B) E um pedido de CONVIAS sem OS também tem de FALHAR, com
--     "analise_pedido_convias_tem_os".
-- INSERT INTO analise_pedido (tipo, equipes) VALUES ('convias', ARRAY[]::text[]);

-- (C) O pedido repetido: o PRIMEIRO passa, o SEGUNDO tem de falhar
--     com "analise_pedido_convias_sem_repetir_idx".
-- INSERT INTO analise_pedido (tipo, numero_os, equipes)
--   VALUES ('convias','2638681294', ARRAY[]::text[]);
-- INSERT INTO analise_pedido (tipo, numero_os, equipes)
--   VALUES ('convias','2638681294', ARRAY[]::text[]);
-- -- e limpe o que passou:
-- DELETE FROM analise_pedido WHERE tipo='convias' AND numero_os='2638681294';

-- (D) A chave anônima não alcança nada: as duas têm de vir VAZIAS.
-- SELECT grantee, privilege_type FROM information_schema.role_table_grants
--  WHERE grantee='anon' AND table_name IN ('convias_foto','analise_pedido');

-- (E) O bucket existe e é privado.
-- SELECT id, public FROM storage.buckets WHERE id = 'convias-fotos';


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP POLICY IF EXISTS convias_fotos_ler ON storage.objects;
-- DROP POLICY IF EXISTS convias_fotos_subir ON storage.objects;
-- DROP POLICY IF EXISTS convias_fotos_apagar ON storage.objects;
-- DROP TABLE IF EXISTS convias_foto;
-- DROP INDEX IF EXISTS analise_pedido_convias_sem_repetir_idx;
-- ALTER TABLE analise_pedido DROP COLUMN IF EXISTS tipo, DROP COLUMN IF EXISTS numero_os;
-- (as travas antigas voltam ao original rodando de novo o trecho
--  correspondente do sql/analise_fotos.sql)
