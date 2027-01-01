/* ════════════════════════════════════════════════════════════
   Robos.jsx — o aviso de robô parado: a faixa de cima e o quadro do Admin.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useCallback, useEffect, useRef } from "react";
import { lerRobos, paradosPara, SO_ADMIN, fraseDoRobo, duracaoRobo, horaRobo } from "../robos.js";
import { FONTE_UI, C } from "../nucleo.jsx";


/* ━━━ O AVISO DE ROBÔ PARADO (27/12/2026) ━━━
   (Bryan: "vamos fazer o aviso quando o robô para".) O site pergunta ao
   banco, de dois em dois minutos, como está cada robô (src/robos.js,
   sql/robo_batida.sql). Havendo um parado, uma faixa âmbar fica em cima
   da tela, para toda conta que entra — é ela que explica por que o
   número da tela está velho. Sem o SQL no banco não há faixa nem erro.
   Falha de leitura NÃO vira aviso de robô parado: "não consegui
   perguntar" não é "o robô parou". */
/* A SESSÃO É RENOVADA ANTES DE LER (01/01/2027). O token do Supabase
   dura uma hora; esta leitura ia com o que estivesse guardado e, vencido,
   o quadro do Admin mostrava "Não consegui ler agora (401 … JWT expired)"
   — e a faixa de robô parado ficava cega até outra leitura do site
   renovar a sessão. `antes` é o `tokenValido` do App: renova se falta
   menos de um minuto e devolve false se a sessão acabou de vez (aí quem
   fala é o App, mandando para o login). */
export function useRobos(ativo,antes){
  const [est,setEst]=useState({robos:[],lido:false,ausente:false,erro:""});
  const antesRef=useRef(antes); antesRef.current=antes;
  const ler=useCallback(async()=>{
    try{
      if(antesRef.current&&!(await antesRef.current())) return;
      const r=await lerRobos();
      setEst(r.ausente?{robos:[],lido:true,ausente:true,erro:""}:{robos:r.robos,lido:true,ausente:false,erro:""});
    }catch(e){ setEst(a=>({...a,erro:e.message||String(e)})); }
  },[]);
  useEffect(()=>{
    if(!ativo) return;
    ler(); const id=setInterval(ler,120000);
    return ()=>clearInterval(id);
  },[ativo,ler]);
  return {...est,recarregar:ler};
}
export function FaixaRobos({robos,admin}){
  const todos=paradosPara(robos,admin);
  const lista=todos.filter(r=>!SO_ADMIN.has(r.robo));     // os que deixam a tela desatualizada
  const reserva=todos.filter(r=>SO_ADMIN.has(r.robo));    // só o admin recebe estes
  if(!todos.length) return null;
  return <div data-robos-parados={todos.length} style={{margin:"0 0 12px",padding:"9px 14px",borderRadius:10,background:C.amberBg,
      border:"1px solid rgba(245,158,11,0.45)",color:C.amber,fontSize:13,fontWeight:600,lineHeight:1.5}}>
    {lista.length>0&&<div>⚠ {lista.length===1?"Um robô está parado":lista.length+" robôs estão parados"} — o que depende dele{lista.length===1?"":"s"} pode estar desatualizado na tela.</div>}
    {lista.map(r=><div key={r.robo} data-robo-parado={r.robo} style={{fontWeight:500,color:C.text,fontSize:12.5}}>• {fraseDoRobo(r)}</div>)}
    {reserva.map(r=><div key={r.robo} data-robo-parado={r.robo} data-so-admin style={{marginTop:lista.length?6:0}}>
      <div>⚠ A cópia de segurança não está sendo feita — o site funciona normalmente; o que parou é a cópia de reserva. Só o administrador vê este aviso.</div>
      <div style={{fontWeight:500,color:C.text,fontSize:12.5}}>• {fraseDoRobo(r)}{r.ultimo_resultado==="erro"&&r.ultimo_erro?` — ${r.ultimo_erro}`:""}</div>
    </div>)}
  </div>;
}
/* O quadro do Admin: todos os robôs, parados ou não, com o erro da
   última tentativa — é onde se olha antes de abrir o log da nuvem. */
export function QuadroRobos({est}){
  if(est.ausente) return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 16px",marginBottom:16,fontSize:12.5,color:C.textDim}}>
    <b style={{color:C.text}}>Robôs</b> — o aviso de robô parado ainda não está no banco (falta rodar o <code>sql/robo_batida.sql</code>).</div>;
  const cel={padding:"6px 10px",fontSize:12.5,borderTop:`1px solid ${C.border}`,textAlign:"left",verticalAlign:"top"};
  const cab={...cel,borderTop:"none",fontSize:10.5,letterSpacing:.6,textTransform:"uppercase",color:C.textDim,fontWeight:700};
  return <div data-quadro-robos style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"14px 16px",marginBottom:16,overflowX:"auto"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
      <b style={{fontSize:14}}>Robôs</b>
      <span style={{fontSize:12,color:C.textDim}}>a hora da última rodada de cada um</span>
      <button onClick={est.recarregar} style={{marginLeft:"auto",padding:"4px 10px",borderRadius:7,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:12,cursor:"pointer",fontFamily:FONTE_UI}}>Atualizar</button>
    </div>
    {est.erro&&<div style={{fontSize:12.5,color:C.amber,marginBottom:8}}>Não consegui ler agora ({est.erro}). O que está abaixo é da última leitura boa.</div>}
    {!est.robos.length?<div style={{fontSize:12.5,color:C.textDim}}>{est.lido?"Nenhum robô registrou rodada ainda. Eles começam a aparecer aqui depois de atualizados na nuvem.":"Lendo…"}</div>
    :<table style={{borderCollapse:"collapse",width:"100%",minWidth:620}}>
      <thead><tr><th style={cab}>Robô</th><th style={cab}>Situação</th><th style={cab}>Última rodada boa</th><th style={cab}>Última tentativa</th><th style={cab}>Avisa depois de</th></tr></thead>
      <tbody>{est.robos.map(r=><tr key={r.robo} data-robo={r.robo}>
        <td style={{...cel,fontWeight:700}}>{r.nome}</td>
        <td style={{...cel,fontWeight:700,color:r.atrasado?C.amber:C.green}}>{r.atrasado?"⚠ PARADO":"em dia"}</td>
        <td style={cel}>{r.ultima_ok?<>{horaRobo(r.ultima_ok)} <span style={{color:C.textDim}}>· há {duracaoRobo(r.minutos_sem_ok)}</span></>:<span style={{color:C.textDim}}>nenhuma</span>}</td>
        <td style={cel}>{horaRobo(r.ultima_tentativa)||"—"}{r.ultimo_resultado==="erro"&&<div style={{color:C.red,fontSize:12}}>falhou{r.falhas_seguidas>1?` (${r.falhas_seguidas} seguidas)`:""}: {r.ultimo_erro||"sem detalhe"}</div>}</td>
        <td style={{...cel,color:C.textDim}}>{duracaoRobo(r.tolerancia_min)} sem rodada boa</td>
      </tr>)}</tbody>
    </table>}
  </div>;
}
