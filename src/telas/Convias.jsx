/* ════════════════════════════════════════════════════════════
   Convias.jsx — a aba CONVIAS.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { fetchConviasCasos, fraseDaFalha, fetchConviasCaso, ordenarEtapas, criarEtapa, apagarEtapa, salvarOrdem, moverOS, fetchConviasFotos, assinarConvias, subirFotoConvias, apagarFotoConvias, pedirFotosConvias, fetchPedidosConvias, casarFotosComEtapas, fetchConviasRobo, porqueVolta, varrerConviasAgora, fetchRelatorio, salvarRelatorio, salvarRelatorioFotos, salvarNotaModelo, partirEndereco, imprimirRelatorio } from "../convias.js";
import { C, A, idDaSessao, fmtDate, fmtDia } from "../nucleo.jsx";


/* ══════════════════════════════════════════════════════════
   ABA CONVIAS — os buracos que a prefeitura cobra

   A tag CONVIAS já existia e marcava 52 OS, sem tela nenhuma que
   mostrasse o que aconteceu com elas. Esta aba é essa tela.

   AGRUPA POR ENDEREÇO porque a prefeitura cobra o BURACO, não a OS:
   em 7 dos 43 endereços marcados existe mais de uma OS, quase sempre
   retrabalho. Quem forma o grupo é a v_convias_caso, no banco.

   A ABA SÓ EXISTE PARA QUEM TEM `pode_convias`, e a trava de verdade
   está no banco — esconder o botão não impediria ninguém de chamar o
   banco direto com a chave que está dentro do bundle.
   (Bryan, 02/12/2026)
   ══════════════════════════════════════════════════════════ */
export function ConviasView({sess}){
  const [casos,setCasos]=useState(null);
  const [falha,setFalha]=useState(null);     // o MOTIVO da última leitura ruim; a frase sai no desenho
  const [carregando,setCarregando]=useState(true);
  const [busca,setBusca]=useState("");
  const [aberto,setAberto]=useState(null);   // caso_chave aberto, ou null = lista

  const [robo,setRobo]=useState(undefined);  // undefined=lendo, null=sem as tabelas

  const recarregar=useCallback(async()=>{
    setCarregando(true);
    const [r,rb]=await Promise.all([
      fetchConviasCasos(sess?.access_token),
      fetchConviasRobo(sess?.access_token).catch(()=>null),
    ]);
    /* FALHOU: a lista que já estava na tela FICA, e a frase diz o
       motivo de verdade. Antes toda falha apagava a lista e mandava
       rodar o sql/convias_casos.sql — inclusive quando o banco só
       tinha demorado, com as views no lugar havia uma semana.
       (Bryan, 09/12/2026: "algumas vezes está acontecendo isso") */
    if(r.falha) setFalha(r.falha);
    else{ setCasos(r.linhas); setFalha(null); }
    /* A faixa do robô segue a mesma regra: leitura ruim agora não
       apaga a boa de antes. Sem isso um soluço trocava a faixa por
       "a coleta automática não está ligada — rode o SQL". */
    setRobo(prev=>rb??prev??null);
    setCarregando(false);
  },[sess?.access_token]);

  useEffect(()=>{recarregar();},[recarregar]);

  const lista=useMemo(()=>{
    if(!casos) return [];
    const q=busca.trim().toUpperCase();
    const bate=c=>!q||String(c.endereco||"").toUpperCase().includes(q)
                 ||String(c.bairro||"").toUpperCase().includes(q)
                 ||String(c.caso_chave||"").toUpperCase().includes(q);
    /* Em aberto primeiro, e dentro de cada grupo o mais recente no
       topo: quem abre esta aba quer o que ainda deve resposta. */
    return casos.filter(bate).sort((a,b)=>
      (b.em_aberto?1:0)-(a.em_aberto?1:0)
      || String(b.ultima_baixa||b.marcada_em||"").localeCompare(String(a.ultima_baixa||a.marcada_em||""))
      || String(a.endereco||a.caso_chave).localeCompare(String(b.endereco||b.caso_chave),"pt-BR"));
  },[casos,busca]);

  const emAberto=lista.filter(c=>c.em_aberto).length;

  if(aberto) return <ConviasCaso sess={sess} casoChave={aberto}
    caso={casos?.find(c=>c.caso_chave===aberto)}
    outrosCasos={(casos||[]).filter(c=>c.caso_chave!==aberto)}
    onVoltar={()=>{setAberto(null);recarregar();}}/>;

  const cartao=c=>{
    const semEndereco=c.agrupamento_falhou;
    return <div key={c.caso_chave} onClick={()=>setAberto(c.caso_chave)}
      style={{padding:"11px 14px",borderRadius:11,cursor:"pointer",background:C.card,
        border:`1px solid ${c.em_aberto?"rgba(245,158,11,0.35)":C.border}`,
        display:"flex",alignItems:"center",gap:12,transition:"background 0.15s"}}
      onMouseEnter={e=>{e.currentTarget.style.background=C.rowHover;}}
      onMouseLeave={e=>{e.currentTarget.style.background=C.card;}}>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:13.5,fontWeight:600,color:C.text,overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
          {c.endereco||<span style={{color:C.amber}}>sem endereço na base</span>}
        </div>
        <div style={{fontSize:11,color:C.textDim,marginTop:2,overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
          {c.bairro||"—"}{c.atc?` · ATC ${c.atc}`:""}
          {c.os_count>1&&<span style={{color:C.accent}}> · {c.os_count} OS no mesmo lugar</span>}
          {c.pde?` · PDE ${c.pde}`:""}
        </div>
        {semEndereco&&<div style={{fontSize:10.5,color:C.amber,marginTop:3}}>
          O endereço não serviu para agrupar — esta OS está sozinha. Dá para juntá-la à mão lá dentro.
        </div>}
      </div>
      <div style={{textAlign:"right",flexShrink:0}}>
        <div style={{fontSize:11,fontWeight:700,color:c.em_aberto?C.amber:C.green}}>
          {c.em_aberto?"em aberto":"tudo baixado"}
        </div>
        <div style={{fontSize:10.5,color:C.textDim,marginTop:2}}>
          {c.ultima_baixa?`última baixa ${fmtDia(c.ultima_baixa)}`
                         :`marcada ${fmtDia(c.marcada_em)}`}
        </div>
      </div>
    </div>;
  };

  return <div>
    <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:14}}>
      <input value={busca} onChange={e=>setBusca(e.target.value)}
        placeholder="filtrar por endereço, bairro ou número da OS…"
        style={{flex:"1 1 280px",minWidth:0,background:C.cardAlt,border:`1px solid ${C.border}`,
          color:C.text,borderRadius:9,padding:"8px 12px",fontSize:13}}/>
      <div style={{fontSize:12,color:C.textDim,whiteSpace:"nowrap"}}>
        {carregando?"carregando…":casos?`${lista.length} caso(s)`:"lista não carregada"}
        {!carregando&&emAberto>0&&<span style={{color:C.amber}}> · {emAberto} em aberto</span>}
      </div>
      <button onClick={recarregar} style={{padding:"7px 13px",borderRadius:9,fontSize:12,
        fontWeight:700,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",
        color:C.textMuted}}>↻</button>
    </div>

    {/* O QUE O ROBÔ FEZ SOZINHO. Antes de 04/12/2026 só havia o botão
        "buscar fotos" dentro de cada caso, e quem abria a aba não
        tinha como saber se alguém já tinha ido buscar. Agora o robô
        vai sozinho, e a faixa é onde isso aparece — senão a coleta
        automática seria invisível e indistinguível de não existir.

        "Nunca coletada" é dito como DÍVIDA e não como defeito: são as
        OS que o robô ainda vai visitar, 8 por varredura, de propósito
        (ver o teto no sql/convias_coleta.sql). */}
    {robo&&<ConviasFaixaRobo robo={robo} tok={sess?.access_token} aoVarrer={recarregar}
      totalOS={casos?casos.reduce((s,c)=>s+(c.os_count||0),0):0}/>}
    {robo===null&&!carregando&&
      <div style={{fontSize:11.5,color:C.textDim,marginBottom:12,padding:"8px 11px",
        borderRadius:9,background:C.cardAlt,border:`1px solid ${C.border}`}}>
        🤖 A coleta automática não está ligada — rode o <b>sql/convias_coleta.sql</b> no
        Supabase. Até lá as fotos só chegam pelo botão de cada OS.
      </div>}

    {falha&&!carregando&&<div style={{color:C.amber,fontSize:12.5,padding:"10px 12px",marginBottom:10,
      borderRadius:9,background:"rgba(245,158,11,0.08)",border:"1px solid rgba(245,158,11,0.3)",lineHeight:1.5}}>
      ⚠ {fraseDaFalha(falha,!!casos?.length)}</div>}
    {!falha&&!carregando&&!lista.length&&
      <div style={{color:C.textDim,fontSize:13,padding:"14px 0"}}>
        {busca?"Nenhum caso com esse filtro.":"Nenhuma OS marcada com a etiqueta CONVIAS ainda."}
      </div>}

    <div style={{display:"grid",gap:7}}>{lista.map(cartao)}</div>
  </div>;
}

