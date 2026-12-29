/* ════════════════════════════════════════════════════════════
   OSModal.jsx — a janela que lista os serviços (OS) de uma família ou de uma busca, com a busca nos executados.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useMemo, useEffect } from "react";
import { tempo } from "../prazo.js";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import {
  fetch, SessaoCtx, C, tokenFresco, fmtDate, fmtDiaFull, coordCache, carregarRuas, ruaKey, distM,
  acharCoord, abrirNoMapa, Etiqueta, COR_NOTA, FUNDO_NOTA, carregarNotas, acharNota,
  minutosResiduais, lerCoord, conferirCoord, Check, matchGasStreet, PERMISSOES, numStyle
} from "../nucleo.jsx";
import { NotaModal, FotosDaVistoria } from "./Notas.jsx";
import { montarRaioX, porDia } from "../raioX.js";
import { textoDaEquipe, notaDaEquipe } from "../alertaPrazo.js";
import { lerFotos as lerFotosDaVistoria } from "../vistoria.js";

/* ── HISTÓRICO DO PONTO (PDE) ──────────────────────────────────
   O que já foi executado no mesmo PDE de um serviço aberto. Alimenta
   o botão que fica embaixo do "+" nos modais da Pendente.

   *(Bryan, 08/12/2026: "abaixo do símbolo + [...] ter um botão, e ele
   aparece em todos os serviços que temos em aberto, que já teve algum
   serviço no mesmo PDE".)*

   É PELO PDE, não pelo endereço nem pela coordenada — as coordenadas
   do export servem à base de endereços, que é outra parte do projeto.
   A carteira já traz o PDE em cada linha (`r["PDE"]`), então não há
   casamento nenhum para fazer: é o mesmo número dos dois lados.

   A função do banco devolve UM JSON, e não linhas: o PostgREST corta
   em 1.000, e lista cortada viraria "este ponto não tem histórico".

   `pontoCache` guarda também o PDE que veio VAZIO (lista []), para
   não perguntar de novo. Já a FALHA não entra no cache: senão um erro
   de rede ficaria gravado como "sem histórico" até recarregar a
   página — e o botão sumiria calado, que é o pior jeito de errar
   aqui. */
const pontoCache=new Map();   // pde -> [{os,dia,tss,tse,fam,eq,ex,res}]
// Quando cada PDE foi lido. A `execucao` cresce todo dia e a página
// fica aberta por horas: sem prazo de validade, o botão continuaria
// mostrando o histórico de quando o primeiro modal foi aberto.
const pontoLidoEm=new Map();
const PONTO_VALE_MS=30*60000;
const pdeDe=r=>String(r?.["PDE"]??"").trim();
const chavePonto=r=>String(r?.["Número OS"]??"").trim()+"|"+String(r?.["TSS"]??"").trim();
async function carregarPontos(pdes){
  const agora=Date.now();
  const faltam=[...new Set(pdes.filter(Boolean))]
    .filter(p=>!pontoCache.has(p)||agora-(pontoLidoEm.get(p)||0)>PONTO_VALE_MS);
  if(!faltam.length) return true;
  for(let i=0;i<faltam.length;i+=300){
    const lote=faltam.slice(i,i+300);
    try{
      const res=await fetch(SUPABASE_URL+"/rest/v1/rpc/historico_do_ponto",
        {method:"POST",headers:{...HEADERS,"Content-Type":"application/json"},
         body:JSON.stringify({p_pdes:lote})});
      if(!res.ok) throw new Error("HTTP "+res.status);
      const j=await res.json()||{};
      for(const p of lote){ pontoCache.set(p,Array.isArray(j[p])?j[p]:[]); pontoLidoEm.set(p,Date.now()); }
    }catch(e){
      console.warn("historico_do_ponto:",e.message||e);
      return false;
    }
  }
  return true;
}
/* As OUTRAS OS do mesmo ponto, agrupadas, da mais recente para a mais
   antiga. A própria OS da linha sai da conta: um serviço que já teve
   uma passagem (FIM DO DIA, CONTINUA) tem linha na `execucao`, e
   contá-la faria o botão dizer "este ponto já teve 1 serviço" falando
   do próprio serviço que está aberto. */
function historicoDoPonto(r){
  const pde=pdeDe(r); if(!pde) return null;
  const linhas=pontoCache.get(pde); if(!linhas||!linhas.length) return null;
  const propria=String(r["Número OS"]||"").trim();
  const porOS=new Map();
  for(const l of linhas){
    if(String(l.os)===propria) continue;
    if(!porOS.has(l.os)) porOS.set(l.os,[]);
    porOS.get(l.os).push(l);
  }
  if(!porOS.size) return null;
  // A função já manda da mais recente para a mais antiga, então a
  // ordem das OS sai certa só de agrupar. O "desde" é o menor dia de
  // TODAS as linhas: a OS mais antiga na lista não é necessariamente
  // a que tem a passagem mais antiga.
  const os=[...porOS.entries()].map(([numero,ls])=>({numero,linhas:ls,ultimo:ls[0].dia}));
  let desde=null;
  for(const o of os) for(const l of o.linhas) if(!desde||l.dia<desde) desde=l.dia;
  return {pde,os,n:os.length,desde,ate:os[0].ultimo};
}
const CENTRO=[-23.7537,-46.7004];   // centro da operacao, medido nos 13 meses
async function salvarCoordManual(reg,sess){
  const manda=tok=>fetch(SUPABASE_URL+"/rest/v1/coord_manual?on_conflict=rua,numero",{
    method:"POST",
    headers:{...authHeaders(tok),"Prefer":"return=minimal,resolution=merge-duplicates"},
    body:JSON.stringify([reg]),
  });
  let res=await manda(await tokenFresco(sess));
  // Cinto e suspensorio: se ainda assim vier 401 (relogio do PC
  // adiantado, token revogado no painel), força a renovacao e tenta
  // uma vez. Perder o cadastro por causa disso seria perder o
  // trabalho de garimpar a coordenada no mapa.
  if(res.status===401&&sess?.refresh_token){
    sess.expires_at=0;
    res=await manda(await tokenFresco(sess));
  }
  if(!res.ok){
    const txt=await res.text();
    if(res.status===401) throw new Error("Sua sessão expirou. Entre de novo para gravar.");
    if(res.status===403) throw new Error("Seu usuário não tem permissão para cadastrar coordenada.");
    throw new Error(`${res.status} ${txt}`);
  }
  coordCache.delete(reg.rua);   // forca reler na proxima consulta
}

