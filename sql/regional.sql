-- ============================================================
-- A REGIONAL SANTO AMARO — UMA CARTEIRA À PARTE.
--
-- (Bryan, 16/12/2026: "mais uma regional ao pendente, porém essa ficará
--  separada em tudo, ela nem deverá contar no geral, será uma vista
--  separada, por enquanto só com a aba pendente... se chamará Santo
--  Amaro, e quem pode visualizar eu decido nas caixinhas". O recorte é
--  o ATO 50 do relatório da carteira — ele escreveu "SF 50" e corrigiu
--  no mesmo dia: "me equivoquei, é o ATO 50, não o SF".)
--
-- POR QUE TABELAS PRÓPRIAS, e não mais linhas na `pendente_os`:
--
--   1. "Separada em tudo" tem de valer sem ninguém lembrar. A
--      `pendente_os` é lida por dezenas de coisas — o Geral, o Mapa, o
--      Itinerário, o gatilho que alimenta a coluna Entradas, a foto
--      diária, o CONVIAS, o histórico do gráfico. Pondo o ATO 50 lá
--      dentro, cada uma delas teria de aprender a ignorá-lo, e a que
--      esquecesse passaria a contar Santo Amaro calada.
--   2. "Quem pode visualizar eu decido nas caixinhas" tem de ser trava
--      do BANCO. A `pendente_os` é lida por toda conta liberada — e,
--      desde 10/12, toda conta criada é liberada. Numa tabela própria a
--      regra é uma linha: só lê quem tem a caixinha (ou é admin).
--
-- O QUE ESTE ARQUIVO FAZ (pode rodar mais de uma vez):
--
--   1. a caixinha `perfis.pode_santo_amaro` (aba Admin). Na PRIMEIRA
--      rodada marca quem é admin; rodar de novo não remarca ninguém;
--   2. `regional_os` (a carteira de agora), `regional_meta` (quando foi
--      gravada e quantas linhas) e `regional_historico` (o retrato de
--      cada dia, para o gráfico) — fechadas a anônimo, e a conta logada
--      só lê as regionais cuja caixinha tem;
--  2b. `regional_nota`: as observações e etiquetas da regional, numa
--      tabela DELA. Se fossem para a `os_nota`, a etiqueta CONVIAS de
--      uma OS de Santo Amaro apareceria na aba CONVIAS do polo e
--      mandaria o robô de fotos atrás dela, e toda etiqueta entraria
--      na aba Etiquetas do polo. A tabela nasce como CÓPIA DA FORMA da
--      `os_nota` que está no banco (`LIKE`), e não do arquivo do
--      repositório — a `os_nota` mudou em quatro arquivos e o banco é
--      quem sabe como ela está. Quem vê a regional lê e grava nota
--      ("se a aba tiver habilitada, tem acesso a tudo menos importar").
--      COLUNA NOVA NA `os_nota` UM DIA: acrescentar aqui também, senão
--      o site manda a coluna e a nota da regional é recusada;
--   3. `minhas_regionais()`: quais regionais a conta que pergunta vê;
--   4. `regional_trocar(...)`: grava a carteira da regional numa
--      transação só (o molde da `pendente_trocar`). Chamam o ROBÔ e a
--      IMPORTAÇÃO MANUAL do site — esta só para quem tem a caixinha
--      Importar E vê a regional (Bryan, 16/12/2026: "quero poder
--      importar manualmente sto amaro também");
--   5. o ENSAIO, dentro do arquivo: grava duas linhas de mentira, lê
--      vestindo uma conta de verdade sem a caixinha (tem de vir ZERO,
--      e a nota dela é recusada), com a caixinha (as duas, e grava
--      nota), como admin (as duas), como anônimo (recusado), confere
--      que a conta logada não grava a carteira, que carteira vazia e
--      contagem errada são recusadas — e DESFAZ tudo.
--      Falhando qualquer conferência, nada deste arquivo fica no banco.
--
-- QUEM ALIMENTA: o `robo-geocall`, na mesma rodada de hora em hora, com
-- o MESMO relatório — o ATO 50 já vem nele e era jogado fora pelo
-- filtro de ATC. Sem este arquivo no banco o robô só escreve uma linha
-- no log e segue; a ordem de rodar isto e atualizar o robô não importa.
--
-- O NOME COMEÇA COM `pode_`, e isso tem consequência: a
-- `conta_liberada()` conta toda coluna `pode_...` como permissão. Quem
-- tiver SÓ esta caixinha é conta liberada e lê a carteira do polo pelo
-- banco — como toda conta criada já lê (decisão de 10/12/2026). É o que
-- deixa as notas e a régua de prazo funcionarem na vista da regional.
-- O que este arquivo tranca é o OUTRO sentido: Santo Amaro só para quem
-- tem a caixinha.
--
-- OUTRA REGIONAL NO FUTURO: uma coluna `pode_<nome>` na `perfis`, uma
-- linha a mais no VALUES da `minhas_regionais()`, e o robô e o site
-- ganham a entrada dela. As três tabelas já têm a coluna `regional`.
--
-- PARA DESFAZER: está comentado no fim do arquivo.
-- ============================================================

CREATE TABLE IF NOT EXISTS regional_resultado (
  n     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  linha text NOT NULL
);
ALTER TABLE regional_resultado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON regional_resultado FROM PUBLIC, anon, authenticated;
DELETE FROM regional_resultado WHERE true;

DO $regional$
DECLARE
  primeira  boolean;
  uid       uuid;
  antes     text;
  depois    text;
  n_antes   bigint;
  n_depois  bigint;
  -- o que o ensaio mede
  n_sem     bigint;  n_com bigint;  n_adm bigint;
  m_sem     bigint;  h_sem bigint;  h_com bigint;
  nota_sem  bigint;  nota_com bigint;
  sem_gravou_nota boolean := true;
  com_gravou_nota boolean := false;
  nota_de_outra   boolean := true;
  anon_leu  boolean := true;
  logada_gravou boolean := true;
  so_caixinha_gravou boolean := true;
  importador_gravou  boolean := false;
  importador_n       bigint;
  so_importar_gravou boolean := true;
  vazia_passou  boolean := true;
  cortada_passou boolean := true;
  ordem_ok  boolean;
  ms        integer;
BEGIN
  -- ---------- 1. a caixinha ----------
  SELECT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'perfis'
                        AND column_name = 'pode_santo_amaro') INTO primeira;
  ALTER TABLE public.perfis ADD COLUMN IF NOT EXISTS pode_santo_amaro boolean NOT NULL DEFAULT false;
  IF primeira THEN
    UPDATE public.perfis SET pode_santo_amaro = true WHERE admin;
  END IF;

  -- ---------- 2. as três tabelas ----------
  CREATE TABLE IF NOT EXISTS public.regional_os (
    id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    regional text  NOT NULL,
    dados    jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS regional_os_regional_id ON public.regional_os (regional, id);

  CREATE TABLE IF NOT EXISTS public.regional_meta (
    regional   text PRIMARY KEY,
    updated_at timestamptz NOT NULL DEFAULT now(),
    total_rows integer     NOT NULL DEFAULT 0,
    arquivo    text
  );

  -- A mesma forma da `pendente_historico` (dia, unidade, família, no
  -- prazo, fora, total), de propósito: o gráfico do site já sabe ler.
  CREATE TABLE IF NOT EXISTS public.regional_historico (
    dia        date    NOT NULL,
    regional   text    NOT NULL,
    unidade    text    NOT NULL,
    familia    text    NOT NULL,
    no_prazo   integer NOT NULL DEFAULT 0,
    fora_prazo integer NOT NULL DEFAULT 0,
    total      integer NOT NULL DEFAULT 0,
    PRIMARY KEY (dia, regional, unidade, familia)
  );

  -- ---------- 2b. as notas da regional ----------
  IF to_regclass('public.os_nota') IS NULL THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: não achei a tabela os_nota neste banco — as notas da regional são uma cópia da forma dela.';
  END IF;
  CREATE TABLE IF NOT EXISTS public.regional_nota
    (LIKE public.os_nota INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES);
  ALTER TABLE public.regional_nota ADD COLUMN IF NOT EXISTS regional text;
  ALTER TABLE public.regional_nota ALTER COLUMN regional SET NOT NULL;
  -- A caixa alta de quem pediu a prioridade, igual à da os_nota — só
  -- se a função e a coluna existirem neste banco.
  IF to_regprocedure('public.os_nota_prioridade_caixa_alta()') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'regional_nota' AND column_name = 'prioridade_por') THEN
    DROP TRIGGER IF EXISTS trg_regional_nota_prioridade ON public.regional_nota;
    CREATE TRIGGER trg_regional_nota_prioridade
      BEFORE INSERT OR UPDATE ON public.regional_nota
      FOR EACH ROW EXECUTE FUNCTION public.os_nota_prioridade_caixa_alta();
  END IF;
  ALTER TABLE public.regional_nota ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.regional_nota FROM PUBLIC, anon, authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.regional_nota TO authenticated;
  GRANT ALL ON public.regional_nota TO service_role;

  ALTER TABLE public.regional_os        ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.regional_meta      ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.regional_historico ENABLE ROW LEVEL SECURITY;

  REVOKE ALL ON public.regional_os, public.regional_meta, public.regional_historico
    FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.regional_os, public.regional_meta, public.regional_historico TO authenticated;
  GRANT ALL    ON public.regional_os, public.regional_meta, public.regional_historico TO service_role;

  -- ---------- 3. quais regionais a conta vê ----------
  -- Devolve uma LISTA, e não "vejo esta?": a regra das tabelas pergunta
  -- UMA vez por consulta (o `(SELECT ...)` na política), em vez de uma
  -- vez por linha — a lição das 600 mil linhas do fechar_logado.sql.
  CREATE OR REPLACE FUNCTION public.minhas_regionais()
  RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
    SELECT COALESCE(
      (SELECT ARRAY(SELECT t.r
                      FROM (VALUES ('santo_amaro', f.pode_santo_amaro OR f.admin)) AS t(r, ok)
                     WHERE t.ok)
         FROM perfis f WHERE f.id = auth.uid()),
      '{}'::text[]);
  $f$;
  REVOKE ALL ON FUNCTION public.minhas_regionais() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.minhas_regionais() TO authenticated, service_role;

  DROP POLICY IF EXISTS regional_os_ler        ON public.regional_os;
  DROP POLICY IF EXISTS regional_meta_ler      ON public.regional_meta;
  DROP POLICY IF EXISTS regional_historico_ler ON public.regional_historico;
  CREATE POLICY regional_os_ler ON public.regional_os FOR SELECT TO authenticated
    USING (regional = ANY ((SELECT public.minhas_regionais())::text[]));
  CREATE POLICY regional_meta_ler ON public.regional_meta FOR SELECT TO authenticated
    USING (regional = ANY ((SELECT public.minhas_regionais())::text[]));
  CREATE POLICY regional_historico_ler ON public.regional_historico FOR SELECT TO authenticated
    USING (regional = ANY ((SELECT public.minhas_regionais())::text[]));
  -- Nota: quem vê a regional lê, grava e apaga — e só nas regionais que vê.
  DROP POLICY IF EXISTS regional_nota_tudo ON public.regional_nota;
  CREATE POLICY regional_nota_tudo ON public.regional_nota FOR ALL TO authenticated
    USING      (regional = ANY ((SELECT public.minhas_regionais())::text[]))
    WITH CHECK (regional = ANY ((SELECT public.minhas_regionais())::text[]));

  -- ---------- 4. a troca, numa transação só ----------
  -- `DELETE`, e NÃO `TRUNCATE`: TRUNCATE mostra a tabela vazia a quem
  -- já estava lendo (ver sql/pendente_troca.sql). Carteira vazia e
  -- contagem que não bate são recusadas, e a anterior fica.
  CREATE OR REPLACE FUNCTION public.regional_trocar(p_regional text, p_linhas jsonb, p_total integer,
                                                    p_arquivo text DEFAULT NULL)
  RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $corpo$
  DECLARE
    n integer;
  BEGIN
    -- A TRAVA, de duas peças (o molde do `convias_enfileirar` e do
    -- `limpar_pendente`): sem identidade é o robô (chave de serviço) e
    -- passa; com identidade, a conta precisa da caixinha Importar E de
    -- ver esta regional. O anônimo também vem sem identidade — quem o
    -- barra é o `REVOKE ... FROM PUBLIC, anon` lá embaixo.
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM perfis f
          WHERE f.id = auth.uid() AND COALESCE(f.pode_importar, false)
            AND p_regional = ANY (minhas_regionais())) THEN
      RAISE EXCEPTION 'regional_trocar: importar % exige a caixinha Importar e a caixinha da regional', p_regional
        USING ERRCODE = '42501';
    END IF;
    IF p_regional IS NULL OR p_regional !~ '^[a-z][a-z_]{1,40}$' THEN
      RAISE EXCEPTION 'regional_trocar: nome de regional estranho (%)', COALESCE(p_regional, 'nada');
    END IF;
    IF p_linhas IS NULL OR jsonb_typeof(p_linhas) <> 'array' THEN
      RAISE EXCEPTION 'regional_trocar: esperava a lista de serviços, veio %', COALESCE(jsonb_typeof(p_linhas), 'nada');
    END IF;
    n := jsonb_array_length(p_linhas);
    IF n = 0 THEN
      RAISE EXCEPTION 'regional_trocar: carteira VAZIA recusada — a anterior fica no lugar';
    END IF;
    IF p_total IS DISTINCT FROM n THEN
      RAISE EXCEPTION 'regional_trocar: chegaram % linhas e o remetente disse % — pedido cortado, a carteira anterior fica', n, p_total;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('regional_trocar:' || p_regional));

    DELETE FROM regional_os WHERE regional = p_regional;
    INSERT INTO regional_os (regional, dados)
    SELECT p_regional, e.linha
      FROM jsonb_array_elements(p_linhas) WITH ORDINALITY AS e(linha, ordem)
     ORDER BY e.ordem;

    INSERT INTO regional_meta (regional, updated_at, total_rows, arquivo)
    VALUES (p_regional, clock_timestamp(), n, p_arquivo)
    ON CONFLICT (regional) DO UPDATE
       SET updated_at = EXCLUDED.updated_at, total_rows = EXCLUDED.total_rows, arquivo = EXCLUDED.arquivo;
    RETURN n;
  END
  $corpo$;
  REVOKE ALL ON FUNCTION public.regional_trocar(text, jsonb, integer, text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.regional_trocar(text, jsonb, integer, text) TO authenticated, service_role;

  -- ---------- 5. o ensaio ----------
  -- A conta do ensaio é uma que NÃO é admin, de propósito: o ensaio
  -- precisa de uma conta "sem nada", e tirar o admin de quem é o único
  -- admin o gatilho `trg_perfis_ultimo_admin` recusa (com razão).
  SELECT id INTO uid FROM perfis ORDER BY admin, criado_em, id LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: não há conta nenhuma em perfis para ensaiar.';
  END IF;
  IF (SELECT admin FROM perfis WHERE id = uid) AND (SELECT count(*) FROM perfis WHERE admin) <= 1 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a única conta que existe é o único admin, e o ensaio precisa de uma conta comum para provar que quem não tem a caixinha não lê. Crie outra conta no site e rode de novo.';
  END IF;
  SELECT to_jsonb(p)::text INTO antes FROM perfis p WHERE p.id = uid;
  SELECT count(*) INTO n_antes FROM regional_os;

  BEGIN
    -- contagem errada e carteira vazia: as duas têm de ser recusadas
    BEGIN
      PERFORM regional_trocar('santo_amaro', '[{"Número OS":"ENSAIO-1"}]'::jsonb, 2, 'ensaio');
    EXCEPTION WHEN OTHERS THEN cortada_passou := false;
    END;
    BEGIN
      PERFORM regional_trocar('santo_amaro', '[]'::jsonb, 0, 'ensaio');
    EXCEPTION WHEN OTHERS THEN vazia_passou := false;
    END;

    -- uma nota de mentira, gravada pelo dono, para a conta sem a
    -- caixinha ter o que NÃO ler
    INSERT INTO regional_nota (numero_os, tss, nota, regional) VALUES ('ENSAIO-1', 'ENSAIO', 'ENSAIO', 'santo_amaro');

    -- a gravação de verdade, com duas linhas de mentira
    ms := regional_trocar('santo_amaro',
            '[{"Número OS":"ENSAIO-1","ATO":"50"},{"Número OS":"ENSAIO-2","ATO":"50"}]'::jsonb, 2, 'ensaio');
    SELECT (array_agg(dados->>'Número OS' ORDER BY id)) = ARRAY['ENSAIO-1','ENSAIO-2']
      INTO ordem_ok FROM regional_os WHERE regional = 'santo_amaro';
    INSERT INTO regional_historico (dia, regional, unidade, familia, no_prazo, fora_prazo, total)
    VALUES ('1900-01-01', 'santo_amaro', 'Santo Amaro', 'ENSAIO', 1, 1, 2);

    -- conta logada SEM a caixinha e sem ser admin: zero em tudo
    UPDATE perfis SET pode_santo_amaro = false, admin = false, pode_importar = false WHERE id = uid;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n_sem FROM regional_os;
    SELECT count(*) INTO m_sem FROM regional_meta;
    SELECT count(*) INTO h_sem FROM regional_historico;
    SELECT count(*) INTO nota_sem FROM regional_nota;
    BEGIN
      INSERT INTO regional_nota (numero_os, tss, nota, regional) VALUES ('ENSAIO-9', 'ENSAIO', 'ENSAIO', 'santo_amaro');
    EXCEPTION WHEN insufficient_privilege THEN sem_gravou_nota := false;
    END;
    -- ...e ela não grava, nem direto nem pela função
    BEGIN
      PERFORM regional_trocar('santo_amaro', '[{"Número OS":"INVASOR"}]'::jsonb, 1, 'ensaio');
    EXCEPTION WHEN insufficient_privilege THEN logada_gravou := false;
    END;
    IF NOT logada_gravou THEN
      logada_gravou := true;
      BEGIN
        INSERT INTO regional_os (regional, dados) VALUES ('santo_amaro', '{"Número OS":"INVASOR"}');
      EXCEPTION WHEN insufficient_privilege THEN logada_gravou := false;
      END;
    END IF;
    RESET ROLE;

    -- COM a caixinha (e sem Importar)
    UPDATE perfis SET pode_santo_amaro = true, admin = false, pode_importar = false WHERE id = uid;
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n_com FROM regional_os;
    SELECT count(*) INTO h_com FROM regional_historico WHERE familia = 'ENSAIO';
    -- quem vê a regional grava nota nela...
    BEGIN
      INSERT INTO regional_nota (numero_os, tss, nota, regional) VALUES ('ENSAIO-2', 'ENSAIO', 'ENSAIO', 'santo_amaro');
      com_gravou_nota := true;
    EXCEPTION WHEN OTHERS THEN com_gravou_nota := false;
    END;
    SELECT count(*) INTO nota_com FROM regional_nota WHERE tss = 'ENSAIO';
    -- ...e não numa regional que não é a dela
    BEGIN
      INSERT INTO regional_nota (numero_os, tss, nota, regional) VALUES ('ENSAIO-3', 'ENSAIO', 'ENSAIO', 'outra_regional');
    EXCEPTION WHEN insufficient_privilege THEN nota_de_outra := false;
    END;
    -- só a caixinha da regional não basta para IMPORTAR
    BEGIN
      PERFORM regional_trocar('santo_amaro', '[{"Número OS":"INVASOR"}]'::jsonb, 1, 'ensaio');
    EXCEPTION WHEN insufficient_privilege THEN so_caixinha_gravou := false;
    END;
    RESET ROLE;


    -- admin, sem a caixinha
    UPDATE perfis SET pode_santo_amaro = false, admin = true WHERE id = uid;
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n_adm FROM regional_os;
    RESET ROLE;

    -- Importar SEM a caixinha da regional: também não
    UPDATE perfis SET pode_santo_amaro = false, admin = false, pode_importar = true WHERE id = uid;
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM regional_trocar('santo_amaro', '[{"Número OS":"INVASOR"}]'::jsonb, 1, 'ensaio');
    EXCEPTION WHEN insufficient_privilege THEN so_importar_gravou := false;
    END;
    RESET ROLE;

    -- (por último: troca a carteira do ensaio)
    -- a caixinha da regional + Importar: a importação manual grava
    UPDATE perfis SET pode_santo_amaro = true, admin = false, pode_importar = true WHERE id = uid;
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM regional_trocar('santo_amaro', '[{"Número OS":"ENSAIO-M"}]'::jsonb, 1, 'ensaio');
      importador_gravou := true;
    EXCEPTION WHEN OTHERS THEN importador_gravou := false;
    END;
    SELECT count(*) INTO importador_n FROM regional_os WHERE dados->>'Número OS' = 'ENSAIO-M';
    RESET ROLE;

    -- anônimo: nem chega à tabela
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
    BEGIN
      PERFORM count(*) FROM regional_os;
    EXCEPTION WHEN insufficient_privilege THEN anon_leu := false;
    END;
    IF NOT anon_leu THEN
      anon_leu := true;
      BEGIN
        PERFORM count(*) FROM regional_nota;
      EXCEPTION WHEN insufficient_privilege THEN anon_leu := false;
      END;
    END IF;
    RESET ROLE;

    RAISE EXCEPTION 'desfaz_o_ensaio';
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    IF SQLERRM <> 'desfaz_o_ensaio' THEN
      RAISE EXCEPTION 'NADA FOI MUDADO: o ensaio não rodou até o fim — %', SQLERRM;
    END IF;
  END;

  SELECT to_jsonb(p)::text INTO depois FROM perfis p WHERE p.id = uid;
  SELECT count(*) INTO n_depois FROM regional_os;
  IF depois IS DISTINCT FROM antes OR n_depois IS DISTINCT FROM n_antes THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o ensaio não foi desfeito por inteiro (a conta usada ou a carteira da regional não voltaram a ser o que eram).';
  END IF;
  IF EXISTS (SELECT 1 FROM regional_os WHERE dados->>'Número OS' LIKE 'ENSAIO-%')
     OR EXISTS (SELECT 1 FROM regional_historico WHERE familia = 'ENSAIO')
     OR EXISTS (SELECT 1 FROM regional_nota WHERE tss = 'ENSAIO') THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: sobrou linha do ensaio na tabela.';
  END IF;

  IF logada_gravou THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: uma conta SEM caixinha nenhuma conseguiu gravar na carteira da regional.';
  END IF;
  IF so_caixinha_gravou THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: uma conta com a caixinha da regional e SEM Importar conseguiu importar a carteira dela.';
  END IF;
  IF so_importar_gravou THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: uma conta com Importar e SEM a caixinha da regional conseguiu importar a carteira dela.';
  END IF;
  IF has_function_privilege('anon', 'public.regional_trocar(text, jsonb, integer, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.minhas_regionais()', 'EXECUTE') THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o anônimo (a chave que vai dentro do site) consegue chamar as funções da regional.';
  END IF;
  IF NOT importador_gravou OR importador_n <> 1 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: quem tem Importar e a caixinha da regional não conseguiu importar (gravou: %, linhas: %).',
      CASE WHEN importador_gravou THEN 'sim' ELSE 'NÃO' END, importador_n;
  END IF;
  IF n_sem <> 0 OR m_sem <> 0 OR h_sem <> 0 OR nota_sem <> 0 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a conta SEM a caixinha leu a regional (% serviços, % no meta, % no histórico, % notas). Tinha de ser zero.', n_sem, m_sem, h_sem, nota_sem;
  END IF;
  IF sem_gravou_nota OR nota_de_outra THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: nota gravada por quem não devia (conta sem a caixinha: %; em regional que a conta não vê: %).',
      CASE WHEN sem_gravou_nota THEN 'GRAVOU' ELSE 'recusada' END, CASE WHEN nota_de_outra THEN 'GRAVOU' ELSE 'recusada' END;
  END IF;
  IF NOT com_gravou_nota OR nota_com <> 2 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: quem tem a caixinha não conseguiu gravar ou ler nota na regional (gravou: %, leu % de 2).',
      CASE WHEN com_gravou_nota THEN 'sim' ELSE 'NÃO' END, nota_com;
  END IF;
  IF n_com <> 2 OR h_com <> 1 OR n_adm <> 2 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: quem devia ler não leu tudo. Com a caixinha: % de 2 serviços, % de 1 no histórico. Admin: % de 2.', n_com, h_com, n_adm;
  END IF;
  IF anon_leu THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o anônimo (a chave que vai dentro do site) conseguiu ler a regional.';
  END IF;
  IF vazia_passou OR cortada_passou THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a troca aceitou o que tinha de recusar (carteira vazia: %, contagem errada: %).',
      CASE WHEN vazia_passou THEN 'ACEITOU' ELSE 'recusou' END, CASE WHEN cortada_passou THEN 'ACEITOU' ELSE 'recusou' END;
  END IF;
  IF ordem_ok IS NOT TRUE OR ms IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a troca não gravou as duas linhas do ensaio na ordem.';
  END IF;

  INSERT INTO regional_resultado (linha) VALUES
    ('1. Caixinha pode_santo_amaro: ' || CASE WHEN primeira THEN 'CRIADA agora, marcada para quem é admin' ELSE 'já existia — ninguém foi remarcado' END),
    ('2. ENSAIO passou e foi desfeito: sem a caixinha lê ZERO e não grava nota · com a caixinha lê tudo e grava nota · admin lê tudo · anônimo é recusado · importar exige Importar + a caixinha (só uma das duas é recusada, nos dois sentidos) · carteira vazia e contagem errada são recusadas');
END
$regional$;

-- ---------- o resultado ----------
SELECT linha AS resultado FROM (
  SELECT row_number() OVER (ORDER BY n)::numeric AS ordem, linha FROM regional_resultado
  UNION ALL
  SELECT 3, '3. Quem vê Santo Amaro hoje: ' || COALESCE(
           (SELECT string_agg(COALESCE(NULLIF(f.nome, ''), f.email) ||
                              CASE WHEN f.pode_santo_amaro THEN '' ELSE ' (por ser admin)' END, ', '
                              ORDER BY COALESCE(NULLIF(f.nome, ''), f.email))
              FROM perfis f WHERE f.pode_santo_amaro OR f.admin), 'ninguém')
  UNION ALL
  SELECT 4, '4. Carteira da regional no banco: ' || COALESCE(
           (SELECT string_agg(m.regional || ' — ' || m.total_rows || ' serviços, gravada em ' ||
                              to_char(m.updated_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI'), ' · ')
              FROM regional_meta m),
           'ainda vazia — o robô grava na próxima rodada, depois do git pull na máquina da nuvem')
  UNION ALL
  SELECT 5, '5. Regras das tabelas (têm de ser 4, todas para authenticated; só a das notas é ALL): ' ||
           (SELECT count(*) || ' — ' || string_agg(tablename || ':' || array_to_string(roles, '+') || ':' || cmd, ', ' ORDER BY tablename)
              FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'regional\_%')
  UNION ALL
  SELECT 6, '6. Anônimo alcança alguma coisa da regional? ' ||
           CASE WHEN has_table_privilege('anon', 'public.regional_os', 'SELECT')
                  OR has_table_privilege('anon', 'public.regional_meta', 'SELECT')
                  OR has_table_privilege('anon', 'public.regional_historico', 'SELECT')
                  OR has_table_privilege('anon', 'public.regional_nota', 'SELECT')
                  OR has_table_privilege('anon', 'public.regional_nota', 'INSERT')
                  OR has_function_privilege('anon', 'public.regional_trocar(text, jsonb, integer, text)', 'EXECUTE')
                  OR has_function_privilege('anon', 'public.minhas_regionais()', 'EXECUTE')
                THEN 'SIM — ME AVISE' ELSE 'não' END
  UNION ALL
  SELECT 7, '7. Importação manual pelo site: ' ||
           CASE WHEN has_function_privilege('authenticated', 'public.regional_trocar(text, jsonb, integer, text)', 'EXECUTE')
                THEN 'LIGADA — para quem tem Importar e a caixinha da regional'
                ELSE 'DESLIGADA (só o robô grava) — ME AVISE' END
) t ORDER BY ordem;

-- ============================================================
-- PARA DESFAZER (apaga a carteira, o histórico e as NOTAS da regional):
--
--   DROP TABLE IF EXISTS regional_os, regional_meta, regional_historico, regional_nota, regional_resultado;
--   DROP FUNCTION IF EXISTS regional_trocar(text, jsonb, integer, text);
--   DROP FUNCTION IF EXISTS minhas_regionais();
--   ALTER TABLE perfis DROP COLUMN IF EXISTS pode_santo_amaro;
--
-- O site e o robô funcionam sem nada disso: a entrada "Santo Amaro"
-- some da lateral e o robô escreve uma linha no log.
-- ============================================================
