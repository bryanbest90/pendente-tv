-- ITINERÁRIO: caixinha própria, separada da Produção.
--
-- O PEDIDO (Bryan, 14/12/2026): liberou Produção e IDG para uma conta
-- "e apareceu itinerário para ela". Era assim desde sempre — as duas
-- abas olhavam a mesma caixinha, `perfis.pode_producao` — e ele mandou
-- separar.
--
-- O QUE ESTE ARQUIVO FAZ, num bloco só (ou acontece inteiro, ou não
-- acontece):
--
--   1. Cria a coluna `perfis.pode_itinerario`.
--   2. SÓ NA PRIMEIRA RODADA, marca Itinerário para quem já tem
--      Produção. Ninguém perde a aba que usa hoje; quem não deve ter
--      (a conta de hoje, por exemplo) se desmarca na aba Admin, com um
--      clique. Rodar de novo NÃO remarca quem foi desmarcado.
--   3. Troca a regra de GRAVAR no itinerário, nas equipes, nos
--      canteiros e nos tipos de serviço — a `grava_operacao()` — de
--      "Produção ou Importar" para "Itinerário ou Importar". A aba
--      Produção não grava em nenhuma dessas quatro tabelas (conferido
--      no site, chamada por chamada), então quem fica só com Produção
--      não perde nada que a tela dela faça.
--
-- AS TRAVAS, antes de valer:
--
--   · A `grava_operacao()` QUE ESTÁ NO BANCO tem de ser a que este
--     arquivo espera ("Produção ou Importar"). Arquivo no repositório
--     não é prova do banco: sendo outra, ele PARA, mostra a definição
--     viva e não muda nada.
--   · O ENSAIO: veste uma conta de verdade com cada combinação e
--     pergunta ao banco se ela grava — só Produção (NÃO), só
--     Itinerário (SIM), só Importar (SIM), nenhuma (NÃO) — e DESFAZ a
--     mexida na conta. Uma resposta errada e nada muda.
--
-- O QUE O ENSAIO NÃO FAZ: gravar de verdade no itinerário. Ele pergunta
-- à função que as regras das quatro tabelas consultam, e a linha 5 do
-- resultado diz em quantas das quatro a regra viva consulta mesmo essa
-- função. Tem de dar 4 de 4.
--
-- A ORDEM NÃO IMPORTA: o site já publicado, sem esta coluna no banco,
-- continua mostrando o Itinerário para quem tem Produção, como sempre.
--
-- COMO USAR: colar inteiro no SQL Editor do Supabase e rodar. Depois,
-- na aba Admin (F5), desmarcar "Itinerário" de quem não deve ver.
--
-- DESFAZER: está comentado no fim.

CREATE TABLE IF NOT EXISTS itinerario_caixinha_resultado (
  n         serial PRIMARY KEY,
  resultado text NOT NULL
);
ALTER TABLE itinerario_caixinha_resultado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON itinerario_caixinha_resultado FROM PUBLIC, anon, authenticated;
DELETE FROM itinerario_caixinha_resultado WHERE true;

DO $caixinha$
DECLARE
  primeira  boolean;
  func      regprocedure := to_regprocedure('public.grava_operacao()');
  corpo     text;
  viva      text;
  velha     constant text := 'select exists (select 1 from perfis p where p.id = auth.uid() and (p.pode_producao or p.pode_importar));';
  nova      constant text := 'select exists (select 1 from perfis p where p.id = auth.uid() and (p.pode_itinerario or p.pode_importar));';
  trocou    boolean := false;
  uid       uuid;
  r_prod    boolean; r_itin boolean; r_imp boolean; r_nada boolean;
  antes     text; depois text;
  n         int;
  lista     text;
  combo     record;
  resp      boolean;
