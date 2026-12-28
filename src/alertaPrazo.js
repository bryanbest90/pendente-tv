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

   "COM EQUIPE" = o serviço está no Resumo do Dia de hoje. Casa pelo
   par (OS + serviço). Quando o resumo veio SEM o serviço (acontece),
   casa só pela OS — na dúvida, não acusar. Equipe que saiu com OUTRO
   serviço da mesma OS não conta: a reposição não é o vazamento.

   SEM O RESUMO DO DIA, A CONTA NÃO ACUSA NINGUÉM. Se o `em_rua` de
   hoje está vazio, todo serviço pareceria "sem equipe" — o mesmo
   engano do "fora da carteira" em dia sem foto (07/12). Então:
     "lendo"     o resumo ainda não foi lido
     "cedo"      antes das 9h: o resumo sai às 08:30, é horário, não defeito
     "semResumo" depois das 9h e nada: não sei quem saiu, e a tela diz
     "ok"        tem resumo
   Fora do "ok", `semEquipe` e `comEquipe` são null.

   O QUE ELA NÃO SABE: equipe que recebeu o serviço DEPOIS das 08:30
   não aparece no resumo, e o serviço fica como "sem equipe" até ser
   baixado. O alerta diz "não saiu de manhã", não "ninguém vai fazer".
   ══════════════════════════════════════════════════════════ */
import { projetar } from "./projecao.js";

// Etiquetas que explicam por que ninguém saiu: não é esquecimento.
export const TRAVAS = ["CONVIAS", "GEOINFRA", "LAJE", "AGENDADO"];
export const HORA_DO_RESUMO = 9;

export function fimDoDia(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

export function alertaDeHoje({ rows, emRua, agoraMs, ctx, tagsDe }) {
  const p = projetar(rows, fimDoDia(agoraMs), ctx);
  const estado = emRua === null || emRua === undefined ? "lendo"
    : emRua.length ? "ok"
    : new Date(agoraMs).getHours() < HORA_DO_RESUMO ? "cedo" : "semResumo";

  const porPar = new Map(), porOS = new Map();
  for (const e of emRua || []) {
    const os = String(e.numero_os ?? "").trim(); if (!os) continue;
    const tss = ctx.norm(String(e.tss ?? ""));
    if (tss) porPar.set(os + "|" + tss, e.equipe || "equipe");
    else porOS.set(os, e.equipe || "equipe");
  }
  const vencem = p.vencem.map(x => {
    const os = String(x.r["Número OS"] ?? "").trim();
    const equipe = porPar.get(os + "|" + ctx.norm(String(x.r["TSS"] ?? ""))) ?? porOS.get(os) ?? null;
    const travas = (tagsDe ? tagsDe(x.r) || [] : []).filter(t => TRAVAS.includes(t));
    return { ...x, equipe, travas };
  });
  if (estado !== "ok") return { estado, vencem, semEquipe: null, comEquipe: null, travados: 0, aproximados: p.aproximados };
  const semEquipe = vencem.filter(x => !x.equipe), comEquipe = vencem.filter(x => x.equipe);
  return { estado, vencem, semEquipe, comEquipe,
    travados: semEquipe.filter(x => x.travas.length).length,
    aproximados: semEquipe.filter(x => x.regua !== "IDG").length };
}
