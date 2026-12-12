// A conta da projeção, sozinha.   node scripts/teste_projecao.mjs
import { prazoEm, projetar, minutosDoResidual, dataHoraBR, paraCampo } from "../src/projecao.js";
import { tempo } from "../src/prazo.js";

let falhas = 0;
const ok = (c, m) => { console.log((c ? "  ok  " : "  FALHOU  ") + m); if (!c) falhas++; };
const norm = s => String(s).trim().toUpperCase();
const dataBR = v => { const m = String(v || "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : null; };
// o mesmo textoResidual do site
const textoResidual = min => { const neg = min < 0, a = Math.abs(min); const d = Math.floor(a / 1440), h = Math.floor((a % 1440) / 60), m = a % 60;
  const p = []; if (d) p.push(d + "d"); if (d || h) p.push(h + "h"); p.push(m + "m"); return (neg ? "-" : "") + p.join(","); };
const regua = new Map([["VAZAMENTO", { prazo: 7, tipo_prazo: "DC" }], ["RELIGAR", { prazo: 24, tipo_prazo: "H" }]]);
const L = (a, m, d, h = 0, mi = 0) => new Date(a, m - 1, d, h, mi).getTime();
const gravada = L(2026, 12, 12, 10, 0);
const ctx = { regua, norm, dataBR, gravadaMs: gravada };
// a linha como o aplicarPrazoIsap a deixa, vista em `agora`
const idg = (tss, comp, agora) => { const ref = regua.get(tss), un = ref.tipo_prazo === "DC" ? 1440 : 60;
  return { TSS: tss, "Data de Competência": comp, __regua: "IDG", "Tempo Residual GEOCALL": "1d,0h,0m",
    "Tempo Residual": textoResidual((ref.prazo + 1) * un - Math.floor((agora - dataBR(comp)) / 60000)) }; };
const geo = txt => ({ TSS: "FRESAR", __regua: "GEOCALL", "Tempo Residual": txt });

console.log("\n1. prazo de 7 dias vira no FIM do 8º dia de relógio (o +1 da Sabesp)");
{ const r = idg("VAZAMENTO", "05/12/2026 10:00", gravada);
  const v = prazoEm(r, gravada, ctx);
  ok(dataHoraBR(v.viraMs) === "13/12/2026 10:00", "vira em " + dataHoraBR(v.viraMs));
  ok(prazoEm(r, L(2026, 12, 13, 10, 0), ctx).restam === 0, "no minuto exato: restam 0, ainda DENTRO (como a tela)");
  ok(prazoEm(r, L(2026, 12, 13, 10, 1), ctx).restam === -1, "um minuto depois: -1, FORA"); }

console.log("\n2. prazo em horas");
{ const r = idg("RELIGAR", "12/12/2026 08:00", gravada);
  ok(dataHoraBR(prazoEm(r, gravada, ctx).viraMs) === "13/12/2026 09:00", "24h → vira 13/12 09:00 (25 horas)"); }

console.log("\n3. fora da régua: residual do GEOCALL, contado da hora da gravação");
{ const r = geo("5h,30m"); const v = prazoEm(r, gravada, ctx);
  ok(v.regua === "GEOCALL" && dataHoraBR(v.viraMs) === "12/12/2026 15:30", "vira 15:30, marcado GEOCALL");
  ok(prazoEm(r, L(2026, 12, 12, 15, 30), ctx).restam === 0 && prazoEm(r, L(2026, 12, 12, 15, 31), ctx).restam === -1, "mesma fronteira: 0 dentro, -1 fora");
  ok(prazoEm(geo(""), gravada, ctx) === null && prazoEm(geo(undefined), gravada, ctx) === null, "sem residual = sem prazo (null)"); }

console.log("\n4. a carteira inteira");
{ const agora = L(2026, 12, 12, 14, 0);
  const rows = [
    idg("VAZAMENTO", "01/12/2026 09:00", agora),   // já fora
    idg("VAZAMENTO", "05/12/2026 10:00", agora),   // vira 13/12 10:00
    idg("VAZAMENTO", "10/12/2026 10:00", agora),   // vira 18/12 10:00
    idg("RELIGAR",   "12/12/2026 08:00", agora),   // vira 13/12 09:00
    geo("5h,30m"),                                 // vira 12/12 15:30 (aprox.)
    geo("-2h,0m"),                                 // já fora
    geo(""),                                       // sem prazo
  ];
  const p = projetar(rows, L(2026, 12, 13, 12, 0), ctx);
  ok(p.jaFora.length === 2, "já fora na tela: 2");
  ok(p.vencem.length === 3, "vencem até 13/12 12:00: 3 (" + p.vencem.map(x => dataHoraBR(x.viraMs).slice(0, 16)).join(" · ") + ")");
  ok(p.vencem[0].regua === "GEOCALL" && p.vencem[1].r.TSS === "RELIGAR" && p.vencem[2].r.TSS === "VAZAMENTO", "na ordem em que viram");
  ok(p.seguem === 1 && p.semPrazo === 1 && p.aproximados === 1, "segue 1, sem prazo 1, aproximado 1");
  ok(p.jaFora.length + p.vencem.length + p.seguem + p.semPrazo === rows.length, "a conta fecha com o total");
  const p2 = projetar(rows, L(2026, 12, 13, 9, 0), ctx);
  ok(p2.vencem.length === 1, "às 09:00 em ponto o RELIGAR ainda não entrou (restam 0)");
  ok(projetar(rows, L(2026, 12, 13, 9, 1), ctx).vencem.length === 2, "às 09:01 entrou"); }

console.log("\n5. projetar para AGORA dá o número da capa: nada 'vence' na régua do contrato");
{ const agora = L(2026, 12, 12, 14, 7); let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const rows = [];
  for (let i = 0; i < 4000; i++) { const d = new Date(agora - Math.floor(rnd() * 12 * 1440) * 60000);
    const comp = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    rows.push(idg(rnd() < 0.5 ? "VAZAMENTO" : "RELIGAR", comp, agora)); }
  const p = projetar(rows, agora, ctx);
  const capaFora = rows.filter(r => tempo(r["Tempo Residual"]) === "fora").length;
  ok(p.vencem.length === 0, "nenhum serviço muda de lado (" + p.vencem.length + ")");
  ok(p.jaFora.length === capaFora && p.seguem === rows.length - capaFora, `fora ${p.jaFora.length} = capa ${capaFora}; seguem ${p.seguem}`);
  // e um minuto depois de cada virada, ele aparece
  const amostra = rows.find(r => tempo(r["Tempo Residual"]) === "prazo");
  const vira = prazoEm(amostra, agora, ctx).viraMs;
  ok(!projetar([amostra], vira, ctx).vencem.length && projetar([amostra], vira + 60000, ctx).vencem.length === 1, "a fronteira de um serviço sorteado: dentro no minuto, fora no seguinte"); }

console.log("\n6. miudezas");
ok(minutosDoResidual("-392d,21h,9m") === -(392 * 1440 + 21 * 60 + 9) && minutosDoResidual("0m") === 0, "leitura do residual");
ok(paraCampo(L(2026, 12, 13, 7, 0)) === "2026-12-13T07:00", "valor do campo de data e hora");

console.log(falhas ? "\nFALHOU: " + falhas : "\nPASSOU"); process.exit(falhas ? 1 : 0);
