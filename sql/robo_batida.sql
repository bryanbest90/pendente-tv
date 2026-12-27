-- ════════════════════════════════════════════════════════════════
-- ROBO_BATIDA — o aviso de robô parado (27/12/2026)
--
-- (Bryan: "vamos fazer o aviso quando o robô para".)
--
-- Cada robô, ao terminar uma rodada, deixa aqui uma linha dizendo
-- quando foi e se deu certo. O site lê e mostra uma faixa quando um
-- robô fica sem rodada boa por mais tempo que a tolerância dele; o
-- vigia da nuvem lê a mesma coisa e avisa no Telegram.
--
-- A REGRA DE "PARADO" MORA AQUI, num lugar só (`robos_estado`): sem
-- rodada BOA há mais de `tolerancia_min`. Rodada que falha não conta
-- como boa — robô que roda e falha toda vez também está parado.
--
-- QUEM GRAVA: só os robôs (chave de serviço), pela `robo_bateu`.
-- QUEM LÊ: toda conta liberada, pela `robos_estado`. A tabela em si é
-- fechada. O texto do erro vai junto: é a frase do orquestrador
-- ("terminou com erro (codigo 1)"), sem dado de cliente nem senha.
--
-- Sem este arquivo nada quebra: os robôs escrevem uma linha no log e o
-- site não mostra faixa nenhuma. Rodar de novo não apaga as batidas.
-- Para desfazer:  DROP FUNCTION robos_estado(); DROP FUNCTION
--   robo_bateu(text,text,boolean,integer,integer,text); DROP TABLE robo_batida;
-- ════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS robo_batida (
  robo             text PRIMARY KEY,
  nome             text NOT NULL,
  tolerancia_min   integer NOT NULL CHECK (tolerancia_min > 0),
  ultima_ok        timestamptz,
  ultima_tentativa timestamptz,
  ultimo_resultado text CHECK (ultimo_resultado IN ('ok', 'erro')),
  ultimo_erro      text,
  duracao_seg      integer,
  falhas_seguidas  integer NOT NULL DEFAULT 0
);
ALTER TABLE robo_batida ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON robo_batida FROM PUBLIC, anon, authenticated;
GRANT ALL ON robo_batida TO service_role;

-- O robô bate: uma chamada, boa ou ruim.
CREATE OR REPLACE FUNCTION robo_bateu(
  p_robo text, p_nome text, p_ok boolean, p_tolerancia_min integer,
  p_duracao_seg integer DEFAULT NULL, p_erro text DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path = public, pg_temp AS $$
  INSERT INTO robo_batida AS b (robo, nome, tolerancia_min, ultima_ok, ultima_tentativa,
                                ultimo_resultado, ultimo_erro, duracao_seg, falhas_seguidas)
  VALUES (p_robo, p_nome, p_tolerancia_min, CASE WHEN p_ok THEN now() END, now(),
          CASE WHEN p_ok THEN 'ok' ELSE 'erro' END, CASE WHEN p_ok THEN NULL ELSE left(p_erro, 300) END,
          p_duracao_seg, CASE WHEN p_ok THEN 0 ELSE 1 END)
  ON CONFLICT (robo) DO UPDATE SET
    nome             = EXCLUDED.nome,
    tolerancia_min   = EXCLUDED.tolerancia_min,
    ultima_ok        = COALESCE(EXCLUDED.ultima_ok, b.ultima_ok),   -- falha não apaga a última boa
    ultima_tentativa = EXCLUDED.ultima_tentativa,
    ultimo_resultado = EXCLUDED.ultimo_resultado,
    ultimo_erro      = EXCLUDED.ultimo_erro,
    duracao_seg      = EXCLUDED.duracao_seg,
    falhas_seguidas  = CASE WHEN p_ok THEN 0 ELSE b.falhas_seguidas + 1 END
$$;
REVOKE ALL ON FUNCTION robo_bateu(text, text, boolean, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION robo_bateu(text, text, boolean, integer, integer, text) TO service_role;

-- Quem lê. A trava é de duas peças, como nas outras rotinas: sem
-- identidade é o robô (o vigia) e passa; com identidade, tem de ser
-- conta liberada; e o anônimo, que também vem sem identidade, é
-- barrado pelo REVOKE. A hora é a do BANCO, para o relógio errado de
-- um computador não inventar robô parado.
CREATE OR REPLACE FUNCTION robos_estado() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT conta_liberada() THEN
    RETURN jsonb_build_object('agora', now(), 'robos', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object('agora', now(), 'robos', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'robo', robo, 'nome', nome, 'tolerancia_min', tolerancia_min,
             'ultima_ok', ultima_ok, 'ultima_tentativa', ultima_tentativa,
             'ultimo_resultado', ultimo_resultado, 'ultimo_erro', ultimo_erro,
             'duracao_seg', duracao_seg, 'falhas_seguidas', falhas_seguidas,
             'minutos_sem_ok', CASE WHEN ultima_ok IS NULL THEN NULL
                                    ELSE floor(extract(epoch FROM now() - ultima_ok) / 60)::int END,
             'atrasado', ultima_ok IS NULL OR now() - ultima_ok > make_interval(mins => tolerancia_min))
           ORDER BY nome)
      FROM robo_batida), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION robos_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION robos_estado() TO authenticated, service_role;

COMMIT;

-- CONFERÊNCIA: uma linha por robô que já bateu. Logo depois de rodar
-- este arquivo a lista vem VAZIA — é o esperado: os robôs só começam a
-- bater depois de atualizados na nuvem.
SELECT robo, nome, tolerancia_min AS parado_depois_de_min,
       to_char(ultima_ok AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') AS ultima_boa,
       to_char(ultima_tentativa AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') AS ultima_tentativa,
       ultimo_resultado, falhas_seguidas, ultimo_erro
  FROM robo_batida ORDER BY nome;
