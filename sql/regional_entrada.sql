-- ============================================================
-- AS ENTRADAS DA REGIONAL — a coluna Entradas de Santo Amaro.
--
-- (Bryan, 16/12/2026: "para adicionarmos quantos entraram na aba
--  pendente de santo amaro, o que precisamos?" — e, explicado o que
--  era: "pode fazer então".)
--
-- Rode no SQL Editor do Supabase DEPOIS do sql/regional.sql. Pode
-- rodar mais de uma vez. O robô não muda nada.
--
-- COMO FUNCIONA — o mesmo desenho da `os_entrada` do polo:
--   uma tabela que só cresce, alimentada por um GATILHO na carteira da
--   regional. Cada vez que a `regional_trocar` grava a carteira (o robô
--   de hora em hora, ou a importação manual do site), o gatilho anota
--   os serviços (OS + TSS) que ele nunca tinha visto, com a Data
--   Inserção do GEOCALL. Quando o serviço sai da carteira, a anotação
--   fica — por isso a coluna mede o que foi SOLICITADO e não encolhe
--   quando a OS é executada.
--
-- POR QUE TABELA PRÓPRIA, e não a `os_entrada`: Santo Amaro é
-- "separada em tudo". Na `os_entrada` ela entraria na coluna Entradas
-- do polo, no gráfico de entradas, no CONVIAS e na planilha de
-- entradas — e cada um teria de aprender a ignorá-la.
--
-- O GATILHO NÃO USA A `os_entrada_do_jsonb()` DO POLO, de propósito:
-- aquela função já mudou de formato duas vezes (transmissao.sql), e o
-- que está no banco pode não ser o do repositório. A leitura dos campos
-- está escrita aqui dentro, a mesma regra: data "DD/MM/AAAA" do começo
-- do campo, linha sem OS, sem TSS ou sem data não é anotada, e a
-- mensagem de erro do GEOCALL no lugar do serviço ("Exception", "nel
-- campo") também não.
--
-- O PASSADO NÃO VOLTA. Na primeira rodada este arquivo anota os
-- serviços que estão abertos AGORA, com a data verdadeira de cada um.
-- Os que entraram e já saíram antes disso nunca foram vistos por
-- ninguém. Por isso o site marca como INCOMPLETO todo dia até o dia em
-- que a anotação começou (inclusive): o número aparece, e a tela diz
-- que falta coisa nele. Do dia seguinte em diante a conta é completa.
--
-- QUEM LÊ: quem vê a regional (a mesma `minhas_regionais()` das outras
-- tabelas dela). Ninguém grava pelo site — só o gatilho.
--
-- PARA DESFAZER: está comentado no fim do arquivo.
-- ============================================================

CREATE TABLE IF NOT EXISTS regional_entrada_resultado (
  n     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  linha text NOT NULL
);
ALTER TABLE regional_entrada_resultado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON regional_entrada_resultado FROM PUBLIC, anon, authenticated;
DELETE FROM regional_entrada_resultado WHERE true;

DO $re$
DECLARE
  primeira   boolean;
  n_inicial  bigint;
  uid        uuid;
  antes      text;
  depois     text;
  n_antes    bigint;
  n_depois   bigint;
  -- o que o ensaio mede
  e1         record;
  n_e1       bigint;
  n_lixo     bigint;
  n_sem      bigint;
  n_com      bigint;
  logada_gravou boolean := true;
  anon_leu   boolean := true;
BEGIN
  IF to_regclass('public.regional_os') IS NULL OR to_regprocedure('public.minhas_regionais()') IS NULL THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: rode primeiro o sql/regional.sql — este arquivo depende da carteira da regional.';
  END IF;

  -- ---------- 1. a tabela ----------
  SELECT to_regclass('public.regional_entrada') IS NULL INTO primeira;
  CREATE TABLE IF NOT EXISTS public.regional_entrada (
    regional      text NOT NULL,
    numero_os     text NOT NULL,
    tss           text NOT NULL,
    data_insercao date NOT NULL,
    familia       text,
    atc           integer,
    -- guardados porque a linha sobrevive à saída da carteira
    endereco      text,
    bairro        text,
    -- 'pendente'         = anotado pelo gatilho, na gravação da carteira;
    -- 'carteira_inicial' = estava aberto quando este arquivo rodou pela
    --                      primeira vez (a data é a verdadeira; o dia é
    --                      que pode estar incompleto).
    origem        text NOT NULL DEFAULT 'pendente',
    registrado_em timestamptz NOT NULL DEFAULT now(),
    -- a data na chave: serviço reaberto com inserção nova é entrada nova
    PRIMARY KEY (regional, numero_os, tss, data_insercao)
  );
  CREATE INDEX IF NOT EXISTS regional_entrada_dia ON public.regional_entrada (regional, data_insercao);
  CREATE INDEX IF NOT EXISTS regional_entrada_reg ON public.regional_entrada (regional, registrado_em);

  ALTER TABLE public.regional_entrada ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.regional_entrada FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.regional_entrada TO authenticated;
  GRANT ALL    ON public.regional_entrada TO service_role;
  DROP POLICY IF EXISTS regional_entrada_ler ON public.regional_entrada;
  CREATE POLICY regional_entrada_ler ON public.regional_entrada FOR SELECT TO authenticated
    USING (regional = ANY ((SELECT public.minhas_regionais())::text[]));

  -- ---------- 2. o gatilho ----------
  CREATE OR REPLACE FUNCTION public.regional_entrada_registrar()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $g$
  DECLARE d jsonb := NEW.dados;
  BEGIN
    INSERT INTO regional_entrada (regional, numero_os, tss, data_insercao, familia, atc, endereco, bairro, origem)
    SELECT NEW.regional, x.os, x.tss, x.dia, x.familia, x.atc, x.endereco, x.bairro, 'pendente'
      FROM (SELECT nullif(trim(d->>'Número OS'),'')                       AS os,
                   nullif(trim(d->>'TSS'),'')                             AS tss,
                   CASE WHEN d->>'Data Inserção' ~ '^\s*\d{2}/\d{2}/\d{4}'
                        THEN to_date(substring(trim(d->>'Data Inserção') from 1 for 10),'DD/MM/YYYY')
                   END                                                    AS dia,
                   nullif(trim(d->>'Família'),'')                         AS familia,
                   nullif(regexp_replace(coalesce(d->>'ATC',''),'\D','','g'),'')::integer AS atc,
                   nullif(trim(concat_ws(', ', nullif(trim(d->>'Endereço'),''), nullif(trim(d->>'Número'),''))),'') AS endereco,
                   nullif(trim(d->>'Bairro'),'')                          AS bairro) x
     WHERE x.os IS NOT NULL AND x.tss IS NOT NULL AND x.dia IS NOT NULL
       AND x.tss NOT ILIKE '%Exception%' AND x.tss NOT ILIKE '%nel campo%'
    ON CONFLICT (regional, numero_os, tss, data_insercao) DO NOTHING;
    RETURN NEW;
  END
  $g$;
  REVOKE ALL ON FUNCTION public.regional_entrada_registrar() FROM PUBLIC, anon, authenticated;

  DROP TRIGGER IF EXISTS regional_os_registra_entrada ON public.regional_os;
  CREATE TRIGGER regional_os_registra_entrada
    AFTER INSERT ON public.regional_os
    FOR EACH ROW EXECUTE FUNCTION public.regional_entrada_registrar();

  -- ---------- 3. o que está aberto agora ----------
  -- A mesma leitura do gatilho, repetida (o gatilho só dispara em
  -- INSERT, e a carteira de agora já está gravada). A conferência no
  -- teste local comparou as duas na carteira de verdade de 18/11.
  INSERT INTO public.regional_entrada (regional, numero_os, tss, data_insercao, familia, atc, endereco, bairro, origem)
  SELECT o.regional, x.os, x.tss, x.dia, x.familia, x.atc, x.endereco, x.bairro, 'carteira_inicial'
    FROM public.regional_os o,
         LATERAL (SELECT nullif(trim(o.dados->>'Número OS'),'')                       AS os,
                         nullif(trim(o.dados->>'TSS'),'')                             AS tss,
                         CASE WHEN o.dados->>'Data Inserção' ~ '^\s*\d{2}/\d{2}/\d{4}'
                              THEN to_date(substring(trim(o.dados->>'Data Inserção') from 1 for 10),'DD/MM/YYYY')
                         END                                                          AS dia,
                         nullif(trim(o.dados->>'Família'),'')                         AS familia,
                         nullif(regexp_replace(coalesce(o.dados->>'ATC',''),'\D','','g'),'')::integer AS atc,
                         nullif(trim(concat_ws(', ', nullif(trim(o.dados->>'Endereço'),''), nullif(trim(o.dados->>'Número'),''))),'') AS endereco,
                         nullif(trim(o.dados->>'Bairro'),'')                          AS bairro) x
   WHERE x.os IS NOT NULL AND x.tss IS NOT NULL AND x.dia IS NOT NULL
     AND x.tss NOT ILIKE '%Exception%' AND x.tss NOT ILIKE '%nel campo%'
  ON CONFLICT (regional, numero_os, tss, data_insercao) DO NOTHING;
  GET DIAGNOSTICS n_inicial = ROW_COUNT;

  -- ---------- 4. o ensaio ----------
  -- Grava linhas de mentira na carteira da regional (direto, como dono),
  -- confere o que o gatilho anotou e quem consegue ler — e desfaz tudo.
  SELECT id INTO uid FROM perfis ORDER BY admin, criado_em, id LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: não há conta nenhuma em perfis para ensaiar.';
  END IF;
  IF (SELECT admin FROM perfis WHERE id = uid) AND (SELECT count(*) FROM perfis WHERE admin) <= 1 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a única conta que existe é o único admin, e o ensaio precisa de uma conta comum. Crie outra conta no site e rode de novo.';
  END IF;
  SELECT to_jsonb(p)::text INTO antes FROM perfis p WHERE p.id = uid;
  SELECT count(*) INTO n_antes FROM regional_entrada;

  BEGIN
    INSERT INTO regional_os (regional, dados) VALUES
      ('santo_amaro', '{"Número OS":"ENSAIO-E1","TSS":"ENSAIO SERVIÇO","Data Inserção":"15/12/2026 10:30","Família":"ENSAIO","ATC":"911","Endereço":"RUA DO ENSAIO","Número":"10","Bairro":"BAIRRO DO ENSAIO"}'),
      -- a mesma OS de novo: não pode virar duas entradas
      ('santo_amaro', '{"Número OS":"ENSAIO-E1","TSS":"ENSAIO SERVIÇO","Data Inserção":"15/12/2026 10:30","Família":"ENSAIO","ATC":"911"}'),
      -- lixo do GEOCALL e linha sem data: não são anotados
      ('santo_amaro', '{"Número OS":"ENSAIO-E2","TSS":"java.lang.Exception nel campo","Data Inserção":"15/12/2026 10:30","Família":"ENSAIO"}'),
      ('santo_amaro', '{"Número OS":"ENSAIO-E3","TSS":"ENSAIO SERVIÇO","Data Inserção":"","Família":"ENSAIO"}');

    SELECT count(*) INTO n_e1 FROM regional_entrada WHERE numero_os = 'ENSAIO-E1';
    SELECT * INTO e1 FROM regional_entrada WHERE numero_os = 'ENSAIO-E1' LIMIT 1;
    SELECT count(*) INTO n_lixo FROM regional_entrada WHERE numero_os IN ('ENSAIO-E2','ENSAIO-E3');

    -- conta logada SEM a caixinha e sem ser admin: lê zero e não grava
    UPDATE perfis SET pode_santo_amaro = false, admin = false WHERE id = uid;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', uid::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n_sem FROM regional_entrada;
    BEGIN
      INSERT INTO regional_entrada (regional, numero_os, tss, data_insercao) VALUES ('santo_amaro','INVASOR','X','2026-12-15');
    EXCEPTION WHEN insufficient_privilege THEN logada_gravou := false;
    END;
    RESET ROLE;

    -- COM a caixinha: lê
    UPDATE perfis SET pode_santo_amaro = true, admin = false WHERE id = uid;
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n_com FROM regional_entrada WHERE numero_os = 'ENSAIO-E1';
    RESET ROLE;

    -- anônimo: nem chega à tabela
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
    BEGIN
      PERFORM count(*) FROM regional_entrada;
    EXCEPTION WHEN insufficient_privilege THEN anon_leu := false;
    END;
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
  SELECT count(*) INTO n_depois FROM regional_entrada;
  IF depois IS DISTINCT FROM antes OR n_depois IS DISTINCT FROM n_antes
     OR EXISTS (SELECT 1 FROM regional_os WHERE dados->>'Número OS' LIKE 'ENSAIO-E%') THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o ensaio não foi desfeito por inteiro.';
  END IF;
  IF n_e1 IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o gatilho anotou % entradas para um serviço gravado duas vezes. Tinha de ser 1.', n_e1;
  END IF;
  IF e1.data_insercao IS DISTINCT FROM DATE '2026-12-15' OR e1.familia IS DISTINCT FROM 'ENSAIO'
     OR e1.atc IS DISTINCT FROM 911 OR e1.endereco IS DISTINCT FROM 'RUA DO ENSAIO, 10'
     OR e1.bairro IS DISTINCT FROM 'BAIRRO DO ENSAIO' OR e1.regional IS DISTINCT FROM 'santo_amaro'
     OR e1.origem IS DISTINCT FROM 'pendente' THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o gatilho anotou o serviço errado: %', to_jsonb(e1);
  END IF;
  IF n_lixo <> 0 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o gatilho anotou linha sem data ou com erro do GEOCALL no lugar do serviço (%).', n_lixo;
  END IF;
  IF n_sem <> 0 OR logada_gravou THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a conta SEM a caixinha leu % entradas (tinha de ser zero) ou gravou direto na tabela (%).',
      n_sem, CASE WHEN logada_gravou THEN 'GRAVOU' ELSE 'recusada' END;
  END IF;
  IF n_com <> 1 THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: quem tem a caixinha não leu a entrada do ensaio (% de 1).', n_com;
  END IF;
  IF anon_leu OR has_table_privilege('anon', 'public.regional_entrada', 'SELECT') THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o anônimo (a chave que vai dentro do site) consegue ler as entradas da regional.';
  END IF;

  INSERT INTO regional_entrada_resultado (linha) VALUES
    ('1. Tabela regional_entrada: ' || CASE WHEN primeira THEN 'CRIADA agora' ELSE 'já existia' END),
    ('2. Serviços abertos agora, anotados com a data de cada um: ' || n_inicial || CASE WHEN NOT primeira THEN ' novos (os outros já estavam)' ELSE '' END),
    ('3. ENSAIO passou e foi desfeito: o gatilho anota o serviço uma vez só, com data, família, ATC e endereço · ignora linha sem data e erro do GEOCALL · sem a caixinha lê ZERO e não grava · com a caixinha lê · anônimo é recusado');
END
$re$;

-- ---------- o resultado ----------
SELECT linha AS resultado FROM (
  SELECT row_number() OVER (ORDER BY n)::numeric AS ordem, linha FROM regional_entrada_resultado
  UNION ALL
  SELECT 4, '4. A anotação começou em ' ||
           COALESCE((SELECT to_char(min(registrado_em) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
                       FROM regional_entrada WHERE regional = 'santo_amaro'), '— (carteira vazia)') ||
           ' — até esse dia o site mostra o número como INCOMPLETO; do dia seguinte em diante é completo'
  UNION ALL
  SELECT 5, '5. Entradas de hoje em Santo Amaro (todas as famílias, antes dos filtros da tela): ' ||
           (SELECT count(*) FROM regional_entrada
             WHERE regional = 'santo_amaro'
               AND data_insercao = (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  UNION ALL
  SELECT 6, '6. O gatilho está ligado na carteira da regional? ' ||
           CASE WHEN EXISTS (SELECT 1 FROM pg_trigger
                              WHERE tgname = 'regional_os_registra_entrada'
                                AND tgrelid = 'public.regional_os'::regclass AND NOT tgisinternal)
                THEN 'sim' ELSE 'NÃO — ME AVISE' END
) t ORDER BY ordem;

-- ============================================================
-- PARA DESFAZER (apaga as entradas anotadas):
--
--   DROP TRIGGER IF EXISTS regional_os_registra_entrada ON regional_os;
--   DROP FUNCTION IF EXISTS regional_entrada_registrar();
--   DROP TABLE IF EXISTS regional_entrada, regional_entrada_resultado;
--
-- O site funciona sem isso: a coluna Entradas some da vista de Santo
-- Amaro, como era antes.
-- ============================================================
