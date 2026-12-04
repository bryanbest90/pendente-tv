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

/* DOIS FILTROS, DUAS REGRAS OPOSTAS — e usar a mesma nos dois foi o
   defeito que deixou a tela do caso em branco na primeira vez que o
   Bryan abriu (03/12/2026).

   `in.(a,b)` SEPARA OS VALORES POR VÍRGULA, então um valor que tenha
   vírgula precisa de aspas, senão o PostgREST parte o nome em dois e
   responde 200 trazendo outra coisa.

   `eq.valor` NÃO TEM SEPARADOR, e aspas ali entram como parte do
   valor procurado. Medido: `endereco=eq."RUA MANOEL DE LIMA, 503"`
   devolve 0 linhas e `endereco=eq.RUA MANOEL DE LIMA, 503` devolve 5.
   Espaço e vírgula passam direto; o que não passa é a aspa. */
const aspas  = v => encodeURIComponent(`"${String(v).replace(/"/g, '""')}"`);   // só para in.()
const igual  = v => encodeURIComponent(String(v));                              // só para eq.

/* ── A lista da aba ──────────────────────────────────────── */
export async function fetchConviasCasos(tok) {
  return paginar(tok, "v_convias_caso", "caso_chave.asc", {
    select: "caso_chave,endereco,bairro,atc,os_count,pde,primeira_entrada," +
            "marcada_em,ultima_baixa,em_aberto,agrupamento_falhou",
  });
}

