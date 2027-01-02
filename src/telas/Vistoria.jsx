/* ════════════════════════════════════════════════════════════
   Vistoria.jsx — a vistoria de vazamento: a janelinha do aviso, a tela do vistoriador e os cartões.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { RESULTADOS, VEICULOS, chaveVist, estadoDe, aguardando, restaDe, ordenar, contar, paraAnunciar, linhaDaNota, juntarNota, tagsComVeiculo, linhaDaCarteira, temLinhaDeVistoria, lerVistorias, acatar, concluir, lerFotos as lerFotosVist, assinarFotos as assinarFotosVist, subirFoto as subirFotoVist, apagarFoto as apagarFotoVist, situacaoPush, ligarPush, desligarPush, ehIOS, casaBusca, placar, duracao, lerParaPlacar, lerHistoricoDoImovel, resumoDoImovel, VISTORIA_DESDE } from "../vistoria.js";
import { horaRobo } from "../robos.js";
import {
  FONTE_UI, numStyle, C, A, idDaSessao, corDaTag, NOTA_REG, notaCache, carregarNotas, acharNota,
  salvarNota, padronizarNota, veVistoria
} from "../nucleo.jsx";


/* ── Vazamento de água novo: os links e o som. A janelinha e a tela
   das vistorias vêm logo abaixo (VISTORIA DE VAZAMENTO). ── */
/* Link do mapa: pelo NOSSO ponto (ligacao/PDE → lat,long) quando houver;
   senão cai no endereço escrito. A coordenada do GEOCALL não entra. */
function linkMapaVaz(a){
  if(a.latitude!=null && a.longitude!=null)
    return "https://www.google.com/maps/search/?api=1&query="+a.latitude+","+a.longitude;
  const end=[a.endereco,a.numero,a.bairro,a.municipio].filter(Boolean).join(", ");
  return end ? "https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(end) : "";
}
/* Mensagem pronta para o grupo do vistoriador. WhatsApp não deixa
   mandar direto para um grupo por link, então abre com o texto pronto
   e a pessoa escolhe o grupo. */
function textoWhatsVaz(a){
  const L=["💧 *Vazamento de água novo*"];
  const end=(a.endereco||"")+(a.numero?", "+a.numero:"");
  const loc=[a.bairro,a.municipio].filter(Boolean).join(" · ");
  if(end) L.push("📍 "+end+(loc?"  ("+loc+")":""));
  else if(loc) L.push("📍 "+loc);
  const l2=["OS "+a.numero_os];
  if(a.ato) l2.push("ATO "+a.ato);
  if(a.tempo_residual) l2.push("resta "+a.tempo_residual);
  L.push(l2.join(" · "));
  if(a.telefone) L.push("☎ "+a.telefone);
  const m=linkMapaVaz(a);
  if(m) L.push(m);
  return L.join("\n");
}
function linkWhatsVaz(a){ return "https://wa.me/?text="+encodeURIComponent(textoWhatsVaz(a)); }

/* Som curto estilo "mensagem nova", sintetizado — sem arquivo para
   hospedar. O navegador só deixa tocar depois de um clique na página;
   no uso normal a pessoa já clicou, então sai. Na prévia, se não soar,
   é só clicar uma vez na tela que o próximo toca. */
function tocarPloin(){
  /* TRÊS TOQUES RÁPIDOS E AGUDOS, NO VOLUME MÁXIMO. (Bryan, 26/12/2026:
     "gostei muito dele, mas está um pouco baixo para os vistoriadores";
     ouviu seis opções e escolheu a última, a "insistente".) O som de
     antes eram duas notas puras a um quarto do volume. Cada nota leva
     quatro harmônicos: é o que faz aparecer em alto-falante de celular.
     A soma dos pesos (1,95) vezes 0,48 fica logo abaixo do teto — subir
     daqui distorce em vez de aumentar. */
  try{
    const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
    const ac=new AC();
    const nota=(hz,t,dur)=>[[1,1],[2,0.5],[3,0.3],[4,0.15]].forEach(([k,peso])=>{
      const o=ac.createOscillator(), g=ac.createGain();
      o.type="sine"; o.frequency.value=hz*k; o.connect(g); g.connect(ac.destination);
      const s=ac.currentTime+t;
      g.gain.setValueAtTime(0.0001,s);
      g.gain.exponentialRampToValueAtTime(0.48*peso,s+0.01);
      g.gain.exponentialRampToValueAtTime(0.0015*peso,s+dur);
      o.start(s); o.stop(s+dur+0.01);
    });
    [0,0.45,0.9].forEach(t=>{ nota(988,t,0.16); nota(1319,t+0.16,0.22); });
    setTimeout(()=>{try{ac.close();}catch{}},1900);
  }catch{}
}
function loadAnunciadosVaz(){try{const d=localStorage.getItem("vaz-anunciados-v1");return d?new Set(JSON.parse(d)):new Set();}catch{return new Set();}}
function saveAnunciadosVaz(s){try{localStorage.setItem("vaz-anunciados-v1",JSON.stringify([...s].slice(-800)));}catch{}}

export function useVistorias(ativo){
  const [lista,setLista]=useState([]);
  const [semEstado,setSemEstado]=useState(false);
  const [erro,setErro]=useState("");
  const [lido,setLido]=useState(false);
  const [pisca,setPisca]=useState(0);
  const anunciados=useRef(null);
  const teste=useMemo(()=>{try{return !!new URLSearchParams(location.search).get("testealerta");}catch{return false;}},[]);

  const recarregar=useCallback(async()=>{
    if(teste){
      // Prévia sem robô e sem banco: quatro vazamentos de mentira, um em cada estado.
      const h=n=>new Date(Date.now()+n*3600000).toISOString();
      setLista([
        {numero_os:"TESTE0001",tss:"VAZAMENTO DE AGUA LEITO PAVIMENTADO",ato:"32",endereco:"RUA MANGA NATAL",numero:"124",bairro:"V NATAL",municipio:"SÃO PAULO",telefone:"11977429090",latitude:-23.76077667,longitude:-46.70323167,detectado_em:h(-1),prazo_em:h(23)},
        {numero_os:"TESTE0002",tss:"VAZAMENTO DE AGUA NO PASSEIO",ato:"24",endereco:"AVENIDA DE MENTIRA",numero:"2500",bairro:"JD EMILIA",municipio:"EMBU-GUAÇU",telefone:"11988887777",detectado_em:h(-3),prazo_em:h(4),acatado_em:h(-0.5),acatado_nome:"VISTORIADOR"},
        {numero_os:"TESTE0003",tss:"VAZAMENTO DE AGUA NO PASSEIO",ato:"32",endereco:"RUA DE TESTE",numero:"7",bairro:"JD TESTE",municipio:"SÃO PAULO",detectado_em:h(-6),prazo_em:h(-2),vistoriado_em:h(-1),vistoriado_nome:"VISTORIADOR",resultado:"NAO_AGUA",observacao:"É ESGOTO, NÃO É ÁGUA."},
      ]);
      setLido(true); return;
    }
    try{
      const r=await lerVistorias();
      setLista(r.lista); setSemEstado(r.semEstado); setErro(""); setLido(true);
    }catch(e){ setErro(e.message||String(e)); }
  },[teste]);

  useEffect(()=>{
    if(!ativo) return;
    recarregar();
    const id=setInterval(recarregar,60000);   // de minuto em minuto, no NOSSO banco (barato)
    return ()=>clearInterval(id);
  },[ativo,recarregar]);

  useEffect(()=>{
    if(!lido) return;
    if(!anunciados.current) anunciados.current=loadAnunciadosVaz();
    const novos=paraAnunciar(lista,anunciados.current);
    if(!novos.length) return;
    novos.forEach(a=>anunciados.current.add(chaveVist(a)));
    saveAnunciadosVaz(anunciados.current);
    tocarPloin(); setPisca(Date.now());
  },[lista,lido]);

  return { lista, semEstado, erro, lido, recarregar, pisca, teste };
}

