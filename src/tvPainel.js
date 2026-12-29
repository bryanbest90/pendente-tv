/* ══════════════════════════════════════════════════════════
   MODO TV — a conta do painel                          (29/12/2026)

   (Bryan, depois de ver a demonstração: "pode colocar as outras duas
   modificações".)

   Um painel para ficar ligado na parede: sem menu, letras grandes, e
   tudo se atualiza sozinho. Aqui fica só a conta; a tela é o
   src/telas/Tv.jsx.

   O QUE É DE AGORA E O QUE É DE ONTEM — e o painel escreve qual é qual:
   · a CARTEIRA (total, no prazo, fora, vencem hoje) é a de agora,
     relida de hora em hora, pela mesma régua da Pendente;
   · "HOJE NA RUA" junta o Resumo do Dia (`em_rua`, das 08:30) com a
     carteira de agora: de cada equipe, quantos serviços saíram com ela
     de manhã e quantos JÁ SAÍRAM DA CARTEIRA. Não é "executados":
     sair da carteira pode ser cancelamento ou baixa sem execução;
   · as BAIXAS ("quem mais executou") são de ONTEM. O robô de execuções
     roda uma vez, às 00:30 — durante o dia o banco não tem as baixas
     de hoje, e o quadro diz "ontem".

   O MAPA É SEMPRE O DE AGORA, E GIRA POR FRENTE, de minuto em minuto.
   (Bryan, 29/12/2026, 11:12: "o modo-tv deve mostrar como está o mapa
   na hora, e ele vai trocando de frente, não de família, de minuto em
   minuto, não mostrar o replay, o replay deixa lá onde está mesmo".)
   A primeira versão alternava a carteira com o replay de ontem; durou
   uma hora. O replay é só da aba Produção.

   "SAIU COM A EQUIPE DE MANHÃ" segue a regra da aba Carteira (a coluna
   8h30): o serviço do Resumo do Dia conta se está na foto de ONTEM ou
   na carteira de agora. SEM A FOTO DE ONTEM não dá para saber quem já
   saiu (tudo pareceria "ainda na carteira"), e o painel diz isso em
   vez de mostrar zero.

   Roda sozinho:  node scripts/teste_tv.mjs
   ══════════════════════════════════════════════════════════ */
import { tempo } from "./prazo.js";

const chaveDe = (os, tss, norm) => String(os ?? "").trim() + "|" + norm(String(tss ?? ""));

/* Os três números de capa, pela mesma conta da Pendente: total = no
   prazo + fora (serviço sem prazo nenhum não entra em nenhum dos dois). */
export function resumoDaCarteira(rows, top = 4) {
  let noPrazo = 0, fora = 0, semPrazo = 0; const fam = new Map();
  for (const r of rows || []) {
    const t = tempo(r["Tempo Residual"]);
    if (t === "prazo") noPrazo++; else if (t === "fora") fora++; else { semPrazo++; continue; }
    const f = String(r["Família"] ?? "").trim() || "(sem família)";
    const o = fam.get(f) || { nome: f, fora: 0, total: 0 }; o.total++; if (t === "fora") o.fora++; fam.set(f, o);
  }
  const familiasFora = [...fam.values()].filter(f => f.fora > 0).sort((a, b) => b.fora - a.fora || (a.nome < b.nome ? -1 : 1)).slice(0, top);
  return { total: noPrazo + fora, noPrazo, fora, semPrazo, familiasFora };
}

/* Os SERVIÇOS com mais fora do prazo dentro de um pedaço da carteira
   (as linhas de uma frente). É o que a lista do quadro da esquerda
   mostra quando o mapa está numa frente: dentro de "Vazamento" a
   família é quase sempre uma só, e quem diz onde está o atraso é o
   serviço. Mesma contagem do resumoDaCarteira (sem prazo não entra). */
export function servicosFora(rows, top = 6) {
  const m = new Map();
  for (const r of rows || []) {
    const t = tempo(r["Tempo Residual"]); if (t !== "prazo" && t !== "fora") continue;
    const n = String(r["TSS"] ?? "").trim() || "(sem serviço)";
    const o = m.get(n) || { nome: n, fora: 0, total: 0 }; o.total++; if (t === "fora") o.fora++; m.set(n, o);
  }
  return [...m.values()].filter(x => x.fora > 0).sort((a, b) => b.fora - a.fora || (a.nome < b.nome ? -1 : 1)).slice(0, top);
}

