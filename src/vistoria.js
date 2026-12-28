/* ── VISTORIA DE VAZAMENTO (24/12/2026) ────────────────────────
   A conta e a conversa com o banco da telinha do vistoriador e do
   aviso único do escritório. Mora fora do App.jsx para rodar sozinha
   (`node scripts/teste_vistoria.mjs`): as funções de cima são puras.

   (Bryan, 24/12/2026: "um mini app que o vistoriador loga e vê ele
    mesmo que tem um novo serviço e desse app ele tira as fotos da
    vistoria ... se o serviço é resolvível por caminhão, carro ou moto".)

   O ESTADO de cada vazamento mora na `vazamento_alerta`
   (sql/vistoria.sql), e só muda pelas rotinas `vistoria_acatar` e
   `vistoria_concluir` — a conta logada não tem UPDATE na tabela.
     pendente   ninguém pegou
     acatado    o vistoriador avisou que está indo
     vistoriado tem resultado
     fechado    saiu da lista do GEOCALL sem vistoria (quem marca é o robô)
   ─────────────────────────────────────────────────────────── */
import { SUPABASE_URL, SUPABASE_KEY, HEADERS } from "./supabase.js";

export const RESULTADOS = [
  { id: "AGUA",     rotulo: "É vazamento de água",       curto: "É ÁGUA" },
  { id: "NAO_AGUA", rotulo: "Não é água",                curto: "NÃO É ÁGUA" },
  { id: "NADA",     rotulo: "Não achei nada no local",   curto: "NADA NO LOCAL" },
];
// São as etiquetas do Pendente — o que o vistoriador marcar vira etiqueta lá.
export const VEICULOS = ["CAMINHÃO", "CARRO PEQUENO", "MOTO"];

export const chaveVist = a => String(a.numero_os) + "|" + String(a.tss);
const semAcento = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

/* Vistoriado vem ANTES de fechado: um vazamento vistoriado que depois
   foi executado continua sendo "vistoriado" — é o que houve com ele. */
export function estadoDe(a) {
  if (a.vistoriado_em) return "vistoriado";
  /* Acatado vem ANTES de fechado (25/12/2026): o serviço que o vistoriador
     pegou e que saiu da lista do GEOCALL continua com ele. Antes sumia das
     três abas, com o vistoriador na rua a caminho. */
  if (a.acatado_em) return "acatado";
  if (a.fechado_em) return "fechado";
  return "pendente";
}
export const aguardando = a => { const e = estadoDe(a); return e === "pendente" || e === "acatado"; };

/* Quanto falta para o prazo, contado contra o AGORA quando o banco tem
   a data (`prazo_em`). Sem ela, sobra o texto que o robô viu na hora —
   que envelhece, e por isso vem marcado como aproximado. */
export function restaDe(a, agora = Date.now()) {
  if (a.prazo_em) {
    const min = Math.floor((new Date(a.prazo_em).getTime() - agora) / 60000);
    const abs = Math.abs(min), d = Math.floor(abs / 1440), h = Math.floor((abs % 1440) / 60), m = abs % 60;
    const txt = (d ? d + "d " : "") + (d || h ? h + "h " : "") + (d ? "" : m + "m");
    return { min, vencido: min < 0, texto: (min < 0 ? "-" : "") + txt.trim(), aprox: false };
  }
  const t = String(a.tempo_residual || "").trim();
  return { min: null, vencido: t.startsWith("-"), texto: t, aprox: true };
}

const ORDEM = { pendente: 0, acatado: 1, vistoriado: 2, fechado: 3 };
/* Quem espera vistoria primeiro, do prazo mais apertado para o mais
   folgado; depois os vistoriados, do mais recente para o mais antigo. */
