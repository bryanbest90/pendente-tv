/* ════════════════════════════════════════════════════════════
   Itinerario.jsx — a aba Itinerário e as janelas dela (equipes, canteiros, logins e serviços, sugerir).
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import { distribuir, gruposDaRota } from "../itinerarioDistribuir.js";
import { criarRede } from "../itinerarioRede.js";
import {
  fetch, SUBGRUPOS, FONTE_UI, numStyle, RAIO, familiaTssVisivel, VALID_ATCS, norm, matchTssLigacao,
  matchFamiliaVazamento, matchFamiliaEsgoto, matchFamiliaReposicao, C, A, fetchTssToFamiliaMap,
  tokenFresco, fmtDiaShort, carregarRuas, ruaKey, acharCoord, abrirNoMapa, TAGS_DA_OS, COR_NOTA,
  diaISO, minutosResiduais, fetchCanteiros, TIPOS_ORD, salvarEquipe, lerCoord, conferirCoord,
  lerAteOFim
} from "../nucleo.jsx";

// As TSS de asfalto já estavam escritas no subgrupo ASFALTO da família
// REPOSIÇÃO. Reaproveitadas aqui para a frente ASFALTO do itinerário:
// sem isso, tudo que é REPOSIÇÃO cai na frente REPOSIÇÃO e a equipe de
// asfalto nunca recebe serviço na sugestão.
const TSS_ASFALTO_NORM = new Set(
  ((SUBGRUPOS["REPOSIÇÃO"]||[]).find(g=>g.nome==="ASFALTO")?.tss||[]).map(norm));
const matchTssAsfalto = tss => TSS_ASFALTO_NORM.has(norm(tss||""));

/* ── Itinerário ───────────────────────────────────────────
   O que esta tela faz: separa o que PODE ser feito no dia,
   distribui entre as equipes daquele tipo de serviço juntando o que
   é perto, e põe em ordem de visita. A palavra final é sua: tudo
   que ela sugere pode ser tirado, trocado de equipe e reordenado.

   Três coisas nunca entram, e isso é regra dura, não preferência:
   OS com impedimento na nota (LAJE, GEOINFRA, CONVIAS), OS marcada
   para outro dia (AGENDADO), e OS que já está no itinerário de
   outra equipe no mesmo dia. Itinerário que manda equipe para um
   serviço travado perde a confiança da turma no primeiro dia.

   O que está guardado é o par (numero_os, tss) — o mesmo do resto
   do sistema — porque a mesma OS pode ter o vazamento com uma
   equipe e a reposição com outra.
   ───────────────────────────────────────────────────────── */
const TAGS_TRAVA=["LAJE","GEOINFRA","CONVIAS"];
const TIPOS_FAM=[            // usado quando a TSS ainda não tem tipo medido
  [/DESOBSTR/,"DESOBSTRUÇÃO"],[/ASFALT|CAPA|FRESAR/,"ASFALTO"],[/REPOR|REPOSI|PASSEIO|PISO|CONCRETO|BLOQUETE|GUIA|SARJETA/,"REPOSIÇÃO"],
  [/LIGAÇÃO DE ÁGUA|TRANSFORMAÇÃO|CAVALETE MULTIPLO|CAV MÚLTIPLO/,"LIGAÇÃO"],[/ESGOTO|POÇO|CAIXA/,"ESGOTO"],
  [/SUPRIMIR|REATIVAR|RELIGAR|HIDRÔMETRO|FALTA DE ÁGUA|REGISTRO DO CAVALETE/,"MOTO"],[/VAZAMENTO|RAMAL|REDE DE ÁGUA|CAVALETE/,"VAZAMENTO"],
];
const tipoDoServico=(tss,familia,mapa)=>mapa?.[String(tss||"").trim()]
  ||(TIPOS_FAM.find(([re])=>re.test(String(tss||"")+" "+String(familia||"")))||[])[1]||"OUTROS";

/* ── De que frente é cada TSS ──────────────────────────────
   Três informações dizem coisas diferentes e por isso entram em
   ordem diferente:

   1. O NOME DA TSS não deixa dúvida em alguns casos. "TRANSFORMAÇÃO
      LIG ..." é ligação, "DESOBSTRUIR ..." é desobstrução, "REPOR
      CAPA ASFALTICA" é asfalto — não importa quem executou. Essas
      valem sempre.
   2. A MEDIÇÃO (tss_tipo: que tipo de equipe mais fechou a TSS) vale
      quando é firme. FALTA DE ÁGUA LOCAL foi 100% da MOTO em 438
      execuções; PASSAR RAMAL DE ESGOTO PARA NOVA REDE, 100% de
      OBRAS. Palpite por família não tem o que corrigir nisso.
   3. A FAMÍLIA entra quando a medição está dividida, que é justo
      onde ela errava: LIGAÇÃO DE ÁGUA S/V aparecia como VAZAMENTO
      com 0,69 de confiança só porque a equipe de vazamento fecha
      ligação no meio do caminho.

   Acima de tudo isso vem a sua correção à mão (tss_tipo.tipo_manual,
   editada no botão Frentes): medição e família são palpite, e palpite
   não discute com quem viu o serviço.

   CAVALETE e HIDRÔMETRO ficam de fora das regras de família de
   propósito: são MOTO para umas equipes e VAZAMENTO para outras, e
   a medição resolve melhor (0,85 a 1,00 de confiança).
   ───────────────────────────────────────────────────────── */
const MEDICAO_FIRME=0.8;
// Vale sempre — o nome da TSS já diz o que o serviço é.
function tipoPorTss(tss){
  const t=String(tss||""), n=norm(t);
  if(matchTssLigacao(t)) return "LIGAÇÃO";
  if(/DESOBSTR/.test(n)) return "DESOBSTRUÇÃO";
  if(matchTssAsfalto(t)) return "ASFALTO";
  // NIVELAR POÇO / NIVELAR CAIXA DE PARADA: a frente das equipes NPV.
  // Só o que começa com NIVELAR, que não deixa dúvida — CONSTRUIR e
  // RECONSTRUIR POÇO são obras (8 de 9 execuções), e DESCOBRIR,
  // CONSERTAR e TAMPÃO você marca no botão Frentes se quiser.
  if(/^NIVELAR /.test(n)) return "NIVELAMENTO";
  return null;
}
// Só quando a medição está dividida (ou não existe).
function tipoPorFamilia(familia){
  if(matchFamiliaReposicao(familia)) return "REPOSIÇÃO";
  if(matchFamiliaEsgoto(familia)) return "ESGOTO";
  if(matchFamiliaVazamento(familia)) return "VAZAMENTO";
  return null;
}
// med = {tipo,conf,manual} da tabela tss_tipo, ou nada.
function frenteDaTss(tss,familia,med){
  return med?.manual                                   // sua correção manda
    || tipoPorTss(tss)
    || (med && med.conf>=MEDICAO_FIRME ? med.tipo : null)
    || tipoPorFamilia(familia)
    || med?.tipo
    || null;
}
// De onde veio a frente — para a tela dizer por que a TSS está ali.
function origemDaFrente(tss,familia,med){
  if(med?.manual) return "sua correção";
  if(tipoPorTss(tss)) return "nome do serviço";
  if(med&&med.conf>=MEDICAO_FIRME) return `medido ${Math.round(med.conf*100)}%`;
  if(tipoPorFamilia(familia)) return "família";
  if(med?.tipo) return `medido ${Math.round((med.conf??1)*100)}%`;
  return "—";
}
const distKm=(a,b)=>{const R=6371,r=x=>x*Math.PI/180;
  const h=Math.sin(r(b.lat-a.lat)/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(r(b.lon-a.lon)/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));};

async function fetchEquipes(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/equipe?select=*&order=tipo.asc,nome.asc",{headers:HEADERS});
  if(r.status===404) return null;                 // tabela ainda não criada
  if(!r.ok) throw new Error("equipe "+r.status);
  return r.json();
}
async function fetchTssTipo(){
  // tipo_manual pode não existir ainda (sql/frente_tss.sql): se a coluna
  // faltar o PostgREST devolve 400, e aí lemos sem ela.
  let r=await fetch(SUPABASE_URL+"/rest/v1/tss_tipo?select=tss,tipo,confianca,tipo_manual",{headers:HEADERS});
  if(!r.ok) r=await fetch(SUPABASE_URL+"/rest/v1/tss_tipo?select=tss,tipo,confianca",{headers:HEADERS});
  if(!r.ok) return {};
  // A confiança vem junto: é ela que decide quando a medição manda.
  const out={};for(const x of await r.json())
    out[String(x.tss).trim()]={tipo:x.tipo,conf:x.confianca==null?1:+x.confianca,manual:x.tipo_manual||null};
  return out;
}
// Grava (ou apaga, com tipo=null) a frente escolhida à mão para uma TSS.
// Upsert porque a TSS pode nunca ter sido executada e portanto não ter
// linha em tss_tipo — é justamente o caso das que chegam novas.
async function salvarFrenteTss(tss,tipo,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const nome=String(tss).trim();
  // PATCH primeiro, e só na coluna manual: a medição fica intacta, para
  // você poder voltar atrás sem perder o que foi contado no campo.
  const r=await fetch(SUPABASE_URL+`/rest/v1/tss_tipo?tss=eq.${encodeURIComponent(nome)}`,
    {method:"PATCH",headers:{...cab,"Prefer":"return=representation"},
     body:JSON.stringify({tipo_manual:tipo||null})});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  if((await r.json()).length||!tipo) return;
  // TSS que nunca foi executada não tem linha: nasce agora, sem medição
  // (confiança 0), só com a sua escolha.
  const p=await fetch(SUPABASE_URL+"/rest/v1/tss_tipo",{method:"POST",
    headers:{...cab,"Prefer":"return=minimal"},
    body:JSON.stringify([{tss:nome,tipo,confianca:0,execucoes:0,tipo_manual:tipo}])});
  if(!p.ok) throw new Error(`${p.status} ${await p.text()}`);
}
async function salvarCanteiro(id,campos,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+`/rest/v1/canteiro?id=eq.${encodeURIComponent(id)}`,
    {method:"PATCH",headers:{...cab,"Prefer":"return=representation"},
     body:JSON.stringify({...campos,atualizado_em:new Date().toISOString()})});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json())[0]||null;
}
// Lido até o fim: com todo serviço itinerado o dia passa fácil de mil
// linhas, e o PostgREST cortaria em mil sem avisar. A ordem termina na
// chave da tabela (dia, numero_os, tss).
async function fetchItinerario(dia){
  return lerAteOFim(SUPABASE_URL+`/rest/v1/itinerario?dia=eq.${dia}&select=*&order=equipe.asc,ordem.asc,numero_os.asc,tss.asc`);
}
async function salvarItinerario(dia,linhas,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const del=await fetch(SUPABASE_URL+`/rest/v1/itinerario?dia=eq.${dia}`,{method:"DELETE",headers:cab});
  if(!del.ok) throw new Error(`${del.status} ${await del.text()}`);
  if(!linhas.length) return;
  const res=await fetch(SUPABASE_URL+"/rest/v1/itinerario",{method:"POST",headers:{...cab,"Prefer":"return=minimal"},
    body:JSON.stringify(linhas)});
  if(!res.ok) throw new Error(`${res.status} ${await res.text()}`);
}

/* ── ORDEM DAS ETAPAS DENTRO DA MESMA OS ──────────────────
   A OS entra na carteira com UMA TSS; executar essa TSS gera outra
   com o mesmo número de OS. Enquanto as duas estão abertas, a de
   baixo não pode ir antes da de cima — não se repõe o asfalto de um
   buraco que ainda está aberto.

   Os três níveis saíram da tabela execucao (ago/set, 1.083 OS que
   tiveram mais de uma frente executada), não de palpite. Contando
   em quantas OS a primeira frente veio antes da segunda:
     VAZAMENTO   -> ASFALTO      508   (ao contrário: 0)
     ESGOTO      -> ASFALTO      165   (ao contrário: 1)
     NIVELAMENTO -> ASFALTO      121   (ao contrário: 0)
     VAZAMENTO   -> REPOSIÇÃO    322   (ao contrário: 10)
     REPOSIÇÃO   -> ASFALTO       98   (ao contrário: 30)
   Entre os serviços do nível 1 NÃO há ordem: ESGOTO e VAZAMENTO se
   invertem 175 x 58, MOTO e VAZAMENTO 35 x 23. Ali quem entra
   primeiro é quem tem o prazo pior, e disso o passo do PRAZO já
   cuida. Só o que é acabamento de buraco tem ordem obrigatória.

   REPOSIÇÃO -> ASFALTO tem 30 inversões em 128 — acontece de verdade,
   mas a maioria manda. Quem discordar tira a OS da espera na mão, que
   o botão + da lista continua aceitando.

   Medido na carteira de 25/09: segura 2 pares OS+TSS em 764, os dois
   capa asfáltica atrás da base (REPOR CONCRETO num, REPOR SARJETA e
   REPOR GUIA no outro). É pouco porque é raro a OS ter duas etapas
   abertas ao mesmo tempo — 10 OS em 752. O valor da trava não é o
   volume: é não mandar a equipe de asfalto para um buraco aberto.
   ───────────────────────────────────────────────────────── */
// As frentes que abrem o buraco. OUTROS fica FORA de propósito: frente
// não resolvida não é etapa anterior conhecida, e 117 das 764 linhas da
// carteira caem em OUTROS hoje — deixá-las segurando a reposição
// travaria serviço à toa. Etapa 0 = não segura ninguém e não é segurada.
const ABRE=new Set(["VAZAMENTO","LIGAÇÃO","ESGOTO","DESOBSTRUÇÃO","NIVELAMENTO","OBRAS","MOTO"]);
// A etapa sai do NOME da TSS, não da frente — e isso é de propósito.
// A frente responde "de que turma é o serviço" e está medida em quem
// executou; a etapa responde "que lugar ele ocupa na obra". As duas
// discordam num caso real: REPOR PASSEIO ADJACENTE CIMENTADO, REPOR
// PISO INTERNO CIMENTADO e REPOR ASFALTO A FRIO estão medidos como
// VAZAMENTO, porque é a turma do vazamento que os executa — o que é
// verdade sobre a turma e errado sobre a etapa. Se a etapa saísse da
// frente, esses três iriam segurar a reposição da própria OS.
// Os dois subgrupos de REPOSIÇÃO já são a lista curada: ASFALTO é
// acabamento, PISO é base.
const etapaDaTss=(tss,familia,tipo)=>{
  if(matchTssAsfalto(tss)) return 3;                       // acabamento
  if(/^REPOR /.test(norm(tss))) return 2;                  // base
  if(matchFamiliaReposicao(familia)) return 2;             // família da Sabesp
  if(tipo==="ASFALTO") return 3;                           // só se o nome não disse nada
  if(tipo==="REPOSIÇÃO") return 2;
  return ABRE.has(tipo)?1:0;
};

