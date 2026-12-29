/* ══════════════════════════════════════════════════════════
   A PREVISÃO DO FECHAMENTO DO IDG                    (28/12/2026)

   A aba IDG mostrava o índice do que JÁ foi executado. Isto olha para
   a frente: com o que está aberto na carteira, onde o mês pode fechar,
   e quantos serviços no prazo faltam para uma meta.

   O IDG é a MÉDIA das frentes (ISAPa, ISAPe, ISAPr) que têm serviço, e
   cada frente é dentro / (dentro + fora). A previsão respeita isso:
   é feita POR FRENTE e só depois tirada a média — a média esconde
   frentes errando em direções opostas (ver CLAUDE.md, IDG / ISAP).

   O QUE ENTRA, de cada frente:
     dentro, fora   o que já foi executado no mês (o índice de hoje)
     dívida (A)     abertos que JÁ estouraram: entram como FORA no dia
                    em que forem baixados
     salváveis (B)  abertos no prazo que vencem ATÉ O FIM DO MÊS: viram
                    dentro se feitos a tempo, fora se não
     depois (C)     abertos cujo prazo vence só no mês que vem: não
                    entram em cenário nenhum (podem nem ser executados
                    neste mês)

   OS TRÊS CENÁRIOS, todos contando a DÍVIDA INTEIRA como baixada neste
   mês (é o lado conservador: dívida que ficar para o mês seguinte
   melhora o número deste e piora o do próximo):
     pior     todos os salváveis estouram        D / (D+F+A+B)
     melhor   todos os salváveis saem no prazo   (D+B) / (D+F+A+B)
     ritmo    os salváveis saem no prazo na mesma proporção do mês
              até aqui (p = D/(D+F))              (D+p·B) / (D+F+A+B)
   Frente que ainda não fechou nada usa, no ritmo, o acerto somado das
   outras frentes.

   O QUE ELA NÃO SABE, e a tela diz: o que ainda vai ENTRAR até o fim
   do mês (supõe que entra e sai no mesmo ritmo, o que não mexe no
   percentual), e os expurgos que só aparecem depois da baixa.
   ══════════════════════════════════════════════════════════ */
export const FRENTES = ["ISAPa", "ISAPe", "ISAPr"];

export function fimDoMes(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
}

const semAcento = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

/* A carteira aberta contra a régua do ISAP. Casa pelo NOME sem acento
   (o pendente não traz o código do serviço), como a "dívida" da aba.
   `viraMs` é competência + (prazo+1) unidades — o mesmo +1 da carteira;
   `vencido` usa a fronteira da tela (já passou do minuto em que vira). */
