/* ══════════════════════════════════════════════════════════
   PROJEÇÃO — o que estará vencido numa data e hora à frente

   "Preciso de uma projeção: um botão que só eu, Walber e Yuri vemos,
    que colocamos uma data e hora; essa data e hora compara com todos
    os serviços na carteira atual e diz quais estarão vencidos na data
    e hora escolhidos."                          (Bryan, 12/12/2026)

   A conta mora aqui, fora da tela, para poder rodar sozinha
   (`node scripts/teste_projecao.mjs`).

   A RÉGUA É A MESMA DA CARTEIRA, e não uma cópia com outro número:
   · serviço na régua do contrato (`__regua === "IDG"`): o prazo corre
     da Data de Competência, e vira FORA quando passa de
     (prazo + 1) unidades — o mesmo `+1` do `aplicarPrazoIsap`
     (a Sabesp conta DENTRO enquanto floor(decorrido/unidade) <= prazo).
   · serviço fora da régua: só existe o residual que o GEOCALL
     exportou, na hora em que a carteira foi gravada. A projeção
     desconta o tempo corrido desde aquela hora. **Isto é uma
     aproximação**: nunca foi medido se o relógio do GEOCALL corre
     corrido (ver o comentário do `reaplicarPrazoIsap`). Por isso cada
     linha diz de qual régua veio, e a tela conta as aproximadas.

   "VENCIDO EM T" usa a mesma fronteira da tela: o residual fica
   NEGATIVO. Com zero minutos a tela ainda mostra dentro do prazo, e
   a projeção para "agora" tem de dar o mesmo número da capa — senão
   seriam duas réguas.

   O QUE A PROJEÇÃO NÃO SABE, e a tela diz: ela supõe que nada será
   executado até lá, e não conhece o que ainda vai entrar.
   ══════════════════════════════════════════════════════════ */
import { tempo } from "./prazo.js";

// "-3d,4h,10m" → minutos (negativo = já estourou). O mesmo formato que
// o GEOCALL manda e que o `textoResidual` escreve.
export function minutosDoResidual(txt){
  const s = String(txt ?? "");
  const neg = s.trim().startsWith("-");
  const g = n => { const m = s.match(new RegExp("(\\d+)" + n)); return m ? +m[1] : 0; };
  const v = g("d") * 1440 + g("h") * 60 + g("m");
  return neg ? -v : v;
}

/* Quantos minutos faltam para o serviço em `quandoMs` (negativo = já
   vencido naquele instante), o instante em que ele vira, e de qual
   régua veio. `null` = serviço sem prazo nenhum.

   ctx: { regua (Map tss→{prazo,tipo_prazo}), norm, dataBR, gravadaMs } */
export function prazoEm(r, quandoMs, ctx){
  if (r.__regua === "IDG" && ctx.regua) {
    const ref  = ctx.regua.get(ctx.norm(r["TSS"] || ""));
    const comp = ctx.dataBR(r["Data de Competência"]);
    if (ref && comp) {
      const unidadeMin = ref.tipo_prazo === "DC" ? 1440 : 60;
      const total = (Number(ref.prazo) + 1) * unidadeMin;
      return {
        restam: total - Math.floor((quandoMs - comp.getTime()) / 60000),
        viraMs: comp.getTime() + total * 60000,
        regua: "IDG",
      };
    }
  }
  /* Fora da régua do contrato: o residual do GEOCALL, que vale para a
     hora em que a carteira foi gravada. Linha da régua que perdeu a
     referência cai aqui com o valor original do GEOCALL. */
  const txt = r.__regua === "IDG" ? r["Tempo Residual GEOCALL"] : r["Tempo Residual"];
  if (tempo(txt) === null) return null;
  const naGravacao = minutosDoResidual(txt);
  return {
    restam: naGravacao - Math.floor((quandoMs - ctx.gravadaMs) / 60000),
    viraMs: ctx.gravadaMs + naGravacao * 60000,
    regua: "GEOCALL",
  };
}

/* A carteira inteira contra um instante.
   · jaFora  — o que a tela JÁ mostra fora do prazo (o mesmo veredito
               da capa: `tempo(Tempo Residual) === "fora"`).
   · vencem  — o que está dentro do prazo na tela e estará vencido em
               `alvoMs`. É a resposta à pergunta.
   · seguem  — quantos continuam dentro do prazo naquela hora.
   · semPrazo— quantos não têm prazo nenhum (não entram na conta).
   Cada item de `jaFora` e `vencem` é { r, viraMs, regua }, do que
   vira primeiro para o que vira por último. */
export function projetar(rows, alvoMs, ctx){
  const jaFora = [], vencem = [], seguemRows = [];
  let seguem = 0, semPrazo = 0, aproximados = 0;
  for (const r of rows || []) {
    const agoraNaTela = tempo(r["Tempo Residual"]);
    if (agoraNaTela === null) { semPrazo++; continue; }
    const p = prazoEm(r, alvoMs, ctx);
    if (!p) { semPrazo++; continue; }
    const item = { r, viraMs: p.viraMs, regua: p.regua };
    if (agoraNaTela === "fora") { jaFora.push(item); continue; }
    if (p.restam < 0) { vencem.push(item); if (p.regua !== "IDG") aproximados++; }
    else { seguem++; seguemRows.push(r); }
  }
  const ordem = (a, b) => a.viraMs - b.viraMs;
  jaFora.sort(ordem); vencem.sort(ordem);
  // `seguemRows`: as linhas que continuam no prazo, para a tela poder
  // contar por família sem refazer a conta.
  return { jaFora, vencem, seguem, seguemRows, semPrazo, aproximados };
}

// "12/12/2026 07:00" — para a tela e para a planilha.
export function dataHoraBR(ms){
  const d = new Date(ms), z = n => String(n).padStart(2, "0");
  return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`;
}

// O valor de um <input type="datetime-local"> para um instante local.
export function paraCampo(ms){
  const d = new Date(ms), z = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}
