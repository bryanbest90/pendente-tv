/* ════════════════════════════════════════════════════════════
   Mapa.jsx — a aba Mapa de ocorrências.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { MAPA_SETORES, PROJ } from "../data/mapaSetores";
import { tempo } from "../prazo.js";
import { SUPABASE_URL, HEADERS } from "../supabase.js";
import { fetch, FONTE_UI, FONTE_NUM, C, btnTiny } from "../nucleo.jsx";


/* ━━━ MAPA DE OCORRÊNCIAS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   A carteira no desenho dos setores: escolha a família à esquerda,
   o mapa mostra onde estão os serviços e quantos há em cada setor.

   DE ONDE VEM CADA COISA

   O desenho dos 51 setores é o `src/data/mapaSetores.js`, cópia do
   que o controle-reposicao já usava. A coordenada de cada serviço
   vem da `v_pendente_mapa` (sql/mapa_ocorrencias.sql), que resolve o
   endereço dentro do banco — fazer isso aqui exigiria baixar os
   239.743 pontos da biblioteca a cada abertura da página, uns 12 MB.

   AS CONTAS SÃO COMPLETAS; O PINO NÃO

   O número de cada setor sai do campo SF, que vem preenchido em
   todas as linhas. Já o pino depende de a rua existir na biblioteca,
   e hoje 150 dos 772 serviços não têm ponto — quase todos em
   avenidas e estradas. Por isso a contagem do setor NUNCA é contada
   a partir dos pinos: é contada sobre as linhas. Se um dia alguém
   trocar isso por `pontos.length`, o mapa passa a mentir por 20%.

   AS LINHAS SÃO AS MESMAS DA ABA PENDENTE

   Esta aba recebe o `filteredRows` já pronto — mesma unidade, mesmo
   `familiaTssVisivel`, mesmo filtro de data. Não existe aqui nenhuma
   lista de exclusão própria, de propósito: regra copiada é regra que
   diverge na primeira mudança.

   FORA DO PRAZO É PONTO MAIOR, NÃO SÓ VERMELHO

   Verde e vermelho são as cores do resto do site e ficam. Mas elas
   são justamente o par que quem tem daltonismo não separa, e num
   mapa não há legenda ao lado de cada ponto. Por isso o fora do
   prazo é também MAIOR que o dentro — quem não vê a cor vê o
   tamanho. (16/11/2026) */

/* Cinco tons para a quantidade por setor. Eles sobem bem acima do
   fundo da página (#0a0f1a) de propósito: no primeiro teste a rampa
   começava em #131c2e e os setores vazios sumiam no fundo — o mapa
   aparecia como um recorte solto, sem a região em volta. */
const MAPA_FUNDO = ["#1a2437","#243048","#30405e","#3f5375","#51688d"];
const MAPA_TRACO = "#475569";

export async function fetchCoordenadas(){
  const fora=[];let de=0;const passo=1000;
  while(true){
    // ordem única (numero_os, tss): paginar sem ela repete e omite linhas
    const res=await fetch(SUPABASE_URL+"/rest/v1/v_pendente_mapa?select=numero_os,tss,la,lo&order=numero_os.asc,tss.asc",
      {headers:{...HEADERS,"Range":de+"-"+(de+passo-1)}});
    if(!res.ok&&res.status!==206) throw new Error("Erro "+res.status);
    const d=await res.json();
    if(!d?.length) break;
    fora.push(...d);
    if(d.length<passo) break;
    de+=passo;
  }
  const m=new Map();
  fora.forEach(r=>m.set(String(r.numero_os)+"\u0000"+String(r.tss||"").trim(),[Number(r.la),Number(r.lo)]));
  return m;
}

/* ── AS RUAS NO MAPA ─────────────────────────────────────
   (Bryan, 10/12/2026: "conseguimos colocar o nome das ruas no mapa
   que temos? claro, só aparecem aproximando".)

   O traçado e os nomes vêm do OpenStreetMap, já recortados para o
   polo e postos nas coordenadas do desenho pelo scripts/ruas_mapa.cjs
   (src/data/ruasMapa.json, carregado só quando a aba Mapa abre).

   De longe o mapa é o de sempre. Aproximando, cada classe de via
   aparece a partir de um tanto de zoom — primeiro as grandes, por
   último as vielas — e o nome só é escrito quando CABE no pedaço da
   rua que está na tela. Nome espremido ou cortado é pior que nome
   nenhum: quem lê este site não pode ter de adivinhar letra.

   Tudo aqui é desenhado direto no SVG, fora do React, pelo mesmo
   motivo da câmera: arrastar o mapa não pode refazer a tela inteira.
   As linhas de cada classe vão num <path> só (quatro no total), e só
   as dos quadrados da grade que estão na tela. */
const RUAS_CEL=24;                       // lado do quadrado da grade, em unidades do desenho (~520 m)
const RUAS_APARECE=[1.5,2.4,3.4,6.5];    // px por unidade a partir de que a classe é desenhada (1 un. ≈ 22 m)
const RUAS_NOME   =[2.4,3.6,6.4,10];     // idem, para escrever o nome
const RUAS_TRACO  =[2.6,1.9,1.1,0.8];    // espessura, em px de tela
const RUAS_COR    =["rgba(255,255,255,0.46)","rgba(255,255,255,0.36)","rgba(255,255,255,0.24)","rgba(255,255,255,0.18)"];
const RUAS_LETRA  =[12.5,11.5,11,10.5];  // px
const RUAS_MAX_NOMES=150;
const RUAS_ZOOM_MAX=60;

