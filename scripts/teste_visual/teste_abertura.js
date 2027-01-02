// A ABERTURA DO SITE (02/01/2027: "vejo algumas lentidões... vamos melhorar de uma vez por todas").
// Medido antes: a carteira já tinha chegado em ~1 s e a tela só aparecia em ~3,7 s, porque
// esperava, EM FILA, o histórico do gráfico (página por página), a série de entradas e as notas.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_abertura.js /tmp/ab.cjs && node /tmp/ab.cjs   (da raiz)
//  A) banco que demora 150 ms por pedido, histórico de 3 páginas: a carteira aparece ANTES de o
//     histórico terminar; régua e carteira saem juntas; as páginas do histórico saem juntas;
//     o gráfico chega depois, inteiro, e a tabela NÃO pula de lugar quando ele chega.
//  B) o histórico falha: a carteira aparece do mesmo jeito, sem gráfico e sem erro.
//  C) a carteira falha e há uma guardada: vale a guardada, com o aviso — como sempre foi.
//  D) o login que só tem a Vistoria, com a carteira demorando 2 s: a tela dele abre sem esperar por ela,
//     e não baixa o histórico.
//  E) a página parada não fica redesenhando: nenhuma animação sem fim que repinte a tela.
//  F) o Modo TV parado não redesenha o mapa sessenta vezes por segundo; com o mouse em cima, redesenha.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
let falhas=0; const ok=(c,m,v)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m+(c||v===undefined?'':'  -> '+JSON.stringify(v))); if(!c) falhas++; };
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-1',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);
const FAMS=["VAZAMENTO DE ÁGUA","REPOSIÇÃO","DESOBSTRUÇÃO","CAVALETE","HIDRÔMETRO","LIGAÇÃO DE ÁGUA"];
const TODAS={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true,admin:true};

function dados(){
  const rows=[]; let os=5000;
  for(const fam of FAMS) for(let i=0;i<40;i++) rows.push({"Número OS":String(os++),"TSS":"SERVICO DE "+fam,"Família":fam,"PDE":"04"+os,"ATC":"923","SF":"259",
    "Endereço":"RUA TESTE","Número":String(i),"Bairro":"CENTRO","Município":"SAO PAULO","Data de Competência":br(new Date(Date.now()-3*864e5)),
    "Tempo Residual":(i%4===0?"-":"")+"1d,2h,3m","Status da OS":"Liberada"});
  // 100 dias x 4 unidades x 6 famílias = 2.400 linhas: três páginas
  const hist=[]; for(let d=100;d>=1;d--){ const dia=iso(new Date(Date.now()-d*864e5));
    for(const u of ["Geral","Interlagos","Grajaú","Embu-Guaçu"]) for(const f of FAMS) hist.push({dia,unidade:u,familia:f,no_prazo:30,fora_prazo:5,total:35}); }
  const es=[]; for(let d=100;d>=0;d--){ const dia=iso(new Date(Date.now()-d*864e5));
    for(const u of ["Interlagos","Grajaú"]) for(const f of FAMS) es.push({dia,unidade:u,familia:f,entradas:3,aproximadas:0}); }
  const notas=rows.slice(0,25).map((r,i)=>({numero_os:r["Número OS"],tss:r["TSS"],nota:"obs "+i,tags:[],atualizado_em:new Date(Date.now()-i*6e4).toISOString()}));
  return {rows,hist,es,notas};
}

