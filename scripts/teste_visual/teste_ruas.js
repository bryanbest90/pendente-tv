// As ruas no Mapa: de longe nada, aproximando aparecem por classe,
// e os nomes só onde cabem. Tira retratos para olhar.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { abrir } = require('/home/claude/e2e/e2e.js');
const claro = process.argv.includes('--claro');
(async () => {
  const b = await chromium.launch();
  const { page, erros } = await abrir(b);
  if (claro) { await page.addInitScript(() => { try { localStorage.setItem('pt-tema', 'claro'); } catch {} }); await page.reload(); }
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.waitForSelector('text=FORA DO PRAZO', { timeout: 20000 });
  await page.locator('button', { hasText: /^Mapa$/ }).first().click();
  await page.waitForSelector('svg polygon[data-setor]', { timeout: 15000 });
  await page.waitForTimeout(900);
  const estado = () => page.evaluate(() => {
    const g = document.querySelector('g[data-nomes]').parentNode;
    const d = [...g.querySelectorAll('path[data-c]')].map(p => [p.dataset.c, (p.getAttribute('d') || '').length]);
    const nomes = [...g.querySelectorAll('textPath')].map(t => t.textContent);
    const txt = g.querySelector('text[data-px]');
    const alt = txt ? txt.getBoundingClientRect() : null;
    return { d: Object.fromEntries(d), nomes: nomes.length, exemplo: nomes.slice(0, 6), vb: document.querySelector('svg polygon').ownerSVGElement.getAttribute('viewBox') };
  });
  const vp = await page.locator('svg polygon[data-setor]').first().evaluate(el => { const r = el.ownerSVGElement.parentNode.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  // o ponto do desenho com mais rua, passado para a tela
  const U = (process.env.ALVO || '700,330').split(',').map(Number);
  const alvo = await page.evaluate(([ux, uy]) => { const svg = document.querySelector('svg polygon').ownerSVGElement; const p = svg.createSVGPoint(); p.x = ux; p.y = uy; const q = p.matrixTransform(svg.getScreenCTM()); return { x: q.x, y: q.y }; }, U);
  console.log('de longe:', JSON.stringify(await estado()));
  await page.screenshot({ path: '/home/claude/e2e/out/ruas_0.png' });
  let n = 0;
  for (const passos of [6, 4, 4, 4, 4]) {
    await page.mouse.move(alvo.x, alvo.y);
    for (let i = 0; i < passos; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(40); }
    await page.waitForTimeout(500);
    n++;
    console.log('zoom ' + n + ':', JSON.stringify(await estado()));
    await page.screenshot({ path: '/home/claude/e2e/out/ruas_' + n + '.png', clip: { x: vp.x, y: vp.y, width: vp.w, height: vp.h } });
  }
  // arrastar: as linhas acompanham, os nomes se refazem quando para
  await page.mouse.move(alvo.x, alvo.y); await page.mouse.down();
  await page.mouse.move(alvo.x - 260, alvo.y + 120, { steps: 12 }); await page.mouse.up();
  await page.waitForTimeout(500);
  console.log('depois de arrastar:', JSON.stringify(await estado()));
  await page.screenshot({ path: '/home/claude/e2e/out/ruas_arrasto.png', clip: { x: vp.x, y: vp.y, width: vp.w, height: vp.h } });
  // clicar num setor continua funcionando com as ruas por cima
  console.log('erros de página:', JSON.stringify(erros));
  await b.close();
})();
