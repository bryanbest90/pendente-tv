// A leitura de uma tabela inteira, com as páginas AO MESMO TEMPO.   node scripts/teste_paginas.mjs
import { lerPaginas, emLotes } from "../src/paginas.js";
let falhas = 0;
const ok = (c, m, v) => { console.log((c ? "  ok  " : "  FALHOU  ") + m + (c || v === undefined ? "" : "  -> " + JSON.stringify(v))); if (!c) falhas++; };
const dorme = ms => new Promise(r => setTimeout(r, ms));

/* Um banco de mentira que responde como o PostgREST: corta em mil,
   devolve o total só quando pedem (`Prefer: count=exact`), e conta
   quantos pedidos estavam abertos ao mesmo tempo. */
function banco(n, { demora = 15, semTotal = false, falhaNa = null, mudaPara = null, teto = 1000 } = {}) {
  const linhas = Array.from({ length: n }, (_, i) => ({ i }));
  const b = { pedidos: [], juntos: 0, maxJuntos: 0, comTotal: 0, noAr: new Set() };
  b.busca = async (url, opt = {}) => {
    const h = opt.headers || {}; const m = /(\d+)-(\d+)/.exec(h.Range || h.range || "");
    const de = m ? +m[1] : 0, ate = m ? +m[2] : teto - 1;
    const pediuTotal = /count=exact/.test(h.Prefer || "");
    b.pedidos.push({ de, ate, pediuTotal, url, comAZeroNoAr: b.noAr.has(0) }); if (pediuTotal) b.comTotal++;
    b.juntos++; b.maxJuntos = Math.max(b.maxJuntos, b.juntos); b.noAr.add(de);
    await dorme(demora);
    b.juntos--; b.noAr.delete(de);
    if (falhaNa !== null && de === falhaNa) return { ok: false, status: 500, headers: { get: () => null }, json: async () => ({ message: "boom" }), text: async () => '{"code":"57014"}' };
    // a tabela pode mudar de tamanho entre o primeiro pedido e os outros
    const fonte = mudaPara !== null && de > 0 ? Array.from({ length: mudaPara }, (_, i) => ({ i })) : linhas;
    const fatia = fonte.slice(de, Math.min(ate, de + teto - 1) + 1);
    const total = pediuTotal && !semTotal ? String(fonte.length) : "*";
    return { ok: true, status: fatia.length < fonte.length ? 206 : 200,
      headers: { get: k => k.toLowerCase() === "content-range" ? `${de}-${de + Math.max(0, fatia.length - 1)}/${total}` : null },
      json: async () => fatia, text: async () => JSON.stringify(fatia) };
  };
  return b;
}
const emOrdem = l => l.every((x, i) => x.i === i);

console.log("1) tabela pequena: um pedido só");
{ const b = banco(300); const r = await lerPaginas(b.busca, "u", { apikey: "k" });
  ok(r.ok && r.linhas.length === 300, "veio inteira", r.linhas?.length);
  ok(b.pedidos.length === 1, "num pedido só", b.pedidos.length); }
{ const b = banco(0); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok && r.linhas.length === 0 && b.pedidos.length === 1, "tabela vazia: lista vazia, um pedido"); }

console.log("2) tabela grande: o resto vem AO MESMO TEMPO");
{ const b = banco(6440); const t0 = Date.now(); const r = await lerPaginas(b.busca, "u", { apikey: "k" }); const ms = Date.now() - t0;
  ok(r.ok && r.linhas.length === 6440, "as 6.440 linhas", r.linhas?.length);
  ok(emOrdem(r.linhas), "na ordem das páginas, sem repetir nem pular");
  ok(b.pedidos.length === 7, "sete pedidos (um por página)", b.pedidos.length);
  ok(b.maxJuntos >= 5, "as páginas seguintes saíram juntas, não em fila", b.maxJuntos);
  ok(b.comTotal === 1 && b.pedidos[0].pediuTotal, "o total é pedido UMA vez, na primeira página", b.comTotal);
  ok(ms < 15 * 7 * 0.7, "e levou bem menos que sete pedidos em fila", ms); }
{ const b = banco(2000); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok && r.linhas.length === 2000 && emOrdem(r.linhas), "exatos 2.000 (múltiplo de mil): inteira", r.linhas?.length);
  ok(b.pedidos.length === 2, "sem pedido a mais atrás de uma página vazia", b.pedidos.length); }

