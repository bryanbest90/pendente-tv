// A frase do aviso de robô parado (src/robos.js), sem banco.
//   node scripts/teste_robos.mjs
import { duracaoRobo, horaRobo, parados, paradosPara, fraseDoRobo } from "../src/robos.js";
let falhas = 0; const ok = (c, m) => { console.log((c ? "  ok  " : "  FALHOU  ") + m); if (!c) falhas++; };
const T = Date.parse("2026-12-27T15:00:00-03:00"), h = n => new Date(T - n * 3600e3).toISOString();
const r = o => ({ robo: "pendente", nome: "PENDENTE", tolerancia_min: 150, ultima_ok: h(1), ultima_tentativa: h(1), ultimo_resultado: "ok", falhas_seguidas: 0, minutos_sem_ok: 60, atrasado: false, ...o });

ok(duracaoRobo(45) === "45 min" && duracaoRobo(190) === "3 h 10" && duracaoRobo(4 * 1440) === "4 dias" && duracaoRobo(null) === "", "o tempo por extenso (e vazio quando não há)");
ok(/^\d\d\/\d\d \d\d:\d\d$/.test(horaRobo(h(0))) && horaRobo(null) === "" && horaRobo("lixo") === "", "a hora: dd/mm hh:mm, vazia para valor ruim");
ok(parados([r(), r({ robo: "x", atrasado: true }), null]).length === 1 && parados(null).length === 0, "parados: só os atrasados; lista nula não quebra");
const dois = [r({ atrasado: true }), r({ robo: "copia", nome: "CÓPIA DE SEGURANÇA", atrasado: true }), r({ robo: "vistoria" })];
ok(paradosPara(dois, false).map(x => x.robo).join() === "pendente" && paradosPara(dois, true).map(x => x.robo).join() === "pendente,copia",
  "a cópia de segurança parada só entra no aviso do administrador; os outros robôs, no de todos");
ok(paradosPara([r({ robo: "copia", atrasado: false })], true).length === 0 && paradosPara(null, true).length === 0, "cópia em dia não avisa ninguém; lista nula não quebra");
let f = fraseDoRobo(r({ atrasado: true, ultima_ok: h(4), minutos_sem_ok: 240, ultima_tentativa: h(0.2), ultimo_resultado: "erro", falhas_seguidas: 4 }), T);
ok(/PENDENTE: sem rodada boa há 4 h 00 \(última: \d\d\/\d\d \d\d:\d\d\) — está tentando e falhando \(4 vezes seguidas\)/.test(f), "tenta e falha: diz há quanto tempo e quantas falhas — " + f);
f = fraseDoRobo(r({ atrasado: true, ultima_ok: h(5), minutos_sem_ok: 300, ultima_tentativa: h(5) }), T);
ok(/não está nem tentando rodar/.test(f), "nem tenta: diz isso (orquestrador ou máquina parados)");
f = fraseDoRobo(r({ atrasado: true, ultima_ok: null, minutos_sem_ok: null, ultima_tentativa: h(0.1), ultimo_resultado: "erro", falhas_seguidas: 1 }), T);
ok(/ainda não teve nenhuma rodada boa — está tentando e falhando \(1 vez seguida\)/.test(f), "nunca rodou bem: não inventa tempo; singular certo");
console.log(falhas ? "\nFALHOU: " + falhas : "\nPASSOU"); process.exit(falhas ? 1 : 0);
