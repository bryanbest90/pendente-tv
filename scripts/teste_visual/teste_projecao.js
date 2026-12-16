// O BOTAO PROJECAO: quem ve, a conta, e a caixinha no Admin.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const campo=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+'T'+p2(d.getHours())+':'+p2(d.getMinutes());};
const haMin=m=>br(new Date(Date.now()-m*60000));
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", DES="DESOBSTRUIR RAMAL DE ESGOTO";
const mk=(os,tss,fam,compMin,resid,i)=>({"Número OS":os,"TSS":tss,"Família":fam,"PDE":"","ATC":"923","SF":"259",
  "Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":haMin(compMin),"Tempo Residual":resid,"Status da OS":"Liberada","Status da Operação":"x"});
// regua: VAZAMENTO prazo 1 dia => vira com 2880 min de competencia. DESOBSTRUIR fora da regua (prazo do GEOCALL).
const ROWS=[
  mk("A1",VAZ,"VAZAMENTO DE ÁGUA",5000,"9h,0m",0),   // ja fora
  mk("B1",VAZ,"VAZAMENTO DE ÁGUA",2400,"9h,0m",1),   // vira em 8h
  mk("C1",VAZ,"VAZAMENTO DE ÁGUA",100,"9h,0m",2),    // vira em ~46h
  mk("D1",DES,"DESOBSTRUÇÃO",50,"3h,0m",3),          // GEOCALL: vira em 2h50 (carteira gravada ha 10 min)
  mk("E1",DES,"DESOBSTRUÇÃO",50,"9d,0h,0m",4),       // GEOCALL: 9 dias
  mk("F1",DES,"DESOBSTRUÇÃO",50,"-5h,0m",5),         // ja fora
  mk("G1",DES,"DESOBSTRUÇÃO",50,"",6),               // sem prazo
];
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const EU={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,admin:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true};
const GENTE=[{id:"u-bryan",...EU,pode_projecao:true,criado_em:"2026-10-01"},{id:"u-w",email:"w@x.com",nome:"Walber",pode_mapa:true,pode_projecao:false,criado_em:"2026-10-02"}];
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

async function abrir(b,{projecao=true,semColuna=false}={}){
  const ctx=await b.newContext({viewport:{width:1500,height:950},acceptDownloads:true});
  const page=await ctx.newPage(); const erros=[]; const est={patch:null,perfisRecusados:0};
  page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis'){
      if(met==='PATCH'){ est.patch=route.request().postData(); return j([]); }
      const sel=u.searchParams.get('select')||'';
      if(semColuna&&sel.includes('pode_projecao')){ est.perfisRecusados++; return j({code:'42703',message:'column perfis.pode_projecao does not exist'},400); }
      if(sel.startsWith('id,')) return j(semColuna?GENTE.map(({pode_projecao,...r})=>r):GENTE);       // a lista do Admin
      return j([{...EU,...(semColuna?{}:{pode_projecao:projecao})}]);
    }
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.waitForTimeout(800);
  return {page,erros,est};
}
const num=async(p,a)=>+(await p.locator('['+a+']').getAttribute(a));

