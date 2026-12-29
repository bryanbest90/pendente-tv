/* O painel do Modo TV (src/tvPainel.js), sem navegador.   node scripts/teste_tv.mjs */
import { resumoDaCarteira, servicosFora, equipesDeHoje, pontosDaCarteira, frentesDaCarteira, frenteDaVez, frenteNoMapa, idadeDaCarga, diasParaTentar, chaveDoPonto } from "../src/tvPainel.js";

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
  igual(resumoDaCarteira(null).familiasFora, [], "nem carteira que não chegou");
  // a lista do quadro quando o mapa está numa frente: por SERVIÇO, só das linhas daquela frente
  const fr = [C("1", "VAZ PASSEIO", "-1h"), C("2", "VAZ PASSEIO", "3h"), C("3", "VAZ LEITO", "-2d"), C("4", "VAZ LEITO", "-1d"), C("5", "VAZ INFILTRAÇÃO", "9h"), C("6", "VAZ LEITO", "")];
  igual(servicosFora(fr), [{ nome: "VAZ LEITO", fora: 2, total: 2 }, { nome: "VAZ PASSEIO", fora: 1, total: 2 }], "por serviço: o de mais fora primeiro; serviço sem nenhum fora não aparece, e sem prazo não conta");
  igual(servicosFora(fr, 1).length, 1, "respeita o teto de linhas");
  igual(servicosFora(null), [], "sem linha nenhuma não quebra"); }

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
  igual(p.map(x => [x.lin["Número OS"], x.sit]), [["1", "prazo"], ["3", "hoje"], ["2", "fora"]], "cada ponto leva a linha da carteira e a situação dele: é o que a dica do mouse mostra");
  igual(pontosDaCarteira({ rows, coords: null, projetar: () => [0, 0], cores: {} }), [], "sem coordenadas: nenhum ponto, sem erro"); }

