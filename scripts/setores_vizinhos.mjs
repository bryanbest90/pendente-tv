// Quais setores encostam em quais — para a aba Reincidências saber se
// duas ocorrências da mesma rua, em setores diferentes, podem ser a
// MESMA rua (setores vizinhos) ou são ruas de mesmo nome em lugares
// diferentes (setores longe um do outro).
//
// Sai do desenho dos setores (src/data/mapaSetores.js). Dois setores são
// vizinhos quando a borda de um passa a menos de TOL unidades da borda
// do outro. Uma unidade do desenho são ~22 m; TOL = 4 dá ~90 m, que
// cobre a faixa em branco que o desenho deixa entre dois setores.
//
//   node scripts/setores_vizinhos.mjs        (regrava src/data/setoresVizinhos.json)
// Rodar de novo só se o mapaSetores.js mudar.
import fs from "node:fs";
import { MAPA_SETORES } from "../src/data/mapaSetores.js";
const TOL = 4;
const S = MAPA_SETORES.setores.map(s => ({ sf: String(s.setor), p: s.pontos,
  bb: [Math.min(...s.pontos.map(q => q[0])), Math.min(...s.pontos.map(q => q[1])), Math.max(...s.pontos.map(q => q[0])), Math.max(...s.pontos.map(q => q[1]))] }));
const dPS = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const perto = (A, B) => { for (const p of A.p) for (let i = 0; i < B.p.length; i++) if (dPS(p, B.p[i], B.p[(i + 1) % B.p.length]) <= TOL) return true; return false; };
const viz = Object.fromEntries(S.map(s => [s.sf, []]));
for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
  const a = S[i], b = S[j];
  if (a.bb[0] - TOL > b.bb[2] || b.bb[0] - TOL > a.bb[2] || a.bb[1] - TOL > b.bb[3] || b.bb[1] - TOL > a.bb[3]) continue;
  if (perto(a, b) || perto(b, a)) { viz[a.sf].push(b.sf); viz[b.sf].push(a.sf); }
}
for (const k of Object.keys(viz)) viz[k].sort((x, y) => x - y);
const ord = Object.fromEntries(Object.keys(viz).sort((x, y) => x - y).map(k => [k, viz[k]]));
fs.writeFileSync(new URL("../src/data/setoresVizinhos.json", import.meta.url), JSON.stringify(ord) + "\n");
const n = Object.values(ord).reduce((s, v) => s + v.length, 0) / 2;
console.log(Object.keys(ord).length, "setores,", n, "pares de vizinhos; sem vizinho:", Object.keys(ord).filter(k => !ord[k].length).join(",") || "nenhum");
for (const k of ["162", "163", "259", "260", "282", "283", "176", "178", "287"]) console.log(k, "->", (ord[k] || ["(fora do desenho)"]).join(" "));