/* Hoje na rua. `emRua` = o Resumo do Dia de hoje (null = ainda lendo);
   `carteira` = TODAS as linhas da carteira de agora (sem filtro de
   família: com filtro, serviço escondido pareceria "saiu");
   `fotoOntem` = a foto de ontem (null/[] = não há). */
export function equipesDeHoje({ emRua, carteira, fotoOntem, norm, agoraMs = Date.now(), horaDoResumo = 9 }) {
  if (emRua === null || emRua === undefined) return { estado: "lendo", equipes: [] };
  if (!emRua.length) return { estado: new Date(agoraMs).getHours() < horaDoResumo ? "cedo" : "semResumo", equipes: [] };
  const agora = new Set(), osAgora = new Set(), ontem = new Set(), osOntem = new Set();
  for (const r of carteira || []) { agora.add(chaveDe(r["Número OS"], r["TSS"], norm)); osAgora.add(String(r["Número OS"] ?? "").trim()); }
  for (const r of fotoOntem || []) { ontem.add(chaveDe(r.numero_os, r.tss, norm)); osOntem.add(String(r.numero_os ?? "").trim()); }
  const sabeSaidas = ontem.size > 0;
  const porEq = new Map(), vistos = new Set();
  for (const e of emRua) {
    const os = String(e.numero_os ?? "").trim(); if (!os) continue;
    const nome = String(e.equipe ?? "").trim() || "(sem equipe)";
    const tss = norm(String(e.tss ?? ""));
    const unico = nome + "\u0000" + os + "|" + tss; if (vistos.has(unico)) continue; vistos.add(unico);
    // o resumo às vezes vem sem o serviço: aí vale a OS
    const estaAgora = tss ? agora.has(os + "|" + tss) : osAgora.has(os);
    const estavaOntem = tss ? ontem.has(os + "|" + tss) : osOntem.has(os);
    if (!estaAgora && !estavaOntem) continue;       // nunca esteve na carteira que a gente conhece
    const o = porEq.get(nome) || { nome, plano: 0, sairam: 0 }; o.plano++; if (!estaAgora) o.sairam++; porEq.set(nome, o);
  }
  const equipes = [...porEq.values()].sort((a, b) => b.plano - a.plano || (a.nome < b.nome ? -1 : 1));
  return { estado: "ok", sabeSaidas, equipes, nEquipes: equipes.length,
    plano: equipes.reduce((s, e) => s + e.plano, 0), sairam: sabeSaidas ? equipes.reduce((s, e) => s + e.sairam, 0) : null };
}

/* Os pontos da carteira de agora no desenho. Verde no prazo, âmbar
   (pulsando) o que vence hoje, vermelho fora — todos do MESMO tamanho
   (regra do Mapa, 11/12/2026). O vermelho é desenhado por último.
   `coords` é o mapa da v_pendente_mapa (chave: OS + \u0000 + serviço);
   `vencemHoje` é um Set com as mesmas chaves. */
export const chaveDoPonto = r => String(r["Número OS"]) + "\u0000" + String(r["TSS"] ?? "").trim();
export function pontosDaCarteira({ rows, coords, projetar, vencemHoje, cores }) {
  const v = [], a = [], f = [];
  for (const r of rows || []) {
    const k = String(r["Número OS"]) + "\u0000" + String(r["TSS"] ?? "").trim();
    const c = coords?.get(k); if (!c) continue;
    const [x, y] = projetar(c[0], c[1]); if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const t = tempo(r["Tempo Residual"]);
    // `lin` é a linha da carteira: é dela que sai a dica de quem passa o mouse no ponto
    if (t === "fora") f.push({ x, y, cor: cores.fora, r: 2.8, lin: r, sit: "fora" });
    else if (vencemHoje?.has(k)) a.push({ x, y, cor: cores.hoje, r: 2.8, pulsa: true, lin: r, sit: "hoje" });
    else if (t === "prazo") v.push({ x, y, cor: cores.prazo, r: 2.8, lin: r, sit: "prazo" });
  }
  return [...v, ...a, ...f];
}

/* A carteira partida por FRENTE, para o mapa girar. `regras` é o
   FRENTE_REGRA do núcleo (família, serviço) → está na frente?; `ordem`
   é a ordem das frentes. A lista começa em TODAS e termina em OUTROS —
   o que não é de frente nenhuma (DESOBSTRUÇÃO, por exemplo): sem ele
   esses serviços nunca apareceriam no mapa. As frentes são as da aba
   Carteira, e como lá um serviço pode estar em mais de uma (a ligação
   de água é pelo serviço, as outras pela família): a soma das frentes
   pode passar do total. */
