// O Sugerir novo da aba Itinerário: itinera TUDO o que algum login marcado faz,
// dividindo por proximidade. Dois bairros a ~12 km um do outro, dois logins de
// vazamento: cada um tem de ficar com um bairro inteiro.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { abrir } = require('/home/claude/e2e/e2e.js');
const falhas = [];
const confere = (ok, o) => { console.log((ok ? 'OK    ' : 'FALHA ') + o); if (!ok) falhas.push(o); };
const antigo = process.argv.includes('--antigo');

const V1 = 'SAN INT - A - V1', V2 = 'SAN INT - B - V2', D1 = 'SAN INT - C - D1', X = 'SAN INT - D - X', P = 'SAN INT - E - P';
const eq = (nome, tipo, familias, mais = {}) => ({ nome, tipo, tipos: tipo === 'OUTROS' ? [] : [tipo], lider: null, os_por_dia: 5, ativa: true, tss_extra: [], tss_bloqueado: [], canteiro_id: null, familias: antigo ? null : familias, ...mais });
// quem desmarcou o cavalete: o V1, ou (--troca) o V2 — numa das duas o login que não faz é justamente o do bairro
const troca = process.argv.includes('--troca'), naoFaz = troca ? V2 : V1, faz = troca ? V1 : V2;
const blq = n => ({ tss_bloqueado: !antigo && n === naoFaz ? ['CAVALETE VAZANDO'] : [] });
const EQUIPES = [eq(V1, 'VAZAMENTO', ['VAZAMENTO DE ÁGUA'], blq(V1)), eq(V2, 'VAZAMENTO', ['VAZAMENTO DE ÁGUA'], blq(V2)),
  eq(D1, 'DESOBSTRUÇÃO', ['DESOBSTRUÇÃO']), eq(X, 'VAZAMENTO', null), eq(P, 'VAZAMENTO', ['VAZAMENTO DE ÁGUA'], { ativa: false })];
