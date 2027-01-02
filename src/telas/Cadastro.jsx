/* ════════════════════════════════════════════════════════════
   Cadastro.jsx — a aba Cadastro de ligações.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useEffect } from "react";
import { SUPABASE_URL, authHeaders } from "../supabase.js";
import { fetch, lerTabela, FONTE_UI, C, tokenFresco } from "../nucleo.jsx";


/* ══════════════════════════════════════════════════════════
   CADASTRO — quem é o imóvel deste endereço, e os vizinhos

   Responde a pergunta que aparece quando o vazamento sai na rua: o
   RGI, o fornecimento e o hidrômetro do imóvel ao lado. Vem do
   pacote SignosMobile da Sabesp, 318 mil ligações do polo, na tabela
   `ligacao` (sql/ligacao.sql).

   RESTRITO DE VERDADE, não escondido. A tabela não tem policy para
   `anon`: a chave que vai no site não lê, nem pelo console. Só
   usuário logado com pode_cadastro. É uma permissão separada da
   Produção de propósito — liberar uma não libera a outra.
   ══════════════════════════════════════════════════════════ */

/* Tira acento e o tipo de logradouro. O GEOCALL escreve "AVENIDA
   GUARAPIRANGA", o cadastro da Sabesp escreve "AV GUARAPIRANGA", e
   os dois querem dizer a mesma rua. Comparar só o nome resolve. */
const TIPOS_LOGRADOURO=["RUA","AVENIDA","AV","TRAVESSA","PRACA","ALAMEDA","ESTRADA",
  "RODOVIA","VIELA","LARGO","R","TV","PC","AL","EST","ROD","CAMINHO","ESTR","VIA"];
function chaveRua(s){
  const base=String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"")
    .toUpperCase().replace(/[^A-Z0-9 ]/g," ").replace(/\s+/g," ").trim();
  const p=base.split(" ");
  while(p.length&&TIPOS_LOGRADOURO.includes(p[0])) p.shift();
  return p.join(" ");
}

/* LEITURA DO CADASTRO QUE NÃO MORRE NA PRIMEIRA DEMORA.

   Em 09/12/2026, às 10:50, a aba abriu com
   "Cadastro: 500 ... canceling statement due to statement timeout" e
   funcionou sozinha minutos depois. O banco corta qualquer consulta
   de conta logada que passe de 8 segundos; com ele ocupado (era a
   rodada do robô, e o Bryan tinha acabado de abrir todas as abas em
   seguida), a consulta mais pesada da tela estourou. Nada estava
   quebrado — e a tela dizia que estava, em inglês, com um JSON.

   Duas coisas saem disso. Uma demora passageira ganha UMA segunda
   chance, 2 segundos depois, antes de virar erro. E quando vira, a
   mensagem diz o fato em português: o banco demorou, tente de novo.
   "Robô que não sabe falhar" tem um irmão: tela que falha por um
   soluço e fala como se fosse defeito. */
const EH_DEMORA=txt=>/57014|statement timeout/i.test(String(txt||""));
async function lerCadastro(url,cab){
  // A segunda chance é do `fetch` do topo do arquivo (vale para todas
  // as abas desde 09/12/2026); aqui fica só a frase em português para
  // quando as DUAS tentativas demoraram.
  const r=await fetch(url,{headers:cab});
  if(r.ok||r.status===206) return r;
  const txt=await r.text();
  if(EH_DEMORA(txt))
    throw new Error("O banco demorou demais para responder agora. Tente de novo em um instante — não há nada quebrado.");
  const e=new Error("Cadastro: "+r.status+" "+txt.slice(0,140));
  e.status=r.status; e.corpo=txt;
  throw e;
}

/* A LISTA DE RUAS — de uma tabela pronta, não de uma conta refeita.

   A `v_ligacao_rua` agrupa a tabela de ligações INTEIRA. A lista tem
   ~5,7 mil ruas e vem em seis páginas: eram seis contagens completas
   da tabela a cada abertura da aba, para devolver um dado que só muda
   quando o cadastro da Sabesp é reimportado. Foi essa a consulta que
   estourou os 8 segundos.

   A `ligacao_rua` (sql/ligacao_rua_pronta.sql) é o resultado dessa
   conta guardado. Ler seis páginas dela não conta nada.

   O DESFAZER ESTÁ AQUI, não no banco: enquanto a tabela não existir —
   ou se alguém a apagar —, a leitura cai na view antiga sozinha, como
   sempre foi.

   E a lista fica em memória por 6 horas. O efeito que a busca depende
   do token da sessão, que é renovado de hora em hora: sem isto, a aba
   aberta refazia a leitura inteira a cada renovação. */
