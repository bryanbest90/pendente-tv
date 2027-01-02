/* ════════════════════════════════════════════════════════════
   Pendente.jsx — as peças da aba Pendente: o painel, a lateral, a linha de cada família, o gráfico do histórico, a projeção e os modais dela.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { tempo } from "../prazo.js";
import { projetar, dataHoraBR, paraCampo } from "../projecao.js";
import { alertaDeHoje, equipesDosServicos, textoDaEquipe, notaDaEquipe } from "../alertaPrazo.js";
import { XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Area, ComposedChart, Bar as RBar, Line as RLine } from "recharts";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import {
  lerEmRuaDeHoje,
  lerXLSX, fetch, SessaoCtx, TSS_PARA_GRUPO, SUB_POR_FAMILIA, FONTE_UI, FONTE_NUM, numStyle, RAIO,
  familiaTssVisivel, VALID_ATCS, UNITS, norm, osKey, isGloballyExcludedTss, C, A, fetchDiarioOS,
  REGUA_ISAP, dataBR, fetchEntradasDoPeriodo, fmtDiaShort, fmtDiaFull, COR_NOTA, diaISO,
  minutosResiduais, SummaryCard, Check, dateInputStyle, btnTiny, ICONE_ABA, Icone, matchGasStreet,
  acharNota, fmtISO, contarDesenho
} from "../nucleo.jsx";
import { OSModal } from "./OSModal.jsx";

const grupoDaTss=t=>TSS_PARA_GRUPO[String(t??"").trim()]||String(t??"").trim();
const UNIT_TO_HISTORICO = { geral: null, interlagos: "Interlagos", grajau: "Grajau", embu: "Embu-Guacu" };
/* A LISTA de quem sumiu num dia — o cartão que abre ao clicar na
   faixa cinza.

   Existe porque "sumiram 6" é um número que ninguém consegue checar.
   Com a OS na mão dá para abrir no GEOCALL e ver o motivo — e se a
   maioria tiver baixa lá e não aqui, o defeito é do robô de
   execuções, não do gráfico. Um dia só, então não precisa paginar. */
async function fetchSumiram(token,dia){
  const cab=token?authHeaders(token):HEADERS;
  const r=await fetch(SUPABASE_URL+
    `/rest/v1/v_producao_sumiram?dia=eq.${dia}`+
    "&select=unidade,familia,numero_os,tss,ultima_foto,dias_na_carteira"+
    "&order=dias_na_carteira.desc,numero_os.asc,tss.asc",{headers:cab});
  if(!r.ok&&r.status!==206) return null;
  return await r.json();
}
// Equivalentes ambar do sideActive/sideHover, que sao azuis.
const FUNDO_NOTA_ATIVO="rgba(233,185,73,0.14)";
const HOVER_NOTA="rgba(233,185,73,0.07)";

/* ── Pill / Bar / SummaryCard / Check ── */
function Pill({value,color,bg,border,onClick,clickable}){
  return <span onClick={onClick} style={{...numStyle,textShadow:color===C.red?`0 0 14px ${A(C.red,"55")}`:undefined,display:"inline-flex",alignItems:"center",justifyContent:"center",minWidth:46,padding:"5px 14px",borderRadius:RAIO,fontSize:15,fontWeight:600,color,background:bg,border:`1px solid ${border}`,cursor:clickable?"pointer":"default",transition:"transform 0.1s,box-shadow 0.15s"}}
    onMouseEnter={e=>{if(clickable){e.currentTarget.style.transform="scale(1.08)";e.currentTarget.style.boxShadow=`0 0 12px ${A(color,"33")}`;}}}
    onMouseLeave={e=>{if(clickable){e.currentTarget.style.transform="scale(1)";e.currentTarget.style.boxShadow="none";}}}>{value}</span>;
}
function Bar({prazo,fora,total}){if(!total)return null;const pP=(prazo/total)*100,pF=(fora/total)*100;
  // No painel a barra ganha escala atrás: dez traços de 10%, como
  // instrumento marca. Sem ela "42%" é um número que se lê; com
  // ela, é uma posição que se vê. E as cores ficam chapadas, que o
  // gradiente borra justamente a divisa entre os dois pedaços.
  return <div style={{display:"flex",alignItems:"center",gap:10,width:"100%"}}>
    <div style={{flex:1,position:"relative"}}>
      <div style={{height:7,borderRadius:1,background:C.cardAlt,overflow:"hidden",display:"flex"}}>
        <div style={{width:`${pP}%`,background:C.green,transition:"width 0.5s"}}/>
        <div style={{width:`${pF}%`,background:C.red,transition:"width 0.5s",boxShadow:`0 0 10px ${A(C.red,"66")}`}}/>
      </div>
      <div style={{position:"absolute",inset:0,pointerEvents:"none",opacity:.5,
        backgroundImage:`repeating-linear-gradient(90deg,${C.border} 0 1px,transparent 1px 10%)`}}/>
    </div>
    <span style={{fontSize:12,color:pF>=50?C.red:C.textDim,minWidth:36,textAlign:"right",...numStyle}}>{pF.toFixed(0)}%</span></div>;
}

/* ── Diff Modal (comparação dia a dia) ── */
function DiffModal({historico,dia,prevDia,activeUnit,familyFilter,abrirPlanilhaEntradas,onClose}){
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];
  const diffColor = (v) => v < 0 ? C.green : v > 0 ? C.red : C.textDim;
  const diffText = (v) => v > 0 ? "+"+v : String(v);

  const diffData = useMemo(()=>{
    const agrupar = (d) => {
      const m = {};
      historico.forEach(r => {
        if (r.dia !== d) return;
        if (unidadeFilter !== null && r.unidade !== unidadeFilter) return;
        if (familyFilter.size > 0 && !familyFilter.has(r.familia)) return;
        if (!m[r.familia]) m[r.familia] = { no_prazo:0, fora_prazo:0, total:0 };
        m[r.familia].no_prazo += r.no_prazo;
        m[r.familia].fora_prazo += r.fora_prazo;
        m[r.familia].total += r.total;
      });
      return m;
    };
    const atual = agrupar(dia);
    const anterior = prevDia ? agrupar(prevDia) : {};
    const allFams = new Set([...Object.keys(atual), ...Object.keys(anterior)]);
    const rows = [];
    allFams.forEach(fam => {
      const a = anterior[fam] || { total:0, no_prazo:0, fora_prazo:0 };
      const b = atual[fam] || { total:0, no_prazo:0, fora_prazo:0 };
      rows.push({ familia:fam, anterior:a.total, atual:b.total, diff:b.total-a.total,
        antFora:a.fora_prazo, atualFora:b.fora_prazo, diffFora:b.fora_prazo-a.fora_prazo });
    });
    rows.sort((a,b) => a.diff - b.diff);
    return rows;
  },[historico,dia,prevDia,unidadeFilter,familyFilter]);

  const totais = useMemo(()=> diffData.reduce((acc,r) => ({
    anterior:acc.anterior+r.anterior, atual:acc.atual+r.atual, diff:acc.diff+r.diff,
    antFora:acc.antFora+r.antFora, atualFora:acc.atualFora+r.atualFora, diffFora:acc.diffFora+r.diffFora,
  }),{anterior:0,atual:0,diff:0,antFora:0,atualFora:0,diffFora:0}),[diffData]);

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:900,maxHeight:"80vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Variação da Carteira</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            {prevDia ? fmtDiaFull(prevDia)+" → "+fmtDiaFull(dia) : fmtDiaFull(dia)+" (sem dia anterior)"}
            {" · "}<span style={{color:diffColor(totais.diff),fontWeight:700}}>{diffText(totais.diff)} OS</span>
          </div>
        </div>
        {/* O CAMINHO DO GRÁFICO PARA A PLANILHA. Clicar na barra já
            abria esta tela desde antes, então o botão entra AQUI em
            vez de o clique ganhar um segundo significado — duas coisas
            no mesmo clique seria um jeito de nunca saber qual vai
            acontecer. (26/11/2026) */}
        {abrirPlanilhaEntradas&&<button onClick={()=>{abrirPlanilhaEntradas(dia,dia);onClose();}}
          title="Quais serviços entraram neste dia, para conferir no GEOCALL — abre a planilha de entradas"
          style={{background:C.accentBg,border:"1px solid rgba(59,130,246,0.35)",color:C.accent,
            fontSize:11.5,fontWeight:700,cursor:"pointer",padding:"5px 12px",borderRadius:RAIO,marginRight:6}}>
          ⤓ Entradas em planilha
        </button>}
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>
      <div style={{padding:"12px 20px",display:"flex",gap:16,borderBottom:`1px solid ${C.border}`,background:C.cardAlt}}>
        <div style={{flex:1,textAlign:"center"}}><div style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5}}>Total</div><div style={{fontSize:22,fontWeight:800,color:diffColor(totais.diff)}}>{diffText(totais.diff)}</div></div>
        <div style={{flex:1,textAlign:"center"}}><div style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5}}>Fora do Prazo</div><div style={{fontSize:22,fontWeight:800,color:diffColor(totais.diffFora)}}>{diffText(totais.diffFora)}</div></div>
        <div style={{flex:1,textAlign:"center"}}><div style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5}}>Reduziram</div><div style={{fontSize:22,fontWeight:800,color:C.green}}>{diffData.filter(r=>r.diff<0).length}</div></div>
      </div>
      <div style={{overflowY:"auto",flex:1}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
            <th style={thStyle}>Família</th>
            <th style={{...thStyle,textAlign:"center"}}>{prevDia?fmtDiaShort(prevDia):"—"}</th>
            <th style={{...thStyle,textAlign:"center"}}>{fmtDiaShort(dia)}</th>
            <th style={{...thStyle,textAlign:"center"}}>Diferença</th>
            <th style={{...thStyle,textAlign:"center"}}>Fora Prazo</th>
          </tr></thead>
          <tbody>
            {diffData.map((r,i)=>(
              <tr key={r.familia} style={{background:i%2?C.cardAlt:"transparent"}} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,fontWeight:600}}>{r.familia}</td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{r.anterior}</td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",fontWeight:600}}>{r.atual}</td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",fontWeight:700,color:diffColor(r.diff)}}>
                  {r.diff!==0?<span style={{display:"inline-flex",alignItems:"center",gap:4,padding:"2px 10px",borderRadius:6,background:r.diff<0?C.greenBg:C.redBg,border:`1px solid ${r.diff<0?C.greenBorder:C.redBorder}`}}>{r.diff<0?"↓":"↑"} {diffText(r.diff)}</span>:<span style={{color:C.textDim}}>—</span>}
                </td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>
                  {r.diffFora!==0?<span style={{fontWeight:600,color:diffColor(r.diffFora)}}>{diffText(r.diffFora)}</span>:<span style={{color:C.textDim}}>—</span>}
                </td>
              </tr>))}
            <tr style={{background:C.headerBg,fontWeight:800}}>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`}}>TOTAL</td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{totais.anterior}</td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>{totais.atual}</td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:diffColor(totais.diff)}}>
                <span style={{padding:"3px 12px",borderRadius:6,background:totais.diff<0?C.greenBg:totais.diff>0?C.redBg:"transparent",border:`1px solid ${totais.diff<0?C.greenBorder:totais.diff>0?C.redBorder:C.border}`}}>{totais.diff<0?"↓":"↑"} {diffText(totais.diff)}</span>
              </td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:diffColor(totais.diffFora)}}>{diffText(totais.diffFora)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}
const thStyle = {padding:"10px 14px",textAlign:"left",fontSize:11,fontWeight:700,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"};

/* ── Family Dropdown (multi-select) ── */
function FamilyDropdown({allFamilies,selected,onChange}){
  const [open,setOpen]=useState(false);
  const ref=useRef();
  const allSelected = selected.size===0;
  const label = allSelected ? "Todas as famílias" : selected.size===1 ? [...selected][0] : selected.size+" famílias";

  useEffect(()=>{
    const close=(e)=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false);};
    document.addEventListener("mousedown",close);return()=>document.removeEventListener("mousedown",close);
  },[]);

  const toggle=(fam)=>{
    const n=new Set(selected);
    if(n.has(fam)) n.delete(fam); else n.add(fam);
    if(n.size===allFamilies.length) onChange(new Set());
    else onChange(n);
  };
  const selectAll=()=>onChange(new Set());

  return <div ref={ref} style={{position:"relative"}}>
    <div onClick={()=>setOpen(!open)} style={{display:"flex",alignItems:"center",gap:6,padding:"5px 12px",borderRadius:8,border:`1px solid ${C.border}`,background:C.cardAlt,cursor:"pointer",fontSize:12,color:allSelected?C.textDim:C.accent,fontWeight:600,whiteSpace:"nowrap",maxWidth:220,overflow:"hidden",textOverflow:"ellipsis"}}>
      <span style={{flex:1,overflow:"hidden",textOverflow:"ellipsis"}}>{label}</span>
      <span style={{fontSize:8,color:C.textDim}}>{open?"▲":"▼"}</span>
    </div>
    {open&&<div style={{position:"absolute",top:"100%",left:0,marginTop:4,background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"6px 0",zIndex:100,minWidth:260,maxHeight:300,overflowY:"auto",boxShadow:"0 8px 32px rgba(0,0,0,0.5)"}}>
      <div onClick={selectAll} style={{display:"flex",alignItems:"center",gap:8,padding:"7px 14px",cursor:"pointer",fontSize:12,fontWeight:700,color:allSelected?C.accent:C.textMuted,borderBottom:`1px solid ${C.border}`}}
        onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
        <Check checked={allSelected} onChange={selectAll}/> Todas
      </div>
      {allFamilies.map(fam=>{
        const on = selected.size===0 || selected.has(fam);
        return <div key={fam} onClick={()=>toggle(fam)} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 14px",cursor:"pointer",fontSize:12,color:on?C.text:C.textDim,opacity:on?1:0.5}}
          onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
          <Check checked={on} onChange={()=>toggle(fam)}/> {fam}
        </div>;
      })}
    </div>}
  </div>;
}

/* ── Historico Chart com filtros ── */
function CustomTooltip({active,payload,label}){
  if(!active||!payload?.length)return null;
  return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 14px",fontSize:12,boxShadow:"0 8px 24px rgba(0,0,0,0.4)"}}>
    <div style={{fontWeight:700,color:C.text,marginBottom:6}}>{label}</div>
    {/* value nulo acontece no primeiro dia da série, onde "saíram" não
        tem dia anterior com que comparar. Sem a guarda, o toLocaleString
        derrubava o tooltip inteiro. */}
    {/* "Saíram" é a soma das duas partes da barra empilhada. A
        primeira pergunta diante da coluna é quanto saiu da carteira
        naquele dia; a divisão entre executado e não executado é a
        segunda. O gráfico mostra a altura, o tooltip dá o número. */}
    {(()=>{const v=k=>payload.find(p=>p.dataKey===k)?.value;
           const e=v("executados"), n=v("nao_executados"), o=v("outro_motivo"), s=v("sumiram");
           if(e==null&&n==null&&o==null&&s==null) return null;
           return <div style={{display:"flex",alignItems:"center",gap:8,padding:"2px 0",borderBottom:`1px solid ${C.border}`,marginBottom:4,paddingBottom:5}}>
             <span style={{width:8,height:8,borderRadius:2,background:C.textMuted,flexShrink:0}}/><span style={{color:C.textMuted}}>Saíram:</span>
             <span style={{fontWeight:700,color:C.text,fontVariantNumeric:"tabular-nums"}}>{((e||0)+(n||0)+(o||0)+(s||0)).toLocaleString("pt-BR")}</span>
           </div>;})()}
    {payload.filter(p=>p.value!=null).map((p,i)=>(<div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"2px 0"}}>
      <span style={{width:8,height:8,borderRadius:"50%",background:p.color,flexShrink:0}}/><span style={{color:C.textMuted}}>{p.name}:</span>
      <span style={{fontWeight:700,color:p.color,fontVariantNumeric:"tabular-nums"}}>{Number(p.value).toLocaleString("pt-BR")}</span>
    </div>))}
    {/* A CONTA ESCRITA. Sem ela, quem lê o tooltip de um dia só compara
        a carteira DELE com o movimento DELE e encontra um buraco que
        não existe — a barra do dia D é o que entrou e saiu de D−1 para
        D. Escrever `ontem − saíram + entraram = hoje` encerra a dúvida
        sem precisar de explicação ao lado. */}
    {(()=>{const row=payload[0]?.payload;
           if(row?.ontem==null||row?.entraram==null) return null;
           const v=k=>payload.find(p=>p.dataKey===k)?.value;
           const e=v("executados"), n=v("nao_executados"), o=v("outro_motivo"), s=v("sumiram");
           if(e==null&&n==null&&o==null&&s==null) return null;
           const sai=(e||0)+(n||0)+(o||0)+(s||0), ent=row.entraram;
           return <div style={{fontSize:10,color:C.textDim,marginTop:5,borderTop:`1px solid ${C.border}`,paddingTop:5,lineHeight:1.5}}>
             <div style={{fontVariantNumeric:"tabular-nums",color:C.textMuted}}>
               {row.ontem.toLocaleString("pt-BR")} − {sai.toLocaleString("pt-BR")} + {ent.toLocaleString("pt-BR")} = <strong style={{color:C.text}}>{(row.ontem-sai+ent).toLocaleString("pt-BR")}</strong>
             </div>
             <div>carteira de {fmtDiaShort(row.diaAnt)}, movimento até {label}</div>
           </div>;})()}
    <div style={{fontSize:10,color:C.textDim,marginTop:4,borderTop:`1px solid ${C.border}`,paddingTop:4}}>Clique para ver variação</div>
  </div>;
}

/* ── Modal dos que SUMIRAM da carteira ──
   Abre ao clicar na faixa cinza do gráfico. São os serviços que
   deixaram de estar na foto sem baixa nenhuma: nem executado, nem
   improdutiva. Existe porque "sumiram 6" é um número que ninguém
   consegue conferir — com a OS na mão dá para abrir no GEOCALL e ver
   o motivo. E se a maioria tiver baixa lá e não aqui, o defeito é do
   robô de execuções, não do gráfico. (19/11/2026) */
function SumiramModal({dia,sess,activeUnit,familyFilter,onClose}){
  const [loading,setLoading]=useState(true);
  const [linhas,setLinhas]=useState(null);   // null = a view não respondeu
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];

  useEffect(()=>{let vivo=true;
    (async()=>{
      const r=await fetchSumiram(sess?.access_token,dia).catch(()=>null);
      if(!vivo) return;
      if(!r){setLinhas(null);setLoading(false);return;}
      let f=r;
      if(unidadeFilter) f=f.filter(x=>x.unidade===unidadeFilter);
      if(familyFilter?.size>0) f=f.filter(x=>familyFilter.has(x.familia));
      setLinhas(f);setLoading(false);
    })();
    return()=>{vivo=false;};
  },[dia,sess?.access_token,unidadeFilter,familyFilter]);

  const th={padding:"8px 12px",textAlign:"left",fontSize:11,fontWeight:600,color:C.textDim,
            borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};
  const td={padding:"7px 12px",borderBottom:`1px solid ${C.border}`,fontSize:12,color:C.text};

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:760,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Sumiram da carteira</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            {fmtDiaFull(dia)} · estavam na foto anterior e saíram sem baixa nenhuma
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>
      <div style={{overflow:"auto",flex:1}}>
        {loading&&<div style={{padding:24,color:C.textDim,fontSize:13}}>Carregando…</div>}
        {!loading&&linhas===null&&<div style={{padding:24,color:C.textDim,fontSize:13}}>
          A lista não respondeu. Rode o <code>sql/producao_dia.sql</code> no Supabase.
        </div>}
        {!loading&&linhas?.length===0&&<div style={{padding:24,color:C.textDim,fontSize:13}}>
          Nenhum serviço neste recorte de unidade e família.
        </div>}
        {!loading&&linhas?.length>0&&<table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr>
            <th style={th}>OS</th><th style={th}>Serviço</th><th style={th}>Família</th>
            <th style={th}>Última foto</th><th style={{...th,textAlign:"right"}}>Na carteira</th>
          </tr></thead>
          <tbody>{linhas.map((r,i)=>
            <tr key={i}>
              <td style={{...td,fontVariantNumeric:"tabular-nums",fontWeight:600}}>{r.numero_os}</td>
              <td style={td}>{r.tss}</td>
              <td style={{...td,color:C.textMuted}}>{r.familia}</td>
              <td style={{...td,color:C.textMuted,fontVariantNumeric:"tabular-nums"}}>{fmtDiaShort(r.ultima_foto)}</td>
              <td style={{...td,textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{r.dias_na_carteira} d</td>
            </tr>)}
          </tbody>
        </table>}
      </div>
      {!loading&&linhas?.length>0&&<div style={{padding:"10px 20px",borderTop:`1px solid ${C.border}`,fontSize:11,color:C.textDim,flexShrink:0}}>
        {linhas.length} {linhas.length===1?"serviço":"serviços"} · confira no GEOCALL: tendo baixa lá e não aqui, o buraco é do robô de execuções
      </div>}
    </div>
  </div>;
}

/* ── Modal de OS que saíram do pendente ── */
function OSExitModal({diaA,diaB,activeUnit,familyFilter,onClose}){
  const [loading,setLoading]=useState(true);
  const [osExited,setOsExited]=useState([]);
  const [sortCol,setSortCol]=useState("familia");
  const [sortAsc,setSortAsc]=useState(true);
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];

  useEffect(()=>{
    (async()=>{
      try{
        const [osA,osB] = await Promise.all([fetchDiarioOS(diaA),fetchDiarioOS(diaB)]);
        const setB = new Set(osB.map(osKey));   // mesma chave (OS,TSS) usada na carteira
        let exited = osA.filter(r=>!setB.has(osKey(r))&&!isGloballyExcludedTss(r.tss));
        // Aplicar filtros
        if(unidadeFilter) exited=exited.filter(r=>r.unidade===unidadeFilter);
        if(familyFilter.size>0) exited=exited.filter(r=>familyFilter.has(r.familia));
        setOsExited(exited);
      }catch(e){console.error(e);}
      setLoading(false);
    })();
  },[diaA,diaB,unidadeFilter,familyFilter]);

  const sorted = useMemo(()=>{
    return [...osExited].sort((a,b)=>{
      let va=a[sortCol]||"",vb=b[sortCol]||"";
      if(typeof va==="string"){va=va.toLowerCase();vb=vb.toLowerCase();}
      const cmp=va<vb?-1:va>vb?1:0;
      return sortAsc?cmp:-cmp;
    });
  },[osExited,sortCol,sortAsc]);

  const byFamilia = useMemo(()=>{
    const m={};osExited.forEach(r=>{if(!m[r.familia])m[r.familia]=0;m[r.familia]++;});
    return Object.entries(m).sort((a,b)=>b[1]-a[1]);
  },[osExited]);

  const toggleSort=(col)=>setSortCol(prev=>prev===col?(setSortAsc(!sortAsc),col):(setSortAsc(true),col));

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:1000,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>OS que saíram do pendente</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            {fmtDiaFull(diaA)} → {fmtDiaFull(diaB)} · <span style={{color:C.green,fontWeight:700}}>{osExited.length} OS resolvidas</span>
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>

      {loading?<div style={{padding:40,textAlign:"center",color:C.textDim}}>Carregando...</div>:<>
        {/* Resumo por família */}
        {byFamilia.length>0&&<div style={{padding:"12px 20px",borderBottom:`1px solid ${C.border}`,background:C.cardAlt}}>
          <div style={{display:"flex",gap:12,marginBottom:8}}>
            <span style={{fontSize:12,color:C.green,fontWeight:700}}>No prazo: {osExited.filter(r=>!r.fora_prazo).length}</span>
            <span style={{fontSize:12,color:C.red,fontWeight:700}}>Fora do prazo: {osExited.filter(r=>r.fora_prazo).length}</span>
          </div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {byFamilia.map(([fam,count])=>(
              <span key={fam} style={{fontSize:11,padding:"3px 10px",borderRadius:6,background:C.greenBg,color:C.green,border:`1px solid ${C.greenBorder}`,fontWeight:600}}>
                {fam}: {count}
              </span>
            ))}
          </div>
        </div>}

        {osExited.length===0?<div style={{padding:40,textAlign:"center",color:C.textDim}}>
          {`Nenhuma OS saiu do pendente entre ${fmtDiaFull(diaA)} e ${fmtDiaFull(diaB)}`}
          {familyFilter.size>0?" (com os filtros selecionados)":""}
        </div>:
        <div style={{overflowY:"auto",flex:1}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
              {[{key:"numero_os",label:"Nº OS"},{key:"familia",label:"Família"},{key:"tss",label:"TSS"},{key:"endereco",label:"Endereço"},{key:"unidade",label:"Unidade"},{key:"fora_prazo",label:"Prazo"}].map(col=>
                <th key={col.key} onClick={()=>toggleSort(col.key)} style={{padding:"10px 14px",textAlign:"left",fontSize:11,fontWeight:700,color:sortCol===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,cursor:"pointer",userSelect:"none"}}>{col.label}{sortCol===col.key?(sortAsc?" ↑":" ↓"):""}</th>
              )}
            </tr></thead>
            <tbody>{sorted.map((r,i)=>{
              const rowColor = r.fora_prazo ? C.red : C.green;
              const rowBg = r.fora_prazo ? C.redBg : C.greenBg;
              return <tr key={r.numero_os} style={{background:i%2?C.cardAlt:"transparent",borderLeft:`3px solid ${rowColor}`}} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,fontWeight:600,color:C.accent,fontVariantNumeric:"tabular-nums"}}>{r.numero_os}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,fontWeight:600}}>{r.familia}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.tss}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,whiteSpace:"nowrap"}}>{r.endereco}{r.numero_end?", "+r.numero_end:""}{r.complemento?" - "+r.complemento:""}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,color:C.textMuted}}>{r.unidade}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`}}>
                  <span style={{fontSize:11,padding:"2px 8px",borderRadius:6,fontWeight:700,color:rowColor,background:rowBg,border:`1px solid ${r.fora_prazo?C.redBorder:C.greenBorder}`}}>{r.fora_prazo?"Fora":"OK"}</span>
                </td>
              </tr>;}
            )}</tbody>
          </table>
        </div>}
      </>}
    </div>
  </div>;
}

