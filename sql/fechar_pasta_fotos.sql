-- A PASTA DE FOTOS ANTIGA ESTÁ ABERTA A QUEM NÃO TEM LOGIN. Este
-- arquivo fecha.
--
-- O QUE O `diag_abas.sql` MOSTROU em 11/12/2026, nas regras das pastas:
--
--     anon_select | SELECT | para anon | quando: (bucket_id = 'fotos')
--     anon_upload | INSERT | para anon | ao gravar: (bucket_id = 'fotos')
--     anon_update | UPDATE | para anon | quando: (bucket_id = 'fotos')
--     anon_delete | DELETE | para anon | quando: (bucket_id = 'fotos')
--
-- A pasta `fotos` é a do controle de reposição — o sistema antigo que
-- o Bryan mandou deixar "dormindo" em 09/12 ("um dia ainda posso
-- querer usar"). As TABELAS dele foram fechadas naquele dia; a PASTA
-- ficou de fora, porque pasta não é tabela e nenhuma das conferências
-- olhava para ela.
--
-- PROVADO DE FORA, sem mexer em nada: com a chave pública (a que vai
-- dentro do site, sem login nenhum) a pasta respondeu 200 e listou o
-- conteúdo. Gravar, trocar e apagar eu NÃO testei — a regra diz que
-- passam, e testar seria estragar. Quer dizer: hoje qualquer pessoa
-- com a chave do site pode ver, subir, trocar e APAGAR as fotos do
-- sistema que era para ficar guardado.
--
-- O QUE ESTE ARQUIVO FAZ: guarda essas regras numa tabela
-- (`storage_regras_backup_11dez`, fechada) e as derruba. As fotos
-- continuam todas lá; o que acaba é o acesso de quem não tem login.
-- Só toca regra que é do anônimo (ou de "todos") E fala da pasta
-- `fotos`. As das pastas `analise-fotos` e `convias-fotos` não são
-- tocadas.
--
-- Depois de derrubar, ele confere como o anônimo: tem de enxergar
-- ZERO arquivos da pasta. Não sendo zero, levanta erro e nada muda.
--
-- O QUE ELE NÃO FAZ: não apaga foto nenhuma e não muda se a pasta é
-- "pública". Pasta pública deixa abrir um arquivo por link direto
-- mesmo sem regra (só quem já tem o link). A última linha do
-- resultado diz se a `fotos` é pública; fechar isso é outra decisão.
--
-- ACORDAR O SISTEMA ANTIGO um dia: as regras estão no backup — mas o
-- caminho certo é ele ganhar login de verdade, não o anônimo voltar
-- (ver CLAUDE.md, Permissões).
--
-- COMO USAR: colar inteiro no SQL Editor do Supabase e rodar.

CREATE TABLE IF NOT EXISTS storage_regras_backup_11dez (
  policyname text PRIMARY KEY, cmd text, roles name[], qual text, with_check text,
  guardado_em timestamptz NOT NULL DEFAULT now());
ALTER TABLE storage_regras_backup_11dez ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON storage_regras_backup_11dez FROM PUBLIC, anon, authenticated;

DO $$
DECLARE r RECORD; derrubadas int := 0; visto bigint := 0;
BEGIN
  FOR r IN SELECT p.policyname, p.cmd, p.roles, p.qual, p.with_check
             FROM pg_policies p
            WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
              AND p.roles && ARRAY['anon', 'public']::name[]
              AND (COALESCE(p.qual, '') || ' ' || COALESCE(p.with_check, '')) LIKE '%''fotos''%'
  LOOP
    INSERT INTO storage_regras_backup_11dez (policyname, cmd, roles, qual, with_check)
    VALUES (r.policyname, r.cmd, r.roles, r.qual, r.with_check)
    ON CONFLICT (policyname) DO NOTHING;
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
    derrubadas := derrubadas + 1;
  END LOOP;

  -- como o anônimo: nada da pasta pode aparecer
  BEGIN
    SET LOCAL ROLE anon;
    SELECT count(*) INTO visto FROM storage.objects WHERE bucket_id = 'fotos';
    RESET ROLE;
  EXCEPTION WHEN insufficient_privilege THEN
    visto := 0;                         -- nem permissão de olhar: fechado
  END;
  IF visto > 0 THEN
    RAISE EXCEPTION 'o anônimo ainda enxerga % arquivo(s) da pasta fotos — sobrou regra. Nada foi mudado.', visto;
  END IF;
  RAISE NOTICE '% regra(s) derrubada(s)', derrubadas;
END $$;

SELECT q.linha FROM (
  SELECT 1 AS ord, b.policyname AS nome,
         'GUARDADA  ' || b.policyname || ' | ' || b.cmd || ' | para ' || array_to_string(b.roles, ',')
         || ' | ' || COALESCE(b.qual, b.with_check, '') AS linha
    FROM storage_regras_backup_11dez b
  UNION ALL
  SELECT 2, p.policyname::text,
         'FICOU     ' || p.policyname || ' | ' || p.cmd || ' | para ' || array_to_string(p.roles, ',')
         || ' | quando: ' || COALESCE(regexp_replace(p.qual, '\s+', ' ', 'g'), '(sempre)')
         || CASE WHEN p.with_check IS NOT NULL AND p.with_check IS DISTINCT FROM p.qual
                 THEN ' | ao gravar: ' || regexp_replace(p.with_check, '\s+', ' ', 'g') ELSE '' END
    FROM pg_policies p WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
  UNION ALL
  SELECT 3, bk.id::text,
         'PASTA     ' || bk.id || ': ' || CASE WHEN bk.public THEN 'PÚBLICA (arquivo abre por link direto, para quem tem o link)' ELSE 'privada' END
    FROM storage.buckets bk
) q
ORDER BY q.ord, q.nome;
