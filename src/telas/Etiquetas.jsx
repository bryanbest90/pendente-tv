/* ════════════════════════════════════════════════════════════
   Etiquetas.jsx — a aba Etiquetas.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useMemo, useEffect } from "react";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import { emLotes as lotesJuntos } from "../paginas.js";
import {
  lerXLSX, fetch, FONTE_UI, numStyle, RAIO, norm, C, A, tokenFresco, TAGS, corDaTag, fmtDia,
  Etiqueta, COR_NOTA, diaISO, lerAteOFim
} from "../nucleo.jsx";


/* ── Etiquetas: o que foi fechado em cada uma ──────────────
   A pergunta que isso responde é "das que eu marquei, quantas
   morreram?" — e ela não se responde com uma soma só. Uma ouvidoria
   encerrada por imóvel fechado saiu da carteira mas não resolveu
   nada para o cliente, e é ela que volta como reclamação. Por isso a
   tabela separa o que foi EXECUTADO do que apenas SAIU.

   A data que manda é a do desfecho, não a da etiqueta: o período
   pergunta "o que fechou nesta semana", não "o que foi etiquetado".
   Serviço ainda sem baixa aparece à parte, porque não tem data — e
   é justamente a fila que alguém precisa cobrar.

   Fonte: os_nota (etiquetas) cruzada com os_desfecho (sql/desfecho.sql),
   pelo par (OS, TSS), que é a unidade de trabalho do sistema inteiro.
   ───────────────────────────────────────────────────────── */
/* ── O que aconteceu com UMA OS ───────────────────────────
   As três buscas abaixo são por NÚMERO DE OS, não por janela de
   datas, e isso é a correção de fundo da aba Etiquetas.

   Antes, desfecho e execução eram buscados dentro do período
   escolhido na tela. Quem olhava 30 dias só enxergava baixa
   daqueles 30 dias — e a OS que saiu da carteira em outra data
   caía num balde chamado "baixa fora do período", que na prática
   queria dizer três coisas diferentes ao mesmo tempo: fechou antes,
   fechou depois, ou ninguém sabe. São coisas distintas e ele
   precisa distinguir.

   Agora a pergunta é outra: dado este punhado de OS etiquetadas
   (dezenas, não milhares), o que se sabe sobre cada uma em TODO o
   histórico? Aí a janela volta a ser só um filtro de exibição, por
   data de saída da carteira, e não um limite do que se pode saber.

   Como são poucas OS, filtrar por in.(...) é barato — bem mais
   barato que baixar os 13 mil registros de execução do mês. */
/* Os lotes saem JUNTOS (02/01/2027): em fila, as três buscas de 250 OS
   levavam 2,4 s no banco de verdade. O resultado volta na ordem dos lotes. */
const emLotes=async(numeros,fn,tam=120)=>{
  const out=[];
  for(const parte of await lotesJuntos(numeros,tam,fn)) if(parte) out.push(...parte);
  return out;
};
const listaIn=ns=>"("+ns.map(n=>`"${String(n).replace(/"/g,"")}"`).join(",")+")";

async function fetchDesfechosDeOS(numeros){
  if(!numeros.length) return [];
  return emLotes(numeros,async ns=>{
    // Uma linha por OS × serviço × dia: passa de mil sem avisar.
    return lerAteOFim(SUPABASE_URL+`/rest/v1/os_desfecho?select=*&numero_os=in.${listaIn(ns)}`+
      `&order=numero_os.asc,tss.asc,dia.asc`);
  });
}
async function fetchExecucaoDeOS(numeros){
  if(!numeros.length) return [];
  return emLotes(numeros,ns=>lerAteOFim(SUPABASE_URL+
    `/rest/v1/execucao?select=numero_os,tss,dia,equipe&numero_os=in.${listaIn(ns)}`+
    `&order=numero_os.asc,tss.asc,dia.asc`));
}
// O DIA EM QUE A OS SAIU DA CARTEIRA.
// O pendente_diario_os é uma foto por dia de tudo que estava no
// pendente. O último dia em que a OS aparece é o último dia em que
// ela ainda estava lá: no dia seguinte, saiu. Isso é FATO, vem do
// próprio pendente e não depende do EM RUA ter sido importado.
// Testado nas 22 etiquetadas que o painel não sabia explicar: as 22
// têm data de saída. Ou seja, "não sei o que houve" nunca precisa
// significar "não sei nem quando".
/* ⚠ ESTA LEITURA ERA CORTADA, e o corte mudava a resposta. Ela traz
   uma linha por OS × dia de foto, e "o dia em que saiu" é o MAIOR dia
   que voltar. OS etiquetada é justamente a que fica muito tempo na
   carteira: 120 OS com nove dias cada já passam de mil linhas. Com a
   resposta cortada num pedaço arbitrário, o maior dia do pedaço é
   anterior ao verdadeiro — e a aba afirmava que a OS tinha saído da
   carteira num dia em que ela ainda estava lá. Achado lendo o código
   em 08/12/2026; a conferência no banco está no ONDE_PARAMOS. */