/* ── Cadastro da equipe ───────────────────────────────────
   O que a equipe atende sai daqui, e é o que o Sugerir obedece.

   Dois níveis, de propósito. A FRENTE é o que resolve 95% dos
   casos: marcou VAZAMENTO, a equipe recebe todas as TSS de
   vazamento, inclusive as que forem cadastradas amanhã. A exceção
   por TSS é para o resto: a equipe de asfalto que também faz
   passeio, a de ligação que não faz cavalete múltiplo. Cadastrar
   153 TSS na mão em 59 equipes ninguém faz duas vezes — por isso a
   frente é a base e a TSS é o remendo.
   ───────────────────────────────────────────────────────── */
function EquipeModal({equipe,equipes,canteiros,tssTipo,sess,onClose,onSalvou,modoNovo,aoAbrirServicos}){
  const [tipos,setTipos]=useState(()=>Array.isArray(equipe.tipos)&&equipe.tipos.length
    ?[...equipe.tipos]:(equipe.tipo&&equipe.tipo!=="OUTROS"?[equipe.tipo]:[]));
  const [extra,setExtra]=useState(()=>[...(equipe.tss_extra||[])]);
  const [bloq,setBloq]=useState(()=>[...(equipe.tss_bloqueado||[])]);
  const [osDia,setOsDia]=useState(equipe.os_por_dia||4);
  const [cant,setCant]=useState(equipe.canteiro_id||"");
  const [lider,setLider]=useState(equipe.lider||"");
  const [zap,setZap]=useState(equipe.whatsapp||"");
  const [ativa,setAtiva]=useState(equipe.ativa!==false);
  const [busca,setBusca]=useState("");
  const [copia,setCopia]=useState([]);            // outras equipes que recebem a mesma cobertura
  const [mostrarCopia,setMostrarCopia]=useState(false);
  const [erro,setErro]=useState("");
  const [indo,setIndo]=useState(false);

  const todasTss=useMemo(()=>Object.entries(tssTipo||{}).map(([tss,tipo])=>({tss,tipo}))
    .sort((a,b)=>a.tipo.localeCompare(b.tipo)||a.tss.localeCompare(b.tss)),[tssTipo]);
  const cobre=t=>(tipos.includes(t.tipo)&&!bloq.includes(t.tss))||extra.includes(t.tss);
  const virar=t=>{
    const daFrente=tipos.includes(t.tipo);
    if(cobre(t)){
      if(daFrente) setBloq(b=>[...new Set([...b,t.tss])]);
      setExtra(e=>e.filter(x=>x!==t.tss));
    }else{
      if(daFrente) setBloq(b=>b.filter(x=>x!==t.tss));
      else setExtra(e=>[...new Set([...e,t.tss])]);
    }
  };
  // Sem busca, mostra o que a equipe atende hoje. Com busca, mostra
  // tudo — é assim que se acrescenta TSS de outra frente.
  const visiveis=useMemo(()=>{
    const q=busca.trim().toUpperCase();
    const base=q?todasTss.filter(t=>t.tss.toUpperCase().includes(q)||t.tipo.includes(q))
      :todasTss.filter(t=>tipos.includes(t.tipo)||extra.includes(t.tss));
    return base.slice(0,400);
  },[todasTss,busca,tipos,extra]);
  const nCobertas=todasTss.filter(cobre).length;
  // Grupo = quem tem HOJE a mesma cobertura desta equipe. É o mesmo
  // critério que o Sugerir usa para agrupar, então o que aparece
  // marcado aqui é o grupo de verdade, não um rótulo à parte.
  const assinatura=eq=>{
    const tp=(Array.isArray(eq?.tipos)&&eq.tipos.length?eq.tipos:[eq?.tipo]).filter(Boolean);
    return [...tp].sort().join("|")+"§"+[...(eq?.tss_extra||[])].sort().join("|")
      +"§"+[...(eq?.tss_bloqueado||[])].sort().join("|");
  };
  const outras=useMemo(()=>(equipes||[]).filter(e=>e.nome!==equipe.nome&&e.ativa!==false)
    .sort((a,b)=>String(a.tipo).localeCompare(String(b.tipo))||a.nome.localeCompare(b.nome)),[equipes,equipe]);
  const mesmaAssinatura=useMemo(()=>{const alvo=assinatura(equipe);
    return outras.filter(e=>assinatura(e)===alvo).map(e=>e.nome);},[outras,equipe]);

  const gravar=async()=>{
    setIndo(true);setErro("");
    try{
      // MODO NOVO: o que o login faz é marcado em "Logins e serviços", e
      // este cadastro NÃO toca nisso. `tss_bloqueado` é a mesma coluna dos
      // serviços desmarcados lá: gravá-la daqui, pela conta das frentes,
      // desfaria calado o que foi marcado. Só vai o que é da equipe.
      if(modoNovo){
        const campos={os_por_dia:Math.max(1,+osDia||1),canteiro_id:cant||null,
          lider:lider.trim()||null,whatsapp:zap.trim()||null,ativa,atualizado_em:new Date().toISOString()};
        const eq=await salvarEquipe(equipe.nome,campos,sess);
        onSalvou([{...equipe,...(eq||{}),...campos}]);setIndo(false);return;
      }
      // A cobertura é o que se copia. Quanto cabe no dia, canteiro,
      // líder e whatsapp são de cada equipe e ficam de fora da cópia.
      const cobertura={tipos,tss_extra:extra,tss_bloqueado:bloq,
        tipo:tipos[0]||"OUTROS",               // frente principal: só agrupa a lista da tela
        atualizado_em:new Date().toISOString()};
      const eq=await salvarEquipe(equipe.nome,{...cobertura,
        os_por_dia:Math.max(1,+osDia||1),canteiro_id:cant||null,
        lider:lider.trim()||null,whatsapp:zap.trim()||null,ativa},sess);
      const salvas=[{...equipe,...(eq||{}),...cobertura}];
      for(const nome of copia){
        const o=await salvarEquipe(nome,cobertura,sess);
        const base=outras.find(x=>x.nome===nome)||{nome};
        salvas.push({...base,...(o||{}),...cobertura});
      }
      onSalvou(salvas);
    }catch(e){setErro(String(e.message||e)+(copia.length?" — confira quais equipes chegaram a ser salvas":""));}
    setIndo(false);
  };

  const campo={padding:"7px 10px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:620,maxHeight:"90vh",padding:20,display:"flex",flexDirection:"column",gap:14,overflow:"hidden"}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>{equipe.nome}</div>
        {modoNovo?<div data-cadastro-novo="1" style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          Aqui fica o que é da equipe: de onde sai, quanto aguenta no dia, líder e whatsapp.</div>
        :<div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          O Sugerir só oferece a esta equipe o que estiver marcado aqui. {nCobertas} serviços atendidos hoje.</div>}
      </div>

      <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",fontSize:12.5,color:C.textMuted}}>
        <label title={modoNovo?"Não é limite: é o peso do login na divisão. Quem aguenta mais fica com região maior.":""}
          style={{display:"flex",alignItems:"center",gap:6}}>Cabe no dia
          <input type="number" min={1} max={30} value={osDia} onChange={e=>setOsDia(e.target.value)} style={{...campo,width:64}}/></label>
        <label style={{display:"flex",alignItems:"center",gap:6}}>Sai de
          <select value={cant} onChange={e=>setCant(e.target.value)} style={campo}>
            <option value="">— sem canteiro —</option>
            {(canteiros||[]).map(k=><option key={k.id} value={k.id}>{k.nome}</option>)}
          </select></label>
        <label style={{display:"flex",alignItems:"center",gap:6}}>
          <input type="checkbox" checked={ativa} onChange={e=>setAtiva(e.target.checked)}/>ativa</label>
      </div>
      <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
        <input value={lider} onChange={e=>setLider(e.target.value)} placeholder="líder" style={{...campo,flex:1,minWidth:140}}/>
        <input value={zap} onChange={e=>setZap(e.target.value)} placeholder="whatsapp" style={{...campo,flex:1,minWidth:140}}/>
      </div>

      {modoNovo&&<div data-faz="1" style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"10px 12px",
        borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt}}>
        <div style={{flex:1,minWidth:200,fontSize:12.5,lineHeight:1.5,color:C.textMuted}}>
          <span style={{color:C.textDim}}>O que este login faz: </span>
          {Array.isArray(equipe.familias)&&equipe.familias.length
            ?<b style={{color:C.text}}>{equipe.familias.join(" · ")}</b>
            :<b style={{color:C.amber}}>sem família marcada — não recebe serviço do Sugerir</b>}
        </div>
        <button onClick={aoAbrirServicos} style={{fontSize:12.5,fontWeight:700,padding:"6px 12px",borderRadius:RAIO,cursor:"pointer",
          border:`1px solid ${A(C.accent,"55")}`,background:A(C.accent,"14"),color:C.accent}}>Mudar em Logins e serviços</button>
      </div>}

      {!modoNovo&&<div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>Frentes que esta equipe atende</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
          {TIPOS_ORD.map(t=>{const on=tipos.includes(t);
            return <span key={t} onClick={()=>setTipos(l=>on?l.filter(x=>x!==t):[...l,t])}
              style={{cursor:"pointer",padding:"4px 10px",borderRadius:RAIO,fontSize:12,userSelect:"none",
                border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentBg:"transparent",color:on?C.accent:C.textDim}}>{t}</span>;})}
        </div>
        {!tipos.length&&<div style={{fontSize:11.5,color:C.amber,marginTop:7}}>
          Sem frente marcada a equipe fica de fora do Sugerir e só recebe serviço na mão.</div>}
      </div>}

      {!modoNovo&&<div style={{display:"flex",flexDirection:"column",minHeight:0,flex:1}}>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:7}}>
          <div style={{fontSize:11.5,color:C.textDim,flex:1}}>Serviços — desmarque o que ela não faz, ou busque para acrescentar de outra frente</div>
          <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="buscar TSS" style={{...campo,width:180,padding:"5px 8px",fontSize:12}}/>
        </div>
        <div style={{overflowY:"auto",border:`1px solid ${C.border}`,borderRadius:RAIO,minHeight:120}}>
          {visiveis.map(t=>{const on=cobre(t);const fora=!tipos.includes(t.tipo);
            return <div key={t.tss} onClick={()=>virar(t)}
              style={{display:"flex",gap:8,alignItems:"center",padding:"6px 10px",cursor:"pointer",
                borderBottom:`1px solid ${C.border}`,fontSize:12.5,color:on?C.text:C.textDim}}>
              <input type="checkbox" readOnly checked={on} style={{pointerEvents:"none"}}/>
              <span style={{flex:1,minWidth:0}}>{t.tss}</span>
              <span style={{fontSize:10.5,color:fora?C.amber:C.textDim}}>{t.tipo}{fora&&on?" · exceção":""}</span>
            </div>;})}
          {!visiveis.length&&<div style={{padding:12,fontSize:12.5,color:C.textDim}}>
            {busca?"Nenhuma TSS com esse texto.":"Marque uma frente acima para ver os serviços."}</div>}
        </div>
        {(bloq.length>0||extra.length>0)&&<div style={{fontSize:11.5,color:C.textDim,marginTop:7}}>
          {extra.length>0&&<>{extra.length} exceção(ões) de outra frente</>}
          {extra.length>0&&bloq.length>0&&" · "}
          {bloq.length>0&&<>{bloq.length} TSS da frente desmarcada(s)</>}
        </div>}
      </div>}

      {!modoNovo&&tipos.length>0&&<div>
        <div onClick={()=>setMostrarCopia(v=>!v)} style={{cursor:"pointer",fontSize:11.5,color:C.accent,userSelect:"none"}}>
          {mostrarCopia?"▾":"▸"} Aplicar esta cobertura a outras equipes{copia.length?` — ${copia.length} marcada(s)`:""}</div>
        {mostrarCopia&&<div style={{marginTop:7}}>
          <div style={{display:"flex",gap:8,marginBottom:6,fontSize:11.5,alignItems:"center"}}>
            <span onClick={()=>setCopia(mesmaAssinatura)} style={{cursor:"pointer",color:mesmaAssinatura.length?C.accent:C.textDim}}>
              marcar as {mesmaAssinatura.length} que tinham a mesma cobertura</span>
            <span style={{color:C.border}}>|</span>
            <span onClick={()=>setCopia(outras.map(e=>e.nome))} style={{cursor:"pointer",color:C.textDim}}>todas</span>
            <span style={{color:C.border}}>|</span>
            <span onClick={()=>setCopia([])} style={{cursor:"pointer",color:C.textDim}}>limpar</span>
          </div>
          <div style={{maxHeight:150,overflowY:"auto",border:`1px solid ${C.border}`,borderRadius:RAIO}}>
            {outras.map(e=>{const on=copia.includes(e.nome);const igual=mesmaAssinatura.includes(e.nome);
              const cob=Array.isArray(e.tipos)&&e.tipos.length?e.tipos.join(", "):(e.tipo||"sem frente");
              return <div key={e.nome} onClick={()=>setCopia(l=>on?l.filter(x=>x!==e.nome):[...l,e.nome])}
                style={{display:"flex",gap:8,alignItems:"center",padding:"5px 10px",cursor:"pointer",
                  borderBottom:`1px solid ${C.border}`,fontSize:12.5,color:on?C.text:C.textDim}}>
                <input type="checkbox" readOnly checked={on} style={{pointerEvents:"none"}}/>
                <span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{e.nome}</span>
                <span style={{fontSize:10.5,color:igual?C.green:C.textDim,whiteSpace:"nowrap"}}>{igual?"mesma cobertura":cob}</span>
              </div>;})}
            {!outras.length&&<div style={{padding:10,fontSize:12.5,color:C.textDim}}>Nenhuma outra equipe ativa.</div>}
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:6,lineHeight:1.5}}>
            Copia só o que a equipe atende. Quanto cabe no dia, canteiro, líder e whatsapp continuam de cada uma.</div>
        </div>}
      </div>}
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>Erro ao salvar: {erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
        <button onClick={gravar} disabled={indo||!sess} title={sess?"":"Precisa estar logado"}
          style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,cursor:indo||!sess?"default":"pointer",
            border:`1px solid ${A(C.green,"55")}`,background:A(C.green,"14"),color:C.green,opacity:indo||!sess?0.5:1}}>{indo?"Salvando…":"Salvar"}</button>
      </div>
    </div>
  </div>;
}

