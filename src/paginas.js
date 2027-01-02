/* ════════════════════════════════════════════════════════════
   LER UMA TABELA INTEIRA COM AS PÁGINAS AO MESMO TEMPO   (02/01/2027)

   O banco entrega mil linhas por pedido. Até aqui cada leitura grande
   pedia uma página, esperava, pedia a seguinte — em FILA. Medido do
   computador do Bryan em 02/01/2027: cada pedido ao banco leva uns
   190 ms só de ida e volta, e oito pedidos juntos levam 450 ms no
   total (em fila seriam 1.500). O histórico do gráfico tem sete
   páginas: era mais de um segundo só esperando a vez.

   COMO: a primeira página pede também o TOTAL (`Prefer: count=exact`;
   o banco responde no cabeçalho `Content-Range: 0-999/6440`). Sabendo
   o total, as outras páginas saem juntas, seis de cada vez, e são
   coladas na ordem.

   O QUE NÃO MUDA:
   - a ordem: quem chama continua obrigado a mandar `order=` terminando
     numa chave única (a regra do CLAUDE.md); as páginas são coladas
     pela posição, não pela ordem de chegada;
   - falha: UMA página que falha é a leitura inteira falhando. Nunca
     volta meia tabela — devolve `{ok:false,status,texto}` e quem chama
     decide o que mostrar;
   - banco que não diz o total: lê em fila, como sempre.

   SÓ PARA TABELA OU VIEW LEVE. Contar o total custa ao banco mais uma
   passada pelo resultado; numa view pesada (as que releem a tabela de
   execuções) isso dobra a conta do primeiro pedido e as páginas juntas
   são várias contas pesadas ao mesmo tempo. Essas têm função própria
   no banco (um pedido só) ou continuam em fila.

   Recebe a função de buscar por fora para poder rodar sem navegador:
   node scripts/teste_paginas.mjs
   ════════════════════════════════════════════════════════════ */
const PAGINA = 1000, JUNTAS = 6;

const falha = async (res) => {
  let texto = ""; try { texto = await res.text(); } catch { /* corpo ilegível */ }
  return { ok: false, status: res.status, texto };
};

/* `palpite` (02/01/2027): quantas linhas a leitura teve DA ÚLTIMA VEZ.
   Medido no banco de verdade na foto da carteira (uma view): pedir o
   total custava 1 s a mais na primeira página (1.476 ms contra ~450).
   Com o palpite o total não é pedido e TODAS as páginas saem juntas, a
   primeira inclusive; se a tabela cresceu, segue em fila até a página
   curta; se encolheu, as páginas de sobra voltam vazias. Sem palpite
   (primeira vez) vale o caminho do total. `aoPrimeira` entrega a
   primeira página assim que ela chega, para quem só precisa do começo
   para disparar a leitura seguinte. */
