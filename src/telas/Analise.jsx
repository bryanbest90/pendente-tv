/* ════════════════════════════════════════════════════════════
   Analise.jsx — a aba Análise (julgar as fotos das valas).
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { SUPABASE_URL, authHeaders } from "../supabase.js";
import {
  fetch, FONTE_NUM, numStyle, norm, FRENTE_ORDER, C, tokenFresco, idDaSessao, fmtDiaFull,
  fetchCanteiros, TIPOS_ORD, salvarEquipe, fmtISO, lerAteOFim
} from "../nucleo.jsx";


/* ══════════════════════════════════════════════════════════
   ABA IDG — o índice da Sabesp, calculado por nós

   O IDG é a média de três frentes: ISAPa (água), ISAPe (esgoto) e
   ISAPr (reposição). Cada uma é `dentro / (dentro + fora)`, com o
   expurgo fora das duas pontas. Média SIMPLES, não ponderada por
   volume: o ISAPr pesa igual ao ISAPa apesar de ter cinco vezes
   menos serviços. Foi a única forma que reproduziu o número deles.

   A conta inteira foi decifrada da planilha ISAP e conferida linha
   a linha — 1.256 vereditos iguais em 1.259. O caminho está no
   ANALISE_IDG_ISAP.md; aqui a view v_idg já entrega mastigado.

   O QUE ESTA TELA FAZ QUE A PLANILHA DELES NÃO FAZ: mostra a dívida
   da carteira. Serviço aberto que já passou do prazo é um "fora"
   contratado — ele vai entrar no índice no dia em que for baixado,
   faça o que fizer. Esse número não existe no relatório da Sabesp
   porque lá só entra o que já fechou.
   ══════════════════════════════════════════════════════════ */
/* ============================================================
   ANÁLISE DAS FOTOS DAS VALAS   (aba restrita — perfis.pode_analise)

   A pessoa escolhe um dia passado e as equipes, o robô vai ao
   GEOCALL buscar as fotos daquelas equipes, e aqui ela julga uma a
   uma. Quem julga é gente; nada aqui é automático.

   POR QUE PELA EQUIPE, E NÃO PELA FRENTE: uma equipe de vazamento
   às vezes baixa um cavalete ou uma reposição. O que a gente quer
   olhar é o que a EQUIPE fez no dia, qualquer que seja a família —
   então a frente não entra nesta conta. (Bryan, 24/11/2026)

   POR QUE O DIA TEM DE SER PASSADO: a equipe ainda está em campo
   hoje; julgar meio serviço é reprovar quem não terminou. A trava
   está no banco também (CHECK dia < CURRENT_DATE), porque esconder
   o botão não protegeria a tabela que a chave do navegador alcança.

   AS FOTOS SÃO PRIVADAS. O bucket é privado e a imagem só chega ao
   navegador por URL assinada, pedida com o token da sessão — mesmo
   motivo de a Produção buscar a série com o token e não com a chave
   anônima do bundle.
   ============================================================ */

/* O que conta como etapa de REPOSIÇÃO. Não é chute: saiu de contar
   as 164 etapas das 36 OS de pavimento de 19/11/2026. As famílias
   que apareceram foram REPOSIÇÃO DE (ASFALTO, CAPA ASFALTICA, PA
   CIMENTADO, CONCRETO, BLOQUETE, SARJETA, GUIA), RECOMPOSTA
   SINALIZAÇÃO VIARIA e FRESADO E RECAPEADO PAVIMENTO. O sufixo
   " INV" é a mesma etapa invertida e entra junto. */
const REPOSICAO_TSE=/REPOSI|RECOMPOST|FRESAD|RECAPEAD/i;

const VEREDITOS=[
  {id:"CONFORME",      label:"Conforme",          cor:"green", dica:"recorte com costura — serra"},
  {id:"NAO_CONFORME",  label:"Não conforme",      cor:"red",   dica:"sem costura — marreta/rompedor"},
  {id:"NAO_DA_PARA_JULGAR",label:"Não dá p/ julgar",cor:"amber",dica:"escura, de longe, sem a borda"},
  {id:"NAO_SERVE",     label:"Não serve",         cor:"muted", dica:"antes do serviço, meio de obra, outra coisa"},
];

async function fetchEquipesDoDia(tok,dia){
  // Sai da mesma view da aba Produção. É instantâneo e não depende do
  // robô: a equipe aparece aqui no momento em que a baixa existe.
  const res=await fetch(SUPABASE_URL+`/rest/v1/v_producao_detalhe?dia=eq.${dia}`+
    `&select=equipe,qtd,os_distintas&order=equipe.asc`,{headers:authHeaders(tok)});
  if(!res.ok) throw new Error("Não consegui ler as equipes do dia ("+res.status+")");
  const j=await res.json();
  const m=new Map();
  for(const r of j){
    const e=m.get(r.equipe)||{equipe:r.equipe,qtd:0,os:0};
    e.qtd+=Number(r.qtd)||0; e.os+=Number(r.os_distintas)||0; m.set(r.equipe,e);
  }
  return [...m.values()].sort((a,b)=>b.qtd-a.qtd);
}

async function fetchPedidos(tok){
  /* `tipo=eq.dia` para o pedido de CONVIAS não aparecer aqui. Sem o
     filtro ele vinha como um cartão SEM título, sem data e sem equipe
     — porque `dia` agora é nulo — e ainda ocupava uma das 40 vagas da
     lista, empurrando pedido de verdade para fora. (03/12/2026) */
  const res=await fetch(SUPABASE_URL+"/rest/v1/analise_pedido?select=*&tipo=eq.dia&order=pedido_em.desc&limit=40",
    {headers:authHeaders(tok)});
  if(!res.ok) throw new Error("Não consegui ler os pedidos ("+res.status+")");
  return res.json();
}

/* Quanto de cada pedido já foi julgado — uma linha por pedido, da
   `v_analise_andamento` (sql/analise_andamento.sql). A conta é no
   banco porque fazê-la aqui exigiria baixar fotos e vereditos de
   TODOS os pedidos da lista só para desenhar uma caixinha, e a lista
   recarrega de 20 em 20 segundos enquanto há coleta andando.

   View que ainda não existe devolve `null`, e quem chama avisa na
   tela — plano B calado já escondeu defeito por quatro dias aqui. */
async function fetchAndamento(tok){
  const res=await fetch(SUPABASE_URL+
    "/rest/v1/v_analise_andamento?select=pedido_id,fotos,julgadas,ultimo_julgado_em&order=pedido_id.asc&limit=500",
    {headers:authHeaders(tok)});
  if(!res.ok) return null;
  const m={};for(const r of await res.json())m[r.pedido_id]=r;return m;
}

async function criarPedido(tok,dia,equipes,uid,nome){
  /* O nome vai junto, no momento do pedido. Buscar depois pelo uuid
     daria o nome de hoje; o que interessa é quem pediu naquele dia. */
  const res=await fetch(SUPABASE_URL+"/rest/v1/analise_pedido",
    {method:"POST",headers:{...authHeaders(tok),"Prefer":"return=representation"},
     body:JSON.stringify({dia,equipes,pedido_por:uid,pedido_por_nome:nome||null})});
  const t=await res.text();
  if(!res.ok){
    // 23505 = esse dia com essas equipes já está na fila.
    if(t.includes("23505")) throw new Error("Esse mesmo dia com essas mesmas equipes já está na fila.");
    if(t.includes("dia_passado")) throw new Error("O dia tem de ser anterior a hoje.");
    throw new Error("Não consegui criar o pedido: "+t.slice(0,140));
  }
  return JSON.parse(t)[0];
}

/* APAGAR UM PEDIDO pela tela. Tira as imagens do bucket ANTES da
   linha: apagando a linha primeiro, os caminhos somem junto (o
   CASCADE leva a analise_foto) e os arquivos ficam órfãos no bucket,
   ocupando espaço que ninguém mais sabe de quem é.
   Quem pode isso é decidido no banco, não aqui. */
/* DEVOLVE O PEDIDO PARA A FILA. O robô pega o mais antigo que esteja
   em "na_fila", então isto é tudo que uma segunda tentativa precisa.

   Não apaga o que já veio: ele pula as OS que já têm foto e continua
   de onde parou — num pedido de 60 OS que morreu na 50ª, a segunda
   tentativa faz 10, não 60. Por isso o botão aparece também quando a
   falha deixou fotos para trás. */
