// A conta da aba Reincidências, sozinha.   node scripts/teste_reincidencias.mjs
//
// O pacote de teste tem a FORMA do que o sql/reincidencias.sql entrega
// (conferido contra um pacote feito com os 16 meses de verdade): as
// listas `mun`, `rua`, `bai`, `tss`, `res` e uma linha por OS,
//   [rua, número, dia, grupo, desfecho, serviço, resultado, bairro, atc, OS, PDE, setor, iniciativa]
// Nomes de rua, OS e PDE são inventados.
import { piorTrecho, prepararPacote, montarRanking, ordenarRanking, detalheDaRua, pacoteValido,
         mesesAntes, dataBR, gerarPlanilhaReincidencias, JANELA_TRECHO } from "../src/reincidencias.js";

let falhas = 0;
const ok = (c, m) => { console.log((c ? "  ok  " : "  FALHOU  ") + m); if (!c) falhas++; };

// setores: 10-11-12 em fila (vizinhos em cadeia), 50 longe de todos
const VIZ = { "10": ["11"], "11": ["10", "12"], "12": ["11"], "50": [] };
const A = 0, E = 1;                 // grupo
const REDE = 0, RAMAL = 1, OUTRO = 2, SEM = 3;
function pacote() {
  let n = 0;
  const p = { v: 1, gerado_em: "2026-12-16T03:10:00-03:00", de: 20250710, ate: 20261210, exec_de: 20250805, exec_ate: 20261215,
    mun: ["CIDADE A", "CIDADE B"],
    rua: [[0, "AVENIDA COMPRIDA"], [0, "RUA DOIS"], [0, "RUA QUIETA"], [1, "RUA DOIS"], [0, "RUA SEM SETOR"]],
    bai: ["JD UM", "V DOIS", "CENTRO"], tss: ["VAZAMENTO DE ÁGUA NO PASSEIO", "DESOBSTRUIR REDE DE ESGOTO"],
    res: ["REPARO DE REDE DE AGUA", "TROCA DE RAMAL DE AGUA", "TRATA-SE DE OUTRO SERVIÇO", "DESOBSTRUIDA REDE DE ESGOTO", "REPARO DE CAVALETE"], os: [] };
  const os = (rua, num, dia, g, d, sf, pde, extra = {}) => p.os.push([rua, num, dia, g, d, g === A ? 0 : 1,
    d === REDE ? (g === A ? 0 : 3) : d === RAMAL ? 1 : d === OUTRO ? 4 : 2, extra.bai ?? 0, extra.atc ?? 923, "OS" + String(++n).padStart(4, "0"), pde, sf, 1]);
  // AVENIDA COMPRIDA: atravessa os setores 10, 11 e 12 (vizinhos) -> UMA rua
  os(0, 100, 20260105, A, REDE, 10, "P1"); os(0, 150, 20260210, A, REDE, 10, "P2"); os(0, 180, 20260311, A, RAMAL, 10, "P1");
  os(0, 290, 20260412, A, SEM, 10, "P1");                       // sem execução: não entra no trecho
  os(0, 300, 20260501, E, REDE, 10, "P3");                      // 300 - 100 = 200: ainda dentro da janela
  os(0, 301, 20260502, A, REDE, 10, "P4");                      // 301 - 100 = 201: fora
  os(0, 2000, 20250810, A, RAMAL, 11, "P5");                    // o setor do meio só tem pedido ANTIGO
  os(0, 4000, 20261101, E, REDE, 12, "P6"); os(0, 4010, 20261120, E, SEM, 12, "P6", { bai: 1 });
  os(0, null, 20261201, A, REDE, 12, null);                     // sem número e sem PDE
  // RUA DOIS na CIDADE A: setor 10 e setor 50 (não se encostam) -> DUAS ruas
  os(1, 10, 20260601, A, RAMAL, 10, "Q1"); os(1, 20, 20260602, A, RAMAL, 10, "Q2");
  os(1, 12, 20260701, E, REDE, 50, "Q3"); os(1, 15, 20260702, E, REDE, 50, "Q3"); os(1, 18, 20260703, E, RAMAL, 50, "Q4");
  os(1, 30, 20260704, A, SEM, null, "Q9");                      // sem setor numa rua de dois lugares: fica à parte
  // RUA QUIETA: um pedido só
  os(2, 5, 20260801, A, OUTRO, 11, "R1", { atc: 929 });
  // RUA DOIS na CIDADE B: outro município, outra rua
  os(3, 10, 20260901, A, REDE, 10, "S1", { atc: 299 });
  // RUA SEM SETOR: nenhuma OS com setor -> um lugar só; a sem setor de rua de um lugar vai com ele
  os(4, 7, 20261001, A, REDE, null, "T1"); os(4, 9, 20261002, A, REDE, null, "T1");
  return p;
}

