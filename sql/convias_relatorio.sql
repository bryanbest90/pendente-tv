-- ============================================================
-- CONVIAS: O RELATÓRIO TÉCNICO DE VISTORIA
--
-- Rode DEPOIS do sql/convias_foto.sql.
--
-- O QUE ISTO RESOLVE
-- Responder um CONVIAS finalizado para a prefeitura é montar um
-- documento à mão: copiar fotos do GEOCALL, colar no Word, escrever o
-- cabeçalho, repetir a nota em toda página.
--   "Quero melhorar isso, a pessoa apenas clica em gerar relatório,
--    seleciona as fotos que ela deseja e o pendente-tv cria esse
--    relatório padrão em pdf." (Bryan, 02/12/2026)
-- O modelo que ele mandou em 04/12/2026 é o
-- `DI - ESTRADA DO PORTO 98 - POLO INTERLAGOS.pdf`, e tudo aqui sai
-- dele — não de suposição sobre como um relatório deveria ser.
--
-- O RELATÓRIO É DO CASO (ENDEREÇO), NÃO DA OS. O cabeçalho do modelo
-- traz DUAS OS na mesma linha — `O.S: 2646158346 e 2646156018` —, que
-- são dois serviços no mesmo buraco. É por isso que esta tabela tem
-- `caso_chave` como chave, e não `numero_os`.
--   (Bryan, 04/12/2026, perguntado porque ele tinha escrito "dentro de
--    cada OS" e o modelo dizia outra coisa: "por caso (endereço),
--    juntando as OS")
--
-- O QUE O MODELO TEM, CAMPO A CAMPO
--   cabeçalho (só na 1ª página): ENDEREÇO, Nº, ASFALTO, PROCESSO,
--     DATA, O.S, METRAGEM
--   corpo: blocos, cada um com uma faixa azul e UMA foto. A faixa diz
--     `LOCAL` na primeira (o estado em que se encontrou) e `DEPOIS`
--     nas outras.
--   rodapé: a Nota, REPETIDA em todas as três páginas, terminando em
--     "Metragem executada:" e "Revestimento:".
--
-- TRÊS CAMPOS NÃO EXISTEM EM LUGAR NENHUM DO NOSSO BANCO — PROCESSO,
-- METRAGEM e ASFALTO. Eles são digitados, e ficam guardados no caso:
-- refazendo o relatório do mesmo buraco (a prefeitura devolveu, chegou
-- foto nova), já vem preenchido.
--   (Bryan, 04/12/2026: "digitar e guardar no caso")
--
-- ENDEREÇO, Nº, O.S e DATA saem do que já temos: a `v_convias_caso` e
-- a `v_convias_linha_tempo`. Campo que o banco sabe, o banco preenche;
-- pedir à pessoa o que já está ali é convite a divergência.
-- ============================================================

-- ------------------------------------------------------------
-- 1. O cabeçalho e a nota de cada caso
--
-- Uma linha por caso, criada na primeira vez que alguém monta o
-- relatório. `metragem` é TEXTO e não número: o modelo escreve
-- "4,00 x 4,00", que são duas medidas num campo só, e transformar
-- isso em dois números daria trabalho para devolver exatamente a
-- mesma string na hora de imprimir.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_relatorio (
  caso_chave          TEXT PRIMARY KEY,
  /* ENDEREÇO E Nº DÃO PARA CORRIGIR, e nulo significa "usa o do caso".
     Eles vêm da `os_entrada`, que é digitação do GEOCALL e já chegou
     torta antes — o projeto tem o caso medido das ruas que não
     casavam com a biblioteca de coordenadas por causa do rótulo. Num
     documento que vai para a prefeitura, endereço errado sem jeito de
     arrumar é pior que campo vazio. Guardados aqui, a correção vale
     para as próximas versões do mesmo relatório. */
  endereco            TEXT,
  numero              TEXT,
  processo            TEXT,
  metragem            TEXT,
  asfalto             TEXT,
  /* A DATA DO MODELO é 30/11/2026, e o serviço foi executado em 24/11.
     Então ela é a data do DOCUMENTO, não a da execução — por isso é
     digitável, com a de hoje sugerida pela tela. */
  data_relatorio      DATE,
  nota                TEXT,
  atualizado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_por      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  atualizado_por_nome TEXT
);

-- ------------------------------------------------------------
-- 2. As fotos escolhidas, e o que cada uma é
--
-- A ESCOLHA FICA GUARDADA, e não só na tela. Este documento vai para
-- a prefeitura e volta: quem reabre o caso daqui a um mês precisa ver
-- o que foi enviado, não uma grade em branco para escolher de novo.
--
-- `rotulo` é a faixa azul. O modelo só usa dois valores, e o CHECK
-- guarda isso: inventar um terceiro aqui faria o PDF sair diferente do
-- que a prefeitura está acostumada a receber.
--
-- `ON DELETE CASCADE`: apagando a foto, a escolha some junto. Sem
-- isso o relatório tentaria imprimir uma foto que não existe mais, e
-- o buraco apareceria só na hora de gerar.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_relatorio_foto (
  caso_chave  TEXT NOT NULL,
  foto_id     BIGINT NOT NULL REFERENCES convias_foto(id) ON DELETE CASCADE,
  rotulo      TEXT NOT NULL DEFAULT 'DEPOIS'
              CONSTRAINT convias_relatorio_foto_rotulo
              CHECK (rotulo IN ('LOCAL','DEPOIS')),
  posicao     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (caso_chave, foto_id)
);
CREATE INDEX IF NOT EXISTS convias_relatorio_foto_ordem_idx
  ON convias_relatorio_foto (caso_chave, posicao);

/* Colunas por ALTER, e não só no CREATE: o `IF NOT EXISTS` não
   acrescenta coluna em tabela que já existe, e este arquivo vai ser
   rodado de novo. Mesma razão do `DROP VIEW` na frente das views. */
ALTER TABLE convias_relatorio ADD COLUMN IF NOT EXISTS endereco TEXT;
ALTER TABLE convias_relatorio ADD COLUMN IF NOT EXISTS numero   TEXT;

-- ------------------------------------------------------------
-- 3. Os modelos de Nota
--
-- A Nota do modelo não é texto genérico: ela cita o decreto, nomeia o
-- serviço e explica por que o reparo foi pontual. Reescrever isso a
-- cada relatório é onde o erro entra — um decreto errado num documento
-- que vai para a prefeitura.
--   (Bryan, 04/12/2026: "modelos prontos, que dá para editar")
--
-- O QUE NÃO ENTRA NO MODELO: as linhas "Metragem executada:" e
-- "Revestimento:". Elas são o cabeçalho repetido no rodapé, e o PDF as
-- escreve sozinho a partir do `metragem` e do `asfalto`. Deixá-las no
-- texto faria a pessoa digitar a mesma medida duas vezes, e um dia as
-- duas vão divergir.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_nota_modelo (
  id              BIGSERIAL PRIMARY KEY,
  titulo          TEXT NOT NULL,
  texto           TEXT NOT NULL,
  ordem           INT NOT NULL DEFAULT 100,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_por_nome TEXT,
  CONSTRAINT convias_nota_modelo_tem_texto CHECK (length(btrim(texto)) > 0)
);

/* O PRIMEIRO MODELO É O TEXTO DO RELATÓRIO QUE O BRYAN MANDOU, letra
   por letra, inclusive o número do decreto. Não é exemplo inventado:
   é o que a empresa já manda hoje, e é a única versão que a gente sabe
   que a prefeitura aceita. `WHERE NOT EXISTS` para o arquivo poder ser
   rodado de novo sem duplicar. */
INSERT INTO convias_nota_modelo (titulo, texto, ordem)
SELECT 'Nivelamento de caixa de parada — reparo pontual',
       'Executado o serviço de nivelamento da caixa de parada, em atendimento ao '
       || 'Decreto nº 58.756/19, conforme evidências fotográficas. Ressaltamos que a '
       || 'intervenção foi realizada como reparo pontual, considerando que a via '
       || 'apresenta diversas avarias preexistentes, não sendo tecnicamente viável o '
       || 'nivelamento de toda a área.', 10
 WHERE NOT EXISTS (SELECT 1 FROM convias_nota_modelo WHERE ordem = 10);


-- ------------------------------------------------------------
-- 3b. O logotipo do cabeçalho
--
-- O modelo traz a marca da Sabesp no canto do cabeçalho. Ela é marca
-- registrada deles, então o site NÃO a desenha nem a embute: a
-- imagem é ENVIADA pelo Bryan, que já a usa nos documentos da
-- empresa, e fica guardada no mesmo bucket das fotos. Até ela chegar,
-- o PDF sai com a célula vazia — documento com a marca redesenhada
-- por mim seria pior que documento sem marca.
--
-- Uma tabela de chave e valor porque isto é configuração de uma linha
-- só; criar uma tabela por ajuste futuro é que daria bagunça.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_config (
  chave TEXT PRIMARY KEY,
  valor TEXT,
  mexido_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- 4. Permissões
--
-- Mesma trava das outras tabelas da aba: a aba CONVIAS é do Bryan
-- ("não, por enquanto só eu"), e a trava mora no banco. O REVOKE vem
-- antes do GRANT porque o Supabase dá acesso ao anon por DEFAULT
-- PRIVILEGES.
--
-- Aqui, diferente da `convias_coleta`, authenticated ESCREVE: é a
-- pessoa que monta o relatório. Quem pode é a política de RLS.
-- ------------------------------------------------------------
ALTER TABLE convias_relatorio       ENABLE ROW LEVEL SECURITY;
ALTER TABLE convias_relatorio_foto  ENABLE ROW LEVEL SECURITY;
ALTER TABLE convias_nota_modelo     ENABLE ROW LEVEL SECURITY;
ALTER TABLE convias_config          ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS convias_relatorio_tudo      ON convias_relatorio;
DROP POLICY IF EXISTS convias_relatorio_foto_tudo ON convias_relatorio_foto;
DROP POLICY IF EXISTS convias_nota_modelo_tudo    ON convias_nota_modelo;
DROP POLICY IF EXISTS convias_config_tudo         ON convias_config;
CREATE POLICY convias_relatorio_tudo ON convias_relatorio
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());
CREATE POLICY convias_relatorio_foto_tudo ON convias_relatorio_foto
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());
CREATE POLICY convias_nota_modelo_tudo ON convias_nota_modelo
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());
CREATE POLICY convias_config_tudo ON convias_config
  FOR ALL TO authenticated USING (tem_convias()) WITH CHECK (tem_convias());