async function fetchSaidaDeOS(numeros){
  if(!numeros.length) return [];
  return emLotes(numeros,ns=>lerAteOFim(SUPABASE_URL+
    `/rest/v1/pendente_diario_os?select=numero_os,tss,dia&numero_os=in.${listaIn(ns)}`+
    `&order=dia.desc,numero_os.asc,tss.asc`));
}
// Classificação à mão, para o que saiu da carteira sem deixar
// registro. Grava com origem='manual', e o classificar_dia tem um
// "WHERE os_desfecho.origem='auto'" no ON CONFLICT justamente para
// nunca pisar nela: o robô pode rodar à vontade depois.
async function salvarDesfechoManual(reg,sess){
  const cab=authHeaders(await tokenFresco(sess));
  // classificado_por é UUID e não tem default nesta tabela (o os_nota
  // tem, por isso lá o autor_id aparece sozinho). Quem classificou vai
  // na observação, que é texto e já existe — melhor do que pedir uma
  // migração só para guardar um nome.
  const quem=sess?.perfil?.nome||sess?.perfil?.email||"";
  const corpo={numero_os:String(reg.numero_os).trim(),tss:String(reg.tss||"").trim(),
    dia:reg.dia,desfecho:reg.desfecho,
    status_os:"(classificado a mão)",resultado:null,causa_resultado:reg.causa||null,
    equipe:reg.equipe||null,lider:null,
    observacao:[reg.observacao||"",quem?`— ${quem}`:""].filter(Boolean).join(" ").trim()||null,
    origem:"manual",classificado_em:new Date().toISOString()};
  const r=await fetch(SUPABASE_URL+"/rest/v1/os_desfecho?on_conflict=numero_os,tss,dia",{
    method:"POST",
    headers:{...cab,"Prefer":"return=representation,resolution=merge-duplicates"},
    body:JSON.stringify([corpo])});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json())[0]||null;
}

async function fetchDesfechoTipos(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/desfecho_tipo?select=codigo,rotulo,conta_producao,sai_carteira,cor,ordem&order=ordem.asc",{headers:HEADERS});
  if(!r.ok) return null;
  return r.json();
}

/* ── Dizer à mão o que houve com a OS ─────────────────────
   Existe um caso que robô nenhum resolve: a OS que sai da carteira
   sem nunca ter sido despachada para uma equipe. CONVIAS e GEOINFRA
   são assim — ficam paradas esperando terceiro e um dia a Sabesp
   encerra. Nunca entram no EM RUA, porque o EM RUA é o plano das
   equipes; e nunca entram na execução, porque não foram executadas.
   Das 22 etiquetadas sem explicação em 02/10, 8 saíram todas no
   mesmo 30/09 e eram justamente FRESAR E RECAPEAR com CONVIAS e
   GEOINFRA. Para essas, só quem sabe é ele.

   A tabela já estava pronta para isso desde o começo: os_desfecho
   tem origem ('auto' | 'manual') e o classificar_dia só sobrescreve
   onde origem='auto'. Faltava a tela. */