console.log("\n1. o trecho");
ok(JSON.stringify(piorTrecho([100, 150, 180, 300, 301])) === JSON.stringify({ de: 100, ate: 300, n: 4 }), "janela de 200 números inclui a ponta (100 a 300 = 4), e o 301 fica fora");
ok(JSON.stringify(piorTrecho([5, 900, 905, 910, 2000])) === JSON.stringify({ de: 900, ate: 910, n: 3 }), "acha o trecho no meio da rua");
ok(piorTrecho([40, 40, 40]).n === 3, "três idas à mesma casa são três");
ok(piorTrecho([7]) === null && piorTrecho([]) === null && piorTrecho([0, null, undefined, 12]) === null, "menos de dois reparos com número não é trecho");
ok(piorTrecho([10, 60, 400, 410, 420], 50).n === 3 && piorTrecho([10, 60, 400, 410, 420], 50).de === 400, "a janela é parâmetro");
ok(JANELA_TRECHO === 200, "a janela padrão é de 200 números");

console.log("\n2. a rua de verdade (nome + lugar)");
const pac = prepararPacote(pacote(), VIZ);
ok(pacoteValido(pac) && !pacoteValido({}) && !pacoteValido({ vazio: true }) && !pacoteValido(null), "pacote válido; {} e {vazio} não são");
const R = montarRanking(pac, {});
const linha = (nome, mun, f = () => true) => R.linhas.filter(l => l.nome === nome && l.mun === mun && f(l));
ok(linha("AVENIDA COMPRIDA", "CIDADE A").length === 1 && linha("AVENIDA COMPRIDA", "CIDADE A")[0].setores.join() === "10,11,12", "avenida que atravessa setores vizinhos é UMA rua (10,11,12)");
const dois = linha("RUA DOIS", "CIDADE A");
ok(dois.length === 3 && dois.filter(l => !l.semSetor).length === 2 && dois.every(l => l.homonimas === 2), "RUA DOIS em setores que não se encostam são DUAS ruas (+ a OS sem setor, à parte)");
ok(dois.find(l => l.setores.join() === "10").pedidos === 2 && dois.find(l => l.setores.join() === "50").pedidos === 3 && dois.find(l => l.semSetor).pedidos === 1, "cada uma com os seus pedidos: 2, 3 e 1 sem setor");
ok(linha("RUA DOIS", "CIDADE B").length === 1 && linha("RUA DOIS", "CIDADE B")[0].homonimas === 1, "a RUA DOIS do outro município é outra rua, e não conta como homônima");
ok(linha("RUA SEM SETOR", "CIDADE A").length === 1 && linha("RUA SEM SETOR", "CIDADE A")[0].pedidos === 2 && !linha("RUA SEM SETOR", "CIDADE A")[0].semSetor, "rua sem setor nenhum é um lugar só");
ok(Math.abs(pac.comSetor - 17 / 20) < 1e-9, "sabe quanto do pacote tem setor (17 de 20)");
{ // a identidade não muda com o filtro: o setor do meio (11) só tem pedido de 2025
  const recente = montarRanking(pac, { desde: 20260101 });
  const av = recente.linhas.filter(l => l.nome === "AVENIDA COMPRIDA");
  ok(av.length === 1 && av[0].pedidos === 9, "filtrando o período a avenida continua sendo UMA (o setor que a emenda não tem pedido recente)");
  const semViz = montarRanking(prepararPacote(pacote(), {}), {});
  ok(semViz.linhas.filter(l => l.nome === "AVENIDA COMPRIDA").length === 3, "…e sem a tabela de vizinhos ela se partiria em três: o teste tem como falhar");
}
{ const p0 = pacote(); p0.os.forEach(o => { o[11] = null; }); prepararPacote(p0, VIZ);
  const r0 = montarRanking(p0, {});
  ok(p0.comSetor === 0 && r0.linhas.filter(l => l.nome === "RUA DOIS" && l.mun === "CIDADE A").length === 1 && r0.totais.pedidos === 20, "sem setor nenhum (tabela vazia) nada quebra: soma pelo nome, e `comSetor` é zero"); }