BEGIN
  -- ---------- 1 e 2. a coluna, e quem já tinha Produção ----------
  SELECT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'perfis'
                        AND column_name = 'pode_itinerario') INTO primeira;

  ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_itinerario boolean NOT NULL DEFAULT false;

  IF primeira THEN
    UPDATE perfis SET pode_itinerario = true WHERE pode_producao;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
      ('1. CAIXINHA criada agora. Itinerário marcado para as ' || n || ' conta(s) que já tinham Produção.');
  ELSE
    INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
      ('1. CAIXINHA já existia. Ninguém foi marcado nem desmarcado nesta rodada.');
  END IF;

  -- ---------- 3. a regra de gravar, lida do banco antes de trocar ----------
  IF func IS NULL THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: não existe grava_operacao() neste banco. Ela nasce no sql/fechar_logado.sql; sem ela eu não sei qual regra decide quem grava no itinerário.';
  END IF;

  SELECT pg_get_functiondef(func),
         btrim(lower(regexp_replace(p.prosrc, '\s+', ' ', 'g')))
    INTO viva, corpo
    FROM pg_proc p WHERE p.oid = func;

  IF corpo = nova THEN
    INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
      ('2. GRAVAR: a regra já era "Itinerário ou Importar". Não mexi.');
  ELSIF corpo = velha THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION grava_operacao() RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $g$
        SELECT EXISTS (SELECT 1 FROM perfis p
                        WHERE p.id = auth.uid() AND (p.pode_itinerario OR p.pode_importar));
      $g$
    $f$;
    REVOKE ALL ON FUNCTION grava_operacao() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION grava_operacao() TO authenticated, service_role;
    trocou := true;
    INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
      ('2. GRAVAR: regra trocada de "Produção ou Importar" para "Itinerário ou Importar".');
  ELSE
    RAISE EXCEPTION E'NADA FOI MUDADO: a grava_operacao() que está no banco não é a que este arquivo esperava. Mande esta definição para eu ler antes de trocar:\n%', viva;
  END IF;

  -- ---------- 4. o ensaio: cada combinação, numa conta de verdade ----------
  SELECT id INTO uid FROM perfis ORDER BY criado_em, id LIMIT 1;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: não há conta nenhuma em perfis para ensaiar.';
  END IF;
  SELECT to_jsonb(p)::text INTO antes FROM perfis p WHERE p.id = uid;

  BEGIN
    FOR combo IN
      SELECT * FROM (VALUES ('prod', true,  false, false),
                            ('itin', false, true,  false),
                            ('imp',  false, false, true ),
                            ('nada', false, false, false)) AS t(nome, prod, itin, imp)
    LOOP
      UPDATE perfis SET pode_producao = combo.prod, pode_itinerario = combo.itin,
                        pode_importar = combo.imp
       WHERE id = uid;
      PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
      PERFORM set_config('request.jwt.claim.sub', uid::text, true);
      SET LOCAL ROLE authenticated;
      resp := grava_operacao();
      RESET ROLE;
      PERFORM set_config('request.jwt.claims', '', true);
      PERFORM set_config('request.jwt.claim.sub', '', true);
      IF    combo.nome = 'prod' THEN r_prod := resp;
      ELSIF combo.nome = 'itin' THEN r_itin := resp;
      ELSIF combo.nome = 'imp'  THEN r_imp  := resp;
      ELSE                           r_nada := resp;
      END IF;
    END LOOP;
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
  IF depois IS DISTINCT FROM antes THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: a conta usada no ensaio não voltou a ser o que era.';
  END IF;

  IF r_prod IS NOT FALSE OR r_itin IS NOT TRUE OR r_imp IS NOT TRUE OR r_nada IS NOT FALSE THEN
    RAISE EXCEPTION 'NADA FOI MUDADO: o ensaio deu a resposta errada. Só Produção grava? % (tem de ser NÃO). Só Itinerário? % (tem de ser SIM). Só Importar? % (tem de ser SIM). Nenhuma das três? % (tem de ser NÃO).',
      CASE WHEN r_prod THEN 'SIM' ELSE 'NÃO' END, CASE WHEN r_itin THEN 'SIM' ELSE 'NÃO' END,
      CASE WHEN r_imp  THEN 'SIM' ELSE 'NÃO' END, CASE WHEN r_nada THEN 'SIM' ELSE 'NÃO' END;
  END IF;
  INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
    ('3. ENSAIO passou e foi desfeito: só Produção NÃO grava · só Itinerário GRAVA · só Importar GRAVA · sem nenhuma NÃO grava.');

  -- ---------- 5. as regras vivas das quatro tabelas ----------
  SELECT count(DISTINCT tablename),
         string_agg(DISTINCT tablename, ', ' ORDER BY tablename)
    INTO n, lista
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('itinerario', 'equipe', 'canteiro', 'tss_tipo')
     AND cmd IN ('ALL', 'INSERT', 'UPDATE', 'DELETE')
     AND (COALESCE(qual, '') ILIKE '%grava_operacao%' OR COALESCE(with_check, '') ILIKE '%grava_operacao%');
  INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
    ('5. REGRAS: ' || n || ' de 4 tabelas gravam pela grava_operacao() (' || COALESCE(lista, 'nenhuma') || ').'
     || CASE WHEN n = 4 THEN '' ELSE ' ATENÇÃO: nas que faltam, quem grava é decidido por outra regra — me mande este resultado.' END);

  -- ---------- 6. o que mais, no banco, olha a caixinha Produção ----------
  SELECT string_agg(tablename || '.' || policyname, ', ' ORDER BY tablename, policyname) INTO lista
    FROM pg_policies
   WHERE schemaname IN ('public', 'storage')
     AND (COALESCE(qual, '') ILIKE '%pode_producao%' OR COALESCE(with_check, '') ILIKE '%pode_producao%');
  INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
    ('6. REGRAS QUE OLHAM A CAIXINHA PRODUÇÃO DIRETO: ' || COALESCE(lista, 'nenhuma') || '.');

  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO lista
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.prokind = 'f' AND p.prosrc ILIKE '%pode_producao%';
  INSERT INTO itinerario_caixinha_resultado (resultado) VALUES
    ('7. ROTINAS QUE CITAM A CAIXINHA PRODUÇÃO: ' || COALESCE(lista, 'nenhuma') || '.');
