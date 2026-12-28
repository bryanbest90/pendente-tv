// A PREVISÃO DO FECHAMENTO DO IDG, na aba IDG.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_idg_previsao.js /tmp/ti.cjs && node /tmp/ti.cjs   (da raiz)
//  A) "Este mês": hoje, no ritmo, melhor e pior; por frente, a dívida, os que
//     ainda dá para salvar e quantos no prazo faltam para a meta; a lista.
//  B) trocar a meta refaz o "faltam" e fica guardada no navegador.
//  C) outro período: a previsão sai e a tela diz por quê.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const haMin=m=>br(new Date(Date.now()-m*60000));
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", LIG="LIGACAO DE AGUA";
// VAZ: prazo 1 dia (vira com 2880 min). LIG: prazo 60 dias (só vence no mês que vem, ou depois).
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"},{cod_tss:2,tss:LIG,tss_busca:LIG,indicador:"ISAPa",prazo:60,tipo_prazo:"DC"}];
const mk=(os,tss,viraEmMin,prazoMin,i)=>({"Número OS":os,"TSS":tss,"Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259",
  "Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":haMin(prazoMin-viraEmMin),"Tempo Residual":"9h,0m","Status da OS":"Liberada","Status da Operação":"x"});
const ROWS=[ mk("V1",VAZ,-2000,2880,0),                 // já venceu: DÍVIDA
             mk("S1",VAZ,30,2880,1), mk("S2",VAZ,90,2880,2),   // vencem em 30 e 90 min: dá para salvar
             mk("D1",LIG,40*1440,61*1440,3) ];          // vence daqui a 40 dias: fora da previsão
const hoje=new Date(), diaISO=hoje.getFullYear()+'-'+p2(hoje.getMonth()+1)+'-'+p2(hoje.getDate());
const ex=(i,ind,ver)=>({numero_os:'E'+i,cod_tss:1,tss:VAZ,dia:diaISO,equipe:'EQ',resultado:'EXECUTADO',executado:true,familia:'F',bairro:'B',atc:923,
  indicador:ind,prazo:1,tipo_prazo:'DC',tempo_atendimento:1,veredito:ver,data_competencia:diaISO+'T00:10:00+00:00',data_execucao:diaISO+'T00:30:00+00:00',no_espelho:true});
// ISAPa 8 dentro / 2 fora = 80%. ISAPe 9 / 1 = 90%. ISAPr nada. IDG hoje = 85,00.
const IDG=[...Array.from({length:8},(_,i)=>ex('a'+i,'ISAPa','DENTRO')),ex('af1','ISAPa','FORA'),ex('af2','ISAPa','FORA'),
           ...Array.from({length:9},(_,i)=>ex('e'+i,'ISAPe','DENTRO')),ex('ef1','ISAPe','FORA')];
const EU={email:"b@x.com",nome:"Bryan",pode_mapa:true,pode_idg:true,pode_carteira:true};
const restoDoMes=Math.floor((new Date(hoje.getFullYear(),hoje.getMonth()+1,0,23,59).getTime()-Date.now())/60000);

async function abrir(b){
  const ctx=await b.newContext({viewport:{width:1500,height:1000}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([EU]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    // como o banco: só o que foi executado dentro do período pedido
    if(n==='idg_periodo'){ const i=u.searchParams.get('p_ini'), f=u.searchParams.get('p_fim'); return j(IDG.filter(r=>r.dia>=i&&r.dia<=f)); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.locator('button',{hasText:'IDG'}).first().click();
  await page.waitForSelector('text=como a Sabesp mede',{timeout:15000});
  await page.waitForTimeout(500);
  return {page,erros};
}

(async()=>{
  if(restoDoMes<120){ console.log('faltam menos de 2 h para o mês acabar: o cenário "vence até o fim do mês" não cabe. Rode de novo amanhã.\n✅ PASSOU'); process.exit(0); }
  const b=await chromium.launch();
  const at=async(p,sel,a)=>await p.locator(sel).first().getAttribute(a);

  console.log('\nA) este mês');
  { const {page,erros}=await abrir(b);
    ok(await page.locator('[data-prev]').count()===1,'o cartão da previsão aparece na aba IDG');
    const c=page.locator('[data-prev]');
    ok(await c.getAttribute('data-prev-hoje')==='85.00','hoje 85,00 (média de 80 e 90): '+await c.getAttribute('data-prev-hoje'));
    ok(await c.getAttribute('data-prev-pior')==='75.77','pior 75,77 (a dívida baixada e os 2 perdidos: 8/13 na água): '+await c.getAttribute('data-prev-pior'));
    ok(await c.getAttribute('data-prev-melhor')==='83.46','melhor 83,46 (os 2 salvos: 10/13): '+await c.getAttribute('data-prev-melhor'));
    ok(await c.getAttribute('data-prev-ritmo')==='81.92','no ritmo 81,92 (salva 80% dos 2): '+await c.getAttribute('data-prev-ritmo'));
    const fa='[data-prev-frente="ISAPa"]', fe='[data-prev-frente="ISAPe"]';
    ok(await at(page,fa,'data-divida')==='1'&&await at(page,fa,'data-salvaveis')==='2','água: 1 de dívida e 2 que ainda dá para salvar (o de 40 dias não entra)');
    ok(await at(page,fa,'data-faltam')==='9','água: faltam 9 no prazo para 85% ((8+9)/(11+9) = 85%): '+await at(page,fa,'data-faltam'));
    ok(await at(page,fe,'data-faltam')==='0'&&/já está/.test(await page.locator(fe).innerText()),'esgoto: já está na meta');
    ok(/sem serviço/.test(await page.locator('[data-prev-frente="ISAPr"]').innerText()),'reposição, sem nada: diz "sem serviço", não 0% nem 100%');
    await page.locator('[data-prev-ver-lista]').click(); await page.waitForTimeout(200);
    const l=await page.locator('[data-prev-linha]').evaluateAll(e=>e.map(x=>x.getAttribute('data-prev-linha')));
    ok(l.join()==='S1,S2','a lista é a dos que ainda dá para salvar, do que vence primeiro: '+l.join());
    ok(/3,85/.test(await page.locator('[data-prev-linha="S1"]').innerText()),'cada um vale 3,85 pontos do IDG aqui (1/13 da água, dividido pelas 2 frentes com serviço): '+(await page.locator('[data-prev-linha="S1"] td').last().innerText()));
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));

    console.log('\nB) trocar a meta');
    await page.locator('[data-prev-meta]').fill('90'); await page.waitForTimeout(300);
    ok(await at(page,fa,'data-faltam')==='19'&&await at(page,fe,'data-faltam')==='0','meta 90: água precisa de 19; esgoto (9 de 10) já está: '+await at(page,fa,'data-faltam'));
    await page.reload(); await page.waitForSelector('text=FORA DO PRAZO'); await page.locator('button',{hasText:'IDG'}).first().click(); await page.locator('[data-prev]').waitFor();
    ok(await page.locator('[data-prev-meta]').inputValue()==='90','a meta fica guardada no navegador');

    console.log('\nC) outro período');
    await page.locator('button',{hasText:'Mês passado'}).click(); await page.waitForTimeout(900);
    ok(await page.locator('[data-prev]').count()===0&&await page.locator('[data-prev-fora-do-mes]').count()===1,'em "Mês passado" a previsão sai e a tela diz que ela é do mês corrente');
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\n❌ ${falhas} FALHA(S)`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})();