/* ── A faixa do robô ──────────────────────────────────────
   Quatro números, e cada um responde a uma pergunta diferente de quem
   abre a aba: ele foi? o que falta? o que está esperando a equipe? o
   que ele não conseguiu?

   O "esperando a equipe terminar" é o adendo do Bryan virado número:
   "algumas vezes quando a equipe está executando o serviço, eles
   sincronizam na rua, mas as fotos ainda não aparecem no GEOCALL".
   Essas OS não são dadas por encerradas, e dizer isso na tela é o que
   separa "sem foto porque não tem" de "sem foto porque ainda não". */
function ConviasFaixaRobo({robo,totalOS,tok,aoVarrer}){
  const [varrendo,setVarrendo]=useState(false);
  const [recado,setRecado]=useState("");
  const v=robo.varredura, cs=robo.coletas||[];
  const coletadas=cs.filter(c=>c.coletada_em);
  /* AS TRÊS RAZÕES DE VOLTAR CONTAM SEPARADO. Juntas num número só,
     o tropeço do robô era apresentado como "esperando a equipe
     terminar" — não-problema no lugar de defeito nosso. O texto para
     separar já está gravado no `motivo`. */
  const razao=c=>porqueVolta(c);
  const esperando=coletadas.filter(c=>razao(c)==="espera").length;
  const tropecou=cs.filter(c=>["defeito","leitura"].includes(razao(c))).length;
  const emDia=coletadas.filter(c=>!razao(c)).length;
  const travadas=cs.filter(c=>!c.coletada_em&&(c.tentativas||0)>=3).length;
  const faltam=Math.max(0,totalOS-coletadas.length);
  const nunca=!v||v.resumo==="ainda não rodou";

  const n=(valor,texto,cor)=><span style={{whiteSpace:"nowrap"}}>
    <b style={{color:cor||C.text}}>{valor}</b>{" "}
    <span style={{color:C.textDim}}>{texto}</span></span>;

  return <div style={{marginBottom:12,padding:"9px 12px",borderRadius:9,
    background:C.cardAlt,border:`1px solid ${C.border}`,fontSize:11.5,
    display:"flex",gap:14,alignItems:"center",flexWrap:"wrap"}}>
    <span style={{whiteSpace:"nowrap",color:C.textMuted}}>
      🤖 {nunca?"a varredura ainda não rodou"
            :`varreu ${fmtDate(v.quando)}`}
    </span>
    {!nunca&&<>
      {n(emDia,"em dia",C.green)}
      {esperando>0&&n(esperando,"esperando a equipe terminar",C.amber)}
      {tropecou>0&&n(tropecou,"o robô não conseguiu ler",C.red)}
      {faltam>0&&n(faltam,"ainda sem primeira coleta",C.accent)}
      {travadas>0&&n(travadas,"desistiu depois de 3 tentativas",C.red)}
      {v.enfileiradas>0&&n(v.enfileiradas,"na fila agora")}
    </>}
    {esperando>0&&<span style={{color:C.textDim,flexBasis:"100%",fontSize:10.5}}>
      Etapa sincronizada na rua e ainda sem resultado não tem foto no GEOCALL — o robô
      volta nessas OS em vez de dá-las por prontas.
    </span>}
    {tropecou>0&&<span style={{color:C.textDim,flexBasis:"100%",fontSize:10.5}}>
      Nessas, a foto está no GEOCALL e não veio — etapa que não abriu ou download que falhou.
      O robô insiste, mas vale conferir no GEOCALL se continuar aparecendo.
    </span>}

    {/* VARRER AGORA, À MÃO. A varredura automática só enfileira das
        19h às 7h: o robô entra no GEOCALL com o login do Bryan, e
        sessão de robô disputando com sessão de gente derruba a coleta
        (medido em 26/11, e de novo na primeira rodada automática, em
        04/12 às 09:21). O botão existe porque testar precisa ser
        possível na hora — e o aviso ao lado existe porque usá-lo às
        2h da tarde põe o robô dentro do GEOCALL junto com quem
        clicou. (Bryan, 04/12/2026) */}
    <span style={{flexBasis:"100%",display:"flex",gap:9,alignItems:"center",flexWrap:"wrap",marginTop:2}}>
      <button onClick={async()=>{
        setVarrendo(true);setRecado("");
        try{
          const n=await varrerConviasAgora(tok);
          setRecado(n.length
            ? `${n.length} OS na fila: ${n.map(x=>`${x.numero_os} (${x.motivo})`).join(", ")}`
            : "nada novo para coletar agora");
          await aoVarrer?.();
        }catch(e){ setRecado("não deu: "+String(e.message||e)); }
        setVarrendo(false);
      }} disabled={varrendo}
        style={{fontSize:10.5,padding:"4px 10px",borderRadius:7,cursor:varrendo?"wait":"pointer",
          background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`}}>
        {varrendo?"varrendo…":"varrer agora"}
      </button>
      <span style={{fontSize:10,color:C.textDim}}>
        Sozinho, o robô só busca das 19h às 7h, para não disputar o GEOCALL com você.
        Forçando agora, saia do GEOCALL enquanto ele coleta.
      </span>
    </span>
    {recado&&<span style={{flexBasis:"100%",fontSize:10.5,color:C.textMuted}}>{recado}</span>}
  </div>;
}

/* ── A tela de um caso: a história de cada OS daquele buraco ──
   Duas exceções conscientes do projeto aparecem AQUI, e a tela as diz
   em voz alta porque quem olha vai comparar com as outras abas:
   entram as passagens que não encerram a OS (fim do dia, serviço não
   concluído), e a OS aparece com todos os seus serviços, não só o
   marcado. O porquê das duas está no sql/convias_etapa.sql. */
function ConviasCaso({sess,casoChave,caso,outrosCasos,onVoltar}){
  const [dados,setDados]=useState(null);
  const [erro,setErro]=useState("");
  const [carregando,setCarregando]=useState(true);
  const [criando,setCriando]=useState(null);     // numero_os com o formulário aberto
  const [salvando,setSalvando]=useState(false);
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  const [pedidos,setPedidos]=useState([]);
  const [lupa,setLupa]=useState(null);
  const [subindo,setSubindo]=useState(null);     // etapa_chave recebendo foto
  const [robo,setRobo]=useState(undefined);      // undefined=lendo, null=sem as tabelas
  const [relatorio,setRelatorio]=useState(null); // null=sem as tabelas do relatório
  const [montando,setMontando]=useState(false);
  const arrastada=useRef(null);

  const recarregar=useCallback(async()=>{
    setCarregando(true);setErro("");
    const r=await fetchConviasCaso(sess?.access_token,casoChave);
    if(!r) setErro("Não consegui ler este caso.");
    else setDados(r);
    setCarregando(false);
  },[sess?.access_token,casoChave]);
  useEffect(()=>{recarregar();},[recarregar]);

  /* As fotos vêm depois das etapas, numa busca própria: a tela já
     serve sem elas, e esperar o bucket assinar dezenas de URLs antes
     de desenhar a história deixaria a aba lenta à toa. */
  const recarregarFotos=useCallback(async(listaOS)=>{
    if(!listaOS?.length) return;
    try{
      const f=await fetchConviasFotos(sess?.access_token,listaOS);
      setFotos(f||[]);
      const caminhos=(f||[]).map(x=>x.caminho_min||x.caminho);
      if(caminhos.length) setUrls(await assinarConvias(sess.access_token,caminhos));
      setPedidos(await fetchPedidosConvias(sess.access_token,listaOS));
      /* A MEMÓRIA DO ROBÔ VEM NA MESMA LEVADA das fotos, e não num
         efeito próprio: as duas mudam juntas (o robô grava a memória
         no fim da coleta), e um efeito separado leria uma das duas
         velha. É o mesmo defeito da coluna Entradas de 30/11 —
         número velho encostado em número novo. */
      setRobo(await fetchConviasRobo(sess.access_token));
    }catch(e){ setErro(String(e.message||e)); }
  },[sess?.access_token]);

  /* O relatório é lido uma vez, com o caso. `null` quer dizer que o
     sql/convias_relatorio.sql ainda não foi rodado — e aí o botão nem
     aparece, em vez de aparecer e dar erro ao clicar. */
  useEffect(()=>{let vivo=true;
    (async()=>{ const r=await fetchRelatorio(sess?.access_token,casoChave);
                if(vivo) setRelatorio(r); })();
    return()=>{vivo=false;};
  },[sess?.access_token,casoChave]);

  useEffect(()=>{ if(dados?.os?.length) recarregarFotos(dados.os.map(o=>o.numero_os)); },
    [dados,recarregarFotos]);

  /* O VIGIA DA COLETA. Sem ele, clicar em "buscar fotos" não mudava
     mais nada na tela: o robô levava uns minutos, terminava, e a
     única forma de saber era sair da página e entrar de novo.
     (Bryan, 04/12/2026)

     Só roda enquanto há pedido na fila — tela parada não fica
     batendo no banco —, e quando o último sai da fila ele busca as
     fotos UMA vez e para sozinho. 15 segundos porque a coleta leva
     minutos: olhar mais rápido não adianta e só gasta. */
  const listaOS=useMemo(()=>(dados?.os||[]).map(o=>o.numero_os).join(","),[dados]);
  const coletando=useMemo(()=>pedidos.some(p=>["na_fila","coletando"].includes(p.estado)
    &&listaOS.split(",").includes(String(p.numero_os))),[pedidos,listaOS]);

  useEffect(()=>{
    if(!coletando||!listaOS) return;
    let vivo=true;
    const t=setInterval(async()=>{
      try{
        const ps=await fetchPedidosConvias(sess.access_token,listaOS.split(","));
        if(!vivo) return;
        setPedidos(ps);
        const aindaNaFila=ps.some(p=>["na_fila","coletando"].includes(p.estado)
          &&listaOS.split(",").includes(String(p.numero_os)));
        /* Terminou: as fotos novas só existem depois disto. Recarregar
           a cada volta do vigia faria as miniaturas piscarem à toa. */
        if(!aindaNaFila) await recarregarFotos(listaOS.split(","));
      }catch{ /* a próxima volta tenta de novo */ }
    },15000);
    return()=>{vivo=false;clearInterval(t);};
  },[coletando,listaOS,sess?.access_token,recarregarFotos]);

  const porOS=useMemo(()=>{
    if(!dados) return [];
    return dados.os.map(o=>{
      const etapas=ordenarEtapas(dados.etapas.filter(e=>e.numero_os===o.numero_os));
      const {porEtapa,soltas}=casarFotosComEtapas(etapas,fotos.filter(f=>f.numero_os===o.numero_os));
      const meus=pedidos.filter(p=>p.numero_os===o.numero_os);
      return {...o,etapas,porEtapa,soltas,
        pedido:meus.find(p=>["na_fila","coletando"].includes(p.estado)),
        ultimo:meus[0]};   // a busca já vem em ordem de pedido_em desc
    });
  },[dados,fotos,pedidos]);

  const aviso=(txt,cor=C.textDim)=>
    <div style={{fontSize:11,color:cor,marginTop:4,lineHeight:1.45}}>{txt}</div>;

  async function criar(numero_os,form){
    setSalvando(true);
    try{
      await criarEtapa(sess.access_token,{numero_os,...form,
        usuarioId:idDaSessao(sess),usuarioNome:sess.perfil?.nome||sess.perfil?.email});
      setCriando(null); await recarregar();
    }catch(e){ setErro(String(e.message||e)); }
    setSalvando(false);
  }

  async function soltar(numero_os,alvoChave){
    const de=arrastada.current; arrastada.current=null;
    if(!de||de===alvoChave) return;
    const atual=porOS.find(o=>o.numero_os===numero_os);
    if(!atual) return;
    const chaves=atual.etapas.map(e=>e.etapa_chave);
    const i=chaves.indexOf(de), j=chaves.indexOf(alvoChave);
    if(i<0||j<0) return;
    chaves.splice(j,0,chaves.splice(i,1)[0]);
    /* Desenha a ordem nova antes de o banco responder: arrastar que
       demora meio segundo para mexer parece que não funcionou, e a
       pessoa arrasta de novo. */
    setDados(d=>({...d,etapas:d.etapas.map(e=>e.numero_os===numero_os
      ?{...e,posicao:chaves.indexOf(e.etapa_chave)+1}:e)}));
    try{ await salvarOrdem(sess.access_token,numero_os,chaves,idDaSessao(sess)); }
    catch(e){ setErro(String(e.message||e)); recarregar(); }
  }

  async function subir(numero_os,etapa_chave,arquivos){
    if(!arquivos?.length) return;
    setSubindo(etapa_chave);setErro("");
    try{
      for(const f of arquivos)
        await subirFotoConvias(sess.access_token,{numero_os,etapa_chave,arquivo:f.name,
          blob:f,usuarioId:idDaSessao(sess)});
      await recarregarFotos(dados.os.map(o=>o.numero_os));
    }catch(err){ setErro(String(err.message||err)); }
    setSubindo(null);
  }

  const tira=(lista,numero_os,etapa_chave)=>
    <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:6,paddingLeft:24}}>
      {lista.map(f=>{
        const u=urls[f.caminho_min]||urls[f.caminho];
        return <span key={f.id} onClick={()=>setLupa({...f,numero_os})}
          title={`${f.arquivo}${f.tirada_em?" · "+String(f.tirada_em).slice(0,5):""} · ${f.origem}`}
          style={{position:"relative",width:52,height:52,borderRadius:7,overflow:"hidden",
            cursor:"zoom-in",border:`1px solid ${C.border}`,background:C.cardAlt,flexShrink:0}}>
          {u&&<img src={u} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>}
          {/* A foto de álbum não passou pelo PDA no campo: alguém a
              subiu à mão e ela pode ser de outro dia. A de origem
              'manual' veio por aqui. As três não valem o mesmo, e a
              etiqueta é a mesma regra que a aba Análise já usa. */}
          {f.origem!=="geocall"&&<span style={{position:"absolute",top:2,right:2,fontSize:8,
            fontWeight:900,padding:"0 3px",borderRadius:4,color:"#0b1220",
            background:f.origem==="album"?"#60a5fa":"#34d399"}}>
            {f.origem==="album"?"G":"M"}</span>}
        </span>;
      })}
      <label style={{width:52,height:52,borderRadius:7,border:`1px dashed ${C.border}`,
        display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",
        color:C.textDim,fontSize:18,flexShrink:0}}
        title="subir foto nesta etapa">
        {subindo===etapa_chave?"…":"+"}
        <input type="file" accept="image/*" multiple style={{display:"none"}}
          onChange={ev=>{subir(numero_os,etapa_chave,[...ev.target.files]);ev.target.value="";}}/>
      </label>
    </div>;

  const linha=(e,numero_os)=>{
    const manual=e.origem==="manual";
    const naoEncerra=["FJL","901200","902900"].includes(String(e.cod_resultado||""));
    return <div key={e.etapa_chave} draggable
      onDragStart={()=>{arrastada.current=e.etapa_chave;}}
      onDragOver={ev=>ev.preventDefault()}
      onDrop={()=>soltar(numero_os,e.etapa_chave)}
      style={{display:"flex",gap:10,padding:"8px 11px",borderRadius:9,cursor:"grab",
        background:manual?"rgba(59,130,246,0.06)":C.cardAlt,
        border:`1px solid ${manual?"rgba(59,130,246,0.3)":C.border}`}}>
      <span style={{color:C.textDim,fontSize:13,flexShrink:0,cursor:"grab"}}
        title="arraste para mudar a ordem">⠿</span>
      <span style={{flexShrink:0,width:52,fontSize:11.5,color:C.textDim,
        fontVariantNumeric:"tabular-nums"}}>{e.data?fmtDia(e.data):"—"}</span>
      <span style={{flex:1,minWidth:0}}>
        <span style={{fontSize:12.5,color:C.text,display:"block"}}>
          {e.tse||e.tss||"(sem nome)"}
          {manual&&<span style={{marginLeft:7,fontSize:10,fontWeight:700,color:C.accent,
            padding:"1px 6px",borderRadius:20,border:`1px solid rgba(59,130,246,0.4)`}}>à mão</span>}
        </span>
        <span style={{fontSize:11,color:C.textDim,display:"block",marginTop:1}}>
          {manual
            ? `${e.criado_por_nome||"—"}${e.texto?" · "+e.texto:""}`
            : `${e.equipe||"—"}${e.resultado?" · "+e.resultado:""}`}
        </span>
        {/* O ROBÔ NÃO FOTOGRAFA PASSAGEM QUE NÃO ENCERRA A OS, e o
            Bryan decidiu manter assim no CONVIAS também ("pode pular
            como no robô das fotos", 04/12/2026). Medido no mesmo dia:
            34 das 76 etapas das OS marcadas são FIM DO DIA ou
            CONTINUA, em 17 OS, e cinco dessas OS têm só etapas
            dessas. Então esta linha é o que sobra — e é necessária:
            etapa vazia sem explicação faria quem monta o relatório da
            prefeitura concluir que a equipe não registrou nada. */}
        {naoEncerra&&<span style={{fontSize:10,color:C.textDim,display:"block",marginTop:2,
          fontStyle:"italic"}}>
          o robô não busca foto de passagem que não encerra a OS — havendo foto aqui, suba-a pelo +
        </span>}
      </span>
      {!manual&&<span style={{flexShrink:0,fontSize:10.5,fontWeight:700,alignSelf:"center",
        color:e.executado?C.green:(naoEncerra?C.textDim:C.amber)}}>
        {e.executado?"executado":(naoEncerra?"passou":"improdutiva")}
      </span>}
      {manual&&<span onClick={async ev=>{ev.stopPropagation();
          if(!window.confirm("Apagar esta etapa?"))return;
          try{await apagarEtapa(sess.access_token,e.etapa_id);await recarregar();}
          catch(err){setErro(String(err.message||err));}}}
        style={{flexShrink:0,alignSelf:"center",color:C.textDim,fontSize:13,cursor:"pointer"}}
        title="apagar esta etapa">✕</span>}
    </div>;
  };

  /* A etapa e as fotos dela, juntas. Separado da `linha` porque a
     linha é arrastável e a tira de fotos não pode ser: arrastar uma
     foto sairia movendo a etapa inteira. */
  const bloco=(e,o)=>{
    const lista=o.porEtapa?.get(e.etapa_chave)||[];
    return <div key={e.etapa_chave}>
      {linha(e,o.numero_os)}
      {tira(lista,o.numero_os,e.etapa_chave)}
    </div>;
  };

  return <div>
    <div style={{display:"flex",alignItems:"flex-start",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <button onClick={onVoltar} style={{padding:"7px 13px",borderRadius:9,fontSize:12,
        fontWeight:700,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",
        color:C.textMuted}}>← casos</button>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>
          {caso?.endereco||casoChave}</div>
        <div style={{fontSize:12,color:C.textDim,marginTop:2}}>
          {caso?.bairro||"—"}{caso?.atc?` · ATC ${caso.atc}`:""} · {porOS.length} OS marcada(s)
          {caso?.pde?` · PDE ${caso.pde}`:""}
        </div>
      </div>
      {/* O BOTÃO FICA NO CASO, NÃO NA OS, porque o relatório é do
          endereço: o cabeçalho do modelo traz as duas OS do mesmo
          buraco numa linha só. (Bryan, 04/12/2026) */}
      {relatorio!==null&&<button onClick={()=>setMontando(m=>!m)}
        style={{padding:"7px 13px",borderRadius:9,fontSize:12,fontWeight:700,cursor:"pointer",
          border:`1px solid ${montando?C.accent:C.border}`,background:montando?C.accentBg:"transparent",
          color:montando?C.accent:C.textMuted}}>
        📄 {montando?"fechar o relatório":"montar relatório"}
      </button>}
    </div>

    {montando&&relatorio&&<RelatorioConvias
      casoChave={casoChave} caso={caso} porOS={porOS} fotos={fotos} urls={urls}
      inicial={relatorio} sess={sess}
      onFechar={()=>setMontando(false)}
      onGravou={async()=>setRelatorio(await fetchRelatorio(sess?.access_token,casoChave))}/>}

    {erro&&<div style={{color:C.amber,fontSize:13,marginBottom:12}}>{erro}</div>}
    {carregando&&<div style={{color:C.textDim,fontSize:13}}>Carregando…</div>}

    {coletando&&<div style={{marginBottom:12,padding:"8px 12px",borderRadius:9,fontSize:12,
        border:`1px solid rgba(59,130,246,0.4)`,background:C.accentBg,color:C.accent}}>
      🤖 O robô está buscando as fotos no GEOCALL. Leva alguns minutos e a tela se atualiza
      sozinha quando ele terminar — não precisa sair e voltar.
    </div>}

    {lupa&&<LupaConvias foto={lupa} urls={urls} sess={sess} onFechar={()=>setLupa(null)}
      onApagou={async()=>{setLupa(null);await recarregarFotos(dados.os.map(o=>o.numero_os));}}/>}

    {porOS.map(o=><div key={o.numero_os} style={{marginBottom:18,background:C.card,
        border:`1px solid ${C.border}`,borderRadius:12,padding:"13px 15px"}}>
      <div style={{display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",marginBottom:8}}>
        <span style={{fontSize:13.5,fontWeight:700,color:C.text,
          fontVariantNumeric:"tabular-nums"}}>OS {o.numero_os}</span>
        <span style={{fontSize:11.5,color:C.textDim,flex:1,minWidth:0,overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{o.tss_marcado}</span>
        <span style={{fontSize:11,color:C.textDim}}>entrou {fmtDia(o.primeira_entrada)}</span>
        <button disabled={!!o.pedido} onClick={async()=>{
            try{
              const r=await pedirFotosConvias(sess.access_token,o.numero_os,idDaSessao(sess));
              setErro(r.jaExistia?"Já existe um pedido na fila para esta OS — o robô vai chegar nela.":"");
              setPedidos(await fetchPedidosConvias(sess.access_token,dados.os.map(x=>x.numero_os)));
            }catch(err){ setErro(String(err.message||err)); }}}
          title={o.pedido?"o robô já tem esta OS na fila":"o robô abre esta OS no GEOCALL e baixa as fotos de cada etapa"}
          style={{padding:"4px 11px",borderRadius:8,fontSize:11.5,fontWeight:700,
            cursor:o.pedido?"default":"pointer",border:`1px solid ${C.border}`,
            background:"transparent",color:o.pedido?C.textDim:C.textMuted}}>
          {o.pedido?(o.pedido.estado==="coletando"?"🤖 coletando…":"🤖 na fila")
            :(robo?.porOS?.get(String(o.numero_os))?.coletada_em?"🤖 buscar de novo":"🤖 buscar fotos")}
        </button>
        <button onClick={()=>setCriando(criando===o.numero_os?null:o.numero_os)}
          style={{padding:"4px 11px",borderRadius:8,fontSize:11.5,fontWeight:700,cursor:"pointer",
            border:`1px solid rgba(59,130,246,0.4)`,background:C.accentBg,color:C.accent}}>
          + etapa à mão
        </button>
        {/* A SAÍDA PARA QUANDO O ENDEREÇO MENTIR, que o cartão da lista
            promete. É também o que separa duas cobranças diferentes no
            mesmo lugar, enquanto não guardamos o protocolo. */}
        <select value="" onChange={async ev=>{
            const v=ev.target.value; ev.target.value="";
            if(!v) return;
            try{
              await moverOS(sess.access_token,o.numero_os,
                v==="auto"?null:(v==="sozinha"?`SEPARADA ${o.numero_os}`:v),idDaSessao(sess));
              onVoltar();     // o grupo mudou: a lista de casos é quem sabe desenhar isso
            }catch(err){ setErro(String(err.message||err)); }}}
          title="tirar esta OS deste caso, ou juntá-la a outro"
          style={{background:C.cardAlt,border:`1px solid ${C.border}`,color:C.textDim,
            borderRadius:8,padding:"4px 7px",fontSize:11,cursor:"pointer"}}>
          <option value="">mover…</option>
          <option value="sozinha">deixar sozinha num caso só dela</option>
          <option value="auto">voltar ao automático (pelo endereço)</option>
          {(outrosCasos||[]).map(c=>
            <option key={c.caso_chave} value={c.caso_chave}>
              juntar a: {String(c.endereco||c.caso_chave).slice(0,44)}
            </option>)}
        </select>
      </div>

      {/* O ESTADO DA COLETA AUTOMÁTICA, por OS. Esta linha responde a
          pergunta que a grade de fotos não responde: "está sem foto
          porque não tem, ou porque ainda não foi?". Sem ela, a coleta
          automática seria um robô invisível — e quem monta o
          relatório para a prefeitura decidiria com a grade vazia sem
          saber que o robô ainda vai voltar ali. (04/12/2026) */}
      {/* O ESTADO DO ROBÔ SÓ APARECE SE A OS JÁ TEM ETAPA.
          Numa OS sem etapa nenhuma, o que o robô fez não interessa a
          quem olha: não havia o que buscar. Liderar com "desistiu
          depois de 3 tentativas" numa OS que entrou hoje põe o
          encanamento na frente do fato, e o fato é que ninguém
          executou nada ainda. O recado passa a sair embaixo, junto da
          lista vazia, com o robô rebaixado a nota de rodapé.
          (Bryan, 04/12/2026: "o mais correto para o usuário final
           seria um aviso mostrando que ainda não foi finalizada
           nenhuma etapa ainda nessa OS") */}
      {!!o.etapas.length&&(()=>{
        /* `trim()` porque as chaves do Map são trimadas: um espaço no
            numero_os faria a busca errar e a linha ficaria para
            sempre em "o robô ainda não visitou". */
        const k=robo?.porOS?.get(String(o.numero_os).trim());
        if(!k) return robo?<div style={{fontSize:10.5,color:C.textDim,marginBottom:7}}>
            🤖 o robô ainda não visitou esta OS — ele vai, sem precisar de clique.
          </div>:null;
        const razao=porqueVolta(k);
        /* A LEITURA SUSPEITA É VERMELHA, não âmbar: o robô leu zero
            etapa numa OS que tem etapa na execução, e isso é tela
            quebrada — não a OS estando vazia. Era o caminho em que a
            OS saía selada "em dia", em cinza. */
        if(razao==="leitura") return <div style={{fontSize:10.5,color:C.red,marginBottom:7,lineHeight:1.45}}>
            ⚠ A última leitura do GEOCALL veio sem etapa nenhuma, mas a execução tem{" "}
            {k.etapas_execucao} — quem falhou foi a leitura, não a OS. O robô volta nela.
          </div>;
        if(!k.coletada_em) return <div style={{fontSize:10.5,color:C.accent,marginBottom:7}}>
            🤖 na vez dela{(k.tentativas||0)>=3?" — desistiu depois de 3 tentativas; o botão força outra"
                                              :` (${k.motivo||"na fila"})`}
          </div>;
        if(razao) return <div style={{fontSize:10.5,marginBottom:7,
          color:razao==="defeito"?C.red:C.amber}}>
          🤖 o robô volta nesta OS: {k.motivo}
          {(k.revisitas||0)>=10&&" (10 voltas já dadas — agora só volta se algo mudar)"}
        </div>;
        /* Os dois números vêm da MESMA contagem no banco, feita no fim
            da coleta. Antes um era o total da OS e o outro as etapas
            daquela rodada, e uma revisita sem foto nova escrevia "10
            foto(s) em 0 etapa(s)". */
        return <div style={{fontSize:10.5,marginBottom:7,color:C.textDim}}>
          🤖 coletada {fmtDate(k.coletada_em)} · {k.fotos} foto(s) em {k.etapas_com_foto} etapa(s)
        </div>;
      })()}

      {/* O QUE O ROBÔ DISSE, NA TELA. O número de fotos que ele não
          conseguiu baixar vivia só no `erro` do pedido, que ninguém
          abre — e quem monta o relatório para a prefeitura olha a
          grade, vê as fotos que estão lá e não tem como saber que
          faltam três. O anti-objetivo deste projeto é taxativo sobre
          isso. (03/12/2026) */}
      {/* "NENHUMA FOTO" NÃO É DEFEITO DO ROBÔ. O GEOCALL guarda foto
          de baixa feita pelo PDA, no campo; baixa interna não carrega
          foto nenhuma, e é o que a bolinha verde do Status de
          Validação indica. O robô marca o pedido como falhou porque,
          para o orquestrador, pedido sem resultado é falha — mas na
          tela isso aparecia como "a coleta falhou", e quem lê conclui
          que o robô está quebrado. (04/12/2026) */}
      {/* E DESDE 04/12/2026 ELE SAI COMO "PRONTO, SEM FOTO", não como
          falha: com o robô varrendo sozinho, as 29 OS que não têm uma
          linha na `execucao` dariam 29 alarmes por dia para 29
          não-problemas. O texto do próprio robô diz qual é o caso
          (OS sem etapa, etapa sem resultado, fim do dia), e é melhor
          que a frase genérica de antes. */}
      {!!o.etapas.length&&o.ultimo&&!o.ultimo.fotos&&o.ultimo.erro&&
       (o.ultimo.estado==="pronto"||/nenhuma foto/i.test(String(o.ultimo.erro||"")))&&
        <div style={{fontSize:11,color:C.textDim,marginBottom:7,lineHeight:1.45}}>
          {o.ultimo.estado==="pronto"?o.ultimo.erro
            :"O GEOCALL não tem foto desta OS — costuma ser baixa feita internamente, que não carrega foto."}
          {" "}Havendo foto noutro lugar, suba-a pelo + da etapa.
        </div>}
      {!!o.etapas.length&&o.ultimo&&o.ultimo.estado==="falhou"&&
       !/nenhuma foto/i.test(String(o.ultimo.erro||""))&&
        <div style={{fontSize:11,color:C.red,marginBottom:7,lineHeight:1.45}}>
          ⚠ A última coleta do robô falhou{o.ultimo.erro?`: ${o.ultimo.erro}`:"."} Clique em buscar
          fotos para tentar de novo.
        </div>}
      {/* `fotos>0`: ressalva é para quando VEIO foto e falta alguma.
          Sem isto, a OS que saiu "pronto, sem foto" mostraria o mesmo
          texto duas vezes — em cinza acima e em âmbar aqui. */}
      {o.ultimo&&o.ultimo.estado==="pronto"&&o.ultimo.erro&&o.ultimo.fotos>0&&
        <div style={{fontSize:11,color:C.amber,marginBottom:7,lineHeight:1.45}}>
          ⚠ A coleta terminou, mas com perda: {o.ultimo.erro}
        </div>}

      {criando===o.numero_os&&<FormEtapa salvando={salvando}
        onCancelar={()=>setCriando(null)} onSalvar={f=>criar(o.numero_os,f)}/>}

      <div style={{display:"grid",gap:5}}>
        {o.etapas.length?o.etapas.map(e=>bloco(e,o))
          /* O FATO É O TEXTO MAIS CLARO DA CAIXA, e a ressalva do robô
             o mais apagado. Na primeira versão era o contrário (o
             rodapé em `textMuted`, mais claro que a mensagem em
             `textDim`), e o olho ia para a nota de rodapé. */
          :<div style={{fontSize:12,color:C.textMuted,padding:"6px 2px",lineHeight:1.5}}>
             {/* "FINALIZADA" E "ATÉ AGORA" SÃO AS DUAS PALAVRAS QUE
                 FAZEM ESTA FRASE SER VERDADE, e nenhuma é enfeite.
                 A linha do tempo é montada da tabela `execucao`, que o
                 `robo-execucoes` atualiza de madrugada (medido: rodou
                 às 00:30 em 17 e 18/11). Então um serviço executado
                 HOJE ainda não está aqui. Escrever "nenhuma etapa"
                 seco afirmaria coisa sobre o GEOCALL que esta tela não
                 tem como saber — e quem monta o relatório da
                 prefeitura decidiria com base nisso. */}
             Nenhuma etapa finalizada nesta OS até agora, e nenhuma criada à mão aqui.
             Quando a equipe finalizar o serviço, a etapa e as fotos aparecem sozinhas —
             a lista de execuções é atualizada de madrugada, então o que foi feito hoje
             entra amanhã.
             {/* O ROBÔ VIRA NOTA DE RODAPÉ, MAS NÃO SOME. Numa OS sem
                 etapa ele não perdeu nada — exceto no caso de cima, o
                 serviço executado hoje: aí o GEOCALL já tem foto que a
                 nossa tabela ainda não conhece, e aí a falha dele
                 custa. Cinza e miúdo porque é ressalva, não alarme. */}
             {(()=>{
               const k=robo?.porOS?.get(String(o.numero_os).trim());
               const tropecou=(k&&!k.coletada_em&&(k.tentativas||0)>=3)
                           || o.ultimo?.estado==="falhou";
               return tropecou?<div style={{marginTop:6,fontSize:10.5,color:C.textDim}}>
                 O robô não conseguiu abrir esta OS no GEOCALL nas últimas tentativas. Se a
                 equipe executou hoje, pode haver foto lá que ainda não veio — o botão
                 “buscar fotos” tenta de novo na hora.
               </div>:null;
             })()}
           </div>}
      </div>

      {/* FOTO SEM DONO APARECE ASSIM MESMO, e não chutada numa etapa.
          O robô lê na tela do GEOCALL o serviço e o resultado da
          etapa, mas não a data — e a chave de uma etapa é (OS,
          serviço, dia). Quando o mesmo serviço foi feito em dois
          dias, não dá para saber de qual passagem é a foto. Chutar
          poria a foto na passagem errada de um relatório que vai
          para a prefeitura; aqui ela fica visível e honesta. */}
      {o.soltas?.length>0&&<div style={{marginTop:10,padding:"9px 11px",borderRadius:9,
          border:`1px dashed ${C.border}`,background:C.cardAlt}}>
        <div style={{fontSize:11.5,color:C.textMuted,fontWeight:600}}>
          {o.soltas.length} foto(s) desta OS sem etapa certa
        </div>
        {/* O MOTIVO DE CADA UMA, e não uma frase fixa. A mensagem era
            sempre "o mesmo serviço aparece em mais de uma passagem" —
            falsa quando o motivo real é que nenhuma etapa casou, e aí
            ela escondia um problema de dado atrás de uma explicação
            tranquilizadora. (03/12/2026) */}
        {[...new Set(o.soltas.map(f=>f._motivo))].map(m=>
          <div key={m} style={{fontSize:10.5,color:C.textDim,marginTop:2,lineHeight:1.45}}>
            {m==="mais de uma etapa com este serviço"
              ? "· O mesmo serviço aparece em mais de uma passagem, então não dá para saber de qual delas é a foto."
              : m==="a etapa em que ela estava foi apagada"
              ? "· A etapa em que ela estava foi apagada; a foto continua aqui."
              : "· Nenhuma etapa desta OS casa com o serviço que veio na foto — pode ser rótulo diferente entre a tela do GEOCALL e a base de execuções."}
          </div>)}
        <div style={{fontSize:10.5,color:C.textDim,marginTop:3,lineHeight:1.45}}>
          Sabendo a etapa certa, suba a foto nela pelo + e apague esta.
        </div>
        {tira(o.soltas,o.numero_os,"")}
      </div>}

      {/* As três coisas que a tela precisa dizer em voz alta, para
          ninguém ler o número errado comparando com as outras abas. */}
      {/* O TESTE É NO NÍVEL DA OS, e não nas etapas dela. Era
          `o.etapas.some(...)`, e aí a OS de agosto SEM nenhuma linha
          na execucao — exatamente o caso para o qual o aviso foi
          escrito — não tinha etapa para carregar a marca, o aviso
          não aparecia, e o que sobrava na tela era "Nenhuma etapa
          ainda", que é "a equipe nunca foi". (03/12/2026) */}
      {o.primeira_entrada&&String(o.primeira_entrada)<"2026-09-01"&&
        aviso("⚠ Esta OS começou antes de 01/09/2026, e a base de execuções só tem de setembro em diante — pode faltar etapa aqui que aconteceu de verdade.",C.amber)}
      {aviso("As passagens que não encerram a OS (fim do dia, serviço não concluído) entram aqui de propósito: são a prova de que a equipe esteve no local. As outras abas do site não as contam.")}
      {aviso("A contagem é por dia e serviço: duas passagens da mesma equipe no mesmo dia e serviço aparecem como uma.")}
    </div>)}
  </div>;
}

/* O formulário da etapa à mão. VISTORIA vem preenchido porque é o que
   ela é em quase todo caso — o motoboy vai, fotografa para demarcar o
   serviço, e só então a OS é pedida. */
function FormEtapa({onSalvar,onCancelar,salvando}){
  const [nome,setNome]=useState("VISTORIA");
  const [data,setData]=useState(new Date().toISOString().slice(0,10));
  const [texto,setTexto]=useState("");
  const campo={background:C.cardAlt,border:`1px solid ${C.border}`,color:C.text,
    borderRadius:8,padding:"6px 9px",fontSize:12.5,colorScheme:"var(--c-scheme)"};
  return <div style={{padding:"11px 12px",borderRadius:10,marginBottom:9,
      border:`1px solid rgba(59,130,246,0.4)`,background:"rgba(59,130,246,0.05)"}}>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>
      <input value={nome} onChange={e=>setNome(e.target.value)} placeholder="nome da etapa"
        style={{...campo,flex:"1 1 180px",minWidth:0}}/>
      <input type="date" value={data} onChange={e=>setData(e.target.value)} style={campo}/>
    </div>
    <textarea value={texto} onChange={e=>setTexto(e.target.value)} rows={2}
      placeholder="o que foi visto, o que precisa ser feito…"
      style={{...campo,width:"100%",boxSizing:"border-box",resize:"vertical",marginBottom:8}}/>
    <div style={{display:"flex",gap:8,alignItems:"center"}}>
      <button disabled={salvando||!nome.trim()} onClick={()=>onSalvar({nome,data,texto})}
        style={{padding:"5px 13px",borderRadius:8,fontSize:12,fontWeight:700,
          cursor:salvando?"wait":"pointer",border:`1px solid ${C.greenBorder}`,
          background:C.greenBg,color:C.green,opacity:nome.trim()?1:0.45}}>
        {salvando?"salvando…":"criar etapa"}</button>
      <span onClick={onCancelar} style={{fontSize:12,color:C.textDim,cursor:"pointer"}}>cancelar</span>
      <span style={{fontSize:10.5,color:C.textDim,marginLeft:"auto"}}>
        quem criou e quando ficam gravados sozinhos</span>
    </div>
  </div>;
}

/* A foto grande. Abre a ORIGINAL, não a miniatura: a miniatura serve
   para a grade carregar rápido, e quem clica quer ver o recorte da
   vala de perto. A etiqueta de origem aparece aqui também, porque é
   na foto grande que alguém decide se ela serve de prova. */
/* ── O RELATÓRIO TÉCNICO DE VISTORIA ──────────────────────
   Tudo aqui é cópia do modelo que o Bryan mandou em 04/12/2026
   (`DI - ESTRADA DO PORTO 98 - POLO INTERLAGOS.pdf`). Nada foi
   inventado sobre como um relatório deveria ser: o cabeçalho tem os
   sete campos que ele tem, as faixas são LOCAL e DEPOIS porque são
   essas duas que aparecem lá, e a Nota se repete no rodapé de toda
   página porque é assim que o documento chega hoje à prefeitura.

   "TEM QUE FICAR CLARO PARA QUEM FOR CONFIGURAR O RELATÓRIO" (Bryan).
   Daí os três passos numerados, cada um com uma linha dizendo o que
   acontece ali, e a lista da direita ser literalmente a ordem das
   páginas do PDF — quem monta vê o sumário do documento enquanto
   escolhe, em vez de descobrir no fim. */
function RelatorioConvias({casoChave,caso,porOS,fotos,urls,inicial,sess,onFechar,onGravou}){
  const d=inicial?.dados||{};
  const partido=partirEndereco(caso?.endereco);
  const [cab,setCab]=useState({
    endereco: d.endereco ?? partido.rua,
    numero:   d.numero   ?? partido.numero,
    processo: d.processo ?? "",
    asfalto:  d.asfalto  ?? "",
    metragem: d.metragem ?? "",
    data_relatorio: d.data_relatorio ?? new Date().toISOString().slice(0,10),
  });
  const [nota,setNota]=useState(d.nota ?? (inicial?.modelos?.[0]?.texto||""));
  /* A ESCOLHA COMEÇA DO QUE FOI GRAVADO, e não vazia: o documento vai
     para a prefeitura e volta, e quem reabre precisa ver o que foi
     enviado, não uma grade em branco. Fotos que sumiram do banco
     desde então caem fora sozinhas no `filter`. */
  /* SEM FILTRAR CONTRA `fotos`, e isso é conserto de um defeito meu:
     as fotos chegam do banco depois do relatório, então abrir o
     painel cedo e apertar "guardar" gravaria uma escolha VAZIA por
     cima da que estava salva. Foto apagada já não aparece aqui — o
     ON DELETE CASCADE tira a linha —, então não havia o que filtrar.
     O que falta carregar aparece sem miniatura e volta ao normal
     sozinho. */
  const [escolhidas,setEscolhidas]=useState(()=>
    (inicial?.fotos||[]).map(f=>({foto_id:f.foto_id,rotulo:f.rotulo})));
  const [salvando,setSalvando]=useState(false);
  const [erro,setErro]=useState("");
  const [recado,setRecado]=useState("");

  const porId=useMemo(()=>new Map(fotos.map(f=>[f.id,f])),[fotos]);
  const osTexto=porOS.map(o=>o.numero_os).join(" e ");   // o modelo escreve assim
  const marcada=id=>escolhidas.some(e=>e.foto_id===id);

  function alternar(f){
    setEscolhidas(a=>a.some(e=>e.foto_id===f.id)
      ? a.filter(e=>e.foto_id!==f.id)
      /* A PRIMEIRA ESCOLHIDA NASCE "LOCAL" e as outras "DEPOIS", que é
         a ordem do modelo: a primeira foto é o estado em que a equipe
         encontrou, o resto é o serviço feito. É palpite com base, não
         regra — por isso cada uma tem o botão para trocar. */
      : [...a,{foto_id:f.id,rotulo:a.length?"DEPOIS":"LOCAL"}]);
  }
  const mover=(i,d)=>setEscolhidas(a=>{
    const j=i+d; if(j<0||j>=a.length) return a;
    const n=[...a]; [n[i],n[j]]=[n[j],n[i]]; return n;
  });
  const trocarRotulo=i=>setEscolhidas(a=>a.map((e,k)=>
    k===i?{...e,rotulo:e.rotulo==="LOCAL"?"DEPOIS":"LOCAL"}:e));

  async function gravar(){
    setSalvando(true);setErro("");setRecado("");
    try{
      /* Campo apagado vira NULO, não "" — a coluna `data_relatorio` é
         DATE e o PostgREST recusa string vazia, o que derrubaria o
         salvamento inteiro por causa de um campo que a pessoa só
         limpou. */
      const limpo=Object.fromEntries(Object.entries({...cab,nota})
        .map(([k,v])=>[k,typeof v==="string"&&!v.trim()?null:v]));
      await salvarRelatorio(sess?.access_token,casoChave,limpo,
        idDaSessao(sess),sess?.perfil?.nome||sess?.perfil?.email);
      await salvarRelatorioFotos(sess?.access_token,casoChave,escolhidas);
      await onGravou?.();
      setRecado("guardado — o cabeçalho e a escolha das fotos ficam salvos neste endereço");
    }catch(e){ setErro("não deu para guardar: "+String(e.message||e)); }
    setSalvando(false);
  }

  async function verPDF(){
    setErro("");
    const faltando=[];
    if(!escolhidas.length) faltando.push("escolher pelo menos uma foto");
    if(!cab.endereco) faltando.push("preencher o endereço");
    if(faltando.length){ setErro("Antes de gerar: "+faltando.join(" e ")+"."); return; }
    try{
      /* ASSINA DE NOVO, E GRANDE. As miniaturas da tela chegam pelo
         `caminho_min`; no papel elas sairiam borradas. E a assinatura
         da tela pode já estar perto de vencer quando alguém abre o
         relatório depois de uma hora mexendo nele. */
      const caminhos=escolhidas.map(e=>porId.get(e.foto_id)?.caminho).filter(Boolean);
      const m=await assinarConvias(sess.access_token,caminhos,3600);
      imprimirRelatorio({
        cab, nota, osTexto, bairro:caso?.bairro,
        blocos: escolhidas.map(e=>({rotulo:e.rotulo, url:m[porId.get(e.foto_id)?.caminho]}))
                          .filter(b=>b.url),
      });
    }catch(e){ setErro("não deu para abrir o PDF: "+String(e.message||e)); }
  }

  const campo=(rotulo,chave,dica)=><label style={{display:"block"}}>
    <span style={{fontSize:10,color:C.textDim,textTransform:"uppercase",letterSpacing:.6}}>{rotulo}</span>
    <input value={cab[chave]||""} onChange={e=>setCab(c=>({...c,[chave]:e.target.value}))}
      placeholder={dica||""} type={chave==="data_relatorio"?"date":"text"}
      style={{width:"100%",marginTop:3,padding:"6px 8px",borderRadius:7,fontSize:12,
        background:C.cardAlt,color:C.text,border:`1px solid ${C.border}`}}/>
  </label>;

  const passo=(n,titulo,explica)=><div style={{marginBottom:9}}>
    <div style={{fontSize:12,fontWeight:700,color:C.text}}>
      <span style={{color:C.accent}}>{n} ·</span> {titulo}</div>
    <div style={{fontSize:10.5,color:C.textDim,marginTop:2,lineHeight:1.45}}>{explica}</div>
  </div>;

  return <div style={{marginBottom:18,background:C.card,border:`1px solid ${A(C.accent,"44")}`,
      borderRadius:12,padding:"15px 16px"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14,flexWrap:"wrap"}}>
      <div style={{fontSize:13,fontWeight:700}}>📄 Relatório técnico de vistoria</div>
      <div style={{fontSize:10.5,color:C.textDim,flex:1,minWidth:200}}>
        Sai no mesmo formato do que vocês mandam hoje para a prefeitura. O que muda de um
        relatório para outro é o cabeçalho, as fotos e a Nota.
      </div>
      <button onClick={onFechar} style={{fontSize:11,padding:"4px 10px",borderRadius:7,
        cursor:"pointer",background:"transparent",color:C.textMuted,
        border:`1px solid ${C.border}`}}>fechar</button>
    </div>

    {/* ── 1 ── */}
    {passo(1,"Cabeçalho",
      "Endereço, nº e as OS vêm do caso e dá para corrigir — o endereço nasce da digitação do "+
      "GEOCALL. Processo, metragem e asfalto não existem no nosso banco: digite uma vez e "+
      "eles ficam guardados neste endereço para o próximo relatório.")}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",
      gap:9,marginBottom:8}}>
      {campo("Endereço","endereco")}
      {campo("Nº","numero")}
      {campo("Asfalto","asfalto","CBUQ")}
      {campo("Processo","processo")}
      {campo("Data","data_relatorio")}
      {campo("Metragem","metragem","4,00 x 4,00")}
    </div>
    <div style={{fontSize:10.5,color:C.textMuted,marginBottom:8}}>
      <b>O.S:</b> {osTexto||"—"} <span style={{color:C.textDim}}>
      (entram sozinhas, todas as OS marcadas deste endereço)</span>
    </div>
    <div style={{marginBottom:16}}/>
    {/* A marca do cabeçalho não aparece aqui porque não há o que
        configurar: ela vem junto com o site e é a mesma em todo
        relatório. (Bryan, 04/12/2026) */}
    {/* ── 2 ── */}
    {passo(2,"Fotos",
      "Clique numa foto para pôr no relatório. A lista da direita é a ORDEM DAS PÁGINAS do "+
      "PDF, uma foto por bloco. Cada uma leva uma faixa azul: LOCAL é o estado em que se "+
      "encontrou, DEPOIS é o serviço feito — clique na faixa para trocar.")}
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginBottom:16}}>
      <div>
        <div style={{fontSize:10.5,color:C.textDim,marginBottom:5}}>
          Fotos deste endereço ({fotos.length}) — as marcadas estão no relatório
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(74px,1fr))",
          gap:5,maxHeight:300,overflowY:"auto"}}>
          {fotos.map(f=>{
            const u=urls[f.caminho_min]||urls[f.caminho]; const m=marcada(f.id);
            return <button key={f.id} onClick={()=>alternar(f)} title={`${f.numero_os} · ${f.tse||""}`}
              style={{position:"relative",padding:0,cursor:"pointer",borderRadius:7,
                overflow:"hidden",aspectRatio:"3/4",background:C.cardAlt,
                border:m?`2px solid ${C.accent}`:`1px solid ${C.border}`,opacity:m?1:.72}}>
              {u&&<img src={u} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>}
              {m&&<span style={{position:"absolute",top:3,left:3,background:C.accent,color:"#fff",
                fontSize:9,fontWeight:700,borderRadius:4,padding:"1px 4px"}}>
                {escolhidas.findIndex(e=>e.foto_id===f.id)+1}</span>}
            </button>;
          })}
          {!fotos.length&&<div style={{fontSize:11,color:C.textDim,gridColumn:"1/-1"}}>
            Nenhuma foto neste endereço ainda.</div>}
        </div>
      </div>
      <div>
        <div style={{fontSize:10.5,color:C.textDim,marginBottom:5}}>
          No relatório, nesta ordem ({escolhidas.length})
        </div>
        <div style={{display:"grid",gap:5,maxHeight:300,overflowY:"auto"}}>
          {escolhidas.map((e,i)=>{
            const f=porId.get(e.foto_id); const u=f&&(urls[f.caminho_min]||urls[f.caminho]);
            return <div key={e.foto_id} style={{display:"flex",gap:7,alignItems:"center",
              background:C.cardAlt,border:`1px solid ${C.border}`,borderRadius:7,padding:4}}>
              <span style={{fontSize:10,color:C.textDim,width:16,textAlign:"right"}}>{i+1}</span>
              {u&&<img src={u} alt="" style={{width:34,height:44,objectFit:"cover",borderRadius:4}}/>}
              <button onClick={()=>trocarRotulo(i)} title="clique para trocar"
                style={{flex:1,cursor:"pointer",fontSize:10,fontWeight:700,letterSpacing:.6,
                  padding:"4px 6px",borderRadius:5,color:"#fff",border:"none",
                  /* A MESMA COR DA FAIXA DO PDF (#4c94d8, medida no
                     modelo): o botão aqui é a prévia dela. LOCAL fica
                     cinza só na tela, para separar o que já foi
                     marcado — no papel as duas faixas são azuis. */
                  background:e.rotulo==="LOCAL"?"#64748b":"#4c94d8"}}>{e.rotulo}</button>
              <div style={{display:"grid",gap:2}}>
                <button onClick={()=>mover(i,-1)} disabled={!i} style={bt0}>▲</button>
                <button onClick={()=>mover(i,1)} disabled={i===escolhidas.length-1} style={bt0}>▼</button>
              </div>
              <button onClick={()=>setEscolhidas(a=>a.filter(x=>x.foto_id!==e.foto_id))}
                style={{...bt0,color:C.red}}>✕</button>
            </div>;
          })}
          {!escolhidas.length&&<div style={{fontSize:11,color:C.textDim,padding:"10px 2px"}}>
            Nenhuma foto escolhida — clique nas da esquerda. A primeira entra como LOCAL.</div>}
        </div>
      </div>
    </div>

    {/* ── 3 ── */}
    {passo(3,"Nota do rodapé",
      "Aparece no pé de TODAS as páginas, como no modelo. Escolha um texto pronto e ajuste o "+
      "que precisar — as linhas de metragem e revestimento o PDF escreve sozinho, a partir do "+
      "cabeçalho, para a medida não ser digitada duas vezes.")}
    <div style={{display:"flex",gap:8,marginBottom:6,flexWrap:"wrap"}}>
      <select onChange={e=>{const m=inicial.modelos.find(x=>String(x.id)===e.target.value);
                            if(m) setNota(m.texto);}} defaultValue=""
        style={{padding:"6px 8px",borderRadius:7,fontSize:11.5,background:C.cardAlt,
          color:C.text,border:`1px solid ${C.border}`,maxWidth:"100%"}}>
        <option value="">usar um texto pronto…</option>
        {(inicial.modelos||[]).map(m=><option key={m.id} value={m.id}>{m.titulo}</option>)}
      </select>
      <button onClick={async()=>{
        const t=prompt("Nome deste modelo, para achar depois:");
        if(!t) return;
        try{ await salvarNotaModelo(sess?.access_token,t,nota,sess?.perfil?.nome);
             await onGravou?.(); setRecado("modelo guardado"); }
        catch(err){ setErro(String(err.message||err)); }
      }} style={{fontSize:11,padding:"5px 10px",borderRadius:7,cursor:"pointer",
        background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`}}>
        guardar este texto como modelo
      </button>
    </div>
    <textarea value={nota} onChange={e=>setNota(e.target.value)} rows={4}
      style={{width:"100%",padding:"8px 9px",borderRadius:7,fontSize:12,lineHeight:1.5,
        background:C.cardAlt,color:C.text,border:`1px solid ${C.border}`,resize:"vertical"}}/>
    <div style={{fontSize:10.5,color:C.textDim,marginTop:4,marginBottom:16}}>
      O PDF acrescenta embaixo: <b>Metragem executada: {cab.metragem||"—"}</b> e{" "}
      <b>Revestimento: {cab.asfalto||"—"}</b>
    </div>

    {erro&&<div style={{fontSize:11.5,color:C.red,marginBottom:9}}>{erro}</div>}
    {recado&&<div style={{fontSize:11.5,color:C.green,marginBottom:9}}>{recado}</div>}
    <div style={{display:"flex",gap:9,alignItems:"center",flexWrap:"wrap"}}>
      <button onClick={verPDF} style={{padding:"8px 15px",borderRadius:9,fontSize:12.5,
        fontWeight:700,cursor:"pointer",background:C.accent,color:"#fff",border:"none"}}>
        ver o PDF
      </button>
      <button onClick={gravar} disabled={salvando} style={{padding:"8px 14px",borderRadius:9,
        fontSize:12,cursor:salvando?"wait":"pointer",background:"transparent",color:C.textMuted,
        border:`1px solid ${C.border}`}}>{salvando?"guardando…":"guardar como está"}</button>
      <span style={{fontSize:10.5,color:C.textDim}}>
        O PDF abre numa aba nova com a janela de impressão — escolha “Salvar como PDF”.
      </span>
    </div>
  </div>;
}
const bt0={fontSize:9,lineHeight:1,padding:"2px 4px",borderRadius:4,cursor:"pointer",
  background:"transparent",color:"#94a3b8",border:"1px solid #1e293b"};

