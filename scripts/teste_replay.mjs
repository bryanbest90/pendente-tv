/* O replay do dia (src/replayDia.js), sem navegador.   node scripts/teste_replay.mjs */
import { utm23sParaLatLon, naRegiao, projetarNoDesenho, minutoDe, partirEndereco, nomeCurto, fazerPontoDe,
  montarReplay, estadoEm, histograma, enquadrar, horaDoMinuto, TIPO } from "../src/replayDia.js";
import { PROJ, MAPA_SETORES } from "../src/data/mapaSetores.js";

let falhas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { falhas++; console.log("  ✗ " + m); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} — veio ${JSON.stringify(a)}, esperava ${JSON.stringify(b)}`);
const perto = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} — veio ${a}, esperava ${b} (±${tol})`);

console.log("1. a hora, lida do texto");
igual(minutoDe("2026-11-19T09:41:00+00:00"), 9 * 60 + 41, "09:41 é 09:41 — não converte fuso");
igual(minutoDe("2026-11-19 23:58:00"), 1438, "com espaço no lugar do T");
igual(minutoDe("2026-11-19T23:59:00+00:00"), null, "23:59 é o sistema fechando o dia (FIM DO DIA), não hora de baixa");
igual(minutoDe("2026-11-19T00:00:00+00:00"), null, "meia-noite em ponto é data sem hora");
igual(minutoDe("2026-11-19"), null, "só o dia: sem hora");
igual(minutoDe(null), null, "vazio: sem hora");
igual(horaDoMinuto(581.7), "09:41", "minuto vira relógio");

console.log("2. o endereço e o nome");
igual(partirEndereco("AVENIDA PAULO GUILGUER REIMBERG, 3750 - A"), { rua: "AVENIDA PAULO GUILGUER REIMBERG", numero: "3750" }, "rua e número");
igual(partirEndereco("RUA SEM NUMERO"), { rua: "RUA SEM NUMERO", numero: "" }, "sem vírgula");
igual(partirEndereco("RUA X, S/N"), { rua: "RUA X", numero: "" }, "número que não é número");
igual(nomeCurto("JOSE CARLOS SOARES BARBOSA"), "JOSE BARBOSA", "nome de pessoa encurta");
igual(nomeCurto("SAN INT - VAZAMENTO - GUSTAVO"), "SAN INT - VAZAMENTO - GUSTAVO", "nome de login fica como está");

console.log("3. a conversão do cadastro (UTM) para o desenho");
// Os quatro pontos de referência do robô de vistoria (pyproj, EPSG:31983 → 4674, 24/12/2026).
for (const [x, y, lon, lat] of [[326500.0, 7371200.0, -46.70251154754288, -23.76095345679011], [318000.25, 7355000.5, -46.787890860286005, -23.906262159158924],
  [333287.0, 7394588.0, -46.63330899809518, -23.5505027828769], [500000.0, 7400000.0, -45.0, -23.51019471580234]]) {
  const p = utm23sParaLatLon(x, y); perto(p.lat, lat, 1e-7, `latitude de ${x}`); perto(p.lon, lon, 1e-7, `longitude de ${x}`); }
{ const ll = utm23sParaLatLon(327113.4, 7379012.9);
  ok(naRegiao(ll), "cai na região do polo");
  ok(!naRegiao(utm23sParaLatLon(7379012.9, 327113.4)), "x e y trocados: fora da região");
  igual(utm23sParaLatLon("lixo", 1), null, "lixo vira null");
  const [x, y] = projetarNoDesenho(ll.lat, ll.lon, PROJ);
  ok(x > 0 && x < MAPA_SETORES.viewBox_w && y > 0 && y < MAPA_SETORES.viewBox_h, `o ponto cai dentro do desenho (${x.toFixed(0)}, ${y.toFixed(0)})`); }