export function ordenar(lista, agora = Date.now()) {
  const p = a => (a.prazo_em ? new Date(a.prazo_em).getTime() : Infinity);
  return [...lista].sort((a, b) => {
    const ea = estadoDe(a), eb = estadoDe(b);
    if (ea !== eb) return ORDEM[ea] - ORDEM[eb];
    if (ea === "vistoriado") return String(b.vistoriado_em).localeCompare(String(a.vistoriado_em));
    return p(a) - p(b) || String(a.detectado_em).localeCompare(String(b.detectado_em)) || chaveVist(a).localeCompare(chaveVist(b));
  });
}
/* A BUSCA DA TELA (28/12/2026 — "um filtro para pesquisar pelo
   endereço"). Cada palavra digitada tem de aparecer em algum lugar de
   rua + número + bairro + município + OS; sem acento, em qualquer
   ordem, e pedaço de palavra serve ("bened" acha SÃO BENEDITO).
   NÚMERO é mais estrito, senão "benedito 9" casaria com qualquer OS
   que tenha um 9: vale como começo do número da porta, como palavra
   inteira do endereço ("RUA 3") ou, com 4 dígitos ou mais, como
   pedaço do número da OS. */
export function casaBusca(a, texto) {
  const palavras = semAcento(texto).split(" ").filter(Boolean);
  if (!palavras.length) return true;
  const letras = semAcento([a.endereco, a.complemento, a.bairro, a.municipio].filter(Boolean).join(" "));
  const pedacos = letras.split(/[^A-Z0-9]+/);
  const porta = semAcento(a.numero), os = String(a.numero_os ?? "");
  return palavras.every(p => /^\d+$/.test(p)
    ? porta.startsWith(p) || pedacos.includes(p) || (p.length >= 4 && os.includes(p))
    : letras.includes(p) || os.includes(p));
}

export function contar(lista) {
  const c = { pendente: 0, acatado: 0, vistoriado: 0, fechado: 0 };
  for (const a of lista) c[estadoDe(a)]++;
  return c;
}

/* O som toca UMA vez por vazamento e por navegador: só para pendente que
   este navegador nunca anunciou. Recarregar a página não toca de novo. */
export function paraAnunciar(lista, anunciados) {
  return lista.filter(a => estadoDe(a) === "pendente" && !anunciados.has(chaveVist(a)));
}

/* ── A nota que vai para o Pendente ──
   A vistoria vira a OBSERVAÇÃO e a ETIQUETA do serviço, no mesmo lugar
   de sempre. A linha começa com "VISTORIA" para poder ser trocada quando
   o vistoriador corrige — sem apagar o que outra pessoa escreveu. */
export function linhaDaNota({ resultado, veiculo, observacao, quem, quando }) {
  const r = RESULTADOS.find(x => x.id === resultado);
  const d = new Date(quando || Date.now());
  const dd = n => String(n).padStart(2, "0");
  const hora = `${dd(d.getDate())}/${dd(d.getMonth() + 1)} ${dd(d.getHours())}:${dd(d.getMinutes())}`;
  const obs = String(observacao || "").replace(/\s+/g, " ").trim();
  return `VISTORIA ${hora}${quem ? " (" + String(quem).trim().toUpperCase() + ")" : ""}: ${r ? r.curto : resultado}`
    + (resultado === "AGUA" && veiculo ? " — " + veiculo : "") + (obs ? ". " + obs : "") + ".";
}
export function juntarNota(existente, linha) {
  const outras = String(existente || "").split("\n").map(s => s.trim()).filter(s => s && !/^VISTORIA \d{2}\/\d{2} /.test(s));
  return [...outras, linha].join("\n");
}
/* A nota já carrega uma linha de vistoria? É o que decide se o acerto
   automático (a vistoria concluída antes de a OS entrar na carteira)
   ainda tem o que escrever. */
