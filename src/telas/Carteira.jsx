/* ════════════════════════════════════════════════════════════
   Carteira.jsx — a aba Carteira.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { SUPABASE_URL, HEADERS, authHeaders } from "../supabase.js";
import {
  lerXLSX, fetch, RAIO, familiaTssVisivel, VALID_ATCS, LIGACAO_AGUA_TSS, norm, osKey,
  matchTssLigacao, VAZAMENTO_FAMILIAS, ESGOTO_FAMILIAS, REPOSICAO_FAMILIAS, matchFamiliaVazamento,
  matchFamiliaEsgoto, matchFamiliaReposicao, FRENTE_ORDER, isGloballyExcludedTss, C,
  fetchTssToFamiliaMap, fetchDiarioOS, tokenFresco, fmtDiaShort, fmtDiaFull, SummaryCard,
  dateInputStyle
} from "../nucleo.jsx";

const CAVALETE_FAMILIAS = [
  'CAVALETE',
  'HIDRÔMETRO',
  'OUTROS SERVIÇOS DE CAVALETE',
  'REATIV/RELIG/RESTAB',
  'SUPRESSÃO A PEDIDO',
];
const CAVALETE_FAMILIAS_NORM = CAVALETE_FAMILIAS.map(norm);
const matchFamiliaCavalete = fam => CAVALETE_FAMILIAS_NORM.includes(norm(fam||""));

// Mapa frente → famílias (para familiaBreakdown)
const FRENTE_FAMILIAS = {
  "VAZAMENTO": VAZAMENTO_FAMILIAS,
  "CAVALETE": CAVALETE_FAMILIAS,
  "MANUTENÇÃO ESGOTO": ESGOTO_FAMILIAS,
  "REPOSIÇÃO": REPOSICAO_FAMILIAS,
};

const FRENTES = {
  "VAZAMENTO":       r => matchFamiliaVazamento(r.familia),
  "CAVALETE":        r => matchFamiliaCavalete(r.familia) && !matchTssLigacao(r.tss),
  "MANUTENÇÃO ESGOTO": r => matchFamiliaEsgoto(r.familia),
  "LIGAÇÃO ÁGUA":    r => matchTssLigacao(r.tss),
  "REPOSIÇÃO":       r => matchFamiliaReposicao(r.familia),
};

// Execuções confirmadas (relatório Dados Operacionais / Registro de Falhas).
// Fonte da verdade do que foi EXECUTADO — o que sai da carteira sem estar
// aqui saiu por outro motivo (cancelamento, erro de base, encerramento).
//
// Duas origens possíveis, na ordem:
//   v_execucao_publica  — só numero_os, tss, dia. É o que a Carteira
//                         precisa, e é o que sobra para o anon depois
//                         da etapa 2 de sql/producao.sql.
//   execucao            — a tabela cheia, enquanto a etapa 2 não roda.
// A ordem importa: sem o fallback, aplicar a etapa 2 quebraria a
// coluna Baixas silenciosamente.
let FONTE_EXEC=null;
async function fetchExecucao(diaIni,diaFim){
  const tentar=async fonte=>{
    const allRows=[];let from=0;const ps=1000;
    while(true){
      const res=await fetch(SUPABASE_URL+`/rest/v1/${fonte}?dia=gte.${diaIni}&dia=lte.${diaFim}&select=numero_os,tss,dia&order=dia.asc,numero_os.asc,tss.asc`,{headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) return null;
      const data=await res.json();
      if(!data?.length)break;
      allRows.push(...data);
      if(data.length<ps)break;
      from+=ps;
    }
    return allRows;
  };
  for(const fonte of (FONTE_EXEC?[FONTE_EXEC]:["v_execucao_publica","execucao"])){
    const r=await tentar(fonte);
    if(r){FONTE_EXEC=fonte;return r;}
  }
  return [];
}

/* ── EM RUA API ── */
// H = cabeçalhos com o token de quem está logado. A importação manual deixou
// de usar a chave anônima do bundle: sem isso, esconder o botão seria enfeite —
// a chave continuaria podendo gravar direto pelo console.
async function uploadEmRua(dia, records, H){
  // Limpar dia antes de importar. Sem checar a resposta, um DELETE recusado
  // fazia o INSERT rodar por cima e duplicar o dia inteiro — em_rua não tem
  // chave única que barrasse isso.
  const del=await fetch(SUPABASE_URL+"/rest/v1/rpc/limpar_em_rua",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify({p_dia:dia})});
  if(!del.ok) throw new Error("Erro ao limpar o dia: "+await del.text());
  const bs=500;
  for(let i=0;i<records.length;i+=bs){
    const batch=records.slice(i,i+bs);
    const res=await fetch(SUPABASE_URL+"/rest/v1/em_rua",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify(batch)});
    if(!res.ok) throw new Error("Erro lote em_rua "+(Math.floor(i/bs)+1)+": "+await res.text());
  }
  return records.length;
}
async function fetchEmRua(dia){
  const allRows=[];let from=0;const ps=1000;
  while(true){
    const res=await fetch(SUPABASE_URL+`/rest/v1/em_rua?dia=eq.${dia}&select=equipe,lider,numero_os,tss,status_os,resultado,causa_resultado,endereco,bairro,municipio&order=equipe.asc,numero_os.asc,tss.asc`,{headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) break;
    const data=await res.json();
    if(!data?.length)break;
    allRows.push(...data);
    if(data.length<ps)break;
    from+=ps;
  }
  return allRows;
}

/* ── Parse relatório de EXECUÇÃO (Dados Operacionais / Registro de Falhas) ──
   Ao contrário do EM RUA, este cobre um PERÍODO, não um dia. O cabeçalho não
   fica numa linha fixa (vem depois de um bloco de filtros), então é localizado
   procurando "Número da OS". */
function parseExecucaoFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=async e=>{
      try{
        const XLSX=await lerXLSX();
        const wb=XLSX.read(e.target.result,{type:"array",cellDates:true});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const raw=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
        // acha a linha de cabecalho
        let hi=-1;
        for(let i=0;i<Math.min(60,raw.length);i++){
          if((raw[i]||[]).some(v=>String(v||"").trim().toUpperCase()==="NÚMERO DA OS"
                              ||String(v||"").trim().toUpperCase()==="NUMERO DA OS")){hi=i;break;}
        }
        if(hi<0){reject(new Error('Cabeçalho não encontrado — a coluna "Número da OS" não existe neste arquivo. Confira se é o relatório Dados Operacionais.'));return;}
        const hdr=raw[hi].map(h=>String(h||"").trim().toUpperCase());
        const col={};
        const find=(...alts)=>{for(const a of alts){const i=hdr.indexOf(a);if(i>=0)return i;}return -1;};
        col.numero_os=find("NÚMERO DA OS","NUMERO DA OS");
        col.tss=find("TSS");
        col.tse=find("TSE");
        col.dexec=find("DATA DE EXECUÇÃO","DATA DE EXECUCAO");
        col.dcomp=find("DATA DE COMPETÊNCIA","DATA DE COMPETENCIA");
        col.equipe=find("EQUIPE");
        col.atc=find("ATC");
        col.ato=find("ATO");
        col.municipio=find("MUNICÍPIO","MUNICIPIO");
        col.bairro=find("BAIRRO");
        col.logradouro=find("LOGRADOURO");
        col.obs=find("OBSERVAÇÕES DE EXECUÇÃO","OBSERVACOES DE EXECUCAO");
        if(col.numero_os<0||col.tss<0||col.dexec<0){
          reject(new Error("Faltam colunas obrigatórias (Número da OS, TSS ou Data de Execução)."));return;
        }
        // "04/09/2026 17:31" ou objeto Date -> {dia, iso}
        const parseDT=v=>{
          if(v instanceof Date&&!isNaN(v)){
            const p=n=>String(n).padStart(2,"0");
            return{dia:`${v.getFullYear()}-${p(v.getMonth()+1)}-${p(v.getDate())}`,
                   iso:`${v.getFullYear()}-${p(v.getMonth()+1)}-${p(v.getDate())}T${p(v.getHours())}:${p(v.getMinutes())}:00`};
          }
          const m=String(v).match(/(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);
          if(!m) return null;
          const hh=String(m[4]||"00").padStart(2,"0"), mm=m[5]||"00";
          return{dia:`${m[3]}-${m[2]}-${m[1]}`,iso:`${m[3]}-${m[2]}-${m[1]}T${hh}:${mm}:00`};
        };
        const num=v=>{const m=String(v||"").match(/\d+/);return m?parseInt(m[0],10):null;};
        const get=(row,i)=>i>=0?String(row[i]||"").trim():"";

        const seen=new Set();       // dedup por (OS, TSS, dia)
        const records=[];
        let ignoradas=0;
        for(let r=hi+1;r<raw.length;r++){
          const row=raw[r];
          if(!row||!row.length) continue;
          const os=get(row,col.numero_os), tss=get(row,col.tss);
          if(!os||!tss) continue;
          const dx=parseDT(row[col.dexec]);
          if(!dx){ignoradas++;continue;}
          const key=os+"|"+tss+"|"+dx.dia;
          if(seen.has(key)){ignoradas++;continue;}
          seen.add(key);
          const dc=col.dcomp>=0?parseDT(row[col.dcomp]):null;
          records.push({
            numero_os:os, tss, dia:dx.dia,
            tse:get(row,col.tse)||null,
            data_execucao:dx.iso,
            data_competencia:dc?dc.iso:null,
            equipe:get(row,col.equipe)||null,
            atc:num(get(row,col.atc)),
            ato:String(num(get(row,col.ato))??""),
            municipio:get(row,col.municipio)||null,
            bairro:get(row,col.bairro)||null,
            logradouro:get(row,col.logradouro)||null,
            observacao:get(row,col.obs)||null,
          });
        }
        if(!records.length){reject(new Error("Nenhuma execução válida encontrada no arquivo."));return;}
        const dias=records.map(r=>r.dia).sort();
        resolve({records,ini:dias[0],fim:dias[dias.length-1],ignoradas});
      }catch(err){reject(err);}
    };
    reader.onerror=()=>reject(new Error("Erro ao ler o arquivo"));
    reader.readAsArrayBuffer(file);
  });
}

