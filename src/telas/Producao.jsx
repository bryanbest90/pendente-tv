/* ════════════════════════════════════════════════════════════
   Producao.jsx — a aba Produção e o relatório do período.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useRef, useMemo, useEffect } from "react";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import {
  lerIdgDoMes, lerTabela,
  fetch, FONTE_NUM, familiaTssVisivel, VALID_ATCS, UNITS, norm, C, fmtDiaShort, fmtDiaFull,
  SummaryCard, dateInputStyle, fmtISO, diasAtras
} from "../nucleo.jsx";
import { HistoricoChart } from "./Pendente.jsx";
import { fechamentoDoDia, ultimoDiaFechado, cartaoSVG } from "../fechamentoDia.js";
import { ReplayModal } from "./Replay.jsx";

/* Série de SAÍDAS por dia/família/unidade, da v_execucao_serie.
   Mesma forma da v_entrada_serie de propósito — as duas passam pelo
   mesmo filtro de unidade e família do gráfico.

   Paginada e com ordenação única, pelo mesmo motivo da irmã: o
   PostgREST corta em 1.000 e não avisa, e sem `order` as páginas
   podem repetir e pular linha (CLAUDE.md, PostgREST). */
async function fetchExecucaoSerie(token,desde){
  const cab=token?authHeaders(token):HEADERS;
  const out=[];let from=0;const ps=1000;
  const piso=desde?"&dia=gte."+desde:"";   // ver `pisoDaSerie`
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_execucao_serie?select=dia,unidade,familia,executados,nao_executados"+piso+"&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;   // view não criada: o gráfico volta ao que era
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* O MOVIMENTO DA CARTEIRA — entradas e saídas medidas entre duas
   fotos, pela v_carteira_movimento.

   Existe porque a conta não fechava: o Bryan somou carteira − saíram
   + entraram e deu 83 de diferença. Os três números vinham de três
   fontes com universos diferentes. Aqui entrada e saída saem da MESMA
   fonte que o saldo — as fotos —, e a identidade fecha por
   construção. (sql/carteira_movimento.sql explica a conta inteira.)

   De `authenticated`, como a irmã: a aba Produção é restrita. */
async function fetchMovimento(token){
  const cab=token?authHeaders(token):HEADERS;
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_carteira_movimento?select=dia,unidade,familia,entraram,sairam,saiu_executado,saiu_nao_executado,saiu_outro_motivo&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* A PRODUÇÃO DO DIA, pela v_producao_dia — a série que o Bryan pediu
   em 19/11/2026, e que substitui o movimento no gráfico.

   A diferença é o que cada barra significa. O movimento comparava
   duas fotos, então o serviço que entrava e era executado no mesmo
   dia não aparecia em foto nenhuma e sumia da barra de executados:
   em 16/11, com VAZAMENTO, a tela mostrava 10 num dia em que a
   produção por equipe era muito maior. Aqui cada barra é datada pelo
   PRÓPRIO FATO — entrou na data de criação, executado na data de
   execução —, então aquele serviço entra nas duas, como deve.

   A quarta barra, `sumiram`, é o que a regra não cobre: o serviço que
   sai da carteira sem baixa nenhuma. Sem ela a carteira encolhe
   sozinha no gráfico e a conta não fecha.

   Devolve null se a view não existir, e aí a aba volta ao movimento
   de antes — é o desfazer, sem precisar reverter o site. */
/* POR QUE A SÉRIE NÃO VEIO. Antes a leitura devolvia `null` para tudo,
   e a aba trocava CALADA para o desenho antigo — que conta outra
   coisa (só o que saiu entre duas fotos). Em 11/12/2026 o Bryan
   comparou o gráfico com o relatório do período e deu 36 contra 39,
   sem nada na tela dizendo que o gráfico era o antigo. Plano B mudo
   esconde plano A quebrado, pela terceira vez neste projeto.

   "ausente" é o desfazer de 19/11 (view derrubada de propósito);
   o resto é defeito e a tela tem de dizer qual. */
async function motivoDaSerie(r){
  let cod="",msg="";
  try{const j=await r.clone().json(); cod=String(j?.code||""); msg=String(j?.message||"");}catch{/* corpo que não é JSON */}
  if(r.status===404||cod==="PGRST205"||cod==="42P01") return {tipo:"ausente"};
  if(cod==="57014"||cod==="PGRST003"||r.status===502||r.status===503||r.status===504||/statement timeout/i.test(msg)) return {tipo:"demora"};
  if(r.status===401||cod==="PGRST301"||/jwt/i.test(msg)) return {tipo:"sessao"};
  return {tipo:"outro",detalhe:(cod||("HTTP "+r.status))+(msg?" — "+msg:"")};
}
async function fetchProducaoDia(token,desde){
  const cab=token?authHeaders(token):HEADERS;
  /* UMA LEITURA SÓ, pela `producao_dia_serie` (sql/producao_dia_leve.sql).
     Medido no banco de verdade em 11/12/2026: cada página de mil
     refaz a view inteira (2,7 a 8,7 s, contra o limite de 8 s) e eram
     sete em fila — uma que estourasse derrubava a série e o gráfico
     caía na contagem antiga. A função devolve tudo num pedido. É GET,
     para ganhar a segunda chance do `fetch` quando o banco demora.

     O DESFAZER ESTÁ AQUI: sem a função (404 / PGRST202) segue o
     caminho de páginas, abaixo. Qualquer OUTRA falha dela é devolvida
     com o motivo e NÃO cai nas páginas — se um pedido não passou,
     sete piores não vão passar. */
  {
    const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/producao_dia_serie"+(desde?"?p_desde="+desde:""),{headers:cab});
    if(r.ok){
      const d=await r.json();
      if(Array.isArray(d)) return d;
      return {falha:{tipo:"outro",detalhe:"a função respondeu num formato inesperado"}};
    }
    let cod=""; try{cod=String((await r.clone().json())?.code||"");}catch{/* corpo que não é JSON */}
    if(!(r.status===404||cod==="PGRST202"||cod==="42883")) return {falha:await motivoDaSerie(r)};
  }
  /* AS PÁGINAS, SEM O CORTE POR DATA. O corte (`pisoDaSerie`) entrou
     em 10/12 para pedir menos páginas, e a medida de 11/12 mostrou o
     contrário do que eu esperava: com o filtro de data a página levou
     8,7 s, e sem ele 2,7 s — o banco empurra o filtro para dentro da
     view e escolhe um caminho pior. Aqui vêm mais páginas, cada uma
     dentro do limite; o que é anterior à primeira foto o gráfico
     ignora, como sempre ignorou. */
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_producao_dia?select=dia,unidade,familia,entraram,executados,nao_executados,sumiram,baixa_chegou&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return {falha:await motivoDaSerie(r)};
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* O SALDO CONTADO DA MESMA FOTO que o movimento, pela v_carteira_foto.

   Existe porque, com o movimento já no ar, a conta ainda errava por
   pouco: 743 − 206 + 238 dava 775 e a tela mostrava 772. A entrada e a
   saída estavam certas; a linha azul é que vinha da pendente_historico,
   que conta SERVIÇOS, enquanto o movimento conta OS — a foto diária
   guarda uma linha por OS e perde o segundo serviço da mesma OS. O
   buraco varia de 5 a 24 por dia, e o erro na tela era a variação dele.
   (sql/carteira_foto.sql tem a medição inteira.)

   Mesma forma da pendente_historico, de propósito: o gráfico só troca
   a fonte. Devolve null se a view não existir — e aí a aba volta a ser
   o que era, com a conta errando de novo, em vez de ficar sem gráfico.

   De `authenticated`, como as irmãs: a aba Produção é restrita. */
/* O PRIMEIRO DIA QUE O GRÁFICO DA PRODUÇÃO CONSEGUE DESENHAR.
   As barras são penduradas nos dias da série de SALDO (a foto da
   carteira; sem ela, o histórico): dia que não está no saldo não vira
   coluna. Depois da carga do histórico (07/12/2026) as séries de
   execução passaram a começar em agosto/2025, mais de um ano antes da
   primeira foto — e cada página de mil linhas pedida ao PostgREST
   refaz a view INTEIRA no banco. Pedir do primeiro dia do saldo em
   diante não muda um número do gráfico e corta as páginas que ninguém
   ia ver. Sem saldo nenhum devolve "" e a série vem inteira, como
   antes. */
function pisoDaSerie(foto,historico){
  const base=foto?.length?foto:historico;
  if(!base?.length) return "";
  let m="";
  for(const r of base){const d=String(r.dia||"").slice(0,10); if(d&&(!m||d<m)) m=d;}
  return /^\d{4}-\d{2}-\d{2}$/.test(m)?m:"";
}

/* AS PÁGINAS SAEM JUNTAS (02/01/2027). Eram sete, uma depois da outra:
   2,5 a 3,8 s no banco de verdade, antes de a série do gráfico sequer
   ser pedida. Qualquer página que falhe é a foto inteira falhando (null),
   como antes. */
async function fetchCarteiraFoto(token,aoPrimeira){
  /* `lembrar`: a foto é uma VIEW, e pedir o total dela custava 1 s a
     mais na primeira página (medido em 02/01/2027). Da segunda vez em
     diante neste navegador as páginas saem todas juntas, sem o total.
     `aoPrimeira`: a primeira página já traz o primeiro dia (a ordem é
     por dia), que é tudo o que a série do gráfico espera da foto. */
  const r=await lerTabela(SUPABASE_URL+"/rest/v1/v_carteira_foto?select=dia,unidade,familia,no_prazo,fora_prazo,total&order=dia.asc,unidade.asc,familia.asc",
    token?authHeaders(token):{...HEADERS},{lembrar:"foto",aoPrimeira});
  return r.ok?r.linhas:null;
}
// Detalhe da produção. Usa a view quando existe (soma no banco, não no
// navegador); se ela não existe ainda, lê a tabela e soma aqui.
async function fetchProducao(tok,diaIni,diaFim){
  const H={...authHeaders(tok)};
  const puxar=async(rota,sel,ord)=>{
    const out=[];let from=0;const ps=1000;
    while(true){
      // order é obrigatório junto com Range: sem ele o PostgREST devolve
      // as páginas em ordem arbitrária, e a mesma consulta repete e omite
      // linhas entre uma página e outra. Tem de ser uma ordem ÚNICA — se
      // duas linhas empatam, elas podem trocar de lado no meio da leitura.
      const res=await fetch(SUPABASE_URL+`/rest/v1/${rota}?dia=gte.${diaIni}&dia=lte.${diaFim}&select=${sel}&order=${ord}`,{headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206){const t=await res.text();throw new Error(res.status+" "+t.slice(0,160));}
      const data=await res.json();
      if(!data?.length)break;
      out.push(...data);
      if(data.length<ps)break;
      from+=ps;
    }
    return out;
  };
  /* `municipio` entra na ordem porque a view agrupa por SEIS colunas
     (dia, equipe, tss, tse, atc, municipio) e a ordenação só citava
     cinco: duas linhas que diferem apenas no município empatam, e
     linha empatada troca de página no meio da leitura quando o período
     passa de mil linhas. A ordem tem de terminar na chave inteira do
     agrupamento. (07/12/2026) */
  const ordem="dia.asc,equipe.asc,tss.asc,tse.asc,atc.asc,municipio.asc";
  /* Três tentativas, da melhor para a pior, porque cada uma depende de
     uma versão diferente do banco:

     1. com `os_lista` — é ela que enche a aba "OS executadas" do Excel,
        e só existe depois do sql/producao_os_lista.sql;
     2. sem ela — a view de antes, que soma no banco. A aba nova some e
        o resto da Produção continua igual;
     3. a tabela crua — soma no navegador. É pesado, mas é o que mantém
        a aba de pé se a view não existir.

     Sem o degrau 2, quem ainda não rodou o SQL novo cairia direto no
     degrau 3 e a Produção ficaria lenta sem nenhum motivo visível. */
  try{
    const v=await puxar("v_producao_detalhe","dia,equipe,tss,tse,atc,municipio,qtd,os_distintas,os_lista",ordem);
    return {rows:v,agregado:true,temOS:true};
  }catch(e1){
    try{
      const v=await puxar("v_producao_detalhe","dia,equipe,tss,tse,atc,qtd,os_distintas",ordem);
      return {rows:v,agregado:true,temOS:false};
    }catch(e2){
      const t=await puxar("execucao","dia,equipe,tss,tse,atc,municipio,numero_os",
                          "dia.asc,numero_os.asc,tss.asc");
      return {rows:t.map(r=>({...r,qtd:1,os_distintas:1,os_lista:[r.numero_os]})),
              agregado:false,temOS:true};
    }
  }
}

/* EXECUTADO SEM NUNCA TER PASSADO PELA CARTEIRA.
   É o grupo que explica a diferença entre o painel de baixo (produção)
   e o gráfico (movimento de carteira): serviço que abriu e foi baixado
   entre duas fotos, então a equipe trabalhou e a carteira nunca soube
   que ele existiu. A conta mora na `v_producao_fora_carteira`
   (sql/producao_fora_carteira.sql).

   Devolve NULL — e não erro — quando a view não existe. Assim o site
   continua inteiro em quem ainda não rodou o SQL, e o cartão
   simplesmente não aparece. É também o botão de desfazer: um
   DROP VIEW tira o cartão da tela sem tocar no código. */
async function fetchForaCarteira(tok,diaIni,diaFim){
  const H={...authHeaders(tok)};
  const out=[];let from=0;const ps=1000;
  try{
    while(true){
      const res=await fetch(SUPABASE_URL+
        `/rest/v1/v_producao_fora_carteira?dia=gte.${diaIni}&dia=lte.${diaFim}`+
        // O `dia_tem_foto` É PARTE DA CONTA, não enfeite: o filtro lá
        // embaixo (foraFiltrada) tira por ele os dias em que o robô não
        // tirou o retrato. Sem pedi-lo aqui, o campo chega `undefined`,
        // `undefined !== false` é verdadeiro e a trava não remove nada —
        // foi o que aconteceu até 07/12/2026, e só apareceu quando o
        // histórico de 2025 entrou e o cartão marcou 100%.
        `&select=dia,atc,equipe,familia,numero_os,tss,tse,dia_tem_foto`+
        `&order=dia.asc,numero_os.asc,tss.asc`,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) return null;   // view ausente ou sem permissão
      const d=await res.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
      from+=ps;
    }
    return out;
  }catch{ return null; }
}

/* ABERTOS E BAIXADOS NO PERÍODO, agregado por família e equipe.
   Da v_producao_periodo (sql/producao_periodo.sql).

   SÃO DOIS LADOS INDEPENDENTES, de propósito: `tipo='aberto'` é
   datado pela inserção e `executado`/`nao_executado` pelo dia da
   baixa. O serviço aberto em 20/11 e executado em 25/11 conta na
   execução da semana e não na abertura. As duas colunas não têm de
   fechar entre si.

   Vem AGREGADA porque a tela tem de ser instantânea ao marcar e
   desmarcar família: um mês inteiro com todas as famílias são 4.785
   linhas agrupadas contra 18.537 cruas. O detalhe serviço a serviço
   é buscado só no clique da planilha, pelas duas funções abaixo.

   Devolve NULL — e não erro — quando a view não existe, igual à
   fetchForaCarteira: aí o botão simplesmente não aparece e o resto da
   aba continua inteiro em quem ainda não rodou o SQL. É também o
   desfazer: um DROP VIEW tira o botão da tela sem reverter o site.
   (02/12/2026) */
async function fetchProducaoPeriodo(tok,ini,fim){
  const H={...authHeaders(tok)};
  const out=[];let from=0;const ps=1000;
  try{
    while(true){
      const res=await fetch(SUPABASE_URL+
        `/rest/v1/v_producao_periodo?data=gte.${ini}&data=lte.${fim}`+
        `&select=tipo,data,familia,tss,atc,equipe,qtd`+
        /* Ordem que termina única na própria chave do agrupamento.
           Sem ordem única junto com Range, o PostgREST repete e omite
           linhas entre páginas — a regra do projeto. */
        `&order=data.asc,tipo.asc,familia.asc,tss.asc,atc.asc,equipe.asc`,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) return null;   // view ausente ou sem permissão
      const d=await res.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
      from+=ps;
    }
    return out;
  }catch{ return null; }
}

/* AS ASPAS NO in.() NÃO SÃO ENFEITE.
   A família "PI, PV, TL" TEM VÍRGULA, e a vírgula é o separador do
   `in.()`. Sem aspas o PostgREST parte o nome em três pedaços que não
   existem, devolve 200 e simplesmente não traz essas linhas — medido
   em 02/12/2026: 147 linhas somem caladas num mês. Com aspas, 200 e
   as 147 vêm. Erro que não dá erro é o pior tipo. */
const filtroFamilias = fams =>
  (!fams || !fams.size) ? ""
  : "&familia=in.(" + [...fams].map(f=>encodeURIComponent(`"${f}"`)).join(",") + ")";

/* O DETALHE, serviço a serviço, para as abas de conferência da
   planilha. Buscado só no clique e já filtrado pelas famílias
   marcadas: nas quatro de água, um mês dá 998 + 1.024 linhas. Sai
   direto das mesmas duas fontes que alimentam a view agregada, para
   não haver uma terceira versão da mesma regra. */
async function fetchDetalhePeriodo(tok,ini,fim,fams){
  const H={...authHeaders(tok)};
  const ff=filtroFamilias(fams);
  const puxar=async(rota,campos,ordem)=>{
    const out=[];let from=0;const ps=1000;
    while(true){
      const res=await fetch(SUPABASE_URL+`/rest/v1/${rota}&select=${campos}&order=${ordem}`+ff,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) throw new Error("Não consegui ler o detalhe ("+res.status+").");
      const d=await res.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
      from+=ps;
    }
    return out;
  };
  const [abertos,baixas]=await Promise.all([
    puxar(`os_entrada?origem=neq.inicial&data_insercao=gte.${ini}&data_insercao=lte.${fim}`,
          "data_insercao,numero_os,tss,familia,atc,unidade,bairro,endereco",
          "data_insercao.asc,numero_os.asc,tss.asc"),
    puxar(`v_execucao_final?dia=gte.${ini}&dia=lte.${fim}`,
          "dia,numero_os,tss,familia,equipe,executado,resultado,atc,bairro,logradouro",
          "dia.asc,numero_os.asc,tss.asc"),
  ]);
  return {abertos,baixas};
}

function BarraProp({valor,max,cor}){
  const pct=max>0?(valor/max)*100:0;
  return <div style={{height:6,borderRadius:3,background:C.border,overflow:"hidden",width:"100%"}}>
    <div style={{width:`${pct}%`,height:"100%",background:cor,transition:"width 0.35s"}}/>
  </div>;
}

const tdFora={padding:"6px 12px",borderBottom:`1px solid ${C.border}`,verticalAlign:"top"};

/* ══════════════════════════════════════════════════════════
   RELATÓRIO DO PERÍODO — tela própria

   O PEDIDO: "quantos foram abertos nesse período e quantos foram
   executados nesse período (não importando se foram abertos ou não
   nesse mesmo período) e também selecionando as famílias."
   (Bryan, 02/12/2026)

   DOIS LADOS INDEPENDENTES, E ELES NÃO FECHAM ENTRE SI
   O serviço aberto em 20/11 e executado em 25/11 conta na execução da
   semana e não na abertura; o aberto em 28/11 e ainda na carteira
   conta na abertura e em execução nenhuma. Em 23 a 30/11/2026, nas
   quatro famílias de água: 334 abertos, 371 baixas, 99 serviços em
   comum. Querer que as duas colunas fechem é o erro — a tela diz isso
   em uma linha, porque é a primeira pergunta de quem olha.

   POR QUE UMA TELA PRÓPRIA, E NÃO MAIS FILTROS NA PRODUÇÃO
   Para a aba não passar a ter duas contas de executados com nomes
   parecidos. O painel de equipes continua exatamente como está; isto
   abre por cima, mostra o recorte e fecha. É o mesmo desenho que o
   Bryan escolheu para as frentes na aba Análise: um botão que abre
   uma tela, deixando a principal limpa.
   ══════════════════════════════════════════════════════════ */
function PeriodoModal({sess,iniPadrao,fimPadrao,unidade,onFechar}){
  const [ini,setIni]=useState(iniPadrao);
  const [fim,setFim]=useState(fimPadrao);
  const [dados,setDados]=useState(null);
  const [loading,setLoading]=useState(true);
  const [erro,setErro]=useState("");
  const [fams,setFams]=useState(null);       // null ou vazio = todas
  const [uni,setUni]=useState(unidade||"geral");
  const [baixando,setBaixando]=useState(false);
  const [lidoEm,setLidoEm]=useState(null);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setLoading(true);setErro("");
      const r=await fetchProducaoPeriodo(sess?.access_token,ini,fim);
      if(!vivo) return;
      if(!r){setDados(null);setErro("A view não respondeu. Rode o sql/producao_periodo.sql no Supabase.");}
      else {setDados(r);setLidoEm(new Date());}
      setLoading(false);
    })();
    return()=>{vivo=false;};
  },[sess?.access_token,ini,fim]);

  const atcAlvo=UNITS.find(u=>u.id===uni)?.atc??null;
  /* A MESMA EXCLUSÃO DAS OUTRAS ABAS, e não uma lista própria daqui.
     `familiaTssVisivel` é a função única do projeto: ela tira
     VISTORIA, FISCALIZAÇÃO, GARANTIA, QUALIDADE DE ÁGUA e as demais,
     mas pelo NOME DO SERVIÇO, porque o GEOCALL acerta o nome e erra a
     família. É por isso que a view carrega a TSS: excluindo por
     família, GARANTIA sumiria inteira e levaria junto o "VERIFICAR
     SERVIÇO EM GARANTIA OP", que é nosso desde 18/11/2026.

     Medido em novembro: a exclusão tira 997 abertos e 31 baixas no
     mês, e some com 6 famílias da lista. Nas quatro famílias de água
     não tira NADA — 998 de 998 e 1.024 de 1.024 —, então o relatório
     que já está com o gerente não muda.

     O ATC também segue o resto do site: "Geral" são os três ATCs do
     contrato, não qualquer número que apareça na base. */
  const naUnidade=useMemo(()=>
    !dados?[]:dados.filter(l=>
      (atcAlvo===null ? VALID_ATCS.includes(Number(l.atc)) : Number(l.atc)===atcAlvo) &&
      familiaTssVisivel(l.familia,l.tss)),[dados,atcAlvo]);

  /* As famílias que EXISTEM no período lido, com os dois números de
     cada uma. A lista sai do dado, não de uma lista escrita à mão que
     envelhece — e mostra os dois lados porque há família que quase só
     abre e família que quase só baixa. */
  const famsDoPeriodo=useMemo(()=>{
    const m=new Map();
    for(const l of naUnidade){
      const f=m.get(l.familia)||{familia:l.familia,abertos:0,baixas:0};
      if(l.tipo==="aberto") f.abertos+=l.qtd; else f.baixas+=l.qtd;
      m.set(l.familia,f);
    }
    /* Ordem alfabética, e não por tamanho: a lista é para PROCURAR
       uma família, e procurar numa ordem que muda com o período é
       procurar duas vezes. (Bryan, 02/12/2026) */
    return [...m.values()].sort((a,b)=>a.familia.localeCompare(b.familia,"pt-BR"));
  },[naUnidade]);

  /* O agregado que a tela desenha E que o Excel recebe. Um só, de
     propósito: o arquivo não refaz conta nenhuma, só formata. Se o
     número do anexo discordasse do da tela, seria uma reunião inteira
     discutindo qual dos dois está certo. */
  const ag=useMemo(()=>{
    const sel=naUnidade.filter(l=>!fams||fams.size===0||fams.has(l.familia));
    let abertos=0,executados=0,naoExecutados=0;
    const familias=new Map(),dias=new Map(),equipes=new Map();
    for(const l of sel){
      const campo=l.tipo==="aberto"?"abertos":l.tipo==="executado"?"ex":"ne";
      if(campo==="abertos")abertos+=l.qtd; else if(campo==="ex")executados+=l.qtd;
      else naoExecutados+=l.qtd;
      const f=familias.get(l.familia)||{familia:l.familia,abertos:0,ex:0,ne:0};
      f[campo]+=l.qtd; familias.set(l.familia,f);
      const d=dias.get(l.data)||{dia:l.data,abertos:0,ex:0,ne:0};
      d[campo]+=l.qtd; dias.set(l.data,d);
      if(l.equipe&&campo!=="abertos"){
        const q=equipes.get(l.equipe)||{equipe:l.equipe,ex:0,ne:0};
        q[campo]+=l.qtd; equipes.set(l.equipe,q);
      }
    }
    return {
      abertos,executados,naoExecutados,
      baixas:executados+naoExecutados,
      // mesma ordem das etiquetas, senão a tela tem duas ordens
      familias:[...familias.values()].sort((a,b)=>a.familia.localeCompare(b.familia,"pt-BR")),
      dias:[...dias.values()].sort((a,b)=>a.dia.localeCompare(b.dia)),
      equipes:[...equipes.values()].sort((a,b)=>
        b.ex-a.ex||b.ne-a.ne||a.equipe.localeCompare(b.equipe)),
    };
  },[naUnidade,fams]);

  const baixar=async()=>{
    if(baixando||!ag.abertos&&!ag.baixas) return;
    setBaixando(true);setErro("");
    try{
      /* O detalhe só agora, e só das famílias marcadas. A tela já
         estava pronta sem ele; carregá-lo na abertura deixaria o
         relatório lento para quem só quer o número. */
      const cru=await fetchDetalhePeriodo(sess?.access_token,ini,fim,fams);
      /* O MESMO filtro da tela, aplicado ao detalhe. Sem isto a
         planilha traria linhas que a tela não contou, e o total das
         abas de conferência não bateria com o do Resumo. */
      const passa=r=>(atcAlvo===null?VALID_ATCS.includes(Number(r.atc)):Number(r.atc)===atcAlvo)
                     &&familiaTssVisivel(r.familia,r.tss);
      const det={abertos:cru.abertos.filter(passa),baixas:cru.baixas.filter(passa)};
      const {gerarRelatorioPeriodo}=await import("../relatorioProducao.js");
      const blob=await gerarRelatorioPeriodo({
        ag, det, ini, fim,
        unidadeLabel: uni==="geral"?"Geral (todas as unidades)"
                                   :(UNITS.find(u=>u.id===uni)?.label||uni),
        familiasLabel: (!fams||fams.size===0)?"Todas as famílias"
                      :(fams.size<=4?[...fams].join(" · "):`${fams.size} famílias`),
        usuario: sess.perfil?.nome||sess.perfil?.email||"",
      });
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=`periodo_${ini}_a_${fim}.xlsx`;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){
      const msg=String(e?.message||e);
      /* Aba aberta de antes de uma publicação: o gerador é carregado só
         no clique e cada publicação renomeia o arquivo. Mesmo caso já
         tratado no botão da Produção. */
      setErro(/dynamically imported module|importing a module script failed/i.test(msg)
        ? "A aba está aberta desde antes da última publicação. Recarregue a página (Ctrl+F5) e clique de novo."
        : "Não consegui gerar o arquivo: "+msg);
    }
    setBaixando(false);
  };

  const toggleFam=f=>setFams(p=>{
    const s=new Set(p||[]);
    s.has(f)?s.delete(f):s.add(f);
    return s;
  });

  const th={padding:"7px 10px",textAlign:"left",fontSize:11,fontWeight:600,color:C.textDim,
            borderBottom:`1px solid ${C.border}`};
  const td={padding:"6px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12,color:C.text};
  const num={...td,textAlign:"right",fontVariantNumeric:"tabular-nums"};
  const campoData={background:C.cardAlt,border:`1px solid ${C.border}`,color:C.text,
                   borderRadius:8,padding:"5px 8px",fontSize:12,colorScheme:"var(--c-scheme)"};

  const kpi=(rot,val,cor,sub)=>
    <div style={{flex:"1 1 130px",minWidth:0,background:C.cardAlt,border:`1px solid ${C.border}`,
                 borderRadius:10,padding:"8px 11px"}}>
      <div style={{fontSize:10,color:C.textDim,fontWeight:600,textTransform:"uppercase",
                   letterSpacing:0.3,whiteSpace:"nowrap",overflow:"hidden",
                   textOverflow:"ellipsis"}}>{rot}</div>
      <div style={{fontSize:21,fontWeight:800,color:cor,fontVariantNumeric:"tabular-nums",
                   marginTop:1}}>{val}</div>
      {sub&&<div style={{fontSize:10,color:C.textDim,marginTop:1}}>{sub}</div>}
    </div>;

  const vazio=!ag.abertos&&!ag.baixas;

  return <div onClick={onFechar} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.72)",
      zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16,
      backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,
        border:`1px solid ${C.border}`,width:"100%",maxWidth:980,maxHeight:"88vh",display:"flex",
        flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>

      <div style={{padding:"15px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",
          alignItems:"flex-start",justifyContent:"space-between",gap:12,flexShrink:0}}>
        <div style={{minWidth:0}}>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Abertos e executados no período</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:3,lineHeight:1.45}}>
            Duas contas independentes, pelas famílias marcadas: o que foi <b>aberto</b> no período
            e o que foi <b>baixado</b> no período, tenha sido aberto quando for. Elas não fecham
            entre si, e não devem.
          </div>
        </div>
        <button onClick={onFechar} style={{background:"transparent",border:"none",color:C.textDim,
            fontSize:22,cursor:"pointer",padding:"0 4px",lineHeight:1,flexShrink:0}}>✕</button>
      </div>

      {/* ── filtros ── */}
      <div style={{padding:"11px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",
          gap:14,alignItems:"center",flexWrap:"wrap",flexShrink:0}}>
        <label style={{fontSize:12,color:C.textMuted,display:"flex",gap:6,alignItems:"center"}}>
          De
          <input type="date" value={ini} max={fim} onChange={e=>setIni(e.target.value)} style={campoData}/>
        </label>
        <label style={{fontSize:12,color:C.textMuted,display:"flex",gap:6,alignItems:"center"}}>
          até
          <input type="date" value={fim} min={ini} onChange={e=>setFim(e.target.value)} style={campoData}/>
        </label>
        <select value={uni} onChange={e=>setUni(e.target.value)} style={{...campoData,cursor:"pointer"}}>
          {UNITS.map(u=><option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
        <button onClick={baixar} disabled={vazio||baixando}
          style={{marginLeft:"auto",padding:"6px 14px",borderRadius:9,fontSize:12,fontWeight:700,
            cursor:vazio?"default":(baixando?"wait":"pointer"),
            border:`1px solid ${vazio?C.border:"rgba(16,185,129,0.45)"}`,
            background:vazio?"transparent":C.greenBg,
            color:vazio?C.textDim:C.green}}>
          {baixando?"Montando…":"⤓ Planilha"}
        </button>
      </div>

      <div style={{overflow:"auto",flex:1,padding:"14px 20px 18px"}}>
        {loading&&<div style={{color:C.textDim,fontSize:13,padding:"18px 0"}}>Carregando…</div>}
        {!loading&&erro&&<div style={{color:C.amber,fontSize:13,padding:"12px 0"}}>{erro}</div>}

        {!loading&&dados&&<>
          <div style={{fontSize:11,color:C.textDim,fontWeight:600,textTransform:"uppercase",
              letterSpacing:0.3,marginBottom:7}}>
            Famílias {(!fams||fams.size===0)
              ? <span style={{fontWeight:400,textTransform:"none",letterSpacing:0}}>
                  — nenhuma marcada: contando todas</span>
              : <span style={{fontWeight:400,textTransform:"none",letterSpacing:0}}>
                  — {fams.size} marcada(s) · <span onClick={()=>setFams(new Set())}
                  style={{color:C.accent,cursor:"pointer"}}>limpar</span></span>}
          </div>
          {/* GRADE, E NÃO ETIQUETAS SOLTAS.
              Em bolinhas de largura variável, vinte famílias viram uma
              parede irregular: os nomes começam em posições diferentes
              em cada fileira e a ordem alfabética some no meio da
              bagunça. Em colunas iguais, o olho desce pela coluna e
              acha o nome. Os dois números ficam encostados à direita,
              alinhados entre si. (Bryan, 02/12/2026) */}
          <div style={{display:"grid",gap:5,marginBottom:14,
              gridTemplateColumns:"repeat(auto-fill,minmax(248px,1fr))"}}>
            {famsDoPeriodo.map(f=>{
              const on=fams?.has(f.familia);
              return <div key={f.familia} onClick={()=>toggleFam(f.familia)}
                title={`${f.familia} — ${f.abertos} abertos · ${f.baixas} baixados`}
                style={{display:"flex",alignItems:"center",gap:7,padding:"5px 9px",
                  borderRadius:8,fontSize:11.5,cursor:"pointer",minWidth:0,
                  border:`1px solid ${on?"rgba(59,130,246,0.5)":C.border}`,
                  background:on?C.accentBg:"transparent",
                  color:on?C.accent:C.textMuted}}>
                {/* Quadradinho em vez de só a cor da borda: marcado e
                    desmarcado têm de se separar num relance, e azul
                    contra cinza-escuro é pouco. */}
                <span style={{width:12,height:12,borderRadius:3,flexShrink:0,
                  border:`1px solid ${on?C.accent:C.border}`,background:on?C.accent:"transparent",
                  color:"#0b1220",fontSize:9,lineHeight:"11px",textAlign:"center",
                  fontWeight:900}}>{on?"✓":""}</span>
                <span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",
                  whiteSpace:"nowrap"}}>{f.familia}</span>
                <span style={{flexShrink:0,opacity:0.65,fontVariantNumeric:"tabular-nums",
                  fontSize:10.5}}>{f.abertos}·{f.baixas}</span>
              </div>;
            })}
          </div>

          <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:6}}>
            {kpi("Abertos no período",ag.abertos,C.text,"pedidos que entraram")}
            {kpi("Executados",ag.executados,C.green,"baixados no período")}
            {kpi("Não executados",ag.naoExecutados,C.amber,"improdutivas")}
            {kpi("Equipes",ag.equipes.length,"#8b5cf6","que baixaram algo")}
          </div>
          <div style={{fontSize:11,color:C.textDim,marginBottom:16,lineHeight:1.5}}>
            {ag.baixas>0&&<>{((100*ag.executados)/ag.baixas).toFixed(1).replace(".",",")}% das baixas do período
              foram execução. </>}
            {lidoEm&&<>Lido em {lidoEm.toLocaleString("pt-BR")}.</>}
          </div>

          {vazio
            ? <div style={{color:C.textDim,fontSize:13}}>Nada neste recorte.</div>
            : <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(330px,1fr))",gap:18}}>

            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.text,marginBottom:6}}>Por família</div>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr>
                  <th style={th}>Família</th><th style={{...th,textAlign:"right"}}>Abertos</th>
                  <th style={{...th,textAlign:"right"}}>Exec.</th>
                  <th style={{...th,textAlign:"right"}}>Improd.</th>
                  {/* Soma só das BAIXAS (executados + improdutivas). Os
                      abertos ficam de fora de propósito: são outra
                      conta, e as duas não fecham entre si. É a coluna
                      "Total baixado" da planilha. (Bryan, 10/12/2026) */}
                  <th style={{...th,textAlign:"right"}} title="Total baixado: executados + improdutivas">Total</th>
                </tr></thead>
                <tbody>{ag.familias.map(f=>
                  <tr key={f.familia}>
                    <td style={{...td,fontSize:11.5}}>{f.familia}</td>
                    <td style={{...num,fontWeight:700}}>{f.abertos}</td>
                    <td style={{...num,color:C.green}}>{f.ex}</td>
                    <td style={{...num,color:C.amber}}>{f.ne}</td>
                    <td style={{...num,fontWeight:700}}>{f.ex+f.ne}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>

            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.text,marginBottom:6}}>
                Ranking das equipes
                <span style={{fontWeight:400,color:C.textDim,fontSize:11}}> · pelo que baixaram
                  no período</span>
              </div>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr>
                  <th style={th}>#</th><th style={th}>Quem baixou</th>
                  <th style={{...th,textAlign:"right"}}>Exec.</th>
                  <th style={{...th,textAlign:"right"}}>Improd.</th>
                  <th style={{...th,textAlign:"right"}} title="Total baixado: executados + improdutivas">Total</th>
                </tr></thead>
                <tbody>{ag.equipes.map((e,i)=>
                  <tr key={e.equipe}>
                    <td style={{...td,color:C.textDim,width:26}}>{i+1}</td>
                    <td style={{...td,fontSize:11.5}}>{e.equipe}</td>
                    <td style={{...num,fontWeight:700,color:C.green}}>{e.ex}</td>
                    <td style={{...num,color:C.amber}}>{e.ne}</td>
                    <td style={{...num,fontWeight:700}}>{e.ex+e.ne}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </div>}
        </>}
      </div>

      {!loading&&dados&&!vazio&&
        <div style={{padding:"9px 20px",borderTop:`1px solid ${C.border}`,fontSize:11,
            color:C.textDim,flexShrink:0,lineHeight:1.5}}>
          A planilha traz estas mesmas contas em abas separadas, mais uma linha por serviço dos
          dois lados — OS, endereço, quem baixou e o resultado —, que é por onde se confere no
          GEOCALL. {/* A diferença existe e é conhecida: escrever é mais barato que
                       alguém descobrir sozinho numa reunião. */}
          Os executados podem ficar 4 a 6 abaixo do painel de equipes num mês inteiro: lá a OS
          executada em dois dias conta duas passagens, aqui conta uma.
        </div>}
    </div>
  </div>;
}