export function temLinhaDeVistoria(nota) {
  return String(nota || "").split("\n").some(s => /^VISTORIA \d{2}\/\d{2} /.test(s.trim()));
}
/* Troca a etiqueta de veículo (só uma vale) e mantém todas as outras. */
export function tagsComVeiculo(tags, resultado, veiculo) {
  const base = (tags || []).filter(t => !VEICULOS.includes(t));
  return resultado === "AGUA" && veiculo ? [...base, veiculo] : base;
}
/* A linha da carteira deste vazamento. O TSS da lista do GEOCALL vem sem
   acento ("AGUA") e o da carteira pode vir com: casa sem acento, e a nota
   é gravada com o TSS DA CARTEIRA — é por ele que o Pendente a acha. */
export function linhaDaCarteira(rows, a) {
  const os = String(a.numero_os).trim(), t = semAcento(a.tss);
  return (rows || []).find(r => String(r["Número OS"] ?? "").trim() === os && semAcento(r["TSS"]) === t) || null;
}

/* O CORTE: a vistoria só vale para vazamento que SAIU de 24/12/2026 às
   11:00 em diante (Bryan, 24/12: "apenas serviços que saíram hoje a
   partir de 11 da manhã, antes disso ignora"). O robô grava todo
   vazamento aberto no GEOCALL, inclusive os antigos; quem decide o que
   aparece é esta data. "Saiu" é a Data de Competência; sem ela, a hora
   em que o robô o viu. */
export const VISTORIA_DESDE = "2026-12-24T11:00:00-03:00";
export function depoisDoCorte(a, desde = VISTORIA_DESDE) {
  const t = Date.parse(a?.competencia_em || a?.detectado_em || "");
  return Number.isFinite(t) && t >= Date.parse(desde);
}

/* ════════════ O PLACAR (28/12/2026) ════════════
   (Bryan: "gostei das ideias 2, 3 e 4, pode aplicar elas".) O que a
   vistoria rendeu num período: quantos vazamentos saíram, quantos
   foram vistoriados, o que o vistoriador achou e quanto demorou.

   A CONTA É POR VAZAMENTO QUE SAIU NO PERÍODO (Data de Competência; sem
   ela, a hora em que o robô viu) — não por vistoria feita no período.
   Assim "saíram 40, vistoriamos 31" fecha: os dois números falam dos
   mesmos 40. Vale o mesmo corte da tela (`VISTORIA_DESDE`).

   "CAMINHÃO DISPENSADO" são as três situações em que a vistoria evitou
   mandar o caminhão: não era água, não havia nada no local, ou era
   água que se resolve de moto ou carro pequeno. */
export const saiuEm = a => a.competencia_em || a.detectado_em || null;
export function mediana(nums) {
  const v = (nums || []).filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}
