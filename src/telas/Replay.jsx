/* ════════════════════════════════════════════════════════════
   Replay.jsx — o Replay do dia (janela da aba Produção) e as peças
   de mapa que o Modo TV também usa.

   (Bryan, 29/12/2026, depois de ver a demonstração: "pode colocar as
   outras duas modificações".)

   O dia inteiro em meio minuto: cada baixa do relatório de execuções
   acende no mapa na hora em que foi dada, a linha liga os serviços de
   cada equipe, e ao lado correm os números, as equipes que mais
   executaram e as últimas baixas. A conta é do src/replayDia.js.

   É DESENHADO NUM <canvas>, FORA DO REACT: são centenas de pontos
   redesenhados sessenta vezes por segundo. O React só cuida do que
   muda de minuto em minuto (os números, a lista, o relógio).

   AS CORES SÃO FIXAS, escuras, nos dois temas — é uma tela própria,
   como o cartão do Fechamento, não uma aba.

   O ponto de cada baixa vem da nossa base (ver o replayDia.js). A
   baixa sem ponto conta nos números e na lista e não é desenhada; a
   janela diz quantas são.

   Esta tela só importa do núcleo. A Produção e a TV a usam "para
   baixo"; ela não importa de nenhuma das duas.
   ════════════════════════════════════════════════════════════ */
import { useState, useRef, useMemo, useEffect, useImperativeHandle, forwardRef, useCallback } from "react";
import { MAPA_SETORES, PROJ } from "../data/mapaSetores";
import { SUPABASE_URL, HEADERS } from "../supabase.js";
import { fetch, carregarRuas, acharCoord, ruaKey, coordCache, VALID_ATCS, UNITS, fmtISO, diasAtras, fmtDiaFull } from "../nucleo.jsx";
import { montarReplay, estadoEm, histograma, enquadrar, fazerPontoDe, partirEndereco, nomeCurto, horaDoMinuto, corDaEquipe, TIPO } from "../replayDia.js";
import { escalaDa, emCasa, aproximarEm, arrastar, nomesDasRuas } from "../mapaCamera.js";

export const P={bg:"#0b1220",fundo:"#070c16",card:"#131c2e",card2:"#0f1727",bd:"#22304a",tx:"#e8eef8",mu:"#93a4bd",dim:"#64748b",
  az:"#4aa8ff",vd:"#34d399",vm:"#ff7a7a",am:"#fbbf24",cz:"#8a97ab"};
