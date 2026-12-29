/* ══════════════════════════════════════════════════════════
   DOSSIÊ DA RUA — o documento para levar à Sabesp      (29/12/2026)

   A aba Reincidências mostra as ruas que mais pedem vazamento, e a
   planilha é o que ia para a Sabesp. Isto é a mesma rua aberta, em
   papel: uma ou duas folhas A4 que dizem, com os números e um desenho,
   por que reparar ali não está compensando.

   NÃO HÁ CONTA NOVA. Tudo sai da `linha` do ranking e do
   `detalheDaRua` (src/reincidencias.js) — o dossiê tem de dizer os
   mesmos números da tela, com o mesmo filtro. O que é daqui é só o
   desenho: a "régua da rua" (cada reparo no número de porta dele) e o
   texto.

   O TEXTO SÓ AFIRMA O QUE O DADO DIZ: quantos pedidos, quantos reparos,
   onde e quando. Quem conclui que compensa trocar a rede é quem lê —
   o documento não escreve isso por conta própria.

   Fica de fora, de propósito: nome e telefone de cliente (não temos
   nem queremos aqui) e fotos (a OS de vazamento nem sempre tem).

   Roda sozinho:  node scripts/teste_dossie.mjs
   ══════════════════════════════════════════════════════════ */
import { dataBR, mesBR, DESFECHOS, JANELA_TRECHO } from "./reincidencias.js";

const E = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const mil = v => Number(v || 0).toLocaleString("pt-BR");
const pl = (n, um, muitos) => `${mil(n)} ${n === 1 ? um : muitos}`;
const MAX_REPETIRAM = 10;
export const LIMITE_LISTA = 70;      // reparos listados; o resto fica na planilha
const COR = { rede: "#c62828", ramal: "#ef8f00", outro: "#6b7280", sem: "#b8c0cc", agua: "#1976d2", trecho: "#fdecea" };
const corDe = d => d === 0 ? COR.rede : d === 1 ? COR.ramal : COR.outro;

/* A frase de abertura. Só fatos, na ordem em que pesam. */
export function fraseDaRua(linha, d) {
  const p = [];
  const m0 = d.meses[0]?.mes, m1 = d.meses[d.meses.length - 1]?.mes;
  const per = m0 && m1 ? (m0 === m1 ? `Em ${mesBR(m0)}` : `De ${mesBR(m0)} a ${mesBR(m1)}`) : "No período";
  const tipos = [linha.agua ? `${mil(linha.agua)} de água` : "", linha.esgoto ? `${mil(linha.esgoto)} de esgoto` : ""].filter(Boolean).join(" e ");
  p.push(`${per}, esta rua teve <b>${pl(linha.pedidos, "pedido", "pedidos")} de vazamento</b>${tipos ? ` (${tipos})` : ""}.`);
  if (linha.reparos > 0) {
    const onde = [linha.rede ? `${mil(linha.rede)} na rede` : "", linha.ramal ? `${mil(linha.ramal)} no ramal` : "", linha.outro ? `${mil(linha.outro)} de outro tipo` : ""].filter(Boolean).join(", ");
    p.push(`Em <b>${mil(linha.reparos)}</b> ${linha.reparos === 1 ? "deles a equipe executou um reparo" : "deles a equipe executou reparo"} — ${onde}.`);
  } else p.push("Nenhum deles terminou com reparo executado.");
  if (d.trecho) p.push(`<b>${mil(d.trecho.n)} reparos</b> estão entre o nº ${mil(d.trecho.de)} e o nº ${mil(d.trecho.ate)}.`);
  if (linha.repetiram > 0) p.push(`${pl(linha.repetiram, "imóvel pediu", "imóveis pediram")} mais de uma vez.`);
  return p.join(" ");
}

/* A RÉGUA DA RUA: o eixo é o número da porta; em cima, um quadradinho
   por reparo (vermelho na rede, laranja no ramal); embaixo, um risco
   por pedido que terminou sem execução. A faixa rosada é o trecho com
   mais reparos. Devolve null quando não há dois números diferentes —
   régua de um ponto só não mostra nada. */
