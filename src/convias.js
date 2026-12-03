/* ═══════════════════════════════════════════════════════════
   CONVIAS — as buscas e as escritas da aba

   Mora fora do App.jsx porque ele já passou de dez mil linhas: o que
   não é JSX sai de lá. O que esta aba desenha vem todo daqui.

   TUDO AQUI DEVOLVE `null` QUANDO AS VIEWS NÃO EXISTEM, em vez de
   erro. É o mesmo padrão da fetchForaCarteira e da
   fetchProducaoPeriodo: sem as views, a aba nem aparece e o resto do
   site continua inteiro para quem ainda não rodou o SQL. E é também o
   desfazer deste projeto — derrubar as views tira a aba sem precisar
   reverter uma linha do site.
   (02/12/2026)
   ═══════════════════════════════════════════════════════════ */
import { SUPABASE_URL, authHeaders } from "./supabase.js";

/* Páginas de mil, com ordenação que termina em chave única. Sem ordem
   única junto com Range, o PostgREST devolve as páginas em ordem
   arbitrária e a mesma consulta repete e omite linhas — regra do
   projeto desde 14/10/2026. */
async function paginar(tok, rota, ordem, { select = "*", filtro = "" } = {}) {
  const H = authHeaders(tok);
  const out = [];
  const ps = 1000;
  for (let from = 0; ; from += ps) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/${rota}?select=${select}&order=${ordem}${filtro}`,
      { headers: { ...H, Range: `${from}-${from + ps - 1}` } });
    if (!res.ok && res.status !== 206) return null;   // view ausente ou sem permissão
    const d = await res.json();
    if (!d?.length) break;
    out.push(...d);
    if (d.length < ps) break;
  }
  return out;
}

/* AS ASPAS NO FILTRO NÃO SÃO ENFEITE. A chave de um caso é o endereço
   normalizado — "RUA MANOEL DE LIMA 503" —, e endereço tem espaço,
   ponto e às vezes vírgula. Valor com vírgula sem aspas faz o
   PostgREST partir o filtro, responder 200 e trazer outra coisa. */
const aspas = v => encodeURIComponent(`"${String(v).replace(/"/g, '""')}"`);

/* ── A lista da aba ──────────────────────────────────────── */
export async function fetchConviasCasos(tok) {
  return paginar(tok, "v_convias_caso", "caso_chave.asc", {
    select: "caso_chave,endereco,bairro,atc,os_count,pde,primeira_entrada," +
            "marcada_em,ultima_baixa,em_aberto,agrupamento_falhou",
  });
}

/* ── Um caso: as OS dele e a linha do tempo de cada uma ──── */
export async function fetchConviasCaso(tok, casoChave) {
  const filtro = `&caso_chave=eq.${aspas(casoChave)}`;
  const os = await paginar(tok, "v_convias_os", "numero_os.asc", {
    select: "numero_os,tss_marcado,marcada_em,endereco,bairro,atc," +
            "primeira_entrada,pde,caso_chave",
    filtro,
  });
  if (!os) return null;
  if (!os.length) return { os: [], etapas: [] };

  /* A linha do tempo vem pelas OS do caso, e não por um segundo
     filtro de endereço: endereço é texto, e um filtro de texto que
     diverge do da view devolveria um conjunto diferente do que a tela
     acabou de mostrar. */
  const lista = os.map(o => o.numero_os).join(",");
  const etapas = await paginar(tok, "v_convias_linha_tempo",
    "numero_os.asc,data.asc,etapa_chave.asc", {
      select: "numero_os,etapa_chave,origem,data,tss,tse,equipe,resultado," +
              "cod_resultado,executado,texto,etapa_id,criado_por_nome," +
              "criado_em,posicao,antes_da_base",
      filtro: `&numero_os=in.(${lista})`,
    });
  return { os, etapas: etapas || [] };
}

/* A ordem que a tela desenha, e a mesma que o relatório vai usar:
   quem foi arrastado manda, o resto vai por data. A etapa sem data
   (criada à mão e deixada em branco) cai no fim, não no começo —
   data vazia não é 01/01/1970. */