export function duracao(min) {
  if (!Number.isFinite(min)) return "—";
  const a = Math.max(0, Math.round(min)), d = Math.floor(a / 1440), h = Math.floor((a % 1440) / 60), m = a % 60;
  if (d) return d + "d " + h + "h";
  return h ? h + "h " + m + "m" : m + "m";
}
export function placar(lista, { iniMs = null, fimMs = null } = {}) {
  const t = iso => { const x = Date.parse(iso || ""); return Number.isFinite(x) ? x : null; };
  const doPeriodo = (lista || []).filter(a => {
    const s = t(saiuEm(a));
    return s !== null && (iniMs === null || s >= iniMs) && (fimMs === null || s < fimMs) && depoisDoCorte(a);
  });
  const p = { total: doPeriodo.length, vistoriados: 0, semVistoria: 0, aguardando: 0,
    resultado: { AGUA: 0, NAO_AGUA: 0, NADA: 0 }, veiculo: Object.fromEntries(VEICULOS.map(v => [v, 0])),
    semCaminhao: 0, tempoMin: null, noPrazo: 0, comPrazo: 0, porVistoriador: [] };
  const tempos = [], quem = new Map();
  for (const a of doPeriodo) {
    const e = estadoDe(a);
    if (e === "fechado") { p.semVistoria++; continue; }
    if (e !== "vistoriado") { p.aguardando++; continue; }
    p.vistoriados++;
    if (a.resultado in p.resultado) p.resultado[a.resultado]++;
    if (a.resultado === "AGUA" && a.veiculo in p.veiculo) p.veiculo[a.veiculo]++;
    const dispensou = a.resultado === "NAO_AGUA" || a.resultado === "NADA" || (a.resultado === "AGUA" && !!a.veiculo && a.veiculo !== "CAMINHÃO");
    if (dispensou) p.semCaminhao++;
    const feita = t(a.vistoriado_em), min = Math.max(0, Math.round((feita - t(saiuEm(a))) / 60000));
    tempos.push(min);
    const prazo = t(a.prazo_em);
    if (prazo !== null) { p.comPrazo++; if (feita <= prazo) p.noPrazo++; }
    const nome = String(a.vistoriado_nome || "").trim() || "—";
    const q = quem.get(nome) || (quem.set(nome, { nome, n: 0, semCaminhao: 0, tempos: [] }), quem.get(nome));
    q.n++; if (dispensou) q.semCaminhao++; q.tempos.push(min);
  }
  p.tempoMin = mediana(tempos);
  p.porVistoriador = [...quem.values()].map(q => ({ nome: q.nome, n: q.n, semCaminhao: q.semCaminhao, tempoMin: mediana(q.tempos) }))
    .sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome));
  return p;
}

/* ════════════ O HISTÓRICO DO IMÓVEL, NO CARTÃO ════════════
   O que já foi feito naquele imóvel (pelo PDE), para o vistoriador
   chegar sabendo se é reincidente. As linhas vêm da
   `historico_do_ponto`, a mesma dos modais da Pendente:
   {os, dia, tss, tse, fam, eq, ex, res}, da mais recente para a mais
   antiga. A própria OS sai da conta, como lá. */
export function variantesDoPde(pde) {
  const p = String(pde ?? "").trim();
  if (!p) return [];
  const sem = p.replace(/^0+/, ""), com = sem.padStart(10, "0");
  return [...new Set([p, p === sem ? com : sem].filter(Boolean))];
}
export function resumoDoImovel(linhas, propriaOS, agoraMs = Date.now()) {
  const porOS = new Map();
  for (const l of linhas || []) {
    if (String(l.os) === String(propriaOS)) continue;
    const tem = porOS.get(l.os);
    if (!tem || String(l.dia) > String(tem.dia)) porOS.set(l.os, l);
  }
  if (!porOS.size) return null;
  const lista = [...porOS.values()].sort((a, b) => String(b.dia).localeCompare(String(a.dia)));
  const corte = new Date(agoraMs - 90 * 86400000).toISOString().slice(0, 10);
  const ehVaz = l => semAcento(l.fam).startsWith("VAZAMENTO DE AGUA") || semAcento(l.tss).startsWith("VAZAMENTO DE AGUA");
  return { n: lista.length, vazamentos: lista.filter(ehVaz).length, recentes: lista.filter(l => String(l.dia) >= corte).length, lista };
}

/* ════════════ o banco ════════════ */
const REST = SUPABASE_URL + "/rest/v1/";
async function erroDe(res, frase) {
  let msg = "";
  try { const j = await res.clone().json(); msg = j.message || j.error || j.msg || ""; } catch { try { msg = await res.text(); } catch {} }
  if (res.status === 401) return "Sua sessão expirou. Saia e entre de novo.";
  return frase + (msg ? ": " + msg : ` (${res.status})`);
}

const SEL_ANTIGO = "numero_os,tss,familia,ato,atc,endereco,numero,bairro,municipio,telefone,latitude,longitude,tempo_residual,detectado_em";
/* Os vazamentos que interessam: os que ainda estão abertos no GEOCALL e
   os vistoriados nos últimos 3 dias. Sem as colunas de estado (o
   sql/vistoria.sql não foi rodado) cai na leitura antiga das 12 horas e
   devolve `semEstado` — a tela diz isso em vez de fingir. */
