-- ============================================================
-- CONVIAS: O ROBÔ VAI SOZINHO BUSCAR AS FOTOS
--
-- Rode DEPOIS do sql/convias_foto.sql.
--
-- O QUE ISTO RESOLVE
-- Até aqui as fotos de CONVIAS só chegavam se alguém clicasse em
-- "buscar fotos" numa OS. Quem acompanha não tem como saber QUANDO
-- clicar: a baixa e as fotos aparecem no GEOCALL quando a equipe
-- executa, que pode ser hoje, semana que vem, ou nunca.
--   "Não quero que a pessoa fique clicando em buscar fotos, quero
--    que o robô baixe as fotos de todos os serviços dessa lista e
--    quando houver uma atualização no GEOCALL, ele pegue também essa
--    atualização." (Bryan, 04/12/2026)
--
-- O MOTOR É A CARTEIRA, e a ideia é do Bryan: o robô do pendente já
-- puxa a carteira de hora em hora, e nela estão os campos que mudam
-- quando a equipe mexe na OS. Comparar a carteira de agora com a de
-- quando coletamos é 1 consulta, contra uma varredura do GEOCALL.
--
-- A ASSINATURA SÃO TRÊS CAMPOS: `Status da OS`, `Causa Resultado` e
-- `Data Fim Execução`, de TODOS os serviços da OS, juntos. Medido em
-- 04/12/2026 nas 33 OS de CONVIAS que estavam na carteira:
--   Status da OS      → Planejável 13 | Despachada 13 | Reprogramável 7
--   Causa Resultado   → (vazio) 26 | FIM DO DIA 7
--   Data Fim Execução → (vazio) 25 | e 8 datas distintas nas outras
-- Os 26 parados ficam com assinatura estável, que é o que importa:
-- varredura que acha mudança todo dia em toda OS não é sinal nenhum.
--
-- O QUE FICOU FORA DA ASSINATURA, E POR QUÊ
--   `Tempo Residual` — é contagem regressiva, muda a cada hora em
--     TODA linha. Entrando aqui, toda OS seria "mudou" toda hora e a
--     varredura viraria um laço eterno com cara de sinal.
--   `Status da Operação` — idêntico ao `Status da OS` nas 33 linhas
--     medidas. Campo repetido não acrescenta sinal, só ruído.
--   `Formulário de Baixa` — andou exatamente junto com o
--     `Causa Resultado` (7 e 7). Pode ser deixado para depois.
--
-- O SEGUNDO SINAL É A `execucao`, E ELE É O QUE PEGA O PASSADO. Das
-- 64 OS marcadas, 31 já saíram da carteira — para elas a assinatura
-- não existe mais, e só a `execucao` sabe que uma baixa nova chegou.
-- Medido em 04/12/2026: 76 etapas em 35 OS, e **ZERO delas com
-- resultado vazio ou "-"**. Então toda linha da `execucao` é etapa
-- TERMINADA, e a contagem dela é quantas etapas finalizadas deveriam
-- ter foto. É medida, não dedução.
--
-- O ADENDO DO BRYAN, QUE É A REGRA MAIS DELICADA DAQUI:
--   "Algumas vezes quando a equipe está executando o serviço, eles
--    sincronizam na rua, mas as fotos ainda não aparecem no GEOCALL,
--    muitas vezes dependem do serviço estar de fato finalizado,
--    apesar de mostrar o clipe como se a foto estivesse lá."
-- O robô já sabe reconhecer etapa não terminada (resultado vazio ou
-- "-", no `robo-fotos/index.js`) e já a pula. O que faltava é o
-- CONTRÁRIO: não dar a OS por encerrada por causa dela. Sem isso, a
-- OS seria coletada uma vez, marcada em dia, e a foto que só nasce
-- quando o serviço termina **nunca** seria buscada — e ninguém
-- descobriria, porque na tela a OS pareceria completa.
-- Daí a coluna `etapa_aberta`: coletou e sobrou etapa sem resultado,
-- a OS volta a ser visitada.
--
-- E ONDE A VARREDURA PARA. Uma OS deixa de ser visitada quando:
-- saiu da carteira, não ganhou etapa nova na `execucao`, e não ficou
-- etapa aberta na última coleta. As três juntas significam que não há
-- mais nada para chegar. Nenhuma OS fica sendo relida para sempre, e
-- é por isso que o `tentativas` existe: três enfileiramentos sem
-- coleta boa e aquele estado desiste — até o estado mudar de novo.
-- ============================================================

-- O pedido que o robô cria para si mesmo é assinado no
-- `pedido_por_nome` — a coluna nasceu no sql/analise_admin.sql, e
-- pedi-la aqui sem garantir que existe faria este arquivo depender da
-- ordem em que os outros foram rodados.
ALTER TABLE analise_pedido ADD COLUMN IF NOT EXISTS pedido_por_nome TEXT;

-- ------------------------------------------------------------
-- 1. A memória: o que já foi coletado de cada OS
--
-- Uma linha por OS marcada. É esta tabela que transforma "buscar
-- fotos" num botão em "o robô já foi, e sabe se precisa voltar".
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_coleta (
  numero_os        TEXT PRIMARY KEY,

  -- O ESTADO DE QUANDO A ÚLTIMA COLETA DEU CERTO. É contra estes três
  -- que a varredura compara o agora. Ficam nulos/zerados até a
  -- primeira coleta boa — e `coletada_em IS NULL` é justamente o que
  -- significa "nunca fui lá".
  assinatura       TEXT,
  etapas_execucao  INT NOT NULL DEFAULT 0,
  na_carteira      BOOLEAN NOT NULL DEFAULT false,

  -- O ADENDO. true = na última coleta havia etapa SEM resultado, logo
  -- há foto que ainda vai nascer. OS assim não é dada por encerrada.
  etapa_aberta     BOOLEAN NOT NULL DEFAULT false,

  fotos            INT NOT NULL DEFAULT 0,
  etapas_com_foto  INT NOT NULL DEFAULT 0,
  coletada_em      TIMESTAMPTZ,

  -- O FREIO. Conta enfileiramentos desde a última coleta boa, e
  -- zera quando o estado da OS muda de verdade (ver `estado_tentado`).
  -- Sem ele, uma OS que falha sempre seria enfileirada para sempre.
  estado_tentado   TEXT,
  tentativas       INT NOT NULL DEFAULT 0,
  enfileirada_em   TIMESTAMPTZ,
  motivo           TEXT
);