export function reguaDaRua(lista, trecho, { largura = 700 } = {}) {
  const com = lista.filter(o => o.numero > 0);
  if (!com.length) return null;
  const min = Math.min(...com.map(o => o.numero)), max = Math.max(...com.map(o => o.numero));
  if (max === min) return null;
  const COL = 7, ML = 8, W = largura - 2 * ML, nCol = Math.floor(W / COL);
  const colDe = n => Math.min(nCol - 1, Math.floor((n - min) / (max - min) * (nCol - 1) + 0.5));
  const xDe = n => ML + (n - min) / (max - min) * (nCol - 1) * COL + COL / 2;
  const cols = Array.from({ length: nCol }, () => ({ rep: [], sem: 0 }));
  for (const o of com) { const c = cols[colDe(o.numero)]; if (o.desfecho === 3) c.sem++; else c.rep.push(o.desfecho); }
  const maxRep = Math.max(1, ...cols.map(c => c.rep.length)), maxSem = Math.max(1, ...cols.map(c => c.sem));
  // a altura acompanha a maior pilha: rua de poucos reparos não ganha um quadro vazio
  const ALT = Math.max(44, Math.min(120, maxRep * 8)), u = Math.min(8, ALT / maxRep), us = Math.min(4, 34 / maxSem), TOPO = 26, eixo = TOPO + ALT + 4;
  const s = [];
  if (trecho) {
    const x0 = xDe(trecho.de) - COL / 2 - 2, x1 = xDe(trecho.ate) + COL / 2 + 2;
    s.push(`<rect x="${x0.toFixed(1)}" y="${TOPO - 6}" width="${(x1 - x0).toFixed(1)}" height="${ALT + 10}" rx="4" fill="${COR.trecho}" stroke="${COR.rede}" stroke-width="0.8" stroke-dasharray="3 2"/>`);
    const meio = Math.max(110, Math.min(largura - 110, (x0 + x1) / 2));
    s.push(`<text x="${meio.toFixed(1)}" y="13" text-anchor="middle" font-size="11.5" font-weight="700" fill="${COR.rede}">${mil(trecho.n)} reparos do nº ${mil(trecho.de)} ao nº ${mil(trecho.ate)}</text>`);
  }
  cols.forEach((c, i) => {
    const x = ML + i * COL;
    [...c.rep].sort((a, b) => a - b).forEach((dsf, k) =>
      s.push(`<rect x="${(x + 1).toFixed(1)}" y="${(eixo - 4 - (k + 1) * u + 1).toFixed(1)}" width="${COL - 2}" height="${Math.max(1, u - 1).toFixed(1)}" rx="1" fill="${corDe(dsf)}"/>`));
    if (c.sem) s.push(`<rect x="${(x + 2.5).toFixed(1)}" y="${eixo + 3}" width="${COL - 5}" height="${(c.sem * us).toFixed(1)}" fill="${COR.sem}"/>`);
  });
  s.push(`<line x1="${ML}" y1="${eixo}" x2="${largura - ML}" y2="${eixo}" stroke="#374151" stroke-width="1.2"/>`);
  const marcas = new Map([[min, "start"], [max, "end"]]);
  for (const [n, a] of marcas) s.push(`<text x="${a === "start" ? ML : largura - ML}" y="${eixo + 52}" text-anchor="${a}" font-size="10.5" fill="#374151">nº ${mil(n)}</text>`);
  const H = eixo + 58;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largura} ${H}" width="100%" style="display:block" font-family="inherit">${s.join("")}</svg>`,
    min, max, colunas: nCol, maiorPilha: maxRep, numerados: com.length };
}

/* As barras mês a mês: reparos (rede, ramal, outro) e, por cima, em
   cinza, os pedidos que terminaram sem execução. Os meses do detalhe
   só trazem água/esgoto/reparos, então rede e ramal são contados aqui
   da lista — pelo MÊS DO PEDIDO, como o detalhe. */
