// ============================================================
// ruas_mapa.cjs — as ruas do polo, prontas para o Mapa do site
//
//   node scripts/ruas_mapa.cjs
//
// Lê    scripts/ruas_osm.json   a malha do OpenStreetMap que o
//                               montar_base baixou: ~39 MB, a região
//                               inteira, com todos os pontos
// Grava src/data/ruasMapa.json  só o que o Mapa desenha
//
// O QUE ELE FAZ COM CADA RUA
//   1. fica só com o que está dentro do polo (ou a ~60 m dele — o
//      contorno dos setores foi desenhado à mão, e rua de divisa
//      ficaria de fora por alguns metros);
//   2. passa de latitude/longitude para as coordenadas do desenho,
//      com a MESMA conta que põe os pinos no lugar (PROJ);
//   3. emenda os pedaços: o OpenStreetMap corta a rua a cada
//      esquina, e pedaço de 60 m não tem onde escrever o nome;
//   4. tira os pontos que não mudam o traçado (até ~2 m de desvio).
//
// Rodar de novo só quando a malha for baixada de novo, ou quando o
// src/data/mapaSetores.js mudar. O arquivo que sai VAI para o
// repositório: é dado público (© OpenStreetMap, licença ODbL), e o
// site tem de dar esse crédito no canto do mapa.
// ============================================================
const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");
const F_OSM = path.join(__dirname, "ruas_osm.json");
const F_SET = path.join(RAIZ, "src", "data", "mapaSetores.js");
const F_SAI = path.join(RAIZ, "src", "data", "ruasMapa.json");

// 0 = via grande, 1 = avenida, 2 = rua, 3 = viela/escada/passagem
const CLASSE = {
  motorway: 0, trunk: 0, primary: 0,
  motorway_link: 1, trunk_link: 1, primary_link: 1, secondary: 1, tertiary: 1,
  secondary_link: 2, tertiary_link: 2, residential: 2, unclassified: 2, living_street: 2,
  service: 3, footway: 3, steps: 3, path: 3, pedestrian: 3, track: 3,
};
const MARGEM = 2.8;      // unidades do desenho (~60 m) em volta do polo
const DESVIO = 0.09;     // idem (~2 m): o quanto a simplificação pode errar
const CASAS = 10;        // guarda décimos de unidade (~2 m)

// o mapaSetores.js é módulo do site (export const); aqui só os dados
function lerSetores() {
  const txt = fs.readFileSync(F_SET, "utf8").replace(/export\s+const\s+/g, "var ");
  return new Function(txt + "\nreturn {PROJ, MAPA_SETORES};")();
}

