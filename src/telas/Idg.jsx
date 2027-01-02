/* ════════════════════════════════════════════════════════════
   Idg.jsx — a aba IDG.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useMemo, useEffect } from "react";
import { SUPABASE_URL, authHeaders } from "../supabase.js";
import { fetch, UNITS, C, A, dateInputStyle, fmtISO, diasAtras } from "../nucleo.jsx";
import { prever, faltamParaMeta, abertosDaRegua, custoDeUmFora, fimDoMes, indiceDasLinhas } from "../idgPrevisao.js";
import { dataHoraBR } from "../projecao.js";


// O IDG. A view v_idg já devolve o veredito calculado no banco — a conta
// é a da Sabesp, decifrada da planilha ISAP e conferida linha a linha
// (ver ANALISE_IDG_ISAP.md). Aqui é só leitura.
//
// Pagina de propósito: um mês passa de 4 mil linhas e o PostgREST corta
// em mil DEVOLVENDO 200. Já nos mordeu uma vez, no gráfico de entradas.
async function fetchIdg(tok,diaIni,diaFim){
  const H=authHeaders(tok);
  /* UMA LEITURA SÓ, pela `idg_periodo` (sql/idg_periodo.sql).
     O caminho de baixo pede a view de mil em mil linhas, e o
     PostgREST refaz a view INTEIRA a cada pedido — um mês são cinco
     ou seis execuções da mesma conta pesada em cima da `execucao`,
     que ficou cinco vezes maior em 07/12. A função devolve o período
     num pedido só (um jsonb, que o corte de mil linhas não alcança).
     É GET de propósito: leitura que demora ganha a segunda chance do
     `fetch` lá de cima; POST não ganharia.
     O DESFAZER ESTÁ AQUI: sem a função (404 / PGRST202) segue o
     caminho de sempre. Qualquer OUTRA falha é mostrada, e não
     engolida — o laço de baixo tentava de novo com outras colunas a
     cada tropeço, e um soluço do banco virava a aba relida quatro
     vezes. (Bryan, 10/12/2026: "a aba do IDG também está lerda") */
  {
    const r=await fetch(SUPABASE_URL+`/rest/v1/rpc/idg_periodo?p_ini=${diaIni}&p_fim=${diaFim}`,{headers:H});
    if(r.ok){ const d=await r.json(); if(Array.isArray(d)) return d; }
    else{
      const t=await r.text();
      if(!(r.status===404||/PGRST202|42883/.test(t))){
        if(/57014|statement timeout/.test(t)) throw new Error("o banco demorou para responder. Tente de novo em alguns segundos; não há nada quebrado.");
        throw new Error(r.status+" "+t.slice(0,160));
      }
    }
  }
  const BASE="numero_os,cod_tss,tss,dia,equipe,resultado,executado,familia,bairro,atc,indicador,prazo,tipo_prazo,tempo_atendimento,veredito,data_competencia,data_execucao";
  // `no_espelho` só existe depois do sql/isap_espelho.sql. Pedir uma
  // coluna que não existe faz o PostgREST recusar a consulta inteira —
  // então a primeira tentativa pede, e a segunda não. Sem isso, quem
  // ainda não rodou o SQL vê a aba quebrada em vez de ver o número.
  const puxar=async(rota,sel)=>{
    const out=[];let from=0;const ps=1000;
    for(;;){
      const r=await fetch(SUPABASE_URL+`/rest/v1/${rota}?select=${sel}`+
        // cod_tss entra na ordenação porque (dia, numero_os) NÃO é único:
        // uma OS com duas etapas no mesmo dia empata, e linhas empatadas
        // podem trocar de página no meio da leitura.
        `&dia=gte.${diaIni}&dia=lte.${diaFim}&order=dia.asc,numero_os.asc,cod_tss.asc`,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!r.ok&&r.status!==206){const t=await r.text();throw new Error(r.status+" "+t.slice(0,160));}
      const d=await r.json();
      if(!d?.length)break;
      out.push(...d);
      if(d.length<ps)break;
      from+=ps;
    }
    return out;
  };
  // v_idg_seguro só devolve linha para quem tem pode_idg — a trava mora
  // no banco, porque esconder a aba na tela não protege uma view que a
  // chave do navegador alcança. Enquanto o sql/isap_acesso.sql não rodar,
  // cai na v_idg comum.
  for(const rota of ["v_idg_seguro","v_idg"]){
    for(const sel of [BASE+",no_espelho",BASE]){
      try{ return await puxar(rota,sel); }catch(e){}
    }
  }
  throw new Error("não consegui ler o IDG — falta rodar sql/isap_regua.sql e sql/isap_execucao.sql");
}

/* DE QUANDO É A CONTA (sql/idg_pronta.sql, 02/01/2027). A aba lê uma
   tabela que o robô de execuções refaz toda noite; o banco diz de quando
   ela é e se está valendo (`idg_pronta_estado`, a regra das 36 horas mora
   lá). Banco sem o SQL, conta sem o IDG ou pergunta que falhou = null, e
   a aba não escreve nada: falha de leitura não vira aviso. */
async function lerEstadoIdg(tok){
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/idg_pronta_estado",{headers:authHeaders(tok)});
    if(!r.ok)return null;
    const d=await r.json();
    return d&&d.refeito_em&&!isNaN(Date.parse(d.refeito_em))?d:null;
  }catch{ return null; }
}
// É um instante de verdade (a hora em que o robô refez): vai para o
// relógio de São Paulo, não o do computador.
const FMT_CONTA=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
const quandoDaConta=iso=>{ const p=Object.fromEntries(FMT_CONTA.formatToParts(new Date(iso)).map(x=>[x.type,x.value])); return {hora:p.hour+":"+p.minute,dia:p.day+"/"+p.month}; };

