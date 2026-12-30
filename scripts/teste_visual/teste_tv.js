// O MODO TV: o painel da parede.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_tv.js /tmp/ttv.cjs && node /tmp/ttv.cjs   (da raiz)
//  A) o botão abre o painel: carteira, vencem hoje, o mapa da carteira, hoje na rua e as
//     equipes de ontem; o IDG NÃO aparece (nem para quem tem a aba); fica depois de
//     recarregar; Esc sai.
//  B) o mapa gira por FRENTE (e nunca mostra o replay); clicar no quadrinho de uma frente
//     para o mapa nela, clicar de novo volta a girar; o mapa aproxima, arrasta, mostra a
//     dica do ponto embaixo do mouse e volta sozinho ao inteiro; ?tv=1 entra direto.
//  C) conta sem Produção: nada de ontem, e nem pergunta ao banco.
//  D) sem o Resumo do Dia e sem a foto de ontem: o painel diz, e não inventa número.
//  E) robô parado e carteira velha aparecem no cabeçalho.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const iso=n=>{ const d=new Date(); d.setDate(d.getDate()-n); return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); };
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const haMin=m=>br(new Date(Date.now()-m*60000));
const HOJE=iso(0), D1=iso(1);
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", VAZ_CART="VAZAMENTO DE ÁGUA NO PASSEIO";
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const mk=(os,viraEmMin,i,o={})=>({"Número OS":os,"TSS":VAZ_CART,"Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259",
  "Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":haMin(2880-viraEmMin),"Tempo Residual":"9h,0m","Status da OS":"Liberada","Status da Operação":"x",...o});
const restoDoDia=Math.floor((new Date().setHours(23,59,0,0)-Date.now())/60000);
const ROWS0=[ mk("S1",6,0),        // vence em 6 min, SEM equipe
             mk("C1",10,1),       // vence em 10 min, COM equipe
             mk("A1",26*60,2),    // só amanhã
             mk("F1",-600,3),     // já venceu
             mk("F2",0,4,{"TSS":"REPOR ASFALTO","Família":"REPOSIÇÃO","Tempo Residual":"-3h,0m"}) ];   // fora da régua: vale o residual do GEOCALL
const EM_RUA=[{numero_os:"C1",tss:VAZ,equipe:"EQUIPE DO JOAO"},{numero_os:"Z8",tss:VAZ,equipe:"EQUIPE DO JOAO"},
              {numero_os:"Z9",tss:VAZ,equipe:"OUTRA EQUIPE"},{numero_os:"X7",tss:VAZ,equipe:"OUTRA EQUIPE"}];   // X7 nunca esteve na carteira
const FOTO=[{numero_os:"C1",tss:VAZ,unidade:"Interlagos"},{numero_os:"Z8",tss:VAZ,unidade:"Interlagos"},{numero_os:"Z9",tss:VAZ,unidade:"Interlagos"}];
const COORD=[{numero_os:"S1",tss:VAZ_CART,la:-23.70,lo:-46.70},{numero_os:"C1",tss:VAZ_CART,la:-23.71,lo:-46.71},{numero_os:"F1",tss:VAZ_CART,la:-23.72,lo:-46.72}];
const idg=(i,ind,ver)=>({numero_os:'E'+i,dia:HOJE,atc:923,indicador:ind,veredito:ver,data_execucao:HOJE+'T10:00:00+00:00',no_espelho:true});
const IDG=[...Array.from({length:8},(_,i)=>idg('a'+i,'ISAPa','DENTRO')),idg('af1','ISAPa','FORA'),idg('af2','ISAPa','FORA'),
           ...Array.from({length:9},(_,i)=>idg('e'+i,'ISAPe','DENTRO')),idg('ef','ISAPe','FORA')];   // 80 e 90 → 85,0
const E=(os,tss,hora,equipe,end,o={})=>({numero_os:os,tss,tse:'REPARO DE '+tss,data_execucao:`${D1}T${hora}:00+00:00`,equipe,atc:923,logradouro:end,executado:true,cod_resultado:'1',resultado:'EXECUTADO',dia:D1,...o});
const EXEC=[E('101','VAZAMENTO','07:30','ANA MARIA DA SILVA','RUA UNICA, 1'),E('102','VAZAMENTO','08:00','ANA MARIA DA SILVA','RUA UNICA, 3'),
  E('103','CAVALETE','08:30','ANA MARIA DA SILVA','RUA UNICA, 5',{executado:false,cod_resultado:'902500',resultado:'TRATA-SE DE OUTRO SERVIÇO'}),
  E('105','ESGOTO','09:30','BRUNO COSTA','RUA UNICA, 7'),E('106','REPOSIÇÃO','10:00','CARLA DIAS','RUA UNICA, 9')];