/* (Bryan, 26/12/2026: "as vezes ele atrapalha o modal, fica na frente, seria
   bom ter como minimizar ele ou deixar atrás do modal".) As duas coisas:
   camada 900, ABAIXO de todo modal (o menor é 1000), e o "–" que a encolhe
   para uma pastilha com o número. A escolha fica no navegador (vaz-min-v1);
   minimizada ela continua piscando e o som continua tocando. */
export function JanelaVazamento({lista,pisca,onAbrir}){
  const c=useMemo(()=>contar(lista||[]),[lista]);
  const [min,setMin]=useState(()=>{try{return localStorage.getItem("vaz-min-v1")==="1";}catch{return false;}});
  const trocar=v=>{setMin(v);try{localStorage.setItem("vaz-min-v1",v?"1":"0");}catch{}};
  if(!(c.pendente+c.acatado)) return null;
  const vencidos=(lista||[]).filter(a=>aguardando(a)&&restaDe(a).vencido).length;
  // Quem a põe no canto é o `data-avisos-canto` do App (as duas janelinhas, empilhadas).
  const base={position:"relative",zIndex:900,pointerEvents:"auto",cursor:"pointer",background:C.card,border:"1px solid "+C.accent,
    boxShadow:"0 8px 24px rgba(0,0,0,0.45)",color:C.text,fontFamily:FONTE_UI,animation:"vazEntra .35s ease, vazPisca 1.4s ease-in-out "+(pisca?3:0)};
  if(min) return (
    <button key={"m"+pisca} data-vaz-min="1" onClick={()=>trocar(false)} title="Mostrar o aviso de vistoria"
      style={{...base,display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:999}}>
      <span style={{fontSize:14}}>💧</span>
      <span style={{...numStyle,fontSize:15,fontWeight:800,color:c.pendente?C.amber:C.text}}>{c.pendente}</span>
    </button>
  );
  return (
    <div key={pisca} data-vaz-janela="1" onClick={onAbrir} title="Abrir as vistorias" role="button"
      style={{...base,width:300,maxWidth:"calc(100vw - 32px)",textAlign:"left",borderRadius:8,overflow:"hidden"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,padding:"8px 12px",background:C.accentBg,borderBottom:"1px solid "+C.border}}>
        <span style={{fontSize:16}}>💧</span>
        <span style={{fontSize:13,fontWeight:800,color:C.accent,flex:1}}>Vistoria de vazamento</span>
        <span style={{fontSize:11,color:C.textMuted}}>abrir ›</span>
        <button data-vaz-minimizar="1" onClick={e=>{e.stopPropagation();trocar(true);}} title="Minimizar o aviso"
          style={{width:24,height:22,lineHeight:1,padding:0,borderRadius:5,border:"1px solid "+C.border,background:C.card,color:C.text,fontSize:15,fontWeight:800,cursor:"pointer",fontFamily:FONTE_UI}}>–</button>
      </div>
      <div style={{padding:"10px 12px",display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap"}}>
        <span style={{...numStyle,fontSize:26,fontWeight:800,color:c.pendente?C.amber:C.text,lineHeight:1}}>{c.pendente}</span>
        <span style={{fontSize:13,color:C.text,fontWeight:600}}>aguardando vistoria</span>
        <span style={{fontSize:12,color:C.textMuted,width:"100%"}}>
          {c.acatado>0&&<span>{c.acatado} com o vistoriador a caminho</span>}
          {c.acatado>0&&vencidos>0&&" · "}
          {vencidos>0&&<span style={{color:C.red,fontWeight:700}}>{vencidos} com o prazo vencido</span>}
        </span>
      </div>
    </div>
  );
}

const COR_ESTADO={pendente:"amber",acatado:"accent",vistoriado:"green",fechado:"textDim"};
const NOME_ESTADO={pendente:"Pendente",acatado:"A caminho",vistoriado:"Vistoriado",fechado:"Saiu da lista"};
const fmtQuando=iso=>{try{const d=new Date(iso),p=n=>String(n).padStart(2,"0");return `${p(d.getDate())}/${p(d.getMonth()+1)} ${p(d.getHours())}:${p(d.getMinutes())}`;}catch{return "";}};
const fmtDia=iso=>{const m=String(iso||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}/${m[1]}`:String(iso||"");};
const botaoVist=(ativo,cor)=>({flex:"1 1 0",minWidth:96,minHeight:46,padding:"10px 12px",borderRadius:8,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:FONTE_UI,
  border:"1px solid "+(ativo?cor:C.border),background:ativo?A(cor,"22"):C.cardAlt,color:ativo?cor:C.text});

/* A VISTORIA VIRA A OBSERVAÇÃO E A ETIQUETA DO SERVIÇO NO PENDENTE.
   Um lugar só, usado na hora de concluir e no acerto automático (abaixo).
   Só a OBSERVAÇÃO passa pelo padronizador (caixa alta, acentos): passando
   a linha inteira, o "14:16" da hora virava "14: 16". */
async function gravarNotaDaVistoria(a,linha,sess,{resultado,veiculo,obs,quem,quando}){
  const os=String(a.numero_os).trim(), tssCart=String(linha["TSS"]).trim();
  notaCache.delete(os); await carregarNotas([os]);
  if(!notaCache.has(os)) throw new Error("não consegui ler as observações desta OS");
  const nota=acharNota(os,tssCart), propria=nota&&!nota.soHerdada?nota:null;
  const texto=juntarNota(propria?.nota,
    linhaDaNota({resultado,veiculo,observacao:String(obs||"").trim()?padronizarNota(obs).replace(/[.\s]+$/,""):"",quem,quando}));
  await salvarNota(os,tssCart,texto,sess,linha,tagsComVeiculo(propria?.tags,resultado,veiculo),propria?.agendado_para||null,propria?.prioridade_por||null);
}
/* O ACERTO: vistoria concluída cuja observação NÃO chegou ao Pendente.
   (Bryan, 25/12/2026: "o vistoriador correu uma vistoria, finalizou ela e
   a vistoria não subiu para o pendente".) A vistoria aparece em até 5
   minutos (robô próprio) e a carteira é de hora em hora: quem vistoria
   rápido conclui ANTES de a OS existir na carteira, e a nota não tinha
   onde ser escrita — o aviso só aparecia no celular dele. Agora quem
   pode vistoriar (ou é admin), com o site aberto, escreve a nota assim
   que a OS aparece na carteira, com o nome e a hora de quem vistoriou.
   Uma tentativa por vistoria por página aberta; nota que já tem a linha
   VISTORIA não é tocada. */
export function useAcertoNotasVistoria({vist,rows,sess,ligado,aoGravar}){
  const feitos=useRef(new Set());
  useEffect(()=>{
    if(!ligado||!sess?.access_token||!veVistoria(sess?.perfil)||vist.semEstado||vist.teste||!rows?.length) return;
    const pend=vist.lista.filter(a=>estadoDe(a)==="vistoriado"&&a.resultado&&!feitos.current.has(chaveVist(a)))
      .map(a=>({a,linha:linhaDaCarteira(rows,a)})).filter(x=>x.linha);
    if(!pend.length) return;
    for(const {a} of pend) feitos.current.add(chaveVist(a));
    (async()=>{
      let gravou=0;
      /* AS OBSERVAÇÕES DE TODAS, NUM PEDIDO SÓ (02/01/2027). Era um pedido por
         vistoria, um depois do outro, em TODA abertura do site: medido no banco
         de verdade, 28 vistorias concluídas eram 28 pedidos e 5,6 s. Quem for
         de fato gravar relê a própria OS logo antes (`gravarNotaDaVistoria`). */
      const todas=[...new Set(pend.map(({a})=>String(a.numero_os).trim()))];
      for(const os of todas) notaCache.delete(os);
      await carregarNotas(todas);
      for(const {a,linha} of pend){
        try{
          const os=String(a.numero_os).trim();
          if(!notaCache.has(os)){ feitos.current.delete(chaveVist(a)); continue; }   // a leitura falhou: tenta na próxima
          const nota=acharNota(os,String(linha["TSS"]).trim()), propria=nota&&!nota.soHerdada?nota:null;
          if(temLinhaDeVistoria(propria?.nota)) continue;
          await gravarNotaDaVistoria(a,linha,sess,{resultado:a.resultado,veiculo:a.veiculo,obs:a.observacao,quem:a.vistoriado_nome,quando:a.vistoriado_em});
          gravou++;
        }catch(e){ console.warn("Nota da vistoria "+a.numero_os+":",e.message||e); }
      }
      if(gravou&&aoGravar) aoGravar();
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[vist.lista,rows,ligado,sess?.access_token]);
}
function VistoriaCartao({a,fotos,urls,podeAgir,semEstado,teste,sess,rows,aoMudar,aoAcatar,aoAviso}){
  const est=estadoDe(a), cor=C[COR_ESTADO[est]], resta=restaDe(a);
  /* O acatado já nasce ABERTO para quem age: é o serviço em que o
     vistoriador está trabalhando, e ao tocar em "Estou indo" o cartão
     muda de aba (é desenhado de novo) — fechado, ele teria de procurar. */
  const [aberto,setAberto]=useState(()=>est==="acatado"&&podeAgir&&!semEstado&&!teste&&String(a.acatado_por||"")===String(idDaSessao(sess)||"-"));
  const [editando,setEditando]=useState(false);
  const [resultado,setResultado]=useState(a.resultado||"");
  const [veiculo,setVeiculo]=useState(a.veiculo||"");
  const [obs,setObs]=useState(a.observacao||"");
  const [ocupado,setOcupado]=useState("");
  const [msg,setMsg]=useState(null);   // {erro?, texto}
  const agir=podeAgir&&!semEstado&&!teste;
  /* O SERVIÇO TEM DONO. (Bryan, 24/12/2026: "o que podemos fazer para
     dois vistoriadores não pegarem o mesmo serviço?") Quem manda é o
     banco (sql/vistoria_trava.sql): o primeiro que toca fica, o segundo
     é recusado. A tela só acompanha: no serviço que OUTRO pegou não há
     formulário; o administrador vê um "soltar", para o vistoriador que
     pegou e sumiu. */
  /* O HISTÓRICO DO IMÓVEL (28/12/2026): o que já foi feito naquele
     endereço, pelo PDE, para o vistoriador chegar sabendo se é
     reincidente. Só é lido quando o cartão abre. `undefined` = ainda
     não li; `null` = não consegui (não mostra nada — "sem histórico"
     seria uma afirmação); lista = o que o banco respondeu. */
  const [hist,setHist]=useState(undefined);
  useEffect(()=>{ if(!aberto||!a.pde||teste||hist!==undefined) return; let vivo=true;
    lerHistoricoDoImovel(a.pde).then(h=>{ if(vivo) setHist(h); });
    return()=>{vivo=false;}; },[aberto,a.pde,teste,hist]);
  const imovel=useMemo(()=>Array.isArray(hist)?resumoDoImovel(hist,a.numero_os):null,[hist,a.numero_os]);
  const [verImovel,setVerImovel]=useState(false);
  const meuId=idDaSessao(sess);
  const deOutro=(est==="acatado"&&!!a.acatado_por&&String(a.acatado_por)!==String(meuId||"-"))
              ||(est==="vistoriado"&&!!a.vistoriado_por&&String(a.vistoriado_por)!==String(meuId||"-"));
  const souAdmin=!!sess?.perfil?.admin;
  const formAberto=agir&&(aguardando(a)||editando)&&!(deOutro&&est==="acatado");
  const fazer=async(rotulo,fn)=>{ setOcupado(rotulo); setMsg(null); try{ await fn(); }catch(e){ setMsg({erro:true,texto:e.message||String(e)}); } setOcupado(""); };

  const enviarFotos=ev=>{
    const arqs=[...(ev.target.files||[])]; ev.target.value="";
    if(!arqs.length) return;
    fazer("foto",async()=>{
      let n=0;
      for(const f of arqs){ n++; setOcupado(`enviando foto ${n} de ${arqs.length}…`); await subirFotoVist(a,f,sess?.perfil?.nome||sess?.perfil?.email||null); }
      await aoMudar();
    });
  };
  const falta=!resultado?"escolha o resultado":(resultado==="AGUA"&&!veiculo)?"diga se é caminhão, carro ou moto":!fotos.length?"envie ao menos uma foto":"";
  const concluirAgora=()=>fazer("concluindo…",async()=>{
    await concluir(a,{resultado,veiculo,observacao:obs});
    /* A vistoria vira a OBSERVAÇÃO e a ETIQUETA do serviço no Pendente.
       É o segundo passo e pode falhar sem desfazer o primeiro: a vistoria
       já está gravada, e a tela diz que a nota não foi. */
    let aviso="";
    try{
      const linha=linhaDaCarteira(rows,a);
      if(NOTA_REG) aviso="A vistoria ficou gravada. A observação do Pendente não foi escrita porque a tela está numa regional à parte.";
      else if(!linha) aviso="A vistoria ficou gravada. Esta OS ainda não está na carteira do Pendente (ela é atualizada de hora em hora): a observação de lá será escrita sozinha quando a OS entrar.";
      else await gravarNotaDaVistoria(a,linha,sess,{resultado,veiculo,obs,quem:sess?.perfil?.nome,quando:Date.now()});
    }catch(e){ aviso="A vistoria ficou gravada, mas a observação do Pendente NÃO foi escrita: "+(e.message||e); }
    setEditando(false);
    await aoMudar(true);
    if(aviso) setMsg({erro:true,texto:aviso});
  });

  return (
    <div data-vist={a.numero_os} style={{background:C.card,border:"1px solid "+(est==="pendente"&&resta.vencido?C.redBorder:C.border),borderLeft:"4px solid "+cor,borderRadius:8,overflow:"hidden"}}>
      <button onClick={()=>setAberto(v=>!v)} style={{display:"block",width:"100%",textAlign:"left",background:"transparent",border:"none",padding:"12px 14px",cursor:"pointer",color:C.text,fontFamily:FONTE_UI}}>
        <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:16,fontWeight:700,lineHeight:1.25}}>{a.endereco?(a.endereco+(a.numero?", "+a.numero:"")):<span style={{color:C.textMuted}}>endereço ainda não lido — OS {a.numero_os}</span>}</div>
            <div style={{fontSize:13,color:C.textMuted,marginTop:2}}>{[a.bairro,a.municipio].filter(Boolean).join(" · ")}</div>
          </div>
          <span style={{fontSize:18,color:C.textDim,lineHeight:1}}>{aberto?"▾":"▸"}</span>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:8,fontSize:12}}>
          <span style={{padding:"2px 9px",borderRadius:99,fontWeight:800,color:cor,border:"1px solid "+cor,background:A(cor,"18")}}>{NOME_ESTADO[est]}</span>
          {aguardando(a)&&resta.texto&&<span style={{...numStyle,fontWeight:700,color:resta.vencido?C.red:C.text}}>{resta.vencido?"vencido há "+resta.texto.replace(/^-/,""):"resta "+resta.texto}{resta.aprox?" (na hora em que o robô viu)":""}</span>}
          {est==="acatado"&&<span style={{color:C.textMuted}}>{a.acatado_nome||"vistoriador"} desde {fmtQuando(a.acatado_em)}</span>}
          {est==="vistoriado"&&<span style={{fontWeight:800,color:a.resultado==="AGUA"?C.accent:C.amber}}>{(RESULTADOS.find(r=>r.id===a.resultado)||{}).curto}{a.veiculo?" — "+a.veiculo:""}</span>}
          {fotos.length>0&&<span style={{color:C.textMuted}}>📷 {fotos.length}</span>}
        </div>
      </button>

      {aberto&&<div style={{padding:"0 14px 14px",borderTop:"1px solid "+C.border}}>
        <div style={{fontSize:13,color:C.textMuted,marginTop:10,display:"flex",gap:"4px 14px",flexWrap:"wrap"}}>
          <span>OS <b style={{...numStyle,color:C.text}}>{a.numero_os}</b></span>
          {a.ato&&<span>ATO {a.ato}</span>}
          <span>{a.tss}</span>
          {a.complemento&&<span>compl. {a.complemento}</span>}
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:10}}>
          {linkMapaVaz(a)&&<a href={linkMapaVaz(a)} target="_blank" rel="noreferrer" style={{...botaoVist(false,C.accent),flex:"0 1 auto",textDecoration:"none",display:"inline-flex",alignItems:"center",color:C.accent,borderColor:C.accent}}>📍 Abrir no mapa</a>}
          {a.telefone&&<a href={"tel:"+String(a.telefone).replace(/\D/g,"")} style={{...botaoVist(false,C.accent),flex:"0 1 auto",textDecoration:"none",display:"inline-flex",alignItems:"center"}}>☎ {a.telefone}{a.solicitante?" · "+String(a.solicitante).split(" ")[0]:""}</a>}
          {a.endereco&&<a href={linkWhatsVaz(a)} target="_blank" rel="noreferrer" style={{...botaoVist(false,C.accent),flex:"0 1 auto",textDecoration:"none",display:"inline-flex",alignItems:"center",color:C.textMuted}}>📲 WhatsApp</a>}
        </div>

        {imovel&&<div data-vist-imovel={imovel.n} style={{marginTop:12,padding:"9px 11px",borderRadius:6,border:"1px solid "+(imovel.vazamentos?C.amber:C.border),background:imovel.vazamentos?C.amberBg:"transparent",fontSize:13}}>
          <div style={{fontWeight:700,color:imovel.vazamentos?C.amber:C.text}}>🏠 Este imóvel já teve {imovel.n} {imovel.n===1?"outro serviço":"outros serviços"}
            {imovel.vazamentos>0&&<> — {imovel.vazamentos} de vazamento de água</>}</div>
          <div style={{color:C.textMuted,marginTop:2}}>{imovel.recentes>0?imovel.recentes+" nos últimos 90 dias":"nenhum nos últimos 90 dias"} · o último em {fmtDia(imovel.lista[0].dia)}</div>
          <div style={{marginTop:6,display:"flex",flexDirection:"column",gap:4}}>
            {imovel.lista.slice(0,verImovel?50:3).map((l,i)=><div key={i} data-imovel-linha style={{color:C.text,lineHeight:1.35}}>
              <b style={numStyle}>{fmtDia(l.dia)}</b> · {l.tss}{l.res?<span style={{color:C.textMuted}}> — {l.res}</span>:null}</div>)}
          </div>
          {imovel.lista.length>3&&<button onClick={()=>setVerImovel(v=>!v)} style={{marginTop:6,background:"none",border:"none",padding:0,color:C.accent,fontSize:13,cursor:"pointer",textDecoration:"underline",fontFamily:FONTE_UI}}>{verImovel?"ver menos":"ver os "+imovel.lista.length}</button>}
        </div>}
        {Array.isArray(hist)&&!imovel&&<div data-vist-imovel="0" style={{marginTop:10,fontSize:12,color:C.textDim}}>🏠 Nenhum outro serviço neste imóvel no histórico.</div>}

        {est==="acatado"&&a.fechado_em&&<div data-saiu-geocall style={{marginTop:12,padding:"8px 10px",borderRadius:6,border:"1px solid "+C.amber,color:C.amber,fontSize:13,fontWeight:700}}>⚠ Este serviço saiu da lista do GEOCALL em {fmtQuando(a.fechado_em)} (executado, cancelado ou mudou de situação). A vistoria ainda pode ser concluída aqui.</div>}
        {est==="fechado"&&<div style={{marginTop:12,fontSize:13,color:C.textMuted}}>Saiu da lista do GEOCALL em {fmtQuando(a.fechado_em)} sem vistoria (executado, cancelado ou mudou de situação).</div>}

        {est==="vistoriado"&&!editando&&<div style={{marginTop:12,fontSize:14}}>
          <div><b>{(RESULTADOS.find(r=>r.id===a.resultado)||{}).rotulo}</b>{a.veiculo?" — resolve com "+a.veiculo:""}</div>
          {a.observacao&&<div style={{marginTop:4,color:C.text,whiteSpace:"pre-wrap"}}>{a.observacao}</div>}
          <div style={{marginTop:6,fontSize:13,color:C.textMuted}}>Vistoriador: <b style={{color:C.text}}>{a.vistoriado_nome||"—"}</b> · {fmtQuando(a.vistoriado_em)}{a.fechado_em?" · já saiu da lista do GEOCALL":""}</div>
        </div>}

        {(fotos.length>0||formAberto)&&<div style={{marginTop:12}}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(92px,1fr))",gap:8}}>
            {fotos.map(f=><div key={f.id} style={{position:"relative",aspectRatio:"1",background:C.cardAlt,borderRadius:6,overflow:"hidden",border:"1px solid "+C.border}}>
              {urls[f.caminho]?<a href={urls[f.caminho]} target="_blank" rel="noreferrer"><img src={urls[f.caminho]} alt="foto da vistoria" style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/></a>
                :<div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100%",fontSize:11,color:C.textDim}}>abrindo…</div>}
              {formAberto&&<button onClick={()=>fazer("apagando…",async()=>{await apagarFotoVist(f);await aoMudar();})} title="apagar esta foto"
                style={{position:"absolute",top:3,right:3,width:26,height:26,borderRadius:99,border:"none",background:"rgba(0,0,0,0.65)",color:"#fff",fontSize:15,cursor:"pointer",lineHeight:1}}>×</button>}
            </div>)}
            {/* DOIS BOTÕES (Bryan, 24/12/2026: "acessar a câmera para tirar a
                foto da vistoria na hora"). O capture="environment" abre a
                câmera de trás direto; sem ele o celular oferece a galeria.
                No computador os dois abrem a escolha de arquivo. */}
            {formAberto&&<label data-foto="camera" style={{aspectRatio:"1",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,border:"2px solid "+C.accent,background:C.accentBg,borderRadius:6,color:C.accent,fontSize:12,fontWeight:700,cursor:"pointer",textAlign:"center",padding:4}}>
              <span style={{fontSize:24}}>📷</span>Tirar foto
              <input type="file" accept="image/*" capture="environment" onChange={enviarFotos} disabled={!!ocupado} style={{display:"none"}}/>
            </label>}
            {formAberto&&<label data-foto="galeria" style={{aspectRatio:"1",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,border:"2px dashed "+C.border,borderRadius:6,color:C.textMuted,fontSize:12,fontWeight:700,cursor:"pointer",textAlign:"center",padding:4}}>
              <span style={{fontSize:22}}>🖼</span>Galeria
              <input type="file" accept="image/*" multiple onChange={enviarFotos} disabled={!!ocupado} style={{display:"none"}}/>
            </label>}
          </div>
        </div>}

        {agir&&est==="acatado"&&deOutro&&<div data-de-outro style={{marginTop:12,fontSize:13,color:C.textMuted}}>
          Este serviço está com <b style={{color:C.text}}>{a.acatado_nome||"outro vistoriador"}</b> desde {fmtQuando(a.acatado_em)}.
          {souAdmin&&<> <button onClick={()=>fazer("soltando…",async()=>{await acatar(a,true);await aoMudar();})} disabled={!!ocupado} style={{background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,padding:0,textDecoration:"underline"}}>soltar para outro pegar</button></>}
        </div>}
        {formAberto&&<div style={{marginTop:14,display:"flex",flexDirection:"column",gap:12}}>
          {est==="pendente"&&<button onClick={()=>fazer("marcando…",async()=>{
              try{ await acatar(a); }
              catch(e){ if(aoAviso) aoAviso(e.message||String(e)); await aoMudar(); throw e; }
              await aoMudar(); if(aoAcatar)aoAcatar(); })} disabled={!!ocupado} style={{...botaoVist(false,C.accent),flex:"none",borderColor:C.accent,color:C.accent}}>🚗 Estou indo</button>}
          {est==="acatado"&&<div style={{fontSize:13,color:C.textMuted}}>A caminho desde {fmtQuando(a.acatado_em)} ({a.acatado_nome||"—"}) · <button onClick={()=>fazer("desfazendo…",async()=>{await acatar(a,true);await aoMudar();})} disabled={!!ocupado} style={{background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,padding:0,textDecoration:"underline"}}>não vou mais</button></div>}
          <div>
            <div style={{fontSize:12,fontWeight:700,color:C.textMuted,marginBottom:6,letterSpacing:"0.04em"}}>O QUE É?</div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              {RESULTADOS.map(r=><button key={r.id} onClick={()=>{setResultado(r.id);if(r.id!=="AGUA")setVeiculo("");}} style={botaoVist(resultado===r.id,r.id==="AGUA"?C.accent:C.amber)}>{r.rotulo}</button>)}
            </div>
          </div>
          {resultado==="AGUA"&&<div>
            <div style={{fontSize:12,fontWeight:700,color:C.textMuted,marginBottom:6,letterSpacing:"0.04em"}}>RESOLVE COM</div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              {VEICULOS.map(v=><button key={v} onClick={()=>setVeiculo(v)} style={botaoVist(veiculo===v,corDaTag(v))}>{v==="CARRO PEQUENO"?"CARRO":v}</button>)}
            </div>
          </div>}
          <textarea value={obs} onChange={e=>setObs(e.target.value)} placeholder="Observação (opcional)" rows={3}
            style={{width:"100%",boxSizing:"border-box",padding:"10px 12px",borderRadius:8,border:"1px solid "+C.border,background:C.cardAlt,color:C.text,fontSize:15,fontFamily:FONTE_UI,resize:"vertical"}}/>
          <button onClick={concluirAgora} disabled={!!falta||!!ocupado}
            style={{minHeight:50,borderRadius:8,border:"none",fontSize:16,fontWeight:800,fontFamily:FONTE_UI,cursor:falta||ocupado?"default":"pointer",
              background:falta||ocupado?C.border:C.green,color:falta||ocupado?C.textMuted:"#04130c"}}>
            {ocupado||(falta?"Para concluir: "+falta:(editando?"Gravar a correção":"Concluir vistoria"))}</button>
          {editando&&<button onClick={()=>{setEditando(false);setResultado(a.resultado||"");setVeiculo(a.veiculo||"");setObs(a.observacao||"");}} style={{background:"none",border:"none",color:C.textMuted,cursor:"pointer",fontSize:13}}>cancelar a correção</button>}
        </div>}

        {agir&&est==="vistoriado"&&!editando&&(!deOutro||souAdmin)&&<button onClick={()=>setEditando(true)} style={{marginTop:10,background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,padding:0,textDecoration:"underline"}}>corrigir esta vistoria</button>}
        {ocupado&&!formAberto&&<div style={{marginTop:8,fontSize:13,color:C.textMuted}}>{ocupado}</div>}
        {msg&&<div style={{marginTop:10,padding:"8px 10px",borderRadius:6,fontSize:13,background:msg.erro?C.redBg:C.greenBg,border:"1px solid "+(msg.erro?C.redBorder:C.greenBorder),color:msg.erro?C.red:C.green}}>{msg.texto}</div>}
      </div>}
    </div>
  );
}

/* A tela das vistorias: ocupa a janela inteira, como o Mapa, porque é
   usada no celular — sem a lateral e sem as tabelas do site em volta. */
/* A NOTIFICAÇÃO NO CELULAR ("estilo WhatsApp"). (Bryan, 25/12/2026: "no
   celular do vistoriador, aparecer uma notificação estilo whatsapp quando
   sair uma vistoria nova".) Uma linha em cima da lista, só para quem pode
   vistoriar: o botão de ativar NESTE aparelho, ou a frase de que está
   ligada. Cada aparelho ativa o seu. Quem manda o aviso é o robô. */
function SinoVistoria(){
  const [est,setEst]=useState(null);
  const [ocupado,setOcupado]=useState(false);
  const [erro,setErro]=useState("");
  useEffect(()=>{ let vivo=true; situacaoPush().then(e=>{ if(vivo) setEst(e); }).catch(()=>{ if(vivo) setEst("desligado"); }); return ()=>{ vivo=false; }; },[]);
  const fazer=async f=>{ setOcupado(true); setErro(""); try{ setEst(await f()); }catch(e){ setErro(e.message||String(e)); try{ setEst(await situacaoPush()); }catch{} } setOcupado(false); };
  if(!est||est==="nao-instalado"||est==="sem-chave") return null;
  const caixa={padding:"10px 12px",borderRadius:8,fontSize:13,border:"1px solid "+C.border,background:C.card,color:C.textMuted,display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"};
  return (
    <div data-sino={est} style={caixa}>
      {est==="ligado"&&<><span style={{flex:1,minWidth:180,color:C.text}}>🔔 Notificações <b>ligadas</b> neste aparelho.</span>
        <button onClick={()=>fazer(desligarPush)} disabled={ocupado} style={{background:"none",border:"none",color:C.textMuted,textDecoration:"underline",cursor:"pointer",fontSize:13,padding:0}}>desligar</button></>}
      {est==="desligado"&&<><span style={{flex:1,minWidth:180}}>Receba um aviso no celular quando sair vistoria nova, mesmo com o site fechado.</span>
        <button data-sino-ativar onClick={()=>fazer(ligarPush)} disabled={ocupado} style={{minHeight:42,padding:"8px 14px",borderRadius:8,border:"1px solid "+C.accent,background:C.accentBg,color:C.accent,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:FONTE_UI}}>{ocupado?"ativando…":"🔔 Ativar notificações"}</button></>}
      {est==="ios-instalar"&&<span>🔔 Para receber notificação no iPhone: toque em <b>Compartilhar</b> (o quadrado com a seta), depois em <b>Adicionar à Tela de Início</b>. Abra o site pelo ícone novo, entre de novo e ative aqui.</span>}
      {est==="bloqueado"&&<span>🔕 As notificações estão <b>bloqueadas</b> para este site neste aparelho. Libere nas configurações do navegador e volte aqui.</span>}
      {est==="sem-suporte"&&<span>🔕 Este navegador não recebe notificação{ehIOS()?" (o iPhone precisa do iOS 16.4 ou mais novo)":""}.</span>}
      {erro&&<span style={{flexBasis:"100%",color:C.red}}>{erro}</span>}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   O PLACAR DA VISTORIA (28/12/2026) — o que a vistoria rendeu.
   A conta é do `placar`, no src/vistoria.js. Só o escritório vê (o
   login que só tem a Vistoria não tem o botão). Lê uma vez tudo o que
   o robô viu desde o corte e troca de período sem voltar ao banco. */
function PlacarVistoria(){
  const [dados,setDados]=useState(null);
  const [erro,setErro]=useState("");
  const [periodo,setPeriodo]=useState("mes");
  const ler=useCallback(()=>{ setErro(""); lerParaPlacar(VISTORIA_DESDE).then(setDados).catch(e=>setErro(e.message||String(e))); },[]);
  useEffect(()=>{ler();},[ler]);
  const faixa=useMemo(()=>{
    const d=new Date(), ini=(a,m)=>new Date(a,m,1).getTime();
    if(periodo==="mes") return {iniMs:ini(d.getFullYear(),d.getMonth()),fimMs:ini(d.getFullYear(),d.getMonth()+1)};
    if(periodo==="anterior") return {iniMs:ini(d.getFullYear(),d.getMonth()-1),fimMs:ini(d.getFullYear(),d.getMonth())};
    return {};
  },[periodo]);
  const p=useMemo(()=>placar(dados||[],faixa),[dados,faixa]);
  const pc=(n,t)=>t?Math.round(100*n/t)+"%":"—";
  const caixa=(rotulo,valor,cor,sub,attr)=><div {...{[attr]:valor}} style={{flex:"1 1 130px",padding:"10px 12px",borderRadius:8,border:"1px solid "+C.border,background:C.card}}>
    <div style={{fontSize:12,color:C.textMuted,fontWeight:600}}>{rotulo}</div>
    <div style={{...numStyle,fontSize:26,fontWeight:800,color:cor,lineHeight:1.2}}>{valor}</div>
    <div style={{fontSize:12,color:C.textDim}}>{sub}</div></div>;
  const barra=(rotulo,n,total,cor,attr)=><div {...{[attr]:n}} style={{display:"flex",alignItems:"center",gap:10,fontSize:14}}>
    <span style={{flex:"0 0 150px"}}>{rotulo}</span>
    <span style={{flex:1,height:10,borderRadius:99,background:C.cardAlt,overflow:"hidden"}}><span style={{display:"block",height:"100%",width:(total?100*n/total:0)+"%",background:cor}}/></span>
    <b style={{...numStyle,flex:"0 0 74px",textAlign:"right"}}>{n} <span style={{fontWeight:400,color:C.textMuted,fontSize:12}}>{pc(n,total)}</span></b></div>;
  const bloco={padding:"12px 14px",borderRadius:8,border:"1px solid "+C.border,background:C.card,display:"flex",flexDirection:"column",gap:9};
  const titulo={fontSize:13,fontWeight:800,color:C.textMuted};
  const PERIODOS=[["mes","Este mês"],["anterior","Mês passado"],["tudo","Desde o começo"]];
  return <div data-placar style={{display:"flex",flexDirection:"column",gap:10}}>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
      {PERIODOS.map(([id,nome])=><button key={id} data-placar-periodo={id} onClick={()=>setPeriodo(id)} style={{minHeight:38,padding:"0 14px",borderRadius:8,cursor:"pointer",fontFamily:FONTE_UI,fontSize:13,fontWeight:700,
        border:"1px solid "+(periodo===id?C.accent:C.border),background:periodo===id?C.accentBg:"transparent",color:periodo===id?C.accent:C.textMuted}}>{nome}</button>)}
    </div>
    {erro&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.redBg,border:"1px solid "+C.redBorder,color:C.red}}>{erro} <button onClick={ler} style={{background:"none",border:"none",color:C.red,textDecoration:"underline",cursor:"pointer",fontSize:13}}>tentar de novo</button></div>}
    {!dados&&!erro&&<div style={{padding:24,textAlign:"center",color:C.textMuted}}>Contando as vistorias…</div>}
    {dados&&<>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        {caixa("Vazamentos que saíram",p.total,C.text,"no período","data-placar-total")}
        {caixa("Vistoriados",p.vistoriados,C.accent,pc(p.vistoriados,p.total)+" dos que saíram","data-placar-vistoriados")}
        {caixa("Saíram sem vistoria",p.semVistoria,p.semVistoria?C.amber:C.text,"executado ou cancelado antes","data-placar-sem")}
        {caixa("Aguardando",p.aguardando,C.text,"ainda abertos","data-placar-aguardando")}
      </div>
      {p.vistoriados===0
        ? <div style={{padding:24,textAlign:"center",color:C.textMuted,fontSize:15}}>Nenhuma vistoria feita nos vazamentos deste período.</div>
        : <>
          <div data-placar-caminhao={p.semCaminhao} style={{...bloco,borderColor:C.green}}>
            <div style={titulo}>CAMINHÃO DISPENSADO</div>
            <div style={{fontSize:15,lineHeight:1.4}}><b style={{...numStyle,fontSize:26,color:C.green}}>{p.semCaminhao}</b> de {p.vistoriados} vistorias <span style={{color:C.textMuted}}>({pc(p.semCaminhao,p.vistoriados)})</span></div>
            <div style={{fontSize:13,color:C.textMuted,lineHeight:1.5}}>Não era água: <b style={{color:C.text}}>{p.resultado.NAO_AGUA}</b> · Nada no local: <b style={{color:C.text}}>{p.resultado.NADA}</b> · Água que se resolve de moto ou carro pequeno: <b style={{color:C.text}}>{p.veiculo["MOTO"]+p.veiculo["CARRO PEQUENO"]}</b></div>
          </div>
          <div style={bloco}>
            <div style={titulo}>O QUE O VISTORIADOR ACHOU</div>
            {barra("É vazamento de água",p.resultado.AGUA,p.vistoriados,C.accent,"data-placar-agua")}
            {barra("Não é água",p.resultado.NAO_AGUA,p.vistoriados,C.amber,"data-placar-nao-agua")}
            {barra("Nada no local",p.resultado.NADA,p.vistoriados,C.textMuted,"data-placar-nada")}
          </div>
          {p.resultado.AGUA>0&&<div style={bloco}>
            <div style={titulo}>QUANDO É ÁGUA, RESOLVE COM</div>
            {VEICULOS.map(v=><div key={v}>{barra(v[0]+v.slice(1).toLowerCase(),p.veiculo[v],p.resultado.AGUA,C.accent,"data-placar-veiculo")}</div>)}
          </div>}
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {caixa("Tempo até a vistoria",duracao(p.tempoMin),C.text,"metade dos casos em até isso","data-placar-tempo")}
            {caixa("Antes de o prazo vencer",p.comPrazo?p.noPrazo+" de "+p.comPrazo:"—",C.text,p.comPrazo?pc(p.noPrazo,p.comPrazo)+" das vistorias":"sem prazo gravado","data-placar-noprazo")}
          </div>
          <div style={bloco}>
            <div style={titulo}>POR VISTORIADOR</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr auto auto auto",gap:"6px 16px",fontSize:14,alignItems:"baseline"}}>
              <span style={{fontSize:12,color:C.textDim}}>Nome</span><span style={{fontSize:12,color:C.textDim,textAlign:"right"}}>Vistorias</span><span style={{fontSize:12,color:C.textDim,textAlign:"right"}}>Tempo</span><span style={{fontSize:12,color:C.textDim,textAlign:"right"}}>Sem caminhão</span>
              {p.porVistoriador.map(q=><React.Fragment key={q.nome}>
                <span data-placar-quem={q.nome} style={{fontWeight:700,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{q.nome}</span>
                <b style={{...numStyle,textAlign:"right"}}>{q.n}</b><span style={{...numStyle,textAlign:"right"}}>{duracao(q.tempoMin)}</span><span style={{...numStyle,textAlign:"right"}}>{q.semCaminhao}</span>
              </React.Fragment>)}
            </div>
          </div>
        </>}
      <div style={{fontSize:12,color:C.textDim,lineHeight:1.5}}>Conta os vazamentos que <b>saíram</b> no período (pela data do pedido), a partir de 24/12/2026 às 11h. O tempo é do pedido até a vistoria concluída. "Caminhão dispensado" é o que o vistoriador marcou — não confere se o caminhão acabou indo.</div>
    </>}
  </div>;
}

export function VistoriaTela({vist,roboParado,sess,rows,particular,aoFechar,aoSair,aoGravarNota}){
  const podeAgir=veVistoria(sess?.perfil);
  const [filtro,setFiltro]=useState("aguardando");
  const [verPlacar,setVerPlacar]=useState(false);
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  const [erroFotos,setErroFotos]=useState("");
  const [aviso,setAviso]=useState("");
  /* Voltou para a tela (o celular estava no mapa, no telefone): relê a
     lista na hora, em vez de esperar o minuto — é quando o serviço que
     outro pegou ainda estaria aparecendo. */
  useEffect(()=>{ const f=()=>{ if(document.visibilityState==="visible") vist.recarregar(); };
    document.addEventListener("visibilitychange",f); window.addEventListener("focus",f);
    return ()=>{ document.removeEventListener("visibilitychange",f); window.removeEventListener("focus",f); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[vist.recarregar]);
  /* TRÊS ABAS: Aguardando (ninguém pegou) · Acatados · Vistoriados.
     (Bryan, 24/12/2026: "ter a aba Acatados e essa PARA O VISTORIADOR, ser
     particular, para um não ficar vendo o do outro".) Para o login que só
     tem a Vistoria (`particular`), o que OUTRO vistoriador acatou some da
     tela: não é dele e ninguém mais precisa pegar. O escritório vê todos,
     com o nome de quem acatou. É trava de TELA: pelo banco a lista é a
     mesma para toda conta liberada. */
  const meuId=idDaSessao(sess);
  const todos=useMemo(()=>ordenar(vist.lista).filter(a=>!(particular&&estadoDe(a)==="acatado"&&String(a.acatado_por||"")!==String(meuId||"-"))),[vist.lista,particular,meuId]);
  /* A busca vale para as TRÊS abas de uma vez, e os números das abas a
     acompanham: é o que diz em qual aba o endereço procurado está. */
  const [busca,setBusca]=useState("");
  const buscando=!!busca.trim();
  const lista=useMemo(()=>buscando?todos.filter(a=>casaBusca(a,busca)):todos,[todos,busca,buscando]);
  const c=useMemo(()=>contar(lista),[lista]);
  const chaveOs=useMemo(()=>lista.map(a=>a.numero_os).sort().join(","),[lista]);

  const lerAsFotos=useCallback(async()=>{
    if(vist.semEstado||vist.teste){ setFotos([]); return; }
    try{
      const fs=await lerFotosVist(lista.map(a=>a.numero_os));
      setFotos(fs); setErroFotos("");
      const faltam=fs.map(f=>f.caminho).filter(p=>!urls[p]);
      if(faltam.length){ const m=await assinarFotosVist(faltam); setUrls(u=>({...u,...m})); }
    }catch(e){ setErroFotos(e.message||String(e)); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[chaveOs,vist.semEstado,vist.teste]);
  useEffect(()=>{ lerAsFotos(); },[lerAsFotos]);
  useEffect(()=>{ const f=e=>{ if(e.key==="Escape"&&aoFechar) aoFechar(); }; window.addEventListener("keydown",f); return ()=>window.removeEventListener("keydown",f); },[aoFechar]);

  const fotosDe=a=>fotos.filter(f=>String(f.numero_os)===String(a.numero_os)&&String(f.tss)===String(a.tss));
  const aoMudar=async(gravouNota)=>{ await vist.recarregar(); await lerAsFotos(); if(gravouNota&&aoGravarNota) aoGravarNota(); };
  const FILTROS=[["aguardando","Aguardando",c.pendente],["acatado",particular?"Meus acatados":"Acatados",c.acatado],["vistoriado","Vistoriados",c.vistoriado]];
  const visiveis=lista.filter(a=>estadoDe(a)===(filtro==="aguardando"?"pendente":filtro));

  return (
    <div style={{position:"fixed",inset:0,zIndex:3500,background:C.bg,color:C.text,fontFamily:FONTE_UI,overflowY:"auto"}}>
      <div style={{position:"sticky",top:0,zIndex:2,background:C.headerBg,borderBottom:"1px solid "+C.border}}>
        <div style={{maxWidth:760,margin:"0 auto",padding:"10px 14px",display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:20}}>💧</span>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:16,fontWeight:800}}>Vistoria de vazamento</div>
            <div style={{fontSize:12,color:C.textMuted,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{sess?.perfil?.nome||sess?.perfil?.email||""}{podeAgir?"":" · só leitura"}</div>
          </div>
          {!particular&&!vist.teste&&!vist.semEstado&&<button data-placar-abrir onClick={()=>setVerPlacar(v=>!v)} title="O que a vistoria rendeu: quantos vistoriados, o que era e quanto demorou"
            style={{background:verPlacar?C.accentBg:C.card,border:"1px solid "+(verPlacar?C.accent:C.border),borderRadius:8,padding:"8px 12px",color:verPlacar?C.accent:C.text,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:FONTE_UI,whiteSpace:"nowrap"}}>{verPlacar?"← Vistorias":"📊 Placar"}</button>}
          {aoFechar&&<button onClick={aoFechar} style={{background:C.card,border:"1px solid "+C.border,borderRadius:8,padding:"8px 12px",color:C.text,fontSize:13,cursor:"pointer",fontFamily:FONTE_UI}}>✕ Fechar</button>}
          {aoSair&&<button onClick={aoSair} style={{background:"transparent",border:"1px solid "+C.border,borderRadius:8,padding:"8px 12px",color:C.textMuted,fontSize:13,cursor:"pointer",fontFamily:FONTE_UI}}>Sair</button>}
        </div>
        {!verPlacar&&<div style={{maxWidth:760,margin:"0 auto",padding:"0 14px 10px",display:"flex",gap:8}}>
          {FILTROS.map(([id,nome,n])=><button key={id} onClick={()=>setFiltro(id)} style={{flex:1,minHeight:42,borderRadius:8,cursor:"pointer",fontFamily:FONTE_UI,fontSize:14,fontWeight:700,
            border:"1px solid "+(filtro===id?C.accent:C.border),background:filtro===id?C.accentBg:"transparent",color:filtro===id?C.accent:C.textMuted}}>{nome} <span style={numStyle}>{n}</span></button>)}
        </div>}
        {!verPlacar&&<div style={{maxWidth:760,margin:"0 auto",padding:"0 14px 10px",display:"flex",gap:8,alignItems:"center"}}>
          <input data-vist-busca value={busca} onChange={e=>setBusca(e.target.value)} placeholder="🔎 Buscar pela rua, bairro ou OS" autoComplete="off" enterKeyHint="search"
            style={{flex:1,minWidth:0,minHeight:42,boxSizing:"border-box",borderRadius:8,padding:"0 12px",fontSize:16,fontFamily:FONTE_UI,
              background:C.card,color:C.text,border:"1px solid "+(buscando?C.accent:C.border),outline:"none"}}/>
          {buscando&&<button data-vist-busca-limpar onClick={()=>setBusca("")} title="Limpar a busca" style={{minHeight:42,minWidth:42,borderRadius:8,cursor:"pointer",background:"transparent",border:"1px solid "+C.border,color:C.textMuted,fontSize:15,fontFamily:FONTE_UI}}>✕</button>}
        </div>}
      </div>
      {verPlacar&&<div style={{maxWidth:760,margin:"0 auto",padding:"12px 14px 40px"}}><PlacarVistoria/></div>}
      {!verPlacar&&
      <div style={{maxWidth:760,margin:"0 auto",padding:"12px 14px 40px",display:"flex",flexDirection:"column",gap:10}}>
        {podeAgir&&!vist.teste&&!vist.semEstado&&<SinoVistoria/>}
        {vist.teste&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.amberBg,border:"1px solid "+C.amber,color:C.amber}}>Prévia com vazamentos de mentira (?testealerta=1). Os botões de agir ficam desligados.</div>}
        {roboParado&&<div data-vistoria-robo-parado style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.amberBg,border:"1px solid "+C.amber,color:C.amber}}>⚠ O robô que traz as vistorias está parado{roboParado.ultima_ok?` desde ${horaRobo(roboParado.ultima_ok)}`:""}. Vistoria nova pode não estar aparecendo aqui — avise o escritório.</div>}
        {vist.semEstado&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.amberBg,border:"1px solid "+C.amber,color:C.amber}}>A vistoria ainda não foi instalada no banco (sql/vistoria.sql). Por enquanto esta lista só mostra os vazamentos das últimas 12 horas, sem estado e sem botões.</div>}
        {vist.erro&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.redBg,border:"1px solid "+C.redBorder,color:C.red}}>{vist.erro} <button onClick={vist.recarregar} style={{background:"none",border:"none",color:C.red,textDecoration:"underline",cursor:"pointer",fontSize:13}}>tentar de novo</button></div>}
        {aviso&&<div data-aviso-vist onClick={()=>setAviso("")} style={{padding:"10px 12px",borderRadius:6,fontSize:14,fontWeight:700,background:C.amberBg||C.redBg,border:"1px solid "+(C.amber||C.red),color:C.amber||C.red,cursor:"pointer"}}>{aviso} <span style={{fontWeight:400,opacity:.8}}>· a lista foi atualizada · toque para fechar</span></div>}
        {erroFotos&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.redBg,border:"1px solid "+C.redBorder,color:C.red}}>{erroFotos}</div>}
        {!vist.lido&&!vist.erro&&<div style={{padding:24,textAlign:"center",color:C.textMuted}}>Lendo os vazamentos…</div>}
        {vist.lido&&!visiveis.length&&buscando&&<div data-vist-busca-vazia style={{padding:32,textAlign:"center",color:C.textMuted,fontSize:15}}>Nenhum serviço com “{busca.trim()}” nesta aba.{lista.length?" Veja os números das outras abas, em cima.":""}</div>}
        {vist.lido&&!visiveis.length&&!buscando&&<div style={{padding:32,textAlign:"center",color:C.textMuted,fontSize:15}}>{filtro==="aguardando"?"Nenhum vazamento aguardando vistoria.":"Nenhuma vistoria feita nos últimos 3 dias."}</div>}
        {visiveis.map(a=><VistoriaCartao key={chaveVist(a)} a={a} fotos={fotosDe(a)} urls={urls} podeAgir={podeAgir} semEstado={vist.semEstado} teste={vist.teste} sess={sess} rows={rows} aoMudar={aoMudar} aoAcatar={()=>{setAviso("");setFiltro("acatado");}} aoAviso={setAviso}/>)}
        {c.fechado>0&&filtro==="aguardando"&&!buscando&&<div style={{fontSize:12,color:C.textDim,textAlign:"center",marginTop:6}}>{c.fechado} saíram da lista do GEOCALL sem vistoria e não aparecem aqui.</div>}
      </div>}
    </div>
  );
}