const CAMPOS_RUA="rua,rua_busca,rua_geocall,rua_geocall_busca,ligacoes,menor_numero,maior_numero";
let ruasCadastroCache=null;   // {lista, quando}
async function fetchRuasCadastro(sess){
  if(ruasCadastroCache&&Date.now()-ruasCadastroCache.quando<6*3600000) return ruasCadastroCache.lista;
  const cab=authHeaders(await tokenFresco(sess));
  /* As páginas saem JUNTAS (02/01/2027: eram cinco em fila, 1,6 s no
     banco de verdade). A segunda chance de quando o banco demora é a do
     `fetch` do núcleo, que o `lerTabela` usa. O erro sobe com o status e
     o corpo, porque é por eles que se sabe que a tabela pronta não existe. */
  const paginar=async caminho=>{
    const r=await lerTabela(SUPABASE_URL+caminho,{...cab});
    if(!r.ok){
      const txt=String(r.texto||"");
      if(EH_DEMORA(txt)) throw new Error("O banco demorou demais para responder agora. Tente de novo em um instante — não há nada quebrado.");
      const e=new Error("Cadastro: "+r.status+" "+txt.slice(0,140)); e.status=r.status; e.corpo=txt; throw e;
    }
    return r.linhas;
  };
  let lista;
  try{
    lista=await paginar(`/rest/v1/ligacao_rua?select=${CAMPOS_RUA}&order=rua.asc,id.asc`);
  }catch(e){
    // Tabela que não existe: 404 do PostgREST (PGRST205) ou 42P01 do
    // Postgres. Qualquer OUTRO erro é erro de verdade e sobe.
    const semTabela=e.status===404||/PGRST205|42P01/.test(e.corpo||"");
    if(!semTabela) throw e;
    // A ordem termina em colunas que tornam a linha única: `rua` sozinha
    // empata quando a mesma rua tem dois apelidos, e empate em consulta
    // paginada troca linha de página (regra do PostgREST no CLAUDE.md).
    lista=await paginar(`/rest/v1/v_ligacao_rua?select=${CAMPOS_RUA}`+
      `&order=rua.asc,rua_busca.asc,rua_geocall.asc,rua_geocall_busca.asc`);
  }
  ruasCadastroCache={lista,quando:Date.now()};
  return lista;
}

const CAMPOS_LIG="rgi,rua,imovel,complemento,setor,numero_sab,num_hidro,categoria,status,x,y";

/* Procura o número pedido e, se ele não existir, uma faixa em volta:
   o número da porta falta no cadastro com frequência, e cair em
   "não achei" quando o 1000 não existe mas o 998 existe seria
   desistir cedo demais. */
async function fetchEnderecoCadastro(sess,ruaBusca,numero){
  const cab=authHeaders(await tokenFresco(sess));
  // or= para achar tanto pelo nome do cadastro quanto pelo nosso
  const k=encodeURIComponent(ruaBusca);
  const q=`or=(rua_busca.eq.${k},rua_geocall_busca.eq.${k})&imovel=gte.${numero-30}&imovel=lte.${numero+30}`;
  const r=await lerCadastro(SUPABASE_URL+`/rest/v1/ligacao?${q}&select=${CAMPOS_LIG}&order=imovel.asc&limit=400`,cab);
  return r.json();
}

/* BUSCA PELO RGI — a porta de entrada que não erra.

   POR QUE ELA EXISTE. O nome da rua DESTA tabela não é dado original
   da Sabesp: foi deduzido pela posição, no voto do trecho de via mais
   próximo (ver o cabeçalho do sql/ligacao.sql). Ou seja, a busca por
   endereço depende justamente do campo mais frágil que ela tem — e
   "RUA DOIS" existe várias vezes no polo, então nem o nome certo
   resolve. O RGI é a CHAVE PRIMÁRIA: um por imóvel, sem grafia, sem
   repetição. E o Bryan sempre o tem, porque é o número que ele usa
   para abrir a OS no imóvel do vizinho. (Bryan, 30/11/2026)

   ACEITA COM E SEM O ZERO DA FRENTE. O RGI que ele digita tem dez
   dígitos e começa com zero — `0566413035`. Mas quem escreveu esta
   tabela foi a importação do CSV, e importador que trata a coluna
   como número engole o zero. Em vez de adivinhar qual das duas formas
   ficou gravada, pergunta pelas duas na mesma consulta: é chave
   primária, custa o mesmo, e erra zero. */