function DesfechoManualModal({item,tipos,sess,onClose,onSalvou}){
  const padrao=item.saiuEm||item.dia||diaISO(new Date());
  const [cod,setCod]=useState("");
  const [dia,setDia]=useState(String(padrao).slice(0,10));
  const [causa,setCausa]=useState("");
  const [obs,setObs]=useState("");
  const [indo,setIndo]=useState(false);
  const [erro,setErro]=useState("");
  const opcoes=(tipos||[]).filter(t=>t.sai_carteira)
    .sort((a,b)=>(b.conta_producao?1:0)-(a.conta_producao?1:0)||a.ordem-b.ordem);
  const gravar=async()=>{
    if(!cod) return setErro("Escolha o que aconteceu.");
    setIndo(true);setErro("");
    try{
      const salvo=await salvarDesfechoManual({numero_os:item.numero_os,tss:item.tss,dia,
        desfecho:cod,causa:causa.trim()||null,observacao:obs.trim()||null},sess);
      onSalvou(salvo);
    }catch(e){setErro(e.message||String(e));setIndo(false);}
  };
  const campo={padding:"6px 9px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,
    color:C.text,fontSize:12.5,fontFamily:"inherit",colorScheme:"var(--c-scheme)",width:"100%"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1200,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:520,padding:20,display:"flex",flexDirection:"column",gap:13}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>O que aconteceu com esta OS?</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          <span style={numStyle}>{item.numero_os}</span> · {item.tss}
          {item.endereco?<><br/>{item.endereco}{item.bairro?" — "+item.bairro:""}</>:null}
        </div>
        <div style={{fontSize:12,color:COR_NOTA,marginTop:6,lineHeight:1.5}}>
          Saiu da carteira em <b>{item.saiuEm?fmtDia(item.saiuEm):"data desconhecida"}</b> e o GEOCALL não
          deixou registro do motivo — nem no EM RUA, nem no relatório de execução.</div>
      </div>
      <label style={{fontSize:12,color:C.textDim}}>O que houve
        <select value={cod} onChange={e=>{setCod(e.target.value);setErro("");}} style={{...campo,marginTop:4,color:cod?C.text:C.textDim}}>
          <option value="">— escolha —</option>
          {opcoes.map(t=><option key={t.codigo} value={t.codigo}>{t.rotulo}{t.conta_producao?" (conta produção)":""}</option>)}
        </select></label>
      <label style={{fontSize:12,color:C.textDim}}>Dia da baixa
        <input type="date" value={dia} onChange={e=>setDia(e.target.value)} style={{...campo,marginTop:4}}/>
        <span style={{fontSize:11,color:C.textDim}}>Vem do último dia em que a OS apareceu no pendente. Corrija se souber a data certa.</span></label>
      <label style={{fontSize:12,color:C.textDim}}>Motivo, em uma linha (opcional)
        <input value={causa} onChange={e=>setCausa(e.target.value)} placeholder="ex: encerrada pela Sabesp, obra assumida pela CONVIAS"
          style={{...campo,marginTop:4}}/></label>
      <label style={{fontSize:12,color:C.textDim}}>Observação (opcional)
        <textarea value={obs} onChange={e=>setObs(e.target.value)} rows={2} style={{...campo,marginTop:4,resize:"vertical"}}/></label>
      <div style={{fontSize:11,color:C.textDim,lineHeight:1.5}}>
        Fica gravado como classificação manual. O robô que classifica o EM RUA nunca sobrescreve
        o que você marcou aqui.</div>
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>{erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Cancelar</button>
        <button onClick={gravar} disabled={indo}
          style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,border:`1px solid ${A(C.green,"55")}`,
            background:A(C.green,"14"),color:C.green,cursor:indo?"default":"pointer",opacity:indo?.5:1}}>{indo?"Salvando…":"Salvar"}</button>
      </div>
    </div>
  </div>;
}

