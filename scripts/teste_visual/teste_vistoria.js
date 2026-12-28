// Vistoria de vazamento: a janelinha única e a tela das vistorias.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_vistoria.js /tmp/tv.cjs && node /tmp/tv.cjs   (da raiz)
//
// O banco é de mentira e GUARDA ESTADO: acatar, subir foto e concluir
// mudam o que a próxima leitura devolve, como o de verdade.
//  A) escritório (sem a caixinha): UMA janelinha com a contagem; clicar abre a
//     tela; não há botão de agir.
//  B) vistoriador puro, em tela de celular: cai direto na tela; estou indo,
//     foto, resultado, veículo, concluir; e a observação vai para o Pendente
//     com o TSS DA CARTEIRA e a etiqueta MOTO.
//  C) banco sem o sql/vistoria.sql: a lista aparece, com o aviso, sem botões.
//  D) o som/pisca não repete: recarregar não anuncia de novo.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = 'x.' + b64({ sub: 'u-1', exp: Math.floor(Date.now()/1000)+86400 }) + '.y';
let falhas = 0; const ok = (c,m) => { console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const h = n => new Date(Date.now()+n*3600000).toISOString();
const TSS_LISTA='VAZAMENTO DE AGUA NO PASSEIO', TSS_CART='VAZAMENTO DE ÁGUA NO PASSEIO';
const base = () => [
  { numero_os:'111', tss:TSS_LISTA, pde:'0445497688', ato:'32', endereco:'RUA DA PENDENTE', numero:'10', bairro:'JD UM', municipio:'SÃO PAULO', telefone:'11999990000', latitude:-23.7, longitude:-46.7, detectado_em:h(-1), prazo_em:h(5), fechado_em:null },
  { numero_os:'222', tss:TSS_LISTA, ato:'24', endereco:'RUA DO ACATADO', numero:'20', bairro:'JD DOIS', municipio:'EMBU-GUAÇU', detectado_em:h(-2), prazo_em:h(-1), acatado_em:h(-0.5), acatado_por:'u-9', acatado_nome:'OUTRO', fechado_em:null },
  { numero_os:'333', tss:TSS_LISTA, ato:'32', endereco:'RUA DO VISTORIADO', numero:'30', bairro:'JD TRES', municipio:'SÃO PAULO', detectado_em:h(-5), prazo_em:h(2), vistoriado_em:h(-1), vistoriado_nome:'OUTRO', resultado:'NAO_AGUA', observacao:'É ESGOTO.', fechado_em:null },
];
const CARTEIRA = [{ 'Número OS':'111', 'TSS':TSS_CART, 'Família':'VAZAMENTO DE ÁGUA', 'Endereço':'RUA DA PENDENTE', 'Número':'10', 'Bairro':'JD UM', 'Município':'SÃO PAULO', 'ATC':'923', 'Tempo Residual':'5h,0m', 'Status da OS':'Planejada' }];

// O histórico do imóvel da OS 111: a própria OS (não conta), dois vazamentos e uma troca de hidrômetro antiga.
const HIST=[ {os:'111',dia:'2026-12-27',tss:'VAZAMENTO DE ÁGUA NO PASSEIO',fam:'VAZAMENTO DE ÁGUA',ex:false,res:'FIM DO DIA'},
  {os:'900',dia:'2026-12-20',tss:'VAZAMENTO DE ÁGUA NO PASSEIO',fam:'VAZAMENTO DE ÁGUA',ex:true,res:'REPARADO RAMAL'},
  {os:'700',dia:'2026-11-30',tss:'VAZAMENTO DE ÁGUA LEITO PAVIMENTADO',fam:'VAZAMENTO DE ÁGUA',ex:true,res:'REPARADA REDE'},
  {os:'600',dia:'2026-10-02',tss:'RELIGAR',fam:'RELIGAÇÃO',ex:true,res:'RELIGADO'},
  {os:'500',dia:'2026-03-02',tss:'TROCAR HIDRÔMETRO',fam:'HIDRÔMETRO',ex:true,res:'TROCADO'} ];
async function abrir({ perfil, semEstado=false, semHistorico=false, viewport={width:1400,height:900}, guardado=null, pre=null, corrida=false, push='sem-sql', perm='default', url='http://localhost:4173/' } = {}){
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport });
  const page = await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  const banco = { vaz: base(), fotos: [], notas: [], chamadas: [], seq: 1 }; if(pre) pre(banco);
  await page.addInitScript(([jwt,g])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
    if(g&&!localStorage.getItem('vaz-anunciados-v1')) localStorage.setItem('vaz-anunciados-v1',g); }catch{} }, [JWT,guardado]);
  // O celular de mentira: o navegador de teste não fala com o serviço de
  // notificação de verdade, então a assinatura e a permissão são fingidas
  // (guardadas no localStorage, para sobreviver ao recarregar).
  await page.addInitScript((perm)=>{ try{
    if(!localStorage.getItem('fake-perm')) localStorage.setItem('fake-perm',perm);
    const fake={ endpoint:'https://fcm.googleapis.com/fcm/send/CELULAR-1', options:{}, toJSON(){ return {endpoint:this.endpoint,keys:{p256dh:'P256',auth:'AUTH'}}; }, unsubscribe:async()=>{ localStorage.removeItem('fake-sub'); return true; } };
    PushManager.prototype.getSubscription=async()=>localStorage.getItem('fake-sub')?fake:null;
    PushManager.prototype.subscribe=async(o)=>{ localStorage.setItem('fake-keylen',String(o.applicationServerKey.length)); localStorage.setItem('fake-visivel',String(o.userVisibleOnly)); localStorage.setItem('fake-sub','1'); return fake; };
    Object.defineProperty(Notification,'permission',{get:()=>localStorage.getItem('fake-perm')});
    Notification.requestPermission=async()=>{ if(localStorage.getItem('fake-perm')==='default') localStorage.setItem('fake-perm','granted'); return localStorage.getItem('fake-perm'); };
  }catch{} }, perm);
  await ctx.route(u=>/supabase\.co/.test(u.href), route=>{
    const req=route.request(); const u=new URL(req.url()); const n=u.pathname.split('/').pop(); const met=req.method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/*','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    let corpo=null; try{ corpo=req.postDataJSON(); }catch{}
    if(met!=='GET') banco.chamadas.push({ met, n, caminho:u.pathname, corpo });
    if(n==='perfis') return j([{email:'p@x.com',nome:'Pessoa Teste',pode_mapa:true,...perfil}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:CARTEIRA.length}]);
    if(n==='pendente_os') return j(CARTEIRA.map(d=>({dados:d})));
    if(n==='vazamento_alerta'){
      if(semEstado && u.searchParams.get('select')==='*') return j({code:'42703',message:'column vazamento_alerta.fechado_em does not exist'},400);
      // o banco antigo não TEM as colunas de estado: devolve as linhas sem elas
      if(semEstado) return j(banco.vaz.map(({acatado_em,acatado_nome,vistoriado_em,vistoriado_nome,resultado,observacao,fechado_em,prazo_em,...r})=>r));
      return j(banco.vaz);
    }
    if(n==='vistoria_push_chave_publica'){ if(push==='sem-sql') return j({code:'PGRST202',message:'Could not find the function'},404); return j(push==='sem-chave'?null:CHAVE_PUB); }
    if(n==='vistoria_push_ligar'||n==='vistoria_push_desligar') return j(true);
    if(n==='vistoria_acatar'){ const a=banco.vaz.find(x=>x.numero_os===corpo.p_os);
      // o banco de verdade recusa quando outro já pegou (sql/vistoria_trava.sql)
      if(corrida && !corpo.p_desfazer && !a.acatado_por){ a.acatado_em=new Date().toISOString(); a.acatado_por='u-9'; a.acatado_nome='OUTRO'; }
      if(!corpo.p_desfazer && a.acatado_por && a.acatado_por!=='u-1') return j({code:'P0001',message:a.acatado_nome+' já pegou este serviço'},400);
      if(corpo.p_desfazer && a.acatado_por!=='u-1' && !perfil.admin) return j({code:'P0001',message:'só '+a.acatado_nome+' (ou um administrador) pode soltar este serviço'},400); a.acatado_em=corpo.p_desfazer?null:new Date().toISOString(); a.acatado_nome=corpo.p_desfazer?null:'PESSOA TESTE'; a.acatado_por=corpo.p_desfazer?null:'u-1'; return j(a); }
    if(n==='vistoria_concluir'){ const a=banco.vaz.find(x=>x.numero_os===corpo.p_os);
      if(!banco.fotos.some(f=>f.numero_os===corpo.p_os)) return j({code:'22023',message:'envie ao menos uma foto antes de concluir'},400);
      Object.assign(a,{resultado:corpo.p_resultado,veiculo:corpo.p_veiculo,observacao:corpo.p_observacao,vistoriado_em:new Date().toISOString(),vistoriado_nome:'PESSOA TESTE'}); return j(a); }
    if(n==='vistoria_foto'){
      if(met==='POST'){ const f={id:banco.seq++,criado_em:new Date().toISOString(),...corpo}; banco.fotos.push(f); return j([f],201); }
      if(met==='DELETE'){ const id=Number((u.searchParams.get('id')||'').replace('eq.','')); const f=banco.fotos.filter(x=>x.id===id); banco.fotos=banco.fotos.filter(x=>x.id!==id); return j(f); }
      return j(banco.fotos);
    }
    if(met==='POST' && /\/storage\/v1\/object\/sign\/vistoria-fotos/.test(u.pathname)) return j((corpo.paths||[]).map(p=>({path:p,signedURL:'/object/sign/vistoria-fotos/'+p+'?token=t'})));
    if(/\/storage\/v1\/object\/vistoria-fotos\//.test(u.pathname)) return j({Key:'ok'});
    if(/\/storage\/v1\/object\/sign\//.test(u.pathname) && met==='GET') return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')});
    // o histórico do imóvel: o banco devolve um objeto pde -> linhas, e só para os PDEs pedidos
    if(n==='historico_do_ponto'){ banco.pdesPedidos=corpo.p_pdes; if(semHistorico) return j({code:'57014',message:'timeout'},500);
      return j(Object.fromEntries((corpo.p_pdes||[]).filter(p=>p==='445497688').map(p=>[p,HIST]))); }
    if(n==='os_nota'){ if(met==='POST'){ banco.notas.push(...corpo); return j([],201); } return j(banco.notas); }
    return j([]);
  });
  await page.goto(url);
  await page.waitForTimeout(1800);
  return { b, page, erros, banco };
}
const CHAVE_PUB='BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

(async()=>{
  console.log('\nA. escritório, sem a caixinha: uma janelinha só, tela só de leitura');
  { const { b, page, erros, banco } = await abrir({ perfil:{ pode_carteira:true } });
    const jan = page.locator('[data-vaz-janela]');
    ok(await jan.count()===1, 'UMA janelinha, não uma por vazamento — vieram '+await jan.count());
    const txt = (await jan.innerText().catch(()=>''));
    ok(/^[\s\S]*\b1\b[\s\S]*aguardando vistoria/.test(txt), 'conta 1 pendente — "'+txt.replace(/\s+/g,' ')+'"');
    ok(/1 com o vistoriador a caminho/.test(txt), 'diz que 1 está com o vistoriador a caminho');
    ok(/1 com o prazo vencido/.test(txt), 'diz que 1 está com o prazo vencido');
    ok(await page.locator('text=RUA DA PENDENTE').count()===0, 'a janelinha não lista endereço');
    // (26/12) atrás dos modais, e minimiza
    const z = await jan.evaluate(e=>+getComputedStyle(e).zIndex);
    ok(z<1000, 'a janelinha fica ABAIXO dos modais (camada '+z+', modais de 1000 para cima)');
    await page.locator('[data-vaz-minimizar]').click(); await page.waitForTimeout(300);
    ok(await jan.count()===0 && await page.locator('[data-vaz-min]').count()===1, 'o "–" encolhe para a pastilha');
    ok(await page.locator('text=só leitura').count()===0, 'minimizar NÃO abre as vistorias');
    ok(/\b1\b/.test(await page.locator('[data-vaz-min]').innerText()), 'a pastilha mostra o número (1)');
    await page.reload(); await page.waitForTimeout(2500);
    ok(await page.locator('[data-vaz-min]').count()===1 && await jan.count()===0, 'continua minimizada depois de recarregar');
    await page.locator('[data-vaz-min]').click(); await page.waitForTimeout(300);
    ok(await jan.count()===1, 'clicar na pastilha traz a janelinha de volta');
    await jan.click(); await page.waitForTimeout(500);
    ok(await page.locator('text=só leitura').count()===1, 'a tela abre dizendo "só leitura"');
    ok(await page.locator('[data-vist]').count()===1, 'Aguardando: só o que ninguém pegou (1)');
    await page.locator('button:has-text("Acatados")').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-vist="222"]').count()===1 && /OUTRO/.test(await page.locator('[data-vist="222"]').innerText()), 'Acatados: o escritório vê o de qualquer vistoriador, com o nome (OUTRO)');
    await page.locator('button:has-text("Aguardando")').click(); await page.waitForTimeout(200);
    // A BUSCA PELO ENDEREÇO (28/12/2026): filtra as três abas de uma vez.
    const busca = page.locator('[data-vist-busca]');
    ok(await busca.count()===1, 'há o campo de busca pelo endereço');
    await busca.fill('vistoriado'); await page.waitForTimeout(200);
    ok(await page.locator('[data-vist]').count()===0 && /nenhum.*vistoriado/i.test(await page.locator('[data-vist-busca-vazia]').innerText()), 'buscando uma rua de outra aba, esta fica vazia e DIZ que é pela busca');
    ok(/Aguardando\s*0/.test(await page.locator('button:has-text("Aguardando")').innerText()) && /Vistoriados\s*1/.test(await page.locator('button:has-text("Vistoriados")').innerText()), 'os números das abas mostram onde a rua está');
    await page.locator('button:has-text("Vistoriados")').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-vist="333"]').count()===1 && await page.locator('[data-vist]').count()===1, 'na aba certa aparece só o que casa');
    await page.locator('[data-vist-busca-limpar]').click(); await page.waitForTimeout(200);
    ok(await busca.inputValue()==='' && /Aguardando\s*1/.test(await page.locator('button:has-text("Aguardando")').innerText()), 'o ✕ limpa a busca e os números voltam');
    await page.locator('button:has-text("Aguardando")').click(); await page.waitForTimeout(200);
    // O PLACAR (28/12/2026): o escritório vê; a conta é dos vazamentos que saíram no período.
    ok(await page.locator('[data-placar-abrir]').count()===1, 'o escritório tem o botão Placar');
    await page.locator('[data-placar-abrir]').click(); await page.locator('[data-placar]').waitFor();
    await page.locator('[data-placar-periodo="tudo"]').click(); await page.waitForTimeout(300);
    const pl=async a=>await page.locator('['+a+']').first().getAttribute(a);
    ok(await pl('data-placar-total')==='3'&&await pl('data-placar-vistoriados')==='1'&&await pl('data-placar-aguardando')==='2'&&await pl('data-placar-sem')==='0', 'placar: 3 saíram, 1 vistoriado, 2 aguardando, 0 sem vistoria');
    ok(await pl('data-placar-nao-agua')==='1'&&await pl('data-placar-agua')==='0'&&await pl('data-placar-caminhao')==='1', 'placar: 1 "não é água", e é 1 caminhão dispensado');
    ok(await pl('data-placar-tempo')==='4h 0m', 'placar: tempo do pedido até a vistoria = 4h 0m ('+await pl('data-placar-tempo')+')');
    ok(await page.locator('[data-placar-quem="OUTRO"]').count()===1, 'placar: o vistoriador aparece pelo nome');
    ok(await page.locator('[data-vist]').count()===0&&await page.locator('[data-vist-busca]').count()===0, 'com o placar aberto, a lista e a busca saem da frente');
    await page.locator('[data-placar-abrir]').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-placar]').count()===0&&await page.locator('[data-vist]').count()===1, 'o mesmo botão volta para as vistorias');
    await page.locator('[data-vist="111"] > button').click(); await page.waitForTimeout(500);
    // O HISTÓRICO DO IMÓVEL: pelo PDE, com e sem o zero da frente; a própria OS não conta.
    ok(JSON.stringify(banco.pdesPedidos)==='["0445497688","445497688"]', 'pergunta o PDE com e sem o zero da frente: '+JSON.stringify(banco.pdesPedidos));
    const im=page.locator('[data-vist-imovel]');
    ok(await im.getAttribute('data-vist-imovel')==='4'&&/4 outros serviços — 2 de vazamento de água/.test(await im.innerText()), 'imóvel: 4 outros serviços, 2 de vazamento (a própria OS 111 não conta)');
    ok(await page.locator('[data-imovel-linha]').count()===3&&/20\/12\/2026.*REPARADO RAMAL/.test(await page.locator('[data-imovel-linha]').first().innerText()), 'mostra os 3 mais recentes, com a data e o que foi feito');
    await im.locator('button').click(); await page.waitForTimeout(150);
    ok(await page.locator('[data-imovel-linha]').count()===4, '"ver os 4" abre o resto');
    ok(await page.locator('text=Estou indo').count()===0, 'sem a caixinha NÃO há "Estou indo"');
    ok(await page.locator('text=Concluir vistoria').count()===0 && await page.locator('text=Para concluir').count()===0, 'nem o botão de concluir');
    ok(await page.locator('a:has-text("Abrir no mapa")').count()===1, 'mas tem o mapa');
    ok(await jan.count()===0, 'com a tela aberta a janelinha some');
    await page.locator('button:has-text("Vistoriados")').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-vist="333"]').count()===1 && await page.locator('text=NÃO É ÁGUA').count()>=1, 'vistoriados: mostra o resultado "NÃO É ÁGUA"');
    await page.locator('[data-vist="333"] > button').click(); await page.waitForTimeout(200);
    ok(/Vistoriador:\s*OUTRO/.test(await page.locator('[data-vist="333"]').innerText()), 'e o nome do vistoriador, por extenso ("Vistoriador: OUTRO")');
    await page.locator('button:has-text("Fechar")').click(); await page.waitForTimeout(300);
    ok(await page.locator('[data-vist]').count()===0 && await jan.count()===1, 'Fechar volta para o Pendente, com a janelinha de novo');
    ok(!erros.length, 'sem erro de página '+erros.join(' | '));
    await b.close(); }

  console.log('\nB. vistoriador puro, no celular: o caminho inteiro');
  { const { b, page, erros, banco } = await abrir({ perfil:{ pode_vistoria:true }, viewport:{width:390,height:844} });
    ok(await page.locator('[data-placar-abrir]').count()===0, 'o login que só tem a Vistoria NÃO tem o botão Placar');
    ok(await page.locator('text=Vistoria de vazamento').count()>=1 && await page.locator('[data-vist]').count()===1, 'cai direto na tela das vistorias');
    ok(await page.locator('text=só leitura').count()===0, 'não é só leitura');
    ok(await page.locator('button:has-text("Fechar")').count()===0, 'o vistoriador NÃO tem botão Fechar: não sai da tela dele');
    ok(await page.locator('div[style*="z-index: 3500"] button:has-text("Sair")').count()===1, 'tem o Sair (da conta)');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    ok(await page.locator('[data-vist]').count()===1, 'Esc não tira ele da tela');
    await page.locator('button:has-text("Meus acatados")').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-vist]').count()===0, 'PARTICULAR: o que OUTRO vistoriador acatou não aparece para ele');
    await page.locator('button:has-text("Aguardando")').click(); await page.waitForTimeout(200);
    const larg = await page.evaluate(()=>document.documentElement.scrollWidth);
    ok(larg<=390, 'cabe na largura do celular, sem rolar de lado ('+larg+' px)');
    const c = page.locator('[data-vist="111"]');
    await c.locator('> button').click(); await page.waitForTimeout(200);
    ok(/Para concluir: escolha o resultado/.test(await c.innerText()), 'concluir começa travado: "escolha o resultado"');
    await c.locator('button:has-text("Estou indo")').click(); await page.waitForTimeout(600);
    ok(banco.chamadas.some(x=>x.n==='vistoria_acatar'&&x.corpo.p_os==='111'&&x.corpo.p_tss===TSS_LISTA&&x.corpo.p_desfazer===false), 'chamou vistoria_acatar com a OS e o TSS da lista');
    ok(/A caminho desde/.test(await c.innerText()), 'o cartão passa a dizer "A caminho desde"');
    ok(/Meus acatados\s*1/.test(await page.locator('button:has-text("Meus acatados")').innerText()) && await page.locator('[data-vist="111"]').count()===1, 'e a tela pula para "Meus acatados", com ele lá (1)');
    ok((await c.locator('[data-foto="camera"] input').getAttribute('capture'))==='environment', 'o botão "Tirar foto" abre a CÂMERA (capture=environment)');
    ok((await c.locator('[data-foto="galeria"] input').getAttribute('capture'))===null, 'e o "Galeria" continua existindo, sem câmera');
    await c.locator('button:has-text("É vazamento de água")').click();
    ok(/Para concluir: diga se é caminhão, carro ou moto/.test(await c.innerText()), 'sendo água, exige o veículo');
    await c.getByRole('button',{name:'MOTO',exact:true}).click();
    ok(/Para concluir: envie ao menos uma foto/.test(await c.innerText()), 'e exige a foto');
    await c.locator('[data-foto="camera"] input').setInputFiles({ name:'vaz.png', mimeType:'image/png', buffer:PNG }); await page.waitForTimeout(1200);
    ok(banco.chamadas.some(x=>/storage\/v1\/object\/vistoria-fotos\/111\//.test(x.caminho)), 'a foto subiu para a pasta vistoria-fotos, na pasta da OS');
    ok(banco.fotos.length===1 && banco.fotos[0].numero_os==='111' && banco.fotos[0].tss===TSS_LISTA && banco.fotos[0].enviado_nome==='Pessoa Teste', 'e ficou registrada com OS, TSS e quem enviou');
    ok(await c.locator('img[alt="foto da vistoria"]').count()===1, 'a miniatura aparece no cartão');
    await c.locator('textarea').fill('vazando na calçada');
    ok(/Concluir vistoria/.test(await c.innerText()), 'com tudo preenchido, o botão vira "Concluir vistoria"');
    await c.locator('button:has-text("Concluir vistoria")').click(); await page.waitForTimeout(1500);
    const cc = banco.chamadas.find(x=>x.n==='vistoria_concluir');
    ok(cc && cc.corpo.p_resultado==='AGUA' && cc.corpo.p_veiculo==='MOTO' && cc.corpo.p_observacao==='vazando na calçada', 'chamou vistoria_concluir com AGUA / MOTO / observação');
    const nota = banco.notas[0];
    ok(!!nota && nota.numero_os==='111' && nota.tss===TSS_CART, 'a observação foi para o Pendente com o TSS DA CARTEIRA (com acento) — '+(nota&&nota.tss));
    ok(!!nota && Array.isArray(nota.tags) && nota.tags.includes('MOTO'), 'com a etiqueta MOTO — '+JSON.stringify(nota&&nota.tags));
    ok(!!nota && /^VISTORIA \d\d\/\d\d \d\d:\d\d \(PESSOA TESTE\): É ÁGUA — MOTO\. VAZANDO NA CALÇADA\.$/.test(nota.nota), 'e o texto padronizado — "'+(nota&&nota.nota)+'"');
    ok(await page.locator('[data-vist="111"]').count()===0, 'concluído, sai de "Meus acatados"');
    await page.locator('button:has-text("Vistoriados")').click(); await page.waitForTimeout(300);
    ok(/É ÁGUA — MOTO/.test(await page.locator('[data-vist="111"]').innerText()), 'e aparece em "Vistoriados" como É ÁGUA — MOTO');
    ok(!erros.length, 'sem erro de página '+erros.join(' | '));
    await b.close(); }

  console.log('\nC. banco sem o sql/vistoria.sql');
  { const { b, page, erros } = await abrir({ perfil:{ pode_vistoria:true }, semEstado:true });
    ok(await page.locator('text=ainda não foi instalada no banco').count()===1, 'a tela diz que a vistoria não foi instalada');
    ok(await page.locator('[data-vist]').count()===3, 'e ainda assim lista os vazamentos');
    await page.locator('[data-vist="111"] > button').click(); await page.waitForTimeout(200);
    ok(await page.locator('text=Estou indo').count()===0, 'sem botões de agir');
    ok(!erros.length, 'sem erro de página '+erros.join(' | '));
    await b.close(); }

  console.log('\nD. não repete o anúncio');
  { const { b, page } = await abrir({ perfil:{ pode_carteira:true } });
    const pisca1 = await page.locator('[data-vaz-janela]').evaluate(e=>getComputedStyle(e).animationIterationCount);
    const guard = await page.evaluate(()=>localStorage.getItem('vaz-anunciados-v1'));
    ok(/3/.test(pisca1), 'na primeira vez a janelinha pisca — '+pisca1);
    ok(JSON.parse(guard||'[]').length===1, 'e guarda SÓ o pendente como anunciado (o a caminho e o vistoriado não) — '+guard);
    await b.close();
    const r = await abrir({ perfil:{ pode_carteira:true }, guardado:guard });
    const pisca2 = await r.page.locator('[data-vaz-janela]').evaluate(e=>getComputedStyle(e).animationIterationCount);
    ok(!/3/.test(pisca2), 'recarregando com o mesmo vazamento, NÃO pisca de novo — '+pisca2);
    await r.b.close(); }

  console.log('\nF. dois vistoriadores no mesmo serviço: o segundo é recusado e VÊ por quê');
  { const { b, page, erros, banco } = await abrir({ perfil:{ pode_vistoria:true }, viewport:{width:390,height:844}, corrida:true });
    const c = page.locator('[data-vist="111"]');
    await c.locator('> button').click(); await page.waitForTimeout(200);
    await c.locator('button:has-text("Estou indo")').click(); await page.waitForTimeout(900);
    const av = page.locator('[data-aviso-vist]');
    ok(await av.count()===1 && /OUTRO já pegou este serviço/.test(await av.innerText()), 'aparece o aviso "OUTRO já pegou este serviço" — '+(await av.innerText().catch(()=>'(sem aviso)')).slice(0,60));
    ok(await page.locator('[data-vist="111"]').count()===0, 'e o serviço some da lista dele na hora (não espera o minuto)');
    ok(/Meus acatados\s*0/.test(await page.locator('button:has-text("Meus acatados")').innerText()), 'não entrou em "Meus acatados"');
    ok(banco.vaz.find(x=>x.numero_os==='111').acatado_nome==='OUTRO', 'o dono continua sendo quem pegou primeiro');
    ok(!erros.length, 'sem erro de página '+erros.join(' | '));
    await b.close(); }

  console.log('\nG. serviço que está com outro: quem age não mexe; o administrador solta');
  { const { b, page } = await abrir({ perfil:{ pode_vistoria:true, pode_carteira:true } });
    await page.locator('[data-vaz-janela]').click(); await page.waitForTimeout(400);
    await page.locator('button:has-text("Acatados")').click(); await page.waitForTimeout(200);
    const c = page.locator('[data-vist="222"]'); await c.locator('> button').click(); await page.waitForTimeout(200);
    ok(/Este serviço está com\s*OUTRO/.test(await c.innerText()), 'quem não é o dono lê "Este serviço está com OUTRO"');
    ok(await c.locator('[data-foto]').count()===0 && await c.locator('text=Para concluir').count()===0 && await c.locator('text=não vou mais').count()===0, 'sem foto, sem concluir, sem "não vou mais"');
    ok(await c.locator('text=soltar para outro pegar').count()===0, 'e, não sendo administrador, sem "soltar"');
    await b.close(); }
  { const { b, page, banco } = await abrir({ perfil:{ admin:true, pode_vistoria:true, pode_carteira:true } });
    await page.locator('[data-vaz-janela]').click(); await page.waitForTimeout(400);
    await page.locator('button:has-text("Acatados")').click(); await page.waitForTimeout(200);
    const c = page.locator('[data-vist="222"]'); await c.locator('> button').click(); await page.waitForTimeout(200);
    await c.locator('button:has-text("soltar para outro pegar")').click(); await page.waitForTimeout(900);
    ok(!banco.vaz.find(x=>x.numero_os==='222').acatado_em, 'o administrador solta o serviço do vistoriador que sumiu');
    await page.locator('button:has-text("Aguardando")').click(); await page.waitForTimeout(200);
    ok(await page.locator('[data-vist="222"]').count()===1, 'e ele volta para "Aguardando"');
    await b.close(); }

  console.log('\nE. as fotos da vistoria na observação do Pendente');
  { const { b, page, erros } = await abrir({ perfil:{ pode_carteira:true }, pre: bc=>{
      bc.fotos.push({id:90,numero_os:'111',tss:TSS_LISTA,caminho:'111/a.jpg',enviado_nome:'FULANO',criado_em:h(-1)});
      bc.notas.push({numero_os:'111',tss:TSS_CART,nota:'VISTORIA 24/12 17:41 (FULANO): É ÁGUA — CAMINHÃO.',tags:['CAMINHÃO'],autor_nome:'Fulano',atualizado_em:h(-1)}); } });
    await page.locator('[title="Todos os serviços com observação"]').first().click(); await page.waitForTimeout(500);
    await page.locator('text=VISTORIA 24/12 17:41').first().click(); await page.waitForTimeout(1200);
    ok(await page.locator('text=Editar observação').count()===1, 'abre o editor da observação');
    const bloco = page.locator('[data-fotos-vistoria]');
    ok(await bloco.count()===1 && /Fotos da vistoria \(1\) — FULANO/.test(await bloco.innerText()), 'com o bloco "Fotos da vistoria (1) — FULANO"');
    ok(await bloco.locator('img').count()===1 && /vistoria-fotos\/111\/a\.jpg/.test(await bloco.locator('a').getAttribute('href')), 'a foto aparece e o clique abre a foto inteira');
    ok(!erros.length, 'sem erro de página '+erros.join(' | '));
    await b.close(); }


  console.log('\nH. notificação no celular: ativar, continuar ligada, desligar');
  {
    const VIST={pode_vistoria:true};
    let t = await abrir({ perfil:VIST, viewport:{width:390,height:800}, push:'ok' });
    await t.page.waitForSelector('[data-sino]',{timeout:5000}).catch(()=>{});
    ok(await t.page.locator('[data-sino="desligado"]').count()===1, 'o vistoriador vê o botão de ativar');
    await t.page.locator('[data-sino-ativar]').click(); await t.page.waitForSelector('[data-sino="ligado"]',{timeout:8000}).catch(()=>{});
    ok(await t.page.locator('[data-sino="ligado"]').count()===1, 'depois de ativar, a tela diz que está ligada');
    let lig = t.banco.chamadas.filter(c=>c.n==='vistoria_push_ligar');
    ok(lig.length===1 && lig[0].corpo.p_endpoint==='https://fcm.googleapis.com/fcm/send/CELULAR-1' && lig[0].corpo.p_p256dh==='P256' && lig[0].corpo.p_auth==='AUTH', 'o endereço do celular foi para o banco');
    ok(await t.page.evaluate(()=>localStorage.getItem('fake-keylen'))==='65' && await t.page.evaluate(()=>localStorage.getItem('fake-visivel'))==='true', 'assinou com a chave pública do robô (65 bytes)');
    ok(await t.page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/'))), 'o carteiro (sw.js) ficou registrado');
    await t.page.reload(); await t.page.waitForSelector('[data-sino]',{timeout:8000}).catch(()=>{}); await t.page.waitForTimeout(600);
    ok(await t.page.locator('[data-sino="ligado"]').count()===1, 'recarregar: continua ligada');
    ok(t.banco.chamadas.filter(c=>c.n==='vistoria_push_ligar').length===2, 'e regrava o celular no banco sozinha (volta se o robô tinha tirado)');
    await t.page.getByText('desligar',{exact:true}).click(); await t.page.waitForSelector('[data-sino="desligado"]',{timeout:8000}).catch(()=>{});
    ok(await t.page.locator('[data-sino="desligado"]').count()===1 && t.banco.chamadas.some(c=>c.n==='vistoria_push_desligar'&&c.corpo.p_endpoint.endsWith('CELULAR-1')), 'desligar tira o celular do banco');
    ok(t.erros.length===0, 'sem erro de página '+t.erros.join(' | ')); await t.b.close();

    t = await abrir({ perfil:VIST, viewport:{width:390,height:800}, push:'ok', perm:'denied' });
    await t.page.waitForSelector('[data-sino]',{timeout:5000}).catch(()=>{});
    ok(await t.page.locator('[data-sino="bloqueado"]').count()===1 && await t.page.locator('[data-sino-ativar]').count()===0, 'permissão bloqueada no aparelho: a tela diz, sem botão');
    await t.b.close();
    for(const [push,nome] of [['sem-sql','banco sem o sql/vistoria_push.sql'],['sem-chave','robô ainda sem a chave']]){
      t = await abrir({ perfil:VIST, viewport:{width:390,height:800}, push }); await t.page.waitForTimeout(800);
      ok(await t.page.locator('[data-sino]').count()===0 && await t.page.getByRole('button',{name:/^Vistoriados/}).count()===1, nome+': a tela abre normal, sem o botão');
      ok(t.erros.length===0, 'sem erro de página '+t.erros.join(' | ')); await t.b.close();
    }
    t = await abrir({ perfil:{pode_carteira:true}, push:'ok', url:'http://localhost:4173/?vistoria=1' }); await t.page.waitForTimeout(800);
    ok(await t.page.getByRole('button',{name:/^Vistoriados/}).count()===1, 'a notificação abre o site em /?vistoria=1 e cai na tela das vistorias');
    ok(await t.page.locator('[data-sino]').count()===0, 'quem não tem a caixinha Vistoria não vê o botão de notificação');
    ok(!/vistoria=1/.test(t.page.url()), 'o endereço volta ao normal (F5 não reabre a tela)');
    await t.b.close();
    t = await abrir({ perfil:{pode_carteira:true}, push:'ok' });
    ok(await t.page.getByRole('button',{name:/^Vistoriados/}).count()===0, 'escritório entra no Pendente, como sempre');
    await t.page.evaluate(()=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{abrir:'vistoria'}}))); await t.page.waitForTimeout(500);
    ok(await t.page.getByRole('button',{name:/^Vistoriados/}).count()===1, 'com o site aberto, tocar na notificação troca para a tela das vistorias');
    const sw = await t.page.evaluate(async()=>{ const a=await fetch('/sw.js'); const m=await fetch('/manifest.webmanifest'); return { sw:a.status, txt:await a.text(), man:(await m.json()).display, ic:(await fetch('/icone-192.png')).status }; });
    ok(sw.sw===200 && /addEventListener\("push"/.test(sw.txt) && !/addEventListener\("fetch"/.test(sw.txt), 'o sw.js está no ar, trata "push" e NÃO guarda página (sem "fetch")');
    ok(sw.man==='standalone' && sw.ic===200, 'manifesto e ícone no ar (para a Tela de Início do iPhone)');
    await t.b.close();
  }
  // I: o serviço que o vistoriador pegou e SAIU da lista do GEOCALL continua com ele (25/12/2026)
  { const { b, page, erros } = await abrir({ perfil:{ pode_vistoria:true }, viewport:{width:390,height:844}, pre: bc=>{
      const x=bc.vaz.find(v=>v.numero_os==='111'); x.acatado_em=h(-0.3); x.acatado_por='u-1'; x.acatado_nome='PESSOA TESTE'; x.fechado_em=h(-0.1); } });
    await page.waitForTimeout(900);
    await page.locator('button:has-text("Meus acatados")').click(); await page.waitForTimeout(300);
    ok(await page.locator('[data-vist="111"]').count()===1, 'acatado que saiu do GEOCALL continua em "Meus acatados"');
    ok(await page.locator('[data-vist="111"] [data-saiu-geocall]').count()===1, 'e o cartão avisa que saiu da lista do GEOCALL');
    ok(erros.length===0, 'sem erro de página '+erros.join(' | ')); await b.close(); }
  // J: a vistoria concluída ANTES de a OS estar na carteira ganha a nota depois, sozinha (25/12/2026)
  { const feita = bc=>{ const x=bc.vaz.find(v=>v.numero_os==='111'); Object.assign(x,{vistoriado_em:h(-0.2),vistoriado_por:'u-7',vistoriado_nome:'VISTORIADOR UM',resultado:'AGUA',veiculo:'CAMINHÃO',observacao:'vazando no passeio'}); };
    let t = await abrir({ perfil:{ admin:true, pode_carteira:true }, pre: feita }); await t.page.waitForTimeout(2500);
    const n = t.banco.notas.filter(x=>x.numero_os==='111');
    ok(n.length===1, 'a nota que faltava foi escrita uma vez só (foram '+n.length+')');
    ok(n[0] && /^VISTORIA \d{2}\/\d{2} \d{2}:\d{2} \(VISTORIADOR UM\): .*CAMINHÃO\. VAZANDO NO PASSEIO\.$/.test(n[0].nota||''), 'com o nome e a hora de quem vistoriou: '+(n[0]&&n[0].nota));
    ok(n[0] && (n[0].tags||[]).includes('CAMINHÃO') && n[0].tss===CARTEIRA.find(c=>c['Número OS']==='111')['TSS'], 'com a etiqueta do veículo e o TSS da carteira');
    ok(t.erros.length===0, 'sem erro de página '+t.erros.join(' | ')); await t.b.close();
    t = await abrir({ perfil:{ admin:true, pode_carteira:true }, pre: bc=>{ feita(bc); bc.notas.push({numero_os:'111',tss:CARTEIRA.find(c=>c['Número OS']==='111')['TSS'],nota:'VISTORIA 25/12 09:40: É água — MOTO.',tags:['MOTO']}); } }); await t.page.waitForTimeout(2500);
    ok(t.banco.notas.filter(x=>x.numero_os==='111').length===1, 'nota que já tem a linha VISTORIA não é tocada'); await t.b.close();
    t = await abrir({ perfil:{ pode_carteira:true }, pre: feita }); await t.page.waitForTimeout(2500);
    ok(t.banco.notas.filter(x=>x.numero_os==='111').length===0, 'conta sem a caixinha Vistoria não escreve nada'); await t.b.close();
    t = await abrir({ perfil:{ admin:true, pode_carteira:true }, pre: bc=>{ feita(bc); bc.vaz.find(v=>v.numero_os==='111').numero_os='999'; } }); await t.page.waitForTimeout(2500);
    ok(t.banco.notas.length===0, 'OS que não está na carteira não ganha nota'); await t.b.close(); }
  console.log(falhas ? `\nFALHOU: ${falhas}` : '\nPASSOU');
  process.exit(falhas ? 1 : 0);
})();