/* ── Um caso: as OS dele e a linha do tempo de cada uma ──── */
export async function fetchConviasCaso(tok, casoChave) {
  const filtro = `&caso_chave=eq.${igual(casoChave)}`;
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

/* ═══════════════ AS FOTOS ═══════════════ */

export async function fetchConviasFotos(tok, numerosOS) {
  if (!numerosOS?.length) return [];
  return paginar(tok, "convias_foto", "numero_os.asc,tirada_em.asc,arquivo.asc,id.asc", {
    select: "id,numero_os,etapa_chave,tss,tse,arquivo,caminho,caminho_min," +
            "origem,tirada_em,bytes,criado_em",
    filtro: `&numero_os=in.(${numerosOS.join(",")})`,
  });
}

/* As URLs assinadas vêm em lote: uma chamada para cada 200 fotos, em
   vez de uma por foto. Valem 8 horas — o bastante para uma sessão
   inteira sem a imagem morrer no meio da tela. Mesmo jeito da aba
   Análise. */
export async function assinarConvias(tok, caminhos, segundos = 8 * 3600) {
  const mapa = {};
  const limpos = [...new Set(caminhos.filter(Boolean))];
  for (let i = 0; i < limpos.length; i += 200) {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/convias-fotos`, {
      method: "POST", headers: authHeaders(tok),
      body: JSON.stringify({ expiresIn: segundos, paths: limpos.slice(i, i + 200) }),
    });
    if (!res.ok) throw new Error(await textoDoErro(res, "Não consegui abrir as fotos"));
    for (const r of await res.json())
      if (r.signedURL) mapa[r.path] = SUPABASE_URL + "/storage/v1" + r.signedURL;
  }
  return mapa;
}

/* A FOTO SUBIDA À MÃO VAI PARA UMA ETAPA ESCOLHIDA, e é por isso que
   ela leva `etapa_chave` enquanto a do robô vai com vazio: aqui a
   pessoa disse a qual etapa a foto pertence, e não há o que adivinhar. */
export async function subirFotoConvias(tok, { numero_os, etapa_chave, arquivo, blob, usuarioId }) {
  /* O caminho dentro do bucket repete a mesma forma da coleta —
     OS/etapa/arquivo —, para quem abrir o bucket pelo Supabase achar
     a foto sem precisar do banco. O prefixo `m/` separa o que foi
     subido à mão do que o robô baixou. */
  const seguro = String(arquivo).replace(/[^\w.-]+/g, "_").slice(0, 60);
  const caminho = `m/${numero_os}/${String(etapa_chave || "SEM_ETAPA").replace(/[^\w]+/g, "_")}/${Date.now()}_${seguro}`;
  const env = await fetch(`${SUPABASE_URL}/storage/v1/object/convias-fotos/${encodeURI(caminho)}`, {
    method: "POST",
    headers: { ...authHeaders(tok), "Content-Type": blob.type || "image/jpeg" },
    body: blob,
  });
  if (!env.ok) throw new Error(await textoDoErro(env, "Não consegui subir a foto"));

  const res = await fetch(`${SUPABASE_URL}/rest/v1/convias_foto`, {
    method: "POST",
    headers: { ...authHeaders(tok), Prefer: "return=representation" },
    body: JSON.stringify({
      numero_os, etapa_chave: etapa_chave || "", arquivo: seguro, caminho,
      origem: "manual", bytes: blob.size || null, enviada_por: usuarioId || null,
    }),
  });
  if (!res.ok) {
    /* O ARQUIVO JÁ SUBIU E A LINHA NÃO ENTROU: sem este aviso, a foto
       fica ocupando espaço no bucket e invisível para sempre, porque
       quem lê a tela lê o banco. */
    throw new Error(await textoDoErro(res,
      "A foto subiu mas não consegui gravá-la na etapa — ela ficou órfã no armazenamento"));
  }
  return (await res.json())[0];
}

export async function apagarFotoConvias(tok, foto) {
  /* O arquivo sai junto com a linha. Apagar só a linha deixaria o
     arquivo no bucket sem dono — espaço que ninguém mais sabe de quem
     é, que foi exatamente o cuidado que a Análise teve ao apagar um
     pedido. */
  const r = await fetch(`${SUPABASE_URL}/rest/v1/convias_foto?id=eq.${foto.id}`, {
    method: "DELETE", headers: { ...authHeaders(tok), Prefer: "return=representation" },
  });
  if (!r.ok) throw new Error(await textoDoErro(r, "Não consegui apagar a foto"));
  if (!(await r.json())?.length) throw new Error("Nada foi apagado — pode ser falta de permissão.");
  const alvos = [foto.caminho, foto.caminho_min].filter(Boolean);
  if (alvos.length)
    await fetch(`${SUPABASE_URL}/storage/v1/object/convias-fotos`, {
      method: "DELETE", headers: authHeaders(tok), body: JSON.stringify({ prefixes: alvos }),
    }).catch(() => {});
}

/* ── Pedir ao robô as fotos de uma OS ────────────────────── */
export async function pedirFotosConvias(tok, numero_os, usuarioId) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/analise_pedido`, {
    method: "POST",
    headers: { ...authHeaders(tok), Prefer: "return=representation" },
    body: JSON.stringify({
      tipo: "convias", numero_os, equipes: [], pedido_por: usuarioId || null,
    }),
  });
  if (res.ok) return { jaExistia: false, pedido: (await res.json())[0] };
  const t = await res.text();
  /* 23505 é o índice que impede dois pedidos na fila para a mesma OS.
     Dois cliques impacientes viram duas coletas de vinte minutos no
     GEOCALL, e a tela precisa dizer isso em vez de mostrar um erro
     cru do PostgREST. */
  if (res.status === 409 || /23505|sem_repetir/.test(t)) return { jaExistia: true };
  throw new Error(`Não consegui pedir a coleta (${res.status}).`);
}

/* O que já está na fila para estas OS, para o botão não oferecer de
   novo o que o robô ainda vai fazer. */
export async function fetchPedidosConvias(tok, numerosOS) {
  if (!numerosOS?.length) return [];
  const r = await fetch(`${SUPABASE_URL}/rest/v1/analise_pedido` +
    `?tipo=eq.convias&numero_os=in.(${numerosOS.join(",")})` +
    `&select=id,numero_os,estado,pedido_em,terminou_em,fotos,erro` +
    `&order=pedido_em.desc`, { headers: authHeaders(tok) });
  return r.ok ? r.json() : [];
}

/* ── O que o robô fez sozinho ──────────────────────────────
   Desde 04/12/2026 o robô não espera mais o botão: ele compara a
   carteira de hora em hora com o que já coletou e vai buscar o que
   mudou (sql/convias_coleta.sql). Sem esta leitura, a tela continuaria
   oferecendo "buscar fotos" como se nada estivesse acontecendo — e
   quem olha não teria como saber se a OS já foi visitada, nem por que
   uma OS sem foto está sem foto.

   DUAS CONSULTAS E NÃO UMA VIEW: a view que decide (`v_convias_coleta_fila`)
   é do robô e não é liberada para o navegador — ela lê `os_nota`,
   `execucao` e `pendente_os` sem a trava da aba, porque a chave de
   serviço do robô não passa pelo `tem_convias()`. A tela já tem a
   lista de casos; cruzar aqui custa nada e não abre porta nenhuma. */
export async function fetchConviasRobo(tok) {
  const h = authHeaders(tok);
  const [v, k] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/convias_varredura?id=eq.1` +
      `&select=quando,carteira_em,olhadas,enfileiradas,resumo`, { headers: h }),
    fetch(`${SUPABASE_URL}/rest/v1/convias_coleta` +
      `?select=numero_os,coletada_em,enfileirada_em,fotos,etapas_com_foto,etapa_aberta,` +
      `tentativas,revisitas,leitura_suspeita,etapas_vistas,etapas_execucao,motivo` +
      `&order=numero_os.asc`, { headers: h }),
  ]);
  /* AUSENTE NÃO É ERRO: enquanto o sql/convias_coleta.sql não tiver
     sido rodado, as tabelas não existem e a aba tem de continuar
     funcionando como antes, com o botão. `null` é esse estado, e a
     tela o distingue de "rodou e não achou nada". */
  if (!v.ok || !k.ok) return null;
  const varredura = (await v.json())[0] || null;
  const coletas = await k.json();
  const porOS = new Map(coletas.map(c => [String(c.numero_os).trim(), c]));
  return { varredura, coletas, porOS };
}

/* VARRER AGORA, à mão.
   A varredura automática só enfileira das 19h às 7h, porque o robô
   entra no GEOCALL com o login do Bryan e sessão de robô disputando
   com sessão de gente derruba a coleta (medido em 26/11, e de novo na
   primeira rodada automática, 04/12 às 09:21). Mas testar precisa ser
   possível na hora:
     "tenho que ter a opção de fazer essa varredura manualmente, só
      para nossos testes" (Bryan, 04/12/2026)

   O `p_forcar` passa por cima do relógio, da carteira e da janela.
   Quem pode chamar é conferido DENTRO da função, no banco, pelo
   `pode_convias` — não aqui. */
export async function varrerConviasAgora(tok, teto = 8) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/convias_enfileirar`, {
    method: "POST", headers: { ...authHeaders(tok), "Content-Type": "application/json" },
    body: JSON.stringify({ p_teto_novas: teto, p_minimo_min: 0, p_forcar: true }),
  });
  if (!r.ok) {
    const t = await r.text();
    /* 404 do PostgREST aqui é o arquivo de SQL não rodado — e vale
       dizer isso em vez de mostrar o texto cru, que não ajuda. */
    throw new Error(r.status === 404
      ? "a varredura não existe no banco — rode o sql/convias_coleta.sql"
      : (t.slice(0, 200) || `erro ${r.status}`));
  }
  return r.json();   // [{numero_os, motivo}, ...]
}

