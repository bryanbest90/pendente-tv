// A previsão do fechamento do IDG, sozinha.   node scripts/teste_idg_previsao.mjs
import { prever, faltamParaMeta, abertosDaRegua, fimDoMes, custoDeUmFora } from "../src/idgPrevisao.js";
let falhas = 0;
const ok = (c, m, v) => { console.log((c ? "  ok  " : "  FALHOU  ") + m + (c || v === undefined ? "" : "  -> " + JSON.stringify(v))); if (!c) falhas++; };
const perto = (a, b) => a !== null && Math.abs(a - b) < 0.005;
const L = (d, h = 0, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const AGORA = L(28, 10, 0), FIM = fimDoMes(AGORA);

console.log("\n1. o fim do mês");
ok(new Date(FIM).getDate() === 31 && new Date(FIM).getMonth() === 11 && new Date(FIM).getHours() === 23, "dezembro acaba em 31/12 23:59");
ok(new Date(fimDoMes(new Date(2027, 1, 10).getTime())).getDate() === 28, "fevereiro de 2027 acaba no dia 28");

console.log("\n2. uma frente: hoje, pior, melhor e no ritmo");
const ab = (indicador, n, tipo) => Array.from({ length: n }, (_, i) => ({ indicador, r: { "Número OS": indicador + tipo + i },
  vencido: tipo === "v", viraMs: tipo === "v" ? L(20) : tipo === "s" ? L(30, 12) + i : new Date(2027, 0, 5).getTime() }));
{ const p = prever({ frentes: [{ id: "ISAPa", dentro: 80, fora: 20 }], agoraMs: AGORA, fimMesMs: FIM,
    abertos: [...ab("ISAPa", 5, "v"), ...ab("ISAPa", 10, "s"), ...ab("ISAPa", 3, "d")] });
  const f = p.frentes[0];
  ok(f.divida === 5 && f.salvaveis === 10 && f.depois === 3, "5 já vencidos, 10 vencem até o fim do mês, 3 só depois", [f.divida, f.salvaveis, f.depois]);
  ok(perto(f.hoje, 80), "hoje: 80,00", f.hoje);
  ok(perto(f.pior, 100 * 80 / 115), "pior (dívida baixada, os 10 perdidos): 69,57", f.pior);
  ok(perto(f.melhor, 100 * 90 / 115), "melhor (dívida baixada, os 10 salvos): 78,26", f.melhor);
  ok(perto(f.ritmo, 100 * 88 / 115), "no ritmo (8 dos 10 salvos, como no mês): 76,52", f.ritmo);
  ok(perto(p.hoje, 80) && perto(p.ritmo, 100 * 88 / 115), "com uma frente só, o IDG é o dela");
  ok(perto(f.pesoDeUm, 100 / 115), "cada serviço salvo ou perdido vale 0,87 ponto nesta frente (uma frente só)", f.pesoDeUm);
  ok(p.lista.length === 10 && p.lista[0].viraMs <= p.lista[9].viraMs, "a lista é a dos que ainda dá para salvar, do que vence primeiro"); }

console.log("\n3. o IDG é a MÉDIA das frentes que têm serviço");
{ const p = prever({ frentes: [{ id: "ISAPa", dentro: 80, fora: 20 }, { id: "ISAPe", dentro: 45, fora: 5 }, { id: "ISAPr", dentro: 0, fora: 0 }],
    agoraMs: AGORA, fimMesMs: FIM, abertos: [...ab("ISAPe", 5, "v")] });
  ok(perto(p.hoje, 85), "hoje: média de 80 e 90 = 85 (a frente vazia não entra)", p.hoje);
  ok(p.frentes[2].hoje === null && p.frentes[2].pior === null, "frente sem nada: null, não 0% nem 100%");
  ok(perto(p.pior, (80 + 100 * 45 / 55) / 2), "pior: a dívida do esgoto derruba só o esgoto", p.pior);
  ok(perto(p.frentes[1].pesoDeUm, 100 / 55 / 2), "peso de um serviço do esgoto: 1/55 da frente, dividido pelas 2 frentes", p.frentes[1].pesoDeUm);
  ok(p.completo === false, "avisa que a média não tem as três frentes"); }

console.log("\n4. frente que ainda não fechou nada, mas tem carteira");
{ const p = prever({ frentes: [{ id: "ISAPa", dentro: 90, fora: 10 }, { id: "ISAPr", dentro: 0, fora: 0 }],
    agoraMs: AGORA, fimMesMs: FIM, abertos: [...ab("ISAPr", 2, "v"), ...ab("ISAPr", 8, "s")] });
  const r = p.frentes[1];
  ok(r.hoje === null && perto(r.pior, 0) && perto(r.melhor, 80), "hoje null; pior 0 (2 fora + 8 perdidos); melhor 80", [r.hoje, r.pior, r.melhor]);
  ok(perto(r.ritmo, 100 * (0.9 * 8) / 10), "no ritmo usa o acerto das OUTRAS frentes (90%): 72", r.ritmo);
  ok(perto(p.hoje, 90) && perto(p.pior, 45), "o IDG de hoje é 90; no pior caso a frente nova entra e a média cai para 45", [p.hoje, p.pior]); }

console.log("\n5. quantos no prazo faltam para a meta");
ok(faltamParaMeta({ dentro: 80, fora: 20, divida: 5 }, 85) === 62, "80/20 com 5 de dívida, meta 85: faltam 62 (142/167 = 85,03)", faltamParaMeta({ dentro: 80, fora: 20, divida: 5 }, 85));
ok(faltamParaMeta({ dentro: 80, fora: 20, divida: 0 }, 85) === 34, "sem a dívida: 34 (114/134 = 85,07)", faltamParaMeta({ dentro: 80, fora: 20, divida: 0 }, 85));
ok(faltamParaMeta({ dentro: 90, fora: 10, divida: 0 }, 85) === 0, "já está acima da meta: 0");
ok(faltamParaMeta({ dentro: 17, fora: 3, divida: 0 }, 85) === 0, "exatamente na meta (17/20): 0");
ok(faltamParaMeta({ dentro: 80, fora: 20, divida: 0 }, 100) === null, "meta de 100% com um fora já contado: impossível (null)");
ok(faltamParaMeta({ dentro: 0, fora: 0, divida: 0 }, 85) === 0, "frente vazia não deve nada");
ok(perto(custoDeUmFora(85), 85 / 15), "cada fora custa 5,67 no prazo para manter 85%", custoDeUmFora(85));

console.log("\n6. a carteira aberta contra a régua");
{ const regua = [{ tss_busca: "VAZAMENTO DE AGUA", tss: "VAZAMENTO DE ÁGUA", indicador: "ISAPa", prazo: 0, tipo_prazo: "DC" },
                 { tss_busca: "RELIGAR", tss: "RELIGAR", indicador: "ISAPa", prazo: 24, tipo_prazo: "H" }];
  const rows = [
    { "Número OS": "1", TSS: "VAZAMENTO DE ÁGUA", ATC: "923", "Data de Competência": "27/12/2026 15:00" },   // vira 28/12 15:00 — aberto
    { "Número OS": "2", TSS: "Vazamento de Agua ", ATC: "929", "Data de Competência": "26/12/2026 09:00" },  // virou 27/12 09:00 — vencido
    { "Número OS": "3", TSS: "RELIGAR", ATC: "923", "Data de Competência": "28/12/2026 09:00" },             // 25 h: vira 29/12 10:00
    { "Número OS": "4", TSS: "FRESAR", ATC: "923", "Data de Competência": "20/12/2026 09:00" },              // fora da régua
    { "Número OS": "5", TSS: "RELIGAR", ATC: "923", "Data de Competência": "" },                             // sem data
  ];
  const a = abertosDaRegua(rows, regua, { agoraMs: AGORA });
  ok(a.itens.map(x => x.r["Número OS"] + (x.vencido ? "v" : "")).join() === "1,2v,3", "entram 1, 2 (vencido) e 3; casa sem acento e sem caixa", a.itens.map(x => x.r["Número OS"] + (x.vencido ? "v" : "")));
  ok(a.semRegua === 1, "1 fora da régua (não entra na conta do índice)", a.semRegua);
  ok(a.itens[0].viraMs === L(28, 15) && a.itens[2].viraMs === L(29, 10), "vira em competência + (prazo+1) unidades — o mesmo +1 da carteira");
  ok(abertosDaRegua(rows, regua, { agoraMs: AGORA, atc: 929 }).itens.map(x => x.r["Número OS"]).join() === "2", "filtra pela unidade"); }

console.log(falhas ? `\n❌ ${falhas} FALHA(S)` : "\n✅ PASSOU");
process.exit(falhas ? 1 : 0);
