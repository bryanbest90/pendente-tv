/* ════════════════════════════════════════════════════════════
   App.jsx — a MOLDURA do site: a sessão (quem entrou), a carteira do
   Pendente (ler, conferir, importar), o cabeçalho, o menu e a troca de
   abas. Cada aba mora num arquivo de src/telas/; o que mais de uma
   tela usa mora no src/nucleo.jsx. O mapa dos arquivos está no
   src/LEIA-ME.md.

   Até 27/12/2026 isto tudo era UM arquivo de 16 mil linhas. Foi
   dividido sem mudar o que o site faz: as mesmas peças, nos mesmos
   textos, só em arquivos separados.
   ════════════════════════════════════════════════════════════ */
import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { tempo } from "./prazo.js";
import { SUPABASE_URL, HEADERS, authHeaders, usarSessao } from "./supabase.js";
import { lerRetornoDoEmail, lerPedidoDeConfirmacao } from "./conta.js";
import { parados as robosParados } from "./robos.js";
import {
  lerXLSX, fetch, SessaoCtx, FONTE_UI, FONTE_NUM, numStyle, RAIO, EXCLUDED_TSS, tssLiberada,
  familiaTssVisivel, VALID_ATCS, UNITS, norm, C, A, aplicarVisual, loadSess, saveSess, authRefresh,
  tokenFresco, fetchPerfil, REGUA_ISAP, carregarReguaIsap, dataBR, fmtDate, fetchEntradasDoPeriodo,
  fmtDiaShort, TAGS, corDaTag, TAGS_DA_OS, Etiqueta, NOTA_TAB, filtroNotaReg, notaCache,
  usarNotasDe, fetchTodasNotas, diaISO, ICONE_ABA, Icone, veVistoria, lerTabela
} from "./nucleo.jsx";
import { LoginModal } from "./telas/Login.jsx";
import { NotasModal, NotaModal } from "./telas/Notas.jsx";
import { OSModal } from "./telas/OSModal.jsx";
import { PlanilhaEntradasModal, Sidebar, Dashboard, useGasAlerts, ProjecaoModal, GasAlertModal, AlertaPrazo } from "./telas/Pendente.jsx";
import { useRobos, FaixaRobos } from "./telas/Robos.jsx";
import { useVistorias, JanelaVazamento, useAcertoNotasVistoria, VistoriaTela } from "./telas/Vistoria.jsx";

/* ══════════════════════════════════════════════════════════
   AS OUTRAS ABAS VÊM EM PEDAÇOS SEPARADOS                (02/01/2027)

   O site era UM arquivo de 1,4 MB: quem abria a Pendente baixava e o
   navegador lia também a Produção, o CONVIAS, o Itinerário, a Análise,
   o Mapa, a TV… antes de mostrar qualquer coisa. Agora a primeira tela
   leva só o que ela usa (login, Pendente, janelas de OS e de notas,
   vistoria); cada uma das outras abas é um arquivo à parte.

   PARA NINGUÉM ESPERAR NO CLIQUE: assim que a carteira está na tela e
   a página fica parada, os pedaços das abas QUE A CONTA TEM são
   buscados sozinhos (`buscar`, no efeito mais abaixo). Clicando depois
   disso, a aba abre na hora, como sempre.

   PEDAÇO QUE NÃO VEM. O nome de cada arquivo muda a cada publicação.
   Página aberta ANTES de uma publicação que ainda não tinha buscado o
   pedaço (os primeiros segundos, ou internet que caiu) não o acha mais
   no servidor. A aba então DIZ isso e oferece recarregar — não fica em
   branco. É o mesmo caso do desenho das ruas do Mapa, e o aviso de
   versão nova (src/AvisoVersao.jsx) cobre o resto.

   Não é o `React.lazy`: ele mostra o "carregando" por um instante
   mesmo com o pedaço já em casa. Esta versão desenha direto quando o
   pedaço já chegou. `mudo` = enquanto carrega não mostra nada (a TV,
   que é uma tela por cima).
   ══════════════════════════════════════════════════════════ */
function aba(carregar,nome,{mudo=false}={}){
  let Peca=null, indo=null;
  const buscar=()=>indo||(indo=carregar().then(m=>{ if(!m[nome]) throw new Error("peça ausente: "+nome); Peca=m[nome]; })
    .catch(e=>{ indo=null; throw e; }));
  function Aba(props){
    const [erro,setErro]=useState(null);
    const [vez,setVez]=useState(0);
    useEffect(()=>{ if(Peca) return; let vivo=true; setErro(null);
      buscar().then(()=>{ if(vivo) setVez(v=>v+1); },e=>{ if(vivo) setErro(e||new Error("falha")); });
      return()=>{ vivo=false; }; },[vez]);
    if(Peca) return <Peca {...props}/>;
    if(mudo) return null;
    if(erro) return <div data-aba-falhou style={{border:`1px solid ${A(C.amber,"66")}`,background:C.amberBg,borderRadius:12,padding:"22px 20px",fontSize:13.5,lineHeight:1.55,color:C.text,maxWidth:640,margin:"24px auto"}}>
      <b style={{color:C.amber}}>⚠ Não consegui carregar esta parte do site.</b>
      <div style={{color:C.textMuted,marginTop:6}}>Se o site foi atualizado há pouco, é isso: esta página é da versão anterior. Recarregue a página e a aba abre. Se não for, confira a internet e tente de novo.</div>
      <div style={{display:"flex",gap:8,marginTop:14,flexWrap:"wrap"}}>
        <button onClick={()=>window.location.reload()} style={{fontSize:13,fontWeight:700,padding:"8px 16px",borderRadius:8,cursor:"pointer",border:`1px solid ${C.accent}`,background:C.accentBg,color:C.accent,fontFamily:"inherit"}}>Recarregar a página</button>
        <button onClick={()=>setVez(v=>v+1)} style={{fontSize:13,padding:"8px 16px",borderRadius:8,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,fontFamily:"inherit"}}>Tentar de novo</button>
      </div></div>;
    return <div data-aba-carregando style={{padding:"48px 20px",textAlign:"center",fontSize:13,color:C.textDim}}>Carregando…</div>;
  }
  Aba.buscar=()=>buscar().catch(()=>{ /* quem avisa é a aba, quando for aberta */ });
  return Aba;
}
const CarteiraView=aba(()=>import("./telas/Carteira.jsx"),"CarteiraView");
const EtiquetasView=aba(()=>import("./telas/Etiquetas.jsx"),"EtiquetasView");
const MapaView=aba(()=>import("./telas/Mapa.jsx"),"MapaView",{mudo:true});   // é uma janela do tamanho da tela
const ProducaoView=aba(()=>import("./telas/Producao.jsx"),"ProducaoView");
const ItinerarioView=aba(()=>import("./telas/Itinerario.jsx"),"ItinerarioView");
const IdgView=aba(()=>import("./telas/Idg.jsx"),"IdgView");
const AnaliseView=aba(()=>import("./telas/Analise.jsx"),"AnaliseView");
const ConviasView=aba(()=>import("./telas/Convias.jsx"),"ConviasView");
const ReincidenciasView=aba(()=>import("./telas/Reincidencias.jsx"),"ReincidenciasView");
const CadastroView=aba(()=>import("./telas/Cadastro.jsx"),"CadastroView");
const AdminPainel=aba(()=>import("./telas/Admin.jsx"),"AdminPainel",{mudo:true});
const TvTela=aba(()=>import("./telas/Tv.jsx"),"TvTela",{mudo:true});
// O pedaço de cada aba, pelo id dela (para buscar adiantado).
const PECA_DA_ABA={carteira:CarteiraView,etiquetas:EtiquetasView,mapa:MapaView,producao:ProducaoView,itinerario:ItinerarioView,
  idg:IdgView,analise:AnaliseView,convias:ConviasView,reincidencias:ReincidenciasView,cadastro:CadastroView};

/* O VISUAL NOVO É O DE TODO MUNDO (Bryan, 10/12/2026: "pode aplicar
   para todos"). O de sempre continua inteiro no código e na folha de
   estilo, e dá para voltar a ele NESTE navegador abrindo o site com
   `?visual=antigo` no endereço (e `?visual=novo` desfaz). A escolha
   fica guardada. Para voltar o site inteiro, é trocar o `true` do
   fim desta função. */
function visualDaqui(){
  try{
    const q=new URLSearchParams(location.search).get("visual");
    if(q==="antigo"||q==="novo") localStorage.setItem("pt-visual",q);
    if(localStorage.getItem("pt-visual")==="antigo") return false;
  }catch{}
  return true;
}
const VISUAL_DAQUI = visualDaqui();
function lerTema(){try{return localStorage.getItem("pt-tema")==="claro"?"claro":"escuro";}catch{return "escuro";}}

/* ── Storage ── */
function saveLocal(obj){try{localStorage.setItem("sabesp-filters-v1",JSON.stringify(obj));}catch{}}
function loadLocal(){try{const d=localStorage.getItem("sabesp-filters-v1");return d?JSON.parse(d):null;}catch{return null;}}
/* GUARDAR A CARTEIRA NO NAVEGADOR É FEITO DEPOIS DE DESENHAR
   (02/01/2027). São ~1,5 MB de texto montados e gravados de uma vez;
   feito na hora, a tela esperava por isso antes de mostrar a carteira
   que acabou de chegar. A gravação é a mesma, só sai da frente.
   `cacheVez` é a trava do Sair: gravação que ficou para depois NÃO
   pode reescrever a carteira no disco de quem acabou de sair. */
let cacheVez=0;
function cacheRows(rows,updatedAt){
  const vez=++cacheVez;
  const gravar=()=>{ if(vez!==cacheVez) return; try{localStorage.setItem("sabesp-cache-v2",JSON.stringify({rows,updatedAt}));}catch{} };
  if(typeof requestIdleCallback==="function") requestIdleCallback(gravar,{timeout:3000}); else setTimeout(gravar,0);
}
function esquecerCache(){ cacheVez++; try{localStorage.removeItem("sabesp-cache-v2");}catch{} }
/* O CACHE VOLTA SEM A MARCA DO PRAZO, e isso conserta um número velho
   com cara de novo. O `aplicarPrazoIsap` reescreve o "Tempo Residual"
   contra o relógio daquele instante e carimba a linha com `__regua`
   para não recalcular duas vezes; o `cacheRows` grava as linhas JÁ
   reescritas. Lendo de volta, o carimbo fazia a função pular tudo, e a
   contagem regressiva que aparecia era a do momento em que o cache foi
   escrito — horas ou dias antes, com a tela dizendo só "usando dados
   em cache". É o mesmo defeito da coluna Entradas em 30/11: número
   velho encostado em número novo, sem nada dizendo qual é qual.
   Limpando a marca e devolvendo o valor do GEOCALL, a conta é refeita
   contra o agora. (07/12/2026) */
function loadCache(){try{
  const d=localStorage.getItem("sabesp-cache-v2");
  if(!d) return null;
  const c=JSON.parse(d);
  for(const r of c?.rows||[]){
    if(!r||!r.__regua) continue;
    if(r["Tempo Residual GEOCALL"]!==undefined) r["Tempo Residual"]=r["Tempo Residual GEOCALL"];
    delete r.__regua; delete r.__indicador; delete r.__prazoIsap;
  }
  return c;
}catch{return null;}}

/* ── Supabase API ── */
/* A CARTEIRA PODE SER LIDA PELA METADE, e esta função confere.

   Quem grava a carteira (o robô, e a importação manual daqui) faz três
   passos separados: apaga tudo, insere em lotes de 500, e só no fim
   escreve o `pendente_meta` com a hora e o total. Não é uma operação
   só. Quem ler no meio recebe 0, 500 ou 920 linhas conforme o segundo
   — e tudo isso volta com HTTP 200.

   O `total_rows` sempre veio nesta consulta e nunca foi usado. É ele
   a testemunha: o número de linhas lidas tem de ser o que o gravador
   disse ter gravado. Não batendo, espera e lê de novo — a troca leva
   um ou dois segundos. Continuando a não bater depois de quatro
   leituras, devolve `incompleta` e quem chama NÃO troca a carteira da
   tela por ela.

   O caso que isto pega de verdade não é a corrida de dois segundos, é
   o gravador morrer entre o apagar e o último lote: aí a tabela fica
   com 500 de 920 até a próxima rodada, e a tela mostrava esses 500
   como a carteira, com as contagens todas "certas" para 500 linhas.

   A testemunha é lida de novo em cada tentativa: lendo o meta antes da
   troca e as linhas depois, a primeira leitura acusa diferença e a
   segunda fecha. (08/12/2026) */
async function fetchRows(){
  let ultimo=null;
  for(let tentativa=1;tentativa<=4;tentativa++){
    /* A testemunha e as linhas saem JUNTAS (02/01/2027): eram dois
       pedidos em fila, e cada ida ao banco custa uns 190 ms. Se a
       carteira for trocada entre um e outro, a conta abaixo não fecha
       e a leitura é refeita — a mesma defesa de antes. */
    const [metaRes,lidas]=await Promise.all([
      fetch(SUPABASE_URL+"/rest/v1/pendente_meta?id=eq.1&select=updated_at,total_rows",{headers:HEADERS}),
      lerTabela(SUPABASE_URL+"/rest/v1/pendente_os?select=dados&order=id.asc")]);
    const meta = await metaRes.json();
    if(!lidas.ok) throw new Error("Erro "+lidas.status);
    const updatedAt = meta[0]?.updated_at || null;
    const allRows = lidas.linhas.map(r=>r.dados);
    // Sem total gravado (banco antigo, meta ilegível) não há o que
    // conferir: segue como sempre foi, em vez de travar a tela.
    const esperado=Number(meta[0]?.total_rows);
    const semTestemunha=meta[0]?.total_rows==null||!Number.isFinite(esperado);
    ultimo={ rows: allRows, updatedAt, esperado: semTestemunha?null:esperado,
             incompleta: !semTestemunha && esperado!==allRows.length };
    if(!ultimo.incompleta) return ultimo;
    if(tentativa<4) await new Promise(r=>setTimeout(r,2500));
  }
  return ultimo;
}
/* A CARGA COMEÇA JUNTO COM O PERFIL (02/01/2027). Ao reabrir o site
   com a sessão guardada, o perfil era pedido primeiro e a carteira só
   depois de ele voltar: uma ida ao banco (~190 ms) em fila, à toa — a
   carteira não depende do perfil, só do token. Agora os dois saem
   juntos: quem retoma a sessão chama `comecarCarga`, e a carga da
   tela (mais abaixo) aproveita o que já está a caminho. Se o perfil
   não vier (conta apagada), a sessão cai e isto é jogado fora. */
let preCarga=null;
function comecarCarga(tok){
  return { tok, pRegua:carregarReguaIsap(),
    pRows:fetchRows().then(data=>({data}),erro=>({erro})),
    pNotas:fetchTodasNotas().then(n=>({n}),erro=>({erro})) };
}
const avisoIncompleta=d=>`Carteira incompleta no servidor: ${d.rows.length} de ${d.esperado} serviços — o robô pode estar gravando.`;

/* ── REGIONAIS À PARTE ─────────────────────────────────────
   (Bryan, 16/12/2026: "mais uma regional ao pendente, porém essa
    ficará separada em tudo, ela nem deverá contar no geral, será uma
    vista separada, por enquanto só com a aba pendente... se chamará
    Santo Amaro, e quem pode visualizar eu decido nas caixinhas".)

   O recorte é o ATO 50 do mesmo relatório que o robô já baixa (ele
   escreveu "SF 50" e corrigiu: "é o ATO 50"). A carteira mora em
   tabelas PRÓPRIAS (sql/regional.sql): `regional_os`, `regional_meta`,
   `regional_historico` e `regional_nota`. Nada dela passa pela
   `pendente_os`, então o Geral, o Mapa, o Itinerário, a coluna
   Entradas, a foto diária e o CONVIAS não a enxergam — sem ninguém
   precisar lembrar de filtrar.

   A TRAVA É DO BANCO: só lê quem tem a caixinha `pode_santo_amaro` (ou
   é admin). Aqui a caixinha só decide se a entrada aparece na lateral.
   OUTRA REGIONAL: uma linha nesta lista, a caixinha no banco e a
   linha dela no `regras.js` do robô. */
const REGIONAIS=[
  { id:"santo_amaro", label:"Santo Amaro", sigla:"SA", caixinha:"pode_santo_amaro", ato:50 },
];
/* Quem vê a regional. A caixinha AUSENTE (o sql/regional.sql ainda não
   rodou) esconde a entrada até para o admin: sem as tabelas, ela só
   abriria um erro. */