/* ══════════════════════════════════════════════════════════
   FECHAMENTO DO DIA — o cartão para colar no grupo   (29/12/2026)

   Uma imagem com o dia resumido. A conta e o desenho moram no
   src/fechamentoDia.js; aqui é só a janela: escolhe o dia, mostra o
   cartão, copia ou baixa.

   NÃO BUSCA NADA QUE A ABA JÁ TEM: a carteira e o movimento chegam das
   séries que o gráfico desta aba leu. Só o detalhe das equipes do dia
   é lido aqui (a aba pode estar noutro período), e o IDG do mês —
   esse só para quem tem a aba IDG, e SÓ SE MARCAR A CAIXINHA: o cartão
   é feito para ser colado em grupo, e o IDG é restrito. A caixinha
   nasce desmarcada; a escolha fica no navegador (`fechamento-idg`).

   O PNG é feito no navegador (SVG → canvas) e fica PRONTO antes do
   clique: copiar para a área de transferência só funciona dentro do
   clique, sem espera no meio. */
function svgParaPng(svg,w,h){
  return new Promise((ok,erro)=>{
    const img=new Image();
    img.onload=()=>{ try{
      const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
      cv.getContext("2d").drawImage(img,0,0,w,h);
      cv.toBlob(b=>b?ok(b):erro(new Error("o navegador não gerou a imagem")),"image/png");
    }catch(e){ erro(e); } };
    img.onerror=()=>erro(new Error("o navegador não conseguiu desenhar o cartão"));
    img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
  });
}
function FechamentoModal({sess,foto,serie,serieVeio,unidade,onFechar}){
  const hoje=fmtISO(new Date());
  const [dia,setDia]=useState(()=>ultimoDiaFechado(serie,hoje)||diasAtras(1));
  const podeIdg=!!sess?.perfil?.pode_idg;
  const [comIdg,setComIdg]=useState(()=>{ try{ return podeIdg&&localStorage.getItem("fechamento-idg")==="1"; }catch{ return false; } });
  const [det,setDet]=useState(null);          // null = lendo; {rows} ou {erro}
  const [idg,setIdg]=useState(null);          // null = não pedido/lendo; {linhas} ou {erro}
  const [png,setPng]=useState(null);          // {blob,url} do cartão que está na tela
  const [msg,setMsg]=useState(null);          // {ok,texto}
  const atc=UNITS.find(u=>u.id===unidade)?.atc??null;

  useEffect(()=>{ let vivo=true; setDet(null);
    fetchProducao(sess.access_token,dia,dia).then(d=>{ if(vivo) setDet({rows:d.rows||[]}); })
      .catch(e=>{ if(vivo) setDet({erro:String(e?.message||e)}); });
    return()=>{ vivo=false; };
  },[dia,sess?.access_token]);
  useEffect(()=>{ let vivo=true; setIdg(null);
    if(!comIdg) return;
    lerIdgDoMes(sess.access_token,dia).then(l=>{ if(vivo) setIdg({linhas:l}); })
      .catch(e=>{ if(vivo) setIdg({erro:String(e?.message||e)}); });
    return()=>{ vivo=false; };
  },[dia,comIdg,sess?.access_token]);

  const pronto=det!==null&&(!comIdg||idg!==null);
  const modelo=useMemo(()=>pronto?fechamentoDoDia({dia,unidade,atc,foto:foto||[],serie:serie||[],
    detalhe:det.rows||null,idgLinhas:comIdg&&idg?.linhas?idg.linhas:null}):null,[pronto,dia,unidade,atc,foto,serie,det,idg,comIdg]);
  const cartao=useMemo(()=>modelo?cartaoSVG(modelo):null,[modelo]);

  useEffect(()=>{ let vivo=true,url=null; setPng(null); setMsg(null);
    if(!cartao) return;
    svgParaPng(cartao.svg,cartao.largura,cartao.altura).then(blob=>{
      if(!vivo) return; url=URL.createObjectURL(blob); setPng({blob,url});
    }).catch(e=>{ if(vivo) setMsg({ok:false,texto:"Não consegui gerar a imagem: "+String(e?.message||e)}); });
    return()=>{ vivo=false; if(url) URL.revokeObjectURL(url); };
  },[cartao]);

  useEffect(()=>{ const f=e=>{ if(e.key==="Escape") onFechar(); };
    window.addEventListener("keydown",f); return()=>window.removeEventListener("keydown",f); },[onFechar]);

  const copiar=()=>{
    if(!png) return;
    try{
      navigator.clipboard.write([new ClipboardItem({"image/png":png.blob})])
        .then(()=>setMsg({ok:true,texto:"Imagem copiada. É só colar (Ctrl+V) no grupo."}))
        .catch(()=>setMsg({ok:false,texto:"Este navegador não deixou copiar a imagem. Use o Baixar PNG."}));
    }catch{ setMsg({ok:false,texto:"Este navegador não copia imagem. Use o Baixar PNG."}); }
  };
  const trocaIdg=v=>{ setComIdg(v); try{ localStorage.setItem("fechamento-idg",v?"1":"0"); }catch{ /* sem armazenamento: só não lembra */ } };

  /* O que faltou, por extenso — o cartão mostra "—", e aqui se diz por quê. */
  const avisos=[];
  if(modelo){
    if(!modelo.carteira) avisos.push("Não há foto da carteira neste dia (a foto sai das 17h em diante).");
    if(!modelo.movimento) avisos.push(serieVeio?"A série da produção não tem este dia: ela começa na primeira foto da carteira, e as baixas de um dia só chegam na madrugada seguinte.":"A série da produção não veio (veja a faixa em cima do gráfico): o cartão sai sem o movimento.");
    if(det?.erro) avisos.push("Não consegui ler as equipes do dia ("+det.erro.slice(0,80)+").");
    if(comIdg&&idg?.erro) avisos.push("Não consegui ler o IDG do mês — o cartão saiu sem ele.");
    if(dia>=hoje) avisos.push("O dia ainda não acabou: os números de hoje estão pela metade.");
  }
  const bt=(on)=>({padding:"8px 16px",borderRadius:8,fontSize:13,fontWeight:700,cursor:on?"pointer":"default",opacity:on?1:0.45,
    border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontFamily:"inherit",textDecoration:"none",display:"inline-block"});

  return <div data-fechamento style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.72)",zIndex:1100,display:"flex",
      alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}} onClick={onFechar}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",
        maxWidth:620,maxHeight:"94vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",flexShrink:0}}>
        <div style={{fontSize:16,fontWeight:700,color:C.text,marginRight:"auto"}}>Fechamento do dia</div>
        <input data-fechamento-dia type="date" value={dia} max={hoje} onChange={e=>e.target.value&&setDia(e.target.value)} style={dateInputStyle}/>
        {podeIdg&&<label style={{fontSize:12.5,color:C.textMuted,display:"flex",alignItems:"center",gap:6,cursor:"pointer"}}
            title="O IDG é restrito: só entra no cartão se você marcar">
          <input data-fechamento-idg type="checkbox" checked={comIdg} onChange={e=>trocaIdg(e.target.checked)}/> incluir o IDG</label>}
        <button onClick={onFechar} style={{...bt(true),padding:"6px 12px"}}>✕ Fechar</button>
      </div>
      <div style={{padding:16,overflow:"auto",background:C.bg,flex:1,minHeight:160,display:"flex",justifyContent:"center"}}>
        {!cartao?<div style={{color:C.textDim,fontSize:13,alignSelf:"center"}}>Montando o cartão…</div>
          :<img data-fechamento-img alt={"Fechamento do dia "+dia} width={cartao.largura} height={cartao.altura}
              src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(cartao.svg)}
              style={{width:"100%",maxWidth:540,height:"auto",borderRadius:10,border:`1px solid ${C.border}`}}/>}
      </div>
      {avisos.length>0&&<div data-fechamento-avisos style={{padding:"9px 18px",borderTop:`1px solid ${C.border}`,fontSize:12.5,color:C.amber,lineHeight:1.5,flexShrink:0}}>
        {avisos.map((a,i)=><div key={i}>⚠ {a}</div>)}</div>}
      <div style={{padding:"12px 18px",borderTop:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",flexShrink:0}}>
        <button data-fechamento-copiar disabled={!png} onClick={copiar} style={{...bt(!!png),color:C.green,border:`1px solid ${C.greenBorder}`}}>📋 Copiar imagem</button>
        {png?<a data-fechamento-baixar href={png.url} download={`fechamento-${dia}.png`} style={bt(true)}>⬇ Baixar PNG</a>
          :<span style={bt(false)}>⬇ Baixar PNG</span>}
        {msg&&<span data-fechamento-msg style={{fontSize:12.5,color:msg.ok?C.green:C.amber}}>{msg.texto}</span>}
      </div>
    </div>
  </div>;
}

export function ProducaoView({sess,onLogout,historico,entradaSerie,activeUnit}){
  /* A série de saídas vem da v_execucao_serie, que é de `authenticated`
     — por isso é buscada AQUI, com o token da sessão, e não lá em cima
     com a chave anônima do bundle. O gráfico mudou de aba a pedido:
     por enquanto só o Bryan e o gerente veem. */
  const [execucaoSerie,setExecucaoSerie]=useState(null);
  const [movimentoSerie,setMovimentoSerie]=useState(null);
  /* O saldo desta aba sai da v_carteira_foto, não da pendente_historico:
     é a mesma foto de onde saem a entrada e a saída, e só assim a conta
     fecha na tela. Enquanto a view não existir no banco, fica null e a
     aba usa o histórico de sempre. */
  const [fotoSerie,setFotoSerie]=useState(null);
  /* A série nova, da v_producao_dia. Existindo, ela manda no gráfico e
     o movimento acima vira só reserva: é o desfazer desta mudança —
     derrubando a view no banco, a aba volta sozinha ao desenho antigo,
     sem precisar reverter o site. (19/11/2026) */
  const [producaoSerie,setProducaoSerie]=useState(null);
  /* Por que a série de cima não veio (null = veio, ou ainda lendo), e
     o contador que manda ler de novo. Ver `motivoDaSerie`. */
  const [serieFalha,setSerieFalha]=useState(null);
  const [relerSerie,setRelerSerie]=useState(0);
  /* O histórico chega por prop e pode chegar depois desta aba montar.
     O efeito abaixo só o usa como reserva do piso, e não deve rodar de
     novo por causa dele — por isso vai por ref, não por dependência. */
  const historicoRef=useRef(historico); historicoRef.current=historico;
  useEffect(()=>{let vivo=true;
    const tk=sess?.access_token;
    /* O BOTÃO DO RELATÓRIO NÃO ESPERA AS SÉRIES. A pergunta "a view
       existe?" é uma linha e não depende de nada daqui — mas estava no
       FIM de uma fila de quatro leituras, cada uma esperando a
       anterior, e o botão só aparecia quando a última página da
       última série chegava. Com o histórico de execuções cinco vezes
       maior (07/12/2026), essa fila passou a levar dezenas de
       segundos. (Bryan, 10/12/2026: "o botão demora demais para
       aparecer".) Só perguntar se a view EXISTE, uma linha: a busca de
       verdade acontece quando a tela do relatório abre, com o período
       que o usuário escolher. */
    (async()=>{
      try{
        const r=await fetch(SUPABASE_URL+"/rest/v1/v_producao_periodo?select=tipo&limit=1",
                            {headers:{...authHeaders(tk)}});
        if(vivo&&(r.ok||r.status===206))setTemAbertos(true);
      }catch{}
    })();
    /* AS SÉRIES DO GRÁFICO: SÓ A QUE ELE VAI USAR. O gráfico desenha
       com UMA das três — a `v_producao_dia` manda; o movimento e a
       série de execuções são reserva, para o banco que ainda não tem a
       de cima (é o desfazer de 19/11). Antes as três eram lidas
       sempre, uma depois da outra, e duas iam para o lixo. Agora a
       reserva só é lida se a de cima não vier.

       A foto vem primeiro porque é a base do desenho e é ela que diz
       de que dia em diante vale a pena pedir o resto (`pisoDaSerie`). */
    (async()=>{
      /* A SÉRIE SAI ASSIM QUE A PRIMEIRA PÁGINA DA FOTO CHEGA (02/01/2027):
         o que ela espera da foto é só o primeiro dia, e ele está na
         primeira página. Antes esperava a foto inteira — sete páginas. Se
         no fim o piso for outro (não deveria), a série é pedida de novo. */
      let ft=null, adiantada=null;
      try{ft=await fetchCarteiraFoto(tk,primeira=>{
          if(adiantada||!primeira?.length) return;
          const d=pisoDaSerie(primeira,historicoRef.current);
          adiantada={desde:d,p:fetchProducaoDia(tk,d).catch(()=>({falha:{tipo:"conexao"}}))};
        });
        if(vivo&&ft?.length>0)setFotoSerie(ft);}catch{}
      if(!vivo)return;
      const desde=pisoDaSerie(ft,historicoRef.current);
      let pd=null;
      if(adiantada&&adiantada.desde===desde) pd=await adiantada.p;
      else{
        try{pd=await fetchProducaoDia(tk,desde);}
        catch{pd={falha:{tipo:"conexao"}};}
      }
      if(!vivo)return;
      if(Array.isArray(pd)&&pd.length>0){setProducaoSerie(pd);setSerieFalha(null);return;}
      /* Não veio: a reserva abaixo desenha o gráfico ANTIGO, e a tela
         passa a dizer isso e o porquê. Lista vazia sem erro também
         conta — a view respondeu e não trouxe um dia sequer. */
      setSerieFalha(pd?.falha||{tipo:"vazia"});
      let mv=null;
      try{mv=await fetchMovimento(tk);
        if(vivo&&mv?.length>0)setMovimentoSerie(mv);}catch{}
      if(!vivo||mv?.length>0)return;
      try{const xs=await fetchExecucaoSerie(tk,desde);
        if(vivo&&xs?.length>0)setExecucaoSerie(xs);}catch{}
    })();
    return()=>{vivo=false;};
  },[sess?.access_token,relerSerie]);
  const saldoSerie = fotoSerie?.length ? fotoSerie : historico;

  const primeiroDoMes=()=>{const d=new Date();return fmtISO(new Date(d.getFullYear(),d.getMonth(),1));};
  const [ini,setIni]=useState(primeiroDoMes());
  const [fim,setFim]=useState(fmtISO(new Date()));
  // TSE por padrão: é o serviço que a equipe efetivamente executou, que é o
  // que responde "o que essa equipe fez". O TSS (solicitado) fica no botão.
  const [modo,setModo]=useState("tse");      // tss = pedido | tse = executado
  const [unidade,setUnidade]=useState("geral");
  const [equipeSel,setEquipeSel]=useState(null);
  const [busca,setBusca]=useState("");
  const [data,setData]=useState(null);
  const [loading,setLoading]=useState(true);
  const [erro,setErro]=useState("");
  const [fora,setFora]=useState(null);       // null = a view não respondeu
  const [verFora,setVerFora]=useState(false);
  /* O relatório do período (sql/producao_periodo.sql). O botão
     só aparece se a view existir: assim quem ainda não rodou o SQL não
     encontra um botão que abre uma tela de erro — e derrubar a view é o
     desfazer, sem reverter o site. */
  const [temAbertos,setTemAbertos]=useState(false);
  const [verAbertos,setVerAbertos]=useState(false);
  const [verFechamento,setVerFechamento]=useState(false);
  const [verReplay,setVerReplay]=useState(false);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setLoading(true);setErro("");
      try{
        const d=await fetchProducao(sess.access_token,ini,fim);
        if(vivo){setData(d);setEquipeSel(null);}
      }catch(e){
        if(vivo){setErro("Não consegui ler a produção: "+String(e.message||e));setData(null);}
      }
      // Busca à parte e sem try/catch em volta: se esta falhar, a
      // Produção inteira continua de pé e só o cartão some.
      const f=await fetchForaCarteira(sess.access_token,ini,fim);
      if(vivo){setFora(f);setVerFora(false);}
      if(vivo)setLoading(false);
    })();
    return()=>{vivo=false;};
  },[sess.access_token,ini,fim]);

  const atcAlvo=UNITS.find(u=>u.id===unidade)?.atc??null;

  /* null enquanto a view não existir — e aí o cartão nem é desenhado.
     Dia sem foto fica FORA da conta: se o robô não tirou o retrato
     naquele dia, nenhum serviço dele está em foto nenhuma e todos
     pareceriam "fora da carteira". Em 18/11/2026 isso faria o número
     saltar de ~26% para 71,6% das execuções — número falso, e logo
     num dia em que o robô estava com problema. Os dias assim viram
     aviso, não viram contagem. */
  const foraFiltrada=useMemo(()=>{
    if(!fora) return null;
    const f=atcAlvo===null?fora:fora.filter(r=>Number(r.atc)===atcAlvo);
    const semFotoTodos=[...new Set(f.filter(r=>r.dia_tem_foto===false).map(r=>r.dia))].sort();
    /* HOJE SEM FOTO NÃO É DEFEITO, É HORÁRIO. A foto do dia é tirada
       nas rodadas das 17h em diante, então toda manhã o dia de hoje
       está "sem foto" — e o aviso âmbar o listava junto com os buracos
       de verdade, dizendo "o robô não rodou". Em 09/12/2026, com os
       três robôs recém-rodados e certos, a tela acusava 08/12 (buraco
       real: a senha caiu às 15:54) e 09/12 (nada errado) na mesma
       frase, e o Bryan leu, com razão, como "ainda está quebrado".
       Alarme que toca todo dia de manhã é alarme que ninguém lê à
       tarde. Até as 19h, hoje sai da lista e vira uma linha neutra;
       passando das 19h sem foto, volta a ser aviso — aí já são duas
       rodadas perdidas. */
    const agoraD=new Date();
    const hojeISO=fmtISO(agoraD);
    const hojeAguardando=semFotoTodos.includes(hojeISO)&&agoraD.getHours()<19;
    const semFoto=hojeAguardando?semFotoTodos.filter(d=>d!==hojeISO):semFotoTodos;
    const linhas=f.filter(r=>r.dia_tem_foto!==false);
    /* `semBase`: existe execução no período e NENHUM dia dele tem foto.
       Acontece em todo mês anterior às fotos — o histórico de execuções
       vai até agosto/2025 e a primeira foto é bem depois. Aí o cartão
       não pode ser desenhado nem com o número cheio (seria 100%, como
       em 07/12/2026) nem com zero, que diria o contrário: que todas
       passaram pela carteira. Os dois são falsos, e a resposta certa é
       dizer que não há base. Sem linha nenhuma é outra coisa — é um
       zero verdadeiro, e esse o cartão mostra. */
    const comFoto=new Set(linhas.map(r=>r.dia)).size;
    /* `soHoje`: o período escolhido é só o dia de hoje, antes da foto.
       Cairia no `semBase` e sairia com o aviso âmbar de "não existe
       foto em nenhum dia" — o mesmo alarme falso, pelo outro caminho. */
    const semBase=f.length>0&&comFoto===0;
    return {linhas,semFoto,hojeAguardando,semBase,soHoje:semBase&&hojeAguardando&&semFoto.length===0};
  },[fora,atcAlvo]);

  const ag=useMemo(()=>{
    if(!data)return null;
    const campo=modo==="tss"?"tss":"tse";
    const linhas=data.rows.filter(r=>atcAlvo===null?true:Number(r.atc)===atcAlvo);

    const equipes=new Map();  // equipe -> {total, tipos:Map}
    const dias=new Map();
    let total=0;
    linhas.forEach(r=>{
      const eq=String(r.equipe||"").trim()||"(sem equipe)";
      const tp=String(r[campo]||"").trim()||(modo==="tss"?"(sem TSS)":"(sem TSE)");
      const q=Number(r.qtd)||1;
      total+=q;
      if(!equipes.has(eq))equipes.set(eq,{equipe:eq,total:0,tipos:new Map(),osPorTipo:new Map()});
      const e=equipes.get(eq);
      e.total+=q;
      e.tipos.set(tp,(e.tipos.get(tp)||0)+q);
      dias.set(r.dia,(dias.get(r.dia)||0)+q);
      /* Os números por trás de cada contagem, para a aba "OS
         executadas" do Excel. Vêm do `os_lista` da MESMA linha que
         produziu o `qtd`, então a lista não tem como discordar do
         número. A chave é OS + dia: a mesma OS executada em dois dias
         são duas passagens da equipe, e as duas interessam para
         conferir foto. */
      if(Array.isArray(r.os_lista)&&r.os_lista.length){
        if(!e.osPorTipo.has(tp))e.osPorTipo.set(tp,new Map());
        const m=e.osPorTipo.get(tp);
        r.os_lista.forEach(os=>{
          const n=String(os||"").trim();
          if(!n)return;
          const k=n+"|"+r.dia;
          if(!m.has(k))m.set(k,{os:n,dia:r.dia,municipio:String(r.municipio||"").trim()});
        });
      }
    });

    const listaEquipes=[...equipes.values()].sort((a,b)=>b.total-a.total||a.equipe.localeCompare(b.equipe));

    // tipos do recorte atual (equipe selecionada ou todas)
    const tiposMap=new Map();
    const fonte=equipeSel?listaEquipes.filter(e=>e.equipe===equipeSel):listaEquipes;
    fonte.forEach(e=>e.tipos.forEach((q,tp)=>tiposMap.set(tp,(tiposMap.get(tp)||0)+q)));
    const listaTipos=[...tiposMap.entries()].map(([tipo,qtd])=>({tipo,qtd}))
      .sort((a,b)=>b.qtd-a.qtd||a.tipo.localeCompare(b.tipo));

    const listaDias=[...dias.entries()].map(([dia,qtd])=>({dia,qtd})).sort((a,b)=>a.dia.localeCompare(b.dia));

    return {
      total,
      equipes:listaEquipes,
      tipos:listaTipos,
      dias:listaDias,
      totalRecorte:listaTipos.reduce((s,t)=>s+t.qtd,0),
      nTiposGeral:new Set(listaEquipes.flatMap(e=>[...e.tipos.keys()])).size,
      // false quando o banco ainda não tem a coluna os_lista: aí o Excel
      // sai sem a aba das OS, em vez de sair com uma aba vazia.
      temOS:listaEquipes.some(e=>e.osPorTipo.size>0),
    };
  },[data,modo,atcAlvo,equipeSel]);

  const equipesFiltradas=useMemo(()=>{
    if(!ag)return[];
    const b=norm(busca);
    return b?ag.equipes.filter(e=>norm(e.equipe).includes(b)):ag.equipes;
  },[ag,busca]);

  const tiposFiltrados=useMemo(()=>{
    if(!ag)return[];
    const b=norm(busca);
    return (b&&!equipeSel)?ag.tipos.filter(t=>norm(t.tipo).includes(b)):ag.tipos;
  },[ag,busca,equipeSel]);

  /* O relatório sai do `ag`, que é o mesmo objeto que desenha a tela:
     o Excel não refaz conta nenhuma, só formata. Se o número do
     arquivo discordasse do número da tela, seria uma reunião inteira
     discutindo qual dos dois está certo.

     O gerador mora em src/relatorioProducao.js e é carregado só aqui
     dentro, com import(): a biblioteca que escreve estilo pesa ~940 KB
     e não tem por que entrar no carregamento da tela de quem nunca
     exporta. O primeiro clique demora um instante a mais; os
     seguintes, não. */
  const [baixando,setBaixando]=useState(false);
  const baixarExcel=async()=>{
    if(!ag||baixando)return;
    setBaixando(true);
    try{
      const {gerarRelatorioProducao}=await import("../relatorioProducao.js");
      // Carregou: a aba está com o código da publicação atual.
      try{ sessionStorage.removeItem("recarga_chunk"); }catch{}
      const blob=await gerarRelatorioProducao({
        ag, modo, ini, fim,
        unidadeLabel: unidade==="geral" ? "Geral (todas as unidades)"
                                        : (UNITS.find(u=>u.id===unidade)?.label||unidade),
        usuario: sess.perfil?.nome||sess.perfil?.email||"",
      });
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=`producao_${modo}_${ini}_a_${fim}.xlsx`;
      a.click();
      // revoga no próximo tick: revogar antes do clique ser processado
      // deixa o download pela metade em alguns navegadores
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){
      const msg=String(e?.message||e);
      /* ABA ABERTA DE ANTES DE UMA PUBLICAÇÃO.

         O gerador do Excel é carregado só no clique, e cada publicação
         renomeia os arquivos (`relatorioProducao-C-zdut1v.js`). Então a
         aba que ficou aberta desde ontem pede um nome que não existe
         mais, e o clique falha com "Failed to fetch dynamically
         imported module" — nada a ver com permissão nem com o Supabase.
         Aconteceu em 23/11/2026, depois das publicações de quinta.

         Recarregar resolve, porque a página nova aponta para os nomes
         novos. O `sessionStorage` existe para não entrar em laço: se já
         recarregou uma vez e continua falhando, a causa é outra e a
         mensagem passa a dizer isso. */
      if(/dynamically imported module|importing a module script failed|error loading dynamically/i.test(msg)){
        let jaTentou=false;
        try{ jaTentou=sessionStorage.getItem("recarga_chunk")==="1"; }catch{}
        if(!jaTentou){
          try{ sessionStorage.setItem("recarga_chunk","1"); }catch{}
          setErro("O site foi atualizado desde que esta aba abriu. Recarregando…");
          setTimeout(()=>location.reload(),700);
          return;   // não tira o "baixando": a página vai embora
        }
        setErro("O site foi atualizado e a aba continua com a versão antiga. "
              + "Feche a aba e abra de novo, ou aperte Ctrl+Shift+R.");
      } else {
        setErro("Não consegui montar o Excel: "+msg);
      }
    }
    setBaixando(false);
  };

  const presets=[
    {rot:"Hoje",     ini:fmtISO(new Date()),fim:fmtISO(new Date())},
    {rot:"7 dias",   ini:diasAtras(6),      fim:fmtISO(new Date())},
    {rot:"30 dias",  ini:diasAtras(29),     fim:fmtISO(new Date())},
    {rot:"Mês atual",ini:fmtISO(new Date(new Date().getFullYear(),new Date().getMonth(),1)),fim:fmtISO(new Date())},
  ];
  const ativoPreset=p=>p.ini===ini&&p.fim===fim;

  const btn=(on)=>({padding:"5px 12px",borderRadius:7,fontSize:12,fontWeight:700,cursor:"pointer",
    border:on?"1px solid rgba(59,130,246,0.4)":`1px solid ${C.border}`,
    background:on?C.accentBg:"transparent",color:on?C.accent:C.textMuted,transition:"all 0.15s"});

  const maxEq=ag?.equipes[0]?.total||0;
  const maxTp=tiposFiltrados[0]?.qtd||0;
  const nDias=ag?.dias.length||0;
  const rotuloTipo=modo==="tss"?"TSS":"TSE";

  return <div style={{animation:"fadeIn 0.35s ease"}}>

    {/* barra superior */}
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap",
      padding:"10px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:"rgba(139,92,246,0.1)",color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.25)",fontWeight:700}}>🔒 restrito</span>
        <span style={{fontSize:12,color:C.textDim}}>{sess.perfil?.nome||sess.perfil?.email}</span>
      </div>
      <div style={{display:"flex",gap:8}}>
        {/* Tela própria, e não mais filtros aqui, para a aba não passar
            a ter duas contas de executados com nomes parecidos. O
            painel de equipes abaixo fica exatamente como está. Ver a
            nota no PeriodoModal. */}
        <button data-replay-abrir onClick={()=>setVerReplay(true)}
          title="O dia passando no mapa: cada baixa na hora em que foi dada, e as equipes que mais executaram"
          style={{...btn(false)}}>
          ▶ Replay do dia
        </button>
        <button data-fechamento-abrir onClick={()=>setVerFechamento(true)}
          title="O dia resumido numa imagem, para colar no grupo: carteira, o que entrou e saiu, e as equipes"
          style={{...btn(false)}}>
          🧾 Fechamento do dia
        </button>
        {temAbertos&&<button onClick={()=>setVerAbertos(true)}
          title="Quantos foram abertos e quantos foram executados no período, pelas famílias que escolher"
          style={{...btn(false)}}>
          📋 Relatório do período
        </button>}
        <button onClick={baixarExcel} disabled={baixando||!ag?.total}
          title="Relatório formatado, com resumo, equipes, serviços, o cruzamento e o por dia"
          style={{...btn(false),color:C.green,border:`1px solid ${C.greenBorder}`,
            cursor:baixando?"wait":"pointer",opacity:(!ag?.total)?0.45:1}}>
          {baixando?"Montando…":"⬇ Excel"}
        </button>
        <button onClick={onLogout} style={btn(false)}>Sair</button>
      </div>
    </div>

    {verAbertos&&<PeriodoModal sess={sess} iniPadrao={ini} fimPadrao={fim} unidade={unidade}
      onFechar={()=>setVerAbertos(false)}/>}
    {verReplay&&<ReplayModal serie={producaoSerie} unidade={unidade} onFechar={()=>setVerReplay(false)}/>}
    {verFechamento&&<FechamentoModal sess={sess} foto={saldoSerie} serie={producaoSerie} serieVeio={!!producaoSerie}
      unidade={unidade} onFechar={()=>setVerFechamento(false)}/>}

    {/* O MESMO componente do gráfico da aba Pendente, com uma coluna a
        mais — não uma cópia. Regra copiada é regra que diverge, e este
        projeto já pagou por isso mais de uma vez. A coluna nova nasce
        da prop `execucaoSerie`, que só esta aba passa; a Pendente
        continua exatamente como estava.

        Ele traz os próprios filtros de período e família, separados
        dos filtros de Produção logo abaixo — são duas perguntas
        diferentes na mesma tela. */}
    {saldoSerie&&saldoSerie.length>0&&<HistoricoChart historico={saldoSerie} entradaSerie={entradaSerie} execucaoSerie={execucaoSerie} movimentoSerie={movimentoSerie} producaoSerie={producaoSerie} serieFalha={producaoSerie?.length?null:serieFalha} aoReler={()=>setRelerSerie(n=>n+1)} sess={sess} activeUnit={activeUnit}/>}

    {/* filtros */}
    <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"12px 16px",marginBottom:14,display:"flex",flexDirection:"column",gap:10}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Período</span>
        {presets.map(p=><button key={p.rot} onClick={()=>{setIni(p.ini);setFim(p.fim);}} style={btn(ativoPreset(p))}>{p.rot}</button>)}
        <span style={{width:1,height:18,background:C.border,margin:"0 2px"}}/>
        <input type="date" value={ini} max={fim} onChange={e=>setIni(e.target.value)} style={dateInputStyle}/>
        <span style={{color:C.textDim,fontSize:12}}>até</span>
        <input type="date" value={fim} min={ini} onChange={e=>setFim(e.target.value)} style={dateInputStyle}/>
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Serviço</span>
        <button onClick={()=>setModo("tss")} style={btn(modo==="tss")} title="TSS — serviço que foi solicitado na abertura da OS">TSS · solicitado</button>
        <button onClick={()=>setModo("tse")} style={btn(modo==="tse")} title="TSE — serviço que a equipe efetivamente executou">TSE · executado</button>
        <span style={{width:1,height:18,background:C.border,margin:"0 2px"}}/>
        {UNITS.map(u=><button key={u.id} onClick={()=>setUnidade(u.id)} style={btn(unidade===u.id)}>{u.icon} {u.label}</button>)}
      </div>
    </div>

    {/* A mensagem é a do próprio erro: antes vinha com "Não consegui ler
        a produção:" grudado na frente de TODOS, então uma falha ao
        montar o Excel aparecia como erro de leitura. E a dica de
        permissão aparecia sempre, mandando procurar no lugar errado
        quem tinha outro problema — foi o que aconteceu em 23/11/2026,
        com um erro que era de código velho em cache. Agora ela só
        aparece quando a mensagem é mesmo de permissão. */}
    {erro&&<div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,padding:"12px 16px",marginBottom:14,fontSize:12,color:C.red,lineHeight:1.5}}>
      {erro}
      {/permiss|permission|denied|401|403|policy|row-level/i.test(erro)&&
        <div style={{color:C.textMuted,marginTop:6}}>Falta rodar a etapa 1 de <code>sql/producao.sql</code> ou marcar <code>pode_producao = true</code> no seu perfil.</div>}
    </div>}

    {loading&&<div style={{textAlign:"center",padding:"40px 0",color:C.textDim,fontSize:13}}>Carregando produção…</div>}

    {!loading&&ag&&<>
      {/* cartões */}
      <div style={{display:"flex",gap:12,marginBottom:14,flexWrap:"wrap"}}>
        <SummaryCard label="Execuções"        value={ag.total}                                   color={C.green}  icon="✅"/>
        <SummaryCard label="Equipes"          value={ag.equipes.length}                          color="#8b5cf6"  icon="👷"/>
        <SummaryCard label={`Tipos de ${rotuloTipo}`} value={ag.nTiposGeral}                     color={C.accent} icon="🔧"/>
        <SummaryCard label="Média por dia"    value={nDias?Math.round(ag.total/nDias):0}          color={C.amber}  icon="📅"/>
        {foraFiltrada&&!foraFiltrada.semBase&&<SummaryCard label="Fora da carteira"
          value={foraFiltrada.linhas.length}
          color="#06b6d4" icon="👻" onClick={()=>setVerFora(v=>!v)}/>}
      </div>

      {/* O grupo que explica por que este painel e o gráfico lá de cima
          não batem — e que até agora não aparecia em lugar nenhum. */}
      {foraFiltrada&&foraFiltrada.soHoje&&<div style={{marginBottom:14,padding:"10px 16px",
        background:C.card,borderRadius:12,fontSize:12.5,
        border:`1px solid ${C.border}`,color:C.textDim}}>
        O que ficou fora da carteira hoje só dá para dizer depois das 17h, quando a foto da
        carteira é tirada. Não é falha — as execuções do painel abaixo estão inteiras.
      </div>}
      {foraFiltrada&&foraFiltrada.semBase&&!foraFiltrada.soHoje&&<div style={{marginBottom:14,padding:"10px 16px",
        background:"rgba(245,158,11,0.07)",borderRadius:12,fontSize:12.5,
        border:`1px solid ${C.border}`,color:C.amber}}>
        ⚠ Não dá para dizer o que ficou fora da carteira neste período: não existe foto da
        carteira em nenhum dia dele. As execuções do painel abaixo estão inteiras — é só a
        comparação com a carteira que não tem base.
      </div>}

      {foraFiltrada&&!foraFiltrada.semBase&&<div style={{marginBottom:14,background:C.card,borderRadius:12,
        border:`1px solid ${C.border}`,overflow:"hidden"}}>
        <div onClick={()=>setVerFora(v=>!v)} style={{padding:"10px 16px",cursor:"pointer",
          display:"flex",alignItems:"center",gap:8,fontSize:12.5,color:C.textMuted}}>
          <span style={{color:"#06b6d4",fontWeight:800}}>{foraFiltrada.linhas.length}</span>
          <span>das {ag.total} execuções nunca passaram pela carteira — abriram e foram baixadas
            entre duas fotos, então a equipe trabalhou e a carteira não chegou a vê-las.</span>
          <span style={{marginLeft:"auto",color:C.textDim,whiteSpace:"nowrap"}}>
            {verFora?"esconder ▲":"ver a lista ▼"}</span>
        </div>
        {foraFiltrada.semFoto.length>0&&<div style={{padding:"9px 16px",fontSize:12,
          borderTop:`1px solid ${C.border}`,background:"rgba(245,158,11,0.07)",color:C.amber}}>
          {/* A lista é cortada em 5 porque um período que começa antes
              das fotos traz o mês inteiro aqui, e trinta datas em fila
              não se leem. E o texto diz o FATO (não há foto), não a
              causa: pode ser o robô que não rodou ou período anterior
              às fotos, e o cartão não tem como saber qual. */}
          ⚠ {foraFiltrada.semFoto.length===1?"O dia":`${foraFiltrada.semFoto.length} dias`}{" "}
          {foraFiltrada.semFoto.slice(0,5).map(d=>d.slice(8,10)+"/"+d.slice(5,7)).join(", ")}
          {foraFiltrada.semFoto.length>5?` e mais ${foraFiltrada.semFoto.length-5}`:""}{" "}
          {foraFiltrada.semFoto.length===1?"ficou":"ficaram"} de fora desta conta: não existe foto
          da carteira{foraFiltrada.semFoto.length===1?" nesse dia":" nesses dias"} — o robô não
          rodou, ou o período começa antes de a carteira ser fotografada. Sem a foto, toda execução
          pareceria estar fora da carteira. A produção do painel acima continua inteira.
        </div>}
        {foraFiltrada.hojeAguardando&&<div style={{padding:"9px 16px",fontSize:12,
          borderTop:`1px solid ${C.border}`,color:C.textDim}}>
          Hoje ainda não entra nesta conta: a foto da carteira é tirada a partir das 17h, e é
          com ela que dá para dizer o que ficou fora. Não é falha.
        </div>}
        {verFora&&<div style={{borderTop:`1px solid ${C.border}`,maxHeight:360,overflowY:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
            <thead><tr>{["Dia","OS","Serviço solicitado","Executado","Equipe","Família"].map(h=>
              <th key={h} style={{position:"sticky",top:0,background:C.cardAlt,textAlign:"left",
                padding:"7px 12px",color:C.textDim,fontSize:10.5,letterSpacing:"0.08em",
                textTransform:"uppercase",borderBottom:`1px solid ${C.border}`}}>{h}</th>)}</tr></thead>
            <tbody>{foraFiltrada.linhas.slice(0,400).map((r,i)=>
              <tr key={i}>
                <td style={tdFora}>{String(r.dia||"").slice(8,10)}/{String(r.dia||"").slice(5,7)}</td>
                <td style={{...tdFora,fontFamily:FONTE_NUM}}>{r.numero_os}</td>
                <td style={tdFora}>{r.tss}</td>
                <td style={tdFora}>{r.tse}</td>
                <td style={tdFora}>{r.equipe}</td>
                <td style={tdFora}>{r.familia}</td>
              </tr>)}</tbody>
          </table>
          {foraFiltrada.linhas.length>400&&<div style={{padding:"8px 12px",fontSize:11.5,color:C.textDim}}>
            mostrando as 400 primeiras de {foraFiltrada.linhas.length}.</div>}
        </div>}
      </div>}

      {ag.total===0&&<div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"40px 20px",textAlign:"center",color:C.textDim,fontSize:13}}>
        Nenhuma execução nesse período{unidade!=="geral"?" para esta unidade":""}.
      </div>}

      {ag.total>0&&<>
        <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder={`buscar equipe ou ${rotuloTipo}…`}
          style={{width:"100%",boxSizing:"border-box",padding:"9px 14px",borderRadius:10,fontSize:13,marginBottom:14,
            border:`1px solid ${C.border}`,background:C.card,color:C.text,outline:"none"}}/>

        <div style={{display:"flex",gap:14,alignItems:"flex-start",flexWrap:"wrap"}}>

          {/* equipes */}
          <div style={{flex:"1 1 320px",minWidth:300,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
            <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{fontSize:12,fontWeight:800,color:C.text}}>Equipes ({equipesFiltradas.length})</span>
              {equipeSel&&<button onClick={()=>setEquipeSel(null)} style={{...btn(false),padding:"3px 10px",fontSize:11}}>limpar seleção</button>}
            </div>
            <div style={{maxHeight:520,overflowY:"auto"}}>
              {equipesFiltradas.map((e,i)=>{
                const on=equipeSel===e.equipe;
                return <div key={e.equipe} onClick={()=>setEquipeSel(on?null:e.equipe)}
                  style={{padding:"9px 16px",cursor:"pointer",borderBottom:`1px solid ${C.border}`,
                    background:on?C.accentBg:(i%2?"rgba(15,23,42,0.35)":"transparent"),
                    borderLeft:on?`3px solid ${C.accent}`:"3px solid transparent",transition:"background 0.12s"}}
                  onMouseEnter={ev=>{if(!on)ev.currentTarget.style.background=C.rowHover;}}
                  onMouseLeave={ev=>{if(!on)ev.currentTarget.style.background=i%2?"rgba(15,23,42,0.35)":"transparent";}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,marginBottom:5}}>
                    <span style={{fontSize:12,fontWeight:600,color:on?C.accent:"#8b5cf6",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{e.equipe}</span>
                    <span style={{fontSize:13,fontWeight:800,color:C.text,fontVariantNumeric:"tabular-nums"}}>{e.total.toLocaleString("pt-BR")}</span>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <BarraProp valor={e.total} max={maxEq} cor="linear-gradient(90deg,#8b5cf6,#a78bfa)"/>
                    <span style={{fontSize:10,color:C.textDim,minWidth:56,textAlign:"right",whiteSpace:"nowrap"}}>{e.tipos.size} {rotuloTipo}</span>
                  </div>
                </div>;
              })}
              {equipesFiltradas.length===0&&<div style={{padding:"24px 16px",textAlign:"center",color:C.textDim,fontSize:12}}>nenhuma equipe com esse nome</div>}
            </div>
          </div>

          {/* tipos de serviço */}
          <div style={{flex:"1 1 380px",minWidth:320,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
            <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`}}>
              <div style={{fontSize:12,fontWeight:800,color:C.text}}>
                {equipeSel?<>{rotuloTipo} de <span style={{color:"#8b5cf6"}}>{equipeSel}</span></>:`${rotuloTipo} — todas as equipes`}
              </div>
              <div style={{fontSize:11,color:C.textDim,marginTop:2}}>
                {ag.totalRecorte.toLocaleString("pt-BR")} execuções · {tiposFiltrados.length} tipos
              </div>
            </div>
            <div style={{maxHeight:520,overflowY:"auto"}}>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <tbody>
                  {tiposFiltrados.map((t,i)=>
                    <tr key={t.tipo} style={{background:i%2?"rgba(15,23,42,0.35)":"transparent"}}>
                      <td style={{padding:"8px 16px",fontSize:12,color:C.text,borderBottom:`1px solid ${C.border}`,lineHeight:1.35}}>
                        {t.tipo}
                        <div style={{marginTop:5,display:"flex",alignItems:"center",gap:8}}>
                          <BarraProp valor={t.qtd} max={maxTp} cor={`linear-gradient(90deg,${C.accent},#60a5fa)`}/>
                          <span style={{fontSize:10,color:C.textDim,minWidth:38,textAlign:"right"}}>
                            {ag.totalRecorte?((t.qtd/ag.totalRecorte)*100).toFixed(1):0}%
                          </span>
                        </div>
                      </td>
                      <td style={{padding:"8px 16px",fontSize:14,fontWeight:800,color:C.green,textAlign:"right",verticalAlign:"top",
                        borderBottom:`1px solid ${C.border}`,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{t.qtd.toLocaleString("pt-BR")}</td>
                    </tr>)}
                  {tiposFiltrados.length===0&&<tr><td style={{padding:"24px 16px",textAlign:"center",color:C.textDim,fontSize:12}}>nada aqui</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* por dia */}
        {ag.dias.length>1&&<div style={{marginTop:14,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"12px 16px"}}>
          <div style={{fontSize:12,fontWeight:800,color:C.text,marginBottom:10}}>Execuções por dia</div>
          <div style={{display:"flex",alignItems:"flex-end",gap:3,height:80}}>
            {ag.dias.map(d=>{
              const mx=Math.max(...ag.dias.map(x=>x.qtd))||1;
              return <div key={d.dia} title={`${fmtDiaFull(d.dia)} — ${d.qtd} execuções`}
                style={{flex:1,minWidth:4,height:`${Math.max((d.qtd/mx)*100,2)}%`,borderRadius:"3px 3px 0 0",
                  background:`linear-gradient(180deg,${C.accent},rgba(59,130,246,0.25))`,cursor:"default"}}/>;
            })}
          </div>
          <div style={{display:"flex",justifyContent:"space-between",marginTop:6,fontSize:10,color:C.textDim}}>
            <span>{fmtDiaShort(ag.dias[0].dia)}</span><span>{fmtDiaShort(ag.dias[ag.dias.length-1].dia)}</span>
          </div>
        </div>}

        <div style={{marginTop:12,fontSize:11,color:C.textDim,lineHeight:1.6}}>
          Contagem de execuções confirmadas (Relatório de Dados Operacionais), não de OS distintas —
          uma OS que gera duas etapas conta duas vezes, que é como a equipe é medida.
          {" "}<strong style={{color:C.textMuted}}>TSS</strong> é o serviço solicitado na abertura;
          {" "}<strong style={{color:C.textMuted}}>TSE</strong> é o que foi feito. Eles divergem na maioria das linhas.
        </div>
      </>}
    </>}
  </div>;
}