async function abrir(b,{perfil=TODAS,demora=150,demoraDe={},histFalha=false,carteiraFalha=false,cache=null,tv=false,viewport={width:1500,height:950}}={}){
  const D=dados();
  const ctx=await b.newContext({viewport}); const page=await ctx.newPage();
  const est={log:[],erros:[],t0:0,D}; page.on('pageerror',e=>est.erros.push(e.message));
  await page.addInitScript(([jwt,cache,tv])=>{ try{ if(tv) localStorage.setItem('pt-tv','1');
    sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
    if(cache&&!localStorage.getItem('sabesp-cache-v2')) localStorage.setItem('sabesp-cache-v2',JSON.stringify(cache));
  }catch{} },[JWT,cache,tv]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const rq=route.request(); const u=new URL(rq.url()); const pth=u.pathname.replace('/rest/v1/','');
    if(rq.method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const h=rq.headers(); const fx=/(\d+)-(\d+)/.exec(h['range']||''); const de=fx?+fx[1]:0, ate=fx?+fx[2]:999;
    const e={p:pth,de,ini:Date.now()-est.t0,total:/count=exact/.test(h['prefer']||'')}; est.log.push(e);
    let corpo=[],tot=null,status=200;
    const pag=a=>{ tot=a.length; return a.slice(de,ate+1); };
    if(pth==='perfis') corpo=[{id:'u-1',...perfil}];
    else if(pth==='pendente_meta') corpo=[{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:D.rows.length}];
    else if(pth==='pendente_os'){ if(carteiraFalha){ status=500; corpo={message:'boom'}; } else corpo=pag(D.rows.map(d=>({dados:d}))); }
    else if(pth==='isap_tss') corpo=[];
    else if(pth==='pendente_historico'){ if(histFalha){ status=500; corpo={message:'boom'}; } else corpo=pag(D.hist); }
    else if(pth==='v_entrada_serie') corpo=pag(D.es);
    else if(pth==='os_nota') corpo=pag(D.notas);
    else if(pth.startsWith('rpc/')) corpo=null;
    await new Promise(r=>setTimeout(r,demoraDe[pth]??demora));
    e.fim=Date.now()-est.t0;
    // o total só vai no cabeçalho quando a página pediu, como no PostgREST
    const cr=`${de}-${de+Math.max(0,(Array.isArray(corpo)?corpo.length:1)-1)}/${e.total&&tot!==null?tot:'*'}`;
    return route.fulfill({status,contentType:'application/json',headers:{'content-range':cr,'access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(corpo)});
  });
  est.t0=Date.now();
  await page.goto('http://localhost:4173/');
  return {page,ctx,est};
}
const quieto=async(page,est,ms=900)=>{ for(;;){ const n=est.log.length, abertos=est.log.filter(e=>e.fim===undefined).length; await page.waitForTimeout(ms); if(est.log.length===n&&!abertos&&!est.log.some(e=>e.fim===undefined)) return; } };
const de=(est,p)=>est.log.filter(e=>e.p===p);
const juntos=(a,b)=>a&&b&&a.ini<b.fim&&b.ini<a.fim;
// Pergunta à própria página, a cada quadro: o seletor de texto do navegador de teste
// só respondia depois de a animação de entrada acabar, e media 400 ms a mais.
const carteiraNaTela=page=>page.waitForFunction(()=>!!document.querySelector('table')&&/fora do prazo/i.test(document.body.innerText),null,{timeout:20000,polling:'raf'});
// A posição NO DESENHO DA PÁGINA (soma dos offsetTop), sem a animação de entrada, que desloca a tela 8 px por 0,35 s.
const topoDaTabela=page=>page.evaluate(()=>{ let e=document.querySelector('table'), y=0; if(!e) return null; for(;e;e=e.offsetParent) y+=e.offsetTop; return Math.round(y); });

(async()=>{
  const b=await chromium.launch();

  console.log('A) a carteira não espera o gráfico');
  { const {page,est,ctx}=await abrir(b);
    await carteiraNaTela(page);
    const tCarteira=Date.now()-est.t0; const topo1=await topoDaTabela(page);
    const grafNaHora=await page.locator('svg.recharts-surface').count();
    const lugarGuardado=await page.locator('[data-grafico-esperando]').count();
    await quieto(page,est);
    const h=de(est,'pendente_historico'), os=de(est,'pendente_os')[0], reg=de(est,'isap_tss')[0], meta=de(est,'pendente_meta')[0], nt=de(est,'os_nota')[0], es=de(est,'v_entrada_serie');
    const fimHist=Math.max(...h.map(e=>e.fim));
    ok(tCarteira<fimHist,'a carteira apareceu ('+tCarteira+' ms) antes de o histórico terminar ('+fimHist+' ms)',{tCarteira,fimHist});
    ok(juntos(reg,os),'a régua e a carteira foram pedidas ao mesmo tempo',{reg,os});
    ok(juntos(meta,os),'o total gravado e as linhas da carteira também',{meta,os});
    ok(juntos(nt,os),'as notas não esperam a carteira',{nt,os});
    ok(h.length===3,'o histórico veio em três páginas',h.length);
    ok(juntos(h[1],h[2]),'a segunda e a terceira página saíram juntas',h);
    ok(h.filter(e=>e.total).length===1&&h[0].total,'o total do histórico é pedido uma vez só, na primeira página',h.map(e=>e.total));
    ok(juntos(h[0],es[0]),'histórico e série de entradas saem juntos',{h0:h[0],es0:es[0]});
    ok(grafNaHora===0&&lugarGuardado===1,'quando a carteira aparece o gráfico ainda não chegou, e o LUGAR dele já está guardado',{grafNaHora,lugarGuardado});
    ok(await page.locator('svg.recharts-surface').count()>=1,'o gráfico chega depois');
    ok(await page.locator('[data-grafico-esperando]').count()===0,'e o lugar guardado some quando ele chega');
    const ontem=new Date(Date.now()-864e5); const rot=p2(ontem.getDate())+'/'+p2(ontem.getMonth()+1);
    ok(await page.locator('svg.recharts-surface >> text='+rot).count()>=1,'com o último dia da série ('+rot+') — a terceira página entrou');
    const txt=await page.innerText('body');
    ok(/Notas\s*25/.test(txt.replace(/\n/g,' ')),'a lateral conta as 25 notas',(txt.match(/Notas[\s\S]{0,20}/)||[''])[0]);
    ok(/TOTAL\s*240/i.test(txt.replace(/\n/g,' ')),'os números da capa são os da carteira inteira (240)');
    // O lugar guardado tem a altura do gráfico DA ÚLTIMA VEZ neste navegador: recarregando, a tabela não pula.
    est.log.length=0; est.t0=Date.now(); await page.reload();
    await carteiraNaTela(page); const topoA=await topoDaTabela(page);
    await quieto(page,est); const topoB=await topoDaTabela(page);
    ok(topoA!==null&&Math.abs(topoA-topoB)<=3,'na segunda abertura a tabela NÃO pula quando o gráfico chega',{antes:topoA,depois:topoB});
    ok(topo1!==null&&Math.abs(topo1-topoB)<=120,'e na primeira o pulo é pequeno (altura de reserva)',{primeira:topo1,final:topoB});
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('B) o histórico falha');
  { const {page,est,ctx}=await abrir(b,{histFalha:true});
    const veio=await carteiraNaTela(page).then(()=>true,()=>false);
    ok(veio,'a carteira aparece do mesmo jeito');
    await quieto(page,est);
    ok(await page.locator('svg.recharts-surface').count()===0,'sem gráfico');
    ok(await page.locator('[data-grafico-esperando]').count()===0,'e sem o lugar guardado (não fica um buraco esperando para sempre)');
    ok(/TOTAL\s*240/i.test((await page.innerText('body')).replace(/\n/g,' ')),'os números da capa estão certos');
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('C) a carteira falha e há uma guardada no navegador');
  { const guard=dados().rows.slice(0,50);
    const {page,est,ctx}=await abrir(b,{carteiraFalha:true,cache:{rows:guard,updatedAt:new Date(Date.now()-5*3600e3).toISOString()}});
    const veio=await carteiraNaTela(page).then(()=>true,()=>false);
    ok(veio,'a tela abre com a carteira guardada');
    const txt=(await page.innerText('body')).replace(/\n/g,' ');
    ok(/TOTAL\s*50/i.test(txt),'com os 50 serviços dela',(txt.match(/TOTAL\s*\d+/i)||[''])[0]);
    ok(/⚠\s*Atualizado/.test(txt),'e o cabeçalho diz que ela é velha (âmbar, 5 h)');
    await ctx.close(); }

  console.log('D) o login que só tem a Vistoria');
  { const {page,est,ctx}=await abrir(b,{perfil:{email:"v@x.com",nome:"Vistoriador",pode_vistoria:true,pode_mapa:true},demora:250,demoraDe:{pendente_os:2000},viewport:{width:390,height:800}});
    const veio=await page.waitForSelector('[data-vist-busca]',{timeout:20000}).then(()=>true,()=>false);
    const tTela=Date.now()-est.t0;
    ok(veio,'a tela das vistorias abriu');
    await quieto(page,est);
    const os=de(est,'pendente_os')[0];
    ok(os&&tTela<os.fim-800,'sem esperar a carteira, que demora 2 s ('+tTela+' ms; a carteira chegou em '+(os?os.fim:'?')+' ms)',{tTela,os});
    ok(de(est,'pendente_historico').length===0&&de(est,'v_entrada_serie').length===0,'e sem baixar o histórico do gráfico, que ele não vê',{h:de(est,'pendente_historico').length,es:de(est,'v_entrada_serie').length});
    ok(os!==undefined,'a carteira continua sendo lida (é dela que sai o serviço para a observação)');
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('E) a página parada não fica redesenhando');
  { const {page,est,ctx}=await abrir(b,{demora:20});
    await carteiraNaTela(page); await quieto(page,est); await page.waitForTimeout(800);
    // Animação sem fim que mexe em sombra, cor ou tamanho obriga o navegador a repintar a tela
    // sessenta vezes por segundo, para sempre. Só passam as que mexem em opacidade ou posição
    // (transform), que a placa de vídeo faz sozinha.
    const ruins=await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running'&&a.effect&&a.effect.getTiming().iterations===Infinity)
      .map(a=>({nome:a.animationName,props:[...new Set(a.effect.getKeyframes().flatMap(k=>Object.keys(k)).filter(k=>!['offset','easing','composite','computedOffset'].includes(k)))]}))
      .filter(a=>a.props.some(p=>p!=='opacity'&&p!=='transform')));
    ok(ruins.length===0,'nenhuma animação sem fim que repinte a tela',ruins);
    const pulsando=await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running'&&a.effect.getTiming().iterations===Infinity).length);
    ok(pulsando>=1,'e o destaque das Notas continua pulsando (agora pela opacidade)',pulsando);
    await ctx.close(); }

  console.log('F) o Modo TV parado');
  { const {page,est,ctx}=await abrir(b,{demora:20,tv:true,viewport:{width:1920,height:1080}});
    const veio=await page.waitForSelector('[data-tv-fora]',{timeout:20000}).then(()=>true,()=>false);
    ok(veio,'o painel da TV abriu');
    await page.waitForSelector('[data-tv] canvas',{timeout:10000}).catch(()=>{}); await page.waitForTimeout(2500);
    const contar=()=>page.evaluate(async()=>{ let n=0; const o=CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage=function(...a){ n++; return o.apply(this,a); };
      await new Promise(r=>setTimeout(r,2000)); CanvasRenderingContext2D.prototype.drawImage=o; return n; });
    const parado=await contar();
    ok(parado>=2,'o mapa continua sendo desenhado de tempos em tempos ('+parado+' vezes em 2 s)',parado);
    ok(parado<=60,'mas não a cada quadro (eram ~120 em 2 s)',parado);
    const cv=await page.locator('[data-tv] canvas').first().boundingBox();
    const mexe=(async()=>{ for(let i=0;i<20;i++){ await page.mouse.move(cv.x+cv.width/2+i*3,cv.y+cv.height/2+i*2); await page.waitForTimeout(90); } })();
    const comMouse=await contar(); await mexe;
    ok(comMouse>parado+20,'com o mouse em cima do mapa ele volta a desenhar a cada quadro ('+comMouse+' em 2 s)',{parado,comMouse});
    const ruins=await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running'&&a.effect&&a.effect.getTiming().iterations===Infinity)
      .map(a=>({nome:a.animationName,props:[...new Set(a.effect.getKeyframes().flatMap(k=>Object.keys(k)).filter(k=>!['offset','easing','composite','computedOffset'].includes(k)))]}))
      .filter(a=>a.props.some(p=>p!=='opacity'&&p!=='transform')));
    ok(ruins.length===0,'e nenhuma animação sem fim que repinte a tela',ruins);
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  await b.close();
  console.log(falhas?`\n❌ ${falhas} FALHA(S)`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})();