async function fetchLigacaoPorRgi(sess,rgi){
  const so=String(rgi).replace(/\D/g,"");
  if(!so) return null;
  const formas=[...new Set([so,so.replace(/^0+/,""),so.padStart(10,"0")])].filter(Boolean);
  const cab=authHeaders(await tokenFresco(sess));
  const q="or=("+formas.map(f=>`rgi.eq.${f}`).join(",")+")";
  const r=await lerCadastro(SUPABASE_URL+`/rest/v1/ligacao?${q}&select=${CAMPOS_LIG}&limit=5`,cab);
  const d=await r.json();
  return d?.[0]||null;
}

/* Vizinhos pela POSIÇÃO, não pelo número da porta. O número pula,
   repete e às vezes não existe; a coordenada do cavalete não mente.
   A caixa é quadrada e o filtro redondo vem depois, no navegador. */
async function fetchLigacoesPerto(sess,x,y,raio=45){
  const cab=authHeaders(await tokenFresco(sess));
  const q=`x=gte.${x-raio}&x=lte.${x+raio}&y=gte.${y-raio}&y=lte.${y+raio}`;
  const r=await lerCadastro(SUPABASE_URL+`/rest/v1/ligacao?${q}&select=${CAMPOS_LIG}&limit=600`,cab);
  return r.json();
}

/* QUANDO O CADASTRO NÃO CONHECE O NOME DA RUA.
   A Sabesp não tem "ESTRADA ECOTURISTICA DE PARELHEIROS" na camada de
   vias dela — e é a rua com mais serviço nosso. O que resolve é o
   NÚMERO DA PORTA: uma rua com OS no 6959, no 5350 e no 212 só pode
   ser o trecho que tem ligação nesses três números.

   Cada número vale pelo inverso de quantos trechos o têm. O 10 existe
   em quase toda rua e não decide nada; o 6959 existe em pouquíssimas e
   decide quase sozinho. Sem esse peso a conta erra: medido aqui, ela
   resolvia 85 ruas; com o peso, resolve o que importa e com folga.

   A raridade é calculada do próprio resultado da consulta, então não
   precisa de tabela auxiliar nenhuma. */
async function acharCodlogPorNumeros(sess,numeros){
  if(!numeros.length) return null;
  const cab=authHeaders(await tokenFresco(sess));
  const lista=numeros.slice(0,40).join(",");
  const r=await fetch(SUPABASE_URL+`/rest/v1/ligacao?imovel=in.(${lista})&select=codlog,imovel,rua&limit=4000`,{headers:cab});
  if(!r.ok) return null;
  const linhas=await r.json();
  if(!linhas?.length) return null;

  const codsDoNumero=new Map();     // número -> conjunto de codlogs
  const nomeDoCod=new Map();
  for(const l of linhas){
    const c=String(l.codlog||"").trim(); if(!c) continue;
    if(!codsDoNumero.has(l.imovel)) codsDoNumero.set(l.imovel,new Set());
    codsDoNumero.get(l.imovel).add(c);
    if(l.rua) nomeDoCod.set(c,l.rua);
  }
  const nCods=new Set([...codsDoNumero.values()].flatMap(s=>[...s])).size||1;
  const voto=new Map(); let totalPeso=0;
  for(const [,cods] of codsDoNumero){
    const peso=Math.log(1+nCods/cods.size);
    totalPeso+=peso;
    for(const c of cods) voto.set(c,(voto.get(c)||0)+peso);
  }
  const ord=[...voto.entries()].sort((a,b)=>b[1]-a[1]);
  if(!ord.length||!totalPeso) return null;
  const [cod,v]=ord[0];
  const segundo=ord[1]?.[1]||0;
  // mesma régua do sql/ligacao_apelidos.sql: cobre metade do peso e
  // ganha do segundo com folga. Sem isso ela chuta, e chutar aqui
  // significa mostrar a rua errada com cara de certeza.
  if(v/totalPeso<0.5||(segundo&&v/segundo<1.3)) return null;
  return {codlog:cod,ruaCadastro:nomeDoCod.get(cod)||null,confianca:v/totalPeso};
}

async function fetchPorCodlog(sess,codlog,numero){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+`/rest/v1/ligacao?codlog=eq.${encodeURIComponent(codlog)}`
    +`&imovel=gte.${numero-60}&imovel=lte.${numero+60}&select=${CAMPOS_LIG}&order=imovel.asc&limit=400`,{headers:cab});
  if(!r.ok) return [];
  return r.json();
}

/* A direção da rua sai da NUVEM de pontos, não do vizinho mais
   próximo: em vila, o vizinho mais próximo está a 1 m e a direção
   vira ruído. Isto é o eixo principal da nuvem — a mesma conta de
   uma regressão, resolvida de uma vez. */