// A régua: qual frente e qual prazo de cada serviço. Serve para projetar
// a carteira ABERTA — o serviço que ainda não foi baixado mas já passou
// do prazo é um "fora" contratado, que entra no índice no dia em que for
// executado. É isso que permite enxergar antes da Sabesp enviar.
async function fetchReguaIsap(tok){
  const r=await fetch(SUPABASE_URL+"/rest/v1/isap_tss?select=cod_tss,tss,tss_busca,indicador,prazo,tipo_prazo",
    {headers:authHeaders(tok)});
  if(!r.ok)throw new Error("régua ISAP: "+r.status);
  const d=await r.json();
  /* O PostgREST corta em 1.000 DEVOLVENDO 200, e esta leitura não
     pagina. Hoje a régua tem algumas centenas de serviços, então
     funciona — mas no dia em que passar de mil, parte dos serviços
     deixaria de ter prazo de contrato e passaria a ser medida pelo
     prazo do GEOCALL, calada. Exatamente mil linhas é o sinal de que
     foi cortado: não prova, mas é o único aviso de graça que existe.
     (07/12/2026) */
  if(Array.isArray(d)&&d.length===1000)
    console.warn("régua ISAP voltou com exatos 1000 serviços — provavelmente foi cortada pelo PostgREST. Paginar esta leitura.");
  return d;
}