END
$caixinha$;

NOTIFY pgrst, 'reload schema';

SELECT resultado FROM (
  SELECT n::numeric AS ordem, resultado FROM itinerario_caixinha_resultado
  UNION ALL
  SELECT 3.5 + row_number() OVER (ORDER BY email) / 1000.0,
         '4. ' || COALESCE(nome, '(sem nome)') || ' — ' || email || ': '
         || CASE WHEN pode_producao   THEN 'Produção SIM' ELSE 'Produção não' END || ' · '
         || CASE WHEN pode_itinerario THEN 'Itinerário SIM' ELSE 'Itinerário não' END
    FROM perfis WHERE pode_producao OR pode_itinerario
) t ORDER BY ordem;

-- ------------------------------------------------------------
-- DESFAZER (tirar os dois traços e rodar). Volta a regra de gravar
-- para "Produção ou Importar" e apaga a caixinha; o site volta sozinho
-- a mostrar o Itinerário para quem tem Produção.
-- ------------------------------------------------------------
-- CREATE OR REPLACE FUNCTION grava_operacao() RETURNS boolean
-- LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
--   SELECT EXISTS (SELECT 1 FROM perfis p
--                   WHERE p.id = auth.uid() AND (p.pode_producao OR p.pode_importar));
-- $$;
-- REVOKE ALL ON FUNCTION grava_operacao() FROM PUBLIC, anon;
-- GRANT EXECUTE ON FUNCTION grava_operacao() TO authenticated, service_role;
-- ALTER TABLE perfis DROP COLUMN IF EXISTS pode_itinerario;
-- DROP TABLE IF EXISTS itinerario_caixinha_resultado;
-- NOTIFY pgrst, 'reload schema';
