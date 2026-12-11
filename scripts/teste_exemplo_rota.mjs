// O exemplo que o Bryan mandou em 11/12/2026: a rota de 10 paradas que o
// Sugerir montou (6 juntas, 4 espalhadas) e o que ele deixou (as 6).
// Mede pela rua e mostra como o gruposDaRota corta.  node scripts/teste_exemplo_rota.mjs
import { ordenarRota, tamanhoDaRota, km } from '../src/itinerarioDistribuir.js';
import { criarRede } from '../src/itinerarioRede.js';
import fs from 'fs';
const rede = criarRede(JSON.parse(fs.readFileSync(new URL('../src/data/ruasGrafo.json', import.meta.url), 'utf8')));
const P = [[-23.776391,-46.697454],[-23.770044,-46.694601],[-23.772282,-46.690305],[-23.773002,-46.687517],[-23.775771,-46.689094],[-23.783531,-46.68819],[-23.77091,-46.670854],[-23.756345,-46.667729],[-23.762796,-46.688375],[-23.757044,-46.700784]].map(([lat, lon], i) => ({ n: i + 1, lat, lon, i }));
const { K, T } = await rede.tabela(P); const rua = (a, b) => T[a.i * K + b.i];
console.log('trechos na ordem enviada (km pela rua | em linha reta):');
for (let i = 1; i < P.length; i++) console.log(`  ${P[i - 1].n} → ${P[i].n}: ${rua(P[i - 1], P[i]).toFixed(1)} | ${km(P[i - 1], P[i]).toFixed(1)}`);
console.log('rota das 10:', tamanhoDaRota(P, null, rua).toFixed(1), 'km · só as 6 primeiras:', tamanhoDaRota(P.slice(0, 6), null, rua).toFixed(1), 'km');
console.log('cada uma das 4 tiradas: distância pela rua até a mais perto das 6 que ficaram, e até a mais perto das outras 3 tiradas');
for (const p of P.slice(6)) console.log(`  parada ${p.n}: ${Math.min(...P.slice(0, 6).map(q => rua(p, q))).toFixed(1)} km do grupo · ${Math.min(...P.slice(6).filter(q => q !== p).map(q => rua(p, q))).toFixed(1)} km da outra tirada mais próxima`);
console.log('dentro do grupo das 6: maior distância entre vizinhas na rota', Math.max(...P.slice(1, 6).map((p, i) => rua(P[i], p))).toFixed(1), 'km');
import { gruposDaRota } from '../src/itinerarioDistribuir.js';
const r = gruposDaRota(P, null, rua);
console.log("\nno exemplo dele → régua", r.salto.toFixed(1), "km · grupos:", r.grupos.map(g => "[" + g.map(p => p.n).join(" ") + "] " + tamanhoDaRota(g, null, rua).toFixed(1) + " km").join(" · "), "· soltos:", r.soltos.map(p => p.n).join(" "));