export function IdgView({sess,rawRows}){
  const primeiroDoMes=()=>{const d=new Date();return fmtISO(new Date(d.getFullYear(),d.getMonth(),1));};
  const [ini,setIni]=useState(primeiroDoMes());
  const [fim,setFim]=useState(fmtISO(new Date()));
  const [unidade,setUnidade]=useState("geral");
  const [frenteSel,setFrenteSel]=useState(null);
  // Corte por hora. A planilha da Sabesp é tirada num INSTANTE, não num
  // dia: a de 13/10 terminava em 12/10 17:11. Sem poder cortar na hora, a
  // comparação sempre sobra um pedaço de dia e parece divergência de
  // regra quando é só de recorte.
  const [horaIni,setHoraIni]=useState("00:00");
  const [horaFim,setHoraFim]=useState("23:59");
  const [aba,setAba]=useState("FORA");          // qual lista aparece ao abrir uma frente
  const [verDivida,setVerDivida]=useState(false);
  const [verEscondido,setVerEscondido]=useState(false);
  // A aba mede de UM jeito só: o da Sabesp. Ter dois números na tela fazia
  // a conversa virar sobre qual deles valia, quando o que vale é sempre o
  // deles — é o que vai ser cobrado. O que a regra do espelho esconde
  // continua medido, no cartão de exposição, mas não como índice rival.
  const espelho=true;
  const [linhas,setLinhas]=useState(null);
  const [regua,setRegua]=useState(null);
  const [loading,setLoading]=useState(true);
  const [erro,setErro]=useState("");
  const [conta,setConta]=useState(null);       // de quando é a conta pronta (ou null)

  // Junto com as linhas, sem segurar a tela: relida a cada troca de período,
  // que é quando a pessoa está olhando para um número novo.
  useEffect(()=>{let vivo=true;
    lerEstadoIdg(sess.access_token).then(d=>{ if(vivo)setConta(d); });
    return()=>{vivo=false;};
  },[sess.access_token,ini,fim]);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setLoading(true);setErro("");
      try{
        const [d,r]=await Promise.all([fetchIdg(sess.access_token,ini,fim),fetchReguaIsap(sess.access_token)]);
        if(vivo){setLinhas(d);setRegua(r);}
      }catch(e){ if(vivo){setErro(String(e.message||e));setLinhas(null);} }
      if(vivo)setLoading(false);
    })();
    return()=>{vivo=false;};
  },[sess.access_token,ini,fim]);

  const atcAlvo=UNITS.find(u=>u.id===unidade)?.atc??null;

  /* ── o índice ──────────────────────────────────────────── */
  const idg=useMemo(()=>{
    if(!linhas)return null;
    // O corte compara o TEXTO ISO, não `new Date()`. O banco guarda o
    // horário de parede com sufixo +00:00 — "2026-10-01T09:51:00+00:00" é
    // 09:51 na planilha da Sabesp, não 06:51. Convertendo para Date o
    // navegador aplicaria -03:00 e deslocaria o corte em três horas.
    // Comparar o texto ordena igual e não tem fuso para errar.
    const de =`${ini}T${(horaIni||"00:00")}`;
    const ate=`${fim}T${(horaFim||"23:59")}`;
    const dentroDoCorte=r=>{
      const q=String(r.data_execucao||"").slice(0,16);   // AAAA-MM-DDTHH:MM
      return q>=de && q<=ate;
    };
    const todas=linhas.filter(r=>(atcAlvo===null?true:Number(r.atc)===atcAlvo)&&dentroDoCorte(r));
    // `no_espelho` vem do banco: é false nas linhas que a Sabesp não
    // conta. A view guarda em vez de apagar, porque o que ela esconde
    // é justamente o que precisamos medir.
    const L=espelho?todas.filter(r=>r.no_espelho!==false):todas;
    // A conta por frente e a média moram no src/idgPrevisao.js
    // (`indiceDasLinhas`): frente vazia é null, e a média é só das
    // frentes que têm serviço. O cartão do fechamento do dia usa a mesma.
    const {frentes,media,completo}=indiceDasLinhas(L);
    return {frentes,media,completo,total:L.length,linhas:L,todas};
  },[linhas,atcAlvo,espelho,ini,fim,horaIni,horaFim]);

  /* ── o que o espelho esconde ────────────────────────────────
     Quando o vazamento é resolvido com troca de ramal, a etapa do
     vazamento some do ISAP da Sabesp — 45 de 45 casos conferidos em
     outubro. As reposições que vêm depois nascem com o relógio zerado
     no instante da baixa, então a espera do cliente desaparece.

     Isto não é um ajuste cosmético: é o tamanho da exposição se um dia
     a Sabesp fechar essa porta. */
  // true quando o sql/isap_espelho.sql ainda não rodou
  const semEspelho=useMemo(()=>!!linhas?.length&&linhas[0].no_espelho===undefined,[linhas]);

  const escondido=useMemo(()=>{
    if(!idg)return null;
    const f=idg.todas.filter(r=>r.no_espelho===false);
    if(!f.length)return null;
    const fora=f.filter(r=>r.veredito==="FORA");
    const horas=f.reduce((s,r)=>s+(Number(r.tempo_atendimento)||0),0);
    const pior=f.reduce((m,r)=>Math.max(m,Number(r.tempo_atendimento)||0),0);
    return {casos:f.length,fora:fora.length,horas,pior,
            media:Math.round(horas/f.length),lista:[...f].sort((a,b)=>b.tempo_atendimento-a.tempo_atendimento)};
  },[idg]);

  /* ── a dívida da carteira ──────────────────────────────────
     Cada serviço ainda aberto, medido contra o prazo do ISAP a
     partir da Data de Competência. O que já estourou é perda
     certa — só falta ser baixado para aparecer no índice.

     Casa pelo NOME sem acento porque o pendente não traz o código
     do serviço: a Sabesp escreve "VAZAMENTO DE AGUA" e o GEOCALL
     manda "VAZAMENTO DE ÁGUA".                                  */
  const divida=useMemo(()=>{
    if(!regua||!rawRows)return null;
    const semAcento=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase().replace(/\s+/g," ").trim();
    const porNome=new Map(regua.map(r=>[r.tss_busca||semAcento(r.tss),r]));
    const agora=new Date();
    const conta={ISAPa:{venc:0,abertos:0},ISAPe:{venc:0,abertos:0},ISAPr:{venc:0,abertos:0}};
    const vencidos=[];
    let semRegua=0;
    for(const r of rawRows){
      if(atcAlvo!==null&&Number(r["ATC"])!==atcAlvo)continue;
      const ref=porNome.get(semAcento(r["TSS"]));
      if(!ref){semRegua++;continue;}
      const m=String(r["Data de Competência"]||"").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
      if(!m)continue;
      const comp=new Date(+m[3],+m[2]-1,+m[1],+(m[4]||0),+(m[5]||0));
      const unidadeMin=ref.tipo_prazo==="DC"?1440:60;
      const idade=Math.floor((agora-comp)/60000/unidadeMin);
      const c=conta[ref.indicador]; if(!c)continue;
      c.abertos++;
      if(idade>Number(ref.prazo)){
        c.venc++;
        vencidos.push({os:r["Número OS"],tss:r["TSS"],familia:r["Família"],indicador:ref.indicador,
          idade,prazo:Number(ref.prazo),unidade:ref.tipo_prazo==="DC"?"d":"h",
          excesso:idade-Number(ref.prazo),endereco:r["Endereço"],bairro:r["Bairro"]});
      }
    }
    vencidos.sort((a,b)=>b.excesso-a.excesso);
    const tot=Object.values(conta).reduce((s,c)=>s+c.venc,0);
    return {conta,vencidos,total:tot,semRegua};
  },[regua,rawRows,atcAlvo]);

  /* ── a previsão do fechamento (28/12/2026) ──────────────────
     Só para "Este mês" com o dia inteiro: a conta junta o que já foi
     executado no período com a carteira de AGORA, e isso só faz
     sentido quando o período é o mês corrente até hoje. A conta mora
     no src/idgPrevisao.js. */
  const [meta,setMeta]=useState(()=>{try{const v=Number(localStorage.getItem("idg-meta"));return v>0&&v<=100?v:85;}catch{return 85;}});
  const trocaMeta=v=>{setMeta(v);try{localStorage.setItem("idg-meta",String(v));}catch{}};
  const [verSalvaveis,setVerSalvaveis]=useState(false);
  const ehEsteMes=ini===primeiroDoMes()&&fim===fmtISO(new Date())&&horaIni==="00:00"&&horaFim==="23:59";
  const previsao=useMemo(()=>{
    if(!idg||!regua||!rawRows||!ehEsteMes) return null;
    const agoraMs=Date.now();
    const ab=abertosDaRegua(rawRows,regua,{agoraMs,atc:atcAlvo});
    return {...prever({frentes:idg.frentes.map(f=>({id:f.id,dentro:f.dentro,fora:f.fora})),abertos:ab.itens,agoraMs,fimMesMs:fimDoMes(agoraMs)}),semRegua:ab.semRegua};
  },[idg,regua,rawRows,atcAlvo,ehEsteMes]);

  /* ── onde o índice está sendo perdido ──────────────────── */
  const ofensores=useMemo(()=>{
    if(!idg)return null;
    const base=frenteSel?idg.linhas.filter(r=>r.indicador===frenteSel):idg.linhas;
    const agrupa=(campo)=>{
      const m=new Map();
      for(const r of base){
        if(r.veredito==="DENTRO"||r.veredito==="FORA"){
          const k=String(r[campo]||"—").trim()||"—";
          if(!m.has(k))m.set(k,{nome:k,total:0,fora:0});
          const o=m.get(k); o.total++; if(r.veredito==="FORA")o.fora++;
        }
      }
      return [...m.values()].filter(o=>o.fora>0)
        .map(o=>({...o,pct:100*o.fora/o.total}))
        .sort((a,b)=>b.fora-a.fora);
    };
    return {porMotivo:agrupa("resultado").slice(0,12),porTss:agrupa("tss").slice(0,12)};
  },[idg,frenteSel]);

  /* quase deu: fora do prazo por uma unidade só. É a fila que mais
     responde a ação — uma hora de diferença, um dia de diferença. */
  const quaseDeu=useMemo(()=>{
    if(!idg)return 0;
    return idg.linhas.filter(r=>r.veredito==="FORA"&&(Number(r.tempo_atendimento)-Number(r.prazo))<=1).length;
  },[idg]);

  const btn=(on)=>({padding:"5px 12px",borderRadius:7,fontSize:12,fontWeight:700,cursor:"pointer",
    border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentBg:C.cardAlt,color:on?C.accent:C.textMuted});
  const presets=[
    {rot:"Este mês",ini:primeiroDoMes(),fim:fmtISO(new Date())},
    {rot:"Mês passado",...(()=>{const h=new Date();return {ini:fmtISO(new Date(h.getFullYear(),h.getMonth()-1,1)),fim:fmtISO(new Date(h.getFullYear(),h.getMonth(),0))};})()},
    {rot:"Últimos 7 dias",ini:diasAtras(6),fim:fmtISO(new Date())},
  ];
  const corDoIndice=p=>p===null?C.textDim:p>=95?C.green:p>=85?C.amber:C.red;
  const ROTULO={ISAPa:"ISAPa · água",ISAPe:"ISAPe · esgoto",ISAPr:"ISAPr · reposição"};

  /* a lista que abre ao clicar numa frente */
  const listaFrente=useMemo(()=>{
    if(!idg||!frenteSel)return null;
    const g=idg.linhas.filter(r=>r.indicador===frenteSel);
    const sep=v=>g.filter(r=>v==="EXP"?(r.veredito!=="DENTRO"&&r.veredito!=="FORA"):r.veredito===v)
                  .sort((a,b)=>(Number(b.tempo_atendimento)-Number(b.prazo))-(Number(a.tempo_atendimento)-Number(a.prazo)));
    return {FORA:sep("FORA"),DENTRO:sep("DENTRO"),EXP:sep("EXP")};
  },[idg,frenteSel]);

  /* ── a árvore, no formato do painel da Sabesp ───────────────
     IDA = ISAPa, IDE = ISAPe, IDR = ISAPr: no nosso contrato os IQES e o
     ICERP não se aplicam (aparecem com X no painel deles), então cada ID
     é o seu ISAP. O IDG é a média simples dos três.

     O painel da Sabesp mostra um nó "Média ID" entre o IDG e os três, com
     o mesmo valor do IDG — porque o IRA, que seria o outro lado da conta,
     está zerado no nosso contrato. Dois nós com o mesmo número não dizem
     nada, então aqui ficou um só.                                       */
  const LIN="#334155";
  const pct=v=>v===null||v===undefined?"—":v.toFixed(2)+"%";
  const ID_DE={ISAPa:"IDA",ISAPe:"IDE",ISAPr:"IDR"};
  const SEM_USO={ISAPa:["IQESa"],ISAPe:["IQESe"],ISAPr:["IQESr","ICERP"]};

  const No=({cod,valor,sub,cor,ativo,onClick,w=152,alt})=>
    <div onClick={onClick} title={onClick?"ver os serviços":undefined}
      style={{width:w,borderRadius:8,overflow:"hidden",background:C.card,transition:"box-shadow .15s,border-color .15s",
        border:`1px solid ${ativo?C.accent:C.border}`,cursor:onClick?"pointer":"default",
        boxShadow:ativo?`0 0 0 3px ${A(C.accent,"22")}`:"none"}}>
      <div style={{background:ativo?C.accent:C.headerBg,color:ativo?"#fff":C.textMuted,
        fontSize:11,fontWeight:800,letterSpacing:.4,padding:"4px 0",textAlign:"center"}}>{cod}</div>
      <div style={{padding:alt?"7px 6px":"10px 6px",textAlign:"center"}}>
        <div style={{fontSize:alt?19:26,fontWeight:800,lineHeight:1.1,color:cor}}>{valor}</div>
        {sub&&<div style={{fontSize:10.5,color:C.textDim,marginTop:3,lineHeight:1.3}}>{sub}</div>}
      </div>
    </div>;

  const XNo=({cod})=>
    <div title="não se aplica neste contrato"
      style={{width:62,borderRadius:8,overflow:"hidden",border:`1px solid ${C.border}`,background:C.cardAlt,opacity:.55}}>
      <div style={{background:C.headerBg,color:C.textDim,fontSize:9.5,fontWeight:700,padding:"4px 0",textAlign:"center"}}>{cod}</div>
      <div style={{padding:"9px 0",textAlign:"center",fontSize:15,color:C.red,fontWeight:800}}>✕</div>
    </div>;

  const Tronco=({h=16})=><div style={{width:2,height:h,background:LIN,margin:"0 auto"}}/>;
  const Garfo=({h=18})=>
    <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",height:h}}>
      {[0,1,2].map(i=>
        <div key={i} style={{position:"relative"}}>
          <div style={{position:"absolute",top:0,left:i===0?"50%":0,right:i===2?"50%":0,height:2,background:LIN}}/>
          <div style={{position:"absolute",top:0,height:h,left:"calc(50% - 1px)",width:2,background:LIN}}/>
        </div>)}
    </div>;
  const Col3=({children})=><div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)"}}>{children}</div>;

  const VER={FORA:{rot:"Fora do prazo",cor:C.red},DENTRO:{rot:"Dentro do prazo",cor:C.green},
             EXP:{rot:"Expurgado",cor:C.textMuted}};

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14,flexWrap:"wrap"}}>
      <span style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:"rgba(139,92,246,0.1)",color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.25)",fontWeight:700}}>🔒 restrito</span>
      <span style={{fontSize:12,color:C.textDim}}>{sess.perfil?.nome||sess.perfil?.email}</span>
      {conta&&(()=>{ const q=quandoDaConta(conta.refeito_em);
        return conta.valendo
          ? <span data-idg-conta data-valendo="sim" title="O robô de execuções refaz esta conta toda noite, depois de buscar as baixas. O que foi baixado depois dessa hora entra na próxima rodada."
              style={{fontSize:12,color:C.textDim,marginLeft:"auto"}}>Conta feita às {q.hora} de {q.dia}</span>
          : <span data-idg-conta data-valendo="nao" title="A conta pronta só vale por 36 horas. Passando disso a aba volta a calcular na hora, como era antes — o número está certo, só demora mais."
              style={{fontSize:12,color:C.amber,fontWeight:700,marginLeft:"auto"}}>⚠ A conta pronta é de {q.dia} às {q.hora} e o robô de execuções não a refez — a aba está lendo direto do banco, mais devagar</span>;
      })()}
    </div>

    {/* filtros */}
    <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"12px 16px",marginBottom:14,display:"flex",flexDirection:"column",gap:10}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Período</span>
        {presets.map(p=><button key={p.rot} onClick={()=>{setIni(p.ini);setFim(p.fim);}} style={btn(ini===p.ini&&fim===p.fim)}>{p.rot}</button>)}
        <span style={{width:1,height:18,background:C.border,margin:"0 2px"}}/>
        <input type="date" value={ini} max={fim} onChange={e=>setIni(e.target.value)} style={dateInputStyle}/>
        <input type="time" value={horaIni} onChange={e=>setHoraIni(e.target.value)} style={{...dateInputStyle,width:84}} title="hora inicial do corte"/>
        <span style={{color:C.textDim,fontSize:12}}>até</span>
        <input type="date" value={fim} min={ini} onChange={e=>setFim(e.target.value)} style={dateInputStyle}/>
        <input type="time" value={horaFim} onChange={e=>setHoraFim(e.target.value)} style={{...dateInputStyle,width:84}} title="hora final do corte — a planilha da Sabesp é tirada num instante, não num dia"/>
        {(horaIni!=="00:00"||horaFim!=="23:59")&&
          <button onClick={()=>{setHoraIni("00:00");setHoraFim("23:59");}}
            style={{...btn(false),color:C.amber,borderColor:`${A(C.amber,"55")}`}}
            title="voltar ao dia inteiro">corte por hora ✕</button>}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Unidade</span>
        {UNITS.map(u=><button key={u.id} onClick={()=>setUnidade(u.id)} style={btn(unidade===u.id)}>{u.label}</button>)}
        {semEspelho&&<span style={{fontSize:11,color:C.amber}}>falta rodar o <code>sql/isap_espelho.sql</code></span>}
      </div>
    </div>

    {erro&&<div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,padding:"12px 16px",marginBottom:14,fontSize:12,color:C.red,lineHeight:1.5}}>
      Não consegui ler o IDG: {erro}
      <div style={{color:C.textMuted,marginTop:6}}>Se fala em relação inexistente, faltou rodar <code>sql/isap_regua.sql</code> e <code>sql/isap_execucao.sql</code>.</div>
    </div>}

    {loading&&<div style={{textAlign:"center",padding:"40px 0",color:C.textDim,fontSize:13}}>Calculando o IDG…</div>}

    {!loading&&idg&&<>
      {/* ── a árvore ── */}
      <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"22px 16px 18px",marginBottom:14,overflowX:"auto"}}>
        <div style={{minWidth:580,maxWidth:760,margin:"0 auto"}}>
          <div style={{display:"flex",justifyContent:"center"}}>
            <No cod="IDG" valor={pct(idg.media)} cor={corDoIndice(idg.media)} w={200}
                sub="como a Sabesp mede"/>
          </div>
          <Tronco h={18}/>
          <Garfo/>
          <Col3>{idg.frentes.map(f=>
            <div key={f.id} style={{display:"flex",justifyContent:"center"}}>
              <No cod={ID_DE[f.id]} valor={pct(f.pct)} cor={corDoIndice(f.pct)} w={120} alt/>
            </div>)}</Col3>
          <Col3>{idg.frentes.map(f=><div key={f.id}><Tronco h={16}/></div>)}</Col3>
          <Col3>{idg.frentes.map(f=>
            <div key={f.id} style={{display:"flex",justifyContent:"center",gap:6,alignItems:"flex-start"}}>
              <No cod={f.id} valor={pct(f.pct)} cor={corDoIndice(f.pct)} w={122} alt
                  sub={`${f.dentro} dentro · ${f.fora} fora`}
                  ativo={frenteSel===f.id}
                  onClick={()=>{setFrenteSel(frenteSel===f.id?null:f.id);setAba("FORA");}}/>
              {SEM_USO[f.id].map(x=><XNo key={x} cod={x}/>)}
            </div>)}</Col3>
          <div style={{textAlign:"center",fontSize:11,color:C.textDim,marginTop:14}}>
            clique em ISAPa, ISAPe ou ISAPr para ver os serviços
          </div>
        </div>
      </div>

      {/* ── a previsão do fechamento ── */}
      {!ehEsteMes&&<div data-prev-fora-do-mes style={{fontSize:12,color:C.textDim,margin:"-4px 2px 14px"}}>A previsão do fechamento só aparece em <b style={{color:C.textMuted}}>Este mês</b>, com o dia inteiro: ela junta o que já foi executado com a carteira de agora.</div>}
      {previsao&&(()=>{
        const n2=v=>v===null||v===undefined?"":v.toFixed(2);
        const br2=v=>v===null||v===undefined?"—":v.toFixed(2).replace(".",",")+"%";
        const quad=(rot,v,sub,dest)=><div style={{flex:"1 1 150px",padding:"10px 14px",borderRadius:10,border:`1px solid ${dest?A(C.accent,"66"):C.border}`,background:C.cardAlt}}>
          <div style={{fontSize:11,color:C.textDim,fontWeight:700}}>{rot}</div>
          <div style={{fontSize:25,fontWeight:800,lineHeight:1.2,color:corDoIndice(v)}}>{br2(v)}</div>
          <div style={{fontSize:10.5,color:C.textDim,lineHeight:1.35}}>{sub}</div></div>;
        const th={padding:"6px 10px",fontSize:10.5,fontWeight:700,color:C.textDim,textAlign:"right",textTransform:"uppercase",letterSpacing:.4,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"};
        const td={padding:"7px 10px",fontSize:12.5,textAlign:"right",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"};
        const custo=custoDeUmFora(meta);
        const nomeMes=new Date().toLocaleDateString("pt-BR",{month:"long"});
        return <div data-prev data-prev-hoje={n2(previsao.hoje)} data-prev-ritmo={n2(previsao.ritmo)} data-prev-melhor={n2(previsao.melhor)} data-prev-pior={n2(previsao.pior)}
          style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"14px 16px",marginBottom:14}}>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:10}}>
            <span style={{fontSize:13,fontWeight:800,color:C.text}}>Previsão do fechamento de {nomeMes}</span>
            <span style={{fontSize:11.5,color:C.textDim}}>o que já foi executado + o que está aberto na carteira agora</span>
            <span style={{flex:1}}/>
            <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,fontWeight:700,color:C.textMuted}}>Meta
              <input data-prev-meta type="number" min="1" max="100" step="0.5" value={meta} onChange={e=>{const v=Number(e.target.value);if(v>0&&v<=100)trocaMeta(v);}}
                style={{...dateInputStyle,width:70,textAlign:"right",fontWeight:800}}/> %</label>
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:12}}>
            {quad("Hoje",previsao.hoje,"o índice do que já foi executado")}
            {quad("No ritmo do mês",previsao.ritmo,"os que vencem até o fim do mês saem no prazo na mesma proporção de até aqui",true)}
            {quad("Se salvar todos",previsao.melhor,"todos os que ainda vencem neste mês executados a tempo")}
            {quad("Se perder todos",previsao.pior,"todos os que ainda vencem neste mês estouram")}
          </div>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr>
              <th style={{...th,textAlign:"left"}}>Frente</th><th style={th}>Hoje</th>
              <th style={th} title="Abertos na carteira que JÁ estouraram o prazo: entram como fora no dia em que forem baixados">Dívida</th>
              <th style={th} title="Abertos que ainda estão no prazo e vencem até o fim do mês">Dá para salvar</th>
              <th style={th}>No ritmo</th><th style={th}>Melhor</th><th style={th}>Pior</th>
              <th style={th} title="Quantos serviços NO PRAZO faltam para a frente chegar à meta, sem nenhum fora novo e com a dívida inteira baixada">Faltam para {String(meta).replace(".",",")}%</th>
            </tr></thead>
            <tbody>{previsao.frentes.map(f=>{
              const vazia=f.dentro+f.fora+f.divida+f.salvaveis===0;
              const falta=vazia?0:faltamParaMeta(f,meta);
              const tem=f.salvaveis+f.depois;
              return <tr key={f.id} data-prev-frente={f.id} data-divida={f.divida} data-salvaveis={f.salvaveis} data-faltam={falta===null?"impossivel":falta}>
                <td style={{...td,textAlign:"left",fontWeight:700}}>{ROTULO[f.id]}</td>
                {vazia?<td colSpan={7} style={{...td,textAlign:"left",color:C.textDim}}>sem serviço executado nem aberto nesta frente</td>:<>
                  <td style={{...td,fontWeight:700,color:corDoIndice(f.hoje)}}>{br2(f.hoje)}</td>
                  <td style={{...td,color:f.divida?C.red:C.textDim,fontWeight:f.divida?700:400}}>{f.divida}</td>
                  <td style={{...td,color:f.salvaveis?C.amber:C.textDim,fontWeight:f.salvaveis?700:400}}>{f.salvaveis}</td>
                  <td style={{...td,fontWeight:700,color:corDoIndice(f.ritmo)}}>{br2(f.ritmo)}</td>
                  <td style={{...td,color:corDoIndice(f.melhor)}}>{br2(f.melhor)}</td>
                  <td style={{...td,color:corDoIndice(f.pior)}}>{br2(f.pior)}</td>
                  <td style={{...td,fontWeight:700,color:falta===0?C.green:C.text}}>
                    {falta===0?"já está":falta===null?"não dá mais":<>{falta} no prazo{falta>tem&&<span style={{fontWeight:400,color:C.textDim}}> · a carteira tem {tem}</span>}</>}</td>
                </>}
              </tr>;})}</tbody>
          </table>
          <div style={{fontSize:11.5,color:C.textDim,lineHeight:1.55,marginTop:10}}>
            {custo!==null&&<>Cada serviço fora do prazo custa <b style={{color:C.textMuted}}>{custo.toFixed(1).replace(".",",")}</b> no prazo para a frente manter {String(meta).replace(".",",")}%. </>}
            As três previsões contam a dívida inteira como baixada neste mês. Não sabem o que ainda vai entrar até o fim do mês (supõem o mesmo ritmo) nem os expurgos, que só aparecem depois da baixa.
            {previsao.semRegua>0&&<> {previsao.semRegua} serviço(s) abertos estão fora da régua do contrato e não entram.</>}
            {!previsao.completo&&<> A média de hoje não tem as três frentes.</>}
          </div>
          {previsao.lista.length>0&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:9}}>
            <button data-prev-ver-lista onClick={()=>setVerSalvaveis(v=>!v)} style={{background:"none",border:"none",padding:0,cursor:"pointer",fontSize:12.5,fontWeight:700,color:C.amber}}>
              {verSalvaveis?"▾":"▸"} Os {previsao.lista.length} que ainda dá para salvar neste mês, do que vence primeiro</button>
            {verSalvaveis&&<div style={{maxHeight:380,overflowY:"auto",marginTop:8}}>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr style={{position:"sticky",top:0,background:C.card}}>
                  {["Vence em","OS","Serviço","Frente","Endereço","Bairro"].map(h=><th key={h} style={{...th,textAlign:"left"}}>{h}</th>)}
                  <th style={th} title="Quanto o IDG do mês muda entre salvar e perder este serviço, em pontos percentuais">Vale no IDG</th></tr></thead>
                <tbody>{previsao.lista.map((x,i)=><tr key={i} data-prev-linha={x.r["Número OS"]}>
                  <td style={{...td,textAlign:"left",fontWeight:700,color:C.amber}}>{dataHoraBR(x.viraMs)}</td>
                  <td style={{...td,textAlign:"left",fontWeight:600,color:C.accent}}>{x.r["Número OS"]}</td>
                  <td style={{...td,textAlign:"left",maxWidth:240,overflow:"hidden",textOverflow:"ellipsis"}} title={x.r["TSS"]}>{x.r["TSS"]}</td>
                  <td style={{...td,textAlign:"left",color:C.textMuted}}>{x.indicador}</td>
                  <td style={{...td,textAlign:"left",whiteSpace:"normal"}}>{String(x.r["Endereço"]||"").trim()}, {x.r["Número"]??""}</td>
                  <td style={{...td,textAlign:"left",color:C.textMuted}}>{x.r["Bairro"]}</td>
                  <td style={{...td,fontWeight:700}}>{x.peso===null?"—":x.peso.toFixed(2).replace(".",",")+" pt"}</td>
                </tr>)}</tbody>
              </table>
            </div>}
          </div>}
        </div>;
      })()}

      {/* ── a lista da frente escolhida ── */}
      {frenteSel&&listaFrente&&(()=>{
        const lista=listaFrente[aba]||[];
        const f=idg.frentes.find(x=>x.id===frenteSel);
        return <div style={{background:C.card,borderRadius:12,border:`1px solid ${A(C.accent,"55")}`,marginBottom:14,overflow:"hidden"}}>
          <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
            <span style={{fontSize:13,fontWeight:800,color:C.text}}>{ROTULO[frenteSel]}</span>
            <span style={{fontSize:12,color:corDoIndice(f?.pct??null),fontWeight:800}}>{pct(f?.pct??null)}</span>
            <span style={{flex:1}}/>
            {["FORA","DENTRO","EXP"].map(k=>{
              const on=aba===k,n=listaFrente[k].length;
              return <button key={k} onClick={()=>setAba(k)} disabled={!n}
                style={{padding:"4px 11px",borderRadius:7,fontSize:11.5,fontWeight:700,cursor:n?"pointer":"default",
                  border:`1px solid ${on?VER[k].cor:C.border}`,background:on?A(VER[k].cor,"18"):C.cardAlt,
                  color:on?VER[k].cor:C.textDim,opacity:n?1:.4}}>{VER[k].rot} · {n}</button>;
            })}
            <button onClick={()=>setFrenteSel(null)} style={{padding:"4px 9px",borderRadius:7,fontSize:12,fontWeight:700,
              cursor:"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:C.textDim}}>fechar</button>
          </div>
          <div style={{maxHeight:460,overflowY:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
              <thead><tr style={{position:"sticky",top:0,background:C.headerBg,zIndex:1}}>
                {["Dia","OS","Serviço","Como encerrou","Tempo","Prazo","Bairro"].map((h,i)=>
                  <th key={h} style={{padding:"7px 10px",textAlign:i>=4&&i<=5?"right":"left",color:C.textDim,
                    fontSize:10.5,textTransform:"uppercase",letterSpacing:0.4,fontWeight:700,
                    borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{h}</th>)}
              </tr></thead>
              <tbody>
                {lista.slice(0,400).map((r,i)=>{
                  const u=r.tipo_prazo==="DC"?"d":"h";
                  const estourou=Number(r.tempo_atendimento)>Number(r.prazo);
                  return <tr key={r.numero_os+"-"+r.cod_tss+"-"+i} style={{borderBottom:`1px solid ${C.border}`}}>
                    <td style={{padding:"6px 10px",color:C.textDim,whiteSpace:"nowrap"}}>{String(r.dia||"").slice(8,10)}/{String(r.dia||"").slice(5,7)}</td>
                    <td style={{padding:"6px 10px",color:C.textMuted,whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums"}}>{r.numero_os}</td>
                    <td style={{padding:"6px 10px",color:C.text,maxWidth:240,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={r.tss}>{r.tss}</td>
                    <td style={{padding:"6px 10px",color:C.textMuted,maxWidth:220,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={r.resultado}>{r.resultado||"—"}</td>
                    <td style={{padding:"6px 10px",textAlign:"right",fontWeight:800,whiteSpace:"nowrap",
                      color:aba==="EXP"?C.textMuted:estourou?C.red:C.green}}>{r.tempo_atendimento}{u}</td>
                    <td style={{padding:"6px 10px",textAlign:"right",color:C.textDim,whiteSpace:"nowrap"}}>{r.prazo}{u}</td>
                    <td style={{padding:"6px 10px",color:C.textDim,maxWidth:140,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.bairro||""}</td>
                  </tr>;
                })}
              </tbody>
            </table>
            {!lista.length&&<div style={{padding:"26px",textAlign:"center",color:C.textDim,fontSize:12}}>nenhum serviço aqui</div>}
            {lista.length>400&&<div style={{padding:"8px 16px",fontSize:11,color:C.textDim,textAlign:"center"}}>
              mostrando 400 de {lista.length}
            </div>}
          </div>
        </div>;
      })()}

      {/* ── os dois números que a planilha deles não tem ── */}
      <div style={{display:"flex",gap:12,flexWrap:"wrap",marginBottom:14}}>
        {divida&&<div onClick={()=>setVerDivida(!verDivida)}
          style={{flex:"1 1 260px",minWidth:250,background:C.card,borderRadius:12,cursor:"pointer",
            border:`1px solid ${divida.total?C.redBorder:C.border}`,padding:"12px 16px"}}>
          <div style={{display:"flex",alignItems:"baseline",gap:9}}>
            <span style={{fontSize:24,fontWeight:800,color:divida.total?C.red:C.green,lineHeight:1}}>{divida.total}</span>
            <span style={{fontSize:12,fontWeight:700,color:C.text}}>na dívida da carteira</span>
            <span style={{flex:1}}/>
            <span style={{fontSize:14,color:C.textDim}}>{verDivida?"▾":"▸"}</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4}}>abertos que já passaram do prazo — perda certa quando baixarem</div>
          {verDivida&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:9}}>
            <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:8}}>
              {["ISAPa","ISAPe","ISAPr"].map(k=>divida.conta[k]&&
                <span key={k} style={{fontSize:11.5,color:C.textMuted}}>
                  <b style={{color:divida.conta[k].venc?C.red:C.textMuted,fontSize:14}}>{divida.conta[k].venc}</b>
                  {" de "}{divida.conta[k].abertos} · {k}
                </span>)}
            </div>
            {divida.vencidos.slice(0,8).map((v,i)=>
              <div key={i} style={{display:"flex",gap:8,alignItems:"baseline",padding:"3px 0",fontSize:11.5}}>
                <span style={{color:C.red,fontWeight:800,minWidth:52}}>+{v.excesso}{v.unidade}</span>
                <span style={{color:C.textMuted,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{v.tss}</span>
                <span style={{color:C.textDim,fontSize:10.5}}>{v.os}</span>
              </div>)}
          </div>}
        </div>}

        {espelho&&escondido&&<div onClick={()=>setVerEscondido(!verEscondido)}
          style={{flex:"1 1 260px",minWidth:250,background:C.card,borderRadius:12,cursor:"pointer",
            border:`1px solid ${A(C.amber,"44")}`,padding:"12px 16px"}}>
          <div style={{display:"flex",alignItems:"baseline",gap:9}}>
            <span style={{fontSize:24,fontWeight:800,color:C.amber,lineHeight:1}}>{escondido.casos}</span>
            <span style={{fontSize:12,fontWeight:700,color:C.text}}>que o espelho esconde</span>
            <span style={{flex:1}}/>
            <span style={{fontSize:14,color:C.textDim}}>{verEscondido?"▾":"▸"}</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4}}>
            vazamentos resolvidos com troca de ramal · {escondido.fora} fora do prazo · {Math.round(escondido.horas/24)} dias de espera
          </div>
          {verEscondido&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:9}}>
            {escondido.lista.slice(0,8).map((v,i)=>
              <div key={i} style={{display:"flex",gap:8,alignItems:"baseline",padding:"3px 0",fontSize:11.5}}>
                <span style={{color:C.amber,fontWeight:800,minWidth:46}}>{v.tempo_atendimento}h</span>
                <span style={{color:C.textMuted,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{v.tss}</span>
                <span style={{color:C.textDim,fontSize:10.5}}>{v.numero_os}</span>
              </div>)}
          </div>}
        </div>}

        {quaseDeu>0&&<div style={{flex:"1 1 200px",minWidth:190,background:C.card,borderRadius:12,
          border:`1px solid ${A(C.amber,"33")}`,padding:"12px 16px"}}>
          <div style={{display:"flex",alignItems:"baseline",gap:9}}>
            <span style={{fontSize:24,fontWeight:800,color:C.amber,lineHeight:1}}>{quaseDeu}</span>
            <span style={{fontSize:12,fontWeight:700,color:C.text}}>quase deram</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4}}>estouraram por uma unidade só — um dia, uma hora</div>
        </div>}
      </div>

      {/* ── onde está sendo perdido ── */}
      {ofensores&&(ofensores.porMotivo.length>0||ofensores.porTss.length>0)&&
      <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:14}}>
        {[["Por que a OS encerrou",ofensores.porMotivo],["Por serviço",ofensores.porTss]].map(([titulo,lista])=>
          <div key={titulo} style={{flex:"1 1 340px",minWidth:300,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
            <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{fontSize:12,fontWeight:800,color:C.text}}>{titulo}{frenteSel?` · ${frenteSel}`:""}</span>
              <span style={{fontSize:11,color:C.textDim}}>fora / total</span>
            </div>
            {lista.map((o,i)=>
              <div key={o.nome} style={{padding:"8px 16px",borderBottom:i<lista.length-1?`1px solid ${C.border}`:"none",
                display:"flex",alignItems:"center",gap:10,fontSize:12}}>
                <span style={{flex:1,minWidth:0,color:C.text,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{o.nome}</span>
                <span style={{color:C.red,fontWeight:800,minWidth:36,textAlign:"right"}}>{o.fora}</span>
                <span style={{color:C.textDim,minWidth:40,textAlign:"right"}}>/{o.total}</span>
                <span style={{color:o.pct>=30?C.red:C.textMuted,minWidth:46,textAlign:"right",fontWeight:700}}>{o.pct.toFixed(0)}%</span>
              </div>)}
            {!lista.length&&<div style={{padding:"20px",textAlign:"center",color:C.textDim,fontSize:12}}>nada fora do prazo</div>}
          </div>)}
      </div>}

    </>}
  </div>;
}
