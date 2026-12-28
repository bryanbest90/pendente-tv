/* ════════════════════════════════════════════════════════════
   Login.jsx — a tela de entrar e de criar conta.
   O que é usado por mais de uma tela mora no src/nucleo.jsx.
   ════════════════════════════════════════════════════════════ */
import { useState, useEffect } from "react";
import { validarCadastro, entrarComSenha, criarConta as criarContaNoBanco, reenviarConfirmacao, confirmarCodigo, confirmarPeloLink } from "../conta.js";
import { FONTE_UI, FONTE_NUM, C, fetchPerfil } from "../nucleo.jsx";


/* A TELA DE LOGIN É A PRIMEIRA PÁGINA, e o site inteiro fica atrás
   dela. Antes a Pendente era aberta a quem chegasse e o login existia
   só para as abas restritas.
     (Bryan, 04/12/2026: "a primeira página tem que ser um painel de
      login, e depois que a pessoa digitar, daí sim libera o
      pendente-tv")
   Sem `onClose`, ela não fecha: não há para onde voltar. */
export function LoginModal({onClose,onOk,avisoInicial,confirmarHash}){
  const [email,setEmail]=useState("");
  const [senha,setSenha]=useState("");
  const [nome,setNome]=useState("");
  const [senha2,setSenha2]=useState("");
  const [erro,setErro]=useState("");
  const [busy,setBusy]=useState(false);
  const [criando,setCriando]=useState(false);   // modo criar conta
  const [foco,setFoco]=useState("");            // qual campo está em foco, para o anel
  const [aviso,setAviso]=useState(avisoInicial||"");
  /* ESPERANDO A CONFIRMAÇÃO DO E-MAIL (27/12/2026). Guarda o e-mail
     que está esperando; a tela troca para "confira o seu e-mail", com
     o reenviar e o campo do código. Só acontece com a confirmação
     LIGADA no Supabase — desligada, a conta entra direto como antes. */
  /* VEIO PELO BOTÃO DO E-MAIL (28/12/2026): a tela pede UM clique para
     confirmar. Não confirma sozinha ao abrir — o filtro de e-mail de
     empresa abre todo link que chega, e confirmaria a conta de quem
     nunca leu o e-mail. */
  const [pedido,setPedido]=useState(confirmarHash||"");
  const confirmarAgora=async()=>{
    if(busy||!pedido)return;
    setErro("");setAviso("");setBusy(true);
    try{ await concluir(await confirmarPeloLink(pedido)); }
    catch(e){
      setPedido("");setCriando(false);
      setErro(e.codigo==="otp_expired"
        ?"Este link não vale mais: já foi usado, venceu, ou você pediu outro e-mail depois dele. Se a conta já foi confirmada, é só entrar com o e-mail e a senha."
        :e.message);
    }
    setBusy(false);
  };
  const [esperando,setEsperando]=useState("");
  const [codigo,setCodigo]=useState("");
  const [reenviadoEm,setReenviadoEm]=useState(0);
  const [agoraSeg,setAgoraSeg]=useState(0);
  useEffect(()=>{ if(!esperando) return; const id=setInterval(()=>setAgoraSeg(Date.now()),1000); return ()=>clearInterval(id); },[esperando]);
  const faltaReenviar=Math.max(0,60-Math.floor(((agoraSeg||Date.now())-reenviadoEm)/1000));
  const aquiMesmo=()=>{try{return window.location.origin+window.location.pathname;}catch{return undefined;}};

  const concluir=async sessao=>{
    const perfil=await fetchPerfil(sessao.access_token);
    if(!perfil) throw new Error("A conta existe, mas o perfil dela não apareceu no banco. Avise quem administra o sistema.");
    onOk({access_token:sessao.access_token,refresh_token:sessao.refresh_token,expires_at:sessao.expires_at,perfil});
  };

  const criarConta=async()=>{
    if(busy)return;
    setErro("");setAviso("");
    const falta=validarCadastro({nome,email,senha,senha2});
    if(falta){setErro(falta);return;}
    setBusy(true);
    try{
      const r=await criarContaNoBanco({nome,email,senha,voltarPara:aquiMesmo()});
      if(r.confirmar){ setEsperando(r.email); setReenviadoEm(Date.now()); setCodigo(""); }
      else await concluir(r.sessao);
    }catch(e){setErro(e.message);}
    setBusy(false);
  };

  const entrar=async()=>{
    if(busy)return;
    setErro("");setBusy(true);
    try{
      /* NÃO EXIGE PERMISSÃO NENHUMA PARA ENTRAR: quem tem conta vê a
         Pendente; as outras abas dependem do que estiver marcado.
         (Bryan, 04/12/2026) */
      await concluir(await entrarComSenha(email,senha));
    }catch(e){
      // conta criada e ainda não confirmada: leva para a tela de confirmar, em vez de só dizer não
      if(e.codigo==="email_not_confirmed"){ setEsperando(email.trim().toLowerCase()); setCodigo(""); setAviso(""); }
      else setErro(e.message);
    }
    setBusy(false);
  };

  const reenviar=async()=>{
    if(busy||faltaReenviar>0)return;
    setErro("");setAviso("");setBusy(true);
    try{
      if(await entrarSeJaConfirmou()){ setBusy(false); return; }
      await reenviarConfirmacao(esperando,aquiMesmo()); setReenviadoEm(Date.now());
      setAviso("E-mail enviado de novo. Pode levar alguns minutos. Só vale o código do e-mail mais recente — os anteriores deixam de funcionar.");
    }
    catch(e){setErro(e.message);}
    setBusy(false);
  };
  /* A CONTA PODE JÁ ESTAR CONFIRMADA SEM A PESSOA TER FEITO NADA
     (Bryan, 27/12/2026, no e-mail corporativo: o código veio "vencido" e
     os reenvios nunca chegaram). Filtro de e-mail de empresa abre o link
     sozinho para conferir vírus: isso confirma a conta e gasta o código
     — e para conta já confirmada o Supabase aceita o "reenviar" e não
     manda nada. Então, antes de dizer "vencido" ou de reenviar, tenta
     entrar com a senha que está na tela. Devolve true se entrou. */
  const entrarSeJaConfirmou=async()=>{
    if(!senha) return false;
    try{ await concluir(await entrarComSenha(esperando,senha)); return true; }
    catch{ return false; }
  };
  /* O TAMANHO DO CÓDIGO É O SUPABASE QUE ESCOLHE (de 6 a 10 números,
     conforme o projeto). Eu tinha travado em 6; no projeto dele vêm 8,
     e o campo cortava os dois últimos (Bryan, 27/12/2026: "no email
     vieram 8 números, no site só da para digitar 6"). O campo aceita
     até 10 e o botão libera a partir de 6 — quem confere é o banco. */
  const confirmar=async()=>{
    if(busy||codigo.replace(/\D/g,"").length<6)return;
    setErro("");setAviso("");setBusy(true);
    try{ await concluir(await confirmarCodigo(esperando,codigo)); }
    catch(e){
      if(await entrarSeJaConfirmou()){ setBusy(false); return; }
      setErro(e.codigo==="otp_expired"
        ?"Este código não vale. Se você pediu o e-mail mais de uma vez, só o código do ÚLTIMO e-mail funciona — espere ele chegar. Se a conta já existe, volte e entre com o e-mail e a senha."
        :e.message);
    }
    setBusy(false);
  };
  /* "Já confirmei": quem clicou no link em OUTRO aparelho (o e-mail
     aberto no celular, o site no computador) volta aqui e entra com a
     senha que acabou de criar — ela ainda está na tela. */
  const jaConfirmei=async()=>{
    if(busy)return;
    if(!senha){ setEsperando(""); setCriando(false); setAviso("Agora é só entrar com o seu e-mail e a sua senha."); return; }
    setErro("");setAviso("");setBusy(true);
    try{ await concluir(await entrarComSenha(esperando,senha)); }
    catch(e){ setErro(e.codigo==="email_not_confirmed"?"Ainda não está confirmado. Abra o e-mail e clique no link (olhe também o spam).":e.message); }
    setBusy(false);
  };

  const inp={width:"100%",boxSizing:"border-box",padding:"11px 13px",borderRadius:10,fontSize:13.5,
    border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,outline:"none",
    transition:"border-color .15s, box-shadow .15s"};

  const campo=(props)=><div style={{display:"flex",flexDirection:"column",gap:5}}>
    <span style={{fontSize:10,letterSpacing:.8,textTransform:"uppercase",color:C.textDim,
      fontWeight:600}}>{props.rotulo}</span>
    <input {...props.input} style={{...inp,
      borderColor:props.foco?C.accent:C.border,
      boxShadow:props.foco?`0 0 0 3px ${C.accentBg}`:"none"}}/>
  </div>;

  return <div onClick={onClose||undefined} style={{position:"fixed",inset:0,zIndex:3000,
      display:"flex",alignItems:"center",justifyContent:"center",padding:"24px 16px",
      overflowY:"auto",
      /* FONTE E COR AQUI, e não herdadas: como modal, esta tela ficava
         DENTRO do site e pegava as duas do contêiner de fora. Virando
         a primeira página, não há mais de quem herdar — e o resultado
         era texto quase invisível em serifa, no padrão do navegador.
         Só aparece olhando. (04/12/2026) */
      fontFamily:FONTE_UI, color:C.text,
      /* O FUNDO É O DA PORTA DE ENTRADA, não um véu por cima do site:
         desde 04/12/2026 esta tela é a primeira página, e não mais um
         modal. Com `onClose` ela ainda é usada como modal (quando
         alguém troca de conta), e aí volta a escurecer o que está
         atrás. */
      background:onClose?"rgba(2,6,16,0.78)":
        `radial-gradient(1100px 620px at 50% -12%, #16304f 0%, ${C.bg} 62%)`,
      backdropFilter:onClose?"blur(4px)":"none"}}>
    <div onClick={e=>e.stopPropagation()} style={{width:392,maxWidth:"100%"}}>

      {/* A MARCA É A GOTA, a mesma do ícone do aplicativo e do e-mail
          (Bryan, 28/12/2026: "na tela de login também é melhor colocar
          a gota ao invés do relógio"). Desenhada aqui, em SVG, para não
          depender de arquivo nem de fonte de emoji. */}
      <div style={{textAlign:"center",marginBottom:20}}>
        <div data-marca-gota style={{width:54,height:54,margin:"0 auto 13px",borderRadius:16,
          display:"flex",alignItems:"center",justifyContent:"center",
          background:"#0b1220",border:"1px solid rgba(56,189,248,.35)",
          boxShadow:"0 10px 30px -10px rgba(56,189,248,.55)"}}>
          <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#38bdf8" d="M12 2.6C12 2.6 5.4 10.6 5.4 15a6.6 6.6 0 0 0 13.2 0C18.6 10.6 12 2.6 12 2.6z"/>
          </svg>
        </div>
        <h3 style={{margin:0,fontSize:21,fontWeight:800,letterSpacing:-.3}}>Pendente TV</h3>
        <p style={{margin:"5px 0 0",fontSize:12,color:C.textDim}}>
          Controle de prazos · Polo Interlagos</p>
      </div>

      <div style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,
        padding:"24px 24px 20px",boxShadow:"0 24px 60px -24px rgba(0,0,0,.75)"}}>
        {pedido?<div data-confirmar-link>
          <div style={{fontSize:13.5,fontWeight:700,marginBottom:3}}>Confirmar a sua conta</div>
          <div style={{fontSize:12,color:C.textDim,marginBottom:16,lineHeight:1.55}}>
            Você chegou pelo e-mail do Pendente TV. Clique no botão para confirmar o seu e-mail e entrar.
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:11}}>
            <button data-confirmar-agora onClick={confirmarAgora} disabled={busy}
              style={{padding:"12px 0",borderRadius:10,fontSize:13.5,fontWeight:700,cursor:busy?"not-allowed":"pointer",border:"none",color:"#fff",background:busy?"#1e3a68":C.accent}}>
              {busy?"Confirmando…":"Confirmar minha conta"}</button>
            <button data-confirmar-voltar onClick={()=>{setPedido("");setCriando(false);}} disabled={busy}
              style={{padding:"9px 0",borderRadius:10,fontSize:12.5,fontWeight:600,cursor:"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text}}>
              Não fui eu — voltar</button>
          </div>
        </div>
        :esperando?<div data-espera-email>
          {/* A CONTA FOI CRIADA E FALTA CONFIRMAR O E-MAIL. */}
          <div style={{fontSize:13.5,fontWeight:700,marginBottom:3}}>Confira o seu e-mail</div>
          <div style={{fontSize:12,color:C.textDim,marginBottom:14,lineHeight:1.55}}>
            Enviamos um e-mail para <b style={{color:C.text}}>{esperando}</b>. Abra e clique no link para confirmar a conta,
            ou digite o código aqui embaixo. Pode levar alguns minutos, principalmente em
            e-mail de empresa. Se pedir de novo, só vale o código do e-mail mais recente.
          </div>
          {/* O AVISO DO SPAM É UMA CAIXA À PARTE (Bryan, 27/12/2026): no meio
              do parágrafo ninguém lia, e o primeiro e-mail de verdade caiu lá. */}
          <div data-aviso-spam style={{fontSize:12,color:C.text,background:C.amberBg,border:`1px solid ${C.amber}`,
            borderRadius:9,padding:"9px 11px",marginBottom:14,lineHeight:1.5}}>
            <b style={{color:C.amber}}>⚠ Não achou o e-mail?</b> Ele às vezes cai no <b>spam</b>, no <b>lixo
            eletrônico</b> ou na <b>lixeira</b>. Olhe nessas pastas antes de pedir de novo — procure
            por “Pendente-TV”.
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:11}}>
            {aviso&&<div style={{fontSize:12,color:C.green,lineHeight:1.45}}>{aviso}</div>}
            {erro&&<div style={{fontSize:12,color:C.red,background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:9,padding:"9px 11px",lineHeight:1.45}}>{erro}</div>}
            <button data-ja-confirmei onClick={jaConfirmei} disabled={busy}
              style={{padding:"11px 0",borderRadius:10,fontSize:13,fontWeight:700,cursor:busy?"not-allowed":"pointer",border:"none",color:"#fff",background:busy?"#1e3a68":C.accent}}>
              {busy?"Conferindo…":"Já cliquei no link — entrar"}</button>
            <button data-reenviar onClick={reenviar} disabled={busy||faltaReenviar>0}
              style={{padding:"9px 0",borderRadius:10,fontSize:12.5,fontWeight:600,cursor:(busy||faltaReenviar>0)?"not-allowed":"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:faltaReenviar>0?C.textDim:C.text}}>
              {faltaReenviar>0?`Reenviar o e-mail (em ${faltaReenviar} s)`:"Reenviar o e-mail"}</button>
            <div style={{borderTop:`1px solid ${C.border}`,paddingTop:11}}>
              <div style={{fontSize:11.5,color:C.textDim,marginBottom:6}}>Ou digite aqui o código de números que veio no e-mail:</div>
              <div style={{display:"flex",gap:8}}>
                <input data-codigo value={codigo} inputMode="numeric" maxLength={14} placeholder="código"
                  onChange={e=>setCodigo(e.target.value.replace(/\D/g,"").slice(0,10))} onKeyDown={e=>e.key==="Enter"&&confirmar()}
                  style={{...inp,flex:1,letterSpacing:4,textAlign:"center",fontSize:16,fontFamily:FONTE_NUM}}/>
                <button data-confirmar-codigo onClick={confirmar} disabled={busy||codigo.length<6}
                  style={{padding:"0 14px",borderRadius:10,fontSize:12.5,fontWeight:700,cursor:(busy||codigo.length<6)?"not-allowed":"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:codigo.length<6?C.textDim:C.text}}>Confirmar</button>
              </div>
            </div>
          </div>
        </div>
        :<>
        <div style={{fontSize:13.5,fontWeight:700,marginBottom:3}}>
          {criando?"Criar conta":"Entrar"}</div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:17,lineHeight:1.5}}>
          {criando
            ? "Preencha os quatro campos. A senha é sua: ninguém da empresa a vê — nem quem administra o sistema."
            : "Use o e-mail e a senha da sua conta."}
        </div>

        <div style={{display:"flex",flexDirection:"column",gap:13}}>
          {criando&&campo({rotulo:"Nome",foco:foco==="nome",input:{
            type:"text",placeholder:"nome e sobrenome",value:nome,autoFocus:true,autoComplete:"name","data-campo":"nome",
            onFocus:()=>setFoco("nome"),onBlur:()=>setFoco(""),
            onChange:e=>setNome(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&criarConta()}})}
          {campo({rotulo:"E-mail",foco:foco==="email",input:{
            type:"email",placeholder:"nome@empresa.com",value:email,autoFocus:!criando,autoComplete:"email","data-campo":"email",
            onFocus:()=>setFoco("email"),onBlur:()=>setFoco(""),
            onChange:e=>setEmail(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&(criando?criarConta():entrar())}})}
          {campo({rotulo:"Senha",foco:foco==="senha",input:{
            type:"password",placeholder:criando?"pelo menos 6 caracteres":"••••••••",value:senha,
            autoComplete:criando?"new-password":"current-password","data-campo":"senha",
            onFocus:()=>setFoco("senha"),onBlur:()=>setFoco(""),
            onChange:e=>setSenha(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&(criando?criarConta():entrar())}})}
          {criando&&campo({rotulo:"Confirmar a senha",foco:foco==="senha2",input:{
            type:"password",placeholder:"a mesma senha, de novo",value:senha2,autoComplete:"new-password","data-campo":"senha2",
            onFocus:()=>setFoco("senha2"),onBlur:()=>setFoco(""),
            onChange:e=>setSenha2(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&criarConta()}})}

          {aviso&&<div style={{fontSize:12,color:C.amber,background:C.amberBg,
            border:`1px solid rgba(245,158,11,.3)`,borderRadius:9,padding:"9px 11px",
            lineHeight:1.45}}>{aviso}</div>}
          {erro&&<div data-erro-login style={{fontSize:12,color:C.red,background:C.redBg,
            border:`1px solid ${C.redBorder}`,borderRadius:9,padding:"9px 11px",
            lineHeight:1.45}}>{erro}</div>}

          {(()=>{const falta=busy||!email||!senha||(criando&&(!nome||!senha2));
            return <button data-enviar onClick={criando?criarConta:entrar} disabled={falta}
            style={{padding:"11px 0",borderRadius:10,fontSize:13,fontWeight:700,marginTop:2,
              cursor:falta?"not-allowed":"pointer",border:"none",color:"#fff",
              background:falta?"#1e3a68":C.accent,
              boxShadow:falta?"none":"0 8px 22px -10px rgba(59,130,246,.9)",
              transition:"background .15s"}}>
            {busy?(criando?"Criando…":"Entrando…"):(criando?"Criar conta":"Entrar")}
          </button>;})()}
          {criando&&<div data-dica-spam style={{fontSize:11.5,color:C.textDim,lineHeight:1.5,textAlign:"center"}}>
            Depois de criar, você recebe um e-mail para confirmar a conta. Se ele não aparecer,
            olhe o <b style={{color:C.text}}>spam</b> e a lixeira.</div>}
        </div>
        </>}
      </div>

      {/* O CAMINHO DE QUEM NÃO TEM CONTA FICA FORA DO CARTÃO, com uma
          linha dizendo o que acontece — senão "criar conta" parece
          outro jeito de entrar, e a pessoa tenta ali com uma senha que
          ainda não existe. */}
      <div style={{textAlign:"center",marginTop:15,fontSize:12,color:C.textDim}}>
        {esperando?"E-mail errado? ":criando?"Já tem conta? ":"Primeira vez aqui? "}
        <button data-trocar-modo onClick={()=>{ if(esperando){setEsperando("");setCriando(true);} else setCriando(c=>!c); setErro("");setAviso("");}}
          style={{background:"none",border:"none",padding:0,cursor:"pointer",fontSize:12,
            fontWeight:700,color:C.accent}}>
          {esperando?"voltar e corrigir":criando?"entrar":"criar conta"}
        </button>
        {!criando&&!esperando&&<div style={{fontSize:11,marginTop:4,color:C.textDim,opacity:.85}}>
          Conta nova enxerga só o Pendente e o Mapa até ser liberada.
        </div>}
      </div>

      {onClose&&<div style={{textAlign:"center",marginTop:14}}>
        <button onClick={onClose} style={{background:"none",border:"none",cursor:"pointer",
          fontSize:12,color:C.textDim}}>cancelar</button>
      </div>}

      <div style={{textAlign:"center",marginTop:22,fontSize:10.5,color:C.textDim,opacity:.6}}>
        Desenvolvido por Bryan Mendes Deodato
      </div>
    </div>
  </div>;
}
