// O CADASTRO: nome, e-mail, senha e confirmar senha; validação por e-mail.
//   npm test -- cadastro
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-novo',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m,x)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m+(c||x===undefined?'':'  -> '+JSON.stringify(x))); if(!c) falhas++; };
const SESSAO={access_token:JWT,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,expires_in:3600,user:{id:'u-novo'}};

// confirma: 'ligada' | 'desligada' | 'ja-existe';  confirmado: o e-mail já foi confirmado (o login passa)?
async function abrir(b,{confirma='ligada',confirmado=false,url='http://localhost:4173/'}={}){
  const ctx=await b.newContext({viewport:{width:1200,height:900}}); const page=await ctx.newPage(); const erros=[];
  const est={signup:[],resend:0,verify:[],login:0,confirmado};
  page.on('pageerror',e=>erros.push(e.message));
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(u.pathname.includes('/auth/v1/')){
      let corpo={}; try{corpo=JSON.parse(route.request().postData());}catch{}
      if(n==='signup'){ est.signup.push({corpo,volta:u.searchParams.get('redirect_to')});
        if(confirma==='desligada') return j(SESSAO);
        if(confirma==='ja-existe') return j({id:'falso',email:corpo.email,identities:[]});
        return j({id:'u-novo',email:corpo.email,identities:[{id:'i'}]}); }
      if(n==='resend'){ est.resend++; return j({}); }
      if(n==='verify'){ est.verify.push(corpo); return (corpo.token==='59411804'||corpo.token_hash==='HASHBOM_0123456789abcdef')?j(SESSAO):j({error_code:'otp_expired',msg:'Token has expired or is invalid'},403); }
      if(n==='token'){ est.login++; return est.confirmado?j(SESSAO):j({error_code:'email_not_confirmed',msg:'Email not confirmed'},400); }
      return j({},404);
    }
    if(n==='perfis') return j([{id:'u-novo',email:'ana@empresa.com',nome:'Ana Souza',pode_mapa:true}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto(url); await page.waitForTimeout(1500);
  return {page,erros,est,fechar:()=>ctx.close()};
}
const campo=(page,k)=>page.locator(`[data-campo="${k}"]`);
const dentro=async page=>/Controle de Prazos/.test(await page.innerText('body'));
async function preencher(page,{nome='Ana Souza',email='ana@empresa.com',senha='abc123',senha2='abc123'}={}){
  await campo(page,'nome').fill(nome); await campo(page,'email').fill(email); await campo(page,'senha').fill(senha); await campo(page,'senha2').fill(senha2);
}

(async()=>{
  const b=await chromium.launch();

  console.log('\nA. criar conta com a confirmação LIGADA: do formulário até entrar');
  { const {page,erros,est,fechar}=await abrir(b);
    ok(await campo(page,'email').count()===1&&await campo(page,'nome').count()===0,'a porta abre em "Entrar": só e-mail e senha');
    await page.locator('[data-trocar-modo]').click();
    ok(await campo(page,'nome').count()===1&&await campo(page,'senha2').count()===1,'"criar conta" mostra os quatro campos: nome, e-mail, senha, confirmar');
    ok(/spam/i.test(await page.locator('[data-dica-spam]').innerText().catch(()=>'')),'antes de criar, a tela já avisa que o e-mail de confirmação pode cair no spam');
    await preencher(page,{senha2:'abc124'}); await page.locator('[data-enviar]').click(); await page.waitForTimeout(400);
    ok(/não estão iguais/.test(await page.locator('[data-erro-login]').innerText().catch(()=>''))&&est.signup.length===0,'senhas diferentes: avisa e NÃO manda nada ao banco');
    await preencher(page,{email:'ana@empresa'}); await page.locator('[data-enviar]').click(); await page.waitForTimeout(400);
    ok(/e-mail/i.test(await page.locator('[data-erro-login]').innerText().catch(()=>''))&&est.signup.length===0,'e-mail torto: avisa e não manda');
    await preencher(page,{nome:'  Ana   Souza ',email:' Ana@Empresa.com '}); await page.locator('[data-enviar]').click(); await page.waitForTimeout(800);
    ok(est.signup.length===1&&est.signup[0].corpo.data.nome==='Ana Souza'&&est.signup[0].corpo.email==='ana@empresa.com','o cadastro vai com o nome e o e-mail limpos',est.signup[0]);
    ok(est.signup[0].volta==='http://localhost:4173/','e diz ao Supabase para onde o link do e-mail volta',est.signup[0].volta);
    const esp=page.locator('[data-espera-email]');
    ok(await esp.count()===1&&/ana@empresa\.com/.test(await esp.innerText())&&/spam/.test(await esp.innerText()),'a tela troca para "confira o seu e-mail", com o endereço e a dica do spam');
    { const cx=page.locator('[data-aviso-spam]'); const t=await cx.innerText().catch(()=>'');
      ok(await cx.count()===1&&/spam/i.test(t)&&/lixo eletrônico/i.test(t)&&/lixeira/i.test(t),'o aviso do spam é uma caixa à parte, e fala de spam, lixo eletrônico e lixeira',t); }
    ok(!(await dentro(page)),'e NÃO entra antes de confirmar');
    ok(await page.locator('[data-reenviar]').isDisabled()&&/em \d+ s/.test(await page.locator('[data-reenviar]').innerText()),'o reenviar espera um minuto (não dispara e-mail em rajada)');
    await page.locator('[data-ja-confirmei]').click(); await page.waitForTimeout(800);
    ok(est.login===1&&/Ainda não está confirmado/.test(await esp.innerText()),'"já cliquei" sem ter clicado: diz que ainda não confirmou');
    est.confirmado=true;
    await page.locator('[data-ja-confirmei]').click(); await page.waitForTimeout(1500);
    ok(await dentro(page),'depois de confirmar (em outro aparelho), "já cliquei" entra com a senha que estava na tela');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nH. o e-mail da empresa "abriu" o link sozinho: a conta já está confirmada');
  { const {page,erros,est,fechar}=await abrir(b);
    await page.locator('[data-trocar-modo]').click(); await preencher(page); await page.locator('[data-enviar]').click(); await page.waitForTimeout(800);
    ok(/minutos/.test(await page.locator('[data-espera-email]').innerText())&&/mais recente/.test(await page.locator('[data-espera-email]').innerText()),'a tela avisa que pode demorar e que só vale o código do e-mail mais recente');
    est.confirmado=true;   // o filtro de e-mail da empresa abriu o link: o código foi gasto
    await page.locator('[data-codigo]').fill('11112222'); await page.locator('[data-confirmar-codigo]').click(); await page.waitForTimeout(1800);
    ok(est.verify.length===1&&est.login===1&&await dentro(page),'código recusado, mas a conta já estava confirmada: entra, em vez de dizer "vencido"',{verify:est.verify.length,login:est.login});
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }
  { const {page,erros,est,fechar}=await abrir(b);
    await page.locator('[data-trocar-modo]').click(); await preencher(page); await page.locator('[data-enviar]').click(); await page.waitForTimeout(800);
    est.confirmado=true;
    await page.evaluate(()=>{ const d=Date.now; Date.now=()=>d()+61000; }); await page.waitForTimeout(1300);
    await page.locator('[data-reenviar]').click(); await page.waitForTimeout(1800);
    ok(est.resend===0&&await dentro(page),'pedir reenvio com a conta já confirmada: entra, em vez de "reenviar" um e-mail que o Supabase não manda',{resend:est.resend});
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nB. o código de 6 números');
  { const {page,erros,est,fechar}=await abrir(b);
    await page.locator('[data-trocar-modo]').click(); await preencher(page); await page.locator('[data-enviar]').click(); await page.waitForTimeout(800);
    ok(await page.locator('[data-confirmar-codigo]').isDisabled(),'sem os 6 números o botão não age');
    await page.locator('[data-codigo]').fill('000000'); await page.locator('[data-confirmar-codigo]').click(); await page.waitForTimeout(800);
    ok(/não vale/.test(await page.locator('[data-espera-email]').innerText())&&!(await dentro(page)),'código errado: frase clara, não entra');
    // o código do Supabase tem de 6 a 10 números conforme o projeto (no do Bryan, 8)
    await page.locator('[data-codigo]').fill('5941 18a04'); await page.waitForTimeout(200);
    ok(await page.locator('[data-codigo]').inputValue()==='59411804','o campo aceita os 8 números do código (não corta em 6)',await page.locator('[data-codigo]').inputValue());
    await page.locator('[data-confirmar-codigo]').click(); await page.waitForTimeout(1500);
    ok(est.verify.at(-1).token==='59411804'&&await dentro(page),'código certo: entra');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nC. confirmação DESLIGADA no Supabase: entra direto, como sempre foi');
  { const {page,erros,fechar}=await abrir(b,{confirma:'desligada'});
    await page.locator('[data-trocar-modo]').click(); await preencher(page); await page.locator('[data-enviar]').click(); await page.waitForTimeout(1500);
    ok(await dentro(page)&&await page.locator('[data-espera-email]').count()===0,'entra sem passar pela tela do e-mail');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nD. e-mail que já tem conta');
  { const {page,fechar}=await abrir(b,{confirma:'ja-existe'});
    await page.locator('[data-trocar-modo]').click(); await preencher(page); await page.locator('[data-enviar]').click(); await page.waitForTimeout(800);
    ok(/já tem conta/.test(await page.locator('[data-erro-login]').innerText().catch(()=>''))&&await page.locator('[data-espera-email]').count()===0,'diz que já tem conta, em vez de prometer um e-mail que não chega');
    await fechar(); }

  console.log('\nE. a volta do e-mail: o link traz a sessão no endereço');
  { const {page,erros,fechar}=await abrir(b,{url:'http://localhost:4173/#access_token='+JWT+'&expires_in=3600&refresh_token=r&token_type=bearer&type=signup'});
    await page.waitForTimeout(1000);
    ok(await dentro(page),'clicar no link entra direto');
    ok(!/access_token/.test(page.url()),'e o endereço é limpo (o token não fica à vista nem volta no F5)',page.url());
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }
  { const {page,erros,fechar}=await abrir(b,{url:'http://localhost:4173/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'});
    const txt=await page.innerText('body');
    ok(!(await dentro(page))&&/vencido/.test(txt),'link vencido ou já usado: cai na tela de login com a frase, não em tela branca',txt.replace(/\s+/g,' ').slice(0,160));
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nF. entrar com conta que ainda não confirmou');
  { const {page,fechar}=await abrir(b);
    await campo(page,'email').fill('ana@empresa.com'); await campo(page,'senha').fill('abc123'); await page.locator('[data-enviar]').click(); await page.waitForTimeout(800);
    ok(await page.locator('[data-espera-email]').count()===1,'leva para a tela de confirmar (com o reenviar), em vez de só recusar');
    ok(!(await page.locator('[data-reenviar]').isDisabled()),'e aqui o reenviar já está liberado');
    await page.locator('[data-reenviar]').click(); await page.waitForTimeout(600);
    ok(/enviado de novo/.test(await page.locator('[data-espera-email]').innerText())&&await page.locator('[data-reenviar]').isDisabled(),'reenviou, avisou, e voltou a esperar um minuto');
    await fechar(); }

  console.log('\nK. o botão do e-mail abre o SITE, e só o clique da pessoa confirma (o filtro da empresa abre links sozinho)');
  { const {page,erros,est,fechar}=await abrir(b,{url:'http://localhost:4173/?confirmar=HASHBOM_0123456789abcdef'});
    ok(await page.locator('[data-confirmar-link]').count()===1&&!(await dentro(page)),'abrir o link mostra a tela "confirmar a conta", sem entrar');
    ok(est.verify.length===0&&est.login===0,'SÓ ABRIR O LINK NÃO CONFIRMA NADA: nenhum pedido foi ao Supabase',{verify:est.verify.length,login:est.login});
    ok(!/confirmar=/.test(page.url()),'e o endereço é limpo',page.url());
    await page.locator('[data-confirmar-agora]').click(); await page.waitForTimeout(1500);
    ok(est.verify.length===1&&est.verify[0].token_hash==='HASHBOM_0123456789abcdef'&&est.verify[0].type==='email'&&await dentro(page),'o clique confirma e entra',est.verify);
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }
  { const {page,erros,est,fechar}=await abrir(b,{url:'http://localhost:4173/?confirmar=HASHVELHO_0123456789abcdef'});
    await page.locator('[data-confirmar-agora]').click(); await page.waitForTimeout(1200);
    const txt=await page.innerText('body');
    ok(est.verify.length===1&&!(await dentro(page))&&/não vale mais/.test(txt)&&await campo(page,'email').count()===1,'link velho ou já usado: diz, e cai na tela de entrar',txt.replace(/\s+/g,' ').slice(0,200));
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  await b.close(); console.log(falhas?'\nFALHOU: '+falhas:'\nPASSOU'); process.exit(falhas?1:0);
})();