console.log("\n3. o ranking");
const av = linha("AVENIDA COMPRIDA", "CIDADE A")[0];
ok(av.pedidos === 10 && av.agua === 7 && av.esgoto === 3, "avenida: 10 pedidos, 7 de água e 3 de esgoto");
ok(av.rede === 6 && av.ramal === 2 && av.sem === 2 && av.reparos === 8, "6 reparos na rede, 2 no ramal, 2 sem execução: 8 reparos");
ok(av.imoveis === 6 && av.repetiram === 2, "6 imóveis, 2 repetiram (P1 e P6); a OS sem PDE não vira imóvel");
ok(JSON.stringify(av.trecho) === JSON.stringify({ de: 100, ate: 300, n: 4 }), "trecho: nº 100 a 300, 4 reparos (o pedido sem execução do nº 290 não conta)");
ok(av.primeiro === 20250810 && av.ultimo === 20261201 && av.bairro === "JD UM" && av.nBairros === 2, "primeiro e último pedido, bairro principal e quantos bairros");
ok(R.linhas[0] === av && R.totais.ruas === 7 && R.totais.pedidos === 20 && R.totais.reparos === 17 && R.totais.rede + R.totais.ramal + 1 === R.totais.reparos, "o total fecha: 7 ruas, 20 pedidos, 17 reparos (rede + ramal + 1 outro)");
ok(R.linhas.reduce((n, l) => n + l.pedidos, 0) === pac.os.length, "a soma das linhas é o número de OS do pacote");
ok(linha("RUA QUIETA", "CIDADE A")[0].trecho === null && linha("RUA QUIETA", "CIDADE A")[0].reparos === 1, "rua de um reparo só não tem trecho; 'outro serviço executado' é reparo");
{ const ag = montarRanking(pac, { grupo: "A" }), es = montarRanking(pac, { grupo: "E" });
  ok(ag.totais.pedidos === 14 && es.totais.pedidos === 6 && ag.totais.esgoto === 0 && es.totais.agua === 0, "só água: 14; só esgoto: 6");
  ok(montarRanking(pac, { atc: 929 }).totais.pedidos === 1 && montarRanking(pac, { atc: 299 }).linhas[0].mun === "CIDADE B", "filtro por unidade (ATC)");
  ok(montarRanking(pac, { desde: 20260601, ate: 20260704 }).totais.pedidos === 6, "período: de 01/06 a 04/07 são 6");
  const tr = montarRanking(pac, { grupo: "E" }).linhas.find(l => l.nome === "AVENIDA COMPRIDA");
  ok(tr.trecho === null && tr.rede === 2, "o trecho acompanha o filtro: só esgoto, os dois reparos estão a 3.700 números um do outro"); }
{ const o = ordenarRanking(R.linhas, "rede").map(l => l.rede);
  ok(o.every((v, i) => !i || o[i - 1] >= v), "ordenar por reparos na rede, do maior para o menor");
  const t = ordenarRanking(R.linhas, "trecho");
  ok(t[0].trecho.n === 4 && t[t.length - 1].trecho === null, "ordenar pelo trecho: quem não tem vai para o fim");
  const n1 = ordenarRanking(R.linhas, "nome", false).map(l => l.chave), n2 = ordenarRanking([...R.linhas].reverse(), "nome", false).map(l => l.chave);
  ok(JSON.stringify(n1) === JSON.stringify(n2), "a ordem não depende de como a lista chegou (empate cai sempre no mesmo lugar)"); }