(async()=>{
  const b=await chromium.launch();

  console.log('\n1. conta COM a caixinha');
  { const {page,erros}=await abrir(b);
    const por=async ms=>{ const c=campo(ms); await page.locator('[data-projecao-dia]').fill(c.slice(0,10)); await page.locator('[data-projecao-hora]').fill(c.slice(11,16)); await page.waitForTimeout(300); };
    const oss=async()=>(await page.locator('[data-projecao-lista] tbody tr td:nth-child(3)').allInnerTexts()).join(',');
    ok(await page.locator('[data-projecao-abrir]').count()===1,'o botao Projecao aparece na barra da Pendente');
    await page.locator('[data-projecao-abrir]').click();
    await page.locator('[data-projecao]').waitFor();
    const d0=await page.locator('[data-projecao-dia]').inputValue(), h0=await page.locator('[data-projecao-hora]').inputValue();
    const esperado=campo(Date.now()+86400000);
    const dif=Math.abs(new Date(d0+'T'+h0).getTime()-new Date(esperado).getTime());
    ok(d0===esperado.slice(0,10)&&dif<=120000,'abre em amanha, NESTA mesma hora e minuto ('+d0+' '+h0+'), sem 07:00');
    ok(await page.locator('[data-ver]').count()===0,'nao ha mais as tres abas');
    // +12h: ja fora A1 e F1; vencem D1 (2h50, GEOCALL) e B1 (8h)
    await por(Date.now()+12*3600000);
    ok(await num(page,'data-n-total')===4&&await num(page,'data-n-ja')===2&&await num(page,'data-n-vencem')===2&&await num(page,'data-n-seguem')===2,
       '+12h: fora na data 4 (ja 2 + vencem 2), seguem 2');
    ok(await oss()==='A1,F1,D1,B1','a lista traz TODOS os que estarao fora, do que virou primeiro ('+await oss()+')');
    const sit=(await page.locator('[data-projecao-lista] tbody tr td:nth-child(2)').allInnerTexts()).join('|');
    ok(sit==='já fora|já fora|vence até lá|vence até lá','a coluna Situacao separa os dois grupos ('+sit+')');
    ok(/1 dos que vencem/.test(await page.locator('[data-projecao-aprox]').innerText()),'avisa que 1 e pelo prazo do GEOCALL');
    // hora e minuto escolhidos a dedo: um minuto antes e um depois de o B1 virar (competencia + 2880 min)
    const viraB=new Date(); viraB.setSeconds(0,0); const viraBms=viraB.getTime()+480*60000;
    await por(viraBms-2*60000);
    ok(await oss()==='A1,F1,D1','dois minutos ANTES de o B1 virar ele nao esta ('+await oss()+')');
    await por(viraBms+2*60000);
    ok(await oss()==='A1,F1,D1,B1','dois minutos DEPOIS ele entra: o minuto escolhido vale');
    ok((await page.locator('[data-n-total]').innerText()).includes(campo(viraBms+2*60000).slice(11,16)),'o cartao mostra a hora e o minuto escolhidos');
    // +72h: entra o C1
    await por(Date.now()+72*3600000);
    ok(await num(page,'data-n-vencem')===3&&await num(page,'data-n-seguem')===1,'+72h: vencem 3, segue 1');
    // VARIAS familias
    await page.locator('[data-fam="DESOBSTRUÇÃO"]').click(); await page.waitForTimeout(200);
    ok(await oss()==='F1,D1','uma familia marcada: so a DESOBSTRUCAO ('+await oss()+')');
    ok(await num(page,'data-n-total')===2&&await num(page,'data-n-ja')===1&&await num(page,'data-n-vencem')===1&&await num(page,'data-n-seguem')===1,'e os numeros acompanham: 2 = 1 + 1, segue 1');
    await page.locator('[data-fam="VAZAMENTO DE ÁGUA"]').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-fam][data-on="1"]').count()===2,'DUAS familias marcadas ao mesmo tempo');
    ok(await oss()==='A1,F1,D1,B1,C1'&&await num(page,'data-n-total')===5,'a lista soma as duas ('+await oss()+')');
    ok(/DESOBSTRUÇÃO, VAZAMENTO DE ÁGUA|VAZAMENTO DE ÁGUA, DESOBSTRUÇÃO/.test(await page.locator('[data-projecao-recorte]').innerText()),'a janela diz de quais familias sao os numeros');
    await page.locator('[data-fam="DESOBSTRUÇÃO"]').click(); await page.waitForTimeout(200);
    ok(await oss()==='A1,B1,C1','desmarcar uma deixa a outra ('+await oss()+')');
    // planilha: leva o que esta na lista
    ok(/Planilha \(3\)/.test(await page.locator('[data-projecao-planilha]').innerText()),'o botao da planilha diz quantas linhas leva (3)');
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:8000}).catch(()=>null),page.locator('[data-projecao-planilha]').click()]);
    ok(!!dl&&/^projecao_\d{4}-\d{2}-\d{2}_\d{2}h\d{2}\.xlsx$/.test(dl.suggestedFilename()),'a planilha sai ('+(dl&&dl.suggestedFilename())+')');
    await page.locator('[data-fam=""]').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-fam][data-on="1"]').count()===0&&await num(page,'data-n-total')===5,'"Todas as familias" limpa a escolha');
    // atalho: soma a partir de agora, sem hora fixa
    await page.locator('[data-atalho]',{hasText:'+7 dias'}).click(); await page.waitForTimeout(200);
    ok(await num(page,'data-n-vencem')===3,'atalho +7 dias: ainda 3 (o de 9 dias nao entrou)');
    { const d=await page.locator('[data-projecao-dia]').inputValue(), h=await page.locator('[data-projecao-hora]').inputValue();
      const erro=Math.abs(new Date(d+'T'+h).getTime()-(Date.now()+7*86400000));
      ok(erro<=120000,'o atalho poe daqui a 7 dias NESTA hora, nao numa hora fixa ('+d+' '+h+')'); }
    await page.screenshot({path:'/home/claude/e2e/out/projecao.png'});
    // passado
    await por(Date.now()-27*3600000);
    ok(await page.locator('[data-projecao-aviso]').count()===1&&await num(page,'data-n-vencem')===0,'data que ja passou: avisa, e nao inventa vencimento');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('[data-projecao]').count()===0,'Esc fecha');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n2. conta SEM a caixinha');
  { const {page,erros}=await abrir(b,{projecao:false});
    ok(await page.locator('[data-projecao-abrir]').count()===0,'o botao nao aparece');
    ok(erros.length===0,'sem erro de pagina'); await page.context().close(); }

  console.log('\n3. banco SEM a coluna (antes do sql/projecao.sql)');
  { const {page,erros,est}=await abrir(b,{semColuna:true});
    // Desde 16/12/2026 o perfil é lido com select=*: a coluna que falta
    // chega vazia, sem pedido recusado. O que importa é o site abrir.
    ok(await page.locator('button',{hasText:'Pendente'}).count()>0,'o site abriu, com o perfil sem a coluna');
    ok(await page.locator('[data-projecao-abrir]').count()===0,'sem botao');
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1500);
    const t=await page.innerText('body');
    ok(/Quem tem conta/.test(t)&&/Walber/.test(t)&&!/rode o sql\/admin_acesso/.test(t),'o Admin abre e lista as contas');
    ok(await page.locator('th',{hasText:'Projeção'}).count()===0,'sem a coluna Projecao na tabela');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n4. Admin COM a coluna');
  { const {page,erros,est}=await abrir(b);
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1500);
    ok(await page.locator('th',{hasText:'Projeção'}).count()===1,'a tabela tem a coluna Projecao');
    const linhaW=page.locator('tr',{hasText:'Walber'});
    await linhaW.locator('td[data-perm="pode_projecao"] input').click(); await page.waitForTimeout(600);
    ok(est.patch==='{"pode_projecao":true}','marcar grava so essa caixinha ('+est.patch+')');
    ok(await page.locator('label',{hasText:'Projeção'}).count()===0,'o convite NAO oferece Projecao');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  await b.close();
  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU'); process.exit(falhas?1:0);
})();
