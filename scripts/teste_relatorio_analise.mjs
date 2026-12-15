// O relatório da Análise, sozinho.   node scripts/teste_relatorio_analise.mjs
//
// As linhas têm o formato das tabelas de verdade (analise_foto e
// analise_veredito), copiado do sql/analise_fotos.sql e de um export
// real — campo inventado em dado de teste já enganou este projeto.
// Os NOMES das equipes são inventados, no formato do GEOCALL: erro de
// mentira não se pendura em nome de gente de verdade.
import { montarRelatorioAnalise, vereditoQueVale, htmlRelatorioAnalise, gerarPlanilhaAnalise,
         caminhosDoRelatorio } from "../src/relatorioAnalise.js";

let falhas = 0;
const ok = (c, m) => { console.log((c ? "  ok  " : "  FALHOU  ") + m); if (!c) falhas++; };

const EU = "u-bryan", OUTRO = "u-yuri";
const ASF = "OSM000001 - SAN INT - ASF - EQUIPE UM";
const VAZ = "OSM000002 - SAN INT - VAZAMENTO - EQUIPE DOIS";
const LNA = "OSM000003 - SAN INT - LNA - EQUIPE TRES";
const PROG = "OSM000004 - SAN INT - PROG - EQUIPE QUATRO";

let nf = 0, nv = 0;
const fotos = [], vereditos = [];
const foto = (os, tse, equipe, hora, extra = {}) => {
  const f = { id: ++nf, pedido_id: 6, numero_os: os, tss: "VAZAMENTO DE ÁGUA LEITO PAVIMENTADO", tse, equipe,
    data_execucao: null, arquivo: `foto_${hora.replace(/\D/g, "")}000.jpg`, caminho: `6/${os}/f${nf}.jpg`,
    caminho_min: `min/6/${os}/f${nf}.jpg`, tirada_em: hora + ".000", origem: "geocall", bytes: 90000, ...extra };
  fotos.push(f); return f;
};
const julga = (f, veredito, quem = EU, extra = {}) => vereditos.push({ id: ++nv, foto_id: f.id, veredito,
  superficie: "LEITO", piso_especial: false, observacao: null, julgado_por: quem,
  julgado_em: `2026-12-15T10:00:${String(nv).padStart(2, "0")}+00:00`, analise_foto: { pedido_id: 6 }, ...extra });