function dentro(x, y, pol) {
  let d = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const [xi, yi] = pol[i], [xj, yj] = pol[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}
function distSeg(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}
function simplificar(p, tol) {
  if (p.length < 3) return p;
  const fica = new Uint8Array(p.length); fica[0] = fica[p.length - 1] = 1;
  const pilha = [[0, p.length - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop(); let pior = 0, onde = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distSeg(p[i][0], p[i][1], p[a], p[b]);
      if (d > pior) { pior = d; onde = i; }
    }
    if (pior > tol) { fica[onde] = 1; pilha.push([a, onde], [onde, b]); }
  }
  return p.filter((_, i) => fica[i]);
}

function main() {
  if (!fs.existsSync(F_OSM)) {
    console.error("Não achei " + F_OSM + "\nA malha é baixada pelo montar_base (node scripts/montar_base.cjs ./relatorios).");
    process.exit(1);
  }
  const { PROJ, MAPA_SETORES } = lerSetores();
  const proj = (la, lo) => [PROJ.s * PROJ.K * (lo - PROJ.lonA), -PROJ.s * (la - PROJ.latA)];
  const setores = MAPA_SETORES.setores.map(s => {
    const xs = s.pontos.map(p => p[0]), ys = s.pontos.map(p => p[1]);
    return { pol: s.pontos, x0: Math.min(...xs) - MARGEM, x1: Math.max(...xs) + MARGEM,
             y0: Math.min(...ys) - MARGEM, y1: Math.max(...ys) + MARGEM };
  });
  const noPolo = (x, y) => {
    for (const s of setores) {
      if (x < s.x0 || x > s.x1 || y < s.y0 || y > s.y1) continue;
      if (dentro(x, y, s.pol)) return true;
      for (let i = 0, j = s.pol.length - 1; i < s.pol.length; j = i++)
        if (distSeg(x, y, s.pol[j], s.pol[i]) <= MARGEM) return true;
    }
    return false;
  };

  const osm = JSON.parse(fs.readFileSync(F_OSM, "utf8"));
  const vias = [];
  let lidas = 0, fora = 0, outraClasse = 0;
  for (const e of osm.elements || []) {
    if (e.type !== "way" || !e.tags || !e.tags.name || !e.geometry || e.geometry.length < 2) continue;
    lidas++;
    const c = CLASSE[e.tags.highway];
    if (c === undefined) { outraClasse++; continue; }
    const p = e.geometry.map(g => proj(g.lat, g.lon));
    if (!p.some(q => noPolo(q[0], q[1]))) { fora++; continue; }
    vias.push({ c, nome: String(e.tags.name).trim(), p, a: e.nodes[0], b: e.nodes[e.nodes.length - 1] });
  }

  // ── emendar: mesma rua (nome + classe), ponta com ponta ──
  const grupos = new Map();
  for (const v of vias) {
    const k = v.c + "\u0000" + v.nome;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(v);
  }
  const prontas = [];
  for (const lista of grupos.values()) {
    const livre = new Set(lista);
    const porNo = new Map();
    const liga = (no, v) => { if (!porNo.has(no)) porNo.set(no, []); porNo.get(no).push(v); };
    lista.forEach(v => { liga(v.a, v); if (v.b !== v.a) liga(v.b, v); });
    // em bifurcação, para: não adivinha para que lado a rua continua
    const vizinho = (no) => {
      const c = (porNo.get(no) || []).filter(v => livre.has(v));
      return c.length === 1 ? c[0] : null;
    };
    for (const v0 of lista) {
      if (!livre.has(v0)) continue;
      livre.delete(v0);
      let p = v0.p.slice(), ini = v0.a, fim = v0.b;
      for (let v; fim !== ini && (v = vizinho(fim)); ) {
        livre.delete(v);
        if (v.a === fim) { p = p.concat(v.p.slice(1)); fim = v.b; }
        else { p = p.concat(v.p.slice().reverse().slice(1)); fim = v.a; }
      }
      for (let v; fim !== ini && (v = vizinho(ini)); ) {
        livre.delete(v);
        if (v.b === ini) { p = v.p.slice(0, -1).concat(p); ini = v.a; }
        else { p = v.p.slice().reverse().slice(0, -1).concat(p); ini = v.b; }
      }
      prontas.push({ c: v0.c, nome: v0.nome, p });
    }
  }

  // ── simplificar e gravar compacto ──
  const nomes = [], idNome = new Map();
  let pontosAntes = 0, pontosDepois = 0;
  const r = prontas.map(v => {
    pontosAntes += v.p.length;
    const s = simplificar(v.p, DESVIO).map(q => [Math.round(q[0] * CASAS), Math.round(q[1] * CASAS)]);
    const d = [];
    let ax = 0, ay = 0;
    s.forEach((q, i) => {
      if (i && q[0] === ax && q[1] === ay) return;
      d.push(q[0] - ax, q[1] - ay); ax = q[0]; ay = q[1];
    });
    pontosDepois += d.length / 2;
    if (!idNome.has(v.nome)) { idNome.set(v.nome, nomes.length); nomes.push(v.nome); }
    return [v.c, idNome.get(v.nome), d];
  }).filter(x => x[2].length >= 4);
  r.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  // n = nomes; r = [classe, índice do nome, [x0, y0, dx, dy, dx, dy...]]
  // em décimos de unidade do desenho, cada ponto como diferença do anterior
  const saida = { fonte: "© OpenStreetMap contributors (ODbL)", casas: CASAS, n: nomes, r };
  fs.writeFileSync(F_SAI, JSON.stringify(saida));
  const kb = (fs.statSync(F_SAI).size / 1024).toFixed(0);
  const porClasse = [0, 1, 2, 3].map(c => r.filter(x => x[0] === c).length);
  console.log("malha lida:        " + lidas + " trechos com nome");
  console.log("  fora do polo:    " + fora);
  console.log("  não é rua (ciclovia, plataforma...): " + outraClasse);
  console.log("  no polo:         " + vias.length + " trechos  ->  " + r.length + " linhas depois de emendar");
  console.log("  nomes:           " + nomes.length);
  console.log("  por classe:      grandes " + porClasse[0] + " · avenidas " + porClasse[1] + " · ruas " + porClasse[2] + " · vielas " + porClasse[3]);
  console.log("  pontos:          " + pontosAntes + "  ->  " + pontosDepois);
  console.log("gravado: " + path.relative(RAIZ, F_SAI) + "  (" + kb + " KB)");
}
main();