/* ── Frente de cada serviço ────────────────────────────────
   A família continua sendo a que a Sabesp manda: a aba Pendente não
   muda uma linha. O que se corrige aqui é só a FRENTE — de que
   equipe é aquele serviço no itinerário. São duas perguntas
   diferentes que estavam presas numa só: NIVELAR POÇO DE
   INSPEÇÃO/VISITA é família de esgoto e frente de nivelamento, e
   antes disso não havia como dizer as duas coisas.

   A correção vale para o sistema todo, não para uma equipe: se você
   marcou que a TSS é de NIVELAMENTO, ela é de nivelamento para todas.
   A exceção de uma equipe só continua sendo no cadastro dela.
   ───────────────────────────────────────────────────────── */
function FrenteTssModal({linhas,sess,onClose,onSalvou}){
  const [busca,setBusca]=useState("");
  const [so,setSo]=useState(false);               // só as corrigidas à mão
  const [indo,setIndo]=useState(null);
  const [erro,setErro]=useState("");
  const visiveis=useMemo(()=>{
    const q=busca.trim().toUpperCase();
    return linhas.filter(l=>(!so||l.manual)
      &&(!q||l.tss.toUpperCase().includes(q)||String(l.familia||"").toUpperCase().includes(q)||l.frente.includes(q)))
      .sort((a,b)=>a.frente.localeCompare(b.frente)||a.tss.localeCompare(b.tss)).slice(0,400);
  },[linhas,busca,so]);
  const trocar=async(l,valor)=>{
    setIndo(l.tss);setErro("");
    try{ await salvarFrenteTss(l.tss,valor||null,sess); onSalvou(l.tss,valor||null); }
    catch(e){ setErro(`${l.tss}: ${e.message||e}`); }
    setIndo(null);
  };
  const campo={padding:"4px 7px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:12,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  const nMan=linhas.filter(l=>l.manual).length;
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:760,maxHeight:"90vh",padding:20,display:"flex",flexDirection:"column",gap:12,overflow:"hidden"}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Frente de cada serviço</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          A família fica como a Sabesp manda — a aba Pendente não muda. Aqui você só diz de que
          equipe é o serviço no itinerário. {linhas.length} serviços{nMan?`, ${nMan} corrigido(s) por você`:""}.</div>
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="buscar TSS, família ou frente"
          style={{...campo,flex:1,minWidth:200,padding:"6px 10px",fontSize:12.5}}/>
        <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>
          <input type="checkbox" checked={so} onChange={e=>setSo(e.target.checked)}/>só as que eu corrigi</label>
      </div>
      <div style={{overflowY:"auto",border:`1px solid ${C.border}`,borderRadius:RAIO,minHeight:140}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <tbody>{visiveis.map(l=><tr key={l.tss} style={{borderBottom:`1px solid ${C.border}`}}>
            <td style={{padding:"6px 10px",fontSize:12.5,color:C.text}}>{l.tss}</td>
            <td style={{padding:"6px 10px",fontSize:11,color:C.textDim,whiteSpace:"nowrap"}}>{l.familia||"—"}</td>
            <td style={{padding:"6px 10px",fontSize:10.5,color:l.manual?C.amber:C.textDim,whiteSpace:"nowrap"}}>{l.origem}</td>
            <td style={{padding:"6px 10px",width:150}}>
              <select value={l.manual||""} disabled={indo===l.tss||!sess}
                onChange={e=>trocar(l,e.target.value)}
                style={{...campo,width:"100%",color:l.manual?C.amber:C.textMuted}}>
                <option value="">{l.frente} (automático)</option>
                {[...TIPOS_ORD,"OUTROS"].map(t=><option key={t} value={t}>{t}</option>)}
              </select>
            </td>
          </tr>)}
          {!visiveis.length&&<tr><td style={{padding:12,fontSize:12.5,color:C.textDim}}>Nenhum serviço com esse texto.</td></tr>}
          </tbody>
        </table>
      </div>
      {!sess&&<div style={{fontSize:11.5,color:C.amber}}>Entre com sua conta para corrigir.</div>}
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>Erro ao salvar {erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
      </div>
    </div>
  </div>;
}

/* ── Canteiros ────────────────────────────────────────────
   Duas coisas dependem da coordenada do canteiro e nenhuma das duas
   avisa quando ela falta: a ordem de visita, que sem ponto de partida
   fica na ordem em que a OS foi escolhida, e o link de rota do
   WhatsApp, que simplesmente não aparece.

   Estava só no SQL (UPDATE canteiro SET lat=…), e por isso ficou
   parado. Aqui dá para resolver de duas formas: procurar o endereço
   na biblioteca do próprio sistema — que é o certo, porque ela sabe
   das ruas homônimas e das vielas que o Google não acha — ou colar a
   coordenada à mão quando o canteiro não tem ligação cadastrada, que
   é o caso provável de um pátio.
   ───────────────────────────────────────────────────────── */
function CanteiroModal({canteiros,sess,onClose,onSalvou}){
  const [erro,setErro]=useState("");
  const [indo,setIndo]=useState(null);
  const [form,setForm]=useState(()=>Object.fromEntries((canteiros||[]).map(k=>
    [k.id,{endereco:k.endereco||"",numero:"",lat:k.lat??"",lon:k.lon??"",colar:"",aviso:""}])));
  const mexer=(id,campos)=>setForm(f=>({...f,[id]:{...f[id],...campos}}));

  // A biblioteca é a fonte certa: mesma conta que o painel usa para
  // pôr a OS no mapa, com o mesmo acerto nas ruas de nome repetido.
  const buscar=id=>{
    const v=form[id];
    const c=acharCoord(v.endereco,v.numero);
    if(!c) return mexer(id,{aviso:"Esse endereço não está na biblioteca. Cole a coordenada do pátio à mão, embaixo."});
    mexer(id,{lat:c.lat,lon:c.lon,aviso:`Achei na biblioteca (${c.tipo}) — confira no mapa antes de salvar.`});
  };
  const colar=id=>{
    const c=lerCoord(form[id].colar);
    const e=conferirCoord(c);
    if(e==="trocado") return mexer(id,{lat:c.lon,lon:c.lat,aviso:"Latitude e longitude estavam trocadas — arrumei."});
    if(e) return mexer(id,{aviso:e});
    mexer(id,{lat:c.lat,lon:c.lon,aviso:"Coordenada lida."});
  };
  const gravar=async id=>{
    const v=form[id];
    setIndo(id);setErro("");
    try{
      const lat=v.lat===""?null:+v.lat, lon=v.lon===""?null:+v.lon;
      if(lat!=null&&lon!=null){
        const e=conferirCoord({lat,lon});
        if(e){ setErro(e==="trocado"?"Latitude e longitude parecem trocadas.":e); setIndo(null); return; }
      }
      const salvo=await salvarCanteiro(id,{endereco:v.endereco.trim()||null,lat,lon},sess);
      if(salvo) onSalvou(salvo);
      mexer(id,{aviso:"Salvo ✓"});
    }catch(e){ setErro(e.message||String(e)); }
    setIndo(null);
  };
  const campo={padding:"5px 8px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,
    color:C.text,fontSize:12,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:700,maxHeight:"90vh",padding:20,display:"flex",flexDirection:"column",gap:14,overflowY:"auto"}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Canteiros</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          De onde cada equipe sai de manhã. Sem a coordenada, a ordem de visita não sai do canteiro
          e o link de rota do WhatsApp não aparece — o resto do itinerário continua funcionando.</div>
      </div>
      {(canteiros||[]).map(k=>{const v=form[k.id]||{};const pronto=v.lat!==""&&v.lon!=="";
        return <div key={k.id} style={{border:`1px solid ${C.border}`,borderRadius:RAIO,padding:14,display:"flex",flexDirection:"column",gap:9}}>
        <div style={{display:"flex",alignItems:"baseline",gap:8}}>
          <div style={{fontSize:13.5,fontWeight:700,color:C.text}}>{k.nome}</div>
          <div style={{fontSize:11,color:pronto?C.green:C.amber}}>{pronto?"com coordenada":"sem coordenada"}</div>
          <div style={{flex:1}}/>
          <div style={{fontSize:11,color:C.textDim}}>atende {(k.municipios||[]).join(", ")||"todos"}</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <input value={v.endereco||""} onChange={e=>mexer(k.id,{endereco:e.target.value})} placeholder="rua do canteiro"
            style={{...campo,flex:1,minWidth:200}}/>
          <input value={v.numero||""} onChange={e=>mexer(k.id,{numero:e.target.value})} placeholder="nº"
            style={{...campo,width:70}}/>
          <button onClick={()=>buscar(k.id)} style={{...campo,cursor:"pointer",color:C.accent,borderColor:A(C.accent,"55"),background:C.accentBg,fontWeight:700}}>Buscar na biblioteca</button>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          <input value={v.colar||""} onChange={e=>mexer(k.id,{colar:e.target.value})}
            placeholder="ou cole a coordenada / o link do Google Maps"
            style={{...campo,flex:1,minWidth:220}}/>
          <button onClick={()=>colar(k.id)} style={{...campo,cursor:"pointer",color:C.textMuted}}>Ler</button>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          <input value={v.lat??""} onChange={e=>mexer(k.id,{lat:e.target.value})} placeholder="lat"
            style={{...campo,...numStyle,width:120}}/>
          <input value={v.lon??""} onChange={e=>mexer(k.id,{lon:e.target.value})} placeholder="lon"
            style={{...campo,...numStyle,width:120}}/>
          {pronto&&<a href={`https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lon}`} target="_blank" rel="noreferrer"
            style={{fontSize:11.5,color:C.accent}}>ver no mapa</a>}
          <div style={{flex:1}}/>
          <button onClick={()=>gravar(k.id)} disabled={indo===k.id||!sess}
            style={{...campo,cursor:sess?"pointer":"default",color:C.green,borderColor:A(C.green,"55"),background:A(C.green,"14"),
              fontWeight:700,opacity:sess?1:.45}}>{indo===k.id?"Salvando…":"Salvar"}</button>
        </div>
        {v.aviso&&<div style={{fontSize:11.5,color:v.aviso.includes("não está")?C.amber:C.green}}>{v.aviso}</div>}
      </div>;})}
      {!canteiros?.length&&<div style={{fontSize:12.5,color:C.textDim}}>
        A tabela <code>canteiro</code> ainda não existe no banco. Rode <code>sql/canteiro.sql</code> no Supabase.</div>}
      {!sess&&<div style={{fontSize:11.5,color:C.amber}}>Entre com sua conta para salvar.</div>}
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>Erro ao salvar: {erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
      </div>
    </div>
  </div>;
}

/* ── LOGINS E SERVIÇOS: QUEM FAZ O QUÊ ─────────────────────
   (Bryan, 11/12/2026: "a questão dos logins aqui é muito confusa...
   o dono do login é demitido, a Sabesp não cancela o login dele nem
   cria um novo pra quem assumir, daí quem usa o login é de uma equipe
   que executa serviço diferente... minha ideia é selecionar o login e
   depois a família".)

   O NOME DO LOGIN NÃO DIZ MAIS O QUE ELE FAZ, então isso deixa de sair
   do nome e passa a ser MARCADO aqui, por FAMÍLIA — a família da
   Sabesp, a mesma do Pendente e do Mapa, e não a "frente" que o
   cadastro antigo deduzia.

   A TELA É A IDEIA DELE, EM DOIS PASSOS: a lista de logins à esquerda,
   e à direita as famílias do login escolhido, cada uma um botão de
   marcar. A primeira versão era uma GRADE (login × família, com
   números nos quadrados, botão Salvar e "marcar pelo que fizeram") e
   ele recusou no mesmo dia: "achei bem confuso... não gostei, tenta
   simplificar". NÃO TRAZER A GRADE DE VOLTA.

   O que sobrou de apoio é texto, não número solto: quem está usando o
   login, e em cada família "fez N nos últimos 5 dias" (Resumo do Dia,
   `escala_pistas`). Marca-se olhando o fato, não o nome.

   `familias` NULL = login que ainda não foi marcado aqui. Ele continua
   valendo pelo cadastro antigo (frentes) até o primeiro clique — nada
   muda sozinho no dia em que esta tela entra. Desmarcar tudo devolve
   o login a esse estado. */
async function fetchEscalaPistas(sess,dias=15){
  try{
    const cab=authHeaders(await tokenFresco(sess));
    const r=await fetch(SUPABASE_URL+`/rest/v1/rpc/escala_pistas?p_dias=${dias}`,{headers:cab});
    if(!r.ok) return null;                 // função ainda não instalada: a tela segue sem as pistas
    const j=await r.json();
    return j&&Array.isArray(j.logins)?j:null;
  }catch{ return null; }
}
async function criarEquipe(nome,campos,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+"/rest/v1/equipe",{method:"POST",
    headers:{...cab,"Prefer":"return=representation"},
    body:JSON.stringify([{nome,tipo:"OUTROS",...campos}])});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json())[0]||null;
}
// O que o login atende, pela marcação nova. Uma regra só, usada pela
// janela e pelo Sugerir.
// MARCADO = tem pelo menos uma família. Lista vazia é o mesmo que nada:
// login sem família não faz serviço nenhum.
const loginMarcado=eq=>Array.isArray(eq?.familias)&&eq.familias.length>0;
// Só a família e os serviços desmarcados dela. O `tss_extra` do cadastro
// antigo NÃO vale aqui: a janela não o mostra, e regra que ninguém vê na
// tela dá serviço a login que parece não fazer aquilo.
const atendePorFamilia=(eq,familia,tss)=>{
  const t=norm(tss);
  if((eq.tss_bloqueado||[]).some(x=>norm(x)===t)) return false;
  return (eq.familias||[]).some(f=>norm(f)===norm(familia));
};
// a malha de ruas, lida e montada uma vez só (é meio mega)
let _rede=null;
const redeDeRuas=()=>_rede||(_rede=import("../data/ruasGrafo.json").then(m=>criarRede(m.default||m)).catch(e=>{_rede=null;throw e;}));

function EscalaLoginsModal({equipes,candidatos,famDeTss,atende,sess,onClose,onSalvou,inicial}){
  const [pistas,setPistas]=useState(undefined);       // undefined = carregando · null = sem a função
  const [loc,setLoc]=useState({});                    // nome → {familias,bloq}: o que foi clicado aqui (já a caminho do banco)
  const [sel,setSel]=useState(inicial||null);         // o login escolhido na lista (vindo do Cadastro, já abre nele)
  const [busca,setBusca]=useState("");
  const [verParados,setVerParados]=useState(false);
  const [tssHist,setTssHist]=useState([]);            // todo serviço que a carteira já teve (v_tss_familia)
  const [famAberta,setFamAberta]=useState(null);      // a família cujos serviços estão sendo escolhidos
  const [marc,setMarc]=useState(()=>new Set());       // norm(serviço) marcado nessa janelinha
  const [gravando,setGravando]=useState(0);
  const [salvo,setSalvo]=useState(null);              // último login gravado, para o "salvo ✓"
  const [erro,setErro]=useState("");
  const fila=useRef(Promise.resolve());               // um pedido de cada vez, na ordem dos cliques
  const criados=useRef(new Set());
  useEffect(()=>{let vivo=true;fetchEscalaPistas(sess).then(p=>{if(vivo)setPistas(p);});return()=>{vivo=false;};},[sess]);
  const famRef=useRef(null);famRef.current=famAberta;
  useEffect(()=>{const t=e=>{if(e.key!=="Escape")return;if(famRef.current)setFamAberta(null);else onClose();};
    window.addEventListener("keydown",t);return()=>window.removeEventListener("keydown",t);},[onClose]);
  // Os serviços de cada família, inclusive os que não têm nada aberto hoje:
  // sem isso só daria para desmarcar o que está na carteira neste momento.
  // São umas centenas de linhas (uma por serviço). Falhando, a lista fica
  // só com o que está aberto e o que os logins levaram para a rua.
  useEffect(()=>{let vivo=true;(async()=>{try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_tss_familia?select=tss&order=tss.asc",{headers:authHeaders(await tokenFresco(sess))});
    if(r.ok){const d=await r.json();if(vivo&&Array.isArray(d))setTssHist(d.map(x=>String(x.tss||"").trim()).filter(Boolean));}
  }catch{}})();return()=>{vivo=false;};},[sess]);

  const semColuna=equipes.length>0&&!("familias" in equipes[0]);
  const famDe=useCallback(tss=>famDeTss.get(norm(tss))||null,[famDeTss]);

  // uma linha por login: os do cadastro e os que foram para a rua sem estar nele
  const linhas=useMemo(()=>{
    const m=new Map();
    for(const e of equipes) m.set(e.nome,{nome:e.nome,eq:e,pista:null});
    for(const p of pistas?.logins||[]){const x=m.get(p.login)||{nome:p.login,eq:null,pista:null};x.pista=p;m.set(p.login,x);}
    return [...m.values()].map(x=>{
      const porFam=new Map();let total=0,recente=0;
      for(const [tss,v] of Object.entries(x.pista?.tss||{})){
        const f=famDe(tss);const [a,b]=Array.isArray(v)?v:[v,0];total+=a;recente+=b;
        if(!f) continue;const o=porFam.get(f)||{n:0,r:0};o.n+=a;o.r+=b;porFam.set(f,o);
      }
      // não foi para a rua na janela do resumo — só dá para dizer isso com o resumo lido
      return {...x,porFam,total,recente,parado:!!pistas&&!x.pista};
    }).sort((a,b)=>(a.parado?1:0)-(b.parado?1:0)||a.nome.localeCompare(b.nome));
  },[equipes,pistas,famDe]);

  // o estado de um login: o que foi clicado aqui, senão o que está no banco
  const est=useCallback(l=>loc[l.nome]||{familias:Array.isArray(l.eq?.familias)&&l.eq.familias.length?l.eq.familias:null,
    bloq:l.eq?.tss_bloqueado||[]},[loc]);
  const comoEquipe=useCallback(l=>{const s=est(l);
    return {...(l.eq||{nome:l.nome,tipo:"OUTROS",tipos:[],ativa:true}),familias:s.familias,tss_bloqueado:s.bloq};},[est]);
  const temFam=(s,f)=>(s.familias||[]).some(x=>norm(x)===norm(f));

  // as famílias que viram botão: as que têm serviço aberto (da maior para a
  // menor) e as que algum login já tem marcada
  const familias=useMemo(()=>{
    const n=new Map();
    for(const c of candidatos){const f=String(c.r["Família"]||"").trim();if(f)n.set(f,(n.get(f)||0)+1);}
    for(const l of linhas) for(const f of est(l).familias||[]) if(![...n.keys()].some(x=>norm(x)===norm(f))) n.set(f,0);
    return [...n.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([f,q])=>({f,q}));
  },[candidatos,linhas,est]);
  // os serviços de cada família: norm(família) → [{k: norm(serviço), nome, abertos}].
  // A grafia que fica é a da carteira; depois a do resumo do dia, depois a do histórico.
  const tssDaFam=useMemo(()=>{
    const m=new Map();
    const poe=(f,tss,aberto)=>{if(!f||!tss)return;const kf=norm(f),k=norm(tss);
      if(!m.has(kf))m.set(kf,new Map());const o=m.get(kf).get(k)||{k,nome:tss,abertos:0};o.abertos+=aberto;m.get(kf).set(k,o);};
    for(const c of candidatos) poe(String(c.r["Família"]||"").trim(),c.tss,1);
    for(const p of pistas?.logins||[]) for(const tss of Object.keys(p.tss||{})) poe(famDe(tss),tss,0);
    for(const tss of tssHist) poe(famDe(tss),tss,0);
    const o=new Map();
    for(const [kf,mm] of m) o.set(kf,[...mm.values()].sort((a,b)=>b.abertos-a.abertos||a.nome.localeCompare(b.nome)));
    return o;
  },[candidatos,pistas,tssHist,famDe]);
  const servicosDa=f=>tssDaFam.get(norm(f))||[];
  const bloqDa=(s,f)=>{const ks=new Set(servicosDa(f).map(x=>x.k));return s.bloq.filter(t=>ks.has(norm(t)));};

  /* NÃO HÁ BOTÃO SALVAR NA JANELA: o que grava é o "Confirmar" da
     janelinha de serviços (e o "Tirar esta família"). A grade tinha
     "mudança ainda não salva", "Salvar (3)" e "Fechar sem salvar?", e
     era mais uma coisa para entender. Os pedidos vão em fila, um de
     cada vez, na ordem — dois seguidos no mesmo login não podem chegar
     ao banco trocados. Falhando, o login volta ao que estava gravado e
     a tela diz o motivo. */
  const mexer=(l,novo)=>{
    if(semColuna||!sess) return;
    setErro("");setSalvo(null);
    const s={...est(l),...novo};
    if(!s.familias||!s.familias.length) s.familias=null;        // nada marcado = login ainda não marcado
    const nome=l.nome,tinha=!!l.eq;
    setLoc(m=>({...m,[nome]:s}));
    setGravando(n=>n+1);
    fila.current=fila.current.then(async()=>{
      try{
        const campos={familias:s.familias,tss_bloqueado:s.bloq};
        const r=(tinha||criados.current.has(nome))?await salvarEquipe(nome,campos,sess):await criarEquipe(nome,campos,sess);
        criados.current.add(nome);
        if(r) onSalvou([r]);
        setSalvo(nome);
      }catch(e){
        setLoc(m=>{const o={...m};delete o[nome];return o;});
        setErro(/familias|PGRST204|42703/.test(String(e.message))?"O banco ainda não tem a coluna nova. Rode o sql/escala_logins.sql no Supabase."
          :"Não gravou "+nome+": "+(e.message||e));
      }
      setGravando(n=>n-1);
    });
  };
  /* CLICAR NA FAMÍLIA ABRE OS SERVIÇOS DELA. (Bryan, 11/12/2026: "assim
     ficará muito generalizado... ao selecionar uma família, deve abrir
     um modal com as tss, porque nem sempre uma equipe faz todas as tss
     da família".) Família nova abre com tudo marcado; a já marcada abre
     como está. O que fica gravado é a família + os serviços DESMARCADOS
     (`tss_bloqueado`) — então serviço novo que a Sabesp criar dentro da
     família entra sozinho para quem faz a família, em vez de ficar sem
     ninguém. */
  const abrirFamilia=(l,f)=>{
    const s=est(l),todos=servicosDa(f);
    const fora=new Set(temFam(s,f)?s.bloq.map(norm):[]);
    setMarc(new Set(todos.filter(x=>!fora.has(x.k)).map(x=>x.k)));
    setFamAberta(f);
  };
  const tirarFamilia=(l,f)=>{const s=est(l),meus=new Set(bloqDa(s,f));
    mexer(l,{familias:(s.familias||[]).filter(x=>norm(x)!==norm(f)),bloq:s.bloq.filter(t=>!meus.has(t))});setFamAberta(null);};
  const confirmarFamilia=(l,f)=>{
    const s=est(l),todos=servicosDa(f);
    if(todos.length&&!todos.some(x=>marc.has(x.k))) return tirarFamilia(l,f);   // nada marcado = não faz a família
    const meus=new Set(bloqDa(s,f));
    mexer(l,{familias:temFam(s,f)?s.familias:[...(s.familias||[]),f],
      bloq:[...s.bloq.filter(t=>!meus.has(t)),...todos.filter(x=>!marc.has(x.k)).map(x=>x.nome)]});
    setFamAberta(null);
  };

  /* A MÁXIMA: serviço aberto que nenhum login faz.
     LOGIN PARADO E NÃO MARCADO NÃO CONTA. Está no cadastro, ativo, com
     a frente antiga — e não vai para a rua há duas semanas. Contá-lo
     daria "todo serviço tem login" para uma família que só tem login
     morto. Marcou aqui (ou foi para a rua), conta. */
  const semLogin=useMemo(()=>{
    const eqs=linhas.filter(l=>l.eq?.ativa!==false&&!(l.parado&&est(l).familias===null)).map(comoEquipe);
    const sem=new Map();let total=0;                      // família → {n, tss: serviço → n}
    for(const c of candidatos){
      if(eqs.some(e=>atende(e,c))) continue;
      const f=String(c.r["Família"]||"").trim();const o=sem.get(f)||{n:0,tss:new Map()};
      o.n++;o.tss.set(c.tss,(o.tss.get(c.tss)||0)+1);sem.set(f,o);total++;
    }
    return {porFam:sem,total};
  },[linhas,est,comoEquipe,candidatos,atende]);

  const q=norm(busca.trim());
  const casa=l=>!q||norm(l.nome).includes(q)||norm(l.pista?.lider||"").includes(q);
  const naRua=linhas.filter(l=>!l.parado||est(l).familias!==null);
  const parados=linhas.filter(l=>l.parado&&est(l).familias===null);
  const visiveis=[...naRua,...(verParados||q?parados:[])].filter(casa);
  const marcados=naRua.filter(l=>est(l).familias!==null).length;
  const atual=linhas.find(l=>l.nome===sel)||null;
  const sA=atual?est(atual):null;
  const dm=d=>d?fmtDiaShort(String(d).slice(0,10)):"";
  const resumoDe=l=>{const s=est(l);if(s.familias===null) return null;
    return s.familias.map(f=>{const tot=servicosDa(f).length,nb=bloqDa(s,f).length;return nb?`${f} (${tot-nb} de ${tot})`:f;}).join(" · ");};
  const escolher=nome=>{setSel(nome);setFamAberta(null);setSalvo(null);};
  const trava=semColuna||!sess;
  const rot={fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:C.textDim,textTransform:"uppercase"};

  return <div style={{position:"fixed",inset:0,zIndex:1100,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center"}}>
    <div data-escala="1" style={{width:"min(1020px,96vw)",height:"min(740px,94vh)",background:C.bg,
      border:`1px solid ${C.border}`,borderRadius:14,boxShadow:"0 24px 80px rgba(0,0,0,0.6)",display:"flex",flexDirection:"column",overflow:"hidden"}}>
      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",gap:12,alignItems:"center"}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Logins e serviços</div>
          <div style={{fontSize:12.5,color:C.textMuted,marginTop:2}}>Escolha o login, clique na família e marque os serviços que ele faz.</div>
        </div>
        <button onClick={onClose} style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,cursor:"pointer",
          border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text}}>✕ Fechar</button>
      </div>
      {(semColuna||erro)&&<div style={{padding:"8px 18px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,color:erro?C.red:C.amber}}>
        {erro||<>O banco ainda não tem a coluna nova: rode o <code>sql/escala_logins.sql</code> no Supabase. Dá para olhar, mas não para marcar.</>}</div>}
      {candidatos.length>0&&<div data-sem-login={semLogin.total} style={{padding:"8px 18px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,
        color:semLogin.total?C.red:C.green}}>
        {semLogin.total?<><b>Sem nenhum login que faça:</b> {[...semLogin.porFam.entries()].sort((a,b)=>b[1].n-a[1].n)
          // família inteira sem login: o nome dela. Só alguns serviços dela: o nome de cada um —
          // senão a faixa acusa uma família que tem login marcado e ninguém entende por quê.
          .map(([f,o])=>o.n===(familias.find(x=>x.f===f)?.q||0)?`${f} (${o.n} serviço${o.n===1?"":"s"})`
            :`${f}: ${[...o.tss.entries()].sort((a,b)=>b[1]-a[1]).map(([t,n])=>`${t} (${n})`).join(", ")}`).join(" · ")}</>
          :"Todo serviço aberto tem pelo menos um login que faz."}</div>}
      <div style={{flex:1,minHeight:0,display:"grid",gridTemplateColumns:"340px minmax(0,1fr)"}}>
        {/* 1 · o login */}
        <div style={{borderRight:`1px solid ${C.border}`,display:"flex",flexDirection:"column",minHeight:0}}>
          <div style={{padding:"12px 14px 8px"}}>
            <div style={{...rot,display:"flex",justifyContent:"space-between"}}><span>1 · Login</span>
              <span style={{...numStyle,letterSpacing:0,textTransform:"none",fontWeight:400}}>{marcados} de {naRua.length} marcados</span></div>
            <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="procurar login ou pessoa"
              style={{marginTop:8,width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",borderRadius:RAIO,
                border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontFamily:"inherit",colorScheme:"var(--c-scheme)"}}/>
          </div>
          <div style={{flex:1,overflowY:"auto",padding:"0 8px 10px"}}>
            {visiveis.map(l=>{const r=resumoDe(l),on=sel===l.nome;
              return <div key={l.nome} data-login={l.nome} data-marcado={r===null?"0":"1"} onClick={()=>escolher(l.nome)}
                style={{cursor:"pointer",padding:"8px 10px",borderRadius:RAIO,marginBottom:2,
                  border:`1px solid ${on?C.accent:"transparent"}`,background:on?C.sideActive:"transparent",opacity:l.parado?.6:1}}>
                <div style={{fontSize:13,fontWeight:600,color:C.text,overflowWrap:"anywhere"}}>{l.nome}</div>
                {l.pista?.lider&&<div style={{fontSize:11.5,color:C.textDim,marginTop:1}}>{l.pista.lider}</div>}
                <div style={{fontSize:11.5,marginTop:2,fontWeight:600,color:r===null?C.textDim:C.accent}}>{r===null?"sem família":r}</div>
              </div>;})}
            {!visiveis.length&&<div style={{padding:14,fontSize:12.5,color:C.textDim}}>{pistas===undefined?"Lendo os logins…":"Nenhum login com esse nome."}</div>}
            {parados.length>0&&!q&&<div onClick={()=>setVerParados(v=>!v)} style={{cursor:"pointer",padding:"10px 10px 4px",fontSize:12,color:C.textDim,
              textDecoration:"underline",textUnderlineOffset:3}}>
              {verParados?"esconder":"mostrar"} {parados.length} login{parados.length===1?"":"s"} que não {parados.length===1?"foi":"foram"} para a rua em 15 dias</div>}
          </div>
        </div>
        {/* 2 · o que ele faz */}
        <div style={{overflowY:"auto",padding:"14px 20px 20px"}}>
          {!atual?<div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",color:C.textDim,fontSize:14}}>
            ← Escolha um login na lista</div>
          :<>
            <div style={rot}>2 · O que este login faz?</div>
            <div data-atual={atual.nome} style={{fontSize:17,fontWeight:700,color:C.text,marginTop:8,overflowWrap:"anywhere"}}>{atual.nome}</div>
            <div style={{fontSize:12.5,color:C.textMuted,marginTop:3,minHeight:18}}>
              {atual.pista?<>Quem está usando: <b style={{color:C.text}}>{atual.pista.lider||"sem nome no resumo do dia"}</b>
                {atual.pista.trocou&&<span style={{color:C.amber}}> — assumiu em {dm(atual.pista.lider_desde)}</span>}</>
                :pistas?"Não foi para a rua nos últimos 15 dias.":""}
              {salvo===atual.nome&&!gravando&&<span data-salvo="1" style={{color:C.green,marginLeft:10}}>salvo ✓</span>}
              {gravando>0&&<span style={{color:C.textDim,marginLeft:10}}>salvando…</span>}
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(250px,1fr))",gap:8,marginTop:14}}>
              {familias.map(({f})=>{const on=temFam(sA,f),h=atual.porFam.get(f);
                const fez=h?(atual.recente>0?h.r:h.n):0,tot=servicosDa(f).length,nb=on?bloqDa(sA,f).length:0;
                return <button key={f} data-fam={f} data-on={on?"1":"0"} disabled={trava} onClick={()=>abrirFamilia(atual,f)}
                  style={{display:"flex",gap:10,alignItems:"center",textAlign:"left",padding:"10px 12px",borderRadius:RAIO,
                    cursor:trava?"default":"pointer",fontFamily:"inherit",opacity:trava?.6:1,
                    border:`1.5px solid ${on?C.accent:C.border}`,background:on?C.sideActive:C.cardAlt,color:C.text}}>
                  <span style={{flex:"0 0 20px",height:20,borderRadius:5,display:"flex",alignItems:"center",justifyContent:"center",
                    fontSize:13,fontWeight:700,color:"#fff",background:on?C.accent:"transparent",border:`1.5px solid ${on?C.accent:C.textDim}`}}>{on?"✓":""}</span>
                  <span style={{minWidth:0}}>
                    <span style={{display:"block",fontSize:13.5,fontWeight:600}}>{f}</span>
                    {on&&<span style={{display:"block",fontSize:11.5,color:nb?C.amber:C.accent,marginTop:1}}>
                      {nb?`${tot-nb} de ${tot} serviços`:"todos os serviços"}</span>}
                    {fez>0&&<span style={{display:"block",fontSize:11.5,color:C.textMuted,marginTop:1}}>
                      fez {fez} {atual.recente>0?"nos últimos 5 dias":"em 15 dias"}</span>}
                  </span>
                </button>;})}
            </div>
            {!familias.length&&<div style={{marginTop:14,fontSize:12.5,color:C.textDim}}>Não há serviço aberto na carteira para listar as famílias.</div>}
            {sA.familias===null&&<div data-sem-familia="1" style={{marginTop:14,fontSize:12,color:C.textDim}}>
              Sem família marcada, este login não recebe serviço nenhum do Sugerir.</div>}
          </>}
        </div>
      </div>
    </div>
    {atual&&famAberta&&(()=>{
      const f=famAberta,todos=servicosDa(f),ja=temFam(sA,f),nm=todos.filter(x=>marc.has(x.k)).length;
      const feito=new Map(Object.entries(atual.pista?.tss||{}).map(([t,v])=>[norm(t),Array.isArray(v)?v:[v,0]]));
      const fezDe=k=>{const v=feito.get(k);return v?(atual.recente>0?v[1]:v[0]):0;};
      const tem=todos.some(x=>fezDe(x.k)>0);
      const virar=k=>setMarc(m=>{const o=new Set(m);o.has(k)?o.delete(k):o.add(k);return o;});
      const lk={cursor:"pointer",color:C.accent,textDecoration:"underline",textUnderlineOffset:3};
      const bt=(txt,fn,cor,cheio,dt)=><button data-acao={dt} onClick={fn} style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,
        cursor:"pointer",fontFamily:"inherit",border:`1px solid ${cheio?cor:A(cor,"55")}`,background:cheio?cor:"transparent",color:cheio?"#fff":cor}}>{txt}</button>;
      return <div style={{position:"fixed",inset:0,zIndex:1200,background:"rgba(0,0,0,0.55)",display:"flex",alignItems:"center",justifyContent:"center"}}>
        <div data-servicos={f} style={{width:"min(560px,94vw)",maxHeight:"86vh",background:C.bg,border:`1px solid ${C.border}`,borderRadius:14,
          boxShadow:"0 24px 80px rgba(0,0,0,0.6)",display:"flex",flexDirection:"column",overflow:"hidden"}}>
          <div style={{padding:"14px 18px 10px",borderBottom:`1px solid ${C.border}`}}>
            <div style={{fontSize:16,fontWeight:700,color:C.text}}>{f}</div>
            <div style={{fontSize:12.5,color:C.textMuted,marginTop:2,overflowWrap:"anywhere"}}>{atual.nome}</div>
            <div style={{fontSize:12.5,color:C.text,marginTop:10}}>Marque os serviços que este login faz:</div>
            {todos.length>1&&<div style={{fontSize:12,marginTop:6,display:"flex",gap:14,flexWrap:"wrap"}}>
              <span data-acao="todos" style={lk} onClick={()=>setMarc(new Set(todos.map(x=>x.k)))}>marcar todos</span>
              <span data-acao="nenhum" style={lk} onClick={()=>setMarc(new Set())}>desmarcar todos</span>
              {tem&&<span data-acao="fez" style={lk} onClick={()=>setMarc(new Set(todos.filter(x=>fezDe(x.k)>0).map(x=>x.k)))}>só os que ele fez</span>}
            </div>}
          </div>
          <div style={{flex:1,overflowY:"auto",padding:"8px 18px"}}>
            {todos.map(x=>{const on=marc.has(x.k),fz=fezDe(x.k);
              return <label key={x.k} data-tss={x.nome} data-faz={on?"1":"0"} style={{display:"flex",gap:10,alignItems:"center",padding:"6px 0",
                fontSize:13.5,color:on?C.text:C.textDim,cursor:"pointer",borderBottom:`1px solid ${C.border}`}}>
                <input type="checkbox" checked={on} onChange={()=>virar(x.k)} style={{accentColor:C.accent,width:16,height:16,flex:"0 0 auto"}}/>
                <span style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}>{x.nome}</span>
                <span style={{fontSize:11.5,color:C.textMuted,whiteSpace:"nowrap",textAlign:"right"}}>
                  {x.abertos>0&&<>{x.abertos} aberto{x.abertos===1?"":"s"}</>}{x.abertos>0&&fz>0?" · ":""}{fz>0&&<>fez {fz}</>}</span>
              </label>;})}
            {!todos.length&&<div style={{padding:"10px 0",fontSize:12.5,color:C.textDim}}>
              Não conheço os serviços desta família. Confirmando, o login passa a fazer a família inteira.</div>}
          </div>
          <div style={{padding:"12px 18px",borderTop:`1px solid ${C.border}`,display:"flex",gap:8,alignItems:"center"}}>
            {ja&&bt("Tirar esta família",()=>tirarFamilia(atual,f),C.red,false,"tirar")}
            <span style={{flex:1}}/>
            {bt("Cancelar",()=>setFamAberta(null),C.textMuted,false,"cancelar")}
            {bt(todos.length?(nm?`Confirmar (${nm} de ${todos.length})`:(ja?"Confirmar: não faz nenhum":"Nenhum marcado")):"Confirmar",
              ()=>(todos.length&&!nm&&!ja)?setFamAberta(null):confirmarFamilia(atual,f),C.accent,true,"confirmar")}
          </div>
        </div>
      </div>;})()}
  </div>;
}