// OS 100: a equipe do vazamento corta (não conforme), a do asfalto repõe (conforme)
const a1 = foto("100", "REPARO DE REDE DE AGUA", VAZ, "08:10:00"); julga(a1, "NAO_SERVE");
const a2 = foto("100", "REPARO DE REDE DE AGUA", VAZ, "09:30:00"); julga(a2, "NAO_CONFORME", EU, { observacao: "Não foi utilizado serra clipper" });
const a3 = foto("100", "REPARO DE REDE DE AGUA", VAZ, "09:31:00"); julga(a3, "CONFORME");
const a4 = foto("100", "REPOSIÇÃO DE ASFALTO", ASF, "14:00:00"); julga(a4, "CONFORME");
const a5 = foto("100", "REPOSIÇÃO DE ASFALTO", ASF, "14:01:00"); julga(a5, "CONFORME");
// OS 200: asfalto conforme; OS 300: asfalto conforme; OS 400: asfalto não conforme
julga(foto("200", "REPOSIÇÃO DE ASFALTO", ASF, "15:00:00"), "CONFORME");
julga(foto("300", "REPOSIÇÃO DE ASFALTO INV", ASF, "16:00:00"), "CONFORME");
julga(foto("400", "REPOSIÇÃO DE ASFALTO", ASF, "17:00:00"), "NAO_CONFORME", EU, { observacao: "Borda <b>torta</b> & quebrada" });
// LNA: um serviço só, conforme (1 de 1) — empata em % com ninguém, mas fica ATRÁS de quem tem mais
julga(foto("500", "TROCA DE RAMAL DE AGUA", LNA, "10:00:00"), "CONFORME", EU, { piso_especial: true });
// PROG: 2 de 2 conformes -> 100% com MAIS serviços que a LNA: vem antes dela
julga(foto("600", "COMPACTAÇÃO E SELAGEM DA BASE", PROG, "11:00:00"), "CONFORME");
julga(foto("700", "COMPACTAÇÃO E SELAGEM DA BASE", PROG, "11:30:00"), "CONFORME");
// a mesma etapa com leito e calçada: dois serviços
const c1 = foto("800", "TROCA DE RAMAL DE AGUA", VAZ, "12:00:00"); julga(c1, "CONFORME");
const c2 = foto("800", "TROCA DE RAMAL DE AGUA", VAZ, "12:05:00"); julga(c2, "NAO_CONFORME", EU, { superficie: "CALCADA" });
// duas pessoas na mesma foto, discordando: vale a MINHA, e a foto conta UMA vez
const d1 = foto("900", "REPOSIÇÃO DE PA CIMENTADO", PROG, "13:00:00"); julga(d1, "CONFORME"); julga(d1, "NAO_CONFORME", OUTRO);
// só a outra pessoa julgou: entra, marcada
const d2 = foto("900", "REPOSIÇÃO DE PA CIMENTADO", PROG, "13:01:00"); julga(d2, "CONFORME", OUTRO);
// a MESMA etapa da mesma OS feita por duas equipes: cada uma responde pelo seu
julga(foto("990", "REPOSIÇÃO DE CONCRETO", ASF, "20:00:00"), "CONFORME");
julga(foto("990", "REPOSIÇÃO DE CONCRETO", "OSM000005 - SAN INT - ASF - EQUIPE CINCO", "20:30:00"), "NAO_CONFORME");
// fora: não dá para julgar, e uma sem julgamento nenhum
julga(foto("950", "REPOSIÇÃO DE ASFALTO", ASF, "18:00:00"), "NAO_DA_PARA_JULGAR");
foto("960", "REPOSIÇÃO DE ASFALTO", ASF, "18:10:00");
// foto de álbum, sem equipe
julga(foto("970", "REPOSIÇÃO DE ASFALTO", "", "19:00:00", { origem: "google_fotos", caminho_min: null }), "CONFORME");

const pedido = { id: 6, dia: "2026-11-19", equipes: [ASF, VAZ] };
const rel = montarRelatorioAnalise({ pedido, fotos, vereditos, uid: EU });
const eq = n => rel.ranking.find(e => e.equipe === n);
const t = rel.totais;

console.log("\n1. só conforme e não conforme entram");
ok(t.fotosDoPedido === fotos.length && t.fotos === 17, `17 fotos avaliadas de ${fotos.length} (${t.fotos})`);
ok(t.fora.NAO_SERVE === 1 && t.fora.NAO_DA_PARA_JULGAR === 1 && t.fora.semVeredito === 1, "fora: 1 não serve, 1 não dá para julgar, 1 sem julgamento");
ok(t.fotosC + t.fotosNC === t.fotos && t.fotosNC === 4, "conformes + não conformes = avaliadas (4 não conformes)");

console.log("\n2. o serviço e a equipe");
const sv = (e, os, etapa, sup = "LEITO") => eq(e).lista.find(s => s.numero_os === os && s.etapa === etapa && s.superficie === sup);
ok(sv(VAZ, "100", "REPARO DE REDE DE AGUA").veredito === "NAO_CONFORME", "uma foto não conforme reprova o serviço (1 ✗ + 1 ✓)");
ok(sv(VAZ, "100", "REPARO DE REDE DE AGUA").fotos.length === 2, "a foto 'não serve' da mesma etapa não entra na conta");
ok(sv(ASF, "100", "REPOSIÇÃO DE ASFALTO").veredito === "CONFORME", "a mesma OS, outra etapa, outra equipe: serviço à parte, conforme");
ok(sv(VAZ, "800", "TROCA DE RAMAL DE AGUA").veredito === "CONFORME" && sv(VAZ, "800", "TROCA DE RAMAL DE AGUA", "CALCADA").veredito === "NAO_CONFORME",
   "leito e calçada da mesma etapa são dois serviços");
