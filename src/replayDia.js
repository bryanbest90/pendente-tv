/* ══════════════════════════════════════════════════════════
   REPLAY DO DIA — a conta                              (29/12/2026)

   (Bryan, depois de ver a demonstração: "pode colocar as outras duas
   modificações" — o Replay do dia e o Modo TV.)

   O dia inteiro em um minuto: cada baixa do relatório de execuções
   aparece no mapa na hora em que foi dada. Aqui fica só a conta — o
   que é cada baixa, onde ela cai, e o que já tinha acontecido até um
   certo minuto. O desenho é do src/telas/Replay.jsx.

   CADA LINHA É UMA PASSAGEM (OS, serviço, dia), como na busca nos
   executados: entra a que executou, a que não executou e a que só
   passou (FIM DO DIA, CONTINUA, IMÓVEL FECHADO — volta outro dia).
   Por isso os números daqui podem diferir por pouco dos da Produção,
   que conta só o que encerrou a OS.

   A HORA é a do GEOCALL, lida pelo TEXTO (o banco a guarda com +00:00,
   mas o relógio gravado já é o de São Paulo). Baixa sem hora entra no
   FIM do dia, para a conta fechar, e a tela diz quantas são. "Sem
   hora" é também a meia-noite em ponto (data sem hora) e as 23:59:
   medido no relatório de 19/11/2026, as 67 baixas das 23:59 eram
   TODAS passagens que o sistema fecha sozinho (55 FIM DO DIA, 9
   CONTINUA, 3 IMÓVEL FECHADO) — não é hora de ninguém na rua, e
   esticava o relógio até a meia-noite com cinco horas vazias.

   "EQUIPE ATIVA" = deu baixa nos últimos 75 minutos. Não é "na rua":
   a `execucao` não guarda se a baixa foi dada no celular, e quem
   encerra duplicidade no escritório (30 de uma vez às 07:01, no mesmo
   dia) entra na conta.

   O PONTO vem da NOSSA base, nunca da coordenada do GEOCALL:
     1. o imóvel — a `ligacao`, pelo PDE (sql/replay_pontos.sql);
     2. a rua — a `coord_rua`, pelo endereço, com o setor da OS para
        separar ruas de mesmo nome (`acharCoord`, do núcleo).
   Sem ponto a baixa NÃO some: conta nos números e aparece na lista;
   só não é desenhada. Pino errado é pior que pino nenhum.

   Roda sozinho:  node scripts/teste_replay.mjs
   ══════════════════════════════════════════════════════════ */

// Códigos que NÃO encerram a OS: a equipe passou e volta outro dia.
export const NAO_MATA = new Set(["FJL", "901200", "902900"]);
export const TIPO = { EXECUTADO: 0, NAO_EXECUTADO: 1, PASSAGEM: 2 };

/* UTM SIRGAS 2000 zona 23S (EPSG:31983) → latitude/longitude. A mesma
   conta do robô de vistoria (robo-vistoria/utm.js, conferida contra o
   pyproj: erro abaixo de 1 cm). */