const JUNTAS_PALPITE = 8, TETO_PALPITE = 60;
export async function lerPaginas(busca, url, cab = {}, { palpite = 0, aoPrimeira = null } = {}) {
  const pedir = (de, comTotal) => busca(url, { headers: { ...cab, Range: de + "-" + (de + PAGINA - 1), ...(comTotal ? { Prefer: "count=exact" } : {}) } });
  // Uma página: as linhas, `null` se a faixa passou do fim (416), ou a falha.
  const ler = async (de, comTotal) => {
    const res = await pedir(de, comTotal);
    if (res.status === 416) return { linhas: [], res };
    if (!res.ok && res.status !== 206) return { erro: await falha(res) };
    let d; try { d = await res.json(); } catch { d = null; }
    if (!Array.isArray(d)) return { erro: { ok: false, status: res.status, texto: "resposta inesperada do banco" } };
    return { linhas: d, res };
  };
  const avisar = l => { if (aoPrimeira) { try { aoPrimeira(l); } catch { /* o aviso não derruba a leitura */ } } };
  try {
    if (Number.isFinite(palpite) && palpite > 0) {
      const n = Math.min(TETO_PALPITE, Math.max(1, Math.ceil(palpite / PAGINA)));
      const partes = new Array(n); let prox = 0, erro = null;
      const operario = async () => { while (prox < n && !erro) { const k = prox++; const r = await ler(k * PAGINA, false); if (r.erro) { erro = r.erro; return; } partes[k] = r.linhas; if (k === 0) avisar(r.linhas); } };
      await Promise.all(Array.from({ length: Math.min(JUNTAS_PALPITE, n) }, operario));
      if (erro) return erro;
      const todas = [];
      for (const p of partes) { for (const x of p) todas.push(x); if (p.length < PAGINA) return { ok: true, linhas: todas }; }
      // Todas vieram cheias: há mais do que da última vez. Segue em fila.
      for (let de = n * PAGINA; ; de += PAGINA) {
        const r = await ler(de, false);
        if (r.erro) return r.erro;
        for (const x of r.linhas) todas.push(x);
        if (r.linhas.length < PAGINA) return { ok: true, linhas: todas };
      }
    }
    const p0 = await ler(0, true);
    if (p0.erro) return p0.erro;
    avisar(p0.linhas);
    const todas = p0.linhas.slice();
    if (p0.linhas.length < PAGINA) return { ok: true, linhas: todas };

    const m = /\/(\d+)\s*$/.exec(p0.res.headers?.get?.("content-range") || "");
    const total = m ? Number(m[1]) : null;
    let de = PAGINA;
    if (total !== null) {
      // As páginas que faltam, seis de cada vez, coladas na ordem.
      const inicios = []; for (let i = PAGINA; i < total; i += PAGINA) inicios.push(i);
      const partes = new Array(inicios.length); let prox = 0, erro = null;
      const operario = async () => { while (prox < inicios.length && !erro) { const k = prox++; const r = await ler(inicios[k], false); if (r.erro) { erro = r.erro; return; } partes[k] = r.linhas; } };
      await Promise.all(Array.from({ length: Math.min(JUNTAS, inicios.length) }, operario));
      if (erro) return erro;
      for (const p of partes) { for (const x of p) todas.push(x); if (p.length < PAGINA) return { ok: true, linhas: todas }; }
      // Veio o que o banco disse que havia: acabou. Só segue adiante se
      // chegou MAIS do que o total (a tabela cresceu no meio da leitura).
      if (todas.length <= total) return { ok: true, linhas: todas };
      de = todas.length;
    }
    // Sem total, ou a tabela cresceu no meio: segue em fila até a página curta.
    for (;; de += PAGINA) {
      const r = await ler(de, false);
      if (r.erro) return r.erro;
      for (const x of r.linhas) todas.push(x);
      if (r.linhas.length < PAGINA) return { ok: true, linhas: todas };
    }
  } catch (e) {
    return { ok: false, status: 0, texto: String(e?.message || e) };
  }
}

/* VÁRIOS PEDIDOS PEQUENOS, JUNTOS (02/01/2027). Quando a pergunta é
   "o que se sabe destas 300 ruas / destas 250 OS", a lista vai em
   lotes (a URL tem limite de tamanho). Os lotes iam um depois do
   outro; medido no banco de verdade, quatro lotes de ruas eram 2,5 s
   na aba Itinerário. Aqui saem até `juntos` de cada vez e o resultado
   volta NA ORDEM dos lotes, não na de chegada. Lote que falha (fn que
   levanta erro) é a leitura inteira falhando: quem quiser seguir sem
   ele trata o erro dentro da própria `fn`. */
export async function emLotes(itens, tam, fn, juntos = 4) {
  const lotes = [];
  for (let i = 0; i < itens.length; i += tam) lotes.push(itens.slice(i, i + tam));
  const partes = new Array(lotes.length);
  let prox = 0;
  const um = async () => { while (prox < lotes.length) { const k = prox++; partes[k] = await fn(lotes[k], k); } };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, juntos), lotes.length) }, um));
  return partes;
}