/* O GRÁFICO SÓ É REDESENHADO QUANDO MUDA O QUE ELE MOSTRA (`React.memo`,
   02/01/2027). Ele é a peça mais cara da tela (centenas de formas), e
   era refeito a cada coisa que mudava em QUALQUER lugar do site: um
   aviso que aparece e some, o relógio de minuto em minuto, a leitura
   das vistorias, abrir uma janela. Agora só refaz quando chega série
   nova ou troca a unidade. O mesmo vale para o painel (`Dashboard`) e
   para cada linha de família (`FamilyRow`), mais abaixo. */
export const HistoricoChart=React.memo(function HistoricoChart({historico,entradaSerie,execucaoSerie,movimentoSerie,producaoSerie,serieFalha,aoReler,sess,activeUnit,abrirPlanilhaEntradas,semSaidas}){
  contarDesenho("grafico");
  const [showChart,setShowChart]=useState(true);
  const [diffModal,setDiffModal]=useState(null);
  const [exitModal,setExitModal]=useState(null);
  const [sumiuModal,setSumiuModal]=useState(null);
  /* O clique na faixa cinza e o clique no gráfico disparam os dois, e
     a ordem entre eles não é garantida pelo Recharts. Marcar a hora do
     clique no cinza e ignorar o do gráfico logo em seguida resolve sem
     depender dessa ordem. */
  const cliqueCinza=useRef(0);
  /* Abre nos últimos 15 dias. Com a série passando de 50 dias, abrir no
     período inteiro espremia o mês corrente — que é o que se olha todo
     dia — num terço da largura, e deixava as colunas finas demais para
     comparar um dia com o outro. Quem quiser mais, é o filtro de data,
     e o "Limpar" devolve a série inteira.

     O piso sai do 15º dia DE TRÁS PARA FRENTE na série, não de
     "hoje − 14": se o robô falhar um dia, ou a série tiver buraco, a
     conta pelo calendário mostraria menos de 15 pontos sem avisar. */
  const [dateFrom,setDateFrom]=useState(()=>{
    const d=[...new Set((historico||[]).map(r=>r.dia))].sort();
    return d.length>15 ? d[d.length-15] : "";
  });
  const [dateTo,setDateTo]=useState("");
  const [familyFilter,setFamilyFilter]=useState(new Set());
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];

  const allFamilies = useMemo(()=>{
    if(!historico?.length) return [];
    const s = new Set();
    historico.forEach(r=>{
      if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
      s.add(r.familia);
    });
    return [...s].sort();
  },[historico,unidadeFilter]);

  useEffect(()=>{
    if(familyFilter.size>0){
      const valid = new Set([...familyFilter].filter(f=>allFamilies.includes(f)));
      if(valid.size!==familyFilter.size) setFamilyFilter(valid);
    }
  },[allFamilies]);

  const chartData = useMemo(()=>{
    if(!historico?.length)return[];
    const byDay={};
    historico.forEach(r=>{
      if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
      if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
      if(!byDay[r.dia]) byDay[r.dia]={dia:r.dia,no_prazo:0,fora_prazo:0,total:0};
      byDay[r.dia].no_prazo += r.no_prazo;
      byDay[r.dia].fora_prazo += r.fora_prazo;
      byDay[r.dia].total += r.total;
    });
    let data = Object.values(byDay).sort((a,b)=>a.dia.localeCompare(b.dia));

    /* ENTRADAS — as colunas.
       Vêm medidas da v_entrada_serie, com o MESMO filtro de unidade e
       família que o saldo acima. Isso importa: a os_entrada tem 6
       famílias que a pendente_historico não tem (o robô as exclui do
       histórico), e sem o filtro comum a coluna contaria entrada de
       família que não aparece em nenhuma das linhas.

       NÃO EXISTE MAIS COLUNA "SAÍRAM", e isso foi pedido. Ela era
       deduzida pela identidade do estoque (saíram = entraram − variação
       do saldo), desenhada em âmbar ao lado da azul. Se um dia fizer
       falta, é essa conta de uma linha, e ela precisa do dia anterior —
       por isso o primeiro dia da série ficava sem valor. */
    if(entradaSerie?.length){
      const ent={};
      entradaSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        // família que o histórico não cobre fica de fora: sem saldo
        // dela, a entrada dela não teria linha com que conversar
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        ent[d]=(ent[d]||0)+r.entradas;
      });
      data=data.map(d=>({...d,entraram:ent[d.dia]??null}));
    }

    /* MOVIMENTO — quando a série existe, ela manda nas DUAS colunas.

       Entrada e saída passam a sair das fotos, a mesma fonte do
       saldo, e aí `carteira(ontem) − saíram + entraram` fecha na
       tela. Enquanto vinham de fontes diferentes não fechava, e
       qualquer um que fizesse a conta de cabeça encontrava um buraco
       de 80 serviços — foi o que aconteceu.

       Repare que isto SUBSTITUI o `entraram` das entradas quando
       está presente: são perguntas diferentes. "Entraram na carteira"
       (aqui) não é "foram solicitados" (v_entrada_serie), que
       continua sendo o número da coluna Entradas da aba Carteira. */
    /* PRODUÇÃO — quando esta série existe, é ela que manda, e o
       movimento abaixo nem é consultado.

       Cada barra datada pelo próprio fato: entrou na data de criação,
       executado na data de execução. Assim o serviço que nasce e morre
       no mesmo dia aparece nas duas, em vez de sumir das duas — era o
       defeito que fazia a tela mostrar 10 executados num dia de muito
       mais. A quarta barra é quem saiu sem baixa nenhuma; sem ela a
       carteira encolhe sozinha e a conta do tooltip não fecha. */
    if(producaoSerie?.length){
      const pr={};
      producaoSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        if(!pr[d]) pr[d]={ent:0,ex:0,ne:0,su:0,baixa:false};
        pr[d].ent+=r.entraram||0;
        pr[d].ex +=r.executados||0;
        pr[d].ne +=r.nao_executados||0;
        pr[d].su +=r.sumiram||0;
        if(r.baixa_chegou===true) pr[d].baixa=true;
      });
      /* DIA SEM BAIXA NENHUMA NÃO DESENHA BARRA DE SAÍDA — nem de zero.

         As execuções só chegam no robô das 00:30 da madrugada
         seguinte, então o dia corrente está sempre assim. Zero seria
         mentira (a equipe trabalhou, o dado é que não chegou) e, pior,
         jogava TODO mundo que saiu da carteira no cinza: em 19/11 isso
         dava 300 "sumiram" contra uma mediana de 13. A entrada fica,
         porque não depende de baixa nenhuma. */
      data=data.map(d=>{
        const p=pr[d.dia];
        if(!p) return {...d,entraram:null,executados:null,nao_executados:null,sumiram:null};
        return p.baixa
          ? {...d,entraram:p.ent,executados:p.ex,nao_executados:p.ne,sumiram:p.su}
          : {...d,entraram:p.ent,executados:null,nao_executados:null,sumiram:null};
      });
      // o saldo de ontem viaja junto, para o tooltip escrever a conta
      const serieP=data;
      data=serieP.map((d,i)=>i>0?{...d,ontem:serieP[i-1].total,diaAnt:serieP[i-1].dia}:{...d});
      if(dateFrom) data=data.filter(d=>d.dia>=dateFrom);
      if(dateTo)   data=data.filter(d=>d.dia<=dateTo);
      return data.map(d=>({...d,label:fmtDiaShort(d.dia)}));
    }

    if(movimentoSerie?.length){
      const mv={};
      movimentoSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        if(!mv[d]) mv[d]={ent:0,ex:0,ne:0,ou:0};
        mv[d].ent+=r.entraram||0;
        mv[d].ex +=r.saiu_executado||0;
        mv[d].ne +=r.saiu_nao_executado||0;
        mv[d].ou +=r.saiu_outro_motivo||0;
      });
      data=data.map(d=>mv[d.dia]
        ?{...d,entraram:mv[d.dia].ent,executados:mv[d.dia].ex,
               nao_executados:mv[d.dia].ne,outro_motivo:mv[d.dia].ou}
        :{...d,entraram:null,executados:null,nao_executados:null,outro_motivo:null});
      /* O saldo do dia ANTERIOR viaja junto com o ponto, para o tooltip
         poder escrever a conta inteira.

         Isto existe porque a conta fecha e mesmo assim não parecia
         fechar: a barra do dia D é o movimento que aconteceu de D−1
         para D, então ela se compara com a carteira de ONTEM. Lendo o
         tooltip de um dia só — 730 − 220 + 242 — dá 752, e parece
         erro. É a mesma leitura deslocada que já custou duas voltas
         nesta conversa, e a correção é escrever a conta na tela em vez
         de esperar que quem olha adivinhe de qual dia é cada número.

         Calculado ANTES do filtro de data de propósito: senão o
         primeiro dia visível ficava sem "ontem" só porque o dia
         anterior está fora da janela escolhida. */
      const serie=data;
      data=serie.map((d,i)=>i>0?{...d,ontem:serie[i-1].total,diaAnt:serie[i-1].dia}:{...d});
      if(dateFrom) data=data.filter(d=>d.dia>=dateFrom);
      if(dateTo)   data=data.filter(d=>d.dia<=dateTo);
      return data.map(d=>({...d,label:fmtDiaShort(d.dia)}));
    }

    /* SAÍDAS — a coluna nova, e a diferença para a antiga é o método.
       A coluna "saíram" que existia aqui era DEDUZIDA pela identidade
       do estoque (saíram = entraram − variação do saldo) e por isso
       não sabia dizer o que tinha sido executado e o que tinha só
       saído. Esta é MEDIDA, serviço a serviço, e vem partida em dois.

       Mesmo filtro de unidade, família e cobertura das entradas: sem
       isso a barra contaria família que não tem linha com que
       conversar. */
    if(execucaoSerie?.length){
      const sai={};
      execucaoSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        if(!sai[d]) sai[d]={ex:0,ne:0};
        sai[d].ex+=r.executados||0;
        sai[d].ne+=r.nao_executados||0;
      });
      data=data.map(d=>sai[d.dia]
        ?{...d,executados:sai[d.dia].ex,nao_executados:sai[d.dia].ne}
        :{...d,executados:null,nao_executados:null});
    }

    if(dateFrom) data = data.filter(d => d.dia >= dateFrom);
    if(dateTo) data = data.filter(d => d.dia <= dateTo);
    return data.map(d=>({...d,label:fmtDiaShort(d.dia)}));
  },[historico,entradaSerie,execucaoSerie,movimentoSerie,producaoSerie,allFamilies,unidadeFilter,familyFilter,dateFrom,dateTo]);

  const handleChartClick = useCallback((e)=>{
    if(Date.now()-cliqueCinza.current<400) return;   // o clique foi na faixa cinza
    if(!e?.activePayload?.length) return;
    const clicked = e.activePayload[0].payload;
    const idx = chartData.findIndex(d=>d.dia===clicked.dia);
    const prevDia = idx > 0 ? chartData[idx-1].dia : null;
    setDiffModal({dia:clicked.dia, prevDia});
  },[chartData]);

  if(!historico?.length) return null;

  const primeiro = chartData[0];
  const ultimo = chartData[chartData.length-1];
  const varTotal = primeiro&&ultimo ? ultimo.total-primeiro.total : 0;
  const varFora = primeiro&&ultimo ? ultimo.fora_prazo-primeiro.fora_prazo : 0;
  // Só desenha as colunas se a série de entradas chegou. Sem a view no
  // banco o gráfico volta a ser o que era, em vez de mostrar barras
  // vazias ao longo de todo o período.
  const temMovimento = chartData.some(d=>d.entraram!=null);
  const somaEnt = chartData.reduce((a,d)=>a+(d.entraram||0),0);
  const temSaida = chartData.some(d=>d.executados!=null||d.nao_executados!=null);
  const somaExec = chartData.reduce((a,d)=>a+(d.executados||0),0);
  const somaNE   = chartData.reduce((a,d)=>a+(d.nao_executados||0),0);
  const temOutro = chartData.some(d=>d.outro_motivo!=null);
  const somaOU   = chartData.reduce((a,d)=>a+(d.outro_motivo||0),0);
  const temSumiu = chartData.some(d=>d.sumiram!=null);
  const somaSU   = chartData.reduce((a,d)=>a+(d.sumiram||0),0);

  return <div style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,marginBottom:16,overflow:"hidden"}}>
    <div onClick={()=>setShowChart(!showChart)} style={{padding:"14px 18px",display:"flex",alignItems:"center",justifyContent:"space-between",cursor:"pointer",borderBottom:showChart?`1px solid ${C.border}`:"none"}}
      onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
      <div style={{display:"flex",alignItems:"center",gap:10}}>
        <span style={{fontSize:10,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:showChart?"rotate(90deg)":"rotate(0deg)"}}>▶</span>
        <span style={{fontSize:13,fontWeight:700,color:C.text}}>Evolução da Carteira</span>
        <span style={{fontSize:11,color:C.textDim}}>({chartData.length} dias)</span>
      </div>
      {chartData.length>=2&&<div style={{display:"flex",gap:12,fontSize:12,alignItems:"baseline",flexWrap:"wrap"}}>
        {temMovimento&&<span style={{fontSize:11,color:C.textDim}}>
          <b style={{color:C.accent}}>{somaEnt}</b> entraram
        </span>}
        {temSaida&&<span style={{fontSize:11,color:C.textDim}}>
          <b style={{color:C.green}}>{somaExec}</b> executados · <b style={{color:C.amber}}>{somaNE}</b> não
          {temOutro&&somaOU>0&&<> · <b style={{color:C.textMuted}}>{somaOU}</b> outro motivo</>}
          {temSumiu&&somaSU>0&&<> · <b style={{color:C.textMuted}}>{somaSU}</b> sumiram</>}
        </span>}
        <span style={{color:varTotal>0?C.red:varTotal<0?C.green:C.textDim,fontWeight:600}}>{varTotal>0?"+":""}{varTotal} OS</span>
        <span style={{color:varFora>0?C.red:varFora<0?C.green:C.textDim,fontWeight:600}}>{varFora>0?"+":""}{varFora} fora</span>
      </div>}
    </div>

    {showChart&&<div style={{padding:"12px 16px 8px"}}>
      {/* O GRÁFICO ESTÁ NO DESENHO ANTIGO — e diz. As barras da reserva
          contam só o que saiu ENTRE DUAS FOTOS: quem entrou e foi
          baixado no mesmo dia não aparece, e o número fica abaixo do
          relatório do período e do painel das equipes. Sem esta faixa
          os dois números ficavam lado a lado sem nada dizendo que
          medem coisas diferentes. (Bryan, 11/12/2026) */}
      {serieFalha&&<div data-serie-falha={serieFalha.tipo} style={{display:"flex",alignItems:"flex-start",gap:10,flexWrap:"wrap",marginBottom:12,padding:"9px 12px",borderRadius:8,fontSize:12,lineHeight:1.5,
          border:`1px solid ${serieFalha.tipo==="ausente"?C.border:A(C.amber,"55")}`,background:serieFalha.tipo==="ausente"?"transparent":A(C.amber,"14"),color:C.text}}>
        <div style={{flex:"1 1 420px"}}>
          <b style={{color:serieFalha.tipo==="ausente"?C.textMuted:C.amber}}>{serieFalha.tipo==="ausente"?"":"⚠ "}As barras deste gráfico estão na contagem antiga.</b>{" "}
          Elas mostram só o que saiu da carteira de um dia para o outro: o serviço que entrou e foi baixado no mesmo dia não aparece,
          e por isso os executados e não executados daqui ficam <b>abaixo</b> do relatório do período e do painel das equipes. Vale o número de lá.{" "}
          <span style={{color:C.textMuted}}>
            {serieFalha.tipo==="demora"?"Motivo: o banco demorou para montar a contagem completa e cortou a leitura. Não há dado perdido."
            :serieFalha.tipo==="ausente"?"Motivo: a contagem completa (v_producao_dia) não está no banco."
            :serieFalha.tipo==="sessao"?"Motivo: a sessão venceu. Saia e entre de novo."
            :serieFalha.tipo==="conexao"?"Motivo: a conexão caiu durante a leitura."
            :serieFalha.tipo==="vazia"?"Motivo: a contagem completa respondeu sem nenhum dia."
            :"Motivo: o banco recusou a leitura ("+(serieFalha.detalhe||"sem detalhe")+")."}
          </span>
        </div>
        {aoReler&&serieFalha.tipo!=="ausente"&&<button data-serie-reler onClick={e=>{e.stopPropagation();aoReler();}} style={{padding:"5px 12px",borderRadius:6,fontSize:11,fontWeight:700,cursor:"pointer",border:`1px solid ${A(C.amber,"77")}`,background:"transparent",color:C.amber,whiteSpace:"nowrap"}}>Tentar de novo</button>}
      </div>}
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:14,flexWrap:"wrap"}}>
        <div style={{display:"flex",alignItems:"center",gap:6}}>
          <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>De:</span>
          <input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} style={dateInputStyle}/>
          <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>Até:</span>
          <input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} style={dateInputStyle}/>
          {(dateFrom||dateTo)&&<button onClick={()=>{setDateFrom("");setDateTo("");}} style={{padding:"4px 8px",borderRadius:6,fontSize:10,fontWeight:600,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",color:C.textDim}}>Limpar</button>}
        </div>
        <div style={{width:1,height:20,background:C.border}}/>
        <div style={{display:"flex",alignItems:"center",gap:6}}>
          <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>Família:</span>
          <FamilyDropdown allFamilies={allFamilies} selected={familyFilter} onChange={setFamilyFilter}/>
        </div>
      </div>

      {chartData.length>0 ? <>
        {/* Três linhas = saldo da carteira (eixo da esquerda).
            Uma coluna = entradas do dia (eixo da direita).
            Dois eixos porque as escalas não se parecem: o saldo anda
            na casa dos 700-1000 e a entrada diária entre 58 e 362.
            Num eixo só a coluna viraria um fio rente ao chão.
            A coluna vem antes das linhas no JSX para ficar ATRÁS
            delas — o saldo é a informação principal.

            O No Prazo é LINHA e não área: com a coluna atrás, dois
            gradientes empilhados sujavam a barra. Só a Carteira tem
            preenchimento.

            NÃO ESCREVA EXPLICAÇÃO NO RODAPÉ. Tinha ali um texto sobre
            o eixo da direita e a dica de clicar no ponto. Saíram os
            dois, a pedido. Ficou só a legenda, que é chave de leitura e
            não texto, e o botão, que é controle. A explicação mora
            neste comentário. */}
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chartData} margin={{top:5,right:6,left:0,bottom:5}} onClick={handleChartClick} style={{cursor:"pointer"}}>
            <defs>
              <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={C.accent} stopOpacity={0.14}/><stop offset="95%" stopColor={C.accent} stopOpacity={0}/></linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false}/>
            <XAxis dataKey="label" tick={{fill:C.textDim,fontSize:11}} tickLine={false} axisLine={{stroke:C.border}}/>
            <YAxis yAxisId="saldo" tick={{fill:C.textDim,fontSize:11}} tickLine={false} axisLine={false} width={45}/>
            <YAxis yAxisId="mov" orientation="right" tick={{fill:C.textDim,fontSize:11}} tickLine={false} axisLine={false} width={40}/>
            <Tooltip content={<CustomTooltip/>}/>
            {/* Entraram e Saíram, lado a lado no eixo da direita. As
                duas saídas dividem o mesmo stackId: é uma barra só,
                partida em duas cores — foi o pedido, e é a leitura
                certa, porque o que importa primeiro é quanto saiu da
                carteira; a divisão entre executado e não executado é
                a segunda pergunta, não a primeira.

                O executado vem embaixo do empilhamento de propósito:
                fica encostado no eixo, com a mesma base todo dia, e é
                a parte que se compara de um dia para o outro. */}
            {temMovimento&&<RBar yAxisId="mov" dataKey="entraram" name="Entraram" fill={C.accent} fillOpacity={0.5} radius={[2,2,0,0]} maxBarSize={14}/>}
            {temSaida&&<RBar yAxisId="mov" stackId="saiu" dataKey="executados" name="Executados" fill={C.green} fillOpacity={0.55} maxBarSize={14}/>}
            {temSaida&&<RBar yAxisId="mov" stackId="saiu" dataKey="nao_executados" name="Não executados" fill={C.amber} fillOpacity={0.55} radius={temOutro?undefined:[2,2,0,0]} maxBarSize={14}/>}
            {/* Terceira faixa: saiu da carteira SEM baixa — cancelada
                ou mudança de status. Cinza porque não é produção nem
                falha de produção; é a OS deixando de existir. Só
                aparece quando a série de movimento está ligada, que é
                a única que sabe distinguir isso. */}
            {temOutro&&<RBar yAxisId="mov" stackId="saiu" dataKey="outro_motivo" name="Outro motivo" fill={C.textDim} fillOpacity={0.55} radius={[2,2,0,0]} maxBarSize={14}/>}
            {/* SUMIRAM — saiu da carteira sem baixa nenhuma. É a única
                barra sem data própria (vale o dia em que deixou de
                estar na foto), e por isso é a única clicável: abre a
                lista das OS, para dar para conferir uma a uma no
                GEOCALL. Um número que ninguém consegue checar não
                merece estar num gráfico. */}
            {temSumiu&&<RBar yAxisId="mov" stackId="saiu" dataKey="sumiram" name="Sumiram" fill={C.textDim} fillOpacity={0.55} radius={[2,2,0,0]} maxBarSize={14}
              cursor="pointer"
              onClick={(p)=>{const dia=p?.payload?.dia; if(!dia||!p?.payload?.sumiram) return;
                             cliqueCinza.current=Date.now(); setSumiuModal({dia});}}/>}
            <Area yAxisId="saldo" type="monotone" dataKey="total" name="Carteira" stroke={C.accent} fill="url(#gradTotal)" strokeWidth={2.4} dot={false} activeDot={{r:6,stroke:C.accent,strokeWidth:2,fill:C.card}}/>
            <RLine yAxisId="saldo" type="monotone" dataKey="no_prazo" name="No Prazo" stroke={C.green} strokeWidth={2} dot={false} activeDot={{r:5,stroke:C.green,strokeWidth:2,fill:C.card}}/>
            <RLine yAxisId="saldo" type="monotone" dataKey="fora_prazo" name="Fora do Prazo" stroke={C.red} strokeWidth={2} dot={false} activeDot={{r:5,stroke:C.red,strokeWidth:2,fill:C.card}}/>
          </ComposedChart>
        </ResponsiveContainer>
        <div style={{display:"flex",justifyContent:"center",gap:18,padding:"4px 0 2px",flexWrap:"wrap"}}>
          {[{label:"Carteira",color:C.accent,barra:false},{label:"No Prazo",color:C.green,barra:false},{label:"Fora do Prazo",color:C.red,barra:false},
            ...(temMovimento?[{label:"Entraram",color:C.accent,barra:true}]:[]),
            ...(temSaida?[{label:"Executados",color:C.green,barra:true},{label:"Não executados",color:C.amber,barra:true}]:[]),
            ...(temOutro?[{label:"Outro motivo",color:C.textDim,barra:true}]:[]),
            ...(temSumiu?[{label:"Sumiram",color:C.textDim,barra:true}]:[])].map(l=>
            <div key={l.label} style={{display:"flex",alignItems:"center",gap:6,fontSize:11,color:C.textMuted}}>
              <span style={{width:l.barra?8:10,height:l.barra?9:3,borderRadius:2,background:l.color,opacity:l.barra?0.5:1}}/>{l.label}
            </div>
          )}
        </div>
        <div style={{display:"flex",justifyContent:"center",gap:12,padding:"6px 0 4px"}}>
          {/* Na regional não: a lista sai da `pendente_diario_os`, que é
              a foto do POLO, e mostraria OS de outro lugar. */}
          {chartData.length>=2&&!semSaidas&&<button onClick={()=>{
            const dA=chartData[0].dia, dB=chartData[chartData.length-1].dia;
            setExitModal({diaA:dA,diaB:dB});
          }} style={{fontSize:11,color:C.green,fontWeight:600,cursor:"pointer",padding:"3px 12px",borderRadius:6,border:`1px solid ${C.greenBorder}`,background:C.greenBg}}>
            OS que saíram do pendente
          </button>}
        </div>
      </> : <div style={{padding:"40px 20px",textAlign:"center",color:C.textDim,fontSize:13}}>Sem dados para o período selecionado</div>}
    </div>}

    {diffModal&&<DiffModal historico={historico} dia={diffModal.dia} prevDia={diffModal.prevDia} activeUnit={activeUnit} familyFilter={familyFilter}
      abrirPlanilhaEntradas={abrirPlanilhaEntradas} onClose={()=>setDiffModal(null)}/>}
    {exitModal&&<OSExitModal diaA={exitModal.diaA} diaB={exitModal.diaB} activeUnit={activeUnit} familyFilter={familyFilter} onClose={()=>setExitModal(null)}/>}
    {sumiuModal&&<SumiramModal dia={sumiuModal.dia} sess={sess} activeUnit={activeUnit} familyFilter={familyFilter} onClose={()=>setSumiuModal(null)}/>}
  </div>;
});
/* ── Family Row ── */
/* A lista do que foi solicitado no dia.
   Não dá para reaproveitar o OSModal: ele trabalha com as linhas do
   pendente, e boa parte destas já saiu da carteira. Os campos vêm da
   os_entrada, que guarda endereço por isso mesmo. */