/* AS COLUNAS NOVAS VÊM POR ALTER, e não só no CREATE acima: o
   `CREATE TABLE IF NOT EXISTS` não acrescenta coluna em tabela que já
   existe, então um banco onde este arquivo já rodou ficaria sem elas e
   as funções quebrariam. É a mesma razão do `DROP VIEW` na frente das
   views. */
ALTER TABLE convias_coleta ADD COLUMN IF NOT EXISTS revisitas INT NOT NULL DEFAULT 0;
ALTER TABLE convias_coleta ADD COLUMN IF NOT EXISTS leitura_suspeita BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE convias_coleta ADD COLUMN IF NOT EXISTS etapas_vistas INT;
COMMENT ON COLUMN convias_coleta.revisitas IS
  'Voltas dadas só porque sobrou etapa em aberto. Zera quando o estado da OS muda de verdade.';
COMMENT ON COLUMN convias_coleta.leitura_suspeita IS
  'O robô leu ZERO etapa na tela numa OS que tem etapa na execucao: tela falhou calada.';

-- ------------------------------------------------------------
-- 2. A varredura: uma linha, para a tela saber quando foi a última
--
-- `carteira_em` é o `updated_at` da `pendente_meta` que a varredura
-- viu. É ele que faz a varredura acontecer assim que a carteira nova
-- chega, em vez de esperar o relógio.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS convias_varredura (
  id            INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  quando        TIMESTAMPTZ NOT NULL DEFAULT now(),
  carteira_em   TIMESTAMPTZ,
  olhadas       INT NOT NULL DEFAULT 0,
  enfileiradas  INT NOT NULL DEFAULT 0,
  resumo        TEXT
);
INSERT INTO convias_varredura (id, quando, resumo)
VALUES (1, now() - INTERVAL '1 day', 'ainda não rodou')
ON CONFLICT (id) DO NOTHING;


