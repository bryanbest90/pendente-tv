/* ════════════════════════════════════════════════════════════
   Tv.jsx — o MODO TV: um painel para ficar ligado na parede.

   (Bryan, 29/12/2026, depois de ver a demonstração: "pode colocar as
   outras duas modificações".)

   Sem menu, letras grandes, tudo se atualiza sozinho. É um palco de
   1920×1080 esticado até caber na tela — numa TV de qualquer tamanho
   as proporções são as mesmas. As cores são fixas, escuras.

   TRÊS COLUNAS:
   · AGORA  — a carteira (os números de capa da Pendente), o que vence
     hoje e quantos estão sem equipe (a conta do alerta do dia), e o
     que está fora do prazo na frente que o mapa mostra.
     O IDG NÃO APARECE NA TV (Bryan, 29/12/2026, 13:38: "Idg do mês não
     acho interessante mostrar"). Não trazer de volta.
   · O MAPA — a carteira de AGORA (verde, âmbar o que vence hoje,
     vermelho fora), girando por FRENTE de minuto em minuto. (Bryan,
     29/12/2026, 11:12: "deve mostrar como está o mapa na hora, e ele
     vai trocando de frente, não de família, de minuto em minuto, não
     mostrar o replay".) O replay é só da aba Produção — NÃO trazer de
     volta para cá. A frente da vez sai do relógio (src/tvPainel.js).
     QUEM ESCOLHE A FRENTE CLICA NO QUADRINHO DELA, embaixo do mapa
     (Bryan, 13:38: "ao invés de ter aquele dropbox... é melhor as
     frentes serem clicáveis nos cards ali embaixo"): clicou, o mapa
     para nela; clicou de novo, volta a trocar sozinho.
     E O MAPA APROXIMA, ARRASTA E RESPONDE AO MOUSE ("aproximar dos
     endereços igual é na aba mapa e passar o mouse e saber do que se
     trata"). Aproximado e esquecido, volta sozinho ao mapa inteiro
     depois de 3 minutos sem mouse: TV de parede parada num bairro não
     serve para nada.
   · A RUA  — "hoje na rua": o plano da manhã de cada equipe e quantos
     já saíram da carteira; e as equipes que mais executaram ONTEM
     (só para quem tem a Produção).

   AS BAIXAS DE HOJE NÃO EXISTEM DURANTE O DIA: o robô de execuções
   roda às 00:30. O único quadro de baixa deste painel é de ontem, e
   está escrito "ontem" em cima. Não trocar o rótulo por "hoje".

   A conta é do src/tvPainel.js. As peças do mapa são do Replay.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useRef, useMemo, useEffect, useCallback } from "react";
import { PROJ } from "../data/mapaSetores";
import { norm, dataBR, REGUA_ISAP, acharNota, fmtISO, fmtDiaShort, fetchDiarioOS, lerEmRuaDeHoje, VALID_ATCS, FRENTE_ORDER, FRENTE_REGRA } from "../nucleo.jsx";
import { fetchCoordenadas } from "./Mapa.jsx";
import { P, FONTE_TELA, CAIXA, MapaDoDia, Corrida, useFundo, lerBaixas, dataPorExtensoDoDia } from "./Replay.jsx";
import { montarReplay, estadoEm, enquadrar, projetarNoDesenho } from "../replayDia.js";
import { resumoDaCarteira, servicosFora, equipesDeHoje, pontosDaCarteira, frentesDaCarteira, frenteNoMapa, idadeDaCarga, diasParaTentar, chaveDoPonto } from "../tvPainel.js";
import { alertaDeHoje } from "../alertaPrazo.js";
import { pontoPerto } from "../mapaCamera.js";
import { contar as contarVistorias } from "../vistoria.js";
import { paradosPara } from "../robos.js";

const NUM={fontVariantNumeric:"tabular-nums"};
const UNIDADE_DA_FOTO={923:"Interlagos",929:"Grajau",299:"Embu-Guacu"};
/* "girar" = troca de frente sozinho; ou o id da frente em que alguém
   clicou, e o mapa fica parado nela. Fica guardado neste navegador. */
const ALT_FRENTES=140;   // as duas fileiras de frentes embaixo do mapa
const nomeCurto=f=>f.id==="TODAS"?"Todas":f.id==="OUTROS"?"Outros":f.nome.charAt(0)+f.nome.slice(1).toLowerCase();
const lerModo=()=>{ try{ return localStorage.getItem("pt-tv-frente")||"girar"; }catch{ return "girar"; } };
// De quanto em quanto tempo troca de frente. Um minuto; o ajuste escondido é para o teste.
const lerSeg=()=>{ try{ const v=Number(localStorage.getItem("pt-tv-seg")); return Number.isFinite(v)&&v>=1&&v<=600?v:60; }catch{ return 60; } };
// Mapa aproximado e esquecido volta sozinho ao inteiro depois deste tempo sem mouse. Três minutos; o ajuste escondido é para o teste.
const lerVolta=()=>{ try{ const v=Number(localStorage.getItem("pt-tv-volta")); return Number.isFinite(v)&&v>=1&&v<=3600?v:180; }catch{ return 180; } };
const ORDEM_SIT={fora:0,hoje:1,prazo:2};