export const COR_TIPO=[P.vd,P.am,P.cz];
export const FONTE_TELA="'Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif";
const NUM={fontVariantNumeric:"tabular-nums"};
export const CAIXA=[MAPA_SETORES.viewBox_w,MAPA_SETORES.viewBox_h];
const SEM=["domingo","segunda-feira","terça-feira","quarta-feira","quinta-feira","sexta-feira","sábado"];
const MES=["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
export function dataPorExtensoDoDia(iso){
  const [a,m,d]=String(iso||"").split("-").map(Number); if(!a||!m||!d) return "";
  return `${SEM[new Date(a,m-1,d).getDay()]}, ${d} de ${MES[m-1]} de ${a}`;
}

/* As ruas do desenho (o mesmo arquivo do Mapa, do OpenStreetMap). São
   baixadas uma vez, quando a primeira tela que as usa abre. */
let _ruas=null;
export function useFundo(){
  const [ruas,setRuas]=useState(_ruas);
  useEffect(()=>{ if(_ruas) return; let vivo=true;
    import("../data/ruasMapa.json").then(m=>{ const j=m.default||m, casas=j.casas||10;
      // `nome` e `b` (a caixa da rua) servem ao mapa que aproxima: o nome é escrito de perto, e a caixa poupa desenhar a rua que está fora da tela
      _ruas=(j.r||[]).map(([c,ni,d])=>{ const p=new Float32Array(d.length); let x=0,y=0,x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
        for(let q=0;q+1<d.length;q+=2){ x+=d[q]; y+=d[q+1]; const ux=x/casas, uy=y/casas; p[q]=ux; p[q+1]=uy;
          if(ux<x0)x0=ux; if(ux>x1)x1=ux; if(uy<y0)y0=uy; if(uy>y1)y1=uy; }
        return {c,p,nome:(j.n&&j.n[ni])||"",b:[x0,y0,x1,y1]}; });
      if(vivo) setRuas(_ruas); }).catch(()=>{ /* sem as ruas o mapa fica só com os setores */ });
    return()=>{ vivo=false; }; },[]);
  return ruas;
}

/* ── o mapa ───────────────────────────────────────────────
   `desenhar(t)`        o dia até o minuto t (replay)
   `desenharPontos(l,s,d)` uma lista parada de pontos {x,y,cor,r,pulsa}
                        (a carteira de agora, no Modo TV); s = segundos,
                        para o pulso; d = o ponto em destaque (o que
                        está embaixo do mouse), se houver.
   O que foi desenhado fica escrito no próprio <canvas> (data-…), para
   o teste conferir sem ler pixel.

   COM `mexe`, O MAPA APROXIMA E ARRASTA (Bryan, 29/12/2026, 13:38, sobre
   o Modo TV: "ser possível aproximar dos endereços igual é na aba mapa
   e passar o mouse e saber do que se trata"). Roda do mouse aproxima em
   volta do ponteiro, arrastar move, dois cliques voltam ao mapa
   inteiro. A câmera mora aqui dentro, fora do React (arrastar não pode
   refazer a tela); a conta é do src/mapaCamera.js. Com `nomes`, as
   ruas ganham o nome quando a câmera para — só os que cabem.
   `quadro` é a "casa": o que o mapa mostra quando ninguém mexeu. */
const LIMITE=[0,0,MAPA_SETORES.viewBox_w,MAPA_SETORES.viewBox_h];
export const MapaDoDia=forwardRef(function MapaDoDia({rep,ruas,quadro,gordo=1,mexe=false,nomes=false,aoMexer},ref){
  const cvRef=useRef(null), st=useRef({W:0,H:0,base:null,chave:"",k:1,ox:0,oy:0,cam:null,mudou:0,comNomes:true});
  const q=quadro||[0,0,CAIXA[0],CAIXA[1]];
  const vivo=useRef({}); vivo.current={q,aoMexer};
  const medir=useCallback(()=>{
    const cv=cvRef.current; if(!cv) return false;
    const r=cv.getBoundingClientRect(), dpr=Math.min(2,window.devicePixelRatio||1);
    if(!r.width||!r.height) return false;
    const s=st.current, cam=s.cam;
    const W=Math.round(r.width*dpr), H=Math.round(r.height*dpr),
      chave=W+"x"+H+"|"+q.join(",")+"|"+(ruas?ruas.length:0)+"|"+(cam?cam.cx.toFixed(3)+","+cam.cy.toFixed(3)+","+cam.z.toFixed(4):"casa");
    if(chave===s.chave&&s.base) return true;
    if(cv.width!==W||cv.height!==H){ cv.width=W; cv.height=H; }
    const {k,ox,oy}=escalaDa(cam,q,W,H), v=[-ox/k,-oy/k,(W-ox)/k,(H-oy)/k], zoom=cam?cam.z:1;
    const base=s.base&&s.base.width===W&&s.base.height===H?s.base:document.createElement("canvas");
    if(base.width!==W||base.height!==H){ base.width=W; base.height=H; }
    const b=base.getContext("2d"); b.clearRect(0,0,W,H);
    b.fillStyle="#111b2e"; b.strokeStyle="#3a4f78"; b.lineWidth=Math.max(1,Math.min(3,k*1.2)); b.lineJoin="round";
    for(const se of MAPA_SETORES.setores){ b.beginPath(); se.pontos.forEach((p,i)=>i?b.lineTo(ox+p[0]*k,oy+p[1]*k):b.moveTo(ox+p[0]*k,oy+p[1]*k)); b.closePath(); b.fill(); b.stroke(); }
    // de perto as ruas ficam mais claras e mais largas: é nelas que se lê o endereço
    if(ruas){ const perto=(W/k)*(H/k)<0.5*CAIXA[0]*CAIXA[1], claro=zoom>=2;
      for(const c of [3,2,1,0]){ if(c===3&&!perto) continue;
        b.strokeStyle=claro?(c>=2?"#2c3d62":c===1?"#3c5482":"#4e6a9b"):(c>=2?"#1d2a47":c===1?"#27375a":"#34496f");
        b.lineWidth=Math.max(.5,Math.min((c>=2?2:c===1?3:4)*(claro?1.8:1),k*(c>=2?.5:c===1?1:1.6))); b.beginPath();
        for(const l of ruas){ if(l.c!==c) continue; if(l.b&&(l.b[2]<v[0]||l.b[0]>v[2]||l.b[3]<v[1]||l.b[1]>v[3])) continue;
          const p=l.p; b.moveTo(ox+p[0]*k,oy+p[1]*k); for(let i=2;i<p.length;i+=2) b.lineTo(ox+p[i]*k,oy+p[i+1]*k); }
        b.stroke(); } }
    Object.assign(s,{W,H,base,chave,k,ox,oy,v,mudou:performance.now(),comNomes:!(nomes&&ruas)});
    cv.dataset.zoom=zoom.toFixed(2); cv.dataset.nomes="0";
    return true;
  },[ruas,nomes,q[0],q[1],q[2],q[3]]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Os nomes esperam a câmera parar (140 ms): recalcular a cada quadro
     do arrasto faria a letra pular. São escritos na base, uma vez. */
  const porNomes=useCallback(()=>{
    const s=st.current; if(s.comNomes||!s.base||performance.now()-s.mudou<140) return;
    s.comNomes=true;
    const b=s.base.getContext("2d"), f=Math.max(1.2,s.W/600); let fonte=0;      // a letra acompanha o tamanho do painel: de longe, 13 px não se lê
    const lista=nomesDasRuas({ruas,vista:s.v,k:s.k,f,largura:(nome,px)=>{ if(px!==fonte){ fonte=px; b.font=`600 ${px}px ${FONTE_TELA}`; } return b.measureText(nome).width; }});
    b.textAlign="center"; b.textBaseline="middle"; b.lineJoin="round"; b.strokeStyle="#0b1220"; b.fillStyle="#dbe6f5";
    for(const n of lista){ b.save(); b.translate(s.ox+n.x*s.k,s.oy+n.y*s.k); b.rotate(n.ang); b.font=`600 ${n.px}px ${FONTE_TELA}`; b.lineWidth=n.px*0.34;
      b.strokeText(n.nome,0,0); b.fillText(n.nome,0,0); b.restore(); }
    if(cvRef.current) cvRef.current.dataset.nomes=String(lista.length);
  },[ruas]);

  const desenhar=useCallback(t=>{
    if(!medir()) return; const cv=cvRef.current, ctx=cv.getContext("2d"), {W,H,base,k,ox,oy}=st.current;
    ctx.clearRect(0,0,W,H); ctx.drawImage(base,0,0);
    let pontos=0, n=0;
    if(rep){
      const X=e=>ox+e.x*k, Y=e=>oy+e.y*k, esc=Math.max(1,W/900)*gordo;
      const porEq=new Map();
      for(const e of rep.ev){ if(e.t>t) break; n++; if(e.x==null) continue; let l=porEq.get(e.eq); if(!l){ l=[]; porEq.set(e.eq,l); } l.push(e); }
      ctx.lineJoin="round"; ctx.lineCap="round";
      for(const [eq,l] of porEq){ if(l.length<2) continue; ctx.strokeStyle=corDaEquipe(eq); ctx.globalAlpha=.34; ctx.lineWidth=1.3*esc;
        ctx.beginPath(); l.forEach((e,i)=>i?ctx.lineTo(X(e),Y(e)):ctx.moveTo(X(e),Y(e))); ctx.stroke(); }
      ctx.globalAlpha=1;
      for(const l of porEq.values()) for(const e of l){ const idade=t-e.t; pontos++;
        ctx.fillStyle=COR_TIPO[e.tipo]; ctx.globalAlpha=idade>120?.55:.95; ctx.beginPath(); ctx.arc(X(e),Y(e),(e.tipo===TIPO.EXECUTADO?3.1:2.6)*esc,0,7); ctx.fill();
        if(idade<25&&!e.semHora){ const f=idade/25; ctx.globalAlpha=(1-f)*.9; ctx.strokeStyle=COR_TIPO[e.tipo]; ctx.lineWidth=1.6*esc; ctx.beginPath(); ctx.arc(X(e),Y(e),(4+f*20)*esc,0,7); ctx.stroke(); } }
      ctx.globalAlpha=1;
      // onde cada equipe está: a última baixa dela, se foi há pouco
      for(const [eq,l] of porEq){ const u=l[l.length-1]; if(t-u.t>75||u.semHora) continue;
        ctx.strokeStyle="#fff"; ctx.lineWidth=1.4*esc; ctx.fillStyle=corDaEquipe(eq); ctx.beginPath(); ctx.arc(X(u),Y(u),5.2*esc,0,7); ctx.fill(); ctx.stroke(); }
    }
    cv.dataset.modo="replay"; cv.dataset.baixas=String(n); cv.dataset.pontos=String(pontos); cv.dataset.minuto=String(Math.floor(t));
  },[rep,medir,gordo]);

  const desenharPontos=useCallback((lista,seg=0,destaque=null)=>{
    if(!medir()) return; porNomes();
    const cv=cvRef.current, ctx=cv.getContext("2d"), {W,H,base,k,ox,oy,cam}=st.current;
    ctx.clearRect(0,0,W,H); ctx.drawImage(base,0,0);
    // de perto o ponto cresce um pouco (até 80%): é nele que o mouse tem de acertar
    const esc=Math.max(1,W/900)*gordo*(1+Math.min(.8,Math.log2(cam?cam.z:1)*.16)), f=(seg%2.4)/2.4;
    for(const p of lista||[]){ const x=ox+p.x*k, y=oy+p.y*k;
      if(x<-40||y<-40||x>W+40||y>H+40) continue;
      if(p.pulsa){ ctx.globalAlpha=(1-f)*.7; ctx.strokeStyle=p.cor; ctx.lineWidth=1.5*esc; ctx.beginPath(); ctx.arc(x,y,(4+f*13)*esc,0,7); ctx.stroke(); }
      ctx.globalAlpha=.95; ctx.fillStyle=p.cor; ctx.beginPath(); ctx.arc(x,y,(p.r||2.8)*esc,0,7); ctx.fill(); }
    ctx.globalAlpha=1;
    if(destaque){ ctx.strokeStyle="#fff"; ctx.lineWidth=1.7*esc; ctx.beginPath(); ctx.arc(ox+destaque.x*k,oy+destaque.y*k,((destaque.r||2.8)+2.6)*esc,0,7); ctx.stroke(); }
    // só escreve quando muda: atributo reescrito a cada desenho faz a página recalcular estilo à toa
    const np=String((lista||[]).length); if(cv.dataset.modo!=="pontos") cv.dataset.modo="pontos"; if(cv.dataset.pontos!==np) cv.dataset.pontos=np;
  },[medir,porNomes,gordo]);

  // ── a câmera: quem mexe é o mouse, direto no canvas ──
  const por=useCallback(cam=>{ const s=st.current, antes=s.cam; s.cam=emCasa(cam,vivo.current.q)?null:cam;
    if(antes!==s.cam) vivo.current.aoMexer?.(!!s.cam); },[]);
  useEffect(()=>{ if(!mexe) return; const cv=cvRef.current; if(!cv) return;
    const s=st.current; let arr=null;
    const no=e=>{ const r=cv.getBoundingClientRect(), f=s.W/(r.width||1); return [(e.clientX-r.left)*f,(e.clientY-r.top)*f]; };
    const roda=e=>{ e.preventDefault(); if(!s.W) return; const [px,py]=no(e); por(aproximarEm(s.cam,vivo.current.q,s.W,s.H,px,py,e.deltaY<0?1.3:1/1.3,LIMITE)); };
    const desce=e=>{ if(e.button!==0||!s.W) return; const [px,py]=no(e); arr={px,py,cam:s.cam,mexeu:false}; };
    // NÃO usar setPointerCapture (regra do Mapa, 17/11/2026): o arrasto ouve na janela
    const move=e=>{ if(!arr) return; const [px,py]=no(e); if(Math.abs(px-arr.px)>3||Math.abs(py-arr.py)>3) arr.mexeu=true;
      if(arr.mexeu) por(arrastar(arr.cam,vivo.current.q,s.W,s.H,px-arr.px,py-arr.py,LIMITE)); };
    const sobe=()=>{ arr=null; };
    const duplo=()=>por(null);
    cv.addEventListener("wheel",roda,{passive:false}); cv.addEventListener("pointerdown",desce); cv.addEventListener("dblclick",duplo);
    window.addEventListener("pointermove",move); window.addEventListener("pointerup",sobe); window.addEventListener("pointercancel",sobe);
    return()=>{ cv.removeEventListener("wheel",roda); cv.removeEventListener("pointerdown",desce); cv.removeEventListener("dblclick",duplo);
      window.removeEventListener("pointermove",move); window.removeEventListener("pointerup",sobe); window.removeEventListener("pointercancel",sobe); };
  },[mexe,por]);

  useImperativeHandle(ref,()=>({desenhar,desenharPontos,
    voltar:()=>por(null),
    // aproximar (fator > 1) ou afastar em volta do meio do mapa: os botões ＋ e －
    zoom:fator=>{ const s=st.current; if(s.W) por(aproximarEm(s.cam,vivo.current.q,s.W,s.H,s.W/2,s.H/2,fator,LIMITE)); },
    // onde o mouse está, em unidades do desenho; `raio(px)` = quantas unidades valem px da tela
    onde:(clientX,clientY)=>{ const cv=cvRef.current, s=st.current; if(!cv||!s.W) return null;
      const r=cv.getBoundingClientRect(), f=s.W/(r.width||1);
      return {x:((clientX-r.left)*f-s.ox)/s.k,y:((clientY-r.top)*f-s.oy)/s.k,porPx:f/s.k}; },
    // e o contrário: onde um ponto do desenho está na tela
    naTela:(x,y)=>{ const cv=cvRef.current, s=st.current; if(!cv||!s.W) return null;
      const r=cv.getBoundingClientRect(), f=s.W/(r.width||1); return [r.left+(s.ox+x*s.k)/f,r.top+(s.oy+y*s.k)/f]; },
  }),[desenhar,desenharPontos,por]);
  return <canvas ref={cvRef} data-replay-mapa style={{width:"100%",height:"100%",display:"block",touchAction:mexe?"none":undefined}}/>;
});

/* A corrida das equipes. As linhas ficam sempre na mesma ordem no
   documento (pela equipe) e só a POSIÇÃO muda: é o que deixa a troca
   de lugar deslizar em vez de pular. */
export function Corrida({ranking,linhas=8,alt=30,fonte=12,valor=14}){
  const max=Math.max(1,...ranking.map(r=>r.n));
  const fixos=ranking.map((r,i)=>({...r,i})).sort((a,b)=>a.eq-b.eq);
  return <div data-replay-corrida style={{position:"relative",height:linhas*alt}}>
    {fixos.map(r=><div key={r.eq} data-equipe={r.nome} data-lugar={r.i+1} style={{position:"absolute",left:0,right:0,top:0,height:alt,transform:`translateY(${r.i*alt}px)`,transition:"transform .5s ease"}}>
      <div style={{fontSize:fonte,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",paddingRight:valor*2.6,color:P.tx}}>{nomeCurto(r.nome)}</div>
      <span style={{position:"absolute",right:0,top:-2,fontWeight:700,fontSize:valor,color:P.vd,...NUM}}>{r.n}</span>
      <div style={{height:Math.max(5,alt/5.5),borderRadius:99,background:"#1b2940",marginTop:Math.max(2,alt/11),overflow:"hidden"}}>
        <i style={{display:"block",height:"100%",width:(100*r.n/max)+"%",background:corDaEquipe(r.eq),borderRadius:99,transition:"width .5s ease"}}/></div>
    </div>)}
    {!ranking.length&&<div style={{color:P.dim,fontSize:fonte}}>ninguém executou ainda</div>}
  </div>;
}

/* ── a leitura ────────────────────────────────────────────
   As baixas vêm da `execucao` (toda conta liberada lê). Falha aqui É
   erro — não vira "dia sem baixa". O ponto do imóvel e o setor vêm da
   `replay_pontos`; sem ela (ou falhando) o dia abre do mesmo jeito,
   com o ponto só pela rua, e a tela diz. */
export async function lerBaixas(dia){
  const out=[];
  for(let de=0;;de+=1000){
    const r=await fetch(`${SUPABASE_URL}/rest/v1/execucao?dia=eq.${dia}&select=numero_os,tss,tse,data_execucao,equipe,atc,logradouro,executado,cod_resultado,resultado&order=numero_os.asc,tss.asc`,
      {headers:{...HEADERS,"Range":de+"-"+(de+999)}});
    if(!r.ok&&r.status!==206) throw new Error("HTTP "+r.status);
    const d=await r.json(); if(!Array.isArray(d)) throw new Error("resposta inesperada");
    out.push(...d); if(d.length<1000) break;
  }
  return out;
}
async function lerPontos(dia){
  const porOS=new Map();
  try{
    const r=await fetch(`${SUPABASE_URL}/rest/v1/rpc/replay_pontos?p_dia=${dia}`,{headers:{...HEADERS}});
    if(!r.ok){ const txt=await r.text(); return {porOS,funcao:(r.status===404||/PGRST202|42883/.test(txt))?"ausente":"falha"}; }
    const j=await r.json();
    if(j?.negado) return {porOS,funcao:"negado"};
    if(!j||!Array.isArray(j.pontos)) return {porOS,funcao:"falha"};
    for(const p of j.pontos) if(p&&p.os!=null) porOS.set(String(p.os),{x:p.x??null,y:p.y??null,sf:p.sf??null});
    return {porOS,funcao:"ok"};
  }catch{ return {porOS,funcao:"falha"}; }
}
export async function carregarDia(dia){
  const [linhas,pts]=await Promise.all([lerBaixas(dia),lerPontos(dia)]);
  // só as ruas de quem não tem o ponto do imóvel
  const chaves=new Set();
  for(const l of linhas){ if(!VALID_ATCS.includes(Number(l.atc))) continue;
    const p=pts.porOS.get(String(l.numero_os??"").trim()); if(p&&p.x!=null) continue;
    const {rua}=partirEndereco(l.logradouro); if(rua) chaves.add(ruaKey(rua)); }
  await carregarRuas([...chaves]);
  const ruasFalharam=chaves.size>0&&![...chaves].some(k=>coordCache.has(k));
  return {dia,linhas,porOS:pts.porOS,funcao:pts.funcao,ruasFalharam};
}
export const pontoDoDia=dados=>fazerPontoDe({porOS:dados.porOS,acharCoord,PROJ,caixa:CAIXA});

/* O que a janela diz sobre os pontos. Uma frase por fato. */
export function notasDoDia(rep,dados){
  const n=[];
  if(!rep||!rep.total) return n;
  n.push(`${rep.total} baixa${rep.total===1?"":"s"}: ${rep.comPonto} no mapa (${rep.peloImovel} pelo imóvel, ${rep.pelaRua} pela rua)`+(rep.semPonto?` e ${rep.semPonto} sem ponto, que contam nos números e não são desenhadas.`:"."));
  if(dados.funcao==="ausente") n.push("O ponto está saindo só do nome da rua. Para usar o imóvel e o setor de cada OS, rode o sql/replay_pontos.sql.");
  if(dados.funcao==="falha") n.push("Não consegui ler o ponto dos imóveis agora: o mapa está só com o que o nome da rua resolve.");
  if(dados.funcao==="negado") n.push("Esta conta não lê o ponto dos imóveis (é de quem tem a Produção): o mapa está só com o que o nome da rua resolve.");
  if(dados.ruasFalharam) n.push("Não consegui ler a base de ruas agora: parte dos pontos pode estar faltando por isso.");
  if(rep.semHora) n.push(`${rep.semHora} baixa${rep.semHora===1?"":"s"} sem hora (as que o sistema fecha às 23:59, como FIM DO DIA) entra${rep.semHora===1?"":"m"} no fim do dia.`);
  return n;
}

/* ── a janela ─────────────────────────────────────────────── */
function useEstreito(limite=900){
  const [e,setE]=useState(()=>typeof window!=="undefined"&&window.innerWidth<limite);
  useEffect(()=>{ const f=()=>setE(window.innerWidth<limite); window.addEventListener("resize",f); return()=>window.removeEventListener("resize",f); },[limite]);
  return e;
}
const VELOCIDADES=[["devagar",8],["normal",20],["rápido",45]];
export function ReplayModal({serie,unidade,onFechar}){
  const hoje=fmtISO(new Date());
  const [dia,setDia]=useState(()=>{ let u=null; for(const l of serie||[]){ const d=String(l.dia||"").slice(0,10);
      if(d&&d<hoje&&((+l.executados||0)+(+l.nao_executados||0))>0&&(!u||d>u)) u=d; } return u||diasAtras(1); });
  const [dados,setDados]=useState(null);       // null = lendo; {linhas,…} ou {erro}
  const [tenta,setTenta]=useState(0);
  const [tocando,setTocando]=useState(true);
  const [vel,setVel]=useState(20);
  const [min,setMin]=useState(0);
  const ruas=useFundo(), estreito=useEstreito();
  const mapa=useRef(null), tRef=useRef(0), tocaRef=useRef(true), velRef=useRef(20), minRef=useRef(-1), histoRef=useRef(null);
  tocaRef.current=tocando; velRef.current=vel;
  const u=UNITS.find(x=>x.id===unidade), atc=u?.atc??null;

  useEffect(()=>{ let vivo=true; setDados(null);
    carregarDia(dia).then(d=>{ if(vivo) setDados(d); }).catch(e=>{ if(vivo) setDados({erro:String(e?.message||e)}); });
    return()=>{ vivo=false; }; },[dia,tenta]);
  const rep=useMemo(()=>dados&&!dados.erro?montarReplay({linhas:dados.linhas,pontoDe:pontoDoDia(dados),atc,atcs:VALID_ATCS}):null,[dados,atc]);
  const quadro=useMemo(()=>rep?enquadrar(rep,CAIXA):null,[rep]);
  const barras=useMemo(()=>rep?histograma(rep,70):[],[rep]);

  useEffect(()=>{ if(!rep) return; tRef.current=rep.t0; minRef.current=-1; setMin(rep.t0); setTocando(true); },[rep]);
  useEffect(()=>{ if(!rep) return; let id, antes=performance.now();
    const passo=agora=>{ const dt=Math.min(.1,(agora-antes)/1000); antes=agora;
      if(tocaRef.current){ tRef.current=Math.min(rep.t1,tRef.current+dt*velRef.current); if(tRef.current>=rep.t1) setTocando(false); }
      mapa.current?.desenhar(tRef.current);
      const m=Math.floor(tRef.current); if(m!==minRef.current){ minRef.current=m; setMin(m); }
      id=requestAnimationFrame(passo); };
    id=requestAnimationFrame(passo); return()=>cancelAnimationFrame(id); },[rep]);
  useEffect(()=>{ const f=e=>{ if(e.key==="Escape") onFechar(); else if(e.key===" "&&e.target?.tagName!=="INPUT"&&e.target?.tagName!=="SELECT"){ e.preventDefault(); alternar(); } };
    window.addEventListener("keydown",f); return()=>window.removeEventListener("keydown",f); });

  const fim=!!rep&&min>=Math.floor(rep.t1);
  const alternar=()=>{ if(!rep) return; if(tRef.current>=rep.t1){ tRef.current=rep.t0; setTocando(true); } else setTocando(v=>!v); };
  const ir=v=>{ tRef.current=Number(v); };
  const est=useMemo(()=>rep?estadoEm(rep,min,{top:8}):null,[rep,min]);
  const ultimas=rep&&est?rep.ev.slice(Math.max(0,est.n-7),est.n).reverse():[];
  const notas=rep?notasDoDia(rep,dados):[];
  const maxBarra=Math.max(1,...barras);

  const cx={background:P.card,border:`1px solid ${P.bd}`,borderRadius:14,padding:"13px 15px"};
  const h3={margin:"0 0 9px",fontSize:11,letterSpacing:".14em",textTransform:"uppercase",color:P.dim,fontWeight:600};
  const bt={font:"inherit",fontWeight:700,color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"7px 12px",cursor:"pointer"};
  const tile=(rot,val,cor,attr)=><div style={{background:P.card2,border:`1px solid ${P.bd}`,borderRadius:10,padding:"8px 10px"}}>
    <small style={{display:"block",color:P.mu,fontSize:11}}>{rot}</small><b {...{[attr]:""}} style={{fontSize:28,lineHeight:1.1,color:cor,...NUM}}>{val}</b></div>;

  return <div data-replay style={{position:"fixed",inset:0,zIndex:1100,background:P.bg,color:P.tx,fontFamily:FONTE_TELA,fontSize:14,display:"flex",flexDirection:"column",colorScheme:"dark",overflowY:estreito?"auto":"hidden"}}>
    <div style={{display:"flex",alignItems:"center",gap:12,padding:"10px 16px",borderBottom:`1px solid ${P.bd}`,flexWrap:"wrap"}}>
      <b style={{fontSize:16}}>▶ Replay do dia</b>
      <input data-replay-dia type="date" value={dia} max={hoje} onChange={e=>{ if(e.target.value) setDia(e.target.value); }}
        style={{font:"inherit",fontWeight:600,color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"6px 10px",colorScheme:"dark"}}/>
      <span style={{color:P.mu,fontSize:13}}>{u&&atc!=null?u.label:"Polo inteiro"}</span>
      <button data-replay-fechar onClick={onFechar} style={{...bt,marginLeft:"auto"}}>✕ Fechar</button>
    </div>

    {dados===null&&<div data-replay-lendo style={{padding:40,color:P.mu}}>Lendo as baixas de {fmtDiaFull(dia)}…</div>}
    {dados?.erro&&<div data-replay-erro style={{margin:24,padding:"14px 18px",border:`1px solid ${P.am}`,borderRadius:12,color:P.tx,maxWidth:640,lineHeight:1.5}}>
      Não consegui ler as baixas de {fmtDiaFull(dia)} ({dados.erro}). Isto não quer dizer que o dia não teve baixa.
      <div style={{marginTop:10}}><button onClick={()=>setTenta(n=>n+1)} style={bt}>Tentar de novo</button></div></div>}
    {rep&&!rep.total&&<div data-replay-vazio style={{padding:40,color:P.mu,lineHeight:1.6,maxWidth:640}}>
      Nenhuma baixa em {fmtDiaFull(dia)}{u&&atc!=null?` na unidade ${u.label}`:""}.
      {dia>=hoje&&<> As baixas de hoje só chegam depois da meia-noite: o robô de execuções roda às 00:30.</>}</div>}

    {rep&&rep.total>0&&<>
      <div style={{flex:estreito?"none":1,minHeight:0,display:"grid",gridTemplateColumns:estreito?"minmax(0,1fr)":"minmax(0,1fr) 380px",gap:14,padding:"14px 16px 8px"}}>
        <div style={{position:"relative",background:P.card2,border:`1px solid ${P.bd}`,borderRadius:14,overflow:"hidden",minHeight:0,height:estreito?"64vh":undefined}}>
          <MapaDoDia ref={mapa} rep={rep} ruas={ruas} quadro={quadro}/>
          <div data-replay-hora style={{position:"absolute",left:18,top:12,fontSize:estreito?40:54,fontWeight:700,textShadow:"0 2px 12px #000",...NUM}}>{horaDoMinuto(min)}</div>
          <div style={{position:"absolute",left:20,top:estreito?62:78,color:P.mu,fontSize:13,textShadow:"0 1px 6px #000"}}>{dataPorExtensoDoDia(dia)}</div>
          <div style={{display:estreito?"none":"block",position:"absolute",right:14,top:14,fontSize:12,color:P.mu,background:"#0b1220cc",border:`1px solid ${P.bd}`,borderRadius:10,padding:"8px 11px",lineHeight:1.7}}>
            {[[P.vd,"executado"],[P.am,"não executado"],[P.cz,"passagem (volta outro dia)"]].map(([c,t])=>
              <div key={t}><i style={{display:"inline-block",width:9,height:9,borderRadius:"50%",marginRight:6,background:c}}/>{t}</div>)}
            <div style={{color:P.dim}}>a linha liga os serviços de cada equipe</div>
          </div>
          <div style={{position:"absolute",left:0,right:0,bottom:0,padding:"10px 14px 12px",background:"linear-gradient(#0000,#0b1220ee 35%)",display:"flex",alignItems:"flex-end",gap:10}}>
            <button data-replay-tocar onClick={alternar} style={bt}>{fim?"↺ De novo":tocando?"⏸ Pausar":"▶ Tocar"}</button>
            <div style={{flex:1,position:"relative",height:46}}>
              {/* raiz quadrada na altura: um lote de 30 baixas no mesmo minuto não achata o resto do dia */}
              <div ref={histoRef} data-replay-regua style={{position:"absolute",left:0,right:0,top:0,bottom:14,display:"flex",alignItems:"flex-end",gap:1}}>
                {barras.map((v,i)=><i key={i} style={{flex:1,height:(100*Math.sqrt(v/maxBarra))+"%",minHeight:v?2:0,borderRadius:1,
                  background:(rep.t0+(i/barras.length)*(rep.t1-rep.t0))<=min?P.az:"#2b3b58"}}/>)}
              </div>
              <input data-replay-tempo type="range" min={rep.t0} max={rep.t1} step={1} value={Math.min(rep.t1,Math.max(rep.t0,min))}
                onChange={e=>ir(e.target.value)} aria-label="Hora do dia"
                style={{position:"absolute",left:0,right:0,bottom:-4,width:"100%",margin:0,accentColor:P.az}}/>
            </div>
            <select data-replay-vel value={vel} onChange={e=>setVel(Number(e.target.value))} aria-label="Velocidade" style={{...bt,colorScheme:"dark"}}>
              {VELOCIDADES.map(([r,v])=><option key={v} value={v}>{r}</option>)}</select>
          </div>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:12,minHeight:0}}>
          <div style={cx}><h3 style={h3} title="Equipe ativa = deu baixa nos últimos 75 minutos">Até agora</h3>
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8}}>
              {tile("Executados",est.executados,P.vd,"data-replay-exec")}
              {tile("Não executados",est.naoExecutados,P.am,"data-replay-nao")}
              {tile("Equipes ativas",est.ativas,P.az,"data-replay-ativas")}
            </div>
            {est.passagens>0&&<div data-replay-passagens style={{marginTop:8,fontSize:12,color:P.mu}}>{est.passagens} passage{est.passagens===1?"m":"ns"} sem encerrar (a equipe volta outro dia)</div>}
          </div>
          <div style={cx}><h3 style={h3}>Equipes que mais executaram</h3><Corrida ranking={est.ranking} linhas={8} alt={30}/></div>
          <div style={{...cx,flex:1,minHeight:0,overflow:"hidden"}}><h3 style={h3}>Últimas baixas</h3>
            <div data-replay-feed>{ultimas.map(e=><div key={e.os+"|"+e.tss} data-os={e.os} style={{padding:"6px 0",borderBottom:`1px solid ${P.bd}`,fontSize:12.5,lineHeight:1.35}}>
              <span style={{color:P.dim,...NUM}}>{e.semHora?"--:--":horaDoMinuto(e.t)}</span>{" "}
              <b style={{fontWeight:600,color:COR_TIPO[e.tipo]}}>{e.tipo===TIPO.EXECUTADO?"✔ ":e.tipo===TIPO.NAO_EXECUTADO?"✕ ":"… "}{e.texto||e.tss}</b>
              <small style={{display:"block",color:P.dim,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{nomeCurto(rep.equipes[e.eq])} · {e.end}{e.x==null?" · sem ponto no mapa":""}</small>
            </div>)}</div>
          </div>
        </div>
      </div>
      <div data-replay-nota style={{padding:"0 16px 12px",color:P.dim,fontSize:12,lineHeight:1.5}}>
        {notas.map((t,i)=><span key={i}>{t} </span>)}
        Cada ponto é uma passagem do relatório de execuções, inclusive as que não encerraram a OS. O ponto vem da nossa base (o imóvel ou a rua), não do GPS do GEOCALL. Ruas © OpenStreetMap.
      </div>
    </>}
  </div>;
}
