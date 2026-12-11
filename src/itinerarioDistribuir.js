/* ── ITINERAR TUDO, POR PROXIMIDADE ─────────────────────────
   (Bryan, 11/12/2026: "todos os serviços tem de ser itinerados...
   separar por proximidade (SEMPRE) e não necessariamente tem que ser
   5 para cada equipe, se uma equipe está num bairro que tem 8
   serviços, compensa mais ou colocar tudo para ela, ou dividir para
   duas equipes para fazer aquela região".)

   Função pura, sem tela: recebe os serviços e os logins e devolve
   quem fica com o quê. Mora fora do App.jsx para poder ser rodada
   sozinha (scripts/teste_distribuir.mjs).

   A CONTA, em palavras:
   1. Cada login ganha um PONTO no mapa (o meio da região dele).
   2. Cada serviço vai para o login que o faz e cujo ponto está mais
      perto — só que login que já está com mais do que a parte dele
      "fica mais longe", e o serviço da beirada escorre para o vizinho.
   3. O ponto de cada login é refeito no meio do que ele recebeu, e a
      conta se repete até parar de mudar.
   Não existe teto: serviço que algum login faz SEMPRE sai com dono.

   A "parte" de cada login é só o que evita um login com 40 e o vizinho
   com 2 — não é meta. Ela é proporcional ao `peso` (o "cabe no dia" do
   cadastro): quem faz 12 por dia aguenta região maior que quem faz 3.

   O que ela NÃO faz, de propósito: olhar prazo. Prazo decide a ORDEM
   dentro da rota (`ordenarRota`), não quem recebe — foi o combinado. */

const RAD = Math.PI / 180;
// km, bom para as distâncias de um polo (erro < 0,1% em 30 km)
export const km = (a, b) => {
  const x = (b.lon - a.lon) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD);
  const y = (b.lat - a.lat) * RAD;
  return 6371 * Math.sqrt(x * x + y * y);
};

/* servicos: [{id, lat, lon, setor, bairro, elig:[índice de login,…]}]
   logins:   [{peso, fixos:[{lat,lon}|null,…]}]   fixos = o que já está no dia dele
   devolve:  {dono: Map(id → índice), semLogin:[id,…], voltas} */