export function TvTela({rows,rawRows,updatedAt,unidadeLabel,atc=null,sess,robos,vistorias,aoSair}){
  const perfil=sess?.perfil||{};
  const veOntem=!!(perfil.pode_producao||perfil.admin);
  const [agora,setAgora]=useState(()=>Date.now());
  useEffect(()=>{ const id=setInterval(()=>setAgora(Date.now()),1000); return()=>clearInterval(id); },[]);
  const d=new Date(agora), hoje=fmtISO(d), minuto=Math.floor(agora/60000), hora2=Math.floor(agora/7200000);

  // ── o palco esticado até caber ──
  const [esc,setEsc]=useState(()=>Math.min(window.innerWidth/1920,window.innerHeight/1080));
  useEffect(()=>{ const f=()=>setEsc(Math.min(window.innerWidth/1920,window.innerHeight/1080)); window.addEventListener("resize",f); return()=>window.removeEventListener("resize",f); },[]);

  // ── as leituras ──
  const [emRua,setEmRua]=useState({dados:null,falha:false});
  useEffect(()=>{ let vivo=true;
    const ler=async()=>{ try{ const x=await lerEmRuaDeHoje(); if(vivo) setEmRua({dados:x,falha:false}); }catch{ if(vivo) setEmRua(s=>({dados:s.dados,falha:true})); } };
    ler(); const id=setInterval(ler,10*60000); return()=>{ vivo=false; clearInterval(id); }; },[updatedAt,hoje]);
  const [fotoOntem,setFotoOntem]=useState(null);
  useEffect(()=>{ let vivo=true; const ontem=diasParaTentar(hoje,1)[0];
    fetchDiarioOS(ontem).then(x=>{ if(vivo) setFotoOntem(x||[]); }).catch(()=>{ if(vivo) setFotoOntem([]); });
    return()=>{ vivo=false; }; },[hoje]);
  const [coords,setCoords]=useState(null);
  useEffect(()=>{ let vivo=true; fetchCoordenadas().then(m=>{ if(vivo) setCoords(m); }).catch(()=>{ /* fica com as de antes */ });
    return()=>{ vivo=false; }; },[updatedAt]);
  /* As baixas de ONTEM, para o quadro "quem mais executou": o último dia
     antes de hoje que teve baixa (numa segunda, o sábado ou a sexta).
     Só as baixas, sem ponto nenhum — o mapa da TV não as desenha.
     Relido de duas em duas horas: de madrugada o dia de ontem chega
     (00:30) sem ninguém recarregar. */
  const [dia,setDia]=useState(null);           // null = lendo; {dia,linhas}, {vazio} ou {erro}
  useEffect(()=>{ if(!veOntem) return; let vivo=true;
    (async()=>{ try{ for(const x of diasParaTentar(hoje,4)){ const linhas=await lerBaixas(x);
          if(!vivo) return; if(linhas.some(l=>atc!=null?Number(l.atc)===Number(atc):VALID_ATCS.includes(Number(l.atc)))){ setDia({dia:x,linhas}); return; } }
        if(vivo) setDia({vazio:true}); }catch{ if(vivo) setDia(s=>s&&s.linhas?s:{erro:true}); } })();
    return()=>{ vivo=false; }; },[veOntem,hoje,hora2,atc]);

  // ── as contas ──
  const resumo=useMemo(()=>resumoDaCarteira(rows,6),[rows]);
  const al=useMemo(()=>{ const gravada=Date.parse(updatedAt||"");
    return alertaDeHoje({rows:rows||[],emRua:emRua.falha?null:emRua.dados,agoraMs:minuto*60000,
      ctx:{regua:REGUA_ISAP,norm,dataBR,gravadaMs:Number.isFinite(gravada)?gravada:minuto*60000},
      tagsDe:r=>{ const n=acharNota(r["Número OS"],r["TSS"]); return n?[...(n.tags||[]),...(n.herdadas||[])]:[]; }}); },[rows,emRua,minuto,updatedAt]);
  const sabeEquipe=al.estado==="ok"&&!emRua.falha;
  const rua=useMemo(()=>equipesDeHoje({emRua:emRua.falha&&!emRua.dados?null:emRua.dados,
    carteira:(rawRows||[]).filter(r=>atc!=null?Number(r["ATC"])===Number(atc):VALID_ATCS.includes(Number(r["ATC"]))),
    fotoOntem:(fotoOntem||[]).filter(r=>atc==null||r.unidade===UNIDADE_DA_FOTO[atc]),norm,agoraMs:minuto*60000}),[emRua,rawRows,fotoOntem,atc,minuto]);
  /* As frentes (as da aba Carteira), cada uma com os pontos dela. O
     enquadramento é o da carteira INTEIRA, para o mapa não pular de
     lugar a cada troca de frente. */
  const frentes=useMemo(()=>{ const vence=new Set(al.vencem.map(x=>chaveDoPonto(x.r)));
    return frentesDaCarteira(rows,FRENTE_REGRA,FRENTE_ORDER).map(f=>({...f,servFora:servicosFora(f.rows,6),vencem:f.rows.filter(r=>vence.has(chaveDoPonto(r))).length,
      pontos:pontosDaCarteira({rows:f.rows,coords,projetar:(la,lo)=>projetarNoDesenho(la,lo,PROJ),vencemHoje:vence,cores:{prazo:P.vd,hoje:P.am,fora:P.vm}})})); },[rows,coords,al]);
  const quadro=useMemo(()=>enquadrar({ev:frentes[0].pontos},CAIXA),[frentes]);
  const rep=useMemo(()=>dia?.linhas?montarReplay({linhas:dia.linhas,pontoDe:null,atc,atcs:VALID_ATCS}):null,[dia,atc]);
  const estRep=useMemo(()=>rep?estadoEm(rep,rep.t1,{top:5}):null,[rep]);

  // ── a frente da vez, desenhada fora do React ──
  const ruas=useFundo(), mapa=useRef(null), caixaMapa=useRef(null);
  const [modo,setModo]=useState(lerModo);
  const trocarModo=v=>{ setModo(v); try{ localStorage.setItem("pt-tv-frente",v); }catch{} };
  const [vez,setVez]=useState({id:"TODAS",frac:0,parado:null});
  const mouse=useRef({geral:Date.now(),mapa:0});     // a última vez que o mouse mexeu: em qualquer lugar, e em cima do mapa
  const destaque=useRef(null), dicaChave=useRef("");
  const [dica,setDica]=useState(null);               // o que está embaixo do mouse: {x,y,w,h,itens}
  const [perto,setPerto]=useState(false);            // o mapa está aproximado?
  const vivos=useRef({}); vivos.current={frentes,modo,vezId:vez.id};
  /* O MAPA NÃO É REDESENHADO SESSENTA VEZES POR SEGUNDO À TOA (02/01/2027).
     Era: a cada quadro, o mapa inteiro e os ~900 pontos, para sempre — numa
     TV de parede, que é a máquina mais fraca da casa. O que se mexe sozinho
     é só o anel de quem vence hoje. Agora: com o mouse em cima do mapa (ou a
     câmera mexendo) desenha a cada quadro, como antes; parado, 20 vezes por
     segundo se há anel pulsando, 4 se não há; e na hora quando troca a frente,
     a lista de pontos ou o ponto em destaque. */
  useEffect(()=>{ let id, ultima="", seg=lerSeg(), atual=null, frac=0, feito={lista:null,dest:null,t:0,pulso:false};
    const passo=()=>{ const {frentes,modo}=vivos.current, agora=Date.now();
      const v=frenteNoMapa({agoraMs:agora,frentes,seg,modo,atual,mouseMs:mouse.current.mapa});
      const f=frentes.find(x=>x.id===v.id)||frentes[0]; atual=f.id; if(v.frac!=null) frac=v.frac;
      const dest=destaque.current, pulso=f.pontos===feito.lista?feito.pulso:f.pontos.some(p=>p.pulsa);
      const cada=agora-mouse.current.mapa<1500?0:pulso?50:250;
      if(mapa.current&&(f.pontos!==feito.lista||dest!==feito.dest||agora-feito.t>=cada)){
        mapa.current.desenharPontos(f.pontos,(agora/1000)%1e6,dest); feito={lista:f.pontos,dest,t:agora,pulso}; }
      const chave=f.id+"|"+(v.parado||"")+"|"+Math.floor(frac*100); if(chave!==ultima){ ultima=chave; setVez({id:f.id,frac,parado:v.parado}); }
      id=requestAnimationFrame(passo); };
    id=requestAnimationFrame(passo); return()=>cancelAnimationFrame(id); },[]);
  const daVez=frentes.find(f=>f.id===vez.id)||frentes[0];
  const fixa=vez.parado==="fixa";

  /* ── o mouse no mapa: a dica do ponto ──
     Quem responde é o ponto mais perto do mouse (11 px). A dica fica
     presa ao PONTO, não ao mouse, e some quando a câmera mexe ou a
     frente troca — o ponto pode não estar mais ali. */
  const limparDica=useCallback(()=>{ if(dicaChave.current){ dicaChave.current=""; destaque.current=null; setDica(null); } },[]);
  const aoPassar=e=>{ mouse.current.mapa=Date.now();
    if(e.buttons&1){ limparDica(); return; }             // arrastando: sem dica
    const m=mapa.current?.onde(e.clientX,e.clientY), el=caixaMapa.current; if(!m||!el) return;
    const {frentes,vezId}=vivos.current, f=frentes.find(x=>x.id===vezId)||frentes[0];
    const h=pontoPerto(f.pontos,m.x,m.y,11*m.porPx);
    if(!h){ limparDica(); return; }
    const chave=f.id+"|"+h.ponto.x+"|"+h.ponto.y; if(chave===dicaChave.current) return;
    const t=mapa.current.naTela(h.ponto.x,h.ponto.y), r=el.getBoundingClientRect(), k=r.width/(el.offsetWidth||1);
    dicaChave.current=chave; destaque.current=h.ponto;
    setDica({x:(t[0]-r.left)/k,y:(t[1]-r.top)/k,w:el.offsetWidth,h:el.offsetHeight,
      itens:[...h.juntos].sort((a,b)=>ORDEM_SIT[a.sit]-ORDEM_SIT[b.sit])}); };
  const aoMexer=useCallback(p=>{ mouse.current.geral=mouse.current.mapa=Date.now(); setPerto(p); limparDica(); },[limparDica]);
  useEffect(()=>{ limparDica(); },[vez.id,limparDica]);
  // aproximado e esquecido: volta ao mapa inteiro
  useEffect(()=>{ if(!perto) return; const seg=lerVolta();
    const id=setInterval(()=>{ if(Date.now()-mouse.current.geral>seg*1000) mapa.current?.voltar(); },1000);
    return()=>clearInterval(id); },[perto]);
  // de quem vence hoje, com quem está (só quando o Resumo do Dia deixa saber)
  const equipeDe=useMemo(()=>new Map(sabeEquipe?al.vencem.map(x=>[chaveDoPonto(x.r),x]):[]),[al,sabeEquipe]);
  const foraLista=daVez.id==="TODAS"?resumo.familiasFora:daVez.servFora;
  const foraMostra=foraLista.slice(0,6);
  const foraResto=Math.max(0,(daVez.id==="TODAS"?resumo.fora:daVez.fora)-foraMostra.reduce((n,f)=>n+f.fora,0));

  // ── a tela não dorme, e os controles só aparecem com o mouse ──
  useEffect(()=>{ let trava=null, vivo=true;
    const pedir=async()=>{ try{ if(document.visibilityState==="visible"&&navigator.wakeLock) trava=await navigator.wakeLock.request("screen"); }catch{ /* o navegador não deixa: segue sem */ } if(!vivo&&trava) trava.release().catch(()=>{}); };
    pedir(); document.addEventListener("visibilitychange",pedir);
    return()=>{ vivo=false; document.removeEventListener("visibilitychange",pedir); if(trava) trava.release().catch(()=>{}); }; },[]);
  const [controles,setControles]=useState(true);
  useEffect(()=>{ let id=setTimeout(()=>setControles(false),6000);
    const f=()=>{ mouse.current.geral=Date.now(); setControles(true); clearTimeout(id); id=setTimeout(()=>setControles(false),4000); };
    window.addEventListener("mousemove",f); window.addEventListener("touchstart",f);
    return()=>{ clearTimeout(id); window.removeEventListener("mousemove",f); window.removeEventListener("touchstart",f); }; },[]);
  useEffect(()=>{ const f=e=>{ if(e.key==="Escape"&&!document.fullscreenElement) aoSair(); };
    window.addEventListener("keydown",f); return()=>window.removeEventListener("keydown",f); },[aoSair]);
  const telaCheia=()=>{ try{ if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(()=>{}); }catch{} };

  // ── o cabeçalho ──
  const idade=idadeDaCarga(updatedAt,agora);
  const vist=vistorias?contarVistorias(vistorias):null;
  const robosParados=Array.isArray(robos)?paradosPara(robos,false):null;   // a cópia de segurança parada não vai para a TV
  const chip=(cor,txt,attr)=><span {...{[attr]:""}} style={{display:"inline-flex",alignItems:"center",gap:9,fontSize:21,color:P.mu,whiteSpace:"nowrap"}}>
    <i style={{width:14,height:14,borderRadius:"50%",background:cor,boxShadow:`0 0 12px ${cor}`,flexShrink:0}}/>{txt}</span>;

  const semEq=sabeEquipe?al.semEquipe.length:null, nVence=al.vencem.length;
  const cx={background:P.card,border:`1px solid ${P.bd}`,borderRadius:20,padding:"22px 26px",minHeight:0,overflow:"hidden",position:"relative"};
  const h3={margin:"0 0 12px",fontSize:19,letterSpacing:".16em",textTransform:"uppercase",color:P.dim,fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"};
  const par={background:P.card2,border:`1px solid ${P.bd}`,borderRadius:16,padding:"14px 18px"};
  const linhasRua=veOntem?6:12;

  return <div data-tv style={{position:"fixed",inset:0,zIndex:1300,background:"#000",fontFamily:FONTE_TELA,color:P.tx,colorScheme:"dark",cursor:controles?"default":"none",overflow:"hidden"}}>
    <div style={{position:"absolute",left:"50%",top:"50%",width:1920,height:1080,transform:`translate(-50%,-50%) scale(${esc})`,background:P.fundo,
      padding:"28px 34px",display:"grid",gridTemplateRows:"86px minmax(0,1fr)",gap:22,boxSizing:"border-box"}}>

      <div style={{display:"flex",alignItems:"center",gap:22,minWidth:0}}>
        <svg width="64" height="64" viewBox="0 0 512 512" style={{flexShrink:0}}><rect width="512" height="512" rx="112" fill="#0f2a47"/><path d="M256 84 C196 176 142 244 142 316 a114 114 0 0 0 228 0 C370 244 316 176 256 84 Z" fill="#4aa8ff"/></svg>
        <div style={{flexShrink:0}}><div data-tv-titulo style={{fontSize:38,fontWeight:700,lineHeight:1.1}}>{atc!=null?unidadeLabel:"Polo Interlagos"}</div>
          <div style={{color:P.mu,fontSize:22}}>{dataPorExtensoDoDia(hoje)}</div></div>
        <div data-tv-chips style={{display:"flex",gap:26,marginLeft:18,minWidth:0,overflow:"hidden"}}>
          {idade&&chip(idade.velha?P.am:P.vd,`carteira ${idade.txt}`,"data-tv-idade")}
          {vist&&vist.pendente>0&&chip(P.am,`${vist.pendente} vistoria${vist.pendente===1?"":"s"} aguardando`,"data-tv-vistorias")}
          {robosParados&&(robosParados.length?chip(P.vm,`${robosParados[0].nome} parado${robosParados.length>1?` (+${robosParados.length-1})`:""}`,"data-tv-robos")
            :chip(P.vd,"robôs em dia","data-tv-robos"))}
        </div>
        <div data-tv-hora style={{marginLeft:"auto",fontSize:70,fontWeight:700,flexShrink:0,...NUM}}>{String(d.getHours()).padStart(2,"0")}:{String(d.getMinutes()).padStart(2,"0")}</div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"520px minmax(0,1fr) 560px",gap:22,minHeight:0}}>
        {/* ── AGORA ── */}
        <div style={cx}>
          <h3 style={h3}>Carteira agora</h3>
          <div data-tv-total style={{fontSize:150,fontWeight:700,lineHeight:1,letterSpacing:"-.01em",color:P.az,...NUM}}>{rows?resumo.total:"—"}</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18,marginTop:16}}>
            <div style={par}><small style={{fontSize:20,color:P.mu,display:"block"}}>No prazo</small><b data-tv-prazo style={{fontSize:74,lineHeight:1.05,color:P.vd,...NUM}}>{rows?resumo.noPrazo:"—"}</b></div>
            <div style={par}><small style={{fontSize:20,color:P.mu,display:"block"}}>Fora do prazo</small><b data-tv-fora style={{fontSize:74,lineHeight:1.05,color:P.vm,...NUM}}>{rows?resumo.fora:"—"}</b></div>
          </div>
          <div className={semEq>0?"tv-pisca":undefined} style={{marginTop:18,borderRadius:16,position:"relative"}}>
          <div data-tv-alerta data-estado={!nVence?"nada":semEq===null?"nao-sei":semEq>0?"sem-equipe":"com-equipe"}
            style={{borderRadius:16,padding:"14px 18px",fontSize:23,lineHeight:1.3,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
              border:`2px solid ${!nVence?P.bd:semEq>0?P.vm:P.am}`,background:!nVence?P.card2:semEq>0?"#2a1216":"#2a2110"}}>
            {!nVence?<span style={{color:P.mu}}>Nada vence hoje.</span>
              :<>⏰ <b style={{color:semEq>0?P.vm:P.am,fontSize:38,...NUM}}>{nVence}</b> vence{nVence===1?"":"m"} hoje
                {semEq===null?<div style={{fontSize:19,color:P.mu,whiteSpace:"normal"}}>{emRua.falha?"não consegui ler quem saiu com equipe":al.estado==="cedo"?"quem saiu com equipe chega às 08:30":al.estado==="lendo"?"lendo quem saiu com equipe…":"o Resumo do Dia não chegou: não sei quem está com equipe"}</div>
                  :semEq>0?<> · <b style={{color:P.vm,fontSize:38,...NUM}}>{semEq}</b> sem equipe</>:<span style={{color:P.mu}}> · todos com equipe</span>}</>}
          </div>
          </div>
          {/* A lista acompanha a FRENTE que está no mapa (Bryan, 29/12/2026, 13:00: "o painel ao lado deve mostrar
              também os fora do prazo de acordo com a frente"). Em "Todas" é a carteira inteira, por família; numa
              frente, os SERVIÇOS dela com mais fora do prazo. Os três números grandes de cima continuam sendo a
              carteira inteira — o da frente está no título do mapa. Cabem seis linhas: o IDG saiu daqui. */}
          <div data-tv-familias data-frente={daVez.id} style={{marginTop:16}}>
              {/* o nome da frente vai sem a caixa alta espaçada do título: "MANUTENÇÃO ESGOTO" assim não cabe na largura do quadro */}
              <h3 style={{...h3,whiteSpace:"nowrap"}}>{daVez.id==="TODAS"?"Mais fora do prazo":<>Fora do prazo · <span style={{color:P.az,letterSpacing:0,textTransform:"none",fontSize:20,fontWeight:700}}>{nomeCurto(daVez)}</span></>}</h3>
              {foraMostra.length?foraMostra.map(f=><div key={f.nome} data-tv-fora-linha style={{display:"flex",alignItems:"center",gap:12,fontSize:daVez.id==="TODAS"?23:21,padding:"5px 0",borderBottom:`1px solid ${P.bd}`,minHeight:35}}>
                  <span style={{flex:1,minWidth:0,lineHeight:1.15,display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical",overflow:"hidden"}}>{f.nome}</span>
                  <b style={{color:P.vm,fontSize:28,...NUM}}>{f.fora}</b><span style={{color:P.dim,fontSize:18,whiteSpace:"nowrap",...NUM}}>de {f.total}</span></div>)
                :<div style={{fontSize:23,color:P.mu}}>{daVez.id==="TODAS"?"Nenhum serviço fora do prazo.":"Nada fora do prazo nesta frente."}</div>}
              {/* a lista é curta; o que não coube é dito, para a soma das linhas não parecer menor que o número do mapa */}
              {foraResto>0&&<div data-tv-fora-resto style={{fontSize:17,color:P.dim,marginTop:5}}>e mais <b style={{color:P.vm,...NUM}}>{foraResto}</b> fora em {daVez.id==="TODAS"?(foraResto===1?"outra família":"outras famílias"):(foraResto===1?"outro serviço":"outros serviços")}</div>}
            </div>
        </div>

        {/* ── O MAPA ── */}
        <div data-tv-frente={daVez.id} style={cx}>
          <h3 style={h3}>No mapa agora</h3>
          {/* a frente da vez, grande: é o que se lê de longe. O número é de SERVIÇOS; o mapa só desenha quem tem ponto, e a diferença vai escrita na legenda */}
          <div data-tv-frente-titulo style={{display:"flex",alignItems:"baseline",gap:16,whiteSpace:"nowrap",marginTop:-2}}>
            <span style={{fontSize:32,fontWeight:700,letterSpacing:"-.01em"}}>{daVez.id==="TODAS"||daVez.id==="OUTROS"?daVez.nome:daVez.nome.charAt(0)+daVez.nome.slice(1).toLowerCase()}</span>
            <span style={{fontSize:20,color:P.mu}}><b style={{color:P.tx,...NUM}}>{daVez.total}</b> serviço{daVez.total===1?"":"s"} · <b style={{color:daVez.fora?P.vm:P.mu,...NUM}}>{daVez.fora}</b> fora{daVez.vencem?<> · <b style={{color:P.am,...NUM}}>{daVez.vencem}</b> vence{daVez.vencem===1?"":"m"} hoje</>:null}</span>
          </div>
          <div ref={caixaMapa} data-tv-mapa onPointerMove={aoPassar} onPointerLeave={limparDica}
            style={{position:"absolute",inset:`104px 14px ${ALT_FRENTES+24}px 14px`,cursor:!controles?"none":dica?"pointer":perto?"grab":"default"}}>
            <MapaDoDia ref={mapa} rep={null} ruas={ruas} quadro={quadro} gordo={1.5} mexe nomes aoMexer={aoMexer}/>
            {/* o que está embaixo do mouse: o serviço, o endereço e o prazo — como na aba Mapa. Sem nome nem telefone de cliente. */}
            {dica&&<div data-tv-dica style={{position:"absolute",zIndex:6,pointerEvents:"none",width:340,boxSizing:"border-box",
                ...(dica.x<dica.w/2?{left:dica.x+18}:{right:dica.w-dica.x+18}),...(dica.y<dica.h/2?{top:dica.y+18}:{bottom:dica.h-dica.y+18}),
                background:"#0b1220f4",border:`1px solid ${P.bd}`,borderRadius:14,padding:"12px 15px",fontSize:18,lineHeight:1.3,boxShadow:"0 10px 34px #000b"}}>
              {dica.itens.length>1&&<div style={{fontSize:15,color:P.mu,marginBottom:7}}>{dica.itens.length} serviços neste mesmo ponto</div>}
              {dica.itens.slice(0,3).map((p,i)=>{ const r=p.lin, so=dica.itens.length===1, eq=equipeDe.get(chaveDoPonto(r));
                const end=[String(r["Endereço"]||"").trim(),String(r["Número"]||"").trim()].filter(Boolean).join(", "), resid=String(r["Tempo Residual"]||"").trim();
                return <div key={chaveDoPonto(r)} data-tv-dica-item style={i?{marginTop:9,paddingTop:9,borderTop:`1px solid ${P.bd}`}:undefined}>
                  <b style={{display:"block"}}>{String(r["TSS"]||"").trim()||"(sem serviço)"}</b>
                  {so&&<span style={{display:"block",color:P.dim,fontSize:15}}>{String(r["Família"]||"").trim()}</span>}
                  <span style={{display:"block"}}>{end||"sem endereço"}</span>
                  {so&&<span style={{display:"block",color:P.dim,fontSize:15}}>{[String(r["Bairro"]||"").trim(),r["SF"]?"setor "+String(r["SF"]).trim():"","OS "+r["Número OS"]].filter(Boolean).join(" · ")}</span>}
                  <span style={{display:"inline-block",marginTop:6,padding:"1px 11px",borderRadius:99,fontSize:15,fontWeight:700,color:"#0b1220",background:p.cor,...NUM}}>
                    {p.sit==="fora"?"fora do prazo":p.sit==="hoje"?"vence hoje":"no prazo"}{resid?" · "+resid:""}</span>
                  {p.sit==="hoje"&&eq&&<span style={{marginLeft:9,fontSize:15,color:eq.com?P.mu:P.vm}}>{eq.com?(eq.quem?"com "+eq.quem:"com equipe"):"sem equipe"}</span>}
                </div>; })}
              {dica.itens.length>3&&<div style={{marginTop:8,fontSize:15,color:P.mu}}>e mais {dica.itens.length-3}</div>}
            </div>}
          </div>
          {/* ＋ e － (para quem não tem roda no mouse) e a volta ao mapa inteiro. Só aparecem com o mouse, ou enquanto o mapa está aproximado. */}
          <div data-tv-zoom style={{position:"absolute",left:26,top:112,display:"flex",flexDirection:"column",gap:7,zIndex:4,opacity:controles||perto?1:0,pointerEvents:controles||perto?"auto":"none",transition:"opacity .4s"}}>
            {[["＋",1.5,"aproximar"],["－",1/1.5,"afastar"]].map(([t,fz,tit])=><button key={t} type="button" title={tit} data-tv-zoom-botao={tit} onClick={()=>mapa.current?.zoom(fz)}
              style={{width:42,height:42,font:"inherit",fontSize:22,fontWeight:700,color:P.tx,background:"#0b1220e6",border:`1px solid ${P.bd}`,borderRadius:10,cursor:"pointer",padding:0}}>{t}</button>)}
            {perto&&<button type="button" data-tv-inteiro onClick={()=>mapa.current?.voltar()} title="voltar ao mapa inteiro (ou dois cliques no mapa)"
              style={{height:42,font:"inherit",fontSize:16,fontWeight:700,color:"#0b1220",background:P.az,border:"none",borderRadius:10,cursor:"pointer",padding:"0 13px",whiteSpace:"nowrap"}}>⤢ Mapa inteiro</button>}
          </div>
          {/* a legenda não segura o mouse: o ponto que está embaixo dela também responde */}
          <div style={{position:"absolute",right:26,top:108,pointerEvents:"none",fontSize:17,color:P.mu,background:"#070c16cc",border:`1px solid ${P.bd}`,borderRadius:12,padding:"7px 13px",lineHeight:1.6}}>
            {[[P.vd,"no prazo"],[P.am,"vence hoje"],[P.vm,"fora do prazo"]].map(([c,t])=>
              <div key={t}><i style={{display:"inline-block",width:12,height:12,borderRadius:"50%",marginRight:8,background:c}}/>{t}</div>)}
            {coords&&daVez.total>daVez.pontos.length?<div data-tv-sem-ponto style={{color:P.tx}}>{daVez.total-daVez.pontos.length} sem ponto no mapa</div>:null}
            <div style={{color:P.dim,fontSize:14}}>ruas © OpenStreetMap</div>
          </div>
          {/* parado numa frente fica ESCRITO (ninguém pode achar que a TV travou); a dica de uso só aparece com o mouse */}
          {(fixa||controles)&&<div data-tv-aviso-mapa data-parado={fixa?"1":"0"} style={{position:"absolute",left:26,bottom:ALT_FRENTES+34,zIndex:4,pointerEvents:"none",fontSize:16,lineHeight:1.3,
              color:fixa?P.am:P.mu,background:"#070c16dd",border:`1px solid ${fixa?P.am:P.bd}`,borderRadius:10,padding:"6px 12px",whiteSpace:"nowrap"}}>
            {fixa?<>📌 Parado em <b>{nomeCurto(daVez)}</b> · clique nela de novo para voltar a trocar</>
              :"clique numa frente · a roda do mouse aproxima · passe o mouse num ponto"}</div>}
          {/* as frentes, em duas fileiras, com o nome inteiro: a da vez acesa, com a barra do minuto andando.
              CLICAR numa para o mapa nela; clicar de novo volta a trocar sozinho. Frente sem serviço não se clica. */}
          <div data-tv-frentes style={{position:"absolute",left:14,right:14,bottom:14,height:ALT_FRENTES,display:"grid",gridTemplateColumns:`repeat(${Math.ceil(frentes.length/2)},1fr)`,gridTemplateRows:"1fr 1fr",gap:8}}>
            {frentes.map(f=>{ const on=f.id===daVez.id, tem=f.rows.length>0, presa=on&&fixa;
              return <button key={f.id} type="button" disabled={!tem} data-tv-frente-chip={f.id} data-on={on?"1":"0"} data-presa={presa?"1":"0"}
                  onClick={()=>trocarModo(modo===f.id?"girar":f.id)} title={!tem?"sem serviço nesta frente":presa?"clique para voltar a trocar de frente sozinho":"clique para o mapa parar nesta frente"}
                  style={{font:"inherit",color:"inherit",textAlign:"left",display:"block",minWidth:0,position:"relative",overflow:"hidden",borderRadius:12,padding:"7px 10px",
                  background:on?"#16263f":P.card2,border:`1px solid ${presa?P.am:on?P.az:P.bd}`,boxShadow:presa?`inset 0 0 0 1px ${P.am}`:undefined,opacity:tem?1:.45,cursor:tem&&controles?"pointer":"inherit"}}>
                <div style={{fontSize:14,lineHeight:"17px",height:17,color:presa?P.am:on?P.az:P.mu,fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{presa?"📌 ":""}{nomeCurto(f)}</div>
                <div style={{fontSize:27,fontWeight:700,lineHeight:1.2,whiteSpace:"nowrap",...NUM}}>{f.total} <span style={{fontSize:17,fontWeight:600,color:f.fora?P.vm:P.dim}}>· {f.fora} fora</span></div>
                {on&&!fixa&&<i style={{position:"absolute",left:0,bottom:0,height:4,width:(vez.frac*100)+"%",background:P.az}}/>}
              </button>; })}
          </div>
        </div>

        {/* ── A RUA ── */}
        <div style={{display:"flex",flexDirection:"column",gap:22,minHeight:0}}>
          <div data-tv-hoje data-estado={emRua.falha&&!emRua.dados?"falha":rua.estado} style={{...cx,flex:1}}>
            <h3 style={h3}>Hoje na rua</h3>
            {emRua.falha&&!emRua.dados?<div style={{fontSize:23,color:P.mu,lineHeight:1.4}}>Não consegui ler o Resumo do Dia.</div>
            :rua.estado==="lendo"?<div style={{fontSize:23,color:P.dim}}>lendo…</div>
            :rua.estado==="cedo"?<div style={{fontSize:23,color:P.mu,lineHeight:1.4}}>O resumo de quem saiu com equipe chega às 08:30.</div>
            :rua.estado==="semResumo"?<div style={{fontSize:23,color:P.am,lineHeight:1.4}}>O Resumo do Dia de hoje não chegou.</div>
            :<>
              <div data-tv-hoje-numeros style={{fontSize:21,color:P.mu,marginBottom:12,lineHeight:1.3}}>
                <div><b style={{color:P.tx,fontSize:29,...NUM}}>{rua.nEquipes}</b> equipe{rua.nEquipes===1?"":"s"} · <b style={{color:P.tx,fontSize:29,...NUM}}>{rua.plano}</b> serviço{rua.plano===1?"":"s"} no plano da manhã</div>
                {rua.sabeSaidas?<div><b style={{color:P.vd,fontSize:29,...NUM}}>{rua.sairam}</b> já {rua.sairam===1?"saiu":"saíram"} da carteira</div>
                  :<div style={{color:P.am,fontSize:19}}>⚠ sem a foto de ontem não dá para saber quantos já saíram</div>}
              </div>
              {rua.equipes.slice(0,linhasRua).map(e=><div key={e.nome} data-tv-equipe={e.nome} style={{height:54,position:"relative"}}>
                <div style={{fontSize:22,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",paddingRight:110}}>{e.nome}</div>
                <span style={{position:"absolute",right:0,top:-3,fontSize:25,fontWeight:700,...NUM}}>
                  {rua.sabeSaidas?<><span style={{color:P.vd}}>{e.sairam}</span><span style={{color:P.dim,fontSize:19,fontWeight:400}}> de {e.plano}</span></>:<span>{e.plano}</span>}</span>
                <div style={{height:9,borderRadius:5,background:"#1b2940",marginTop:5,overflow:"hidden"}}>
                  <i style={{display:"block",height:"100%",borderRadius:5,background:P.vd,width:(rua.sabeSaidas&&e.plano?100*e.sairam/e.plano:0)+"%",transition:"width .6s ease"}}/></div>
              </div>)}
              {rua.equipes.length>linhasRua&&<div style={{fontSize:18,color:P.dim}}>e mais {rua.equipes.length-linhasRua} equipe{rua.equipes.length-linhasRua===1?"":"s"}</div>}
            </>}
          </div>
          {veOntem&&<div data-tv-ontem data-estado={rep&&rep.total?"ok":dia?.erro?"falha":dia?.vazio?"vazio":"lendo"} style={{...cx,flexShrink:0}}>
            <h3 style={h3}>{dia?.dia?`Ontem · ${fmtDiaShort(dia.dia)} · quem mais executou`:"Ontem · quem mais executou"}</h3>
            {rep&&rep.total?<>
                <div style={{fontSize:22,color:P.mu,marginBottom:10}}>
                  <b style={{color:P.vd,fontSize:30,...NUM}}>{estRep.executados}</b> executado{estRep.executados===1?"":"s"} · <b style={{color:P.am,fontSize:30,...NUM}}>{estRep.naoExecutados}</b> não executado{estRep.naoExecutados===1?"":"s"}</div>
                <Corrida ranking={estRep.ranking} linhas={5} alt={50} fonte={22} valor={26}/></>
              :<div style={{fontSize:22,color:P.mu,lineHeight:1.4}}>{dia?.erro?"Não consegui ler as baixas de ontem.":dia?.vazio?"Nenhuma baixa nos últimos dias.":"lendo as baixas de ontem…"}</div>}
          </div>}
        </div>
      </div>
    </div>

    <div data-tv-controles style={{position:"fixed",right:18,bottom:18,display:"flex",gap:10,alignItems:"center",opacity:controles?1:0,pointerEvents:controles?"auto":"none",transition:"opacity .4s",
      background:"#0b1220ee",border:`1px solid ${P.bd}`,borderRadius:12,padding:"8px 10px",fontSize:14}}>
      <button data-tv-cheia onClick={telaCheia} style={{font:"inherit",fontWeight:700,color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"6px 12px",cursor:"pointer"}}>⛶ Tela cheia</button>
      <button data-tv-sair onClick={aoSair} style={{font:"inherit",fontWeight:700,color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"6px 12px",cursor:"pointer"}}>✕ Sair do modo TV</button>
    </div>
    {/* O pisca é pela OPACIDADE de uma camada com a sombra fixa (02/01/2027):
        sombra animada faz a TV repintar a tela sessenta vezes por segundo. */}
    <style>{`.tv-pisca::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:0 0 34px #ff7a7a66;opacity:0;animation:tvPiscaOp 2.4s ease infinite;will-change:opacity}@keyframes tvPiscaOp{50%{opacity:1}}`}</style>
  </div>;
}
