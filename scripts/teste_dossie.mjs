/* O dossiê da rua (src/dossieRua.js), sem navegador.   node scripts/teste_dossie.mjs
   O pacote tem a forma do sql/reincidencias.sql; nomes, OS e PDE são inventados. */
import { prepararPacote, montarRanking, detalheDaRua } from "../src/reincidencias.js";
import { htmlDossieDaRua, fraseDaRua, reguaDaRua, LIMITE_LISTA } from "../src/dossieRua.js";

let falhas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { falhas++; console.log("  ✗ " + m); } };
const A = 0, Eg = 1, REDE = 0, RAMAL = 1, OUTRO = 2, SEM = 3;
function pacote() {
  let k = 0;
  const p = { v: 1, gerado_em: "2026-12-16T03:10:00-03:00", de: 20260101, ate: 20261210, exec_de: 20260101, exec_ate: 20261215,
    mun: ["CIDADE A"], rua: [[0, "RUA <DO> TESTE & CIA"], [0, "RUA SEM NUMERO"], [0, "RUA LONGA"], [0, "RUA SEM REPARO"]],
    bai: ["JD UM"], tss: ["VAZAMENTO DE ÁGUA NO PASSEIO", "DESOBSTRUIR REDE DE ESGOTO"],
    res: ["REPARO DE REDE DE AGUA", "TROCA DE RAMAL DE AGUA", "TRATA-SE DE OUTRO SERVIÇO", "DESOBSTRUIDA REDE", "REPARO DE CAVALETE"], os: [] };
  const os = (rua, num, dia, g, d, pde) => p.os.push([rua, num, dia, g, d, g === A ? 0 : 1, d === REDE ? (g === A ? 0 : 3) : d === RAMAL ? 1 : d === OUTRO ? 4 : 2, 0, 923, "OS" + String(++k).padStart(4, "0"), pde, 10, 1]);
  // rua 0: 5 reparos entre 100 e 300 (3 rede, 2 ramal), 1 longe (900), 2 sem execução, 1 de esgoto
  os(0, 100, 20260105, A, REDE, "P1"); os(0, 150, 20260210, A, REDE, "P2"); os(0, 180, 20260311, A, RAMAL, "P1");
  os(0, 250, 20260412, A, RAMAL, "P3"); os(0, 300, 20260501, Eg, REDE, "P4"); os(0, 900, 20260601, A, REDE, "P5");
  os(0, 120, 20260615, A, SEM, "P1"); os(0, 880, 20260701, A, SEM, "P6"); os(0, null, 20260702, A, SEM, null);
  // rua 1: nenhum número de porta
  os(1, null, 20260301, A, REDE, "S1"); os(1, null, 20260401, A, RAMAL, "S2");
  // rua 2: muitos reparos, para o corte da lista
  for (let i = 0; i < LIMITE_LISTA + 15; i++) os(2, 10 + i * 3, 20260101 + (i % 28), A, i % 2 ? REDE : RAMAL, "L" + i);
  // rua 3: só pedidos sem execução
  os(3, 10, 20260301, A, SEM, "N1"); os(3, 40, 20260401, A, SEM, "N2");
  return prepararPacote(p, {});
}
const pac = pacote(), rank = montarRanking(pac, {});
const de = nome => { const linha = rank.linhas.find(r => r.nome === nome); return { linha, d: detalheDaRua(pac, linha.chave, {}) }; };
const doc = (nome, extra = {}) => htmlDossieDaRua({ ...de(nome), rotulo: "água e esgoto · 01/01/2026 a 10/12/2026", quem: "Fulano <b>", agora: new Date(2026, 11, 29, 9, 0), ...extra });

console.log("1. a frase");
{ const { linha, d } = de("RUA <DO> TESTE & CIA"); const f = fraseDaRua(linha, d);
  ok(/<b>9 pedidos de vazamento<\/b> \(8 de água e 1 de esgoto\)/.test(f), "pedidos e tipos: " + f);
  ok(/Em <b>6<\/b> deles a equipe executou reparo — 4 na rede, 2 no ramal\./.test(f), "reparos, rede e ramal: " + f);
  ok(/<b>5 reparos<\/b> estão entre o nº 100 e o nº 300\./.test(f), "o trecho: " + f);
  ok(/1 imóvel pediu mais de uma vez\./.test(f), "imóveis que repetiram (singular): " + f);
  ok(/^De 01\/2026 a 12\/2026,/.test(f), "o período sai dos meses do detalhe: " + f.slice(0, 30));
  const s = de("RUA SEM REPARO"); const g = fraseDaRua(s.linha, s.d);
  ok(/Nenhum deles terminou com reparo executado\./.test(g) && !/estão entre/.test(g), "rua sem reparo: diz, e não inventa trecho"); }

