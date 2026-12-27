/* ════════════════════════════════════════════════════════════
   Admin.jsx — a aba Admin: contas, caixinhas e convites.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import React, { useState, useCallback, useEffect } from "react";
import { SUPABASE_URL, authHeaders } from "../supabase.js";
import { fetch, FONTE_UI, C, PERMISSOES } from "../nucleo.jsx";
import { QuadroRobos } from "./Robos.jsx";


/* ── A ABA ADMIN ──────────────────────────────────────────
   "Preciso de um painel admin, principalmente para criar logins e
    nele poder selecionar qual login consegue enxergar o que."
   (Bryan, 04/12/2026)

   O LOGIN NASCE EM DOIS PASSOS, e não é capricho: criar usuário no
   Supabase exige a chave de SERVIÇO, que não pode estar dentro do
   site — o site roda no navegador de quem abrir a página. Então aqui
   se AUTORIZA um e-mail com as permissões já marcadas, e a pessoa
   entra pelo "primeiro acesso" e escolhe a própria senha. Ninguém da
   empresa precisa saber a senha de ninguém.

   Quem pode abrir esta aba é o banco que diz (`perfis.admin`), e as
   políticas de RLS é que deixam o admin ler e mudar a linha dos
   outros. Esconder a aba na tela não protegeria nada. */
/* A MOLDURA DO ADMIN. Ele abre por cima do site, pelo botão da
   lateral, e não como aba — ver a nota no rodapé da Sidebar.
   `AdminView` continua separada porque é ela que tem o conteúdo; a
   moldura só cuida de abrir, fechar e rolar. */
export function AdminPainel({sess,robos,onFechar}){
  React.useEffect(()=>{
    const esc=e=>{if(e.key==="Escape")onFechar();};
    window.addEventListener("keydown",esc);
    /* Trava a rolagem do site atrás: sem isto a roda do mouse rola a
       página de baixo quando o painel acaba. */
    const antes=document.body.style.overflow; document.body.style.overflow="hidden";
    return()=>{window.removeEventListener("keydown",esc);document.body.style.overflow=antes;};
  },[onFechar]);

  return <div onClick={onFechar} style={{position:"fixed",inset:0,zIndex:3200,
      background:"rgba(2,6,16,0.8)",backdropFilter:"blur(5px)",overflowY:"auto",
      padding:"28px 16px",fontFamily:FONTE_UI,color:C.text}}>
    <div onClick={e=>e.stopPropagation()} style={{maxWidth:1080,margin:"0 auto"}}>
      <div style={{display:"flex",alignItems:"baseline",gap:12,marginBottom:16,flexWrap:"wrap"}}>
        <div>
          <div style={{fontSize:17,fontWeight:800,letterSpacing:-.2}}>🔑 Admin</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:2}}>
            Quem entra e o que cada um enxerga</div>
        </div>
        <button onClick={onFechar} style={{marginLeft:"auto",padding:"7px 14px",borderRadius:9,
          fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,
          border:`1px solid ${C.border}`}}>fechar</button>
      </div>
      <AdminView sess={sess} robos={robos}/>
    </div>
  </div>;
}

