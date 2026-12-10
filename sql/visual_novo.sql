-- ============================================================
-- visual_novo.sql — QUEM VÊ O VISUAL NOVO DO SITE
--
-- O site ganhou um visual novo (cores, letras, menu na lateral e
-- tema claro/escuro), mas ele só aparece para a conta que tiver
-- `perfis.visual_novo = true`. Todo o resto continua vendo o site
-- exatamente como era. É o jeito de o Bryan olhar online, com os
-- dados de verdade, antes de liberar para a equipe. (10/12/2026)
--
-- NÃO É PERMISSÃO. O nome não começa com `pode_` de propósito: a
-- `conta_liberada()` conta toda coluna `pode_...` como "esta conta
-- foi liberada", e esta aqui é só aparência — não abre aba nem dado.
--
-- SEM ESTE ARQUIVO O SITE FUNCIONA IGUAL: ele pede a coluna, o banco
-- recusa, e a leitura do perfil cai no degrau de baixo, sem ela.
--
-- PARA LIGAR EM MAIS ALGUÉM depois:
--   UPDATE perfis SET visual_novo = true WHERE email = 'pessoa@exemplo.com';
-- PARA DESLIGAR (volta ao visual de sempre na hora, no próximo F5):
--   UPDATE perfis SET visual_novo = false WHERE email = 'bmdeodato@gmail.com';
-- ============================================================

ALTER TABLE perfis ADD COLUMN IF NOT EXISTS visual_novo boolean NOT NULL DEFAULT false;

UPDATE perfis SET visual_novo = true WHERE email = 'bmdeodato@gmail.com';

NOTIFY pgrst, 'reload schema';

-- CONFERÊNCIA: tem de aparecer UMA linha com visual_novo = true, a sua.
-- Se não aparecer nenhuma, o seu e-mail no site é outro: me diga qual.
SELECT email, nome, visual_novo FROM perfis ORDER BY visual_novo DESC, email;
