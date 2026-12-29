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
     IDG do mês (só para a conta que tem a aba IDG; sem ela, as
     famílias com mais fora do prazo).
   · O MAPA — alterna duas cenas: a carteira de agora (verde, âmbar o
     que vence hoje, vermelho fora) e o replay de ONTEM (só para quem
     tem a Produção). A cena sai do relógio (src/tvPainel.js).
   · A RUA  — "hoje na rua": o plano da manhã de cada equipe e quantos
     já saíram da carteira; e as equipes que mais executaram ONTEM.

   AS BAIXAS DE HOJE NÃO EXISTEM DURANTE O DIA: o robô de execuções
   roda às 00:30. Tudo o que é baixa neste painel é de ontem, e está
   escrito "ontem" em cima. Não trocar o rótulo por "hoje".

   A conta é do src/tvPainel.js. As peças do mapa são do Replay.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useRef, useMemo, useEffect } from "react";
import { PROJ } from "../data/mapaSetores";
import { norm, dataBR, REGUA_ISAP, acharNota, fmtISO, fmtDiaShort, fetchDiarioOS, lerEmRuaDeHoje, lerIdgDoMes, VALID_ATCS } from "../nucleo.jsx";
import { fetchCoordenadas } from "./Mapa.jsx";
import { P, FONTE_TELA, CAIXA, MapaDoDia, Corrida, useFundo, carregarDia, pontoDoDia, dataPorExtensoDoDia } from "./Replay.jsx";
import { montarReplay, estadoEm, enquadrar, horaDoMinuto, projetarNoDesenho } from "../replayDia.js";
import { resumoDaCarteira, equipesDeHoje, pontosDaCarteira, cenaDaTv, idadeDaCarga, diasParaTentar, chaveDoPonto } from "../tvPainel.js";
import { alertaDeHoje } from "../alertaPrazo.js";
import { indiceDasLinhas } from "../idgPrevisao.js";
import { contar as contarVistorias } from "../vistoria.js";
import { parados } from "../robos.js";

const NUM={fontVariantNumeric:"tabular-nums"};
const UNIDADE_DA_FOTO={923:"Interlagos",929:"Grajau",299:"Embu-Guacu"};
const CENAS=[["alternar","alternando"],["carteira","só a carteira"],["replay","só o replay de ontem"]];
const lerCena=()=>{ try{ const v=localStorage.getItem("pt-tv-cena"); return CENAS.some(c=>c[0]===v)?v:"alternar"; }catch{ return "alternar"; } };
const lerMeta=()=>{ try{ const v=Number(localStorage.getItem("idg-meta")); return Number.isFinite(v)&&v>0&&v<=100?v:85; }catch{ return 85; } };
const pct=v=>v==null?"—":v.toFixed(1).replace(".",",")+"%";

