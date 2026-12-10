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
  const aberto = () => page.evaluate(() => document.querySelector('[data-mapa-grande]').dataset.mapaGrande === '1');
  const pinos = () => page.locator('circle[data-os]').count();
  const p0 = await tam();
  console.log('na página:', JSON.stringify(p0), '| pinos', await pinos());
  await page.screenshot({ path: '/home/claude/e2e/out/mapag_0_pagina.png' });

  // 1. pelo botão
  await page.locator('button', { hasText: 'Abrir mapa grande' }).click(); await page.waitForTimeout(400);
  const p1 = await tam();
  confere(await aberto(), 'o botão abre a janela');
  confere(p1.w > p0.w * 1.8 && p1.h > p0.h, 'o mapa cresce de ' + p0.w + 'x' + p0.h + ' para ' + p1.w + 'x' + p1.h);
  const cobre = await page.evaluate(() => { const r = document.querySelector('[data-mapa-grande]').getBoundingClientRect(); return r.width > innerWidth * 0.94 && r.height > innerHeight * 0.93; });
  confere(cobre, 'a janela ocupa a tela (não ficou presa dentro da página)');
  await page.screenshot({ path: '/home/claude/e2e/out/mapag_1_aberto.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  confere(!(await aberto()), 'Esc fecha');
  confere(JSON.stringify(await tam()) === JSON.stringify(p0), 'fechado, o mapa volta ao tamanho da página');

  // 2. escolhendo um setor na lista
  await page.locator('button', { hasText: 'Setor 177' }).first().click(); await page.waitForTimeout(600);
  confere(await aberto(), 'escolher um setor abre a janela');
  confere(await page.locator('b', { hasText: 'Setor 177' }).count() > 0, 'a janela mostra o que há no setor 177');
  const vb = await page.evaluate(() => document.querySelector('svg polygon').ownerSVGElement.getAttribute('viewBox'));
  confere(parseFloat(vb.split(' ')[2]) < 400, 'o mapa está enquadrado no setor (' + vb + ')');
  await page.waitForTimeout(300);
  const ruas = await page.evaluate(() => [...document.querySelectorAll('path[data-c]')].reduce((t, p) => t + (p.getAttribute('d') || '').length, 0));
  console.log('ruas desenhadas no setor aberto (tamanho do traçado):', ruas, '| nomes:', await page.locator('textPath').count());
  await page.screenshot({ path: '/home/claude/e2e/out/mapag_2_setor.png' });
  // aproximar dentro da janela
  const r = await page.evaluate(() => { const q = document.querySelector('svg polygon').ownerSVGElement.parentNode.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
  await page.mouse.move(r.x, r.y); for (let i = 0; i < 7; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(40); }
  await page.waitForTimeout(500);
  console.log('aproximando na janela: nomes de rua na tela =', await page.locator('textPath').count());
  await page.screenshot({ path: '/home/claude/e2e/out/mapag_3_perto.png' });

  // 3. Esc sai do setor, depois da janela
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  confere(await aberto() && await page.locator('b', { hasText: 'Setor 177' }).count() === 0, 'primeiro Esc: volta ao mapa todo, janela continua');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  confere(!(await aberto()), 'segundo Esc: fecha a janela');

  // 4. clicar fora e o botão Fechar
  await page.locator('button', { hasText: 'Abrir mapa grande' }).click(); await page.waitForTimeout(300);
  await page.mouse.click(4, 450); await page.waitForTimeout(300);
  confere(!(await aberto()), 'clicar fora fecha');
  await page.locator('button', { hasText: 'Abrir mapa grande' }).click(); await page.waitForTimeout(300);
  await page.locator('button', { hasText: '✕ Fechar' }).click(); await page.waitForTimeout(300);
  confere(!(await aberto()), 'o botão Fechar fecha');
  confere(await page.evaluate(() => document.body.style.overflow !== 'hidden'), 'a página volta a rolar depois de fechar');

  // 5. família escolhida na página continua valendo dentro da janela
  const antes = await pinos();
  await page.locator('[data-mapa-grande] button').nth(1).click(); await page.waitForTimeout(400);   // a primeira família da lista
  const filtrado = await pinos();
  await page.locator('button', { hasText: 'Abrir mapa grande' }).click(); await page.waitForTimeout(400);
  confere(await pinos() === filtrado, 'o filtro de família é o mesmo dentro e fora (' + antes + ' -> ' + filtrado + ' pinos)');
  console.log('erros de página:', JSON.stringify(erros));
  console.log(falhas.length ? '=== ' + falhas.length + ' FALHA(S) ===' : '=== PASSOU ===');
  await b.close();
})();
