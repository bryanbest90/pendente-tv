/* ══════════════════════════════════════════════════════════
   FECHAMENTO DO DIA — o cartão para colar no grupo

   Uma imagem só, com o dia resumido: como a carteira fechou, o que
   entrou e o que saiu, as equipes que mais executaram, onde está o
   fora do prazo e (para quem vê o IDG) o índice do mês até aquele dia.
   (Ideia de 29/12/2026; o Bryan mandou fazer e mostrar antes de
   publicar.)

   NÃO HÁ CONTA NOVA AQUI. Cada número sai de uma fonte que a aba
   Produção já lê, e tem de bater com ela:
     carteira ...... a foto do fim do dia (`v_carteira_foto`)
     movimento ..... a série do gráfico (`producao_dia_serie`)
     equipes ....... o detalhe da produção (`v_producao_detalhe`)
     IDG ........... as linhas da `v_idg_seguro` (só com a caixinha)

   O QUE FALTA VIRA "—", NUNCA ZERO. Dia sem foto não é "carteira 0", e
   dia cujas execuções ainda não chegaram (o robô roda às 00:30) não é
   "0 executados". O cartão diz o que faltou, por extenso.

   Roda sozinho:  node scripts/teste_fechamento.mjs
   ══════════════════════════════════════════════════════════ */
import { indiceDasLinhas } from "./idgPrevisao.js";

export const UNIDADE_DA_SERIE = { geral: null, interlagos: "Interlagos", grajau: "Grajau", embu: "Embu-Guacu" };
export const LARGURA = 1080;

const n = v => Number(v) || 0;
const soma = (arr, k) => arr.reduce((s, r) => s + n(r[k]), 0);
const porChave = (arr, k, campos) => {
  const m = new Map();
  for (const r of arr) {
    const c = String(r[k] ?? "").trim() || "(sem nome)";
    let o = m.get(c); if (!o) { o = { nome: c }; for (const f of campos) o[f] = 0; m.set(c, o); }
    for (const f of campos) o[f] += n(r[f]);
  }
  return [...m.values()];
};

/* O dia montado. `foto` e `serie` são as séries inteiras que a aba já
   tem na memória; `detalhe` são as linhas da produção SÓ daquele dia;
   `idgLinhas` as do mês até o dia (ou null, para quem não vê o IDG). */
export function fechamentoDoDia({ dia, unidade = "geral", atc = null, foto = [], serie = [], detalhe = null, idgLinhas = null }) {
  const u = UNIDADE_DA_SERIE[unidade] ?? null;
  const daU = r => u === null || r.unidade === u;
  const f = (foto || []).filter(daU), s = (serie || []).filter(daU);

  // a carteira no fim do dia, e a diferença para a foto anterior
  const fDia = f.filter(r => r.dia === dia);
  const anterior = [...new Set(f.map(r => r.dia))].filter(d => d < dia).sort().pop() || null;
  const fAnt = anterior ? f.filter(r => r.dia === anterior) : [];
  const carteira = fDia.length ? {
    total: soma(fDia, "total"), noPrazo: soma(fDia, "no_prazo"), fora: soma(fDia, "fora_prazo"), anterior,
    dTotal: anterior ? soma(fDia, "total") - soma(fAnt, "total") : null,
    dFora: anterior ? soma(fDia, "fora_prazo") - soma(fAnt, "fora_prazo") : null,
  } : null;

  // o movimento do dia
  const sDia = s.filter(r => r.dia === dia);
  const movimento = sDia.length ? {
    entraram: soma(sDia, "entraram"), executados: soma(sDia, "executados"),
    naoExecutados: soma(sDia, "nao_executados"), sumiram: soma(sDia, "sumiram"),
  } : null;

  const familiasFora = porChave(fDia, "familia", ["fora_prazo", "total"])
    .filter(x => x.fora_prazo > 0).sort((a, b) => b.fora_prazo - a.fora_prazo || a.nome.localeCompare(b.nome))
    .map(x => ({ nome: x.nome, n: x.fora_prazo, total: x.total }));

  // as equipes: o que cada uma executou (a mesma conta do painel da Produção)
  let equipes = null, nEquipes = null, execucoes = null;
  if (Array.isArray(detalhe)) {
    const d = detalhe.filter(r => r.dia === dia && (atc === null || Number(r.atc) === atc));
    const e = porChave(d, "equipe", ["qtd"]).sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome));
    equipes = e.map(x => ({ nome: x.nome, n: x.qtd })); nEquipes = e.length; execucoes = soma(d, "qtd");
  }

  // o IDG do mês até o dia
  let idg = null;
  if (Array.isArray(idgLinhas)) {
    const ate = dia + "T23:59", de = dia.slice(0, 8) + "01T00:00";
    const L = idgLinhas.filter(r => (atc === null || Number(r.atc) === atc) && r.no_espelho !== false)
      .filter(r => { const q = String(r.data_execucao || "").slice(0, 16); return q >= de && q <= ate; });
    const i = indiceDasLinhas(L);
    idg = { media: i.media, frentes: i.frentes, completo: i.completo, servicos: L.length };
  }
  return { dia, unidade, carteira, movimento, familiasFora, equipes, nEquipes, execucoes, idg };
}