export function distribuir(servicos, logins, { voltas = 25, aperto = 1.5 } = {}) {
  const dono = new Map(), semLogin = [];
  const n = logins.length;
  const comDono = servicos.filter(s => { if (!s.elig || !s.elig.length) { semLogin.push(s.id); return false; } return true; });
  const noMapa = comDono.filter(s => s.lat != null && s.lon != null);
  const semPonto = comDono.filter(s => !(s.lat != null && s.lon != null));

  // a parte de cada login: cada serviço é dividido entre quem o faz, pelo peso
  const peso = logins.map(l => Math.max(0.1, +l.peso || 1));
  const fixosN = logins.map(l => (l.fixos || []).length);
  const parte = fixosN.map(x => x);
  for (const s of comDono) {
    let tot = 0; for (const i of s.elig) tot += peso[i];
    for (const i of s.elig) parte[i] += peso[i] / tot;
  }

  // ── 1. o ponto de partida de cada login ──
  // Quem já tem serviço no dia começa no meio deles. Os outros são
  // semeados um a um, do mais especialista para o mais polivalente, no
  // serviço que está mais LONGE dos pontos já postos e em lugar CHEIO —
  // só "mais longe" poria o ponto no serviço isolado da ponta do mapa.
  const centro = new Array(n).fill(null);
  const meio = pts => { let a = 0, b = 0, k = 0; for (const p of pts) if (p && p.lat != null) { a += p.lat; b += p.lon; k++; } return k ? { lat: a / k, lon: b / k } : null; };
  for (let i = 0; i < n; i++) centro[i] = meio(logins[i].fixos || []);
  const doLogin = logins.map(() => []);
  for (const s of noMapa) for (const i of s.elig) doLogin[i].push(s);
  // vizinhança: quantos serviços há a até 1 km de cada um
  const cheio = new Map();
  for (const s of noMapa) { let k = 0; for (const o of noMapa) if (km(s, o) <= 1) k++; cheio.set(s.id, k); }
  const ordemSemente = [...Array(n).keys()].filter(i => !centro[i] && doLogin[i].length)
    .sort((a, b) => doLogin[a].length - doLogin[b].length || a - b);
  for (const i of ordemSemente) {
    let melhor = null, nota = -1;
    for (const s of doLogin[i]) {
      let d = Infinity;
      for (let j = 0; j < n; j++) if (centro[j]) d = Math.min(d, km(s, centro[j]));
      if (d === Infinity) d = 3;                              // o primeiro de todos: vale só o lugar cheio
      const v = Math.min(d, 6) * Math.sqrt(cheio.get(s.id));
      if (v > nota) { nota = v; melhor = s; }
    }
    centro[i] = { lat: melhor.lat, lon: melhor.lon };
  }

  // ── 2 e 3. distribui, refaz os pontos, repete ──
  let de = new Map(), feitas = 0;
  for (let v = 0; v < voltas; v++) {
    feitas = v + 1;
    const carga = fixosN.map(x => x), novo = new Map();
    // primeiro quem só tem um login possível; depois do mais "certo" (colado
    // num ponto) para o mais duvidoso — é o da beirada que escorre
    const fila = noMapa.map(s => {
      let d = Infinity; for (const i of s.elig) if (centro[i]) d = Math.min(d, km(s, centro[i]));
      return { s, d, um: s.elig.length === 1 ? 0 : 1 };
    }).sort((a, b) => a.um - b.um || a.d - b.d || (a.s.id < b.s.id ? -1 : 1));
    for (const { s } of fila) {
      let bi = s.elig[0], bc = Infinity;
      for (const i of s.elig) {
        const d = centro[i] ? km(s, centro[i]) : 4;
        const sobra = Math.max(0, (carga[i] + 1 - parte[i]) / Math.max(1, parte[i]));
        const c = (d + 0.15) * (1 + aperto * sobra);         // +150 m: senão quem está em cima do ponto nunca escorre
        if (c < bc) { bc = c; bi = i; }
      }
      novo.set(s.id, bi); carga[bi]++;
    }
    let mudou = 0; for (const [id, i] of novo) if (de.get(id) !== i) mudou++;
    de = novo;
    const grupos = logins.map(l => [...(l.fixos || [])]);
    for (const s of noMapa) grupos[de.get(s.id)].push(s);
    for (let i = 0; i < n; i++) { const m = meio(grupos[i]); if (m) centro[i] = m; }
    if (!mudou) break;
  }
  for (const [id, i] of de) dono.set(id, i);

  // ── serviço sem ponto no mapa: vai com quem já tem mais do mesmo setor,
  //    depois do mesmo bairro; não havendo, com quem está mais folgado ──
  const carga = fixosN.map(x => x); for (const i of dono.values()) carga[i]++;
  const conta = campo => { const m = new Map(); for (const s of noMapa) { const k = s[campo]; if (!k) continue; const i = dono.get(s.id); const c = m.get(k) || new Map(); c.set(i, (c.get(i) || 0) + 1); m.set(k, c); } return m; };
  const porSetor = conta("setor"), porBairro = conta("bairro");
  for (const s of semPonto) {
    let bi = -1, bn = 0;
    for (const m of [porSetor.get(s.setor), porBairro.get(s.bairro)]) {
      if (!m || bi >= 0) continue;
      for (const i of s.elig) { const q = m.get(i) || 0; if (q > bn) { bn = q; bi = i; } }
    }
    if (bi < 0) { let f = Infinity; for (const i of s.elig) { const r = carga[i] / Math.max(0.1, parte[i]); if (r < f) { f = r; bi = i; } } }
    dono.set(s.id, bi); carga[bi]++;
  }
  return { dono, semLogin, voltas: feitas, parte };
}

/* A ordem de visita: sai da `partida` (o canteiro) e vai sempre ao mais
   perto. `primeiro(c)` diz quem tem de ser feito antes (vence no dia,
   agendado, ouvidoria): esses são visitados primeiro, também pelo mais
   perto, e a rota segue dali para o resto. Sem ponto no mapa vai para o
   fim do grupo dele. */
export function ordenarRota(lista, partida, primeiro = () => false) {
  const out = []; let ref = partida || null;
  for (const grupo of [lista.filter(primeiro), lista.filter(c => !primeiro(c))]) {
    const resto = grupo.filter(c => c.lat != null), sem = grupo.filter(c => c.lat == null);
    if (!ref && resto.length) ref = resto[0];
    while (resto.length) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < resto.length; j++) { const d = km(ref, resto[j]); if (d < bd) { bd = d; bi = j; } }
      const c = resto.splice(bi, 1)[0]; out.push(c); ref = c;
    }
    out.push(...sem);
  }
  return out;
}