console.log("4. de onde sai o ponto");
const caixa = [MAPA_SETORES.viewBox_w, MAPA_SETORES.viewBox_h];
const porOS = new Map([["100", { x: 327113.4, y: 7379012.9, sf: 260 }], ["300", { sf: 176 }], ["600", { x: 7379012.9, y: 327113.4, sf: 1 }]]);
const pedidos = [];
const acharCoord = (rua, numero, sf) => { pedidos.push([rua, numero, sf]);
  if (rua === "RUA TRES") return sf === 176 ? { lat: -23.70, lon: -46.70, tipo: "vizinho" } : null;
  if (rua === "RUA SOLTA") return { lat: -23.72, lon: -46.71, tipo: "exato" };
  if (rua === "RUA DO MAPA") return { lat: -23.72, lon: -46.71, tipo: "osm", longa: false };
  if (rua === "AVENIDA LONGA") return { lat: -23.72, lon: -46.71, tipo: "osm", longa: true };
  if (rua === "RUA LONGE") return { lat: -22.0, lon: -46.71, tipo: "exato" };
  return null; };
const pontoDe = fazerPontoDe({ porOS, acharCoord, PROJ, caixa });
igual(pontoDe({ numero_os: "100", logradouro: "RUA UM, 10" }).fonte, "imovel", "com o imóvel no cadastro: é o ponto do imóvel");
igual(pedidos.length, 0, "…e nem pergunta pela rua");
igual(pontoDe({ numero_os: "300", logradouro: "RUA TRES, 7" }).fonte, "rua", "sem imóvel: sai da rua");
igual(pedidos.at(-1), ["RUA TRES", "7", 176], "…perguntando com o SETOR da OS");
igual(pontoDe({ numero_os: "999", logradouro: "RUA TRES, 7" }), null, "a mesma rua sem o setor: sem ponto (não adivinha qual das ruas)");
igual(pontoDe({ numero_os: "999", logradouro: "RUA SOLTA, 1" }).fonte, "rua", "rua de um lugar só: tem ponto mesmo sem setor");
igual(pontoDe({ numero_os: "999", logradouro: "RUA DO MAPA, 1" }), null, "meio da rua pelo mapa, sem setor: não vale");
ok(pontoDe({ numero_os: "300", logradouro: "RUA DO MAPA, 1" }) !== null, "…com o setor, vale");
igual(pontoDe({ numero_os: "300", logradouro: "AVENIDA LONGA, 1" }), null, "meio de avenida comprida: não vale nunca");
igual(pontoDe({ numero_os: "999", logradouro: "RUA LONGE, 1" }), null, "ponto fora da região: não vale");
igual(pontoDe({ numero_os: "600", logradouro: "RUA NENHUMA, 1" }), null, "x/y trocados no cadastro e rua desconhecida: sem ponto");
igual(fazerPontoDe({ porOS: null, acharCoord: null, PROJ, caixa })({ numero_os: "100", logradouro: "RUA UM, 10" }), null, "sem fonte nenhuma: sem ponto, sem erro");

console.log("5. o dia montado");
const L = (os, tss, hora, equipe, extra = {}) => ({ numero_os: os, tss, data_execucao: hora ? `2026-12-28T${hora}:00+00:00` : null, equipe, atc: 923,
  logradouro: "RUA SOLTA, 1", executado: true, tse: "REPARO " + tss, cod_resultado: "1", resultado: "EXECUTADO", ...extra });
