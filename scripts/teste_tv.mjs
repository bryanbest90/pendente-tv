/* O painel do Modo TV (src/tvPainel.js), sem navegador.   node scripts/teste_tv.mjs */
import { resumoDaCarteira, equipesDeHoje, pontosDaCarteira, cenaDaTv, idadeDaCarga, diasParaTentar, chaveDoPonto } from "../src/tvPainel.js";

let falhas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { falhas++; console.log("  ✗ " + m); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} — veio ${JSON.stringify(a)}, esperava ${JSON.stringify(b)}`);
const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const C = (os, tss, resid, fam = "VAZAMENTO DE ÁGUA") => ({ "Número OS": os, "TSS": tss, "Tempo Residual": resid, "Família": fam });

console.log("1. os números de capa");
{ const r = resumoDaCarteira([C("1", "A", "2d,1h"), C("2", "A", "-3h,10m"), C("3", "B", "-1d", "REPOSIÇÃO"), C("4", "B", "-2d", "REPOSIÇÃO"), C("5", "B", "5h", "REPOSIÇÃO"), C("6", "C", ""), C("7", "C", undefined)]);
  igual([r.total, r.noPrazo, r.fora, r.semPrazo], [5, 2, 3, 2], "total = no prazo + fora; sem prazo nenhum não entra em nenhum dos dois");
  igual(r.familiasFora, [{ nome: "REPOSIÇÃO", fora: 2, total: 3 }, { nome: "VAZAMENTO DE ÁGUA", fora: 1, total: 2 }], "as famílias com mais fora do prazo, da maior para a menor");
  igual(resumoDaCarteira([]).total, 0, "carteira vazia não quebra");
  igual(resumoDaCarteira(null).familiasFora, [], "nem carteira que não chegou"); }

console.log("2. hoje na rua");
const manha = h => new Date(2026, 11, 29, h, 0).getTime();
{ igual(equipesDeHoje({ emRua: null, carteira: [], fotoOntem: [], norm }).estado, "lendo", "o resumo ainda não foi lido");
  igual(equipesDeHoje({ emRua: [], carteira: [], fotoOntem: [], norm, agoraMs: manha(8) }).estado, "cedo", "antes das 9h e sem resumo: é horário");
  igual(equipesDeHoje({ emRua: [], carteira: [], fotoOntem: [], norm, agoraMs: manha(10) }).estado, "semResumo", "depois das 9h e sem resumo: não chegou");
  const emRua = [
    { equipe: "EQ A", numero_os: "1", tss: "Vazamento" },     // está na carteira (grafia diferente)
    { equipe: "EQ A", numero_os: "2", tss: "VAZAMENTO" },     // estava ontem, já saiu
    { equipe: "EQ A", numero_os: "2", tss: "VAZAMENTO" },     // repetida no resumo: conta uma vez
    { equipe: "EQ A", numero_os: "9", tss: "VAZAMENTO" },     // nunca esteve na carteira conhecida: fora
    { equipe: "EQ B", numero_os: "3", tss: "" },              // resumo sem o serviço: vale a OS (na carteira)
    { equipe: "EQ B", numero_os: "4", tss: "REPOSIÇÃO" },     // saiu
    { equipe: "EQ B", numero_os: "5", tss: "REPOSIÇÃO" },     // saiu
    { equipe: "", numero_os: "6", tss: "ESGOTO" },            // sem equipe, na carteira
    { equipe: "EQ C", numero_os: "", tss: "X" },              // sem OS: ignora
  ];
  const carteira = [C("1", "VAZAMENTO", "1d"), C("3", "CAVALETE", "1d"), C("6", "ESGOTO", "1d"), C("2", "REPOSIÇÃO", "1d")];   // a OS 2 está, mas com OUTRO serviço
  const fotoOntem = [{ numero_os: "1", tss: "VAZAMENTO" }, { numero_os: "2", tss: "VAZAMENTO" }, { numero_os: "4", tss: "REPOSICAO" }, { numero_os: "5", tss: "REPOSIÇÃO" }];
  const r = equipesDeHoje({ emRua, carteira, fotoOntem, norm, agoraMs: manha(14) });
  igual(r.estado, "ok", "com resumo");
  igual(r.equipes, [{ nome: "EQ B", plano: 3, sairam: 2 }, { nome: "EQ A", plano: 2, sairam: 1 }, { nome: "(sem equipe)", plano: 1, sairam: 0 }], "por equipe: o plano da manhã e quantos já saíram da carteira");
  igual([r.nEquipes, r.plano, r.sairam, r.sabeSaidas], [3, 6, 3, true], "os totais");
  const s = equipesDeHoje({ emRua, carteira, fotoOntem: [], norm, agoraMs: manha(14) });
  igual([s.sabeSaidas, s.sairam, s.plano], [false, null, 3], "SEM a foto de ontem: não sabe quem saiu (null, não zero), e o plano é só o que ainda está na carteira");
  igual(equipesDeHoje({ emRua, carteira, fotoOntem: null, norm }).sairam, null, "foto que não chegou: a mesma coisa"); }

console.log("3. os pontos da carteira");
{ const rows = [C("1", "A", "1d"), C("2", "A", "-1d"), C("3", "A", "3h"), C("4", "A", "1d"), C("5", "A", "")];
  const coords = new Map([["1\u0000A", [-23.7, -46.7]], ["2\u0000A", [-23.71, -46.71]], ["3\u0000A", [-23.72, -46.72]], ["5\u0000A", [-23.73, -46.73]]]);
  const p = pontosDaCarteira({ rows, coords, projetar: (la, lo) => [lo, la], vencemHoje: new Set([chaveDoPonto(rows[2])]), cores: { prazo: "V", hoje: "A", fora: "R" } });
  igual(p.map(x => x.cor), ["V", "A", "R"], "verde, depois o que vence hoje, o vermelho por último (fica por cima); sem ponto e sem prazo ficam de fora");
  ok(p.every(x => x.r === p[0].r), "todos do mesmo tamanho");
  igual(p.map(x => !!x.pulsa), [false, true, false], "só o que vence hoje pulsa");
  igual(pontosDaCarteira({ rows, coords: null, projetar: () => [0, 0], cores: {} }), [], "sem coordenadas: nenhum ponto, sem erro"); }

console.log("4. a cena do mapa");
{ igual(cenaDaTv(5000, { temReplay: false }).cena, "carteira", "sem replay: sempre a carteira");
  igual(cenaDaTv(10_000, { temReplay: true }).cena, "carteira", "10 s do ciclo: carteira");
  const r = cenaDaTv(75_000, { temReplay: true });
  igual([r.cena, r.frac], ["replay", 0.5], "75 s do ciclo: metade do replay");
  igual(cenaDaTv(110_000 + 39_000, { temReplay: true }).cena, "carteira", "o ciclo recomeça");
  igual(cenaDaTv(1_000_000_000_000, { temReplay: true }).cena, cenaDaTv(1_000_000_000_000 + 110_000 * 7, { temReplay: true }).cena, "sai do relógio: sete ciclos depois, a mesma cena"); }

console.log("5. a idade da carga e o dia do replay");
{ const agora = Date.parse("2026-12-29T15:00:00Z");
  igual(idadeDaCarga("2026-12-29T14:48:00Z", agora), { min: 12, txt: "há 12 min", velha: false }, "12 minutos");
  igual(idadeDaCarga("2026-12-29T11:30:00Z", agora), { min: 210, txt: "há 3h30", velha: true }, "três horas e meia: velha");
  igual(idadeDaCarga(null, agora), null, "sem hora: null");
  igual(diasParaTentar("2027-01-02", 3), ["2027-01-01", "2026-12-31", "2026-12-30"], "os dias antes de hoje, atravessando o ano"); }

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