function veRegional(perfil,reg){
  if(!perfil||!reg) return false;
  const v=perfil[reg.caixinha];
  if(v===undefined||v===null) return false;
  return !!v||!!perfil.admin;
}
/* A mesma conferência do `fetchRows` (carteira lida pela metade), com a
   testemunha da regional. Devolve também o MOTIVO quando não há
   carteira, porque "não instalado", "ainda não gravada" e "sem acesso"
   pedem coisas diferentes de quem está olhando. */
async function fetchRegional(reg){
  let ultimo=null;
  for(let tentativa=1;tentativa<=4;tentativa++){
    const mr=await fetch(SUPABASE_URL+`/rest/v1/regional_meta?regional=eq.${reg}&select=updated_at,total_rows`,{headers:HEADERS});
    if(!mr.ok){
      const t=await mr.text().catch(()=>"");
      if(mr.status===404||/PGRST205|42P01/.test(t)) return {rows:null,motivo:"ausente"};
      if(mr.status===401||mr.status===403) return {rows:null,motivo:"sessao"};
      throw new Error("Erro "+mr.status);
    }
    const meta=(await mr.json())[0]||null;
    if(!meta) return {rows:null,motivo:"vazia"};
    const rows=[];let de=0;const ps=1000;
    while(true){
      const r=await fetch(SUPABASE_URL+`/rest/v1/regional_os?regional=eq.${reg}&select=dados&order=id.asc`,{headers:{...HEADERS,"Range":de+"-"+(de+ps-1)}});
      if(!r.ok&&r.status!==206) throw new Error("Erro "+r.status);
      const d=await r.json();
      if(!d?.length) break;
      for(const x of d) rows.push(x.dados);
      if(d.length<ps) break;
      de+=ps;
    }
    const esperado=Number(meta.total_rows);
    ultimo={rows,updatedAt:meta.updated_at,esperado,incompleta:Number.isFinite(esperado)&&esperado!==rows.length};
    if(!ultimo.incompleta) return ultimo;
    if(tentativa<4) await new Promise(r=>setTimeout(r,2500));
  }
  return ultimo;
}
/* A LINHA É DESTA REGIONAL? A mesma regra do robô (`linhaDaRegional`
   no robo-geocall/regras.js), para a importação manual gravar
   exatamente o que o robô gravaria: ATC do polo nunca é da regional; o
   ATO tem de ser o dela (vazio não é zero nem cinquenta); e o serviço
   passa pela regra do polo — liberado vence tudo, excluído fica fora,
   "VERIFICAR ..." fica fora. */
function linhaDaRegional(r,reg){
  if(VALID_ATCS.includes(Number(r["ATC"]))) return false;
  const ato=String(r["ATO"]??"").trim();
  if(ato===""||Number(ato)!==reg.ato) return false;
  const tss=String(r["TSS"]||"").trim();
  if(tssLiberada(tss)) return true;
  if(EXCLUDED_TSS.includes(tss)) return false;
  if(/^VERIFICAR\s/i.test(tss)) return false;
  return true;
}
/* A IMPORTAÇÃO MANUAL DA REGIONAL (Bryan, 16/12/2026: "quero poder
   importar manualmente sto amaro também"). Uma transação só, pela
   mesma `regional_trocar` do robô; o banco confere que a conta tem
   Importar E a caixinha da regional. Devolve {n} ou {erro}. */
async function importarRegional(reg,linhas,H,arquivo){
  if(!linhas.length) return {vazio:true};
  let res;
  try{
    res=await fetch(SUPABASE_URL+"/rest/v1/rpc/regional_trocar",{method:"POST",headers:H,
      body:JSON.stringify({p_regional:reg.id,p_linhas:linhas,p_total:linhas.length,p_arquivo:arquivo||null})});
  }catch(e){ return {erro:"sem conexão com o banco"}; }
  const t=await res.text().catch(()=>"");
  if(res.ok) return Number(t)===linhas.length?{n:linhas.length}:{erro:`o banco respondeu ${t.slice(0,40)} para ${linhas.length} linhas`};
  if(res.status===404||/PGRST202/.test(t)) return {erro:"a importação da regional ainda não está no banco (rode o sql/regional.sql de novo)"};
  if(/42501/.test(t)||res.status===401||res.status===403) return {erro:"esta conta não pode importar "+reg.label+" (precisa de Importar e da caixinha "+reg.label+")"};
  let msg=t; try{msg=JSON.parse(t).message||t;}catch{}
  return {erro:String(msg).slice(0,200)};
}
/* O retrato de cada dia da regional, na MESMA forma da
   `pendente_historico` — o gráfico da Pendente lê sem saber a
   diferença. A coluna `unidade` vem "Santo Amaro"; o gráfico é chamado
   com a unidade "geral", que soma tudo o que vier. */
async function fetchRegionalHistorico(reg){
  const todas=[];let de=0;const ps=1000;
  while(true){
    const r=await fetch(SUPABASE_URL+`/rest/v1/regional_historico?regional=eq.${reg}&select=dia,unidade,familia,no_prazo,fora_prazo,total&order=dia.asc,unidade.asc,familia.asc`,
      {headers:{...HEADERS,"Range":de+"-"+(de+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    for(const x of d) todas.push(x);
    if(d.length<ps) break;
    de+=ps;
  }
  return todas;
}
/* AS ENTRADAS DA REGIONAL (sql/regional_entrada.sql) — a coluna
   Entradas de Santo Amaro. O mesmo desenho da `os_entrada` do polo,
   numa tabela DELA: um gatilho na `regional_os` anota cada serviço na
   primeira vez que ele aparece, e a anotação fica depois que ele sai.
   (Bryan, 16/12/2026: "para adicionarmos quantos entraram na aba
   pendente de santo amaro, o que precisamos?" — "pode fazer então".)

   Devolve null se a tabela não existe ou a leitura falhou: aí a coluna
   não aparece, como no polo — zero seria uma afirmação falsa. */
async function fetchEntradasRegional(reg,dia){
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+`/rest/v1/regional_entrada?regional=eq.${reg}&data_insercao=eq.${dia}`
      +`&select=numero_os,tss,data_insercao,familia,atc,endereco,bairro,origem`
      // com o dia fixo, OS + TSS fecham a chave primária
      +`&order=numero_os.asc,tss.asc`,
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* O DIA EM QUE A ANOTAÇÃO COMEÇOU. Até ele (inclusive) o número é
   INCOMPLETO: o que entrou e já saiu da carteira antes disso nunca foi
   visto. Sai do próprio dado (a primeira anotação), não de uma data
   escrita à mão. */
async function fetchEntradaRegionalInicio(reg){
  const r=await fetch(SUPABASE_URL+`/rest/v1/regional_entrada?regional=eq.${reg}&select=registrado_em&order=registrado_em.asc&limit=1`,{headers:HEADERS});
  if(!r.ok) return null;
  const t=(await r.json())?.[0]?.registrado_em;
  return t?diaISO(new Date(t)):null;
}
/* CONTAR AS ENTRADAS DE UM DIA, por família e por família+TSS. Uma
   função só para o polo e para a regional — cada um passa o seu filtro
   (`aceita`). Regra copiada é regra que diverge. */
function contarEntradas(linhas,aceita){
  const porFam=new Map(),porTss=new Map(),lista=[];
  for(const e of linhas){
    if(!aceita(e)) continue;
    const tss=String(e.tss||"").trim();
    const f=String(e.familia||"").trim();
    porFam.set(f,(porFam.get(f)||0)+1);
    // chave por familia+TSS: a mesma TSS aparece em mais de uma
    // familia, e a chave so pelo nome fazia as duas somarem a
    // contagem cheia, cada uma mostrando o total da outra junto.
    const k=f+"\u0000"+tss;
    porTss.set(k,(porTss.get(k)||0)+1);
    lista.push(e);
  }
  return {porFam,porTss,lista,total:lista.length,
    aproximadas:lista.filter(e=>e.origem==="foto").length};
}
// Pagina de 1000 em 1000 como as demais buscas.
// Sem isso o Supabase devolve so as 1000 primeiras linhas e, como a ordem
// e dia.asc, quem fica de fora sao os dias MAIS RECENTES — o grafico
// simplesmente parava de crescer. Com ~46 linhas por dia, o corte chegou
// em 08/09/2026, quando o historico passou de 24 dias.
/* Série de entradas por dia/família/unidade, da v_entrada_serie.
   Tem a mesma forma da pendente_historico de propósito: o gráfico já
   filtra aquela por unidade e família, e assim as duas séries passam
   pelo mesmo filtro. */
/* PAGINADA, e isso não é zelo: a view tem uma linha por dia × família ×
   unidade e já passou de 1.500. O PostgREST corta em 1.000 por resposta
   e não avisa — devolve 200 com o pedaço. Sem o Range, o gráfico ficava
   com um recorte arbitrário da série: em 02/10 o VAZAMENTO aparecia com
   2 entradas (só Embu-Guaçu) em vez de 39, porque as linhas de
   Interlagos e Grajau caíam fora do corte. O order existe pelo mesmo
   motivo: sem ele o Postgres não promete ordem entre as páginas, e a
   paginação passa a poder repetir e pular linha. */
async function fetchEntradaSerie(){
  const r=await lerTabela(SUPABASE_URL+"/rest/v1/v_entrada_serie?select=dia,unidade,familia,entradas,aproximadas&order=dia.asc,unidade.asc,familia.asc");
  return r.ok?r.linhas:null;   // view não criada: o gráfico volta ao que era
}
async function fetchHistorico(){
  const r=await lerTabela(SUPABASE_URL+"/rest/v1/pendente_historico?select=dia,unidade,familia,no_prazo,fora_prazo,total&order=dia.asc,unidade.asc,familia.asc");
  if(!r.ok) throw new Error("Erro historico "+r.status);
  return r.linhas;
}
/* ── Desde quando a OS está na carteira ──────────────────────
   O pendente do GEOCALL é uma foto do agora: não diz há quanto
   tempo a OS está lá. Quem sabe é a nossa própria série diária.

   Não trazemos a série inteira para o navegador — pedimos ao
   banco só as OS que entraram DEPOIS da data escolhida, que é um
   punhado, e o resto se resolve com um Set. Trazer tudo seria
   dezenas de milhares de linhas para responder uma pergunta que
   cabe num filtro do Postgres.
   ───────────────────────────────────────────────────────────── */
async function fetchEntradaDesde(dia){
  const os=[];let from=0;const ps=1000;
  while(true){
    const res=await fetch(SUPABASE_URL+`/rest/v1/v_os_entrada?entrou_em=gte.${dia}&select=numero_os&order=numero_os.asc`,
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206){
      const txt=await res.text().catch(()=>"");
      if(res.status===404||/v_os_entrada/.test(txt))
        throw new Error("a view v_os_entrada ainda não existe no banco — rode sql/entrada_carteira.sql");
      throw new Error("HTTP "+res.status);
    }
    const data=await res.json();
    if(!data?.length)break;
    os.push(...data.map(r=>String(r.numero_os??"").replace(/\D/g,"")));
    if(data.length<ps)break;
    from+=ps;
  }
  // Primeiro dia guardado: antes disso a pergunta não tem resposta,
  // e é melhor a tela avisar do que fingir que tem.
  let primeiroDia=null;
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_os_entrada?select=primeiro_dia_da_serie&limit=1",{headers:{...HEADERS}});
    if(r.ok)primeiroDia=(await r.json())?.[0]?.primeiro_dia_da_serie??null;
  }catch{}
  return{osSet:new Set(os.filter(Boolean)),primeiroDia};
}
/* QUEM VÊ O ITINERÁRIO. A aba nasceu pendurada na caixinha Produção;
   o Bryan liberou Produção para uma conta e o Itinerário veio junto
   (14/12/2026: "separa"). Agora tem caixinha própria,
   `perfis.pode_itinerario`. O DESFAZER ESTÁ AQUI: no banco que ainda
   não tem a coluna o campo chega `undefined` e a aba segue a Produção,
   como sempre — a ordem de rodar o SQL e publicar o site não importa.
   `false` é resposta ("não vê"); só a AUSÊNCIA cai na Produção. */
function veItinerario(perfil){
  if(!perfil) return false;
  return perfil.pode_itinerario===undefined||perfil.pode_itinerario===null
    ? !!perfil.pode_producao : !!perfil.pode_itinerario;
}

/* As abas que esta conta enxerga. Uma lista só: a fileira do topo
   (visual de sempre), o menu da lateral (visual novo) e a busca
   adiantada dos pedaços leem daqui. */
function abasDaConta(perfil,emRegional){
  return emRegional?[{id:"pendente",label:"Pendente",icon:"📋"}]:[{id:"pendente",label:"Pendente",icon:"📋"},
              ...(perfil?.pode_carteira?[{id:"carteira",label:"Carteira",icon:"📊"}]:[]),
              ...(perfil?.pode_etiquetas?[{id:"etiquetas",label:"Etiquetas",icon:"🏷"}]:[]),
              ...(perfil?.pode_mapa?[{id:"mapa",label:"Mapa",icon:"🗺"}]:[]),
              ...(perfil?.pode_producao?[{id:"producao",label:"Produção",icon:"👷"}]:[]),
              ...(veItinerario(perfil)?[{id:"itinerario",label:"Itinerário",icon:"🚚"}]:[]),
              ...(perfil?.pode_idg?[{id:"idg",label:"IDG",icon:"🎯"}]:[]),
              ...(perfil?.pode_analise?[{id:"analise",label:"Análise",icon:"📷"}]:[]),
              ...(perfil?.pode_convias?[{id:"convias",label:"CONVIAS",icon:"🚧"}]:[]),
              ...(perfil?.pode_reincidencias?[{id:"reincidencias",label:"Reincidências",icon:"🔁"}]:[]),
              ...(perfil?.pode_cadastro?[{id:"cadastro",label:"Cadastro",icon:"🚰"}]:[]),
              ...(veVistoria(perfil)?[{id:"vistoria",label:"Vistoria",icon:"💧"}]:[])];
}

/* "SÓ VISTORIADOR" = tem a caixinha Vistoria e nenhuma outra de
   trabalho (o Mapa toda conta tem). Fora do componente porque a carga
   da abertura também pergunta: o login que só tem a Vistoria não baixa
   o histórico do gráfico, que ele nunca vê. */
function soTemVistoria(p){
  if(!p||!p.pode_vistoria) return false;
  return !Object.keys(p).some(k=>p[k]===true&&(k==="admin"||k==="analise_admin"||(k.startsWith("pode_")&&k!=="pode_vistoria"&&k!=="pode_mapa")));
}

// "-392d,21h,9m" — o mesmo formato que o GEOCALL manda, para a tela,
// a ordenação e o robô continuarem falando a mesma língua.
function textoResidual(min){
  const neg = min < 0, a = Math.abs(min);
  const d = Math.floor(a/1440), h = Math.floor((a%1440)/60), m = a%60;
  const partes = [];
  if(d) partes.push(d+"d");
  if(d||h) partes.push(h+"h");
  partes.push(m+"m");
  return (neg?"-":"")+partes.join(",");
}

/* Idempotente de propósito: roda no carregamento, no cache e no refresh,
   e a linha já tratada carrega a marca. Sem isso, um segundo passe
   recalcularia sobre o valor já recalculado. */
function aplicarPrazoIsap(rows){
  const regua = REGUA_ISAP;
  if(!regua || !Array.isArray(rows)) return rows;
  const agora = new Date();
  for(const r of rows){
    if(r.__regua) continue;
    const ref = regua.get(norm(r["TSS"]||""));
    const comp = dataBR(r["Data de Competência"]);
    if(!ref || !comp){ r.__regua = "GEOCALL"; continue; }
    const unidadeMin = ref.tipo_prazo === "DC" ? 1440 : 60;
    /* QUANTO FALTA, EM TEMPO DE RELÓGIO — E O +1 NÃO É ENGANO.
       A conta da Sabesp é: tempo = floor(decorrido/unidade), e é
       DENTRO enquanto tempo <= prazo. Conferido na planilha deles:
       dos 107 serviços com tempo EXATAMENTE igual ao prazo, 107
       entraram como dentro do prazo, e prazo+1 é sempre fora.

       Ou seja, "prazo de 7 dias" quer dizer até o fim do 7º dia —
       o serviço só vira fora quando entra no 8º. Então o instante em
       que ele estoura é competência + (prazo+1) unidades, e é para
       lá que a contagem regressiva tem de correr.

       Isso faz o zero daqui cair no mesmo instante em que o veredito
       do índice vira FORA, e os minutos saem reais. Duas versões
       anteriores erraram: a primeira truncava e enchia a coluna de
       "0m" sem minuto quebrado; a segunda corria para prazo*unidade e
       pintava de vermelho 92 serviços que a Sabesp ainda conta como
       dentro do prazo. */
    const restam = (Number(ref.prazo)+1)*unidadeMin - Math.floor((agora - comp)/60000);
    r["Tempo Residual GEOCALL"] = r["Tempo Residual"];
    r["Tempo Residual"] = textoResidual(restam);
    r.__regua = "IDG";
    r.__indicador = ref.indicador;
    r.__prazoIsap = `${ref.prazo}${ref.tipo_prazo==="DC"?" dias":"h"}`;
  }
  return rows;
}

/* O PRAZO ANDA COM O RELÓGIO, E A TELA TEM DE ANDAR JUNTO.

   O `aplicarPrazoIsap` faz a conta contra o instante em que a carteira
   foi carregada, e carimba a linha para não refazer. Até 08/12/2026 era
   só isso: entre uma carga e outra — uma hora, com o robô em dia — a
   contagem regressiva ficava congelada. Com o robô parado (17 e
   18/11/2026, dois dias) a TV ligada continuava mostrando de verde o
   serviço que tinha estourado horas antes, e os três números de capa
   contavam como "no prazo" o que já estava fora. É o defeito de
   sempre deste projeto: número velho com cara de novo.

   Esta função refaz a conta das linhas da régua do contrato contra o
   agora. Devolve um array NOVO (para o React perceber) só quando vale
   a pena: alguma linha mudou de lado — é o que mexe nas contagens e na
   cor — ou `forcar`, que quem chama liga de tempos em tempos para o
   texto dos minutos não envelhecer. Sem mudança, devolve null e a
   tela não é redesenhada à toa.

   SÓ AS LINHAS "IDG". As do prazo do GEOCALL ("G") continuam com o
   valor que o GEOCALL exportou: para descontar o tempo delas seria
   preciso saber se a contagem do GEOCALL corre em relógio corrido, e
   isso nunca foi medido. Chutar aqui trocaria um número velho por um
   número inventado. Elas envelhecem até a próxima carga, e é para
   isso que existe o aviso de idade ao lado do "Atualizado". */
function reaplicarPrazoIsap(rows,forcar){
  const regua = REGUA_ISAP;
  if(!regua || !Array.isArray(rows) || !rows.length) return null;
  const agora = new Date();
  const novos = [];
  let cruzou = false;
  for(const r of rows){
    if(r.__regua!=="IDG"){ novos.push(null); continue; }
    const ref = regua.get(norm(r["TSS"]||""));
    const comp = dataBR(r["Data de Competência"]);
    if(!ref || !comp){ novos.push(null); continue; }
    const unidadeMin = ref.tipo_prazo === "DC" ? 1440 : 60;
    const txt = textoResidual((Number(ref.prazo)+1)*unidadeMin - Math.floor((agora - comp)/60000));
    if(tempo(txt)!==tempo(r["Tempo Residual"])) cruzou = true;
    novos.push(txt);
  }
  if(!cruzou && !forcar) return null;
  let mudou = false;
  rows.forEach((r,i)=>{ if(novos[i]!==null && novos[i]!==r["Tempo Residual"]){ r["Tempo Residual"]=novos[i]; mudou=true; } });
  return mudou ? [...rows] : null;
}

/* HÁ QUANTO TEMPO A CARTEIRA FOI GRAVADA, em palavras, e se isso já
   merece atenção. O robô grava de hora em hora; passando de três
   horas, alguma rodada faltou. O texto diz o FATO (a idade), não a
   causa: pode ser robô parado, senha trocada no GEOCALL ou o próprio
   GEOCALL fora — a tela não tem como saber qual. */
function idadeDaCarteira(updatedAt,agoraMs){
  const t = Date.parse(updatedAt||"");
  if(!Number.isFinite(t)) return null;
  const min = Math.floor((agoraMs - t)/60000);
  if(min < 0) return null;
  const txt = min<60 ? `há ${min} min` : min<2880 ? `há ${Math.floor(min/60)}h${min%60?String(min%60).padStart(2,"0"):""}` : `há ${Math.floor(min/1440)} dias`;
  return { min, txt, velha: min >= 180 };
}

// H = cabecalhos do login, igual as outras duas importacoes.
/* CONFERIR ANTES DE SUBSTITUIR A CARTEIRA.
   O GEOCALL as vezes exporta o arquivo torto — em 06/10/2026, as 19:02,
   vieram 877 servicos com 81 na familia errada e 573 com nome que nunca
   existiu. A conferencia roda no banco, comparando o arquivo com a
   familia que cada servico sempre teve nas 47 mil linhas de historico.

   Roda ANTES do limpar_pendente de proposito: arquivo recusado deixa a
   carteira com a foto anterior, em vez de vazia. */
async function conferirLote(rows,H){
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/conferir_lote",
      {method:"POST",headers:H,body:JSON.stringify({linhas:rows})});
    if(!r.ok) return {ok:true,indisponivel:true};   // sem conferencia, nao trava o trabalho
    return await r.json();
  }catch{ return {ok:true,indisponivel:true}; }
}
async function registrarAuditoria(v,H){
  if(v?.indisponivel) return;
  try{ await fetch(SUPABASE_URL+"/rest/v1/rpc/registrar_auditoria",
    {method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify({v})}); }catch{}
}
async function fetchUltimaAuditoria(){
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/pendente_auditoria?select=momento,total,veredito,motivo&order=momento.desc&limit=1",{headers:HEADERS});
    if(!r.ok) return null;
    return (await r.json())?.[0]||null;
  }catch{ return null; }
}

/* A carteira é trocada DE UMA VEZ SÓ, pela `pendente_trocar`
   (sql/pendente_troca.sql, 09/12/2026): apaga, grava e avisa o
   `pendente_meta` dentro de uma transação, e quem está lendo continua
   vendo a carteira antiga inteira até a nova estar pronta. O caminho
   de baixo — três pedidos separados — deixava a tabela vazia no meio.

   Ele FICA como desfazer: sem a função no banco (404 / PGRST202) a
   importação grava como sempre gravou. Função que existe e recusa NÃO
   cai nele: quem importa à mão está olhando a tela, e o motivo da
   recusa (contagem que não bate, falta da permissão) é o que ele
   precisa ler. O robô faz diferente, de propósito — lá não há ninguém
   olhando, e carteira atrasada é pior que carteira pelo caminho
   antigo. */
async function uploadRows(rows,H){
  const tr=await fetch(SUPABASE_URL+"/rest/v1/rpc/pendente_trocar",{method:"POST",headers:H,body:JSON.stringify({p_linhas:rows,p_total:rows.length})});
  const trTxt=await tr.text();
  if(tr.ok){
    if(Number(trTxt)!==rows.length) throw new Error("O banco gravou "+trTxt.slice(0,40)+" e o arquivo tem "+rows.length+" serviços.");
    return{count:rows.length,updatedAt:new Date().toISOString()};
  }
  let trCod=""; try{trCod=JSON.parse(trTxt).code||"";}catch{/* corpo que não é JSON */}
  if(!(tr.status===404||trCod==="PGRST202")){
    let msg=trTxt; try{msg=JSON.parse(trTxt).message||trTxt;}catch{/* fica o texto */}
    throw new Error("A carteira NÃO foi trocada (a anterior continua no lugar): "+String(msg).slice(0,200));
  }
  const delRes = await fetch(SUPABASE_URL+"/rest/v1/rpc/limpar_pendente",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:"{}"});
  if(!delRes.ok) throw new Error("Erro ao limpar: "+await delRes.text());
  const bs=500;
  for(let i=0;i<rows.length;i+=bs){
    const batch=rows.slice(i,i+bs).map(r=>({dados:r}));
    const res=await fetch(SUPABASE_URL+"/rest/v1/pendente_os",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify(batch)});
    if(!res.ok) throw new Error("Erro lote "+(Math.floor(i/bs)+1)+": "+await res.text());
  }
  const now=new Date().toISOString();
  await fetch(SUPABASE_URL+"/rest/v1/pendente_meta?id=eq.1",{method:"PATCH",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify({updated_at:now,total_rows:rows.length})});
  return{count:rows.length,updatedAt:now};
}

