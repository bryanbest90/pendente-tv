/* ════════════════════════════════════════════════════════════
   Notas.jsx — as janelas de observação (nota) e a lista de notas.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useMemo, useEffect } from "react";
import { tempo } from "../prazo.js";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import { lerFotos as lerFotosVist, assinarFotos as assinarFotosVist } from "../vistoria.js";
import {
  fetch, numStyle, RAIO, C, A, tokenFresco, fmtDate, TAGS, corDaTag, Etiqueta, COR_NOTA,
  FUNDO_NOTA, NOTA_TAB, NOTA_REG, notaCache, nomesPrioridade, salvarNota, padronizarNota
} from "../nucleo.jsx";

async function apagarNota(numeroOS,tss,sess){
  const cab=sess?.access_token?authHeaders(await tokenFresco(sess)):HEADERS;
  const res=await fetch(SUPABASE_URL+`/rest/v1/${NOTA_TAB}?numero_os=eq.${encodeURIComponent(String(numeroOS).trim())}&tss=eq.${encodeURIComponent(String(tss).trim())}`,
    {method:"DELETE",headers:cab});
  if(!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  notaCache.delete(String(numeroOS).trim());
}

/* ── Modal de Notas ───────────────────────────────────────
   Todas as observacoes num lugar so: o que esta travado na
   carteira inteira, sem precisar abrir familia por familia.

   A nota vive enquanto o SERVICO (par OS+TSS) esta no pendente.
   Resolvida aquela TSS, a nota sai da lista junto — mesmo que a
   OS continue aberta em outra TSS, como o vazamento que vira
   reposicao. Ninguem precisa arrumar nada.

   O perigo dessa regra e confundir "OS resolvida" com "casamento
   falhou": nos dois casos a nota some do mesmo jeito, e no segundo
   e informacao perdida. Por isso o casamento compara so os DIGITOS
   do numero da OS — espaco sobrando e numero gravado como texto ja
   apareceram aqui, e nenhum dos dois pode decidir se a informacao
   chega em quem le.

   A linha continua na tabela os_nota, com endereco e tudo, caso um
   dia valha montar uma visao de historico.
   ───────────────────────────────────────────────────────── */