/* PLANILHA DE ENTRADAS — o intervalo, a família e o Excel.

   Nasceu em 26/11/2026, quando o Bryan foi questionado se o número de
   entradas do dia é verdadeiro. A tela mostra o total; isto mostra
   QUAIS, serviço por serviço, para conferir no GEOCALL.

   O `filtrar` vem de fora de propósito: é a MESMA função que a coluna
   Entradas usa para contar (unidade, famílias visíveis, TSS
   excluídas). Filtrar por conta própria aqui faria a planilha, um dia,
   mostrar um número diferente do da tela — e ela existe justamente
   para defender aquele número. */
export function PlanilhaEntradasModal({iniInicial,fimInicial,entradaMin,filtrar,unidadeLabel,usuario,onClose}){
  const hoje=diaISO(new Date());
  const [ini,setIni]=useState(iniInicial||hoje);
  const [fim,setFim]=useState(fimInicial||iniInicial||hoje);
  const [familia,setFamilia]=useState("TODAS");
  const [brutas,setBrutas]=useState(null);     // null = buscando
  const [erro,setErro]=useState(null);
  const [baixando,setBaixando]=useState(false);

  useEffect(()=>{
    if(!ini||!fim||ini>fim){setBrutas([]);return;}
    let vivo=true; setBrutas(null); setErro(null);
    (async()=>{
      try{
        const l=await fetchEntradasDoPeriodo(ini,fim);
        if(!vivo)return;
        if(l===null){setBrutas([]);setErro("Não consegui ler a tabela de entradas.");return;}
        setBrutas(l);
      }catch(e){ if(vivo){setBrutas([]);setErro(e.message);} }
    })();
    return()=>{vivo=false;};
  },[ini,fim]);

  // O mesmo filtro da tela primeiro; só depois o da família escolhida.
  const naUnidade=useMemo(()=>(brutas||[]).filter(e=>filtrar(e)),[brutas,filtrar]);
  const familias=useMemo(()=>[...new Set(naUnidade.map(e=>String(e.familia||"").trim()).filter(Boolean))].sort(),[naUnidade]);
  const linhas=useMemo(()=>familia==="TODAS"?naUnidade
    :naUnidade.filter(e=>String(e.familia||"").trim()===familia),[naUnidade,familia]);
  const aprox=linhas.filter(e=>String(e.origem||"").trim()==="foto").length;

  // Resumo por dia, que é o número que costuma ser questionado.
  const porDia=useMemo(()=>{
    const m=new Map();
    for(const e of linhas){const d=e.data_insercao||"";m.set(d,(m.get(d)||0)+1);}
    return [...m.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
  },[linhas]);

  const baixar=async()=>{
    if(baixando||!linhas.length)return;
    setBaixando(true); setErro(null);
    try{
      const {gerarPlanilhaEntradas}=await import("../relatorioEntradas.js");
      const blob=await gerarPlanilhaEntradas({linhas,ini,fim,
        familiaLabel:familia==="TODAS"?"Todas as famílias":familia,
        unidadeLabel,usuario});
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=`entradas_${ini}_a_${fim}.xlsx`;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){ setErro("Não consegui montar o Excel: "+String(e?.message||e)); }
    setBaixando(false);
  };

  const campo={fontSize:11.5,fontFamily:FONTE_UI,fontWeight:600,color:C.text,background:C.cardAlt,
    border:`1px solid ${C.border}`,borderRadius:RAIO,padding:"4px 7px",colorScheme:"var(--c-scheme)"};

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:720,maxHeight:"86vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>

      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:12}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:15,fontWeight:700,color:C.text}}>Entradas em planilha</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:3}}>
            Quais serviços foram solicitados no período — para conferir OS por OS no GEOCALL.
          </div>
        </div>
        <span onClick={onClose} style={{cursor:"pointer",fontSize:20,color:C.textDim,lineHeight:1,padding:"0 4px"}}>✕</span>
      </div>

      <div style={{padding:"12px 18px",borderBottom:`1px solid ${C.border}`,background:C.cardAlt,
        display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>De</span>
        <input type="date" value={ini} min={entradaMin||undefined} max={hoje}
          onChange={e=>setIni(e.target.value)} style={campo}/>
        <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>até</span>
        <input type="date" value={fim} min={entradaMin||undefined} max={hoje}
          onChange={e=>setFim(e.target.value)} style={campo}/>
        <select value={familia} onChange={e=>setFamilia(e.target.value)} style={{...campo,maxWidth:260}}>
          <option value="TODAS">Todas as famílias</option>
          {familias.map(f=><option key={f} value={f}>{f}</option>)}
        </select>
      </div>

      <div style={{overflowY:"auto",flex:1,padding:"12px 18px"}}>
        {ini>fim&&<div style={{fontSize:12.5,color:C.amber}}>A data inicial está depois da final.</div>}
        {erro&&<div style={{fontSize:12.5,color:C.red,marginBottom:8}}>{erro}</div>}
        {brutas===null&&<div style={{fontSize:12.5,color:C.textDim}}>Buscando…</div>}
        {brutas!==null&&ini<=fim&&<>
          <div style={{fontSize:13,color:C.text,marginBottom:10}}>
            <b style={{color:C.accent,fontSize:18}}>{linhas.length}</b> serviço{linhas.length===1?"":"s"}
            {aprox>0&&<span style={{color:C.amber}}> · {aprox} com data aproximada</span>}
          </div>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <tbody>{porDia.map(([d,q])=>
              <tr key={d}>
                <td style={{padding:"4px 8px",fontSize:12.5,color:C.textDim,borderBottom:`1px solid ${C.border}`}}>{fmtDiaFull(d)}</td>
                <td style={{...numStyle,padding:"4px 8px",fontSize:12.5,fontWeight:700,color:C.accent,textAlign:"right",borderBottom:`1px solid ${C.border}`}}>{q}</td>
              </tr>)}
            </tbody>
          </table>
          {aprox>0&&<div style={{fontSize:11.5,color:C.amber,marginTop:10,lineHeight:1.5}}>
            {aprox} linha{aprox===1?"":"s"} com data <b>aproximada</b>: a Data Inserção do GEOCALL
            não existia e usou-se o primeiro dia em que a OS apareceu na foto diária. A planilha
            diz isso linha a linha, na coluna Origem.
          </div>}
        </>}
      </div>

      <div style={{padding:"12px 18px",borderTop:`1px solid ${C.border}`,display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={baixar} disabled={baixando||!linhas.length}
          style={{padding:"7px 16px",borderRadius:RAIO,fontSize:12.5,fontWeight:700,
            cursor:(baixando||!linhas.length)?"default":"pointer",
            border:`1px solid ${linhas.length?"rgba(59,130,246,0.35)":C.border}`,
            background:linhas.length?C.accentBg:"transparent",
            color:linhas.length?C.accent:C.textDim}}>
          {baixando?"Montando…":"Baixar Excel"}
        </button>
      </div>
    </div>
  </div>;
}

function EntradaModal({titulo,dia,linhas,onClose}){
  const aprox=linhas.filter(l=>l.origem==="foto").length;
  const td={padding:"6px 10px",fontSize:12.5,borderBottom:`1px solid ${C.border}`};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:860,maxHeight:"86vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:12}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:15,fontWeight:700,color:C.text}}>{titulo}</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:3}}>
            Solicitados em {fmtDiaFull(dia)} — {linhas.length} serviço{linhas.length>1?"s":""}
            {aprox>0&&<span style={{color:C.amber}}> · {aprox} com data aproximada</span>}
          </div>
        </div>
        <span onClick={onClose} style={{cursor:"pointer",fontSize:20,color:C.textDim,lineHeight:1,padding:"0 4px"}}>✕</span>
      </div>
      <div style={{overflowY:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <tbody>{linhas.map((l,i)=>
            <tr key={l.numero_os+"§"+l.tss+"§"+i}>
              <td style={{...td,...numStyle,color:C.accent,fontWeight:600,whiteSpace:"nowrap"}}>{l.numero_os}</td>
              <td style={{...td,color:C.text}}>{l.tss}</td>
              <td style={{...td,color:C.textDim,fontSize:11.5}}>
                {[l.endereco,l.bairro].filter(Boolean).join(" — ")||"—"}</td>
              <td style={{...td,whiteSpace:"nowrap",textAlign:"right"}}>
                {l.origem==="foto"&&<span title="A data veio do primeiro dia em que a OS apareceu na foto diária, não da Data Inserção do GEOCALL — é o máximo que se sabe de quem já saiu da carteira antes de começarmos a registrar."
                  style={{fontSize:10.5,fontWeight:700,color:C.amber,background:C.amberBg,border:"1px solid rgba(245,158,11,0.3)",borderRadius:8,padding:"1px 8px",cursor:"help"}}>aproximada</span>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}

const FamilyRow=React.memo(function FamilyRow({fam,rows,excludedTSS,onToggleTSS,onToggleAll,idx,diaEntrada,entradaInfo,unidadeLabel}){
  const [expanded,setExpanded]=useState(false);const [modal,setModal]=useState(null);
  const [entradaModal,setEntradaModal]=useState(null);   // {titulo, linhas}
  const [subAberto,setSubAberto]=useState(()=>new Set());
  const activeRows=rows.filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()));
  // Os grupos guardam os MEMBROS, nao so o nome: o filtro de TSS e
  // o modal continuam trabalhando com a TSS crua do GEOCALL, que e
  // o que existe na linha. O agrupamento e so de apresentacao.
  /* A lista de TSS sai do pendente MAIS as TSS que tiveram entrada no
     dia e já não estão abertas.

     Sem a segunda parte, o total da família não fechava com a soma das
     linhas, e a diferença não tinha onde aparecer: a entrada não
     diminui quando a OS é executada (é o ponto da coluna), mas a lista
     de TSS vinha só da carteira de agora. Serviço pedido e executado no
     mesmo dia entrava no total da família e não tinha linha nenhuma.

     Elas entram com prazo e fora zerados, porque é isso que são: não há
     nada aberto para ter prazo. */
  const tssGroups=useMemo(()=>{
    const m={};
    const grupo=nome=>m[nome]||(m[nome]={all:[],prazo:[],fora:[],membros:new Set()});
    rows.forEach(r=>{
      const crua=String(r["TSS"]||"").trim();
      const g=grupo(grupoDaTss(crua));
      g.membros.add(crua);
      g.all.push(r);
      const st=tempo(r["Tempo Residual"]);if(st)g[st].push(r);
    });
    if(entradaInfo){
      const abertas=new Set(rows.map(r=>String(r["TSS"]||"").trim()));
      for(const e of entradaInfo.lista){
        if(String(e.familia||"").trim()!==fam) continue;
        const crua=String(e.tss||"").trim();
        if(!crua||abertas.has(crua)) continue;
        grupo(grupoDaTss(crua)).membros.add(crua);
      }
    }
    return Object.entries(m).sort(([a],[b])=>a.localeCompare(b))
      .map(([name,d])=>({name,...d,membros:[...d.membros]}));
  },[rows,entradaInfo,fam]);
  const prazo=activeRows.filter(r=>tempo(r["Tempo Residual"])==="prazo").length;
  const fora=activeRows.filter(r=>tempo(r["Tempo Residual"])==="fora").length;
  const total=prazo+fora;
  const allNames=tssGroups.flatMap(t=>t.membros);
  const allOff=allNames.every(n=>excludedTSS.has(n));const someOff=allNames.some(n=>excludedTSS.has(n));const filterActive=someOff&&!allOff;
  /* `tipo` pode ser "prazo", "fora" ou "total". O total é dentro MAIS
     fora, e não "tudo": serviço sem prazo nenhum (fora da régua do
     ISAP e sem prazo do GEOCALL) continua de fora, porque é assim que
     o número da linha foi somado — total = prazo + fora, logo acima.
     Contar diferente aqui faria a lista ter mais linhas do que o
     número em que a pessoa clicou. */
  const openModal=(tipo,tssName,membros)=>{let f=activeRows;
    if(membros)f=f.filter(r=>membros.includes(String(r["TSS"]).trim()));
    f=f.filter(r=>{const t=tempo(r["Tempo Residual"]);
                   return tipo==="total" ? (t==="prazo"||t==="fora") : t===tipo;})
       .sort((a,b)=>minutosResiduais(a["Tempo Residual"])-minutosResiduais(b["Tempo Residual"]));
    if(f.length>0)setModal({rows:f,tipo,tssName});};
  const entradas=entradaInfo?.porFam.get(fam)||0;
  // A lista de entradas NÃO sai do pendente: boa parte já foi executada
  // e não está mais lá. Sai da própria os_entrada, que guardou endereço
  // justamente para esta tela continuar legível depois da baixa.
  const abrirEntradas=(titulo,filtroTss)=>{
    if(!entradaInfo) return;
    const l=entradaInfo.lista.filter(e=>String(e.familia||"").trim()===fam
      &&(!filtroTss||filtroTss.includes(String(e.tss||"").trim())));
    if(l.length) setEntradaModal({titulo,linhas:l});
  };
  // Familia com subgrupos abre nos subitens, nao nas 45 TSS.
  // "Outros" recolhe o que nao esta em lista nenhuma — nunca some.
  const sub=SUB_POR_FAMILIA[String(fam||"").trim().toUpperCase()];
  const blocos=useMemo(()=>{
    if(!sub) return null;
    const porSub={};
    for(const g of tssGroups){
      const nome=sub.de[g.name]||"Outros";
      (porSub[nome]||(porSub[nome]=[])).push(g);
    }
    return [...sub.ordem,"Outros"].filter(n=>porSub[n]?.length).map(n=>{
      const gs=porSub[n];
      const membros=gs.flatMap(g=>g.membros);
      const ligados=gs.filter(g=>!g.membros.every(m=>excludedTSS.has(m)));
      return {nome:n,grupos:gs,membros,
        all:gs.reduce((a,g)=>a+g.all.length,0),
        prazo:ligados.reduce((a,g)=>a+g.prazo.length,0),
        fora:ligados.reduce((a,g)=>a+g.fora.length,0)};
    });
  },[sub,tssGroups,excludedTSS]);
  // Some so a familia que nao tem dado nenhum de prazo. Antes a regra
  // era "total===0", e total conta so as TSS marcadas: bastava clicar
  // "Nenhum" e recolher para a familia sumir — sem a linha, nao havia
  // onde clicar "Todos", e como o filtro fica salvo no navegador, ela
  // continuava sumida a cada visita.
  const semDado=rows.every(r=>!tempo(r["Tempo Residual"]));
  if(semDado&&!expanded)return null;
  return <>
    <tr style={{background:idx%2===0?"transparent":C.cardAlt,cursor:"pointer",opacity:allOff&&!expanded?0.5:1}} onClick={()=>setExpanded(!expanded)} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=idx%2===0?"transparent":C.cardAlt)}>
      <td style={{padding:"11px 10px",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}><div style={{display:"flex",alignItems:"center",gap:8}}>
        <span style={{fontSize:10,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:expanded?"rotate(90deg)":"rotate(0deg)"}}>▶</span>
        <span style={{fontSize:13,fontWeight:700}}>{fam}</span>
        {allOff&&<span title="Todas as TSS desta família estão desmarcadas. Abra e clique em Todos para voltar."
          style={{fontSize:10,padding:"1px 7px",borderRadius:8,background:"rgba(148,163,184,0.1)",color:C.textDim,border:`1px solid ${C.border}`,fontWeight:700}}>tudo desmarcado</span>}
        {filterActive&&<span style={{fontSize:10,padding:"1px 7px",borderRadius:8,background:C.amberBg,color:C.amber,border:"1px solid rgba(245,158,11,0.25)",fontWeight:700}}>filtrado</span>}
      </div></td>
      {entradaInfo&&<td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}>
        <Pill value={entradas} color={C.accent} bg={C.accentBg} border="rgba(59,130,246,0.3)"
          clickable={entradas>0} onClick={e=>{e.stopPropagation();abrirEntradas(fam);}}/></td>}
      <td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}><Pill value={prazo} color={C.green} bg={C.greenBg} border={C.greenBorder} clickable={prazo>0} onClick={e=>{e.stopPropagation();if(prazo>0)openModal("prazo");}}/></td>
      <td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}><Pill value={fora} color={C.red} bg={C.redBg} border={C.redBorder} clickable={fora>0} onClick={e=>{e.stopPropagation();if(fora>0)openModal("fora");}}/></td>
      {/* O TOTAL TAMBÉM ABRE. Era texto solto, e com isso a única
          lista que não dava para ver era justamente a da família
          inteira — para mandar a carteira de VAZAMENTO a alguém, era
          preciso abrir dois modais e juntar na mão. Cinza de
          propósito: verde e vermelho são vereditos, este é só a soma.
          *(Bryan, 27/11/2026)* */}
      <td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}>
        <Pill value={total} color={C.textMuted} bg="rgba(148,163,184,0.08)" border={C.border}
          clickable={total>0} onClick={e=>{e.stopPropagation();if(total>0)openModal("total");}}/></td>
      <td style={{padding:"11px 10px",borderBottom:`1px solid ${C.border}`,minWidth:104}}><Bar prazo={prazo} fora={fora} total={total}/></td>
    </tr>
    {expanded&&<tr><td colSpan={entradaInfo?6:5} style={{padding:0,background:"rgba(15,23,42,0.5)",borderBottom:`1px solid ${C.border}`}}>
      <div style={{padding:"10px 16px 14px 40px"}}>
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
          <span style={{fontSize:12,color:C.textDim,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Filtro de TSS</span>
          <button onClick={e=>{e.stopPropagation();onToggleAll(allNames,true);}} style={btnTiny}>Todos</button>
          <button onClick={e=>{e.stopPropagation();onToggleAll(allNames,false);}} style={btnTiny}>Nenhum</button>
        </div>
        {(()=>{
          const linhaTss=t=>{
            const on=!t.membros.every(m=>excludedTSS.has(m));
            const tP=on?t.prazo.length:0,tF=on?t.fora.length:0;
            const tE=on?t.membros.reduce((a,m)=>a+(entradaInfo?.porTss.get(fam+"\u0000"+m)||0),0):0;
            return <div key={t.name} style={{display:"flex",alignItems:"center",gap:10,padding:"5px 6px",borderRadius:RAIO,opacity:on?1:0.45,transition:"opacity 0.15s"}}
              onMouseEnter={e=>(e.currentTarget.style.background="rgba(255,255,255,0.02)")} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
              <Check checked={on} onChange={()=>onToggleAll(t.membros,!on)}/>
              <span title={t.membros.length>1?"Reúne: "+t.membros.join(" · "):undefined}
                style={{fontSize:13,color:C.text,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                {t.name}{t.membros.length>1&&<span style={{color:C.textDim,fontSize:11,marginLeft:7}}>EXIST + NOVA</span>}
              </span>
              <span style={{fontSize:12,color:C.textDim,marginRight:4,...numStyle}}>{t.all.length}</span>
              {entradaInfo&&<Pill value={tE} color={C.accent} bg={C.accentBg} border="rgba(59,130,246,0.3)" clickable={on&&tE>0} onClick={e=>{e.stopPropagation();if(on&&tE>0)abrirEntradas(fam+" · "+t.name,t.membros);}}/>}
              <Pill value={tP} color={C.green} bg={C.greenBg} border={C.greenBorder} clickable={on&&tP>0} onClick={e=>{e.stopPropagation();if(on&&tP>0)openModal("prazo",t.name,t.membros);}}/>
              <Pill value={tF} color={C.red} bg={C.redBg} border={C.redBorder} clickable={on&&tF>0} onClick={e=>{e.stopPropagation();if(on&&tF>0)openModal("fora",t.name,t.membros);}}/>
            </div>;
          };
          if(!blocos) return tssGroups.map(linhaTss);
          return blocos.map(b=>{
            const aberto=subAberto.has(b.nome);
            const on=!b.membros.every(m=>excludedTSS.has(m));
            return <div key={b.nome} style={{marginBottom:4}}>
              <div onClick={()=>setSubAberto(s=>{const n=new Set(s);n.has(b.nome)?n.delete(b.nome):n.add(b.nome);return n;})}
                style={{display:"flex",alignItems:"center",gap:10,padding:"7px 6px",borderRadius:RAIO,cursor:"pointer",
                  background:aberto?"rgba(255,255,255,0.03)":"transparent",opacity:on?1:0.45}}
                onMouseEnter={e=>{if(!aberto)e.currentTarget.style.background="rgba(255,255,255,0.02)";}}
                onMouseLeave={e=>{if(!aberto)e.currentTarget.style.background="transparent";}}>
                <span style={{fontSize:10,color:C.textDim,width:10,display:"inline-block",transform:aberto?"rotate(90deg)":"none",transition:"transform 0.15s"}}>▶</span>
                <Check checked={on} onChange={()=>onToggleAll(b.membros,!on)}/>
                <span style={{fontSize:13,fontWeight:600,color:C.text,flex:1,minWidth:0}}>
                  {b.nome}<span style={{color:C.textDim,fontWeight:400,fontSize:11,marginLeft:8}}>{b.grupos.length} TSS</span>
                </span>
                <span style={{fontSize:12,color:C.textDim,marginRight:4,...numStyle}}>{b.all}</span>
                <Pill value={on?b.prazo:0} color={C.green} bg={C.greenBg} border={C.greenBorder} clickable={on&&b.prazo>0} onClick={e=>{e.stopPropagation();if(on&&b.prazo>0)openModal("prazo",b.nome,b.membros);}}/>
                <Pill value={on?b.fora:0} color={C.red} bg={C.redBg} border={C.redBorder} clickable={on&&b.fora>0} onClick={e=>{e.stopPropagation();if(on&&b.fora>0)openModal("fora",b.nome,b.membros);}}/>
              </div>
              {aberto&&<div style={{paddingLeft:26,borderLeft:`1px solid ${C.border}`,marginLeft:5}}>
                {b.grupos.map(linhaTss)}
              </div>}
            </div>;
          });
        })()}
      </div>
    </td></tr>}
    {modal&&<OSModal rows={modal.rows} familia={fam} tssName={modal.tssName} tipo={modal.tipo} unidadeLabel={unidadeLabel} onClose={()=>setModal(null)}/>}
    {entradaModal&&<EntradaModal titulo={entradaModal.titulo} dia={diaEntrada} linhas={entradaModal.linhas} onClose={()=>setEntradaModal(null)}/>}
  </>;
});
export function Sidebar({novo,abas,activeTab,setActiveTab,activeUnit,setActiveUnit,unitCounts,collapsed,setCollapsed,nNotas,onNotas,tagsNotas,onBuscarOS,onBuscarEndereco,onSair,onAdmin,
                  regionais=[],regional=null,setRegional=()=>{},regCounts={}}){
  const [busca,setBusca]=useState("");
  const [avisoBusca,setAvisoBusca]=useState("");
  const [rua,setRua]=useState("");
  const [num,setNum]=useState("");
  const [avisoEnd,setAvisoEnd]=useState("");
  const buscar=()=>{
    const q=busca.replace(/\D/g,"");
    if(!q){setAvisoBusca("Digite o número da OS");return;}
    const aviso=onBuscarOS(q);          // null = achou e abriu o modal
    setAvisoBusca(aviso||"");
  };
  const buscarEnd=()=>setAvisoEnd(onBuscarEndereco(rua,num)||"");
  const sess=React.useContext(SessaoCtx);   /* `React.` porque `useContext` nao esta no import do topo: sem o prefixo isto quebraria em tempo de EXECUCAO, e o build passa limpo. */
  /* A LATERAL GRUDA NA TELA, e isso virou necessário quando o Sair e
     o Admin passaram a morar no rodapé dela: sem isto ela cresce até
     o fim da PÁGINA, e numa página de dez mil pixels os dois botões
     ficam onde ninguém chega. `height:100vh` + `sticky` a prendem na
     janela, e a rolagem passa a ser dela, por dentro.
     O `overflow` virou só `overflowX`: escondendo os dois eixos, o
     rodapé sumia em tela baixa. (04/12/2026) */
  return <div style={{width:collapsed?56:210,minWidth:collapsed?56:210,background:C.sidebar,borderRight:`1px solid ${C.border}`,display:"flex",flexDirection:"column",transition:"width 0.25s ease,min-width 0.25s ease",overflowX:"hidden",overflowY:"auto",flexShrink:0,position:"sticky",top:0,height:"100vh",alignSelf:"flex-start"}}>
    {/* QUEM ESTÁ LOGADO FICA NO TOPO, acima das Unidades: é
        identidade, não ação. As ações — Admin e Sair — continuam no
        rodapé. ("Essa parte do círculo do login deveria ficar lá em
        cima, em cima de unidades, o resto pode ficar embaixo mesmo"
        — Bryan, 04/12/2026) */}
    {sess&&<div style={{padding:novo?(collapsed?"9px 0":"9px 14px"):(collapsed?"14px 0":"14px 14px"),display:"flex",gap:9,
      alignItems:"center",borderBottom:`1px solid ${C.border}`,
      justifyContent:collapsed?"center":"flex-start",minWidth:0}}>
      <Inicial perfil={sess.perfil}/>
      {!collapsed&&<div style={{minWidth:0}}>
        <div style={{fontSize:12,color:C.text,fontWeight:700,whiteSpace:"nowrap",
          overflow:"hidden",textOverflow:"ellipsis"}}>
          {sess.perfil?.nome||sess.perfil?.email}</div>
        {sess.perfil?.nome&&<div style={{fontSize:10,color:C.textDim,whiteSpace:"nowrap",
          overflow:"hidden",textOverflow:"ellipsis",marginTop:1}}>{sess.perfil?.email}</div>}
      </div>}
    </div>}

    <div style={novo
      ? {padding:collapsed?"6px 0 0":"7px 12px 0 18px",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"space-between"}
      : {padding:collapsed?"16px 0":"16px 16px",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"space-between",borderBottom:`1px solid ${C.border}`,minHeight:56}}>
      {!collapsed&&<span style={novo
        ? {fontSize:11,fontWeight:600,color:C.textDim,letterSpacing:"0.04em",textTransform:"uppercase",whiteSpace:"nowrap"}
        : {fontSize:13,fontWeight:800,color:C.accent,letterSpacing:0.5,textTransform:"uppercase",whiteSpace:"nowrap"}}>Unidades</span>}
      <button onClick={()=>setCollapsed(!collapsed)} title={collapsed?"Abrir o menu":"Recolher o menu"} style={{background:"transparent",border:"none",color:C.textDim,cursor:"pointer",fontSize:novo?11:16,padding:4,display:"flex"}}>{collapsed?"▶":"◀"}</button>
    </div>
    <div style={{padding:novo?"2px 0 6px":"8px 0"}}>
      {UNITS.map(u=>{const active=!regional&&activeUnit===u.id;const counts=unitCounts[u.id]||{total:0,prazo:0,fora:0};
        return <div key={u.id} onClick={()=>setActiveUnit(u.id)} style={{padding:novo?(collapsed?"7px 0":"6px 10px"):(collapsed?"12px 0":"10px 16px"),margin:novo?(collapsed?"1px 6px":"1px 8px"):(collapsed?"2px 6px":"2px 8px"),borderRadius:RAIO,cursor:"pointer",background:active?C.sideActive:"transparent",borderLeft:`2px solid ${active?C.accent:"transparent"}`,transition:"all 0.15s",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"flex-start",gap:10}}
          onMouseEnter={e=>{if(!active)e.currentTarget.style.background=C.sideHover;}} onMouseLeave={e=>{if(!active)e.currentTarget.style.background="transparent";}}>
          {collapsed&&<span style={{fontSize:12,fontWeight:600,color:active?C.accent:C.textDim,...numStyle}}>{u.sigla}</span>}
          {/* No visual novo a unidade cabe numa linha só: o nome à
              esquerda e os três números à direita. Eram duas linhas,
              e quatro unidades ocupavam um terço da lateral. */}
          {!collapsed&&<div style={novo?{flex:1,minWidth:0,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8}:{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:novo?600:700,color:active?C.text:C.textMuted,whiteSpace:"nowrap"}}>{u.label}</div>
            <div style={{fontSize:11,color:C.textDim,marginTop:novo?0:2,display:"flex",gap:novo?6:8}}>
              <span style={{color:C.green,...numStyle}}>{counts.prazo}</span><span style={{color:C.red,...numStyle}}>{counts.fora}</span><span style={numStyle}>({counts.total})</span>
            </div>
          </div>}
        </div>;})}
    </div>
    {/* AS REGIONAIS À PARTE (Santo Amaro, 16/12/2026). Ficam num bloco
        PRÓPRIO, embaixo das unidades, com um traço separando: elas não
        entram no Geral, e a lateral tem de dizer isso sem palavra. Só
        aparece para quem tem a caixinha. */}
    {regionais.length>0&&<div data-regionais style={{borderTop:`1px solid ${C.border}`,padding:novo?"2px 0 6px":"6px 0 8px"}}>
      {!collapsed&&<div style={{padding:novo?"6px 18px 2px":"8px 16px 4px",fontSize:novo?11:11,fontWeight:600,color:C.textDim,letterSpacing:"0.04em",textTransform:"uppercase"}}>À parte</div>}
      {regionais.map(r=>{const active=regional===r.id;const counts=regCounts[r.id]||{total:0,prazo:0,fora:0};
        return <div key={r.id} data-regional={r.id} onClick={()=>setRegional(r.id)} title={`${r.label} — carteira à parte, não conta no Geral`}
          style={{padding:novo?(collapsed?"7px 0":"6px 10px"):(collapsed?"12px 0":"10px 16px"),margin:novo?(collapsed?"1px 6px":"1px 8px"):(collapsed?"2px 6px":"2px 8px"),borderRadius:RAIO,cursor:"pointer",
            background:active?C.sideActive:"transparent",borderLeft:`2px solid ${active?C.accent:"transparent"}`,transition:"all 0.15s",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"flex-start",gap:10}}
          onMouseEnter={e=>{if(!active)e.currentTarget.style.background=C.sideHover;}} onMouseLeave={e=>{if(!active)e.currentTarget.style.background="transparent";}}>
          {collapsed&&<span style={{fontSize:12,fontWeight:600,color:active?C.accent:C.textDim,...numStyle}}>{r.sigla}</span>}
          {!collapsed&&<div style={novo?{flex:1,minWidth:0,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8}:{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:novo?600:700,color:active?C.text:C.textMuted,whiteSpace:"nowrap"}}>{r.label}</div>
            <div style={{fontSize:11,color:C.textDim,marginTop:novo?0:2,display:"flex",gap:novo?6:8}}>
              <span style={{color:C.green,...numStyle}}>{counts.prazo}</span><span style={{color:C.red,...numStyle}}>{counts.fora}</span><span style={numStyle}>({counts.total})</span>
            </div>
          </div>}
        </div>;})}
    </div>}
    {/* O MENU DO VISUAL NOVO. As abas saem da fileira do topo e vêm
        para cá — eram dez botões numa linha. É a MESMA lista
        (`abasVisiveis`), então quem não vê uma aba no topo também não
        a vê aqui. (10/12/2026)
        FICA ABAIXO DAS UNIDADES, e tudo aqui é apertado de propósito:
        "as unidades devem ficar acima das abas... diminuir para
        tentar caber todo o menu sem ter que scrollar" (Bryan,
        10/12/2026). */}
    {novo&&<nav aria-label="Seções" style={{padding:collapsed?"6px 6px":"6px 8px",display:"flex",flexDirection:"column",gap:1,borderTop:`1px solid ${C.border}`}}>
      {(abas||[]).map(t=>{const on=activeTab===t.id;
        return <button key={t.id} onClick={()=>setActiveTab(t.id)} title={t.label} aria-current={on?"page":undefined}
          style={{display:"flex",alignItems:"center",gap:10,justifyContent:collapsed?"center":"flex-start",width:"100%",
            padding:collapsed?"7px 0":"7px 10px",border:0,borderRadius:8,cursor:"pointer",fontFamily:"inherit",
            fontSize:13.5,fontWeight:on?600:500,textAlign:"left",background:on?C.sideActive:"transparent",color:on?C.accent:C.textMuted}}
          onMouseEnter={e=>{if(!on)e.currentTarget.style.background=C.sideHover;}}
          onMouseLeave={e=>{if(!on)e.currentTarget.style.background="transparent";}}>
          <Icone d={ICONE_ABA[t.id]}/>{!collapsed&&<span>{t.label}</span>}
        </button>;})}
    </nav>}
    {/* Notas tem exatamente a mesma forma de uma unidade — mesmo
        recuo, mesmo canto, mesma faixa na borda, mesmo fundo de
        selecionado. So a cor muda: ambar no lugar do azul, porque
        nao e uma unidade, e uma visao que atravessa todas.
        O traco em cima e do agrupador, nao do item, para o item
        manter o formato dos vizinhos. */}
    <div style={{borderTop:`1px solid ${C.border}`,marginTop:novo?0:6,paddingTop:novo?5:8}}>
      {/* O PULSO É PELA OPACIDADE, NÃO PELA SOMBRA (02/01/2027). A sombra
          animada obrigava o navegador a repintar a tela sessenta vezes
          por segundo, para sempre, em toda página aberta — medido: a
          página PARADA gastava o processador o tempo todo, e sem a
          animação gastava nada. A sombra agora é fixa, numa camada por
          cima (`.pulso-ambar::after`, no App.jsx), e o que anima é só a
          transparência dela, que a placa de vídeo faz sozinha. */}
      <div onClick={()=>onNotas(null)} title="Todos os serviços com observação" className={nNotas>0?"pulso-ambar":undefined}
        style={{padding:novo?(collapsed?"7px 0":"6px 10px"):(collapsed?"12px 0":"10px 16px"),margin:novo?(collapsed?"1px 6px":"1px 8px"):(collapsed?"2px 6px":"2px 8px"),
          borderRadius:RAIO,cursor:"pointer",
          background:nNotas>0?FUNDO_NOTA_ATIVO:"transparent",
          borderLeft:`2px solid ${nNotas>0?COR_NOTA:"transparent"}`,
          transition:"all 0.15s",display:"flex",alignItems:"center",
          justifyContent:collapsed?"center":"flex-start",gap:10}}
        onMouseEnter={e=>{if(!nNotas)e.currentTarget.style.background=HOVER_NOTA;}}
        onMouseLeave={e=>{if(!nNotas)e.currentTarget.style.background="transparent";}}>
        {collapsed
          ? <span style={{fontSize:12,fontWeight:600,color:nNotas>0?COR_NOTA:C.textDim,...numStyle}}>{nNotas>0?nNotas:"NT"}</span>
          : <div title={novo?`${nNotas} serviço(s) com observação`:undefined}
              style={novo?{flex:1,minWidth:0,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8}:{flex:1,minWidth:0}}>
              <div style={{fontSize:13,fontWeight:novo?600:700,color:nNotas>0?C.text:C.textMuted,whiteSpace:"nowrap"}}>Notas</div>
              <div style={{fontSize:11,color:C.textDim,marginTop:novo?0:2,display:"flex",gap:novo?6:8}}>
                <span style={{color:nNotas>0?COR_NOTA:C.textDim,...numStyle}}>{nNotas}</span>
                <span>{novo?"com obs.":"com observação"}</span>
              </div>
            </div>}
      </div>
      {/* As etiquetas ficam subordinadas ao item Notas: recuadas,
          menores e sem faixa na borda. Sao um recorte do mesmo
          conteudo, nao itens de mesmo nivel. */}
      {!collapsed&&tagsNotas?.length>0&&<div style={{padding:"2px 8px 6px 8px",display:"flex",flexDirection:"column",gap:1}}>
        {tagsNotas.map(t=>
          <div key={t.id} onClick={()=>onNotas(t.id)} title={`Ver só as OS com a etiqueta ${t.id}`}
            style={{display:"flex",alignItems:"center",gap:8,padding:"4px 8px 4px 16px",borderRadius:RAIO,
              cursor:"pointer",transition:"background 0.12s"}}
            onMouseEnter={e=>(e.currentTarget.style.background=C.sideHover)}
            onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
            <span style={{width:6,height:6,borderRadius:"50%",background:t.cor,flexShrink:0}}/>
            <span style={{fontSize:11.5,color:C.textMuted,flex:1,minWidth:0,overflow:"hidden",
              textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.id}</span>
            <span style={{fontSize:11,color:t.cor,...numStyle}}>{t.n}</span>
          </div>)}
      </div>}
    </div>
    {/* Busca de OS: mesmo agrupador com traco em cima. Recolhida, a
        lateral mostra so a lupa — clicar nela abre a lateral com o
        cursor ja no campo. */}
    <div style={{borderTop:`1px solid ${C.border}`,marginTop:6,padding:collapsed?"10px 0":"10px 12px 6px"}}>
      {collapsed
        ? <div onClick={()=>{setCollapsed(false);setTimeout(()=>document.getElementById("busca-os")?.focus(),300);}}
            title="Buscar OS" style={{textAlign:"center",cursor:"pointer",fontSize:14,color:C.textDim,padding:"4px 0"}}>🔍</div>
        : <>
            <div style={{fontSize:10,color:C.textDim,letterSpacing:"0.15em",textTransform:"uppercase",marginBottom:6,paddingLeft:4}}>Buscar OS</div>
            <div style={{display:"flex",gap:4}}>
              <input id="busca-os" value={busca} inputMode="numeric" placeholder="Nº da OS" title="Procura no pendente e nos já executados"
                onChange={e=>{setBusca(e.target.value);if(avisoBusca)setAvisoBusca("");}}
                onKeyDown={e=>{if(e.key==="Enter")buscar();}}
                style={{flex:1,minWidth:0,fontSize:12,padding:"6px 8px",borderRadius:RAIO,border:`1px solid ${C.border}`,
                  background:C.card,color:C.text,outline:"none",...numStyle}}/>
              <button onClick={buscar} title="Buscar"
                style={{fontSize:12,padding:"0 9px",borderRadius:RAIO,border:"1px solid rgba(59,130,246,0.3)",
                  background:C.accentBg,color:C.accent,cursor:"pointer"}}>↵</button>
            </div>
            {avisoBusca&&<div style={{fontSize:11,color:C.amber,marginTop:6,paddingLeft:4,lineHeight:1.35}}>{avisoBusca}</div>}

            {/* Busca por endereço. Os dois campos são independentes: só a
                rua lista a rua inteira, só o número varre todas as ruas
                (útil quando se sabe o número e não o nome da via), e os
                dois juntos vão direto no ponto. */}
            <div style={{fontSize:10,color:C.textDim,letterSpacing:"0.15em",textTransform:"uppercase",margin:"12px 0 6px",paddingLeft:4}}>Buscar endereço</div>
            <input id="busca-rua" value={rua} placeholder="Rua, avenida…" title="Procura no pendente e nos já executados"
              onChange={e=>{setRua(e.target.value);if(avisoEnd)setAvisoEnd("");}}
              onKeyDown={e=>{if(e.key==="Enter")buscarEnd();}}
              style={{width:"100%",boxSizing:"border-box",fontSize:12,padding:"6px 8px",borderRadius:RAIO,
                border:`1px solid ${C.border}`,background:C.card,color:C.text,outline:"none"}}/>
            <div style={{display:"flex",gap:4,marginTop:4}}>
              <input value={num} inputMode="numeric" placeholder="Nº"
                onChange={e=>{setNum(e.target.value);if(avisoEnd)setAvisoEnd("");}}
                onKeyDown={e=>{if(e.key==="Enter")buscarEnd();}}
                style={{flex:1,minWidth:0,fontSize:12,padding:"6px 8px",borderRadius:RAIO,
                  border:`1px solid ${C.border}`,background:C.card,color:C.text,outline:"none",...numStyle}}/>
              <button onClick={buscarEnd} title="Buscar endereço"
                style={{fontSize:12,padding:"0 9px",borderRadius:RAIO,border:"1px solid rgba(59,130,246,0.3)",
                  background:C.accentBg,color:C.accent,cursor:"pointer"}}>↵</button>
            </div>
            {avisoEnd&&<div style={{fontSize:11,color:C.amber,marginTop:6,paddingLeft:4,lineHeight:1.35}}>{avisoEnd}</div>}
            {/* Diz o que as duas buscas alcançam: sem isto, quem
                sempre ouviu "não está no pendente" continuaria indo
                procurar o executado no GEOCALL. */}
            {/* No visual novo a frase sai para caber o menu inteiro
                sem rolar; o aviso de que a busca olha os executados
                fica no título dos dois campos. */}
            {!novo&&<div style={{fontSize:10.5,color:C.textDim,marginTop:8,paddingLeft:4,lineHeight:1.35}}>
              As duas buscas olham o pendente e os já executados.</div>}
          </>}
    </div>
    <div style={{flex:1}}/>

    {/* QUEM ESTÁ LOGADO, E O SAIR. O Sair vivia só dentro da aba
        Produção — quem não tinha aquela aba não tinha como sair, e
        agora que o site inteiro está atrás do login isso virou um
        beco. O lugar certo é aqui, visível de qualquer aba.
        (Bryan, 04/12/2026)
        Com a lateral fechada fica só o ícone, como o resto dela. */}
    {/* O ADMIN NÃO É ABA, e isso é decisão do Bryan: "o painel de
        admin deve surgir de um botão que fica naquele menu lateral,
        não deve ser uma aba como as outras tantas" (04/12/2026). As
        abas são os jeitos de olhar o trabalho; administrar quem entra
        é outra coisa, e misturar as duas faz a barra de abas virar
        gaveta de tudo. */}
    {/* A FOLGA DE BAIXO É MAIOR QUE A DE CIMA, de propósito: a lateral
        tem 100vh, então o rodapé dela encosta na borda da tela, e ali
        embaixo ainda passa a barra do Windows. "admin e sair tão no
        limite lá embaixo, melhor subir um pouquinho só"
        (Bryan, 04/12/2026). */}
    {sess&&<div style={{borderTop:`1px solid ${C.border}`,padding:collapsed?"10px 0 20px":(novo?"9px 12px 18px":"11px 12px 24px"),
      ...(novo&&!collapsed?{display:"flex",gap:8}:{})}}>
      {sess.perfil?.admin&&(collapsed
        ? <div onClick={onAdmin} title="Admin"
            style={{textAlign:"center",cursor:"pointer",fontSize:14,padding:"4px 0 8px"}}>🔑</div>
        : <button onClick={onAdmin} style={{width:"100%",padding:novo?"6px 0":"7px 0",marginBottom:novo?0:10,
            borderRadius:RAIO,fontSize:11.5,fontWeight:700,cursor:"pointer",
            background:C.accentBg,color:C.accent,border:"1px solid rgba(59,130,246,0.35)"}}>
            🔑 Admin
          </button>)}
      {collapsed
        ? <div onClick={onSair} title="Sair"
            style={{textAlign:"center",cursor:"pointer",fontSize:14,color:C.textDim,padding:"4px 0"}}>⎋</div>
        : <button onClick={onSair} style={{width:"100%",padding:"6px 0",borderRadius:RAIO,
            fontSize:11.5,fontWeight:600,cursor:"pointer",background:"transparent",color:C.textDim,
            border:`1px solid ${C.border}`}}>Sair</button>}
    </div>}
  </div>;
}

/* ── O CÍRCULO DE QUEM ESTÁ LOGADO ───────────────────────
   "Fique sempre um círculo com cara de login, com as iniciais do
    login, por exemplo: Bryan (fica B)" (Bryan, 04/12/2026)

   Duas letras quando há sobrenome, uma quando não há; sem nome
   nenhum, a primeira do e-mail — nunca um círculo vazio.

   A COR SAI DO PRÓPRIO NOME, e não é enfeite: com a lateral fechada
   o círculo é a única coisa que diz quem está logado, e numa máquina
   compartilhada a diferença de cor avisa antes de a pessoa ler. A
   mesma pessoa tem sempre a mesma cor porque a conta é do texto, não
   de sorteio. */
function Inicial({perfil,tam=30}){
  const nome=String(perfil?.nome||"").trim();
  const base=nome||String(perfil?.email||"?").trim();
  const partes=nome?nome.split(/\s+/).filter(Boolean):[];
  const letras=(partes.length>1
    ? partes[0][0]+partes[partes.length-1][0]
    : base[0]||"?").toUpperCase();
  let h=0; for(const c of base.toLowerCase()) h=(h*31+c.charCodeAt(0))%360;
  return <div title={perfil?.nome||perfil?.email||""} style={{
    width:tam,height:tam,flexShrink:0,borderRadius:"50%",
    display:"flex",alignItems:"center",justifyContent:"center",
    fontSize:tam*0.4,fontWeight:800,letterSpacing:.2,color:"#fff",
    background:`linear-gradient(145deg, hsl(${h} 62% 52%), hsl(${(h+28)%360} 62% 38%))`,
    boxShadow:`0 3px 10px -4px hsl(${h} 62% 45%)`}}>{letras}</div>;
}

/* ── Dashboard ── */
/* O LUGAR DO GRÁFICO (02/01/2027). A carteira aparece antes de o
   histórico chegar; sem guardar o lugar, a tabela das famílias nasceria
   em cima e PULARIA para baixo quando o gráfico entrasse — e quem já
   estava com o mouse numa linha clicaria em outra. O lugar tem a altura
   que o gráfico teve da última vez NESTE navegador (`pt-grafico-alt`);
   na primeira vez, uma altura de reserva. */
const ALT_GRAFICO_RESERVA=470;
function lerAltGrafico(){ try{ const n=Number(localStorage.getItem("pt-grafico-alt")); return n>=120&&n<=1200?n:ALT_GRAFICO_RESERVA; }catch{ return ALT_GRAFICO_RESERVA; } }

export const Dashboard=React.memo(function Dashboard({rows,excludedTSS,sortBy,onToggleTSS,onToggleAll,onSort,unitLabel,historico,entradaSerie,activeUnit,
                    diaEntrada,setDiaEntrada,entradaInfo,entradaMin,abrirPlanilhaEntradas,semSaidas,graficoEsperando}){
  contarDesenho("painel");
  const totalEntradas=entradaInfo?.total??0;
  const temGrafico=!!(historico&&historico.length>0);
  const caixaGraf=useRef(null);
  useEffect(()=>{ if(!temGrafico) return;
    // mede depois de o gráfico assentar (a série de entradas chega junto)
    const t=setTimeout(()=>{ const h=caixaGraf.current?.offsetHeight; if(h>=120){ try{ localStorage.setItem("pt-grafico-alt",String(Math.round(h))); }catch{} } },900);
    return()=>clearTimeout(t); },[temGrafico]);
  /* `foraRows` são as MESMAS linhas que o cartão "Fora do prazo" conta:
     a lista que ele abre sai daqui, então o número do cartão e o tamanho
     da lista são iguais por construção. */
  const {familyMap,totalPrazo,totalFora,total,foraRows}=useMemo(()=>{
    const fm={};let tp=0;const fr=[];
    rows.forEach(r=>{const fam=String(r["Família"]||"").trim();if(!fam)return;if(!fm[fam])fm[fam]=[];fm[fam].push(r);
      if(!excludedTSS.has(String(r["TSS"]||"").trim())){const st=tempo(r["Tempo Residual"]);if(st==="prazo")tp++;else if(st==="fora")fr.push(r);}});
    return{familyMap:fm,totalPrazo:tp,totalFora:fr.length,total:tp+fr.length,foraRows:fr};
  },[rows,excludedTSS]);
  // A lista aberta é um retrato do clique (como a das famílias): não se refaz a cada minuto.
  const [foraAberto,setForaAberto]=useState(null);
  const abrirFora=()=>{ if(!foraRows.length) return;
    setForaAberto([...foraRows].sort((a,b)=>minutosResiduais(a["Tempo Residual"])-minutosResiduais(b["Tempo Residual"]))); };
  const sortedFams=useMemo(()=>{
    return Object.entries(familyMap).map(([name,rs])=>{const active=rs.filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()));const p=active.filter(r=>tempo(r["Tempo Residual"])==="prazo").length,f=active.filter(r=>tempo(r["Tempo Residual"])==="fora").length;
      const ent=entradaInfo?.porFam.get(name)||0;
      return{name,rows:rs,prazo:p,fora:f,entradas:ent,total:p+f,pctFora:(p+f)>0?f/(p+f):0};
    }).sort((a,b)=>{if(sortBy==="fora")return b.fora-a.fora;if(sortBy==="prazo")return b.prazo-a.prazo;if(sortBy==="entradas")return b.entradas-a.entradas;if(sortBy==="name")return a.name.localeCompare(b.name);if(sortBy==="pct")return b.pctFora-a.pctFora;return b.total-a.total;});
  },[familyMap,excludedTSS,sortBy,entradaInfo]);
  return <>
    <div style={{display:"flex",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <SummaryCard label="Total" value={total} color={C.accent} icon="📋"/>
      <SummaryCard label="No prazo" value={totalPrazo} color={C.green} icon="✅"/>
      <SummaryCard label="Fora do prazo" value={totalFora} color={C.red} icon="⚠️" nome="fora" ver
        onClick={totalFora?abrirFora:undefined}
        title={totalFora?"Clique para ver os serviços fora do prazo, do mais atrasado para o menos, e com qual equipe está cada um":undefined}/>
    </div>
    {foraAberto&&<ForaDoPrazoModal rows={foraAberto} unidadeLabel={unitLabel} semResumo={!!semSaidas} onClose={()=>setForaAberto(null)}/>}
    <div style={{background:C.card,borderRadius:RAIO,padding:"12px 18px",marginBottom:16,border:`1px solid ${C.border}`}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
        <span style={{fontSize:12,color:C.textDim}}>Distribuição — {unitLabel}</span>
        <span style={{fontSize:12,color:C.red,fontWeight:700}}>{total>0?((totalFora/total)*100).toFixed(1):0}% fora</span>
      </div>
      <Bar prazo={totalPrazo} fora={totalFora} total={total}/>
    </div>
    {temGrafico
      ?<div ref={caixaGraf} style={{display:"flow-root"}}><HistoricoChart historico={historico} entradaSerie={entradaSerie} activeUnit={activeUnit}
        abrirPlanilhaEntradas={abrirPlanilhaEntradas} semSaidas={semSaidas}/></div>
      :graficoEsperando&&<div data-grafico-esperando style={{height:lerAltGrafico(),boxSizing:"border-box",paddingBottom:16}}>
          <div style={{height:"100%",boxSizing:"border-box",background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,
            padding:"14px 18px",fontSize:12,color:C.textDim}}>Evolução da Carteira — carregando…</div></div>}
    <div style={{fontSize:12,color:C.textDim,marginBottom:10,padding:"0 4px",display:"flex",gap:16,flexWrap:"wrap"}}>
      <span>Clique na família para filtrar TSS</span>
      <span>Clique nos números para ver as OS</span>
    </div>
    <div style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,overflow:"hidden"}}>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",minWidth:600}}>
          <thead><tr style={{background:C.headerBg}}>
            {/* Sem a tabela os_entrada no banco a coluna não aparece.
                Mostrá-la zerada seria pior do que não ter: zero é uma
                afirmação, e aqui seria uma afirmação falsa. */}
            {[{key:"name",label:"Família"},
              ...(entradaInfo?[{key:"entradas",label:"Entradas"}]:[]),
              {key:"prazo",label:"No Prazo"},{key:"fora",label:"Fora do Prazo"},{key:"total",label:"Total"},{key:"pct",label:"Proporção"}].map(col=>
              <th key={col.key} onClick={()=>onSort(col.key)} style={{padding:"11px 10px",textAlign:col.key==="name"?"left":"center",fontSize:9.5,fontWeight:500,color:sortBy===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:"0.12em",cursor:"pointer",userSelect:"none",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",
                ...(col.key==="entradas"?{position:"relative"}:{})}}>
                {/* O rótulo fica SOZINHO no fluxo, para o text-align
                    center o deixar no mesmo eixo da pílula da coluna.

                    O campo de data e o total saem do fluxo e vão para a
                    ESQUERDA da coluna (right:100%), caindo na sobra da
                    coluna Família — ela é a mais larga da tabela e tem o
                    texto alinhado à esquerda, então aquele espaço está
                    vazio. As duas tentativas anteriores falharam por
                    disputar espaço DENTRO da coluna: no fluxo o grupo
                    empurrava o rótulo para fora do eixo, e com o total
                    jogado em right:10 ele passava por cima do "NO
                    PRAZO" da coluna seguinte.

                    O stopPropagation é necessário porque o <th> inteiro
                    ordena ao ser clicado. */}
                {col.key==="entradas"&&<span onClick={e=>e.stopPropagation()}
                  style={{position:"absolute",right:"100%",marginRight:6,top:"50%",transform:"translateY(-50%)",
                    display:"inline-flex",alignItems:"center",gap:5}}>
                  <input type="date" value={diaEntrada} min={entradaMin||undefined} max={diaISO(new Date())}
                    /* o min do <input> só marca como inválido; dá para digitar
                       uma data fora da faixa. Quem garante é este clamp. */
                    onChange={e=>{const v=e.target.value,h=diaISO(new Date());
                      setDiaEntrada(!v?h:(v>h?h:(entradaMin&&v<entradaMin?entradaMin:v)));}}
                    title={`Dia em que o serviço foi solicitado (Data Inserção do GEOCALL)${entradaMin?`. Há registro desde ${fmtDiaFull(entradaMin)}`:""}.`}
                    style={{fontSize:10.5,fontFamily:FONTE_UI,letterSpacing:0,textTransform:"none",fontWeight:600,
                      color:C.accent,background:C.accentBg,border:"1px solid rgba(59,130,246,0.35)",
                      borderRadius:RAIO,padding:"1px 3px",cursor:"pointer",colorScheme:"var(--c-scheme)"}}/>
                  <span title={`${totalEntradas} serviços foram solicitados neste dia. Não diminui quando a OS é executada.`
                      +(entradaInfo?.aproximadas?` ${entradaInfo.aproximadas} deles têm data aproximada, vinda da foto diária.`:"")}
                    style={{...numStyle,fontSize:11,fontWeight:700,letterSpacing:0,cursor:"help",
                      color:totalEntradas?C.accent:C.textDim}}>{totalEntradas}</span>
                  {/* Dia de antes de a lista começar a ser anotada: o
                      número aparece, e diz que falta coisa nele. */}
                  {entradaInfo?.incompleto&&<span data-entradas-incompleto
                    title={`Incompleto: a lista de entradas desta carteira começou a ser anotada em ${fmtDiaFull(entradaInfo.inicio)}. Até esse dia só aparecem os serviços que ainda estavam abertos naquele momento — os que entraram e já tinham saído não foram vistos. Do dia seguinte em diante a conta é completa.`}
                    style={{fontSize:9.5,fontWeight:700,letterSpacing:0,textTransform:"none",cursor:"help",
                      color:C.amber,border:`1px solid ${A(C.amber,"66")}`,borderRadius:RAIO,padding:"0 4px"}}>⚠ incompleto</span>}
                  {/* O caminho para a planilha fica COLADO no número que
                      ela defende. Quem duvidar do total está olhando
                      exatamente para aqui. (26/11/2026) */}
                  {abrirPlanilhaEntradas&&<span onClick={()=>abrirPlanilhaEntradas(diaEntrada,diaEntrada)}
                    title="Abrir a planilha de entradas — escolher o período e a família, e baixar em Excel"
                    style={{fontSize:11,cursor:"pointer",color:C.textDim,padding:"0 2px",userSelect:"none"}}>⤓</span>}
                </span>}
                {col.label}{sortBy===col.key?" ↓":""}
              </th>
            )}
          </tr></thead>
          <tbody>{sortedFams.map((f,i)=><FamilyRow key={f.name} fam={f.name} rows={f.rows} excludedTSS={excludedTSS} onToggleTSS={onToggleTSS} onToggleAll={onToggleAll} idx={i} diaEntrada={diaEntrada} entradaInfo={entradaInfo} unidadeLabel={unitLabel}/>)}</tbody>
        </table>
      </div>
    </div>
  </>;
});
/* ══════════════════════════════════════════════════════════
   A LISTA DO CARTÃO "FORA DO PRAZO"                  (29/12/2026)
   (Bryan: "faça o card de fora do prazo da aba pendente ser clicável,
    com as informações, se possível coloca com qual equipe está".)

   É o MESMO modal dos números das famílias (observação, histórico do
   ponto, mapa, planilha), com todas as famílias juntas — por isso a
   coluna Família — e com a coluna "Equipe hoje".

   A equipe é a conta do alerta do dia (src/alertaPrazo.js), sem regra
   nova: quem saiu com o serviço no Resumo do Dia das 08:30, ou quem já
   o admitiu no GEOCALL. O resumo é lido quando a lista abre. Sem ele
   (cedo, não chegou, falhou) NINGUÉM vira "sem equipe": a coluna diz
   "não sei", e só as admitidas aparecem — essas vêm da carteira.

   Na vista de uma regional não há Resumo do Dia (`semResumo`): a lista
   abre sem a coluna. */
function ForaDoPrazoModal({rows,unidadeLabel,semResumo,onClose}){
  const [emRua,setEmRua]=useState(null);
  const [falha,setFalha]=useState(false);
  useEffect(()=>{ if(semResumo) return; let vivo=true;
    lerEmRuaDeHoje().then(d=>{if(vivo)setEmRua(d);}).catch(()=>{if(vivo)setFalha(true);});
    return()=>{vivo=false;};
  },[semResumo]);
  const equipes=useMemo(()=>semResumo?null:{...equipesDosServicos({rows,emRua,agoraMs:Date.now(),norm}),falha},[rows,emRua,falha,semResumo]);
  return <OSModal rows={rows} titulo={`Todas as famílias — ${unidadeLabel}`} familia="" tipo="fora" unidadeLabel={unidadeLabel}
    comFamilia equipes={equipes} onClose={onClose}/>;
}

const GAS_EXCLUDED_FAMILIES = ["OUTROS SERVIÇOS DE CAVALETE","REPOSIÇÃO","OUTROS SERVIÇOS DE REPOSIÇÃO","HIDRÔMETRO","CAVALETE"];
function loadIgnoredGas(){try{const d=localStorage.getItem("gas-ignored-v1");return d?new Set(JSON.parse(d)):new Set();}catch{return new Set();}}
function saveIgnoredGas(s){try{localStorage.setItem("gas-ignored-v1",JSON.stringify([...s]));}catch{}}

export function useGasAlerts(rows){
  const [ignored,setIgnored]=useState(()=>loadIgnoredGas());
  const alerts = useMemo(()=>{
    if(!rows) return [];
    const result = [];
    const seen = new Set();
    rows.forEach(r=>{
      const numOS = String(r["Número OS"]||"").trim();
      if(!numOS || ignored.has(numOS) || seen.has(numOS)) return;
      const familia = String(r["Família"]||"").trim();
      const tss = String(r["TSS"]||"").trim();
      // Aplicar mesmos filtros do dashboard
      if(!familiaTssVisivel(familia,tss)) return;
      if(GAS_EXCLUDED_FAMILIES.includes(familia)) return;
      const atc = Number(r["ATC"]);
      if(!VALID_ATCS.includes(atc)) return;
      const endereco = String(r["Endereço"]||"").trim();
      const matched = matchGasStreet(endereco);
      if(matched){
        seen.add(numOS);
        const numero = String(r["Número"]||"").trim();
        const comp = String(r["Complemento"]||"").trim();
        const fullAddr = endereco + (numero?", "+numero:"") + (comp?" - "+comp:"");
        result.push({
          numOS, endereco, numero, fullAddr, matched,
          familia,
          tss: String(r["TSS"]||"").trim(),
          bairro: String(r["Bairro"]||"").trim(),
          searchAddr: endereco + (numero?" "+numero:""),
        });
      }
    });
    return result;
  },[rows,ignored]);

  const doIgnore = (numOS)=>{
    const n = new Set(ignored);
    n.add(numOS);
    setIgnored(n);
    saveIgnoredGas(n);
  };

  return { alerts, ignored, doIgnore };
}

function openComgas(addr){
  const w = window.open("https://onetouch.comgas.com.br","_blank");
  // Tenta preencher o campo de busca após o site carregar
  const tryFill = () => {
    try {
      const input = w.document.querySelector('#query');
      if(input){
        input.value = addr;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
        input.focus();
      } else {
        setTimeout(tryFill, 500);
      }
    } catch(e) {
      // Cross-origin: copia pro clipboard como fallback
      navigator.clipboard.writeText(addr).catch(()=>{});
    }
  };
  setTimeout(tryFill, 2000);
}

/* ── PROJEÇÃO ─────────────────────────────────────────────
   "Um botão que só eu, walber e yuri vemos, que colocamos uma data e
    hora; essa data e hora compara com todos os serviços na carteira
    atual e diz quais estarão vencidos na data e hora escolhidos."
                                              (Bryan, 12/12/2026)

   A conta é a do `src/projecao.js`, com a MESMA régua da carteira.
   Recebe as linhas que a Pendente está mostrando (unidade da lateral,
   famílias da carteira, serviços desmarcados fora) — então "fora do
   prazo agora" daqui é o número da capa.

   Duas coisas a janela diz, porque são o limite da conta:
   · ela supõe que nada será executado até lá, e não sabe o que ainda
     vai entrar;
   · serviço fora da régua do contrato (o "G" da tabela) só tem o
     residual do GEOCALL — a hora dele é aproximada. */
export function ProjecaoModal({rows,updatedAt,unidadeLabel,filtrado,onClose}){
  const agora=useMemo(()=>Date.now(),[]);
  /* DATA E HORA EM DOIS CAMPOS, e nenhuma hora pré-escolhida.
     (Bryan, 12/12/2026: "deve ser possível selecionar a hora e o
     minuto, não precisa pré estabelecer a hora como 07:00".) A
     primeira versão era um campo só, abrindo em "amanhã 07:00", com
     atalhos de hora fixa — a hora parecia decidida pela tela. Agora
     abre em amanhã NESTA MESMA hora e minuto, e os atalhos só somam
     tempo a partir de agora. */
  const partes=ms=>{const c=paraCampo(ms);return {dia:c.slice(0,10),hora:c.slice(11,16)};};
  const [dia,setDia]=useState(()=>partes(agora+86400000).dia);
  const [hora,setHora]=useState(()=>partes(agora+86400000).hora);
  const irPara=ms=>{const x=partes(ms);setDia(x.dia);setHora(x.hora);};
  /* VÁRIAS FAMÍLIAS DE UMA VEZ ("também deve ser possível selecionar
     mais de uma família"). Conjunto vazio = todas. Os quatro números
     de cima acompanham a escolha: número de todas as famílias em cima
     de uma lista de duas seria conta que não fecha. */
  const [fams,setFams]=useState(()=>new Set());
  const trocaFam=n=>setFams(a=>{const b=new Set(a);b.has(n)?b.delete(n):b.add(n);return b;});
  const alvo=useMemo(()=>{if(!dia||!hora)return null;const t=new Date(dia+"T"+hora).getTime();return Number.isFinite(t)?t:null;},[dia,hora]);
  const noPassado=alvo!==null&&alvo<=agora;

  useEffect(()=>{const esc=e=>{if(e.key==="Escape")onClose();};
    window.addEventListener("keydown",esc);return()=>window.removeEventListener("keydown",esc);},[onClose]);

  const p=useMemo(()=>{
    const gravada=Date.parse(updatedAt||"");
    return projetar(rows,alvo===null||noPassado?agora:alvo,
      {regua:REGUA_ISAP,norm,dataBR,gravadaMs:Number.isFinite(gravada)?gravada:agora});
  },[rows,alvo,noPassado,agora,updatedAt]);

  const famDe=r=>String(r["Família"]||"—").trim();
  const porFamilia=useMemo(()=>{
    const m=new Map();
    const g=n=>m.get(n)||(m.set(n,{nome:n,vencem:0,ja:0}),m.get(n));
    p.vencem.forEach(x=>g(famDe(x.r)).vencem++);
    p.jaFora.forEach(x=>g(famDe(x.r)).ja++);
    return [...m.values()].sort((a,b)=>(b.vencem+b.ja)-(a.vencem+a.ja)||a.nome.localeCompare(b.nome));
  },[p]);

  /* SÓ EXISTE UMA LISTA: todos os que estarão fora na data — os que já
     estão e os que vencem até lá, juntos, do que virou primeiro para o
     que vira por último. (Bryan, 12/12/2026: "sempre deve estar
     selecionada a opção 'Todos os que estarão fora', as outras duas
     opções podem ser excluídas".) Havia três abas, abrindo em "vencem
     até lá"; a coluna Situação é o que separa os dois grupos agora. */
  const sel=useMemo(()=>{
    const dentro=r=>!fams.size||fams.has(famDe(r));
    const vencem=p.vencem.filter(x=>dentro(x.r)), ja=p.jaFora.filter(x=>dentro(x.r));
    return {vencem,ja,seguem:p.seguemRows.filter(dentro).length,
      aproximados:vencem.filter(x=>x.regua!=="IDG").length,
      lista:[...ja,...vencem].sort((a,b)=>a.viraMs-b.viraMs)};
  },[p,fams]);
  const lista=sel.lista;

  const unidadeDe=r=>UNITS.find(u=>u.atc===Number(r["ATC"]))?.label||String(r["ATC"]||"");
  const enderecoDe=r=>`${String(r["Endereço"]||"").trim()}, ${r["Número"]??""}${r["Complemento"]?" - "+String(r["Complemento"]).trim():""}`;
  const quandoTxt=alvo!==null?dataHoraBR(alvo):"";
  const jaFora=x=>tempo(x.r["Tempo Residual"])==="fora";

  const baixar=async()=>{
    if(!lista.length) return;
    const XLSX=await lerXLSX();
    const linhas=lista.map(x=>({
      "Vence em":dataHoraBR(x.viraMs),
      "Situação":jaFora(x)?"já fora do prazo":"vence até "+quandoTxt,
      "OS":x.r["Número OS"],"Serviço":x.r["TSS"],"Família":x.r["Família"],
      "Endereço":enderecoDe(x.r),"Bairro":x.r["Bairro"],"Município":x.r["Município"],"Unidade":unidadeDe(x.r),"Setor":x.r["SF"],
      "Prazo de":x.regua==="IDG"?"contrato":"GEOCALL (hora aproximada)",
      "Falta agora":x.r["Tempo Residual"]}));
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(linhas),"Projeção");
    XLSX.writeFile(wb,`projecao_${dia}_${hora.replace(":","h")}.xlsx`);
  };

  const atalho=(rotulo,ms)=><button key={rotulo} data-atalho onClick={()=>irPara(ms)}
    title={"Põe a data e a hora em "+dataHoraBR(ms)}
    style={{fontSize:11.5,fontWeight:600,cursor:"pointer",padding:"4px 10px",borderRadius:6,
      border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted}}>{rotulo}</button>;
  const cartao=(rotulo,n,cor,sub,attr)=><div {...{[attr]:n}} style={{flex:"1 1 150px",padding:"10px 14px",borderRadius:10,border:`1px solid ${C.border}`,background:C.cardAlt}}>
    <div style={{fontSize:11,color:C.textDim,fontWeight:600}}>{rotulo}</div>
    <div style={{...numStyle,fontSize:26,fontWeight:700,color:cor,lineHeight:1.2}}>{n}</div>
    <div style={{fontSize:10.5,color:C.textDim}}>{sub}</div></div>;
  const chip=on=>({fontSize:11.5,fontWeight:on?700:600,cursor:"pointer",padding:"4px 10px",borderRadius:6,
    border:`1px solid ${on?A(C.accent,"77"):C.border}`,background:on?C.accentBg:"transparent",color:on?C.accent:C.text});
  const campoStyle={fontSize:14,fontFamily:FONTE_NUM,fontWeight:700,color:C.amber,background:C.amberBg,border:`1px solid ${A(C.amber,"66")}`,borderRadius:8,padding:"6px 10px",colorScheme:"var(--c-scheme)"};
  const td={padding:"7px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12};
  const th={padding:"6px 10px",fontSize:11,fontWeight:600,color:C.textDim,textAlign:"left",borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div data-projecao onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${A(C.amber,"44")}`,width:"100%",maxWidth:1220,maxHeight:"90vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease",fontFamily:FONTE_UI,color:C.text}}>
      <div style={{padding:"14px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700}}>Projeção de vencidos <span style={{fontSize:12,fontWeight:600,color:C.accent,marginLeft:6}}>{unidadeLabel}</span></div>
          <div style={{fontSize:12,color:C.textDim,marginTop:2}}>O que estará fora do prazo na data e hora escolhidas, se nada for executado até lá. O que entrar depois de agora não aparece aqui.</div>
        </div>
        <button onClick={onClose} style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>✕ Fechar</button>
      </div>

      <div style={{padding:"12px 20px",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
        <label style={{display:"flex",alignItems:"center",gap:8,fontSize:13,fontWeight:600}}>Vencidos no dia
          <input data-projecao-dia type="date" value={dia} min={partes(agora).dia} onChange={e=>setDia(e.target.value)} style={campoStyle}/>
        </label>
        <label style={{display:"flex",alignItems:"center",gap:8,fontSize:13,fontWeight:600}}>às
          <input data-projecao-hora type="time" step="60" value={hora} onChange={e=>setHora(e.target.value)} style={campoStyle}/>
        </label>
        <span style={{fontSize:11,color:C.textDim,marginLeft:4}}>ou, a partir de agora:</span>
        {atalho("+12 h",agora+12*3600000)}{atalho("+24 h",agora+24*3600000)}{atalho("+48 h",agora+48*3600000)}{atalho("+7 dias",agora+7*86400000)}
        <button data-projecao-planilha onClick={baixar} disabled={!lista.length} style={{marginLeft:"auto",fontSize:12,fontWeight:700,cursor:lista.length?"pointer":"default",opacity:lista.length?1:.45,padding:"6px 14px",borderRadius:8,border:`1px solid ${A(C.green,"66")}`,background:"transparent",color:C.green,whiteSpace:"nowrap"}}>⤓ Planilha ({lista.length})</button>
      </div>

      <div style={{overflowY:"auto",padding:"14px 20px"}}>
        {alvo===null&&<div data-projecao-aviso style={{fontSize:13,color:C.amber,marginBottom:12}}>Escolha a data e a hora — abaixo está a carteira como está neste momento.</div>}
        {noPassado&&<div data-projecao-aviso style={{fontSize:13,color:C.amber,marginBottom:12}}>Essa data e hora já passaram. Escolha uma à frente de agora — abaixo está a carteira como está neste momento.</div>}
        <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:10}}>
          {cartao(noPassado||alvo===null?"Fora do prazo":"Fora do prazo em "+quandoTxt,sel.ja.length+sel.vencem.length,C.red,"é a lista abaixo","data-n-total")}
          {cartao("Já estão fora agora",sel.ja.length,C.red,"o mesmo número da tela","data-n-ja")}
          {cartao("Vencem até lá",sel.vencem.length,C.amber,"hoje estão dentro do prazo","data-n-vencem")}
          {cartao("Seguem no prazo",sel.seguem,C.green,"mesmo sem ninguém mexer","data-n-seguem")}
        </div>
        <div style={{fontSize:11.5,color:C.textDim,lineHeight:1.55,marginBottom:12}}>
          {fams.size>0&&<span data-projecao-recorte style={{color:C.accent}}>Números e lista só de: {[...fams].join(", ")}. </span>}
          {sel.aproximados>0&&<span data-projecao-aprox>{sel.aproximados} dos que vencem estão fora da régua do contrato (o <b style={{color:C.textMuted}}>G</b> da tabela): a hora deles sai do prazo do GEOCALL e é aproximada. </span>}
          {p.semPrazo>0&&<span>{p.semPrazo} serviço(s) sem prazo nenhum ficaram fora da conta. </span>}
          {filtrado&&<span style={{color:C.amber}}>A tela está com filtro (data de entrada ou serviço desmarcado): a projeção vale só para o que está aparecendo. </span>}
        </div>

        {porFamilia.length>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12,alignItems:"center"}}>
          <button data-fam="" onClick={()=>setFams(new Set())} style={chip(!fams.size)}>Todas as famílias</button>
          {porFamilia.map(f=>{const on=fams.has(f.nome);
            return <button key={f.nome} data-fam={f.nome} data-on={on?"1":"0"} onClick={()=>trocaFam(f.nome)}
              title={`${f.nome}: ${f.ja+f.vencem} estarão fora — ${f.ja} já estão, ${f.vencem} vencem até lá. Clique para ${on?"tirar":"somar"}; dá para marcar várias.`}
              style={chip(on)}>
              {on?"✓ ":""}{f.nome} <span style={{...numStyle,color:C.red,fontWeight:700,marginLeft:4}}>{f.ja+f.vencem}</span>
              {f.vencem>0&&<span style={{...numStyle,color:C.amber,marginLeft:6}}>+{f.vencem}</span>}</button>;})}
          <span style={{fontSize:11,color:C.textDim,marginLeft:4}}>
            marque quantas quiser · <b style={{color:C.red}}>N</b> estarão fora · <b style={{color:C.amber}}>+N</b> deles vencem até lá</span>
        </div>}

        {lista.length===0
          ? <div data-projecao-vazio style={{fontSize:13,color:C.textDim,padding:"18px 0"}}>Nenhum serviço fora do prazo nessa data e hora.</div>
          : <table data-projecao-lista style={{width:"100%",borderCollapse:"collapse"}}>
              <thead><tr>
                <th style={th}>Vence em</th><th style={th}>Situação</th><th style={th}>OS</th><th style={th}>Serviço</th><th style={th}>Família</th>
                <th style={th}>Endereço</th><th style={th}>Bairro</th><th style={th}>Unidade</th>
              </tr></thead>
              <tbody>{lista.map((x,i)=>{const ja=jaFora(x);
                return <tr key={i} data-linha={ja?"ja":"vence"}>
                  <td style={{...td,...numStyle,fontWeight:700,whiteSpace:"nowrap",color:ja?C.red:C.amber}}>
                    {dataHoraBR(x.viraMs)}
                    {x.regua==="IDG"
                      ? <span style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super",letterSpacing:0.3}}>IDG</span>
                      : <span title="Fora da régua do contrato: hora calculada pelo prazo do GEOCALL, aproximada" style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super"}}>G</span>}
                  </td>
                  <td style={{...td,fontWeight:600,whiteSpace:"nowrap",color:ja?C.red:C.amber}}>{ja?"já fora":"vence até lá"}</td>
                  <td style={{...td,...numStyle,fontWeight:600,color:C.accent,whiteSpace:"nowrap"}}>{x.r["Número OS"]}</td>
                  <td style={{...td,maxWidth:230,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={x.r["TSS"]}>{x.r["TSS"]}</td>
                  <td style={{...td,color:C.textMuted,whiteSpace:"nowrap"}}>{x.r["Família"]}</td>
                  <td style={td}>{enderecoDe(x.r)}</td>
                  <td style={{...td,color:C.textMuted}}>{x.r["Bairro"]}</td>
                  <td style={{...td,color:C.textMuted,whiteSpace:"nowrap"}}>{unidadeDe(x.r)}</td>
                </tr>;})}</tbody>
            </table>}
      </div>
    </div>
  </div>;
}

/* ══════════════════════════════════════════════════════════
   O ALERTA "VENCE HOJE E NINGUÉM SAIU COM ELE"      (28/12/2026)
   (Bryan: "gostei das ideias 2, 3 e 4, pode aplicar elas".)

   Uma faixa em cima do painel da Pendente, e a lista ao clicar. A
   conta é do src/alertaPrazo.js; aqui é só ler o Resumo do Dia
   (`em_rua` de hoje) e desenhar.

   · O resumo é relido quando a carteira muda (`updatedAt`) e de 10 em
     10 minutos; a conta é refeita a cada minuto, porque o prazo anda.
   · Falha ao ler o resumo NÃO vira "ninguém saiu": a faixa diz que não
     conseguiu ler. Resumo vazio também não acusa ninguém (ver o
     arquivo da conta).
   · Só no polo: o `em_rua` não tem a regional. */
export function AlertaPrazo({rows,updatedAt,unidadeLabel}){
  const [emRua,setEmRua]=useState(null);
  const [falha,setFalha]=useState(false);
  const [agora,setAgora]=useState(()=>Date.now());
  const [aberto,setAberto]=useState(false);
  useEffect(()=>{let vivo=true;
    const ler=async()=>{ try{ const d=await lerEmRuaDeHoje(); if(vivo){setEmRua(d);setFalha(false);} }catch{ if(vivo) setFalha(true); } };
    ler(); const id=setInterval(ler,10*60000);
    return()=>{vivo=false;clearInterval(id);};
  },[updatedAt]);
  useEffect(()=>{const id=setInterval(()=>setAgora(Date.now()),60000);return()=>clearInterval(id);},[]);
  useEffect(()=>{if(!aberto)return;const esc=e=>{if(e.key==="Escape")setAberto(false);};
    window.addEventListener("keydown",esc);return()=>window.removeEventListener("keydown",esc);},[aberto]);

  const al=useMemo(()=>{
    const gravada=Date.parse(updatedAt||"");
    return alertaDeHoje({rows,emRua,agoraMs:agora,
      ctx:{regua:REGUA_ISAP,norm,dataBR,gravadaMs:Number.isFinite(gravada)?gravada:agora},
      tagsDe:r=>{const n=acharNota(r["Número OS"],r["TSS"]);return n?[...(n.tags||[]),...(n.herdadas||[])]:[];}});
  },[rows,emRua,agora,updatedAt]);

  const n=al.vencem.length;
  const hora=ms=>dataHoraBR(ms).slice(11);
  const sabe=al.estado==="ok"&&!falha;
  const sem=sabe?al.semEquipe.length:null;
  const grave=sabe&&sem>0;
  const cor=grave?C.red:C.amber;
  // Pisca quando o número dos sem equipe SOBE (e na primeira vez que aparece).
  const semAntes=useRef(0); const [pisca,setPisca]=useState(0);
  useEffect(()=>{ if((sem||0)>semAntes.current) setPisca(p=>p+1); semAntes.current=sem||0; },[sem]);
  const [min,setMin]=useState(()=>{try{return localStorage.getItem("prazo-min-v1")==="1";}catch{return false;}});
  const trocarMin=v=>{setMin(v);try{localStorage.setItem("prazo-min-v1",v?"1":"0");}catch{}};
  // Nada vence hoje, ou todos os que vencem estão com equipe: não há o que avisar.
  if(!n||(sabe&&!sem)) return null;
  const porque=falha?"Não consegui ler o Resumo do Dia: não sei quais estão com equipe."
    :al.estado==="lendo"?"Lendo quem saiu com equipe…"
    :al.estado==="cedo"?"O resumo de quem saiu com equipe chega às 08:30."
    :"O Resumo do Dia de hoje não chegou: não sei quais estão com equipe.";

  const lista=sabe?[...al.semEquipe,...al.comEquipe]:al.vencem;
  const unidadeDe=r=>UNITS.find(u=>u.atc===Number(r["ATC"]))?.label||String(r["ATC"]||"");
  const enderecoDe=r=>`${String(r["Endereço"]||"").trim()}, ${r["Número"]??""}${r["Complemento"]?" - "+String(r["Complemento"]).trim():""}`;
  // O nome que vai na coluna Equipe. A admitida sem nome conhecido não ganha nome inventado.
  const equipeTxt=x=>textoDaEquipe(x,sabe);
  // A linha miúda embaixo: por que está com equipe, ou com quem a OS saiu.
  const notaDe=notaDaEquipe;
  const baixar=async()=>{
    const XLSX=await lerXLSX();
    const linhas=lista.map(x=>({"Vence às":dataHoraBR(x.viraMs),"Equipe":equipeTxt(x),"Situação no GEOCALL":x.situacao,"Observação":notaDe(x),"Impedimento":x.travas.join(", "),
      "OS":x.r["Número OS"],"Serviço":x.r["TSS"],"Família":x.r["Família"],"Endereço":enderecoDe(x.r),"Bairro":x.r["Bairro"],
      "Município":x.r["Município"],"Unidade":unidadeDe(x.r),"Prazo de":x.regua==="IDG"?"contrato":"GEOCALL (hora aproximada)","Falta agora":x.r["Tempo Residual"]}));
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(linhas),"Vencem hoje");
    XLSX.writeFile(wb,`vencem_hoje_${fmtISO(new Date())}.xlsx`);
  };
  const td={padding:"7px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12};
  const th={padding:"6px 10px",fontSize:11,fontWeight:600,color:C.textDim,textAlign:"left",borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};

  /* A JANELINHA, no molde da das vistorias (Bryan, 28/12/2026: "quero esse
     alerta do jeito que são os alertas de vistoria, no estilo janela de
     MSN, com coloração vermelha, uma janela acima ou ao lado da de
     vistorias"). Quem a põe no canto é o `data-avisos-canto` do App, que
     empilha as duas; a lista abre por um portal, fora dessa pilha. */
  const base={position:"relative",pointerEvents:"auto",cursor:"pointer",background:C.card,border:"1px solid "+cor,
    boxShadow:"0 8px 24px rgba(0,0,0,0.45)",color:C.text,fontFamily:FONTE_UI,animation:"vazEntra .35s ease, prazoPisca 1.4s ease-in-out "+(grave&&pisca?3:0)};
  const janela=min
    ?<button key={"m"+pisca} data-alerta-min="1" onClick={()=>trocarMin(false)} title="Mostrar o aviso dos que vencem hoje"
        style={{...base,display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:999}}>
        <span style={{fontSize:14}}>⏰</span>
        <span style={{...numStyle,fontSize:15,fontWeight:800,color:cor}}>{grave?sem:n}</span>
      </button>
    :<div key={pisca} data-alerta-prazo={al.estado} data-alerta-sem={sem??""} onClick={()=>setAberto(true)} role="button"
        title="Serviços que estão no prazo agora e vencem até as 23:59 de hoje. Clique para ver a lista."
        style={{...base,width:300,maxWidth:"calc(100vw - 32px)",textAlign:"left",borderRadius:8,overflow:"hidden"}}>
        <div style={{display:"flex",alignItems:"center",gap:8,padding:"8px 12px",background:grave?C.redBg:C.amberBg,borderBottom:"1px solid "+C.border}}>
          <span style={{fontSize:16}}>⏰</span>
          <span style={{fontSize:13,fontWeight:800,color:cor,flex:1}}>Vencem hoje</span>
          <span style={{fontSize:11,color:C.textMuted}}>ver ›</span>
          <button data-alerta-minimizar="1" onClick={e=>{e.stopPropagation();trocarMin(true);}} title="Minimizar o aviso"
            style={{width:24,height:22,lineHeight:1,padding:0,borderRadius:5,border:"1px solid "+C.border,background:C.card,color:C.text,fontSize:15,fontWeight:800,cursor:"pointer",fontFamily:FONTE_UI}}>–</button>
        </div>
        <div style={{padding:"10px 12px",display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap"}}>
          <span style={{...numStyle,fontSize:26,fontWeight:800,color:cor,lineHeight:1}}>{grave?sem:n}</span>
          <span style={{fontSize:13,color:C.text,fontWeight:600}}>{grave?"sem equipe":n===1?"serviço vence hoje":"serviços vencem hoje"}</span>
          <span style={{fontSize:12,color:C.textMuted,width:"100%",lineHeight:1.4}}>
            {grave?<>o primeiro às <b style={{color:C.red}}>{hora(al.semEquipe[0].viraMs)}</b>
                {al.travados>0&&<> · {al.travados} com impedimento</>}
                {al.comEquipe.length>0&&<> · {al.comEquipe.length===1?"outro 1":`outros ${al.comEquipe.length}`} com equipe</>}</>
              :porque}
          </span>
        </div>
      </div>;

  return <>
    {janela}
    {aberto&&createPortal(<div onClick={()=>setAberto(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
      <div data-alerta-lista onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${A(cor,"44")}`,width:"100%",maxWidth:1180,maxHeight:"90vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease",fontFamily:FONTE_UI,color:C.text}}>
        <div style={{padding:"14px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexShrink:0}}>
          <div>
            <div style={{fontSize:16,fontWeight:700}}>Vencem hoje <span style={{fontSize:12,fontWeight:600,color:C.accent,marginLeft:6}}>{unidadeLabel}</span></div>
            <div style={{fontSize:12,color:C.textDim,marginTop:2}}>Estão no prazo agora e viram fora do prazo até as 23:59 de hoje, se ninguém executar. "Com equipe" é quem saiu no Resumo do Dia das 08:30 ou já foi admitido por uma equipe no GEOCALL (pela carteira, relida de hora em hora). Serviço entregue a uma equipe depois das 08:30 e ainda não admitido aparece como sem equipe.</div>
          </div>
          <div style={{display:"flex",gap:8,flexShrink:0}}>
            <button data-alerta-planilha onClick={baixar} style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",border:`1px solid ${A(C.green,"66")}`,background:"transparent",color:C.green,whiteSpace:"nowrap"}}>⤓ Planilha ({lista.length})</button>
            <button onClick={()=>setAberto(false)} style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>✕ Fechar</button>
          </div>
        </div>
        <div style={{overflowY:"auto",padding:"14px 20px"}}>
          {!sabe&&<div data-alerta-nao-sei style={{fontSize:13,color:C.amber,marginBottom:12}}>{falha?"Não consegui ler o Resumo do Dia.":al.estado==="cedo"?"O Resumo do Dia sai às 08:30.":al.estado==="lendo"?"Lendo o Resumo do Dia…":"O Resumo do Dia de hoje não chegou."} A lista abaixo é a de todos os que vencem hoje, sem dizer quem está com equipe.</div>}
          {sabe&&al.aproximados>0&&<div style={{fontSize:11.5,color:C.textDim,marginBottom:10}}>{al.aproximados} dos sem equipe estão fora da régua do contrato (o <b style={{color:C.textMuted}}>G</b>): a hora deles sai do prazo do GEOCALL e é aproximada.</div>}
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr><th style={th}>Vence às</th><th style={th}>Equipe</th><th style={th}>Situação</th><th style={th}>OS</th><th style={th}>Serviço</th><th style={th}>Endereço</th><th style={th}>Bairro</th><th style={th}>Unidade</th><th style={th}>Etiquetas</th></tr></thead>
            <tbody>{lista.map((x,i)=>{const solto=sabe&&!x.com, nota=notaDe(x), certo=x.com&&(sabe||x.admitida);
              return <tr key={i} data-linha-alerta={certo?"com":!sabe?"nao-sei":"sem"}>
                <td style={{...td,...numStyle,fontWeight:700,whiteSpace:"nowrap",color:solto?C.red:C.amber}}>{hora(x.viraMs)}
                  {x.regua!=="IDG"&&<span title="Fora da régua do contrato: hora calculada pelo prazo do GEOCALL, aproximada" style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super"}}>G</span>}</td>
                <td style={{...td,fontWeight:700,color:certo?C.green:!sabe?C.textDim:C.red}}><span style={{whiteSpace:"nowrap"}}>{equipeTxt(x)}</span>
                  {nota&&<div data-alerta-nota style={{fontSize:10.5,fontWeight:500,color:C.textDim,marginTop:2,lineHeight:1.35}}>{nota}</div>}</td>
                <td data-alerta-situacao style={{...td,color:x.admitida?C.green:C.textMuted,whiteSpace:"nowrap"}}>{x.situacao}</td>
                <td style={{...td,...numStyle,fontWeight:600,color:C.accent,whiteSpace:"nowrap"}}>{x.r["Número OS"]}</td>
                <td style={{...td,maxWidth:230,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={x.r["TSS"]}>{x.r["TSS"]}</td>
                <td style={td}>{enderecoDe(x.r)}</td>
                <td style={{...td,color:C.textMuted}}>{x.r["Bairro"]}</td>
                <td style={{...td,color:C.textMuted,whiteSpace:"nowrap"}}>{unidadeDe(x.r)}</td>
                <td style={{...td,color:C.amber,fontWeight:600,whiteSpace:"nowrap"}}>{x.travas.join(", ")}</td>
              </tr>;})}</tbody>
          </table>
        </div>
      </div>
    </div>,document.body)}
  </>;
}

export function GasAlertModal({alerts,onIgnore,onClose}){
  const [sortCol,setSortCol]=useState("matched");
  const [sortAsc,setSortAsc]=useState(true);
  const toggleSort=(col)=>{if(sortCol===col)setSortAsc(!sortAsc);else{setSortCol(col);setSortAsc(true);}};

  const sorted = useMemo(()=>{
    return [...alerts].sort((a,b)=>{
      let va=a[sortCol]||"",vb=b[sortCol]||"";
      if(typeof va==="string"){va=va.toLowerCase();vb=vb.toLowerCase();}
      const cmp=va<vb?-1:va>vb?1:0;
      return sortAsc?cmp:-cmp;
    });
  },[alerts,sortCol,sortAsc]);

  const byStreet = useMemo(()=>{
    const m={};alerts.forEach(a=>{if(!m[a.matched])m[a.matched]=0;m[a.matched]++;});
    return Object.entries(m).sort((a,b)=>b[1]-a[1]);
  },[alerts]);

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid rgba(245,158,11,0.3)`,width:"100%",maxWidth:1100,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:22}}>🔥</span>
          <div>
            <div style={{fontSize:16,fontWeight:700,color:C.amber}}>Rede de Gás — Alerta Comgás</div>
            <div style={{fontSize:12,color:C.textDim,marginTop:2}}>{alerts.length} OS em ruas com tubulação de gás</div>
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>

      {/* Resumo por rua */}
      <div style={{padding:"10px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",gap:6,flexWrap:"wrap",background:C.cardAlt}}>
        {byStreet.map(([street,count])=>(
          <span key={street} style={{fontSize:10,padding:"3px 8px",borderRadius:6,background:C.amberBg,color:C.amber,border:"1px solid rgba(245,158,11,0.25)",fontWeight:600}}>
            {street}: {count}
          </span>
        ))}
      </div>

      <div style={{overflowY:"auto",flex:1}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
            {[{key:"numOS",label:"Nº OS"},{key:"matched",label:"Rua com Gás"},{key:"familia",label:"Família"},{key:"tss",label:"TSS"},{key:"fullAddr",label:"Endereço"}].map(col=>
              <th key={col.key} onClick={()=>toggleSort(col.key)} style={{padding:"10px 12px",textAlign:"left",fontSize:11,fontWeight:700,color:sortCol===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,cursor:"pointer",userSelect:"none"}}>{col.label}{sortCol===col.key?(sortAsc?" ↑":" ↓"):""}</th>
            )}
            <th style={{padding:"10px 12px",textAlign:"center",fontSize:11,fontWeight:700,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>Ações</th>
          </tr></thead>
          <tbody>{sorted.map((a,i)=>(
            <tr key={a.numOS} style={{background:i%2?C.cardAlt:"transparent",borderLeft:`3px solid ${C.amber}`}} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,fontWeight:600,color:C.accent,fontVariantNumeric:"tabular-nums"}}>{a.numOS}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`}}>
                <span style={{fontSize:11,padding:"2px 8px",borderRadius:6,background:C.amberBg,color:C.amber,border:"1px solid rgba(245,158,11,0.25)",fontWeight:600}}>{a.matched}</span>
              </td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,fontWeight:600}}>{a.familia}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{a.tss}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,whiteSpace:"nowrap"}}>{a.fullAddr}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,textAlign:"center",whiteSpace:"nowrap"}}>
                <div style={{display:"flex",gap:4,justifyContent:"center"}}>
                  <button onClick={()=>openComgas(a.searchAddr)}
                    style={{fontSize:10,color:"#fff",fontWeight:600,padding:"4px 10px",borderRadius:6,background:"linear-gradient(135deg,#f59e0b,#d97706)",border:"none",cursor:"pointer"}}>
                    🔥 Comgás
                  </button>
                  <button onClick={()=>onIgnore(a.numOS)}
                    style={{fontSize:10,color:C.textDim,fontWeight:600,padding:"4px 8px",borderRadius:6,background:"transparent",border:`1px solid ${C.border}`,cursor:"pointer"}}>
                    Ignorar
                  </button>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  </div>;
}