function LupaConvias({foto,urls,sess,onFechar,onApagou}){
  const [grande,setGrande]=useState(null);
  const [erro,setErro]=useState("");
  useEffect(()=>{let vivo=true;
    (async()=>{
      try{
        const m=await assinarConvias(sess.access_token,[foto.caminho]);
        if(vivo) setGrande(m[foto.caminho]||urls[foto.caminho_min]||null);
      }catch(e){ if(vivo) setErro(String(e.message||e)); }
    })();
    return()=>{vivo=false;};
  },[foto,sess,urls]);

  const rotulo={geocall:"do GEOCALL — passou pelo PDA, no campo",
                album:"do álbum do Google — alguém subiu à mão, pode ser de outro dia",
                manual:"subida aqui pelo site"}[foto.origem]||foto.origem;

  return <div onClick={onFechar} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.88)",
      zIndex:1200,display:"flex",alignItems:"center",justifyContent:"center",padding:18,
      flexDirection:"column",gap:10}}>
    {erro&&<div style={{color:C.amber,fontSize:13}}>{erro}</div>}
    {grande&&<img src={grande} alt="" onClick={e=>e.stopPropagation()}
      style={{maxWidth:"94vw",maxHeight:"80vh",objectFit:"contain",borderRadius:10}}/>}
    <div onClick={e=>e.stopPropagation()} style={{display:"flex",gap:14,alignItems:"center",
        flexWrap:"wrap",justifyContent:"center",fontSize:12,color:C.textMuted}}>
      <span>OS {foto.numero_os}</span>
      <span>{foto.arquivo}</span>
      {foto.tirada_em&&<span>{String(foto.tirada_em).slice(0,8)}</span>}
      <span style={{color:foto.origem==="geocall"?C.green:C.accent}}>{rotulo}</span>
      <span onClick={async()=>{
          if(!window.confirm("Apagar esta foto? O arquivo sai junto."))return;
          try{ await apagarFotoConvias(sess.access_token,foto); onApagou(); }
          catch(e){ setErro(String(e.message||e)); }}}
        style={{color:C.red,cursor:"pointer"}}>apagar</span>
      <span onClick={onFechar} style={{color:C.textDim,cursor:"pointer"}}>fechar</span>
    </div>
  </div>;
}