// Reimporta um periodo: limpa a faixa de datas e regrava.
// Assim reimportar o mesmo mes nao duplica nada.
async function uploadExecucao(records,ini,fim,H){
  const del=await fetch(SUPABASE_URL+"/rest/v1/rpc/limpar_execucao",{
    method:"POST",headers:{...H,"Prefer":"return=minimal"},
    body:JSON.stringify({p_ini:ini,p_fim:fim})});
  if(!del.ok) throw new Error("Erro ao limpar período: "+await del.text());
  const bs=500;
  for(let i=0;i<records.length;i+=bs){
    const res=await fetch(SUPABASE_URL+"/rest/v1/execucao",{
      method:"POST",headers:{...H,"Prefer":"return=minimal"},
      body:JSON.stringify(records.slice(i,i+bs))});
    if(!res.ok) throw new Error("Erro lote execução "+(Math.floor(i/bs)+1)+": "+await res.text());
  }
  return records.length;
}

/* ── Parse EM RUA xlsx ── */

function parseEmRuaFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=async e=>{
      try{
        const XLSX=await lerXLSX();
        const wb=XLSX.read(e.target.result,{type:"array",cellDates:true});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const raw=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
        if(raw.length<4){reject(new Error("Arquivo EM RUA com poucas linhas"));return;}
        // Row 1 (index 1): "Data" | "DD/MM/YYYY" or date object
        let dia=null;
        const dateRow=raw[1];
        for(let c=0;c<dateRow.length;c++){
          const v=dateRow[c];
          if(v instanceof Date){
            dia=v.toISOString().split("T")[0];break;
          }
          const m=String(v).match(/(\d{2})\/(\d{2})\/(\d{4})/);
          if(m){dia=`${m[3]}-${m[2]}-${m[1]}`;break;}
        }
        if(!dia){reject(new Error("Data não encontrada na linha 2"));return;}
        // Row 2 (index 2): headers — find column indices
        const hdr=raw[2].map(h=>String(h||"").trim().toUpperCase());
        const colIdx={};
        const mapping={"EQUIPE":0,"LÍDER":1,"LIDER":1,"NÚMERO OS":3,"NUMERO OS":3,"Nº OS":3,"DESCRIÇÃO TSS":4,"DESCRICAO TSS":4,"TSS":4,"MUNICÍPIO":null,"MUNICIPIO":null,"ENDEREÇO":null,"ENDERECO":null,"BAIRRO":null,"STATUS DA OS":null,"RESULTADO":null,"CAUSA RESULTADO":null};
        hdr.forEach((h,i)=>{
          if(h.includes("EQUIPE")&&!("equipe" in colIdx)) colIdx.equipe=i;
          else if(h.includes("LIDER")||h.includes("LÍDER")) colIdx.lider=i;
          else if(h.includes("NÚMERO OS")||h.includes("NUMERO OS")||h==="Nº OS") colIdx.numero_os=i;
          else if(h.includes("DESCRIÇÃO TSS")||h.includes("DESCRICAO TSS")||(h==="TSS"&&!("tss" in colIdx))) colIdx.tss=i;
          else if(h.includes("MUNICÍPIO")||h.includes("MUNICIPIO")) colIdx.municipio=i;
          else if(h.includes("ENDEREÇO")||h.includes("ENDERECO")) colIdx.endereco=i;
          else if(h==="BAIRRO") colIdx.bairro=i;
          else if(h.includes("STATUS DA OS")||h.includes("STATUS OS")) colIdx.status_os=i;
          else if(h==="RESULTADO"&&!("resultado" in colIdx)) colIdx.resultado=i;
          else if(h.includes("CAUSA")) colIdx.causa_resultado=i;
        });
        // Fallback: use fixed positions if not found
        if(!("equipe" in colIdx)) colIdx.equipe=0;
        if(!("lider" in colIdx)) colIdx.lider=1;
        if(!("numero_os" in colIdx)) colIdx.numero_os=3;
        if(!("tss" in colIdx)) colIdx.tss=4;
        // Parse data rows with equipe fill-down
        const records=[];
        let lastEquipe="";
        let lastLider="";
        for(let r=3;r<raw.length;r++){
          const row=raw[r];
          if(!row||row.length===0) continue;
          const eq=String(row[colIdx.equipe]||"").trim();
          const lid=String(row[colIdx.lider!=null?colIdx.lider:1]||"").trim();
          if(eq) lastEquipe=eq;
          if(lid) lastLider=lid;
          const numOS=String(row[colIdx.numero_os]||"").trim();
          const tss=String(row[colIdx.tss]||"").trim();
          if(!numOS&&!tss) continue; // skip empty rows
          records.push({
            dia,
            equipe:lastEquipe,
            lider:lastLider,
            numero_os:numOS,
            tss,
            status_os:colIdx.status_os!=null?String(row[colIdx.status_os]||"").trim():"",
            resultado:colIdx.resultado!=null?String(row[colIdx.resultado]||"").trim():"",
            causa_resultado:colIdx.causa_resultado!=null?String(row[colIdx.causa_resultado]||"").trim():"",
            endereco:colIdx.endereco!=null?String(row[colIdx.endereco]||"").trim():"",
            bairro:colIdx.bairro!=null?String(row[colIdx.bairro]||"").trim():"",
            municipio:colIdx.municipio!=null?String(row[colIdx.municipio]||"").trim():"",
          });
        }
        resolve({dia,records});
      }catch(err){reject(err);}
    };
    reader.onerror=reject;
    reader.readAsArrayBuffer(file);
  });
}