function montarRuas(j){
  const casas=j.casas||10, linhas=[], grade=new Map();
  const marca=(cx,cy,i)=>{const k=cx+"_"+cy;let a=grade.get(k);if(!a){a=[];grade.set(k,a);}if(a[a.length-1]!==i)a.push(i);};
  (j.r||[]).forEach(([c,ni,d])=>{
    const n=d.length>>1,p=new Float32Array(n*2);let x=0,y=0,txt="";
    for(let q=0;q<n;q++){x+=d[2*q];y+=d[2*q+1];p[2*q]=x/casas;p[2*q+1]=y/casas;
      txt+=(q?"L":"M")+(x/casas)+" "+(y/casas);}
    const i=linhas.push({c,nome:j.n[ni]||"",p,d:txt})-1;
    for(let q=0;q<n;q++){
      const ax=p[2*q],ay=p[2*q+1];marca(Math.floor(ax/RUAS_CEL),Math.floor(ay/RUAS_CEL),i);
      if(q+1<n){               // trecho comprido atravessa quadrados sem ter ponto dentro deles
        const bx=p[2*q+2],by=p[2*q+3],passos=Math.ceil(Math.hypot(bx-ax,by-ay)/(RUAS_CEL/2));
        for(let t=1;t<passos;t++)marca(Math.floor((ax+(bx-ax)*t/passos)/RUAS_CEL),Math.floor((ay+(by-ay)*t/passos)/RUAS_CEL),i);
      }
    }
  });
  return {linhas,grade,fonte:j.fonte||"© OpenStreetMap"};
}

/* O pedaço mais comprido da rua que está DENTRO do retângulo da tela.
   Recorta trecho a trecho: rua reta e longa tem dois pontos só, os
   dois fora da tela, e ainda assim atravessa a tela inteira. */
function maiorTrechoVisivel(p,x0,y0,x1,y1){
  let melhor=null,melhorL=0,atual=null,atualL=0;
  const fecha=()=>{if(atual&&atualL>melhorL){melhor=atual;melhorL=atualL;}atual=null;atualL=0;};
  for(let q=0;q+3<p.length;q+=2){
    let ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3];
    const dx=bx-ax,dy=by-ay;let t0=0,t1=1,ok=true;
    for(const [pp,qq] of [[-dx,ax-x0],[dx,x1-ax],[-dy,ay-y0],[dy,y1-ay]]){
      if(pp===0){if(qq<0){ok=false;break;}}
      else{const r=qq/pp;if(pp<0){if(r>t1){ok=false;break;}if(r>t0)t0=r;}else{if(r<t0){ok=false;break;}if(r<t1)t1=r;}}
    }
    if(!ok){fecha();continue;}
    const sx=ax+dx*t0,sy=ay+dy*t0,ex=ax+dx*t1,ey=ay+dy*t1;
    if(!atual||t0>0)   {fecha();atual=[sx,sy];}
    atual.push(ex,ey);atualL+=Math.hypot(ex-sx,ey-sy);
    if(t1<1)fecha();
  }
  fecha();
  return melhor?{p:melhor,L:melhorL}:null;
}

/* Do trecho, só o miolo onde o texto vai ficar — é dele que saem a
   caixa (para um nome não cair em cima de outro) e a curva (texto em
   esquina fechada sai quebrado, e aí é melhor não escrever). */
function mioloDoTrecho(p,L,larg){
  const de=(L-larg)/2,ate=de+larg;let anda=0,x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,giro=0,ant=null;
  const poe=(x,y)=>{if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;};
  for(let q=0;q+3<p.length;q+=2){
    const ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3],l=Math.hypot(bx-ax,by-ay);
    if(l>0&&anda+l>=de&&anda<=ate){
      const ta=Math.max(0,(de-anda)/l),tb=Math.min(1,(ate-anda)/l);
      poe(ax+(bx-ax)*ta,ay+(by-ay)*ta);poe(ax+(bx-ax)*tb,ay+(by-ay)*tb);
      const ang=Math.atan2(by-ay,bx-ax);
      if(ant!==null){let d=Math.abs(ang-ant);if(d>Math.PI)d=2*Math.PI-d;giro+=d;}
      ant=ang;
    }
    anda+=l;
  }
  return {x0,y0,x1,y1,giro};
}

const escXml=t=>String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

