-- ============================================================
-- projecao.sql — a caixinha do botão PROJEÇÃO
--
-- "Preciso de uma projeção: um botão que só eu, Walber e Yuri vemos,
--  que colocamos uma data e hora; essa data e hora compara com todos
--  os serviços na carteira atual e diz quais estarão vencidos na data
--  e hora escolhidos."                          (Bryan, 12/12/2026)
--
-- O QUE ESTE ARQUIVO FAZ: cria a coluna `perfis.pode_projecao` e, SÓ
-- NA PRIMEIRA VEZ, marca:
--   · quem é admin;
--   · a conta do Walber e a do Yuri — cada uma só se existir
--     EXATAMENTE UMA conta com esse nome. Havendo duas (ou nenhuma),
--     não marca ninguém e o resultado diz: aí é marcar na aba Admin.
--
-- Depois disso quem manda é a caixinha "Projeção" da aba Admin. Rodar
-- de novo NÃO remarca ninguém: quem você desmarcou continua
-- desmarcado.
--
-- A TRAVA É DA TELA, e isso é de propósito: a projeção é uma conta em
-- cima da carteira e dos prazos, que toda conta liberada já lê. Não
-- existe dado novo para o banco esconder — a caixinha decide quem vê
-- o BOTÃO. Quem mexe na caixinha continua sendo só o admin (a regra
-- `perfis_admin_mudar` vale para a linha inteira).
--
-- DESFAZER:  ALTER TABLE perfis DROP COLUMN pode_projecao;
--            NOTIFY pgrst, 'reload schema';
-- (o site abre igual, só sem o botão.)
-- ============================================================

DO $$
DECLARE
  primeira boolean;
  n int;
  quem text;
BEGIN
  SELECT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'perfis'
                        AND column_name = 'pode_projecao') INTO primeira;

  ALTER TABLE perfis ADD COLUMN IF NOT EXISTS pode_projecao boolean NOT NULL DEFAULT false;

  IF primeira THEN
    UPDATE perfis SET pode_projecao = true WHERE admin;
    FOREACH quem IN ARRAY ARRAY['walber', 'yuri'] LOOP
      SELECT count(*) INTO n FROM perfis
       WHERE nome ILIKE '%' || quem || '%' OR email ILIKE '%' || quem || '%';
      IF n = 1 THEN
        UPDATE perfis SET pode_projecao = true
         WHERE nome ILIKE '%' || quem || '%' OR email ILIKE '%' || quem || '%';
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- CONFERÊNCIA — quem ficou com o botão, e quem eu não consegui marcar.
-- Confira os nomes: sobrando ou faltando alguém, é na aba Admin,
-- caixinha "Projeção".
-- ============================================================
SELECT 'VÊ O BOTÃO: ' || COALESCE(nome, '(sem nome)') || ' — ' || email AS resultado
  FROM perfis WHERE pode_projecao
UNION ALL
SELECT 'SEM O BOTÃO: ' || upper(q.quem) || ' — achei ' || q.n || ' conta(s) com esse nome. Se era para ter, marque na aba Admin.'
  FROM (SELECT x.quem,
               (SELECT count(*) FROM perfis p
                 WHERE p.nome ILIKE '%' || x.quem || '%' OR p.email ILIKE '%' || x.quem || '%') AS n,
               (SELECT count(*) FROM perfis p
                 WHERE p.pode_projecao AND (p.nome ILIKE '%' || x.quem || '%' OR p.email ILIKE '%' || x.quem || '%')) AS marcadas
          FROM unnest(ARRAY['walber', 'yuri']) AS x(quem)) q
 WHERE q.marcadas = 0
 ORDER BY 1 DESC;