const linhas = [
  L("3", "VAZ", "11:00", "BIA"),
  L("1", "VAZ", "07:40", "ANA"),
  L("2", "VAZ", "08:10", "ANA", { executado: false, cod_resultado: "902500", resultado: "TRATA-SE DE OUTRO SERVIÇO" }),
  L("2", "CAV", "08:20", "ANA"),
  L("4", "ESG", "09:00", "BIA", { executado: false, cod_resultado: "FJL", resultado: "FIM DO DIA" }),
  L("5", "ESG", null, "", { logradouro: "RUA QUE NAO EXISTE, 9" }),
  L("6", "ESG", "10:00", "CAIO", { atc: 929 }),
  L("7", "ESG", "10:30", "DUDA", { atc: 100 }),
];
const rep = montarReplay({ linhas, pontoDe, atcs: [923, 929, 299] });
igual(rep.total, 7, "o ATC de fora do polo não entra");
igual(rep.ev.map(e => e.os + e.tss), ["1VAZ", "2VAZ", "2CAV", "4ESG", "6ESG", "3VAZ", "5ESG"], "na ordem da hora; a sem hora vai para o fim");
igual(rep.ev.map(e => e.tipo), [0, 1, 0, 2, 0, 0, 0], "executado / não executado / passagem");
igual([rep.semHora, rep.semPonto, rep.comPonto, rep.pelaRua, rep.peloImovel], [1, 1, 6, 6, 0], "sem hora, sem ponto, com ponto");
igual([rep.t0, rep.t1], [420, 675], "o relógio começa meia hora antes da primeira e acaba 15 min depois da última");
ok(rep.ev.at(-1).semHora && rep.ev.at(-1).t === rep.t1, "a baixa sem hora é marcada e fica no fim do dia");
igual(rep.ev[1].texto, "TRATA-SE DE OUTRO SERVIÇO", "não executado mostra o motivo");
igual(rep.ev[2].texto, "REPARO CAV", "executado mostra o que foi feito");
igual(rep.equipes.includes("(sem equipe)"), true, "baixa sem equipe ganha um nome que diz isso");
igual(montarReplay({ linhas, pontoDe, atc: 929 }).total, 1, "uma unidade só");
igual(montarReplay({ linhas: [], pontoDe }).ev.length, 0, "dia sem baixa não quebra");
igual(montarReplay({ linhas, pontoDe: null, atcs: [923] }).comPonto, 0, "sem quem dê o ponto: tudo sem ponto, e a conta continua");

console.log("6. o que já tinha acontecido às tantas");
{ const a = estadoEm(rep, 8 * 60 + 15);
  igual([a.n, a.executados, a.naoExecutados, a.passagens, a.ativas], [2, 1, 1, 0, 1], "às 08:15");
  const b = estadoEm(rep, 11 * 60);
  igual([b.n, b.executados, b.naoExecutados, b.passagens], [6, 4, 1, 1], "às 11:00");
  igual(b.ranking.map(r => [r.nome, r.n]), [["ANA", 2], ["BIA", 1], ["CAIO", 1]], "ranking: só executados; empate pelo nome");
  igual(b.ativas, 2, "ativa = deu baixa nos últimos 75 min (BIA e CAIO; a ANA parou às 08:20)");
  const c = estadoEm(rep, rep.t1);
  igual([c.n, c.executados + c.naoExecutados + c.passagens], [7, 7], "no fim do dia a conta fecha com o total");
  igual(estadoEm(rep, rep.t0).n, 0, "no começo, nada");
  igual(estadoEm(rep, rep.t1, { top: 2 }).ranking.length, 2, "o ranking respeita o tamanho pedido");
  ok(!estadoEm(rep, rep.t1).ranking.some(r => r.nome === "DUDA"), "equipe de fora do polo não aparece"); }

console.log("7. a régua e o enquadramento");
{ const h = histograma(rep, 10);
  igual(h.reduce((a, b) => a + b, 0), 7, "a régua soma o total");
  ok(h[0] === 0 && h.at(-1) >= 1, "a primeira fatia (antes da primeira baixa) está vazia; a última tem a sem hora");
  const juntos = { ev: [{ x: 500, y: 600 }, { x: 510, y: 610 }, { x: 505, y: 640 }, { x: null, y: null }] };
  const q = enquadrar(juntos, caixa);
  ok(q[2] < 200 && q[3] < 200 && q[0] < 500 && q[0] + q[2] > 510, `pontos juntos: enquadra neles com folga (${q.map(v => v.toFixed(0))})`);
  igual(enquadrar({ ev: [{ x: 10, y: 10 }, { x: 990, y: 1300 }, { x: 500, y: 600 }] }, caixa), [0, 0, ...caixa], "pontos pelo polo inteiro: mostra o polo inteiro");
  igual(enquadrar({ ev: [{ x: 10, y: 10 }] }, caixa), [0, 0, ...caixa], "ponto de menos: o polo inteiro"); }

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