export function TvTela({rows,rawRows,updatedAt,unidadeLabel,atc=null,sess,robos,vistorias,aoSair}){
  const perfil=sess?.perfil||{};
  const veReplay=!!(perfil.pode_producao||perfil.admin), veIdg=!!perfil.pode_idg;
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
  const [idg,setIdg]=useState(null);           // null = lendo; {media,frentes} ou {erro}
  useEffect(()=>{ if(!veIdg) return; let vivo=true;
    lerIdgDoMes(sess?.access_token,hoje).then(l=>{ if(vivo) setIdg(indiceDasLinhas(l)); }).catch(()=>{ if(vivo) setIdg(s=>s&&!s.erro?s:{erro:true}); });
    return()=>{ vivo=false; }; },[veIdg,hoje,hora2,sess?.access_token]);
  /* O replay: o último dia antes de hoje que teve baixa (ontem; numa
     segunda, a sexta ou o sábado). Relido de duas em duas horas — de
     madrugada o dia de ontem chega (00:30) sem ninguém recarregar. */
  const [dia,setDia]=useState(null);           // null = lendo/sem; {dia,dados} ou {erro}
  useEffect(()=>{ if(!veReplay) return; let vivo=true;
    (async()=>{ try{ for(const x of diasParaTentar(hoje,4)){ const dados=await carregarDia(x);
          if(!vivo) return; if(dados.linhas.some(l=>atc!=null?Number(l.atc)===Number(atc):VALID_ATCS.includes(Number(l.atc)))){ setDia({dia:x,dados}); return; } }
        if(vivo) setDia({vazio:true}); }catch{ if(vivo) setDia(s=>s&&s.dados?s:{erro:true}); } })();
    return()=>{ vivo=false; }; },[veReplay,hoje,hora2,atc]);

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
  const pontos=useMemo(()=>pontosDaCarteira({rows,coords,projetar:(la,lo)=>projetarNoDesenho(la,lo,PROJ),
    vencemHoje:new Set(al.vencem.map(x=>chaveDoPonto(x.r))),cores:{prazo:P.vd,hoje:P.am,fora:P.vm}}),[rows,coords,al]);
  const quadro=useMemo(()=>enquadrar({ev:pontos},CAIXA),[pontos]);
  const rep=useMemo(()=>dia?.dados?montarReplay({linhas:dia.dados.linhas,pontoDe:pontoDoDia(dia.dados),atc,atcs:VALID_ATCS}):null,[dia,atc]);
  const fimDeOntem=useMemo(()=>rep?estadoEm(rep,rep.t1,{top:5}):null,[rep]);

  // ── a cena do mapa, desenhada fora do React ──
  const ruas=useFundo(), mapa=useRef(null);
  const [modo,setModo]=useState(lerCena);
  const trocarModo=v=>{ setModo(v); try{ localStorage.setItem("pt-tv-cena",v); }catch{} };
  const [cena,setCena]=useState({cena:"carteira",min:0});
  const vivos=useRef({}); vivos.current={rep,pontos,modo};
  useEffect(()=>{ let id, ultima="";
    const passo=()=>{ const {rep,pontos,modo}=vivos.current, tem=!!rep&&rep.total>0;
      let c=cenaDaTv(Date.now(),{temReplay:tem});
      if(modo==="carteira"||!tem) c={cena:"carteira",frac:0,seg:(Date.now()/1000)%1e6};
      else if(modo==="replay") c={cena:"replay",frac:((Date.now()/1000)%70)/70,seg:0};
      let min=0;
      if(c.cena==="replay"){ const t=rep.t0+c.frac*(rep.t1-rep.t0); min=Math.floor(t); mapa.current?.desenhar(t); }
      else mapa.current?.desenharPontos(pontos,c.seg);
      const chave=c.cena+"|"+min; if(chave!==ultima){ ultima=chave; setCena({cena:c.cena,min}); }
      id=requestAnimationFrame(passo); };
    id=requestAnimationFrame(passo); return()=>cancelAnimationFrame(id); },[]);
  const noReplay=cena.cena==="replay"&&!!rep;
  const estRep=useMemo(()=>noReplay?estadoEm(rep,cena.min,{top:5}):fimDeOntem,[noReplay,rep,cena.min,fimDeOntem]);

  // ── a tela não dorme, e os controles só aparecem com o mouse ──
  useEffect(()=>{ let trava=null, vivo=true;
    const pedir=async()=>{ try{ if(document.visibilityState==="visible"&&navigator.wakeLock) trava=await navigator.wakeLock.request("screen"); }catch{ /* o navegador não deixa: segue sem */ } if(!vivo&&trava) trava.release().catch(()=>{}); };
    pedir(); document.addEventListener("visibilitychange",pedir);
    return()=>{ vivo=false; document.removeEventListener("visibilitychange",pedir); if(trava) trava.release().catch(()=>{}); }; },[]);
  const [controles,setControles]=useState(true);
  useEffect(()=>{ let id=setTimeout(()=>setControles(false),6000);
    const f=()=>{ setControles(true); clearTimeout(id); id=setTimeout(()=>setControles(false),4000); };
    window.addEventListener("mousemove",f); window.addEventListener("touchstart",f);
    return()=>{ clearTimeout(id); window.removeEventListener("mousemove",f); window.removeEventListener("touchstart",f); }; },[]);
  useEffect(()=>{ const f=e=>{ if(e.key==="Escape"&&!document.fullscreenElement) aoSair(); };
    window.addEventListener("keydown",f); return()=>window.removeEventListener("keydown",f); },[aoSair]);
  const telaCheia=()=>{ try{ if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(()=>{}); }catch{} };

  // ── o cabeçalho ──
  const idade=idadeDaCarga(updatedAt,agora);
  const vist=vistorias?contarVistorias(vistorias):null;
  const robosParados=Array.isArray(robos)?parados(robos):null;
  const chip=(cor,txt,attr)=><span {...{[attr]:""}} style={{display:"inline-flex",alignItems:"center",gap:9,fontSize:21,color:P.mu,whiteSpace:"nowrap"}}>
    <i style={{width:14,height:14,borderRadius:"50%",background:cor,boxShadow:`0 0 12px ${cor}`,flexShrink:0}}/>{txt}</span>;

  const semEq=sabeEquipe?al.semEquipe.length:null, nVence=al.vencem.length;
  const meta=lerMeta();
  const cx={background:P.card,border:`1px solid ${P.bd}`,borderRadius:20,padding:"22px 26px",minHeight:0,overflow:"hidden",position:"relative"};
  const h3={margin:"0 0 12px",fontSize:19,letterSpacing:".16em",textTransform:"uppercase",color:P.dim,fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"};
  const par={background:P.card2,border:`1px solid ${P.bd}`,borderRadius:16,padding:"14px 18px"};
  const linhasRua=veReplay?6:12;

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
          <div data-tv-alerta data-estado={!nVence?"nada":semEq===null?"nao-sei":semEq>0?"sem-equipe":"com-equipe"}
            style={{marginTop:18,borderRadius:16,padding:"14px 18px",fontSize:23,lineHeight:1.3,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
              border:`2px solid ${!nVence?P.bd:semEq>0?P.vm:P.am}`,background:!nVence?P.card2:semEq>0?"#2a1216":"#2a2110",
              animation:semEq>0?"tvPisca 2.4s infinite":undefined}}>
            {!nVence?<span style={{color:P.mu}}>Nada vence hoje.</span>
              :<>⏰ <b style={{color:semEq>0?P.vm:P.am,fontSize:38,...NUM}}>{nVence}</b> vence{nVence===1?"":"m"} hoje
                {semEq===null?<div style={{fontSize:19,color:P.mu,whiteSpace:"normal"}}>{emRua.falha?"não consegui ler quem saiu com equipe":al.estado==="cedo"?"quem saiu com equipe chega às 08:30":al.estado==="lendo"?"lendo quem saiu com equipe…":"o Resumo do Dia não chegou: não sei quem está com equipe"}</div>
                  :semEq>0?<> · <b style={{color:P.vm,fontSize:38,...NUM}}>{semEq}</b> sem equipe</>:<span style={{color:P.mu}}> · todos com equipe</span>}</>}
          </div>
          {veIdg&&<div data-tv-idg style={{marginTop:22}}>
              <h3 style={{...h3,marginBottom:2}}>IDG do mês</h3>
              {idg===null?<div style={{fontSize:24,color:P.dim}}>lendo…</div>
                :idg.erro?<div style={{fontSize:22,color:P.mu}}>não consegui ler o IDG agora</div>
                :<><div style={{fontSize:66,fontWeight:700,...NUM}}>{pct(idg.media)}</div>
                  <div style={{height:16,borderRadius:8,background:"#1b2940",position:"relative",marginTop:6}}>
                    <i style={{position:"absolute",left:0,top:0,bottom:0,borderRadius:8,background:idg.media!=null&&idg.media>=meta?P.vd:P.az,width:Math.max(0,Math.min(100,idg.media||0))+"%"}}/>
                    <u style={{position:"absolute",top:-7,bottom:-7,width:3,background:P.am,left:meta+"%"}}/></div>
                  <div style={{marginTop:8,fontSize:18,color:P.dim}}>o que já foi executado no mês · a marca é a meta de {String(meta).replace(".",",")}%</div></>}
            </div>}
          <div data-tv-familias style={{marginTop:22}}>
              <h3 style={h3}>Mais fora do prazo</h3>
              {resumo.familiasFora.length?resumo.familiasFora.slice(0,veIdg?3:6).map(f=><div key={f.nome} style={{display:"flex",alignItems:"baseline",gap:12,fontSize:23,padding:"6px 0",borderBottom:`1px solid ${P.bd}`}}>
                  <span style={{flex:1,minWidth:0,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{f.nome}</span>
                  <b style={{color:P.vm,fontSize:28,...NUM}}>{f.fora}</b><span style={{color:P.dim,fontSize:18,...NUM}}>de {f.total}</span></div>)
                :<div style={{fontSize:23,color:P.mu}}>Nenhum serviço fora do prazo.</div>}
            </div>
        </div>

        {/* ── O MAPA ── */}
        <div data-tv-cena={cena.cena} style={cx}>
          <h3 style={h3}>{noReplay
            ?<>Ontem em replay · {fmtDiaShort(dia.dia)} · <span style={{color:P.vd,...NUM}}>{estRep.executados}</span> executado{estRep.executados===1?"":"s"}</>
            :<>No mapa agora · <span style={{color:P.vm,...NUM}}>{resumo.fora}</span> fora{nVence?<> · <span style={{color:P.am,...NUM}}>{nVence}</span> vence{nVence===1?"":"m"} hoje</>:null}</>}</h3>
          <div style={{position:"absolute",inset:"58px 14px 14px 14px"}}><MapaDoDia ref={mapa} rep={rep} ruas={ruas} quadro={quadro} gordo={1.5}/></div>
          {noReplay&&<div data-tv-replay-hora style={{position:"absolute",left:30,top:64,textShadow:"0 2px 14px #000"}}>
            <div style={{fontSize:64,fontWeight:700,lineHeight:1,...NUM}}>{horaDoMinuto(cena.min)}</div>
            <div style={{fontSize:19,color:P.am,letterSpacing:".12em",textTransform:"uppercase",marginTop:4}}>ontem · {dataPorExtensoDoDia(dia.dia)}</div></div>}
          <div style={{position:"absolute",left:26,bottom:22,fontSize:18,color:P.mu,background:"#070c16cc",border:`1px solid ${P.bd}`,borderRadius:12,padding:"8px 14px",display:"flex",gap:18}}>
            {(noReplay?[[P.vd,"executado"],[P.am,"não executado"],[P.cz,"passagem"]]:[[P.vd,"no prazo"],[P.am,"vence hoje"],[P.vm,"fora do prazo"]]).map(([c,t])=>
              <span key={t}><i style={{display:"inline-block",width:12,height:12,borderRadius:"50%",marginRight:8,background:c}}/>{t}</span>)}
            <span style={{color:P.dim}}>ruas © OpenStreetMap</span>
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
          {veReplay&&<div data-tv-ontem data-estado={rep&&rep.total?"ok":dia?.erro?"falha":dia?.vazio?"vazio":"lendo"} style={{...cx,flexShrink:0}}>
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
      {veReplay&&<label style={{color:P.mu}}>mapa:{" "}
        <select data-tv-modo value={modo} onChange={e=>trocarModo(e.target.value)} style={{font:"inherit",color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"5px 8px",colorScheme:"dark"}}>
          {CENAS.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>}
      <button data-tv-cheia onClick={telaCheia} style={{font:"inherit",fontWeight:700,color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"6px 12px",cursor:"pointer"}}>⛶ Tela cheia</button>
      <button data-tv-sair onClick={aoSair} style={{font:"inherit",fontWeight:700,color:P.tx,background:P.card,border:`1px solid ${P.bd}`,borderRadius:8,padding:"6px 12px",cursor:"pointer"}}>✕ Sair do modo TV</button>
    </div>
    <style>{`@keyframes tvPisca{50%{box-shadow:0 0 34px #ff7a7a66}}`}</style>
  </div>;
}