export function NotasModal({notas,rows,onClose,onEditar,filtroInicial}){
  const [filtro,setFiltro]=useState(filtroInicial||null);   // etiqueta escolhida, ou nenhuma
  // Casa pelos digitos: numero de OS ja apareceu com espaco sobrando
  // e ja veio como numero em vez de texto, e um espaco nao pode
  // decidir se a informacao chega ou nao em quem le.
  const soDigitos=v=>String(v??"").replace(/\D/g,"");
  const porOS=useMemo(()=>{
    const m=new Map();
    for(const r of rows||[]){
      const os=soDigitos(r["Número OS"]);
      if(!os) continue;
      if(!m.has(os)) m.set(os,[]);
      m.get(os).push(r);
    }
    return m;
  },[rows]);
  const lista=useMemo(()=>(notas||[]).map(n=>{
    // So o par exato: nota de TSS que ja saiu do pendente nao aparece,
    // mesmo que a OS continue aberta em outra TSS.
    const cands=porOS.get(soDigitos(n.numero_os))||[];
    const linha=cands.find(r=>String(r["TSS"]||"").trim()===String(n.tss).trim())||null;
    return {n,linha,outraTss:false};
  }).filter(x=>x.linha),[notas,porOS]);
  // Contagem por etiqueta, sobre o que esta na tela. E a resposta
  // para "o que esta travando a carteira" — que o texto livre
  // nunca deu.
  const porTag=useMemo(()=>{
    const m=new Map();
    for(const {n} of lista) for(const t of [...(n.tags||[]),...(n.herdadas||[])]) m.set(t,(m.get(t)||0)+1);
    return m;
  },[lista]);
  /* Sem filtro a lista é a das OBSERVAÇÕES, como sempre foi. Com uma
     etiqueta escolhida ela é a dos SERVIÇOS com aquela etiqueta, e aí
     entram os que só a herdaram da OS — é o que o número ao lado da
     etiqueta promete, e lista que não bate com o número é pior que
     não ter número. O cabeçalho já diz qual das duas está na tela. */
  const visiveis=useMemo(()=>filtro
    ?lista.filter(({n})=>(n.tags||[]).includes(filtro)||(n.herdadas||[]).includes(filtro))
    :lista.filter(({n})=>!n.soHerdada),[lista,filtro]);

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,width:"100%",maxWidth:1100,maxHeight:"82vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Observações</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            <span style={{color:COR_NOTA,fontWeight:700,...numStyle}}>{visiveis.length}</span> serviço{visiveis.length===1?"":"s"}
            {filtro?<> com a etiqueta <b style={{color:corDaTag(filtro)}}>{filtro}</b></>:" com observação"}
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>
      {porTag.size>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",padding:"11px 20px",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
        <span onClick={()=>setFiltro(null)}
          style={{cursor:"pointer",userSelect:"none",padding:"4px 11px",borderRadius:RAIO,fontSize:11,fontWeight:700,
            letterSpacing:"0.05em",color:filtro?C.textDim:C.text,
            border:`1px solid ${filtro?C.border:C.textDim}`}}>TODAS</span>
        {TAGS.filter(t=>porTag.get(t.id)).map(t=>{const on=filtro===t.id;
          return <span key={t.id} onClick={()=>setFiltro(on?null:t.id)}
            style={{cursor:"pointer",userSelect:"none",padding:"4px 11px",borderRadius:RAIO,fontSize:11,fontWeight:700,
              letterSpacing:"0.05em",display:"inline-flex",gap:6,alignItems:"center",
              color:on?t.cor:C.textDim,border:`1px solid ${on?t.cor:C.border}`,background:on?A(t.cor,"14"):"transparent"}}>
            {t.id}<span style={{...numStyle,color:on?t.cor:C.textDim}}>{porTag.get(t.id)}</span></span>;})}
      </div>}
      <div style={{overflowY:"auto",flex:1,padding:"10px 14px 16px"}}>
        {visiveis.length===0&&<div style={{padding:"28px 6px",textAlign:"center",color:C.textDim,fontSize:13}}>
          Nenhuma observação em OS do pendente de hoje. Abra uma família, clique no + ao lado de uma OS e escreva.
        </div>}
        {visiveis.map(({n,linha,outraTss})=>
            <div key={n.numero_os+"|"+n.tss}
              onClick={()=>onEditar({linha,nota:{...n,outraTss:outraTss?n.tss:null}})}
              style={{display:"flex",flexDirection:"column",gap:4,padding:"10px 12px",marginBottom:6,cursor:"pointer",
                background:FUNDO_NOTA,borderLeft:`3px solid ${COR_NOTA}`}}>
              <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"baseline",fontSize:12.5}}>
                <span style={{color:C.accent,fontWeight:600,...numStyle}}>{n.numero_os}</span>
                <span style={{color:C.textMuted}}>{n.tss}</span>
                {(()=>{
                  // O pendente e mais fresco, entao vem primeiro; o que
                  // a nota guardou e a reserva de quando a OS ja saiu.
                  const e=linha?[String(linha["Endereço"]||"").trim(),linha["Número"]].filter(x=>x!==""&&x!=null).join(", "):n.endereco;
                  const b=linha?linha["Bairro"]:n.bairro;
                  return e?<span style={{color:C.textDim}}>· {e}{b?" — "+b:""}</span>:null;
                })()}
                <span style={{color:tempo(linha["Tempo Residual"])==="fora"?C.red:C.green,fontWeight:600}}>{linha["Tempo Residual"]}</span>
                {linha.__regua==="IDG"&&<span style={{marginLeft:6,fontSize:10,color:C.textDim}}>
                  prazo do contrato: {linha.__prazoIsap} ({linha.__indicador})</span>}
                {outraTss&&<span style={{color:C.amber,fontSize:11}}>a OS está hoje como {String(linha["TSS"]||"").trim()}</span>}
              </div>
              <div style={{display:"flex",gap:9,flexWrap:"wrap",alignItems:"center"}}>
                {(n.tags||[]).map(t=><Etiqueta key={t} id={t} dia={t==="AGENDADO"?n.agendado_para:null} quem={t==="PRIORIDADE"?n.prioridade_por:null}/>)}
                {(n.herdadas||[]).map(t=><span key={t} title={`Etiqueta da OS ${n.numero_os} — marcada em outro serviço dela`} style={{opacity:.85}}><Etiqueta id={t}/></span>)}
                {n.nota&&<span style={{fontSize:13,color:C.text,lineHeight:1.45,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{n.nota}</span>}
                <span style={{fontSize:11,color:C.textDim}}>{n.soHerdada
                  ?<>| etiqueta da OS · sem observação neste serviço</>
                  :<>| {n.autor_nome||n.autor_email||"autor não registrado"} · {fmtDate(n.atualizado_em)}</>}</span>
              </div>
            </div>)}
      </div>
    </div>
  </div>;
}