/* ── Carteira View ── */
export function CarteiraView({rawRows,sess}){
  // Os robôs cobrem EM RUA (08:30) e Execução (00:30) todo dia. Os botões
  // continuam existindo como reserva, mas só para quem tem pode_importar —
  // e a gravação usa o token do login, não a chave anônima do bundle.
  const podeImportar=!!sess?.perfil?.pode_importar;
  const today=new Date();
  const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const daysAgo=(n)=>{const d=new Date(today);d.setDate(d.getDate()-n);return fmt(d);};

  const [diaD1,setDiaD1]=useState(daysAgo(1));
  const [diaD2,setDiaD2]=useState(daysAgo(2));
  const [diaD3,setDiaD3]=useState(daysAgo(3));
  const [emRuaData,setEmRuaData]=useState([]);
  const [osD1,setOsD1]=useState([]);
  /* A foto de ONTEM (a carteira do fim do dia anterior), sempre, mesmo
     que o D-1 da tela tenha sido trocado no calendário. É ela que diz o
     que já estava na carteira às 08:30, para a coluna "Na rua 8h30"
     (Bryan, 21/12/2026). null = ainda não leu; [] = não existe foto. */
  const [osOntem,setOsOntem]=useState(null);
  const [osD2,setOsD2]=useState([]);
  const [osD3,setOsD3]=useState([]);
  const [execSet,setExecSet]=useState(new Set()); // "OS|TSS|dia" das execucoes confirmadas
  const [globalTssMap,setGlobalTssMap]=useState({}); // TSS→família de todo histórico
  const [loadingCarteira,setLoadingCarteira]=useState(true);
  const [uploadingEmRua,setUploadingEmRua]=useState(false);
  const [uploadingExec,setUploadingExec]=useState(false);
  const [execInfo,setExecInfo]=useState(null); // {n, ini, fim}
  const [emRuaToast,setEmRuaToast]=useState("");
  const [expandedFrente,setExpandedFrente]=useState(null);
  const [expandedFamilia,setExpandedFamilia]=useState(null);
  const [excludedCarteira,setExcludedCarteira]=useState(new Set());
  const [equipeModal,setEquipeModal]=useState(null); // {frente, equipes:[]}
  const [showAllEquipesModal,setShowAllEquipesModal]=useState(false);
  const [naRuaModal,setNaRuaModal]=useState(null); // {label, rows:[{numero_os,tss,endereco,bairro,equipe}]}
  const emRuaInputRef=useRef();
  const execInputRef=useRef();

  const toggleExcluded=useCallback((name)=>{
    const key=norm(name);
    setExcludedCarteira(prev=>{
      const next=new Set(prev);
      if(next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  },[]);

  const flashEmRua=(msg)=>{setEmRuaToast(msg);setTimeout(()=>setEmRuaToast(""),4000);};

  // Load data
  useEffect(()=>{
    (async()=>{
      setLoadingCarteira(true);
      try{
        const [d3,d2,d1,er,tssMap,exe]=await Promise.all([
          fetchDiarioOS(diaD3),
          fetchDiarioOS(diaD2),
          fetchDiarioOS(diaD1),
          fetchEmRua(fmt(today)),  // EM RUA é sempre do dia atual
          fetchTssToFamiliaMap(),
          fetchExecucao(diaD3,fmt(today)),
        ]);
        // Regra do casamento, medida sobre 20 dias de histórico: o robô puxa o
        // pendente no FIM do dia, então o par OS+TSS que está no snapshot de D e
        // some no de D+1 foi executado em D+1. A janela [D, D+1] cobre os poucos
        // casos de virada (era 202 contra 4 a favor de D+1 em 16/08, e assim
        // em todos os 20 dias medidos).
        setExecSet(new Set(exe.map(r=>osKey(r)+"|"+r.dia)));
        // Filtrar TSS globalmente excluídas de todos os conjuntos
        setOsD3(d3.filter(r=>!isGloballyExcludedTss(r.tss)));
        setOsD2(d2.filter(r=>!isGloballyExcludedTss(r.tss)));
        setOsD1(d1.filter(r=>!isGloballyExcludedTss(r.tss)));
        setEmRuaData(er.filter(r=>!isGloballyExcludedTss(r.tss)));
        setGlobalTssMap(tssMap);
        const ontem=daysAgo(1);
        setOsOntem(diaD1===ontem?d1:await fetchDiarioOS(ontem).catch(()=>[]));
      }catch(e){console.error("Erro carteira:",e);flashEmRua("Erro ao carregar dados: "+e.message);}
      setLoadingCarteira(false);
    })();
  },[diaD1,diaD2,diaD3]);

  // Handle EM RUA file import
  const handleEmRuaFile=useCallback(async(file)=>{
    if(!file)return;
    setUploadingEmRua(true);
    try{
      flashEmRua("Processando EM RUA...");
      const{dia,records}=await parseEmRuaFile(file);
      flashEmRua(`Enviando ${records.length} registros (${fmtDiaFull(dia)})...`);
      const count=await uploadEmRua(dia,records,authHeaders(await tokenFresco(sess)));
      flashEmRua(`EM RUA importado ✓ (${count} registros, dia ${fmtDiaFull(dia)})`);
      // Reload em_rua do dia importado
      const er=await fetchEmRua(dia);
      setEmRuaData(er.filter(r=>!isGloballyExcludedTss(r.tss)));
    }catch(e){flashEmRua("Erro: "+e.message);}
    setUploadingEmRua(false);
  },[diaD1,sess]);

  // Importar relatório de execução (cobre um período inteiro)
  const handleExecFile=useCallback(async(file)=>{
    if(!file)return;
    setUploadingExec(true);
    try{
      flashEmRua("Lendo relatório de execução...");
      const{records,ini,fim,ignoradas}=await parseExecucaoFile(file);
      flashEmRua(`Enviando ${records.length} execuções (${fmtDiaFull(ini)} a ${fmtDiaFull(fim)})...`);
      await uploadExecucao(records,ini,fim,authHeaders(await tokenFresco(sess)));
      flashEmRua(`Execuções importadas ✓ ${records.length} registros${ignoradas?`, ${ignoradas} ignoradas`:""}`);
      const exe=await fetchExecucao(diaD3,fmt(today));
      setExecSet(new Set(exe.map(r=>osKey(r)+"|"+r.dia)));
      setExecInfo({n:records.length,ini,fim});
    }catch(e){flashEmRua("Erro: "+e.message);}
    setUploadingExec(false);
  },[diaD3,sess]);

  // Converter rawRows (pendente_os, campos do Excel) para formato normalizado (D-0)
  const osD0=useMemo(()=>{
    if(!rawRows) return [];
    return rawRows.filter(r=>{
      const tss=String(r["TSS"]||"").trim();
      const fam=String(r["Família"]||"").trim();
      if(!familiaTssVisivel(fam,tss)) return false;
      if(isGloballyExcludedTss(tss)) return false;
      const atc=Number(r["ATC"]);
      if(!VALID_ATCS.includes(atc)) return false;
      return true;
    }).map(r=>({
      numero_os:String(r["Número OS"]||"").trim(),
      familia:String(r["Família"]||"").trim(),
      tss:String(r["TSS"]||"").trim(),
    }));
  },[rawRows]);

  // Compute carteira data by frente/TSS
  const carteiraData=useMemo(()=>{
    /* "Na rua 8h30": o que o Resumo do Dia pôs na rua E estava na carteira
       naquela hora. A carteira das 08:30 não é guardada; o que existe é a
       foto de ontem (fim do dia) e a carteira de agora. Quem está em uma
       das duas estava na carteira de manhã. Por construção a coluna "agora"
       é um pedaço desta, e a diferença é quem saiu durante o dia. */
    const chavesOntem=new Set((osOntem||[]).map(osKey));
    const daManha=(rows,setD0)=>rows.filter(r=>{const k=osKey(r);return setD0.has(k)||chavesOntem.has(k);});
    // Mapa TSS→família: usa globalTssMap (todo histórico) + complementa com D-3/D-2/D-1
    const globalTssToFamilia={...globalTssMap};
    [...osD3,...osD2,...osD1].forEach(r=>{
      if(r.tss&&r.familia) globalTssToFamilia[norm(r.tss)]=r.familia;
    });

    // Divide um conjunto de baixas em executadas x nao executadas.
    // "saiu" = par OS+TSS presente no dia anterior e ausente no seguinte.
    // Se existe execucao confirmada na janela [diaAnt, diaSeg] -> executada.
    // Senao -> encerrada sem execucao (cancelamento, erro de base, etc).
    const splitBaixas=(saiuRows,diaAnt,diaSeg)=>{
      let ex=0;
      const rowsEx=[],rowsNao=[];
      saiuRows.forEach(r=>{
        const k=osKey(r);
        const hit=execSet.has(k+"|"+diaSeg)||execSet.has(k+"|"+diaAnt);
        if(hit){ex++;rowsEx.push(r);}else rowsNao.push(r);
      });
      return{baixas:saiuRows.length,executadas:ex,naoExecutadas:saiuRows.length-ex,rowsEx,rowsNao};
    };

    // PASSO 1: Atribuição exclusiva de equipes — cada equipe pertence a UMA frente
    // Critério: frente com mais OS da equipe; empate → frente com menos equipes no total
    const equipeOsCountByFrente={}; // {equipe: {frente: count}}
    FRENTE_ORDER.forEach(frenteName=>{
      const matchFn=FRENTES[frenteName];
      const frenteFamilias=FRENTE_FAMILIAS[frenteName];
      emRuaData.forEach(r=>{
        const eq=r.equipe;
        if(!eq) return;
        const mappedFamilia=globalTssToFamilia[norm(r.tss||"")]||"";
        if(!matchFn({familia:mappedFamilia,tss:r.tss||"",numero_os:r.numero_os})) return;
        // Não aplicar exclusões aqui — a atribuição é baseada em dados brutos
        if(!equipeOsCountByFrente[eq]) equipeOsCountByFrente[eq]={};
        equipeOsCountByFrente[eq][frenteName]=(equipeOsCountByFrente[eq][frenteName]||0)+1;
      });
    });
    // Contar total de equipes por frente (antes de desempatar) para tiebreaker
    const equipesTotalByFrente={};
    FRENTE_ORDER.forEach(f=>{equipesTotalByFrente[f]=0;});
    Object.keys(equipeOsCountByFrente).forEach(eq=>{
      const counts=equipeOsCountByFrente[eq];
      Object.keys(counts).forEach(f=>{equipesTotalByFrente[f]++;});
    });
    // Atribuir cada equipe à frente com mais OS; empate → frente com menos equipes totais
    const equipeToFrente={}; // {equipe: frenteName}
    Object.entries(equipeOsCountByFrente).forEach(([eq,counts])=>{
      const frentes=Object.entries(counts).sort((a,b)=>{
        if(b[1]!==a[1]) return b[1]-a[1]; // mais OS primeiro
        return (equipesTotalByFrente[a[0]]||0)-(equipesTotalByFrente[b[0]]||0); // menos equipes totais primeiro
      });
      equipeToFrente[eq]=frentes[0][0];
    });

    // PASSO 2: Computar métricas por frente
    return FRENTE_ORDER.map(frenteName=>{
      const matchFn=FRENTES[frenteName];
      const frenteFamilias=FRENTE_FAMILIAS[frenteName];

      // Função para checar se uma OS está excluída
      const isOsExcluded=r=>{
        if(frenteFamilias&&excludedCarteira.has(norm(r.familia||""))) return true;
        if(excludedCarteira.has(norm(r.tss||""))) return true;
        return false;
      };

      // FULL OS sets (para breakdowns com números completos)
      const osD3Frente=osD3.filter(matchFn);
      const osD2Frente=osD2.filter(matchFn);
      const osD1Frente=osD1.filter(matchFn);

      // Coletar numero_os excluídos em QUALQUER dia — se a OS tem família/TSS excluído
      // em D-3, D-2 OU D-1, remove de TODOS os conjuntos para não distorcer novas/executadas
      const excludedOsNumbers=new Set();
      [...osD3Frente,...osD2Frente,...osD1Frente].forEach(r=>{
        if(isOsExcluded(r)) excludedOsNumbers.add(r.numero_os);
      });
      // FILTERED OS sets (excluindo famílias/TSS ocultos) para métricas da frente
      const osD3Filtered=osD3Frente.filter(r=>!excludedOsNumbers.has(osKey(r)));
      const osD2Filtered=osD2Frente.filter(r=>!excludedOsNumbers.has(osKey(r)));
      const osD1Filtered=osD1Frente.filter(r=>!excludedOsNumbers.has(osKey(r)));
      const carteiraD3Count=osD3Filtered.length;
      const setD3Frente=new Set(osD3Filtered.map(osKey));
      const carteiraD2Count=osD2Filtered.length;
      const setD2Frente=new Set(osD2Filtered.map(osKey));
      const setD1Frente=new Set(osD1Filtered.map(osKey));
      // Novas/Exec D-3→D-2
      const novasD3=osD2Filtered.filter(r=>!setD3Frente.has(osKey(r))).length;
      const bxD3=splitBaixas(osD3Filtered.filter(r=>!setD2Frente.has(osKey(r))),diaD3,diaD2);
      const execD3=bxD3.baixas;
      // Novas/Exec D-2→D-1
      const novas=osD1Filtered.filter(r=>!setD2Frente.has(osKey(r))).length;
      const bxD2=splitBaixas(osD2Filtered.filter(r=>!setD1Frente.has(osKey(r))),diaD2,diaD1);
      const executadas=bxD2.baixas;
      const carteiraD1Count=osD1Filtered.length;

      // D-0 (pendente atual — mesmos dados da aba Pendentes)
      const osD0Frente=osD0.filter(matchFn);
      const osD0Filtered=osD0Frente.filter(r=>!excludedOsNumbers.has(osKey(r))&&!isOsExcluded(r));
      const carteiraD0Count=osD0Filtered.length;
      const setD0Frente=new Set(osD0Filtered.map(osKey));

      // EM RUA FILTERED (para métricas da frente)
      const emRuaFrente=emRuaData.filter(r=>{
        const mappedFamilia=globalTssToFamilia[norm(r.tss||"")]||"";
        if(!matchFn({familia:mappedFamilia,tss:r.tss||"",numero_os:r.numero_os})) return false;
        if(frenteFamilias&&excludedCarteira.has(norm(mappedFamilia))) return false;
        if(excludedCarteira.has(norm(r.tss||""))) return false;
        return true;
      });
      // Equipes: apenas as atribuídas exclusivamente a ESTA frente
      const equipesSet=new Set(emRuaFrente.map(r=>r.equipe).filter(eq=>eq&&equipeToFrente[eq]===frenteName));
      const equipes=equipesSet.size;
      const equipesNomes=[...equipesSet].sort();
      const osEmCampo=emRuaFrente.length;
      // Separar EM RUA: OS que estão na Cart. D-0 vs extras
      const naRuaRows=emRuaFrente.filter(r=>setD0Frente.has(osKey(r)));
      const naRuaCarteira=naRuaRows.length;
      const naRuaExtras=osEmCampo-naRuaCarteira;
      const naRuaManhaRows=daManha(emRuaFrente,setD0Frente);
      const pctEmCampo=carteiraD0Count>0?((naRuaCarteira/carteiraD0Count)*100):0;

      // TSS breakdown (for ligação água) — usa dados FULL, marca excluídos
      let tssBreakdown=null;
      if(frenteName==="LIGAÇÃO ÁGUA"){
        tssBreakdown=LIGACAO_AGUA_TSS.map(tssName=>{
          const tssNorm=norm(tssName);
          const excluded=excludedCarteira.has(tssNorm);
          const d3Tss=osD3.filter(r=>norm(r.tss)===tssNorm);
          const d2Tss=osD2.filter(r=>norm(r.tss)===tssNorm);
          const d1Tss=osD1.filter(r=>norm(r.tss)===tssNorm);
          const d3Count=d3Tss.length;
          const d2Count=d2Tss.length;
          const d1Count=d1Tss.length;
          const setD3Tss=new Set(d3Tss.map(osKey));
          const setD2Tss=new Set(d2Tss.map(osKey));
          const setD1Tss=new Set(d1Tss.map(osKey));
          const tssNovasD3=d2Tss.filter(r=>!setD3Tss.has(osKey(r))).length;
          const tBx3=splitBaixas(d3Tss.filter(r=>!setD2Tss.has(osKey(r))),diaD3,diaD2);
          const tssExecD3=tBx3.baixas;
          const tssNovas=d1Tss.filter(r=>!setD2Tss.has(osKey(r))).length;
          const tBx2=splitBaixas(d2Tss.filter(r=>!setD1Tss.has(osKey(r))),diaD2,diaD1);
          const tssExec=tBx2.baixas;
          const d0Tss=osD0.filter(r=>norm(r.tss)===tssNorm);
          const d0Count=d0Tss.length;
          const setD0Tss=new Set(d0Tss.map(osKey));
          const tssEmRua=emRuaData.filter(r=>norm(r.tss)===tssNorm);
          const tssEquipes=new Set(tssEmRua.map(r=>r.equipe).filter(Boolean)).size;
          const tssOsCampo=tssEmRua.length;
          const tssNaRuaRows=tssEmRua.filter(r=>setD0Tss.has(osKey(r)));
          const tssNaRuaCart=tssNaRuaRows.length;
          const tssNaRuaExtras=tssOsCampo-tssNaRuaCart;
          const tssPct=d0Count>0?((tssNaRuaCart/d0Count)*100):0;
          return{tss:tssName,excluded,bx3:tBx3,bx2:tBx2,carteiraD3:d3Count,novasD3:tssNovasD3,execD3:tssExecD3,carteiraD2:d2Count,novas:tssNovas,executadas:tssExec,carteiraD1:d1Count,carteiraD0:d0Count,equipes:tssEquipes,osCampo:tssOsCampo,naRuaCarteira:tssNaRuaCart,naRuaRows:tssNaRuaRows,naRuaExtras:tssNaRuaExtras,...(m=>({naRuaManha:m.length,naRuaManhaRows:m}))(daManha(tssEmRua,setD0Tss)),pctCampo:tssPct};
        }).filter(t=>t.carteiraD3>0||t.carteiraD2>0||t.carteiraD1>0||t.osCampo>0);
      }

      // Família breakdown com TSS aninhado (para frentes com famílias definidas) — usa dados FULL
      let familiaBreakdown=null;
      if(frenteFamilias){
        const tssToFamilia={};
        [...osD3Frente,...osD2Frente,...osD1Frente].forEach(r=>{
          if(r.tss&&r.familia) tssToFamilia[norm(r.tss)]=norm(r.familia);
        });

        familiaBreakdown=frenteFamilias.map(famName=>{
          const famNorm=norm(famName);
          const famExcluded=excludedCarteira.has(famNorm);
          const d3Fam=osD3.filter(r=>norm(r.familia)===famNorm);
          const d2Fam=osD2.filter(r=>norm(r.familia)===famNorm);
          const d1Fam=osD1.filter(r=>norm(r.familia)===famNorm);
          const d3Count=d3Fam.length;
          const d2Count=d2Fam.length;
          const d1Count=d1Fam.length;
          const setD3Fam=new Set(d3Fam.map(osKey));
          const setD2Fam=new Set(d2Fam.map(osKey));
          const setD1Fam=new Set(d1Fam.map(osKey));
          const famNovasD3=d2Fam.filter(r=>!setD3Fam.has(osKey(r))).length;
          const fBx3=splitBaixas(d3Fam.filter(r=>!setD2Fam.has(osKey(r))),diaD3,diaD2);
          const famExecD3=fBx3.baixas;
          const famNovas=d1Fam.filter(r=>!setD2Fam.has(osKey(r))).length;
          const fBx2=splitBaixas(d2Fam.filter(r=>!setD1Fam.has(osKey(r))),diaD2,diaD1);
          const famExec=fBx2.baixas;
          const d0Fam=osD0.filter(r=>norm(r.familia)===famNorm);
          const d0Count=d0Fam.length;
          const setD0Fam=new Set(d0Fam.map(osKey));
          const emRuaFam=emRuaData.filter(r=>{
            const tFam=tssToFamilia[norm(r.tss||"")];
            return tFam===famNorm;
          });
          const famEquipes=new Set(emRuaFam.map(r=>r.equipe).filter(Boolean)).size;
          const famOsCampo=emRuaFam.length;
          const famNaRuaRows=emRuaFam.filter(r=>setD0Fam.has(osKey(r)));
          const famNaRuaCart=famNaRuaRows.length;
          const famNaRuaExtras=famOsCampo-famNaRuaCart;
          const famPct=d0Count>0?((famNaRuaCart/d0Count)*100):0;

          // TSS dentro desta família
          const tssSet=new Set();
          [...d3Fam,...d2Fam,...d1Fam,...emRuaFam].forEach(r=>{if(r.tss)tssSet.add(norm(r.tss));});
          const tssNames=[...tssSet].sort();
          const famTssBreakdown=tssNames.map(tssNorm=>{
            const tssExcluded=famExcluded||excludedCarteira.has(tssNorm);
            const d3Tss=d3Fam.filter(r=>norm(r.tss)===tssNorm);
            const d2Tss=d2Fam.filter(r=>norm(r.tss)===tssNorm);
            const d1Tss=d1Fam.filter(r=>norm(r.tss)===tssNorm);
            const td3=d3Tss.length;
            const td2=d2Tss.length;
            const td1=d1Tss.length;
            const sD3=new Set(d3Tss.map(osKey));
            const sD2=new Set(d2Tss.map(osKey));
            const sD1=new Set(d1Tss.map(osKey));
            const tNovasD3=d2Tss.filter(r=>!sD3.has(osKey(r))).length;
            const nBx3=splitBaixas(d3Tss.filter(r=>!sD2.has(osKey(r))),diaD3,diaD2);
            const tExecD3=nBx3.baixas;
            const tNovas=d1Tss.filter(r=>!sD2.has(osKey(r))).length;
            const nBx2=splitBaixas(d2Tss.filter(r=>!sD1.has(osKey(r))),diaD2,diaD1);
            const tExec=nBx2.baixas;
            const td0Tss=d0Fam.filter(r=>norm(r.tss)===tssNorm);
            const td0=td0Tss.length;
            const sD0=new Set(td0Tss.map(osKey));
            const tEmRua=emRuaFam.filter(r=>norm(r.tss||"")===tssNorm);
            const tEquipes=new Set(tEmRua.map(r=>r.equipe).filter(Boolean)).size;
            const tOsCampo=tEmRua.length;
            const tNaRuaRows=tEmRua.filter(r=>sD0.has(osKey(r)));
            const tNaRuaCart=tNaRuaRows.length;
            const tNaRuaExtras=tOsCampo-tNaRuaCart;
            const tPct=td0>0?((tNaRuaCart/td0)*100):0;
            const origRec=[...d2Fam,...d1Fam,...emRuaFam].find(r=>norm(r.tss)===tssNorm);
            const tssLabel=origRec?origRec.tss:tssNorm;
            return{tss:tssLabel,excluded:tssExcluded,bx3:nBx3,bx2:nBx2,carteiraD3:td3,novasD3:tNovasD3,execD3:tExecD3,carteiraD2:td2,novas:tNovas,executadas:tExec,carteiraD1:td1,carteiraD0:td0,equipes:tEquipes,osCampo:tOsCampo,naRuaCarteira:tNaRuaCart,naRuaRows:tNaRuaRows,naRuaExtras:tNaRuaExtras,...(m=>({naRuaManha:m.length,naRuaManhaRows:m}))(daManha(tEmRua,sD0)),pctCampo:tPct};
          }).filter(t=>t.carteiraD3>0||t.carteiraD2>0||t.carteiraD1>0||t.osCampo>0);

          return{familia:famName,excluded:famExcluded,bx3:fBx3,bx2:fBx2,carteiraD3:d3Count,novasD3:famNovasD3,execD3:famExecD3,carteiraD2:d2Count,novas:famNovas,executadas:famExec,carteiraD1:d1Count,carteiraD0:d0Count,equipes:famEquipes,osCampo:famOsCampo,naRuaCarteira:famNaRuaCart,naRuaRows:famNaRuaRows,naRuaExtras:famNaRuaExtras,...(m=>({naRuaManha:m.length,naRuaManhaRows:m}))(daManha(emRuaFam,setD0Fam)),pctCampo:famPct,tssBreakdown:famTssBreakdown};
        }).filter(f=>f.carteiraD3>0||f.carteiraD2>0||f.carteiraD1>0||f.osCampo>0);
      }

      return{frente:frenteName,bx3:bxD3,bx2:bxD2,carteiraD3:carteiraD3Count,novasD3,execD3,carteiraD2:carteiraD2Count,novas,executadas,carteiraD1:carteiraD1Count,carteiraD0:carteiraD0Count,equipes,equipesNomes,osCampo:osEmCampo,naRuaCarteira,naRuaRows,naRuaExtras,naRuaManha:naRuaManhaRows.length,naRuaManhaRows,pctCampo:pctEmCampo,tssBreakdown,familiaBreakdown};
    });
  },[osD3,osD2,osD1,osD0,osOntem,emRuaData,excludedCarteira,globalTssMap,execSet,diaD3,diaD2,diaD1]);

  // Totals
  const totals=useMemo(()=>carteiraData.reduce((acc,r)=>({
    carteiraD3:acc.carteiraD3+r.carteiraD3,novasD3:acc.novasD3+r.novasD3,execD3:acc.execD3+r.execD3,
    ex3:acc.ex3+(r.bx3?.executadas||0),ne3:acc.ne3+(r.bx3?.naoExecutadas||0),
    ex2:acc.ex2+(r.bx2?.executadas||0),ne2:acc.ne2+(r.bx2?.naoExecutadas||0),
    carteiraD2:acc.carteiraD2+r.carteiraD2,novas:acc.novas+r.novas,executadas:acc.executadas+r.executadas,
    carteiraD1:acc.carteiraD1+r.carteiraD1,carteiraD0:acc.carteiraD0+r.carteiraD0,equipes:acc.equipes+r.equipes,
    osCampo:acc.osCampo+r.osCampo,naRuaCarteira:acc.naRuaCarteira+r.naRuaCarteira,naRuaExtras:acc.naRuaExtras+r.naRuaExtras,
    naRuaManha:acc.naRuaManha+(r.naRuaManha||0),
  }),{naRuaManha:0,carteiraD3:0,novasD3:0,execD3:0,ex3:0,ne3:0,ex2:0,ne2:0,carteiraD2:0,novas:0,executadas:0,carteiraD1:0,carteiraD0:0,equipes:0,osCampo:0,naRuaCarteira:0,naRuaExtras:0}),[carteiraData]);
  const semFotoOntem=Array.isArray(osOntem)&&osOntem.length===0;
  const totalPct=totals.carteiraD0>0?((totals.naRuaCarteira/totals.carteiraD0)*100):0;

  // Celula dividida "executadas / nao executadas" da coluna Baixas.
  // O total continua sendo o que fecha a conta da carteira; o split so
  // diz quanto daquilo teve execucao confirmada no relatorio.
  const Baixa=({bx,fs=12,onOpen})=>{
    if(!bx||!bx.baixas) return <span style={{color:C.textDim}}>0</span>;
    return <span onClick={onOpen?e=>{e.stopPropagation();onOpen();}:undefined}
      style={{cursor:onOpen?"pointer":"default",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>
      <span style={{color:C.green,fontWeight:700,fontSize:fs}}>{bx.executadas}</span>
      <span style={{color:C.textDim,fontSize:fs-2,margin:"0 2px"}}>/</span>
      <span style={{color:bx.naoExecutadas>0?C.red:C.textDim,fontWeight:600,fontSize:fs-1}}>{bx.naoExecutadas}</span>
    </span>;
  };

  const cellStyle={padding:"8px 4px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",fontSize:12};
  const hdrCell={padding:"6px 3px",textAlign:"center",fontSize:9,fontWeight:700,color:C.textDim,textTransform:"uppercase",letterSpacing:0.3,borderBottom:`2px solid rgba(100,116,139,0.4)`,whiteSpace:"nowrap"};
  // Divisores espessos entre grupos de colunas
  const colDiv="2px solid rgba(100,116,139,0.4)";
  // Tints sutis por grupo (dark theme friendly)
  const grpD3={bg:"rgba(148,163,184,0.04)",hdr:"rgba(148,163,184,0.10)"};
  const grpMov1={bg:"rgba(220,80,80,0.04)",hdr:"rgba(220,80,80,0.10)"}; // D-3→D-2
  const grpMov2={bg:"rgba(245,158,11,0.04)",hdr:"rgba(245,158,11,0.10)"}; // D-2→D-1
  const grpCampo={bg:"rgba(16,185,129,0.04)",hdr:"rgba(16,185,129,0.10)"};

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    {/* Toast */}
    {emRuaToast&&<div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",zIndex:2000,padding:"10px 24px",borderRadius:10,fontSize:13,fontWeight:600,maxWidth:"90vw",wordBreak:"break-word",background:emRuaToast.includes("Erro")?"rgba(239,68,68,0.15)":"rgba(16,185,129,0.15)",color:emRuaToast.includes("Erro")?C.red:C.green,border:`1px solid ${emRuaToast.includes("Erro")?C.redBorder:C.greenBorder}`,backdropFilter:"blur(8px)",animation:"fadeIn 0.2s ease"}}>{emRuaToast}</div>}

    {/* Header com seleção de datas e importação */}
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:16,flexWrap:"wrap",gap:10}}>
      <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
        <span style={{fontSize:12,color:C.textDim,fontWeight:600}}>D-3:</span>
        <input type="date" value={diaD3} onChange={e=>setDiaD3(e.target.value)} style={dateInputStyle}/>
        <span style={{fontSize:12,color:C.textDim,fontWeight:600}}>D-2:</span>
        <input type="date" value={diaD2} onChange={e=>setDiaD2(e.target.value)} style={dateInputStyle}/>
        <span style={{fontSize:12,color:C.textDim,fontWeight:600}}>D-1:</span>
        <input type="date" value={diaD1} onChange={e=>setDiaD1(e.target.value)} style={dateInputStyle}/>
      </div>
      <div style={{display:"flex",gap:8,alignItems:"center"}}>
        <span style={{fontSize:11,color:C.textDim}}>Execuções: {execSet.size>0?<span style={{color:C.green,fontWeight:600}}>{execSet.size}</span>:<span style={{color:C.amber}}>não importado</span>}</span>
        <span style={{fontSize:11,color:C.textDim}}>EM RUA: {emRuaData.length>0?<span style={{color:C.green,fontWeight:600}}>{emRuaData.length} OS</span>:<span style={{color:C.amber}}>não importado</span>}</span>
        {podeImportar&&<><input ref={emRuaInputRef} type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>{handleEmRuaFile(e.target.files[0]);e.target.value="";}}/>
        <button onClick={()=>emRuaInputRef.current?.click()} disabled={uploadingEmRua}
          style={{fontSize:12,color:"#fff",fontWeight:600,padding:"6px 16px",borderRadius:8,background:uploadingEmRua?"#475569":"linear-gradient(135deg,#3b82f6,#6366f1)",border:"none",cursor:uploadingEmRua?"wait":"pointer",display:"flex",alignItems:"center",gap:6}}>
          {uploadingEmRua?"Importando...":"📥 Importar EM RUA"}
        </button>
        <input ref={execInputRef} type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>{handleExecFile(e.target.files[0]);e.target.value="";}}/>
        <button onClick={()=>execInputRef.current?.click()} disabled={uploadingExec}
          title="Relatório Dados Operacionais — pode cobrir um mês inteiro; reimportar o mesmo período substitui, não duplica"
          style={{fontSize:12,color:"#fff",fontWeight:600,padding:"6px 16px",borderRadius:8,background:uploadingExec?"#475569":"linear-gradient(135deg,#10b981,#059669)",border:"none",cursor:uploadingExec?"wait":"pointer",display:"flex",alignItems:"center",gap:6}}>
          {uploadingExec?"Importando...":"✅ Importar Execução"}
        </button></>}
      </div>
    </div>

    {/* Summary cards */}
    <div style={{display:"flex",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <SummaryCard label={`Cart. ${fmtDiaShort(diaD3)}`} value={totals.carteiraD3} color={C.accent} icon="📋"/>
      <SummaryCard label={`Cart. ${fmtDiaShort(diaD2)}`} value={totals.carteiraD2} color={C.accent} icon="📊"/>
      <SummaryCard label={`Cart. ${fmtDiaShort(diaD1)}`} value={totals.carteiraD1} color={C.accent} icon="📈"/>
      <SummaryCard label="Cart. Atual" value={totals.carteiraD0} color="#6366f1" icon="📌"/>
    </div>
    <div style={{display:"flex",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <SummaryCard label="Equipes" value={totals.equipes} color="#8b5cf6" icon="👷" onClick={()=>setShowAllEquipesModal(true)}/>
      <SummaryCard label="Na Rua" value={totals.naRuaCarteira} color={C.green} icon="🚧" onClick={()=>{const allRows=carteiraData.flatMap(r=>r.naRuaRows||[]);if(allRows.length>0)setNaRuaModal({label:"TOTAL",rows:allRows});}}/>
      <div style={{flex:1,minWidth:120,background:C.card,borderRadius:14,padding:"16px 18px",border:`1px solid ${C.border}`,display:"flex",flexDirection:"column",gap:4}}>
        <span style={{fontSize:11,color:C.textDim,letterSpacing:0.5,textTransform:"uppercase"}}>% em Campo</span>
        <div style={{display:"flex",alignItems:"baseline",gap:6}}>
          <span style={{fontSize:28,fontWeight:800,color:totalPct>=70?C.green:totalPct>=40?C.amber:C.red,fontVariantNumeric:"tabular-nums"}}>{totalPct.toFixed(1)}%</span>
        </div>
      </div>
    </div>

    {/* Equipe Modal */}
    {equipeModal&&<div onClick={()=>setEquipeModal(null)} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",animation:"fadeIn 0.15s ease"}}>
      <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,padding:"24px 28px",minWidth:280,maxWidth:420,maxHeight:"70vh",display:"flex",flexDirection:"column",gap:12,boxShadow:"0 20px 60px rgba(0,0,0,0.5)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <h3 style={{margin:0,fontSize:16,fontWeight:700}}>Equipes — {equipeModal.frente}</h3>
          <button onClick={()=>setEquipeModal(null)} style={{background:"none",border:"none",color:C.textDim,fontSize:20,cursor:"pointer",padding:"0 4px",lineHeight:1}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1}}>
          {equipeModal.equipes.length===0?<p style={{color:C.textDim,fontSize:13,margin:0}}>Nenhuma equipe em campo</p>:
          equipeModal.equipes.map((eq,i)=><div key={i} style={{padding:"8px 12px",borderRadius:8,background:i%2?"rgba(15,23,42,0.4)":"transparent",fontSize:13,fontWeight:500,color:C.text}}>{eq}</div>)}
        </div>
        <div style={{fontSize:11,color:C.textDim,textAlign:"right"}}>{equipeModal.equipes.length} equipe{equipeModal.equipes.length!==1?"s":""}</div>
      </div>
    </div>}

    {/* Modal Todas as Equipes (por frente) */}
    {showAllEquipesModal&&<div onClick={()=>setShowAllEquipesModal(false)} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",animation:"fadeIn 0.15s ease"}}>
      <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,padding:"24px 28px",minWidth:340,maxWidth:520,maxHeight:"80vh",display:"flex",flexDirection:"column",gap:16,boxShadow:"0 20px 60px rgba(0,0,0,0.5)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <h3 style={{margin:0,fontSize:16,fontWeight:700}}>Todas as Equipes ({totals.equipes})</h3>
          <button onClick={()=>setShowAllEquipesModal(false)} style={{background:"none",border:"none",color:C.textDim,fontSize:20,cursor:"pointer",padding:"0 4px",lineHeight:1}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1}}>
          {carteiraData.filter(r=>r.equipesNomes&&r.equipesNomes.length>0).map(r=>
            <div key={r.frente} style={{marginBottom:12}}>
              <div style={{fontSize:12,fontWeight:700,color:"#8b5cf6",textTransform:"uppercase",letterSpacing:0.5,marginBottom:6,paddingBottom:4,borderBottom:`1px solid ${C.border}`}}>{r.frente} ({r.equipesNomes.length})</div>
              {r.equipesNomes.map((eq,i)=>
                <div key={i} style={{padding:"6px 12px",fontSize:13,color:C.text,background:i%2?"rgba(15,23,42,0.4)":"transparent",borderRadius:6}}>{eq}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>}

    {/* Modal Na Rua (OS em campo) */}
    {naRuaModal&&<div onClick={()=>setNaRuaModal(null)} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",animation:"fadeIn 0.15s ease"}}>
      <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,padding:"24px 28px",minWidth:360,maxWidth:"90vw",width:700,maxHeight:"80vh",display:"flex",flexDirection:"column",gap:12,boxShadow:"0 20px 60px rgba(0,0,0,0.5)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <h3 style={{margin:0,fontSize:16,fontWeight:700}}>Na Rua — {naRuaModal.label} <span style={{fontSize:13,fontWeight:400,color:C.textDim}}>({naRuaModal.rows.length} OS{naRuaModal.agora?` · ${naRuaModal.rows.filter(r=>!naRuaModal.agora.has(osKey(r))).length} já saíram da carteira`:""})</span></h3>
          <button onClick={()=>setNaRuaModal(null)} style={{background:"none",border:"none",color:C.textDim,fontSize:20,cursor:"pointer",padding:"0 4px",lineHeight:1}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
            <thead><tr style={{background:C.headerBg}}>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>Nº OS</th>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>TSS</th>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>Endereço</th>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>Equipe</th>
            </tr></thead>
            <tbody>{naRuaModal.rows.map((r,i)=><tr key={i} style={{background:i%2?"rgba(15,23,42,0.4)":"transparent"}}>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:C.text,fontWeight:600,whiteSpace:"nowrap"}}>{r.numero_os}{naRuaModal.agora&&!naRuaModal.agora.has(osKey(r))&&<span style={{marginLeft:6,fontSize:9,fontWeight:700,color:C.green,border:`1px solid ${C.greenBorder}`,borderRadius:4,padding:"0 4px"}}>saiu</span>}</td>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,fontSize:11}}>{r.tss||"—"}</td>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,fontSize:11}}>{[r.endereco,r.bairro].filter(Boolean).join(", ")||"—"}</td>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:"#8b5cf6",fontWeight:600,fontSize:11,whiteSpace:"nowrap"}}>{r.equipe||"—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>}

    {loadingCarteira?<div style={{padding:40,textAlign:"center",color:C.textDim}}>Carregando dados da carteira...</div>:
    <div style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,overflow:"hidden"}}>
      <div>
        <table style={{width:"100%",borderCollapse:"collapse",tableLayout:"fixed"}}>
          <colgroup>
            <col style={{width:"14%"}}/>
            <col style={{width:"6.5%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"8%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"6%"}}/>
            <col style={{width:"7%"}}/>
          </colgroup>
          <thead><tr style={{background:C.headerBg}}>
            <th style={{...hdrCell,textAlign:"left",paddingLeft:10,borderRight:colDiv}}>Frente / TSS</th>
            <th style={{...hdrCell,background:grpD3.hdr,borderRight:colDiv}}>Cart. {fmtDiaShort(diaD3)}</th>
            <th style={{...hdrCell,background:grpMov1.hdr}}>Novas</th>
            <th style={{...hdrCell,background:grpMov1.hdr}}>Baixas<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>exec / não</span></th>
            <th style={{...hdrCell,background:grpMov1.hdr,borderRight:colDiv}}>Cart. {fmtDiaShort(diaD2)}</th>
            <th style={{...hdrCell,background:grpMov2.hdr}}>Novas</th>
            <th style={{...hdrCell,background:grpMov2.hdr}}>Baixas<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>exec / não</span></th>
            <th style={{...hdrCell,background:grpMov2.hdr,borderRight:colDiv}}>Cart. {fmtDiaShort(diaD1)}</th>
            <th style={{...hdrCell,background:"rgba(99,102,241,0.10)",borderRight:colDiv}}>Cart. Atual</th>
            <th style={{...hdrCell,background:grpCampo.hdr}}>Equipes</th>
            <th style={{...hdrCell,background:grpCampo.hdr}} title={semFotoOntem?"Não existe a foto da carteira de ontem: esta coluna só sabe o que ainda está na carteira, e fica igual à de agora.":"O que o Resumo do Dia das 08:30 pôs na rua e estava na carteira naquela hora. Não muda durante o dia."}>Na Rua<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>8h30{semFotoOntem?" ⚠":""}</span></th>
            <th style={{...hdrCell,background:grpCampo.hdr}} title="Os da coluna 8h30 que ainda estão na carteira. Cai conforme os serviços são baixados e saem dela (a carteira é lida de hora em hora).">Na Rua<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>agora</span></th>
            <th style={{...hdrCell,background:grpCampo.hdr}}>% Campo</th>
          </tr></thead>
          <tbody>
            {carteiraData.map((row,i)=>{
              const hasFamilias=!!row.familiaBreakdown;
              const hasTssOnly=!!row.tssBreakdown&&!hasFamilias;
              const hasChildren=hasFamilias||hasTssOnly;
              const expanded=expandedFrente===row.frente;
              return <React.Fragment key={row.frente}>
                <tr style={{background:i%2?C.cardAlt:"transparent",cursor:hasChildren?"pointer":"default"}}
                  onClick={()=>{if(hasChildren){setExpandedFrente(expanded?null:row.frente);if(expanded)setExpandedFamilia(null);}}}
                  onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
                  <td style={{padding:"12px 16px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontWeight:700,fontSize:14}}>
                    <div style={{display:"flex",alignItems:"center",gap:8}}>
                      {hasChildren&&<span style={{fontSize:10,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:expanded?"rotate(90deg)":"rotate(0deg)"}}>▶</span>}
                      {row.frente}
                    </div>
                  </td>
                  <td style={{...cellStyle,background:grpD3.bg,borderRight:colDiv}}>{row.carteiraD3}</td>
                  <td style={{...cellStyle,background:grpMov1.bg,color:row.novasD3>0?C.amber:C.textDim,fontWeight:row.novasD3>0?700:400}}>{row.novasD3>0?"+"+row.novasD3:"0"}</td>
                  <td style={{...cellStyle,background:grpMov1.bg}}><Baixa bx={row.bx3}/></td>
                  <td style={{...cellStyle,background:grpMov1.bg,fontWeight:700,borderRight:colDiv}}>{row.carteiraD2}</td>
                  <td style={{...cellStyle,background:grpMov2.bg,color:row.novas>0?C.amber:C.textDim,fontWeight:row.novas>0?700:400}}>{row.novas>0?"+"+row.novas:"0"}</td>
                  <td style={{...cellStyle,background:grpMov2.bg}}><Baixa bx={row.bx2}/></td>
                  <td style={{...cellStyle,background:grpMov2.bg,fontWeight:700,borderRight:colDiv}}>{row.carteiraD1}</td>
                  <td style={{...cellStyle,background:"rgba(99,102,241,0.04)",fontWeight:700,color:"#6366f1",borderRight:colDiv}}>{row.carteiraD0}</td>
                  <td onClick={e=>{e.stopPropagation();if(row.equipesNomes&&row.equipesNomes.length>0)setEquipeModal({frente:row.frente,equipes:row.equipesNomes});}}
                    style={{...cellStyle,background:grpCampo.bg,color:"#8b5cf6",fontWeight:600,cursor:row.equipes>0?"pointer":"default",textDecoration:row.equipes>0?"underline":"none",textUnderlineOffset:3}}>{row.equipes||"—"}</td>
<td onClick={e=>{e.stopPropagation();if(row.naRuaManhaRows&&row.naRuaManhaRows.length>0)setNaRuaModal({label:row.frente+" — 8h30",rows:row.naRuaManhaRows,agora:new Set((row.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,color:C.textMuted,background:grpCampo.bg,fontWeight:600,cursor:row.naRuaManha>0?"pointer":"default",textDecoration:row.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{row.naRuaManha||"—"}</td>
                  <td onClick={e=>{e.stopPropagation();if(row.naRuaRows&&row.naRuaRows.length>0)setNaRuaModal({label:row.frente,rows:row.naRuaRows});}}
                    style={{...cellStyle,background:grpCampo.bg,color:C.green,fontWeight:600,cursor:row.naRuaCarteira>0?"pointer":"default",textDecoration:row.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{row.naRuaCarteira||"—"}</td>
                  <td style={{...cellStyle,background:grpCampo.bg}}>
                    <span style={{padding:"3px 10px",borderRadius:6,fontSize:12,fontWeight:700,
                      color:row.pctCampo>=70?C.green:row.pctCampo>=40?C.amber:C.red,
                      background:row.pctCampo>=70?C.greenBg:row.pctCampo>=40?C.amberBg:C.redBg,
                      border:`1px solid ${row.pctCampo>=70?C.greenBorder:row.pctCampo>=40?"rgba(245,158,11,0.25)":C.redBorder}`
                    }}>{row.pctCampo.toFixed(1)}%</span>
                  </td>
                </tr>
                {/* LIGAÇÃO ÁGUA: sub-rows por TSS (nível 2) */}
                {expanded&&hasTssOnly&&row.tssBreakdown.map((t,j)=>
                  <tr key={t.tss} style={{background:"rgba(15,23,42,0.5)",opacity:t.excluded?0.4:1}}>
                    <td onClick={e=>{e.stopPropagation();toggleExcluded(t.tss);}}
                      style={{padding:"8px 16px 8px 44px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontSize:12,color:C.textMuted,cursor:"pointer",textDecoration:t.excluded?"line-through":"none",userSelect:"none"}}
                      title={t.excluded?"Clique para incluir":"Clique para excluir"}>{t.tss}</td>
                    <td style={{...cellStyle,fontSize:11,color:C.textMuted,background:grpD3.bg,borderRight:colDiv}}>{t.carteiraD3}</td>
                    <td style={{...cellStyle,fontSize:11,color:t.novasD3>0?C.amber:C.textDim,background:grpMov1.bg}}>{t.novasD3>0?"+"+t.novasD3:"0"}</td>
                    <td style={{...cellStyle,fontSize:11,background:grpMov1.bg}}><Baixa bx={t.bx3} fs={10}/></td>
                    <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov1.bg,borderRight:colDiv}}>{t.carteiraD2}</td>
                    <td style={{...cellStyle,fontSize:11,color:t.novas>0?C.amber:C.textDim,background:grpMov2.bg}}>{t.novas>0?"+"+t.novas:"0"}</td>
                    <td style={{...cellStyle,fontSize:11,background:grpMov2.bg}}><Baixa bx={t.bx2} fs={10}/></td>
                    <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov2.bg,borderRight:colDiv}}>{t.carteiraD1}</td>
                    <td style={{...cellStyle,fontSize:11,fontWeight:600,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{t.carteiraD0}</td>
                    <td style={{...cellStyle,fontSize:11,color:"#8b5cf6",background:grpCampo.bg}}>{t.equipes||"—"}</td>
                    <td onClick={e=>{e.stopPropagation();if(t.naRuaManhaRows&&t.naRuaManhaRows.length>0)setNaRuaModal({label:t.tss+" — 8h30",rows:t.naRuaManhaRows,agora:new Set((t.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,fontSize:11,color:C.textMuted,background:grpCampo.bg,cursor:t.naRuaManha>0?"pointer":"default",textDecoration:t.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaManha||"—"}</td>
                    <td onClick={e=>{e.stopPropagation();if(t.naRuaRows&&t.naRuaRows.length>0)setNaRuaModal({label:t.tss,rows:t.naRuaRows});}}
                      style={{...cellStyle,fontSize:11,color:C.green,background:grpCampo.bg,cursor:t.naRuaCarteira>0?"pointer":"default",textDecoration:t.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaCarteira||"—"}</td>
                    <td style={{...cellStyle,fontSize:11,background:grpCampo.bg}}>
                      <span style={{padding:"2px 6px",borderRadius:5,fontSize:10,fontWeight:600,
                        color:t.pctCampo>=70?C.green:t.pctCampo>=40?C.amber:C.red,
                        background:t.pctCampo>=70?C.greenBg:t.pctCampo>=40?C.amberBg:C.redBg,
                      }}>{t.pctCampo.toFixed(1)}%</span>
                    </td>
                  </tr>
                )}
                {/* Frentes com famílias: sub-rows por Família (nível 2) com TSS aninhado (nível 3) */}
                {expanded&&hasFamilias&&row.familiaBreakdown.map((fam,fi)=>{
                  const famExpanded=expandedFamilia===fam.familia;
                  const hasTss=fam.tssBreakdown&&fam.tssBreakdown.length>0;
                  return <React.Fragment key={fam.familia}>
                    <tr style={{background:"rgba(15,23,42,0.5)",cursor:hasTss?"pointer":"default",opacity:fam.excluded?0.4:1}}
                      onClick={e=>{e.stopPropagation();if(hasTss)setExpandedFamilia(famExpanded?null:fam.familia);}}
                      onMouseEnter={e=>(e.currentTarget.style.background="rgba(30,41,59,0.7)")} onMouseLeave={e=>(e.currentTarget.style.background="rgba(15,23,42,0.5)")}>
                      <td style={{padding:"8px 16px 8px 36px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontSize:13,fontWeight:600,color:C.text}}>
                        <div style={{display:"flex",alignItems:"center",gap:6}}>
                          {hasTss&&<span style={{fontSize:9,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:famExpanded?"rotate(90deg)":"rotate(0deg)"}}>▶</span>}
                          <span onClick={e=>{e.stopPropagation();toggleExcluded(fam.familia);}}
                            style={{cursor:"pointer",textDecoration:fam.excluded?"line-through":"none",userSelect:"none"}}
                            title={fam.excluded?"Clique para incluir":"Clique para excluir"}>{fam.familia}</span>
                        </div>
                      </td>
                      <td style={{...cellStyle,fontSize:11,background:grpD3.bg,borderRight:colDiv}}>{fam.carteiraD3}</td>
                      <td style={{...cellStyle,fontSize:11,color:fam.novasD3>0?C.amber:C.textDim,background:grpMov1.bg}}>{fam.novasD3>0?"+"+fam.novasD3:"0"}</td>
                      <td style={{...cellStyle,fontSize:11,background:grpMov1.bg}}><Baixa bx={fam.bx3} fs={10}/></td>
                      <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov1.bg,borderRight:colDiv}}>{fam.carteiraD2}</td>
                      <td style={{...cellStyle,fontSize:11,color:fam.novas>0?C.amber:C.textDim,background:grpMov2.bg}}>{fam.novas>0?"+"+fam.novas:"0"}</td>
                      <td style={{...cellStyle,fontSize:11,background:grpMov2.bg}}><Baixa bx={fam.bx2} fs={10}/></td>
                      <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov2.bg,borderRight:colDiv}}>{fam.carteiraD1}</td>
                      <td style={{...cellStyle,fontSize:11,fontWeight:600,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{fam.carteiraD0}</td>
                      <td style={{...cellStyle,fontSize:12,color:"#8b5cf6",background:grpCampo.bg}}>{fam.equipes||"—"}</td>
                      <td onClick={e=>{e.stopPropagation();if(fam.naRuaManhaRows&&fam.naRuaManhaRows.length>0)setNaRuaModal({label:fam.familia+" — 8h30",rows:fam.naRuaManhaRows,agora:new Set((fam.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,fontSize:12,color:C.textMuted,background:grpCampo.bg,cursor:fam.naRuaManha>0?"pointer":"default",textDecoration:fam.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{fam.naRuaManha||"—"}</td>
                      <td onClick={e=>{e.stopPropagation();if(fam.naRuaRows&&fam.naRuaRows.length>0)setNaRuaModal({label:fam.familia,rows:fam.naRuaRows});}}
                        style={{...cellStyle,fontSize:12,color:C.green,background:grpCampo.bg,cursor:fam.naRuaCarteira>0?"pointer":"default",textDecoration:fam.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{fam.naRuaCarteira||"—"}</td>
                      <td style={{...cellStyle,fontSize:12,background:grpCampo.bg}}>
                        <span style={{padding:"2px 8px",borderRadius:5,fontSize:11,fontWeight:600,
                          color:fam.pctCampo>=70?C.green:fam.pctCampo>=40?C.amber:C.red,
                          background:fam.pctCampo>=70?C.greenBg:fam.pctCampo>=40?C.amberBg:C.redBg,
                        }}>{fam.pctCampo.toFixed(1)}%</span>
                      </td>
                    </tr>
                    {/* Nível 3: TSS dentro da família */}
                    {famExpanded&&fam.tssBreakdown&&fam.tssBreakdown.map(t=>
                      <tr key={t.tss} style={{background:"rgba(10,15,30,0.6)",opacity:t.excluded?0.4:1}}>
                        <td onClick={e=>{e.stopPropagation();toggleExcluded(t.tss);}}
                          style={{padding:"6px 16px 6px 64px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontSize:11,color:C.textDim,cursor:"pointer",textDecoration:t.excluded?"line-through":"none",userSelect:"none"}}
                          title={t.excluded?"Clique para incluir":"Clique para excluir"}>{t.tss}</td>
                        <td style={{...cellStyle,fontSize:11,color:C.textDim,background:grpD3.bg,borderRight:colDiv}}>{t.carteiraD3}</td>
                        <td style={{...cellStyle,fontSize:11,color:t.novasD3>0?C.amber:C.textDim,background:grpMov1.bg}}>{t.novasD3>0?"+"+t.novasD3:"0"}</td>
                        <td style={{...cellStyle,fontSize:11,background:grpMov1.bg}}><Baixa bx={t.bx3} fs={10}/></td>
                        <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov1.bg,borderRight:colDiv}}>{t.carteiraD2}</td>
                        <td style={{...cellStyle,fontSize:11,color:t.novas>0?C.amber:C.textDim,background:grpMov2.bg}}>{t.novas>0?"+"+t.novas:"0"}</td>
                        <td style={{...cellStyle,fontSize:11,background:grpMov2.bg}}><Baixa bx={t.bx2} fs={10}/></td>
                        <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov2.bg,borderRight:colDiv}}>{t.carteiraD1}</td>
                        <td style={{...cellStyle,fontSize:11,fontWeight:600,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{t.carteiraD0}</td>
                        <td style={{...cellStyle,fontSize:11,color:"#8b5cf6",background:grpCampo.bg}}>{t.equipes||"—"}</td>
                        <td onClick={e=>{e.stopPropagation();if(t.naRuaManhaRows&&t.naRuaManhaRows.length>0)setNaRuaModal({label:t.tss+" — 8h30",rows:t.naRuaManhaRows,agora:new Set((t.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,fontSize:11,color:C.textMuted,background:grpCampo.bg,cursor:t.naRuaManha>0?"pointer":"default",textDecoration:t.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaManha||"—"}</td>
                    <td onClick={e=>{e.stopPropagation();if(t.naRuaRows&&t.naRuaRows.length>0)setNaRuaModal({label:t.tss,rows:t.naRuaRows});}}
                          style={{...cellStyle,fontSize:11,color:C.green,background:grpCampo.bg,cursor:t.naRuaCarteira>0?"pointer":"default",textDecoration:t.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaCarteira||"—"}</td>
                        <td style={{...cellStyle,fontSize:11,background:grpCampo.bg}}>
                          <span style={{padding:"2px 6px",borderRadius:4,fontSize:10,fontWeight:600,
                            color:t.pctCampo>=70?C.green:t.pctCampo>=40?C.amber:C.red,
                            background:t.pctCampo>=70?C.greenBg:t.pctCampo>=40?C.amberBg:C.redBg,
                          }}>{t.pctCampo.toFixed(1)}%</span>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>;
                })}
              </React.Fragment>;
            })}
            {/* Total row */}
            <tr style={{background:C.headerBg,fontWeight:800}}>
              <td style={{padding:"14px 16px",borderTop:`2px solid ${C.accent}`,borderRight:colDiv,fontSize:14}}>TOTAL</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,background:grpD3.bg,borderRight:colDiv}}>{totals.carteiraD3}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.amber,background:grpMov1.bg}}>{totals.novasD3>0?"+"+totals.novasD3:"0"}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,background:grpMov1.bg}}><Baixa bx={{baixas:totals.execD3,executadas:totals.ex3,naoExecutadas:totals.ne3}} fs={13}/></td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,background:grpMov1.bg,borderRight:colDiv}}>{totals.carteiraD2}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.amber,background:grpMov2.bg}}>{totals.novas>0?"+"+totals.novas:"0"}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,background:grpMov2.bg}}><Baixa bx={{baixas:totals.executadas,executadas:totals.ex2,naoExecutadas:totals.ne2}} fs={13}/></td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,background:grpMov2.bg,borderRight:colDiv}}>{totals.carteiraD1}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{totals.carteiraD0}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:"#8b5cf6",background:grpCampo.bg}}>{totals.equipes}</td>
              <td onClick={()=>{const m=carteiraData.flatMap(r=>r.naRuaManhaRows||[]);if(m.length>0)setNaRuaModal({label:"TOTAL — 8h30",rows:m,agora:new Set(carteiraData.flatMap(r=>r.naRuaRows||[]).map(osKey))});}}
                style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.textMuted,background:grpCampo.bg,cursor:totals.naRuaManha>0?"pointer":"default",textDecoration:totals.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{totals.naRuaManha}</td>
              <td onClick={()=>{const allRows=carteiraData.flatMap(r=>r.naRuaRows||[]);if(allRows.length>0)setNaRuaModal({label:"TOTAL",rows:allRows});}}
                style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.green,background:grpCampo.bg,cursor:totals.naRuaCarteira>0?"pointer":"default",textDecoration:totals.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{totals.naRuaCarteira}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,background:grpCampo.bg}}>
                <span style={{padding:"3px 12px",borderRadius:6,fontSize:13,fontWeight:800,
                  color:totalPct>=70?C.green:totalPct>=40?C.amber:C.red,
                  background:totalPct>=70?C.greenBg:totalPct>=40?C.amberBg:C.redBg,
                  border:`1px solid ${totalPct>=70?C.greenBorder:totalPct>=40?"rgba(245,158,11,0.25)":C.redBorder}`
                }}>{totalPct.toFixed(1)}%</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>}
  </div>;
}
