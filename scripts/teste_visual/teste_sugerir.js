// O Sugerir novo da aba Itinerário: itinera TUDO o que algum login marcado faz,
// dividindo por proximidade (pela rua). Dois bairros a ~12 km um do outro, dois
// logins de vazamento: cada um tem de ficar com um bairro inteiro, e a rota não
// pode ir a um bairro, atravessar para o outro e voltar.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { abrir } = require('/home/claude/e2e/e2e.js');
const falhas = [];
const confere = (ok, o) => { console.log((ok ? 'OK    ' : 'FALHA ') + o); if (!ok) falhas.push(o); };
const antigo = process.argv.includes('--antigo');

const V1 = 'SAN INT - A - V1', V2 = 'SAN INT - B - V2', D1 = 'SAN INT - C - D1', X = 'SAN INT - D - X', P = 'SAN INT - E - P', E = 'ENCARREGADO - F - SIDNEI';
const eq = (nome, tipo, familias, mais = {}) => ({ nome, tipo, tipos: tipo === 'OUTROS' ? [] : [tipo], lider: null, os_por_dia: 5, ativa: true, tss_extra: [], tss_bloqueado: [], canteiro_id: null, familias: antigo ? null : familias, ...mais });
// quem desmarcou o cavalete: o V1, ou (--troca) o V2 — numa das duas o login que não faz é justamente o do bairro
const troca = process.argv.includes('--troca'), naoFaz = troca ? V2 : V1, faz = troca ? V1 : V2;
const blq = n => ({ tss_bloqueado: !antigo && n === naoFaz ? ['CAVALETE VAZANDO'] : [] });
const EQUIPES = [eq(V1, 'VAZAMENTO', ['VAZAMENTO DE ÁGUA'], blq(V1)), eq(V2, 'VAZAMENTO', ['VAZAMENTO DE ÁGUA'], blq(V2)),
  eq(D1, 'DESOBSTRUÇÃO', ['DESOBSTRUÇÃO']), eq(X, 'VAZAMENTO', null), eq(P, 'VAZAMENTO', ['VAZAMENTO DE ÁGUA'], { ativa: false }),
  // deixado SEM família de propósito — e com um serviço solto que sobrou do cadastro antigo
  eq(E, 'VAZAMENTO', [], { tss_extra: ['VAZAMENTO DE AGUA NO LEITO'] })];