const L=(la,lo,num)=>[la,lo,num,1,0,'L',null,300];
const RUAS={'RUA UNICA':[L(-23.74,-46.69,1),L(-23.7402,-46.6902,3),L(-23.7404,-46.6904,5),L(-23.7406,-46.6906,7),L(-23.7408,-46.6908,9)]};
const ROBO_OK=[{robo:'pendente',nome:'Carteira',atrasado:false,ultima_ok:new Date().toISOString(),minutos_sem_ok:5,tolerancia_min:150}];
const VIST=[{id:1,numero_os:'V1',tss:VAZ,ato:'32',endereco:'RUA DA VISTORIA',numero:'10',bairro:'CENTRO',municipio:'SAO PAULO',detectado_em:new Date(Date.now()-20*60000).toISOString(),
  competencia_em:new Date(Date.now()-30*60000).toISOString(),prazo_em:new Date(Date.now()+20*3600000).toISOString(),acatado_em:null,vistoriado_em:null,fechado_em:null}];
const EU={email:"b@x.com",nome:"Bryan",pode_mapa:true,pode_carteira:true,pode_producao:true,pode_idg:true};

async function abrir(b,{perfil=EU,emRua=EM_RUA,foto=FOTO,robos=ROBO_OK,idadeMin=10,inicio={},url='http://localhost:4173/',mais=[]}={}){
  const ROWS=[...ROWS0,...mais];
  const ctx=await b.newContext({viewport:{width:1600,height:900}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={exec:0,pontos:0,idg:0,ruas:0};
  await page.addInitScript(([jwt,ini])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
      if(!sessionStorage.getItem('__ini')){ sessionStorage.setItem('__ini','1'); for(const k in ini) localStorage.setItem(k,ini[k]); } }catch{} },[JWT,inicio]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const dia=u.searchParams.get('dia')||'';
    if(n==='perfis') return j([perfil]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-idadeMin*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    if(n==='vazamento_alerta') return j(VIST);
    if(n==='robos_estado') return j({agora:new Date().toISOString(),robos});
    if(n==='em_rua') return j(dia==='eq.'+HOJE?emRua:[]);
    if(n==='pendente_diario_os') return j(dia==='eq.'+D1?foto:[]);
    if(n==='v_pendente_mapa') return j(COORD);
    if(n==='idg_periodo'){ est.idg++; return j(IDG); }
    if(n==='execucao'){ if(!dia.startsWith('eq.')) return j([]); est.exec++; return j(EXEC.filter(r=>r.dia===dia.slice(3))); }
    if(n==='replay_pontos'){ est.pontos++; return j({dia:D1,pontos:[]}); }
    if(n==='coord_rua'){ est.ruas++; const q=decodeURIComponent(u.searchParams.get('rua')||''); return j(Object.keys(RUAS).filter(k=>q.includes('"'+k+'"')).map(k=>({rua:k,p:RUAS[k]}))); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto(url);
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.waitForTimeout(1200);
  return {page,erros,est};
}
const txt=async(page,sel)=>(await page.locator(sel).innerText()).replace(/\s+/g,' ').trim();
const mapa=page=>page.evaluate(()=>({...document.querySelector('[data-tv] [data-replay-mapa]').dataset}));

(async()=>{
  if(restoDoDia<20){ console.log('faltam menos de 20 min para a meia-noite: o cenário "vence hoje" não cabe. Rode de novo depois da meia-noite.\nPASSOU'); process.exit(0); }
  const b=await chromium.launch();
  const cedo=new Date().getHours()<9;

  console.log('\nA) o painel');
  { const {page,erros,est}=await abrir(b,{inicio:{'pt-tv-frente':'TODAS'}});
    ok(await page.locator('[data-tv]').count()===0,'o site abre normal, sem o painel');
    await page.locator('[data-tv-abrir]').click(); await page.locator('[data-tv]').waitFor({timeout:8000}); await page.waitForTimeout(2500);
    const cx=await page.locator('[data-tv]').evaluate(e=>({z:+getComputedStyle(e).zIndex,l:Math.round(e.getBoundingClientRect().width),a:Math.round(e.getBoundingClientRect().height)}));
    ok(cx.z>1100&&cx.l===1600&&cx.a===900,'cobre a tela inteira, por cima de tudo: '+JSON.stringify(cx));
    ok(await txt(page,'[data-tv-total]')==='5'&&await txt(page,'[data-tv-prazo]')==='3'&&await txt(page,'[data-tv-fora]')==='2','a carteira: 5, sendo 3 no prazo e 2 fora (os números de capa da Pendente)');
    const al=await txt(page,'[data-tv-alerta]');
    ok(await page.locator('[data-tv-alerta]').getAttribute('data-estado')==='sem-equipe'&&/2 vencem hoje/.test(al)&&/1 sem equipe/.test(al),'o alerta: 2 vencem hoje, 1 sem equipe — '+al);
    ok(await page.locator('[data-tv-idg]').count()===0&&!/IDG/i.test(await txt(page,'[data-tv]'))&&est.idg===0,'o IDG NÃO aparece na TV, nem para a conta que tem a aba IDG — e o painel nem pergunta ao banco: '+JSON.stringify(est));
    ok(/^Mais fora do prazo REPOSIÇÃO 1 de 1/i.test(await txt(page,'[data-tv-familias]')),'e, embaixo, com o mapa em "todas", as famílias com mais fora do prazo: '+await txt(page,'[data-tv-familias]'));
    ok(await page.locator('[data-tv-frente]').getAttribute('data-tv-frente')==='TODAS','parado em "todas", o mapa é a carteira inteira');
    const m=await mapa(page);
    ok(m.modo==='pontos'&&m.pontos==='3','e desenha os 3 serviços que têm coordenada: '+JSON.stringify(m));
    const chips=await page.locator('[data-tv-frente-chip]').evaluateAll(l=>l.map(e=>e.dataset.tvFrenteChip+'='+e.innerText.replace(/\s+/g,' ').trim().replace(/^.*?(\d+ · \d+ fora)$/,'$1')));
    ok(chips.join('|')==='TODAS=5 · 2 fora|VAZAMENTO=4 · 1 fora|CAVALETE=0 · 0 fora|MANUTENÇÃO ESGOTO=0 · 0 fora|LIGAÇÃO ÁGUA=0 · 0 fora|REPOSIÇÃO=1 · 1 fora','as frentes embaixo do mapa, com o total e o fora de cada uma (sem sobra, não há "Outros"): '+chips.join(' | '));
    ok(/^Todas as frentes 5 serviços · 2 fora · 2 vencem hoje$/.test(await txt(page,'[data-tv-frente-titulo]'))&&/^2 sem ponto no mapa$/.test(await txt(page,'[data-tv-sem-ponto]')),'em cima, a frente e os números dela; na legenda, quantos não têm ponto no mapa: '+await txt(page,'[data-tv-frente-titulo]')+' / '+await txt(page,'[data-tv-sem-ponto]'));
    ok(await page.locator('[data-tv-frente-titulo]').evaluate(e=>e.scrollWidth<=e.parentElement.clientWidth-40),'e o título cabe no quadro');
    ok(est.pontos===0&&est.ruas===0,'a TV não pede os pontos do replay nem as ruas das baixas: '+JSON.stringify(est));
    const corta=await page.locator('[data-tv-frente-chip]').evaluateAll(l=>l.filter(e=>[...e.children].some(c=>c.scrollWidth>c.clientWidth)||e.scrollHeight>e.clientHeight).map(e=>e.dataset.tvFrenteChip));
    ok(corta.length===0,'nenhum nome nem número de frente fica cortado'+(corta.length?': '+corta.join(','):''));
    const hj=await txt(page,'[data-tv-hoje-numeros]');
    ok(/2 equipes/.test(hj)&&/3 serviços/.test(hj)&&/2 já saíram da carteira/.test(hj),'hoje na rua: 2 equipes, 3 serviços, 2 já saíram (o que nunca esteve na carteira não conta) — '+hj);
    const eqs=await page.locator('[data-tv-equipe]').evaluateAll(l=>l.map(e=>e.dataset.tvEquipe+': '+e.innerText.replace(/\s+/g,' ').trim()));
    ok(eqs.length===2&&/EQUIPE DO JOAO 1 de 2/.test(eqs[0])&&/OUTRA EQUIPE 1 de 1/.test(eqs[1]),'por equipe, do maior plano para o menor: '+eqs.join(' | '));
    const on=await txt(page,'[data-tv-ontem]');
    ok(await page.locator('[data-tv-ontem]').getAttribute('data-estado')==='ok'&&/Ontem/i.test(on)&&/4 executados/.test(on)&&/1 não executado(?!s)/.test(on),'as baixas são de ONTEM, e está escrito: '+on.slice(0,90));
    const cor=await page.locator('[data-tv-ontem] [data-equipe]').evaluateAll(l=>l.map(e=>[e.dataset.lugar,e.dataset.equipe]).sort().map(x=>x[1]));
    ok(cor.join()==='ANA MARIA DA SILVA,BRUNO COSTA,CARLA DIAS','quem mais executou ontem: '+cor.join());
    const ch=await txt(page,'[data-tv-chips]');
    ok(/carteira há 1\d min/.test(ch)&&/1 vistoria aguardando/.test(ch)&&/robôs em dia/.test(ch),'o cabeçalho: idade da carteira, vistoria aguardando e robôs — '+ch);
    ok(/^\d\d:\d\d$/.test(await txt(page,'[data-tv-hora]'))&&await txt(page,'[data-tv-titulo]')==='Polo Interlagos','relógio e título');
    // fica depois de recarregar
    ok(await page.evaluate(()=>localStorage.getItem('pt-tv'))==='1','a escolha fica guardada no navegador');
    await page.reload(); await page.locator('[data-tv]').waitFor({timeout:20000});
    ok(true,'depois de recarregar, a TV volta no painel');
    await page.waitForTimeout(800); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    ok(await page.locator('[data-tv]').count()===0&&await page.evaluate(()=>localStorage.getItem('pt-tv'))===null,'Esc sai e esquece a escolha');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nB) o mapa gira por frente, e a entrada por ?tv=1');
  { const DES=mk("D1",-120,5,{"TSS":"DESOBSTRUIR REDE DE ESGOTO","Família":"DESOBSTRUÇÃO","Tempo Residual":"-2h,0m"});   // não é de frente nenhuma
    // mais seis serviços de reposição fora do prazo: a lista tem seis linhas, e sobra um
    const MAIS_REP=["REPOR GUIA","REPOR PASSEIO","REPOR SARJETA","REPOR TAMPA","REPOR ZINCO","REPOR ZZZ"].map((n,k)=>mk("R"+k,0,6+k,{"TSS":n,"Família":"REPOSIÇÃO","Tempo Residual":"-3h,0m"}));
    const {page,erros,est}=await abrir(b,{inicio:{'pt-tv-seg':'2','pt-tv-volta':'3'},url:'http://localhost:4173/?tv=1',mais:[DES,...MAIS_REP]});
    await page.locator('[data-tv]').waitFor({timeout:8000});
    ok(!/tv=1/.test(page.url()),'?tv=1 entra direto no painel e o endereço é limpo: '+page.url());
    // 2 s por frente no teste (no site é 1 minuto): em 13 s dá para ver a volta inteira
    const visto=[]; const t0=Date.now();
    while(Date.now()-t0<13000){ const f=await page.locator('[data-tv-frente]').getAttribute('data-tv-frente');
      if(!visto.length||visto[visto.length-1].f!==f){ await page.waitForTimeout(250); const m2=await mapa(page);
        const v={f,pontos:m2.pontos,modo:m2.modo,h3:await txt(page,'[data-tv-frente-titulo]'),fora:await txt(page,'[data-tv-familias]'),foraDe:await page.locator('[data-tv-familias]').getAttribute('data-frente')};
        // a primeira olhada pode cair no fim do tempo de uma frente: só vale o retrato tirado com a frente ainda na tela
        if(await page.locator('[data-tv-frente]').getAttribute('data-tv-frente')===f) visto.push(v); }
      await page.waitForTimeout(150); }
    const ordem=visto.map(v=>v.f), unicos=[...new Set(ordem)];
    ok(unicos.length===4&&['TODAS','VAZAMENTO','REPOSIÇÃO','OUTROS'].every(x=>unicos.includes(x)),'sozinho, o mapa passa por todas, vazamento, reposição e outros: '+ordem.join(' → '));
    ok(!ordem.includes('CAVALETE')&&!ordem.includes('LIGAÇÃO ÁGUA')&&!ordem.includes('MANUTENÇÃO ESGOTO'),'e pula a frente que não tem serviço nenhum');
    const i=ordem.indexOf('TODAS'); const volta=['TODAS','VAZAMENTO','REPOSIÇÃO','OUTROS'];
    ok(ordem.slice(i,i+4).join()===volta.slice(0,ordem.slice(i,i+4).length).join(),'na ordem das frentes da aba Carteira: '+ordem.slice(i,i+4).join(' → '));
    const de=f=>visto.find(v=>v.f===f)||{};
    ok(de('VAZAMENTO').pontos==='3'&&de('REPOSIÇÃO').pontos==='0'&&de('TODAS').pontos==='3','em cada frente o mapa desenha só os serviços dela (vazamento 3, reposição 0): '+JSON.stringify(visto.map(v=>v.f+':'+v.pontos)));
    ok(/^Outros serviços 1 serviço · 1 fora$/.test(de('OUTROS').h3||''),'a desobstrução, que não é de frente nenhuma, aparece em "Outros": '+de('OUTROS').h3);
    ok(visto.every(v=>v.modo==='pontos')&&await page.locator('[data-tv-replay-hora]').count()===0&&est.pontos===0&&est.ruas===0,'e o replay NÃO aparece na TV: nem a cena, nem o pedido dos pontos');
    ok(await txt(page,'[data-tv-total]')==='12','os números grandes da carteira ao lado continuam sendo os da carteira inteira');
    ok(visto.every(v=>v.foraDe===v.f),'a lista "fora do prazo" do quadro ao lado troca junto com o mapa');
    ok(/^Fora do prazo · Vazamento VAZAMENTO DE ÁGUA NO PASSEIO 1 de 4$/i.test(de('VAZAMENTO').fora||''),'no Vazamento ela mostra os serviços DESSA frente que estão fora: '+de('VAZAMENTO').fora);
    ok(/^Fora do prazo · Reposição REPOR ASFALTO 1 de 1 REPOR GUIA 1 de 1 REPOR PASSEIO 1 de 1 REPOR SARJETA 1 de 1 REPOR TAMPA 1 de 1 REPOR ZINCO 1 de 1 e mais 1 fora em outro serviço$/i.test(de('REPOSIÇÃO').fora||'')&&/^Fora do prazo · Outros DESOBSTRUIR REDE DE ESGOTO 1 de 1$/i.test(de('OUTROS').fora||''),'na Reposição e em Outros, os delas — seis linhas, e o que não coube é dito: '+de('REPOSIÇÃO').fora+' / '+de('OUTROS').fora);
    ok(/^Mais fora do prazo /i.test(de('TODAS').fora||'')&&/REPOSIÇÃO 7 de 7/.test(de('TODAS').fora)&&/DESOBSTRUÇÃO 1 de 1/.test(de('TODAS').fora)&&/VAZAMENTO DE ÁGUA 1 de 4/.test(de('TODAS').fora)&&!/e mais/.test(de('TODAS').fora),'e em "todas" volta a ser a carteira inteira, por família: '+de('TODAS').fora);
    // ── as frentes são clicáveis nos quadrinhos; a caixinha de escolher saiu ──
    const frente=()=>page.locator('[data-tv-frente]').getAttribute('data-tv-frente');
    const chip=id=>page.locator(`[data-tv-frente-chip="${id}"]`);
    const amostra=async(n,ms,mexe)=>{ const l=[]; for(let k=0;k<n;k++){ if(mexe) await mexe(k); l.push(await frente()); await page.waitForTimeout(ms); } return l; };
    ok(await page.locator('[data-tv-modo]').count()===0&&await page.locator('[data-tv] select').count()===0,'não há mais caixinha de escolher a frente');
    await chip('VAZAMENTO').click(); await page.waitForTimeout(500);
    const fixo=await amostra(6,700);
    ok(fixo.every(f=>f==='VAZAMENTO')&&await page.evaluate(()=>localStorage.getItem('pt-tv-frente'))==='VAZAMENTO','clicando no quadrinho do Vazamento o mapa PARA nele (4 s sem trocar) e a escolha fica guardada: '+[...new Set(fixo)].join());
    ok(await chip('VAZAMENTO').getAttribute('data-presa')==='1'&&/📌/.test(await chip('VAZAMENTO').innerText())&&/Parado em Vazamento · clique nela de novo/.test(await txt(page,'[data-tv-aviso-mapa][data-parado="1"]')),'e a tela DIZ que está parado: '+await txt(page,'[data-tv-aviso-mapa]'));
    await chip('VAZAMENTO').click(); await page.waitForTimeout(300);
    const solto=await amostra(8,700);
    ok(await page.evaluate(()=>localStorage.getItem('pt-tv-frente'))==='girar'&&new Set(solto).size>=2&&await page.locator('[data-tv-frente-chip][data-presa="1"]').count()===0,'clicando nele de novo, o mapa volta a trocar sozinho: '+solto.join(' → '));
    ok(await chip('CAVALETE').isDisabled()&&!(await chip('REPOSIÇÃO').isDisabled()),'frente sem serviço não se clica');
    await chip('VAZAMENTO').click(); await page.waitForTimeout(500);

    // ── o mapa aproxima, arrasta e responde ao mouse ──
    // o teste roda de uma cópia fora do repositório: os módulos do site são achados pela pasta de onde ele é chamado (a raiz)
    const doSite=f=>import(require('url').pathToFileURL(require('path').join(process.cwd(),'src',f)).href);
    const { PROJ, MAPA_SETORES } = await doSite('data/mapaSetores.js'); const { projetarNoDesenho, enquadrar } = await doSite('replayDia.js'); const { escalaDa } = await doSite('mapaCamera.js');
    const pts=COORD.map(c=>projetarNoDesenho(c.la,c.lo,PROJ)), casa=enquadrar({ev:pts.map(([x,y])=>({x,y}))},[MAPA_SETORES.viewBox_w,MAPA_SETORES.viewBox_h]);
    const cv=await page.locator('[data-tv] [data-replay-mapa]').boundingBox(), e0=escalaDa(null,casa,Math.round(cv.width),Math.round(cv.height));
    const tela=i=>[cv.x+e0.ox+pts[i][0]*e0.k,cv.y+e0.oy+pts[i][1]*e0.k];       // onde cada serviço está na tela, com o mapa inteiro
    const dica=async()=>await page.locator('[data-tv-dica]').count()?txt(page,'[data-tv-dica]'):'';
    const [S,C,F]=[tela(0),tela(1),tela(2)];
    await page.mouse.move(S[0]+2,S[1]+1); await page.waitForTimeout(250); const dS=await dica();
    ok(/VAZAMENTO DE ÁGUA NO PASSEIO/.test(dS)&&/RUA TESTE, 100/.test(dS)&&/CENTRO · setor 259 · OS S1/.test(dS)&&/vence hoje/.test(dS)&&/sem equipe/.test(dS),'passando o mouse num ponto aparece o serviço, o endereço, a OS e o prazo — e, de quem vence hoje, se está sem equipe: '+dS);
    await page.mouse.move(C[0],C[1]); await page.waitForTimeout(250); const dC=await dica();
    ok(/RUA TESTE, 101/.test(dC)&&/vence hoje/.test(dC)&&/com EQUIPE DO JOAO/.test(dC),'no que saiu com equipe, diz com quem: '+dC);
    await page.mouse.move(F[0],F[1]); await page.waitForTimeout(250); const dF=await dica();
    ok(/RUA TESTE, 103/.test(dF)&&/fora do prazo/.test(dF)&&!/equipe/.test(dF),'no vencido, "fora do prazo": '+dF);
    ok(!/solicitante|telefone/i.test(dS+dC+dF),'a dica não leva nome nem telefone de cliente');
    await page.mouse.move((S[0]+C[0])/2,(S[1]+C[1])/2+40); await page.waitForTimeout(250);
    ok(await dica()==='','longe de qualquer ponto, a dica some');
    ok((await mapa(page)).zoom==='1.00'&&await page.locator('[data-tv-inteiro]').count()===0,'antes de mexer, o mapa está inteiro e não há botão de voltar');
    await page.mouse.move(S[0],S[1]); for(let k=0;k<4;k++){ await page.mouse.wheel(0,-120); await page.waitForTimeout(80); }
    await page.waitForTimeout(300); const z1=+(await mapa(page)).zoom;
    ok(z1>2.5&&z1<3.2&&await page.locator('[data-tv-inteiro]').count()===1&&(await mapa(page)).pontos==='3','a roda do mouse aproxima (4 toques: '+z1+' vezes) e aparece o "Mapa inteiro"');
    await page.mouse.move(S[0]+1,S[1]); await page.waitForTimeout(250);
    ok(/OS S1/.test(await dica()),'aproxima em volta do mouse: o serviço que estava embaixo dele continua embaixo — '+(await dica()).slice(0,60));
    await page.mouse.down(); await page.mouse.move(S[0]-40,S[1]+30,{steps:4}); await page.mouse.move(S[0]-80,S[1]+60,{steps:4}); await page.mouse.up(); await page.waitForTimeout(200);
    await page.mouse.move(S[0]-79,S[1]+60); await page.waitForTimeout(250);
    ok(/OS S1/.test(await dica())&&Math.abs(+(await mapa(page)).zoom-z1)<0.01,'arrastar move o mapa: o serviço foi junto com o mouse, e o zoom não mudou');
    await page.mouse.move(S[0],S[1]); await page.waitForTimeout(200);
    ok(!/OS S1/.test(await dica()),'e onde ele estava não está mais');
    await page.mouse.dblclick(cv.x+30,cv.y+cv.height-30); await page.waitForTimeout(300);
    ok((await mapa(page)).zoom==='1.00'&&await page.locator('[data-tv-inteiro]').count()===0,'dois cliques voltam ao mapa inteiro');
    await page.locator('[data-tv-zoom-botao="aproximar"]').click(); await page.waitForTimeout(250);
    ok((await mapa(page)).zoom==='1.50','o botão ＋ aproxima também (para quem não tem roda no mouse): '+(await mapa(page)).zoom);
    await page.locator('[data-tv-inteiro]').click(); await page.waitForTimeout(250);
    ok((await mapa(page)).zoom==='1.00','e o "Mapa inteiro" volta');
    await page.locator('[data-tv-zoom-botao="aproximar"]').click(); await page.waitForTimeout(4800);   // no teste, 3 s sem mouse (no site são 3 minutos)
    ok((await mapa(page)).zoom==='1.00','aproximado e ESQUECIDO, o mapa volta sozinho ao inteiro: '+(await mapa(page)).zoom);
    ok(await page.locator('[data-tv-controles]').evaluate(e=>getComputedStyle(e).pointerEvents)==='none'&&await page.locator('[data-tv-aviso-mapa][data-parado="1"]').count()===1,'parado o mouse, os controles somem — mas o aviso de "parado nesta frente" fica');
    ok(await frente()==='VAZAMENTO','e mexer no mapa não tirou a frente do lugar');
    // solta a frente: com o mouse mexendo em cima do mapa, ela não troca (quem lê um ponto não o vê sumir)
    await chip('VAZAMENTO').click(); await page.waitForTimeout(200);
    const seg=await amostra(9,600,k=>page.mouse.move(cv.x+cv.width/2+k*3,cv.y+cv.height/2));
    ok(await page.evaluate(()=>localStorage.getItem('pt-tv-frente'))==='girar'&&new Set(seg).size===1,'voltando a girar, a frente NÃO troca enquanto o mouse mexe em cima do mapa (5 s, mais de duas trocas): '+[...new Set(seg)].join());
    ok(/clique numa frente · a roda do mouse aproxima/.test(await txt(page,'[data-tv-aviso-mapa]'))&&await page.locator('[data-tv-aviso-mapa]').evaluate(e=>{ const r=e.getBoundingClientRect(), c=e.closest('[data-tv-frente]').getBoundingClientRect(); return r.right<=c.right-8; }),'e com o mouse aparece a dica de uso, inteira dentro do quadro: '+await txt(page,'[data-tv-aviso-mapa]'));
    await page.mouse.move(500,500); await page.waitForTimeout(500);
    await page.locator('[data-tv-sair]').click(); await page.waitForTimeout(300);
    ok(await page.locator('[data-tv]').count()===0,'o botão "Sair do modo TV" sai');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nC) conta sem Produção');
  { const {page,erros,est}=await abrir(b,{perfil:{email:"x@x.com",nome:"Tv",pode_mapa:true},inicio:{'pt-tv-frente':'TODAS'}});
    await page.locator('[data-tv-abrir]').click(); await page.locator('[data-tv]').waitFor({timeout:8000}); await page.waitForTimeout(2500);
    ok(await page.locator('[data-tv-ontem]').count()===0,'não há quadro de ontem');
    ok(est.exec===0&&est.pontos===0&&est.idg===0,'e o painel nem pergunta ao banco pelas baixas nem pelos pontos: '+JSON.stringify(est));
    const fam=await txt(page,'[data-tv-familias]');
    ok(/REPOSIÇÃO 1 de 1/.test(fam)&&/VAZAMENTO DE ÁGUA 1 de 4/.test(fam),'as famílias com mais fora do prazo: '+fam);
    ok((await mapa(page)).modo==='pontos'&&await page.locator('[data-tv-frentes]').count()===1,'o mapa e as frentes aparecem igual: são da carteira, não das baixas');
    ok(await txt(page,'[data-tv-total]')==='5'&&/2 já saíram/.test(await txt(page,'[data-tv-hoje-numeros]')),'a carteira e o "hoje na rua" aparecem igual');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nD) sem o Resumo do Dia; e sem a foto de ontem');
  { const {page,erros}=await abrir(b,{emRua:[]});
    await page.locator('[data-tv-abrir]').click(); await page.locator('[data-tv]').waitFor({timeout:8000}); await page.waitForTimeout(2000);
    ok(await page.locator('[data-tv-hoje]').getAttribute('data-estado')===(cedo?'cedo':'semResumo'),'hoje na rua diz que o resumo '+(cedo?'chega às 08:30':'não chegou')+': '+await txt(page,'[data-tv-hoje]'));
    ok(await page.locator('[data-tv-equipe]').count()===0,'e não lista equipe nenhuma');
    const al=await txt(page,'[data-tv-alerta]');
    ok(await page.locator('[data-tv-alerta]').getAttribute('data-estado')==='nao-sei'&&/2 vencem hoje/.test(al)&&!/sem equipe/.test(al.replace('quem saiu com equipe','').replace('quem está com equipe','')),'o alerta mostra quantos vencem e NÃO acusa ninguém: '+al);
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }
  { const {page,erros}=await abrir(b,{foto:[]});
    await page.locator('[data-tv-abrir]').click(); await page.locator('[data-tv]').waitFor({timeout:8000}); await page.waitForTimeout(2000);
    const hj=await txt(page,'[data-tv-hoje-numeros]');
    ok(/1 equipe · 1 serviço(?!s)/.test(hj)&&/sem a foto de ontem/.test(hj)&&!/da carteira/.test(hj),'sem a foto de ontem: diz que não sabe quantos saíram, em vez de mostrar zero — '+hj);
    const eqs=await page.locator('[data-tv-equipe]').evaluateAll(l=>l.map(e=>e.innerText.replace(/\s+/g,' ').trim()));
    ok(eqs.length===1&&/EQUIPE DO JOAO 1$/.test(eqs[0]),'e mostra só o que ainda está na carteira, sem "N de M": '+eqs.join(' | '));
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nE) robô parado e carteira velha');
  { const {page,erros}=await abrir(b,{idadeMin:200,robos:[{robo:'copia',nome:'CÓPIA DE SEGURANÇA',atrasado:true,minutos_sem_ok:5000,tolerancia_min:4320},
      {robo:'pendente',nome:'Carteira',atrasado:true,ultima_ok:new Date(Date.now()-200*60000).toISOString(),minutos_sem_ok:200,tolerancia_min:150},
      {robo:'vistoria',nome:'Vistoria',atrasado:true,minutos_sem_ok:40,tolerancia_min:20}]});
    await page.locator('[data-tv-abrir]').click(); await page.locator('[data-tv]').waitFor({timeout:8000}); await page.waitForTimeout(1500);
    ok(/Carteira parado \(\+1\)/.test(await txt(page,'[data-tv-robos]')),'o cabeçalho diz qual robô parou, e a cópia de segurança parada NÃO entra na conta da TV: '+await txt(page,'[data-tv-robos]'));
    const cor=await page.locator('[data-tv-idade] i').evaluate(e=>getComputedStyle(e).backgroundColor);
    ok(/há 3h20/.test(await txt(page,'[data-tv-idade]'))&&/251, 191, 36/.test(cor),'e a carteira de mais de 3 horas fica âmbar: '+await txt(page,'[data-tv-idade]')+' '+cor);
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\nFALHOU: ${falhas}`:'\nPASSOU');
  process.exit(falhas?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