async function reenfileirarPedido(tok,pedidoId){
  const r=await fetch(SUPABASE_URL+`/rest/v1/analise_pedido?id=eq.${pedidoId}`,
    {method:"PATCH",headers:{...authHeaders(tok),"Prefer":"return=representation"},
     body:JSON.stringify({estado:"na_fila",erro:null,comecou_em:null})});
  if(!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0,160)}`);
  /* LISTA VAZIA AQUI NÃO É SUCESSO. Um UPDATE que o RLS esconde não
     dá erro: o PostgREST responde 200 e devolve `[]`, porque para ele
     "nenhuma linha visível mudou" é um resultado normal. Foi
     exatamente o que aconteceu em 01/12/2026 — a tabela não tinha
     política de UPDATE, o botão voltava na hora e nada acontecia, sem
     uma mensagem sequer. */
  const linhas=await r.json();
  if(!linhas.length) throw new Error(
    "O pedido não voltou para a fila: o banco não deixou alterar. "
    +"Falta rodar o sql/analise_retentar.sql no Supabase.");
  return linhas[0];
}

async function apagarPedido(tok,pedidoId){
  const r=await fetch(SUPABASE_URL+`/rest/v1/analise_foto?pedido_id=eq.${pedidoId}`+
    `&select=caminho,caminho_min`,{headers:authHeaders(tok)});
  const chaves=[];
  if(r.ok) for(const f of await r.json()){
    if(f.caminho)chaves.push(f.caminho);
    if(f.caminho_min)chaves.push(f.caminho_min);
  }
  for(let i=0;i<chaves.length;i+=100){
    await fetch(SUPABASE_URL+"/storage/v1/object/analise-fotos",
      {method:"DELETE",headers:authHeaders(tok),
       body:JSON.stringify({prefixes:chaves.slice(i,i+100)})}).catch(()=>{});
  }
  const d=await fetch(SUPABASE_URL+`/rest/v1/analise_pedido?id=eq.${pedidoId}`,
    {method:"DELETE",headers:authHeaders(tok)});
  if(!d.ok) throw new Error("não consegui apagar: "+(await d.text()).slice(0,140));
  return chaves.length;
}

/* As equipes e a frente de cada uma saem da tabela `equipe`, a mesma
   que o Sugerir usa. Agrupar por frente aqui com uma regra própria
   seria uma segunda definição de "equipe de vazamento" para divergir
   da primeira. */
/* A FRENTE DE QUEM DEU A BAIXA.

   Esta tela lista a PESSOA (`execucao.equipe` — "JOSUE RODRIGUES DE
   SOUSA") e o cadastro de frentes é por TURMA (`equipe.nome` —
   "SAN INT - VAZAMENTO - JOSUE RODRIGUES"). Até 01/12/2026 isto lia a
   tabela `equipe` direto e cruzava um nome com o outro: das 20
   equipes de 01/11, ZERO casavam, e a tela inteira caía em
   "sem frente".

   Casar por semelhança de nome está fora de questão — medido nos
   pares de verdade, "AILSON DA SILVA ARAUJO" lidera a turma
   "SAN INT - VAZAMENTO - GUSTAVO" e "FERNANDA DE SOUZA INACIO" a
   "SAN INT-PROG - TIAGO ALVES (PROVISORIO)". A ponte verdadeira está
   no Resumo do Dia, que grava turma e líder na mesma linha, e é ela
   que as views do `sql/frente_das_equipes.sql` fazem.

   Pede as duas: a do DIA (a turma em que a pessoa estava naquele dia)
   e a de sempre, para o dia em que o Resumo do Dia falhou. */
async function fetchFrentesDasEquipes(tok,dia){
  const h=authHeaders(tok);
  const cols="lider,turma,frente,cadastrada";
  const [rg,rd]=await Promise.all([
    fetch(SUPABASE_URL+`/rest/v1/v_lider_frente?select=${cols}&limit=1000`,{headers:h}),
    dia?fetch(SUPABASE_URL+`/rest/v1/v_lider_frente_dia?dia=eq.${dia}&select=${cols}&limit=1000`,
      {headers:h}):Promise.resolve(null),
  ]);
  if(!rg.ok) return null;   // view ainda não criada: quem chama avisa na tela
  const m={};
  const põe=(x,doDia)=>{m[x.lider]={turma:x.turma,frente:x.frente,cadastrada:!!x.cadastrada,doDia};};
  for(const x of await rg.json()) põe(x,false);
  if(rd&&rd.ok) for(const x of await rd.json()) põe(x,true);
  return m;
}

async function fetchFotos(tok,pedidoId){
  const out=[];let from=0;const ps=1000;
  while(true){
    // order único (id) junto com Range — sem isso o PostgREST repete e
    // omite linhas entre uma página e outra.
    const res=await fetch(SUPABASE_URL+`/rest/v1/analise_foto?pedido_id=eq.${pedidoId}`+
      `&select=*&order=numero_os.asc,tse.asc,arquivo.asc,id.asc`,
      {headers:{...authHeaders(tok),"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) throw new Error("Não consegui ler as fotos ("+res.status+")");
    const d=await res.json();
    if(!d?.length)break;
    out.push(...d);
    if(d.length<ps)break;
    from+=ps;
  }
  return out;
}

async function fetchVereditos(tok,pedidoId){
  // Lido até o fim: o veredito é uma linha por FOTO e por PESSOA. Um
  // pedido de 863 fotos julgado por duas pessoas tem 1.726 linhas, e
  // sem paginar o PostgREST devolvia as primeiras mil com cara de
  // resposta inteira — as fotos do fim apareciam como não julgadas.
  return lerAteOFim(SUPABASE_URL+`/rest/v1/analise_veredito?select=*,analise_foto!inner(pedido_id)`+
    `&analise_foto.pedido_id=eq.${pedidoId}&order=id.asc`,authHeaders(tok));
}

/* As URLs assinadas vêm em lote: uma chamada para cada 200 fotos, em
   vez de 863 chamadas. Valem 8 horas — o suficiente para uma sessão
   de análise sem a imagem morrer no meio. */
async function assinarFotos(tok,caminhos,segundos=8*3600){
  const mapa={};
  for(let i=0;i<caminhos.length;i+=200){
    const lote=caminhos.slice(i,i+200);
    const res=await fetch(SUPABASE_URL+"/storage/v1/object/sign/analise-fotos",
      {method:"POST",headers:authHeaders(tok),
       body:JSON.stringify({expiresIn:segundos,paths:lote})});
    if(!res.ok) throw new Error("Não consegui abrir as fotos ("+res.status+")");
    for(const r of await res.json()){
      if(r.signedURL) mapa[r.path]=SUPABASE_URL+"/storage/v1"+r.signedURL;
    }
  }
  return mapa;
}

/* O GABARITO PARA O TESTE DA IA (14/12/2026).
   "Já julguei mais de mil fotos... conseguimos fazer testes para ver
    o que a IA diria das que eu já julguei?"            (Bryan)

   Devolve um arquivo pequeno com TUDO o que a pessoa logada julgou:
   o veredito dela, a superfície, o piso, a observação, de qual OS e
   etapa é a foto — e um LINK TEMPORÁRIO para a foto original, que
   vale dois dias. É por esse link que as fotos chegam a quem vai
   rodar o teste, sem ninguém ter de baixar e juntar mil arquivos.

   O link dá a foto a quem o tiver, sem login, até vencer. Por isso o
   arquivo é para ser entregue a quem vai fazer o teste e não
   espalhado — e por isso vence em dois dias, não em um mês.

   Só o que EU julguei: duas pessoas podem discordar na mesma foto, e
   gabarito misturado mediria a IA contra uma régua que muda. */
async function exportarJulgadas(sess){
  const tok=sess.access_token, uid=idDaSessao(sess);
  if(!uid) throw new Error("Não achei a sua conta na sessão. Saia e entre de novo.");
  const linhas=await lerAteOFim(SUPABASE_URL+"/rest/v1/analise_veredito?select=id,foto_id,veredito,superficie,piso_especial,observacao,julgado_em,analise_foto!inner(*)"+
    `&julgado_por=eq.${uid}&order=id.asc`,authHeaders(tok));
  if(!linhas.length) return 0;
  const DOIS_DIAS=48*3600;
  const urls=await assinarFotos(tok,[...new Set(linhas.map(l=>l.analise_foto?.caminho).filter(Boolean))],DOIS_DIAS);
  const fotos=linhas.map(l=>{const f=l.analise_foto||{};return {
    foto_id:l.foto_id,veredito:l.veredito,superficie:l.superficie,piso_especial:l.piso_especial,
    observacao:l.observacao,julgado_em:l.julgado_em,
    pedido_id:f.pedido_id,numero_os:f.numero_os,tss:f.tss,tse:f.tse,equipe:f.equipe,
    data_execucao:f.data_execucao,arquivo:f.arquivo,tirada_em:f.tirada_em,origem:f.origem??null,bytes:f.bytes??null,
    url:urls[f.caminho]||null};});
  const pacote={feito_em:new Date().toISOString(),vence_em:new Date(Date.now()+DOIS_DIAS*1000).toISOString(),
    julgado_por:sess.perfil?.nome||sess.perfil?.email||uid,total:fotos.length,
    sem_link:fotos.filter(f=>!f.url).length,fotos};
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(pacote)],{type:"application/json"}));
  a.download=`julgadas_${fmtISO(new Date())}.json`;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  return fotos.length;
}

/* ── Frentes das equipes ──────────────────────────────────
   Tela à parte, aberta por um botão da aba Análise.

   POR QUE NÃO FICA NOS CARTÕES. Foi onde nasceu, e estava errado por
   duas razões que o Bryan apontou no mesmo dia (01/12/2026): o
   seletor espremia o nome da equipe, que é o que se precisa ler; e
   sugeria que a troca era daquele dia, quando a frente mora na TURMA
   e vale para todos os dias, para trás e para frente.

   Aqui ela também fica completa: a lista do dia mostra só quem baixou
   naquele dia, e esta mostra TODAS as turmas que já apareceram no
   Resumo do Dia — dá para arrumar as 12 que faltam de uma vez, em vez
   de esperar cada uma aparecer num dia.

   Não busca nada: recebe o mesmo mapa que a aba já carregou. */
function FrentesModal({frentes,canteiros,sess,onFechar,onMudou}){
  const [filtro,setFiltro]=useState("");
  const [trocando,setTrocando]=useState(null);
  const [criando,setCriando]=useState(null);    // {turma,frente}
  const [erro,setErro]=useState(null);
  const [feito,setFeito]=useState(null);        // {turma,de,para}

  const turmas=useMemo(()=>{
    const m=new Map();
    for(const [lider,i] of Object.entries(frentes||{})){
      if(!i?.turma) continue;
      if(!m.has(i.turma)) m.set(i.turma,{turma:i.turma,frente:i.frente,cadastrada:i.cadastrada,lideres:[]});
      m.get(i.turma).lideres.push(lider);
    }
    /* As que não estão no cadastro vêm primeiro: são as que exigem
       decisão, e as outras só estão aqui para conferência. */
    return [...m.values()].sort((a,b)=>
      Number(!!a.cadastrada)-Number(!!b.cadastrada)
      ||String(a.frente||"~").localeCompare(String(b.frente||"~"))
      ||a.turma.localeCompare(b.turma));
  },[frentes]);

  /* AS OPÇÕES SÃO A LISTA OFICIAL MAIS O QUE ESTÁ GRAVADO.
     A `TIPOS_ORD` não tem OUTROS — e OUTROS é o tipo de 15 das 59
     turmas, o mais comum de todos. Montando o seletor só com ela, a
     turma que é OUTROS apareceria como VAZAMENTO, que é a primeira
     opção: o seletor mentiria sobre o que está gravado, e em 25% dos
     casos. Isso apareceu desenhando a tela antes de subir. */
  const opcoes=useMemo(()=>{
    const s=new Set(TIPOS_ORD);
    for(const t of turmas) if(t.frente) s.add(t.frente);
    return [...s];
  },[turmas]);

  const norm=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase();
  const vistas=filtro.trim()
    ? turmas.filter(t=>norm(t.turma+" "+(t.frente||"")+" "+t.lideres.join(" ")).includes(norm(filtro)))
    : turmas;
  const faltando=turmas.filter(t=>!t.cadastrada).length;

  const trocar=async(t,nova_)=>{
    if(nova_===(t.frente||"")) return;
    if(!t.cadastrada){ setCriando({turma:t.turma,frente:nova_}); return; }
    setTrocando(t.turma); setErro(null);
    try{
      const r=await salvarEquipe(t.turma,{tipo:nova_,tipos:[nova_]},sess);
      if(!r) throw new Error(`A gravação não achou a turma "${t.turma}".`);
      setFeito({turma:t.turma,de:t.frente,para:nova_}); onMudou();
    }catch(e){ setErro(String(e.message||e)); }
    setTrocando(null);
  };

  /* A turma nasce INATIVA para o Itinerário: o que falta nela é o que
     o Sugerir usa (OS por dia, TSS bloqueadas), e entrar ativa com
     esses campos chutados encheria o Sugerir de equipe pela metade. */
  const criar=async(canteiro)=>{
    const c=criando; if(!c) return;
    setTrocando(c.turma); setErro(null);
    try{
      const cab=authHeaders(await tokenFresco(sess));
      const r=await fetch(SUPABASE_URL+"/rest/v1/equipe",
        {method:"POST",headers:{...cab,"Prefer":"return=representation"},
         body:JSON.stringify({nome:c.turma,tipo:c.frente,tipos:[c.frente],
           canteiro_id:canteiro,ativa:false,os_por_dia:0,
           tss_extra:[],tss_bloqueado:[],atualizado_em:new Date().toISOString()})});
      if(!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0,180)}`);
      setCriando(null); setFeito({turma:c.turma,de:null,para:c.frente}); onMudou();
    }catch(e){ setErro(String(e.message||e)); }
    setTrocando(null);
  };

  return <div onClick={onFechar} style={{position:"fixed",inset:0,zIndex:60,
    background:"rgba(2,6,16,0.72)",display:"flex",alignItems:"flex-start",
    justifyContent:"center",padding:"5vh 16px",overflowY:"auto"}}>
    <div onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:720,
      border:`1px solid ${C.border}`,borderRadius:14,background:C.card,padding:18}}>

      <div style={{display:"flex",alignItems:"baseline",gap:10,marginBottom:4,flexWrap:"wrap"}}>
        <span style={{fontSize:15,fontWeight:700}}>Frentes das equipes</span>
        <span style={{fontSize:12,color:C.textDim}}>{turmas.length} turmas</span>
        <button onClick={onFechar} style={{marginLeft:"auto",fontSize:13,color:C.textDim,
          background:"none",border:"none",cursor:"pointer"}}>fechar</button>
      </div>
      <div style={{fontSize:11.5,color:C.textDim,marginBottom:12}}>
        A frente é da turma e vale para <b>todos os dias</b>, para trás e para frente —
        arrumar aqui conserta a tela de qualquer dia. Mexe no mesmo cadastro do Itinerário.
      </div>

      {faltando>0&&<div style={{fontSize:12,color:C.amber,marginBottom:10}}>
        {faltando} turma(s) aparecem no Resumo do Dia mas não estão no cadastro de equipes.
      </div>}
      {erro&&<div style={{fontSize:12,color:C.red,marginBottom:10}}>{erro}</div>}

      <input value={filtro} onChange={e=>setFiltro(e.target.value)}
        placeholder="filtrar por turma, frente ou nome do líder…"
        style={{width:"100%",boxSizing:"border-box",marginBottom:12,padding:"8px 11px",
          borderRadius:9,border:`1px solid ${C.border}`,background:C.bg,color:C.text,fontSize:13}}/>

      {vistas.map(t=>
        <div key={t.turma} style={{padding:"9px 11px",borderRadius:9,marginBottom:7,
          border:`1px solid ${t.cadastrada?C.border:"rgba(245,158,11,0.4)"}`,
          background:C.bg,opacity:trocando===t.turma?0.5:1}}>
          <div style={{display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
            <span style={{flex:1,minWidth:160,fontSize:13,overflow:"hidden",
              textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.turma}</span>
            <select value={t.frente||""} disabled={trocando===t.turma}
              onChange={ev=>trocar(t,ev.target.value)}
              style={{fontSize:11.5,padding:"3px 6px",borderRadius:7,cursor:"pointer",
                border:`1px solid ${C.border}`,background:C.card,
                color:t.frente?C.text:C.amber}}>
              {!t.frente&&<option value="">sem frente</option>}
              {opcoes.map(x=><option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          {/* Quem lidera, para reconhecer a turma pelo nome de quem
              aparece na lista do dia — que é a pessoa, não a turma. */}
          <div style={{fontSize:10.5,color:C.textDim,marginTop:3,overflow:"hidden",
            textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
            {t.lideres.join(" · ")}
          </div>

          {criando?.turma===t.turma&&
            <div style={{marginTop:8,padding:"8px 10px",borderRadius:8,fontSize:12,
              border:`1px solid ${C.amber}`,background:C.card}}>
              <div style={{marginBottom:7}}>
                Não está no cadastro. Criar como <b>{criando.frente}</b>, em que canteiro?
              </div>
              <div style={{display:"flex",gap:7,alignItems:"center",flexWrap:"wrap"}}>
                {(canteiros?.length?canteiros:[{id:"INTERLAGOS",nome:"Interlagos"}]).map(c=>
                  <button key={c.id} disabled={!!trocando} onClick={()=>criar(c.id)}
                    style={{padding:"5px 11px",borderRadius:8,fontSize:12,fontWeight:700,
                      cursor:trocando?"wait":"pointer",border:"1px solid rgba(59,130,246,0.45)",
                      background:C.accentBg,color:C.accent}}>{c.nome||c.id}</button>)}
                <button onClick={()=>setCriando(null)} style={{fontSize:12,color:C.textDim,
                  background:"none",border:"none",cursor:"pointer"}}>cancelar</button>
              </div>
              <div style={{marginTop:6,color:C.textDim,fontSize:11}}>
                Entra inativa no Itinerário — o Sugerir só a usa depois que você completar
                quantas OS cabem no dia, lá.
              </div>
            </div>}

          {feito?.turma===t.turma&&
            <div style={{marginTop:7,fontSize:11.5,color:C.green,display:"flex",gap:9,
              alignItems:"center",flexWrap:"wrap"}}>
              <span>agora é {feito.para}{feito.de?` (era ${feito.de})`:""}</span>
              {feito.de&&<button onClick={async()=>{
                  const f=feito; setFeito(null);
                  try{ await salvarEquipe(f.turma,{tipo:f.de,tipos:[f.de]},sess); onMudou(); }
                  catch(e){ setErro(String(e.message||e)); }
                }} style={{fontSize:11.5,color:C.accent,background:"none",border:"none",
                  cursor:"pointer",textDecoration:"underline"}}>desfazer</button>}
            </div>}
        </div>)}

      {!vistas.length&&<div style={{fontSize:13,color:C.textDim}}>Nenhuma turma com esse texto.</div>}
    </div>
  </div>;
}

export function AnaliseView({sess}){
  const ontem=()=>{const d=new Date();d.setDate(d.getDate()-1);return fmtISO(d);};
  const hojeISO=fmtISO(new Date());
  const tok=sess?.access_token;
  /* O TOKEN DURA UMA HORA, E ESTA ABA GUARDAVA UM SÓ. Numa coleta
     longa a barra de progresso simplesmente parava de andar: a busca
     de 20 em 20 segundos passava a voltar 401 e ninguém via por quê —
     a tela ficava mostrando o número da última vez que deu certo. Quem
     percebeu foi o Bryan, em 26/11/2026, numa rodada de 37 OS.
     O `tokenFresco` já existia e já era usado no resto do app; esta
     aba nasceu sem ele. Para o uid o token velho serve (só se lê o
     `sub`), mas toda busca pede um novo. */
  const nova=useCallback(()=>tokenFresco(sess),[sess]);
  // O id do usuário sai do próprio token (campo `sub` do JWT). A sessão
  // guardada no navegador nunca teve esse campo, e quem já está logado
  // não ia reaprender sozinho — lendo do token funciona para todo mundo
  // desde o primeiro carregamento.
  const uid=useMemo(()=>{
    try{return JSON.parse(atob(tok.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).sub||null;}
    catch{return null;}
  },[tok]);

  const [dia,setDia]=useState(ontem());
  const [equipes,setEquipes]=useState(null);
  const [frentes,setFrentes]=useState({});   // pessoa -> {turma,frente,doDia}
  const [semFrenteView,setSemFrenteView]=useState(false);
  const [busca,setBusca]=useState("");
  const [sel,setSel]=useState(new Set());
  const [pedidos,setPedidos]=useState([]);
  const [andamento,setAndamento]=useState({});  // pedido_id -> {fotos,julgadas}
  const [semAndamento,setSemAndamento]=useState(false);
  const [aberto,setAberto]=useState(null);      // pedido sendo julgado
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  const [meus,setMeus]=useState({});            // foto_id -> veredito meu
  const [outros,setOutros]=useState({});        // foto_id -> [vereditos dos outros]
  const [erro,setErro]=useState(null);
  const [carregando,setCarregando]=useState(false);
  const [sóFaltando,setSóFaltando]=useState(false);
  const [lupa,setLupa]=useState(null);
  const [apagando,setApagando]=useState(null);
  const [tentando,setTentando]=useState(null);
  const admin=!!sess?.perfil?.analise_admin;
  const [exportando,setExportando]=useState(null);

  // ---------- lista de equipes do dia escolhido ----------
  /* `dia` entra na dependência porque a turma é do dia: a mesma
     pessoa pode ter liderado outra turma na semana passada. */
  const recarregarFrentes=useCallback(()=>{
    if(!tok)return;
    nova().then(t=>fetchFrentesDasEquipes(t,dia))
      .then(m=>{setSemFrenteView(m===null);setFrentes(m||{});}).catch(()=>{});
  },[tok,nova,dia]);
  useEffect(recarregarFrentes,[recarregarFrentes]);

  /* QUEM TROCA A FRENTE é quem administra esta aba, não quem só
     julga foto. O Bryan pediu que ficasse visível só para ele e o
     Yuri (01/12/2026), e `analise_admin` é exatamente essa chave —
     já é ela que libera apagar pedido e ver quem pediu cada um.
     Lista de e-mail no código seria a mesma regra em dois lugares, e
     quebraria calada no dia em que alguém mudasse de função. */
  const podeTrocar=!!sess?.perfil?.analise_admin;
  const [verFrentes,setVerFrentes]=useState(false);
  const [canteiros,setCanteiros]=useState([]);
  useEffect(()=>{if(podeTrocar)fetchCanteiros().then(c=>setCanteiros(c||[])).catch(()=>{});},[podeTrocar]);

  useEffect(()=>{
    if(!tok||!dia)return;
    let vivo=true; setEquipes(null); setSel(new Set()); setBusca(""); setErro(null);
    nova().then(t=>fetchEquipesDoDia(t,dia)).then(e=>{if(vivo)setEquipes(e);})
      .catch(e=>{if(vivo){setEquipes([]);setErro(e.message);}});
    return()=>{vivo=false;};
  },[tok,dia,nova]);

  // ---------- pedidos já feitos ----------
  const recarregarPedidos=useCallback(()=>{
    if(!tok)return;
    /* Os dois juntos, no mesmo token: a lista e o quanto já foi
       julgado de cada um. Buscar em momentos diferentes faria o
       cartão piscar de "julgado" para "julgar" entre uma resposta e
       outra. */
    nova().then(t=>Promise.all([fetchPedidos(t),fetchAndamento(t)]))
      .then(([ps,and])=>{setPedidos(ps);setSemAndamento(and===null);setAndamento(and||{});})
      .catch(e=>setErro(e.message));
  },[tok,nova]);
  useEffect(()=>{recarregarPedidos();},[recarregarPedidos]);

  // Enquanto houver pedido na fila ou coletando, pergunta de novo a cada
  // 20 segundos. Sem isso a pessoa fica olhando para "na fila" para
  // sempre, sem saber que já ficou pronto.
  useEffect(()=>{
    const andando=pedidos.some(p=>p.estado==="na_fila"||p.estado==="coletando");
    if(!andando)return;
    const t=setInterval(recarregarPedidos,20000);
    return()=>clearInterval(t);
  },[pedidos,recarregarPedidos]);

  // ---------- abrir um pedido pronto ----------
  const abrir=async(p)=>{
    setCarregando(true); setErro(null);
    try{
      const t=await nova();
      const f=await fetchFotos(t,p.id);
      /* Assina as duas: a miniatura para a grade e a original para a
         lupa. Quem não tem miniatura (coluna vazia) cai na original
         sozinho — a tela não quebra, só fica mais cara. */
      const u=await assinarFotos(t,[...new Set(f.flatMap(x=>[x.caminho_min,x.caminho].filter(Boolean)))]);
      const v=await fetchVereditos(t,p.id);
      const m={},o={};
      for(const x of v){
        if(uid&&x.julgado_por===uid) m[x.foto_id]=x;
        else (o[x.foto_id]=o[x.foto_id]||[]).push(x);
      }
      setFotos(f); setUrls(u); setMeus(m); setOutros(o); setAberto(p);
    }catch(e){setErro(e.message);}
    setCarregando(false);
  };

  // ---------- gravar um julgamento ----------
  const julgar=async(foto,campos)=>{
    const anterior=meus[foto.id];
    const corpo={foto_id:foto.id,julgado_por:uid,
      veredito:campos.veredito??anterior?.veredito??null,
      superficie:campos.superficie??anterior?.superficie??"LEITO",
      piso_especial:campos.piso_especial??anterior?.piso_especial??false,
      observacao:campos.observacao??anterior?.observacao??null};
    if(!corpo.veredito)return;
    // Pinta na hora e desfaz se o banco recusar: 863 fotos não podem
    // esperar a ida e volta da rede a cada clique.
    setMeus(s=>({...s,[foto.id]:{...(anterior||{}),...corpo}}));
    const res=await fetch(SUPABASE_URL+"/rest/v1/analise_veredito"+
      "?on_conflict=foto_id,julgado_por",
      {method:"POST",headers:{...authHeaders(await nova()),"Prefer":"resolution=merge-duplicates,return=representation"},
       body:JSON.stringify(corpo)});
    if(!res.ok){
      setMeus(s=>{const n={...s};anterior?n[foto.id]=anterior:delete n[foto.id];return n;});
      setErro("Não gravou: "+(await res.text()).slice(0,140));
    }
  };

  /* ---------- O RELATÓRIO DO PEDIDO JULGADO ----------
     "quando um pedido está julgado, as fotos que eu selecionar
      conforme e não conforme devem gerar um relatório em pdf e com
      planilha também mostrando qual equipe acertou e errou, como um
      ranking e também mostrando cada erro e acerto"
                                                 (Bryan, 15/12/2026)
     A conta e os dois documentos moram no src/relatorioAnalise.js —
     as regras (o que é um serviço, quem leva o erro) estão escritas
     lá. Aqui é só buscar e entregar.

     A ABA DO PDF ABRE NO CLIQUE, antes de buscar qualquer coisa: aba
     aberta depois de uma espera o navegador trata como pop-up e
     bloqueia. Ela nasce dizendo "montando" e recebe o documento
     quando as fotos têm link. */
  const [relat,setRelat]=useState(null);        // {id,tipo} enquanto monta
  const gerarRelatorio=async(p,tipo)=>{
    if(relat) return;
    let w=null;
    if(tipo==="pdf"){
      w=window.open("","_blank");
      if(!w){ setErro("O navegador bloqueou a aba do relatório. Libere o pop-up deste site e clique de novo."); return; }
      try{ w.document.write("<p style='font:15px sans-serif;padding:28px'>Montando o relatório…</p>"); }catch{}
    }
    setRelat({id:p.id,tipo}); setErro(null);
    try{
      const t=await nova();
      const [f,v,mod]=await Promise.all([fetchFotos(t,p.id),fetchVereditos(t,p.id),import("../relatorioAnalise.js")]);
      const rel=mod.montarRelatorioAnalise({pedido:p,fotos:f,vereditos:v,uid});
      if(!rel.totais.servicos) throw new Error("este pedido não tem nenhuma foto marcada como conforme ou não conforme.");
      const quem=sess?.perfil?.nome||sess?.perfil?.email||"";
      if(tipo==="pdf"){
        const u=await assinarFotos(t,mod.caminhosDoRelatorio(rel));
        w.document.open(); w.document.write(mod.htmlRelatorioAnalise(rel,{urls:u,quem})); w.document.close();
      }else{
        const blob=await mod.gerarPlanilhaAnalise(rel,{quem});
        const a=document.createElement("a");
        a.href=URL.createObjectURL(blob);
        a.download=`analise_reposicoes_${p.dia||("pedido_"+p.id)}.xlsx`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(()=>URL.revokeObjectURL(a.href),5000);
      }
    }catch(e){
      if(w) try{ w.close(); }catch{}
      setErro("Não consegui montar o relatório: "+(e?.message||e));
    }
    setRelat(null);
  };

  // ---------- agrupamento por OS ----------
  const porOS=useMemo(()=>{
    const m=new Map();
    for(const f of fotos){
      const g=m.get(f.numero_os)||{os:f.numero_os,equipe:f.equipe,etapas:new Map(),n:0};
      const e=g.etapas.get(f.tse||"(sem etapa)")||[];
      e.push(f); g.etapas.set(f.tse||"(sem etapa)",e); g.n++;
      m.set(f.numero_os,g);
    }
    for(const g of m.values()) g.temReposicao=[...g.etapas.keys()].some(t=>REPOSICAO_TSE.test(t));
    return [...m.values()];
  },[fotos]);

  const julgadas=Object.keys(meus).length;
  const semReposicao=porOS.filter(g=>!g.temReposicao);

  /* A ALTURA DA BARRA DE CIMA, MEDIDA — não chutada. O cabeçalho de
     cada OS gruda LOGO ABAIXO dela, e um número fixo aqui erraria no
     dia em que a barra quebrar em duas linhas (nome de três equipes
     numa tela estreita já faz isso): ou sobraria um vão, ou o
     cabeçalho da OS sumiria por baixo da barra. O ResizeObserver
     acompanha, inclusive quando a janela muda de tamanho. */
  const barraRef=useRef(null);
  const [altoBarra,setAltoBarra]=useState(58);
  useEffect(()=>{
    const el=barraRef.current; if(!el) return;
    const medir=()=>setAltoBarra(Math.round(el.getBoundingClientRect().height));
    medir();
    if(typeof ResizeObserver==="undefined") return;
    const ro=new ResizeObserver(medir); ro.observe(el);
    return()=>ro.disconnect();
  },[aberto,porOS.length]);

  /* ---------- UMA OS POR PÁGINA ----------
     A pergunta "em qual OS eu estou?" voltou três vezes em 27/11/2026,
     e cada conserto foi um sinal visual a mais: linha, faixa, bandeja,
     cabeçalho grudado. O Bryan propôs virar a mesa — e tem razão: a
     pergunta não existe quando só há uma OS na tela.

     UMA OS, não um número fixo de fotos. Fotos por página partiria uma
     OS ao meio e devolveria a confusão pela porta dos fundos, com o
     agravante de a segunda metade começar sem cabeçalho nenhum.

     Os blocos saem daqui de cima porque agora são duas coisas: a
     paginação precisa saber quantos são, e o desenho precisa saber
     qual mostrar. */
  const blocos=useMemo(()=>porOS.map(g=>{
    const visiveis=[...g.etapas.entries()]
      .map(([tse,fs])=>[tse,sóFaltando?fs.filter(f=>!meus[f.id]):fs])
      .filter(([,fs])=>fs.length);
    return visiveis.length?{g,visiveis}:null;
  }).filter(Boolean),[porOS,meus,sóFaltando]);

  const [pag,setPag]=useState(0);
  /* Volta para a primeira ao abrir outro pedido, e NÃO SAI DO LUGAR
     quando o número de blocos muda por outro motivo — julgar a última
     foto de uma OS com "mostrar só as que faltam" ligado tira o bloco
     da lista, e a pessoa seria jogada para outra OS no meio do
     trabalho. Só reposiciona quando a página atual deixa de existir. */
  useEffect(()=>{setPag(0);},[aberto?.id]);
  useEffect(()=>{
    if(blocos.length && pag>blocos.length-1) setPag(blocos.length-1);
  },[blocos.length,pag]);

  /* Trocar de página e continuar no meio da anterior seria começar a
     OS nova pelo fim. */
  /* A página efetiva, já limitada. O `pag` cru pode ficar um passo
     além por um instante — a lista encolhe no clique que julga a
     última foto, e o efeito que reposiciona só roda depois do
     desenho. Sem isto a barra mostraria "OS 7 de 5" nesse intervalo. */
  const irPara=useCallback((n)=>{
    setPag(n);
    try{window.scrollTo({top:0,behavior:"smooth"});}catch{window.scrollTo(0,0);}
  },[]);

  /* Setas do teclado, que é como se vira página em qualquer lugar.
     NÃO quando o foco está num campo de texto: a observação da foto é
     um input, e lá a seta tem de andar entre as letras. */
  useEffect(()=>{
    if(!aberto) return;
    const ouvir=(e)=>{
      if(e.ctrlKey||e.altKey||e.metaKey) return;
      const alvo=e.target, tag=String(alvo?.tagName||"").toLowerCase();
      if(tag==="input"||tag==="textarea"||alvo?.isContentEditable) return;
      if(e.key==="ArrowRight"&&pag<blocos.length-1) irPara(pag+1);
      if(e.key==="ArrowLeft" &&pag>0)               irPara(pag-1);
    };
    window.addEventListener("keydown",ouvir);
    return()=>window.removeEventListener("keydown",ouvir);
  },[aberto,pag,blocos.length,irPara]);

  // ====================== TELA DE JULGAR ======================
  if(aberto){
    return <div>
      {/* GRUDADO NO TOPO. São centenas de fotos numa página só; com o
          voltar lá em cima, sair da tela depois de rolar meia hora
          vira uma viagem de volta. O contador de julgadas também
          acompanha, que é o que diz onde a pessoa está. */}
      <div ref={barraRef} style={{display:"flex",alignItems:"center",gap:12,marginBottom:16,flexWrap:"wrap",
        position:"sticky",top:0,zIndex:20,padding:"10px 12px",marginLeft:-12,marginRight:-12,
        background:C.bg,borderBottom:`1px solid ${C.border}`}}>
        {/* Recarrega ao voltar, senão o cartão que acabou de ser
            terminado continua dizendo "julgar": a releitura de 20s só
            roda enquanto há coleta andando. (30/11/2026) */}
        <button onClick={()=>{setAberto(null);setFotos([]);setUrls({});recarregarPedidos();}}
          style={{padding:"8px 16px",borderRadius:8,border:`1px solid ${C.border}`,background:"transparent",
            color:C.textMuted,cursor:"pointer",fontSize:13}}>← voltar</button>
        {/* AS EQUIPES DO PEDIDO SAÍRAM DAQUI. Elas ficavam grudadas no
            topo e, estando logo acima da faixa azul da OS, pareciam
            ser a equipe daquela OS — o Bryan leu assim, e com razão:
            é o lugar onde o olho procura. Quem diz a equipe é a faixa
            da OS, que está sempre à vista e troca com a rolagem.
            Repetir o mesmo texto nas duas linhas seria pior que
            tirar. O dia fica, que é o único dado do pedido que não
            está em outro lugar da tela. *(Bryan, 27/11/2026)* */}
        <div>
          <div style={{fontSize:15,fontWeight:700}}>{fmtDiaFull(aberto.dia)}</div>
          <div style={{fontSize:12,color:C.textDim}}>
            {fotos.length} fotos em {porOS.length} OS · <b style={{color:C.accent}}>{julgadas} julgadas</b>
            {julgadas<fotos.length&&` · faltam ${fotos.length-julgadas}`}
          </div>
        </div>
        {blocos.length>1&&<div style={{marginLeft:16}}>
          <NavOS pag={Math.min(pag,blocos.length-1)} total={blocos.length} irPara={irPara} compacto/></div>}
        <label style={{marginLeft:"auto",fontSize:13,color:C.textMuted,cursor:"pointer",display:"flex",alignItems:"center",gap:6}}>
          <input type="checkbox" checked={sóFaltando} onChange={e=>setSóFaltando(e.target.checked)}/>
          mostrar só as que faltam
        </label>
      </div>

      {semReposicao.length>0&&
        <div style={{padding:"10px 14px",borderRadius:10,marginBottom:16,fontSize:13,
          background:"rgba(245,158,11,0.10)",border:"1px solid rgba(245,158,11,0.35)",color:C.amber}}>
          <b>{semReposicao.length} {semReposicao.length===1?"OS não tem":"OS não têm"} etapa de reposição neste dia.</b>{" "}
          A vala pode estar aberta ainda, esperando o pavimento — nesse caso não há o que reprovar hoje:{" "}
          {semReposicao.slice(0,8).map(g=>g.os).join(", ")}{semReposicao.length>8&&` e mais ${semReposicao.length-8}`}.
        </div>}

      {erro&&<div style={{padding:"10px 14px",borderRadius:10,marginBottom:16,fontSize:13,
        background:"rgba(239,68,68,0.10)",border:`1px solid ${C.redBorder}`,color:C.red}}>{erro}</div>}

      {/* UMA OS POR VEZ. A numeração conta só os blocos que REALMENTE
          aparecem: com "mostrar só as que faltam" ligado, metade das
          OS some, e "OS 3 de 7" contando as escondidas seria uma
          conta que a própria tela desmente. */}
      {(()=>{
        if(!blocos.length) return <div style={{padding:"28px 4px",fontSize:13,color:C.textDim}}>
          Nada para julgar aqui — todas as fotos já foram julgadas.</div>;
        const iOS=Math.min(pag,blocos.length-1);
        return [blocos[iOS]].map(({g,visiveis})=>{
        /* ONDE UMA OS ACABA E A OUTRA COMEÇA.

           O CABEÇALHO GRUDA, E TROCA SOZINHO. Ele fica preso logo
           abaixo da barra de cima enquanto a OS está na tela, e é
           EMPURRADO PARA FORA pelo cabeçalho da OS seguinte — que
           toma o lugar dele. É o comportamento que o Bryan pediu em
           27/11/2026: rolando trinta fotos, o número da OS que se
           está julgando continua à vista, e ele muda no instante em
           que a próxima começa. Antes só a barra de cima grudava, e
           o cabeçalho da primeira OS viajava junto com ela, dizendo
           a OS errada do meio da página para baixo.

           ELE PRECISA SER OPACO. Translúcido, as fotos passariam por
           baixo e seriam lidas através dele.

           E O BLOCO NÃO PODE TER `overflow:hidden`: ancestral com
           overflow vira a área de rolagem do sticky, e numa área que
           não rola o sticky não gruda — foi exatamente o defeito do
           botão "voltar" hoje de manhã. Por isso o arredondamento
           está no cabeçalho, e não recortado pelo bloco.

           Além do grudar, três sinais somados: faixa azul grossa na
           lateral, que acompanha a rolagem; o número da OS grande e
           azul; e um vão largo entre um bloco e outro. */
        return <div key={g.os} style={{marginBottom:48,border:`1px solid ${C.border}`,
          borderLeft:`5px solid ${C.accent}`,borderRadius:14,background:FUNDO_BLOCO_OS}}>
          <div style={{position:"sticky",top:altoBarra,zIndex:15,
            padding:"12px 16px",background:FUNDO_OS,borderBottom:`1px solid ${BORDA_OS}`,
            borderTopLeftRadius:10,borderTopRightRadius:13,
            display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <span style={{fontFamily:FONTE_NUM,fontWeight:700,fontSize:17,color:C.accent,letterSpacing:"0.02em"}}>OS {g.os}</span>
            {/* O "2 de 5" saiu daqui: quem conta agora é a navegação
                da barra, que está sempre à vista. Dois contadores
                iguais na mesma tela é um a mais para manter de pé. */}
            <span style={{fontSize:12,color:C.textDim}}>{g.equipe}</span>
            <span style={{marginLeft:"auto",fontSize:12,color:C.textDim}}>{g.n} fotos</span>
            {!g.temReposicao&&<span style={{fontSize:11,color:C.amber,border:`1px solid ${C.amber}`,
              borderRadius:6,padding:"1px 7px"}}>sem reposição</span>}
          </div>
          {visiveis.map(([tse,fs],iEtapa)=>{
            /* A EQUIPE DA ETAPA, não a da OS. Asfalto e calçada são
               turmas diferentes, e a reposição costuma ser dias depois
               da abertura, por outra equipe — julgar sem saber de quem
               é o serviço é o começo de cobrar a pessoa errada.
               (Bryan, 25/11/2026) */
            const equipeDaEtapa=[...new Set(fs.map(f=>f.equipe).filter(Boolean))].join(" · ");
            const doPedido=aberto.equipes.some(e=>equipeDaEtapa&&equipeDaEtapa.includes(e));
            return <div key={tse} style={{padding:"14px 16px",
              /* uma linha separando uma etapa da outra: sem ela as fotos
                 de duas etapas viram um bloco só na leitura.
                 Clareada junto com a bandeja: o `C.border` some em cima
                 do FUNDO_BLOCO_OS, que é quase a mesma cor — a linha
                 continuaria no código e sairia da tela. */
              borderTop:iEtapa?"1px solid rgba(148,163,184,0.20)":"none"}}>
              <div style={{display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",marginBottom:10}}>
                <span style={{fontSize:12,fontWeight:700,color:C.textMuted,letterSpacing:"0.04em"}}>
                  {tse} <span style={{fontWeight:400,color:C.textDim}}>· {fs.length}</span>
                </span>
                {equipeDaEtapa&&<span style={{fontSize:12,color:doPedido?C.accent:C.textDim}}>
                  {equipeDaEtapa}
                  {doPedido&&<span style={{marginLeft:6,fontSize:10,border:`1px solid ${C.accent}`,
                    borderRadius:5,padding:"0 5px"}}>equipe do pedido</span>}
                </span>}
              </div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(230px,1fr))",gap:14}}>
                {fs.map(f=><CartaoFoto key={f.id} foto={f} meu={meus[f.id]}
                  url={urls[f.caminho_min]||urls[f.caminho]} outros={outros[f.id]} onJulgar={julgar}
                  onLupa={()=>setLupa({foto:f,url:urls[f.caminho]||urls[f.caminho_min]})}/>)}
              </div>
            </div>;
          })}
        </div>;
        });
      })()}

      {blocos.length>1&&<div style={{display:"flex",justifyContent:"center",alignItems:"center",
        gap:14,padding:"4px 0 32px"}}>
        <NavOS pag={Math.min(pag,blocos.length-1)} total={blocos.length} irPara={irPara}/>
      </div>}

      {lupa&&<div onClick={()=>setLupa(null)}
        style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.88)",display:"flex",
          alignItems:"center",justifyContent:"center",padding:20,cursor:"zoom-out"}}>
        <img src={lupa.url} alt="" style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain",borderRadius:8}}/>
        {/* Na lupa também, porque é aqui que se olha a costura do
            recorte e se dá o veredito — e saber de onde a foto veio
            muda o peso dela. */}
        {(()=>{const e=etiquetaDaFoto(lupa.foto);return e&&
          <span style={{position:"fixed",top:16,left:16,padding:"4px 9px",borderRadius:6,fontSize:12,
            fontWeight:600,color:"#fff",background:e.cor}}>{e.texto}</span>;})()}
      </div>}
    </div>;
  }

  /* UM CARTÃO SÓ, usado nas duas listas. A lista de finalizados
     nasceu de uma reclamação do Bryan — pedido inteiro julgado
     ficava igualzinho a um intocado, e confundia —, mas desenhar
     dois cartões parecidos seria a mesma regra escrita duas vezes,
     e regra copiada é regra que diverge. O que muda é a moldura, o
     selo e o verbo do botão. (30/11/2026) */
  const cartaoPedido=(p)=>{
    const and=andamento[p.id];
    const feito=p.estado==="pronto"&&and&&and.fotos>0&&and.julgadas>=and.fotos;
    const cor=feito?C.green:({pronto:C.green,coletando:C.accent,na_fila:C.textDim,falhou:C.red}[p.estado]||C.textDim);
    /* Enquanto coleta, mostra em que OS está. Sem isso um pedido de
       200 OS fica meia hora dizendo só "buscando as fotos", e não há
       como saber se anda ou travou. O robô grava o andamento a cada
       OS, justamente para isto. */
    const andamentoTxt=p.estado==="coletando"&&p.os_previstas
      ? `buscando as fotos… ${p.os_coletadas||0} de ${p.os_previstas} OS`
      : null;
    const texto=feito?"julgado":(andamentoTxt||{pronto:"pronto",coletando:"buscando as fotos…",
      na_fila:"na fila — o robô pega em até 1 min",falhou:"falhou"}[p.estado]||p.estado);
    return <div key={p.id} style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",
      padding:"12px 16px",borderRadius:11,marginBottom:8,
      border:`1px solid ${feito?"rgba(34,197,94,0.35)":C.border}`,
      background:feito?"rgba(34,197,94,0.06)":C.card}}>
      <div style={{minWidth:0,flex:1}}>
        <div style={{fontSize:14,fontWeight:600}}>
          {feito&&<span style={{color:C.green,marginRight:7}}>✓</span>}
          {fmtDiaFull(p.dia)}
        </div>
        <div style={{fontSize:12,color:C.textDim,overflow:"hidden",textOverflow:"ellipsis"}}>{p.equipes.join(", ")}</div>
        {/* Quem pediu só aparece para quem administra. Vale dizer
            que isto é a TELA escondendo: o nome está numa coluna
            comum e quem consultar a tabela lê. Virar segredo de
            verdade pede uma view separada. */}
        {admin&&p.pedido_por_nome&&
          <div style={{fontSize:11,color:C.textDim,marginTop:2}}>pedido por {p.pedido_por_nome}</div>}
        {/* QUANTO FALTA JULGAR, no pedido pronto. É o que separa "não
            comecei" de "parei no meio" — sem isso, voltar no dia
            seguinte é abrir e procurar onde se estava. */}
        {p.estado==="pronto"&&and&&and.fotos>0&&
          <div style={{fontSize:12,marginTop:3,color:feito?C.green:C.textDim}}>
            {feito?`${and.fotos} fotos julgadas`
                  :`${and.julgadas} de ${and.fotos} fotos julgadas`}
          </div>}
        {/* A ressalva vale em qualquer estado, não só no falhou. Um
            pedido pronto onde 5 de 28 OS não abriram precisa dizer
            isso aqui, senão quem julga acha que viu o dia inteiro. */}
        {p.erro&&<div style={{fontSize:12,marginTop:3,
          color:p.estado==="falhou"?C.red:C.amber}}>{p.erro}</div>}
        {/* A BARRA. Um número que muda de 3 em 3 minutos não dá para
            distinguir de uma tela travada; a barra anda e se vê. Ela
            só aparece quando há o que medir — sem os_previstas não
            existe fração, e barra chutada é pior que número nenhum. */}
        {p.estado==="coletando"&&p.os_previstas>0&&
          <div style={{height:5,borderRadius:3,marginTop:7,background:C.border,overflow:"hidden"}}>
            <div style={{height:"100%",borderRadius:3,background:C.accent,
              width:`${Math.min(100,Math.round(100*(p.os_coletadas||0)/p.os_previstas))}%`,
              transition:"width .6s ease"}}/>
          </div>}
        {/* Na fila ainda não há fração nenhuma: uma barra que anda
            sozinha diz "estou vivo" sem fingir que sabe o quanto falta. */}
        {p.estado==="na_fila"&&
          <div style={{height:5,borderRadius:3,marginTop:7,background:C.border,overflow:"hidden"}}>
            <div style={{height:"100%",width:"30%",borderRadius:3,background:C.textDim,
              animation:"analiseFila 1.6s ease-in-out infinite"}}/>
          </div>}
      </div>
      <span style={{fontSize:12,color:cor,fontWeight:feito?700:400}}>{texto}</span>
      {/* TENTAR DE NOVO. Falha de coleta quase sempre é de fora — o
          GEOCALL fora do ar, a sessão disputada, o relatório que não
          saiu — e nisso a segunda tentativa costuma passar. Sem o
          botão, o jeito era apagar o pedido e refazer na mão,
          perdendo as fotos que já tinham vindo.

          Ele continua de onde parou: o robô pula as OS que já têm
          foto. (Bryan, 01/12/2026) */}
      {p.estado==="falhou"&&<button
        onClick={async()=>{
          setTentando(p.id);
          try{ await reenfileirarPedido(await nova(),p.id); recarregarPedidos(); }
          catch(e){ setErro(e.message); }
          setTentando(null);
        }}
        disabled={tentando===p.id}
        title="tentar de novo — põe o pedido de volta na fila, continuando de onde parou"
        aria-label="tentar de novo"
        style={{display:"flex",alignItems:"center",justifyContent:"center",width:30,height:30,
          borderRadius:8,cursor:tentando===p.id?"wait":"pointer",padding:0,
          border:"1px solid rgba(59,130,246,0.45)",background:C.accentBg,color:C.accent,
          opacity:tentando===p.id?0.5:1}}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>
        </svg>
      </button>}
      {admin&&<button
        onClick={async()=>{
          /* Duas etapas de propósito: o primeiro clique pergunta, o
             segundo faz. Não tem volta — leva as fotos do bucket e
             os vereditos junto. */
          if(apagando!==p.id){ setApagando(p.id); setTimeout(()=>setApagando(a=>a===p.id?null:a),5000); return; }
          setApagando("indo");
          try{ await apagarPedido(await nova(),p.id); recarregarPedidos(); }
          catch(e){ setErro(e.message); }
          setApagando(null);
        }}
        title="apaga o pedido, as fotos e os vereditos"
        style={{padding:"6px 11px",borderRadius:8,fontSize:12,cursor:"pointer",
          border:`1px solid ${apagando===p.id?C.redBorder:C.border}`,
          background:apagando===p.id?C.redBg:"transparent",
          color:apagando===p.id?C.red:C.textDim}}>
        {apagando===p.id?"apagar mesmo?":"apagar"}
      </button>}
      {/* O RELATÓRIO, só no pedido inteiro julgado: saindo antes, o
          ranking seria de meio pedido com cara de pedido inteiro. */}
      {feito&&[["pdf","Relatório PDF","Abre o relatório numa aba nova, com o ranking das equipes e cada foto conforme e não conforme. Na janela de impressão, escolha “Salvar como PDF”."],
               ["xlsx","Planilha","Baixa o Excel com o ranking, os serviços e as fotos avaliadas."]].map(([tipo,rot,dica])=>{
        const indo=relat?.id===p.id&&relat?.tipo===tipo;
        return <button key={tipo} data-relatorio={tipo} title={dica} disabled={!!relat}
          onClick={()=>gerarRelatorio(p,tipo)}
          style={{padding:"7px 13px",borderRadius:8,fontSize:12,fontWeight:600,
            cursor:relat?"default":"pointer",border:`1px solid ${C.border}`,background:"transparent",
            color:indo?C.textDim:C.text,opacity:relat&&!indo?0.5:1}}>
          {indo?"montando…":rot}
        </button>;})}
      {p.estado==="pronto"&&<>
        <span style={{fontSize:12,color:C.textDim,fontFamily:FONTE_NUM}}>{p.fotos??"?"} fotos</span>
        <button onClick={()=>abrir(p)} disabled={carregando}
          style={{padding:"7px 16px",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",
            border:`1px solid ${feito?"rgba(34,197,94,0.45)":"rgba(59,130,246,0.45)"}`,
            background:feito?"rgba(34,197,94,0.12)":C.accentBg,
            color:feito?C.green:C.accent}}>
          {carregando?"abrindo…":(feito?"rever":"julgar")}
        </button>
      </>}
    </div>;
  };

  const terminado=(p)=>{const a=andamento[p.id];
    return p.estado==="pronto"&&a&&a.fotos>0&&a.julgadas>=a.fotos;};
  /* DO DIA MAIS ANTIGO PARA O MAIS NOVO, que é a ordem em que se
     julga. (Bryan, 01/12/2026)

     A ordenação é AQUI e não na busca de propósito: a busca pega os
     40 pedidos mais RECENTES (`order=pedido_em.desc&limit=40`), e
     isso é o que decide quais aparecem. Virando a ordem lá, o limite
     passaria a guardar os 40 mais antigos e pedido novo sumiria da
     lista sem ninguém entender por quê.

     Dois pedidos do mesmo dia — um refeito, por exemplo — ficam na
     ordem em que foram pedidos. */
  const porDia=(a,b)=>String(a.dia).localeCompare(String(b.dia))
    ||String(a.pedido_em||"").localeCompare(String(b.pedido_em||""));
  const pedidosAbertos=pedidos.filter(p=>!terminado(p)).sort(porDia);
  const pedidosFeitos=pedidos.filter(terminado).sort(porDia);

  // ====================== TELA DE PEDIR ======================
  return <div>
    {erro&&<div style={{padding:"10px 14px",borderRadius:10,marginBottom:16,fontSize:13,
      background:"rgba(239,68,68,0.10)",border:`1px solid ${C.redBorder}`,color:C.red}}>{erro}</div>}

    <div style={{border:`1px solid ${C.border}`,borderRadius:14,padding:18,marginBottom:24,background:C.card}}>
      <div style={{display:"flex",alignItems:"center",gap:14,flexWrap:"wrap",marginBottom:14}}>
        <label style={{fontSize:13,color:C.textMuted}}>Dia</label>
        <input type="date" value={dia} max={(()=>{const d=new Date();d.setDate(d.getDate()-1);return fmtISO(d);})()}
          onChange={e=>setDia(e.target.value)}
          style={{padding:"7px 10px",borderRadius:8,border:`1px solid ${C.border}`,background:C.bg,
            color:C.text,fontSize:13,fontFamily:FONTE_NUM}}/>
        {dia>=hojeISO&&<span style={{fontSize:12,color:C.amber}}>o dia tem de ser anterior a hoje</span>}
        {/* O botão das frentes fica aqui e só para quem administra a
            aba. Quem só julga foto vê a tela inteira, menos ele. */}
        {podeTrocar&&<button onClick={()=>setVerFrentes(true)}
          style={{padding:"6px 13px",borderRadius:8,fontSize:12,cursor:"pointer",
            border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted}}>
          Frentes das equipes
        </button>}
        {/* O gabarito para o teste da IA: ver `exportarJulgadas`. */}
        {podeTrocar&&<button data-exportar-julgadas disabled={exportando==="indo"}
          title="Baixa um arquivo com tudo o que você julgou e um link temporário (2 dias) para cada foto. É o que o teste da IA usa como gabarito."
          onClick={async()=>{setExportando("indo");
            try{const n=await exportarJulgadas(sess);setExportando(n?`${n} fotos julgadas por você foram para o arquivo`:"você ainda não julgou nenhuma foto");}
            catch(e){setExportando("não deu: "+(e?.message||e));}}}
          style={{padding:"6px 13px",borderRadius:8,fontSize:12,cursor:exportando==="indo"?"default":"pointer",
            border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted}}>
          {exportando==="indo"?"juntando…":"Exportar as que eu julguei"}
        </button>}
        {exportando&&exportando!=="indo"&&<span data-exportar-aviso style={{fontSize:12,color:C.textDim}}>{exportando}</span>}
        <span style={{marginLeft:"auto",fontSize:12,color:C.textDim}}>
          {equipes===null?"procurando equipes…":`${equipes.length} equipes baixaram serviço neste dia`}
        </span>
      </div>

      {verFrentes&&<FrentesModal frentes={frentes} canteiros={canteiros} sess={sess}
        onFechar={()=>setVerFrentes(false)} onMudou={recarregarFrentes}/>}

      {equipes!==null&&equipes.length>0&&<>
        {/* Buscar por nome. Com 40 equipes no dia, varrer a lista com
            o olho é mais lento que digitar três letras. */}
        <input value={busca} onChange={e=>setBusca(e.target.value)}
          placeholder="filtrar pelo nome, pela turma ou pela frente…"
          style={{width:"100%",boxSizing:"border-box",marginBottom:12,padding:"8px 11px",
            borderRadius:9,border:`1px solid ${C.border}`,background:C.bg,color:C.text,fontSize:13}}/>

        {/* Sem as views, TODAS caem em "sem frente" — que foi
            exatamente o que a tela mostrou por semanas sem dizer o
            motivo. Melhor falar. */}
        {semFrenteView&&<div style={{fontSize:12,color:C.amber,marginBottom:10}}>
          Falta rodar o <code>sql/frente_das_equipes.sql</code> no Supabase — sem ele
          não dá para saber de que frente é cada equipe, e todas ficam em "sem frente".
        </div>}

        {(()=>{
          /* AGRUPADAS POR FRENTE, com a frente vinda da tabela
             `equipe` — a mesma que o Sugerir usa. Escrever aqui uma
             segunda regra de "o que é equipe de vazamento" criaria
             duas definições para divergirem depois.
             Equipe sem frente cadastrada cai em "sem frente", e isso
             é informação: é alguém que o Sugerir também não enxerga. */
          const alvo=norm(busca.trim());
          // casa pelo nome da equipe OU pela frente: digitar "reposicao"
          // traz a frente inteira, e "josue" traz uma pessoa só
          const vistas=alvo?equipes.filter(e=>
            norm(e.equipe).includes(alvo)||norm(frentes[e.equipe]?.frente||"").includes(alvo)
            ||norm(frentes[e.equipe]?.turma||"").includes(alvo)):equipes;
          if(!vistas.length) return <div style={{fontSize:13,color:C.textDim,marginBottom:14}}>
            Nenhuma equipe com esse nome neste dia.</div>;
          const grupos=new Map();
          for(const e of vistas){
            const f=frentes[e.equipe]?.frente||"sem frente";
            if(!grupos.has(f)) grupos.set(f,[]);
            grupos.get(f).push(e);
          }
          const ordem=[...FRENTE_ORDER,...[...grupos.keys()]
            .filter(f=>!FRENTE_ORDER.includes(f)&&f!=="sem frente").sort(),"sem frente"];
          return ordem.filter(f=>grupos.has(f)).map(f=>{
            const doGrupo=grupos.get(f);
            const todasMarcadas=doGrupo.every(e=>sel.has(e.equipe));
            return <div key={f} style={{marginBottom:14}}>
              <div style={{display:"flex",alignItems:"baseline",gap:10,marginBottom:6}}>
                <span style={{fontSize:11,fontWeight:700,letterSpacing:"0.06em",
                  color:f==="sem frente"?C.textDim:C.textMuted}}>{f}</span>
                <span style={{fontSize:11,color:C.textDim}}>{doGrupo.length}</span>
                <button onClick={()=>setSel(s=>{const n=new Set(s);
                  doGrupo.forEach(e=>todasMarcadas?n.delete(e.equipe):n.add(e.equipe));return n;})}
                  style={{fontSize:11,color:C.accent,background:"none",border:"none",cursor:"pointer"}}>
                  {todasMarcadas?"desmarcar":"marcar"} a frente
                </button>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:8}}>
          {doGrupo.map(e=>{
            const on=sel.has(e.equipe);
            /* O CARTÃO VOLTOU A SER SÓ O NOME. O seletor de frente
               morou aqui por uma hora, em 01/12/2026, e saiu por dois
               motivos do Bryan: espremia o nome da equipe, que é o
               que se precisa ler, e dava a entender que a troca valia
               só para aquele dia. A frente é da turma e vale para
               todos os dias — então mora no botão "Frentes", em cima. */
            return <label key={e.equipe} style={{display:"flex",alignItems:"center",gap:9,
              padding:"8px 11px",borderRadius:9,cursor:"pointer",fontSize:13,
              border:`1px solid ${on?"rgba(59,130,246,0.45)":C.border}`,
              background:on?C.accentBg:"transparent"}}>
              <input type="checkbox" checked={on} onChange={()=>setSel(s=>{
                const n=new Set(s); n.has(e.equipe)?n.delete(e.equipe):n.add(e.equipe); return n;})}/>
              <span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",
                whiteSpace:"nowrap"}}>{e.equipe}</span>
              <span style={{fontSize:11,color:C.textDim,fontFamily:FONTE_NUM,
                whiteSpace:"nowrap"}}>{e.qtd} serv · {e.os} OS</span>
            </label>;
          })}
              </div>
            </div>;
          });
        })()}
        <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
          <button onClick={()=>setSel(new Set(equipes.map(e=>e.equipe)))}
            style={{fontSize:12,color:C.accent,background:"none",border:"none",cursor:"pointer"}}>marcar todas</button>
          <button onClick={()=>setSel(new Set())}
            style={{fontSize:12,color:C.textDim,background:"none",border:"none",cursor:"pointer"}}>limpar</button>
          <button disabled={!sel.size||dia>=hojeISO}
            onClick={async()=>{
              setErro(null);
              try{ await criarPedido(await nova(),dia,[...sel],uid,sess?.perfil?.nome||sess?.perfil?.email);
                   setSel(new Set()); recarregarPedidos(); }
              catch(e){setErro(e.message);}
            }}
            style={{marginLeft:"auto",padding:"9px 20px",borderRadius:9,fontSize:13,fontWeight:700,
              cursor:sel.size&&dia<hojeISO?"pointer":"not-allowed",
              border:`1px solid ${sel.size?"rgba(59,130,246,0.45)":C.border}`,
              background:sel.size&&dia<hojeISO?C.accentBg:"transparent",
              color:sel.size&&dia<hojeISO?C.accent:C.textDim}}>
            Pedir as fotos {sel.size>0&&`(${sel.size} ${sel.size===1?"equipe":"equipes"})`}
          </button>
        </div>
        <div style={{fontSize:12,color:C.textDim,marginTop:10}}>
          O robô vai ao GEOCALL buscar as fotos dessas equipes. Ele entra na fila dos outros robôs,
          então demora alguns minutos — dá para fechar a página e voltar depois.
        </div>
      </>}

      {equipes!==null&&equipes.length===0&&
        <div style={{fontSize:13,color:C.textDim}}>Nenhuma baixa registrada neste dia.</div>}
    </div>

    <div style={{fontSize:13,fontWeight:700,color:C.textMuted,marginBottom:10}}>Pedidos</div>
    {pedidos.length===0&&<div style={{fontSize:13,color:C.textDim}}>Nenhum pedido ainda.</div>}
    {pedidosAbertos.map(cartaoPedido)}

    {/* OS FINALIZADOS EM OUTRO CANTO. Pedido inteiro julgado no meio
        dos outros, com o mesmo botao "julgar", faz quem volta no dia
        seguinte reabrir o que ja acabou. (Bryan, 30/11/2026) */}
    {pedidosFeitos.length>0&&<>
      <div style={{fontSize:13,fontWeight:700,color:C.green,margin:"18px 0 10px"}}>
        Finalizados <span style={{fontWeight:400,color:C.textDim}}>· {pedidosFeitos.length}</span>
      </div>
      {pedidosFeitos.map(cartaoPedido)}
    </>}

    {/* Sem a view, NENHUM pedido e marcado como finalizado — e isso
        seria um plano B silencioso, do tipo que ja escondeu defeito
        por quatro dias neste projeto. Entao ele fala. */}
    {semAndamento&&pedidos.some(p=>p.estado==="pronto")&&
      <div style={{fontSize:12,color:C.amber,marginTop:8}}>
        Falta rodar o <code>sql/analise_andamento.sql</code> no Supabase — sem ele
        nao da para saber quais pedidos ja foram julgados por inteiro.
      </div>}
  </div>;
}

/* Um cartão por foto. A superfície já vem em LEITO porque é a imensa
   maioria; trocar para calçada é um clique. O veredito é por
   SUPERFÍCIE e não por OS — asfalto e calçada são equipes
   diferentes, e calçada mal feita não derruba o asfalto da mesma
   vala. (Bryan, 23/11/2026) */
/* A FAIXA DA OS, na tela de julgar. Cor OPACA e calculada, não um
   rgba: o cabeçalho gruda no topo e as fotos passam por baixo dele —
   com transparência, dá para ler a foto através da faixa. O valor é
   o C.card com 12% do azul por cima, que é como ela já estava
   desenhada antes de grudar; só que resolvida de antemão. */
const FUNDO_OS = "#162540";
const BORDA_OS = "rgba(59,130,246,0.35)";

/* A BANDEJA DO BLOCO. O bloco era vazado — só as fotos tinham cor, e
   o fundo da página aparecia entre elas, de modo que uma OS não era
   um conjunto, era um punhado de cartões soltos. Com a bandeja o
   bloco vira uma coisa só, e o vão escuro entre um bloco e outro
   passa a ser a divisória.

   Mais claro que o fundo da página (#0a0f1a) e que o cartão da foto,
   que segue escuro: assim a foto continua sendo a coisa mais escura
   da tela, e não é a bandeja que disputa o olho com ela. A cor saiu
   da imagem que o Bryan mandou em 27/11/2026. */
const FUNDO_BLOCO_OS = "#1b2436";

/* Virar página. Aparece em cima e embaixo do bloco: julgando a última
   foto de uma OS, voltar ao topo só para clicar em "próxima" é a
   mesma viagem que fez o botão "voltar" virar grudado. */
function NavOS({pag,total,irPara,compacto}){
  const estilo=(pode)=>({padding:compacto?"6px 12px":"10px 20px",borderRadius:8,
    fontSize:compacto?12.5:13.5,fontWeight:600,
    border:`1px solid ${pode?C.border:"transparent"}`,
    background:pode?C.card:"transparent",color:pode?C.textMuted:"rgba(100,116,139,0.45)",
    cursor:pode?"pointer":"default"});
  return <div style={{display:"flex",alignItems:"center",gap:8}}>
    <button disabled={pag<=0} onClick={()=>irPara(pag-1)} style={estilo(pag>0)}
      title="Tecla ←">‹ anterior</button>
    <span style={{fontSize:compacto?12.5:13.5,fontWeight:700,color:C.textMuted,
      minWidth:84,textAlign:"center",...numStyle}}>OS {pag+1} de {total}</span>
    <button disabled={pag>=total-1} onClick={()=>irPara(pag+1)} style={estilo(pag<total-1)}
      title="Tecla →">próxima ›</button>
  </div>;
}

/* A ETIQUETA DE ORIGEM, NUM LUGAR SÓ. Ela aparece na grade e na lupa;
   escrita duas vezes, um dia a cor de um lado muda e a do outro não.

   `origem` vazio é GEOCALL: foi assim para toda foto até 27/11/2026,
   e é assim também para quem ainda não rodou o
   sql/analise_foto_origem.sql.

   Por que as duas são marcadas, decisão do Bryan em 27/11/2026: as
   fotos não valem o mesmo. A do GEOCALL passou pelo PDA, no campo, na
   hora do serviço. A do álbum alguém subiu à mão e pode ser de outro
   dia — quem julga precisa saber qual está olhando, sem ter de
   lembrar que azul é a exceção. */
const ETIQUETA_ORIGEM={
  geocall:{texto:"GEOCALL",cor:"rgba(234,88,12,0.88)",
    dica:"Baixa pelo PDA, no campo: a foto veio do próprio GEOCALL."},
  google_fotos:{texto:"Google Fotos",cor:"rgba(37,99,235,0.88)",
    dica:"Baixa interna: as fotos não estão no GEOCALL, vieram do álbum do Google Fotos linkado na observação da execução."},
};
const etiquetaDaFoto=(f)=>ETIQUETA_ORIGEM[f?.origem||"geocall"]||null;

function CartaoFoto({foto,url,meu,outros,onJulgar,onLupa}){
  const [obs,setObs]=useState(meu?.observacao||"");
  /* A superfície e o piso especial moram AQUI na tela, e não só no que
     já foi gravado. O banco exige o veredito para gravar, então marcar
     "calçada" ANTES de julgar não gravava nada — e, sem guardar a
     escolha, o clique seguinte mandava LEITO. A pessoa escolhia
     calçada, o botão nem acendia, e a foto ia para o banco como leito,
     calada. Medido num navegador em 24/11/2026, antes de subir. */
  const [sup,setSup]=useState(meu?.superficie||"LEITO");
  const [piso,setPiso]=useState(!!meu?.piso_especial);
  useEffect(()=>{if(meu){setSup(meu.superficie||"LEITO");setPiso(!!meu.piso_especial);}},
            [meu?.superficie,meu?.piso_especial]);
  const hora=(foto.tirada_em||"").slice(0,8);
  const cores={green:[C.green,C.greenBorder,C.greenBg],red:[C.red,C.redBorder,C.redBg],
               amber:[C.amber,"rgba(245,158,11,0.3)",C.amberBg],
               muted:[C.textDim,C.border,"rgba(100,116,139,0.10)"]};
  return <div style={{border:`1px solid ${meu?({green:C.greenBorder,red:C.redBorder,amber:"rgba(245,158,11,0.3)",muted:C.border}[VEREDITOS.find(v=>v.id===meu.veredito)?.cor]||C.border):C.border}`,
    borderRadius:11,overflow:"hidden",background:C.bg}}>
    <div onClick={onLupa} style={{cursor:"zoom-in",aspectRatio:"3/4",background:"#000",overflow:"hidden",
      position:"relative"}}>
      {url?<img src={url} alt="" loading="lazy"
        style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/>
        :<div style={{width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",
          color:C.textDim,fontSize:12}}>sem imagem</div>}
      {/* A etiqueta fica SOBRE a imagem porque é na grade que se
          decide o que abrir. No canto de cima à esquerda, pequena:
          estas fotos são julgadas pela costura do recorte, e tarja
          grande tapa justamente o que precisa ser visto. */}
      {(()=>{const e=etiquetaDaFoto(foto);return e&&
        <span title={e.dica}
          style={{position:"absolute",top:6,left:6,padding:"2px 6px",borderRadius:5,
            fontSize:10,fontWeight:600,color:"#fff",background:e.cor,
            border:"1px solid rgba(255,255,255,0.25)"}}>{e.texto}</span>;})()}
    </div>
    <div style={{padding:"8px 9px"}}>
      <div style={{fontSize:11,color:C.textDim,fontFamily:FONTE_NUM,marginBottom:7}}>
        {hora||foto.arquivo}
        {outros?.length>0&&<span style={{marginLeft:6,color:C.amber}}>
          · outro já julgou: {outros.map(o=>({CONFORME:"✓",NAO_CONFORME:"✗",NAO_DA_PARA_JULGAR:"?",NAO_SERVE:"—"}[o.veredito])).join(" ")}
        </span>}
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:4,marginBottom:6}}>
        {VEREDITOS.map(v=>{
          const on=meu?.veredito===v.id, [cf,cb,cbg]=cores[v.cor];
          return <button key={v.id} title={v.dica} onClick={()=>onJulgar(foto,{veredito:v.id,superficie:sup,piso_especial:piso,observacao:obs||null})}
            style={{padding:"6px 4px",borderRadius:7,fontSize:11,fontWeight:on?700:500,cursor:"pointer",
              border:`1px solid ${on?cb:C.border}`,background:on?cbg:"transparent",
              color:on?cf:C.textMuted}}>{v.label}</button>;
        })}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:6,fontSize:11,color:C.textDim}}>
        {["LEITO","CALCADA"].map(s=>{
          const on=sup===s;
          return <button key={s} onClick={()=>{setSup(s);if(meu)onJulgar(foto,{superficie:s});}}
            style={{padding:"3px 9px",borderRadius:6,fontSize:11,cursor:"pointer",
              border:`1px solid ${on?"rgba(59,130,246,0.45)":C.border}`,
              background:on?C.accentBg:"transparent",color:on?C.accent:C.textDim}}>
            {s==="LEITO"?"leito":"calçada"}</button>;
        })}
        <label style={{display:"flex",alignItems:"center",gap:4,cursor:"pointer",marginLeft:"auto"}}>
          <input type="checkbox" checked={piso}
            onChange={e=>{setPiso(e.target.checked);if(meu)onJulgar(foto,{piso_especial:e.target.checked});}}/>
          piso especial
        </label>
      </div>
      <input value={obs} placeholder="observação" onChange={e=>setObs(e.target.value)}
        onBlur={()=>{if(obs!==(meu?.observacao||""))onJulgar(foto,{observacao:obs||null});}}
        style={{width:"100%",marginTop:6,padding:"5px 7px",borderRadius:6,fontSize:11,
          border:`1px solid ${C.border}`,background:"transparent",color:C.text,boxSizing:"border-box"}}/>
    </div>
  </div>;
}
