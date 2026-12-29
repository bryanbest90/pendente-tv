/* ════════════════════════════════════════════════════════════
   Reincidencias.jsx — a aba Reincidências (as ruas).
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useCallback, useMemo, useEffect } from "react";
import { SUPABASE_URL, authHeaders } from "../supabase.js";
import { pacoteValido, prepararPacote, montarRanking, ordenarRanking, detalheDaRua, gerarPlanilhaReincidencias, mesesAntes, dataBR as diaReinc, mesBR as mesReinc, GRUPOS as GRUPOS_REINC, DESFECHOS as DESFECHOS_REINC, JANELA_TRECHO } from "../reincidencias.js";
import SETORES_VIZINHOS from "../data/setoresVizinhos.json";
import { htmlDossieDaRua } from "../dossieRua.js";
import { fetch, FONTE_UI, numStyle, UNITS, norm, C, A, tokenFresco } from "../nucleo.jsx";



/* ══════════════════════════════════════════════════════════
   A ABA REINCIDÊNCIAS
   "preciso de uma aba que vamos chamar de reincidências... ruas que
    já tiveram muitas reclamações de vazamento de água, ou de esgoto,
    o intuito é mostrar para Sabesp que nesses lugares, compensa trocar
    a rede, porque fazer reparo não está compensando"
                                              (Bryan, 16/12/2026)

   UMA LEITURA, E O RESTO É CONTA NA TELA. O banco entrega um pacote
   pronto (sql/reincidencias.sql, refeito pelo robô de execuções a
   cada rodada); filtro, período, ordem e a rua aberta saem dele, no
   src/reincidencias.js. Trocar de "tudo" para "6 meses" não pergunta
   nada ao banco.

   A LEITURA É FEITA AQUI, e não no reincidencias.js, de propósito: o
   `fetch` do topo deste arquivo dá a segunda chance quando o banco
   demora, e ele só vale dentro deste arquivo.

   O PACOTE DIZ DE QUANDO É, e a tela fica âmbar quando ele passa de
   dois dias: quem o refaz é o robô, e pacote velho com cara de novo é
   o defeito que este projeto mais repetiu. */
async function fetchReincidencias(tok){
  let res;
  try{ res=await fetch(SUPABASE_URL+"/rest/v1/rpc/reincidencias_dados",{headers:authHeaders(tok)}); }
  catch(e){ return {ok:false,motivo:"conexao"}; }
  if(!res.ok){
    const txt=await res.text().catch(()=>"");
    if(res.status===404||/PGRST202/.test(txt)) return {ok:false,motivo:"ausente"};
    if(res.status===401||/JWT|PGRST301/.test(txt)) return {ok:false,motivo:"sessao"};
    if(/57014|PGRST003/.test(txt)||res.status>=502) return {ok:false,motivo:"demora"};
    return {ok:false,motivo:"outro",detalhe:res.status+" "+txt.slice(0,160)};
  }
  const p=await res.json().catch(()=>null);
  if(p&&p.vazio) return {ok:false,motivo:"vazio"};
  if(!pacoteValido(p)) return {ok:false,motivo:"semAcesso"};
  return {ok:true,pac:prepararPacote(p,SETORES_VIZINHOS)};
}
const FRASE_REINC={
  conexao:"Não consegui falar com o banco. Confira a internet e tente de novo.",
  ausente:"A aba ainda não foi ligada no banco: falta rodar o sql/reincidencias.sql no SQL Editor do Supabase.",
  sessao:"A sessão venceu. Saia e entre de novo.",
  demora:"O banco demorou para responder. Tente de novo — não há nada quebrado.",
  vazio:"O banco ainda não montou o pacote das reincidências. Ele é feito ao rodar o sql/reincidencias.sql e refeito pelo robô de execuções.",
  semAcesso:"Esta conta não tem a caixinha Reincidências marcada (aba Admin).",
};

