// O ALERTA DO DIA: "vence hoje e ninguém saiu com ele".
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_alerta_prazo.js /tmp/ta.cjs && node /tmp/ta.cjs   (da raiz)
//  A) com o Resumo do Dia: a faixa diz quantos vencem hoje SEM equipe; a lista
//     traz os sem equipe primeiro e a equipe de quem tem.
//  B) Resumo do Dia vazio: NÃO acusa ninguém (diz que é cedo, ou que não chegou).
//  C) Resumo do Dia falhou: diz que não conseguiu ler, sem acusar.
//  D) nada vence hoje: a faixa não existe.
//  E) todos os que vencem hoje estão com equipe: faixa verde, sem alarme.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const haMin=m=>br(new Date(Date.now()-m*60000));
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", VAZ_CART="VAZAMENTO DE ÁGUA NO PASSEIO";
// régua: VAZAMENTO prazo 1 dia => vira com 2880 min de competência.
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const mk=(os,viraEmMin,i)=>({"Número OS":os,"TSS":VAZ_CART,"Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259",
  "Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":haMin(2880-viraEmMin),"Tempo Residual":"9h,0m","Status da OS":"Liberada","Status da Operação":"x"});
const restoDoDia=Math.floor((new Date().setHours(23,59,0,0)-Date.now())/60000);
const ROWS=[ mk("S1",6,0),      // vence em 6 min, SEM equipe
             mk("C1",10,1),     // vence em 10 min, COM equipe
             mk("A1",26*60,2),  // só amanhã
             mk("F1",-600,3) ]; // já venceu há 10 h
const EM_RUA=[{numero_os:"C1",tss:VAZ,equipe:"EQUIPE DO JOAO"},{numero_os:"Z9",tss:VAZ,equipe:"OUTRA"}];
const EU={email:"b@x.com",nome:"Bryan",pode_mapa:true,pode_carteira:true};