function CoordModal({linha,sess,onClose,onSalvou}){
  const endereco=String(linha["Endereço"]||"").trim();
  const numTxt=String(linha["Número"]??"").trim();
  const num=parseInt(numTxt.replace(/\D/g,""),10);
  const temNum=Number.isFinite(num);
  const [txt,setTxt]=useState("");
  const [soRua,setSoRua]=useState(!temNum);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const lido=lerCoord(txt);
  const problema=txt?conferirCoord(lido):null;
  const trocado=problema==="trocado";
  const valido=lido&&!problema;
  const dist=valido?Math.round(distM(CENTRO,[lido.lat,lido.lon])/100)/10:null;

  const buscar=()=>window.open("https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(
    [endereco,numTxt,linha["Bairro"],linha["Município"]||"SAO PAULO"].filter(Boolean).join(", ")),
    "_blank","noopener,noreferrer");

  const salvar=async()=>{
    const c=trocado?{lat:lido.lon,lon:lido.lat}:lido;
    setSalvando(true); setErro("");
    try{
      await salvarCoordManual({
        rua:ruaKey(endereco),
        numero:soRua?-1:num,
        lat:+c.lat.toFixed(6), lon:+c.lon.toFixed(6),
        endereco_original:endereco+(temNum?", "+num:""),
        bairro:linha["Bairro"]||null,
      },sess);
      onSalvou();
    }catch(e){ setErro(String(e.message||e)); setSalvando(false); }
  };

  const campo={width:"100%",padding:"10px 12px",borderRadius:8,border:`1px solid ${C.border}`,
    background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",boxSizing:"border-box"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,width:"100%",maxWidth:520,padding:20,display:"flex",flexDirection:"column",gap:14}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Cadastrar coordenada</div>
        <div style={{fontSize:13,color:C.textMuted,marginTop:4}}>{endereco}{temNum?", "+num:""}{linha["Bairro"]?" — "+linha["Bairro"]:""}</div>
      </div>

      <div style={{fontSize:12,color:C.textDim,lineHeight:1.6,background:C.cardAlt,padding:"10px 12px",borderRadius:8,border:`1px solid ${C.border}`}}>
        1. Abra o mapa e ache o lugar certo<br/>
        2. Clique com o <b>botão direito</b> em cima do ponto<br/>
        3. O primeiro item do menu são as coordenadas — clicar nele copia<br/>
        4. Cole aqui embaixo
      </div>

      <button onClick={buscar} style={{padding:"9px 14px",borderRadius:8,border:`1px solid ${C.accent}`,background:"transparent",color:C.accent,fontSize:13,fontWeight:600,cursor:"pointer"}}>
        🗺️ Abrir no Google Maps
      </button>

      <div>
        <input autoFocus value={txt} onChange={e=>setTxt(e.target.value)} placeholder="-23.749291, -46.703112" style={campo}/>
        {txt&&!valido&&!trocado&&<div style={{fontSize:12,color:C.red,marginTop:6}}>{problema}</div>}
        {trocado&&<div style={{fontSize:12,color:C.amber,marginTop:6}}>
          Latitude e longitude parecem trocadas — vou gravar como {lido.lon.toFixed(6)}, {lido.lat.toFixed(6)}.
        </div>}
        {valido&&<div style={{fontSize:12,color:C.green,marginTop:6}}>
          {lido.lat.toFixed(6)}, {lido.lon.toFixed(6)} · a {dist} km do centro da operação
        </div>}
      </div>

      {temNum&&<label style={{display:"flex",alignItems:"center",gap:9,fontSize:13,color:C.textMuted,cursor:"pointer"}}>
        <Check checked={soRua} onChange={()=>setSoRua(v=>!v)}/>
        Vale para a rua inteira, não só o nº {num}
      </label>}

      {erro&&<div style={{fontSize:12,color:C.red,background:C.redBg,padding:"9px 12px",borderRadius:8,border:`1px solid ${C.redBorder}`,wordBreak:"break-word"}}>{erro}</div>}

      <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
        <button onClick={onClose} style={{padding:"9px 16px",borderRadius:8,border:`1px solid ${C.border}`,background:"transparent",color:C.textDim,fontSize:13,cursor:"pointer"}}>Cancelar</button>
        <button onClick={salvar} disabled={(!valido&&!trocado)||salvando}
          style={{padding:"9px 18px",borderRadius:8,border:"none",fontSize:13,fontWeight:700,
            background:(valido||trocado)&&!salvando?C.accent:C.border,
            color:(valido||trocado)&&!salvando?"#0b1220":C.textDim,
            cursor:(valido||trocado)&&!salvando?"pointer":"default"}}>
          {salvando?"Salvando...":"Salvar"}
        </button>
      </div>
    </div>
  </div>;
}

/* ── OS Modal ── */
/* ── BUSCA NOS EXECUTADOS ──────────────────────────────────────
   As duas buscas da lateral (OS e endereço) só olhavam a carteira
   ABERTA. Agora olham também o histórico de execuções — ~232 mil
   passagens desde a carga de 07/12/2026.

   *(Bryan, 09/12/2026: "pesquisar um serviço por OS ou endereço,
   igual as buscas que já tem no menu principal, porém esse buscará
   também nos executados, no geocall essa função é hiper lerda".)*

   A carteira aberta está na memória do navegador; o histórico não
   cabe, então a pergunta vai ao banco (`buscar_executados`, em
   sql/busca_executados.sql), que responde por índice de trigramas —
   sem ele seria reler a tabela inteira, o defeito que derrubava a aba
   CONVIAS.

   É POST e MESMO ASSIM ganha a segunda tentativa quando o banco
   demora. A regra do `fetch` do topo é não repetir POST porque POST
   pode gravar; este só lê (a função é STABLE), e repetir uma leitura
   não tem como gravar duas vezes. É a única exceção, e está aqui
   escrita para não virar costume.

   Três respostas ruins que NÃO são "nada encontrado", e a tela diz
   qual foi: a função não existe no banco (arquivo não rodado), o
   banco demorou duas vezes, ou outro erro — este com o texto do
   banco. Lista vazia por falha seria o pior jeito de errar aqui:
   "essa OS nunca foi executada" é uma afirmação. */
async function buscarExecutados(c){
  const corpo=JSON.stringify(c.os?{p_os:c.os}:{p_rua:c.rua||null,p_num:c.num||null});
  for(let tentativa=1;;tentativa++){
    let r,txt;
    try{
      r=await fetch(SUPABASE_URL+"/rest/v1/rpc/buscar_executados",
        {method:"POST",headers:{...HEADERS,"Content-Type":"application/json"},body:corpo});
      txt=await r.text();
    }catch(e){
      if(tentativa<2){ await new Promise(ok=>setTimeout(ok,2000)); continue; }
      return {falha:"rede",msg:String(e?.message||e)};
    }
    if(r.ok){
      try{ const d=JSON.parse(txt); return {linhas:d.linhas||[],total:Number(d.total)||0,modo:d.modo||"",teto:d.teto||300}; }
      catch{ return {falha:"outro",msg:"resposta que não é JSON"}; }
    }
    let cod="",msg=txt; try{const j=JSON.parse(txt);cod=j.code||"";msg=j.message||txt;}catch{/* fica o texto */}
    if(r.status===404||cod==="PGRST202") return {falha:"ausente"};
    const demora=cod==="57014"||cod==="PGRST003"||r.status===502||r.status===503||r.status===504;
    if(demora&&tentativa<2){ await new Promise(ok=>setTimeout(ok,2000)); continue; }
    return {falha:demora?"demora":"outro",msg:`${r.status}${cod?" "+cod:""}: ${String(msg).slice(0,160)}`};
  }
}

/* A seção "Já executados" dentro do modal da busca. Uma linha por
   PASSAGEM (OS, serviço, dia), da mais recente para a mais antiga —
   inclusive as que não encerram a OS (FIM DO DIA, CONTINUA), porque
   quem procura uma OS quer ver tudo o que houve nela. Não filtra
   família: é ferramenta de achar, e esconder linha aqui seria decidir
   calado o que "não interessa".

   O número da OS é clicável e refaz a busca por ela: é o passo
   seguinte natural de quem achou um serviço pelo endereço. */