/* AS FOTOS DA VISTORIA APARECEM NA OBSERVAÇÃO DO PENDENTE. (Bryan,
   24/12/2026: "mostrar também as fotos ao clicar".) Procura pela OS — o
   serviço da lista do robô vem sem acento e o da carteira com, e foto de
   vistoria só existe em vazamento. Sem a tabela, sem foto ou na vista de
   uma regional não desenha nada: é um extra, não pode travar a nota. */
export function FotosDaVistoria({os}){
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  useEffect(()=>{
    let vivo=true;
    if(!os||NOTA_REG) return;
    (async()=>{ try{
      const fs=await lerFotosVist([os]); if(!vivo||!fs.length) return;
      const m=await assinarFotosVist(fs.map(f=>f.caminho)); if(vivo){ setFotos(fs); setUrls(m); }
    }catch{ /* sem o sql/vistoria.sql no banco: fica sem as fotos */ } })();
    return ()=>{ vivo=false; };
  },[os]);
  if(!fotos.length) return null;
  const quem=[...new Set(fotos.map(f=>f.enviado_nome).filter(Boolean))].join(", ");
  return (
    <div data-fotos-vistoria>
      <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>Fotos da vistoria ({fotos.length}){quem?" — "+quem:""} · clique para abrir</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(84px,1fr))",gap:7}}>
        {fotos.map(f=><a key={f.id} href={urls[f.caminho]} target="_blank" rel="noreferrer" style={{aspectRatio:"1",display:"block",background:C.cardAlt,borderRadius:6,overflow:"hidden",border:"1px solid "+C.border}}>
          {urls[f.caminho]&&<img src={urls[f.caminho]} alt="foto da vistoria" style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/>}
        </a>)}
      </div>
    </div>
  );
}
export function NotaModal({linha,nota,sess,onClose,onSalvou}){
  const os=String(linha["Número OS"]||"").trim();
  const tss=String(linha["TSS"]||"").trim();
  const [txt,setTxt]=useState(nota?.nota||"");
  const [tags,setTags]=useState(nota?.tags||[]);
  const [dia,setDia]=useState(nota?.agendado_para?String(nota.agendado_para).slice(0,10):"");
  const [quem,setQuem]=useState(nota?.prioridade_por||"");
  const [nomes,setNomes]=useState([]);
  const [salvando,setSalvando]=useState(false);
  const [erro,setErro]=useState("");
  const marcar=id=>setTags(t=>t.includes(id)?t.filter(x=>x!==id):[...t,id]);
  const precisaData=tags.includes("AGENDADO")&&!dia;
  const precisaQuem=tags.includes("PRIORIDADE")&&!quem.trim();
  // Carrega os nomes já usados só quando a etiqueta é marcada.
  useEffect(()=>{if(tags.includes("PRIORIDADE")&&!nomes.length) nomesPrioridade().then(setNomes);},[tags,nomes.length]);
  const vazia=!txt.trim()&&tags.length===0;
  const gravar=async(apagar)=>{
    setSalvando(true);setErro("");
    try{
      if(apagar) await apagarNota(os,nota.outraTss||tss,sess);
      else await salvarNota(os,tss,padronizarNota(txt),sess,linha,tags,dia,quem);
      onSalvou();
    }catch(e){setErro(String(e.message||e));setSalvando(false);}
  };
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,width:"100%",maxWidth:540,padding:20,display:"flex",flexDirection:"column",gap:13}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>{nota?"Editar observação":"Adicionar observação"}</div>
        <div style={{fontSize:12.5,color:C.textMuted,marginTop:4}}>OS {os} · {tss}</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:2}}>{String(linha["Endereço"]||"").trim()}, {linha["Número"]}{linha["Bairro"]?" — "+linha["Bairro"]:""}</div>
      </div>
      <FotosDaVistoria os={os}/>
      <div style={{fontSize:12,color:C.textDim,lineHeight:1.55,background:C.cardAlt,padding:"9px 12px",borderRadius:8,border:`1px solid ${C.border}`}}>
        Escreva o que a próxima pessoa precisa saber para não perder viagem.
        Ex.: <i>precisa de laje pronta antes de nivelar o PV — obra do cliente</i>.
      </div>
      <div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>Etiquetas — o que classifica esta OS</div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          {TAGS.map(t=>{const on=tags.includes(t.id);
            return <span key={t.id} onClick={()=>marcar(t.id)}
              style={{cursor:"pointer",userSelect:"none",padding:"5px 11px",borderRadius:RAIO,
                fontSize:11.5,fontWeight:700,letterSpacing:"0.05em",transition:"all 0.12s",
                color:on?t.cor:C.textDim,border:`1px solid ${on?t.cor:C.border}`,
                background:on?A(t.cor,"14"):"transparent"}}>{t.id}</span>;})}
        </div>
        {tags.includes("AGENDADO")&&<div style={{marginTop:9,display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
          <span style={{fontSize:12,color:C.textMuted}}>Agendado para</span>
          <input type="date" value={dia} onChange={e=>setDia(e.target.value)}
            style={{padding:"7px 10px",borderRadius:RAIO,border:`1px solid ${precisaData?C.redBorder:C.border}`,
              background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",colorScheme:"var(--c-scheme)"}}/>
          {precisaData&&<span style={{fontSize:11.5,color:C.red}}>AGENDADO sem data não diz nada — escolha o dia</span>}
        </div>}
        {/* PRIORIDADE sem dono é pressão sem responsável: daqui a um mês
            ninguém lembra quem mandou furar a fila. Por isso o nome é
            obrigatório, e sempre gravado em caixa alta. */}
        {tags.includes("PRIORIDADE")&&<div style={{marginTop:9}}>
          <div style={{display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
            <span style={{fontSize:12,color:C.textMuted}}>Quem pediu</span>
            <input value={quem} onChange={e=>setQuem(e.target.value.toUpperCase())}
              placeholder="NOME DE QUEM PASSOU A PRIORIDADE" maxLength={60}
              style={{flex:1,minWidth:200,padding:"7px 10px",borderRadius:RAIO,
                border:`1px solid ${precisaQuem?C.redBorder:C.border}`,background:C.cardAlt,
                color:C.text,fontSize:13,fontFamily:"inherit",textTransform:"uppercase"}}/>
          </div>
          {nomes.length>0&&<div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:7}}>
            {nomes.filter(n=>!quem.trim()||n.includes(quem.trim())).slice(0,8).map(n=>
              <span key={n} onClick={()=>setQuem(n)} style={{cursor:"pointer",userSelect:"none",
                padding:"2px 8px",borderRadius:RAIO,fontSize:11,color:C.textDim,
                border:`1px solid ${C.border}`}}>{n}</span>)}
          </div>}
          {precisaQuem&&<div style={{fontSize:11.5,color:C.red,marginTop:6}}>
            PRIORIDADE sem nome não se cobra de ninguém — escreva quem pediu</div>}
        </div>}
      </div>
      <textarea value={txt} onChange={e=>setTxt(e.target.value)} rows={3}
        placeholder="Detalhe que a etiqueta não cobre: com quem falar, o que falta…"
        style={{width:"100%",padding:"10px 12px",borderRadius:8,border:`1px solid ${C.border}`,
          background:C.cardAlt,color:C.text,fontSize:13.5,fontFamily:"inherit",resize:"vertical",boxSizing:"border-box"}}/>
      {nota&&<div style={{fontSize:11.5,color:C.textDim}}>
        Última alteração por {nota.autor_nome||nota.autor_email||"alguém"} em {fmtDate(nota.atualizado_em)}
      </div>}
      {erro&&<div style={{fontSize:12,color:C.red,background:C.redBg,padding:"9px 12px",borderRadius:8,border:`1px solid ${C.redBorder}`,wordBreak:"break-word"}}>{erro}</div>}
      <div style={{display:"flex",gap:10,justifyContent:"flex-end",alignItems:"center"}}>
        {nota&&<button onClick={()=>gravar(true)} disabled={salvando}
          style={{marginRight:"auto",padding:"9px 14px",borderRadius:8,border:`1px solid ${C.redBorder}`,background:"transparent",color:C.red,fontSize:12.5,cursor:"pointer"}}>Apagar</button>}
        <button onClick={onClose} style={{padding:"9px 16px",borderRadius:8,border:`1px solid ${C.border}`,background:"transparent",color:C.textDim,fontSize:13,cursor:"pointer"}}>Cancelar</button>
        {(()=>{const ok=!vazia&&!precisaData&&!precisaQuem&&!salvando;
          return <button onClick={()=>gravar(false)} disabled={!ok}
            style={{padding:"9px 18px",borderRadius:RAIO,border:"none",fontSize:13,fontWeight:700,
              background:ok?C.accent:C.border,color:ok?"#0b1220":C.textDim,
              cursor:ok?"pointer":"default"}}>{salvando?"Salvando...":"Salvar"}</button>;})()}
      </div>
    </div>
  </div>;
}