function AdminView({sess,robos}){
  const [gente,setGente]=useState(null);
  const [convites,setConvites]=useState([]);
  const [erro,setErro]=useState(""); const [recado,setRecado]=useState("");
  const [salvando,setSalvando]=useState(null);
  const [novo,setNovo]=useState({email:"",nome:""});
  const [colunasFora,setColunasFora]=useState([]);
  /* O MAPA VEM MARCADO E NÃO DESMARCA NO CONVITE: toda conta nasce
     com ele (gatilho do sql/mapa_padrao.sql), então caixinha
     desmarcável aqui seria uma promessa que o banco não cumpre. É o
     Mapa que faz a conta ser "liberada" (`conta_liberada()`) e ler o
     Pendente e a reincidência. Para cortar alguém, é desmarcar tudo
     na lista de cima, depois de a conta existir. */
  const PERM_DO_CONVITE={pode_mapa:true};
  const [novoPerm,setNovoPerm]=useState(PERM_DO_CONVITE);

  const ler=useCallback(async()=>{
    setErro("");
    try{
      const h=authHeaders(sess?.access_token);
      const colsDe=lista=>"id,email,nome,criado_em,"+lista.map(p=>p.k).join(",");
      let [a,b]=await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/perfis?select=${colsDe(PERMISSOES)}&order=email.asc`,{headers:h}),
        fetch(`${SUPABASE_URL}/rest/v1/convite?select=*&order=criado_em.desc`,{headers:h}),
      ]);
      /* Coluna que não existe faz o PostgREST recusar a lista INTEIRA.
         Uma caixinha nova não pode derrubar o Admin de quem ainda não
         rodou o SQL dela: lê de novo só com as de sempre, e a caixinha
         some da tabela até a coluna existir. */
      /* UMA A UMA (14/12/2026): eram todas ou nenhuma, e com duas
         caixinhas opcionais isso escondia a Projeção de quem só não
         tinha rodado o SQL do Itinerário. Pergunta por cada coluna
         opcional sozinha (uma linha, barato) e tira só as que o banco
         não tem. */
      let fora=[];
      if(!a.ok&&PERMISSOES.some(p=>p.opcional)){
        const tem=await Promise.all(PERMISSOES.filter(p=>p.opcional).map(async p=>{
          const r=await fetch(`${SUPABASE_URL}/rest/v1/perfis?select=id,${p.k}&limit=1`,{headers:h}).catch(()=>null);
          return [p.k,!!r?.ok];
        }));
        fora=tem.filter(([,ok])=>!ok).map(([k])=>k);
        if(fora.length){
          const a2=await fetch(`${SUPABASE_URL}/rest/v1/perfis?select=${colsDe(PERMISSOES.filter(p=>!fora.includes(p.k)))}&order=email.asc`,{headers:h});
          if(a2.ok) a=a2; else fora=[];
        }
      }
      setColunasFora(fora);
      if(!a.ok) throw new Error("não consegui ler a lista — rode o sql/admin_acesso.sql");
      setGente(await a.json());
      setConvites(b.ok?await b.json():[]);
    }catch(e){ setErro(String(e.message||e)); setGente([]); }
  },[sess?.access_token]);
  useEffect(()=>{ler();},[ler]);

  async function mudar(pessoa,chave,valor){
    setSalvando(pessoa.id); setErro(""); setRecado("");
    /* Mostra a mudança antes de o banco responder, mas guarda o valor
       antigo: dando erro — e dá, no caso do último admin —, a
       caixinha volta sozinha em vez de ficar mentindo na tela. */
    const antes=pessoa[chave];
    setGente(g=>g.map(x=>x.id===pessoa.id?{...x,[chave]:valor}:x));
    try{
      const r=await fetch(`${SUPABASE_URL}/rest/v1/perfis?id=eq.${pessoa.id}`,
        {method:"PATCH",headers:{...authHeaders(sess?.access_token),"Content-Type":"application/json"},
         body:JSON.stringify({[chave]:valor})});
      if(!r.ok){
        const t=await r.text();
        throw new Error(/último admin/i.test(t)
          ? "Não dá para tirar o último admin — promova outra pessoa antes."
          : t.slice(0,180));
      }
      setRecado(`${pessoa.nome||pessoa.email}: ${chave} agora é ${valor?"sim":"não"}`);
    }catch(e){
      setGente(g=>g.map(x=>x.id===pessoa.id?{...x,[chave]:antes}:x));
      setErro(String(e.message||e));
    }
    setSalvando(null);
  }

  async function autorizar(){
    const email=novo.email.trim().toLowerCase();
    if(!email.includes("@")){ setErro("Digite um e-mail."); return; }
    setErro(""); setRecado("");
    try{
      const r=await fetch(`${SUPABASE_URL}/rest/v1/convite?on_conflict=email`,
        {method:"POST",headers:{...authHeaders(sess?.access_token),"Content-Type":"application/json",
          Prefer:"resolution=merge-duplicates"},
         body:JSON.stringify([{email,nome:novo.nome.trim()||null,...novoPerm,...PERM_DO_CONVITE,
           criado_por_nome:sess?.perfil?.nome||sess?.perfil?.email,usado_em:null}])});
      if(!r.ok) throw new Error((await r.text()).slice(0,180));
      setNovo({email:"",nome:""}); setNovoPerm(PERM_DO_CONVITE);
      setRecado(`${email} autorizado. Peça para a pessoa abrir o site e clicar em “primeiro acesso”.`);
      await ler();
    }catch(e){ setErro(String(e.message||e)); }
  }

  async function apagarConvite(email){
    try{
      await fetch(`${SUPABASE_URL}/rest/v1/convite?email=eq.${encodeURIComponent(email)}`,
        {method:"DELETE",headers:authHeaders(sess?.access_token)});
      await ler();
    }catch(e){ setErro(String(e.message||e)); }
  }

  const cx=(on,aoMudar,tit)=><input type="checkbox" checked={!!on} title={tit}
    onChange={e=>aoMudar(e.target.checked)} style={{cursor:"pointer",accentColor:C.accent}}/>;
  const pendentes=convites.filter(c=>!c.usado_em);
  const semConvite=(gente||[]).filter(p=>!PERMISSOES.some(x=>p[x.k]));
  const permTabela=PERMISSOES.filter(p=>!colunasFora.includes(p.k));
  const permConvite=PERMISSOES.filter(p=>!p.soConta);

  return <div>
    {erro&&<div style={{fontSize:12.5,color:C.red,background:C.redBg,border:`1px solid ${C.redBorder}`,
      borderRadius:9,padding:"9px 12px",marginBottom:12}}>{erro}</div>}
    {recado&&<div style={{fontSize:12.5,color:C.green,marginBottom:12}}>{recado}</div>}

    {robos&&<QuadroRobos est={robos}/>}

    {/* ── quem já entra ── */}
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
      padding:"14px 16px",marginBottom:16,overflowX:"auto"}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>Quem tem conta</div>
      <div style={{fontSize:11,color:C.textDim,marginBottom:11}}>
        Marque e desmarque à vontade — vale na hora, sem precisar avisar a pessoa.
        Quem está com tudo desmarcado consegue entrar mas não vê nada.
      </div>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:11.5,minWidth:720}}>
        <thead><tr style={{color:C.textDim,textAlign:"left"}}>
          <th style={{padding:"4px 8px 8px 0",fontWeight:600}}>pessoa</th>
          {permTabela.map(p=><th key={p.k} title={p.d}
            style={{padding:"4px 6px 8px",fontWeight:600,textAlign:"center",whiteSpace:"nowrap"}}>
            {p.t}</th>)}
        </tr></thead>
        <tbody>
          {(gente||[]).map(p=><tr key={p.id} style={{borderTop:`1px solid ${C.border}`,
            opacity:salvando===p.id?.55:1}}>
            <td style={{padding:"7px 8px 7px 0"}}>
              <div style={{color:C.text}}>{p.nome||"—"}</div>
              <div style={{color:C.textDim,fontSize:10.5}}>{p.email}</div>
            </td>
            {permTabela.map(x=><td key={x.k} data-perm={x.k} style={{textAlign:"center",padding:"7px 6px"}}>
              {cx(p[x.k],v=>mudar(p,x.k,v),`${x.t} — ${x.d}`)}</td>)}
          </tr>)}
          {gente&&!gente.length&&<tr><td colSpan={permTabela.length+1}
            style={{padding:"10px 0",color:C.textDim}}>Ninguém ainda.</td></tr>}
        </tbody>
      </table>
      {!!semConvite.length&&<div style={{fontSize:10.5,color:C.textDim,marginTop:9,lineHeight:1.45}}>
        {semConvite.length} conta(s) sem permissão nenhuma — entram e não veem dado nenhum.
        Conta nova já nasce com o Mapa; estas estão assim porque alguém desmarcou tudo
        (é como se corta um acesso) ou porque são de antes dessa regra.
      </div>}
    </div>

    {/* ── autorizar e-mail novo ── */}
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
      padding:"14px 16px",marginBottom:16}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>Autorizar um e-mail novo</div>
      <div style={{fontSize:11,color:C.textDim,marginBottom:11,lineHeight:1.5}}>
        Toda conta já vê o Pendente e o Mapa. Você marca aqui o que ela vai ver além disso; ela abre o site, clica em <b>primeiro acesso</b>,
        escolhe a própria senha e já entra com isso pronto. A senha é dela — você nunca a vê.
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
        <input placeholder="e-mail" value={novo.email} onChange={e=>setNovo(n=>({...n,email:e.target.value}))}
          style={{flex:"2 1 220px",padding:"7px 9px",borderRadius:7,fontSize:12,background:C.cardAlt,
            color:C.text,border:`1px solid ${C.border}`}}/>
        <input placeholder="nome (opcional)" value={novo.nome} onChange={e=>setNovo(n=>({...n,nome:e.target.value}))}
          style={{flex:"1 1 140px",padding:"7px 9px",borderRadius:7,fontSize:12,background:C.cardAlt,
            color:C.text,border:`1px solid ${C.border}`}}/>
      </div>
      <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:11}}>
        {permConvite.map(p=>p.k==="pode_mapa"
          ? <label key={p.k} title="Toda conta já nasce vendo o Pendente e o Mapa"
              style={{display:"flex",gap:5,alignItems:"center",fontSize:11.5,color:C.textDim}}>
              <input type="checkbox" checked readOnly disabled style={{accentColor:C.accent}}/> {p.t}
            </label>
          : <label key={p.k} title={p.d}
              style={{display:"flex",gap:5,alignItems:"center",fontSize:11.5,color:C.textMuted,cursor:"pointer"}}>
              {cx(novoPerm[p.k],v=>setNovoPerm(n=>({...n,[p.k]:v})))} {p.t}
            </label>)}
      </div>
      <button onClick={autorizar} disabled={!novo.email.includes("@")}
        style={{padding:"8px 15px",borderRadius:9,fontSize:12.5,fontWeight:700,
          cursor:novo.email.includes("@")?"pointer":"not-allowed",background:C.accent,color:"#fff",
          border:"none",opacity:novo.email.includes("@")?1:.5}}>autorizar</button>
    </div>

    {/* ── convites esperando ── */}
    {!!pendentes.length&&<div style={{background:C.card,border:`1px solid ${C.border}`,
      borderRadius:12,padding:"14px 16px"}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>
        Esperando o primeiro acesso ({pendentes.length})</div>
      <div style={{fontSize:11,color:C.textDim,marginBottom:10}}>
        Autorizados que ainda não criaram a senha. Somem desta lista sozinhos quando entrarem.
      </div>
      {pendentes.map(c=><div key={c.email} style={{display:"flex",gap:10,alignItems:"center",
        padding:"6px 0",borderTop:`1px solid ${C.border}`,fontSize:11.5,flexWrap:"wrap"}}>
        <span style={{color:C.text}}>{c.email}</span>
        <span style={{color:C.textDim}}>{c.nome||""}</span>
        <span style={{color:C.textDim,fontSize:10.5}}>
          {PERMISSOES.filter(p=>c[p.k]).map(p=>p.t).join(", ")||"sem permissão nenhuma"}</span>
        <button onClick={()=>apagarConvite(c.email)} style={{marginLeft:"auto",fontSize:10.5,
          padding:"3px 9px",borderRadius:6,cursor:"pointer",background:"transparent",
          color:C.textDim,border:`1px solid ${C.border}`}}>cancelar</button>
      </div>)}
    </div>}
  </div>;
}
