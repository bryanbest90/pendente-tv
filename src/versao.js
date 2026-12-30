/* ════════════════════════════════════════════════════════════
   versao.js — A CONTA do aviso "saiu uma versão nova do site".
   Roda sozinha:  node scripts/teste_versao.mjs

   O site não se atualiza sozinho: quem está com a página aberta fica
   na versão de quando abriu, até dar F5 — e a TV fica dias assim.
   Cada publicação grava um número (a hora em que foi montada) em dois
   lugares: dentro do site (`MINHA`) e no arquivo /versao.json. A
   página aberta relê o arquivo de tempos em tempos; se o número de lá
   for MAIOR que o dela, saiu versão nova.

   · tela comum: AVISA, e quem decide a hora de recarregar é a pessoa
     (ela pode estar no meio de uma observação);
   · TV (`pt-tv`): RECARREGA sozinha — ninguém vai apertar o botão;
   · falha de leitura NÃO vira aviso: "não consegui ler" é "não sei".
   ════════════════════════════════════════════════════════════ */

// O Vite troca __VERSAO__ pelo número da publicação (vite.config.js).
// No teste de mesa (node) ele não existe: fica vazio, e vazio é "não sei".
export const MINHA = typeof __VERSAO__ !== "undefined" ? String(__VERSAO__) : "";

export const UMA_HORA = 3600000;

// O que o /versao.json trouxe → o número, ou null se não for o arquivo.
export function lerRemota(j) {
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const v = j.versao;
  if (v === undefined || v === null || v === "") return null;
  return String(v);
}

// `a` é mais nova que `b`? Os dois são a hora da publicação, em número.
// Se algum não for número, basta ser diferente. Faltando um lado: não.
export function maisNova(a, b) {
  if (!a || !b) return false;
  const na = Number(a), nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na > nb;
  return String(a) !== String(b);
}

/* O que fazer agora: "nada" | "avisar" | "recarregar".
   `jaRecarreguei` é a versão pela qual esta TV já recarregou sozinha:
   se ela recarregou e CONTINUA velha (a página nova não veio), não
   recarrega de novo — senão a TV ficaria piscando para sempre.
   `adiada` = {versao, ate}: a pessoa apertou "Depois". */
export function decidir({ minha, remota, tv, jaRecarreguei, adiada, agoraMs }) {
  if (!minha || !remota || !maisNova(remota, minha)) return "nada";
  if (tv) return jaRecarreguei && String(jaRecarreguei) === String(remota) ? "avisar" : "recarregar";
  if (adiada && String(adiada.versao) === String(remota) && Number(adiada.ate) > agoraMs) return "nada";
  return "avisar";
}