/* POR QUE A OS VAI VOLTAR — e as duas respostas não valem o mesmo.
   O banco escreve o motivo em texto justamente para separar "a equipe
   ainda não terminou" (espera, não é defeito) de "não conseguimos
   ler" (defeito nosso, e alguém tem de saber). A tela lia só o
   booleano `etapa_aberta` e chamava os dois de "esperando a equipe
   terminar": tropeço do robô apresentado como não-problema. */
export function porqueVolta(coleta) {
  if (!coleta) return null;
  if (coleta.leitura_suspeita) return "leitura";
  if (!coleta.etapa_aberta) return null;
  const m = String(coleta.motivo || "");
  if (/não abriram|não baixaram/i.test(m)) return "defeito";
  if (/sem resultado|clipe/i.test(m)) return "espera";
  return "espera";
}

/* ── Casar foto com etapa ─────────────────────────────────
   A do robô vem sem etapa (ver o comentário no sql/convias_foto.sql):
   ele lê o serviço e o resultado na tela do GEOCALL, mas não a data,
   e a chave de uma etapa é (OS, serviço, dia).

   Então casa-se por (tss, tse) — E SÓ QUANDO BATE COM UMA ETAPA SÓ.
   Batendo com duas (o mesmo serviço feito em dois dias), as fotos
   ficam num bloco "fotos desta OS", visíveis e sem dono. Chutar uma
   das duas poria a foto na passagem errada de um relatório que vai
   para a prefeitura — a mesma regra do mapa deste projeto: pino
   errado é pior que pino nenhum. */
export function casarFotosComEtapas(etapas, fotos) {
  const porEtapa = new Map();   // etapa_chave -> [fotos]
  const soltas = [];
  /* ETAPA APAGADA NÃO PODE SUMIR COM AS FOTOS DELA. A foto subida à
     mão guarda a chave da etapa; apagada a etapa, essa chave não
     existe mais e a foto não era desenhada por ninguém — ficava
     invisível para sempre, com o arquivo ocupando o bucket. E são
     justamente as fotos da vistoria, que não existem em sistema
     nenhum além deste. Agora elas caem em `soltas`. (03/12/2026) */
  const existe = new Set(etapas.map(e => e.etapa_chave));
  const chave = (a, b) => `${String(a || "").trim().toUpperCase()}|${String(b || "").trim().toUpperCase()}`;

  const candidatas = new Map(); // (tss|tse) -> [etapas do geocall]
  for (const e of etapas.filter(e => e.origem === "geocall")) {
    const k = chave(e.tss, e.tse);
    (candidatas.get(k) || candidatas.set(k, []).get(k)).push(e);
  }
  for (const f of fotos) {
    if (f.etapa_chave) {                       // subida à mão: a pessoa escolheu
      if (existe.has(f.etapa_chave)) {
        const k = f.etapa_chave;
        (porEtapa.get(k) || porEtapa.set(k, []).get(k)).push(f);
      } else {
        soltas.push({ ...f, _motivo: "a etapa em que ela estava foi apagada" });
      }
      continue;
    }
    const c = candidatas.get(chave(f.tss, f.tse)) || [];
    if (c.length === 1) {
      const k = c[0].etapa_chave;
      (porEtapa.get(k) || porEtapa.set(k, []).get(k)).push(f);
    } else {
      soltas.push({ ...f, _motivo: c.length ? "mais de uma etapa com este serviço" : "sem etapa correspondente" });
    }
  }
  return { porEtapa, soltas };
}