console.log("4. as frentes, e a frente da vez");
{ // regras de mentira com o MESMO formato do FRENTE_REGRA do núcleo: (família, serviço) → está na frente?
  const regras = { "VAZAMENTO": f => /VAZAMENTO/.test(f || ""), "CAVALETE": (f, t) => /CAVALETE/.test(f || "") && !/LIGA/.test(t || ""),
    "LIGAÇÃO ÁGUA": (f, t) => /LIGA/.test(t || ""), "REPOSIÇÃO": f => /REPOSI/.test(f || "") };
  const ordem = ["VAZAMENTO", "CAVALETE", "LIGAÇÃO ÁGUA", "REPOSIÇÃO"];
  const rows = [C("1", "VAZ", "1d"), C("2", "VAZ", "-1d"), C("3", "REPOR", "-2h", "REPOSIÇÃO"), C("4", "DESOBSTRUIR REDE", "3h", "DESOBSTRUÇÃO"),
    C("5", "DESOBSTRUIR RAMAL", "-5h", "DESOBSTRUÇÃO"), C("6", "LIGAÇÃO DE ÁGUA", "2d", "VAZAMENTO DE ÁGUA"), C("7", "VAZ", "")];
  const fr = frentesDaCarteira(rows, regras, ordem);
  igual(fr.map(f => f.id), ["TODAS", "VAZAMENTO", "CAVALETE", "LIGAÇÃO ÁGUA", "REPOSIÇÃO", "OUTROS"], "começa em TODAS, as frentes na ordem, e OUTROS no fim");
  igual(fr.map(f => [f.total, f.fora]), [[6, 3], [3, 1], [0, 0], [1, 0], [1, 1], [2, 1]], "total e fora de cada uma; serviço sem prazo não entra na contagem");
  igual(fr[5].rows.map(r => r["Número OS"]), ["4", "5"], "OUTROS é o que nenhuma frente pegou: a desobstrução não some do mapa");
  ok(fr[1].rows.some(r => r["Número OS"] === "6") && fr[3].rows.some(r => r["Número OS"] === "6"), "um serviço pode estar em duas frentes, como na aba Carteira (ligação é pelo serviço)");
  igual(frentesDaCarteira(rows.slice(0, 3), regras, ordem).map(f => f.id), ["TODAS", "VAZAMENTO", "CAVALETE", "LIGAÇÃO ÁGUA", "REPOSIÇÃO"], "sem sobra não existe OUTROS");
  igual(frentesDaCarteira(null, regras, ordem).map(f => f.total), [0, 0, 0, 0, 0], "carteira que não chegou não quebra");
  // o giro: de minuto em minuto, pulando a frente vazia (CAVALETE)
  const giro = [0, 1, 2, 3, 4, 5].map(m => frenteDaVez(m * 60_000 + 1000, fr).id);
  igual(giro, ["TODAS", "VAZAMENTO", "LIGAÇÃO ÁGUA", "REPOSIÇÃO", "OUTROS", "TODAS"], "troca a cada minuto, pula a frente sem serviço e recomeça");
  igual(frenteDaVez(90_000, fr).frac, 0.5, "90 s: metade do minuto da segunda frente");
  igual(frenteDaVez(1_000_000_000_000, fr).id, frenteDaVez(1_000_000_000_000 + 5 * 60_000 * 7, fr).id, "sai do relógio: sete voltas depois, a mesma frente");
  igual(frenteDaVez(20_000, fr, 10).id, "LIGAÇÃO ÁGUA", "o tempo de cada frente é ajustável (10 s: aos 20 s está na terceira)");
  igual(frenteDaVez(5000, frentesDaCarteira([], regras, ordem)).id, "TODAS", "carteira vazia: fica em TODAS, sem erro");
  // quem mexe: clicou numa frente, o mapa para nela; mouse em cima do mapa segura a frente por um tempo
  const T = 65_000;   // pelo relógio: VAZAMENTO
  igual(frenteNoMapa({ agoraMs: T, frentes: fr }), { id: "VAZAMENTO", frac: frenteDaVez(T, fr).frac, parado: null }, "ninguém mexendo: é a frente do relógio");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, modo: "REPOSIÇÃO" }), { id: "REPOSIÇÃO", frac: 0, parado: "fixa" }, "clicou numa frente: o mapa para nela");
  igual(frenteNoMapa({ agoraMs: T + 30 * 60_000, frentes: fr, modo: "REPOSIÇÃO" }).id, "REPOSIÇÃO", "e continua nela meia hora depois, até clicarem de novo");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, modo: "CAVALETE" }).parado, null, "frente parada que ficou SEM serviço não prende o mapa num quadro vazio: volta a girar");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, modo: "NAO EXISTE" }).id, "VAZAMENTO", "nem frente que não existe mais");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, atual: "TODAS", mouseMs: T - 5000 }), { id: "TODAS", frac: null, parado: "mouse" }, "mouse mexendo em cima do mapa há 5 s: a frente que está na tela fica");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, atual: "TODAS", mouseMs: T - 20_000 }).id, "VAZAMENTO", "20 s sem mexer: solta, e vale o relógio de novo (mouse esquecido em cima do mapa não segura)");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, atual: "CAVALETE", mouseMs: T - 1000 }).id, "VAZAMENTO", "o mouse não segura frente que ficou vazia");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, atual: null, mouseMs: T - 1000 }).id, "VAZAMENTO", "nem segura antes de haver frente na tela");
  igual(frenteNoMapa({ agoraMs: T, frentes: fr, modo: "REPOSIÇÃO", atual: "TODAS", mouseMs: T - 1000 }).id, "REPOSIÇÃO", "o clique vence o mouse"); }

console.log("5. a idade da carga e o dia de ontem");
{ const agora = Date.parse("2026-12-29T15:00:00Z");
  igual(idadeDaCarga("2026-12-29T14:48:00Z", agora), { min: 12, txt: "há 12 min", velha: false }, "12 minutos");
  igual(idadeDaCarga("2026-12-29T11:30:00Z", agora), { min: 210, txt: "há 3h30", velha: true }, "três horas e meia: velha");
  igual(idadeDaCarga(null, agora), null, "sem hora: null");
  igual(diasParaTentar("2027-01-02", 3), ["2027-01-01", "2026-12-31", "2026-12-30"], "os dias antes de hoje, atravessando o ano"); }

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