async function abrir(b,{rows=ROWS,emRua=EM_RUA,falha=false}={}){
  const ctx=await b.newContext({viewport:{width:1500,height:950},acceptDownloads:true});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([EU]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:rows.length}]);
    if(n==='pendente_os') return j(rows.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    if(n==='em_rua'){ if(falha) return j({code:'XX000',message:'falhou'},500);
      // como o banco: só as colunas pedidas, e só o dia pedido
      const hoje=new Date(); const dia=hoje.getFullYear()+'-'+p2(hoje.getMonth()+1)+'-'+p2(hoje.getDate());
      return j((u.searchParams.get('dia')||'')==='eq.'+dia?emRua:[]); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.waitForTimeout(1200);
  return {page,erros};
}

(async()=>{
  if(restoDoDia<20){ console.log('faltam menos de 20 min para a meia-noite: o cenário "vence hoje" não cabe. Rode de novo depois da meia-noite.\n✅ PASSOU'); process.exit(0); }
  const b=await chromium.launch();
  const faixa=p=>p.locator('[data-alerta-prazo]');

  console.log('\nA) com o Resumo do Dia');
  { const {page,erros}=await abrir(b);
    ok(await faixa(page).count()===1,'a faixa aparece em cima do painel');
    ok(await faixa(page).getAttribute('data-alerta-prazo')==='ok'&&await faixa(page).getAttribute('data-alerta-sem')==='1','1 vence hoje sem equipe (o de amanhã e o já vencido não entram)');
    const t=await faixa(page).innerText();
    ok(/1 serviço vence hoje e não saiu com equipe/.test(t)&&/outros 1 que vencem hoje estão com equipe/.test(t),'o texto diz 1 sem equipe e 1 com: '+t.replace(/\s+/g,' ').slice(0,120));
    await faixa(page).click(); await page.locator('[data-alerta-lista]').waitFor();
    const linhas=await page.locator('[data-linha-alerta]').evaluateAll(els=>els.map(e=>e.getAttribute('data-linha-alerta')+':'+e.children[3].innerText+':'+e.children[1].innerText));
    ok(linhas.join('|')==='sem:S1:sem equipe|com:C1:EQUIPE DO JOAO','a lista traz o sem equipe primeiro e o nome da equipe de quem tem: '+linhas.join('|'));
    const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('[data-alerta-planilha]').click()]);
    ok(/^vencem_hoje_\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename()),'a planilha baixa: '+dl.suggestedFilename());
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('[data-alerta-lista]').count()===0,'Esc fecha a lista');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nB) Resumo do Dia vazio: não acusa ninguém');
  { const {page}=await abrir(b,{emRua:[]});
    const est=await faixa(page).getAttribute('data-alerta-prazo'), t=await faixa(page).innerText();
    const esperado=new Date().getHours()<9?'cedo':'semResumo';
    ok(est===esperado,'estado "'+est+'" (a esta hora o certo é "'+esperado+'")');
    ok(await faixa(page).getAttribute('data-alerta-sem')===''&&!/não sa[ií]/.test(t)&&/2 serviços vencem hoje/.test(t),'diz que 2 vencem hoje e NÃO diz que alguém ficou sem equipe: '+t.replace(/\s+/g,' ').slice(0,110));
    await faixa(page).click(); await page.locator('[data-alerta-lista]').waitFor();
    ok(await page.locator('[data-alerta-nao-sei]').count()===1&&await page.locator('[data-linha-alerta="nao-sei"]').count()===2&&await page.locator('[data-linha-alerta="sem"]').count()===0,'a lista mostra os 2 como "não sei", nenhum como sem equipe');
    await page.context().close(); }

  console.log('\nC) Resumo do Dia falhou');
  { const {page}=await abrir(b,{falha:true});
    const t=await faixa(page).innerText();
    ok(/Não consegui ler o Resumo do Dia/.test(t)&&await faixa(page).getAttribute('data-alerta-sem')==='','diz que não conseguiu ler, sem acusar: '+t.replace(/\s+/g,' ').slice(0,100));
    await page.context().close(); }

  console.log('\nD) nada vence hoje');
  { const {page}=await abrir(b,{rows:[ROWS[2],ROWS[3]]});
    ok(await faixa(page).count()===0,'a faixa não existe');
    await page.context().close(); }

  console.log('\nE) todos os que vencem hoje estão com equipe');
  { const {page}=await abrir(b,{emRua:[...EM_RUA,{numero_os:"S1",tss:"",equipe:"EQUIPE B"}]});
    const t=await faixa(page).innerText();
    ok(await faixa(page).getAttribute('data-alerta-sem')==='0'&&/Os 2 serviços que vencem hoje estão com equipe/.test(t),'faixa sem alarme (o S1 casou pela OS, o resumo veio sem o serviço): '+t.replace(/\s+/g,' ').slice(0,90));
    await page.context().close(); }

  console.log('\nF) a carteira diz que uma equipe já admitiu o serviço (28/12, OS 26119862301)');
  { // De manhã a OS saiu como vazamento; a equipe abriu a etapa CAVALETE VAZANDO, admitiu e executou.
    const cav={...mk("K1",6,5),"TSS":"CAVALETE VAZANDO","Status da OS":"OS Admitida","Causa Resultado":"REPARO DE CAVALETE","Data Fim Execução":br(new Date())};
    const rep={...mk("K2",8,6),"TSS":"CAVALETE VAZANDO","Status da OS":"Planejável"};
    const regua=[...REGUA,{cod_tss:2,tss:"CAVALETE VAZANDO",tss_busca:"CAVALETE VAZANDO",indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
    REGUA.push(regua[1]);
    const {page,erros}=await abrir(b,{rows:[cav,rep],emRua:[{numero_os:"K1",tss:VAZ,equipe:"EQUIPE DO ANTONIO"},{numero_os:"K2",tss:VAZ,equipe:"EQUIPE DA MARIA"}]});
    REGUA.pop();
    ok(await faixa(page).getAttribute('data-alerta-sem')==='1','só 1 sem equipe: a admitida não é acusada');
    await faixa(page).click(); await page.locator('[data-alerta-lista]').waitFor();
    const k1=page.locator('[data-linha-alerta]').filter({hasText:'K1'}), k2=page.locator('[data-linha-alerta]').filter({hasText:'K2'});
    ok(await k1.getAttribute('data-linha-alerta')==='com','a admitida aparece como COM equipe');
    const t1=(await k1.innerText()).replace(/\s+/g,' ');
    ok(/EQUIPE DO ANTONIO/.test(t1)&&/admitid/i.test(t1)&&/REPARO DE CAVALETE/.test(t1),'com a equipe que saiu com a OS, "admitida" e a baixa: '+t1.slice(0,150));
    const t2=(await k2.innerText()).replace(/\s+/g,' ');
    ok(await k2.getAttribute('data-linha-alerta')==='sem'&&/sem equipe/.test(t2)&&/EQUIPE DA MARIA/.test(t2)&&/outro serviço/.test(t2),'a que está parada continua sem equipe, e diz com quem a OS saiu por outro serviço: '+t2.slice(0,150));
    ok(await page.locator('[data-alerta-situacao]').count()===2&&/OS Admitida/.test(await k1.locator('[data-alerta-situacao]').innerText()),'cada linha mostra a situação no GEOCALL');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\n❌ ${falhas} FALHA(S)`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})();