-- ------------------------------------------------------------
-- 3. Quem precisa de coleta AGORA
--
-- View só de leitura, para a tela e para conferência. A decisão de
-- enfileirar é a função abaixo, que usa exatamente esta conta — a
-- conta mora num lugar só.
--
-- ⚠ A REGRA "QUAIS OS SÃO CONVIAS" APARECE AQUI DE NOVO
-- (`'CONVIAS' = ANY(tags)`), e isso é consciente. A canônica está na
-- `v_convias_os` do sql/convias_casos.sql, mas aquela view termina em
-- `WHERE tem_convias()`, e `tem_convias()` lê a `perfis` por
-- `auth.uid()` — que é NULO para a chave de serviço do robô. O robô
-- leria ZERO OS. Repetir o predicado de uma linha é mais barato que
-- afrouxar a trava da aba; a conferência (D) no fim deste arquivo
-- compara as duas contagens, que é o que pega a divergência se um dia
-- a regra mudar de um lado só.
-- ------------------------------------------------------------
DROP VIEW IF EXISTS v_convias_coleta_fila;
CREATE VIEW v_convias_coleta_fila AS
WITH marcada AS (
  SELECT DISTINCT btrim(n.numero_os) AS numero_os
    FROM os_nota n
   WHERE 'CONVIAS' = ANY (n.tags)
),
cart AS (
  /* A assinatura de agora, juntando TODOS os serviços da OS. A OS é
     a unidade da coleta de fotos (o robô busca por OS), mas a
     carteira tem uma linha por serviço — e é comum a OS carregar o
     REPOR ASFALTO junto com o NIVELAR POÇO. Olhar só uma linha
     perderia a mudança da outra.

     O `JOIN marcada` não é enfeite: sem ele isto agrega a
     `pendente_os` INTEIRA (mil linhas) e a `execucao` inteira
     (dezenas de milhares) para usar 64 OS, três vezes por hora. */
  SELECT btrim(p.dados->>'Número OS') AS numero_os,
         string_agg(
           coalesce(p.dados->>'TSS','')               || '~' ||
           coalesce(p.dados->>'Status da OS','')      || '~' ||
           coalesce(p.dados->>'Causa Resultado','')   || '~' ||
           coalesce(p.dados->>'Data Fim Execução',''),
           ' | ' ORDER BY coalesce(p.dados->>'TSS','')) AS assinatura
    FROM pendente_os p
    JOIN marcada m ON m.numero_os = btrim(p.dados->>'Número OS')
   GROUP BY 1
),
ex AS (
  SELECT btrim(x.numero_os) AS numero_os, count(*)::int AS etapas
    FROM execucao x
    JOIN marcada m ON m.numero_os = btrim(x.numero_os)
   GROUP BY 1
),
agora AS (
  SELECT m.numero_os,
         c.assinatura,
         (c.assinatura IS NOT NULL)  AS na_carteira,
         coalesce(e.etapas, 0)       AS etapas
    FROM marcada m
    LEFT JOIN cart c ON c.numero_os = m.numero_os
    LEFT JOIN ex   e ON e.numero_os = m.numero_os
)
SELECT a.numero_os,
       a.assinatura,
       a.na_carteira,
       a.etapas,
       k.coletada_em,
       k.etapa_aberta,
       k.fotos,
       k.tentativas,
       k.revisitas,
       k.leitura_suspeita,
       /* O ESTADO DE AGORA numa string só. É esta que o freio compara
          para saber se a OS mudou de verdade desde a última tentativa
          — mudou, o freio zera; igual, ele conta. */
       coalesce(a.assinatura,'(fora)') || '#' || a.etapas::text || '#' || a.na_carteira::text AS estado,
       CASE
         /* 1. Nunca fui. É a dívida inicial, e é a única que leva teto. */
         WHEN k.coletada_em IS NULL THEN 'primeira coleta'
         /* 2. Baixa nova no GEOCALL. Vem primeiro porque é a que de
               fato traz foto; as outras são sinal de que algo mexeu. */
         WHEN a.etapas > k.etapas_execucao THEN 'baixa nova'
         /* 3. Saiu da carteira: última chance de pegar o que ficou. */
         WHEN k.na_carteira AND NOT a.na_carteira THEN 'saiu da carteira'
         /* 4. A equipe mexeu na OS. */
         WHEN a.na_carteira AND a.assinatura IS DISTINCT FROM k.assinatura THEN 'mudou na carteira'
         /* 5. O ADENDO: sobrou etapa sem resultado na última coleta,
               então há foto que ainda vai nascer. Uma vez por dia,
               porque nada aqui muda de minuto em minuto. */
         /* 5. O ADENDO: sobrou etapa sem resultado, etapa que não
               abriu, clipe que prometeu foto e não deu, ou foto que
               não baixou. Uma vez por dia, porque nada aqui muda de
               minuto em minuto.

               O TETO DE 10 VOLTAS é o que faltava, e sem ele isto era
               para sempre: o `convias_coletada` zera as tentativas em
               toda coleta que consegue LER a tela, e uma etapa que
               nunca abre — ou um serviço abandonado, deixado sem
               resultado por semanas — lê a tela bem todo dia. Dez
               voltas são dez dias e uns 15 min de GEOCALL no total;
               passadas elas, a OS cala até algo mudar de verdade, que
               é o que zera o `revisitas`. */
         WHEN k.etapa_aberta AND k.coletada_em < now() - INTERVAL '20 hours'
              AND coalesce(k.revisitas,0) < 10 THEN 'etapa estava aberta'
         /* 6. A TELA MENTIU NA ÚLTIMA COLETA: o robô leu zero etapa
               numa OS que tem etapa na `execucao`. É defeito nosso, e
               insistir é certo — o freio das três tentativas é quem
               limita, não este motivo. */
         WHEN k.leitura_suspeita THEN 'a leitura anterior veio vazia'
         ELSE NULL
       END AS motivo
  FROM agora a
  LEFT JOIN convias_coleta k ON k.numero_os = a.numero_os;