function eixoDaRua(pontos,cx,cy){
  let sxx=0,sxy=0,syy=0;
  pontos.forEach(p=>{const a=p.x-cx,b=p.y-cy;sxx+=a*a;sxy+=a*b;syy+=b*b;});
  const th=0.5*Math.atan2(2*sxy,sxx-syy);
  return [Math.cos(th),Math.sin(th)];
}

const LARGURA_CALCADA=7;   // metros até o eixo: além disso, é o outro lado

function arrumarVizinhos(alvo,todas){
  const outras=todas.filter(l=>l.rgi!==alvo.rgi);
  if(!outras.length) return {esq:[],dir:[],frente:[],mesmoNumero:[],todas:[]};
  const [ux,uy]=eixoDaRua(outras,alvo.x,alvo.y);
  const com=outras.map(l=>{
    const a=l.x-alvo.x,b=l.y-alvo.y;
    return {...l,
      ao:a*ux+b*uy,            // ao longo da rua
      tr:a*(-uy)+b*ux,         // atravessando a rua
      dist:Math.hypot(a,b)};
  }).filter(l=>l.dist<=45).sort((a,b)=>a.dist-b.dist);

  const mesmoLado=com.filter(l=>Math.abs(l.tr)<=LARGURA_CALCADA);
  return {
    esq:    mesmoLado.filter(l=>l.ao<0).sort((a,b)=>b.ao-a.ao),
    dir:    mesmoLado.filter(l=>l.ao>0).sort((a,b)=>a.ao-b.ao),
    frente: com.filter(l=>Math.abs(l.tr)>LARGURA_CALCADA).sort((a,b)=>Math.abs(a.ao)-Math.abs(b.ao)),
    mesmoNumero: com.filter(l=>l.imovel===alvo.imovel),
    todas: com,
  };
}

/* ── O desenho ──
   Uma casa por posição. O cavalete fica do lado de fora porque é
   onde ele fica na rua, e é o ponto que a base realmente guarda. */
function Casa({cor,espelhada,grande}){
  const t=grande?3:2.5, w=grande?170:150, h=grande?112:104;
  const s=grande?1.12:1;
  const g=cor;
  return <svg viewBox={`0 0 ${w} ${h}`} style={{display:"block",width:"100%",height:"auto",
    transform:espelhada?"scaleX(-1)":"none"}} aria-hidden="true">
    <path d={`M8 14 L${w-8} 14`} stroke={C.border} strokeWidth="5" strokeLinecap="round"/>
    <path d={`M${w-20} 14 L${w-20} ${30+4*s}`} stroke={g} strokeWidth={t} strokeLinecap="round"/>
    <rect x={w-27} y={29+4*s} width={14} height={12} rx="2.5" fill={C.cardAlt} stroke={g} strokeWidth={t-0.3}/>
    <circle cx={w-20} cy={35+4*s} r="2.3" fill={g}/>
    <path d={`M${0.12*w} ${0.56*h} L${w/2} ${0.26*h} L${0.88*w} ${0.56*h}`} fill="none"
      stroke={g} strokeWidth={t+1} strokeLinejoin="round" strokeLinecap="round"/>
    <path d={`M${0.18*w} ${0.56*h} L${0.82*w} ${0.56*h} L${0.82*w} ${0.885*h} L${0.18*w} ${0.885*h} Z`}
      fill={grande?"rgba(59,130,246,0.1)":"#161f31"} stroke={g} strokeWidth={t} strokeLinejoin="round"/>
    <rect x={0.30*w} y={0.635*h} width={0.145*w} height={0.165*h} rx="2.5" fill={C.cardAlt} stroke={g} strokeWidth={t-0.3}/>
    <path d={`M${0.575*w} ${0.885*h} L${0.575*w} ${0.615*h} L${0.70*w} ${0.615*h} L${0.70*w} ${0.885*h}`}
      fill={C.cardAlt} stroke={g} strokeWidth={t-0.3} strokeLinejoin="round"/>
    <circle cx={0.60*w} cy={0.76*h} r="1.8" fill={g}/>
  </svg>;
}