console.log("3) nunca mais que seis de uma vez");
{ const b = banco(20500); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok && r.linhas.length === 20500 && emOrdem(r.linhas), "as 20.500 linhas, em ordem", r.linhas?.length);
  ok(b.maxJuntos <= 6, "no máximo seis pedidos abertos", b.maxJuntos); }

console.log("4) banco que não diz o total: lê em fila, como sempre");
{ const b = banco(2500, { semTotal: true }); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok && r.linhas.length === 2500 && emOrdem(r.linhas), "veio inteira mesmo assim", r.linhas?.length);
  ok(b.maxJuntos === 1, "uma página por vez", b.maxJuntos); }

console.log("5) falha NUNCA vira lista pela metade");
{ const b = banco(3500, { falhaNa: 2000 }); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok === false, "uma página falhou: a leitura inteira é falha", r.ok);
  ok(r.status === 500 && /57014/.test(r.texto || ""), "e devolve o motivo (código e texto do banco)", r);
  ok(r.linhas === undefined, "sem linhas: meia tabela seria pior que nenhuma"); }
{ const b = banco(500, { falhaNa: 0 }); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok === false && r.status === 500, "falha já na primeira página"); }
{ const r = await lerPaginas(async () => { throw new Error("sem rede"); }, "u", {});
  ok(r.ok === false && r.status === 0 && /sem rede/.test(r.texto), "sem conexão: falha com status 0", r); }
{ const r = await lerPaginas(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ erro: 1 }), text: async () => "" }), "u", {});
  ok(r.ok === false, "resposta que não é lista: falha"); }

console.log("6) a tabela mudou de tamanho no meio da leitura");
{ const b = banco(3500, { mudaPara: 4200 }); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok && r.linhas.length === 4200, "cresceu: continua lendo até a página curta", r.linhas?.length); }
{ const b = banco(3500, { mudaPara: 2100 }); const r = await lerPaginas(b.busca, "u", {});
  ok(r.ok && r.linhas.length === 2100, "encolheu: fica com o que existe, sem erro", r.linhas?.length); }

console.log("7) os cabeçalhos de quem chama são respeitados");
{ const vistos = []; const b = banco(1500); const busca = (u, o) => { vistos.push(o.headers); return b.busca(u, o); };
  await lerPaginas(busca, "u", { apikey: "k", Authorization: "Bearer t" });
  ok(vistos.every(h => h.apikey === "k" && h.Authorization === "Bearer t"), "a chave e o token vão em todas as páginas");
  ok(vistos[0].Range === "0-999" && vistos[1].Range === "1000-1999", "cada página pede a sua faixa", vistos.map(h => h.Range)); }

console.log("8) lotes: vários pedidos pequenos saem juntos, e voltam NA ORDEM");
{ const itens = Array.from({ length: 1000 }, (_, i) => i); let juntos = 0, max = 0; const vistos = [];
  const fn = async (lote, k) => { juntos++; max = Math.max(max, juntos); vistos.push(...lote); await dorme(k === 0 ? 40 : 10); juntos--; return lote.map(x => x * 2); };
  const t = Date.now(); const partes = await emLotes(itens, 120, fn); const levou = Date.now() - t;
  ok(partes.length === 9, "1.000 itens de 120 em 120 são nove lotes", partes.length);
  ok(JSON.stringify(partes.flat()) === JSON.stringify(itens.map(x => x * 2)), "o resultado volta na ordem dos lotes, mesmo com o primeiro sendo o mais lento");
  ok(vistos.length === 1000 && new Set(vistos).size === 1000, "cada item é perguntado uma vez só", vistos.length);
  ok(max > 1 && max <= 4, "saem juntos, e nunca mais de quatro ao mesmo tempo", max);
  ok(levou < 9 * 10 + 40, "e leva menos que a fila levaria", levou); }
{ let chamou = 0; const partes = await emLotes([], 80, async () => { chamou++; return []; });
  ok(partes.length === 0 && chamou === 0, "lista vazia não pergunta nada"); }
{ let max = 0, j = 0; await emLotes([1, 2, 3, 4, 5, 6], 1, async () => { j++; max = Math.max(max, j); await dorme(5); j--; }, 2);
  ok(max === 2, "o limite de pedidos juntos é de quem chama", max); }
{ const r = await emLotes([1, 2, 3], 1, async x => { if (x[0] === 2) throw new Error("boom"); return x; }).then(() => "passou", e => e.message);
  ok(r === "boom", "lote que falha é a leitura falhando — não volta meia lista calada", r); }

