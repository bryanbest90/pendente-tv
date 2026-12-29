/* A câmera do mapa em canvas (src/mapaCamera.js), sem navegador.   node scripts/teste_mapa_camera.mjs */
import { maiorTrechoVisivel, mioloDoTrecho, pontoNoTrecho, camDaCasa, emCasa, escalaDa, vistaDa, aproximarEm, arrastar, zoomMaximo, pontoPerto, nomesDasRuas, LARGURA_MINIMA } from "../src/mapaCamera.js";

let falhas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { falhas++; console.log("  ✗ " + m); } };
const perto = (a, b, m, tol = 1e-6) => ok(Math.abs(a - b) <= tol, `${m} — veio ${a}, esperava ${b}`);
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} — veio ${JSON.stringify(a)}, esperava ${JSON.stringify(b)}`);

const CASA = [100, 200, 800, 400], W = 1600, H = 1000;   // a casa cabe pela largura: k = 2 × 0,97

console.log("1. a casa");
{ const e = escalaDa(null, CASA, W, H);
  perto(e.k, 1.94, "a casa cabe inteira, com 3% de sobra");
  perto(e.ox + 500 * e.k, W / 2, "o centro da casa fica no centro da tela (x)");
  perto(e.oy + 400 * e.k, H / 2, "o centro da casa fica no centro da tela (y)");
  ok(emCasa(null, CASA) && emCasa(camDaCasa(CASA), CASA), "sem câmera, ou com a câmera da casa: está em casa");
  ok(!emCasa({ cx: 500, cy: 400, z: 2 }, CASA) && !emCasa({ cx: 510, cy: 400, z: 1 }, CASA), "aproximado ou deslocado: não está");
  const v = vistaDa(null, CASA, W, H);
  ok(v[0] < 100 && v[2] > 900 && v[1] < 200 && v[3] > 600, "a vista da casa contém a casa inteira: " + v.map(x => x.toFixed(0))); }

console.log("2. aproximar em volta do mouse");
{ const px = 400, py = 300, a = escalaDa(null, CASA, W, H), ux = (px - a.ox) / a.k, uy = (py - a.oy) / a.k;
  const c = aproximarEm(null, CASA, W, H, px, py, 2), b = escalaDa(c, CASA, W, H);
  perto(c.z, 2, "o zoom dobra");
  perto(b.ox + ux * b.k, px, "o lugar embaixo do mouse continua embaixo dele (x)");
  perto(b.oy + uy * b.k, py, "o lugar embaixo do mouse continua embaixo dele (y)");
  const volta = aproximarEm(c, CASA, W, H, px, py, 0.5);
  ok(emCasa(volta, CASA), "afastando de volta até o fim, é a casa — e centrada, não torta: " + JSON.stringify(volta));
  ok(emCasa(aproximarEm(null, CASA, W, H, 10, 10, 0.5), CASA), "da casa não se afasta mais");
  let m = null; for (let i = 0; i < 60; i++) m = aproximarEm(m, CASA, W, H, 800, 500, 1.3);
  perto(m.z, zoomMaximo(CASA), "o zoom tem teto");
  const m2 = aproximarEm(m, CASA, W, H, 200, 100, 1.3);
  ok(Math.abs(m2.cx - m.cx) < 1e-9 && Math.abs(m2.cy - m.cy) < 1e-9 && m2.z === m.z, "no teto, girar mais a roda não desloca o mapa: " + JSON.stringify([m2.cx - m.cx, m2.cy - m.cy]));
  const v = vistaDa(m, CASA, W, H);
  ok(v[2] - v[0] >= LARGURA_MINIMA / 0.97 - 1e-6 && v[2] - v[0] < LARGURA_MINIMA * 1.1, "no teto a tela mostra uns " + LARGURA_MINIMA + " de largura: " + (v[2] - v[0]).toFixed(2)); }

console.log("3. arrastar");
{ ok(emCasa(arrastar(null, CASA, W, H, 300, 0), CASA), "na casa não há o que arrastar");
  const c = aproximarEm(null, CASA, W, H, 800, 500, 4), k = escalaDa(c, CASA, W, H).k;
  const d = arrastar(c, CASA, W, H, 97, -194);
  perto(d.cx, c.cx - 97 / k, "arrastando para a direita o centro anda para a esquerda, na escala da tela");
  perto(d.cy, c.cy + 194 / k, "e para cima, anda para baixo");
  perto(d.z, 4, "arrastar não mexe no zoom");
  const longe = arrastar(c, CASA, W, H, -1e7, -1e7);
  igual([longe.cx, longe.cy], [900, 600], "o centro não sai do mapa: para na borda");
  const lim = arrastar(c, CASA, W, H, -1e7, 1e7, [0, 0, 1000, 1348]);
  igual([lim.cx, lim.cy], [1000, 0], "com um limite dado, é ele que vale"); }

console.log("4. em qual ponto o mouse está");
{ const pts = [{ x: 10, y: 10, id: "a" }, { x: 10, y: 10, id: "b" }, { x: 14, y: 10, id: "c" }, { x: 90, y: 90, id: "d" }];
  const h = pontoPerto(pts, 11, 10, 3);
  igual([h.ponto.id, h.juntos.map(p => p.id)], ["a", ["a", "b"]], "o mais perto, e quem divide o lugar com ele (o vizinho de 4 de distância não entra)");
  igual(pontoPerto(pts, 13.5, 10, 3).juntos.map(p => p.id), ["c"], "mais perto do outro, é o outro");
  igual(pontoPerto(pts, 50, 50, 3), null, "longe de todos: nenhum");
  igual(pontoPerto([], 1, 1, 3), null, "lista vazia não quebra");
  igual(pontoPerto(null, 1, 1, 3), null, "nem lista que não chegou"); }

console.log("5. os nomes das ruas");
{ const largura = (nome, px) => nome.length * px * 0.56;
  const rua = (c, nome, p) => { const xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1);
    return { c, nome, p: Float32Array.from(p), b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; };
  const RUAS = [rua(0, "AVENIDA GRANDE", [0, 50, 200, 50]),             // reta, atravessa a tela
    rua(2, "RUA RETA", [20, 80, 120, 80]),
    rua(2, "RUA DA ESQUINA", [40, 20, 60, 20, 60, 40]),                  // dobra 90° no meio
    rua(2, "RUA CURTA DEMAIS PARA O NOME", [150, 90, 153, 90]),
    rua(2, "", [10, 95, 190, 95]),                                        // sem nome
    rua(2, "RUA DE FORA", [500, 500, 700, 500]),                          // fora da tela
    rua(2, "RUA EM CIMA", [20, 80.5, 120, 80.5]),                         // cairia em cima da RUA RETA
    rua(2, "RUA AO CONTRARIO", [180, 30, 80, 30])];                       // desenhada da direita para a esquerda
  const vista = [0, 0, 200, 100];
  igual(nomesDasRuas({ ruas: RUAS, vista, k: 2, largura }), [], "de longe (2 px por unidade) nenhum nome é escrito");
  igual(nomesDasRuas({ ruas: RUAS, vista, k: 3, largura }).map(x => x.nome), ["AVENIDA GRANDE"], "aproximando, primeiro só a via grande");
  const perto8 = nomesDasRuas({ ruas: RUAS, vista, k: 8, largura });
  igual(perto8.map(x => x.nome), ["AVENIDA GRANDE", "RUA RETA", "RUA AO CONTRARIO"], "mais perto entram as ruas — menos a que dobra, a curta, a sem nome, a de fora e a que cairia em cima de outra");
  const av = perto8[0];
  perto(av.x, 100, "o nome fica no meio do trecho que está na tela (x)", 0.01); perto(av.y, 50, "(y)", 0.01); perto(av.ang, 0, "e deitado como a rua");
  perto(perto8[2].ang, 0, "rua desenhada ao contrário: o nome continua sendo lido da esquerda para a direita");
  igual(nomesDasRuas({ ruas: RUAS, vista, k: 8, f: 2.5, largura }).map(x => x.nome), ["AVENIDA GRANDE"], "com a letra maior (TV grande) o nome precisa de mais zoom para as ruas comuns");
  igual(nomesDasRuas({ ruas: RUAS, vista, k: 8, largura, max: 1 }).length, 1, "respeita o teto de nomes");
  // as duas peças que vieram do Mapa.jsx
  const t = maiorTrechoVisivel(Float32Array.from([-100, 50, 300, 50]), 0, 0, 200, 100);
  igual([[...t.p], t.L], [[0, 50, 200, 50], 200], "rua reta com as duas pontas fora da tela: o trecho visível é o que atravessa");
  igual(maiorTrechoVisivel(Float32Array.from([300, 50, 400, 50]), 0, 0, 200, 100), null, "rua inteira fora: nada");
  perto(mioloDoTrecho([40, 20, 60, 20, 60, 40], 40, 30).giro, Math.PI / 2, "o miolo da rua que dobra a esquina gira 90°");
  igual(pontoNoTrecho([0, 0, 10, 0, 10, 10], 15), [10, 5], "o ponto a 15 do começo, andando pela rua"); }

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