ok(sv(LNA, "500", "TROCA DE RAMAL DE AGUA").pisoEspecial === true, "piso especial acompanha o serviço");
ok(eq(ASF).lista.some(x => x.numero_os === "990" && x.veredito === "CONFORME") && eq("OSM000005 - SAN INT - ASF - EQUIPE CINCO")?.naoConformes === 1,
   "a mesma etapa feita por duas equipes: o erro fica só com quem errou");
ok(eq("(sem equipe)")?.servicos === 1, "foto sem equipe vai para '(sem equipe)', não some");

console.log("\n3. de quem é o veredito");
ok(vereditoQueVale([{ julgado_por: OUTRO, veredito: "NAO_CONFORME", julgado_em: "2026-12-15" }, { julgado_por: EU, veredito: "CONFORME", julgado_em: "2026-12-01" }], EU).veredito === "CONFORME", "o meu vale, mesmo mais antigo");
const s900 = sv(PROG, "900", "REPOSIÇÃO DE PA CIMENTADO");
ok(s900.fotos.length === 2 && s900.veredito === "CONFORME", "foto julgada por dois conta UMA vez, com o meu veredito");
ok(s900.fotos.filter(f => f.deOutro).length === 1 && t.deOutraPessoa === 1, "a que só a outra pessoa julgou entra, marcada");
{ const r2 = montarRelatorioAnalise({ pedido, fotos, vereditos, uid: OUTRO });
  const s = r2.ranking.find(e => e.equipe === PROG).lista.find(x => x.numero_os === "900");
  ok(s.veredito === "NAO_CONFORME", "gerado pela outra pessoa, vale o veredito DELA na foto em que discordam"); }

console.log("\n4. o ranking");
const ordem = rel.ranking.map(e => e.equipe);
ok(JSON.stringify(ordem) === JSON.stringify([PROG, LNA, "(sem equipe)", ASF, VAZ, "OSM000005 - SAN INT - ASF - EQUIPE CINCO"]), "ordem: " + rel.ranking.map(e => `${e.pos}º ${e.equipe.split(" - ").pop()} ${e.conformes}/${e.servicos}`).join(" · "));
ok(eq(PROG).pos === 1 && eq(PROG).servicos === 3 && eq(PROG).pct === 1, "100% com 3 serviços vem antes de 100% com 1");
ok(eq(ASF).servicos === 5 && eq(ASF).conformes === 4 && eq(ASF).pct === 0.8, "asfalto: 4 de 5 = 80%");
ok(eq(VAZ).servicos === 3 && eq(VAZ).conformes === 1, "vazamento: 1 de 3");
ok(eq(ASF).lista[0].veredito === "NAO_CONFORME" && eq(ASF).lista[0].numero_os === "400", "dentro da equipe, os erros vêm primeiro");
ok(rel.ranking.reduce((n, e) => n + e.servicos, 0) === t.servicos && t.servicos === 14, "a soma das equipes fecha com o total (14 serviços)");
ok(rel.ranking.reduce((n, e) => n + e.fotosC + e.fotosNC, 0) === t.fotos, "a soma das fotos fecha com o total");
ok(t.conformes === 10 && t.naoConformes === 4 && Math.abs(t.pct - 10/14) < 1e-9, "10 conformes, 4 não: 71%");

