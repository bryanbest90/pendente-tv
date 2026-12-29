// O alerta "vence hoje e ninguém saiu com ele", sozinho.   node scripts/teste_alerta_prazo.mjs
import { alertaDeHoje, fimDoDia, equipesDosServicos, textoDaEquipe, notaDaEquipe } from "../src/alertaPrazo.js";
let falhas = 0;
const ok = (c, m, v) => { console.log((c ? "  ok  " : "  FALHOU  ") + m + (c || v === undefined ? "" : "  -> " + JSON.stringify(v))); if (!c) falhas++; };
const norm = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
const dataBR = v => { const m = String(v || "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : null; };
const textoResidual = min => { const neg = min < 0, a = Math.abs(min); const d = Math.floor(a / 1440), h = Math.floor((a % 1440) / 60), m = a % 60;
  const p = []; if (d) p.push(d + "d"); if (d || h) p.push(h + "h"); p.push(m + "m"); return (neg ? "-" : "") + p.join(","); };
const regua = new Map([["VAZAMENTO DE AGUA", { prazo: 0, tipo_prazo: "DC" }], ["REPOR ASFALTO", { prazo: 5, tipo_prazo: "DC" }]]);
const L = (d, h = 0, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const AGORA = L(28, 10, 0);
const ctx = { regua, norm, dataBR, gravadaMs: AGORA };
// linha como o aplicarPrazoIsap deixa: prazo 0 dias = vira 24 h depois da competência
const linha = (os, tss, comp, visto = AGORA) => { const ref = regua.get(norm(tss)), total = (ref.prazo + 1) * 1440;
  return { "Número OS": os, TSS: tss, "Família": "F", "Data de Competência": comp, __regua: "IDG",
    "Tempo Residual": textoResidual(total - Math.floor((visto - dataBR(comp)) / 60000)) }; };
const carteira = visto => [
  linha("1", "VAZAMENTO DE ÁGUA", "27/12/2026 15:00"),   // vence hoje 15:00, SEM equipe
  linha("2", "VAZAMENTO DE ÁGUA", "27/12/2026 20:00"),   // vence hoje 20:00, COM equipe (par)
  linha("3", "VAZAMENTO DE ÁGUA", "27/12/2026 23:00"),   // vence hoje 23:00, equipe saiu com a OS mas o resumo veio SEM o serviço
  linha("4", "VAZAMENTO DE ÁGUA", "28/12/2026 08:00"),   // vence AMANHÃ 08:00 — fora
  linha("5", "VAZAMENTO DE ÁGUA", "27/12/2026 09:00"),   // JÁ venceu às 09:00 — fora (não dá mais para salvar)
  linha("6", "REPOR ASFALTO", "22/12/2026 18:00"),       // vence hoje 18:00, a equipe saiu com OUTRO serviço da mesma OS
  linha("7", "VAZAMENTO DE ÁGUA", "27/12/2026 16:00"),   // vence hoje, sem equipe, com CONVIAS
].map(r => linha(r["Número OS"], r.TSS, r["Data de Competência"], visto));
const rows = carteira(AGORA);
const emRua = [
  { numero_os: "2", tss: "VAZAMENTO DE AGUA", equipe: "EQ A" },
  { numero_os: "3", tss: "", equipe: "EQ B" },
  { numero_os: "6", tss: "VAZAMENTO DE AGUA", equipe: "EQ C" },
  { numero_os: "99", tss: "VAZAMENTO DE AGUA", equipe: "EQ D" },
];
const tagsDe = r => (r["Número OS"] === "7" ? ["CONVIAS", "OUVIDORIA"] : []);

console.log("\n1. com o resumo do dia");
{ const a = alertaDeHoje({ rows, emRua, agoraMs: AGORA, ctx, tagsDe });
  ok(a.estado === "ok", "estado ok");
  ok(a.vencem.map(x => x.r["Número OS"]).join() === "1,7,6,2,3", "vencem hoje, do que vira primeiro: 1,7,6,2,3 (4 é amanhã, 5 já venceu)", a.vencem.map(x => x.r["Número OS"]));
  ok(a.semEquipe.map(x => x.r["Número OS"]).join() === "1,7,6", "sem equipe: 1, 7 e 6 (a equipe saiu com OUTRO serviço da OS 6)", a.semEquipe.map(x => x.r["Número OS"]));
  ok(a.comEquipe.map(x => x.r["Número OS"] + ":" + x.equipe).join() === "2:EQ A,3:EQ B", "com equipe: 2 pelo par e 3 pela OS (o resumo veio sem o serviço)", a.comEquipe.map(x => x.r["Número OS"] + ":" + x.equipe));
  ok(a.travados === 1 && a.semEquipe.find(x => x.r["Número OS"] === "7").travas.join() === "CONVIAS", "1 dos sem equipe tem impedimento (CONVIAS; OUVIDORIA não é impedimento)", a.travados); }

console.log("\n2. sem o resumo do dia: NÃO acusa todo mundo");
{ const cedo = alertaDeHoje({ rows: carteira(L(28, 8, 0)), emRua: [], agoraMs: L(28, 8, 0), ctx: { ...ctx, gravadaMs: L(28, 8, 0) }, tagsDe });
  ok(cedo.estado === "cedo" && cedo.semEquipe === null, "antes das 9h: 'cedo', e sem equipe é null (não sei)", cedo.estado);
  ok(cedo.vencem.length === 6, "mas o número dos que vencem hoje continua (6: às 8h a OS 5 ainda não venceu)", cedo.vencem.length);
  const tarde = alertaDeHoje({ rows, emRua: [], agoraMs: AGORA, ctx, tagsDe });
  ok(tarde.estado === "semResumo" && tarde.semEquipe === null && tarde.comEquipe === null, "depois das 9h sem resumo: 'semResumo', sem acusar ninguém", tarde.estado);
  const nulo = alertaDeHoje({ rows, emRua: null, agoraMs: AGORA, ctx, tagsDe });
  ok(nulo.estado === "lendo" && nulo.semEquipe === null, "resumo ainda não lido (null): 'lendo'", nulo.estado); }

console.log("\n3. bordas");
{ ok(new Date(fimDoDia(AGORA)).getHours() === 23 && new Date(fimDoDia(AGORA)).getMinutes() === 59 && new Date(fimDoDia(AGORA)).getDate() === 28, "fim do dia é 23:59 de hoje");
  const vazio = alertaDeHoje({ rows: [], emRua, agoraMs: AGORA, ctx, tagsDe });
  ok(vazio.vencem.length === 0 && vazio.semEquipe.length === 0, "carteira vazia: zero, sem quebrar");
  const geo = [{ "Número OS": "50", TSS: "FRESAR", "Família": "F", __regua: "GEOCALL", "Tempo Residual": "3h,0m" }];
  const g = alertaDeHoje({ rows: geo, emRua, agoraMs: AGORA, ctx, tagsDe });
  ok(g.semEquipe.length === 1 && g.aproximados === 1, "serviço fora da régua entra, contado como aproximado", [g.semEquipe.length, g.aproximados]);
  const semTags = alertaDeHoje({ rows, emRua, agoraMs: AGORA, ctx });
  ok(semTags.travados === 0, "sem leitor de etiquetas não inventa impedimento"); }

console.log("\n4. o que a própria carteira diz (28/12: OS 26119862301, acusada como sem equipe)");
{ // De manhã a OS saiu como VAZAMENTO com a EQ E. Às 10:55 a equipe viu que era outro serviço, abriu
  // a etapa CAVALETE VAZANDO na mesma OS, admitiu e executou. O plano das 08:30 não tem esse serviço.
  const reg2 = new Map([...regua, ["CAVALETE VAZANDO", { prazo: 0, tipo_prazo: "DC" }]]);
  const c2 = { ...ctx, regua: reg2 };
  const l2 = (os, tss, comp, extra) => { const total = (reg2.get(norm(tss)).prazo + 1) * 1440;
    return { "Número OS": os, TSS: tss, "Família": "F", "Data de Competência": comp, __regua: "IDG",
      "Tempo Residual": textoResidual(total - Math.floor((AGORA - dataBR(comp)) / 60000)), ...extra }; };
  const rows2 = [
    l2("8", "CAVALETE VAZANDO", "27/12/2026 16:03", { "Status da OS": "OS Admitida", "Causa Resultado": "REPARO DE CAVALETE", "Data Fim Execução": "28/12/2026 11:01" }),
    l2("9", "VAZAMENTO DE ÁGUA", "27/12/2026 17:00", { "Status da OS": "OS Admitida" }),                 // admitida, e a OS nem está no plano
    l2("10", "VAZAMENTO DE ÁGUA", "27/12/2026 18:00", { "Status da OS": "Despachada" }),                 // só despachada, fora do plano
    l2("11", "REPOR ASFALTO", "22/12/2026 19:00", { "Status da OS": "Planejável" }),                     // a OS saiu com OUTRO serviço e este está parado
    l2("12", "VAZAMENTO DE ÁGUA", "27/12/2026 20:00", { "Status da OS": "Reprogramável", "Causa Resultado": "FIM DO DIA", "Data Fim Execução": "28/12/2026 09:40" }),
  ];
  const er2 = [ { numero_os: "8", tss: "VAZAMENTO DE AGUA NO PASSEIO", equipe: "EQ E" },
                { numero_os: "11", tss: "VAZAMENTO DE AGUA", equipe: "EQ F" } ];
  const a = alertaDeHoje({ rows: rows2, emRua: er2, agoraMs: AGORA, ctx: c2 });
  const de = os => a.vencem.find(x => x.r["Número OS"] === os);
  ok(a.comEquipe.map(x => x.r["Número OS"]).join() === "8,9", "admitida por uma equipe conta como COM equipe: 8 e 9", a.comEquipe?.map(x => x.r["Número OS"]));
  ok(a.semEquipe.map(x => x.r["Número OS"]).join() === "10,11,12", "sem equipe: 10 (só despachada), 11 e 12", a.semEquipe?.map(x => x.r["Número OS"]));
  ok(de("8").admitida === true && de("8").quem === "EQ E", "a 8 mostra a equipe que saiu com a OS de manhã (EQ E)", [de("8").admitida, de("8").quem]);
  ok(de("8").baixa && de("8").baixa.resultado === "REPARO DE CAVALETE" && de("8").baixa.quando === "28/12 11:01", "e a baixa que já tem: REPARO DE CAVALETE, 28/12 11:01", de("8").baixa);
  ok(de("9").admitida === true && de("9").quem === null, "a 9 está admitida e eu não sei por qual equipe (não invento nome)", de("9").quem);
  ok(de("10").situacao === "Despachada" && de("10").com === false, "a 10 leva a situação do GEOCALL (Despachada) e continua sem equipe", [de("10").situacao, de("10").com]);
  ok(de("11").com === false && de("11").daOS && de("11").daOS.equipe === "EQ F" && de("11").daOS.tss === "VAZAMENTO DE AGUA", "a 11 continua sem equipe, mas diz com quem a OS saiu e por qual serviço", de("11").daOS);
  ok(de("12").com === false && de("12").baixa.resultado === "FIM DO DIA", "a 12 voltou hoje (FIM DO DIA): sem equipe, com a baixa à vista", de("12").baixa);
  ok(de("9").baixa === null && de("9").daOS === null, "sem resultado não há baixa; fora do plano não há 'saiu com'");
  const semDataFim = alertaDeHoje({ rows: [l2("13", "VAZAMENTO DE ÁGUA", "27/12/2026 20:00", { "Status da OS": "Despachada", "Data Fim Execução": "28/12/2026 23:59" })], emRua: er2, agoraMs: AGORA, ctx: c2 });
  ok(semDataFim.vencem[0].baixa === null, "Data Fim sem resultado não é baixa (no relatório ela vem cheia de 23:59 de planejamento)", semDataFim.vencem[0].baixa);
  const s = alertaDeHoje({ rows: rows2, emRua: [], agoraMs: AGORA, ctx: c2 });
  ok(s.estado === "semResumo" && s.semEquipe === null && s.vencem.find(x => x.r["Número OS"] === "8").admitida === true, "sem o resumo continua sem acusar ninguém, e a admitida continua marcada"); }

console.log("\n5. com quem está cada serviço FORA do prazo (o cartão da capa, 29/12)");
{ // a lista é qualquer: aqui não há régua nem prazo, só "com quem está"
  const f = (os, tss, extra) => ({ "Número OS": os, TSS: tss, "Família": "F", "Tempo Residual": "-2d,3h,0m", ...extra });
  const fora = [
    f("20", "VAZAMENTO DE ÁGUA"),                                                  // saiu hoje com a EQ A (par)
    f("21", "REPOR ASFALTO"),                                                      // a OS saiu com OUTRO serviço
    f("22", "REPOR ASFALTO", { "Status da OS": "OS Admitida" }),                   // admitida, fora do plano
    f("23", "VAZAMENTO DE ÁGUA", { "Status da OS": "Despachada" }),                // ninguém
    f("24", "VAZAMENTO DE ÁGUA", { "Status da OS": "Reprogramável", "Causa Resultado": "FIM DO DIA", "Data Fim Execução": "27/12/2026 16:40" }),
    f("25", "VAZAMENTO DE ÁGUA"),                                                  // o resumo veio sem o serviço: casa pela OS
  ];
  const er = [ { numero_os: "20", tss: "VAZAMENTO DE AGUA", equipe: "EQ A" }, { numero_os: "21", tss: "VAZAMENTO DE AGUA", equipe: "EQ B" },
               { numero_os: "25", tss: "", equipe: "EQ C" } ];
  const e = equipesDosServicos({ rows: fora, emRua: er, agoraMs: AGORA, norm });
  const q = os => e.info.get(fora.find(r => r["Número OS"] === os));
  ok(e.estado === "ok" && e.sabe === true, "com o resumo: sabe", e.estado);
  ok(e.info.size === 6, "uma resposta por linha, guardada pela própria linha", e.info.size);
  ok(e.com === 3, "3 com equipe: a 20 (par), a 22 (admitida) e a 25 (pela OS)", e.com);
  ok(textoDaEquipe(q("20"), e.sabe) === "EQ A" && textoDaEquipe(q("25"), e.sabe) === "EQ C", "o nome da equipe que saiu com o serviço", [textoDaEquipe(q("20"), e.sabe), textoDaEquipe(q("25"), e.sabe)]);
  ok(textoDaEquipe(q("22"), e.sabe) === "equipe não identificada" && /admitida/.test(notaDaEquipe(q("22"))), "admitida sem nome conhecido: não invento nome, e a nota diz que foi admitida", [textoDaEquipe(q("22"), e.sabe), notaDaEquipe(q("22"))]);
  ok(textoDaEquipe(q("23"), e.sabe) === "sem equipe" && notaDaEquipe(q("23")) === "", "ninguém: 'sem equipe', sem nota", [textoDaEquipe(q("23"), e.sabe), notaDaEquipe(q("23"))]);
  ok(q("21").com === false && /EQ B/.test(notaDaEquipe(q("21"))) && /outro serviço/.test(notaDaEquipe(q("21"))), "a OS saiu com outro serviço: continua sem equipe, e a nota diz com quem", notaDaEquipe(q("21")));
  ok(/FIM DO DIA/.test(notaDaEquipe(q("24"))) && /27\/12 16:40/.test(notaDaEquipe(q("24"))), "a última baixa aparece na nota, com a data", notaDaEquipe(q("24")));
  const s = equipesDosServicos({ rows: fora, emRua: [], agoraMs: AGORA, norm });
  const qs = os => s.info.get(fora.find(r => r["Número OS"] === os));
  ok(s.estado === "semResumo" && s.sabe === false, "sem o resumo depois das 9h: não sabe", s.estado);
  ok(textoDaEquipe(qs("23"), s.sabe) === "não sei" && textoDaEquipe(qs("20"), s.sabe) === "não sei", "sem o resumo NÃO diz 'sem equipe' de ninguém: 'não sei'", [textoDaEquipe(qs("23"), s.sabe), textoDaEquipe(qs("20"), s.sabe)]);
  ok(textoDaEquipe(qs("22"), s.sabe) === "equipe não identificada" && s.com === 1, "mas a admitida continua aparecendo (vem da carteira, não do resumo)", [textoDaEquipe(qs("22"), s.sabe), s.com]);
  const c = equipesDosServicos({ rows: fora, emRua: [], agoraMs: L(28, 8, 0), norm });
  ok(c.estado === "cedo" && c.sabe === false, "antes das 9h é 'cedo', não defeito", c.estado);
  const n = equipesDosServicos({ rows: fora, emRua: null, agoraMs: AGORA, norm });
  ok(n.estado === "lendo" && n.sabe === false && n.info.size === 6, "resumo ainda não lido: 'lendo', e já devolve as linhas", n.estado);
  const v = equipesDosServicos({ rows: [], emRua: er, agoraMs: AGORA, norm });
  ok(v.info.size === 0 && v.com === 0, "lista vazia não quebra"); }

console.log(falhas ? `\n❌ ${falhas} FALHA(S)` : "\n✅ PASSOU");
process.exit(falhas ? 1 : 0);