function ExecutadosDaBusca({consulta,onBuscarOS}){
  const [dados,setDados]=useState(null);       // null = procurando
  const chave=JSON.stringify(consulta);
  useEffect(()=>{
    let vivo=true; setDados(null);
    buscarExecutados(consulta).then(d=>{if(vivo)setDados(d);});
    return()=>{vivo=false;};
  },[chave]);   // eslint-disable-line react-hooks/exhaustive-deps
  const th={padding:"8px 12px",textAlign:"left",fontSize:9.5,fontWeight:500,color:C.textDim,textTransform:"uppercase",
    letterSpacing:"0.18em",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",background:C.headerBg};
  const td={padding:"7px 12px",borderBottom:`1px solid ${C.border}`,verticalAlign:"top"};
  const cor="#5eead4";
  const como=!dados||dados.falha?"":
    dados.modo==="os-pedaco"?" · OS que contêm esses dígitos":
    dados.modo==="endereco-comeco"?" · nenhum número exato: mostrando os que COMEÇAM com ele":"";
  return <div style={{borderTop:`2px solid ${C.border}`}}>
    <div style={{padding:"11px 20px 9px",display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",background:"rgba(45,212,191,0.05)",
      boxShadow:`inset 3px 0 0 ${cor}`}}>
      <span style={{fontSize:13,fontWeight:700,color:cor,letterSpacing:"0.04em"}}>JÁ EXECUTADOS</span>
      <span style={{fontSize:12,color:C.textDim}}>
        {!dados?"procurando no histórico de execuções…"
          :dados.falha?""
          :dados.total===0?"nada no histórico"
          :<>{dados.total.toLocaleString("pt-BR")} passage{dados.total>1?"ns":"m"}{como}</>}
      </span>
      {dados&&!dados.falha&&dados.total>dados.linhas.length&&
        <span style={{fontSize:12,color:C.amber,fontWeight:600}}>
          mostrando as {dados.linhas.length} mais recentes — detalhe a rua ou o número para ver as outras</span>}
    </div>
    {dados?.falha&&<div style={{padding:"10px 20px 14px",fontSize:12.5,color:C.amber,lineHeight:1.5}}>
      {dados.falha==="ausente"?"A busca nos executados ainda não está ligada no banco. Rode o sql/busca_executados.sql no Supabase."
        :dados.falha==="demora"?"O banco demorou demais para responder, nas duas tentativas. Não quer dizer que não há execução — feche e busque de novo em um instante."
        :dados.falha==="rede"?"Não consegui falar com o banco (conexão). Não quer dizer que não há execução — busque de novo."
        :`O banco recusou a busca (${dados.msg}). Me mande esta frase.`}</div>}
    {dados&&!dados.falha&&dados.modo==="os-curto"&&<div style={{padding:"10px 20px 14px",fontSize:12.5,color:C.textDim}}>
      Para procurar por um pedaço do número, digite pelo menos os 5 últimos dígitos.</div>}
    {dados&&!dados.falha&&dados.linhas.length>0&&<table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5}}>
      <thead><tr>
        <th style={th}>Data</th><th style={th}>Nº OS</th><th style={th}>Serviço (TSS)</th><th style={th}>O que foi feito</th>
        <th style={th}>Equipe</th><th style={th}>Endereço</th><th style={th}>Bairro</th>
      </tr></thead>
      <tbody>{dados.linhas.map((l,i)=>{
        const nao=l.ex===false;
        const feito=nao?(l.res||l.tse||"não executado"):(l.tse||l.res||"—");
        return <tr key={l.os+"|"+l.tss+"|"+l.dia} style={{background:i%2?C.cardAlt:"transparent"}}>
          <td style={{...td,whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{fmtDiaFull(l.dia)}</td>
          <td style={{...td,whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",fontWeight:600}}>
            <span onClick={()=>onBuscarOS&&onBuscarOS(String(l.os).replace(/\D/g,""))}
              title="Ver tudo desta OS — o que está aberto e o que já foi executado"
              style={{color:C.accent,cursor:onBuscarOS?"pointer":"default"}}>{l.os}</span></td>
          <td style={{...td,maxWidth:230}}>{l.tss||"—"}
            {l.fam&&<div style={{fontSize:10.5,color:C.textDim,marginTop:1}}>{l.fam}</div>}</td>
          <td title={l.obs||undefined} style={{...td,maxWidth:300,color:nao?C.amber:C.text}}>
            {feito}{nao&&l.res&&l.tse&&l.tse!==l.res?<span style={{color:C.textDim}}> · {l.tse}</span>:null}
            {l.obs&&<div style={{fontSize:11,color:C.textDim,marginTop:2,overflow:"hidden",textOverflow:"ellipsis",
              whiteSpace:"nowrap",maxWidth:290}}>{l.obs}</div>}</td>
          <td style={{...td,whiteSpace:"nowrap",color:C.textMuted}}>{l.eq||"—"}</td>
          <td style={{...td,whiteSpace:"nowrap"}}>{l.end||"—"}</td>
          <td style={{...td,color:C.textMuted}}>{l.bairro||""}</td>
        </tr>;})}</tbody>
    </table>}
  </div>;
}


/* ══════════════════════════════════════════════════════════
   RAIO-X DA OS — a linha do tempo, em cima do modal da busca por OS
                                                    (29/12/2026)
   A conta (juntar e ordenar) mora no src/raioX.js. Aqui são as sete
   leituras e o desenho. TODAS são por `numero_os`, o começo da chave
   de cada tabela — uma OS são poucas linhas, não há varredura.

   CADA LEITURA FALHA SOZINHA: a que não respondeu vira `null`, o
   raio-x é montado com as outras e a tela diz qual faltou. "Não
   consegui ler o plano do dia" não pode virar "nenhuma equipe saiu".

   Só existe no polo (na vista de uma regional a busca nem olha os
   executados) e só quando a busca é de UMA OS. */
async function lerDoRaioX(caminho){
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/"+caminho,{headers:{...HEADERS,"Range":"0-999"}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json(); return Array.isArray(d)?d:null;
  }catch{ return null; }
}
async function lerRaioX(os){
  const q="numero_os=eq."+encodeURIComponent(os);
  const [execucao,entradasComHora,emRua,vistoria,notas,fotosCarteira,fotosVistoria]=await Promise.all([
    lerDoRaioX(`execucao?${q}&select=dia,tss,tse,resultado,cod_resultado,executado,equipe,data_execucao,data_competencia,observacao,logradouro,bairro&order=dia.asc,tss.asc`),
    lerDoRaioX(`os_entrada?${q}&select=tss,data_insercao,dh_insercao&order=data_insercao.asc,tss.asc`),
    lerDoRaioX(`em_rua?${q}&select=dia,equipe,tss&order=dia.asc,id.asc`),
    lerDoRaioX(`vazamento_alerta?${q}&select=tss,acatado_em,acatado_nome,vistoriado_em,vistoriado_nome,resultado,veiculo,observacao&order=tss.asc`),
    lerDoRaioX(`os_nota?${q}&select=tss,nota,tags,autor_nome,criado_em,atualizado_em&order=tss.asc`),
    lerDoRaioX(`pendente_diario_os?${q}&select=dia,tss,fora_prazo&order=dia.asc,tss.asc`),
    lerFotosDaVistoria([os]).catch(()=>null),
  ]);
  // a hora da inserção só existe depois do sql/transmissao.sql; sem a
  // coluna o banco recusa o pedido inteiro, então pede de novo sem ela
  const entradas=entradasComHora??await lerDoRaioX(`os_entrada?${q}&select=tss,data_insercao&order=data_insercao.asc,tss.asc`);
  return {execucao,entradas,emRua,vistoria,notas,fotosCarteira,fotosVistoria};
}
const COR_RAIOX={azul:C.accent,roxo:"#a78bfa",cinza:C.textMuted,verde:C.green,ambar:C.amber,vermelho:C.red};
const TIPO_RAIOX={pedido:"azul",entrada:"azul",vistoria:"roxo",plano:"cinza",executado:"verde",naoexec:"ambar",passagem:"cinza",nota:"cinza",agora:"vermelho"};
const DIA_SEM=["dom","seg","ter","qua","qui","sex","sáb"];
const diaDoRaioX=iso=>{ const [a,m,d]=iso.split("-").map(Number); return `${DIA_SEM[new Date(a,m-1,d).getDay()]}, ${String(d).padStart(2,"0")}/${String(m).padStart(2,"0")}/${a}`; };
function RaioXDaOS({os,abertos}){
  const [fontes,setFontes]=useState(null);
  const [aberto,setAberto]=useState(true);
  useEffect(()=>{ let vivo=true; setFontes(null);
    lerRaioX(os).then(f=>{ if(vivo) setFontes(f); });
    return()=>{ vivo=false; };
  },[os]);
  const rx=useMemo(()=>fontes?montarRaioX({os,abertos,...fontes}):null,[fontes,os,abertos]);
  const cor="#a78bfa";
  const chip=(t,c=C.textMuted)=><span style={{padding:"3px 10px",borderRadius:999,fontSize:11.5,fontWeight:600,color:c,
    border:`1px solid ${C.border}`,background:C.cardAlt,whiteSpace:"nowrap"}}>{t}</span>;
  const r=rx?.resumo, curto=iso=>iso?`${iso.slice(8,10)}/${iso.slice(5,7)}`:"";
  return <div data-raiox={os} style={{borderBottom:`2px solid ${C.border}`}}>
    <div onClick={()=>setAberto(a=>!a)} style={{padding:"11px 20px 9px",display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",
        background:"rgba(167,139,250,0.06)",boxShadow:`inset 3px 0 0 ${cor}`,cursor:"pointer"}}>
      <span style={{fontSize:13,fontWeight:700,color:cor,letterSpacing:"0.04em"}}>RAIO-X DA OS {os}</span>
      <span style={{fontSize:12,color:C.textDim}}>{!rx?"juntando a história desta OS…":r.endereco}</span>
      <span style={{marginLeft:"auto",fontSize:11.5,color:C.textDim}}>{aberto?"ocultar ▲":"mostrar ▼"}</span>
    </div>
    {aberto&&rx&&<div style={{padding:"12px 20px 16px"}}>
      <div data-raiox-resumo data-situacao={r.situacao} style={{display:"flex",gap:7,flexWrap:"wrap",marginBottom:rx.eventos.length?14:4}}>
        {chip(r.situacao==="aberta"?`ABERTA · ${r.abertos} serviço${r.abertos>1?"s":""} na carteira`:r.situacao==="fora da carteira"?"FORA DA CARTEIRA":"SEM REGISTRO",
          r.situacao==="aberta"?C.red:r.situacao==="fora da carteira"?C.green:C.textDim)}
        {r.dias!==null&&chip(r.situacao==="aberta"?`${r.dias} dia${r.dias===1?"":"s"} desde o pedido`:r.dias===0?"resolvida em menos de 1 dia":`${r.dias} dia${r.dias===1?"":"s"} do pedido à última baixa`)}
        {r.idas>0&&chip(`${r.idas} ida${r.idas>1?"s":""} de equipe`)}
        {r.equipes>1&&chip(`${r.equipes} equipes`)}
        {r.servicos>1&&chip(`${r.servicos} serviços`)}
        {r.naCarteira&&chip(`na carteira de ${curto(r.naCarteira.de)} a ${curto(r.naCarteira.ate)}`+(r.naCarteira.fora?` · ${r.naCarteira.fora} dia${r.naCarteira.fora>1?"s":""} fora do prazo`:""),r.naCarteira.fora?C.amber:C.textMuted)}
      </div>
      {!rx.eventos.length&&!rx.faltou.length&&<div style={{fontSize:12.5,color:C.textDim}}>Não achei nada desta OS em lugar nenhum: nem na carteira, nem nas execuções, nem no plano do dia.</div>}
      {porDia(rx.eventos).map(g=><div key={g.dia} data-raiox-dia={g.dia} style={{display:"flex",gap:14,marginBottom:2}}>
        <div style={{width:112,flexShrink:0,fontSize:11.5,fontWeight:700,color:C.textMuted,paddingTop:5,textAlign:"right",...numStyle}}>{diaDoRaioX(g.dia)}</div>
        <div style={{flex:1,minWidth:0,borderLeft:`2px solid ${C.border}`,paddingBottom:8}}>
          {g.eventos.map((e,i)=>{ const c=COR_RAIOX[TIPO_RAIOX[e.tipo]]||C.textMuted;
            return <div key={i} data-raiox-evento={e.tipo} style={{display:"flex",gap:10,alignItems:"flex-start",padding:"4px 0",marginLeft:-7}}>
              <span style={{width:12,height:12,borderRadius:"50%",background:c,border:`2px solid ${C.card}`,flexShrink:0,marginTop:4}}/>
              <span style={{width:40,flexShrink:0,fontSize:12,color:C.textDim,paddingTop:2,...numStyle}}>{e.hora||""}</span>
              <div style={{minWidth:0,flex:1}}>
                <div style={{fontSize:13,fontWeight:600,color:e.tipo==="agora"||e.tipo==="executado"||e.tipo==="naoexec"?c:C.text}}>{e.titulo}</div>
                {(e.tss||e.quem)&&<div style={{fontSize:11.5,color:C.textDim,marginTop:1}}>{[e.tss,e.quem].filter(Boolean).join(" · ")}</div>}
                {e.detalhe&&<div style={{fontSize:12,color:C.textMuted,marginTop:2,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{e.detalhe.length>320?e.detalhe.slice(0,320)+"…":e.detalhe}</div>}
                {e.fotos>0&&<div style={{marginTop:6,maxWidth:520}}><FotosDaVistoria os={os}/></div>}
              </div>
            </div>;})}
        </div>
      </div>)}
      {rx.faltou.length>0&&<div data-raiox-faltou style={{fontSize:12,color:C.amber,marginTop:6,lineHeight:1.5}}>
        ⚠ Não consegui ler {rx.faltou.join(", ")}. A linha do tempo está sem {rx.faltou.length>1?"esses pedaços":"esse pedaço"} — não quer dizer que não houve.</div>}
    </div>}
  </div>;
}
/* `titulo`, `comFamilia` e `equipes` são da lista aberta pelo cartão
   "Fora do prazo" da capa (29/12/2026): ela junta todas as famílias, por
   isso ganha a coluna Família, e diz com qual equipe está cada serviço
   (`equipes` = o que o `equipesDosServicos` devolve, mais `falha`). Sem
   essas três o modal é o de sempre. */
export function OSModal({rows,familia,tssName,tipo,unidadeLabel,onClose,exec,aviso,onBuscarOS,titulo,comFamilia,equipes}){
  /* O raio-x só quando a busca é de UMA OS: a que está aberta, ou —
     sem nada aberto — o número inteiro que foi digitado (9+ dígitos;
     um pedaço do número pode casar com várias). */
  const osDoRaioX=useMemo(()=>{
    if(!exec?.os) return null;
    const s=new Set(rows.map(r=>String(r["Número OS"]||"").replace(/\D/g,"")).filter(Boolean));
    return s.size===1?[...s][0]:s.size===0&&String(exec.os).length>=9?String(exec.os):null;
  },[rows,exec]);
  // "busca" vem do campo de pesquisa da lateral: a OS pode ter linhas
  // no prazo e fora, entao o cabecalho nao afirma nenhum dos dois.
  const label=tipo==="prazo"?"No Prazo":tipo==="fora"?"Fora do Prazo"
    :tipo==="total"?"Carteira aberta"
    :tipo==="endereco"?"Busca por endereço":"Busca por OS";
  const color=tipo==="prazo"?C.green:tipo==="fora"?C.red:tipo==="total"?C.textMuted:C.accent;
  const [modalSort,setModalSort]=useState({col:null,asc:true});
  const sabeEquipe=!!equipes?.sabe&&!equipes?.falha;
  /* Com duas colunas a mais a tabela não cabia (o endereço não quebra de
     linha e empurrava a equipe para fora da janela). Nesta lista a janela
     é mais larga, o endereço e a equipe quebram de linha, e o município
     vai embaixo do bairro em vez de ter coluna. */
  const larga=!!(comFamilia||equipes);
  const equipeDe=r=>equipes?.info.get(r)||null;
  const cols=[
    {key:"os",label:"Nº OS",get:r=>r["Número OS"]},{key:"tss",label:"TSS",get:r=>r["TSS"]},
    ...(comFamilia?[{key:"fam",label:"Família",get:r=>r["Família"]}]:[]),
    {key:"sf",label:"SF",get:r=>r["SF"]},
    {key:"end",label:"Endereço",get:r=>String(r["Endereço"]).trim()+", "+r["Número"]+(r["Complemento"]?" - "+String(r["Complemento"]).trim():"")},
    {key:"bairro",label:"Bairro",get:r=>r["Bairro"]},...(larga?[]:[{key:"mun",label:"Município",get:r=>r["Município"]}]),
    {key:"tempo",label:"Tempo Residual",get:r=>r["Tempo Residual"],sort:r=>minutosResiduais(r["Tempo Residual"])},
    // Quem tem equipe vem primeiro, pelo nome; depois a admitida sem nome; no fim, quem não tem.
    ...(equipes?[{key:"equipe",label:"Equipe hoje",get:r=>{const q=equipeDe(r);return q?textoDaEquipe(q,sabeEquipe):"";},
      sort:r=>{const q=equipeDe(r);return q?.quem?"0"+q.quem.toLowerCase():q?.admitida?"1":"2";}}]:[]),
    {key:"status",label:"Status",get:r=>r["Status da OS"]},
  ];
  const sorted=useMemo(()=>{if(!modalSort.col)return rows;const def=cols.find(c=>c.key===modalSort.col);if(!def)return rows;const fn=def.sort||def.get;
    return[...rows].sort((a,b)=>{let va=fn(a),vb=fn(b);if(typeof va==="string")va=va.toLowerCase();if(typeof vb==="string")vb=vb.toLowerCase();const cmp=va<vb?-1:va>vb?1:0;return modalSort.asc?cmp:-cmp;});},[rows,modalSort,equipes]);
  const toggleSort=(key)=>setModalSort(prev=>prev.col===key?{col:key,asc:!prev.asc}:{col:key,asc:true});
  // Rua com rede de gas da Comgas. So marca — nao reordena nem filtra nada.
  const gasPorLinha=useMemo(()=>sorted.map(r=>
    matchGasStreet(String(r["Endereço"]||"").trim())
  ),[sorted]);
  const totalGas=gasPorLinha.filter(Boolean).length;
  // O mapa comecou so no vazamento, para medir a cobertura da base num
  // universo pequeno. Medida, passou a valer para todas as familias.
  // Em ligacao NOVA a casa muitas vezes ainda nao tem ligacao cadastrada:
  // ai nao existe ponto exato, e o endereco abre pelo vizinho conhecido
  // mais proximo ou pela rua. O icone e o texto ao passar o mouse dizem
  // qual e o caso — e o que impede de mandar equipe achando que o ponto
  // e certo.
  const mostraMapa=true;
  // A base agora esta no Supabase, entao pedir as ruas deste modal
  // antes de calcular. coordVer so existe para recalcular o memo
  // quando a resposta chega.
  const [coordVer,setCoordVer]=useState(0);
  const [coordCarregando,setCoordCarregando]=useState(false);
  useEffect(()=>{
    if(!mostraMapa) return;
    let vivo=true; setCoordCarregando(true);
    carregarRuas(sorted.map(r=>ruaKey(r["Endereço"])))
      .finally(()=>{if(vivo){setCoordCarregando(false);setCoordVer(v=>v+1);}});
    return()=>{vivo=false;};
  },[sorted,mostraMapa]);
  const coordPorLinha=useMemo(()=>mostraMapa
    ? sorted.map(r=>acharCoord(r["Endereço"],r["Número"],r["SF"]))
    : [],[sorted,mostraMapa,coordVer]);
  const nExato=coordPorLinha.filter(c=>c?.tipo==="exato").length;
  const nInterp=coordPorLinha.filter(c=>c?.tipo==="interpolado").length;
  const nAprox=coordPorLinha.filter(c=>c?.tipo==="vizinho"||c?.tipo==="rua").length;
  // Observações: valem para TODOS os serviços, não só vazamento.
  const sess=React.useContext(SessaoCtx);
  const [notaVer,setNotaVer]=useState(0);
  const [editando,setEditando]=useState(null);   // {linha, nota}
  useEffect(()=>{
    let vivo=true;
    carregarNotas(sorted.map(r=>String(r["Número OS"]||"").trim()))
      .finally(()=>{if(vivo)setNotaVer(v=>v+1);});
    return()=>{vivo=false;};
  },[sorted]);
  // A atualização automática reescreve o cache e avisa; o modal aberto
  // redesenha com as etiquetas novas sem precisar fechar e abrir.
  useEffect(()=>{const f=()=>setNotaVer(v=>v+1);window.addEventListener("notas-mudaram",f);
    return()=>window.removeEventListener("notas-mudaram",f);},[]);
  const notaPorLinha=useMemo(()=>sorted.map(r=>acharNota(r["Número OS"],r["TSS"])),[sorted,notaVer]);
  // Só as observações de verdade. A linha que existe apenas para
  // carregar a etiqueta da OS não é "com observação" — contá-la aqui
  // faria o cabeçalho prometer um texto que não existe.
  const nNotas=notaPorLinha.filter(n=>n&&!n.soHerdada).length;
  /* HISTÓRICO DO PONTO — o botão embaixo do "+".
     Para toda conta liberada. Nasceu só para o admin em 08/12/2026
     ("por enquanto só eu vou ver") e foi aberto no dia seguinte:
     "pode liberar o que fizemos para reincidência para todo mundo que
     tem login" (Bryan, 09/12/2026).

     A regra é a do banco (`conta_liberada()`, dentro da
     `historico_do_ponto`); o `vePonto` daqui só evita uma consulta que
     voltaria vazia. É a mesma lista `PERMISSOES` que decide quem está
     "liberado para alguma coisa" no resto do site — escrita uma vez.

     `pontoFalhou` existe para a falha aparecer: sem ele, a consulta
     que não respondeu deixaria o modal igual ao de um dia em que
     nenhum ponto tem histórico, e não há como distinguir os dois
     olhando. */
  const vePonto=!!sess?.perfil&&PERMISSOES.some(x=>sess.perfil[x.k]);
  const [pontoVer,setPontoVer]=useState(0);
  const [pontoFalhou,setPontoFalhou]=useState(false);
  const [pontoAberto,setPontoAberto]=useState(null);   // chave "OS|TSS" da linha expandida
  useEffect(()=>{
    if(!vePonto) return;
    let vivo=true;
    carregarPontos(sorted.map(pdeDe))
      .then(ok=>{if(vivo){setPontoFalhou(!ok);setPontoVer(v=>v+1);}});
    return()=>{vivo=false;};
  },[sorted,vePonto]);
  const pontoPorLinha=useMemo(()=>vePonto?sorted.map(historicoDoPonto):[],[sorted,vePonto,pontoVer]);
  const nPonto=pontoPorLinha.filter(Boolean).length;
  const nMao=coordPorLinha.filter(c=>c?.tipo==="manual"||c?.tipo==="manual-rua").length;
  const nMapa=coordPorLinha.filter(c=>c?.tipo==="osm"&&!c.longa).length;
  const nLonga=coordPorLinha.filter(c=>c?.tipo==="osm"&&c.longa).length;
  // Cadastro manual de coordenada: so para quem importa. A TV roda
  // sem login e nem ve o lapis. (sess ja foi lido acima, para as
  // observacoes.)
  const podeCadastrar=mostraMapa&&!!sess?.perfil?.pode_importar;
  const [cadastrando,setCadastrando]=useState(null);   // a linha aberta no formulario

  /* PLANILHA DA LISTA QUE ESTÁ NA TELA. O modal mostrava e parava aí:
     quem era questionado sobre o número precisava mandar a lista, e
     não tinha como. Manda as linhas JÁ ordenadas (`sorted`), para o
     arquivo sair na mesma ordem em que a pessoa viu — inclusive se
     ela tiver clicado numa coluna para reordenar.

     O exceljs tem uns 940 KB: entra por import() dinâmico, só no
     clique, senão todo mundo que abre o site paga por ele.
     *(Bryan, 27/11/2026)* */
  const [baixandoXls,setBaixandoXls]=useState(false);
  const [erroXls,setErroXls]=useState(null);
  const baixarPlanilha=async()=>{
    if(baixandoXls||!sorted.length)return;
    setBaixandoXls(true);setErroXls(null);
    try{
      const {gerarPlanilhaCarteira}=await import("../relatorioCarteira.js");
      const blob=await gerarPlanilhaCarteira({rows:sorted,familia,tssName,tipo,unidadeLabel,
        usuario:sess?.perfil?.nome||sess?.perfil?.email||"",
        equipeDe:equipes?r=>{const q=equipeDe(r);return q?{texto:textoDaEquipe(q,sabeEquipe),nota:notaDaEquipe(q)}:null;}:undefined});
      const pedaco=(t)=>String(t||"").normalize("NFD").replace(/[̀-ͯ]/g,"")
        .replace(/[^A-Za-z0-9]+/g,"_").replace(/^_|_$/g,"").toLowerCase();
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=["carteira",pedaco(familia),pedaco(tssName),
        tipo==="fora"?"fora_do_prazo":tipo==="prazo"?"no_prazo":"total"]
        .filter(Boolean).join("_")+".xlsx";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){ setErroXls("Não consegui montar o Excel: "+String(e?.message||e)); }
    setBaixandoXls(false);
  };
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:larga?1680:1400,maxHeight:larga?"88vh":"80vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div><div style={{fontSize:16,fontWeight:700,color:C.text}}>{titulo||familia}</div><div style={{fontSize:13,color:C.textDim,marginTop:2}}>{tssName?tssName+" · ":""}<span style={{color}}>{label}</span> · {rows.length} {exec?(rows.length===1?"serviço aberto":"serviços abertos"):"OS"}
          {totalGas>0&&<span style={{marginLeft:8,fontSize:12,color:C.amber,fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}}>🔥 {totalGas} com rede de gás</span>}
          {/* COM QUEM ESTÁ. Sem o Resumo do Dia a lista não chama ninguém de
              "sem equipe" — diz que não sabe, e por quê. */}
          {equipes&&(sabeEquipe
            ? <span data-os-equipes="ok" title="Quem saiu com o serviço no Resumo do Dia das 08:30 de hoje, ou já foi admitido por uma equipe no GEOCALL (pela carteira, relida de hora em hora). Serviço entregue a uma equipe depois das 08:30 e ainda não admitido aparece como sem equipe."
                style={{marginLeft:8,fontSize:12,color:C.green,fontWeight:700,padding:"2px 9px",borderRadius:6,border:`1px solid ${C.greenBorder}`,background:C.greenBg,cursor:"help"}}>
                👷 {equipes.com} com equipe hoje</span>
            : <span data-os-equipes={equipes.falha?"falha":equipes.estado}
                style={{marginLeft:8,fontSize:12,color:C.amber,fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}}>
                {equipes.falha?"⚠ não consegui ler o Resumo do Dia"
                  :equipes.estado==="lendo"?"lendo quem saiu com equipe…"
                  :equipes.estado==="cedo"?"o Resumo do Dia sai às 08:30"
                  :"⚠ o Resumo do Dia de hoje não chegou"}
                {equipes.estado!=="lendo"||equipes.falha?<> — só sei das admitidas no GEOCALL{equipes.com?` (${equipes.com})`:""}</>:null}</span>)}
          {nNotas>0&&<span title="Serviços com observação registrada por alguém da equipe"
            style={{marginLeft:8,fontSize:12,color:"#e9b949",fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(233,185,73,0.35)",background:"rgba(233,185,73,0.08)"}}>
            📝 {nNotas} com observação</span>}
          {vePonto&&nPonto>0&&<span title="Serviços cujo ponto (PDE) já teve outra OS executada. O botão fica embaixo do + de cada linha."
            style={{marginLeft:8,fontSize:12,color:"#c4b5fd",fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(167,139,250,0.35)",background:"rgba(167,139,250,0.08)"}}>
            {nPonto} com histórico no ponto</span>}
          {vePonto&&pontoFalhou&&<span title="A consulta do histórico por PDE não respondeu. Os botões de histórico podem estar faltando nesta lista — feche e abra o modal para tentar de novo."
            style={{marginLeft:8,fontSize:12,color:C.amber,fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}}>
            ⚠ histórico do ponto não carregou</span>}
          {mostraMapa&&rows.length>0&&<span title="Clique no endereço para abrir no Google Maps. Verde: a turma já executou nesse número. Âmbar: só a rua está mapeada, abre no meio dela. Cinza: fora da base, abre uma busca por texto."
            style={{marginLeft:8,fontSize:12,fontWeight:700,padding:"2px 9px",borderRadius:6,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.textMuted,cursor:"help"}}>
            {coordCarregando?<span style={{color:C.textDim}}>📍 consultando a biblioteca…</span>
             :<>📍 <span style={{color:C.green}}>{nExato} exatos</span> · <span style={{color:"#38bdf8"}}>{nInterp} interpolados</span> · <span style={{color:C.amber}}>{nAprox} aproximados</span>
               {nMao>0&&<> · <span style={{color:"#a78bfa"}}>{nMao} à mão</span></>}
               {nMapa>0&&<> · <span style={{color:"#2dd4bf"}}>{nMapa} do mapa</span></>}
               {nLonga>0&&<> · <span style={{color:C.amber}}>{nLonga} em via longa</span></>}
               · <span style={{color:C.textDim}}>{rows.length-nExato-nInterp-nAprox-nMao-nMapa-nLonga} sem base</span></>}
          </span>}
        </div></div>
        <div style={{display:"flex",alignItems:"center",gap:8,flexShrink:0}}>
          <button onClick={baixarPlanilha} disabled={baixandoXls||!sorted.length}
            title={`Baixar estes ${sorted.length} serviços em Excel`}
            style={{display:"flex",alignItems:"center",gap:7,padding:"7px 13px",borderRadius:8,fontSize:12.5,
              fontWeight:600,cursor:baixandoXls?"default":"pointer",opacity:baixandoXls?0.6:1,
              border:`1px solid ${C.greenBorder}`,background:C.greenBg,color:C.green}}>
            <span style={{fontSize:14}}>⤓</span>{baixandoXls?"montando…":"Planilha"}
          </button>
          <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
        </div>
      </div>
      {erroXls&&<div style={{padding:"8px 20px",fontSize:12.5,color:C.red,background:"rgba(239,68,68,0.08)",
        borderBottom:`1px solid ${C.redBorder}`,flexShrink:0}}>{erroXls}</div>}
      <div style={{overflowY:"auto",flex:1}}>
        {/* Busca que não achou nada ABERTO ainda abre o modal: o que a
            pessoa procura pode estar nos executados, logo abaixo. A
            frase diz o que não foi achado NA CARTEIRA, sem afirmar
            nada sobre o resto. */}
        {osDoRaioX&&<RaioXDaOS os={osDoRaioX} abertos={rows}/>}
        {!rows.length&&<div style={{padding:"14px 20px",fontSize:13,color:C.textDim}}>
          {aviso||"Nenhum serviço aberto com isso no pendente."}</div>}
        {rows.length>0&&<table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
            <th title="Observação do serviço" style={{padding:"10px 6px 10px 12px",width:30,borderBottom:`1px solid ${C.border}`}}/>
            {cols.map(col=><th key={col.key} onClick={()=>toggleSort(col.key)} style={{padding:"10px 12px",textAlign:"left",fontSize:9.5,fontWeight:500,color:modalSort.col===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:"0.18em",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",cursor:"pointer",userSelect:"none"}}>{col.label}{modalSort.col===col.key?(modalSort.asc?" ↑":" ↓"):""}</th>)}
          </tr></thead>
          <tbody>{sorted.map((r,i)=>{
            const nt=notaPorLinha[i];
            return <React.Fragment key={i}>
            <tr style={{background:nt?FUNDO_NOTA:(i%2?C.cardAlt:"transparent")}}
              onMouseEnter={e=>{if(!nt)e.currentTarget.style.background=C.rowHover;}}
              onMouseLeave={e=>{if(!nt)e.currentTarget.style.background=i%2?C.cardAlt:"transparent";}}>
              {/* Botao da observacao. Sempre presente, nunca escondido
                  atras de hover: quem precisa da nota e quem nao sabe
                  que ela existe. */}
              <td style={{padding:"8px 6px 8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,verticalAlign:"top",
                ...(nt?{boxShadow:`inset 3px 0 0 ${COR_NOTA}`}:{})}}>
                {nt
                  ? <span onClick={e=>{e.stopPropagation();setEditando({linha:r,nota:nt});}} title="Editar a observação"
                      style={{cursor:"pointer",fontSize:13,userSelect:"none"}}>📝</span>
                  : <span onClick={e=>{e.stopPropagation();setEditando({linha:r,nota:null});}} title="Adicionar uma observação"
                      style={{cursor:"pointer",userSelect:"none",display:"inline-flex",alignItems:"center",
                        justifyContent:"center",width:20,height:20,borderRadius:6,fontSize:14,lineHeight:1,
                        color:C.accent,border:`1px solid ${C.border}`,background:C.cardAlt,transition:"all 0.12s"}}
                      onMouseEnter={e=>{e.currentTarget.style.background=C.accentBg;e.currentTarget.style.borderColor="rgba(59,130,246,0.45)";}}
                      onMouseLeave={e=>{e.currentTarget.style.background=C.cardAlt;e.currentTarget.style.borderColor=C.border;}}>+</span>}
                {/* HISTÓRICO DO PONTO. Só aparece na linha cujo PDE já
                    teve OUTRA OS executada; o número é quantas. O
                    desenho é provisório de propósito — "pode ser
                    qualquer um por enquanto, depois definimos o
                    design" (Bryan, 08/12/2026). */}
                {pontoPorLinha[i]&&(()=>{const h=pontoPorLinha[i];const ch=chavePonto(r);const ab=pontoAberto===ch;
                  return <span onClick={e=>{e.stopPropagation();setPontoAberto(ab?null:ch);}}
                    title={`Este ponto (PDE ${h.pde}) já teve ${h.n} outra${h.n>1?"s":""} OS — de ${fmtDiaFull(h.desde)} a ${fmtDiaFull(h.ate)}. Clique para ver.`}
                    style={{cursor:"pointer",userSelect:"none",display:"flex",alignItems:"center",justifyContent:"center",
                      marginTop:5,minWidth:20,height:18,padding:"0 3px",borderRadius:6,fontSize:10.5,fontWeight:700,lineHeight:1,
                      fontVariantNumeric:"tabular-nums",color:ab?"#1b1530":"#c4b5fd",
                      border:"1px solid rgba(167,139,250,0.5)",background:ab?"#a78bfa":"rgba(167,139,250,0.10)"}}>
                    {h.n}</span>;})()}
              </td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,fontVariantNumeric:"tabular-nums",fontWeight:600,color:C.accent}}>{r["Número OS"]}</td>
              <td title={larga?r["TSS"]:undefined} style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,maxWidth:larga?180:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r["TSS"]}</td>
              {comFamilia&&<td data-os-familia style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,color:C.textMuted,maxWidth:175,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={r["Família"]}>{r["Família"]}</td>}
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,fontWeight:600,color:C.textMuted}}>{r["SF"]}</td>
              <td title={gasPorLinha[i]?"Rua com rede de gás Comgás: "+gasPorLinha[i]:undefined}
                style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,...(larga?{minWidth:200}:{whiteSpace:"nowrap"}),
                  ...(gasPorLinha[i]?{color:C.amber,fontWeight:700,background:C.amberBg,boxShadow:"inset 3px 0 0 "+C.amber}:{})}}>
                {gasPorLinha[i]&&<span style={{marginRight:6}}>🔥</span>}
                {mostraMapa?(()=>{const c=coordPorLinha[i];
                  const manual=c?.tipo==="manual"||c?.tipo==="manual-rua";
                  const doMapa=c?.tipo==="osm";
                  const cor=manual?"#a78bfa":doMapa?(c.longa?C.amber:"#2dd4bf"):c?.tipo==="exato"?C.green:c?.tipo==="interpolado"?"#38bdf8":c?C.amber:C.textDim;
                  const quando=c?.quando?new Date(c.quando).toLocaleDateString("pt-BR"):"";
                  const kmTxt=c?.ext?(c.ext>=1000?(c.ext/1000).toFixed(1)+" km":c.ext+" m"):"";
                  const dica=doMapa&&c.longa?`ATENÇÃO — via de ${kmTxt}. Do mapa do OpenStreetMap: a via é esta, mas o ponto é o MEIO dela e pode estar longe da OS. Confira antes de mandar equipe, ou cadastre o ponto certo no ✏️.`
                            :doMapa?`Tirada do mapa do OpenStreetMap — o nome aparece em um só lugar na região, então a rua é esta (${kmTxt}). Abre no meio dela, sem o número.`
                            :c?.tipo==="manual"?`Cadastrada à mão neste número${quando?" em "+quando:""}`
                            :c?.tipo==="manual-rua"?`Rua cadastrada à mão${quando?" em "+quando:""} — abre no ponto marcado, o número não foi informado`
                            :c?.ligacao?`Coordenada exata — ligação da Sabesp neste número, setor ${c.sf}`
                            :c?.tipo==="exato"?`Coordenada exata — ${c.obs} execução${c.obs>1?"ões":""} neste número, dispersão ${c.desvio} m`
                            :c?.tipo==="interpolado"?`Número não mapeado — posição calculada entre os nº ${c.entre[0]} e ${c.entre[1]}, que já foram executados`
                            :c?.tipo==="vizinho"?`Número não mapeado — abre no vizinho conhecido mais próximo, ${c.casas} número${c.casas>1?"s":""} de distância`
                            :c?.tipo==="rua"?`Número não mapeado e a rua não tem número na base — abre no meio dela (${c.obs} execuções, dispersão ${c.desvio} m)`
                            :"Fora da base — abre uma busca por texto no Google Maps";
                  return <>
                    <span onClick={e=>{e.stopPropagation();abrirNoMapa(r);}} title={dica}
                      style={{cursor:"pointer",textDecoration:"underline",textDecorationStyle:c?.tipo==="exato"||manual?"solid":"dotted",textDecorationColor:cor,textUnderlineOffset:3}}>
                      <span style={{color:cor,marginRight:4}}>{manual?"📌":doMapa?(c.longa?"⚠️":"🗺️"):c?"📍":"🔍"}</span>
                      {String(r["Endereço"]).trim()}, {r["Número"]}{r["Complemento"]?" - "+String(r["Complemento"]).trim():""}
                    </span>
                    {podeCadastrar&&<span onClick={e=>{e.stopPropagation();setCadastrando(r);}}
                      title={c?"Corrigir esta coordenada à mão":"Cadastrar a coordenada desta rua à mão"}
                      style={{cursor:"pointer",marginLeft:7,fontSize:11,opacity:c?0.35:0.85,userSelect:"none"}}
                      onMouseEnter={e=>(e.currentTarget.style.opacity=1)}
                      onMouseLeave={e=>(e.currentTarget.style.opacity=c?0.35:0.85)}>✏️</span>}
                  </>;})()
                 :<>{String(r["Endereço"]).trim()}, {r["Número"]}{r["Complemento"]?" - "+String(r["Complemento"]).trim():""}</>}</td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`}}>{r["Bairro"]}
                {larga&&r["Município"]&&<div data-os-municipio style={{fontSize:10.5,color:C.textDim,marginTop:1}}>{r["Município"]}</div>}</td>
              {!larga&&<td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`}}>{r["Município"]}</td>}
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,fontWeight:600,whiteSpace:larga?"nowrap":undefined,color:tempo(r["Tempo Residual"])==="fora"?C.red:C.green}}>
                {r["Tempo Residual"]}
                {/* de qual régua veio o prazo. Só a sigla, sem tooltip:
                    o Bryan pediu assim em 15/10 — a marca basta, a
                    explicação em cima do mouse só atrapalhava a leitura. */}
                {r.__regua==="IDG"
                  ? <span style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super",letterSpacing:0.3}}>IDG</span>
                  : <span style={{marginLeft:5,fontSize:9,color:C.textDim,opacity:.5,verticalAlign:"super"}}>G</span>}
              </td>
              {equipes&&(()=>{const q=equipeDe(r); if(!q) return <td style={{borderBottom:nt?"none":`1px solid ${C.border}`}}/>;
                const nota=notaDaEquipe(q), certo=q.com;
                return <td data-os-equipe={certo?"com":sabeEquipe?"sem":"nao-sei"} style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,minWidth:150,maxWidth:250,lineHeight:1.3}}>
                  <span style={{fontWeight:certo?700:500,color:certo?C.green:C.textDim}}>{textoDaEquipe(q,sabeEquipe)}</span>
                  {nota&&<div data-os-equipe-nota style={{fontSize:10.5,color:C.textDim,marginTop:2,lineHeight:1.35}}>{nota}</div>}
                </td>;})()}
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`}}>{r["Status da OS"]}</td>
            </tr>
            {/* A nota ocupa uma linha inteira, com faixa ambar na borda.
                Ela nao some nem encolhe: e o unico jeito de alcancar
                quem abriu a tela sem saber que havia algo a saber. */}
            {nt&&<tr style={{background:FUNDO_NOTA}}>
              <td colSpan={cols.length+1} onClick={()=>setEditando({linha:r,nota:nt})}
                style={{padding:"0 12px 8px 12px",borderBottom:`1px solid ${C.border}`,cursor:"pointer",
                  boxShadow:`inset 3px 0 0 ${COR_NOTA}`}}>
                {/* Nota costuma ser curta. Autor e data vao na mesma
                    linha, depois de uma barra, para o bloco nao ficar
                    mais alto que a propria OS. */}
                <div style={{display:"flex",gap:9,flexWrap:"wrap",alignItems:"center",paddingLeft:2}}>
                  {(nt.tags||[]).map(t=><Etiqueta key={t} id={t} dia={t==="AGENDADO"?nt.agendado_para:null} quem={t==="PRIORIDADE"?nt.prioridade_por:null} pequena/>)}
                  {/* As herdadas vêm depois das próprias e dizem de onde
                      vieram no título: a etiqueta é verdadeira, mas
                      ninguém a pôs nesta etapa, e quem for desmarcar
                      precisa saber que o lugar é a outra. */}
                  {(nt.herdadas||[]).map(t=><span key={t} title={`Etiqueta da OS ${nt.numero_os} — marcada em outro serviço dela`} style={{opacity:.85}}><Etiqueta id={t} pequena/></span>)}
                  {nt.nota&&<span style={{fontSize:13,color:C.text,lineHeight:1.45,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{nt.nota}</span>}
                  <span style={{fontSize:11,color:C.textDim}}>
                    {nt.soHerdada
                      ? <>| etiqueta da OS · sem observação neste serviço</>
                      : <>| {nt.autor_nome||nt.autor_email||"autor não registrado"} · {fmtDate(nt.atualizado_em)}</>}
                    {nt.outraTss&&<span style={{color:C.amber}}> · registrada em {nt.outraTss}</span>}
                  </span>
                </div>
              </td>
            </tr>}
            {/* O histórico do ponto, aberto pelo botão do número. Uma linha por
                passagem da `execucao`, agrupada por OS, da mais recente
                para a mais antiga. Mostra TUDO que passou pelo ponto,
                sem filtrar família: o que conta como reincidência de
                verdade ainda não foi decidido, e esconder linha aqui
                seria decidir calado. O que não foi executado aparece
                apagado, com o motivo. */}
            {pontoAberto===chavePonto(r)&&pontoPorLinha[i]&&(()=>{const h=pontoPorLinha[i];
              return <tr style={{background:"rgba(167,139,250,0.05)"}}>
              <td colSpan={cols.length+1} style={{padding:"9px 14px 12px 44px",borderBottom:`1px solid ${C.border}`,
                boxShadow:"inset 3px 0 0 #a78bfa"}}>
                <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>
                  <span style={{color:"#c4b5fd",fontWeight:700}}>PDE {h.pde}</span>
                  {" · "}{h.n} outra{h.n>1?"s":""} OS neste ponto
                  {" · "}de {fmtDiaFull(h.desde)} a {fmtDiaFull(h.ate)}
                  <span style={{opacity:.7}}> · só o que já teve baixa; serviço ainda aberto em outra OS não aparece aqui</span>
                </div>
                <table style={{borderCollapse:"collapse",fontSize:12}}>
                  <tbody>{h.os.map(o=>o.linhas.map((l,k)=>
                    <tr key={o.numero+"|"+k} style={{opacity:l.ex===false?0.6:1}}>
                      <td style={{padding:"2px 14px 2px 0",whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{fmtDiaFull(l.dia)}</td>
                      <td style={{padding:"2px 14px 2px 0",whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",color:k===0?C.accent:C.textDim,fontWeight:k===0?600:400}}>{o.numero}</td>
                      <td style={{padding:"2px 14px 2px 0",color:C.text}}>{l.tss||"—"}</td>
                      <td style={{padding:"2px 14px 2px 0",color:l.ex===false?C.amber:C.textMuted}}>
                        {l.ex===false?(l.res||l.tse||"não executado"):(l.tse||l.res||"—")}</td>
                      <td style={{padding:"2px 0",whiteSpace:"nowrap",color:C.textDim}}>{l.eq||""}</td>
                    </tr>))}</tbody>
                </table>
              </td>
            </tr>;})()}
            </React.Fragment>;})}</tbody>
        </table>}
        {exec&&<ExecutadosDaBusca consulta={exec} onBuscarOS={onBuscarOS}/>}
      </div>
    </div>
    {cadastrando&&<CoordModal linha={cadastrando} sess={sess}
      onClose={()=>setCadastrando(null)}
      onSalvou={()=>{
        setCadastrando(null);
        // A rua saiu do cache ao salvar; recarrega e repinta a tabela.
        carregarRuas(sorted.map(r=>ruaKey(r["Endereço"]))).then(()=>setCoordVer(v=>v+1));
      }}/>}
    {editando&&<NotaModal linha={editando.linha} nota={editando.nota} sess={sess}
      onClose={()=>setEditando(null)}
      onSalvou={()=>{
        setEditando(null);
        // A OS saiu do cache ao gravar; recarrega e repinta a tabela.
        carregarNotas(sorted.map(r=>String(r["Número OS"]||"").trim())).then(()=>setNotaVer(v=>v+1));
      }}/>}
  </div>;
}