const COORD = [];   // coord_manual: rua, numero, lat, lon
const LINHAS = [];
const poe = (os, tss, fam, rua, num, sf, resid, lat, lon) => { LINHAS.push({ os: String(os), tss, fam, rua, num: String(num), sf, resid }); if (lat != null) COORD.push({ rua, numero: num, lat, lon, criado_em: '2026-12-01T10:00:00Z', origem: 'mao', extensao_m: null }); };
for (let i = 0; i < 10; i++) poe(3000 + i, i === 4 ? 'CAVALETE VAZANDO' : 'VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 'RUA ALFA', i + 1, '259', i === 9 ? '2h,0m' : '5d,0h,0m', -23.700 + i * 0.001, -46.700);
for (let i = 0; i < 6; i++) poe(3100 + i, i === 3 ? 'CAVALETE VAZANDO' : 'VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 'RUA BETA', i + 1, '300', '5d,0h,0m', -23.800 + i * 0.001, -46.750);
for (let i = 0; i < 2; i++) poe(3200 + i, 'VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 'RUA SEM PONTO', i + 1, '300', '5d,0h,0m', null, null);
for (let i = 0; i < 5; i++) poe(3300 + i, 'DESOBSTRUIR RAMAL DE ESGOTO', 'DESOBSTRUÇÃO', 'RUA ALFA', 20 + i, '259', '5d,0h,0m', -23.702 + i * 0.001, -46.701);
for (let i = 0; i < 4; i++) poe(3400 + i, 'TROCAR HIDROMETRO', 'HIDRÔMETRO', 'RUA BETA', 30 + i, '300', '5d,0h,0m', -23.801 + i * 0.001, -46.751);

(async () => {
  const b = await chromium.launch();
  const { page, erros, rows } = await abrir(b);
  const modelo = { ...rows[0] }; rows.length = 0;
  for (const l of LINHAS) rows.push({ ...modelo, 'Número OS': l.os, TSS: l.tss, 'Família': l.fam, PDE: '', 'Endereço': ' ' + l.rua, 'Número': l.num, SF: l.sf, Bairro: l.sf === '259' ? 'ALFA' : 'BETA', 'Tempo Residual': l.resid, 'Data de Competência': '' });
  const posts = [];
  await page.route(u => /supabase\.co\/rest\/v1\/(equipe|v_tss_familia|rpc\/escala_pistas|tss_tipo|canteiro|itinerario|coord_rua|coord_manual)/.test(u.href), async route => {
    const u = new URL(route.request().url()), m = route.request().method();
    const j = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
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
    await page.locator('button', { hasText: /^Sugerir$/ }).click(); await page.waitForTimeout(500);
    const t = await corpo();
    confere(/serviços distribuídos — confira antes de salvar/.test(t) && !/distribuídos entre/.test(t), '...e o Sugerir que roda é o antigo');
    confere(await page.locator('[data-grupo]').count() === 0, '...com a lista de equipes por frente, como era');
  } else {
    confere(await page.locator('[data-sem-login-dia]').getAttribute('data-sem-login-dia') === '4', 'antes de sugerir, a linha de cima acusa 4 serviços sem login que faça');
    confere(await page.locator('label', { hasText: 'Reserva' }).count() === 0, 'a Reserva sai da tela (não há teto)');
    await page.locator('button', { hasText: /^Sugerir$/ }).click(); await page.waitForTimeout(600);
    const t = await corpo();
    confere(/23 serviços distribuídos entre 3 logins/.test(t), 'distribui os 23 que algum login faz, entre os 3 logins marcados e ativos');
    confere(/4 sem nenhum login que faça/.test(t), '...diz que 4 ficaram sem login');
    confere(/1 login\(s\) ainda sem marcação não receberam nada/.test(t), '...e que 1 login sem marcação ficou de fora');
    const g = async tit => page.locator(`[data-grupo^="${tit}"]`).innerText().catch(() => '');
    confere(/· 3/.test(await g('COM SERVIÇO')) && /V1/.test(await g('COM SERVIÇO')) && /D1/.test(await g('COM SERVIÇO')), 'a lista mostra os 3 logins com serviço no dia');
    confere(/X/.test(await g('FALTA MARCAR')) && !/ P\b/.test(t.split('EQUIPES')[1].split('Escolha')[0] || ''), 'o não marcado aparece em "falta marcar"; o inativo não aparece');
    await page.screenshot({ path: '/home/claude/e2e/out/sugerir_1.png' });

    await page.locator('button', { hasText: /^Salvar$/ }).click(); await page.waitForTimeout(700);
    const plano = posts[0] || [];
    const de = new Map(plano.map(p => [p.numero_os, p]));
    const dono = os => de.get(String(os))?.equipe;
    confere(plano.length === 23, 'Salvar grava as 23 linhas (' + plano.length + ')');
    confere(!plano.some(p => p.equipe === X || p.equipe === P), 'nada para o login sem marcação nem para o inativo');
    confere(![3400, 3401, 3402, 3403].some(os => de.has(String(os))), 'o hidrômetro, que ninguém faz, não entra');
    confere([3300, 3301, 3302, 3303, 3304].every(os => dono(os) === D1), 'a desobstrução vai toda para o login de desobstrução');
    const alfa = [3000, 3001, 3002, 3003, 3005, 3006, 3007, 3008, 3009], beta = [3100, 3101, 3102, 3104, 3105];
    const dA = dono(3000), dB = dono(3100);
    console.log('   bairro ALFA →', dA, '| bairro BETA →', dB, '| cavaletes →', dono(3004), dono(3103), '| sem ponto →', dono(3200), dono(3201));
    confere(dA && dB && dA !== dB && [V1, V2].includes(dA) && [V1, V2].includes(dB), 'os dois logins de vazamento ficam com bairros diferentes');
    confere(alfa.every(os => dono(os) === dA), 'o bairro ALFA inteiro fica com um login só (9 serviços)');
    confere(beta.every(os => dono(os) === dB), 'o bairro BETA inteiro fica com o outro (5 serviços) — sem dividir meio a meio');
    // há um cavalete em cada bairro: um deles está no bairro de quem desmarcou, e tem de atravessar
    confere(dono(3004) === faz && dono(3103) === faz, 'os dois cavaletes vão para quem faz (' + faz.slice(-2) + '), inclusive o que está no bairro do login que desmarcou esse serviço');
    confere(dono(3200) === dB && dono(3201) === dB, 'os dois sem ponto no mapa vão com quem ficou com o setor deles');
    const rotaA = plano.filter(p => p.equipe === dA && alfa.includes(+p.numero_os)).sort((a, b) => a.ordem - b.ordem).map(p => +p.numero_os);
    console.log('   rota do login do ALFA:', rotaA.join(' '));
    confere(rotaA[0] === 3009, 'na rota, o que vence no dia vem primeiro (OS 3009)');
    confere(rotaA.slice(1).every((os, i, a) => i === 0 || os < a[i - 1]), '...e o resto segue pelo mais perto, sem ir e voltar na rua');
    const ordens = [V1, V2, D1].map(e => plano.filter(p => p.equipe === e).map(p => p.ordem).sort((a, b) => a - b));
    confere(ordens.every(o => o.every((x, i) => x === i)), 'a ordem de cada login é 0,1,2… sem buraco');
    const semPonto = plano.filter(p => p.equipe === dB).sort((a, b) => a.ordem - b.ordem).slice(-2).map(p => +p.numero_os).sort();
    confere(semPonto[0] === 3200 && semPonto[1] === 3201, 'os sem ponto no mapa ficam no fim da rota');

    await page.locator('button', { hasText: /^Sugerir$/ }).click(); await page.waitForTimeout(400);
    confere(/Nada novo para distribuir/.test(await corpo()), 'Sugerir de novo não duplica nada');
    await page.locator(`[data-equipe="${dA}"]`).click(); await page.waitForTimeout(300);
    confere(/faz: VAZAMENTO DE ÁGUA/.test(await corpo()), 'o login escolhido diz o que faz, pela marcação');
    await page.screenshot({ path: '/home/claude/e2e/out/sugerir_2.png' });
  }
  console.log('erros de página:', JSON.stringify(erros));
  console.log(falhas.length ? '=== ' + falhas.length + ' FALHA(S) ===' : '=== PASSOU ===');
  await b.close();
})();