/* O dia que o cartão abre mostrando: o último ANTES de hoje que tem
   movimento na série. Hoje não serve — as execuções de hoje só chegam
   de madrugada, e o cartão sairia com "0 executados". */
export function ultimoDiaFechado(serie, hojeISO) {
  const dias = [...new Set((serie || []).filter(r => n(r.executados) + n(r.nao_executados) > 0).map(r => r.dia))].filter(d => d < hojeISO).sort();
  return dias.pop() || null;
}

/* ── o desenho ──────────────────────────────────────────── */
const SEM = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function dataPorExtenso(iso) {
  const [a, m, d] = String(iso).split("-").map(Number);
  const dt = new Date(a, m - 1, d);
  return `${SEM[dt.getDay()]}, ${d} de ${MES[m - 1]} de ${a}`;
}
const diaCurto = iso => { const p = String(iso || "").split("-"); return p.length === 3 ? `${p[2]}/${p[1]}` : ""; };
const E = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const mil = v => (v === null || v === undefined) ? "—" : Number(v).toLocaleString("pt-BR");
const pct1 = v => v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",") + "%";
const corta = (t, max) => { const s = String(t || ""); return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s; };
const NOME_UNIDADE = { geral: "Geral", interlagos: "Interlagos", grajau: "Grajaú", embu: "Embu-Guaçu" };
const NOME_FRENTE = { ISAPa: "Água", ISAPe: "Esgoto", ISAPr: "Reposição" };

const K = { bg: "#0b1220", card: "#131c2e", borda: "#22304a", texto: "#e8eef8", fraco: "#93a4bd", apagado: "#64748b",
  azul: "#4aa8ff", verde: "#34d399", vermelho: "#ff7a7a", ambar: "#fbbf24" };
const FONTE = "'Segoe UI', system-ui, -apple-system, Roboto, 'Helvetica Neue', Arial, sans-serif";

/* O cartão, em SVG. É texto: o site o mostra numa <img> e o transforma
   em PNG num canvas (ver `svgParaPng`, na tela). Altura variável — sem
   o IDG o cartão fica mais curto, em vez de ter um buraco. */