export function ReincidenciasView({sess}){
  const nova=useCallback(()=>tokenFresco(sess),[sess]);
  const [est,setEst]=useState({carregando:true});
  const [grupo,setGrupo]=useState("T");          // T, A (água), E (esgoto)
  const [meses,setMeses]=useState(0);            // 0 = tudo
  const [atc,setAtc]=useState(null);
  const [busca,setBusca]=useState("");
  const [ord,setOrd]=useState({col:"pedidos",desc:true});
  const [mostrar,setMostrar]=useState(100);
  const [aberta,setAberta]=useState(null);       // a chave da rua aberta
  const [baixando,setBaixando]=useState(false);
  const [erroPlan,setErroPlan]=useState(null);

  const ler=useCallback(async()=>{
    setEst(e=>({...e,carregando:true}));
    const t=await nova();
    const r=await fetchReincidencias(t);
    setEst(r.ok?{pac:r.pac}:{falha:r});
  },[nova]);
  useEffect(()=>{ler();},[ler]);

  const pac=est.pac;
  const filtro=useMemo(()=>({grupo,atc,desde:pac&&meses?mesesAntes(pac.exec_ate||pac.ate,meses):0}),[grupo,atc,meses,pac]);
  const rank=useMemo(()=>pac?montarRanking(pac,filtro):null,[pac,filtro]);
  const lista=useMemo(()=>{
    if(!rank) return [];
    const q=norm(busca).trim();
    const l=q?rank.linhas.filter(r=>r.nome.includes(q)||norm(r.bairro).includes(q)):rank.linhas;
    return ordenarRanking(l,ord.col,ord.desc);
  },[rank,busca,ord]);
  useEffect(()=>{setMostrar(100);},[grupo,meses,atc,busca,ord]);

  if(est.carregando&&!pac) return <div data-reinc-carregando style={{padding:"40px 0",color:C.textDim,fontSize:13}}>Lendo as reincidências…</div>;
  if(est.falha) return <div data-reinc-falha={est.falha.motivo} style={{padding:"16px 18px",borderRadius:12,border:`1px solid ${A(C.amber,"55")}`,background:C.amberBg,color:C.amber,fontSize:13,lineHeight:1.55}}>
    {FRASE_REINC[est.falha.motivo]||("O banco respondeu com um erro que eu não conheço: "+(est.falha.detalhe||""))}
    {["conexao","demora","outro"].includes(est.falha.motivo)&&<button onClick={ler} style={{marginLeft:12,padding:"4px 12px",borderRadius:7,fontSize:12,fontWeight:700,cursor:"pointer",border:`1px solid ${A(C.amber,"66")}`,background:"transparent",color:C.amber}}>Tentar de novo</button>}
  </div>;

  const t=rank.totais;
  const geradoMs=Date.parse(pac.gerado_em||"")||0;
  const velho=geradoMs&&Date.now()-geradoMs>48*3600000;
  const rotuloFiltro=[grupo==="A"?"só água":grupo==="E"?"só esgoto":"água e esgoto",
    meses?`pedidos dos últimos ${meses} meses (desde ${diaReinc(filtro.desde)})`:"todo o período",
    atc?UNITS.find(u=>u.atc===atc)?.label:null,busca.trim()?`busca “${busca.trim()}”`:null].filter(Boolean).join(" · ");

  const baixar=async()=>{
    if(baixando||!lista.length) return;
    setBaixando(true); setErroPlan(null);
    try{
      const blob=await gerarPlanilhaReincidencias(pac,lista,filtro,rotuloFiltro);
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob); a.download=`reincidencias_${new Date().toISOString().slice(0,10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
    }catch(e){ setErroPlan("Não consegui montar a planilha: "+(e?.message||e)); }
    setBaixando(false);
  };

  const chip=on=>({fontSize:12,fontWeight:on?700:600,cursor:"pointer",padding:"5px 11px",borderRadius:7,
    border:`1px solid ${on?A(C.accent,"77"):C.border}`,background:on?C.accentBg:"transparent",color:on?C.accent:C.text,whiteSpace:"nowrap"});
  const grupoDe=(rot,itens)=><div style={{display:"flex",alignItems:"center",gap:5,flexWrap:"wrap"}}>
    <span style={{fontSize:11,color:C.textDim,fontWeight:600,marginRight:2}}>{rot}</span>{itens}</div>;
  const cartao=(rotulo,n,cor,sub,attr)=><div {...{[attr]:n}} style={{flex:"1 1 150px",padding:"10px 14px",borderRadius:10,border:`1px solid ${C.border}`,background:C.card}}>
    <div style={{fontSize:11,color:C.textDim,fontWeight:600}}>{rotulo}</div>
    <div style={{...numStyle,fontSize:26,fontWeight:700,color:cor,lineHeight:1.2}}>{n.toLocaleString("pt-BR")}</div>
    <div style={{fontSize:10.5,color:C.textDim}}>{sub}</div></div>;
  const td={padding:"8px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,verticalAlign:"middle"};
  const tdn={...td,...numStyle,textAlign:"right",fontWeight:600};
  const COLS=[["pedidos","Pedidos","Toda OS de vazamento ou esgoto aberta na rua. O mesmo vazamento pode aparecer em mais de um pedido."],
    ["agua","Água",null],["esgoto","Esgoto",null],
    ["reparos","Reparos","As OS em que a equipe consertou alguma coisa."],
    ["rede","Na rede","Reparo ou desobstrução de REDE."],["ramal","No ramal","Troca, reparo ou supressão de RAMAL."],
    ["sem","Sem exec.","Pedido encerrado sem serviço: outro serviço, duplicidade, nada consta…"],
    ["repetiram","Imóveis que repetiram","Imóveis (PDE) com dois ou mais pedidos."],
    ["trecho",`Trecho com mais reparos`,`A faixa de ${JANELA_TRECHO} números de porta, na mesma rua, com mais reparos.`]];
  const th=(col,rot,dica)=><th key={col} data-ordenar={col} title={(dica?dica+" ":"")+"Clique para ordenar."}
    onClick={()=>setOrd(o=>o.col===col?{col,desc:!o.desc}:{col,desc:col!=="nome"})}
    style={{padding:"7px 10px",fontSize:11,fontWeight:700,color:ord.col===col?C.accent:C.textDim,textAlign:col==="nome"||col==="trecho"?"left":"right",
      borderBottom:`1px solid ${C.border}`,cursor:"pointer",whiteSpace:"nowrap",userSelect:"none",background:C.card}}>
    {rot}{ord.col===col?(ord.desc?" ▾":" ▴"):""}</th>;

  return <div data-reinc style={{display:"flex",flexDirection:"column",gap:12}}>
    <div style={{fontSize:12,color:C.textDim,lineHeight:1.55}}>
      Execuções de <b style={{color:C.textMuted}}>{diaReinc(pac.exec_de)}</b> a <b style={{color:C.textMuted}}>{diaReinc(pac.exec_ate)}</b>
      {" · "}<span data-reinc-gerado style={{color:velho?C.amber:C.textDim,fontWeight:velho?700:400}}>
        {velho?"⚠ ":""}atualizado em {geradoMs?new Date(geradoMs).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}):"?"}
        {velho?" — o robô de execuções não refez a conta desde então":""}</span>
      {est.carregando&&<span> · relendo…</span>}
    </div>
    {pac.comSetor<0.9&&<div data-reinc-sem-setor style={{padding:"9px 13px",borderRadius:9,border:`1px solid ${A(C.amber,"55")}`,background:C.amberBg,color:C.amber,fontSize:12.5,lineHeight:1.5}}>
      ⚠ Ruas de mesmo nome em lugares diferentes estão <b>somadas</b>: o setor das OS ainda não foi carregado
      ({Math.round(pac.comSetor*100)}% das OS têm setor). Falta importar o arquivo dos setores na tabela <b>os_setor</b>.</div>}

    <div style={{display:"flex",gap:14,flexWrap:"wrap",alignItems:"center"}}>
      {grupoDe("Tipo",[["T","Água e esgoto"],["A","Só água"],["E","Só esgoto"]].map(([k,r])=>
        <button key={k} data-grupo={k} data-on={grupo===k?"1":"0"} onClick={()=>setGrupo(k)} style={chip(grupo===k)}>{r}</button>))}
      {grupoDe("Pedidos de",[[0,"Todo o período"],[12,"12 meses"],[6,"6 meses"],[3,"3 meses"]].map(([k,r])=>
        <button key={k} data-meses={k} data-on={meses===k?"1":"0"} onClick={()=>setMeses(k)} style={chip(meses===k)}>{r}</button>))}
      {grupoDe("Unidade",UNITS.map(u=>
        <button key={u.id} data-atc={u.atc??""} data-on={atc===u.atc?"1":"0"} onClick={()=>setAtc(u.atc)} style={chip(atc===u.atc)}>{u.atc?u.label:"Todas"}</button>))}
    </div>

    <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
      {cartao("Ruas com pedido",t.ruas,C.text,"vazamento de água ou esgoto","data-n-ruas")}
      {cartao("Pedidos",t.pedidos,C.accent,`${t.agua.toLocaleString("pt-BR")} de água · ${t.esgoto.toLocaleString("pt-BR")} de esgoto`,"data-n-pedidos")}
      {cartao("Reparos feitos",t.reparos,C.red,`${t.rede.toLocaleString("pt-BR")} na rede · ${t.ramal.toLocaleString("pt-BR")} no ramal`,"data-n-reparos")}
      {cartao("Sem execução",t.sem,C.textMuted,"outro serviço, duplicidade, nada consta…","data-n-sem")}
    </div>

    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <input data-reinc-busca value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Procurar rua ou bairro…"
        style={{flex:"1 1 260px",maxWidth:380,padding:"8px 12px",borderRadius:8,border:`1px solid ${C.border}`,background:C.card,color:C.text,fontSize:13,fontFamily:FONTE_UI}}/>
      <span data-reinc-nlista style={{fontSize:12,color:C.textDim}}>{lista.length.toLocaleString("pt-BR")} rua(s) na lista · clique numa rua para abrir, e no título de uma coluna para ordenar</span>
      <button data-reinc-planilha onClick={baixar} disabled={baixando||!lista.length}
        title="Baixa a lista como está na tela — as ruas, nesta ordem, e todas as OS delas."
        style={{marginLeft:"auto",fontSize:12,fontWeight:700,cursor:baixando||!lista.length?"default":"pointer",opacity:lista.length?1:.45,padding:"7px 14px",borderRadius:8,border:`1px solid ${A(C.green,"66")}`,background:"transparent",color:C.green,whiteSpace:"nowrap"}}>
        {baixando?"montando…":`⤓ Planilha (${lista.length.toLocaleString("pt-BR")} ruas)`}</button>
    </div>
    {erroPlan&&<div style={{fontSize:12,color:C.red}}>{erroPlan}</div>}

    {lista.length===0
      ? <div data-reinc-vazio style={{fontSize:13,color:C.textDim,padding:"18px 0"}}>Nenhuma rua com pedido nesse filtro.</div>
      : <div style={{border:`1px solid ${C.border}`,borderRadius:12,overflow:"auto",background:C.card}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr>
            <th style={{padding:"7px 10px",fontSize:11,fontWeight:700,color:C.textDim,textAlign:"right",borderBottom:`1px solid ${C.border}`,width:34}}>#</th>
            {th("nome","Rua",null)}
            {COLS.map(c=>th(...c))}
          </tr></thead>
          <tbody>
            {lista.slice(0,mostrar).map((r,i)=><tr key={r.chave} data-rua={r.nome} data-chave={r.chave} onClick={()=>setAberta(r.chave)}
              style={{cursor:"pointer",background:i%2?C.cardAlt:"transparent"}}
              onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
              <td style={{...tdn,color:C.textDim,fontWeight:400}}>{i+1}</td>
              <td style={td}>
                <div style={{fontWeight:700,fontSize:13}}>{r.nome}</div>
                <div style={{fontSize:11,color:C.textDim,marginTop:1}}>
                  {r.bairro}{r.nBairros>1?` +${r.nBairros-1}`:""} · {r.mun}
                  {r.setores.length>0&&<span> · setor {r.setores.join(", ")}</span>}
                  {r.semSetor&&<span style={{color:C.amber}}> · sem setor</span>}
                  {r.homonimas>1&&<span data-homonima title="Existe mais de uma rua com este nome, em setores que não se encostam. Cada uma tem a sua linha." style={{color:C.amber}}> · {r.homonimas} ruas com este nome</span>}
                </div>
              </td>
              <td data-c="pedidos" style={{...tdn,color:C.accent,fontSize:14}}>{r.pedidos}</td>
              <td style={{...tdn,color:C.textMuted,fontWeight:400}}>{r.agua||"·"}</td>
              <td style={{...tdn,color:C.textMuted,fontWeight:400}}>{r.esgoto||"·"}</td>
              <td data-c="reparos" style={{...tdn,color:C.red,fontSize:14}}>{r.reparos||"·"}</td>
              <td data-c="rede" style={tdn}>{r.rede||"·"}</td>
              <td data-c="ramal" style={tdn}>{r.ramal||"·"}</td>
              <td style={{...tdn,color:C.textDim,fontWeight:400}}>{r.sem||"·"}</td>
              <td style={tdn} title={`${r.repetiram} de ${r.imoveis} imóveis pediram duas vezes ou mais`}>{r.repetiram||"·"}<span style={{color:C.textDim,fontWeight:400}}> / {r.imoveis}</span></td>
              <td data-c="trecho" style={{...td,whiteSpace:"nowrap"}}>{r.trecho
                ? <span><b style={{...numStyle,color:C.red}}>{r.trecho.n}</b> <span style={{color:C.textMuted}}>· nº {r.trecho.de} a {r.trecho.ate}</span></span>
                : <span style={{color:C.textDim}}>·</span>}</td>
            </tr>)}
          </tbody>
        </table>
        {lista.length>mostrar&&<button data-reinc-mais onClick={()=>setMostrar(m=>m+200)}
          style={{width:"100%",padding:"10px",fontSize:12,fontWeight:700,cursor:"pointer",border:"none",borderTop:`1px solid ${C.border}`,background:"transparent",color:C.accent}}>
          Mostrar mais 200 (estão aparecendo {mostrar} de {lista.length.toLocaleString("pt-BR")})</button>}
      </div>}

    {aberta&&<ReincidenciaRua pac={pac} chave={aberta} filtro={filtro} rotulo={rotuloFiltro} quem={sess?.perfil?.nome||""} linha={rank.linhas.find(r=>r.chave===aberta)} onClose={()=>setAberta(null)}/>}
  </div>;
}

/* A RUA ABERTA. Tudo sai do mesmo pacote e do mesmo filtro da lista —
   os números de cima são os da linha clicada. */
function ReincidenciaRua({pac,chave,filtro,rotulo,quem,linha,onClose}){
  const d=useMemo(()=>detalheDaRua(pac,chave,filtro),[pac,chave,filtro]);
  /* O DOSSIÊ DA RUA (src/dossieRua.js): a mesma rua, com o mesmo
     filtro, numa folha A4 para levar à Sabesp. A aba abre NO CLIQUE
     (aberta depois de uma espera o navegador a bloqueia) e o documento
     é escrito na hora — não há nada para buscar, tudo já está aqui. */
  const [semAba,setSemAba]=useState(false);
  const abrirDossie=()=>{
    const w=window.open("","_blank");
    if(!w){ setSemAba(true); return; }
    setSemAba(false);
    const g=Date.parse(pac.gerado_em||"")||0, dt=g?new Date(g):null, p2=v=>String(v).padStart(2,"0");
    w.document.open();
    w.document.write(htmlDossieDaRua({linha,d,rotulo,quem,pacoteDe:dt?`${p2(dt.getDate())}/${p2(dt.getMonth()+1)}/${dt.getFullYear()}`:""}));
    w.document.close();
  };
  useEffect(()=>{
    const f=e=>{ if(e.key==="Escape") onClose(); };
    window.addEventListener("keydown",f); return ()=>window.removeEventListener("keydown",f);
  },[onClose]);
  if(!d||!linha) return null;
  const maxMes=Math.max(1,...d.meses.map(m=>m.agua+m.esgoto));
  const maxFx=Math.max(1,...d.faixas.map(f=>f.pedidos));
  const COR_DSF=[C.red,C.amber,C.textMuted,C.border];
  const td={padding:"6px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12};
  const th={padding:"6px 10px",fontSize:11,fontWeight:600,color:C.textDim,textAlign:"left",borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};
  const tit=t=><div style={{fontSize:12,fontWeight:700,color:C.textMuted,margin:"18px 0 8px",letterSpacing:".02em"}}>{t}</div>;
  const leg=(cor,t)=><span style={{display:"inline-flex",alignItems:"center",gap:5,marginRight:12}}><span style={{width:10,height:10,borderRadius:2,background:cor,display:"inline-block",border:`1px solid ${C.border}`}}/>{t}</span>;
  const num=(rot,n,cor,sub)=><div style={{flex:"1 1 120px",padding:"9px 13px",borderRadius:10,border:`1px solid ${C.border}`,background:C.cardAlt}}>
    <div style={{fontSize:11,color:C.textDim,fontWeight:600}}>{rot}</div>
    <div style={{...numStyle,fontSize:22,fontWeight:700,color:cor,lineHeight:1.2}}>{n}</div>
    {sub&&<div style={{fontSize:10.5,color:C.textDim}}>{sub}</div>}</div>;

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div data-reinc-rua={linha.nome} onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:1120,maxHeight:"92vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease",fontFamily:FONTE_UI,color:C.text}}>
      <div style={{padding:"14px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12,flexShrink:0}}>
        <div>
          <div style={{fontSize:17,fontWeight:700}}>{linha.nome}</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:2}}>
            {linha.mun} · {d.bairros.map(b=>b.nome).slice(0,4).join(", ")}{d.bairros.length>4?` +${d.bairros.length-4}`:""}
            {linha.setores.length>0&&` · setor ${linha.setores.join(", ")}`} · {rotulo}</div>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexShrink:0}}>
          {semAba&&<span data-dossie-bloqueado style={{fontSize:11.5,color:C.amber,maxWidth:230}}>O navegador bloqueou a nova aba. Libere os pop-ups deste site e clique de novo.</span>}
          <button data-dossie-abrir onClick={abrirDossie} title="A mesma rua, com o mesmo filtro, numa folha A4 para imprimir ou salvar em PDF"
            style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:C.accentBg,color:C.accent,border:`1px solid ${C.accent}`,whiteSpace:"nowrap"}}>📄 Dossiê (PDF)</button>
        <button data-reinc-fechar onClick={onClose} style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>✕ Fechar</button>
        </div>
      </div>

      <div style={{overflowY:"auto",padding:"14px 20px 20px"}}>
        <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          {num("Pedidos",linha.pedidos,C.accent,`${linha.agua} água · ${linha.esgoto} esgoto`)}
          {num("Reparos feitos",linha.reparos,C.red,`${linha.rede} na rede · ${linha.ramal} no ramal`)}
          {num("Sem execução",linha.sem,C.textMuted,null)}
          {num("Imóveis que repetiram",linha.repetiram,C.amber,`de ${linha.imoveis} imóveis`)}
          {num("Trecho com mais reparos",d.trecho?d.trecho.n:"—",C.red,d.trecho?`nº ${d.trecho.de} a ${d.trecho.ate}`:"menos de 2 reparos com número")}
        </div>
        {linha.homonimas>1&&<div style={{fontSize:11.5,color:C.amber,marginTop:8}}>Existem {linha.homonimas} ruas com este nome em {linha.mun}, em setores que não se encostam. Esta é a {linha.semSetor?"parte sem setor informado":"do setor "+linha.setores.join(", ")}.</div>}

        {tit("MÊS A MÊS — quando pediram")}
        <div data-reinc-meses style={{display:"flex",alignItems:"flex-end",gap:3,height:120,padding:"0 2px"}}>
          {d.meses.map(m=>{const tot=m.agua+m.esgoto;
            return <div key={m.mes} data-mes={m.mes} data-n={tot} title={`${mesReinc(m.mes)}: ${tot} pedido(s) — ${m.agua} de água, ${m.esgoto} de esgoto; ${m.reparos} com reparo`}
              style={{flex:"1 1 0",minWidth:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"flex-end",height:"100%"}}>
              <div style={{...numStyle,fontSize:10,color:tot?C.textMuted:"transparent",marginBottom:2}}>{tot||0}</div>
              <div style={{width:"100%",maxWidth:38,display:"flex",flexDirection:"column",borderRadius:"3px 3px 0 0",overflow:"hidden"}}>
                <div style={{height:Math.round(86*m.esgoto/maxMes),background:C.amber}}/>
                <div style={{height:Math.round(86*m.agua/maxMes),background:C.accent}}/>
              </div>
              <div style={{width:"100%",maxWidth:38,height:1,background:C.border}}/>
            </div>;})}
        </div>
        <div style={{display:"flex",gap:3,padding:"3px 2px 0"}}>
          {d.meses.map(m=><div key={m.mes} style={{...numStyle,flex:"1 1 0",minWidth:0,textAlign:"center",fontSize:9.5,color:C.textDim,overflow:"hidden"}}>{String(m.mes).slice(4)}/{String(m.mes).slice(2,4)}</div>)}
        </div>
        <div style={{fontSize:11,color:C.textDim,marginTop:6}}>{leg(C.accent,"água")}{leg(C.amber,"esgoto")}
          {d.antesDoPeriodo>0&&<span>· {d.antesDoPeriodo} pedido(s) são de antes de {mesReinc(d.meses[0].mes)} e não aparecem no gráfico</span>}</div>

        {tit("POR NUMERAÇÃO — onde na rua")}
        <div data-reinc-faixas style={{display:"flex",flexDirection:"column",gap:3}}>
          {d.faixas.map(f=>{const noTrecho=d.trecho&&f.ate>=d.trecho.de&&f.de<=d.trecho.ate;
            return <div key={f.de} data-faixa={f.de} data-n={f.pedidos} style={{display:"flex",alignItems:"center",gap:8,fontSize:11.5}}>
              <div style={{...numStyle,width:104,textAlign:"right",color:noTrecho?C.red:C.textMuted,fontWeight:noTrecho?700:400}}>nº {f.de} a {f.ate}</div>
              <div style={{flex:1,display:"flex",height:14,borderRadius:3,overflow:"hidden",background:"transparent"}}>
                {[f.rede,f.ramal,f.outro,f.sem].map((n,k)=>n>0&&<div key={k} title={`${n} — ${DESFECHOS_REINC[k].toLowerCase()}`} style={{width:`${100*n/maxFx}%`,background:COR_DSF[k]}}/>)}
              </div>
              <div style={{...numStyle,width:150,color:C.textMuted,whiteSpace:"nowrap"}}><b style={{color:C.text}}>{f.pedidos}</b> pedidos · <b style={{color:C.red}}>{f.rede+f.ramal+f.outro}</b> reparos</div>
            </div>;})}
        </div>
        <div style={{fontSize:11,color:C.textDim,marginTop:6}}>{leg(C.red,"reparo na rede")}{leg(C.amber,"reparo no ramal")}{leg(C.border,"sem execução")}
          {d.trecho&&<span>· em vermelho, as faixas do trecho com mais reparos</span>}
          {d.semNumero>0&&<span> · {d.semNumero} pedido(s) sem número de porta</span>}</div>

        {d.repetiram.length>0&&<>
          {tit(`IMÓVEIS QUE REPETIRAM — ${d.repetiram.length}`)}
          <div style={{border:`1px solid ${C.border}`,borderRadius:10,overflow:"auto",maxHeight:220}}>
            <table data-reinc-repetiram style={{width:"100%",borderCollapse:"collapse"}}>
              <thead><tr><th style={th}>Nº</th><th style={th}>PDE</th><th style={{...th,textAlign:"right"}}>Pedidos</th><th style={{...th,textAlign:"right"}}>Reparos</th><th style={th}>Último pedido</th></tr></thead>
              <tbody>{d.repetiram.map(p=><tr key={p.pde}>
                <td style={{...td,...numStyle,fontWeight:700}}>{p.numero??"s/n"}</td><td style={{...td,...numStyle,color:C.textMuted}}>{p.pde}</td>
                <td style={{...td,...numStyle,textAlign:"right",color:C.accent,fontWeight:700}}>{p.pedidos}</td>
                <td style={{...td,...numStyle,textAlign:"right",color:C.red,fontWeight:700}}>{p.reparos||"·"}</td>
                <td style={{...td,...numStyle}}>{diaReinc(p.ultimo)}</td></tr>)}</tbody>
            </table>
          </div></>}

        {tit(`AS OS — ${d.lista.length}, pelo número da porta`)}
        <div style={{border:`1px solid ${C.border}`,borderRadius:10,overflow:"auto",maxHeight:360}}>
          <table data-reinc-os style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr><th style={th}>Nº</th><th style={th}>Pedido em</th><th style={th}>Tipo</th><th style={th}>Serviço pedido</th><th style={th}>O que foi feito</th><th style={th}>Bairro</th><th style={th}>OS</th></tr></thead>
            <tbody>{d.lista.map(o=><tr key={o.os} data-os={o.os}>
              <td style={{...td,...numStyle,fontWeight:700}}>{o.numero??"s/n"}</td>
              <td style={{...td,...numStyle}}>{diaReinc(o.dia)}</td>
              <td style={{...td,color:o.grupo===0?C.accent:C.amber,fontWeight:600}}>{GRUPOS_REINC[o.grupo]}</td>
              <td style={td}>{o.tss}</td>
              <td style={{...td,color:o.desfecho===3?C.textDim:C.text,fontWeight:o.desfecho===0?700:400}}>
                {o.desfecho===0&&<span style={{color:C.red}}>● </span>}{o.desfecho===1&&<span style={{color:C.amber}}>● </span>}{o.res}</td>
              <td style={{...td,color:C.textDim}}>{o.bairro}</td>
              <td style={{...td,...numStyle,color:C.textMuted,userSelect:"all"}}>{o.os}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  </div>;
}