function barrasPorMes(d, { largura = 700 } = {}) {
  const ms = d.meses; if (!ms.length) return "";
  const cont = new Map(ms.map(m => [m.mes, [0, 0, 0, 0]]));
  for (const o of d.lista) { const c = cont.get(Math.floor(o.dia / 100)); if (c) c[o.desfecho]++; }
  const max = Math.max(1, ...ms.map(m => m.agua + m.esgoto));
  const ALT = 96, TOPO = 14, passo = largura / ms.length, w = Math.min(30, passo - 4), s = [];
  ms.forEach((m, i) => {
    const x = i * passo + (passo - w) / 2, c = cont.get(m.mes), tot = m.agua + m.esgoto; let y = TOPO + ALT;
    [[c[0], COR.rede], [c[1], COR.ramal], [c[2], COR.outro], [c[3], COR.sem]].forEach(([n, cor]) => {
      if (!n) return; const h = ALT * n / max; y -= h;
      s.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${cor}"/>`); });
    if (tot) s.push(`<text x="${(x + w / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#374151">${tot}</text>`);
    s.push(`<text x="${(x + w / 2).toFixed(1)}" y="${TOPO + ALT + 13}" text-anchor="middle" font-size="9" fill="#6b7280">${String(m.mes).slice(4)}/${String(m.mes).slice(2, 4)}</text>`);
  });
  s.push(`<line x1="0" y1="${TOPO + ALT}" x2="${largura}" y2="${TOPO + ALT}" stroke="#9ca3af" stroke-width="1"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largura} ${TOPO + ALT + 18}" width="100%" style="display:block" font-family="inherit">${s.join("")}</svg>`;
}

const CSS = `
*{box-sizing:border-box} html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#e5e7eb;color:#111827;font-family:'Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif;font-size:12px;line-height:1.45}
.folha{background:#fff;width:210mm;min-height:297mm;margin:12px auto;padding:15mm 15mm 13mm;box-shadow:0 2px 14px rgba(0,0,0,.18)}
.topo{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2.5px solid #0f2a47;padding-bottom:9px}
.selo{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:#1976d2;font-weight:700}
h1{font-size:25px;margin:3px 0 2px;line-height:1.15;color:#0f2a47} .sub{color:#4b5563;font-size:12px}
.dir{text-align:right;color:#4b5563;font-size:11px;white-space:nowrap}
.frase{font-size:14px;line-height:1.55;margin:14px 0 12px;color:#1f2937} .frase b{color:#0f2a47}
.nums{display:flex;gap:8px;margin:0 0 6px} .num{flex:1;border:1px solid #d1d5db;border-radius:8px;padding:8px 10px}
.num .r{font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:.06em;font-weight:600}
.num .n{font-size:24px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums} .num .s{font-size:10.5px;color:#6b7280}
h2{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#0f2a47;margin:18px 0 6px;border-bottom:1px solid #e5e7eb;padding-bottom:3px}
.leg{font-size:10.5px;color:#4b5563;margin-top:4px} .leg i{display:inline-block;width:9px;height:9px;border-radius:2px;margin:0 4px 0 10px;vertical-align:-1px} .leg i:first-child{margin-left:0}
table{width:100%;border-collapse:collapse;font-size:11px} th{text-align:left;font-size:9.5px;text-transform:uppercase;letter-spacing:.06em;color:#6b7280;border-bottom:1.5px solid #9ca3af;padding:4px 6px}
td{padding:3.5px 6px;border-bottom:1px solid #e5e7eb;vertical-align:top} td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr{break-inside:avoid} .pt{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:0}
.nota{font-size:10.5px;color:#4b5563;margin-top:5px} .aviso{font-size:11px;color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 9px;margin-top:8px}
.pe{margin-top:16px;border-top:1px solid #d1d5db;padding-top:7px;font-size:10px;color:#6b7280;line-height:1.5}
h2{break-after:avoid}
@page{size:A4;margin:14mm 15mm 13mm} @media print{body{background:#fff}.folha{margin:0;padding:0;box-shadow:none;width:auto;min-height:0}}
`;

/* O documento inteiro. `linha` é a do ranking, `d` o detalheDaRua,
   `rotulo` o filtro escrito por extenso (o mesmo da tela), `quem` o
   nome de quem gera. `imprimir` chama a impressão ao abrir. */
export function htmlDossieDaRua({ linha, d, rotulo = "", quem = "", agora = new Date(), imprimir = true, pacoteDe = "" }) {
  const p2 = v => String(v).padStart(2, "0");
  const hoje = `${p2(agora.getDate())}/${p2(agora.getMonth() + 1)}/${agora.getFullYear()}`;
  const bairros = d.bairros.map(b => b.nome).filter(n => n && n !== "(sem bairro)").slice(0, 4).join(", ");
  const regua = reguaDaRua(d.lista, d.trecho);
  const reparos = d.lista.filter(o => o.desfecho !== 3).sort((a, b) => b.dia - a.dia || (a.numero ?? 1e9) - (b.numero ?? 1e9) || String(a.os).localeCompare(String(b.os)));
  const mostra = reparos.slice(0, LIMITE_LISTA);
  const meses = d.meses.length || 1;
  const porMes = linha.reparos / meses;
  const num = (r, n, s, cor = "#0f2a47") => `<div class="num"><div class="r">${r}</div><div class="n" style="color:${cor}">${n}</div><div class="s">${s || "&nbsp;"}</div></div>`;
  const leg = `<div class="leg"><i style="background:${COR.rede}"></i>reparo na rede<i style="background:${COR.ramal}"></i>reparo no ramal${linha.outro ? `<i style="background:${COR.outro}"></i>outro serviço executado` : ""}<i style="background:${COR.sem}"></i>pedido que terminou sem execução</div>`;

  const corpo = `
<div class="folha" data-dossie="${E(linha.nome)}">
  <div class="topo">
    <div><div class="selo">Dossiê de reincidência · vazamentos</div>
      <h1>${E(linha.nome)}</h1>
      <div class="sub">${E(linha.mun)}${bairros ? " · " + E(bairros) : ""}${linha.setores?.length ? " · setor " + E(linha.setores.join(", ")) : ""}</div></div>
    <div class="dir">Polo Interlagos<br>${E(rotulo)}<br>gerado em ${hoje}</div>
  </div>

  <p class="frase" data-dossie-frase>${fraseDaRua(linha, d)}</p>

  <div class="nums">
    ${num("Pedidos", mil(linha.pedidos), `${mil(linha.agua)} água · ${mil(linha.esgoto)} esgoto`, COR.agua)}
    ${num("Reparos executados", mil(linha.reparos), `${mil(linha.rede)} na rede · ${mil(linha.ramal)} no ramal`, COR.rede)}
    ${num("Reparos por mês", porMes >= 10 ? mil(Math.round(porMes)) : porMes.toFixed(1).replace(".", ","), `média em ${pl(meses, "mês", "meses")}`)}
    ${num("Imóveis que repetiram", mil(linha.repetiram), `de ${pl(linha.imoveis, "imóvel", "imóveis")} com pedido`, "#b45309")}
  </div>
  ${linha.homonimas > 1 ? `<div class="aviso">Existem ${linha.homonimas} ruas com este nome em ${E(linha.mun)}, em setores que não se encostam. Este dossiê é só da que fica ${linha.setores?.length ? "no setor " + E(linha.setores.join(", ")) : "sem setor informado"}.</div>` : ""}

  <h2>Onde na rua — cada quadradinho é um reparo, no número da porta</h2>
  ${regua ? `<div data-dossie-regua>${regua.svg}</div>${leg}
    <div class="nota">Em cima da linha, os reparos; embaixo, os pedidos sem execução.${d.trecho ? ` A faixa marcada é o trecho de até ${JANELA_TRECHO} números de porta com mais reparos.` : ""}${d.semNumero ? ` ${pl(d.semNumero, "pedido não tem", "pedidos não têm")} número de porta e ${d.semNumero === 1 ? "não aparece" : "não aparecem"} aqui.` : ""}</div>`
    : `<div class="nota" data-dossie-sem-regua>Os pedidos desta rua não trazem número de porta suficiente para desenhar onde ficam.</div>`}

  <h2>Quando — pedidos por mês</h2>
  ${barrasPorMes(d)}
  ${leg}${d.antesDoPeriodo ? `<div class="nota">${pl(d.antesDoPeriodo, "pedido é", "pedidos são")} de antes de ${mesBR(d.meses[0].mes)} e não ${d.antesDoPeriodo === 1 ? "aparece" : "aparecem"} no gráfico.</div>` : ""}

  ${d.repetiram.length ? `<h2>Imóveis que pediram mais de uma vez</h2>
  <table data-dossie-repetiram><thead><tr><th>Nº da porta</th><th>PDE</th><th class="n">Pedidos</th><th class="n">Com reparo</th><th class="n">Último pedido</th></tr></thead><tbody>
  ${d.repetiram.slice(0, MAX_REPETIRAM).map(p => `<tr><td>${p.numero > 0 ? "nº " + mil(p.numero) : "—"}</td><td>${E(p.pde)}</td><td class="n">${p.pedidos}</td><td class="n">${p.reparos}</td><td class="n">${dataBR(p.ultimo)}</td></tr>`).join("")}
  </tbody></table>${d.repetiram.length > MAX_REPETIRAM ? `<div class="nota">…e mais ${pl(d.repetiram.length - MAX_REPETIRAM, "imóvel", "imóveis")}.</div>` : ""}` : ""}

  <h2>Os reparos, um a um — do mais recente para o mais antigo</h2>
  ${mostra.length ? `<table data-dossie-reparos><thead><tr><th class="n">Pedido em</th><th>Nº OS</th><th>Nº da porta</th><th>Serviço pedido</th><th>O que foi feito</th></tr></thead><tbody>
  ${mostra.map(o => `<tr><td class="n">${dataBR(o.dia)}</td><td>${E(o.os)}</td><td>${o.numero > 0 ? mil(o.numero) : "—"}</td><td>${E(o.tss)}</td><td><span class="pt" style="background:${corDe(o.desfecho)}" title="${E(DESFECHOS[o.desfecho])}"></span>${E(o.res)}</td></tr>`).join("")}
  </tbody></table>${reparos.length > mostra.length ? `<div class="nota" data-dossie-corte>Aqui estão os ${mostra.length} mais recentes de ${mil(reparos.length)} reparos. A lista completa, com os pedidos sem execução, está na planilha da aba Reincidências.</div>` : ""}`
    : `<div class="nota">Nenhum pedido desta rua terminou com reparo executado no período.</div>`}

  <div class="pe">
    <b>Como ler.</b> Pedido é cada ordem de serviço de vazamento de água ou de esgoto aberta para um imóvel da rua, datada pela competência. Reparo é o pedido que terminou com execução; rede ou ramal vem do resultado da baixa. Mais da metade dos pedidos termina sem execução (duplicidade, outro serviço, nada no local), por isso os dois números são mostrados separados.<br>
    <b>Fonte.</b> Ordens de serviço do GEOCALL (contrato do Polo Interlagos)${pacoteDe ? ", dados de " + E(pacoteDe) : ""}. ${E(rotulo)}.${quem ? " Elaborado por " + E(quem) + "." : ""}
  </div>
</div>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Dossiê — ${E(linha.nome)}</title><style>${CSS}</style></head><body>${corpo}${imprimir ? `<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})<\/script>` : ""}</body></html>`;
}