console.log("2. a régua");
{ const { d } = de("RUA <DO> TESTE & CIA"); const r = reguaDaRua(d.lista, d.trecho);
  ok(r && r.min === 100 && r.max === 900 && r.numerados === 8, "eixo do menor ao maior número; o sem número fica de fora: " + JSON.stringify(r && [r.min, r.max, r.numerados]));
  ok((r.svg.match(/fill="#c62828"\/>/g) || []).length === 4, "4 quadradinhos vermelhos (rede)");
  ok((r.svg.match(/fill="#ef8f00"\/>/g) || []).length === 2, "2 laranja (ramal)");
  ok((r.svg.match(/fill="#b8c0cc"\/>/g) || []).length === 2, "2 riscos cinza embaixo (sem execução com número)");
  ok(r.svg.includes("5 reparos do nº 100 ao nº 300"), "a faixa do trecho leva o rótulo");
  ok(reguaDaRua(de("RUA SEM NUMERO").d.lista, null) === null, "sem número de porta: não há régua");
  ok(reguaDaRua([{ numero: 50, desfecho: 0 }, { numero: 50, desfecho: 1 }], null) === null, "um número só: não há régua");
  const big = reguaDaRua(Array.from({ length: 300 }, () => ({ numero: 10, desfecho: 0 })).concat([{ numero: 500, desfecho: 0 }]), null);
  ok(big.maiorPilha === 300 && !/y="-/.test(big.svg), "300 reparos no mesmo ponto: a pilha encolhe e não sai do desenho"); }

console.log("3. o documento");
{ const h = doc("RUA <DO> TESTE & CIA");
  ok(h.startsWith("<!doctype html>") && h.includes("window.print()"), "é uma página que chama a impressão");
  ok(h.includes("RUA &lt;DO&gt; TESTE &amp; CIA") && !h.includes("RUA <DO>"), "nome de rua com < e & não vira marcação");
  ok(h.includes("Elaborado por Fulano &lt;b&gt;."), "quem gerou, escapado");
  ok(!/undefined|NaN|null/.test(h.replace(/<style>[\s\S]*?<\/style>/, "")), "sem undefined, NaN nem null no texto");
  ok(h.includes("data-dossie-regua") && h.includes("data-dossie-repetiram") && h.includes("data-dossie-reparos"), "régua, imóveis que repetiram e a lista de reparos");
  ok((h.match(/<tr><td class="n">\d\d\/\d\d\/\d{4}<\/td><td>OS/g) || []).length === 6, "a lista tem os 6 reparos, e só eles");
  ok(h.indexOf("01/06/2026") < h.indexOf("05/01/2026"), "do mais recente para o mais antigo");
  ok(h.includes("1 pedido não tem número de porta e não aparece aqui."), "diz quantos ficaram fora da régua");
  ok(h.includes("0,5") && h.includes("média em 12 meses"), "reparos por mês: 6 em 12 meses = 0,5");
  ok(!h.includes("data-dossie-corte"), "lista curta: sem aviso de corte");
  ok(!/troca(r)? (a|de) rede|compensa/i.test(h), "o documento não escreve a conclusão por conta própria");
  ok(doc("RUA <DO> TESTE & CIA", { imprimir: false }).includes("window.print") === false, "sem imprimir: não chama a impressão");
  const s = doc("RUA SEM NUMERO");
  ok(s.includes("data-dossie-sem-regua") && !s.includes("data-dossie-regua>"), "rua sem número de porta: frase no lugar da régua");
  const l = doc("RUA LONGA");
  ok((l.match(/<tr><td class="n">\d\d\/\d\d\/\d{4}<\/td><td>OS/g) || []).length === LIMITE_LISTA, "rua com muitos reparos: lista cortada em " + LIMITE_LISTA);
  ok(l.includes(`Aqui estão os ${LIMITE_LISTA} mais recentes de ${LIMITE_LISTA + 15} reparos.`), "e o corte é dito");
  const z = doc("RUA SEM REPARO");
  ok(z.includes("Nenhum pedido desta rua terminou com reparo executado no período.") && !z.includes("data-dossie-reparos"), "rua sem reparo: diz, sem tabela vazia"); }

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
