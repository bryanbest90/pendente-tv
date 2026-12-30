// O aviso de versão nova do site, sozinho.   node scripts/teste_versao.mjs
import { lerRemota, maisNova, decidir, UMA_HORA } from "../src/versao.js";
let falhas = 0;
const ok = (c, m, v) => { console.log((c ? "  ok  " : "  FALHOU  ") + m + (c || v === undefined ? "" : "  -> " + JSON.stringify(v))); if (!c) falhas++; };
const A = "1798600000000", B = "1798600600000";   // B foi publicada 10 min depois de A
const AGORA = 1_000_000;

console.log("1) ler o arquivo de versão");
ok(lerRemota({ versao: B }) === B, "arquivo bom devolve a versão");
ok(lerRemota({ versao: 1798600600000 }) === B, "número vira texto");
ok(lerRemota(null) === null && lerRemota({}) === null && lerRemota({ versao: "" }) === null, "vazio, sem campo ou nulo: não sei");
ok(lerRemota("<!doctype html>") === null && lerRemota([B]) === null, "página no lugar do arquivo: não sei");

console.log("2) qual é mais nova");
ok(maisNova(B, A) === true, "publicada depois é mais nova");
ok(maisNova(A, B) === false, "publicada antes NÃO é mais nova");
ok(maisNova(A, A) === false, "a mesma não é mais nova");
ok(maisNova("abc", "abd") === true && maisNova("abc", "abc") === false, "se não for número, basta ser diferente");
ok(maisNova(null, A) === false && maisNova(B, "") === false, "sem um dos lados: não sei, então não");

console.log("3) o que fazer");
const d = o => decidir({ minha: A, remota: B, tv: false, jaRecarreguei: "", adiada: null, agoraMs: AGORA, ...o });
ok(d({}) === "avisar", "versão nova, tela comum: avisa", d({}));
ok(d({ remota: A }) === "nada", "mesma versão: nada");
ok(d({ remota: null }) === "nada", "não consegui ler: nada (falha de leitura não vira aviso)");
ok(d({ minha: "" }) === "nada", "site sem versão (modo de desenvolvimento): nada");
ok(d({ minha: B, remota: A }) === "nada", "o arquivo é mais VELHO que a página: nada");
ok(d({ tv: true }) === "recarregar", "versão nova na TV: recarrega sozinha");
ok(d({ tv: true, jaRecarreguei: B }) === "avisar", "TV que JÁ recarregou por esta versão e continua velha: só avisa (não entra em laço)");
ok(d({ tv: true, jaRecarreguei: "1798600300000" }) === "recarregar", "TV que recarregou por uma versão anterior recarrega de novo pela mais nova");
ok(d({ adiada: { versao: B, ate: AGORA + 1000 } }) === "nada", "apertou Depois: fica quieto até a hora marcada");
ok(d({ adiada: { versao: B, ate: AGORA - 1 } }) === "avisar", "passou a hora: avisa de novo");
ok(d({ adiada: { versao: A, ate: AGORA + 1000 } }) === "avisar", "o Depois era de OUTRA versão: avisa");
ok(d({ tv: true, adiada: { versao: B, ate: AGORA + 1000 } }) === "recarregar", "na TV o Depois não segura a atualização");
ok(UMA_HORA === 3600000, "o Depois vale uma hora");

console.log(falhas ? `\n❌ ${falhas} FALHA(S)` : "\n✅ PASSOU");
process.exit(falhas ? 1 : 0);