export function EtiquetasView({notas,rawRows,sess}){
  const hoje=diaISO(new Date());
  const trintaDias=()=>{const d=new Date();d.setDate(d.getDate()-29);return diaISO(d);};
  const [de,setDe]=useState(trintaDias);
  const [ate,setAte]=useState(hoje);
  const [tipos,setTipos]=useState(null);
  const [desf,setDesf]=useState(null);
  const [exec,setExec]=useState(null);
  const [saida,setSaida]=useState(null);         // OS§TSS -> último dia na carteira
  const [erro,setErro]=useState("");
  const [carregando,setCarregando]=useState(true);
  const [aberta,setAberta]=useState(null);       // etiqueta cuja lista está aberta
  const [classificando,setClassificando]=useState(null);  // item aberto no modal manual
  const [ver,setVer]=useState(0);                // recarrega depois de classificar à mão

  // Os números de OS etiquetados. É a lista que manda nas três buscas:
  // em vez de "o que caiu neste período", a pergunta passa a ser "o que
  // se sabe sobre estas OS". São dezenas — cabe num in.(...).
  const numerosOS=useMemo(()=>[...new Set((notas||[]).filter(n=>(n.tags||[]).length)
    .map(n=>String(n.numero_os||"").trim()).filter(Boolean))],[notas]);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setCarregando(true);setErro("");
      try{
        // Três fontes, e cada uma responde uma coisa:
        //   os_desfecho      POR QUE a OS saiu — só existe onde o EM RUA
        //                    foi importado COM resultado preenchido
        //   execucao         que foi executada — cobre o mês todo, mas
        //                    não sabe dizer mais nada
        //   pendente_diario  QUANDO ela saiu da carteira — sempre existe,
        //                    porque é o próprio pendente se olhando
        // A terceira é a novidade, e é ela que acaba com o balde de
        // "fora do período": agora o pior caso é "saiu em tal dia, motivo
        // não registrado", que já é uma frase acionável.
        const [t,d,e,s]=await Promise.all([
          fetchDesfechoTipos(),
          fetchDesfechosDeOS(numerosOS),
          fetchExecucaoDeOS(numerosOS).catch(()=>[]),
          fetchSaidaDeOS(numerosOS).catch(()=>[])]);
        if(!vivo) return;
        setExec(e||[]);
        const ult=new Map();
        for(const r of s||[]){
          const k=String(r.numero_os||"").replace(/\D/g,"")+"§"+norm(r.tss||"");
          const dia=String(r.dia||"").slice(0,10);
          if(!ult.has(k)||dia>ult.get(k)) ult.set(k,dia);
        }
        setSaida(ult);
        if(!t||!d){setErro("tabela");setTipos(null);setDesf(null);}
        else{setTipos(t);setDesf(d);}
      }catch(e){if(vivo) setErro(String(e.message||e));}
      if(vivo) setCarregando(false);
    })();
    return()=>{vivo=false;};
  },[numerosOS,ver]);

  // A chave é a mesma do resto do sistema: OS só com os dígitos e TSS
  // normalizada. Comparar o texto cru não casa — o em_rua, de onde sai
  // o desfecho, escreve a OS e a TSS com outra pontuação que o pendente.
  const dig=v=>String(v??"").replace(/\D/g,"");
  const chave=(os,tss)=>dig(os)+"§"+norm(tss||"");

  // (OS, TSS) -> desfecho do período. Se a mesma OS fechou duas vezes
  // no período (reabriu), vale a última: é o destino atual dela.
  // O mapa por OS sozinha cobre dois casos reais: o classificador grava
  // TSS vazia quando o em_rua não a trouxe, e a OS troca de TSS no meio
  // do caminho (o vazamento é resolvido e ela vira reposição), enquanto
  // a nota ficou na TSS antiga. Entre duas baixas da mesma OS vence a
  // que conta produção.
  const {porChave,porOS}=useMemo(()=>{
    const m=new Map(),o=new Map();
    for(const d of desf||[]){
      m.set(chave(d.numero_os,d.tss),d);
      const k=dig(d.numero_os),anterior=o.get(k);
      if(!anterior||(d.desfecho==="EXECUTADA"&&anterior.desfecho!=="EXECUTADA")) o.set(k,d);
    }
    return {porChave:m,porOS:o};
  },[desf]);
  // Execuções confirmadas, a segunda fonte. Só sabem dizer "executada".
  const {execChave,execOS}=useMemo(()=>{
    const m=new Map(),o=new Map();
    for(const x of exec||[]){
      m.set(chave(x.numero_os,x.tss),x);
      if(!o.has(dig(x.numero_os))) o.set(dig(x.numero_os),x);
    }
    return {execChave:m,execOS:o};
  },[exec]);
  const tipoPor=useMemo(()=>Object.fromEntries((tipos||[]).map(t=>[t.codigo,t])),[tipos]);
  const colunas=useMemo(()=>(tipos||[]).filter(t=>t.sai_carteira)
    .sort((a,b)=>(b.conta_producao?1:0)-(a.conta_producao?1:0)||a.ordem-b.ordem),[tipos]);

  // O que ainda está na carteira hoje. Sem isso não dá para separar
  // "não fechou" de "fechou antes do período": as duas apareceriam
  // como se estivessem em aberto, que foi o que confundiu a conta.
  const naCarteira=useMemo(()=>{
    if(!rawRows?.length) return null;              // null = pendente não carregado
    return new Set(rawRows.map(r=>chave(r["Número OS"],r["TSS"])));
  },[rawRows]);

  /* Uma linha por etiqueta. Um serviço com duas etiquetas conta nas duas
     — é o que se quer: a pergunta é sobre a etiqueta, não sobre a OS.

     QUATRO destinos, e eles são excludentes de propósito. O antigo
     "fora do período" juntava os três últimos num só, e por isso não
     respondia nada:

       na carteira    ainda no pendente de hoje — é a fila a cobrar
       com motivo     saiu E se sabe por quê, dentro do período
       sem motivo     saiu, sabemos o DIA, mas ninguém registrou o porquê
       fora do período  saiu (com ou sem motivo) em data fora da janela

     Agora "fora do período" quer dizer exatamente isso e nada mais: a
     data existe e está fora. E "sem motivo" é a única caixa de coisa
     desconhecida que sobrou — é onde ele clica para classificar à mão. */
  const linhas=useMemo(()=>{
    const dentro=d=>!!d&&d>=de&&d<=ate;
    return TAGS.map(t=>t.id).map(id=>{
      const minhas=(notas||[]).filter(n=>(n.tags||[]).includes(id));
      const porTipo={};let fechadas=0,carteira=0,fora=0,semMotivo=0;const itens=[];
      for(const n of minhas){
        const k=chave(n.numero_os,n.tss),os=dig(n.numero_os);
        const aberta=naCarteira?naCarteira.has(k):false;
        // A busca pela OS sozinha só vale para serviço que JÁ saiu da
        // carteira: se ele ainda está lá, a baixa é de outra TSS da
        // mesma OS e não fechou este.
        const d=porChave.get(k)||(aberta?null:porOS.get(os));
        const x=d?null:(execChave.get(k)||(aberta?null:execOS.get(os)));
        const cod=d?d.desfecho:(x?"EXECUTADA":null);
        // O dia que vale é o da baixa quando ela existe; senão, o
        // último dia em que a OS apareceu no pendente.
        const saiuEm=aberta?null:(saida?.get(k)||null);
        const dia=d?.dia||x?.dia||saiuEm||null;
        if(aberta) carteira++;
        else if(!dentro(dia)) fora++;
        else if(cod){porTipo[cod]=(porTipo[cod]||0)+1;fechadas++;}
        else semMotivo++;
        itens.push({...n,desfecho:cod,dia,saiuEm,equipe:d?.equipe||null,
          fonte:d?"desfecho":(x?"execucao":null),manual:d?.origem==="manual",
          aberta,noPeriodo:dentro(dia)});
      }
      return {id,cor:corDaTag(id),total:minhas.length,fechadas,carteira,fora,semMotivo,porTipo,itens};
    }).filter(l=>l.total>0);
  },[notas,porChave,porOS,execChave,execOS,naCarteira,saida,de,ate]);
  // Quantas das baixas do período pertencem a serviço etiquetado. Se dá
  // zero com baixa no período, o cruzamento não casou — e é melhor a
  // tela dizer isso do que mostrar uma coluna de zeros como se fosse
  // notícia.
  const casaram=useMemo(()=>linhas.reduce((a,l)=>a+l.fechadas,0),[linhas]);

  const baixar=async()=>{
    const linhasXls=[];
    for(const l of linhas) for(const it of l.itens)
      linhasXls.push({Etiqueta:l.id,OS:it.numero_os,TSS:it.tss,
        Endereço:it.endereco||"",Bairro:it.bairro||"",Família:it.familia||"",
        Desfecho:it.aberta?"na carteira"
          :it.desfecho?(tipoPor[it.desfecho]?.rotulo||it.desfecho)
          :"saiu sem motivo registrado",
        "No período":it.aberta?"":(it.noPeriodo?"sim":"não"),
        Fonte:it.manual?"classificado à mão"
          :it.fonte==="execucao"?"relatório de execução"
          :it.fonte==="desfecho"?"EM RUA classificado"
          :it.saiuEm?"saída do pendente":"",
        Dia:it.dia||"",Equipe:it.equipe||"",
        "Prioridade por":it.prioridade_por||"",Observação:it.nota||""});
    if(!linhasXls.length) return;
    const XLSX=await lerXLSX();
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(linhasXls),"Etiquetas");
    XLSX.writeFile(wb,`etiquetas_${de}_a_${ate}.xlsx`);
  };

  const campo={fontSize:12,fontFamily:FONTE_UI,color:C.accent,background:C.accentBg,
    border:"1px solid rgba(59,130,246,0.35)",borderRadius:RAIO,padding:"3px 8px",colorScheme:"var(--c-scheme)"};
  const th={padding:"8px 10px",fontSize:10,letterSpacing:"0.12em",textTransform:"uppercase",
    color:C.textDim,textAlign:"right",whiteSpace:"nowrap"};
  const td={padding:"8px 10px",fontSize:12.5,borderTop:`1px solid ${C.border}`,textAlign:"right"};

  if(erro==="tabela") return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:24,color:C.textMuted,fontSize:13,lineHeight:1.6}}>
    A tabela de desfechos ainda não existe no banco. Rode <code>sql/desfecho.sql</code> no Supabase
    e depois <code>SELECT * FROM classificar_tudo();</code>, que classifica o histórico já importado.
  </div>;

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"10px 16px",
      background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>De
        <input type="date" value={de} max={ate} onChange={e=>setDe(e.target.value)} style={campo}/></label>
      <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>até
        <input type="date" value={ate} min={de} max={hoje} onChange={e=>setAte(e.target.value)} style={campo}/></label>
      <span style={{fontSize:12,color:C.textDim}}>
        {carregando?"carregando…"
          :`${numerosOS.length} OS etiquetadas · ${desf?.length??0} baixas e ${exec?.length??0} execuções encontradas no histórico delas · ${casaram} fechadas no período`}</span>
      <div style={{flex:1}}/>
      <button onClick={baixar} disabled={!linhas.length}
        style={{fontSize:12,fontWeight:700,padding:"6px 14px",borderRadius:RAIO,cursor:linhas.length?"pointer":"default",
          border:`1px solid ${A(C.green,"55")}`,background:A(C.green,"14"),color:C.green,opacity:linhas.length?1:.45}}>Baixar Excel</button>
    </div>

    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
      <table style={{width:"100%",borderCollapse:"collapse"}}>
        <thead><tr style={{background:C.headerBg}}>
          <th style={{...th,textAlign:"left"}}>Etiqueta</th>
          {colunas.map(c=><th key={c.codigo} style={{...th,color:c.cor||C.textDim}}>{c.rotulo}</th>)}
          <th style={th}>Fechadas</th>
          <th style={th} title="Ainda no pendente de hoje — é a fila a cobrar">Na carteira</th>
          <th style={{...th,color:COR_NOTA}} title="Saiu da carteira dentro do período e ninguém registrou o motivo. Abra a etiqueta e classifique à mão.">Sem motivo</th>
          <th style={th} title="Saiu da carteira em data fora desta janela — mude as datas acima para alcançá-la">Fora do período</th>
          <th style={th}>Total</th>
        </tr></thead>
        <tbody>
          {linhas.map(l=><React.Fragment key={l.id}>
            <tr onClick={()=>setAberta(a=>a===l.id?null:l.id)} style={{cursor:"pointer",background:aberta===l.id?C.rowHover:"transparent"}}>
              <td style={{...td,textAlign:"left"}}><Etiqueta id={l.id}/></td>
              {colunas.map(c=><td key={c.codigo} style={{...td,...numStyle,color:l.porTipo[c.codigo]?(c.cor||C.text):C.textDim}}>
                {l.porTipo[c.codigo]||"—"}</td>)}
              <td style={{...td,...numStyle,fontWeight:700,color:l.fechadas?C.text:C.textDim}}>{l.fechadas}</td>
              <td style={{...td,...numStyle,color:l.carteira?C.amber:C.textDim}}>{l.carteira}</td>
              <td style={{...td,...numStyle,color:l.semMotivo?COR_NOTA:C.textDim}}>{l.semMotivo}</td>
              <td style={{...td,...numStyle,color:C.textDim}}>{l.fora}</td>
              <td style={{...td,...numStyle,color:C.textMuted}}>{l.total}</td>
            </tr>
            {aberta===l.id&&<tr><td colSpan={colunas.length+6} style={{padding:0,borderTop:`1px solid ${C.border}`}}>
              <div style={{maxHeight:320,overflowY:"auto",background:C.cardAlt}}>
                <table style={{width:"100%",borderCollapse:"collapse"}}>
                  <tbody>{l.itens.sort((a,b)=>String(b.dia||"").localeCompare(String(a.dia||""))).map(it=>
                    <tr key={it.numero_os+"§"+it.tss} style={{borderBottom:`1px solid ${C.border}`}}>
                      <td style={{padding:"5px 10px",fontSize:12,...numStyle,color:C.textMuted,whiteSpace:"nowrap"}}>{it.numero_os}</td>
                      <td style={{padding:"5px 10px",fontSize:12,color:C.text}}>{it.tss}</td>
                      <td style={{padding:"5px 10px",fontSize:11.5,color:C.textDim}}>{it.endereco||"—"}</td>
                      <td style={{padding:"5px 10px",fontSize:11.5,whiteSpace:"nowrap",
                        color:it.desfecho?(tipoPor[it.desfecho]?.cor||C.textMuted)
                          :(it.aberta?C.amber:(it.noPeriodo?COR_NOTA:C.textDim))}}>
                        {it.aberta?"na carteira"
                          :it.desfecho?(tipoPor[it.desfecho]?.rotulo||it.desfecho)
                          :"saiu sem motivo registrado"}
                        {it.fonte==="execucao"&&<span title="Veio do relatório de execução; o EM RUA desse dia não foi importado, então não há o motivo da baixa"
                          style={{color:C.textDim,marginLeft:5}}>(exec.)</span>}
                        {it.manual&&<span title="Classificado à mão por você" style={{color:C.textDim,marginLeft:5}}>(à mão)</span>}
                        {!it.aberta&&!it.noPeriodo&&<span style={{color:C.textDim,marginLeft:5}}>· fora do período</span>}</td>
                      <td style={{padding:"5px 10px",fontSize:11.5,...numStyle,color:C.textDim,whiteSpace:"nowrap"}}
                        title={it.saiuEm&&!it.desfecho?"Último dia em que a OS apareceu no pendente — saiu no dia seguinte":""}>
                        {it.dia?fmtDia(it.dia):""}{it.saiuEm&&!it.desfecho&&!it.aberta?" (saída)":""}</td>
                      <td style={{padding:"5px 10px",whiteSpace:"nowrap"}}>
                        {!it.aberta&&!it.desfecho&&sess&&<span onClick={()=>setClassificando(it)}
                          title="Dizer o que aconteceu com esta OS"
                          style={{cursor:"pointer",fontSize:11,fontWeight:700,color:COR_NOTA,
                            border:`1px solid ${A(COR_NOTA,"55")}`,borderRadius:RAIO,padding:"1px 7px"}}>classificar</span>}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            </td></tr>}
          </React.Fragment>)}
          {!linhas.length&&!carregando&&<tr><td colSpan={colunas.length+6}
            style={{padding:20,fontSize:12.5,color:C.textDim,textAlign:"center"}}>Nenhum serviço etiquetado ainda.</td></tr>}
        </tbody>
      </table>
    </div>
    {/* Quando não cruza, o que resolve é ver os dois lados lado a lado.
        Pedir para alguém rodar SQL para descobrir isso é empurrar para
        o usuário um trabalho que a tela já tem os dados para fazer. */}
    {!carregando&&!!desf?.length&&casaram===0&&<div style={{fontSize:12.5,color:C.amber,marginTop:12,
      background:C.amberBg,border:`1px solid rgba(245,158,11,0.35)`,borderRadius:8,padding:"10px 13px",lineHeight:1.6}}>
      <div>Foram encontradas {desf.length} baixas no histórico destas OS e nenhuma bateu com serviço
        etiquetado. Como as duas tabelas estão gravadas hoje:</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginTop:9}}>
        <div>
          <div style={{fontSize:11,color:C.textDim,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:4}}>os_desfecho (a baixa)</div>
          {(desf||[]).slice(0,5).map((d,i)=><div key={i} style={{fontSize:11.5,color:C.textMuted,...numStyle}}>
            «{String(d.numero_os)}» · «{String(d.tss??"")}»</div>)}
        </div>
        <div>
          <div style={{fontSize:11,color:C.textDim,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:4}}>os_nota (a etiqueta)</div>
          {(notas||[]).filter(n=>(n.tags||[]).length).slice(0,5).map((n,i)=><div key={i} style={{fontSize:11.5,color:C.textMuted,...numStyle}}>
            «{String(n.numero_os)}» · «{String(n.tss??"")}»</div>)}
        </div>
      </div>
      <div style={{marginTop:8}}>Se os números da OS têm tamanhos ou prefixos diferentes, o
        <code> os_desfecho</code> está guardando outro identificador — me mande este quadro que eu ajusto
        o cruzamento. Se forem iguais, então é o <code>em_rua</code> que ainda não cobre esses dias.</div>
    </div>}
    {!carregando&&!rawRows?.length&&<div style={{fontSize:12,color:C.textDim,marginTop:10}}>
      O pendente ainda não carregou, então "na carteira" fica zerado e tudo que não fechou no período
      cai em "fora do período".</div>}
    {classificando&&<DesfechoManualModal item={classificando} tipos={tipos} sess={sess}
      onClose={()=>setClassificando(null)}
      onSalvou={()=>{setClassificando(null);setVer(v=>v+1);}}/>}
    <div style={{fontSize:11.5,color:C.textDim,marginTop:10,lineHeight:1.6}}>
      Duas fontes: o <b>EM RUA classificado</b> diz por que a OS saiu, mas só existe nos dias em que ele
      foi importado; o <b>relatório de execução</b> cobre o mês todo e só sabe dizer que foi executada —
      essas aparecem com <i>(exec.)</i> na lista. Se muita coisa vem marcada assim, falta importar o EM RUA
      desses dias e rodar <code>classificar_tudo()</code>.
      <br/>
      A data do período é a da baixa — ou, quando não há baixa registrada, a da saída da carteira.
      <b style={{color:C.text}}> Fechadas</b> são as que saíram no período e se sabe por quê;
      <b style={{color:C.amber}}> na carteira</b> é o que ainda está no pendente de hoje, a fila a cobrar;
      <b style={{color:COR_NOTA}}> sem motivo</b> saiu no período mas o GEOCALL não registrou o porquê —
      clique em <i>classificar</i> na lista para dizer o que houve;
      <b> fora do período</b> saiu em outra data, mude as datas acima para alcançá-la.
      <br/>
      O dia da saída vem do <code>pendente_diario_os</code>: o último dia em que a OS apareceu no pendente.
      Por isso "não sei o que houve" nunca precisa mais significar "não sei nem quando".
      {" "}<b style={{color:C.text}}>Executada</b> é execução de verdade; o resto saiu da carteira sem resolver.
    </div>
  </div>;
}
