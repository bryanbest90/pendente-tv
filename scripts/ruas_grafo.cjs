/* scripts/ruas_grafo.cjs — a MALHA DE RUAS do polo, para medir distância
   PELA RUA (e não em linha reta) no itinerário.

   Por quê: o polo é cortado pela represa. Dois serviços vizinhos em linha
   reta podem estar a vários km de carro, um de cada lado de um braço —
   foi o que o Bryan viu no primeiro itinerário (11/12/2026): a equipe ia
   a um serviço, atravessava para o outro lado e voltava.

   Lê scripts/ruas_osm.json (a malha do OpenStreetMap que o `montar_base`
   baixa; 39 MB, fora do repositório) e grava src/data/ruasGrafo.json:
     n: [lat*1e5, lon*1e5, …]      um par por nó (esquina, ponta de rua, ou
                                    um ponto a cada ~200 m de rua comprida)
     e: [nóA, nóB, metros, …]      um trio por trecho
   Só entra via por onde passa carro, numa caixa em volta do polo com
   folga (o caminho entre dois bairros do polo pode sair dele), e só o
   maior pedaço ligado da malha. Mão de direção é ignorada: o que
   interessa aqui é "do mesmo lado da represa ou não", não o minuto.

   Dado do OpenStreetMap (ODbL) — o crédito já está na legenda do Mapa.
   Rodar de novo só se a malha for baixada de novo:  node scripts/ruas_grafo.cjs */
const fs = require("fs"), path = require("path");
const RAIZ = path.join(__dirname, "..");
const CARRO = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
  "service", "track", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]);
const FOLGA = 0.015;        // graus (~1,6 km) em volta do polo
const PASSO = 200;          // m: rua comprida sem esquina ganha um nó a cada tanto
const JUNTA = 450;          // m: dois trechos que só se emendam viram um, até este tamanho
const SEM_SAIDA = 150;      // m: ponta de rua sem saída menor que isto sai da malha

function lerSetores() {
  const txt = fs.readFileSync(path.join(RAIZ, "src/data/mapaSetores.js"), "utf8").replace(/export\s+/g, "");
  return new Function(txt + "\nreturn {PROJ, MAPA_SETORES};")();
}
const R = Math.PI / 180;
const metros = (a, b) => { const x = (b.lon - a.lon) * R * Math.cos(((a.lat + b.lat) / 2) * R), y = (b.lat - a.lat) * R; return 6371000 * Math.sqrt(x * x + y * y); };

const { PROJ, MAPA_SETORES } = lerSetores();
let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
for (const s of MAPA_SETORES.setores)
  for (const p of s.pontos || []) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
const lonDe = x => PROJ.lonA + x / (PROJ.s * PROJ.K), latDe = y => PROJ.latA - y / PROJ.s;
const cx = { lat0: latDe(y1) - FOLGA, lat1: latDe(y0) + FOLGA, lon0: lonDe(x0) - FOLGA, lon1: lonDe(x1) + FOLGA };
console.log("caixa do polo:", JSON.stringify(cx));

const osm = JSON.parse(fs.readFileSync(path.join(__dirname, "ruas_osm.json"), "utf8"));
const dentro = p => p.lat >= cx.lat0 && p.lat <= cx.lat1 && p.lon >= cx.lon0 && p.lon <= cx.lon1;
const ways = osm.elements.filter(w => w.type === "way" && CARRO.has(w.tags?.highway) && w.nodes?.length > 1 && w.geometry?.some(dentro));
console.log("vias de carro na caixa:", ways.length);

// nó que fica: ponta de via, ou usado por mais de uma via (esquina)
const uso = new Map();
for (const w of ways) { const n = w.nodes; n.forEach((id, i) => uso.set(id, (uso.get(id) || 0) + (i === 0 || i === n.length - 1 ? 2 : 1))); }
const idx = new Map(), pos = [], arestas = [];
const no = (id, p) => { let i = idx.get(id); if (i == null) { i = pos.length; idx.set(id, i); pos.push(p); } return i; };
for (const w of ways) {
  let a = no(w.nodes[0], w.geometry[0]), acum = 0;
  for (let i = 1; i < w.nodes.length; i++) {
    acum += metros(w.geometry[i - 1], w.geometry[i]);
    const fim = i === w.nodes.length - 1;
    if (fim || uso.get(w.nodes[i]) > 1 || acum >= PASSO) {
      const b = no(w.nodes[i], w.geometry[i]);
      if (a !== b) arestas.push([a, b, Math.max(1, Math.round(acum))]);
      a = b; acum = 0;
    }
  }
}
// ── enxugar: a malha crua tem ~44 mil nós, e a conta do itinerário roda no
//    navegador. Sai o nó que só liga dois trechos (não é esquina) e a ponta
//    de rua sem saída curta — o serviço que está nela cai na esquina, com
//    erro menor que o tamanho da ponta. ──
{
  const viz = pos.map(() => new Map());            // nó → (vizinho → metros, o menor)
  for (const [a, b, m] of arestas) { if (a === b) continue; if (!(viz[a].get(b) <= m)) { viz[a].set(b, m); viz[b].set(a, m); } }
  const morto = new Uint8Array(pos.length);
  let mudou = true, passadas = 0;
  while (mudou && passadas++ < 6) {
    mudou = false;
    for (let i = 0; i < pos.length; i++) {
      if (morto[i]) continue;
      if (viz[i].size === 1) {                       // ponta sem saída curta
        const [[a, m]] = viz[i];
        if (m <= SEM_SAIDA) { viz[a].delete(i); viz[i].clear(); morto[i] = 1; mudou = true; }
      } else if (viz[i].size === 2) {                // só passa: junta os dois trechos
        const [[a, m1], [b, m2]] = viz[i];
        if (m1 + m2 <= JUNTA) {
          viz[a].delete(i); viz[b].delete(i);
          if (!(viz[a].get(b) <= m1 + m2)) { viz[a].set(b, m1 + m2); viz[b].set(a, m1 + m2); }
          viz[i].clear(); morto[i] = 1; mudou = true;
        }
      }
    }
  }
  arestas.length = 0;
  for (let i = 0; i < pos.length; i++) for (const [j, m] of viz[i]) if (i < j) arestas.push([i, j, m]);
  console.log("depois de enxugar:", pos.length - morto.reduce((x, y) => x + y, 0), "nós,", arestas.length, "trechos");
}
// o maior pedaço ligado
const pai = pos.map((_, i) => i);
const acha = i => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
for (const [a, b] of arestas) pai[acha(a)] = acha(b);
const tam = new Map(); for (let i = 0; i < pos.length; i++) { const r = acha(i); tam.set(r, (tam.get(r) || 0) + 1); }
const maior = [...tam.entries()].sort((a, b) => b[1] - a[1])[0][0];
const novo = new Map(); const n = [];
pos.forEach((p, i) => { if (acha(i) === maior) { novo.set(i, n.length / 2); n.push(Math.round(p.lat * 1e5), Math.round(p.lon * 1e5)); } });
const e = []; for (const [a, b, m] of arestas) if (novo.has(a) && novo.has(b)) e.push(novo.get(a), novo.get(b), m);
const saida = path.join(RAIZ, "src/data/ruasGrafo.json");
fs.writeFileSync(saida, JSON.stringify({ fonte: "© OpenStreetMap (ODbL)", n, e }));
console.log(`nós ${pos.length} → ${n.length / 2} no maior pedaço (${tam.size} pedaços) · trechos ${e.length / 3} · ${(fs.statSync(saida).size / 1024).toFixed(0)} KB`);
