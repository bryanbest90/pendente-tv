// O mapa grande: abre pelo botão e ao escolher um setor, ocupa a tela,
// mostra o que há no setor, e fecha por Esc / botão / clique fora.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { abrir } = require('/home/claude/e2e/e2e.js');
const fs = require('fs');
const txt = fs.readFileSync('/home/claude/pendente-tv/src/data/mapaSetores.js', 'utf8').replace(/export\s+const\s+/g, 'var ');
const { PROJ, MAPA_SETORES } = new Function(txt + '\nreturn {PROJ, MAPA_SETORES};')();
const falhas = [];
const confere = (ok, o) => { console.log((ok ? 'OK    ' : 'FALHA ') + o); if (!ok) falhas.push(o); };
(async () => {
  const b = await chromium.launch();
  const { page, erros, rows } = await abrir(b);
  // a carteira do teste ganha setores de verdade e um ponto perto do centro de cada um
  const alvos = MAPA_SETORES.setores.filter(s => ['177', '176', '178', '259'].includes(String(s.setor)));
  const coords = [];
  rows.forEach((r, i) => {
    const s = alvos[i % alvos.length]; r['SF'] = String(s.setor);
    const x = s.cx + ((i * 7) % 11 - 5) * 0.6, y = s.cy + ((i * 5) % 9 - 4) * 0.6;
    coords.push({ numero_os: r['Número OS'], tss: r['TSS'], la: PROJ.latA - y / PROJ.s, lo: PROJ.lonA + x / (PROJ.s * PROJ.K) });
  });
  await page.route(u => /v_pendente_mapa/.test(u.href), route => route.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'content-range': '0-0/0', 'access-control-allow-origin': '*' }, body: JSON.stringify(coords) }));
  await page.reload();
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.waitForSelector('text=FORA DO PRAZO', { timeout: 20000 });
  await page.locator('button', { hasText: /^Mapa$/ }).first().click();
  await page.waitForSelector('svg polygon[data-setor]', { timeout: 15000 });
  await page.waitForTimeout(700);
  const tam = () => page.evaluate(() => { const r = document.querySelector('svg polygon').ownerSVGElement.parentNode.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
  // vermelho e verde do MESMO tamanho na tela (pedido do Bryan, 11/12/2026)
  const bolas = await page.evaluate(() => { const d = f => [...document.querySelectorAll('circle[data-os][data-fora="' + f + '"]')].map(c => +c.getBoundingClientRect().width.toFixed(1)); return { fora: d('1'), prazo: d('0') }; });
  console.log('   largura dos pontos na tela (px): fora', [...new Set(bolas.fora)].join(','), '· no prazo', [...new Set(bolas.prazo)].join(','));
  confere(bolas.fora.length > 0 && bolas.prazo.length > 0 && new Set([...bolas.fora, ...bolas.prazo]).size === 1, 'ponto fora do prazo e ponto no prazo têm o mesmo tamanho na tela');
  confere(await page.evaluate(() => !/ponto maior/.test(document.body.innerText)), 'a legenda não diz mais "ponto maior"');
  const aberto = () => page.evaluate(() => !!document.querySelector('[data-mapa-grande]'));
  const noPendente = async () => !(await aberto()) && await page.locator('text=FORA DO PRAZO').count() > 0;
  const pinos = () => page.locator('circle[data-os]').count();
  const abrirMapa = async () => { await page.locator('button', { hasText: /^Mapa$/ }).first().click(); await page.waitForSelector('svg polygon[data-setor]'); await page.waitForTimeout(500); };

  // 1. a aba já abre na janela
  const p1 = await tam();
  confere(await aberto(), 'a aba Mapa abre direto na janela');
  confere(p1.w > 800 && p1.h > 700, 'o mapa tem ' + p1.w + 'x' + p1.h + ' numa tela de 1500x900');
  const cobre = await page.evaluate(() => { const r = document.querySelector('[data-mapa-grande]').getBoundingClientRect(); return r.width > innerWidth * 0.94 && r.height > innerHeight * 0.93; });
  confere(cobre, 'a janela ocupa a tela');
  confere(await pinos() === 12, 'os 12 serviços estão no mapa');
  confere(await page.locator('[data-mapa-grande] >> text=com ponto no mapa').count() === 1, 'os números da carteira estão dentro da janela');
  confere(await page.locator('button', { hasText: 'Abrir mapa grande' }).count() === 0, 'não existe mais o botão de abrir');
  await page.screenshot({ path: '/home/claude/e2e/out/mapag_1_aberto.png' });

  // 2. Fechar volta para o Pendente
  await page.locator('button', { hasText: '✕ Fechar' }).click(); await page.waitForTimeout(500);
  confere(await noPendente(), 'Fechar volta para a aba Pendente');
  confere(await page.evaluate(() => document.body.style.overflow !== 'hidden'), 'o Pendente rola normalmente depois de fechar');

  // 3. clicar fora NÃO fecha
  await abrirMapa();
  await page.mouse.click(4, 450); await page.waitForTimeout(300);
  confere(await aberto(), 'clicar fora da janela não fecha');

  // 4. setor: abre com o detalhe, Esc volta ao mapa todo, Esc de novo vai para o Pendente
  await page.locator('button', { hasText: 'Setor 177' }).first().click(); await page.waitForTimeout(600);
  confere(await page.locator('b', { hasText: 'Setor 177' }).count() > 0, 'escolher um setor mostra o que há nele');
  const vb = await page.evaluate(() => document.querySelector('svg polygon').ownerSVGElement.getAttribute('viewBox'));
  confere(parseFloat(vb.split(' ')[2]) < 400, 'o mapa enquadra o setor (' + vb + ')');
  const ruas = await page.evaluate(() => [...document.querySelectorAll('path[data-c]')].reduce((t, p) => t + (p.getAttribute('d') || '').length, 0));
  confere(ruas > 20000, 'o setor já abre com as ruas desenhadas (' + ruas + ')');
  await page.screenshot({ path: '/home/claude/e2e/out/mapag_2_setor.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  confere(await aberto() && await page.locator('b', { hasText: 'Setor 177' }).count() === 0, 'primeiro Esc: volta ao mapa todo, janela continua');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  confere(await noPendente(), 'segundo Esc: volta para o Pendente');

  // 5. de volta ao Mapa, tudo funciona de novo (a janela não ficou presa nem duplicada)
  await abrirMapa();
  confere(await page.locator('[data-mapa-grande]').count() === 1 && await pinos() === 12, 'reabrir a aba traz a janela inteira de novo');
  await page.locator('[data-mapa-grande] button', { hasText: 'DESOBSTRUÇÃO' }).first().click(); await page.waitForTimeout(400);
  confere(await pinos() === 8, 'o filtro de família funciona dentro da janela (12 -> ' + await pinos() + ')');
  console.log('erros de página:', JSON.stringify(erros));
  console.log(falhas.length ? '=== ' + falhas.length + ' FALHA(S) ===' : '=== PASSOU ===');
  await b.close();
})();