function FichaLigacao({l,rotulo,destaque,extra,dist}){
  const cor=destaque?C.accent:C.textDim;
  return <div style={{width:destaque?190:168,flex:"0 0 auto",maxWidth:"100%"}}>
    <div style={{fontSize:10,letterSpacing:"0.12em",textTransform:"uppercase",fontWeight:700,
      color:destaque?C.accent:C.textDim,marginBottom:6,textAlign:"center"}}>{rotulo}</div>
    <Casa cor={destaque?C.accent:"#475569"} espelhada={extra?.espelhada} grande={destaque}/>
    <div style={{marginTop:8,background:destaque?"rgba(59,130,246,0.07)":C.cardAlt,
      border:`1px solid ${destaque?"rgba(59,130,246,0.45)":C.border}`,borderRadius:10,padding:"9px 11px"}}>
      <div style={{fontSize:17,fontWeight:700,fontFamily:FONTE_UI,letterSpacing:"-0.02em",
        color:destaque?C.accent:C.text}}>
        {l.imovel??"—"}{l.complemento?<span style={{fontSize:10.5,color:C.textDim,fontWeight:600,marginLeft:5}}>{l.complemento}</span>:null}
      </div>
      {[["RGI",l.rgi],["Hidrômetro",l.num_hidro||"sem hidrômetro"],["Setor",l.setor]].map(([k,v])=>
        <div key={k} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,marginTop:5,alignItems:"baseline"}}>
          <span style={{color:C.textDim,flex:"0 0 auto"}}>{k}</span>
          <b style={{fontFamily:FONTE_UI,fontWeight:500,fontSize:11,minWidth:0,overflow:"hidden",
            textOverflow:"ellipsis",whiteSpace:"nowrap",color:destaque?C.text:C.textMuted}}>{v??"—"}</b>
        </div>)}
      {destaque&&<div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,marginTop:5,alignItems:"baseline"}}>
        <span style={{color:C.textDim}}>Fornecimento</span>
        <b title={l.numero_sab} style={{fontFamily:FONTE_UI,fontWeight:500,fontSize:11,minWidth:0,
          overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:C.text}}>{l.numero_sab}</b>
      </div>}
      {extra?.mais>0&&<div style={{fontSize:10.5,color:C.amber,marginTop:6,fontWeight:600}}>
        +{extra.mais} ligação{extra.mais>1?"ões":""} no mesmo número</div>}
      <div style={{fontSize:10,color:C.textDim,marginTop:7,paddingTop:6,borderTop:`1px solid ${C.border}`}}>
        {dist}
      </div>
    </div>
  </div>;
}