/* ── Helpers ── */
function sanitize(row){const o={};Object.keys(row).forEach(c=>{let v=row[c];if(v==null)v="";else if(typeof v==="object")v=String(v);o[c]=v;});return o;}
function parseFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=async e=>{
      const XLSX=await lerXLSX();
      const buf=e.target.result;
      const attempts=[{type:"array",cellDates:false},{type:"array",cellDates:false,raw:true},{type:"array"},{type:"binary"}];
      for(const opts of attempts){try{
        const input=opts.type==="binary"?Array.from(new Uint8Array(buf)).map(b=>String.fromCharCode(b)).join(""):buf;
        const wb=XLSX.read(input,opts);const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:""});
        if(rows.length>0){resolve(rows);return;}
      }catch{}}
      reject(new Error("Não foi possível ler o arquivo."));
    };reader.onerror=reject;reader.readAsArrayBuffer(file);
  });
}
const fetchEntradasDoDia=(dia)=>fetchEntradasDoPeriodo(dia,dia);
// A entrada mais antiga registrada — é o piso do calendário, e sai do
// próprio dado em vez de uma data escrita à mão.
async function fetchEntradaMaisAntiga(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/os_entrada?origem=neq.inicial&select=data_insercao&order=data_insercao.asc&limit=1",{headers:HEADERS});
  if(!r.ok) return null;
  return (await r.json())?.[0]?.data_insercao?.slice(0,10)||null;
}

/* ── Rodar a leitura de ouvidorias sob pedido ─────────────
   Só aparece para quem tem pode_importar (o Bryan). Escolhe o
   período e os e-mails; o site chama /api/ouvidoria (função da
   Vercel, que guarda o token) e ela dispara a tarefa que lê esses
   e-mails e marca OUVIDORIA nas OS que estão no pendente.
   Os remetentes ficam guardados neste navegador para a próxima vez.
   ───────────────────────────────────────────────────────── */
const OUV_REMETENTES_PADRAO=["amichael@sabesp.com.br","snmsilva@sabesp.com.br"];
function OuvidoriaRodarModal({sess,onClose}){
  const hoje=diaISO(new Date());
  const [de,setDe]=useState(diaISO(new Date(Date.now()-864e5)));
  const [ate,setAte]=useState(hoje);
  const [lista,setLista]=useState(()=>{try{const v=JSON.parse(localStorage.getItem("ouv-remetentes")||"null");return Array.isArray(v)&&v.length?v:OUV_REMETENTES_PADRAO;}catch{return OUV_REMETENTES_PADRAO;}});
  const [novo,setNovo]=useState("");
  const [estado,setEstado]=useState(null);   // {tipo:"ok"|"erro"|"indo", msg, link}
  const emailOk=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const guardar=l=>{setLista(l);try{localStorage.setItem("ouv-remetentes",JSON.stringify(l));}catch{}};
  const add=()=>{const e=novo.trim().toLowerCase();if(!emailOk(e))return;if(!lista.includes(e))guardar([...lista,e]);setNovo("");};
  const rodar=async()=>{
    setEstado({tipo:"indo",msg:"Disparando…"});
    try{
      const res=await fetch("/api/ouvidoria",{method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+await tokenFresco(sess)},
        body:JSON.stringify({de,ate,remetentes:lista})});
      const j=await res.json().catch(()=>({}));
      if(!res.ok) throw new Error(j.erro||("HTTP "+res.status));
      setEstado({tipo:"ok",msg:"Rodando. Leva alguns minutos; as etiquetas aparecem ao clicar em ↻ Atualizar.",link:j.sessao});
    }catch(e){setEstado({tipo:"erro",msg:String(e.message||e)});}
  };
  const campo={padding:"7px 10px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  const pode=lista.length>0&&de&&ate&&de<=ate&&estado?.tipo!=="indo";
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,width:"100%",maxWidth:480,padding:20,display:"flex",flexDirection:"column",gap:14}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Ler ouvidorias do e-mail</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>Procura as OS nos e-mails desses remetentes, no período escolhido, e marca <Etiqueta id="OUVIDORIA" pequena/> nas que estão no pendente.</div>
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",fontSize:12.5,color:C.textMuted}}>
        De <input type="date" value={de} max={ate} onChange={e=>setDe(e.target.value)} style={campo}/>
        até <input type="date" value={ate} min={de} max={hoje} onChange={e=>setAte(e.target.value)} style={campo}/>
      </div>
      <div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>E-mails de quem</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
          {lista.map(e=><span key={e} style={{display:"inline-flex",alignItems:"center",gap:6,padding:"4px 8px",borderRadius:RAIO,border:`1px solid ${C.border}`,fontSize:12,color:C.text}}>
            {e}<span onClick={()=>guardar(lista.filter(x=>x!==e))} title="Tirar" style={{cursor:"pointer",color:C.textDim}}>✕</span></span>)}
        </div>
        <div style={{display:"flex",gap:6,marginTop:8}}>
          <input value={novo} onChange={e=>setNovo(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add();}} placeholder="acrescentar e-mail" style={{...campo,flex:1,minWidth:0}}/>
          <button onClick={add} disabled={!emailOk(novo.trim())} style={{...campo,cursor:"pointer",color:C.accent}}>+</button>
        </div>
      </div>
      {estado&&<div style={{fontSize:12.5,lineHeight:1.5,color:estado.tipo==="erro"?C.red:estado.tipo==="ok"?C.green:C.textMuted}}>
        {estado.msg}{estado.link&&<> <a href={estado.link} target="_blank" rel="noreferrer" style={{color:C.accent}}>ver execução</a></>}</div>}
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
        <button onClick={rodar} disabled={!pode} style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,cursor:pode?"pointer":"default",
          border:`1px solid ${corDaTag("OUVIDORIA")}`,background:A(corDaTag("OUVIDORIA"),"1a"),color:corDaTag("OUVIDORIA"),opacity:pode?1:0.5}}>Rodar</button>
      </div>
    </div>
  </div>;
}
/* O BOTÃO DE TEMA fica NA LINHA DO TÍTULO, encostado na borda direita
   dos painéis — e não no canto da janela. Terceira posição no mesmo
   dia: nasceu no rodapé da lateral; foi para o canto de cima da
   página ("vejo mais comumente assim"); e, vendo na tela, o Bryan
   pediu "na mesma linha do painel, no limite da direita". Numa tela
   larga o canto da janela fica longe do conteúdo, que é centrado. A
   escolha fica guardada neste navegador (`pt-tema`). */
function BotaoTema({tema,setTema}){
  return <div role="group" aria-label="Tema" style={{display:"flex",gap:2,padding:3,
    borderRadius:10,background:C.card,border:`1px solid ${C.border}`}}>
    {[["escuro","Escuro","lua"],["claro","Claro","sol"]].map(([k,rot,ic])=>{const on=tema===k;
      return <button key={k} onClick={()=>setTema(k)} aria-pressed={on}
        style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6,height:30,padding:"0 11px",border:0,borderRadius:7,cursor:"pointer",
          fontFamily:"inherit",fontSize:12,fontWeight:600,background:on?C.sideActive:"transparent",color:on?C.accent:C.textMuted}}>
        <Icone d={ICONE_ABA[ic]} s={14}/>{rot}</button>;})}
  </div>;
}


