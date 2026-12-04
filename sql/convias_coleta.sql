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
     perderia a mudança da outra. */
  SELECT btrim(p.dados->>'Número OS') AS numero_os,
         string_agg(
           coalesce(p.dados->>'TSS','')               || '~' ||
           coalesce(p.dados->>'Status da OS','')      || '~' ||
           coalesce(p.dados->>'Causa Resultado','')   || '~' ||
           coalesce(p.dados->>'Data Fim Execução',''),
           ' | ' ORDER BY coalesce(p.dados->>'TSS','')) AS assinatura
    FROM pendente_os p
   GROUP BY 1
),
ex AS (
  SELECT btrim(x.numero_os) AS numero_os, count(*)::int AS etapas
    FROM execucao x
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
         WHEN k.etapa_aberta AND k.coletada_em < now() - INTERVAL '20 hours' THEN 'etapa estava aberta'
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
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION convias_enfileirar(
  p_teto_novas INT     DEFAULT 8,
  p_minimo_min INT     DEFAULT 20,
  p_forcar     BOOLEAN DEFAULT false
) RETURNS TABLE (numero_os TEXT, motivo TEXT)
LANGUAGE plpgsql AS $$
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
  SELECT m.updated_at INTO v_cart_agora FROM pendente_meta m WHERE m.id = 1;
  SELECT v.carteira_em, v.quando INTO v_cart_vista, v_quando
    FROM convias_varredura v WHERE v.id = 1;

  /* NÃO É HORA: a carteira é a mesma e o relógio não venceu. Sai sem
     escrever nada, para a tela continuar mostrando a varredura de
     verdade e não um carimbo de cada minuto. */
  IF NOT p_forcar
     AND v_cart_agora IS NOT DISTINCT FROM v_cart_vista
     AND v_quando > now() - (p_minimo_min || ' minutes')::INTERVAL THEN
    RETURN;
  END IF;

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
-- `p_etapas_sem_resultado` É O ADENDO DO BRYAN. Vem do robô, que
-- acabou de ver a tela: quantas etapas da OS estavam sem resultado
-- ("-" ou vazio). Maior que zero, a OS NÃO é dada por encerrada.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION convias_coletada(
  p_os                   TEXT,
  p_etapas_sem_resultado INT DEFAULT 0,
  p_fotos                INT DEFAULT 0,
  p_etapas_com_foto      INT DEFAULT 0,
  p_etapas_nao_abriram   INT DEFAULT 0
) RETURNS TEXT
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_assin TEXT;
  v_cart  BOOLEAN;
  v_etp   INT;
BEGIN
  SELECT f.assinatura, f.na_carteira, f.etapas
    INTO v_assin, v_cart, v_etp
    FROM v_convias_coleta_fila f WHERE f.numero_os = btrim(p_os);
  IF NOT FOUND THEN
    RETURN 'OS ' || p_os || ' não está marcada como CONVIAS — nada gravado';
  END IF;

  INSERT INTO convias_coleta
    (numero_os, assinatura, etapas_execucao, na_carteira, etapa_aberta,
     fotos, etapas_com_foto, coletada_em, tentativas, motivo)
  VALUES
    (btrim(p_os), v_assin, v_etp, v_cart,
     (p_etapas_sem_resultado > 0 OR p_etapas_nao_abriram > 0),
     p_fotos, p_etapas_com_foto, now(), 0,
     /* AS DUAS RAZÕES DE VOLTAR SÃO DIFERENTES, e a tela tem de poder
        dizer qual é: etapa sem resultado é a equipe que ainda não
        terminou (a foto vai nascer); etapa que não abriu é tropeço de
        tela (a foto existe e nós não a pegamos). Uma espera, a outra
        é defeito nosso. */
     CASE WHEN p_etapas_sem_resultado > 0 AND p_etapas_nao_abriram > 0
          THEN p_etapas_sem_resultado || ' etapa(s) sem resultado e '
               || p_etapas_nao_abriram || ' que não abriram — volto'
          WHEN p_etapas_sem_resultado > 0
          THEN p_etapas_sem_resultado || ' etapa(s) ainda sem resultado — volto'
          WHEN p_etapas_nao_abriram > 0
          THEN p_etapas_nao_abriram || ' etapa(s) não abriram — volto'
          ELSE 'em dia' END)
  ON CONFLICT (numero_os) DO UPDATE
     SET assinatura = EXCLUDED.assinatura,
         etapas_execucao = EXCLUDED.etapas_execucao,
         na_carteira = EXCLUDED.na_carteira,
         etapa_aberta = EXCLUDED.etapa_aberta,
         fotos = EXCLUDED.fotos,
         etapas_com_foto = EXCLUDED.etapas_com_foto,
         coletada_em = EXCLUDED.coletada_em,
         /* ZERA O FREIO: coleta boa é o único jeito de recomeçar a
            contagem das três tentativas. */
         tentativas = 0,
         motivo = EXCLUDED.motivo;

  RETURN (SELECT k.motivo FROM convias_coleta k WHERE k.numero_os = btrim(p_os));
END $$;

REVOKE ALL ON FUNCTION convias_coletada(TEXT, INT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION convias_coletada(TEXT, INT, INT, INT, INT) TO service_role;
/* A assinatura de 4 argumentos existiu numa versão anterior deste
   arquivo; deixada para trás, o robô novo chamaria a função velha
   (que ignora o `p_etapas_nao_abriram`) e o PostgREST escolheria pelo
   número de argumentos, calado. */
DROP FUNCTION IF EXISTS convias_coletada(TEXT, INT, INT, INT);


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
INSERT INTO convias_coleta
  (numero_os, assinatura, etapas_execucao, na_carteira, etapa_aberta,
   fotos, etapas_com_foto, coletada_em, motivo)
SELECT f.numero_os, NULL, f.etapas, false, false,
       (SELECT count(*) FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os),
       (SELECT count(DISTINCT o.etapa_chave) FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os),
       now(), 'semente: já tinha foto e está fora da carteira'
  FROM v_convias_coleta_fila f
 WHERE NOT f.na_carteira
   AND EXISTS (SELECT 1 FROM convias_foto o WHERE btrim(o.numero_os) = f.numero_os)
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
REVOKE ALL ON FUNCTION convias_enfileirar(INT, INT, BOOLEAN) FROM PUBLIC, anon, authenticated;
/* O GRANT para a chave de serviço é ESCRITO, não herdado. O Supabase
   concede EXECUTE a `service_role` por DEFAULT PRIVILEGES, então sem
   esta linha funcionaria hoje — e quebraria no dia em que alguém
   mudasse os padrões, com o PostgREST devolvendo 404 e o robô dizendo
   que o arquivo não foi rodado. Erro certo, causa errada. */
GRANT EXECUTE ON FUNCTION convias_enfileirar(INT, INT, BOOLEAN) TO service_role;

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
GRANT SELECT ON convias_coleta, convias_varredura TO authenticated;
REVOKE ALL ON convias_coleta, convias_varredura, v_convias_coleta_fila FROM anon;
REVOKE ALL ON v_convias_coleta_fila FROM authenticated;


-- ============================================================
-- CONFERÊNCIA — um bloco de cada vez, depois de rodar o arquivo
-- ============================================================

-- (A) O tamanho da dívida inicial. `primeira coleta` é o que o robô
--     vai buscar nas próximas varreduras, 8 por vez.
SELECT motivo, count(*) AS os
  FROM v_convias_coleta_fila
 GROUP BY motivo ORDER BY 2 DESC;

-- (A2) SE O ROBÔ DISSER 404 NOS PRIMEIROS MINUTOS, não é o arquivo:
--      o PostgREST guarda um cache do que existe no banco e precisa
--      ser avisado. O Supabase avisa sozinho, mas leva alguns
--      segundos. Esta linha força, e é inofensiva.
-- NOTIFY pgrst, 'reload schema';

-- (B) A varredura de mentira: `p_forcar` com teto 0 não enfileira
--     nada e mostra que a conta roda. Tem de devolver zero linhas.
-- SELECT * FROM convias_enfileirar(0, 0, true);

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