console.log("\n4. a rua aberta");
const D = detalheDaRua(pac, av.chave, {});
ok(D.lista.length === 10 && D.lista[0].numero === 100 && D.lista[9].numero === null, "as 10 OS, pelo número da porta; a sem número no fim");
ok(D.meses.length === 17 && D.meses[0].mes === 202508 && D.meses[16].mes === 202612, "mês a mês, de ago/2025 a dez/2026, sem pular mês");
ok(D.meses.filter(m => m.agua + m.esgoto === 0).length === 9 && D.meses.reduce((n, m) => n + m.agua + m.esgoto, 0) === 10, "os meses sem pedido aparecem zerados (9), e a soma fecha em 10");
ok(D.meses.find(m => m.mes === 202604).agua === 1 && D.meses.find(m => m.mes === 202604).reparos === 0, "abril/2026: um pedido de água, nenhum reparo");
ok(D.faixas.map(f => f.de).join() === "100,200,300,2000,4000" && D.faixas[0].pedidos === 3 && D.faixas[0].rede === 2 && D.faixas[0].ramal === 1 && D.semNumero === 1, "por faixa de 100 números, e a OS sem número contada à parte");
ok(D.repetiram.length === 2 && D.repetiram[0].pde === "P1" && D.repetiram[0].pedidos === 3 && D.repetiram[0].reparos === 2, "imóveis que repetiram: P1 com 3 pedidos (2 reparos), depois P6");
ok(D.bairros.length === 2 && D.bairros[0].nome === "JD UM" && D.bairros[0].pedidos === 9, "por bairro");
ok(JSON.stringify(D.trecho) === JSON.stringify(av.trecho), "o trecho do detalhe é o mesmo da linha do ranking");
ok(detalheDaRua(pac, "nao-existe", {}) === null && detalheDaRua(pac, av.chave, { desde: 20270101 }) === null, "rua que não existe, ou sem pedido no período: nulo, não erro");
{ const d2 = detalheDaRua(pac, av.chave, { desde: 20260101 });
  ok(d2.lista.length === 9 && d2.meses[0].mes === 202601, "com o período, a lista e os meses começam nele"); }

console.log("\n5. datas");
ok(mesesAntes(20261215, 12) === 20251215 && mesesAntes(20260115, 3) === 20251015 && mesesAntes(20261215, 6) === 20260615, "N meses antes, atravessando o ano");
ok(dataBR(20261215) === "15/12/2026" && dataBR(null) === "", "data por extenso");

console.log("\n6. a planilha");
{ const blob = await gerarPlanilhaReincidencias(pac, ordenarRanking(R.linhas, "pedidos").slice(0, 3), {}, "todos");
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  ok(wb.worksheets.map(w => w.name).join(",") === "Ruas,OS,Sobre", "abas: " + wb.worksheets.map(w => w.name).join(", "));
  const ru = wb.getWorksheet("Ruas"), os = wb.getWorksheet("OS");
  ok(ru.rowCount === 4 && ru.getRow(2).getCell(2).value === "AVENIDA COMPRIDA" && ru.getRow(2).getCell(6).value === 10, "as 3 ruas pedidas, na ordem da tela");
  ok(os.rowCount === 1 + 10 + 3 + 2, "…e só as OS dessas 3 ruas (15)");
  let cab = []; ru.getRow(1).eachCell(c => cab.push(c.value));
  ok(cab.includes("Setor") && cab.some(c => /Trecho com mais reparos \(200 números\)/.test(c)), "a planilha leva o setor e o trecho"); }

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