export async function lerVistorias() {
  const desde = new Date(Date.now() - 3 * 86400000).toISOString();
  const r = await fetch(REST + "vazamento_alerta?select=*&or=(fechado_em.is.null,acatado_em.not.is.null,vistoriado_em.gte." + encodeURIComponent(desde)
    + ")&order=detectado_em.desc,numero_os.asc,tss.asc&limit=1000", { headers: HEADERS });
  if (r.ok) {
    const lista = (await r.json()).filter(a => (!a.fechado_em || a.vistoriado_em || a.acatado_em) && depoisDoCorte(a));
    return { lista, semEstado: false };
  }
  const corpo = await r.clone().json().catch(() => ({}));
  if (r.status === 400 && /fechado_em|vistoriado_em|42703|PGRST/.test(JSON.stringify(corpo))) {
    const d12 = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
    const a = await fetch(REST + "vazamento_alerta?select=" + SEL_ANTIGO + "&detectado_em=gte." + encodeURIComponent(d12)
      + "&order=detectado_em.desc,numero_os.asc,tss.asc", { headers: HEADERS });
    if (a.ok) return { lista: await a.json(), semEstado: true };
    throw new Error(await erroDe(a, "Não consegui ler os vazamentos"));
  }
  throw new Error(await erroDe(r, "Não consegui ler os vazamentos"));
}
/* Tudo o que o robô viu de `desdeISO` em diante, para o placar. Pagina:
   são poucas centenas por mês, mas o PostgREST corta em mil calado. */
export async function lerParaPlacar(desdeISO) {
  const sel = "numero_os,tss,ato,bairro,municipio,competencia_em,detectado_em,prazo_em,acatado_em,acatado_nome,vistoriado_em,vistoriado_nome,resultado,veiculo,fechado_em";
  const out = [];
  for (let de = 0; ; de += 1000) {
    const r = await fetch(REST + "vazamento_alerta?select=" + sel + "&detectado_em=gte." + encodeURIComponent(desdeISO)
      + "&order=detectado_em.desc,numero_os.asc,tss.asc", { headers: { ...HEADERS, Range: de + "-" + (de + 999) } });
    if (!r.ok && r.status !== 206) throw new Error(await erroDe(r, "Não consegui ler as vistorias do período"));
    const d = await r.json();
    if (!Array.isArray(d) || !d.length) break;
    out.push(...d);
    if (d.length < 1000) break;
  }
  return out;
}
/* O histórico do imóvel. Falha devolve `null` (não sei), e não lista
   vazia (não tem): "este imóvel nunca teve serviço" é uma afirmação. */
