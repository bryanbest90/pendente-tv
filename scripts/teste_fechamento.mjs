/* A conta do cartão "Fechamento do dia" (src/fechamentoDia.js), sem
   navegador.   node scripts/teste_fechamento.mjs */
import { fechamentoDoDia, ultimoDiaFechado, cartaoSVG, dataPorExtenso } from "../src/fechamentoDia.js";
import { indiceDasLinhas } from "../src/idgPrevisao.js";

let falhas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { falhas++; console.log("  ✗ " + m); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} — veio ${JSON.stringify(a)}, esperava ${JSON.stringify(b)}`);

const foto = [
  { dia: "2026-12-26", unidade: "Interlagos", familia: "VAZAMENTO DE ÁGUA", no_prazo: 50, fora_prazo: 10, total: 60 },
  { dia: "2026-12-26", unidade: "Grajau",     familia: "REPOSIÇÃO",         no_prazo: 30, fora_prazo: 20, total: 50 },
  // 27/12 não tem foto: a "anterior" do dia 28 é a de 26
  { dia: "2026-12-28", unidade: "Interlagos", familia: "VAZAMENTO DE ÁGUA", no_prazo: 55, fora_prazo: 7,  total: 62 },
  { dia: "2026-12-28", unidade: "Interlagos", familia: "ESGOTO",            no_prazo: 9,  fora_prazo: 0,  total: 9 },
  { dia: "2026-12-28", unidade: "Grajau",     familia: "REPOSIÇÃO",         no_prazo: 28, fora_prazo: 25, total: 53 },
  { dia: "2026-12-28", unidade: "Embu-Guacu", familia: "REPOSIÇÃO",         no_prazo: 4,  fora_prazo: 1,  total: 5 },
];
const serie = [
  { dia: "2026-12-28", unidade: "Interlagos", familia: "VAZAMENTO DE ÁGUA", entraram: 12, executados: 8, nao_executados: 3, sumiram: 1 },
  { dia: "2026-12-28", unidade: "Grajau",     familia: "REPOSIÇÃO",         entraram: 5,  executados: 6, nao_executados: 0, sumiram: 0 },
  { dia: "2026-12-29", unidade: "Grajau",     familia: "REPOSIÇÃO",         entraram: 2,  executados: 0, nao_executados: 0, sumiram: 0 },
];
const detalhe = [
  { dia: "2026-12-28", equipe: "EQUIPE A", atc: 923, qtd: 5 },
  { dia: "2026-12-28", equipe: "EQUIPE A", atc: 923, qtd: 2 },
  { dia: "2026-12-28", equipe: "EQUIPE B", atc: 929, qtd: 7 },
  { dia: "2026-12-28", equipe: "EQUIPE C", atc: 929, qtd: 1 },
  { dia: "2026-12-27", equipe: "EQUIPE Z", atc: 923, qtd: 99 },   // outro dia: não entra
];
const idgLinhas = [
  { indicador: "ISAPa", veredito: "DENTRO", atc: 923, data_execucao: "2026-12-03T10:00:00+00:00" },
  { indicador: "ISAPa", veredito: "DENTRO", atc: 923, data_execucao: "2026-12-28T23:10:00+00:00" },
  { indicador: "ISAPa", veredito: "FORA",   atc: 929, data_execucao: "2026-12-10T10:00:00+00:00" },
  { indicador: "ISAPa", veredito: "FORA",   atc: 929, data_execucao: "2026-12-11T10:00:00+00:00", no_espelho: false },  // a Sabesp não conta
  { indicador: "ISAPe", veredito: "DENTRO", atc: 923, data_execucao: "2026-12-05T10:00:00+00:00" },
  { indicador: "ISAPe", veredito: "FORA",   atc: 923, data_execucao: "2026-12-29T08:00:00+00:00" },   // depois do dia: não entra
  { indicador: "ISAPe", veredito: "FORA",   atc: 923, data_execucao: "2026-11-30T08:00:00+00:00" },   // mês anterior: não entra
];

console.log("1. o dia inteiro, no geral");
{
  const m = fechamentoDoDia({ dia: "2026-12-28", foto, serie, detalhe, idgLinhas });
  igual(m.carteira, { total: 129, noPrazo: 96, fora: 33, anterior: "2026-12-26", dTotal: 19, dFora: 3 }, "carteira e diferença para a foto anterior (pula o dia sem foto)");
  igual(m.movimento, { entraram: 17, executados: 14, naoExecutados: 3, sumiram: 1 }, "movimento do dia");
  igual(m.familiasFora, [{ nome: "REPOSIÇÃO", n: 26, total: 58 }, { nome: "VAZAMENTO DE ÁGUA", n: 7, total: 62 }], "famílias com fora do prazo, da maior para a menor, sem a que tem zero");
  igual(m.equipes, [{ nome: "EQUIPE A", n: 7 }, { nome: "EQUIPE B", n: 7 }, { nome: "EQUIPE C", n: 1 }], "equipes somadas; empate em ordem de nome");
  igual([m.nEquipes, m.execucoes], [3, 15], "equipes e execuções do dia");
  igual(m.idg.frentes.map(f => [f.id, f.dentro, f.fora]), [["ISAPa", 2, 1], ["ISAPe", 1, 0], ["ISAPr", 0, 0]], "IDG: só o mês, até o dia, sem o que está fora do espelho");
  ok(Math.abs(m.idg.media - (200 / 3 + 100) / 2) < 1e-9, "IDG é a média das frentes com serviço — veio " + m.idg.media);
  ok(m.idg.completo === false, "frente sem serviço: não é completo");
}

console.log("2. uma unidade");
{
  const m = fechamentoDoDia({ dia: "2026-12-28", unidade: "grajau", atc: 929, foto, serie, detalhe, idgLinhas });
  igual([m.carteira.total, m.carteira.fora, m.carteira.dTotal, m.carteira.dFora], [53, 25, 3, 5], "carteira só do Grajaú");
  igual(m.movimento, { entraram: 5, executados: 6, naoExecutados: 0, sumiram: 0 }, "movimento só do Grajaú");
  igual(m.equipes, [{ nome: "EQUIPE B", n: 7 }, { nome: "EQUIPE C", n: 1 }], "equipes pelo ATC");
  igual(m.idg.frentes[0].fora, 1, "IDG pelo ATC");
  ok(m.idg.frentes[0].pct === 0 && m.idg.frentes[1].pct === null, "frente com só fora é 0%; vazia é null");
}

console.log("3. o que falta vira nulo, nunca zero");
{
  const m = fechamentoDoDia({ dia: "2026-12-27", foto, serie, detalhe: null, idgLinhas: null });
  ok(m.carteira === null, "dia sem foto: carteira nula");
  ok(m.movimento === null, "dia sem linha na série: movimento nulo");
  ok(m.equipes === null && m.nEquipes === null, "detalhe não lido: equipes nulas");
  ok(m.idg === null, "sem as linhas do IDG: não há IDG");
  const p = fechamentoDoDia({ dia: "2026-12-26", foto, serie, detalhe: [], idgLinhas: [] });
  ok(p.carteira.anterior === null && p.carteira.dTotal === null && p.carteira.dFora === null, "primeira foto da série: sem diferença");
  igual(p.equipes, [], "detalhe lido e vazio: lista vazia (zero de verdade)");
  ok(p.idg.media === null, "IDG sem linha: null, não 0");
}

console.log("4. o dia que o cartão abre");
{
  igual(ultimoDiaFechado(serie, "2026-12-29"), "2026-12-28", "o último antes de hoje com baixa");
  igual(ultimoDiaFechado(serie, "2026-12-28"), null, "hoje não serve, e antes não há");
  igual(ultimoDiaFechado([], "2026-12-29"), null, "série vazia");
}

console.log("5. o desenho");
{
  const m = fechamentoDoDia({ dia: "2026-12-28", foto, serie, detalhe, idgLinhas });
  const c = cartaoSVG(m, { geradoEm: new Date(2026, 11, 29, 7, 5) });
  ok(c.largura === 1080 && c.altura > 1000, "tamanho");
  ok(c.svg.startsWith("<svg") && c.svg.endsWith("</svg>"), "é um SVG");
  for (const t of ["Fechamento do dia", dataPorExtenso("2026-12-28"), ">129<", ">96<", ">33<", ">17<", ">14<", "EQUIPE A", "REPOSIÇÃO", "IDG do mês até 28/12", "83,3%", "▲ 19 desde 26/12", "▲ 3 desde 26/12", "gerado em 29/12/2026 às 07:05"])
    ok(c.svg.includes(t), "o cartão mostra " + t);
  igual(dataPorExtenso("2026-12-28"), "segunda-feira, 28 de dezembro de 2026", "data por extenso");
  const s = cartaoSVG(fechamentoDoDia({ dia: "2026-12-27", foto, serie, detalhe: null, idgLinhas: null })).svg;
  ok(s.includes("Não há foto da carteira neste dia."), "sem foto: diz");
  ok(s.includes("Os números de movimento deste dia não estão disponíveis."), "sem movimento: diz");
  ok(!s.includes("IDG do mês"), "sem a caixinha do IDG o bloco não existe");
  ok(!/>0</.test(s), "nenhum zero inventado no cartão sem dado");
  const x = cartaoSVG(fechamentoDoDia({ dia: "2026-12-28", foto, serie, detalhe: [{ dia: "2026-12-28", equipe: 'A & B <"x">', qtd: 1 }] })).svg;
  ok(x.includes("A &amp; B &lt;&quot;x&quot;&gt;"), "nome de equipe com & e < não quebra o desenho");
  ok(c.altura > cartaoSVG(fechamentoDoDia({ dia: "2026-12-28", foto, serie, detalhe })).altura, "sem IDG o cartão fica mais curto");
}

console.log("6. a conta do índice (a mesma da aba IDG)");
{
  const i = indiceDasLinhas([{ indicador: "ISAPa", veredito: "DENTRO" }, { indicador: "ISAPa", veredito: "EXPURGO" }, { indicador: "ISAPr", veredito: "FORA" }]);
  igual(i.frentes.map(f => [f.dentro, f.fora, f.exp, f.total, f.pct]), [[1, 0, 1, 2, 100], [0, 0, 0, 0, null], [0, 1, 0, 1, 0]], "por frente");
  ok(i.media === 50 && i.completo === false, "média das que têm serviço");
  ok(indiceDasLinhas([]).media === null, "sem linha: null");
}

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