const EL_A = 6378137.0, EL_F = 1 / 298.257222101, K0 = 0.9996, FE = 500000, FN = 10000000, LON0 = -45;
export function utm23sParaLatLon(x, y) {
  x = Number(x); y = Number(y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const e2 = EL_F * (2 - EL_F), ep2 = e2 / (1 - e2);
  const mu = ((y - FN) / K0) / (EL_A * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const fi = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(fi), c = Math.cos(fi), t = Math.tan(fi), C1 = ep2 * c * c, T1 = t * t;
  const N1 = EL_A / Math.sqrt(1 - e2 * s * s), R1 = EL_A * (1 - e2) / Math.pow(1 - e2 * s * s, 1.5), D = (x - FE) / (N1 * K0);
  const lat = fi - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return { lat: lat * 180 / Math.PI, lon: LON0 + lon * 180 / Math.PI };
}
// Fora da região do polo é x/y trocado ou lixo.
export const naRegiao = p => !!p && p.lat > -24.2 && p.lat < -23.3 && p.lon > -47.2 && p.lon < -46.3;

// lat/lon → o desenho dos setores (a mesma conta dos pinos do Mapa).
export const projetarNoDesenho = (lat, lon, PROJ) => [PROJ.s * PROJ.K * (lon - PROJ.lonA), -PROJ.s * (lat - PROJ.latA)];

/* A hora da baixa, em minutos do dia. Lida do TEXTO ("2026-11-19T09:41:00+00:00"
   é 09:41 em São Paulo). Meia-noite em ponto e 23:59 não são hora: null. */
export function minutoDe(txt) {
  const m = /[T ](\d{2}):(\d{2})/.exec(String(txt ?? ""));
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return min === 0 || min >= 1439 ? null : min;
}

// "RUA X, 123 - FUNDOS" → { rua: "RUA X", numero: "123" }
export function partirEndereco(logradouro) {
  const s = String(logradouro ?? ""), i = s.indexOf(",");
  if (i < 0) return { rua: s.trim(), numero: "" };
  return { rua: s.slice(0, i).trim(), numero: (/^\s*(\d+)/.exec(s.slice(i + 1)) || [, ""])[1] };
}

// "JOSE CARLOS SOARES BARBOSA" → "JOSE BARBOSA". Nome de login ("SAN INT - VAZAMENTO - X") fica como está.
export function nomeCurto(n) {
  const s = String(n ?? "").trim(); if (!s || /[-–/]/.test(s)) return s;
  const p = s.split(/\s+/); return p.length > 2 ? p[0] + " " + p[p.length - 1] : s;
}

/* Quem dá o ponto de uma linha. `porOS` é a resposta da replay_pontos
   (Map: OS → {x, y, sf}); `acharCoord` é a busca por rua do núcleo.
   Devolve { x, y, fonte } no desenho, ou null. */
export function fazerPontoDe({ porOS, acharCoord, PROJ, caixa }) {
  const cabe = ([x, y]) => Number.isFinite(x) && Number.isFinite(y)
    && (!caixa || (x >= -caixa[0] * 0.05 && x <= caixa[0] * 1.05 && y >= -caixa[1] * 0.05 && y <= caixa[1] * 1.05));
  return linha => {
    const p = porOS?.get(String(linha.numero_os ?? "").trim());
    if (p && p.x != null && p.y != null) {
      const ll = utm23sParaLatLon(p.x, p.y);
      if (naRegiao(ll)) { const xy = projetarNoDesenho(ll.lat, ll.lon, PROJ); if (cabe(xy)) return { x: xy[0], y: xy[1], fonte: "imovel" }; }
    }
    if (!acharCoord) return null;
    const { rua, numero } = partirEndereco(linha.logradouro);
    if (!rua) return null;
    const sf = p?.sf ?? null;
    const c = acharCoord(rua, numero, sf);
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) return null;
    // O meio da rua pelo mapa (osm) só vale com o setor na mão e em rua curta:
    // sem o setor, pode ser outra rua com o mesmo nome.
    if (c.tipo === "osm" && (c.longa || sf == null)) return null;
    if (!naRegiao({ lat: c.lat, lon: c.lon })) return null;
    const xy = projetarNoDesenho(c.lat, c.lon, PROJ);
    return cabe(xy) ? { x: xy[0], y: xy[1], fonte: "rua" } : null;
  };
}

/* Monta o dia. `linhas` = as linhas da `execucao` daquele dia;
   `atc` = a unidade (null = todas as que vieram). */
export function montarReplay({ linhas, pontoDe, atc = null, atcs = null }) {
  const equipes = [], idx = new Map(), ev = [];
  const st = { total: 0, comPonto: 0, peloImovel: 0, pelaRua: 0, semPonto: 0, semHora: 0 };
  const eqDe = nome => { const n = String(nome ?? "").trim() || "(sem equipe)";
    if (!idx.has(n)) { idx.set(n, equipes.length); equipes.push(n); } return idx.get(n); };
  for (const r of linhas || []) {
    const a = Number(r.atc);
    if (atc != null ? a !== Number(atc) : (atcs && !atcs.includes(a))) continue;
    const tipo = r.executado === true ? TIPO.EXECUTADO : NAO_MATA.has(String(r.cod_resultado ?? "").trim()) ? TIPO.PASSAGEM : TIPO.NAO_EXECUTADO;
    const pt = pontoDe ? pontoDe(r) : null;
    st.total++;
    if (pt) { st.comPonto++; if (pt.fonte === "imovel") st.peloImovel++; else st.pelaRua++; } else st.semPonto++;
    const t = minutoDe(r.data_execucao); if (t == null) st.semHora++;
    ev.push({ t, x: pt ? pt.x : null, y: pt ? pt.y : null, fonte: pt ? pt.fonte : null, tipo, eq: eqDe(r.equipe),
      os: String(r.numero_os ?? ""), tss: String(r.tss ?? "").trim(),
      texto: tipo === TIPO.EXECUTADO ? String(r.tse || r.tss || "").trim() : String(r.resultado || "não executado").trim(),
      end: String(r.logradouro ?? "").trim() });
  }
  const comHora = ev.filter(e => e.t != null).map(e => e.t);
  const t0 = comHora.length ? Math.max(0, Math.floor((Math.min(...comHora) - 20) / 30) * 30) : 420;
  const t1 = comHora.length ? Math.min(1439, Math.max(...comHora) + 15) : 1080;
  for (const e of ev) if (e.t == null) { e.t = t1; e.semHora = true; }
  ev.sort((a, b) => a.t - b.t || (a.os < b.os ? -1 : a.os > b.os ? 1 : 0) || (a.tss < b.tss ? -1 : a.tss > b.tss ? 1 : 0));
  return { equipes, ev, t0, t1, ...st };
}

/* O que já tinha acontecido até o minuto `t`. "Ativa" = equipe que
   deu baixa nos últimos `janela` minutos. */
export function estadoEm(rep, t, { janela = 75, top = 8 } = {}) {
  let n = 0, executados = 0, naoExecutados = 0, passagens = 0;
  const porEq = new Map(), ativas = new Set();
  for (const e of rep.ev) {
    if (e.t > t) break; n++;
    if (e.tipo === TIPO.EXECUTADO) { executados++; porEq.set(e.eq, (porEq.get(e.eq) || 0) + 1); }
    else if (e.tipo === TIPO.NAO_EXECUTADO) naoExecutados++; else passagens++;
    if (!e.semHora && t - e.t <= janela) ativas.add(e.eq);
  }
  const ranking = [...porEq.entries()].sort((a, b) => b[1] - a[1] || (rep.equipes[a[0]] < rep.equipes[b[0]] ? -1 : 1))
    .slice(0, top).map(([eq, q]) => ({ eq, nome: rep.equipes[eq], n: q }));
  return { n, executados, naoExecutados, passagens, ativas: ativas.size, equipesComBaixa: porEq.size, ranking };
}

// Quantas baixas em cada fatia do dia, para a régua de baixo.
export function histograma(rep, fatias = 70) {
  const b = new Array(fatias).fill(0), vao = Math.max(1, rep.t1 - rep.t0);
  for (const e of rep.ev) b[Math.min(fatias - 1, Math.max(0, Math.floor((e.t - rep.t0) / vao * fatias)))]++;
  return b;
}

/* O pedaço do desenho que interessa: a caixa em volta dos pontos do
   dia, com folga. Dia espalhado pelo polo inteiro mostra o polo inteiro. */
export function enquadrar(rep, vb, folga = 0.08) {
  const pts = rep.ev.filter(e => e.x != null);
  if (pts.length < 3) return [0, 0, vb[0], vb[1]];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of pts) { x0 = Math.min(x0, e.x); x1 = Math.max(x1, e.x); y0 = Math.min(y0, e.y); y1 = Math.max(y1, e.y); }
  const fx = Math.max((x1 - x0) * folga, 20), fy = Math.max((y1 - y0) * folga, 20);
  x0 -= fx; x1 += fx; y0 -= fy; y1 += fy;
  if ((x1 - x0) * (y1 - y0) > 0.6 * vb[0] * vb[1]) return [0, 0, vb[0], vb[1]];
  return [Math.max(0, x0), Math.max(0, y0), Math.min(vb[0], x1) - Math.max(0, x0), Math.min(vb[1], y1) - Math.max(0, y0)];
}

export const horaDoMinuto = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(Math.floor(m % 60)).padStart(2, "0");
// Uma cor por equipe, espalhada pelo círculo de cores (o ângulo de ouro).
export const corDaEquipe = i => `hsl(${(i * 137.5) % 360} 70% 62%)`;