console.log("\n5. o documento do PDF");
const urls = Object.fromEntries(caminhosDoRelatorio(rel).map(c => [c, "https://x.test/" + c]));
const html = htmlRelatorioAnalise(rel, { urls, quem: "Bryan", agora: new Date(2026, 11, 15, 12, 0) });
ok(caminhosDoRelatorio(rel).length === 17, "pede link só das 17 fotos avaliadas");
ok(caminhosDoRelatorio(rel).filter(c => c.startsWith("min/")).length === 16, "usa a miniatura; sem ela, a original (1 caso)");
ok((html.match(/<img /g) || []).length === 17, "17 fotos no documento");
ok((html.match(/class="equipe"/g) || []).length === 6 && ordem.every(n => html.includes(n.replace(/&/g, "&amp;"))), "uma seção por equipe, as 6");
ok(html.includes("Borda &lt;b&gt;torta&lt;/b&gt; &amp; quebrada") && !html.includes("<b>torta</b>"), "a observação vai inteira e sem virar código da página");
ok(html.includes("19/11/2026") && html.includes("julgado por Bryan"), "o dia e quem julgou no topo");
ok(html.includes("1 marcada como “não serve”") && html.includes("1 ainda sem julgamento"), "diz o que ficou de fora");
ok(html.includes("outro julgou") && html.includes("Google Fotos"), "marca a foto julgada por outro e a que veio do álbum");
{ // a mesma frase nas duas fotos do serviço: uma vez em cima, sem legenda repetida
  const f1 = { id: 1, numero_os: "1", tse: "REPOSIÇÃO DE ASFALTO", equipe: ASF, arquivo: "a.jpg", caminho: "a", tirada_em: "10:00:00" };
  const f2 = { ...f1, id: 2, arquivo: "b.jpg", caminho: "b", tirada_em: "10:01:00" }, f3 = { ...f1, id: 3, numero_os: "2", arquivo: "c.jpg", caminho: "c" };
  const v = (id, o) => ({ foto_id: id, veredito: "CONFORME", superficie: "LEITO", observacao: o, julgado_por: EU, julgado_em: "x" });
  const h = htmlRelatorioAnalise(montarRelatorioAnalise({ pedido, fotos: [f1, f2, f3], vereditos: [v(1, "utilizou serra clipper"), v(2, "utilizou serra clipper"), v(3, "foto única")], uid: EU }), { urls: {} });
  ok((h.match(/utilizou serra clipper/g) || []).length === 1 && h.includes('<div class="obs">utilizou serra clipper</div>'), "observação igual em todas as fotos do serviço aparece UMA vez, em cima");
  ok(h.includes("<figcaption>foto única</figcaption>"), "serviço de uma foto só mantém a legenda na foto"); }
{ const sem = htmlRelatorioAnalise(rel, { urls: {}, quem: "Bryan" });
  ok((sem.match(/class="semimg"/g) || []).length === 17, "sem link, a moldura diz 'sem imagem' em vez de sumir"); }

console.log("\n6. a planilha");
{ const blob = await gerarPlanilhaAnalise(rel, { quem: "Bryan" });
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  ok(wb.worksheets.map(w => w.name).join(",") === "Resumo,Ranking,Serviços,Fotos", "quatro abas: " + wb.worksheets.map(w => w.name).join(", "));
  const rk = wb.getWorksheet("Ranking");
  ok(rk.rowCount === 7 && rk.getRow(2).getCell(2).value === PROG && rk.getRow(2).getCell(1).value === 1, "ranking: 6 equipes, a primeira é a de 3/3");
  ok(rk.getRow(5).getCell(6).value === 0.8 && rk.getRow(5).getCell(6).numFmt === "0%", "o % é número (0,8) com formato de porcentagem");
  const se = wb.getWorksheet("Serviços"), fo = wb.getWorksheet("Fotos");
  ok(se.rowCount === 15 && fo.rowCount === 18, "14 serviços e 17 fotos, uma linha cada");
  const linhaObs = []; se.eachRow((r, i) => { if (i > 1) linhaObs.push(String(r.getCell(11).value || "")); });
  ok(linhaObs.some(o => o.includes("Borda <b>torta</b> & quebrada")), "a observação vai inteira para a planilha");
  let c = 0, n = 0; fo.eachRow((r, i) => { if (i > 1) { r.getCell(5).value === "Conforme" ? c++ : n++; } });
  ok(c === t.fotosC && n === t.fotosNC, "as fotos da planilha fecham com o total do PDF"); }

console.log("\n7. pedido sem nada avaliado");
{ const r0 = montarRelatorioAnalise({ pedido, fotos: [a1], vereditos: vereditos.filter(v => v.foto_id === a1.id), uid: EU });
  ok(r0.totais.servicos === 0 && r0.ranking.length === 0 && r0.totais.pct === 0, "zero serviço, ranking vazio, sem divisão por zero"); }

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