export async function lerHistoricoDoImovel(pde) {
  const pdes = variantesDoPde(pde);
  if (!pdes.length) return [];
  try {
    const r = await fetch(REST + "rpc/historico_do_ponto", { method: "POST", headers: { ...HEADERS, "Content-Type": "application/json" }, body: JSON.stringify({ p_pdes: pdes }) });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || typeof j !== "object" || Array.isArray(j)) return [];
    return pdes.flatMap(p => (Array.isArray(j[p]) ? j[p] : []));
  } catch { return null; }
}
async function rpc(nome, corpo, frase) {
  const r = await fetch(REST + "rpc/" + nome, { method: "POST", headers: HEADERS, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(r.status === 404 ? "A vistoria ainda não foi instalada no banco (sql/vistoria.sql)." : await erroDe(r, frase));
  return r.json();
}
export const acatar = (a, desfazer = false) =>
  rpc("vistoria_acatar", { p_os: a.numero_os, p_tss: a.tss, p_desfazer: !!desfazer }, "Não consegui marcar");
export const concluir = (a, { resultado, veiculo, observacao }) =>
  rpc("vistoria_concluir", { p_os: a.numero_os, p_tss: a.tss, p_resultado: resultado, p_veiculo: veiculo || null, p_observacao: observacao || null }, "Não consegui concluir");

/* ── fotos ── */
export async function lerFotos(numerosOs) {
  const ns = [...new Set(numerosOs.filter(Boolean).map(String))];
  if (!ns.length) return [];
  const todas = [];
  for (let i = 0; i < ns.length; i += 100) {
    const lista = ns.slice(i, i + 100).map(n => `"${n.replace(/["\\]/g, "")}"`).join(",");
    for (let de = 0; ; de += 1000) {
      const r = await fetch(REST + "vistoria_foto?select=*&numero_os=in.(" + encodeURIComponent(lista) + ")&order=criado_em.asc,id.asc",
        { headers: { ...HEADERS, Range: `${de}-${de + 999}` } });
      if (!r.ok) throw new Error(await erroDe(r, "Não consegui ler as fotos"));
      const p = await r.json(); todas.push(...p);
      if (p.length < 1000) break;
    }
  }
  return todas;
}
export async function assinarFotos(caminhos, segundos = 8 * 3600) {
  const mapa = {}, limpos = [...new Set(caminhos.filter(Boolean))];
  for (let i = 0; i < limpos.length; i += 200) {
    const r = await fetch(SUPABASE_URL + "/storage/v1/object/sign/vistoria-fotos", {
      method: "POST", headers: HEADERS, body: JSON.stringify({ expiresIn: segundos, paths: limpos.slice(i, i + 200) }) });
    if (!r.ok) throw new Error(await erroDe(r, "Não consegui abrir as fotos"));
    for (const x of await r.json()) if (x.signedURL) mapa[x.path] = SUPABASE_URL + "/storage/v1" + x.signedURL;
  }
  return mapa;
}
/* Foto de celular vem com 4 a 12 MB. Reduz no próprio aparelho para
   1600 px no lado maior — sobe rápido no 4G e dá e sobra para ver o
   vazamento. Se o aparelho não souber reduzir, sobe a original. */
export async function reduzirFoto(arquivo, lado = 1600, qualidade = 0.82) {
  try {
    const bmp = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
    const f = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", qualidade));
    return blob && blob.size < arquivo.size ? blob : arquivo;
  } catch { return arquivo; }
}
export async function subirFoto(a, arquivo, nome) {
  const blob = await reduzirFoto(arquivo);
  const caminho = `${String(a.numero_os).replace(/\W+/g, "_")}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
  const env = await fetch(SUPABASE_URL + "/storage/v1/object/vistoria-fotos/" + encodeURI(caminho), {
    method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: HEADERS.Authorization, "Content-Type": blob.type || "image/jpeg" }, body: blob });
  if (!env.ok) throw new Error(await erroDe(env, "Não consegui subir a foto"));
  const r = await fetch(REST + "vistoria_foto", { method: "POST", headers: { ...HEADERS, Prefer: "return=representation" },
    body: JSON.stringify({ numero_os: a.numero_os, tss: a.tss, caminho, bytes: blob.size || null, enviado_nome: nome || null }) });
  // O arquivo subiu e a linha não entrou: sem avisar, a foto ficaria
  // ocupando espaço e invisível, porque a tela lê o banco.
  if (!r.ok) throw new Error(await erroDe(r, "A foto subiu mas não ficou registrada"));
  return (await r.json())[0];
}
export async function apagarFoto(foto) {
  const r = await fetch(REST + "vistoria_foto?id=eq." + foto.id, { method: "DELETE", headers: { ...HEADERS, Prefer: "return=representation" } });
  if (!r.ok) throw new Error(await erroDe(r, "Não consegui apagar a foto"));
  if (!(await r.json())?.length) throw new Error("Nada foi apagado — pode ser falta de permissão.");
  await fetch(SUPABASE_URL + "/storage/v1/object/vistoria-fotos", { method: "DELETE", headers: HEADERS, body: JSON.stringify({ prefixes: [foto.caminho] }) }).catch(() => {});
}

/* ════════════ a notificação no celular ("estilo WhatsApp") ════════════
   (Bryan, 25/12/2026: "no celular do vistoriador, aparecer uma notificação
    estilo whatsapp quando sair uma vistoria nova".)
   É a notificação do próprio site (Web Push): o celular toca em "Ativar",
   o navegador devolve um endereço só dele, e esse endereço vai para o banco
   (vistoria_push_ligar). Quem MANDA é o robô, na hora em que grava o
   vazamento novo (robo-vistoria/push.js) — por isso chega com o site fechado.
   No iPhone só funciona com o site posto na Tela de Início e aberto por lá. */
const temPush = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const ehIOS = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const instalado = () => typeof window !== "undefined" && ((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true);
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function deB64(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/"), bin = atob(t + "=".repeat((4 - t.length % 4) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
async function registro() { return navigator.serviceWorker.register("/sw.js"); }
async function chavePublica() {
  const r = await fetch(REST + "rpc/vistoria_push_chave_publica", { method: "POST", headers: HEADERS, body: "{}" });
  if (r.status === 404) return { falta: "sql" };
  if (!r.ok) throw new Error(await erroDe(r, "Não consegui ler a chave da notificação"));
  const k = await r.json();
  return k ? { chave: k } : { falta: "robo" };
}
const gravarAssinatura = sub => {
  const j = sub.toJSON();
  return rpc("vistoria_push_ligar", { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_aparelho: (navigator.userAgent || "").slice(0, 200) }, "Não consegui ligar a notificação");
};

/* Em que pé está a notificação NESTE aparelho:
   "sem-suporte" | "ios-instalar" | "bloqueado" | "nao-instalado" (falta o SQL)
   | "sem-chave" (falta o comando na nuvem) | "desligado" | "ligado".
   Estando ligado no aparelho, regrava no banco calado: se o robô tinha tirado
   este celular da lista (ou a conta logada mudou), ele volta sozinho. */
export async function situacaoPush() {
  if (!temPush()) return ehIOS() && !instalado() ? "ios-instalar" : "sem-suporte";
  if (Notification.permission === "denied") return "bloqueado";
  const k = await chavePublica();
  if (k.falta) return k.falta === "sql" ? "nao-instalado" : "sem-chave";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub || Notification.permission !== "granted") return "desligado";
  const usada = sub.options?.applicationServerKey ? b64(sub.options.applicationServerKey) : "";
  if (usada && usada !== k.chave) return "desligado";      // a chave do robô foi trocada: precisa ativar de novo
  await gravarAssinatura(sub);
  return "ligado";
}
/* O toque em "Ativar". O pedido de permissão é a PRIMEIRA coisa, antes de
   qualquer espera: no iPhone, depois de uma espera o toque "vence" e o
   pedido nem aparece. */
export async function ligarPush() {
  if (!temPush()) throw new Error("Este navegador não recebe notificação.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "A notificação foi bloqueada neste aparelho. Libere nas configurações do navegador (ou do aplicativo) e tente de novo." : "A permissão não foi dada.");
  const k = await chavePublica();
  if (k.falta) throw new Error(k.falta === "sql" ? "A notificação ainda não foi instalada no banco (sql/vistoria_push.sql)." : "A notificação ainda não foi ligada no robô (nuvem/vistoria_push.sh).");
  const reg = await registro(); await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey && b64(sub.options.applicationServerKey) !== k.chave) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64(k.chave) });
  await gravarAssinatura(sub);
  return "ligado";
}
export async function desligarPush() {
  const reg = temPush() ? await navigator.serviceWorker.getRegistration("/") : null;
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return "desligado";
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await rpc("vistoria_push_desligar", { p_endpoint: endpoint }, "Não consegui desligar").catch(() => {});
  return "desligado";
}