export function CadastroView({sess,rawRows}){
  const [ruas,setRuas]=useState(null);
  const [rua,setRua]=useState("");
  const [numero,setNumero]=useState("");
  const [rgi,setRgi]=useState("");
  const [sug,setSug]=useState([]);
  const [res,setRes]=useState(null);
  const [busy,setBusy]=useState(false);
  const [erro,setErro]=useState("");

  // A lista de ruas vem inteira uma vez (~5,7 mil) e fica em memória:
  // é ela que resolve a grafia. Você escolhe o nome que existe no
  // cadastro em vez de adivinhar como a Sabesp escreveu.
  useEffect(()=>{let vivo=true;
    (async()=>{try{const r=await fetchRuasCadastro(sess);if(vivo)setRuas(r);}
      catch(e){if(vivo)setErro(String(e.message||e));}})();
    return()=>{vivo=false;};
  },[sess.access_token]);

  useEffect(()=>{
    if(!ruas||rua.trim().length<3){setSug([]);return;}
    const k=chaveRua(rua);
    if(!k){setSug([]);return;}
    const comeca=[],contem=[];
    for(const r of ruas){
      // procura pelos DOIS nomes: o do cadastro da Sabesp e o que a
      // gente usa. Quem digita "ECOTURISTICA" não tem como saber que
      // na Sabesp aquilo se chama outra coisa.
      const chaves=[r.rua_busca||"",r.rua_geocall_busca||""].filter(Boolean);
      if(chaves.some(c=>c===k)){comeca.unshift(r);continue;}
      if(chaves.some(c=>c.startsWith(k))) comeca.push(r);
      else if(chaves.some(c=>c.includes(k))) contem.push(r);
      if(comeca.length>=8) break;
    }
    setSug([...comeca,...contem].slice(0,8));
  },[rua,ruas]);

  /* O RGI MANDA, quando está preenchido. É o caminho mais curto e o
     que não erra, então não faz sentido exigir que ele apague a rua
     antes. A exceção é o clique na lista de sugestões, que passa o
     nome da rua: ali a pessoa escolheu o endereço de propósito. */
  const buscarPorRgi=async()=>{
    const so=String(rgi).replace(/\D/g,"");
    if(!so){setErro("Digite o RGI.");return;}
    setBusy(true);setErro("");setRes(null);setSug([]);
    try{
      const alvo=await fetchLigacaoPorRgi(sess,so);
      if(!alvo){
        setErro(`Não achei o RGI ${so} no cadastro. Confira os dígitos — `
          +`o zero da frente não faz diferença aqui, procuro com e sem ele.`);
        setBusy(false);return;
      }
      const perto=await fetchLigacoesPerto(sess,alvo.x,alvo.y,45);
      setRes({alvo,rua:alvo.rua||"(rua sem nome no cadastro)",pedido:alvo.imovel,
        viaCarteira:null,viaRgi:alvo.rgi,...arrumarVizinhos(alvo,perto)});
    }catch(e){setErro(String(e.message||e));}
    setBusy(false);
  };

  const buscar=async(nomeRua)=>{
    if(nomeRua==null&&String(rgi).replace(/\D/g,"")) return buscarPorRgi();
    const alvoRua=nomeRua??rua;
    const n=parseInt(String(numero).replace(/\D/g,""),10);
    if(!alvoRua||!Number.isFinite(n)){setErro("Preencha a rua e o número.");return;}
    setBusy(true);setErro("");setRes(null);setSug([]);
    try{
      let lista=await fetchEnderecoCadastro(sess,chaveRua(alvoRua),n);
      let viaCarteira=null;
      /* O cadastro da Sabesp não conhece todos os nomes que a gente
         usa. Quando o nome não acha nada, a carteira resolve: as OS
         dessa rua têm os números das portas, e são eles que apontam o
         trecho certo. */
      if(!lista.length&&rawRows?.length){
        const k=chaveRua(alvoRua);
        const nums=[...new Set(rawRows
          .filter(r=>chaveRua(r["Endereço"])===k)
          .map(r=>parseInt(String(r["Número"]||"").replace(/\D/g,""),10))
          .filter(v=>Number.isFinite(v)&&v>0))];
        if(nums.length>=2){
          const achado=await acharCodlogPorNumeros(sess,[n,...nums]);
          if(achado){
            lista=await fetchPorCodlog(sess,achado.codlog,n);
            viaCarteira=achado;
          }
        }
      }
      if(!lista.length){
        setErro(`Não achei nada perto do ${n} nessa rua. Confira o nome na lista que aparece ao digitar — `
          +`o cadastro da Sabesp às vezes usa outro nome, e a lista mostra os dois.`);
        setBusy(false);return;
      }
      // o mais perto do número pedido; empate fica com a primeira
      let alvo=lista[0];
      for(const l of lista) if(Math.abs((l.imovel??1e9)-n)<Math.abs((alvo.imovel??1e9)-n)) alvo=l;
      const perto=await fetchLigacoesPerto(sess,alvo.x,alvo.y,45);
      setRes({alvo,rua:alvoRua,pedido:n,viaCarteira,...arrumarVizinhos(alvo,perto)});
    }catch(e){setErro(String(e.message||e));}
    setBusy(false);
  };

  const inp={flex:"1 1 240px",minWidth:0,padding:"9px 13px",borderRadius:9,fontSize:13,
    border:`1px solid ${C.border}`,background:C.bg,color:C.text,outline:"none",fontFamily:FONTE_UI};

  const esq=res?.esq?.[0], dir=res?.dir?.[0], frente=res?.frente?.[0];
  const noMesmoNumero=(l)=>res?res.todas.filter(o=>o.imovel===l.imovel&&o.rgi!==l.rgi).length:0;

  return <div style={{animation:"fadeIn 0.35s ease"}}>

    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap",
      padding:"10px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:"rgba(139,92,246,0.1)",
          color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.25)",fontWeight:700}}>🔒 restrito</span>
        <span style={{fontSize:12,color:C.textDim}}>{sess.perfil?.nome||sess.perfil?.email}</span>
      </div>
      {ruas&&<span style={{fontSize:11,color:C.textDim}}>{ruas.length.toLocaleString("pt-BR")} ruas no cadastro</span>}
    </div>

    <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"14px 16px",marginBottom:14,position:"relative"}}>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
        <input style={inp} value={rua} placeholder="rua — comece a digitar e escolha da lista"
          onChange={e=>setRua(e.target.value)} onKeyDown={e=>e.key==="Enter"&&buscar()}/>
        <input style={{...inp,flex:"0 0 92px"}} value={numero} placeholder="nº" inputMode="numeric"
          onChange={e=>setNumero(e.target.value)} onKeyDown={e=>e.key==="Enter"&&buscar()}/>
        <input style={{...inp,flex:"0 0 150px",
            borderColor:rgi.trim()?"rgba(59,130,246,0.45)":C.border}}
          value={rgi} placeholder="RGI" inputMode="numeric"
          onChange={e=>setRgi(e.target.value)} onKeyDown={e=>e.key==="Enter"&&buscarPorRgi()}/>
        <button onClick={()=>buscar()} disabled={busy||(!ruas&&!rgi.trim())}
          style={{padding:"9px 20px",borderRadius:9,fontSize:12.5,fontWeight:700,cursor:busy?"wait":"pointer",
            border:"1px solid rgba(59,130,246,0.4)",background:C.accentBg,color:C.accent,
            opacity:(ruas||rgi.trim())?1:0.5}}>
          {busy?"Procurando…":"Buscar"}
        </button>
      </div>
      <div style={{fontSize:11,color:rgi.trim()?C.accent:C.textDim,marginTop:8}}>
        {rgi.trim()
          ? "Com o RGI preenchido, a busca vai direto no imóvel e ignora a rua e o número."
          : "Tem o RGI do imóvel? Digite só ele — não depende do nome da rua."}
      </div>
      {!ruas&&!erro&&!rgi.trim()&&<div style={{fontSize:11,color:C.textDim,marginTop:4}}>carregando a lista de ruas…</div>}
      {sug.length>0&&<div style={{position:"absolute",left:16,right:16,top:"100%",marginTop:-6,zIndex:50,
        background:C.card,border:`1px solid ${C.border}`,borderRadius:10,overflow:"hidden",
        boxShadow:"0 18px 40px rgba(2,6,16,0.6)"}}>
        {sug.map(s=>
          <div key={s.rua} onClick={()=>{const n=s.rua_geocall||s.rua;setRua(n);setSug([]);buscar(n);}}
            style={{padding:"9px 13px",cursor:"pointer",borderBottom:`1px solid ${C.border}`,
              display:"flex",justifyContent:"space-between",gap:10,alignItems:"baseline"}}
            onMouseEnter={e=>e.currentTarget.style.background=C.rowHover}
            onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
            <span style={{fontSize:12.5,color:C.text,minWidth:0}}>
              {s.rua_geocall||s.rua}
              {s.rua_geocall&&<span style={{fontSize:10.5,color:C.textDim,marginLeft:7}}>no cadastro: {s.rua}</span>}
            </span>
            <span style={{fontSize:10.5,color:C.textDim,whiteSpace:"nowrap"}}>
              nº {s.menor_numero}–{s.maior_numero} · {s.ligacoes} lig.
            </span>
          </div>)}
      </div>}
    </div>

    {erro&&<div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,
      padding:"12px 16px",marginBottom:14,fontSize:12.5,color:C.red,lineHeight:1.5}}>
      {erro}
      {erro.includes("401")||erro.includes("permission")?
        <div style={{color:C.textMuted,marginTop:6}}>Falta rodar <code>sql/ligacao.sql</code> ou marcar <code>pode_cadastro = true</code> no seu perfil.</div>:null}
    </div>}

    {res&&<>
      <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden",marginBottom:14}}>
        <div style={{padding:"11px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",
          justifyContent:"space-between",gap:10,flexWrap:"wrap",alignItems:"baseline"}}>
          <span style={{fontSize:13,fontWeight:700}}>
            {res.rua}
            {/* ENTROU PELO RGI: o endereço é a RESPOSTA, não a pergunta.
                É para isso que ele serve — "qual das RUA DOIS é essa"
                se responde aqui, com o número e o setor ao lado. */}
            {res.viaRgi&&<>
              <span style={{color:C.accent}}>, nº {res.alvo.imovel??"—"}</span>
              {res.alvo.setor!=null&&<span style={{fontSize:11,fontWeight:400,color:C.textDim,marginLeft:8}}>
                setor {res.alvo.setor}
              </span>}
            </>}
            {res.alvo.rua&&chaveRua(res.alvo.rua)!==chaveRua(res.rua)&&
              <span style={{fontSize:11,fontWeight:400,color:C.amber,marginLeft:8}}>
                no cadastro da Sabesp: {res.alvo.rua}
              </span>}
          </span>
          <span style={{fontSize:11,color:C.textDim}}>
            {res.viaRgi?`achado pelo RGI ${res.viaRgi} · `:""}
            {res.alvo.imovel!==res.pedido?`o ${res.pedido} não existe no cadastro — mostrando o ${res.alvo.imovel}, o mais próximo · `:""}
            {res.todas.length} ligações num raio de 45 m
          </span>
        </div>

        <div style={{padding:"18px 16px 6px"}}>
          {frente&&<div style={{display:"flex",gap:14,justifyContent:"center",flexWrap:"wrap"}}>
            <FichaLigacao l={frente} rotulo="Em frente" dist={`${frente.dist.toFixed(1)} m · do outro lado da rua`}
              extra={{mais:noMesmoNumero(frente)}}/>
          </div>}

          <div style={{position:"relative",height:56,margin:"14px 0",borderRadius:4,
            background:`repeating-linear-gradient(90deg,#151c2b 0 44px,#172032 44px 46px)`,
            borderTop:`3px solid #1b2437`,borderBottom:`3px solid #1b2437`}}>
            <div style={{position:"absolute",left:0,right:0,top:"50%",height:2,transform:"translateY(-50%)",
              background:"repeating-linear-gradient(90deg,rgba(245,158,11,0.55) 0 26px,transparent 26px 50px)"}}/>
            <div style={{position:"absolute",left:"50%",top:"50%",transform:"translate(-50%,-50%)",
              background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:"3px 11px",
              fontSize:10.5,letterSpacing:"0.09em",fontWeight:700,color:C.textMuted,whiteSpace:"nowrap",
              maxWidth:"92%",overflow:"hidden",textOverflow:"ellipsis"}}>
              {res.alvo.rua||res.rua}
            </div>
          </div>

          <div style={{display:"flex",gap:14,justifyContent:"center",alignItems:"flex-start",flexWrap:"wrap"}}>
            {esq&&<FichaLigacao l={esq} rotulo="Vizinho ◀" dist={`${esq.dist.toFixed(1)} m à esquerda`}
              extra={{mais:noMesmoNumero(esq)}}/>}
            <FichaLigacao l={res.alvo} rotulo="◆ Endereço procurado" destaque
              dist={`${res.alvo.categoria||"—"}${res.alvo.status?` · status ${res.alvo.status}`:""}`}
              extra={{mais:res.mesmoNumero.length}}/>
            {dir&&<FichaLigacao l={dir} rotulo="▶ Vizinho" dist={`${dir.dist.toFixed(1)} m à direita`}
              extra={{mais:noMesmoNumero(dir),espelhada:true}}/>}
          </div>

          {!esq&&!dir&&!frente&&<div style={{textAlign:"center",padding:"20px 0",fontSize:12.5,color:C.textDim}}>
            Nenhuma outra ligação a até 45 m. Imóvel isolado, ou ponta de rua.
          </div>}
        </div>
      </div>

      <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
        <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,fontSize:12,fontWeight:800}}>
          Todas as ligações a até 45 m ({res.todas.length})
        </div>
        <div style={{overflowX:"auto",maxHeight:420,overflowY:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:11.5}}>
            <thead><tr>{["Nº","Compl.","RGI","Fornecimento","Hidrômetro","Categoria","St","Distância","Posição"].map(h=>
              <th key={h} style={{position:"sticky",top:0,background:C.headerBg,textAlign:"left",fontSize:10,
                letterSpacing:"0.08em",textTransform:"uppercase",color:C.textDim,fontWeight:700,
                padding:"8px 10px",whiteSpace:"nowrap",borderBottom:`1px solid ${C.border}`}}>{h}</th>)}</tr></thead>
            <tbody>
              {[{...res.alvo,dist:0,ao:0,tr:0,_alvo:true},...res.todas].map((l,i)=>{
                const pos=l._alvo?"procurado":Math.abs(l.tr)>LARGURA_CALCADA?"em frente":l.ao<0?"esquerda":"direita";
                return <tr key={l.rgi} style={{background:i%2?"rgba(15,23,42,0.35)":"transparent"}}>
                  <td style={{padding:"6px 10px",fontWeight:700,color:l._alvo?C.accent:C.text,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.imovel??"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.complemento||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textMuted,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.rgi}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.numero_sab}</td>
                  <td style={{padding:"6px 10px",color:C.textMuted,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.num_hidro||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.categoria||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.status||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l._alvo?"—":l.dist.toFixed(1)+" m"}</td>
                  <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>
                    <span style={{fontSize:10,fontWeight:700,padding:"1px 7px",borderRadius:5,
                      ...(l._alvo?{background:C.accentBg,color:C.accent,border:"1px solid rgba(59,130,246,0.25)"}
                                :{color:C.textDim})}}>{pos}</span>
                  </td>
                </tr>;})}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{marginTop:12,fontSize:11,color:C.textDim,lineHeight:1.6}}>
        Lado e frente são calculados pela posição do cavalete, não pelo número da porta — o número pula,
        repete e às vezes não existe. O nome da rua foi deduzido da posição de cada ligação e pode errar;
        a vizinhança, não, porque ela não depende do nome.
      </div>
    </>}

    {!res&&!erro&&ruas&&<div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,
      padding:"44px 24px",textAlign:"center",color:C.textDim,fontSize:13,lineHeight:1.7}}>
      Digite a rua e o número.<br/>
      <span style={{fontSize:12}}>Sai o RGI, o fornecimento e o hidrômetro do imóvel e dos vizinhos dos lados e da frente.</span>
    </div>}
  </div>;
}
