/* ══════════════════════════════════════════════════════════
   RAIO-X DA OS — a vida inteira de uma OS, numa linha do tempo
                                                    (29/12/2026)

   Cada pedaço da história de uma OS mora numa tabela diferente: quando
   entrou (os_entrada), a vistoria (vazamento_alerta), os dias em que
   saiu no plano de uma equipe (em_rua), cada passagem com baixa
   (execucao), as observações (os_nota) e os dias em que esteve na foto
   da carteira (pendente_diario_os). Aqui tudo vira UMA lista em ordem
   de tempo. Não há regra de negócio nova: é juntar e ordenar.

   AS HORAS SÃO DE DOIS TIPOS, e misturá-las errado desloca tudo em
   três horas:
     · hora "de parede" do GEOCALL — execucao.data_execucao,
       data_competencia, os_entrada.dh_insercao. O banco guarda o
       relógio de São Paulo com sufixo +00:00 (ver CLAUDE.md, IDG). Lê-se
       o TEXTO, sem converter.
     · instante de verdade — notas e vistoria (timestamptz gravado pelo
       site ou pelo robô). Converte-se para o relógio de São Paulo.
   As duas viram a mesma chave "AAAA-MM-DD HH:MM", e é por ela que a
   lista é ordenada.

   FONTE QUE FALHOU NÃO VIRA "NÃO HOUVE". Cada fonte chega como lista
   ou como null (não consegui ler); as nulas saem em `faltou`, e a tela
   diz quais.

   Roda sozinho:  node scripts/teste_raiox.mjs
   ══════════════════════════════════════════════════════════ */
import { RESULTADOS } from "./vistoria.js";

const fmtSP = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
/* instante de verdade → "AAAA-MM-DD HH:MM" no relógio de São Paulo */
export function chaveDoInstante(v) {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  return Number.isFinite(t) ? fmtSP.format(new Date(t)).replace(",", "") : "";
}
/* hora de parede do GEOCALL → a mesma chave, SEM converter fuso */
export function chaveDaParede(v) {
  const s = String(v || "");
  let m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(s); if (m) return `${m[1]} ${m[2]}`;
  m = /^(\d{4}-\d{2}-\d{2})$/.exec(s); if (m) return m[1];
  m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}))?/.exec(s); if (m) return `${m[3]}-${m[2]}-${m[1]}${m[4] ? " " + m[4] : ""}`;
  return "";
}
const minutosDe = k => { const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/.exec(k || ""); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) / 60000 : null; };
const limpo = v => String(v ?? "").trim();
const NAO_ENCERRA = new Set(["FJL", "901200", "902900"]);   // fim do dia, continua, imóvel fechado: a equipe volta
/* Quando o evento só tem o DIA, ele entra numa hora combinada do dia,
   para a ordem fazer sentido: o plano sai às 08:30; a baixa sem hora
   fica no fim. A hora combinada NÃO é mostrada. */
const SEM_HORA = { entrada: "00:01", plano: "08:30", baixa: "23:58" };

export const TIPOS = {
  pedido: { rotulo: "Pedido", cor: "azul" }, entrada: { rotulo: "Carteira", cor: "azul" },
  vistoria: { rotulo: "Vistoria", cor: "roxo" }, plano: { rotulo: "Plano do dia", cor: "cinza" },
  executado: { rotulo: "Executado", cor: "verde" }, naoexec: { rotulo: "Não executado", cor: "ambar" },
  passagem: { rotulo: "Passagem", cor: "cinza" }, nota: { rotulo: "Observação", cor: "cinza" },
  agora: { rotulo: "Agora", cor: "vermelho" },
};

/* A linha do tempo. `abertos` são as linhas da carteira de agora (o
   `dados` do pendente_os) desta OS. As outras fontes: lista, ou null
   quando a leitura falhou. */