const COORD = [];   // coord_manual: rua, numero, lat, lon
const LINHAS = [];
const poe = (os, tss, fam, rua, num, sf, resid, lat, lon) => { LINHAS.push({ os: String(os), tss, fam, rua, num: String(num), sf, resid }); if (lat != null) COORD.push({ rua, numero: num, lat, lon, criado_em: '2026-12-01T10:00:00Z', origem: 'mao', extensao_m: null }); };
for (let i = 0; i < 14; i++) poe(3000 + i, i === 4 ? 'CAVALETE VAZANDO' : 'VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 'RUA ALFA', i + 1, '259', i === 9 || i === 4 ? '2h,0m' : '5d,0h,0m', -23.700 + i * 0.001, -46.700);
for (let i = 0; i < 6; i++) poe(3100 + i, i === 3 ? 'CAVALETE VAZANDO' : 'VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 'RUA BETA', i + 1, '300', i === 3 ? '2h,0m' : '5d,0h,0m', -23.800 + i * 0.001, -46.750);
for (let i = 0; i < 2; i++) poe(3200 + i, 'VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 'RUA SEM PONTO', i + 1, '300', '5d,0h,0m', null, null);
for (let i = 0; i < 5; i++) poe(3300 + i, 'DESOBSTRUIR RAMAL DE ESGOTO', 'DESOBSTRUÇÃO', 'RUA ALFA', 20 + i, '259', '5d,0h,0m', -23.702 + i * 0.001, -46.701);
for (let i = 0; i < 4; i++) poe(3400 + i, 'TROCAR HIDROMETRO', 'HIDRÔMETRO', 'RUA BETA', 30 + i, '300', '5d,0h,0m', -23.801 + i * 0.001, -46.751);

(async () => {
  const b = await chromium.launch();
  const { page, erros, rows } = await abrir(b);
  const modelo = { ...rows[0] }; rows.length = 0;
  for (const l of LINHAS) rows.push({ ...modelo, 'Número OS': l.os, TSS: l.tss, 'Família': l.fam, PDE: '', 'Endereço': ' ' + l.rua, 'Número': l.num, SF: l.sf, Bairro: l.sf === '259' ? 'ALFA' : 'BETA', 'Tempo Residual': l.resid, 'Data de Competência': '' });
  const posts = [], patches = [];
  await page.route(u => /supabase\.co\/rest\/v1\/(equipe|v_tss_familia|rpc\/escala_pistas|tss_tipo|canteiro|itinerario|coord_rua|coord_manual)/.test(u.href), async route => {
    const u = new URL(route.request().url()), m = route.request().method();
    const j = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.endsWith('/equipe') && m === 'PATCH') { const corpo = JSON.parse(route.request().postData()); patches.push(corpo); const nome = decodeURIComponent((u.search.match(/nome=eq\.([^&]+)/) || [])[1] || ''); return j([{ ...(EQUIPES.find(e => e.nome === nome) || {}), ...corpo }]); }
    if (u.pathname.endsWith('/equipe')) return j(EQUIPES);
    if (u.pathname.endsWith('/coord_manual')) return j(COORD);
    if (u.pathname.endsWith('/itinerario')) { if (m === 'POST') { posts.push(JSON.parse(route.request().postData())); return j([], 201); } return j([]); }
    return j([]);
  });
  await page.reload();
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.waitForSelector('text=FORA DO PRAZO', { timeout: 20000 });
  await page.locator('button', { hasText: /^Itinerário$/ }).first().click();
  await page.waitForSelector('button:has-text("Sugerir")'); await page.waitForTimeout(1200);
  const corpo = () => page.locator('body').innerText();

  if (antigo) {
    confere(await page.locator('label', { hasText: 'Reserva' }).count() === 1, 'sem login marcado: a Reserva continua na tela (Sugerir de sempre)');
    confere(await page.locator('button', { hasText: /^Frentes$/ }).count() === 1, '...e o botão Frentes também (é o cadastro que vale nesse banco)');
    await page.locator('button', { hasText: /^Sugerir$/ }).click(); await page.waitForTimeout(500);
    const t = await corpo();
    confere(/serviços distribuídos — confira antes de salvar/.test(t) && !/distribuídos entre/.test(t), '...e o Sugerir que roda é o antigo');
    confere(await page.locator('[data-grupo]').count() === 0, '...com a lista de equipes por frente, como era');
  } else {
    confere(await page.locator('[data-sem-login-dia]').getAttribute('data-sem-login-dia') === '4', 'antes de sugerir, a linha de cima acusa 4 serviços sem login que faça');
    confere(await page.locator('label', { hasText: 'Reserva' }).count() === 0, 'a Reserva sai da tela (não há teto)');
    await page.locator('button', { hasText: /^Sugerir$/ }).click();
    await page.waitForFunction(() => /serviços distribuídos entre/.test(document.body.innerText), null, { timeout: 60000 });
    const t = await corpo();
    confere(/27 serviços distribuídos entre 3 logins, pela distância de rua/.test(t), 'distribui os 27 que algum login faz, entre os 3 logins com família — e medindo PELA RUA');
    confere(/4 sem nenhum login que faça/.test(t), '...diz que 4 ficaram sem login');
    confere(/2 login\(s\) sem família marcada não recebem nada/.test(t), '...e que 2 logins sem família ficaram de fora');
    const g = async tit => page.locator(`[data-grupo^="${tit}"]`).innerText().catch(() => '');
    confere(/· 3/.test(await g('COM SERVIÇO')) && /V1/.test(await g('COM SERVIÇO')) && /D1/.test(await g('COM SERVIÇO')), 'a lista mostra os 3 logins com serviço no dia');
    confere(/X/.test(await g('SEM FAMÍLIA')) && /SIDNEI/.test(await g('SEM FAMÍLIA')), 'os dois sem família aparecem no bloco "sem família marcada"');
    await page.screenshot({ path: '/home/claude/e2e/out/sugerir_1.png' });

    await page.locator('button', { hasText: /^Salvar$/ }).click(); await page.waitForTimeout(700);
    const plano = posts[0] || [];
    const de = new Map(plano.map(p => [p.numero_os, p]));
    const dono = os => de.get(String(os))?.equipe;
    confere(plano.length === 27, 'Salvar grava as 27 linhas (' + plano.length + ')');
    confere(!plano.some(p => p.equipe === X || p.equipe === P), 'nada para o login que nunca foi marcado nem para o inativo');
    confere(!plano.some(p => p.equipe === E), 'NADA para o login deixado sem família de propósito — nem pelo serviço solto que sobrou do cadastro antigo');
    confere(![3400, 3401, 3402, 3403].some(os => de.has(String(os))), 'o hidrômetro, que ninguém faz, não entra');
    confere([3300, 3301, 3302, 3303, 3304].every(os => dono(os) === D1), 'a desobstrução vai toda para o login de desobstrução');
    const alfa = [3000, 3001, 3002, 3003, 3005, 3006, 3007, 3008, 3009, 3010, 3011, 3012, 3013], beta = [3100, 3101, 3102, 3104, 3105];
    const dA = dono(3000), dB = dono(3100);
    console.log('   bairro ALFA →', dA, '| bairro BETA →', dB, '| cavaletes →', dono(3004), dono(3103), '| sem ponto →', dono(3200), dono(3201));
    confere(dA && dB && dA !== dB && [V1, V2].includes(dA) && [V1, V2].includes(dB), 'os dois logins de vazamento ficam com bairros diferentes');
    confere(alfa.every(os => dono(os) === dA), 'o bairro ALFA inteiro fica com um login só (13 serviços)');
    confere(beta.every(os => dono(os) === dB), 'o bairro BETA inteiro fica com o outro (5 serviços) — sem dividir meio a meio');
    // há um cavalete em cada bairro: um deles está no bairro de quem desmarcou, e tem de atravessar
    confere(dono(3004) === faz && dono(3103) === faz, 'os dois cavaletes vão para quem faz (' + faz.slice(-2) + '), inclusive o que está no bairro do login que desmarcou esse serviço');
    confere(dono(3200) === dB && dono(3201) === dB, 'os dois sem ponto no mapa vão com quem ficou com o setor deles');

    // A ROTA: o login que faz cavalete tem o bairro dele e UM serviço lá longe, e esse
    // serviço vence no dia. Não pode ficar no meio da rota (ir, atravessar e voltar).
    const rotaDe = e => plano.filter(p => p.equipe === e).sort((a, b) => a.ordem - b.ordem);
    const rf = rotaDe(faz).filter(p => p.lat != null).map(p => +p.numero_os);
    const longe = dono(3000) === faz ? 3103 : 3004, onde = rf.indexOf(longe);
    console.log('   rota de quem faz cavalete:', rf.join(' '), '| o de longe é o', longe);
    confere(onde === rf.length - 1, 'o serviço que está longe fica por ÚLTIMO, nunca no meio da rota — mesmo vencendo no dia');
    confere(de.get(String(longe)).origem === 'solto', '...e sai marcado como SOLTO: está na lista do login, mas fora do grupo dele');
    // (o 3105 também pode sair solto: neste cenário de mentira ele cai numa rua que dá 5 km de volta até os vizinhos)
    const fora = plano.filter(p => p.origem !== 'sugerido');
    confere(fora.length >= 1 && fora.every(p => p.origem === 'solto' && [longe, 3105].includes(+p.numero_os)), 'fora dele (e do 3105) nada é separado: cada bairro é um grupo inteiro');
    confere(new RegExp(fora.length + ' ficaram fora do grupo principal do login \\(0 em outros grupos, ' + fora.length + ' soltos\\)').test(t), 'a mensagem do Sugerir diz quantos ficaram fora do grupo');
    const blocos = rf.map(os => os >= 3100 ? 'B' : 'A').join('').replace(/(.)\1+/g, '$1');
    confere(blocos.length <= 2, 'a rota não vai a um bairro, atravessa para o outro e volta (' + blocos + ')');
    const ordens = [V1, V2, D1].map(e => rotaDe(e).map(p => p.ordem));
    confere(ordens.every(o => o.every((x, i) => x === i)), 'a ordem de cada login é 0,1,2… sem buraco');
    const fimB = rotaDe(dB).filter(p => p.origem === 'sugerido').slice(-2).map(p => +p.numero_os).sort();
    confere(fimB[0] === 3200 && fimB[1] === 3201, 'os sem ponto no mapa ficam no fim do grupo principal');

    await page.locator('button', { hasText: /^Sugerir$/ }).click(); await page.waitForTimeout(1500);
    confere(/Nada novo para distribuir/.test(await corpo()), 'Sugerir de novo não duplica nada');

    // A ROTA PRONTA NO GOOGLE MAPS
    await page.locator(`[data-equipe="${dA}"]`).click(); await page.waitForTimeout(300);
    confere(/faz: VAZAMENTO DE ÁGUA/.test(await corpo()), 'o login escolhido diz o que faz, pela marcação');
    const rA = rotaDe(dA), links = await page.locator('[data-rota-maps] a').evaluateAll(as => as.map(a => ({ txt: a.innerText, href: a.href })));
    console.log('   links do Maps (' + rA.length + ' paradas):', links.map(l => l.txt).join(' | '));
    confere(rA.length >= 13 && links.length === 2, 'rota de ' + rA.length + ' paradas vira 2 links (10 paradas por link)');
    const q = h => new URL(h).searchParams, pt = p => `${p.lat},${p.lon}`;
    const l1 = q(links[0].href), l2 = q(links[1].href);
    confere(links[0].href.startsWith('https://www.google.com/maps/dir/?api=1') && l1.get('travelmode') === 'driving', 'é o link de rota do Google Maps, de carro');
    confere(l1.get('origin') === pt(rA[0]) && l1.get('destination') === pt(rA[10]) && l1.get('waypoints').split('|').length === 9, 'sem canteiro, o 1º link sai da 1ª parada e leva 9 no meio + o destino (paradas 1 a 11)');
    confere(l1.get('waypoints').split('|').every((w, i) => w === pt(rA[i + 1])), '...na ordem do itinerário');
    confere(/paradas 1 a 11/.test(links[0].txt) && new RegExp('paradas 12 a ' + rA.length).test(links[1].txt), '...e os botões dizem quais paradas cada um cobre');
    confere(l2.get('origin') === l1.get('destination') && l2.get('destination') === pt(rA[rA.length - 1]), 'o 2º link sai de onde o 1º terminou');
    confere(links.every(l => l.href.length < 2048), 'nenhum link passa do limite do Maps (2.048 caracteres)');
    await page.locator(`[data-equipe="${dB}"]`).click(); await page.waitForTimeout(300);
    const lb = await page.locator('[data-rota-maps] a').evaluateAll(as => as.map(a => a.href));
    confere(/RUA SEM PONTO, \d, BETA, SAO PAULO, SP/.test(q(lb[0]).get('destination')), 'parada sem ponto no mapa entra pelo endereço escrito');
    // o login que tem o solto: a rota do grupo NÃO passa por ele, e ele tem o link dele
    await page.locator(`[data-equipe="${faz}"]`).click(); await page.waitForTimeout(300);
    const lf = await page.locator('[data-rota-maps] a').evaluateAll(as => as.map(a => ({ txt: a.innerText, href: a.href, ped: a.dataset.pedaco })));
    const ps = de.get(String(longe)), noGrupo = lf.filter(l => l.ped === 'principal'), doSolto = lf.filter(l => l.ped === 'solto');
    console.log('   links de quem tem o solto:', lf.map(l => l.txt).join(' | '));
    confere(noGrupo.length >= 1 && doSolto.length === 1, 'o login com um solto tem a rota do grupo e, à parte, o link do solto');
    confere(noGrupo.every(l => !l.href.includes(`${ps.lat},${ps.lon}`)), 'a rota do grupo NÃO inclui o solto (era isso que esticava a rota)');
    confere(doSolto[0].href.includes(`${ps.lat},${ps.lon}`) && /^soltos · paradas? \d+/.test(doSolto[0].txt), 'o link dos soltos leva ao ponto dele');
    confere(await page.locator('[data-divisa="solto"]').innerText().then(x => /SOLTOS · \d serviços? longe dos outros/.test(x)), 'na lista, uma faixa separa os soltos do grupo');
    await page.locator(`[data-equipe="${E}"]`).click(); await page.waitForTimeout(300);
    const te = await corpo();
    confere(/sem família marcada: não recebe do Sugerir/.test(te) && /Nenhuma OS livre que esta equipe atenda/.test(te) && await page.locator('[data-rota-maps]').count() === 0, 'o login sem família diz isso, e não tem serviço "livre para ele"');
    await page.screenshot({ path: '/home/claude/e2e/out/sugerir_2.png' });

    // ── uma tela só para "quem faz o quê" (Bryan, 11/12/2026) ──
    confere(await page.locator('button', { hasText: /^Frentes$/ }).count() === 0, 'com login marcado, o botão Frentes não aparece mais');
    await page.locator(`[data-equipe="${naoFaz}"]`).click(); await page.waitForTimeout(200);
    await page.locator('button', { hasText: /^Cadastro$/ }).last().click(); await page.waitForTimeout(300);
    const tc = await corpo();
    await page.screenshot({ path: '/home/claude/e2e/out/cadastro_novo.png' });
    confere(await page.locator('[data-cadastro-novo]').count() === 1 && !/Frentes que esta equipe atende/.test(tc) && !/Aplicar esta cobertura/.test(tc) && !/buscar TSS/.test(await page.content()), 'o Cadastro do login não tem mais frentes, serviços nem "aplicar a outras"');
    confere(/O que este login faz:/.test(tc) && await page.locator('[data-faz] b').innerText().then(x => x.length > 3), '...mostra o que foi marcado em Logins e serviços');
    confere(await page.locator('label', { hasText: 'Cabe no dia' }).count() === 1 && await page.locator('input[placeholder="líder"]').count() === 1 && /Sai de/.test(tc), '...e continua com canteiro, cabe no dia, líder e whatsapp');
    await page.locator('input[placeholder="líder"]').fill('FULANO');
    patches.length = 0;
    await page.locator('button', { hasText: /^Salvar$/ }).last().click(); await page.waitForTimeout(500);
    const pc = patches[0] || {};
    console.log('   o Cadastro gravou:', Object.keys(pc).join(', '));
    confere(patches.length === 1 && pc.lider === 'FULANO', 'Salvar o Cadastro grava o líder');
    confere(!['tss_bloqueado', 'tss_extra', 'tipos', 'tipo', 'familias'].some(k => k in pc), '...e NÃO toca no que o login faz (nem nos serviços desmarcados em Logins e serviços)');
    await page.locator('button', { hasText: /^Cadastro$/ }).last().click(); await page.waitForTimeout(300);
    await page.locator('button', { hasText: 'Mudar em Logins e serviços' }).click(); await page.waitForTimeout(500);
    confere(await page.locator('[data-cadastro-novo]').count() === 0 && await page.locator(`[data-atual="${naoFaz}"]`).count() === 1, 'o botão do Cadastro abre Logins e serviços já nesse login');
    await page.screenshot({ path: '/home/claude/e2e/out/sugerir_3.png' });
  }
  console.log('erros de página:', JSON.stringify(erros));
  console.log(falhas.length ? '=== ' + falhas.length + ' FALHA(S) ===' : '=== PASSOU ===');
  await b.close();
})();