export function cartaoSVG(m, { geradoEm = new Date() } = {}) {
  const W = LARGURA, P = 56, IW = W - 2 * P;
  const out = []; let y = P;
  const txt = (x, yy, s, { t = 24, cor = K.texto, peso = 400, ancora = "start", esp = 0 } = {}) =>
    out.push(`<text x="${x}" y="${yy}" font-size="${t}" fill="${cor}" font-weight="${peso}" text-anchor="${ancora}"${esp ? ` letter-spacing="${esp}"` : ""}>${E(s)}</text>`);
  const caixa = (x, yy, w, h, cor = K.card) => out.push(`<rect x="${x}" y="${yy}" width="${w}" height="${h}" rx="18" fill="${cor}" stroke="${K.borda}"/>`);

  // cabeçalho
  out.push(`<g transform="translate(${P},${y}) scale(0.085)"><rect width="512" height="512" rx="112" fill="#0f2a47"/><path d="M256 84 C196 176 142 244 142 316 a114 114 0 0 0 228 0 C370 244 316 176 256 84 Z" fill="${K.azul}"/></g>`);
  txt(P + 60, y + 34, "Fechamento do dia", { t: 40, peso: 700 });
  const un = NOME_UNIDADE[m.unidade] || m.unidade;
  out.push(`<rect x="${W - P - 20 - un.length * 13}" y="${y + 2}" width="${20 + un.length * 13}" height="40" rx="20" fill="#16263f" stroke="${K.borda}"/>`);
  txt(W - P - 10 - un.length * 6.5, y + 30, un, { t: 22, cor: K.azul, peso: 600, ancora: "middle" });
  y += 78; txt(P, y, dataPorExtenso(m.dia), { t: 25, cor: K.fraco }); y += 34;

  // a carteira
  const secao = t => { txt(P, y + 18, t, { t: 17, cor: K.apagado, peso: 600, esp: 2.2 }); y += 34; };
  const delta = (d, ruimSeSobe) => {
    if (d === null || d === undefined) return null;
    if (d === 0) return { s: "igual à foto anterior", cor: K.apagado };
    const sobe = d > 0;
    return { s: `${sobe ? "▲" : "▼"} ${mil(Math.abs(d))} desde ${diaCurto(m.carteira.anterior)}`, cor: ruimSeSobe === null ? K.fraco : (sobe === ruimSeSobe ? K.vermelho : K.verde) };
  };
  secao("COMO A CARTEIRA FECHOU");
  { const w = (IW - 40) / 3, h = 176, c = m.carteira;
    const blocos = [["Total", c?.total, K.azul, c ? delta(c.dTotal, null) : null], ["No prazo", c?.noPrazo, K.verde, null], ["Fora do prazo", c?.fora, K.vermelho, c ? delta(c.dFora, true) : null]];
    blocos.forEach(([rot, v, cor, d], i) => { const x = P + i * (w + 20);
      caixa(x, y, w, h); txt(x + 24, y + 40, rot, { t: 21, cor: K.fraco });
      txt(x + 24, y + 112, mil(v), { t: 74, cor: c ? cor : K.apagado, peso: 700 });
      if (d) txt(x + 24, y + 150, d.s, { t: 19, cor: d.cor });
      else if (i === 1 && c && c.total > 0) txt(x + 24, y + 150, pct1(100 * c.noPrazo / c.total) + " da carteira", { t: 19, cor: K.fraco });
    });
    y += h;
    if (!c) { y += 30; txt(P, y, "Não há foto da carteira neste dia.", { t: 19, cor: K.ambar }); }
    y += 36; }

  // o movimento
  secao("O QUE ACONTECEU NO DIA");
  { const w = (IW - 60) / 4, h = 138, v = m.movimento;
    const blocos = [["Entraram", v?.entraram, K.azul], ["Executados", v?.executados, K.verde], ["Não executados", v?.naoExecutados, K.ambar], ["Saíram sem baixa", v?.sumiram, K.fraco]];
    blocos.forEach(([rot, val, cor], i) => { const x = P + i * (w + 20);
      caixa(x, y, w, h); txt(x + 20, y + 38, rot, { t: 19, cor: K.fraco });
      txt(x + 20, y + 104, mil(val), { t: 58, cor: v ? cor : K.apagado, peso: 700 }); });
    y += h;
    if (!v) { y += 30; txt(P, y, "Os números de movimento deste dia não estão disponíveis.", { t: 19, cor: K.ambar }); }
    y += 36; }

  // duas listas lado a lado
  { const w = (IW - 20) / 2, linhas = 5, h = 92 + linhas * 54;
    const lista = (x, titulo, sub, itens, cor, vazio) => {
      caixa(x, y, w, h); txt(x + 24, y + 42, titulo, { t: 22, peso: 600 });
      if (sub) txt(x + 24, y + 68, sub, { t: 16, cor: K.apagado });
      if (!itens || !itens.length) { txt(x + 24, y + 130, vazio, { t: 19, cor: K.apagado }); return; }
      const max = Math.max(1, ...itens.map(i => i.n));
      itens.slice(0, linhas).forEach((it, i) => { const yy = y + 100 + i * 54;
        txt(x + 24, yy + 16, corta(it.nome, 31), { t: 18.5, cor: K.texto });
        txt(x + w - 24, yy + 16, mil(it.n), { t: 22, cor, peso: 700, ancora: "end" });
        out.push(`<rect x="${x + 24}" y="${yy + 26}" width="${w - 48}" height="7" rx="3.5" fill="#1b2940"/>`);
        out.push(`<rect x="${x + 24}" y="${yy + 26}" width="${Math.max(6, (w - 48) * it.n / max).toFixed(1)}" height="7" rx="3.5" fill="${cor}"/>`); });
    };
    lista(P, "Equipes que mais executaram", m.equipes ? `${mil(m.execucoes)} execuções de ${mil(m.nEquipes)} equipes` : "", m.equipes, K.verde,
      m.equipes ? "Nenhuma execução neste dia." : "Não consegui ler as equipes.");
    lista(P + w + 20, "Onde está o fora do prazo", m.carteira ? "serviços vencidos na carteira, por família" : "", m.familiasFora, K.vermelho,
      m.carteira ? "Nenhum serviço fora do prazo." : "Sem a foto da carteira.");
    y += h + 36; }

  // o IDG do mês (só para quem vê)
  if (m.idg) {
    const h = 168; caixa(P, y, IW, h, "#101a2c");
    txt(P + 28, y + 44, `IDG do mês até ${diaCurto(m.dia)}`, { t: 22, cor: K.fraco });
    txt(P + 28, y + 124, pct1(m.idg.media), { t: 78, peso: 700, cor: m.idg.media === null ? K.apagado : K.texto });
    const x0 = P + 380, w = (IW - 380 - 28) / 3;
    m.idg.frentes.forEach((f, i) => { const x = x0 + i * w;
      txt(x, y + 62, NOME_FRENTE[f.id] || f.id, { t: 19, cor: K.fraco });
      txt(x, y + 106, pct1(f.pct), { t: 36, peso: 700, cor: f.pct === null ? K.apagado : K.azul });
      txt(x, y + 136, f.pct === null ? "sem serviço" : `${mil(f.dentro)} de ${mil(f.dentro + f.fora)}`, { t: 16, cor: K.apagado }); });
    y += h + 36;
  }

  const g = geradoEm, p2 = v => String(v).padStart(2, "0");
  txt(P, y + 6, `Pendente TV · gerado em ${p2(g.getDate())}/${p2(g.getMonth() + 1)}/${g.getFullYear()} às ${p2(g.getHours())}:${p2(g.getMinutes())}`, { t: 17, cor: K.apagado });
  const H = y + 6 + P - 16;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONTE}"><rect width="${W}" height="${H}" fill="${K.bg}"/>${out.join("")}</svg>`, largura: W, altura: H };
}