export function frentesDaCarteira(rows, regras, ordem) {
  const conta = lista => { let noPrazo = 0, fora = 0; for (const r of lista) { const t = tempo(r["Tempo Residual"]); if (t === "prazo") noPrazo++; else if (t === "fora") fora++; }
    return { total: noPrazo + fora, noPrazo, fora }; };
  const todas = rows || [], usados = new Set();
  const frentes = ordem.map(id => { const l = todas.filter(r => regras[id](r["Família"], r["TSS"])); l.forEach(r => usados.add(r));
    return { id, nome: id, rows: l, ...conta(l) }; });
  const resto = todas.filter(r => !usados.has(r));
  return [{ id: "TODAS", nome: "Todas as frentes", rows: todas, ...conta(todas) }, ...frentes,
    ...(resto.length ? [{ id: "OUTROS", nome: "Outros serviços", rows: resto, ...conta(resto) }] : [])];
}

/* Qual frente o mapa mostra agora. Sai do relógio, não de um contador:
   recarregar a página não reinicia o giro, e duas TVs lado a lado
   mostram a mesma frente. Frente sem serviço nenhum não entra no giro
   (um minuto de mapa vazio não informa nada). */
export function frenteDaVez(agoraMs, frentes, seg = 60) {
  const giro = frentes.filter(f => f.rows.length > 0);
  if (!giro.length) return { id: frentes[0]?.id ?? null, frac: 0, i: 0, n: 0 };
  const t = agoraMs / 1000 / seg, i = Math.floor(t) % giro.length;
  return { id: giro[i].id, frac: t - Math.floor(t), i, n: giro.length };
}

/* Qual frente o mapa mostra, contando com quem está mexendo.
   (Bryan, 29/12/2026, 13:38: "ao invés de ter aquele dropbox para
   selecionar a frente, é melhor as frentes serem clicáveis nos cards
   ali embaixo".)
   · `modo` = "girar", ou a frente em que alguém clicou: o mapa PARA
     nela até clicarem de novo. Frente que deixou de ter serviço não
     prende o mapa num quadro vazio: volta a girar.
   · com o mouse mexendo em cima do mapa (`mouseMs` = a última vez), a
     frente NÃO troca por `seguraMs`: quem está lendo um ponto não o vê
     sumir. Mouse esquecido em cima do mapa não segura nada — vale o
     movimento, não a posição.
   Devolve {id, frac, parado}: `parado` = "fixa", "mouse" ou null;
   `frac` (quanto do minuto já passou) é null enquanto o mouse segura. */
export function frenteNoMapa({ agoraMs, frentes, seg = 60, modo = "girar", atual = null, mouseMs = 0, seguraMs = 20000 }) {
  const tem = id => frentes.find(f => f.id === id && f.rows.length > 0);
  const fixa = modo !== "girar" ? tem(modo) : null;
  if (fixa) return { id: fixa.id, frac: 0, parado: "fixa" };
  if (atual != null && agoraMs - mouseMs < seguraMs && agoraMs >= mouseMs && tem(atual)) return { id: atual, frac: null, parado: "mouse" };
  const v = frenteDaVez(agoraMs, frentes, seg);
  return { id: v.id, frac: v.frac, parado: null };
}

// "há 12 min"; âmbar a partir de 3 horas (duas rodadas perdidas), como no cabeçalho da Pendente.
export function idadeDaCarga(updatedAt, agoraMs) {
  const t = Date.parse(updatedAt || ""); if (!Number.isFinite(t)) return null;
  const min = Math.floor((agoraMs - t) / 60000); if (min < 0) return null;
  const txt = min < 60 ? `há ${min} min` : min < 2880 ? `há ${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}` : `há ${Math.floor(min / 1440)} dias`;
  return { min, txt, velha: min >= 180 };
}

/* O dia do replay: o último dia ANTES de hoje. Quem chama tenta este e,
   sem baixa, os anteriores (fim de semana, feriado). */
export function diasParaTentar(hojeISO, quantos = 4) {
  const [a, m, d] = hojeISO.split("-").map(Number), out = [];
  for (let i = 1; i <= quantos; i++) { const x = new Date(a, m - 1, d - i);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`); }
  return out;
}