console.log("9) com o PALPITE de quantas linhas eram da última vez: sem pedir o total, e já a primeira página junto");
{ const b = banco(6440); let primeira = null, quando = -1;
  const r = await lerPaginas(b.busca, "u", {}, { palpite: 6440, aoPrimeira: l => { primeira = l.length; quando = b.pedidos.length; } });
  ok(r.ok && r.linhas.length === 6440 && r.linhas.every((x, i) => x.i === i), "as 6.440 linhas, na ordem", r.linhas?.length);
  ok(b.comTotal === 0, "o total NÃO é pedido (numa view, contar custa uma conta a mais)", b.comTotal);
  ok(b.pedidos.length === 7 && b.pedidos.find(p => p.de === 1000)?.comAZeroNoAr === true, "sete pedidos, e a segunda página sai com a primeira ainda no ar", b.pedidos.map(p => [p.de, p.comAZeroNoAr]));
  ok(primeira === 1000, "quem chama recebe a primeira página assim que ela chega", primeira); }
{ const b = banco(6440); const r = await lerPaginas(b.busca, "u", {}, { palpite: 3000 });
  ok(r.ok && r.linhas.length === 6440 && r.linhas.every((x, i) => x.i === i), "palpite PEQUENO (a tabela cresceu): segue lendo até o fim", r.linhas?.length); }
{ const b = banco(2400); const r = await lerPaginas(b.busca, "u", {}, { palpite: 9000 });
  ok(r.ok && r.linhas.length === 2400, "palpite GRANDE (a tabela encolheu): fica com o que existe", r.linhas?.length); }
{ const b = banco(700); const r = await lerPaginas(b.busca, "u", {}, { palpite: 700 });
  ok(r.ok && r.linhas.length === 700 && b.pedidos.length === 1, "tabela pequena: um pedido", b.pedidos.length); }
{ const b = banco(5000); const r = await lerPaginas(b.busca, "u", {}, { palpite: 5000 });
  ok(r.ok && r.linhas.length === 5000, "múltiplo exato de mil: as 5.000, sem faltar nem sobrar", { n: r.linhas?.length, pedidos: b.pedidos.length }); }
{ const b = banco(6440, { falhaNa: 3000 }); const r = await lerPaginas(b.busca, "u", {}, { palpite: 6440 });
  ok(!r.ok && r.status === 500, "uma página que falha continua sendo a leitura inteira falhando", r.ok); }
{ const b = banco(6440); const r = await lerPaginas(b.busca, "u", {}, { palpite: 0 });
  ok(r.ok && r.linhas.length === 6440 && b.comTotal === 1, "sem palpite (primeira vez): o caminho de sempre, pedindo o total", b.comTotal); }
{ const b = banco(90000); await lerPaginas(b.busca, "u", {}, { palpite: 90000 });
  ok(b.maxJuntos <= 8, "nunca mais de oito pedidos ao mesmo tempo, mesmo com palpite enorme", b.maxJuntos); }

console.log(falhas ? `\n❌ ${falhas} FALHA(S)` : "\n✅ PASSOU");
process.exit(falhas ? 1 : 0);
