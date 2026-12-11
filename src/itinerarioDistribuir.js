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

   O que ela NÃO faz, de propósito: olhar prazo — nem para dividir, nem
   para ordenar a rota. A primeira versão punha na frente da rota o que
   vencia no dia; no primeiro itinerário de verdade isso fez a equipe ir
   a um serviço, atravessar para longe e voltar ao vizinho do primeiro.
   (Bryan, 11/12/2026: "sem sentido, isso precisa melhorar muito".)
   A ORDEM É SÓ PROXIMIDADE.

   "PERTO" É PELA RUA quando o chamador passa `dist` (a tabela do
   src/itinerarioRede.js); sem ela, é linha reta. Com distância pela rua
   não existe "ponto médio" de um grupo, então o ponto de cada login é
   um dos serviços dele: o que está mais no meio dos outros. */

const RAD = Math.PI / 180;
// km, bom para as distâncias de um polo (erro < 0,1% em 30 km)
export const km = (a, b) => {
  const x = (b.lon - a.lon) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD);
  const y = (b.lat - a.lat) * RAD;
  return 6371 * Math.sqrt(x * x + y * y);
};

/* servicos: [{id, lat, lon, setor, bairro, elig:[índice de login,…]}]
   logins:   [{peso, fixos:[{lat,lon}|null,…]}]   fixos = o que já está no dia dele
   dist:     (a, b) → km entre dois desses objetos (serviço ou fixo); padrão: linha reta
   devolve:  {dono: Map(id → índice), semLogin:[id,…], voltas} */