REVOKE ALL ON convias_relatorio, convias_relatorio_foto, convias_nota_modelo,
              convias_config FROM anon;
REVOKE ALL ON SEQUENCE convias_nota_modelo_id_seq FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE
   ON convias_relatorio, convias_relatorio_foto, convias_nota_modelo,
      convias_config TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE convias_nota_modelo_id_seq TO authenticated;


-- ============================================================
-- CONFERÊNCIA — descomente uma de cada vez
-- ============================================================

-- (A) O modelo de Nota entrou, e UMA vez só mesmo rodando o arquivo
--     duas vezes.
SELECT id, ordem, titulo, length(texto) AS letras FROM convias_nota_modelo ORDER BY ordem;

-- (B) O rótulo só aceita o que o modelo usa: esta linha tem de DAR
--     ERRO (violação do convias_relatorio_foto_rotulo).
-- INSERT INTO convias_relatorio_foto (caso_chave, foto_id, rotulo)
-- VALUES ('x', (SELECT min(id) FROM convias_foto), 'DURANTE');

-- (C) Apagar a foto leva a escolha junto (o ON DELETE CASCADE).
--     Rode dentro de um BEGIN/ROLLBACK para não perder foto de verdade.
-- BEGIN;
--   INSERT INTO convias_relatorio_foto (caso_chave, foto_id, posicao)
--   VALUES ('teste', (SELECT min(id) FROM convias_foto), 1);
--   DELETE FROM convias_foto WHERE id = (SELECT min(id) FROM convias_foto);
--   SELECT count(*) AS tem_de_dar_zero FROM convias_relatorio_foto WHERE caso_chave='teste';
-- ROLLBACK;

-- (D) A chave do caso bate com a da aba: zero linhas órfãs.
-- SELECT r.caso_chave FROM convias_relatorio r
--  WHERE NOT EXISTS (SELECT 1 FROM v_convias_caso c WHERE c.caso_chave = r.caso_chave);


-- ============================================================
-- DESFAZER
-- ============================================================
-- DROP TABLE IF EXISTS convias_relatorio_foto;
-- DROP TABLE IF EXISTS convias_relatorio;
-- DROP TABLE IF EXISTS convias_nota_modelo;