export function MapaView({rows,excludedTSS,aoFechar}){
  const [coords,setCoords]=useState(null);
  const [erro,setErro]=useState("");
  const [famSel,setFamSel]=useState(null);
  const [setorSel,setSetorSel]=useState(null);
  const [soFora,setSoFora]=useState(false);
  const [dica,setDica]=useState(null);       // {x,y,html}
  /* A ABA MAPA É UMA JANELA DO TAMANHO DA TELA, e fechar volta para o
     Pendente. (Bryan, 10/12/2026: "o mapa fica apertado", e depois de
     ver a janela: "vale mais abrir direto dessa forma, e quando fechar
     for clicado, voltar para a aba pendente".)

     Dentro da página o mapa dividia a largura com o menu e as duas
     listas e sobravam uns 440 px; com as ruas isso ficou pouco. Houve
     uma versão de um dia em que a página tinha um mapa pequeno e a
     janela abria por um botão — ele preferiu sem o pequeno. */
  const vpRef=useRef(null), svgRef=useRef(null);
  const camRef=useRef({k:1,cx:0,cy:0,esc0:1,mexeu:false});

  useEffect(()=>{let vivo=true;
    (async()=>{try{const m=await fetchCoordenadas();if(vivo)setCoords(m);}
      catch(e){if(vivo)setErro(e.message);}})();
    return()=>{vivo=false;};},[]);

  /* ── os serviços desta tela ── */
  const base=useMemo(()=>{
    const ativas=(rows||[]).filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()));
    return ativas.map(r=>{
      const tss=String(r["TSS"]||"").trim();
      const c=coords?.get(String(r["Número OS"])+"\u0000"+tss);
      return {fam:String(r["Família"]||"—").trim(),tss,
        sf:String(r["SF"]||"").trim()||"—",
        bairro:r["Bairro"]||"—",
        end:[r["Endereço"],r["Número"]].filter(Boolean).join(", ").trim(),
        residual:r["Tempo Residual"],
        fora:tempo(r["Tempo Residual"])==="fora",
        la:c?.[0],lo:c?.[1]};
    });
  },[rows,excludedTSS,coords]);

  const visiveis=useMemo(()=>{
    let v=soFora?base.filter(o=>o.fora):base;
    return famSel?v.filter(o=>o.fam===famSel):v;
  },[base,soFora,famSel]);

  const familias=useMemo(()=>{
    const uni=soFora?base.filter(o=>o.fora):base, m=new Map();
    base.forEach(o=>{if(!m.has(o.fam))m.set(o.fam,{n:0,fora:0});});
    uni.forEach(o=>{const v=m.get(o.fam);v.n++;if(o.fora)v.fora++;});
    return [...m.entries()].map(([nome,v])=>({nome,...v}))
      .sort((a,b)=>b.n-a.n||a.nome.localeCompare(b.nome,"pt"));
  },[base,soFora]);

  const porSetor=useMemo(()=>{
    const m=new Map();
    visiveis.forEach(o=>{const v=m.get(o.sf)||{n:0,fora:0,semPino:0};
      v.n++;if(o.fora)v.fora++;if(o.la===undefined)v.semPino++;m.set(o.sf,v);});
    return m;
  },[visiveis]);
  const maxSetor=useMemo(()=>Math.max(1,...[...porSetor.values()].map(v=>v.n)),[porSetor]);
  const faixa=n=>n?MAPA_FUNDO[Math.min(4,1+Math.floor((n-1)/maxSetor*3.999))]:MAPA_FUNDO[0];

  const comPino=useMemo(()=>base.filter(o=>o.la!==undefined).length,[base]);
  const proj=useCallback((la,lo)=>[PROJ.s*PROJ.K*(lo-PROJ.lonA),-PROJ.s*(la-PROJ.latA)],[]);

  /* ── a moldura: o retângulo que o desenho realmente ocupa, não o
       viewBox de 1000x1348 que vem com sobra dos dois lados ── */
  const BB=useMemo(()=>{
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    MAPA_SETORES.setores.forEach(s=>s.pontos.forEach(p=>{
      if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];}));
    return {x0:x0-8,y0:y0-8,w:x1-x0+16,h:y1-y0+16};
  },[]);
  const caixas=useMemo(()=>{
    const m={};
    MAPA_SETORES.setores.forEach(s=>{
      const xs=s.pontos.map(p=>p[0]),ys=s.pontos.map(p=>p[1]);
      m[s.setor]={w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};});
    return m;
  },[]);

  /* ── as ruas: desenhadas direto no SVG, a cada movimento da câmera ── */
  const ruasRef=useRef(null), ruasGRef=useRef(null), ruasEst=useRef({linhas:"",t:0,temNomes:false});
  const [ruasOk,setRuasOk]=useState(null);       // null = carregando · true · false = não vieram
  useEffect(()=>{let vivo=true;const E=ruasEst.current;
    import("../data/ruasMapa.json").then(m=>{if(!vivo)return;ruasRef.current=montarRuas(m.default||m);setRuasOk(true);})
      .catch(()=>{if(vivo)setRuasOk(false);});
    return()=>{vivo=false;clearTimeout(E.t);};},[]);
  // o retângulo do desenho que está na tela agora, e quantos px vale uma unidade
  const vistaDoMapa=useCallback(()=>{
    const vp=vpRef.current,c=camRef.current;if(!vp)return null;
    const r=vp.getBoundingClientRect(),s=Math.max(1e-6,c.k*c.esc0);
    return {s,x0:c.cx-r.width/2/s,x1:c.cx+r.width/2/s,y0:c.cy-r.height/2/s,y1:c.cy+r.height/2/s};
  },[]);
  const pintarNomes=useCallback(()=>{
    const g=ruasGRef.current,R=ruasRef.current,v=vistaDoMapa();if(!g||!R||!v)return;
    const gn=g.querySelector("g[data-nomes]");if(!gn)return;
    const {s}=v,E=ruasEst.current,borda=8/s,cand=[],vistos=new Set();
    if(s>=RUAS_NOME[0]){
      for(let cx=Math.floor(v.x0/RUAS_CEL);cx<=Math.floor(v.x1/RUAS_CEL);cx++)
        for(let cy=Math.floor(v.y0/RUAS_CEL);cy<=Math.floor(v.y1/RUAS_CEL);cy++)
          for(const i of R.grade.get(cx+"_"+cy)||[]){
            if(vistos.has(i))continue;vistos.add(i);
            const L=R.linhas[i];if(!L.nome||s<RUAS_NOME[L.c])continue;
            const px=RUAS_LETRA[L.c],larg=L.nome.length*px*0.56/s;
            const t=maiorTrechoVisivel(L.p,v.x0+borda,v.y0+borda,v.x1-borda,v.y1-borda);
            if(!t||t.L<larg*1.12)continue;      // não cabe: não escreve
            cand.push({L,t,larg,px});
          }
    }
    // primeiro as vias maiores; entre iguais, a que tem mais rua na tela
    cand.sort((a,b)=>a.L.c-b.L.c||b.t.L-a.t.L);
    const postos=[];let html="";
    for(const k of cand){
      if(postos.length>=RUAS_MAX_NOMES)break;
      const m=mioloDoTrecho(k.t.p,k.t.L,k.larg);
      if(m.giro>1.1)continue;                   // esquina fechada: o texto sairia quebrado
      const f=k.px*0.8/s,b={x0:m.x0-f,y0:m.y0-f,x1:m.x1+f,y1:m.y1+f,nome:k.L.nome,cx:(m.x0+m.x1)/2,cy:(m.y0+m.y1)/2};
      if(postos.some(o=>(b.x0<o.x1&&b.x1>o.x0&&b.y0<o.y1&&b.y1>o.y0)
        ||(o.nome===b.nome&&Math.hypot(o.cx-b.cx,o.cy-b.cy)<320/s)))continue;
      postos.push(b);
      // o texto tem de ser lido da esquerda para a direita
      const p=k.t.p,inv=p[p.length-2]<p[0];let d="";
      for(let q=0;q<p.length;q+=2){const z=inv?p.length-2-q:q;d+=(q?"L":"M")+p[z].toFixed(2)+" "+p[z+1].toFixed(2);}
      const id="rua-n-"+postos.length;
      html+=`<path id="${id}" d="${d}" fill="none" stroke="none"/>`
        +`<text data-px="${k.px}" font-size="${(k.px/s).toFixed(3)}" stroke-width="${(3.2/s).toFixed(3)}" dy="0.34em">`
        +`<textPath href="#${id}" startOffset="50%" text-anchor="middle">${escXml(k.L.nome)}</textPath></text>`;
    }
    gn.innerHTML=html;E.temNomes=!!html;
  },[vistaDoMapa]);
  const pintarRuas=useCallback(()=>{
    const g=ruasGRef.current,R=ruasRef.current,v=vistaDoMapa();if(!g||!R||!v)return;
    const {s}=v,E=ruasEst.current,mostra=RUAS_APARECE.map(a=>s>=a);
    // a letra é em px de tela: acompanha o zoom a cada quadro, como o raio dos pontos
    if(E.temNomes)g.querySelectorAll("text[data-px]").forEach(el=>{
      el.setAttribute("font-size",(+el.dataset.px/s).toFixed(3));el.setAttribute("stroke-width",(3.2/s).toFixed(3));});
    const cx0=Math.floor(v.x0/RUAS_CEL)-1,cx1=Math.floor(v.x1/RUAS_CEL)+1,
          cy0=Math.floor(v.y0/RUAS_CEL)-1,cy1=Math.floor(v.y1/RUAS_CEL)+1;
    const chave=mostra[0]?mostra.map(x=>x?1:0).join("")+"|"+cx0+","+cy0+","+cx1+","+cy1:"nada";
    if(chave!==E.linhas){            // as linhas só são refeitas quando muda o que está na tela
      E.linhas=chave;const d=["","","",""];
      if(mostra[0]){const vistos=new Set();
        for(let cx=cx0;cx<=cx1;cx++)for(let cy=cy0;cy<=cy1;cy++)
          for(const i of R.grade.get(cx+"_"+cy)||[]){
            if(vistos.has(i))continue;vistos.add(i);
            const L=R.linhas[i];if(mostra[L.c])d[L.c]+=L.d;}}
      g.querySelectorAll("path[data-c]").forEach(el=>el.setAttribute("d",d[+el.dataset.c]));
    }
    // os nomes esperam a câmera parar: recalcular a cada quadro do arrasto faria a letra pular
    if(mostra[0]||E.temNomes){clearTimeout(E.t);E.t=setTimeout(pintarNomes,140);}
  },[vistaDoMapa,pintarNomes]);

  /* ── câmera: mexe no viewBox, não numa transform. Assim o traço e
       o raio dos pontos continuam sendo decididos por nós, em pixels
       de tela, e não esticam junto com o zoom ── */
  const aplicarCamera=useCallback(()=>{
    const svg=svgRef.current,vp=vpRef.current;if(!svg||!vp)return;
    const c=camRef.current,r=vp.getBoundingClientRect();
    c.esc0=Math.min(r.width/BB.w,r.height/BB.h)||1;
    const w=BB.w/c.k,h=BB.h/c.k;
    svg.setAttribute("viewBox",`${(c.cx-w/2).toFixed(2)} ${(c.cy-h/2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    const s=Math.max(1e-6,c.k*c.esc0);
    svg.querySelectorAll("circle[data-os]").forEach(el=>{
      // Os dois do MESMO tamanho (Bryan, 11/12/2026). O vermelho era maior
      // (6,1 contra 4,1: mais que o dobro da área) e fazia o vencido
      // parecer quase empatar com o que está no prazo.
      el.setAttribute("r",(4.1/s).toFixed(2));
      el.setAttribute("stroke-width",(1.2/s).toFixed(2));
      const gn=+el.dataset.gn;
      if(gn>1){                      // abre o anel de quem divide o ponto
        const gi=+el.dataset.gi, ang=2*Math.PI*gi/gn-Math.PI/2;
        const raio=(gn<=2?9:gn<=5?11:14)/s;
        el.setAttribute("cx",(+el.dataset.bx+Math.cos(ang)*raio).toFixed(2));
        el.setAttribute("cy",(+el.dataset.by+Math.sin(ang)*raio).toFixed(2));
      }});
    svg.querySelectorAll("polygon[data-setor]").forEach(el=>
      el.setAttribute("stroke-width",((el.dataset.sel==="1"?2.4:0.9)/s).toFixed(2)));
    svg.querySelectorAll("text[data-setor]").forEach(el=>{
      const cheio=el.dataset.cheio==="1",px=cheio?13.5:11.5,cx=caixas[el.dataset.setor];
      el.setAttribute("font-size",(px/s).toFixed(2));
      el.setAttribute("stroke-width",(2.6/s).toFixed(2));
      // o rótulo só aparece quando cabe dentro do setor na tela: sem
      // isto o norte, que é onde quase tudo acontece, vira um borrão
      const cabe=cx&&cx.w*s>el.textContent.length*px*0.58*1.08&&cx.h*s>px*2.1;
      el.style.display=(el.dataset.sel==="1"||cabe)?"":"none";});
    pintarRuas();
  },[BB,caixas,pintarRuas]);

  /* `folga` é a sobra em volta do que se quer ver. Ao abrir um setor
     ela é pequena (0,06): a ideia é justamente encostar nele. Ao
     mostrar uma família inteira ela é maior, porque ali os pontos são
     o assunto e o contorno em volta é o que situa. */
  const enquadrar=useCallback((pontos,folga=0.16)=>{
    const c=camRef.current;
    if(!pontos||pontos.length<2){c.k=1;c.cx=BB.x0+BB.w/2;c.cy=BB.y0+BB.h/2;aplicarCamera();return;}
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const p of pontos){if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];}
    const mg=Math.max(x1-x0,y1-y0)*folga+8;
    x0-=mg;x1+=mg;y0-=mg;y1+=mg;
    c.k=Math.max(1,Math.min(24,Math.min(BB.w/(x1-x0),BB.h/(y1-y0))));
    c.cx=(x0+x1)/2;c.cy=(y0+y1)/2;aplicarCamera();
  },[BB,aplicarCamera]);

  const enquadrarFamilia=useCallback(()=>{
    // sem família escolhida o assunto é a região inteira, e aí o
    // enquadramento é o mapa todo e não o retângulo dos pontos — que
    // deixava uma borda do desenho cortada para fora da tela
    if(!famSel){enquadrar(null);return;}
    const p=visiveis.filter(o=>o.la!==undefined).map(o=>proj(o.la,o.lo));
    enquadrar(p.length>2?p:null);
  },[famSel,visiveis,proj,enquadrar]);

  const aproximar=useCallback((telaX,telaY,novoK)=>{
    const c=camRef.current,vp=vpRef.current;if(!vp)return;
    const n=Math.max(1,Math.min(RUAS_ZOOM_MAX,novoK)),r=vp.getBoundingClientRect(),s=c.k*c.esc0;
    const ox=(r.width-BB.w*c.esc0)/2,oy=(r.height-BB.h*c.esc0)/2;
    const ux=(telaX-r.left-ox)/s+(c.cx-BB.w/2/c.k);
    const uy=(telaY-r.top-oy)/s+(c.cy-BB.h/2/c.k);
    c.cx=ux-(telaX-r.left-ox)/(n*c.esc0)+BB.w/2/n;
    c.cy=uy-(telaY-r.top-oy)/(n*c.esc0)+BB.h/2/n;
    c.k=n;aplicarCamera();
  },[BB,aplicarCamera]);

  /* Arrastar, roda do mouse e pinça.
     `coords` está nas dependências porque enquanto ele é null a tela
     mostra "Carregando…" e o viewport NÃO EXISTE — o efeito rodava
     uma vez, achava vpRef vazio e desistia, e quando o mapa aparecia
     ninguém mais prendia os eventos. O mapa nascia morto: clique
     funcionava (é prop do React), arrastar e zoom não.

     E NÃO use setPointerCapture aqui. Capturar o ponteiro na moldura
     faz o navegador entregar A ELA o clique que viria depois — então
     o onClick do polígono nunca disparava e clicar num setor no mapa
     não fazia nada. O arrasto ouve na janela: funciona igual mesmo
     com o mouse saindo do mapa, e deixa o clique chegar onde deve. */
  useEffect(()=>{
    const vp=vpRef.current;if(!vp)return;
    const dedos=new Map();let px=0,py=0,ux=0,uy=0,dist0=1,k0=1;
    const down=e=>{dedos.set(e.pointerId,e);
      const c=camRef.current;
      if(dedos.size===1){c.mexeu=false;px=e.clientX;py=e.clientY;ux=c.cx;uy=c.cy;}
      if(dedos.size===2){const[a,b]=[...dedos.values()];
        dist0=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1;k0=c.k;c.mexeu=true;}};
    const move=e=>{if(!dedos.has(e.pointerId))return;dedos.set(e.pointerId,e);
      const c=camRef.current;
      if(dedos.size>=2){const[a,b]=[...dedos.values()];
        const d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1;
        aproximar((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2,k0*(d/dist0));return;}
      const dx=e.clientX-px,dy=e.clientY-py;
      if(Math.abs(dx)>3||Math.abs(dy)>3)c.mexeu=true;
      const s=c.k*c.esc0;c.cx=ux-dx/s;c.cy=uy-dy/s;aplicarCamera();};
    const up=e=>{dedos.delete(e.pointerId);
      if(dedos.size===1){const a=[...dedos.values()][0];const c=camRef.current;
        px=a.clientX;py=a.clientY;ux=c.cx;uy=c.cy;}};
    const roda=e=>{e.preventDefault();aproximar(e.clientX,e.clientY,camRef.current.k*(e.deltaY<0?1.2:0.83));};
    vp.addEventListener("pointerdown",down);window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);
    vp.addEventListener("wheel",roda,{passive:false});
    const aoRedimensionar=()=>aplicarCamera();
    window.addEventListener("resize",aoRedimensionar);
    return()=>{vp.removeEventListener("pointerdown",down);window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);
      vp.removeEventListener("wheel",roda);window.removeEventListener("resize",aoRedimensionar);};
  },[coords,aproximar,aplicarCamera]);

  // a cada repintura o React refaz os <circle>, e eles nascem sem o
  // raio em pixels de tela — quem devolve é a câmera
  useEffect(()=>{aplicarCamera();},[visiveis,setorSel,aplicarCamera,ruasOk]);
  // a página de baixo não rola enquanto a janela está por cima
  useEffect(()=>{
    const antes=document.body.style.overflow;document.body.style.overflow="hidden";
    return()=>{document.body.style.overflow=antes;};
  },[]);
  useEffect(()=>{if(coords)enquadrar(null);},[coords,enquadrar]);

  const voltarAoMapa=useCallback(()=>{setSetorSel(null);enquadrarFamilia();},[enquadrarFamilia]);
  const escolherSetor=sf=>{
    const novo=setorSel===sf?null:sf;setSetorSel(novo);
    if(novo){const s=MAPA_SETORES.setores.find(x=>x.setor===novo);enquadrar(s?s.pontos:null,0.06);}
    else enquadrarFamilia();
  };
  // fechar a janela é sair da aba: quem decide para onde é o App
  const fecharGrande=useCallback(()=>{if(aoFechar)aoFechar();},[aoFechar]);
  // Esc sai do foco: a tela fica num recorte de um setor só, e toda
  // tela que prende precisa de uma saída que não exija mirar num botão
  useEffect(()=>{
    // Esc sai do setor primeiro e da janela depois
    const tecla=e=>{if(e.key!=="Escape")return;if(setorSel)voltarAoMapa();else fecharGrande();};
    window.addEventListener("keydown",tecla);
    return()=>window.removeEventListener("keydown",tecla);
  },[setorSel,voltarAoMapa,fecharGrande]);
  const escolherFamilia=f=>{
    setFamSel(famSel===f?null:f);setSetorSel(null);
    setTimeout(()=>{const alvo=(famSel===f?base:base.filter(o=>o.fam===f))
      .filter(o=>o.la!==undefined).map(o=>proj(o.la,o.lo));
      enquadrar(alvo.length>2?alvo:null);},0);
  };

  /* Serviços no MESMO ponto viram uma bolinha só, e a conta do setor
     deixa de bater com o que se vê: no setor 259, 11 vazamentos
     desenhavam 8 bolinhas. Acontece porque a biblioteca de endereços
     dá a mesma coordenada para dois serviços do mesmo imóvel, ou do
     mesmo número.

     Então quem divide ponto é aberto num anel — `gi` é a posição no
     anel e `gn` quantos são. O afastamento é aplicado na câmera, em
     pixels de TELA: em unidades do mapa ele sumiria quando o mapa
     está inteiro na tela, que é justamente quando mais se empilha. */
  const pontos=useMemo(()=>{
    const lista=visiveis
      .filter(o=>o.la!==undefined&&(!setorSel||o.sf===setorSel))
      .sort((a,b)=>(a.fora?1:0)-(b.fora?1:0));
    const grupo=new Map();
    lista.forEach(o=>{const k=o.la+","+o.lo;grupo.set(k,(grupo.get(k)||0)+1);});
    const visto=new Map();
    return lista.map(o=>{
      const k=o.la+","+o.lo, i=visto.get(k)||0;
      visto.set(k,i+1);
      return {...o,gi:i,gn:grupo.get(k)};
    });
  },[visiveis,setorSel]);

  const detalhe=useMemo(()=>{
    if(!setorSel)return null;
    const lista=visiveis.filter(o=>o.sf===setorSel),m=new Map();
    lista.forEach(o=>{const v=m.get(o.tss)||{n:0,fora:0};v.n++;if(o.fora)v.fora++;m.set(o.tss,v);});
    return {lista,servicos:[...m.entries()].map(([tss,v])=>({tss,...v})).sort((a,b)=>b.n-a.n)};
  },[visiveis,setorSel]);

  const mostrarDica=(ev,html)=>setDica({x:ev.clientX,y:ev.clientY,html});

  if(erro) return <div style={{padding:40,textAlign:"center",color:C.red}}>
    Não consegui buscar as coordenadas: {erro}
    <div style={{color:C.textDim,fontSize:12.5,marginTop:8}}>
      Se a mensagem fala em <code>v_pendente_mapa</code>, é o <code>sql/mapa_ocorrencias.sql</code> que ainda não rodou.
    </div></div>;
  if(!coords) return <div style={{padding:60,textAlign:"center",color:C.textDim}}>Carregando o mapa…</div>;

  const totalFora=base.filter(o=>o.fora).length;
  const cabecalho=(t)=><div style={{fontSize:11,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",
    color:C.textDim,padding:"11px 13px 9px",borderBottom:`1px solid ${C.border}`}}>{t}</div>;
  const painel={background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"};
  const item=(ativo)=>({display:"flex",alignItems:"flex-start",gap:8,width:"100%",textAlign:"left",
    padding:"7px 13px",border:"none",borderBottom:`1px solid ${C.border}`,cursor:"pointer",
    font:"inherit",fontSize:12.5,lineHeight:1.3,background:ativo?C.sideActive:"transparent",
    color:ativo?C.accent:C.text,fontWeight:ativo?700:400});

  return <div>
    {/* o fundo escuro da janela. Clicar fora NÃO fecha: fechar aqui é
        sair da aba e perder o ponto do mapa em que se estava, e isso não
        pode acontecer por um clique que errou a borda. Fecha o botão e o Esc. */}
    <div style={{position:"fixed",inset:0,zIndex:1300,background:"rgba(0,0,0,0.62)"}}/>
    <div data-mapa-grande="1" style={{position:"fixed",top:"2vh",bottom:"2vh",left:"1.5vw",right:"1.5vw",zIndex:1301,
        display:"grid",gridTemplateColumns:"240px minmax(0,1fr) 260px",gap:12,alignItems:"start",padding:12,
        background:C.bg,border:`1px solid ${C.border}`,borderRadius:14,boxShadow:"0 24px 80px rgba(0,0,0,0.6)"}}>
      {/* os números da carteira e as famílias */}
      <div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0,maxHeight:"calc(96vh - 26px)"}}>
      <div style={{...painel,flex:"none",padding:"10px 13px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px 10px"}}>
        {[["serviços",base.length,C.text],
          ["fora do prazo",totalFora,C.red],
          ["setores com serviço",new Set(base.map(o=>o.sf)).size,C.text],
          ["com ponto no mapa",comPino,C.text]].map(([rot,v,cor])=>
          <div key={rot}><div style={{fontSize:19,fontWeight:800,lineHeight:1.1,color:cor,fontFamily:FONTE_NUM}}>{v}</div>
            <div style={{fontSize:11,color:C.textMuted}}>{rot}</div></div>)}
      </div>
      <div style={{...painel,flex:"1 1 auto",minHeight:0,display:"flex",flexDirection:"column"}}>
        {cabecalho("Famílias")}
        <div style={{overflow:"auto",minHeight:0}}>
          <button onClick={()=>{setFamSel(null);setSetorSel(null);setTimeout(()=>enquadrar(null),0);}}
            style={item(!famSel)}>
            <span style={{flex:1}}>Todas as famílias</span>
            <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{soFora?totalFora:base.length}</span>
            <span style={{minWidth:26,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{soFora?"":(totalFora||"")}</span>
          </button>
          {familias.map(f=><button key={f.nome} onClick={()=>f.n&&escolherFamilia(f.nome)}
            style={{...item(famSel===f.nome),opacity:f.n?1:0.4,cursor:f.n?"pointer":"default"}}>
            <span style={{flex:1,overflowWrap:"anywhere"}}>{f.nome}</span>
            <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{f.n}</span>
            <span style={{minWidth:26,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{soFora?"":(f.fora||"")}</span>
          </button>)}
        </div>
      </div>
      </div>

      {/* mapa */}
      <div style={{...painel,padding:10}}>
        <div style={{display:"flex",alignItems:"center",gap:7,flexWrap:"wrap",marginBottom:8}}>
          <button onClick={()=>{camRef.current.k=Math.min(RUAS_ZOOM_MAX,camRef.current.k*1.4);aplicarCamera();}} style={btnTiny}>＋</button>
          <button onClick={()=>{camRef.current.k=Math.max(1,camRef.current.k*0.71);aplicarCamera();}} style={btnTiny}>－</button>
          {/* Com um setor aberto, o botão deixa de ser "reenquadrar" e
              passa a ser a saída — em destaque, porque a tela está num
              recorte e precisa dizer como se volta dele. Esc faz o
              mesmo. */}
          {setorSel
            ?<button onClick={voltarAoMapa}
               style={{...btnTiny,background:C.accentBg,borderColor:"rgba(59,130,246,0.45)",color:C.accent,fontWeight:700}}>
               ← Voltar ao mapa todo</button>
            :<button onClick={()=>enquadrarFamilia()} style={btnTiny}>Reenquadrar</button>}
          <label style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:12.5,color:C.textMuted,
            cursor:"pointer",userSelect:"none",padding:"4px 10px",border:`1px solid ${C.border}`,borderRadius:7}}>
            <input type="checkbox" checked={soFora} onChange={e=>{setSoFora(e.target.checked);setSetorSel(null);}}/>
            só fora do prazo
          </label>
          <span style={{marginLeft:"auto",fontSize:11.5,color:C.textDim}}>
            {setorSel?`setor ${setorSel} em foco · Esc volta ao mapa todo`:"arraste para mover · roda do mouse ou pinça para aproximar"}</span>
          <button onClick={fecharGrande} title="Fecha o mapa e volta para o Pendente (Esc)"
            style={{...btnTiny,fontSize:12,padding:"4px 12px",color:C.text}}>✕ Fechar</button>
        </div>
        {/* userSelect:"none" porque arrastar o mapa é arrastar o mouse
            com o botão preso, e o navegador entende isso como seleção
            de texto: os rótulos dos setores saíam grifados de azul. */}
        <div ref={vpRef} onPointerLeave={()=>setDica(null)}
          style={{position:"relative",overflow:"hidden",borderRadius:10,background:C.bg,
            height:"calc(96vh - 118px)",touchAction:"none",cursor:"grab",
            userSelect:"none",WebkitUserSelect:"none",MozUserSelect:"none"}}>
          <svg ref={svgRef} preserveAspectRatio="xMidYMid meet" style={{display:"block",width:"100%",height:"100%"}}
            onClick={e=>{if(e.target===e.currentTarget&&!camRef.current.mexeu&&setorSel)voltarAoMapa();}}>
            {MAPA_SETORES.setores.map(s=>{
              const v=porSetor.get(s.setor),q=v?v.n:0,sel=setorSel===s.setor;
              return <polygon key={s.setor} data-setor={s.setor} data-sel={sel?"1":"0"}
                points={s.pontos.map(p=>p[0]+","+p[1]).join(" ")}
                fill={faixa(q)} stroke={sel?C.accent:MAPA_TRACO}
                opacity={setorSel&&!sel?0.2:1} style={{cursor:"pointer"}}
                onClick={()=>{if(!camRef.current.mexeu)escolherSetor(s.setor);}}
                onPointerEnter={e=>mostrarDica(e,{tipo:"setor",setor:s.setor,v})}
                onPointerLeave={()=>setDica(null)}/>;
            })}
            {/* as ruas: por cima do fundo dos setores, por baixo dos pontos.
                Não recebem clique nem mouse — quem responde continua
                sendo o setor embaixo delas. */}
            <g ref={ruasGRef} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{pointerEvents:"none"}}>
              {[3,2,1,0].map(c=><path key={c} data-c={c} stroke={RUAS_COR[c]} strokeWidth={RUAS_TRACO[c]}
                vectorEffect="non-scaling-stroke"/>)}
              <g data-nomes="1" fill="#eef2f7" stroke="#0b1220" strokeLinejoin="round" paintOrder="stroke"
                fontWeight={600} style={{fontFamily:FONTE_UI}}/>
            </g>
            {pontos.map((o,i)=>{
              const [bx,by]=proj(o.la,o.lo);
              return <circle key={i} data-os="1" data-fora={o.fora?"1":"0"}
                data-bx={bx.toFixed(2)} data-by={by.toFixed(2)} data-gi={o.gi} data-gn={o.gn}
                cx={bx.toFixed(2)} cy={by.toFixed(2)}
                fill={o.fora?C.red:C.green} stroke={C.bg} style={{cursor:"pointer"}}
                onClick={()=>{if(!camRef.current.mexeu)escolherSetor(o.sf);}}
                onPointerEnter={e=>mostrarDica(e,{tipo:"os",os:o})}
                onPointerLeave={()=>setDica(null)}/>;
            })}
            {MAPA_SETORES.setores.map(s=>{
              const v=porSetor.get(s.setor),q=v?v.n:0;
              const sel=setorSel===s.setor;
              return <text key={s.setor} data-setor={s.setor} data-cheio={q?"1":"0"} data-sel={sel?"1":"0"}
                x={s.cx} y={s.cy} textAnchor="middle" fontWeight={700}
                fill={sel?C.accent:C.textMuted} opacity={setorSel&&!sel?0.35:1}
                stroke={C.bg} strokeLinejoin="round" paintOrder="stroke" style={{pointerEvents:"none"}}>
                {q?s.setor+" · "+q:s.setor}</text>;
            })}
          </svg>
        </div>
        <div style={{display:"flex",gap:16,flexWrap:"wrap",marginTop:9,fontSize:11.5,color:C.textMuted}}>
          <span><i style={{display:"inline-block",width:9,height:9,borderRadius:"50%",background:C.green,marginRight:5}}/>dentro do prazo</span>
          <span><i style={{display:"inline-block",width:9,height:9,borderRadius:"50%",background:C.red,marginRight:5}}/>fora do prazo</span>
          <span style={{display:"inline-flex",alignItems:"center",gap:4}}>quantidade por setor
            {MAPA_FUNDO.map(c=><u key={c} style={{width:17,height:10,display:"inline-block",background:c,border:`1px solid ${MAPA_TRACO}`,textDecoration:"none"}}/>)}
          </span>
          {/* o crédito é exigência da licença do OpenStreetMap */}
          {ruasOk===true&&<span style={{marginLeft:"auto",color:C.textDim}}>aproxime para ver as ruas · ruas{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer"
              style={{color:C.textDim}}>© OpenStreetMap</a></span>}
          {ruasOk===false&&<span style={{marginLeft:"auto",color:C.amber||C.textDim}}>as ruas não carregaram — recarregue a página</span>}
        </div>
      </div>

      {/* setores — e, na janela, o que há no setor aberto vem aqui em
          cima: embaixo da grade ele ficaria escondido atrás da janela */}
      <div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0,maxHeight:"calc(96vh - 26px)"}}>
      {detalhe&&<div style={{...painel,flex:"0 1 auto",minHeight:0,display:"flex",flexDirection:"column"}}>
        <div style={{padding:"10px 13px",borderBottom:`1px solid ${C.border}`}}>
          <b style={{fontSize:14}}>Setor {setorSel}</b>
          <span style={{display:"block",color:C.textMuted,fontSize:12}}>
            {detalhe.lista.length} serviço{detalhe.lista.length===1?"":"s"}{famSel?` · ${famSel}`:""}
            {detalhe.lista.filter(o=>o.la===undefined).length?` · ${detalhe.lista.filter(o=>o.la===undefined).length} sem ponto`:""}</span>
        </div>
        <div style={{overflow:"auto",maxHeight:"34vh"}}>
          {detalhe.servicos.map(sv=><div key={sv.tss} style={{display:"flex",gap:8,alignItems:"flex-start",
            padding:"6px 13px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,lineHeight:1.3}}>
            <span style={{flex:1,overflowWrap:"anywhere"}}>{sv.tss}</span>
            <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{sv.n}</span>
            <span style={{minWidth:22,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{sv.fora||""}</span>
          </div>)}
        </div>
      </div>}
      <div style={{...painel,flex:"1 1 auto",minHeight:0,display:"flex",flexDirection:"column"}}>
        {cabecalho("Setores")}
        <div style={{overflow:"auto",minHeight:0}}>
          {[...porSetor.entries()].sort((a,b)=>b[1].n-a[1].n||a[0].localeCompare(b[0])).map(([sf,v])=>
            <button key={sf} onClick={()=>escolherSetor(sf)} style={item(setorSel===sf)}>
              <span style={{width:10,height:10,borderRadius:2,flex:"none",marginTop:3,background:faixa(v.n),border:`1px solid ${MAPA_TRACO}`}}/>
              <span style={{flex:1}}>Setor {sf}</span>
              <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{v.n}</span>
              <span style={{minWidth:24,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{v.fora||""}</span>
            </button>)}
          {!porSetor.size&&<div style={{padding:"12px 13px",color:C.textDim,fontSize:12.5}}>Nenhum serviço nesse filtro.</div>}
        </div>
      </div>
      </div>
    </div>

    {dica&&<div style={{position:"fixed",zIndex:1500,pointerEvents:"none",maxWidth:300,
      left:Math.min(dica.x+16,(typeof window!=="undefined"?window.innerWidth:1200)-312),
      top:Math.min(dica.y+16,(typeof window!=="undefined"?window.innerHeight:800)-170),
      background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"9px 11px",
      fontSize:12.5,lineHeight:1.45,boxShadow:"0 8px 28px rgba(0,0,0,0.5)"}}>
      {dica.html.tipo==="setor"
        ?<><b style={{display:"block"}}>Setor {dica.html.setor}</b>
           {famSel&&<span style={{display:"block",color:C.textDim}}>{famSel}</span>}
           {(dica.html.v?.n)||0} serviço{(dica.html.v?.n)===1?"":"s"}
           {dica.html.v?.fora?<span style={{color:C.red}}> · {dica.html.v.fora} fora do prazo</span>:null}
           <span style={{display:"block",color:C.textDim}}>clique para abrir a lista</span></>
        :<><b style={{display:"block"}}>{dica.html.os.tss}</b>
           <span style={{display:"block",color:C.textDim}}>{dica.html.os.fam}</span>
           {dica.html.os.end}
           <span style={{display:"block",color:C.textDim}}>{dica.html.os.bairro} · setor {dica.html.os.sf}</span>
           <span style={{display:"inline-block",marginTop:4,padding:"1px 8px",borderRadius:99,fontSize:11,
             fontWeight:700,color:"#fff",background:dica.html.os.fora?C.red:C.green}}>
             {dica.html.os.residual||(dica.html.os.fora?"fora do prazo":"dentro do prazo")}</span>
           {dica.html.os.gn>1&&<span style={{display:"block",marginTop:4,color:C.textDim}}>
             um de {dica.html.os.gn} serviços neste mesmo ponto</span>}</>}
    </div>}
  </div>;
}