export function abertosDaRegua(rawRows, regua, { agoraMs = Date.now(), atc = null } = {}) {
  const porNome = new Map((regua || []).map(r => [r.tss_busca || semAcento(r.tss), r]));
  const itens = []; let semRegua = 0;
  for (const r of rawRows || []) {
    if (atc !== null && Number(r["ATC"]) !== atc) continue;
    const ref = porNome.get(semAcento(r["TSS"]));
    if (!ref) { semRegua++; continue; }
    const m = String(r["Data de Competência"] || "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
    if (!m) continue;
    const comp = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime();
    const viraMs = comp + (Number(ref.prazo) + 1) * (ref.tipo_prazo === "DC" ? 1440 : 60) * 60000;
    itens.push({ r, indicador: ref.indicador, viraMs, vencido: agoraMs > viraMs,
      prazo: Number(ref.prazo), unidade: ref.tipo_prazo === "DC" ? "d" : "h" });
  }
  return { itens, semRegua };
}

const pct = (num, den) => (den > 0 ? 100 * num / den : null);
const media = v => { const ok = v.filter(x => x !== null); return ok.length ? ok.reduce((s, x) => s + x, 0) / ok.length : null; };

export function prever({ frentes, abertos, agoraMs = Date.now(), fimMesMs = fimDoMes(agoraMs) }) {
  const somaD = frentes.reduce((s, f) => s + f.dentro, 0), somaT = frentes.reduce((s, f) => s + f.dentro + f.fora, 0);
  const acertoGeral = somaT > 0 ? somaD / somaT : null;
  const fs = frentes.map(f => {
    const meus = (abertos || []).filter(a => a.indicador === f.id);
    const divida = meus.filter(a => a.vencido).length;
    const salv = meus.filter(a => !a.vencido && a.viraMs <= fimMesMs);
    const depois = meus.length - divida - salv.length;
    const T = f.dentro + f.fora, den = T + divida + salv.length;
    const p = T > 0 ? f.dentro / T : acertoGeral;
    return { id: f.id, dentro: f.dentro, fora: f.fora, divida, salvaveis: salv.length, depois,
      hoje: pct(f.dentro, T),
      pior: pct(f.dentro, den),
      melhor: pct(f.dentro + salv.length, den),
      ritmo: p === null ? null : pct(f.dentro + p * salv.length, den),
      _den: den, _salv: salv };
  });
  // Quantas frentes entram na média de cada cenário: a frente que hoje
  // está vazia mas tem carteira passa a contar quando for baixada.
  const nPrev = fs.filter(f => f._den > 0).length || 1;
  for (const f of fs) f.pesoDeUm = f._den > 0 ? 100 / f._den / nPrev : null;
  const lista = fs.flatMap(f => f._salv.map(a => ({ ...a, peso: f.pesoDeUm }))).sort((a, b) => a.viraMs - b.viraMs);
  const sai = fs.map(({ _den, _salv, ...f }) => f);
  return { frentes: sai, lista,
    hoje: media(sai.map(f => f.hoje)), pior: media(sai.map(f => f.pior)),
    melhor: media(sai.map(f => f.melhor)), ritmo: media(sai.map(f => f.ritmo)),
    completo: sai.filter(f => f.hoje !== null).length === FRENTES.length };
}

/* Quantos serviços NO PRAZO faltam para a frente chegar à meta, sem
   nenhum fora novo e com a dívida inteira baixada:
     (D + n) / (D + F + A + n) >= meta
   0 = já está lá. null = impossível (meta de 100% com fora na conta). */
export function faltamParaMeta({ dentro, fora, divida = 0 }, metaPct) {
  const T = dentro + fora + divida;
  if (T === 0) return 0;
  if (100 * dentro >= metaPct * T - 1e-9) return 0;
  if (metaPct >= 100) return null;
  return Math.ceil((metaPct * T - 100 * dentro) / (100 - metaPct) - 1e-9);
}
// Quantos serviços no prazo são precisos para "pagar" um fora e manter a meta.
export const custoDeUmFora = metaPct => (metaPct >= 100 ? null : metaPct / (100 - metaPct));

/* O índice de um conjunto de linhas da `v_idg_seguro`: cada frente é
   dentro / (dentro + fora), e o IDG é a média das frentes QUE TÊM
   serviço (frente vazia é null, não 0%). É a mesma conta da aba IDG,
   num lugar só — o cartão do fechamento do dia também a usa. Quem
   chama já filtrou período, unidade e espelho. */
export function indiceDasLinhas(linhas) {
  const frentes = FRENTES.map(id => {
    const g = (linhas || []).filter(r => r.indicador === id);
    const dentro = g.filter(r => r.veredito === "DENTRO").length;
    const fora = g.filter(r => r.veredito === "FORA").length;
    return { id, dentro, fora, exp: g.length - dentro - fora, total: g.length,
      pct: (dentro + fora) ? 100 * dentro / (dentro + fora) : null };
  });
  const validas = frentes.filter(f => f.pct !== null);
  return { frentes, completo: validas.length === FRENTES.length,
    media: validas.length ? validas.reduce((s, f) => s + f.pct, 0) / validas.length : null };
}