export default function App(){
  const [rawRows,setRawRows]=useState(null);
  const [excludedTSS,setExcludedTSS]=useState(new Set());
  const [sortBy,setSortBy]=useState("fora");
  const [updatedAt,setUpdatedAt]=useState(null);
  const [loading,setLoading]=useState(true);
  const [uploading,setUploading]=useState(false);
  const [toast,setToast]=useState("");
  const [dragOver,setDragOver]=useState(false);
  const [activeUnit,setActiveUnit]=useState("geral");
  const [sideCollapsed,setSideCollapsed]=useState(false);
  const [historico,setHistorico]=useState(null);
  const [entradaSerie,setEntradaSerie]=useState(null);   // v_entrada_serie; null = view não existe
  const [grafEsperando,setGrafEsperando]=useState(false); // o histórico do gráfico ainda está a caminho
  const [showGasModal,setShowGasModal]=useState(false);
  const [showProjecao,setShowProjecao]=useState(false);
  const [notas,setNotas]=useState([]);
  const [showNotas,setShowNotas]=useState(false);
  const [showOuvRodar,setShowOuvRodar]=useState(false);
  const [filtroNota,setFiltroNota]=useState(null);
  const [notaAberta,setNotaAberta]=useState(null);   // edicao vinda do modal de Notas
  const [buscaModal,setBuscaModal]=useState(null);   // {rows,familia} da OS pesquisada
  const [activeTab,setActiveTab]=useState("pendente");
  /* A REGIONAL À PARTE que está na tela (null = o polo, como sempre).
     `regDados[id]` = {rows, updatedAt, motivo, historico}. Ver
     REGIONAIS. */
  const [regional,setRegional]=useState(null);
  const [regDados,setRegDados]=useState({});
  // Dia da coluna Entradas. Começa em hoje: o robô do pendente roda de
  // hora em hora, então o que entrou de manhã já está lá.
  const [diaEntrada,setDiaEntrada]=useState(()=>diaISO(new Date()));
  const [entradasDia,setEntradasDia]=useState(null);   // linhas da os_entrada; null = tabela não existe
  const [entradaMin,setEntradaMin]=useState(null);     // piso do calendário, tirado do próprio dado
  // Veredito da última subida do robô. Serve para a tarja: sem ela, um
  // relatório recusado deixa a carteira parada no horário anterior sem
  // ninguém perceber — e carteira parada parece carteira certa.
  const [auditoria,setAuditoria]=useState(null);

  const [sess,setSess]=useState(null);          // sessão do Supabase Auth (só a aba Produção usa)
  /* O VISUAL (novo para todos desde 10/12/2026; ver `visualDaqui`;
     a coluna `perfis.visual_novo` foi o ensaio e não decide mais
     nada). A troca é chamada AQUI,
     no corpo, e não num efeito: o `A()` (cor com transparência) lê a
     escolha na hora de desenhar, e os filhos desenham depois desta
     linha, na mesma passada. Num efeito, a primeira tela sairia com o
     brilho na cor antiga. A chamada só troca dois atributos da
     página, e repetir não custa nada. */
  const visualNovo=VISUAL_DAQUI;
  const [tema,setTemaCru]=useState(lerTema);
  const setTema=t=>{setTemaCru(t);try{localStorage.setItem("pt-tema",t);}catch{}};
  aplicarVisual(visualNovo,tema);

  /* ⚠ O TOKEN TEM DE SER RENOVADO PARA LER, NÃO SÓ PARA GRAVAR —
     e foi isso que fez a tela parar de se atualizar sozinha.

     *(Bryan, 07/12/2026: "a página de pendente não está mais
     atualizando automaticamente, o usuário está tendo que relogar".)*

     Até 04/12 as leituras iam com a chave anônima, que não vence
     nunca. Nesse dia elas passaram a ir com o token de quem entrou,
     para dar para fechar as tabelas ao anônimo — e o token do
     Supabase dura UMA HORA. O `tokenFresco` existia desde outubro,
     mas só era chamado antes de GRAVAR, porque gravar era a única
     coisa que precisava de login. Então, passada a hora, o vigia
     perguntava ao banco de minuto em minuto e levava 401 em todas:
     `pend` vinha nulo, a comparação nunca disparava e a página
     **ficava parada para sempre, sem uma palavra na tela**. Quem
     recarregava não entrava, porque o token guardado também estava
     vencido — e aí só restava sair e entrar de novo. Numa tela de
     parede, isso quer dizer um humano por hora.

     O conserto é renovar antes de LER também. O `tokenFresco` já
     renova só quando falta menos de um minuto, já evita duas
     renovações ao mesmo tempo e já reescreve o cabeçalho das 34
     consultas. O que faltava era chamá-lo aqui.

     E se a renovação falhar de verdade (refresh_token revogado,
     senha trocada), a tela DIZ e manda para o login, em vez de ficar
     viva mostrando um retrato velho. */
  const sessRef=useRef(null);
  sessRef.current=sess;
  const tokenValido=useCallback(async()=>{
    const s=sessRef.current;
    if(!s?.refresh_token) return !!s?.access_token;
    try{ await tokenFresco(s); return true; }
    catch{
      usarSessao(null);saveSess(null);setSess(null);
      flash("Sua sessão expirou — entre de novo.");
      return false;
    }
  },[]);

  /* ESTES TRÊS TAMBÉM ESPERAM O TOKEN. Eles rodam na abertura da
     página, antes de a carteira chegar, e por isso eram justamente os
     que saíam com o token vencido e voltavam 401 — medido num
     navegador, com a sessão expirada montada de propósito: três
     consultas com o token velho, e nenhuma delas tentada de novo
     depois, porque rodam uma vez só. A tarja da auditoria e a data da
     entrada mais antiga simplesmente não apareciam. (07/12/2026) */
  useEffect(()=>{if(!sess?.access_token)return;let vivo=true;
    (async()=>{
      if(!await tokenValido()||!vivo) return;
      // os dois juntos: um não depende do outro
      fetchEntradaMaisAntiga().then(m=>{if(vivo)setEntradaMin(m);}).catch(()=>{});
      fetchUltimaAuditoria().then(a=>{if(vivo)setAuditoria(a);}).catch(()=>{});
    })();
    return()=>{vivo=false;};
  },[sess?.access_token,tokenValido]);
  useEffect(()=>{
    if(!diaEntrada){setEntradasDia(null);return;}
    let vivo=true;
    (async()=>{
      if(!await tokenValido()||!vivo) return;
      try{const e=await fetchEntradasDoDia(diaEntrada);if(vivo)setEntradasDia(e);}
      catch{if(vivo)setEntradasDia(null);}})();
    return()=>{vivo=false;};
  /* `updatedAt` ENTRA AQUI, e não é enfeite. Antes a dependência era
     só a data, então a coluna Entradas era lida UMA vez — na abertura
     da aba — e congelava ali, enquanto a carteira ao lado continuava
     se atualizando sozinha pelo vigia do `pendente_meta`.

     Em 30/11/2026 o Bryan abriu ~30 vazamentos de manhã, viu os
     serviços aparecerem na tabela e a coluna Entradas marcando 1. O
     banco estava certo: 47 vazamentos e 165 entradas no dia. A tela
     mostrava o retrato das 07:00 — 1 e 9 —, que é a hora em que ele
     tinha aberto a página. Número velho ao lado de número novo, sem
     nada dizendo qual era qual.

     Amarrando no `updatedAt`, as entradas são relidas toda vez que a
     carteira é relida, e as duas colunas passam a falar do mesmo
     instante. (30/11/2026) */
  },[diaEntrada,updatedAt,tokenValido]);

  /* Contagem por família e por TSS, já na unidade da lateral e com as
     mesmas TSS que a tabela mostra — senão a coluna contaria o que as
     outras não contam. `fora` são entradas de família que não tem linha
     na tabela porque nada dela está aberto hoje; aparecem no total do
     cabeçalho e ficariam invisíveis sem esse aviso. */
  /* O FILTRO DA COLUNA ENTRADAS, NUMA FUNÇÃO SÓ. Ele era escrito aqui
     dentro, e a planilha de entradas precisava do mesmo — duas cópias
     seriam duas contas que um dia discordam, e a planilha existe para
     defender o número da tela. Agora as duas chamam esta. (26/11/2026) */
  const filtrarEntrada=useCallback((e)=>{
    const atcAlvo=(UNITS.find(u=>u.id===activeUnit)||UNITS[0]).atc;
    if(atcAlvo===null?!VALID_ATCS.includes(Number(e.atc)):Number(e.atc)!==atcAlvo) return false;
    const tss=String(e.tss||"").trim();
    return familiaTssVisivel(e.familia,tss)&&!excludedTSS.has(tss);
  },[activeUnit,excludedTSS]);

  const entradaInfo=useMemo(()=>entradasDia?contarEntradas(entradasDia,filtrarEntrada):null,[entradasDia,filtrarEntrada]);

  /* {ini,fim} do modal da planilha de entradas, ou null. Vive aqui em
     cima porque dois lugares o abrem: o botão ao lado da coluna
     Entradas e o modal de variação do gráfico. */
  const [planilhaEntradas,setPlanilhaEntradas]=useState(null);
  const abrirPlanilhaEntradas=useCallback((ini,fim)=>setPlanilhaEntradas({ini,fim:fim||ini}),[]);
  const [desde,setDesde]=useState("");        // "a carteira desta data para frente" (AAAA-MM-DD)
  const [entrada,setEntrada]=useState(null);  // {osSet,primeiroDia} das OS que entraram a partir de `desde`
  const [buscandoDesde,setBuscandoDesde]=useState(false);


  const [showLogin,setShowLogin]=useState(false);
  const [showAdmin,setShowAdmin]=useState(false);
  /* `null` = ainda conferindo a sessão guardada. Sem este estado, quem
     já está logado veria a tela de login PISCAR a cada carregamento,
     porque o perfil só chega depois de uma ida ao servidor. */
  const [restaurando,setRestaurando]=useState(true);
  const [avisoLogin,setAvisoLogin]=useState("");   // o que a volta do e-mail tem a dizer na tela de login
  /* O BOTÃO DO E-MAIL (28/12/2026) traz `?confirmar=<código>`. É lido
     UMA vez, aqui, e o endereço é limpo no efeito abaixo. Abrir a
     página não confirma nada: quem confirma é o botão da tela. */
  const [confirmarHash]=useState(()=>{try{return lerPedidoDeConfirmacao(window.location.search);}catch{return "";}});
  const inputRef=useRef();
  // Ref própria do botão do cabeçalho: quando não há pendente nenhum, a
  // área de arrastar também está na tela, e duas <input> na mesma ref
  // fariam o botão abrir a outra — e pular a confirmação.
  const impRef=useRef();

  // Retoma a sessão salva. O access_token dura 1h; se venceu, renova pelo
  // refresh_token — senão o usuário teria que logar de novo a cada hora.
  useEffect(()=>{(async()=>{
    /* A VOLTA DO E-MAIL DE CONFIRMAÇÃO (27/12/2026): o link do e-mail
       traz a pessoa de volta com a sessão depois do "#" do endereço.
       Vem ANTES da sessão guardada — a aba é nova, não há o que
       retomar — e o "#" é limpo na hora, para um F5 não repetir nem
       deixar o token à vista no endereço. Link vencido ou já usado
       vira uma frase na tela de login, não uma tela em branco. */
    if(confirmarHash){
      /* Veio pelo botão do e-mail: mostra a tela de confirmar e NÃO
         retoma sessão guardada — neste navegador pode haver a conta de
         outra pessoa, e quem clicou quer entrar na que acabou de criar. */
      try{ window.history.replaceState(null,"",window.location.pathname); }catch{}
      setRestaurando(false); return;
    }
    const volta=lerRetornoDoEmail(window.location.hash);
    if(volta){
      try{ window.history.replaceState(null,"",window.location.pathname+window.location.search); }catch{}
      if(volta.erro){ setAvisoLogin(volta.erro); }
      else{
        usarSessao(volta.sessao.access_token);
        const perfil=await fetchPerfil(volta.sessao.access_token);
        if(perfil){ const nova={...volta.sessao,perfil}; saveSess(nova); setSess(nova); setRestaurando(false);
          flash("E-mail confirmado. Bem-vindo, "+(perfil.nome||perfil.email)); return; }
        usarSessao(null); setAvisoLogin("O e-mail foi confirmado, mas não consegui abrir a conta agora. Entre com o seu e-mail e a sua senha.");
      }
    }
    const s=loadSess();
    if(!s?.refresh_token){setRestaurando(false);return;}
    let tok=s.access_token;
    if(!s.expires_at||s.expires_at*1000<Date.now()+60000){
      const novo=await authRefresh(s.refresh_token);
      if(!novo?.access_token){saveSess(null);setRestaurando(false);return;}
      tok=novo.access_token;
      s.access_token=novo.access_token;s.refresh_token=novo.refresh_token;s.expires_at=novo.expires_at;
    }
    usarSessao(tok);   // antes do fetchPerfil, não depois
    preCarga=comecarCarga(tok);   // a carteira sai junto com o perfil
    const perfil=await fetchPerfil(tok);
    /* PELA LISTA, como na tela de login. Esta cópia ficou para trás
       quando eu consertei a de lá, e é o mesmo defeito: ela não
       conhece `pode_convias` nem `admin`, então quem fosse liberado
       só para uma dessas duas era DESLOGADO ao recarregar a página,
       sem mensagem nenhuma — a sessão era apagada aqui dentro.
       Regra copiada é regra que diverge, e divergiu. (04/12/2026) */
    /* ENTRAR NÃO DEPENDE MAIS DE PERMISSÃO NENHUMA. Antes, perfil sem
       nada marcado tinha a sessão APAGADA aqui dentro, calado — foi
       assim que eu deixei o Bryan de fora da própria aba Admin. Agora
       quem tem conta entra e vê a Pendente; as outras abas é que
       dependem de permissão.
         (Bryan, 04/12/2026: "caso ela não tenha, ela pode fazer o
          cadastro, apenas login e senha, mas enxergará apenas a aba
          pendente") */
    if(!perfil){preCarga=null;saveSess(null);setRestaurando(false);return;}
    const atual={...s,perfil};
    saveSess(atual);setSess(atual);setRestaurando(false);
  })();},[]);

  const entrar=useCallback(s=>{usarSessao(s.access_token);saveSess(s);setSess(s);setShowLogin(false);
    /* SEMPRE NA PENDENTE. Quem tinha Produção caía direto nela, de um
       tempo em que a Produção era a única coisa atrás do login. Hoje
       a Pendente é a aba que todo mundo tem, e cair sempre no mesmo
       lugar é o que faz a tela ser previsível.
       (Bryan, 04/12/2026) */
    setActiveTab("pendente");
    flash("Bem-vindo, "+(s.perfil?.nome||s.perfil?.email));},[]);
  /* SAIR APAGA A CARTEIRA GUARDADA NO NAVEGADOR. O `sabesp-cache-v2`
     é a carteira inteira — endereço, nome do titular, tudo — e ficava
     no disco depois do logout. Com o site todo atrás de login desde
     04/12 justamente para proteger uma máquina compartilhada, deixar
     a cópia lá contradizia a própria mudança. (07/12/2026) */
  const sair=useCallback(()=>{
    usarSessao(null);saveSess(null);setSess(null);setRawRows(null);
    usarNotasDe(null);setRegional(null);setRegDados({});
    esquecerCache();
    setActiveTab("pendente");flash("Sessão encerrada");
  },[]);

  const flash=(msg)=>{setToast(msg);setTimeout(()=>setToast(""),4000);};
  const saveFilters=useCallback((excSet,sort,unit)=>{saveLocal({excluded:[...excSet],sortBy:sort,activeUnit:unit});},[]);


  /* A CARGA SÓ COMEÇA DEPOIS DO LOGIN, e isso é o que permite fechar
     as tabelas para o anônimo depois. Antes ela disparava no instante
     em que a página abria — com a chave anônima, porque ainda não
     havia sessão —, e seguia assim a sessão inteira: entrar não
     refazia a busca. Fechado o anônimo, a carteira viria vazia e a
     tela diria "Carregando dados do Supabase…" para sempre.
     `sess?.access_token` na dependência faz a busca acontecer quando
     o token chega, e de novo se a pessoa trocar de conta.
     (04/12/2026) */
  useEffect(()=>{if(!sess?.access_token)return;(async()=>{
    /* O token guardado pode estar vencido: a aba foi recarregada
       depois de uma hora parada. Sem renovar aqui, a carteira nunca
       chega e a tela fica em "Carregando dados do Supabase…" — que foi
       o que fez a equipe sair e entrar de novo. (07/12/2026) */
    if(!await tokenValido())return;
    const local=loadLocal();
    if(local){if(local.excluded?.length>0)setExcludedTSS(new Set(local.excluded));if(local.sortBy)setSortBy(local.sortBy);if(local.activeUnit)setActiveUnit(local.activeUnit);}
    let loaded=false;
    /* TUDO SAI JUNTO, E A TELA SÓ ESPERA O QUE ELA MOSTRA PRIMEIRO
       (02/01/2027). Até aqui era uma FILA: a régua, depois a carteira,
       depois o histórico do gráfico página por página, depois a série
       de entradas, depois as notas — e só no fim a tela saía do
       "Carregando". Medido com o banco a 200 ms por pedido (é o que
       leva do computador do Bryan): a carteira já estava na mão em
       1,1 s e a tela só aparecia em 3,7 s.

       Agora os cinco pedidos saem ao mesmo tempo. A tela espera a
       régua, a carteira e as notas (é o que a capa e a lateral
       mostram); o gráfico chega logo depois, no lugar que já ficou
       guardado para ele (`grafEsperando`), e a tabela não pula.

       A RÉGUA CONTINUA SENDO ESPERADA ANTES DE APLICAR O PRAZO: sem
       ela, `aplicarPrazoIsap` devolve as linhas intactas e a tela
       mostraria o prazo do GEOCALL por um instante, piscando de verde
       para vermelho quando a régua chegasse. */
    const {pRegua,pRows,pNotas}=preCarga&&preCarga.tok===sess.access_token?preCarga:comecarCarga(sess.access_token);
    preCarga=null;
    // O login que só tem a Vistoria não vê o gráfico: não baixa o histórico.
    const pGraf=soTemVistoria(sess?.perfil)?null:Promise.all([
      fetchHistorico().catch(e=>{console.warn("Historico indisponivel:",e.message);return null;}),
      fetchEntradaSerie().catch(()=>null)]);
    setGrafEsperando(!!pGraf);
    await pRegua;
    /* Carteira INCOMPLETA no servidor (ver fetchRows) não entra no
       lugar da última completa, nem vai para o cache: prefere-se o
       cache, que está velho mas inteiro. Só não havendo cache nenhum
       é que a parcial aparece — e nos dois casos o vigia é avisado
       para ler de novo no próximo minuto, sem esperar o robô mexer no
       `pendente_meta`. (08/12/2026) */
    let parcial=null;
    {const {data,erro}=await pRows;
      if(erro) flash("Erro Supabase: "+erro.message);
      else if(data.incompleta){parcial=data;vigia.current.forcar=true;}
      else if(data.rows?.length>0){setRawRows(aplicarPrazoIsap(data.rows));setUpdatedAt(data.updatedAt);cacheRows(data.rows,data.updatedAt);loaded=true;}
    }
    if(!loaded){const cached=loadCache();
      if(cached?.rows?.length>0){setRawRows(aplicarPrazoIsap(cached.rows));setUpdatedAt(cached.updatedAt);
        flash(parcial?avisoIncompleta(parcial)+" Mostrando a última completa.":"Usando dados em cache");}
      else if(parcial?.rows?.length>0){setRawRows(aplicarPrazoIsap(parcial.rows));setUpdatedAt(parcial.updatedAt);
        flash(avisoIncompleta(parcial)+" Os números desta tela estão parciais.");}}
    // Nota indisponivel nao derruba a tela, mas tambem nao pode
    // passar por "nenhuma nota": o menu some e ninguem desconfia.
    {const {n,erro}=await pNotas;
      if(erro) console.warn("Notas indisponiveis:",erro.message); else setNotas(n);}
    setLoading(false);
    if(pGraf){
      const [hist,es]=await pGraf;
      if(hist?.length>0)setHistorico(hist);
      if(es?.length>0)setEntradaSerie(es);
      setGrafEsperando(false);
    }
  })();},[sess?.access_token,tokenValido]);

  const handleFile=useCallback(async(file)=>{
    if(!file)return;
    if(!sess?.perfil?.pode_importar){flash("Erro: importar o pendente exige login com permissão");return;}
    setUploading(true);
    try{flash("Processando arquivo...");const all=await parseFile(file);
      const limpas=all.map(sanitize);
      const filtered=limpas.filter(r=>VALID_ATCS.includes(Number(r["ATC"]))&&!EXCLUDED_TSS.includes(String(r["TSS"]||"").trim()));
      setRawRows(filtered);setExcludedTSS(new Set());const now=new Date().toISOString();setUpdatedAt(now);
      cacheRows(filtered,now);saveFilters(new Set(),sortBy,activeUnit);
      const H=authHeaders(await tokenFresco(sess));
      flash("Conferindo o arquivo...");
      const veredito=await conferirLote(filtered,H);
      await registrarAuditoria(veredito,H);
      if(veredito.ok===false){
        setAuditoria({veredito:"recusado",motivo:veredito.motivo,momento:new Date().toISOString(),total:veredito.total});
        throw new Error("arquivo recusado — "+veredito.motivo+". A carteira ficou como estava.");
      }
      flash("Enviando "+filtered.length+" OS...");const result=await uploadRows(filtered,H);
      setUpdatedAt(result.updatedAt);cacheRows(filtered,result.updatedAt);
      /* AS REGIONAIS À PARTE, do MESMO arquivo, depois do polo — e só
         se o polo passou na conferência (arquivo recusado não serve
         para ninguém). Só as que a conta vê; o banco confere de novo
         (Importar + a caixinha). Falha aqui não desfaz o polo, e a
         mensagem diz as duas coisas. */
      let msg="Pendente atualizado ✓ ("+result.count+" OS)";
      for(const reg of REGIONAIS.filter(r=>veRegional(sess.perfil,r))){
        const linhas=limpas.filter(r=>linhaDaRegional(r,reg));
        flash(msg+" · enviando "+reg.label+"...");
        const ir=await importarRegional(reg,linhas,H,file.name);
        if(ir.n!=null){ msg+=" · "+reg.label+" ✓ ("+ir.n+")"; lerRegional(reg.id,true); }
        else if(ir.vazio) msg+=" · "+reg.label+": o arquivo não tem serviço do ATO "+reg.ato+" (ficou como estava)";
        else msg+=" · ⚠ "+reg.label+" NÃO gravada: "+ir.erro;
      }
      flash(msg);
    }catch(e){flash("Erro: "+e.message);}setUploading(false);
  },[saveFilters,sortBy,activeUnit,sess]);

  const toggleTSS=useCallback(tss=>{setExcludedTSS(prev=>{const n=new Set(prev);n.has(tss)?n.delete(tss):n.add(tss);saveFilters(n,sortBy,activeUnit);return n;});},[saveFilters,sortBy,activeUnit]);
  const toggleAllTSS=useCallback((names,on)=>{setExcludedTSS(prev=>{const n=new Set(prev);names.forEach(nm=>on?n.delete(nm):n.add(nm));saveFilters(n,sortBy,activeUnit);return n;});},[saveFilters,sortBy,activeUnit]);
  const doSort=useCallback(key=>{setSortBy(key);saveFilters(excludedTSS,key,activeUnit);},[saveFilters,excludedTSS,activeUnit]);
  const switchUnit=useCallback(id=>{setActiveUnit(id);saveFilters(excludedTSS,sortBy,id);if(regional)trocarVista(null);},[saveFilters,excludedTSS,sortBy,regional]);

  const currentUnit=UNITS.find(u=>u.id===activeUnit)||UNITS[0];
  /* ── A VISTA: o polo ou uma regional à parte ──
     Tudo o que a aba Pendente desenha sai daqui. Na regional as linhas
     são as da `regional_os` e NENHUMA conta do polo as vê: o Geral, as
     unidades da lateral, o Mapa e o resto continuam lendo `rawRows`. */
  const regionaisVisiveis=useMemo(()=>REGIONAIS.filter(r=>veRegional(sess?.perfil,r)),[sess?.perfil]);
  const regAtual=regional?regionaisVisiveis.find(r=>r.id===regional)||null:null;
  const emRegional=!!regAtual;
  const dadosReg=emRegional?(regDados[regAtual.id]||{}):null;
  const linhasVista=emRegional?(dadosReg.rows||null):rawRows;
  const updatedVista=emRegional?dadosReg.updatedAt:updatedAt;
  const labelVista=emRegional?regAtual.label:currentUnit.label;
  /* TROCAR DE VISTA. As notas mudam de tabela (`usarNotasDe`) e são
     relidas: a nota do polo não pode aparecer em Santo Amaro, nem o
     contrário. A escolha fica no navegador (`pt-regional`), para a TV
     que mostra a regional voltar nela depois de um F5. */
  const trocarVista=useCallback(async id=>{
    usarNotasDe(id);
    setRegional(id);
    setActiveTab("pendente");
    setBuscaModal(null);setShowNotas(false);setNotaAberta(null);setShowProjecao(false);
    try{id?localStorage.setItem("pt-regional",id):localStorage.removeItem("pt-regional");}catch{}
    setNotas([]);
    try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}
  },[]);

  /* A CARGA DA REGIONAL, para cada uma que a conta vê — a lateral mostra
     os números dela mesmo com o polo na tela. Lê de novo a cada minuto
     só se a `regional_meta` mudou: são duas consultas minúsculas por
     minuto, como o vigia do polo. */
  const lerRegional=useCallback(async(id,comHistorico)=>{
    try{
      const d=await fetchRegional(id);
      if(d.incompleta){ setRegDados(m=>({...m,[id]:{...(m[id]||{}),aviso:avisoIncompleta(d)}})); return; }
      const rows=d.rows?aplicarPrazoIsap(d.rows):null;
      const hist=comHistorico?await fetchRegionalHistorico(id):undefined;
      setRegDados(m=>({...m,[id]:{...(m[id]||{}),rows,updatedAt:d.updatedAt||null,motivo:d.motivo||null,aviso:null,
        ...(hist!==undefined?{historico:hist}:{})}}));
    }catch(e){
      setRegDados(m=>({...m,[id]:{...(m[id]||{}),motivo:m[id]?.rows?m[id].motivo:"erro",erro:String(e.message||e)}}));
    }
  },[]);
  const idsReg=regionaisVisiveis.map(r=>r.id).join(",");
  useEffect(()=>{
    if(!sess?.access_token||!idsReg) return;
    let vivo=true; const visto={};
    const ler=async(forcar)=>{
      if(!vivo||document.hidden) return;
      if(!await tokenValido()||!vivo) return;
      for(const id of idsReg.split(",")){
        let m=null;
        try{const r=await fetch(SUPABASE_URL+`/rest/v1/regional_meta?regional=eq.${id}&select=updated_at`,{headers:HEADERS});
          if(r.ok) m=(await r.json())[0]?.updated_at||"-";}catch{}
        if(forcar||(m&&m!==visto[id])){visto[id]=m;await lerRegional(id,true);}
      }
    };
    /* Volta à regional que estava na tela antes do F5 — só se a conta
       ainda a vê. */
    try{const sal=localStorage.getItem("pt-regional");if(sal&&idsReg.split(",").includes(sal))trocarVista(sal);}catch{}
    ler(true);
    const t=setInterval(()=>ler(false),60000);
    return()=>{vivo=false;clearInterval(t);};
  },[sess?.access_token,idsReg,tokenValido,lerRegional,trocarVista]);
  // Sem a caixinha (tirada no Admin, ou conta trocada), a vista volta ao polo.
  useEffect(()=>{if(regional&&!emRegional&&sess?.perfil)trocarVista(null);},[regional,emRegional,sess?.perfil,trocarVista]);

  /* A COLUNA ENTRADAS DA REGIONAL. Relida junto com a carteira dela
     (`updatedVista`), pelo mesmo motivo do polo em 30/11: número velho
     encostado em número novo, sem nada dizendo qual é qual. */
  const idVistaReg=emRegional?regAtual.id:null;
  const [entReg,setEntReg]=useState(null);   // {id,dia,linhas,inicio}; null = tabela não existe
  useEffect(()=>{
    if(!idVistaReg||!diaEntrada){setEntReg(null);return;}
    let vivo=true;
    (async()=>{
      if(!await tokenValido()||!vivo) return;
      try{
        const [linhas,inicio]=await Promise.all([fetchEntradasRegional(idVistaReg,diaEntrada),fetchEntradaRegionalInicio(idVistaReg)]);
        if(vivo) setEntReg(linhas?{id:idVistaReg,dia:diaEntrada,linhas,inicio}:null);
      }catch{if(vivo)setEntReg(null);}
    })();
    return()=>{vivo=false;};
  },[idVistaReg,diaEntrada,updatedVista,tokenValido]);
  /* Na regional não há unidade: toda linha anotada é dela. Passa pelas
     mesmas regras de família e serviço da tabela, e pelos serviços
     desmarcados. */
  const entradaInfoReg=useMemo(()=>{
    if(!entReg||entReg.id!==idVistaReg) return null;
    const info=contarEntradas(entReg.linhas,e=>{
      const tss=String(e.tss||"").trim();
      return familiaTssVisivel(e.familia,tss)&&!excludedTSS.has(tss);
    });
    return {...info,inicio:entReg.inicio,incompleto:!!entReg.inicio&&entReg.dia<=entReg.inicio};
  },[entReg,idVistaReg,excludedTSS]);

  /* O RELÓGIO DA TELA. A cada minuto: refaz o prazo das linhas do
     contrato (ver reaplicarPrazoIsap) e atualiza a idade da carteira.
     A cada cinco, força o texto dos minutos a acompanhar mesmo sem
     ninguém ter mudado de lado. Com a aba escondida não faz nada; ao
     voltar, o próximo minuto força, porque passou mais de cinco. */
  const [agoraMs,setAgoraMs]=useState(()=>Date.now());
  useEffect(()=>{
    let ultimo=Date.now();
    const t=setInterval(()=>{
      if(document.hidden) return;
      setAgoraMs(Date.now());
      const forca=Date.now()-ultimo>=5*60000;
      setRawRows(prev=>{
        const novo=reaplicarPrazoIsap(prev,forca);
        if(!novo) return prev;
        ultimo=Date.now();
        return novo;
      });
      // A mesma régua nas linhas das regionais.
      setRegDados(m=>{let mudou=false;const n={...m};
        for(const k of Object.keys(m)){const nv=reaplicarPrazoIsap(m[k]?.rows,forca);if(nv){n[k]={...m[k],rows:nv};mudou=true;}}
        return mudou?n:m;});
    },60000);
    return()=>clearInterval(t);
  },[]);

  const refresh=useCallback(async()=>{
    if(!await tokenValido())return;      // sem isto, o botão dá "Erro 401"
    try{flash("Atualizando...");const data=await fetchRows();
      if(data.incompleta){vigia.current.forcar=true;flash(avisoIncompleta(data)+" Dados da tela mantidos.");}
      else if(data.rows?.length>0){setRawRows(aplicarPrazoIsap(data.rows));setUpdatedAt(data.updatedAt);cacheRows(data.rows,data.updatedAt);flash("Dados atualizados ✓ ("+data.rows.length+" OS)");}
      else flash("Servidor vazio — dados locais mantidos");
    }catch(e){flash("Erro: "+e.message+" — dados locais mantidos");}
    try{const hist=await fetchHistorico();if(hist?.length>0)setHistorico(hist);}catch{}
  },[tokenValido]);

  // Atualização sozinha. A cada minuto pergunta ao banco duas coisas
  // pequenas: quando o pendente foi gravado pela última vez e como
  // estão as notas (quantas + a mais recente). Só baixa tudo de novo se
  // algo mudou — são 2 requisições minúsculas por minuto, não 1000 OS.
  // Com a aba escondida não pergunta nada; ao voltar, confere na hora.
  // O robô grava o pendente_meta só DEPOIS de subir todas as OS, então
  // ESTE caminho não pega um pendente pela metade. Quem abre a página
  // ou clica em Atualizar no meio da troca pega — e por isso o
  // fetchRows confere o total e este vigia tem o `forcar`.
  const vigia=useRef({pend:null,notas:null});
  useEffect(()=>{
    let vivo=true,rodando=false;
    const conferir=async()=>{
      if(!vivo||rodando||document.hidden)return;
      rodando=true;
      try{
        // Antes de perguntar qualquer coisa: o token ainda vale? Sem
        // esta linha, passada a hora do login tudo aqui volta 401 e a
        // tela congela calada. (07/12/2026)
        if(!await tokenValido()){rodando=false;return;}
        const [m,n]=await Promise.all([
          fetch(SUPABASE_URL+"/rest/v1/pendente_meta?id=eq.1&select=updated_at",{headers:HEADERS}).then(r=>r.ok?r.json():null),
          fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select=atualizado_em"+filtroNotaReg()+"&order=atualizado_em.desc&limit=1",
            {headers:{...HEADERS,"Prefer":"count=exact"}}).then(async r=>r.ok?`${r.headers.get("content-range")}|${(await r.json())[0]?.atualizado_em||""}`:null),
        ]);
        const pend=m?.[0]?.updated_at||null;
        const v=vigia.current;
        // `forcar` é ligado por quem leu uma carteira incompleta: aí
        // relê a cada minuto até fechar, sem depender de o meta mudar
        // (se o gravador morreu no meio, o meta não muda nunca).
        if(v.forcar||(pend&&v.pend&&pend!==v.pend)){
          const data=await fetchRows();
          if(data.incompleta){
            if(vivo&&!v.forcar) flash(avisoIncompleta(data)+" Dados da tela mantidos.");
            v.forcar=true;
          }else if(vivo&&data.rows?.length>0){v.forcar=false;setRawRows(aplicarPrazoIsap(data.rows));setUpdatedAt(data.updatedAt);cacheRows(data.rows,data.updatedAt);
            flash("Pendente atualizado ✓ ("+data.rows.length+" OS)");
            try{const hist=await fetchHistorico();if(vivo&&hist?.length>0)setHistorico(hist);}catch{}
            // A série de entradas da Produção tinha o mesmo defeito da
            // coluna Entradas: era lida uma vez e envelhecia calada
            // enquanto a carteira se atualizava. (30/11/2026)
            try{const es=await fetchEntradaSerie();if(vivo&&es?.length>0)setEntradaSerie(es);}catch{}}
        }
        if(n&&v.notas&&n!==v.notas){
          const todas=await fetchTodasNotas();
          if(vivo){
            // Reescreve o cache sem esvaziar: um modal aberto continua com
            // as notas na tela, agora ja atualizadas.
            const porOS=new Map();for(const d of todas){const k=String(d.numero_os).trim();if(!porOS.has(k))porOS.set(k,[]);porOS.get(k).push(d);}
            for(const k of [...notaCache.keys()]) notaCache.set(k,porOS.get(k)||[]);
            setNotas(todas);
            window.dispatchEvent(new Event("notas-mudaram"));}
        }
        if(pend)v.pend=pend;
        if(n)v.notas=n;
      }catch(e){console.warn("Atualização automática:",e.message||e);}
      finally{rodando=false;}
    };
    conferir();
    const t=setInterval(conferir,60000);
    const aoVoltar=()=>{if(!document.hidden)conferir();};
    document.addEventListener("visibilitychange",aoVoltar);
    return()=>{vivo=false;clearInterval(t);document.removeEventListener("visibilitychange",aoVoltar);};
  },[tokenValido]);

  // Busca no banco quem entrou a partir da data. Roda quando a data
  // muda; data vazia limpa o filtro sem ir ao servidor.
  useEffect(()=>{
    if(!desde){setEntrada(null);return;}
    let vivo=true;setBuscandoDesde(true);
    (async()=>{
      try{const e=await fetchEntradaDesde(desde);if(vivo)setEntrada(e);}
      catch(err){if(vivo){setEntrada(null);setDesde("");flash("Erro no filtro por data: "+err.message);}}
      finally{if(vivo)setBuscandoDesde(false);}
    })();
    return()=>{vivo=false;};
  },[desde]);

  const filteredRows=useMemo(()=>{
    if(emRegional) return (linhasVista||[]).filter(r=>familiaTssVisivel(r["Família"],r["TSS"]));
    if(!rawRows)return[];
    const dig=v=>String(v??"").replace(/\D/g,"");
    return rawRows.filter(r=>(currentUnit.atc===null?VALID_ATCS.includes(Number(r["ATC"])):Number(r["ATC"])===currentUnit.atc)
      &&familiaTssVisivel(r["Família"],r["TSS"])
      &&(!entrada||entrada.osSet.has(dig(r["Número OS"]))));
  },[rawRows,currentUnit,entrada,emRegional,linhasVista]);
  /* As linhas do ALERTA DO DIA: a unidade da lateral e os serviços
     marcados, mas SEM o filtro "entrou a partir de". Com ele, quem
     filtrasse "entrou hoje" leria "os que vencem hoje estão com
     equipe" falando só de um pedaço da carteira. */
  const rowsDoAlerta=useMemo(()=>(rawRows||[]).filter(r=>(currentUnit.atc===null?VALID_ATCS.includes(Number(r["ATC"])):Number(r["ATC"])===currentUnit.atc)
      &&familiaTssVisivel(r["Família"],r["TSS"])&&!excludedTSS.has(String(r["TSS"]||"").trim())),[rawRows,currentUnit,excludedTSS]);
  const unitCounts=useMemo(()=>{
    if(!rawRows)return{};const out={};
    // O filtro de data vale aqui tambem: lateral dizendo 174 e lista
    // abrindo com 40 e pior do que nao ter contagem nenhuma.
    const dig=v=>String(v??"").replace(/\D/g,"");
    UNITS.forEach(u=>{const ur=rawRows.filter(r=>(u.atc===null?VALID_ATCS.includes(Number(r["ATC"])):Number(r["ATC"])===u.atc)&&familiaTssVisivel(r["Família"],r["TSS"])&&!excludedTSS.has(String(r["TSS"]||"").trim())&&(!entrada||entrada.osSet.has(dig(r["Número OS"]))));
      const p=ur.filter(r=>tempo(r["Tempo Residual"])==="prazo").length;const f=ur.filter(r=>tempo(r["Tempo Residual"])==="fora").length;out[u.id]={total:p+f,prazo:p,fora:f};});
    return out;
  },[rawRows,excludedTSS,entrada]);
  // As contagens da lateral para cada regional — a mesma conta das
  // unidades, nas linhas DELA, sem o filtro de data (que é do polo).
  const regCounts=useMemo(()=>{
    const out={};
    for(const r of regionaisVisiveis){
      const ur=(regDados[r.id]?.rows||[]).filter(x=>familiaTssVisivel(x["Família"],x["TSS"])&&!excludedTSS.has(String(x["TSS"]||"").trim()));
      const p=ur.filter(x=>tempo(x["Tempo Residual"])==="prazo").length,f=ur.filter(x=>tempo(x["Tempo Residual"])==="fora").length;
      out[r.id]={total:p+f,prazo:p,fora:f};
    }
    return out;
  },[regionaisVisiveis,regDados,excludedTSS]);

  // Uma conta so, usada pela lateral E pelo modal. Se cada um
  // filtrasse por conta propria, o menu diria 8 e a lista abriria
  // com 6 — e contagem que nao bate com a lista e pior que
  // contagem nenhuma. Casa pelos digitos, pelo mesmo motivo do
  // modal: espaco sobrando nao pode esconder informacao.
  const notasDoPendente=useMemo(()=>{
    const rawRows=linhasVista;
    if(!rawRows?.length) return [];
    const digitos=v=>String(v??"").replace(/\D/g,"");
    // Pelo par OS+TSS, nao so pela OS: resolvida a TSS da nota, ela
    // sai da lista e das etiquetas, ainda que a OS siga em outra TSS.
    const par=(os,tss)=>digitos(os)+"§"+String(tss??"").trim();
    const noPendente=new Set(rawRows.map(r=>par(r["Número OS"],r["TSS"])));
    const proprias=notas.filter(n=>noPendente.has(par(n.numero_os,n.tss)));

    /* E as ETIQUETAS DE IMPEDIMENTO alcançam os outros serviços da
       mesma OS (TAGS_DA_OS, lá em cima). A lateral contava só as notas,
       então uma OS travada pela CONVIAS entrava como 1 enquanto três
       serviços dela estavam parados pelo mesmo motivo.

       O serviço que só herda entra como linha própria, marcada
       `soHerdada`: ele conta nas etiquetas e abre no modal pelo filtro,
       mas não conta em "com observação", porque observação ele não tem.
       A conta da lateral e a lista do modal continuam saindo DAQUI, que
       é o que as mantém iguais. */
    const travas=new Map();   // digitos(OS) -> Set de etiquetas da OS
    for(const n of notas){
      const marcas=(n.tags||[]).filter(t=>TAGS_DA_OS.includes(t));
      if(!marcas.length) continue;
      const os=digitos(n.numero_os);
      if(!travas.has(os)) travas.set(os,new Set());
      for(const t of marcas) travas.get(os).add(t);
    }
    if(!travas.size) return proprias;

    // As notas de verdade primeiro, NA ORDEM EM QUE JÁ VINHAM — o modal
    // lista nesta ordem, e trocá-la por acidente mudaria a tela sem
    // ninguém ter pedido. As herdadas sem nota entram depois.
    const comHerdadas=proprias.map(n=>{
      const daOS=travas.get(digitos(n.numero_os));
      if(!daOS) return n;
      const herdadas=[...daOS].filter(t=>!(n.tags||[]).includes(t));
      return herdadas.length?{...n,herdadas}:n;
    });
    const temNota=new Set(proprias.map(n=>par(n.numero_os,n.tss)));
    const vistos=new Set();
    const soEtiqueta=[];
    for(const r of rawRows){
      const os=digitos(r["Número OS"]);
      const daOS=travas.get(os);
      if(!daOS) continue;
      const tss=String(r["TSS"]||"").trim(), chave=os+"§"+tss;
      if(temNota.has(chave)||vistos.has(chave)) continue;   // a mesma linha não conta duas vezes
      vistos.add(chave);
      soEtiqueta.push({numero_os:String(r["Número OS"]??"").trim(),tss,nota:"",tags:[],
        herdadas:[...daOS],soHerdada:true});
    }
    return comHerdadas.concat(soEtiqueta);
  },[notas,linhasVista]);

  // Etiquetas da lateral: so as que tem alguma OS hoje, na ordem
  // em que TAGS as declara — ordem fixa e mais facil de decorar do
  // que ordem por quantidade, que muda todo dia.
  const tagsNotas=useMemo(()=>{
    const conta=new Map();
    // As herdadas contam igual às próprias: a pergunta que a lateral
    // responde é "quantos serviços estão parados por isto", e o
    // serviço parado pela CONVIAS está parado com ou sem nota.
    for(const n of notasDoPendente) for(const t of [...(n.tags||[]),...(n.herdadas||[])]) conta.set(t,(conta.get(t)||0)+1);
    return TAGS.filter(t=>conta.get(t.id)).map(t=>({id:t.id,cor:t.cor,n:conta.get(t.id)}));
  },[notasDoPendente]);

  // Busca de OS. Procura no pendente INTEIRO, nao so na unidade ou na
  // data escolhida: quem digita um numero quer achar a OS, e "nao
  // encontrada" por causa de um filtro esquecido seria resposta errada.
  // Devolve null quando abre o modal, ou o aviso para mostrar.
  const buscarOS=useCallback(q=>{
    /* Na regional a busca é nas linhas DELA, e sem os executados: a
       `execucao` só tem o que a conta do polo exporta. */
    const rawRows=linhasVista;
    if(!rawRows?.length) return "Pendente ainda carregando";
    const dig=v=>String(v??"").replace(/\D/g,"");
    const validas=emRegional?rawRows:rawRows.filter(r=>VALID_ATCS.includes(Number(r["ATC"])));
    let achou=validas.filter(r=>dig(r["Número OS"])===q);
    // Sem o numero exato, aceita parte dele (os ultimos digitos,
    // que e como se fala a OS no dia a dia) — so com 5+ digitos,
    // senao qualquer "12" devolve meia carteira.
    if(!achou.length&&q.length>=5) achou=validas.filter(r=>dig(r["Número OS"]).includes(q));
    if(!achou.length&&q.length<5) return "Digite o número completo, ou pelo menos os 5 últimos dígitos";
    /* DAQUI PARA BAIXO A BUSCA TAMBÉM OLHA OS EXECUTADOS (`exec`).
       "Não está no pendente" deixou de ser o fim da conversa: abria
       um aviso na lateral e a pessoa ia procurar no GEOCALL. Agora o
       modal abre mesmo sem nada aberto, com o histórico embaixo.
       (Bryan, 09/12/2026) */
    const exec=emRegional?undefined:{os:q};
    if(!achou.length&&emRegional) return "Esta OS não está na carteira de "+labelVista;
    if(!achou.length){ setBuscaModal({rows:[],familia:"OS "+q,exec,aviso:"Esta OS não está no pendente (carteira aberta)."}); return null; }
    const visiveis=achou.filter(r=>familiaTssVisivel(r["Família"],r["TSS"]));
    if(!visiveis.length){ setBuscaModal({rows:[],familia:"OS "+q,exec,
      aviso:`Está no pendente, mas em ${String(achou[0]["Família"]).trim()}, que o painel não mostra.`}); return null; }
    const nOS=new Set(visiveis.map(r=>dig(r["Número OS"]))).size;
    if(nOS>10) return `${nOS} OS terminam com esses dígitos — digite mais números`;
    const fams=[...new Set(visiveis.map(r=>String(r["Família"]||"").trim()))];
    setBuscaModal({rows:visiveis,familia:fams.length===1?fams[0]:fams.join(" · "),exec});
    return null;
  },[linhasVista,emRegional,labelVista]);

  // Busca por endereço. Nenhum dos dois campos é obrigatório: quem tem
  // só a rua vê a rua inteira (é assim que se descobre que há três OS
  // no mesmo quarteirão), quem tem só o número varre todas as ruas.
  // O nome da rua é comparado sem acento e sem o tipo de logradouro,
  // porque o GEOCALL escreve RUA, R., AVENIDA e AV para a mesma via.
  const buscarEndereco=useCallback((rua,num)=>{
    const rawRows=linhasVista;
    const daVista=r=>emRegional||VALID_ATCS.includes(Number(r["ATC"]));
    if(!rawRows?.length) return "Pendente ainda carregando";
    const q=norm(rua).replace(/^(RUA|R|AVENIDA|AV|ALAMEDA|AL|TRAVESSA|TV|PRACA|PC|ESTRADA|EST|RODOVIA|VIELA|VL)\.?\s+/,"").trim();
    const n=String(num??"").replace(/\D/g,"");
    if(!q&&!n) return "Preencha a rua, o número, ou os dois";
    if(q&&q.length<3) return "Escreva pelo menos 3 letras da rua";
    const dig=v=>String(v??"").replace(/\D/g,"");
    let achou=(rawRows||[]).filter(r=>daVista(r)
      &&(!q||norm(r["Endereço"]).includes(q))
      &&(!n||dig(r["Número"])===n));
    // Número que não bate exato ainda pode ser 120-A, 120 FUNDOS etc.
    if(!achou.length&&n) achou=(rawRows||[]).filter(r=>daVista(r)
      &&(!q||norm(r["Endereço"]).includes(q))&&dig(r["Número"]).startsWith(n));
    // Como na busca por OS: nada aberto não encerra a busca, os
    // executados entram no mesmo modal. `q` já vai sem acento e sem a
    // palavra do tipo — o banco aplica a mesma regra do lado dele.
    const exec=emRegional?undefined:{rua:q,num:n};
    const titulo=[rua.trim(),n].filter(Boolean).join(", ")||"Endereço";
    if(!achou.length&&emRegional) return "Nenhum serviço aberto aí na carteira de "+labelVista;
    if(!achou.length){ setBuscaModal({rows:[],tipo:"endereco",familia:titulo,exec,
      aviso:q&&n?"Nenhum serviço aberto nesse número dessa rua."
        :q?"Nenhum serviço aberto nessa rua.":"Nenhum serviço aberto com esse número."}); return null; }
    const visiveis=achou.filter(r=>familiaTssVisivel(r["Família"],r["TSS"]));
    if(!visiveis.length){ setBuscaModal({rows:[],tipo:"endereco",familia:titulo,exec,
      aviso:"Tem serviço aberto aí, mas em família que o painel não mostra."}); return null; }
    if(visiveis.length>60) return `${visiveis.length} serviços — acrescente o número ou detalhe a rua`;
    const fams=[...new Set(visiveis.map(r=>String(r["Família"]||"").trim()))];
    setBuscaModal({rows:visiveis,tipo:"endereco",familia:fams.length===1?fams[0]:fams.join(" · "),exec});
    return null;
  },[linhasVista,emRegional,labelVista]);

  const onDrop=useCallback(e=>{e.preventDefault();setDragOver(false);handleFile(e.dataTransfer.files[0]);},[handleFile]);

  // Gas alerts (usa rawRows sem filtro de unidade)
  const gas = useGasAlerts(rawRows);
  // Janelinha de vazamento de água novo — lê a tabela do robô de vistoria.
  const vist = useVistorias(!!sess);
  const robos = useRobos(!!sess, tokenValido);
  /* O VISTORIADOR SÓ TEM A TELA DELE. (Bryan, 24/12/2026: "esse login
     do vistoriador terá acesso apenas a tela do celular".) "Só
     vistoriador" = tem a caixinha Vistoria e nenhuma outra de trabalho
     (o Mapa toda conta tem). Ele fica PRESO na tela: sem Fechar, e
     qualquer troca de aba volta para ela. Quem tem outras abas entra
     no Pendente, como sempre, e abre a vistoria pela janelinha ou pelo
     menu. A trava é da TELA: pelo banco, toda conta liberada lê a
     carteira. */
  useAcertoNotasVistoria({vist,rows:rawRows,sess,ligado:!emRegional,
    aoGravar:async()=>{try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}}});
  const soVistoria=useMemo(()=>soTemVistoria(sess?.perfil),[sess?.perfil]);
  /* O MODO TV (29/12/2026): um painel por cima do site, para a tela da
     parede. Entra pelo botão ou abrindo o site com ?tv=1, e FICA: a
     escolha é guardada neste navegador (`pt-tv`), para a TV voltar
     nele depois de um F5. Sai pelo Esc ou pelo botão do painel. Só no
     polo (as regionais só têm a aba Pendente) e não para o login que
     só tem a Vistoria. */
  const [tv,setTv]=useState(()=>{ try{ return new URLSearchParams(window.location.search).has("tv")||localStorage.getItem("pt-tv")==="1"; }catch{ return false; } });
  const entrarTv=useCallback(()=>{ setTv(true); try{ localStorage.setItem("pt-tv","1"); }catch{} },[]);
  const sairTv=useCallback(()=>{ setTv(false); try{ localStorage.removeItem("pt-tv"); }catch{} },[]);
  useEffect(()=>{ if(!sess) return;
    try{ if(new URLSearchParams(window.location.search).has("tv")){ localStorage.setItem("pt-tv","1"); window.history.replaceState(null,"",window.location.pathname); } }catch{}
  },[sess]);
  useEffect(()=>{ if(soVistoria&&activeTab!=="vistoria") setActiveTab("vistoria"); },[soVistoria,activeTab]);
  /* BUSCA ADIANTADA DOS PEDAÇOS DAS ABAS (ver `aba`, no topo): com a
     carteira na tela e a página parada. Só as abas que a conta tem; o
     login que só tem a Vistoria não busca nada. */
  useEffect(()=>{
    if(loading||!sess?.perfil||soVistoria) return;
    const buscar=()=>{ for(const a of abasDaConta(sess.perfil,false)) PECA_DA_ABA[a.id]?.buscar();
      if(sess.perfil.admin) AdminPainel.buscar();
      TvTela.buscar(); };
    if(typeof requestIdleCallback==="function"){ const h=requestIdleCallback(buscar,{timeout:2500}); return()=>cancelIdleCallback(h); }
    const t=setTimeout(buscar,900); return()=>clearTimeout(t);
  },[loading,sess?.perfil,soVistoria]);
  /* Tocar na notificação do celular abre as vistorias: com o site fechado
     ele abre em /?vistoria=1; com o site já aberto, o carteiro (public/sw.js)
     manda o recado para a página. */
  useEffect(()=>{
    if(!sess) return;
    if(new URLSearchParams(window.location.search).has("vistoria")){
      setActiveTab("vistoria");
      try{ window.history.replaceState(null,"",window.location.pathname); }catch{}
    }
    if(!("serviceWorker" in navigator)) return;
    const f=e=>{ if(e.data&&e.data.abrir==="vistoria") setActiveTab("vistoria"); };
    navigator.serviceWorker.addEventListener("message",f);
    return ()=>navigator.serviceWorker.removeEventListener("message",f);
  },[sess]);

  /* ── A PORTA ──────────────────────────────────────────
     O site inteiro fica atrás do login. Antes a Pendente era aberta a
     quem chegasse, e o login existia só para as abas restritas.
       (Bryan, 04/12/2026: "a primeira página tem que ser um painel de
        login, e depois que a pessoa digitar, daí sim libera o
        pendente-tv")
     `restaurando` evita o pisca: sem ele, quem já está logado veria a
     tela de login por um instante a cada carregamento, enquanto o
     perfil vai e volta do servidor. */
  if(restaurando) return <div style={{minHeight:"100vh",background:C.bg,color:C.textDim,
    fontFamily:FONTE_UI,display:"flex",alignItems:"center",justifyContent:"center",fontSize:13}}>
    Carregando…</div>;
  if(!sess) return <LoginModal onOk={entrar} avisoInicial={avisoLogin} confirmarHash={confirmarHash}/>;

  /* A ORDEM AQUI E O CONSERTO. Este teste ficava ANTES da porta, e
     `loading` so vira false dentro da busca de dados — que por
     desenho so roda quando ha sessao. Resultado: quem chegava sem
     sessao (expirada, ou primeira visita) via "Carregando dados do
     Supabase..." para sempre e nunca alcancava o login. Derrubou o
     site inteiro em 05/12/2026, um dia depois de a sessao encurtar.
     Agora so se pergunta pelos dados depois de haver quem os peca. */
  /* O LOGIN QUE SÓ TEM A VISTORIA NÃO ESPERA A CARTEIRA (02/01/2027).
     A tela dele lê outra tabela (as vistorias); a carteira só serve
     para escrever a observação no fim, minutos depois. No celular, em
     4G, esperar a carteira inteira era a maior parte da abertura. */
  if(loading&&!(soVistoria&&activeTab==="vistoria"))return<div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",color:C.textDim,fontFamily:"'Inter',sans-serif",flexDirection:"column",gap:12}}>
    <div style={{width:32,height:32,border:`3px solid ${C.border}`,borderTop:`3px solid ${C.accent}`,borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>
    <span>Carregando dados do Supabase…</span><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
  </div>;


  /* As abas que esta conta enxerga. Uma lista só: a fileira do topo
     (visual de sempre) e o menu da lateral (visual novo) leem daqui. */
  /* Na regional, por enquanto só a Pendente (16/12/2026: "por enquanto
     só com a aba pendente"). Voltar ao polo é clicar numa unidade. */
  const abasVisiveis=abasDaConta(sess?.perfil,emRegional);

  return <SessaoCtx.Provider value={sess}><div style={{minHeight:"100vh",background:C.bg,color:C.text,fontFamily:FONTE_UI,display:"flex"}}>
    {/* A LATERAL APARECE SEMPRE, e não só quando há dados. Ela
        dependia de `rawRows` desde quando só continha a lista de
        unidades — sem linhas, não havia o que listar. Agora ela
        carrega o Sair e o Admin, e a conta mudou: falhando a
        carteira (token vencido, Supabase fora, ou uma consulta
        esquecida depois do sql/fechar_anonimo.sql) a pessoa ficava
        SEM jeito de sair e sem jeito de chegar ao Admin — presa
        justamente na hora em que mais precisa dos dois.
        Descoberto tirando print: a lateral não aparecia e eu culpei
        o recorte. (04/12/2026) */}
    {<Sidebar novo={visualNovo} abas={abasVisiveis} activeTab={activeTab} setActiveTab={setActiveTab} activeUnit={activeUnit} setActiveUnit={switchUnit} unitCounts={unitCounts} collapsed={sideCollapsed} setCollapsed={setSideCollapsed} nNotas={notasDoPendente.filter(n=>!n.soHerdada).length} onNotas={t=>{setFiltroNota(t);setShowNotas(true);}} tagsNotas={tagsNotas} onBuscarOS={buscarOS} onBuscarEndereco={buscarEndereco} onSair={sair}
      onAdmin={()=>setShowAdmin(true)}
      regionais={regionaisVisiveis} regional={emRegional?regAtual.id:null} setRegional={trocarVista} regCounts={regCounts}/>}
    {/* SEM `overflowY` AQUI. Quem rola é a janela: este div só tem
        `minHeight`, nunca uma altura máxima, então ele cresce com o
        conteúdo e não rola nunca. Mas o `overflow` fazia dele a ÁREA
        DE ROLAGEM de qualquer `position:sticky` abaixo — e, numa área
        que não rola, sticky não gruda em nada. Era por isso que o
        botão "voltar" da aba Análise subia com a página: a regra
        estava certa e o navegador a media contra a caixa errada.
        (Bryan reparou, 27/11/2026)
        Os outros sticky do site são cabeçalhos de tabela dentro de
        modais, que têm área de rolagem própria — esses não mudam. */}
    <div style={{flex:1,padding:"24px 16px",minHeight:"100vh"}}>
      <div style={{maxWidth:activeTab==="producao"||activeTab==="itinerario"||activeTab==="etiquetas"||activeTab==="cadastro"||activeTab==="idg"||activeTab==="analise"||activeTab==="convias"||activeTab==="reincidencias"?1180:960,margin:"0 auto"}}>

        {/* Tarja da subida recusada.
            Relatório recusado deixa a carteira parada no horário
            anterior, e carteira parada é indistinguível de carteira
            certa — só os números não andam. A tarja é o que separa as
            duas coisas para quem está olhando a tela. Some sozinha
            quando a subida seguinte passa. */}
        {auditoria?.veredito==="recusado"&&
         (Date.now()-new Date(auditoria.momento).getTime())<12*3600e3&&
          <div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,
            padding:"11px 16px",marginBottom:14,fontSize:12.5,color:C.textMuted,lineHeight:1.55,
            display:"flex",gap:10,alignItems:"flex-start"}}>
            <span style={{fontSize:14}}>⚠</span>
            <div>
              <b style={{color:C.red}}>O último relatório do GEOCALL foi recusado</b>
              {auditoria.momento?` às ${new Date(auditoria.momento).toLocaleString("pt-BR")}`:""}.
              {auditoria.motivo?` Motivo: ${auditoria.motivo}.`:""}
              {" "}A carteira abaixo é a da última subida boa — não é a de agora.
              O robô tenta de novo na hora seguinte.
            </div>
          </div>}

        <div style={{marginBottom:visualNovo?18:24,textAlign:visualNovo?"left":"center",position:visualNovo?"relative":undefined}}>
          {/* A fileira do canto: o Modo TV e o tema. O botão do tema fica
              encostado na borda direita, como sempre (10/12/2026). */}
          {visualNovo&&<div style={{position:"absolute",top:2,right:0,zIndex:5,display:"flex",gap:8,alignItems:"center"}}>
            {!emRegional&&!soVistoria&&<button data-tv-abrir onClick={entrarTv} title="Painel para deixar ligado na TV: carteira, o que vence hoje, o mapa e as equipes. Esc sai."
              style={{display:"flex",alignItems:"center",gap:6,height:38,padding:"0 12px",borderRadius:10,cursor:"pointer",fontFamily:"inherit",fontSize:12,fontWeight:600,
                background:C.card,border:`1px solid ${C.border}`,color:C.textMuted}}>📺 Modo TV</button>}
            <BotaoTema tema={tema} setTema={setTema}/>
          </div>}
          <h1 style={visualNovo
            ? {fontSize:26,fontWeight:600,margin:0,letterSpacing:"-0.02em",color:C.text,fontFamily:"var(--f-tit)",lineHeight:1.15}
            : {fontSize:17,fontWeight:500,margin:0,letterSpacing:"0.2em",textTransform:"uppercase",color:C.text,fontFamily:FONTE_NUM}}>
            {activeTab==="pendente"?"Controle de Prazos — OS Pendentes":activeTab==="carteira"?"Acompanhamento de Carteira":activeTab==="etiquetas"?"Etiquetas — o que fechou":activeTab==="mapa"?"Mapa de Ocorrências":activeTab==="itinerario"?"Itinerário das Equipes":activeTab==="cadastro"?"Cadastro — quem é o imóvel":activeTab==="idg"?"IDG — Índice de Demandas Global":activeTab==="analise"?"Análise das Fotos":activeTab==="convias"?"CONVIAS — o que a prefeitura cobra":activeTab==="reincidencias"?"Reincidências — onde o reparo se repete":"Produção por Equipes"}
          </h1>
          <p style={{color:C.textDim,margin:"6px 0 0",fontSize:13}}>
            {activeTab==="pendente"?(emRegional?`${labelVista} — carteira à parte, não entra no Geral`:"Análise por família de serviço"):activeTab==="carteira"?"Carteira diária por frente de serviço":activeTab==="etiquetas"?"Executadas e encerradas sem execução, por etiqueta, no período":activeTab==="mapa"?"Onde estão os serviços da carteira, por família e por setor":activeTab==="itinerario"?"O dia de cada equipe — sugerido pelo sistema, fechado por você":activeTab==="cadastro"?"RGI, fornecimento e hidrômetro do endereço e dos vizinhos":activeTab==="idg"?"Água, esgoto e reposição — a conta da Sabesp, antes de a Sabesp enviar":activeTab==="analise"?"O recorte da vala, foto a foto, julgado por quem entende":activeTab==="convias"?"A história de cada buraco cobrado, por endereço":activeTab==="reincidencias"?"Ruas com mais pedidos e reparos de vazamento de água e de esgoto":"Execuções confirmadas por equipe e tipo de serviço"}
          </p>
          {/* Tabs */}
          <div style={{display:visualNovo?"none":"flex",justifyContent:"center",gap:4,marginTop:14}}>
            {/* CARTEIRA, ETIQUETAS E MAPA PASSARAM A DEPENDER DE
                PERMISSÃO (04/12/2026). Eram abertas a todo mundo
                porque o site inteiro era aberto; com o login na
                frente e cadastro livre, conta nova caía vendo as
                quatro. A Pendente é a única que todo mundo vê, que é
                o que o Bryan pediu: "enxergará apenas a aba
                pendente". */}
            {abasVisiveis.map(tab=>
              <button key={tab.id} onClick={()=>setActiveTab(tab.id)}
                style={{padding:"8px 24px",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",border:activeTab===tab.id?`1px solid rgba(59,130,246,0.4)`:`1px solid ${C.border}`,
                  background:activeTab===tab.id?C.accentBg:"transparent",color:activeTab===tab.id?C.accent:C.textMuted,transition:"all 0.15s",display:"flex",alignItems:"center",gap:6}}
                onMouseEnter={e=>{if(activeTab!==tab.id)e.currentTarget.style.background=C.rowHover;}}
                onMouseLeave={e=>{if(activeTab!==tab.id)e.currentTarget.style.background="transparent";}}>
                {tab.label}
              </button>
            )}
            {!sess&&<button onClick={()=>setShowLogin(true)} title="Área restrita"
              style={{padding:"8px 12px",borderRadius:8,fontSize:12,cursor:"pointer",border:`1px solid ${C.border}`,
                background:"transparent",color:C.textDim,opacity:0.45,transition:"opacity 0.15s"}}
              onMouseEnter={e=>{e.currentTarget.style.opacity=1;}}
              onMouseLeave={e=>{e.currentTarget.style.opacity=0.45;}}>🔒</button>}
          </div>
        </div>
        <FaixaRobos robos={robos.robos} admin={!!sess?.perfil?.admin}/>
        {toast&&<div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",zIndex:2000,padding:"10px 24px",borderRadius:10,fontSize:13,fontWeight:600,maxWidth:"90vw",wordBreak:"break-word",background:toast.includes("Erro")?"rgba(239,68,68,0.15)":"rgba(16,185,129,0.15)",color:toast.includes("Erro")?C.red:C.green,border:`1px solid ${toast.includes("Erro")?C.redBorder:C.greenBorder}`,backdropFilter:"blur(8px)",animation:"fadeIn 0.2s ease"}}>{toast}</div>}
        {activeTab==="carteira"&&<CarteiraView rawRows={rawRows} sess={sess}/>}
        {activeTab==="etiquetas"&&<EtiquetasView notas={notas} rawRows={rawRows} sess={sess}/>}
        {activeTab==="mapa"&&<MapaView rows={filteredRows} excludedTSS={excludedTSS} aoFechar={()=>setActiveTab("pendente")}/>}
        {activeTab==="producao"&&sess?.perfil?.pode_producao&&<ProducaoView sess={sess} onLogout={sair} historico={historico} entradaSerie={entradaSerie} activeUnit={activeUnit}/>}
        {activeTab==="idg"&&sess?.perfil?.pode_idg&&<IdgView sess={sess} rawRows={rawRows}/>}
        {activeTab==="analise"&&sess?.perfil?.pode_analise&&<AnaliseView sess={sess}/>}
        {activeTab==="convias"&&sess?.perfil?.pode_convias&&<ConviasView sess={sess}/>}
        {activeTab==="itinerario"&&veItinerario(sess?.perfil)&&<ItinerarioView rawRows={rawRows} notas={notas} sess={sess}/>}
        {activeTab==="reincidencias"&&sess?.perfil?.pode_reincidencias&&<ReincidenciasView sess={sess}/>}
        {activeTab==="cadastro"&&sess?.perfil?.pode_cadastro&&<CadastroView sess={sess} rawRows={rawRows}/>}
        {showLogin&&<LoginModal onClose={()=>setShowLogin(false)} onOk={entrar}/>}
        {showAdmin&&sess?.perfil?.admin&&<AdminPainel sess={sess} robos={robos} onFechar={()=>setShowAdmin(false)}/>}
        {/* A REGIONAL SEM CARTEIRA diz por quê — "não instalado",
            "ainda não gravada" e "erro" pedem coisas diferentes. Quem
            tem Importar é mandado ao botão, que fica na vista do polo
            (o arquivo é o mesmo e grava as duas). */}
        {activeTab==="pendente"&&emRegional&&!linhasVista&&
          <div data-regional-vazia style={{border:`1px solid ${C.border}`,borderRadius:16,padding:"48px 20px",textAlign:"center",background:C.card}}>
            <div style={{fontSize:16,fontWeight:600,margin:0}}>{dadosReg.motivo===undefined&&!dadosReg.erro?`Carregando ${labelVista}…`:`Sem carteira de ${labelVista}`}</div>
            <p style={{fontSize:13.5,color:C.textDim,margin:"8px auto 0",maxWidth:560,lineHeight:1.55}}>
              {dadosReg.motivo==="ausente"?"As tabelas da regional ainda não estão no banco (sql/regional.sql).":
               dadosReg.motivo==="vazia"?("O robô ainda não gravou a carteira desta regional. Ele grava de hora em hora, junto com a do polo."+
                 (sess?.perfil?.pode_importar?" Para gravar agora: volte ao Geral e use 📥 Importar pendente — o mesmo arquivo grava as duas.":"")):
               dadosReg.motivo==="sessao"?"A sessão venceu. Saia e entre de novo.":
               dadosReg.erro?`O banco não respondeu: ${dadosReg.erro}`:""}
            </p>
          </div>}
        {activeTab==="pendente"&&!emRegional&&!rawRows&&(sess?.perfil?.pode_importar
          ?<div onDragOver={e=>{e.preventDefault();setDragOver(true);}} onDragLeave={()=>setDragOver(false)} onDrop={onDrop}
            onClick={()=>inputRef.current?.click()} style={{border:`2px dashed ${dragOver?C.accent:C.border}`,borderRadius:16,padding:"60px 20px",textAlign:"center",cursor:"pointer",background:dragOver?C.accentBg:C.card,transition:"all 0.2s"}}>
            <input ref={inputRef} type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>handleFile(e.target.files[0])}/>
            <div style={{fontSize:40,marginBottom:12,opacity:0.7}}>📂</div>
            <p style={{fontSize:16,fontWeight:600,margin:0}}>Nenhum pendente no servidor</p>
            <p style={{fontSize:14,color:C.textDim,margin:"8px 0 0"}}>Importe o primeiro arquivo .xlsx</p>
          </div>
          :<div style={{border:`1px solid ${C.border}`,borderRadius:16,padding:"60px 20px",textAlign:"center",background:C.card}}>
            <div style={{fontSize:40,marginBottom:12,opacity:0.5}}>⏳</div>
            <p style={{fontSize:16,fontWeight:600,margin:0}}>Nenhum pendente no servidor</p>
            <p style={{fontSize:14,color:C.textDim,margin:"8px 0 0"}}>O robô atualiza de hora em hora. Se demorar, entre com sua conta para importar manualmente.</p>
          </div>)}
        {activeTab==="pendente"&&linhasVista&&<div style={{animation:"fadeIn 0.35s ease"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:16,flexWrap:"wrap",gap:8}}>
            <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
              <span data-vista-rotulo style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:C.accentBg,color:C.accent,border:"1px solid rgba(59,130,246,0.2)",fontWeight:700}}>{labelVista}</span>
              {(()=>{const id=idadeDaCarteira(updatedVista,agoraMs);
                return <span title={id?.velha?"O robô grava a carteira de hora em hora. Passando de três horas sem gravar, alguma rodada faltou — e o que está na tela é a carteira daquela hora, não a de agora.":undefined}
                  style={id?.velha?{fontSize:12,fontWeight:700,color:C.amber,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}
                                 :{fontSize:12,color:C.textDim}}>
                  {id?.velha?"⚠ ":""}Atualizado: {fmtDate(updatedVista)}{id?` · ${id.txt}`:""}</span>;})()}
              {emRegional&&dadosReg.aviso&&<span style={{fontSize:11,color:C.amber}}>⚠ {dadosReg.aviso}</span>}
              {/* Carteira a partir de uma data — só o que ENTROU dessa
                  data em diante. Só no polo: quem sabe a data de entrada
                  é a `os_entrada`, que é alimentada pela carteira do polo. */}
              {!emRegional&&<>
              <span style={{width:1,height:14,background:C.border}}/>
              <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>
                Entrou a partir de
                <input type="date" value={desde} max={new Date().toISOString().slice(0,10)}
                  onChange={e=>setDesde(e.target.value)}
                  style={{fontSize:12,fontFamily:FONTE_UI,color:desde?C.accent:C.textDim,background:desde?C.accentBg:"transparent",
                    border:`1px solid ${desde?"rgba(59,130,246,0.35)":C.border}`,borderRadius:RAIO,padding:"3px 8px",colorScheme:"var(--c-scheme)"}}/>
              </label>
              {buscandoDesde&&<span style={{fontSize:11,color:C.textDim}}>buscando…</span>}
              {desde&&!buscandoDesde&&entrada&&<>
                <span style={{...numStyle,fontSize:11,color:C.accent,background:C.accentBg,border:"1px solid rgba(59,130,246,0.25)",
                  borderRadius:RAIO,padding:"2px 8px",fontWeight:700}}>
                  {filteredRows.length} de {rawRows.length} OS
                </span>
                <button onClick={()=>setDesde("")} title="Limpar o filtro de data"
                  style={{fontSize:11,color:C.textDim,cursor:"pointer",background:"transparent",border:"none",padding:"2px 4px"}}>✕ limpar</button>
                {entrada.primeiroDia&&desde<entrada.primeiroDia&&
                  <span title={`A série de fotos diárias começa em ${fmtDiaShort(entrada.primeiroDia)}. Antes disso ninguém guardou a data de entrada, então tudo que já estava na carteira nesse dia aparece como se tivesse entrado nele.`}
                    style={{fontSize:11,color:C.amber,background:C.amberBg,border:"1px solid rgba(245,158,11,0.3)",borderRadius:RAIO,padding:"2px 8px",fontWeight:600}}>
                    ⚠ só sabemos desde {fmtDiaShort(entrada.primeiroDia)}
                  </span>}
              </>}
              </>}
            </div>
            <div style={{display:"flex",gap:8}}>
              {!emRegional&&gas.alerts.length>0&&<button onClick={()=>setShowGasModal(true)}
                style={{fontSize:12,color:C.amber,cursor:"pointer",fontWeight:700,padding:"4px 14px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg,display:"flex",alignItems:"center",gap:6}} className="pulso-ambar">
                🔥 Gás ({gas.alerts.length})
              </button>}
              {/* Importar o pendente à mão. O robô faz isso sozinho; este
                  botão é para quando o GEOCALL falha e você já tem o xlsx.
                  Substitui o pendente inteiro, igual ao robô — daí a
                  confirmação, que diz quantas OS estão no ar agora. */}
              {/* O MESMO botão nas duas vistas: o arquivo do GEOCALL é um
                  só, e a importação grava o polo e as regionais que a
                  conta vê (16/12/2026). */}
              {sess?.perfil?.pode_importar&&<>
                <input ref={impRef} type="file" accept=".xlsx,.xls" style={{display:"none"}}
                  onChange={e=>{const f=e.target.files[0];e.target.value="";
                    const regs=regionaisVisiveis.map(r=>r.label);
                    if(f&&window.confirm(`Substituir o pendente atual (${rawRows?.length??0} OS)${regs.length?" e a carteira de "+regs.join(", "):""} pelo arquivo ${f.name}?`)) handleFile(f);}}/>
                <button onClick={()=>impRef.current?.click()} disabled={uploading}
                  title={regionaisVisiveis.length?`Subir o pendente .xlsx do GEOCALL: grava o polo e ${regionaisVisiveis.map(r=>r.label).join(", ")}`:"Subir um pendente .xlsx do GEOCALL, substituindo o que está no ar"}
                  style={{fontSize:12,color:C.textMuted,cursor:uploading?"default":"pointer",fontWeight:600,padding:"4px 12px",
                    borderRadius:6,border:`1px solid ${C.border}`,background:"transparent",opacity:uploading?0.5:1}}>
                  {uploading?"Enviando…":"📥 Importar pendente"}</button></>}
              {/* PROJEÇÃO — só quem tem a caixinha (12/12/2026: "um botão
                  que só eu, walber e yuri vemos"). A trava é da TELA: a
                  conta sai da carteira e dos prazos que toda conta já
                  lê, então não há dado novo para o banco guardar. */}
              {sess?.perfil?.pode_projecao&&<button data-projecao-abrir onClick={()=>setShowProjecao(true)}
                title="O que estará vencido numa data e hora à frente, se nada for executado até lá"
                style={{fontSize:12,color:C.amber,cursor:"pointer",fontWeight:700,padding:"4px 12px",borderRadius:6,border:`1px solid ${A(C.amber,"66")}`,background:"transparent"}}>Projeção</button>}
              {!emRegional&&sess?.perfil?.pode_importar&&<button onClick={()=>setShowOuvRodar(true)} title="Ler ouvidorias do e-mail e marcar a etiqueta"
                style={{fontSize:12,color:corDaTag("OUVIDORIA"),cursor:"pointer",fontWeight:600,padding:"4px 12px",borderRadius:6,border:`1px solid ${corDaTag("OUVIDORIA")}55`,background:"transparent"}}>Ouvidoria</button>}
              <button onClick={emRegional?async()=>{flash("Atualizando...");await lerRegional(regAtual.id,true);flash("Dados atualizados ✓");}:refresh} style={{fontSize:12,color:C.accent,cursor:"pointer",fontWeight:600,padding:"4px 12px",borderRadius:6,border:"1px solid rgba(59,130,246,0.3)",background:C.accentBg}}>↻ Atualizar</button>
            </div>
          </div>
          {/* Na regional: o histórico é o DELA (`regional_historico`,
              somado como "geral"), e a coluna Entradas também
              (`regional_entrada`). A planilha de entradas não aparece:
              ela lê a `os_entrada`, que é do polo. */}
          {emRegional
            ?<Dashboard rows={filteredRows} excludedTSS={excludedTSS} sortBy={sortBy} onToggleTSS={toggleTSS} onToggleAll={toggleAllTSS} onSort={doSort} unitLabel={labelVista}
               historico={dadosReg.historico||null} entradaSerie={null} activeUnit="geral"
               diaEntrada={diaEntrada} setDiaEntrada={setDiaEntrada} entradaInfo={entradaInfoReg} entradaMin={null} semSaidas/>
            :<Dashboard rows={filteredRows} excludedTSS={excludedTSS} sortBy={sortBy} onToggleTSS={toggleTSS} onToggleAll={toggleAllTSS} onSort={doSort} unitLabel={currentUnit.label} historico={historico} entradaSerie={entradaSerie} activeUnit={activeUnit} graficoEsperando={grafEsperando}
            diaEntrada={diaEntrada} setDiaEntrada={setDiaEntrada} entradaInfo={entradaInfo} entradaMin={entradaMin}
            abrirPlanilhaEntradas={abrirPlanilhaEntradas}/>}
        </div>}
        {planilhaEntradas&&<PlanilhaEntradasModal iniInicial={planilhaEntradas.ini} fimInicial={planilhaEntradas.fim}
          entradaMin={entradaMin} filtrar={filtrarEntrada} unidadeLabel={currentUnit.label}
          usuario={sess?.perfil?.nome||sess?.perfil?.email||""} onClose={()=>setPlanilhaEntradas(null)}/>}
        {activeTab==="pendente"&&showProjecao&&sess?.perfil?.pode_projecao&&<ProjecaoModal
          rows={filteredRows.filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()))}
          updatedAt={updatedVista} unidadeLabel={labelVista}
          filtrado={(!emRegional&&!!desde)||excludedTSS.size>0} onClose={()=>setShowProjecao(false)}/>}
        {activeTab==="pendente"&&!emRegional&&showGasModal&&gas.alerts.length>0&&<GasAlertModal alerts={gas.alerts} onIgnore={gas.doIgnore} onClose={()=>setShowGasModal(false)}/>}
        {buscaModal&&<OSModal rows={buscaModal.rows} familia={buscaModal.familia} tipo={buscaModal.tipo||"busca"} unidadeLabel={labelVista} onClose={()=>setBuscaModal(null)}
          exec={buscaModal.exec} aviso={buscaModal.aviso} onBuscarOS={buscarOS}/>}
        {showNotas&&<NotasModal notas={notasDoPendente} rows={linhasVista} filtroInicial={filtroNota} onClose={()=>setShowNotas(false)}
          onEditar={x=>setNotaAberta(x)}/>}
        {showOuvRodar&&sess?.perfil?.pode_importar&&<OuvidoriaRodarModal sess={sess} onClose={()=>setShowOuvRodar(false)}/>}
        {notaAberta&&<NotaModal linha={notaAberta.linha} nota={notaAberta.nota} sess={sess}
          onClose={()=>setNotaAberta(null)}
          onSalvou={async()=>{
            setNotaAberta(null);
            try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}
          }}/>}
        <div style={{textAlign:"center",padding:"32px 16px 16px",color:C.textDim,fontSize:11,letterSpacing:0.3,opacity:0.6}}>Desenvolvido por Bryan Mendes Deodato, todos os direitos reservados</div>
      </div>
      {/* AS JANELINHAS DO CANTO, empilhadas: a do prazo em cima, a das
          vistorias embaixo. Camada 900, abaixo de todo modal. O ALERTA DO
          DIA (28/12/2026) é só do polo — o Resumo do Dia não tem a regional. */}
      {activeTab!=="vistoria"&&<div data-avisos-canto style={{position:"fixed",right:16,bottom:16,zIndex:900,display:"flex",flexDirection:"column",alignItems:"flex-end",gap:10,pointerEvents:"none"}}>
        {!emRegional&&<AlertaPrazo rows={rowsDoAlerta} updatedAt={updatedAt} unidadeLabel={currentUnit.label}/>}
        <JanelaVazamento lista={vist.lista} pisca={vist.pisca} onAbrir={()=>setActiveTab("vistoria")}/>
      </div>}
      {tv&&!emRegional&&!soVistoria&&<TvTela rows={rowsDoAlerta} rawRows={rawRows} updatedAt={updatedAt} unidadeLabel={currentUnit.label} atc={currentUnit.atc}
        sess={sess} robos={robos.lido&&!robos.ausente?robos.robos:null} vistorias={vist.lista} aoSair={sairTv}/>}
      {/* A tela das vistorias abre para toda conta logada (quem não tem a
          caixinha só lê). Fechar volta para o Pendente, como o Mapa. */}
      {activeTab==="vistoria"&&<VistoriaTela vist={vist} roboParado={robosParados(robos.robos).find(r=>r.robo==="vistoria")||null} sess={sess} rows={rawRows} particular={soVistoria} aoFechar={soVistoria?null:()=>setActiveTab("pendente")} aoSair={sair}
        aoGravarNota={async()=>{try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}}}/>}
    </div>
    <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}@keyframes modalIn{from{opacity:0;transform:scale(0.95)}to{opacity:1;transform:scale(1)}}.pulso-ambar{position:relative}.pulso-ambar::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:0 0 12px 4px rgba(245,158,11,0.15);opacity:0;animation:pulsoOp 2s ease infinite;will-change:opacity}@keyframes pulsoOp{0%,100%{opacity:0}50%{opacity:1}}@keyframes analiseFila{0%{transform:translateX(-100%)}100%{transform:translateX(334%)}}@keyframes vazEntra{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}@keyframes prazoPisca{0%,100%{box-shadow:0 8px 24px rgba(0,0,0,0.45)}50%{box-shadow:0 0 16px 4px var(--c-red)}}@keyframes vazPisca{0%,100%{box-shadow:0 8px 24px rgba(0,0,0,0.45)}50%{box-shadow:0 0 16px 4px var(--c-accent)}}::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:${C.border};border-radius:3px}`}</style>
  </div></SessaoCtx.Provider>;
}
