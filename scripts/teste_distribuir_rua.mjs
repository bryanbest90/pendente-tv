// A divisão nas RUAS DE VERDADE do polo: serviços sorteados em nós da malha,
// dividido duas vezes — em linha reta e pela rua — e as duas medidas PELA RUA.
import { distribuir, km, ordenarRota, tamanhoDaRota } from '../src/itinerarioDistribuir.js';
import { criarRede } from '../src/itinerarioRede.js';
import fs from 'fs';
const g = JSON.parse(fs.readFileSync(new URL('../src/data/ruasGrafo.json', import.meta.url), 'utf8'));
const rede = criarRede(g);
let seed = +(process.argv[2] || 7); const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const FAM = { VAZ: [150, 10, 5], DES: [80, 5, 6], PAS: [70, 4, 5], ASF: [30, 2, 4], HID: [40, 2, 12], LIG: [30, 3, 4] };
const logins = [], servicos = [];
for (const [f, [, nl, peso]] of Object.entries(FAM)) for (let i = 0; i < nl; i++) logins.push({ nome: f + (i + 1), fam: [f], peso, fixos: [] });
// só dentro do polo (a caixa da malha tem folga para fora)
const noPolo = k => { const la = g.n[2 * k] / 1e5, lo = g.n[2 * k + 1] / 1e5; return la > -23.92 && la < -23.66 && lo > -46.84 && lo < -46.63; };
let id = 0;
for (const [f, [ns]] of Object.entries(FAM)) for (let i = 0; i < ns; i++) {
  let k; do { k = Math.floor(rnd() * rede.nos); } while (!noPolo(k));
  servicos.push({ id: 's' + (id++), fam: f, lat: g.n[2 * k] / 1e5 + (rnd() - .5) * 0.0006, lon: g.n[2 * k + 1] / 1e5 + (rnd() - .5) * 0.0006, setor: '', bairro: '', elig: logins.map((l, q) => l.fam.includes(f) ? q : -1).filter(q => q >= 0) });
}
servicos.forEach((s, i) => { s.i = i; });
const t0 = Date.now(); const { K, T } = await rede.tabela(servicos); const rua = (a, b) => T[a.i * K + b.i];
console.log('tabela:', Date.now() - t0, 'ms');
const mede = (nome, dist, ordDist) => {
  const t = Date.now(); const r = distribuir(servicos, logins, dist ? { dist } : {});
  const por = logins.map(() => []); for (const s of servicos) por[r.dono.get(s.id)].push(s);
  let total = 0, n = [], pior = 0;
  por.forEach(l => { if (!l.length) { n.push(0); return; } const rota = ordenarRota(l, null, ordDist); const d = tamanhoDaRota(rota, null, rua); total += d; pior = Math.max(pior, d); n.push(l.length); });
  console.log(`${nome.padEnd(34)} soma das rotas PELA RUA ${total.toFixed(0).padStart(4)} km · maior rota ${pior.toFixed(0)} km · serviços por login ${Math.min(...n)}–${Math.max(...n)} · ${Date.now() - t} ms`);
  return { r, por };
};
mede('linha reta (divide e ordena)', null, km);
const b = mede('pela rua (divide e ordena)', rua, rua);
if (process.argv.includes('--json')) fs.writeFileSync('saida.json', JSON.stringify({ logins: logins.map(l => l.nome), pts: servicos.map(s => ({ lat: s.lat, lon: s.lon, fam: s.fam, dono: b.r.dono.get(s.id) })) }));