export function distribuir(servicos, logins, { voltas = 25, aperto = 1.5, dist = km } = {}) {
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

  // o ponto do grupo que está mais no meio dos outros (menor soma de distâncias).
  // Grupo grande demais é amostrado: a conta é o quadrado do tamanho.
  const meio = pts => {
    const v = pts.filter(p => p && p.lat != null); if (!v.length) return null;
    const am = v.length > 60 ? v.filter((_, i) => i % Math.ceil(v.length / 60) === 0) : v;
    let melhor = v[0], soma = Infinity;
    for (const c of v) { let t = 0; for (const o of am) { t += dist(c, o); if (t >= soma) break; } if (t < soma) { soma = t; melhor = c; } }
    return melhor;
  };
  const doLogin = logins.map(() => []);
  for (const s of noMapa) for (const i of s.elig) doLogin[i].push(s);
  // quem DISPUTA serviço com quem: só esses se empurram na hora de escolher
  // o ponto de partida. O login de desobstrução não tem por que afastar o
  // de vazamento — e afastando, os dois de vazamento nasciam no mesmo bairro.
  const disputa = logins.map(() => new Set());
  for (const s of comDono) for (const i of s.elig) for (const j of s.elig) if (i !== j) disputa[i].add(j);
  // vizinhança: quantos serviços QUE O LOGIN FAZ há a até 1 km de cada um
  const cheioDe = i => { const m = new Map(); for (const s of doLogin[i]) { let k = 0; for (const o of doLogin[i]) if (dist(s, o) <= 1) k++; m.set(s.id, k); } return m; };

  /* UMA RODADA: semeia um ponto por login, distribui, refaz os pontos,
     repete. O resultado depende de onde os pontos nascem — duas sementes
     no mesmo bairro e a conta para numa divisão torta, com os dois logins
     misturados nos dois bairros (aconteceu no teste). Por isso são QUATRO
     rodadas, semeando de jeitos diferentes, e fica a de menor soma das
     distâncias de cada serviço ao ponto do seu login. */
  const rodada = (crescente, peloCheio) => {
    const centro = new Array(n).fill(null);
    for (let i = 0; i < n; i++) centro[i] = meio(logins[i].fixos || []);
    // do mais especialista para o mais polivalente (ou o contrário), cada um
    // nasce no serviço mais LONGE dos pontos de quem disputa com ele — e,
    // em duas das rodadas, em lugar CHEIO: só "mais longe" põe o ponto no
    // serviço isolado da ponta do mapa.
    const ordem = [...Array(n).keys()].filter(i => !centro[i] && doLogin[i].length)
      .sort((a, b) => (crescente ? 1 : -1) * (doLogin[a].length - doLogin[b].length) || a - b);
    for (const i of ordem) {
      const cheio = peloCheio ? cheioDe(i) : null;
      let melhor = null, nota = -1;
      for (const s of doLogin[i]) {
        let d = Infinity;
        for (const j of disputa[i]) if (centro[j]) d = Math.min(d, dist(s, centro[j]));
        if (d === Infinity) d = 3;                            // ninguém disputando ainda: vale só o lugar cheio
        const v = (peloCheio ? Math.min(d, 6) * Math.sqrt(cheio.get(s.id)) : d) + 1e-9 * (cheio ? cheio.get(s.id) : 0);
        if (v > nota) { nota = v; melhor = s; }
      }
      centro[i] = melhor;
    }
    let de = new Map(), feitas = 0;
    for (let v = 0; v < voltas; v++) {
      feitas = v + 1;
      const carga = fixosN.map(x => x), novo = new Map();
      // primeiro quem só tem um login possível; depois do mais "certo" (colado
      // num ponto) para o mais duvidoso — é o da beirada que escorre
      const fila = noMapa.map(s => {
        let d = Infinity; for (const i of s.elig) if (centro[i]) d = Math.min(d, dist(s, centro[i]));
        return { s, d, um: s.elig.length === 1 ? 0 : 1 };
      }).sort((a, b) => a.um - b.um || a.d - b.d || (a.s.id < b.s.id ? -1 : 1));
      for (const { s } of fila) {
        let bi = s.elig[0], bc = Infinity;
        for (const i of s.elig) {
          const d = centro[i] ? dist(s, centro[i]) : 4;
          const sobra = Math.max(0, (carga[i] + 1 - parte[i]) / Math.max(1, parte[i]));
          const c = (d + 0.15) * (1 + aperto * sobra);       // +150 m: senão quem está em cima do ponto nunca escorre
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
    let soma = 0; for (const s of noMapa) { const c = centro[de.get(s.id)]; if (c) soma += dist(s, c); }
    return { de, soma, feitas };
  };
  let melhor = null;
  for (const [crescente, peloCheio] of [[true, true], [false, true], [true, false], [false, false]]) {
    const r = rodada(crescente, peloCheio);
    if (!melhor || r.soma < melhor.soma - 1e-9) melhor = r;
  }
  const de = melhor.de, feitas = melhor.feitas;

  /* ── CADA SERVIÇO COM O VIZINHO DELE ──
     (Bryan, 11/12/2026, mostrando uma rota de 10 paradas em que 6 estavam
     juntas e 4 soltas em volta: "ficou muito melhor do que jogar essa
     quantidade nessa distância". Perguntado para onde vão os soltos:
     "para o login que tem serviço mais perto dele, mesmo que esse login
     fique com mais".)
     A divisão de cima olha o PONTO de cada login e a parte de cada um.
     Aqui o que manda são os vizinhos: se os serviços mais próximos deste
     estão na lista de OUTRO login que também o faz — e bem mais perto
     (30%) que os mais próximos da própria lista —, ele muda de lista. Não
     olha quantos cada um tem. Um por vez, e o seguinte já vê a mudança:
     senão dois vizinhos de listas diferentes trocariam de lugar para
     sempre.

     "OS vizinhos" são os TRÊS mais próximos de cada lista (a média), não
     o mais próximo só. Com um só, um serviço perdido no bairro de outro
     login — o cavalete que o login do bairro não faz — puxava os vizinhos
     um a um para a lista de quem está a 12 km. Aconteceu no teste. Com
     três, um perdido não puxa ninguém: os outros dois dele estão longe. */
  const grupo = logins.map(l => (l.fixos || []).filter(p => p && p.lat != null));
  for (const s of noMapa) grupo[de.get(s.id)].push(s);
  const maisPerto = (s, i) => {
    let a = Infinity, b = Infinity, c = Infinity, n = 0;
    for (const o of grupo[i]) if (o !== s) { const x = dist(s, o); n++; if (x < a) { c = b; b = a; a = x; } else if (x < b) { c = b; b = x; } else if (x < c) c = x; }
    return n === 0 ? Infinity : n === 1 ? a : n === 2 ? (a + b) / 2 : (a + b + c) / 3;
  };
  let mudaram = 0;
  for (let passada = 0; passada < 6; passada++) {
    let agora = 0;
    for (const s of noMapa) {
      if (s.elig.length < 2) continue;
      const meu = de.get(s.id), dMeu = maisPerto(s, meu);
      let bi = -1, bd = Infinity;
      for (const i of s.elig) if (i !== meu) { const d = maisPerto(s, i); if (d < bd) { bd = d; bi = i; } }
      // sozinho na lista: só sai se houver vizinho a menos de 1 km — senão é ele a região desse login
      if (bi >= 0 && (dMeu === Infinity ? bd <= 1 : bd < 0.7 * dMeu)) {
        grupo[meu].splice(grupo[meu].indexOf(s), 1); grupo[bi].push(s); de.set(s.id, bi); agora++;
      }
    }
    mudaram += agora;
    if (!agora) break;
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
  return { dono, semLogin, voltas: feitas, parte, mudaram };
}

/* A ORDEM DE VISITA — só proximidade.
   Sai da `partida` (o canteiro) e vai sempre ao mais perto; depois a
   rota é passada a limpo: enquanto desfazer um cruzamento (inverter um
   trecho) encurtar o caminho, desfaz. "Sempre o mais perto" sozinho
   deixa para o fim o serviço que ficou para trás, e a equipe volta.
   Sem partida, começa numa das pontas da região — não no meio dela.
   Sem ponto no mapa vai para o fim. */
export function ordenarRota(lista, partida, dist = km) {
  const com = lista.filter(c => c.lat != null), sem = lista.filter(c => c.lat == null);
  if (com.length < 2) return [...com, ...sem];
  let ini = partida || null;
  if (!ini) {                                   // uma ponta: o mais longe do mais longe
    let a = com[0], b = a, d = -1;
    for (const c of com) { const x = dist(a, c); if (x > d) { d = x; b = c; } }
    ini = b;
  }
  const resto = [...com], rota = []; let ref = ini;
  while (resto.length) {
    let bi = 0, bd = Infinity;
    for (let j = 0; j < resto.length; j++) { const d = resto[j] === ref ? -1 : dist(ref, resto[j]); if (d < bd) { bd = d; bi = j; } }
    ref = resto.splice(bi, 1)[0]; rota.push(ref);
  }
  // passar a limpo (2-opt, caminho aberto com o começo preso na partida)
  const D = (i, j) => dist(i < 0 ? ini : rota[i], rota[j]);
  const n = rota.length; let melhorou = true, voltas = 0;
  while (melhorou && voltas++ < 60) {
    melhorou = false;
    for (let i = partida ? 0 : 1; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
      // inverter rota[i..j]: troca as ligações (i-1,i) e (j,j+1) por (i-1,j) e (i,j+1)
      const antes = (i > 0 || partida ? D(i - 1, i) : 0) + (j + 1 < n ? D(j, j + 1) : 0);
      const depois = (i > 0 || partida ? D(i - 1, j) : 0) + (j + 1 < n ? D(i, j + 1) : 0);
      if (depois < antes - 1e-6) { for (let a = i, b = j; a < b; a++, b--) { const t = rota[a]; rota[a] = rota[b]; rota[b] = t; } melhorou = true; }
    }
  }
  return [...rota, ...sem];
}

/* OS GRUPOS DA ROTA.
   Mesmo com cada serviço indo para quem tem o vizinho mais perto, a lista
   de um login não é sempre um bairro só: sobra o serviço solto que não é
   vizinho de ninguém, e às vezes um segundo punhado de serviços longe do
   primeiro. Todos continuam com o login (todo serviço tem de estar
   itinerado), mas a rota NÃO costura tudo num caminho só: no exemplo do
   Bryan, 6 paradas juntas davam 5 km; com 4 soltas em volta, 16.
   A lista sai em pedaços: o GRUPO PRINCIPAL primeiro, depois os outros
   grupos, e por último os SOLTOS (os que ficaram sozinhos).

   Como se corta: ordena a rota inteira e olha os trechos entre uma parada
   e a seguinte. SALTO é o trecho com mais de 2 km E mais que o dobro de
   um trecho curto típico dessa rota (o do primeiro quarto, em ordem de
   tamanho). Os saltos cortam a rota em pedaços; o menor sai, a rota é
   refeita sem ele, e repete enquanto houver salto — o que sobra é um
   grupo. O que saiu passa pela mesma conta, e vira o grupo seguinte.

   A RÉGUA DO SALTO É TIRADA UMA VEZ, DA ROTA INTEIRA DO LOGIN. Tirada de
   novo a cada volta ela encolhe, e a rota acaba descascada até sobrar
   meia dúzia de vizinhos de porta. E é "o dobro do trecho típico", não
   só os 2 km, para a lista da zona rural — onde tudo fica a 3 km de
   tudo — não virar uma pilha de soltos.

   No exemplo dele a régua dá 2 km e ficam juntas as 6 que ele deixou
   mais a 9ª, que está a 1,6 km do grupo — a mesma distância que a 6ª
   está da 5ª. As outras três saem como soltas.

   devolve {grupos:[[…],[…]], soltos:[…], sem:[…], salto}: cada grupo na
   ordem de visita (o primeiro sai da `partida`), os soltos do mais perto
   do fim do último grupo para o mais distante, os sem ponto no mapa, e a
   régua usada (km). */
function descascar(lista, partida, dist, lim) {
  let grupo = lista, rota = ordenarRota(grupo, partida, dist); const fora = [];
  for (let v = 0; v < 80 && rota.length >= 2; v++) {
    const pedacos = [[rota[0]]];
    for (let i = 1; i < rota.length; i++) { if (dist(rota[i - 1], rota[i]) > lim) pedacos.push([]); pedacos[pedacos.length - 1].push(rota[i]); }
    if (pedacos.length < 2) break;
    let menor = pedacos[0]; for (const b of pedacos) if (b.length <= menor.length) menor = b;     // empate: o mais do fim da rota
    fora.push(...menor);
    const tira = new Set(menor); grupo = grupo.filter(c => !tira.has(c));
    rota = ordenarRota(grupo, partida, dist);
  }
  return { rota, fora };
}
export function gruposDaRota(lista, partida, dist = km) {
  const com = lista.filter(c => c.lat != null), sem = lista.filter(c => c.lat == null);
  if (com.length < 3) return { grupos: com.length ? [ordenarRota(com, partida, dist)] : [], soltos: [], sem, salto: 2 };
  const toda = ordenarRota(com, partida, dist);
  const trechos = toda.slice(1).map((c, i) => dist(toda[i], c)).sort((a, b) => a - b);
  const salto = Math.max(2, 2 * trechos[Math.floor((trechos.length - 1) / 4)]);
  const grupos = [], soltos = []; let resto = com;
  while (resto.length) {
    const { rota, fora } = descascar(resto, null, dist, salto);
    if (rota.length > 1 || !grupos.length) grupos.push(rota); else soltos.push(...rota);
    resto = fora;
  }
  // o principal é o MAIOR (a conta de cima acha primeiro o maior pedaço da
  // primeira passada, que nem sempre termina sendo o maior grupo) — e é ele
  // que sai da partida
  grupos.sort((a, b) => b.length - a.length);
  if (partida && grupos[0].length > 1) grupos[0] = ordenarRota(grupos[0], partida, dist);
  const fim = grupos[grupos.length - 1].slice(-1)[0];
  return { grupos, soltos: soltos.length > 1 ? ordenarRota(soltos, fim, dist) : soltos, sem, salto };
}

/* Quanto mede a rota, em km (da partida ao último, na ordem dada). */
export function tamanhoDaRota(rota, partida, dist = km) {
  let t = 0, ref = partida || null;
  for (const c of rota) { if (c.lat == null) continue; if (ref) t += dist(ref, c); ref = c; }
  return t;
}