export function montarRaioX({ os, abertos = [], execucao = null, entradas = null, emRua = null, vistoria = null, fotosVistoria = null, notas = null, fotosCarteira = null, agoraMs = Date.now() }) {
  const ev = [], faltou = [];
  const poe = (chave, tipo, titulo, extra = {}) => { if (!chave) return; const soDia = chave.length === 10;
    ev.push({ ordem: soDia ? `${chave} ${SEM_HORA[extra.semHora] || "12:00"}` : chave, dia: chave.slice(0, 10), hora: soDia ? null : chave.slice(11), tipo, titulo, ...extra }); };
  const falta = (v, nome) => { if (v === null) faltou.push(nome); return v || []; };

  // 1. o pedido na Sabesp (competência): do que tiver — execução, vistoria ou a carteira de agora
  const comps = new Map();
  for (const e of execucao || []) { const k = chaveDaParede(e.data_competencia); if (k) comps.set(limpo(e.tss), k); }
  for (const r of abertos) { const k = chaveDaParede(r["Data de Competência"]); if (k && !comps.has(limpo(r["TSS"]))) comps.set(limpo(r["TSS"]), k); }
  const porComp = new Map(); for (const [tss, k] of comps) { if (!porComp.has(k)) porComp.set(k, []); porComp.get(k).push(tss); }
  // o primeiro é o pedido; os seguintes são etapas abertas depois, na mesma OS
  [...porComp.keys()].sort().forEach((k, i) => poe(k, "pedido", i === 0 ? "Pedido aberto na Sabesp" : "Novo serviço aberto na mesma OS", { detalhe: porComp.get(k).join(" · ") }));

  // 2. quando apareceu para nós
  for (const e of falta(entradas, "a entrada na carteira")) {
    const k = chaveDaParede(e.dh_insercao) || chaveDaParede(e.data_insercao); if (!k) continue;
    const c = comps.get(limpo(e.tss)), d = c && k.length > 10 && c.length > 10 ? minutosDe(k) - minutosDe(c) : null;
    poe(k, "entrada", "Entrou na nossa carteira", { tss: limpo(e.tss), semHora: "entrada",
      detalhe: d !== null && d >= 240 ? `chegou ${Math.floor(d / 60)} h depois do pedido` : "" });
  }

  // 3. a vistoria
  const nFotos = fotosVistoria === null ? null : fotosVistoria.length;
  if (fotosVistoria === null && vistoria && vistoria.length) faltou.push("as fotos da vistoria");
  for (const v of falta(vistoria, "a vistoria")) {
    const tss = limpo(v.tss);
    if (v.acatado_em) poe(chaveDoInstante(v.acatado_em), "vistoria", "Vistoriador a caminho", { tss, quem: limpo(v.acatado_nome) });
    if (v.vistoriado_em) {
      const r = RESULTADOS.find(x => x.id === v.resultado);
      poe(chaveDoInstante(v.vistoriado_em), "vistoria", "Vistoria feita: " + (r ? r.rotulo : limpo(v.resultado) || "sem resultado"),
        { tss, quem: limpo(v.vistoriado_nome), detalhe: [limpo(v.veiculo) && "resolve com " + limpo(v.veiculo).toLowerCase(), limpo(v.observacao), nFotos ? `${nFotos} foto${nFotos > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · "), fotos: nFotos || 0 });
    }
  }

  // 4. os dias em que saiu no plano de uma equipe
  const planos = new Map();
  for (const e of falta(emRua, "o plano do dia")) { const dia = chaveDaParede(e.dia); if (!dia) continue;
    const k = dia + "|" + limpo(e.equipe) + "|" + limpo(e.tss); if (!planos.has(k)) planos.set(k, { dia, equipe: limpo(e.equipe), tss: limpo(e.tss) }); }
  for (const p of planos.values()) poe(p.dia, "plano", "Saiu no plano do dia", { tss: p.tss, quem: p.equipe, semHora: "plano" });

  // 5. cada passagem com baixa
  for (const e of falta(execucao, "as execuções")) {
    const k = chaveDaParede(e.data_execucao) || chaveDaParede(e.dia); if (!k) continue;
    const volta = NAO_ENCERRA.has(limpo(e.cod_resultado)), feito = e.executado === true;
    const tipo = feito ? "executado" : volta ? "passagem" : "naoexec";
    const oque = feito ? (limpo(e.tse) || limpo(e.resultado) || "executado") : (limpo(e.resultado) || limpo(e.tse) || "não executado");
    poe(k, tipo, (feito ? "Executado: " : volta ? "Passagem sem encerrar: " : "Não executado: ") + oque,
      { tss: limpo(e.tss), quem: limpo(e.equipe), detalhe: limpo(e.observacao), semHora: "baixa" });
  }

  // 6. as observações
  for (const o of falta(notas, "as observações")) {
    const k = chaveDoInstante(o.atualizado_em || o.criado_em); if (!k) continue;
    const tags = Array.isArray(o.tags) ? o.tags.filter(Boolean) : [];
    poe(k, "nota", "Observação" + (tags.length ? " · " + tags.join(", ") : ""), { tss: limpo(o.tss), quem: limpo(o.autor_nome), detalhe: limpo(o.nota) });
  }

  // 7. como está agora
  const agoraK = chaveDoInstante(agoraMs);
  for (const r of abertos) poe(agoraK, "agora", "Aberto na carteira: " + (limpo(r["Status da OS"]) || "sem situação"),
    { tss: limpo(r["TSS"]), detalhe: limpo(r["Tempo Residual"]) ? "tempo residual " + limpo(r["Tempo Residual"]) : "" });

  const PESO = { pedido: 0, entrada: 1, plano: 2, vistoria: 3, passagem: 4, naoexec: 5, executado: 6, nota: 7, agora: 9 };
  ev.sort((a, b) => a.ordem.localeCompare(b.ordem) || PESO[a.tipo] - PESO[b.tipo] || (a.tss || "").localeCompare(b.tss || "") || a.titulo.localeCompare(b.titulo));

  // ── o resumo ──
  const exe = execucao || [], idas = new Set([...exe.map(e => chaveDaParede(e.data_execucao || e.dia).slice(0, 10) + "|" + limpo(e.equipe)), ...[...planos.values()].map(p => p.dia + "|" + p.equipe)]);
  const equipes = new Set([...exe.map(e => limpo(e.equipe)), ...[...planos.values()].map(p => p.equipe)].filter(Boolean));
  const servicos = new Set([...exe.map(e => limpo(e.tss)), ...abertos.map(r => limpo(r["TSS"])), ...(entradas || []).map(e => limpo(e.tss))].filter(Boolean));
  const primeiro = [...porComp.keys()].sort()[0] || ev[0]?.ordem || "";
  const ultimaBaixa = ev.filter(e => e.tipo === "executado" || e.tipo === "naoexec").map(e => e.ordem).sort().pop() || "";
  const fim = abertos.length ? agoraK : ultimaBaixa;
  const dias = primeiro && fim ? Math.max(0, Math.floor((minutosDe(fim) - minutosDe(primeiro)) / 1440)) : null;
  const fc = fotosCarteira || [], diasFoto = [...new Set(fc.map(f => chaveDaParede(f.dia)).filter(Boolean))].sort();
  if (fotosCarteira === null) faltou.push("as fotos da carteira");
  const a0 = abertos[0], e0 = exe[exe.length - 1];
  const endereco = a0 ? [limpo(a0["Endereço"]), limpo(a0["Número"])].filter(Boolean).join(", ") + (limpo(a0["Bairro"]) ? " · " + limpo(a0["Bairro"]) : "")
    : e0 ? limpo(e0.logradouro) + (limpo(e0.bairro) ? " · " + limpo(e0.bairro) : "") : "";
  const resumo = {
    os: String(os), endereco,
    situacao: abertos.length ? "aberta" : (exe.length || ev.length) ? "fora da carteira" : "sem registro",
    abertos: abertos.length, dias, primeiro: primeiro.slice(0, 10),
    idas: idas.size, equipes: equipes.size, servicos: servicos.size,
    naCarteira: diasFoto.length ? { de: diasFoto[0], ate: diasFoto[diasFoto.length - 1], dias: diasFoto.length,
      fora: new Set(fc.filter(f => f.fora_prazo === true || f.fora_prazo > 0).map(f => chaveDaParede(f.dia))).size } : null,
  };
  return { eventos: ev, resumo, faltou };
}

/* A lista agrupada por dia, para a tela. */
export function porDia(eventos) {
  const out = [];
  for (const e of eventos) { const u = out[out.length - 1]; if (u && u.dia === e.dia) u.eventos.push(e); else out.push({ dia: e.dia, eventos: [e] }); }
  return out;
}
