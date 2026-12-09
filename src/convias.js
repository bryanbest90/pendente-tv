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
/* POR QUE UMA LEITURA FALHOU — porque "não respondeu" não é uma causa.

   Até 09/12/2026 o `paginar` devolvia `null` para QUALQUER resposta
   ruim, e a aba traduzia todo `null` como "as views não existem, rode
   o sql/convias_casos.sql". Era verdade no dia em que a aba nasceu e
   virou mentira depois: o Bryan viu esse aviso "algumas vezes", com as
   views no lugar havia uma semana, e a tela mandava rodar de novo um
   arquivo que não tinha nada a ver. Mensagem que acusa a causa errada
   é pior que mensagem nenhuma — manda procurar no lugar errado, e
   ainda apagava a lista que já estava na tela.

   Os quatro motivos são separados porque pedem coisas diferentes de
   quem olha: esperar (demora), nada (sessão, que se renova sozinha),
   rodar um arquivo (ausente) ou me mostrar o código (outro). */
function motivoDaFalha(status, corpo) {
  let j = null;
  try { j = JSON.parse(corpo); } catch { /* corpo que não é JSON: fica o texto */ }
  const codigo = String(j?.code || "");
  const texto = String(j?.message || corpo || "").slice(0, 160);
  let tipo = "outro";
  if (status === 404 || codigo === "PGRST205" || codigo === "42P01") tipo = "ausente";
  else if (codigo === "57014" || codigo === "PGRST003" || /statement timeout/i.test(texto)
           || status === 502 || status === 503 || status === 504) tipo = "demora";
  else if (status === 401 || codigo === "PGRST301" || codigo === "PGRST303") tipo = "sessao";
  return { tipo, status, codigo, texto };
}

/* Páginas de mil, com ordenação que termina em chave única. Sem ordem
   única junto com Range, o PostgREST devolve as páginas em ordem
   arbitrária e a mesma consulta repete e omite linhas — regra do
   projeto desde 14/10/2026.

   Devolve `{ linhas }` ou `{ falha }`, nunca os dois. DEMORA GANHA UMA
   SEGUNDA CHANCE antes de virar falha (a mesma regra do Cadastro,
   09/12/2026): o banco ocupado por um robô gravando é coisa de
   segundos, e a segunda tentativa costuma achar a tabela já na
   memória. As outras falhas não melhoram repetindo. */
async function paginarDizendo(tok, rota, ordem, { select = "*", filtro = "" } = {}) {
  const H = authHeaders(tok);
  const out = [];
  const ps = 1000;
  for (let from = 0; ; from += ps) {
    let d = null;
    for (let tentativa = 1; ; tentativa++) {
      let falha;
      try {
        const res = await fetch(
          `${SUPABASE_URL}/rest/v1/${rota}?select=${select}&order=${ordem}${filtro}`,
          { headers: { ...H, Range: `${from}-${from + ps - 1}` } });
        if (res.ok || res.status === 206) { d = await res.json(); break; }
        falha = motivoDaFalha(res.status, await res.text());
      } catch (e) {
        falha = { tipo: "rede", status: 0, codigo: "", texto: String(e?.message || e).slice(0, 160) };
      }
      if ((falha.tipo === "demora" || falha.tipo === "rede") && tentativa < 2) {
        await new Promise(ok => setTimeout(ok, 2500));
        continue;
      }
      return { falha };
    }
    if (!d?.length) break;
    out.push(...d);
    if (d.length < ps) break;
  }
  return { linhas: out };
}

/* O resto do arquivo continua no contrato antigo — `null` quando não
   deu —, agora com a segunda chance por baixo. */
async function paginar(tok, rota, ordem, opc) {
  const r = await paginarDizendo(tok, rota, ordem, opc);
  return r.linhas ?? null;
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
  return paginarDizendo(tok, "v_convias_caso", "caso_chave.asc", {
    select: "caso_chave,endereco,bairro,atc,os_count,pde,primeira_entrada," +
            "marcada_em,ultima_baixa,em_aberto,agrupamento_falhou",
  });
}

