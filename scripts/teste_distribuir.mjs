// Roda a divisão do itinerário (src/itinerarioDistribuir.js) num polo de mentira:
// bairros de densidade diferente, famílias com número diferente de logins, um
// login que faz duas. Imprime quanto cada login recebeu e o tamanho da região dele.
//   node scripts/teste_distribuir.mjs [semente] [aperto]
import { distribuir, km, ordenarRota } from '../src/itinerarioDistribuir.js';
import fs from 'fs';
let seed = +(process.argv[2] || 7);
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / 1.2; };
const BAIRROS = Array.from({ length: 14 }, (_, i) => ({ lat: -23.70 - rnd() * 0.18, lon: -46.78 + rnd() * 0.16, r: 0.004 + rnd() * 0.012, w: 0.3 + rnd() * 2, nome: 'B' + i }));
const sorteia = () => { const t = BAIRROS.reduce((a, b) => a + b.w, 0); let x = rnd() * t; for (const b of BAIRROS) { x -= b.w; if (x <= 0) return b; } return BAIRROS[0]; };
const FAM = { VAZ: [150, 10, 5], DES: [80, 5, 6], PAS: [70, 4, 5], ASF: [30, 2, 4], HID: [40, 2, 12], LIG: [30, 3, 4] };
const logins = [], servicos = [];
for (const [f, [, nl, peso]] of Object.entries(FAM)) for (let i = 0; i < nl; i++) logins.push({ nome: f + (i + 1), fam: [f], peso, fixos: [] });
logins.push({ nome: 'REP-AMBOS', fam: ['PAS', 'ASF'], peso: 5, fixos: [] });
let id = 0;
for (const [f, [ns]] of Object.entries(FAM)) for (let i = 0; i < ns; i++) {
  const b = sorteia(); const semPonto = rnd() < 0.03;
  servicos.push({ id: 's' + (id++), fam: f, lat: semPonto ? null : b.lat + gauss() * b.r, lon: semPonto ? null : b.lon + gauss() * b.r, setor: b.nome, bairro: b.nome,
    elig: logins.map((l, k) => l.fam.includes(f) ? k : -1).filter(k => k >= 0) });
}
const modo = process.argv[3] || 'novo';
const t0 = Date.now();
const r = distribuir(servicos, logins, modo === 'semaperto' ? { aperto: 0 } : isNaN(+modo) ? {} : { aperto: +modo });
const ms = Date.now() - t0;
const porLogin = logins.map(() => []);
for (const s of servicos) porLogin[r.dono.get(s.id)].push(s);
let soma = 0, k = 0; const linhas = [];
logins.forEach((l, i) => {
  const pts = porLogin[i].filter(s => s.lat != null); if (!pts.length) { linhas.push(`${l.nome.padEnd(10)} 0`); return; }
  const c = { lat: pts.reduce((a, s) => a + s.lat, 0) / pts.length, lon: pts.reduce((a, s) => a + s.lon, 0) / pts.length };
  const raio = pts.reduce((a, s) => a + km(s, c), 0) / pts.length; soma += raio * pts.length; k += pts.length;
  const rota = ordenarRota(pts, { lat: -23.72, lon: -46.70 }); let d = 0; for (let j = 1; j < rota.length; j++) d += km(rota[j - 1], rota[j]);
  linhas.push(`${l.nome.padEnd(10)} ${String(porLogin[i].length).padStart(3)}  parte ${r.parte[i].toFixed(1).padStart(5)}  raio médio ${raio.toFixed(2)} km  rota ${d.toFixed(1)} km`);
});
console.log(linhas.join('\n'));
console.log(`\n${servicos.length} serviços · com dono ${r.dono.size} · sem login ${r.semLogin.length} · voltas ${r.voltas} · ${ms} ms · raio médio geral ${(soma / k).toFixed(2)} km`);
if (process.argv.includes('--json')) fs.writeFileSync('saida.json', JSON.stringify({ logins: logins.map(l => l.nome), pts: servicos.filter(s => s.lat != null).map(s => ({ lat: s.lat, lon: s.lon, fam: s.fam, dono: r.dono.get(s.id) })) }));
