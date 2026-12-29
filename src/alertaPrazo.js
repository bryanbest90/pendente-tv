/* ══════════════════════════════════════════════════════════
   O ALERTA "VENCE HOJE E NINGUÉM SAIU COM ELE"      (28/12/2026)

   Junta duas coisas que o site já tinha e não conversavam:
   · o prazo de cada serviço da carteira (a régua da tela — a conta é
     a do `projetar`, do src/projecao.js; aqui não há régua nova);
   · quem foi para a rua hoje (o Resumo do Dia, `em_rua`, que o robô
     grava uma vez, às 08:30).

   "VENCE HOJE" = está dentro do prazo agora e vira até as 23:59 de
   hoje, se ninguém executar. O que já venceu não entra: o alerta é do
   que ainda dá para salvar.

   "COM EQUIPE" são DUAS fontes, e basta uma:
   1. o serviço está no Resumo do Dia de hoje. Casa pelo par (OS +
      serviço). Quando o resumo veio SEM o serviço (acontece), casa só
      pela OS — na dúvida, não acusar;
   2. a CARTEIRA diz que uma equipe o admitiu (`Status da OS` = "OS
      Admitida"). A carteira é relida de hora em hora; o resumo é das
      08:30 e não sabe do que aconteceu depois.

   A segunda fonte entrou em 28/12/2026, no mesmo dia da primeira, pela
   OS 26119862301: de manhã ela saiu como VAZAMENTO NO PASSEIO; às 10:55
   a equipe viu que era outro serviço, abriu a etapa CAVALETE VAZANDO na
   mesma OS, admitiu e executou às 11:01. O plano das 08:30 só conhecia
   o vazamento, e a tela acusou "sem equipe" um serviço já feito.

   Equipe que saiu com OUTRO serviço da mesma OS continua não contando
   (a reposição não é o vazamento) — mas a linha DIZ com quem a OS saiu
   e por qual serviço (`daOS`), para quem lê decidir.

   "Despachada" e "Planejada" NÃO contam sozinhas: não sei se querem
   dizer "com equipe HOJE" (pergunta feita ao Bryan). A situação vai
   escrita em toda linha (`situacao`).

   A BAIXA (`baixa`) é o `Causa Resultado` da carteira, quando há. A
   `Data Fim Execução` sozinha NÃO é baixa: no relatório de 18/11 ela
   vinha preenchida em 113 serviços "Despachada" sem resultado nenhum,
   44 deles com 23:59 — é data de planejamento.

   SEM O RESUMO DO DIA, A CONTA NÃO ACUSA NINGUÉM. Se o `em_rua` de
   hoje está vazio, todo serviço pareceria "sem equipe" — o mesmo
   engano do "fora da carteira" em dia sem foto (07/12). Então:
     "lendo"     o resumo ainda não foi lido
     "cedo"      antes das 9h: o resumo sai às 08:30, é horário, não defeito
     "semResumo" depois das 9h e nada: não sei quem saiu, e a tela diz
     "ok"        tem resumo
   Fora do "ok", `semEquipe` e `comEquipe` são null.

   O QUE ELA NÃO SABE: serviço entregue a uma equipe DEPOIS das 08:30
   fica como "sem equipe" até a equipe o ADMITIR (aí a carteira da hora
   seguinte mostra). O alerta diz "não saiu de manhã e ninguém admitiu",
   não "ninguém vai fazer".
   ══════════════════════════════════════════════════════════ */
import { projetar } from "./projecao.js";

// Etiquetas que explicam por que ninguém saiu: não é esquecimento.
export const TRAVAS = ["CONVIAS", "GEOINFRA", "LAJE", "AGENDADO"];
export const HORA_DO_RESUMO = 9;
// Situação da carteira que quer dizer "uma equipe pegou este serviço" (comparada pelo norm).
export const ADMITIDA = "OS ADMITIDA";