-- ------------------------------------------------------------
-- 4. A varredura em si
--
-- O robô chama isto de minuto em minuto e a FUNÇÃO decide se é hora:
-- ela só trabalha se a carteira mudou desde a última vez ou se já
-- passou `p_minimo_min`. Robô simples, decisão num lugar só.
--
-- O TETO É PARA A DÍVIDA, NÃO PARA O DIA A DIA. Hoje são 64 OS
-- marcadas e nenhuma na memória: sem teto, a primeira varredura
-- enfileiraria 64 coletas de uma vez e o GEOCALL ficaria uma hora e
-- meia só nisso, atrasando o robô do pendente. Com teto de 8, a
-- dívida escorre em oito varreduras. Mudança do dia a dia NÃO tem
-- teto: se quinze equipes atualizarem quinze serviços numa hora, os
-- quinze entram na fila — o robô drena um por vez e já cede a vez ao
-- orquestrador, que é onde o controle de ritmo tem de estar.
--   (Bryan, 04/12/2026: "e se as equipes atualizarem 15 serviços em
--    uma hora?")
--
-- A VARREDURA AUTOMÁTICA SÓ ENFILEIRA DE NOITE, das 19h às 7h.
-- O robô de fotos entra no GEOCALL com o login DO BRYAN (552656), e
-- sessão do robô disputando com sessão de gente derruba a coleta —
-- está medido e escrito no CLAUDE.md desde 26/11/2026. A regra de uso
-- que nasceu dali ("não mexer no GEOCALL enquanto houver pedido sendo
-- coletado") funcionava porque a coleta só acontecia quando alguém
-- clicava. Com a varredura automática isso mudou, e na primeira
-- rodada de verdade a prova veio na hora: 04/12/2026, 09:21, a
-- primeira OS falhou nas duas tentativas enquanto o Bryan trabalhava
-- no sistema.
--   (Bryan, 04/12/2026, aceitando o conserto e pedindo o botão:
--    "tenho que ter a opção de fazer essa varredura manualmente, só
--    para nossos testes")
--
-- A JANELA VALE SÓ PARA ENFILEIRAR, nunca para coletar. A fila
-- continua sendo drenada a qualquer hora, porque pedido de GENTE tem
-- de ser atendido na hora em que a pessoa clica — e ela sabe sair do
-- GEOCALL, o robô não.
--
-- `p_forcar` PASSA POR CIMA DE TUDO: do relógio, da carteira e da
-- janela. É por ele que o botão "varrer agora" da aba funciona, e é
-- por isso que esta função precisa ser SECURITY DEFINER (ver a nota
-- das permissões no fim do arquivo).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION convias_enfileirar(
  p_teto_novas INT     DEFAULT 8,
  p_minimo_min INT     DEFAULT 20,
  p_forcar     BOOLEAN DEFAULT false
) RETURNS TABLE (numero_os TEXT, motivo TEXT)
LANGUAGE plpgsql
/* SECURITY DEFINER para o botão da aba poder chamá-la: quem está
   logado não tem (e não deve ter) escrita na `convias_coleta` nem na
   `analise_pedido`. Quem decide se pode é o IF no começo do corpo, e
   o `SET search_path` impede que alguém plante uma tabela com nome
   igual num esquema que venha antes. */
SECURITY DEFINER SET search_path = public AS $$
/* As colunas que a função devolve (`numero_os`, `motivo`) têm o mesmo
   nome de colunas das tabelas, e aí o `ON CONFLICT (numero_os)` sai
   como "referência ambígua". Isto manda o plpgsql resolver sempre
   pela COLUNA — é o que se quer em todo este corpo, onde as variáveis
   são todas `v_` e `p_`. Renomear o que a função devolve seria mudar
   o nome que o robô lê. */
#variable_conflict use_column
DECLARE
  v_cart_agora TIMESTAMPTZ;
  v_cart_vista TIMESTAMPTZ;
  v_quando     TIMESTAMPTZ;
  v_olhadas    INT := 0;
BEGIN
  /* QUEM PODE CHAMAR. A função é SECURITY DEFINER, então a trava tem
     de estar aqui dentro também, e não só no GRANT:
       - `auth.uid()` nulo = chave de serviço, o robô. `anon` também
         tem uid nulo, e é por isso que o REVOKE do fim do arquivo é
         metade desta trava: sem EXECUTE, a chave do bundle não chega
         a rodar este corpo.
       - tendo uid, a pessoa precisa do `pode_convias`. É a mesma
         trava da aba, no mesmo lugar: o banco. */
  IF auth.uid() IS NOT NULL AND NOT tem_convias() THEN
    RAISE EXCEPTION 'a varredura do CONVIAS não é sua para rodar';
  END IF;

  SELECT m.updated_at INTO v_cart_agora FROM pendente_meta m WHERE m.id = 1;
  SELECT v.carteira_em, v.quando INTO v_cart_vista, v_quando
    FROM convias_varredura v WHERE v.id = 1;

  /* FORA DA JANELA DA NOITE: não enfileira. Ver a nota grande acima —
     é a disputa de sessão no GEOCALL com o login do próprio Bryan.
     O fuso é escrito, porque o servidor roda em UTC e "19h" aqui não
     é 19h lá: sem isto a janela abriria às 16h da tarde dele. */
  IF NOT p_forcar
     AND (now() AT TIME ZONE 'America/Sao_Paulo')::TIME >= TIME '07:00'
     AND (now() AT TIME ZONE 'America/Sao_Paulo')::TIME <  TIME '19:00' THEN
    RETURN;
  END IF;

  /* NÃO É HORA: a carteira é a mesma e o relógio não venceu. Sai sem
     escrever nada, para a tela continuar mostrando a varredura de
     verdade e não um carimbo de cada minuto. */
  IF NOT p_forcar
     AND v_cart_agora IS NOT DISTINCT FROM v_cart_vista
     AND v_quando > now() - (p_minimo_min || ' minutes')::INTERVAL THEN
    RETURN;
  END IF;

  /* UMA VARREDURA DE CADA VEZ. O robô roda de minuto em minuto, e
     duas chamadas sobrepostas passam as duas pelo `NOT EXISTS` e
     batem no índice único da `analise_pedido`: a função levanta, as
     escritas voltam atrás, e o log recebe um erro cru do PostgREST
     que não é defeito nenhum. Quem não pegar o cadeado sai quieto —
     a outra está fazendo o mesmo trabalho. */
  IF NOT pg_try_advisory_xact_lock(hashtext('convias_enfileirar')::BIGINT) THEN
    RETURN;
  END IF;

  /* LIMPA O QUE DEIXOU DE SER CONVIAS. Tirada a etiqueta de uma OS, a
     linha dela ficava aqui para sempre, contando como "em dia" na
     faixa da tela e encolhendo a dívida — a tela compara esta tabela
     com a lista de casos, que já não tem essa OS. */
  DELETE FROM convias_coleta k
   WHERE NOT EXISTS (SELECT 1 FROM os_nota n
                      WHERE btrim(n.numero_os) = k.numero_os
                        AND 'CONVIAS' = ANY (n.tags));

  SELECT count(*) INTO v_olhadas FROM v_convias_coleta_fila;

  /* UM COMANDO SÓ, de propósito: as quatro escritas (pedido, memória,
     varredura) e o retorno saem da MESMA lista escolhida, no mesmo
     instantâneo. Em dois comandos, a lista podia mudar no meio e o
     pedido entrar na fila sem a memória do freio — e aí a varredura
     seguinte enfileiraria a mesma OS de novo. */
  RETURN QUERY
  WITH candidatas AS (
    SELECT f.*,
           /* O TETO SÓ MORDE A DÍVIDA. A ordem é a OS mais antiga
              primeiro, para a dívida escorrer em ordem e não em
              sorteio — quem está esperando há mais tempo vai antes. */
           CASE WHEN f.motivo = 'primeira coleta'
                THEN row_number() OVER (PARTITION BY (f.motivo = 'primeira coleta')
                                        ORDER BY f.numero_os)
                ELSE 0 END AS lugar
      FROM v_convias_coleta_fila f
     WHERE f.motivo IS NOT NULL
       /* O FREIO. Três enfileiramentos sem coleta boa e este estado
          desiste. Estado diferente do que foi tentado zera a conta,
          então uma mudança nova sempre tem vez. */
       AND (coalesce(f.tentativas,0) < 3
            OR f.estado IS DISTINCT FROM (SELECT k.estado_tentado FROM convias_coleta k
                                           WHERE k.numero_os = f.numero_os))
       /* Já está na fila ou sendo coletada: não empilha outro. O
          índice único parcial da analise_pedido recusaria, mas recusar
          com erro faria a varredura inteira morrer por uma OS. */
       AND NOT EXISTS (SELECT 1 FROM analise_pedido q
                        WHERE q.tipo = 'convias'
                          AND btrim(q.numero_os) = f.numero_os
                          AND q.estado IN ('na_fila','coletando'))
  ),
  escolhidas AS (
    SELECT c.numero_os, c.motivo, c.estado FROM candidatas c
     WHERE c.lugar = 0 OR c.lugar <= p_teto_novas
  ),
  pedido AS (
    INSERT INTO analise_pedido (tipo, numero_os, dia, equipes, estado, pedido_por_nome)
    SELECT 'convias', e.numero_os, NULL, ARRAY[]::TEXT[], 'na_fila',
           'robô (' || e.motivo || ')'
      FROM escolhidas e
    RETURNING 1
  ),
  /* A MEMÓRIA É ESCRITA NO ENFILEIRAMENTO, MAS SÓ A PARTE DO FREIO.
     O estado coletado (assinatura, etapas, fotos) é do robô, depois
     de trazer as fotos — gravá-lo aqui marcaria como em dia uma OS
     que talvez nem seja coletada. */
  memoria AS (
    INSERT INTO convias_coleta (numero_os, estado_tentado, tentativas, enfileirada_em, motivo)
    SELECT e.numero_os, e.estado, 1, now(), e.motivo FROM escolhidas e
    ON CONFLICT (numero_os) DO UPDATE
       SET tentativas = CASE WHEN convias_coleta.estado_tentado IS DISTINCT FROM EXCLUDED.estado_tentado
                             THEN 1 ELSE convias_coleta.tentativas + 1 END,
           /* As voltas do adendo contam separado e SÓ zeram quando o
              estado muda — é isso que dá fim à revisita diária de uma
              OS parada. */
           revisitas = CASE
             WHEN convias_coleta.estado_tentado IS DISTINCT FROM EXCLUDED.estado_tentado THEN 0
             WHEN EXCLUDED.motivo = 'etapa estava aberta' THEN convias_coleta.revisitas + 1
             ELSE convias_coleta.revisitas END,
           estado_tentado = EXCLUDED.estado_tentado,
           enfileirada_em = EXCLUDED.enfileirada_em,
           motivo         = EXCLUDED.motivo
    RETURNING 1
  ),
  anotada AS (
    UPDATE convias_varredura v
       SET quando = now(), carteira_em = v_cart_agora,
           olhadas = v_olhadas,
           enfileiradas = (SELECT count(*) FROM escolhidas),
           resumo = CASE WHEN (SELECT count(*) FROM escolhidas) = 0 THEN 'nada novo'
                         ELSE (SELECT count(*) FROM escolhidas) || ' OS para coletar' END
     WHERE v.id = 1
    RETURNING 1
  )
  /* As três escritas acima rodam mesmo não sendo lidas aqui: CTE que
     escreve é executada uma vez e até o fim, leia-se ou não o
     resultado dela. É regra do Postgres, não sorte. */
  SELECT e.numero_os, e.motivo FROM escolhidas e ORDER BY e.numero_os;
END $$;


-- ------------------------------------------------------------
-- 4b. O robô diz que coletou
--
-- É esta chamada que marca a OS como em dia, e ela grava o estado LIDO
-- NESTE INSTANTE — não o que a varredura tinha visto quando
-- enfileirou. A razão é o laço: a varredura compara o agora com o que
-- está gravado aqui, então guardar o estado velho faria a OS parecer
-- "mudada" em toda varredura seguinte, para sempre. Guardando o de
-- agora, só o que chegar DEPOIS conta como mudança.
-- O que isto custa: uma baixa que entrou entre a varredura e o fim da
-- coleta sai daqui como vista. E está certo — o robô acabou de ler a
-- tela dessa OS, então ou pegou a foto dela, ou a etapa estava sem
-- resultado e o `etapa_aberta` abaixo traz a OS de volta.
--
-- QUATRO COISAS FAZEM A OS VOLTAR, e todas vêm do robô, que acabou de
-- ver a tela. Chamá-las de "etapa em aberto" é o adendo do Bryan
-- virado conta:
--   `p_etapas_sem_resultado` — a equipe ainda não terminou. A foto vai
--     nascer; é o caso que ele descreveu.
--   `p_clipe_sem_foto` — o GEOCALL mostrou o clipe e entregou zero
--     foto. É a OUTRA metade do mesmo adendo ("apesar de mostrar o
--     clipe como se a foto estivesse lá") e ficava só no log: sem
--     contá-la, a etapa com resultado preenchido e clipe vazio selava
--     a OS como em dia e a foto nunca mais era buscada.
--   `p_etapas_nao_abriram` — tropeço de tela. A foto existe e não a
--     pegamos.
--   `p_fotos_perdidas` — a foto estava lá e o download falhou nas duas
--     tentativas (as de ~20s). Contraria a decisão de 29/11 deixá-la
--     só na ressalva do pedido, que desaparece na coleta seguinte.
--
-- `p_etapas_vistas` NÃO FAZ VOLTAR — ELE DESCONFIA. É quantas etapas o
-- robô leu na TELA. Zero etapas na tela numa OS que tem etapa na
-- `execucao` é contradição, e prova tela quebrada calada: é um modo de
-- falha documentado deste robô (23/11/2026, "numa rodada inteira o
-- robô releu a lista da OS anterior sem desconfiar"). Sem esta
-- conferência, a OS sairia "PRONTO, sem foto — nenhuma equipe passou
-- ainda", com código 0, cinza na tela e selada em dia. A comparação é
-- de graça: a contagem da `execucao` já é lida aqui.
--
-- AS FOTOS SÃO CONTADAS AQUI, não mandadas pelo robô. Antes vinham
-- dois números de origens diferentes — o total acumulado da OS e as
-- etapas desta rodada só —, e eles iam para a mesma frase da tela:
-- uma revisita que não trouxe nada escrevia "10 foto(s) em 0
-- etapa(s)". É a mesma classe de defeito da coluna Entradas de
-- 30/11/2026, número velho encostado em número novo.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION convias_coletada(
  p_os                   TEXT,
  p_etapas_vistas        INT DEFAULT 0,
  p_etapas_sem_resultado INT DEFAULT 0,
  p_etapas_nao_abriram   INT DEFAULT 0,
  p_clipe_sem_foto       INT DEFAULT 0,
  p_fotos_perdidas       INT DEFAULT 0
) RETURNS JSONB
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_assin    TEXT;
  v_cart     BOOLEAN;
  v_etp      INT;
  v_fotos    INT;
  v_etapas   INT;
  v_suspeita BOOLEAN;
  v_pend     BOOLEAN;
  v_motivo   TEXT;
BEGIN
  SELECT f.assinatura, f.na_carteira, f.etapas
    INTO v_assin, v_cart, v_etp
    FROM v_convias_coleta_fila f WHERE f.numero_os = btrim(p_os);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'suspeita', false,
      'motivo', 'OS ' || p_os || ' não está marcada como CONVIAS — nada gravado');
  END IF;

  /* `etapa_chave` é SEMPRE vazia nas fotos que o robô grava (de
     propósito — ver o sql/convias_foto.sql), então contar por ela
     daria 1 para toda OS. O par (serviço, TSE) é o que a tela usa
     para casar foto com etapa, e é o que o robô de fato distingue. */
  SELECT count(*), count(DISTINCT coalesce(o.tss,'') || '|' || coalesce(o.tse,''))
    INTO v_fotos, v_etapas
    FROM convias_foto o WHERE btrim(o.numero_os) = btrim(p_os);

  v_suspeita := (p_etapas_vistas = 0 AND v_etp > 0);
  v_pend := (p_etapas_sem_resultado > 0 OR p_etapas_nao_abriram > 0
             OR p_clipe_sem_foto > 0 OR p_fotos_perdidas > 0);

  v_motivo := CASE
    WHEN v_suspeita THEN 'a tela veio sem etapa nenhuma, mas a execução tem '
                         || v_etp || ' — a leitura falhou, não a OS'
    WHEN NOT v_pend THEN 'em dia'
    /* `concat_ws` pula o que é NULL, então só aparece o que aconteceu
       — sem vírgula solta e sem precisar contar os casos. */
    ELSE (concat_ws(', ',
           nullif(CASE WHEN p_etapas_sem_resultado > 0
                  THEN p_etapas_sem_resultado || ' etapa(s) sem resultado' END,''),
           nullif(CASE WHEN p_clipe_sem_foto > 0
                  THEN p_clipe_sem_foto || ' com clipe e sem foto' END,''),
           nullif(CASE WHEN p_etapas_nao_abriram > 0
                  THEN p_etapas_nao_abriram || ' que não abriram' END,''),
           nullif(CASE WHEN p_fotos_perdidas > 0
                  THEN p_fotos_perdidas || ' foto(s) que não baixaram' END,''))
         || ' — volto')
  END;

  /* LEITURA SUSPEITA NÃO MARCA COLETA. Gravar `coletada_em` aqui
     satisfaria as três condições de parada da varredura e a OS nunca
     voltaria. Então só o aviso é gravado, e o freio das três
     tentativas é quem limita a insistência. */
  INSERT INTO convias_coleta
    (numero_os, assinatura, etapas_execucao, na_carteira, etapa_aberta,
     etapas_vistas, leitura_suspeita, fotos, etapas_com_foto,
     coletada_em, tentativas, motivo)
  VALUES
    (btrim(p_os), v_assin, v_etp, v_cart, v_pend,
     p_etapas_vistas, v_suspeita, v_fotos, v_etapas,
     CASE WHEN v_suspeita THEN NULL ELSE now() END, 0, v_motivo)
  ON CONFLICT (numero_os) DO UPDATE
     SET assinatura       = CASE WHEN v_suspeita THEN convias_coleta.assinatura
                                 ELSE EXCLUDED.assinatura END,
         etapas_execucao  = CASE WHEN v_suspeita THEN convias_coleta.etapas_execucao
                                 ELSE EXCLUDED.etapas_execucao END,
         na_carteira      = EXCLUDED.na_carteira,
         etapa_aberta     = CASE WHEN v_suspeita THEN convias_coleta.etapa_aberta
                                 ELSE EXCLUDED.etapa_aberta END,
         etapas_vistas    = EXCLUDED.etapas_vistas,
         leitura_suspeita = EXCLUDED.leitura_suspeita,
         fotos            = EXCLUDED.fotos,
         etapas_com_foto  = EXCLUDED.etapas_com_foto,
         coletada_em      = CASE WHEN v_suspeita THEN convias_coleta.coletada_em
                                 ELSE EXCLUDED.coletada_em END,
         /* ZERA O FREIO DAS TENTATIVAS, não o das revisitas: ler a
            tela foi um sucesso, mas voltar dez vezes na mesma OS
            parada não pode ser. Ver o teto no motivo 5 da view. */
         tentativas       = CASE WHEN v_suspeita THEN convias_coleta.tentativas ELSE 0 END,
         motivo           = EXCLUDED.motivo;

  RETURN jsonb_build_object('ok', NOT v_suspeita, 'suspeita', v_suspeita,
    'motivo', v_motivo, 'fotos', v_fotos, 'etapas_com_foto', v_etapas);
END $$;

REVOKE ALL ON FUNCTION convias_coletada(TEXT, INT, INT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION convias_coletada(TEXT, INT, INT, INT, INT, INT) TO service_role;
/* AS ASSINATURAS ANTIGAS SÃO DERRUBADAS, uma a uma. Deixadas para
   trás, o PostgREST escolhe a função pelo conjunto de argumentos que
   recebe: o robô novo manda seis nomes, erra a velha e devolve 404 —
   ou, pior, acerta uma intermediária e grava ignorando o adendo, sem
   dizer nada. */
DROP FUNCTION IF EXISTS convias_coletada(TEXT, INT, INT, INT);
DROP FUNCTION IF EXISTS convias_coletada(TEXT, INT, INT, INT, INT);


-- ------------------------------------------------------------
-- 5. A semente: não recoletar 35 OS que já têm foto
--
-- A memória nasce vazia, então a primeira varredura trataria as 64
-- OS como "primeira coleta" — incluindo as que já foram coletadas à
-- mão nos últimos dias. Recoletar é inofensivo (a chave única da
-- `convias_foto` recusa a foto repetida), mas são uns 50 minutos de
-- GEOCALL jogados fora.
--
-- A semente dá por em dia SÓ a OS que tem foto E já saiu da
-- carteira: fora da carteira, a OS não tem mais o que receber. A que
-- ainda está na carteira entra na dívida mesmo tendo foto, porque
-- pode ter ganhado etapa desde a coleta manual — e é justamente o
-- caso do adendo. Erra para o lado de ir olhar.
-- ------------------------------------------------------------
-- ⚠ E A SEMENTE SÓ VALE PARA COLETA QUE TERMINOU LIMPA. Uma foto de
-- quatorze bastava para a OS ser dada por encerrada, e o projeto tem
-- o caso medido: em 18/11/2026 a OS 26112417935 tinha quatro etapas
-- com foto e veio UMA. Semeada assim, as três condições de parada
-- valeriam e as outras três etapas nunca seriam buscadas — com a tela
-- dizendo "coletada". Então fica de fora toda OS cujo último pedido
-- falhou, voltou com OS incompleta ou carregou ressalva.
INSERT INTO convias_coleta
  (numero_os, assinatura, etapas_execucao, na_carteira, etapa_aberta,
   fotos, etapas_com_foto, coletada_em, motivo)
SELECT f.numero_os, NULL, f.etapas, false, false,
       (SELECT count(*) FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os),
       (SELECT count(DISTINCT coalesce(o.tss,'') || '|' || coalesce(o.tse,''))
          FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os),
       /* A DATA É A DA FOTO, não `now()`. Com `now()`, uma OS
          coletada à mão em 28/11 apareceria na tela como "coletada
          04/12/2026" — data inventada com cara de coleta do robô. */
       (SELECT max(o.criado_em) FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os),
       'semente: já tinha foto e está fora da carteira'
  FROM v_convias_coleta_fila f
 WHERE NOT f.na_carteira
   AND EXISTS (SELECT 1 FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os)
   AND NOT EXISTS (
     SELECT 1 FROM analise_pedido q
      WHERE q.tipo = 'convias' AND btrim(q.numero_os) = f.numero_os
        AND (q.estado = 'falhou'
             OR coalesce(cardinality(q.os_incompletas),0) > 0
             OR q.erro IS NOT NULL))
ON CONFLICT (numero_os) DO NOTHING;


-- ------------------------------------------------------------
-- 6. Permissões
--
-- A varredura é do robô: quem executa é a chave de serviço, e mais
-- ninguém. O REVOKE vem antes do GRANT porque o Supabase concede
-- EXECUTE a anon e authenticated por DEFAULT PRIVILEGES — uma função
-- que ESCREVE na fila do GEOCALL ao alcance da chave do bundle seria
-- um estranho mandando o robô trabalhar.
--
-- A tela só LÊ, e com a trava da aba: a OS de CONVIAS e o que já foi
-- coletado dela são do Bryan ("não, por enquanto só eu").
-- ------------------------------------------------------------
/* A CHAVE ANÔNIMA NÃO CHAMA A VARREDURA, e aqui isso é metade da
   trava: a função é SECURITY DEFINER e o IF de dentro dela libera
   quem vem sem `auth.uid()`, porque esse é o robô. `anon` também vem
   sem uid — então é este REVOKE que o impede de chegar ao corpo. As
   duas linhas andam juntas; tirar uma abre a porta. */
REVOKE ALL ON FUNCTION convias_enfileirar(INT, INT, BOOLEAN) FROM PUBLIC, anon;
/* Os GRANT são ESCRITOS, não herdados. O Supabase concede EXECUTE a
   `service_role` e a `authenticated` por DEFAULT PRIVILEGES, então sem
   estas linhas funcionaria hoje — e quebraria no dia em que alguém
   mudasse os padrões, com o PostgREST devolvendo 404 e o robô dizendo
   que o arquivo não foi rodado. Erro certo, causa errada.
   `authenticated` entra por causa do botão "varrer agora" da aba; o
   `pode_convias` é conferido dentro da função. */
GRANT EXECUTE ON FUNCTION convias_enfileirar(INT, INT, BOOLEAN) TO service_role, authenticated;

ALTER TABLE convias_coleta    ENABLE ROW LEVEL SECURITY;
ALTER TABLE convias_varredura ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS convias_coleta_ler ON convias_coleta;
CREATE POLICY convias_coleta_ler ON convias_coleta
  FOR SELECT TO authenticated USING (tem_convias());
DROP POLICY IF EXISTS convias_varredura_ler ON convias_varredura;
CREATE POLICY convias_varredura_ler ON convias_varredura
  FOR SELECT TO authenticated USING (tem_convias());

/* A view não tem RLS, e as tabelas de baixo (`os_nota`, `execucao`,
   `pendente_os`) são liberadas para todo mundo — então a trava tem de
   estar no GRANT. Diferente das views da aba, esta não leva
   `WHERE tem_convias()` no corpo: a função que a usa roda com a chave
   de serviço, para quem `tem_convias()` é falso. A trava aqui é não
   dar SELECT a anon nem a authenticated. */
REVOKE ALL ON convias_coleta, convias_varredura, v_convias_coleta_fila FROM anon;
REVOKE ALL ON v_convias_coleta_fila FROM authenticated;
/* DUAS CAMADAS, NÃO UMA. O Supabase concede ALL (inclusive INSERT,
   UPDATE e DELETE) a `authenticated` por DEFAULT PRIVILEGES no CREATE
   TABLE. Hoje a RLS recusa a escrita porque não existe política de
   INSERT nem de UPDATE — mas a trava fica de uma camada só, e quem
   acrescentar uma política ampla amanhã não vai se lembrar disto.
   Quem escreve nestas duas tabelas é o robô, e só ele. */
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES
    ON convias_coleta, convias_varredura FROM authenticated;
GRANT SELECT ON convias_coleta, convias_varredura TO authenticated;


-- ============================================================
-- CONFERÊNCIA — um bloco de cada vez, depois de rodar o arquivo
-- ============================================================

-- (A) O tamanho da dívida inicial. `primeira coleta` é o que o robô
--     vai buscar nas próximas varreduras, 8 por vez.
--     É a ÚNICA conferência deixada ligada, e de propósito: o SQL
--     Editor do Supabase roda o arquivo todo numa transação e mostra
--     só o resultado do último comando, então sem ela não dá para
--     saber se funcionou. O preço é saber que, se ela algum dia der
--     erro, desfaz o arquivo inteiro — ela é um SELECT na view que
--     acabou de ser criada acima, então ou as duas funcionam ou
--     nenhuma.
SELECT motivo, count(*) AS os
  FROM v_convias_coleta_fila
 GROUP BY motivo ORDER BY 2 DESC;

-- (A2) SE O ROBÔ DISSER 404 NOS PRIMEIROS MINUTOS, não é o arquivo:
--      o PostgREST guarda um cache do que existe no banco e precisa
--      ser avisado. O Supabase avisa sozinho, mas leva alguns
--      segundos. Esta linha força, e é inofensiva.
-- NOTIFY pgrst, 'reload schema';

-- (B) VER SEM MEXER. Teto 0 **não** é varredura de mentira: ele só
--     segura o motivo 'primeira coleta', e todos os outros passam e
--     ENFILEIRAM de verdade, queimando uma tentativa do freio. Para
--     só olhar quem está na fila e por quê, é esta consulta — ela não
--     escreve nada.
-- SELECT numero_os, motivo, na_carteira, etapas, coletada_em, etapa_aberta,
--        tentativas, revisitas
--   FROM v_convias_coleta_fila WHERE motivo IS NOT NULL ORDER BY motivo, numero_os;

-- (C) A varredura de verdade, uma vez, na mão. Deve devolver até 8
--     linhas com o motivo de cada uma.
-- SELECT * FROM convias_enfileirar();
-- SELECT * FROM convias_varredura;
-- SELECT id, numero_os, estado, pedido_por_nome FROM analise_pedido
--  WHERE tipo = 'convias' ORDER BY id DESC LIMIT 10;

-- (D) A REGRA REPETIDA NÃO DIVERGIU: as duas contagens de OS marcadas
--     têm de ser IGUAIS. Diferença significa que `v_convias_os` e
--     esta view deixaram de concordar sobre o que é CONVIAS.
--     Rode LOGADO como o Bryan, senão a v_convias_os devolve zero.
-- SELECT (SELECT count(*) FROM v_convias_coleta_fila) AS aqui,
--        (SELECT count(*) FROM v_convias_os)          AS na_aba;

-- (E) O freio funciona: enfileirar a mesma coisa quatro vezes sem
--     coleta no meio tem de parar na terceira.
-- SELECT * FROM convias_enfileirar(8, 0, true);  -- repita 4x
-- SELECT numero_os, tentativas, motivo FROM convias_coleta ORDER BY tentativas DESC LIMIT 5;

-- (F) Quem a varredura considera EM DIA, e por quê. A lista deve
--     encolher conforme o robô trabalha.
-- SELECT numero_os, coletada_em, fotos, etapa_aberta, na_carteira
--   FROM convias_coleta WHERE motivo LIKE 'semente%' ORDER BY numero_os;


-- ============================================================
-- DESFAZER
-- ============================================================
-- O robô volta a só atender o botão da tela, sem perder foto nenhuma.
-- DROP FUNCTION IF EXISTS convias_enfileirar(INT, INT, BOOLEAN);
-- DROP VIEW IF EXISTS v_convias_coleta_fila;
-- DROP TABLE IF EXISTS convias_coleta;
-- DROP TABLE IF EXISTS convias_varredura;
