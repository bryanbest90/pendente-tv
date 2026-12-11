/* ── DISTÂNCIA PELA RUA ─────────────────────────────────────
   (Bryan, 11/12/2026, com a rota no Google Maps: "a equipe vai para o
   primeiro serviço, depois vai para um longe e depois volta para um do
   lado do primeiro... sem sentido".) A rota de três paradas dava 14 km
   no Maps: o "longe" ficava do outro lado de um braço da represa, e em
   linha reta parecia vizinho. Em linha reta, o polo inteiro parece mais
   junto do que é.

   Aqui a distância entre dois serviços é o caminho mais curto pela malha
   de ruas (src/data/ruasGrafo.json, feita pelo scripts/ruas_grafo.cjs a
   partir do OpenStreetMap). Não olha mão de direção nem trânsito: serve
   para dizer "é perto ou é do outro lado", não para prever o minuto.

   Cada ponto é preso ao nó de rua mais próximo; a distância entre dois
   pontos é rua entre os nós + o pedacinho de cada um até o seu nó. */

const RAD = Math.PI / 180;
const reta = (aLat, aLon, bLat, bLon) => {
  const x = (bLon - aLon) * RAD * Math.cos(((aLat + bLat) / 2) * RAD), y = (bLat - aLat) * RAD;
  return 6371 * Math.sqrt(x * x + y * y);
};

export function criarRede(g) {
  const N = g.n.length / 2, M = g.e.length / 3;
  const lat = new Float64Array(N), lon = new Float64Array(N);
  for (let i = 0; i < N; i++) { lat[i] = g.n[2 * i] / 1e5; lon[i] = g.n[2 * i + 1] / 1e5; }
  // vizinhos em três vetores (começo de cada nó, para onde vai, quantos metros)
  const ini = new Int32Array(N + 1);
  for (let k = 0; k < M; k++) { ini[g.e[3 * k] + 1]++; ini[g.e[3 * k + 1] + 1]++; }
  for (let i = 0; i < N; i++) ini[i + 1] += ini[i];
  const para = new Int32Array(2 * M), peso = new Float32Array(2 * M), pos = ini.slice(0, N);
  for (let k = 0; k < M; k++) {
    const a = g.e[3 * k], b = g.e[3 * k + 1], m = g.e[3 * k + 2];
    para[pos[a]] = b; peso[pos[a]++] = m; para[pos[b]] = a; peso[pos[b]++] = m;
  }
  // grade para achar o nó mais perto de um ponto
  const CEL = 0.004, grade = new Map(), chave = (la, lo) => Math.floor(la / CEL) + "," + Math.floor(lo / CEL);
  for (let i = 0; i < N; i++) { const k = chave(lat[i], lon[i]); let l = grade.get(k); if (!l) grade.set(k, l = []); l.push(i); }
  const prender = (la, lo) => {
    let bi = -1, bd = Infinity;
    const ci = Math.floor(la / CEL), cj = Math.floor(lo / CEL);
    for (let r = 1; r <= 12 && (bi < 0 || bd > (r - 1) * 0.4); r++)        // anéis de ~440 m; para quando o achado já é mais perto que o anel
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        const l = grade.get(i + "," + j); if (!l) continue;
        for (const n of l) { const d = reta(la, lo, lat[n], lon[n]); if (d < bd) { bd = d; bi = n; } }
      }
    return bi < 0 ? null : { no: bi, km: bd };
  };
  // caminho mais curto de um nó para todos (Dijkstra, fila em vetor)
  const dist = new Float32Array(N), heapN = new Int32Array(4 * M + 8), heapD = new Float32Array(4 * M + 8);
  const de = fonte => {
    dist.fill(Infinity); dist[fonte] = 0;
    let t = 0; heapN[t] = fonte; heapD[t++] = 0;
    while (t > 0) {
      const u = heapN[0], du = heapD[0];
      // tira o topo
      const ln = heapN[--t], ld = heapD[t]; let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= t) break; if (c + 1 < t && heapD[c + 1] < heapD[c]) c++; if (heapD[c] >= ld) break; heapN[i] = heapN[c]; heapD[i] = heapD[c]; i = c; }
      heapN[i] = ln; heapD[i] = ld;
      if (du > dist[u]) continue;
      for (let k = ini[u]; k < ini[u + 1]; k++) {
        const v = para[k], nd = du + peso[k];
        if (nd < dist[v]) {
          dist[v] = nd; let j = t++;
          while (j > 0) { const p = (j - 1) >> 1; if (heapD[p] <= nd) break; heapN[j] = heapN[p]; heapD[j] = heapD[p]; j = p; }
          heapN[j] = v; heapD[j] = nd;
        }
      }
    }
    return dist;
  };

  /* A tabela de distâncias entre TODOS os pontos dados ({lat,lon}), em km.
     Uma busca por nó de rua distinto; a cada ~40 ms devolve a vez para a
     tela não congelar, e avisa o andamento. Ponto fora da malha (mais de
     1,5 km de qualquer rua dela) fica em linha reta × 1,4. */
  const tabela = async (pontos, andamento) => {
    const K = pontos.length, T = new Float32Array(K * K);
    const preso = pontos.map(p => { const s = prender(p.lat, p.lon); return s && s.km <= 1.5 ? s : null; });
    const nos = [...new Set(preso.filter(Boolean).map(s => s.no))];
    const col = new Map(nos.map((n, i) => [n, i]));
    const R = new Float32Array(nos.length * nos.length);
    let t0 = Date.now();
    for (let a = 0; a < nos.length; a++) {
      const d = de(nos[a]);
      for (let b = 0; b < nos.length; b++) R[a * nos.length + b] = d[nos[b]] / 1000;
      if (Date.now() - t0 > 40) { if (andamento) andamento((a + 1) / nos.length); await new Promise(r => setTimeout(r, 0)); t0 = Date.now(); }
    }
    for (let i = 0; i < K; i++) for (let j = i + 1; j < K; j++) {
      const a = preso[i], b = preso[j]; let d;
      const linha = reta(pontos[i].lat, pontos[i].lon, pontos[j].lat, pontos[j].lon);
      if (!a || !b) d = linha * 1.4;
      else if (a.no === b.no) d = linha;
      else { d = R[col.get(a.no) * nos.length + col.get(b.no)] + a.km + b.km; if (!(d < Infinity)) d = linha * 1.4; d = Math.max(d, linha); }
      T[i * K + j] = T[j * K + i] = d;
    }
    return { K, T, nos: nos.length };
  };
  return { nos: N, trechos: M, prender, tabela };
}