export function ItinerarioView({rawRows,notas,sess}){
  const amanha=()=>{const d=new Date();d.setDate(d.getDate()+1);return diaISO(d);};
  const [dia,setDia]=useState(amanha);
  const [equipes,setEquipes]=useState(null);      // null = carregando; [] = tabela vazia
  const [semTabela,setSemTabela]=useState(false);
  const [tssTipo,setTssTipo]=useState({});
  const [plano,setPlano]=useState([]);            // [{equipe,numero_os,tss,ordem,...}]
  const [sel,setSel]=useState(null);              // equipe selecionada
  const [aviso,setAviso]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [coordVer,setCoordVer]=useState(0);
  const [canteiros,setCanteiros]=useState([]);
  const [reserva,setReserva]=useState(0);         // % do dia guardado para urgencia da Sabesp
  const [editando,setEditando]=useState(null);   // equipe aberta no cadastro
  const [vendoFrentes,setVendoFrentes]=useState(false);
  const [vendoCanteiros,setVendoCanteiros]=useState(false);
  const [vendoEscala,setVendoEscala]=useState(false);
  const [famPorTss,setFamPorTss]=useState({});   // norm(TSS) → família, do histórico do pendente
  useEffect(()=>{let vivo=true;fetchTssToFamiliaMap().then(m=>{if(vivo)setFamPorTss(m||{});}).catch(()=>{});
    return()=>{vivo=false;};},[]);

  useEffect(()=>{(async()=>{
    try{const [e,t,k]=await Promise.all([fetchEquipes(),fetchTssTipo(),fetchCanteiros()]);
      if(e===null){setSemTabela(true);setEquipes([]);return;}
      setEquipes(e);setTssTipo(t);setCanteiros(k||[]);setSel(s=>s||e.find(x=>x.ativa)?.nome||null);
    }catch(err){setAviso("Erro ao carregar equipes: "+err.message);setEquipes([]);}
  })();},[]);
  useEffect(()=>{(async()=>{try{setPlano(await fetchItinerario(dia));}catch{}})();},[dia]);
  // Coordenadas das ruas em jogo, para agrupar por proximidade.
  useEffect(()=>{if(!rawRows?.length)return;let vivo=true;
    carregarRuas(rawRows.map(r=>ruaKey(r["Endereço"]))).finally(()=>{if(vivo)setCoordVer(v=>v+1);});
    return()=>{vivo=false;};},[rawRows]);

  // Frente de cada TSS, pela regra do frenteDaTss: nome da TSS, depois
  // medição firme, depois família. É este mapa que o Sugerir e o
  // cadastro da equipe usam.
  // Família de cada TSS: o histórico do pendente, atualizado pelo pendente
  // de hoje. É a família da Sabesp — não é tocada em lugar nenhum.
  const famDeTss=useMemo(()=>{
    const fam=new Map(Object.entries(famPorTss||{}));
    for(const r of rawRows||[]){
      const t=String(r["TSS"]||"").trim();
      if(t&&r["Família"]) fam.set(norm(t),r["Família"]);
    }
    return fam;
  },[famPorTss,rawRows]);
  const tssTipoEf=useMemo(()=>{
    const nomes=new Set(Object.keys(tssTipo||{}));
    for(const r of rawRows||[]){
      const t=String(r["TSS"]||"").trim();if(!t) continue;
      if(familiaTssVisivel(r["Família"],t)) nomes.add(t);
    }
    const out={};
    for(const t of nomes){const n=frenteDaTss(t,famDeTss.get(norm(t)),tssTipo?.[t]);if(n) out[t]=n;}
    return out;
  },[famDeTss,tssTipo,rawRows]);
  // Uma linha por TSS para a tela de frentes: o que ela é hoje e por quê.
  const linhasFrente=useMemo(()=>Object.keys(tssTipoEf).map(t=>{
    const familia=famDeTss.get(norm(t))||null, med=tssTipo?.[t];
    return {tss:t,familia,frente:tssTipoEf[t],manual:med?.manual||null,
      origem:origemDaFrente(t,familia,med)};
  }),[tssTipoEf,famDeTss,tssTipo]);
  const notaDe=useMemo(()=>{
    const m=new Map();const dig=v=>String(v??"").replace(/\D/g,"");
    for(const n of notas||[]) m.set(dig(n.numero_os)+"§"+String(n.tss).trim(),n);
    return m;},[notas]);
  /* O IMPEDIMENTO É DA OS, e por isso tem mapa próprio, por número.
     Antes a trava era lida só da nota daquele par: marcada a CONVIAS
     no vazamento, a reposição da MESMA OS entrava no itinerário
     limpa, e a equipe ia para um buraco que a prefeitura mandou
     parar. É o mesmo que a tabela e a lateral passaram a enxergar
     em 07/12/2026. */
  const travaDaOS=useMemo(()=>{
    const m=new Map();const dig=v=>String(v??"").replace(/\D/g,"");
    for(const n of notas||[]){
      // TAGS_DA_OS, não TAGS_TRAVA: a LAJE trava o serviço em que foi
      // marcada e só ele — quem atravessa para os irmãos é o dono do
      // buraco (CONVIAS, GEOINFRA).
      const t=(n.tags||[]).find(x=>TAGS_DA_OS.includes(x));
      if(t&&!m.has(dig(n.numero_os))) m.set(dig(n.numero_os),t);
    }
    return m;},[notas]);

  // Cada linha do pendente vira um candidato com o que a decisão precisa.
  const candidatos=useMemo(()=>{
    const dig=v=>String(v??"").replace(/\D/g,"");
    return (rawRows||[]).filter(r=>VALID_ATCS.includes(Number(r["ATC"]))&&familiaTssVisivel(r["Família"],r["TSS"]))
      .map(r=>{
        const os=String(r["Número OS"]||"").trim(),tss=String(r["TSS"]||"").trim();
        const n=notaDe.get(dig(os)+"§"+tss);
        const tags=n?.tags||[];
        const trava=tags.find(t=>TAGS_TRAVA.includes(t))||travaDaOS.get(dig(os))||null;
        const agendado=tags.includes("AGENDADO")?String(n.agendado_para||"").slice(0,10):null;
        const c=acharCoord(r["Endereço"],r["Número"],r["SF"]);
        return {r,os,tss,tags,trava,agendado,nota:n?.nota||null,
          setor:String(r["SF"]??"").trim(),
          tipo:tipoDoServico(tss,r["Família"],tssTipoEf),
          etapa:etapaDaTss(tss,r["Família"],tipoDoServico(tss,r["Família"],tssTipoEf)),
          min:minutosResiduais(r["Tempo Residual"]),
          coord:c?{lat:c.lat,lon:c.lon,exata:c.tipo==="exato"||c.ligacao}:null};
      });
  },[rawRows,notaDe,travaDaOS,tssTipoEf,coordVer]);

  const chave=x=>x.os+"§"+x.tss;
  const noPlano=useMemo(()=>new Set(plano.map(p=>String(p.numero_os).trim()+"§"+String(p.tss).trim())),[plano]);
  const disponiveis=useMemo(()=>candidatos.filter(c=>
    !c.trava && (!c.agendado||c.agendado===dia) && !noPlano.has(chave(c))),[candidatos,noPlano,dia]);
  const travadas=useMemo(()=>candidatos.filter(c=>c.trava||(c.agendado&&c.agendado!==dia)),[candidatos,dia]);

  // ---- etapa anterior da mesma OS ainda aberta ----
  // Vale por número de OS, não por endereço: é o mesmo buraco. Guarda
  // qual TSS está segurando, para a tela poder dizer o motivo em vez
  // de só esconder a linha.
  const esperando=useMemo(()=>{
    const porOS=new Map();
    for(const c of candidatos){
      if(!porOS.has(c.os)) porOS.set(c.os,[]);
      porOS.get(c.os).push(c);
    }
    const m=new Map();
    for(const lista of porOS.values()){
      if(lista.length<2) continue;
      for(const c of lista){
        if(c.etapa<2) continue;              // só reposição e asfalto esperam alguém
        const antes=lista.filter(o=>o.etapa>=1&&o.etapa<c.etapa);
        if(antes.length) m.set(chave(c),antes.map(o=>o.tss).join(", "));
      }
    }
    return m;
  },[candidatos]);
  const segurada=c=>esperando.get(chave(c))||null;
  // O que o Sugerir pode distribuir: livre e com a etapa anterior já
  // fechada. As em espera continuam na lista de baixo, marcadas.
  const prontas=useMemo(()=>disponiveis.filter(c=>!esperando.has(chave(c))),[disponiveis,esperando]);
  const emEspera=useMemo(()=>disponiveis.filter(c=>esperando.has(chave(c))),[disponiveis,esperando]);
  // Etapa fora de ordem dentro do dia de uma equipe: só acontece se
  // ele puser as duas na mão. Não corrige sozinho — avisa na linha.
  const foraDeOrdem=useMemo(()=>{
    const etapaDe=new Map(candidatos.map(c=>[chave(c),c.etapa]));
    const etapaP=p=>etapaDe.get(String(p.numero_os).trim()+"§"+String(p.tss).trim())||0;
    const fora=new Set(),porEquipe=new Map();
    for(const p of plano){
      if(!porEquipe.has(p.equipe)) porEquipe.set(p.equipe,[]);
      porEquipe.get(p.equipe).push(p);
    }
    for(const lista of porEquipe.values()){
      const ord=[...lista].sort((a,b)=>a.ordem-b.ordem);
      for(let i=0;i<ord.length;i++) for(let j=i+1;j<ord.length;j++){
        if(String(ord[i].numero_os).trim()!==String(ord[j].numero_os).trim()) continue;
        if(etapaP(ord[i])>etapaP(ord[j])) fora.add(String(ord[i].numero_os).trim()+"§"+String(ord[i].tss).trim());
      }
    }
    return fora;
  },[plano,candidatos]);
  const porChave=useMemo(()=>{const m=new Map();for(const c of candidatos)m.set(chave(c),c);return m;},[candidatos]);

  const ativas=useMemo(()=>(equipes||[]).filter(e=>e.ativa),[equipes]);
  const equipeSel=ativas.find(e=>e.nome===sel)||null;
  const daEquipe=nome=>plano.filter(p=>p.equipe===nome).sort((a,b)=>a.ordem-b.ordem);

  // ---- a sugestão ----
  // A ordem das decisões aqui é a da operação, não a do código:
  //
  //  1. FRENTE — equipe só recebe serviço do tipo dela. Equipe
  //     cadastrada como OUTROS fica de fora da distribuição
  //     automática: enquanto o tipo dela não for corrigido, é na mão.
  //     Sem isso o itinerário mistura frente, coisa que na prática
  //     quase não acontece.
  //  2. CANTEIRO — equipe do canteiro de Embu-Guaçu só pega OS dos
  //     municípios daquele canteiro; a de Interlagos, dos dela.
  //  3. SETOR — as livres são agrupadas por SF e as equipes são
  //     repartidas proporcionalmente ao volume: 15 serviços num setor
  //     e 3 em outro dão 2 ou 3 equipes no primeiro e 1 no segundo,
  //     mesmo que a segunda trabalhe menos. Equipe atravessando o
  //     polo perde o dia no trânsito.
  //  4. PRAZO — dentro do setor entra primeiro o que ainda está
  //     DENTRO do prazo e mais perto de estourar, que é o que ainda
  //     dá para salvar. O atrasado entra por cota (COTA_ATRASO por
  //     equipe): sem cota nenhuma a fila de atrasadas só cresce e
  //     volta como ouvidoria.
  //  5. SEQUÊNCIA — escolhido o pacote, a ordem de visita é calculada
  //     saindo do canteiro, não da primeira OS da lista.
  //
  // Sem a tabela canteiro no banco, os passos 2 e 5 simplesmente não
  // acontecem e o resto continua funcionando.
  const COTA_ATRASO=1;
  const capacidade=eq=>Math.max(1,Math.round((eq.os_por_dia||4)*(1-(reserva||0)/100)));
  const semAcento=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toUpperCase();
  const canteiroDe=eq=>(canteiros||[]).find(k=>k.id===eq?.canteiro_id)||null;
  // O que a equipe atende: as frentes marcadas no cadastro, mais as
  // exceções TSS a TSS. Equipe sem frente nenhuma fica de fora do
  // Sugerir — é o caso das que ainda estão como OUTROS.
  const tiposDe=eq=>{
    const t=Array.isArray(eq?.tipos)&&eq.tipos.length?eq.tipos:[eq?.tipo];
    return t.filter(x=>x&&x!=="OUTROS");
  };
  // LOGIN JÁ MARCADO na janela "Logins e serviços" vale pela FAMÍLIA
  // marcada lá. O que ainda não foi marcado (`familias` nulo) continua
  // pelo cadastro antigo, de frentes — os dois convivem até ele marcar
  // todos, e nenhum login muda de serviço sozinho.
  /* HAVENDO UM LOGIN MARCADO, LOGIN SEM FAMÍLIA NÃO FAZ NADA — nem pelo
     cadastro antigo. (Bryan, 11/12/2026: "tem logins que eu deixei sem
     famílias propositalmente, e o sistema está jogando serviço para
     eles", ENCARREGADO e PROGRAMAÇÃO.) Deixar sem família É a marcação
     dele. O cadastro antigo (frentes) só vale no banco em que ninguém
     foi marcado ainda. */
  const modoNovo=ativas.some(loginMarcado);
  const atende=(eq,c)=>{
    if(!eq) return false;
    if(loginMarcado(eq)) return atendePorFamilia(eq,c.r["Família"],c.tss);
    if(modoNovo) return false;
    if((eq.tss_bloqueado||[]).includes(c.tss)) return false;
    return tiposDe(eq).includes(c.tipo)||(eq.tss_extra||[]).includes(c.tss);
  };
  // o que junta logins num mesmo grupo de trabalho no Sugerir antigo
  const grupoDe=eq=>loginMarcado(eq)?eq.familias.map(f=>"F§"+norm(f)):tiposDe(eq);
  const atendeCanteiro=(k,c)=>{
    if(!k||!Array.isArray(k.municipios)||!k.municipios.length) return true;
    return k.municipios.some(m=>semAcento(m)===semAcento(c.r["Município"]));
  };
  // Urgência primeiro, depois prazo. AGENDADO para hoje e OUVIDORIA
  // furam a fila; atrasada vai para o fim.
  const ordemPrazo=(a,b)=>
    (b.agendado===dia?1:0)-(a.agendado===dia?1:0)
    ||(b.tags.includes("OUVIDORIA")?1:0)-(a.tags.includes("OUVIDORIA")?1:0)
    ||(a.min<0?1:0)-(b.min<0?1:0)
    ||a.min-b.min;
  // Ordem de visita a partir de um ponto de partida (o canteiro).
  // Sem coordenada de partida, mantém a ordem em que foi escolhido.
  const sequenciar=(lista,origem)=>{
    if(!origem) return lista;
    const resto=[...lista],out=[];let ref=origem;
    while(resto.length){
      let i=0,melhor=Infinity;
      resto.forEach((c,j)=>{if(!c.coord)return;const d=distKm(ref,c.coord);if(d<melhor){melhor=d;i=j;}});
      if(melhor===Infinity) i=0;
      const c=resto.splice(i,1)[0];out.push(c);if(c.coord) ref=c.coord;
    }
    return out;
  };

  /* ── O SUGERIR NOVO: ITINERA TUDO, POR PROXIMIDADE ──
     Vale assim que existir UM login marcado em "Logins e serviços"; sem
     nenhum (ou sem a coluna no banco) roda o de sempre, logo abaixo.
     A conta está no src/itinerarioDistribuir.js. O que é decidido aqui:
       · SÓ LOGIN MARCADO RECEBE. O não marcado ainda está no cadastro
         antigo, pelo NOME — e login parado com frente antiga receberia
         serviço que ninguém vai fazer. Ele fica de fora e a tela diz
         quantos são.
       · O QUE ENTRA: as `prontas` — sem impedimento (LAJE, GEOINFRA,
         CONVIAS), sem agendamento para outro dia e sem etapa anterior
         aberta na mesma OS. O resto continua de fora, com o motivo.
       · NÃO HÁ TETO. O "cabe no dia" do cadastro vira só o PESO do
         login na divisão; a reserva (%) não se aplica.
       · CANTEIRO: o login só recebe dos municípios do canteiro dele, e
         a rota sai de lá.
       · PRAZO NÃO DECIDE NADA AQUI: nem quem recebe, nem a ordem. A
         primeira versão punha na frente o que vencia no dia, e a rota
         ia, atravessava e voltava. A ORDEM É SÓ PROXIMIDADE, e
         proximidade é PELA RUA (src/itinerarioRede.js). */
  const marcados=useMemo(()=>ativas.filter(loginMarcado),[ativas]);
  const podeFazer=(e,c)=>atende(e,c)&&atendeCanteiro(canteiroDe(e),c);
  // serviço pronto que nenhum login marcado faz: é o que a máxima acusa
  const semLoginN=modoNovo?prontas.filter(c=>!marcados.some(e=>podeFazer(e,c))).length:0;
  const [sugerindo,setSugerindo]=useState(false);
  const sugerirTudo=async()=>{
    if(sugerindo) return;
    setSugerindo(true);
    try{
      const servicos=prontas.map(c=>({id:chave(c),c,lat:c.coord?.lat??null,lon:c.coord?.lon??null,setor:c.setor,bairro:String(c.r["Bairro"]||"").trim(),
        elig:marcados.map((e,i)=>podeFazer(e,c)?i:-1).filter(i=>i>=0)}));
      const logins=marcados.map(e=>({peso:e.os_por_dia||4,fixos:daEquipe(e.nome).map(p=>p.lat!=null?{lat:p.lat,lon:p.lon}:null)}));
      const partidas=marcados.map(e=>{const k=canteiroDe(e);return (k&&k.lat!=null&&k.lon!=null)?{lat:k.lat,lon:k.lon}:null;});
      // PERTO É PELA RUA. Todo ponto que entra na conta (serviço, o que já
      // está no dia de cada login, canteiro) ganha um número na tabela de
      // distâncias. Sem a malha (arquivo que não carregou), cai para linha
      // reta e a tela DIZ — plano B mudo esconde plano A quebrado.
      const pts=[...servicos.filter(x=>x.lat!=null),...logins.flatMap(l=>l.fixos.filter(Boolean)),...partidas.filter(Boolean)];
      pts.forEach((p,i)=>{p.i=i;});
      let dist,pelaRua=false;
      try{
        setAviso("Medindo as distâncias pelas ruas…");
        const rede=await redeDeRuas();
        const {K,T}=await rede.tabela(pts,f=>setAviso(`Medindo as distâncias pelas ruas… ${Math.round(f*100)}%`));
        dist=(a,b)=>T[a.i*K+b.i];pelaRua=true;
      }catch(e){ console.warn("malha de ruas:",e?.message||e); dist=undefined; }
      const {dono,semLogin}=distribuir(servicos,logins,dist?{dist}:{});
      const porLogin=marcados.map(()=>[]);
      for(const x of servicos){const i=dono.get(x.id);if(i!=null) porLogin[i].push(x);}
      const novas=[...plano];let quantos=0,comServico=0,nSoltos=0,nOutros=0;
      marcados.forEach((eq,i)=>{
        if(!porLogin[i].length) return;
        comServico++;
        let ordem=daEquipe(eq.nome).length;
        const poe=(x,origem)=>{const c=x.c;quantos++;novas.push({dia,equipe:eq.nome,numero_os:c.os,tss:c.tss,ordem:ordem++,origem,
          endereco:[String(c.r["Endereço"]||"").trim(),c.r["Número"]].filter(Boolean).join(", "),
          bairro:c.r["Bairro"]||null,lat:c.coord?.lat??null,lon:c.coord?.lon??null,familia:c.r["Família"]||null,
          autor_email:sess?.perfil?.email||null});};
        // A lista sai EM GRUPOS, não num caminho só: o grupo principal (o
        // maior, saindo do canteiro), depois os outros grupos, e por último
        // os soltos. O pedaço de cada linha fica no `origem` — é o que a
        // tela e o link do Maps leem para separar.
        const {grupos,soltos,sem}=gruposDaRota(porLogin[i],partidas[i],dist);
        (grupos[0]||[]).forEach(x=>poe(x,"sugerido"));
        sem.forEach(x=>poe(x,"sugerido"));                     // sem ponto no mapa: no fim do grupo principal
        grupos.slice(1).forEach((g,k)=>{nOutros+=g.length;g.forEach(x=>poe(x,"grupo"+(k+2)));});
        soltos.forEach(x=>poe(x,"solto"));nSoltos+=soltos.length;
      });
      setPlano(novas);
      const semFam=ativas.length-marcados.length;
      const fora=[semLogin.length?`${semLogin.length} sem nenhum login que faça (veja em Logins e serviços)`:"",
        emEspera.length?`${emEspera.length} esperando a etapa anterior da mesma OS`:"",
        travadas.length?`${travadas.length} travados ou agendados para outro dia`:""].filter(Boolean);
      setAviso((quantos?`${quantos} serviços distribuídos entre ${comServico} logins, ${pelaRua?"pela distância de rua":"EM LINHA RETA (a malha de ruas não carregou — recarregue a página e sugira de novo)"} — confira e salve`:"Nada novo para distribuir")
        +(nOutros||nSoltos?` · ${nOutros+nSoltos} ficaram fora do grupo principal do login (${nOutros} em outros grupos, ${nSoltos} soltos): aparecem separados, no fim da lista`:"")
        +(fora.length?` · Ficaram de fora: ${fora.join("; ")}`:"")
        +(semFam?` · ${semFam} login(s) sem família marcada não recebem nada`:""));
    }catch(e){ setAviso("Erro ao sugerir: "+(e?.message||e)); }
    setSugerindo(false);
  };

  const sugerir=()=>{
    if(modoNovo) return sugerirTudo();
    const usados=new Set(noPlano);
    const novas=[...plano];
    // grupo de trabalho = mesma cobertura de serviço saindo do mesmo canteiro
    const grupos=new Map();
    for(const e of ativas){
      const tp=grupoDe(e);
      if(!tp.length) continue;                      // sem serviço definido: só na mão
      const g=[...tp].sort().join("|")+"§"+(e.canteiro_id||"");
      if(!grupos.has(g)) grupos.set(g,[]);
      grupos.get(g).push(e);
    }
    // especialista antes de polivalente: quem só faz uma frente escolhe
    // primeiro, quem faz várias completa o dia com o que sobrou
    const ordemGrupos=[...grupos.values()].sort((a,b)=>grupoDe(a[0]).length-grupoDe(b[0]).length);
    for(const equipesG of ordemGrupos){
      const livres=equipesG.filter(e=>capacidade(e)-daEquipe(e.nome).length>0);
      if(!livres.length) continue;
      const k=canteiroDe(livres[0]);
      const partida=(k&&k.lat!=null&&k.lon!=null)?{lat:k.lat,lon:k.lon}:null;
      const pool=prontas.filter(c=>!usados.has(chave(c))&&atendeCanteiro(k,c)&&equipesG.some(e=>atende(e,c)));
      if(!pool.length) continue;

      const porSetor=new Map();
      for(const c of pool){const s=c.setor||"—";if(!porSetor.has(s))porSetor.set(s,[]);porSetor.get(s).push(c);}
      const setores=[...porSetor.entries()].map(([s,lista])=>({s,lista:lista.sort(ordemPrazo),eq:[]}));
      // reparte as equipes pelo volume: a próxima vai para o setor com
      // mais serviço por equipe já alocada
      for(const eq of livres){
        const alvo=setores.reduce((a,b)=>
          (b.lista.length/(b.eq.length+1))>(a.lista.length/(a.eq.length+1))?b:a);
        alvo.eq.push(eq);
      }

      for(const st of setores){
        for(const eq of st.eq){
          const jaTem=daEquipe(eq.nome).length;
          const cabe=Math.max(0,capacidade(eq)-jaTem);
          if(!cabe) continue;
          const escolhidas=[];let atrasadas=0;
          while(escolhidas.length<cabe){
            const resto=st.lista.filter(c=>!usados.has(chave(c))&&atende(eq,c)&&!(c.min<0&&atrasadas>=COTA_ATRASO));
            if(!resto.length) break;
            let prox;
            if(!escolhidas.length){
              prox=resto.find(c=>c.coord)||resto[0];        // semente: a mais urgente do setor
            }else{
              const ult=[...escolhidas].reverse().find(c=>c.coord);
              const comCoord=ult?resto.filter(c=>c.coord):[];
              prox=comCoord.length
                ? comCoord.reduce((a,b)=>distKm(ult.coord,b.coord)<distKm(ult.coord,a.coord)?b:a)
                : resto[0];
            }
            escolhidas.push(prox);usados.add(chave(prox));if(prox.min<0) atrasadas++;
          }
          sequenciar(escolhidas,partida).forEach((c,i)=>novas.push({dia,equipe:eq.nome,numero_os:c.os,tss:c.tss,ordem:jaTem+i,origem:"sugerido",
            endereco:[String(c.r["Endereço"]||"").trim(),c.r["Número"]].filter(Boolean).join(", "),
            bairro:c.r["Bairro"]||null,lat:c.coord?.lat??null,lon:c.coord?.lon??null,familia:c.r["Família"]||null,
            autor_email:sess?.perfil?.email||null}));
        }
      }
    }
    setPlano(novas);
    const n=novas.length-plano.length;
    const nOutros=ativas.filter(e=>!grupoDe(e).length).length;
    setAviso((n?`${n} serviços distribuídos — confira antes de salvar`:"Nada novo para distribuir")
      +(emEspera.length?` · ${emEspera.length} esperando a etapa anterior da mesma OS`:"")
      +(nOutros?` · ${nOutros} equipe(s) sem frente definida ficaram de fora — abra o cadastro delas`:""));
  };

  const acrescentar=c=>{
    if(!equipeSel) return;
    const n=daEquipe(equipeSel.nome).length;
    setPlano(p=>[...p,{dia,equipe:equipeSel.nome,numero_os:c.os,tss:c.tss,ordem:n,origem:"mao",
      endereco:[String(c.r["Endereço"]||"").trim(),c.r["Número"]].filter(Boolean).join(", "),
      bairro:c.r["Bairro"]||null,lat:c.coord?.lat??null,lon:c.coord?.lon??null,familia:c.r["Família"]||null,
      autor_email:sess?.perfil?.email||null}]);
  };
  const tirar=p=>setPlano(l=>l.filter(x=>!(x.equipe===p.equipe&&x.numero_os===p.numero_os&&x.tss===p.tss)));
  const mover=(p,d)=>setPlano(l=>{
    const lista=l.filter(x=>x.equipe===p.equipe).sort((a,b)=>a.ordem-b.ordem);
    const i=lista.findIndex(x=>x.numero_os===p.numero_os&&x.tss===p.tss);
    const j=i+d; if(j<0||j>=lista.length) return l;
    [lista[i],lista[j]]=[lista[j],lista[i]];
    lista.forEach((x,k)=>x.ordem=k);
    return [...l.filter(x=>x.equipe!==p.equipe),...lista];
  });
  const salvar=async()=>{
    setSalvando(true);setAviso("");
    try{
      const limpo=plano.map(p=>({dia,equipe:p.equipe,numero_os:p.numero_os,tss:p.tss,ordem:p.ordem,origem:p.origem||"mao",
        endereco:p.endereco||null,bairro:p.bairro||null,lat:p.lat??null,lon:p.lon??null,familia:p.familia||null,
        autor_email:sess?.perfil?.email||null}));
      await salvarItinerario(dia,limpo,sess);
      setAviso("Itinerário salvo ✓");
    }catch(e){setAviso("Erro ao salvar: "+(e.message||e));}
    setSalvando(false);
  };
  /* A ROTA NO GOOGLE MAPS, pronta. (Bryan, 11/12/2026, com o print de uma
     rota de três paradas: "tem como montar a lista de serviços já dessa
     forma? ao invés de endereço por endereço, tive que montar isso
     manualmente".) O Maps aceita origem + 9 paradas + destino num link só
     — e 2.048 caracteres —, então a rota longa vira vários links de 10
     paradas, cada um saindo de onde o anterior terminou. Sai do canteiro;
     sem canteiro com ponto no mapa, sai da primeira parada. Parada com
     ponto vai pela coordenada (é a casa certa); sem ponto, pelo endereço. */
  const PARADAS_POR_LINK=10;
  // de que pedaço da lista é a linha: o grupo principal, outro grupo, ou solto
  const pedacoDe=p=>/^grupo\d+$/.test(p?.origem||"")?p.origem:(p?.origem==="solto"?"solto":"principal");
  const nomeDoPedaco=k=>k==="principal"?"":k==="solto"?"soltos":"grupo "+k.slice(5);
  const linksDaRota=eq=>{
    const l=daEquipe(eq.nome),k=canteiroDe(eq);
    const ponto=p=>{
      if(p.lat!=null) return `${p.lat},${p.lon}`;
      const c=porChave.get(String(p.numero_os)+"§"+String(p.tss));
      return encodeURIComponent([p.endereco,p.bairro,String(c?.r?.["Município"]||"").trim()||"São Paulo","SP"].filter(Boolean).join(", "));
    };
    // CADA PEDAÇO TEM A ROTA DELE. Um link só, costurando o grupo com os
    // soltos, é a rota de 16 km que ele recusou. Só o grupo principal sai
    // do canteiro; os outros saem da primeira parada deles.
    const out=[];let a=0;
    while(a<l.length){
      const ped=pedacoDe(l[a]);let b=a;while(b<l.length&&pedacoDe(l[b])===ped) b++;
      const pts=l.slice(a,b).map(ponto);
      let origem=(ped==="principal"&&k&&k.lat!=null&&k.lon!=null)?`${k.lat},${k.lon}`:null,i=0,de=a+1;
      if(!origem){
        if(pts.length<2){ out.push({pedaco:ped,de:a+1,ate:a+1,url:"https://www.google.com/maps/search/?api=1&query="+pts[0]});a=b;continue; }
        origem=pts[0];i=1;
      }
      while(i<pts.length){
        const bloco=pts.slice(i,i+PARADAS_POR_LINK);
        out.push({pedaco:ped,de,ate:a+i+bloco.length,url:`https://www.google.com/maps/dir/?api=1&origin=${origem}&destination=${bloco[bloco.length-1]}`
          +(bloco.length>1?`&waypoints=${bloco.slice(0,-1).join("%7C")}`:"")+"&travelmode=driving"});
        origem=bloco[bloco.length-1];i+=bloco.length;de=a+i+1;
      }
      a=b;
    }
    return out;
  };
  const rotuloDaRota=(r,todas)=>{
    const n=nomeDoPedaco(r.pedaco),faixa=r.de===r.ate?`parada ${r.de}`:`paradas ${r.de} a ${r.ate}`;
    return n?`${n} · ${faixa}`:(todas.length>1?faixa:"abrir a rota");
  };
  // Texto para mandar ao líder: a rota pronta em cima, e embaixo cada
  // parada com o link dela (com coordenada abre no ponto, sem coordenada
  // abre a busca por texto).
  const copiar=eq=>{
    const l=daEquipe(eq.nome);
    const k=canteiroDe(eq);
    const rotas=linksDaRota(eq);
    const txt=[`*${eq.nome}* — ${fmtDiaShort(dia)}`+(k?`\nSaída: ${k.nome}`:""),
      ...rotas.map(r=>(rotas.length>1?`Rota (${rotuloDaRota(r,rotas)}): `:"Rota do dia: ")+r.url),
      ...l.map((p,i)=>{
      const ped=pedacoDe(p),virou=ped!=="principal"&&ped!==pedacoDe(l[i-1]);
      const cab=virou?(ped==="solto"?"— SOLTOS (longe dos outros, por último) —\n":`— ${nomeDoPedaco(ped).toUpperCase()} (longe do grupo principal) —\n`):"";
      const link=p.lat?`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`
        :`https://www.google.com/maps/search/?api=1&query=`+encodeURIComponent(`${p.endereco}, ${p.bairro||""}, SAO PAULO`);
      const c=porChave.get(String(p.numero_os)+"§"+String(p.tss));
      return `${cab}${i+1}. OS ${p.numero_os} — ${p.tss}\n${p.endereco}${p.bairro?" — "+p.bairro:""}\n${link}${c?.nota?"\n⚠ "+c.nota:""}`;
    })].join("\n\n");
    navigator.clipboard?.writeText(txt).then(()=>setAviso(`Itinerário de ${eq.nome} copiado`),()=>setAviso("Não consegui copiar"));
  };

  if(semTabela) return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:24,color:C.textMuted,fontSize:13,lineHeight:1.6}}>
    As tabelas do itinerário ainda não existem no banco. Rode <code>sql/itinerario.sql</code> no Supabase e depois <code>python3 scripts/semear_itinerario.py</code>, que cadastra as equipes a partir do que elas executaram.
  </div>;
  if(!equipes) return <div style={{color:C.textDim,fontSize:13,padding:24}}>Carregando equipes…</div>;

  const bt=(txt,fn,cor,on=true)=><button onClick={fn} disabled={!on}
    style={{fontSize:12,fontWeight:700,padding:"6px 14px",borderRadius:RAIO,cursor:on?"pointer":"default",
      border:`1px solid ${A(cor,"55")}`,background:A(cor,"14"),color:cor,opacity:on?1:.45}}>{txt}</button>;
  const td={padding:"7px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12.5};

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"10px 16px",background:C.card,
      borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>Dia
        <input type="date" value={dia} onChange={e=>setDia(e.target.value)}
          style={{fontSize:12,fontFamily:FONTE_UI,color:C.accent,background:C.accentBg,border:"1px solid rgba(59,130,246,0.35)",
            borderRadius:RAIO,padding:"3px 8px",colorScheme:"var(--c-scheme)"}}/></label>
      <span style={{width:1,height:14,background:C.border}}/>
      <span style={{fontSize:12,color:C.textDim}}>{plano.length} serviços em {new Set(plano.map(p=>p.equipe)).size} equipes ·
        {" "}{prontas.length} livres ·{" "}
        {emEspera.length>0&&<><span style={{color:COR_NOTA}} title="Etapa posterior de uma OS que ainda tem etapa aberta">{emEspera.length} em espera</span> · </>}
        <span style={{color:C.amber}}>{travadas.length} travadas</span>
        {semLoginN>0&&<> · <span data-sem-login-dia={semLoginN} style={{color:C.red,fontWeight:700}}
          title="Serviço livre que nenhum login marcado faz. Marque em Logins e serviços.">{semLoginN} sem login que faça</span></>}</span>
      <div style={{flex:1}}/>
      {!modoNovo&&<label title="Parte do dia guardada para as prioridades que a Sabesp manda no meio do dia"
        style={{display:"flex",alignItems:"center",gap:5,fontSize:12,color:C.textDim}}>Reserva
        <input type="number" min={0} max={80} step={5} value={reserva}
          onChange={e=>setReserva(Math.max(0,Math.min(80,+e.target.value||0)))}
          style={{width:50,fontSize:12,fontFamily:FONTE_UI,color:C.amber,background:"transparent",
            border:`1px solid ${C.border}`,borderRadius:RAIO,padding:"3px 6px"}}/>%</label>}
      {bt("Logins e serviços",()=>setVendoEscala(true),C.accent)}
      {/* No modo novo o que cada login faz vem de "Logins e serviços"; a
          frente de cada serviço não decide mais nada, e duas telas para a
          mesma coisa confundem (Bryan, 11/12/2026). Fica para o banco em
          que ninguém foi marcado, onde o Sugerir antigo ainda roda. */}
      {!modoNovo&&bt("Frentes",()=>setVendoFrentes(true),C.textMuted)}
      {bt(canteiros.some(k=>k.lat==null)?"Canteiros ⚠":"Canteiros",()=>setVendoCanteiros(true),
        canteiros.some(k=>k.lat==null)?C.amber:C.textMuted)}
      {bt(sugerindo?"Sugerindo…":"Sugerir",sugerir,C.accent,!sugerindo)}
      {bt(salvando?"Salvando…":"Salvar",salvar,C.green,!salvando&&!!sess)}
      {bt("Limpar",()=>setPlano([]),C.red,plano.length>0)}
    </div>
    {aviso&&<div style={{fontSize:12.5,marginBottom:12,color:aviso.startsWith("Erro")?C.red:C.green}}>{aviso}</div>}

    <div style={{display:"grid",gridTemplateColumns:"260px 1fr",gap:14,alignItems:"start"}}>
      {/* equipes */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
        <div style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,fontSize:10,letterSpacing:"0.18em",
          textTransform:"uppercase",color:C.textDim}}>Equipes</div>
        {ativas.length===0&&<div style={{padding:14,fontSize:12.5,color:C.textDim}}>Nenhuma equipe ativa cadastrada.</div>}
        {/* No Sugerir novo a lista não é mais por frente (que saía do nome do
            login): é por quem TEM serviço no dia, quem não tem e quem ainda
            falta marcar. Sem teto, o número é só quantos ele tem. */}
        {modoNovo&&[["COM SERVIÇO NO DIA",e=>daEquipe(e.nome).length>0],
          ["SEM SERVIÇO NO DIA",e=>!daEquipe(e.nome).length&&loginMarcado(e)],
          ["SEM FAMÍLIA MARCADA · não recebem",e=>!daEquipe(e.nome).length&&!loginMarcado(e)]].map(([tit,cabe])=>{
          const lista=ativas.filter(cabe).sort((a,b)=>a.nome.localeCompare(b.nome));
          if(!lista.length) return null;
          return <div key={tit} data-grupo={tit}>
            <div style={{padding:"6px 14px",fontSize:10.5,letterSpacing:"0.08em",color:C.textDim,background:C.headerBg}}>{tit} · {lista.length}</div>
            {lista.map(e=>{const n=daEquipe(e.nome).length;
              return <div key={e.nome} data-equipe={e.nome} onClick={()=>setSel(e.nome)}
                style={{padding:"8px 14px",cursor:"pointer",display:"flex",gap:8,alignItems:"center",
                  background:sel===e.nome?C.sideActive:"transparent",borderLeft:`2px solid ${sel===e.nome?C.accent:"transparent"}`}}>
                <span style={{flex:1,minWidth:0,fontSize:12.5,color:sel===e.nome?C.text:C.textMuted,overflow:"hidden",
                  textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={e.nome}>{e.nome.replace(/^.*?-\s*/,"")}</span>
                <span style={{...numStyle,fontSize:11.5,color:n?C.text:C.textDim}}>{n||""}</span>
              </div>;})}
          </div>;})}
        {!modoNovo&&[...TIPOS_ORD,"OUTROS"]
          .filter(t=>ativas.some(e=>e.tipo===t)).map(t=><div key={t}>
          <div style={{padding:"6px 14px",fontSize:10.5,letterSpacing:"0.1em",color:C.textDim,background:C.headerBg}}>{t}</div>
          {ativas.filter(e=>e.tipo===t).map(e=>{const n=daEquipe(e.nome).length;const cap=capacidade(e);const cheio=n>=cap;
            return <div key={e.nome} onClick={()=>setSel(e.nome)}
              style={{padding:"8px 14px",cursor:"pointer",display:"flex",gap:8,alignItems:"center",
                background:sel===e.nome?C.sideActive:"transparent",borderLeft:`2px solid ${sel===e.nome?C.accent:"transparent"}`}}>
              <span style={{flex:1,minWidth:0,fontSize:12.5,color:sel===e.nome?C.text:C.textMuted,overflow:"hidden",
                textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={e.nome}>{e.nome.replace(/^.*?-\s*/,"")}</span>
              <span style={{...numStyle,fontSize:11.5,color:n?(cheio?C.green:C.amber):C.textDim}}>{n}/{cap}</span>
            </div>;})}
        </div>)}
      </div>

      {/* o dia da equipe escolhida */}
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
          <div style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:10}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:13.5,fontWeight:700,color:C.text}}>{equipeSel?equipeSel.nome:"Escolha uma equipe"}</div>
              {equipeSel&&<div style={{fontSize:11.5,color:C.textDim}}>{loginMarcado(equipeSel)?"faz: "+equipeSel.familias.join(" · ")
                :modoNovo?"sem família marcada: não recebe do Sugerir (Logins e serviços)":equipeSel.tipo+" · cabe "+capacidade(equipeSel)+" no dia"}{canteiroDe(equipeSel)?" · sai de "+canteiroDe(equipeSel).nome:""}{equipeSel.lider?" · "+equipeSel.lider:""}</div>}
            </div>
            {equipeSel&&bt("Cadastro",()=>setEditando(equipeSel),C.accent)}
            {equipeSel&&daEquipe(equipeSel.nome).length>0&&bt("Copiar para o WhatsApp",()=>copiar(equipeSel),C.green)}
          </div>
          {equipeSel&&(()=>{const rotas=linksDaRota(equipeSel);if(!rotas.length) return null;
            return <div data-rota-maps={rotas.length} style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",fontSize:12,color:C.textDim}}>
              <span>Rota no Google Maps:</span>
              {rotas.map(r=>{const cor=r.pedaco==="principal"?C.accent:C.amber;
                return <a key={r.de} href={r.url} target="_blank" rel="noreferrer" data-pedaco={r.pedaco}
                  style={{fontSize:12,fontWeight:700,padding:"4px 12px",borderRadius:RAIO,textDecoration:"none",
                    border:`1px solid ${A(cor,"55")}`,background:A(cor,"14"),color:cor}}>
                  {rotuloDaRota(r,rotas)}</a>;})}
            </div>;})()}
          {equipeSel&&<table style={{width:"100%",borderCollapse:"collapse"}}>
            <tbody>{daEquipe(equipeSel.nome).map((p,i,l)=>{
              const c=porChave.get(String(p.numero_os)+"§"+String(p.tss));
              const ped=pedacoDe(p),virou=ped!=="principal"&&ped!==pedacoDe(l[i-1]);
              const quantosNoPedaco=virou?l.filter(x=>pedacoDe(x)===ped).length:0;
              return <React.Fragment key={p.numero_os+p.tss}>
              {virou&&<tr data-divisa={ped}><td colSpan={5} style={{padding:"7px 12px",fontSize:11,letterSpacing:"0.06em",fontWeight:700,
                color:C.amber,background:A(C.amber,"10"),borderBottom:`1px solid ${C.border}`}}>
                {ped==="solto"?`SOLTOS · ${quantosNoPedaco} serviço${quantosNoPedaco===1?"":"s"} longe dos outros — nenhum outro login tem serviço mais perto. Ficam por último, fora da rota do grupo.`
                  :`${nomeDoPedaco(ped).toUpperCase()} · ${quantosNoPedaco} serviços juntos, longe do grupo de cima. Têm a rota deles.`}</td></tr>}
              <tr>
                <td style={{...td,...numStyle,width:28,color:C.textDim}}>{i+1}</td>
                <td style={{...td,...numStyle,color:C.accent,fontWeight:600,whiteSpace:"nowrap"}}>{p.numero_os}</td>
                <td style={td}>{p.tss}
                  <div style={{fontSize:11.5,color:C.textDim}}>
                    <span onClick={()=>c&&abrirNoMapa(c.r)} style={{cursor:c?"pointer":"default",textDecoration:c?"underline":"none",
                      textDecorationColor:p.lat?C.green:C.textDim,textUnderlineOffset:3}}>
                      {p.lat?"📍":"🔍"} {p.endereco}</span>{p.bairro?" — "+p.bairro:""}</div>
                  {c?.nota&&<div style={{fontSize:11.5,color:COR_NOTA}}>⚠ {c.nota}</div>}
                  {foraDeOrdem.has(String(p.numero_os).trim()+"§"+String(p.tss).trim())&&
                    <div style={{fontSize:11,color:C.amber}}>⚠ etapa posterior de uma OS que aparece mais abaixo neste mesmo dia — use ↓ para pôr depois dela</div>}</td>
                <td style={{...td,...numStyle,whiteSpace:"nowrap",color:c&&c.min<0?C.red:C.textMuted}}>{c?c.r["Tempo Residual"]:""}</td>
                <td style={{...td,whiteSpace:"nowrap",color:C.textDim}}>
                  <span onClick={()=>mover(p,-1)} style={{cursor:"pointer",padding:"0 4px"}}>↑</span>
                  <span onClick={()=>mover(p,1)} style={{cursor:"pointer",padding:"0 4px"}}>↓</span>
                  <span onClick={()=>tirar(p)} title="Tirar do itinerário" style={{cursor:"pointer",padding:"0 4px",color:C.red}}>✕</span>
                </td></tr></React.Fragment>;})}
              {daEquipe(equipeSel.nome).length===0&&<tr><td style={{...td,color:C.textDim}} colSpan={5}>Nada no dia ainda. Use Sugerir, ou acrescente da lista abaixo.</td></tr>}
            </tbody></table>}
        </div>

        {/* candidatas do tipo da equipe */}
        {equipeSel&&<div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
          <div style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,fontSize:10,letterSpacing:"0.18em",
            textTransform:"uppercase",color:C.textDim}}>Livres para esta equipe — as mais urgentes primeiro</div>
          <div style={{maxHeight:420,overflowY:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <tbody>{disponiveis.filter(c=>atende(equipeSel,c))
                .sort((a,b)=>(segurada(a)?1:0)-(segurada(b)?1:0)||ordemPrazo(a,b)).slice(0,60).map(c=>
                <tr key={chave(c)} style={{opacity:segurada(c)?.55:1}}>
                  <td style={{...td,width:28}}><span onClick={()=>acrescentar(c)}
                    title={segurada(c)?"Espera a etapa anterior — põe na mão se souber que já foi feita":"Pôr nesta equipe"}
                    style={{cursor:"pointer",color:segurada(c)?COR_NOTA:C.accent,border:`1px solid ${C.border}`,borderRadius:RAIO,padding:"0 6px"}}>+</span></td>
                  <td style={{...td,...numStyle,color:C.accent,fontWeight:600,whiteSpace:"nowrap"}}>{c.os}</td>
                  <td style={td}>{c.tss}<div style={{fontSize:11.5,color:C.textDim}}>
                    {c.coord?"📍":"🔍"} {String(c.r["Endereço"]).trim()}, {c.r["Número"]} — {c.r["Bairro"]}</div>
                    {c.agendado===dia&&<div style={{fontSize:11,color:"#34d399"}}>AGENDADO para hoje</div>}
                    {segurada(c)&&<div style={{fontSize:11,color:COR_NOTA}}>⏳ espera terminar: {segurada(c)}</div>}</td>
                  <td style={{...td,...numStyle,whiteSpace:"nowrap",color:c.min<0?C.red:C.green}}>{c.r["Tempo Residual"]}</td>
                </tr>)}
                {disponiveis.filter(c=>atende(equipeSel,c)).length===0&&
                  <tr><td style={{...td,color:C.textDim}} colSpan={4}>Nenhuma OS livre que esta equipe atenda hoje.</td></tr>}
              </tbody></table>
          </div>
        </div>}

        {(travadas.length>0||emEspera.length>0)&&<div style={{fontSize:11.5,color:C.textDim,lineHeight:1.6}}>
          <b style={{color:C.amber}}>Fora do Sugerir de propósito:</b> {travadas.filter(c=>c.trava).length} com impedimento na nota
          (LAJE, GEOINFRA, CONVIAS), {travadas.filter(c=>!c.trava).length} agendadas para outro dia
          {emEspera.length>0&&<> e <span style={{color:COR_NOTA}}>{emEspera.length} esperando a etapa anterior da mesma OS</span> —
            reposição e asfalto não entram enquanto o serviço que abriu o buraco continua na carteira. Aparecem no fim da lista acima,
            para você pôr na mão quando souber que a etapa de trás já foi feita</>}.
        </div>}
      </div>
    </div>
    {vendoEscala&&<EscalaLoginsModal equipes={equipes} candidatos={candidatos} famDeTss={famDeTss} atende={atende} sess={sess}
      inicial={typeof vendoEscala==="string"?vendoEscala:null}
      onClose={()=>setVendoEscala(false)}
      onSalvou={lista=>{
        const m=new Map(lista.map(e=>[e.nome,e]));
        setEquipes(l=>[...l.map(x=>m.get(x.nome)||x),...lista.filter(e=>!l.some(x=>x.nome===e.nome))]);
        setAviso(`${lista.length} login(s) salvos ✓ — o Sugerir já usa o que foi marcado`);}}/>}
    {vendoCanteiros&&<CanteiroModal canteiros={canteiros} sess={sess}
      onClose={()=>setVendoCanteiros(false)}
      onSalvou={k=>setCanteiros(l=>l.map(x=>x.id===k.id?k:x))}/>}
    {vendoFrentes&&<FrenteTssModal linhas={linhasFrente} sess={sess}
      onClose={()=>setVendoFrentes(false)}
      onSalvou={(tss,tipo)=>setTssTipo(m=>({...m,[tss]:{...(m[tss]||{tipo:tipo||"OUTROS",conf:0}),manual:tipo}}))}/>}
    {editando&&<EquipeModal equipe={editando} equipes={ativas} canteiros={canteiros} tssTipo={tssTipoEf} sess={sess}
      modoNovo={modoNovo} aoAbrirServicos={()=>{const n=editando.nome;setEditando(null);setVendoEscala(n);}}
      onClose={()=>setEditando(null)}
      onSalvou={lista=>{
        const m=new Map(lista.map(e=>[e.nome,e]));
        setEquipes(l=>l.map(x=>m.get(x.nome)||x));setEditando(null);setSel(lista[0].nome);
        setAviso(lista.length>1?`Cadastro salvo e aplicado a ${lista.length-1} outra(s) equipe(s) ✓`
          :`Cadastro de ${lista[0].nome} salvo ✓`);}}/>}
  </div>;
}