export function fimDoDia(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

// O que se sabe do Resumo do Dia de hoje: "lendo" | "cedo" | "semResumo" | "ok".
export function estadoDoResumo(emRua, agoraMs) {
  return emRua === null || emRua === undefined ? "lendo"
    : emRua.length ? "ok"
    : new Date(agoraMs).getHours() < HORA_DO_RESUMO ? "cedo" : "semResumo";
}

/* COM QUEM ESTÁ um serviço da carteira. É a regra das duas fontes do
   cabeçalho deste arquivo, escrita UMA vez: usam-na o alerta do dia e a
   lista dos fora do prazo (29/12/2026). Devolve uma função da linha. */
export function fazerQuemEsta(emRua, norm) {
  const porPar = new Map(), porOS = new Map();
  for (const e of emRua || []) {
    const os = String(e.numero_os ?? "").trim(); if (!os) continue;
    const tss = norm(String(e.tss ?? ""));
    if (tss) porPar.set(os + "|" + tss, e.equipe || "equipe");
    else porOS.set(os, e.equipe || "equipe");
  }
  const daOS = new Map();     // a OS no plano, com qualquer serviço: só para DIZER, não para contar
  for (const e of emRua || []) { const os = String(e.numero_os ?? "").trim();
    if (os && !daOS.has(os)) daOS.set(os, { equipe: e.equipe || "equipe", tss: String(e.tss ?? "").trim() }); }
  return r => {
    const os = String(r["Número OS"] ?? "").trim();
    const equipe = porPar.get(os + "|" + norm(String(r["TSS"] ?? ""))) ?? porOS.get(os) ?? null;
    const situacao = String(r["Status da OS"] ?? "").trim();
    const admitida = norm(situacao) === ADMITIDA;
    const outro = equipe ? null : daOS.get(os) ?? null;
    const resultado = String(r["Causa Resultado"] ?? "").trim();
    const m = String(r["Data Fim Execução"] ?? "").match(/(\d{2})\/(\d{2})\/\d{4}(?:\s+(\d{2}:\d{2}))?/);
    const baixa = resultado ? { resultado, quando: m ? `${m[1]}/${m[2]}${m[3] ? " " + m[3] : ""}` : "" } : null;
    return { equipe, situacao, admitida, baixa, daOS: outro,
      quem: equipe ?? (admitida ? outro?.equipe ?? null : null), com: !!(equipe || admitida) };
  };
}

// O nome que vai na coluna Equipe. A admitida sem nome conhecido não ganha
// nome inventado; sem o Resumo do Dia ninguém é dado como "sem equipe".
export function textoDaEquipe(x, sabe) {
  return x.quem || (x.admitida ? "equipe não identificada" : !sabe ? "não sei" : "sem equipe");
}
// A linha miúda embaixo: por que está com equipe, ou com quem a OS saiu.
export function notaDaEquipe(x) {
  return [x.admitida ? "admitida por equipe no GEOCALL" : "",
    x.baixa ? `${x.admitida ? "já tem baixa" : "última baixa"}: ${x.baixa.resultado}${x.baixa.quando ? " · " + x.baixa.quando : ""}` : "",
    !x.com && x.daOS ? `a OS saiu com ${x.daOS.equipe} por outro serviço${x.daOS.tss ? " (" + x.daOS.tss + ")" : ""}` : ""].filter(Boolean).join(" · ");
}

/* Com quem está cada linha de uma lista qualquer da carteira (a dos fora
   do prazo, aberta pelo cartão da capa). A resposta fica guardada pela
   PRÓPRIA linha. Sem o Resumo do Dia (`sabe` falso) só as admitidas
   aparecem como "com equipe" — vêm da carteira, não do resumo. */
export function equipesDosServicos({ rows, emRua, agoraMs, norm }) {
  const estado = estadoDoResumo(emRua, agoraMs), de = fazerQuemEsta(emRua, norm);
  const info = new Map(); let com = 0;
  for (const r of rows || []) { const q = de(r); info.set(r, q); if (q.com) com++; }
  return { estado, sabe: estado === "ok", info, com };
}

export function alertaDeHoje({ rows, emRua, agoraMs, ctx, tagsDe }) {
  const p = projetar(rows, fimDoDia(agoraMs), ctx);
  const estado = estadoDoResumo(emRua, agoraMs), quemEsta = fazerQuemEsta(emRua, ctx.norm);
  const vencem = p.vencem.map(x => {
    const travas = (tagsDe ? tagsDe(x.r) || [] : []).filter(t => TRAVAS.includes(t));
    return { ...x, ...quemEsta(x.r), travas };
  });
  if (estado !== "ok") return { estado, vencem, semEquipe: null, comEquipe: null, travados: 0, aproximados: p.aproximados };
  const semEquipe = vencem.filter(x => !x.com), comEquipe = vencem.filter(x => x.com);
  return { estado, vencem, semEquipe, comEquipe,
    travados: semEquipe.filter(x => x.travas.length).length,
    aproximados: semEquipe.filter(x => x.regua !== "IDG").length };
}