/* A frase que a tela mostra para cada motivo. Mora aqui, junto de quem
   classifica, para a aba não ter de saber código de erro nenhum. */
export function fraseDaFalha(falha, temLista) {
  const fica = temLista ? " A lista abaixo é a da última leitura boa." : "";
  switch (falha?.tipo) {
    case "ausente":
      return "As views do CONVIAS não existem no banco. Rode o sql/convias_casos.sql no Supabase.";
    case "demora":
      return "O banco demorou demais para responder agora, nas duas tentativas. " +
             "Não há nada para rodar: clique em ↻ daqui a um instante." + fica;
    case "sessao":
      return "A sessão venceu enquanto a aba estava aberta. Ela se renova sozinha — " +
             "se não voltar em um minuto, recarregue a página." + fica;
    case "rede":
      return "Não consegui falar com o banco (conexão). Clique em ↻ para tentar de novo." + fica;
    default:
      return `O banco recusou a leitura (${falha?.status || "?"}${falha?.codigo ? " " + falha.codigo : ""}: ` +
             `${falha?.texto || "sem mensagem"}). Me mande esta frase.` + fica;
  }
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

/* ── O relatório técnico de vistoria ──────────────────────
   Tudo aqui sai do modelo que o Bryan mandou em 04/12/2026
   (`DI - ESTRADA DO PORTO 98 - POLO INTERLAGOS.pdf`), não de uma ideia
   de como um relatório deveria ser. O que o banco guarda está no
   sql/convias_relatorio.sql.

   É DO CASO, não da OS: o cabeçalho do modelo traz duas OS na mesma
   linha, que são dois serviços no mesmo buraco. */
export async function fetchRelatorio(tok, casoChave) {
  const h = authHeaders(tok);
  const [d, f, m] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/convias_relatorio?caso_chave=eq.${igual(casoChave)}&select=*`, { headers: h }),
    fetch(`${SUPABASE_URL}/rest/v1/convias_relatorio_foto?caso_chave=eq.${igual(casoChave)}` +
          `&select=foto_id,rotulo,posicao&order=posicao.asc,foto_id.asc`, { headers: h }),
    fetch(`${SUPABASE_URL}/rest/v1/convias_nota_modelo?select=id,titulo,texto,ordem&order=ordem.asc,id.asc`, { headers: h }),
  ]);
  /* Sem as tabelas, a aba continua funcionando sem o relatório — é o
     mesmo trato do `fetchConviasRobo`: arquivo de SQL não rodado é
     estado conhecido, não erro para derrubar a tela. */
  if (!d.ok || !f.ok || !m.ok) return null;
  return {
    dados: (await d.json())[0] || null,
    fotos: await f.json(),
    modelos: await m.json(),
  };
}

export async function salvarRelatorio(tok, casoChave, campos, usuarioId, nome) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/convias_relatorio?on_conflict=caso_chave`, {
    method: "POST",
    headers: { ...authHeaders(tok), "Content-Type": "application/json",
               Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify([{ caso_chave: casoChave, ...campos,
      atualizado_em: new Date().toISOString(),
      atualizado_por: usuarioId || null, atualizado_por_nome: nome || null }]),
  });
  if (!r.ok) throw new Error((await r.text()).slice(0, 200));
  return (await r.json())[0];
}

/* A ESCOLHA DAS FOTOS É GRAVADA INTEIRA, apagando e regravando. A
   alternativa — comparar o que mudou e mandar só a diferença — é mais
   código para um conjunto de no máximo algumas dezenas de linhas, e
   erra calada quando a conta da diferença erra. */
export async function salvarRelatorioFotos(tok, casoChave, lista) {
  const h = { ...authHeaders(tok), "Content-Type": "application/json" };
  const d = await fetch(`${SUPABASE_URL}/rest/v1/convias_relatorio_foto?caso_chave=eq.${igual(casoChave)}`,
    { method: "DELETE", headers: h });
  if (!d.ok) throw new Error((await d.text()).slice(0, 200));
  if (!lista.length) return;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/convias_relatorio_foto`, {
    method: "POST", headers: h,
    body: JSON.stringify(lista.map((x, i) => ({
      caso_chave: casoChave, foto_id: x.foto_id, rotulo: x.rotulo, posicao: i })))
  });
  if (!r.ok) throw new Error((await r.text()).slice(0, 200));
}

export async function salvarNotaModelo(tok, titulo, texto, nome) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/convias_nota_modelo`, {
    method: "POST",
    headers: { ...authHeaders(tok), "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify([{ titulo, texto, ordem: 100, criado_por_nome: nome || null }]),
  });
  if (!r.ok) throw new Error((await r.text()).slice(0, 200));
  return (await r.json())[0];
}

/* O MODELO ESCREVE "ESTRADA DO PORTO" e "Nº: 98" em campos separados,
   e a nossa `os_entrada` guarda os dois juntos numa string só. A
   separação é pela ÚLTIMA vírgula, porque o nome da rua pode ter
   vírgula e o número não tem. Não achando número, devolve tudo como
   rua e deixa o Nº vazio — chutar um número num documento que vai
   para a prefeitura é pior que deixar em branco. */
export function partirEndereco(completo) {
  const s = String(completo || "").trim();
  const m = s.match(/^(.*),\s*([0-9][0-9A-Za-z\-/]*)\s*$/);
  return m ? { rua: m[1].trim(), numero: m[2].trim() } : { rua: s, numero: "" };
}

/* A MARCA DO CABEÇALHO VEM JUNTO COM O SITE, e não de um arquivo que
   alguém sobe. É sempre a mesma em todo relatório — fazê-la depender
   de uma configuração só criava um jeito de o documento sair sem ela.
     (Bryan, 04/12/2026: "quero que não tenha essa opção, quero que
      seja usado sempre esse logotipo")
   Ela é TEXTO embutido, e não um `import` da imagem: o Vite só embute
   arquivo abaixo de 4 KB, e acima disso o import vira um endereço —
   que não resolve na aba em branco onde o PDF é escrito. A marca
   sairia faltando, e só no papel. O porquê do tamanho está no próprio
   src/assets/logoRelatorio.js. */
import logoRelatorio from "./assets/logoRelatorio.js";

/* ── O PDF ────────────────────────────────────────────────
   Abre uma ABA NOVA com o documento pronto e chama a impressão, onde
   a pessoa escolhe "Salvar como PDF". Uma aba isolada e não um canto
   da tela: o CSS de impressão do relatório não encosta no do site, e
   o navegador cuida de quebra de página e margem, que é trabalho dele.

   A NOTA FICA NUM `<tfoot>`, e isso não é detalhe de estilo: é como o
   navegador a repete no pé de TODA página sem a gente contar linha. É
   a mesma coisa que o Word faz no modelo, e foi conferido gerando o
   PDF de três páginas e lendo as três.

   `page-break-inside: avoid` em cada bloco: foto partida ao meio por
   uma quebra de página num documento que vai para a prefeitura é
   defeito visível a olho nu. */
export function imprimirRelatorio({ cab, nota, osTexto, blocos }) {
  const logo = logoRelatorio;
  const E = (t) => String(t ?? "").replace(/[&<>"]/g,
    c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
  const dataBR = (() => {
    const m = String(cab.data_relatorio || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : E(cab.data_relatorio);
  })();

  const rodape = `
    <div class="nota">
      <p><b>Nota:</b> ${E(nota).replace(/\n/g, "<br>")}</p>
      <p><b>Metragem executada:</b> ${E(cab.metragem)}</p>
      <p><b>Revestimento:</b> ${E(cab.asfalto)}</p>
    </div>`;

  const corpo = blocos.map(b => `
    <tbody class="bloco">
      <tr><td colspan="3" class="faixa">${E(b.rotulo)}</td></tr>
      <tr><td colspan="3" class="foto"><img src="${E(b.url)}" alt=""></td></tr>
    </tbody>`).join("");

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Relatório técnico de vistoria — ${E(cab.endereco)}, ${E(cab.numero)}</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin:0; font:11pt/1.35 Calibri,Carlito,"Segoe UI",Arial,sans-serif; color:#000; }
  table { width:100%; border-collapse:collapse; table-layout:fixed; }
  td { border:1px solid #000; padding:3px 6px; vertical-align:middle; }
  .titulo td { text-align:center; }
  .titulo h1 { margin:0; font-size:19pt; font-weight:700; line-height:1.15; }
  .logo { width:27%; text-align:center; padding:4px; }
  /* 24mm é o que deixa a marca legível sem esticar a linha do título
     acima do que ela tem no modelo. Dá para mexer num número só. */
  .logo img { max-width:100%; max-height:24mm; }
  .cabecalho td { font-weight:700; font-size:10.5pt; }
  /* #4c94d8 NÃO É CHUTE: medido no PDF modelo do Bryan, varrendo os
     pixels da faixa — 3.439 de 3.442 na página 1 e 4.255 de 4.260 na
     página 2, o mesmo valor nas duas. Eu tinha posto #5b9bd5 de
     memória, e ele viu a diferença na tela. */
  .faixa { background:#4c94d8; color:#fff; font-weight:700; text-align:center;
           letter-spacing:.5px; font-size:10.5pt; }
  .foto { text-align:center; padding:6px; }
  /* 85mm deixa DOIS blocos por página com folga para o rodapé; mais
     que isso e a segunda foto é empurrada sozinha para a página
     seguinte, deixando meia folha em branco. */
  .foto img { max-width:96%; max-height:85mm; }
  .bloco { page-break-inside:avoid; break-inside:avoid; }
  .nota { border:1px solid #000; border-top:none; padding:4px 6px;
          font-size:10pt; text-align:justify; }
  .nota p { margin:0 0 1px; font-weight:700; }
  .vazio { color:#fff; }
</style></head><body>

<table>
  <tr class="titulo">
    <td colspan="2"><h1>RELATÓRIO TÉCNICO DE VISTORIA<br>INTERLAGOS</h1></td>
    <td class="logo">${logo ? `<img src="${E(logo)}" alt="">` : '<span class="vazio">.</span>'}</td>
  </tr>
</table>
<table class="cabecalho">
  <tr><td style="width:55%">ENDEREÇO: ${E(cab.endereco)}</td>
      <td style="width:22%">Nº: ${E(cab.numero)}</td>
      <td>ASFALTO: ${E(cab.asfalto)}</td></tr>
  <tr><td>PROCESSO: ${E(cab.processo)}</td>
      <td colspan="2">DATA: ${dataBR}</td></tr>
  <tr><td>O.S: ${E(osTexto)}</td>
      <td colspan="2">METRAGEM: ${E(cab.metragem)}</td></tr>
</table>

<table>
  <tfoot><tr><td colspan="3" style="border:none;padding:0">${rodape}</td></tr></tfoot>
  ${corpo}
</table>

<script>
  /* ESPERA AS FOTOS CARREGAREM ANTES DE IMPRIMIR. Sem isto o
     navegador abre a janela de impressão com as imagens pela metade,
     e o PDF sai com molduras vazias — e quem salvou não tem como
     saber, porque a janela de impressão já cobriu a tela. */
  var imgs = Array.prototype.slice.call(document.images);
  var faltam = imgs.filter(function (i) { return !i.complete; }).length;
  function pronto() { if (--faltam <= 0) setTimeout(function(){ window.print(); }, 150); }
  if (!faltam) setTimeout(function(){ window.print(); }, 150);
  else imgs.forEach(function (i) {
    if (i.complete) return;
    i.addEventListener('load', pronto); i.addEventListener('error', pronto);
  });
<\/script>
</body></html>`;

  const w = window.open("", "_blank");
  if (!w) throw new Error("o navegador bloqueou a aba nova — libere o pop-up deste site");
  w.document.write(html);
  w.document.close();
}