export function ordenarEtapas(etapas) {
  return [...etapas].sort((a, b) => {
    const pa = a.posicao ?? null, pb = b.posicao ?? null;
    if (pa !== null && pb !== null) return pa - pb;
    if (pa !== null) return -1;
    if (pb !== null) return 1;
    if (!a.data && !b.data) return String(a.etapa_chave).localeCompare(b.etapa_chave);
    if (!a.data) return 1;
    if (!b.data) return -1;
    return String(a.data).localeCompare(String(b.data))
        || String(a.etapa_chave).localeCompare(String(b.etapa_chave));
  });
}

/* ── Criar uma etapa à mão (a vistoria do motoboy) ───────── */
export async function criarEtapa(tok, { numero_os, nome, data, texto, usuarioId, usuarioNome }) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/convias_etapa`, {
    method: "POST",
    headers: { ...authHeaders(tok), Prefer: "return=representation" },
    body: JSON.stringify({
      numero_os, nome: String(nome || "").trim(), data: data || null,
      texto: texto || null,
      /* Quem criou e quando NÃO são digitados: é o que faz a etapa
         valer como prova depois. O nome vai junto do id porque o
         perfil pode mudar de nome, e o que interessa é quem era
         naquele dia — mesma razão do pedido_por_nome da Análise. */
      criado_por: usuarioId || null, criado_por_nome: usuarioNome || null,
    }),
  });
  if (!res.ok) throw new Error(await textoDoErro(res, "Não consegui criar a etapa"));
  return (await res.json())[0];
}

export async function apagarEtapa(tok, etapaId) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/convias_etapa?id=eq.${etapaId}`, {
    method: "DELETE", headers: { ...authHeaders(tok), Prefer: "return=representation" },
  });
  if (!res.ok) throw new Error(await textoDoErro(res, "Não consegui apagar a etapa"));
  /* UPDATE e DELETE que a RLS esconde não dão erro: o PostgREST
     responde 200 com lista vazia, porque "nenhuma linha visível foi
     alterada" não é falha para ele. Foi assim que o botão de tentar
     de novo da Análise ficou clicando sem fazer nada. */
  const d = await res.json();
  if (!d?.length) throw new Error("Nada foi apagado — pode ser falta de permissão.");
}

/* ── A ordem, quando alguém arrasta ──────────────────────── */
export async function salvarOrdem(tok, numero_os, chavesNaOrdem, usuarioId) {
  /* Grava a ordem INTEIRA da OS, e não só a etapa movida. Guardar
     apenas quem mudou deixaria as outras com posição nula, e aí
     metade da lista iria para o fim na próxima abertura. */
  const linhas = chavesNaOrdem.map((etapa_chave, i) => ({
    numero_os, etapa_chave, posicao: i + 1, mexido_por: usuarioId || null,
  }));
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/convias_ordem?on_conflict=numero_os,etapa_chave`, {
      method: "POST",
      headers: { ...authHeaders(tok), Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(linhas),
    });
  if (!res.ok) throw new Error(await textoDoErro(res, "Não consegui salvar a ordem"));
}

/* ── Juntar e separar caso à mão ─────────────────────────── */
export async function moverOS(tok, numero_os, casoChave, usuarioId) {
  /* casoChave nulo quer dizer "volte ao automático": a linha some e o
     endereço volta a mandar. É o desfazer de um ajuste errado. */
  if (!casoChave) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/convias_os_movida?numero_os=eq.${encodeURIComponent(numero_os)}`,
      { method: "DELETE", headers: authHeaders(tok) });
    if (!res.ok) throw new Error(await textoDoErro(res, "Não consegui desfazer"));
    return;
  }
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/convias_os_movida?on_conflict=numero_os`, {
      method: "POST",
      headers: { ...authHeaders(tok), Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ numero_os, caso_chave: casoChave, movida_por: usuarioId || null }]),
    });
  if (!res.ok) throw new Error(await textoDoErro(res, "Não consegui mover a OS"));
}

async function textoDoErro(res, prefixo) {
  const t = await res.text().catch(() => "");
  let m = "";
  try { m = JSON.parse(t).message || ""; } catch { m = t.slice(0, 200); }
  return `${prefixo} (${res.status}${m ? ": " + m : ""}).`;
}
