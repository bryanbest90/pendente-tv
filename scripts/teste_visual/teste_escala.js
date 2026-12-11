// A janela "Logins e serviços" da aba Itinerário: escolhe o login, marca a
// família; cada clique grava. A máxima (família sem login) fica na faixa de cima.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { abrir } = require('/home/claude/e2e/e2e.js');
const falhas = [];
const confere = (ok, o) => { console.log((ok ? 'OK    ' : 'FALHA ') + o); if (!ok) falhas.push(o); };
const semColuna = process.argv.includes('--sem-coluna'), semFuncao = process.argv.includes('--sem-funcao');

const SERV = [['VAZAMENTO DE AGUA NO PASSEIO', 'VAZAMENTO DE ÁGUA', 28], ['VAZAMENTO DE AGUA NO LEITO', 'VAZAMENTO DE ÁGUA', 9], ['CAVALETE VAZANDO', 'VAZAMENTO DE ÁGUA', 5],
  ['DESOBSTRUIR RAMAL DE ESGOTO', 'DESOBSTRUÇÃO', 18], ['DESOBSTRUIR REDE DE ESGOTO', 'DESOBSTRUÇÃO', 7],
  ['REPOR PASSEIO CIMENTADO', 'REPOSIÇÃO', 19], ['REPOR CAPA ASFALTICA', 'REPOSIÇÃO', 11],
  ['LIGACAO DE AGUA', 'LIGAÇÃO DE ÁGUA', 10], ['CONSERTAR RAMAL DE ESGOTO', 'ESGOTO', 8], ['TROCAR HIDROMETRO', 'HIDRÔMETRO', 6]];
const eq = (nome, tipo, mais = {}) => { const o = { nome, tipo, tipos: tipo === 'OUTROS' ? [] : [tipo], lider: null, os_por_dia: 5, ativa: true, tss_extra: [], tss_bloqueado: [], canteiro_id: null, ...mais }; if (!semColuna && !('familias' in o)) o.familias = null; return o; };
const EQUIPES = [eq('SAN INT - VAZAMENTO - GUSTAVO', 'VAZAMENTO'), eq('SAN INT - VAZAMENTO - JOSUE RODRIGUES', 'VAZAMENTO'),
  eq('SAN INT - REPOSICAO - MARCOS', 'REPOSIÇÃO', semColuna ? {} : { familias: ['REPOSIÇÃO'], tss_bloqueado: ['REPOR CAPA ASFALTICA'] }),
  eq('SAN INT - ASFALTO - CARLOS', 'ASFALTO'), eq('SAN INT - ESGOTO - PEDRO', 'ESGOTO')];
const PISTAS = { ate: '2026-12-09', dias: 15, logins: [
  { login: 'SAN INT - VAZAMENTO - GUSTAVO', lider: 'AILSON DA SILVA ARAUJO', lider_desde: '2026-12-02', trocou: true, ultimo_dia: '2026-12-09', dias: 13, total: 60, tss: { 'DESOBSTRUIR RAMAL DE ESGOTO': [40, 25], 'VAZAMENTO DE AGUA NO PASSEIO': [20, 0] } },
  { login: 'SAN INT - VAZAMENTO - JOSUE RODRIGUES', lider: 'JOSUE RODRIGUES DE SOUSA', lider_desde: '2026-11-25', trocou: false, ultimo_dia: '2026-12-09', dias: 12, total: 56, tss: { 'VAZAMENTO DE AGUA NO PASSEIO': [50, 18], 'CAVALETE VAZANDO': [6, 2] } },
  { login: 'SAN INT - REPOSICAO - MARCOS', lider: 'MARCOS LIMA', lider_desde: '2026-11-25', trocou: false, ultimo_dia: '2026-12-09', dias: 11, total: 30, tss: { 'REPOR PASSEIO CIMENTADO': [30, 10] } },
  { login: 'SAN INT - ASFALTO - CARLOS', lider: 'CARLOS SOUZA', lider_desde: '2026-11-25', trocou: false, ultimo_dia: '2026-12-02', dias: 6, total: 22, tss: { 'REPOR CAPA ASFALTICA': [22, 0] } },
  { login: 'SAN INT-PROG - TIAGO ALVES (PROVISORIO)', lider: 'FERNANDA DE SOUZA INACIO', lider_desde: '2026-12-05', trocou: false, ultimo_dia: '2026-12-09', dias: 4, total: 12, tss: { 'LIGACAO DE AGUA': [12, 12] } }] };

(async () => {
  const b = await chromium.launch();
  const { page, erros, rows } = await abrir(b);
  const modelo = { ...rows[0] }; rows.length = 0; let n = 5000;
  for (const [tss, fam, q] of SERV) for (let i = 0; i < q; i++) rows.push({ ...modelo, 'Número OS': String(n++), TSS: tss, 'Família': fam, PDE: '', 'Número': String(n) });
  const gravados = []; let falhar = false;
  await page.route(u => /supabase\.co\/rest\/v1\/(equipe|rpc\/escala_pistas|tss_tipo|canteiro|itinerario)/.test(u.href), async route => {
    const u = new URL(route.request().url()), m = route.request().method();
    const j = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.endsWith('/rpc/escala_pistas')) return semFuncao ? j({ code: 'PGRST202', message: 'not found' }, 404) : j(PISTAS);
    if (u.pathname.endsWith('/equipe')) {
      if (m === 'GET') return j(EQUIPES);
      const corpo = JSON.parse(route.request().postData() || '{}');
      if (falhar && m !== 'GET') return j({ code: 'XX000', message: 'falha de teste' }, 500);
      if (m === 'PATCH') { const nome = decodeURIComponent((u.search.match(/nome=eq\.([^&]+)/) || [])[1] || ''); gravados.push({ m, nome, corpo }); const e = EQUIPES.find(x => x.nome === nome) || eq(nome, 'OUTROS'); return j([{ ...e, ...corpo }]); }
      if (m === 'POST') { gravados.push({ m, nome: corpo[0].nome, corpo: corpo[0] }); return j([{ ...eq(corpo[0].nome, 'OUTROS'), ...corpo[0] }]); }
    }
    return j([]);
  });
  await page.reload();
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.waitForSelector('text=FORA DO PRAZO', { timeout: 20000 });
  await page.locator('button', { hasText: /^Itinerário$/ }).first().click();
  await page.locator('button', { hasText: 'Logins e serviços' }).click();
  await page.waitForSelector('[data-escala]'); await page.waitForTimeout(700);
  const login = n => page.locator(`[data-escala] [data-login="${n}"]`);
  const fam = f => page.locator(`[data-escala] button[data-fam="${f}"]`);
  const on = async f => await fam(f).getAttribute('data-on');
  const txt = () => page.locator('[data-escala]').innerText();
  const sem = async () => +(await page.locator('[data-sem-login]').getAttribute('data-sem-login'));
  const G = 'SAN INT - VAZAMENTO - GUSTAVO', J = 'SAN INT - VAZAMENTO - JOSUE RODRIGUES', M = 'SAN INT - REPOSICAO - MARCOS', A = 'SAN INT - ASFALTO - CARLOS', T = 'SAN INT-PROG - TIAGO ALVES (PROVISORIO)';
  await page.screenshot({ path: '/home/claude/e2e/out/escala_1.png' });

  if (semColuna) {
    confere(/não tem a coluna nova/.test(await txt()), 'sem a coluna no banco: a janela diz para rodar o SQL');
    await login(G).click(); await page.waitForTimeout(200);
    confere(await fam('DESOBSTRUÇÃO').isDisabled(), '...e não deixa marcar');
    confere(gravados.length === 0, '...nem grava nada');
  } else if (semFuncao) {
    confere(await page.locator('[data-escala] [data-login]').count() === 5, 'sem a função: os 5 logins do cadastro aparecem assim mesmo');
    await login(G).click(); await page.waitForTimeout(200); await fam('DESOBSTRUÇÃO').click(); await page.waitForTimeout(500);
    confere(await on('DESOBSTRUÇÃO') === '1' && gravados.length === 1, '...e marcar funciona');
    confere(!/fez \d+/.test(await txt()), '...só não aparece o "fez N"');
  } else {
    const t0 = await txt();
    confere(await page.locator('[data-escala] [data-login]').count() === 5, 'na lista: 4 do cadastro que foram para a rua + 1 fora do cadastro (o parado fica recolhido)');
    confere(/1 de 5 marcados/.test(t0), 'o contador diz quantos já foram marcados');
    confere(/Escolha um login na lista/.test(t0) && await page.locator('[data-escala] button[data-fam]').count() === 0, 'sem login escolhido, não há família para marcar');
    confere(await login(M).innerText().then(t => /REPOSIÇÃO \(menos 1\)/.test(t)), 'login já marcado mostra na lista o que faz: REPOSIÇÃO (menos 1)');
    confere(await login(G).innerText().then(t => /falta marcar/.test(t) && /AILSON DA SILVA ARAUJO/.test(t)), 'login não marcado diz "falta marcar" e mostra quem usa');
    const sem0 = await sem();
    console.log('   sem login no começo:', sem0);
    confere(sem0 >= 6 && /Sem nenhum login que faça:.*HIDRÔMETRO \(6 serviços\)/.test(t0), 'a faixa de cima diz que família está sem login');
    confere(await page.locator('[data-escala] button', { hasText: /Salvar/ }).count() === 0, 'não existe botão Salvar');

    // passo 1: o login · passo 2: a família
    await login(G).click(); await page.waitForTimeout(200);
    const t1 = await txt();
    confere(/Quem está usando: AILSON DA SILVA ARAUJO — assumiu em 02\/12/.test(t1.replace(/\n/g, ' ')), 'escolhido o login: quem usa e desde quando');
    confere(await fam('DESOBSTRUÇÃO').innerText().then(t => /fez 25 nos últimos 5 dias/.test(t)), 'a família que ele fez nos últimos 5 dias diz quantos');
    confere(await fam('VAZAMENTO DE ÁGUA').innerText().then(t => !/fez/.test(t)), '...e a do nome do login, que quem usa hoje não faz, não diz nada');
    confere(await fam('HIDRÔMETRO').innerText().then(t => t.trim() === 'HIDRÔMETRO'), 'botão de família sem nada a dizer é só o nome');
    confere(/segue o cadastro antigo \(VAZAMENTO\)/.test(t1), 'enquanto nada é marcado, diz que vale o cadastro antigo');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_2.png' });
    await fam('DESOBSTRUÇÃO').click(); await page.waitForSelector('[data-salvo]', { timeout: 5000 });
    confere(await on('DESOBSTRUÇÃO') === '1', 'um clique marca');
    confere(gravados.length === 1 && gravados[0].m === 'PATCH' && gravados[0].nome === G && JSON.stringify(gravados[0].corpo.familias) === '["DESOBSTRUÇÃO"]', '...e já grava: PATCH com familias = [DESOBSTRUÇÃO]');
    confere(!('ativa' in gravados[0].corpo) && !('tss_extra' in gravados[0].corpo) && !('tipo' in gravados[0].corpo), '...sem mexer em nada mais do cadastro');
    confere(await login(G).innerText().then(t => /DESOBSTRUÇÃO/.test(t) && !/falta marcar/.test(t)), 'a lista passa a mostrar DESOBSTRUÇÃO no login');
    confere(/2 de 5 marcados/.test(await txt()), 'o contador anda');

    // dois cliques seguidos chegam na ordem
    await login(J).click(); await page.waitForTimeout(150);
    await fam('VAZAMENTO DE ÁGUA').click(); await fam('HIDRÔMETRO').click(); await page.waitForSelector('[data-salvo]', { timeout: 5000 });
    const dj = gravados.filter(x => x.nome === J);
    confere(dj.length === 2 && JSON.stringify(dj[1].corpo.familias) === '["VAZAMENTO DE ÁGUA","HIDRÔMETRO"]', 'dois cliques rápidos: dois pedidos, e o último leva as duas famílias');
    confere(!/HIDRÔMETRO/.test(await page.locator('[data-sem-login]').innerText()), 'marcar HIDRÔMETRO tira a família da faixa de cima');

    // serviço por serviço: o asfalto só faz a capa
    await login(A).click(); await page.waitForTimeout(150);
    confere(await page.locator('[data-ver-servicos]').count() === 0, 'sem família marcada, não oferece escolher serviço');
    await fam('REPOSIÇÃO').click(); await page.waitForSelector('[data-salvo]');
    await page.locator('[data-ver-servicos]').click(); await page.waitForTimeout(150);
    await page.locator('[data-tss="REPOR PASSEIO CIMENTADO"] input').click(); await page.waitForSelector('[data-salvo]');
    const da = gravados.filter(x => x.nome === A).pop();
    confere(JSON.stringify(da.corpo.familias) === '["REPOSIÇÃO"]' && JSON.stringify(da.corpo.tss_bloqueado) === '["REPOR PASSEIO CIMENTADO"]', 'tirar um serviço de dentro da família: REPOSIÇÃO com o passeio bloqueado');
    confere(await login(A).innerText().then(t => /REPOSIÇÃO \(menos 1\)/.test(t)), '...e a lista mostra "REPOSIÇÃO (menos 1)"');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_3.png' });

    // login fora do cadastro: o primeiro clique cria
    await login(T).click(); await page.waitForTimeout(150);
    await fam('LIGAÇÃO DE ÁGUA').click(); await page.waitForSelector('[data-salvo]');
    const dt = gravados.filter(x => x.nome === T);
    confere(dt.length === 1 && dt[0].m === 'POST' && dt[0].corpo.tipo === 'OUTROS' && JSON.stringify(dt[0].corpo.familias) === '["LIGAÇÃO DE ÁGUA"]', 'login fora do cadastro é criado no primeiro clique (POST)');
    await fam('LIGAÇÃO DE ÁGUA').click(); await page.waitForSelector('[data-salvo]');
    const dt2 = gravados.filter(x => x.nome === T);
    confere(dt2.length === 2 && dt2[1].m === 'PATCH' && dt2[1].corpo.familias === null, 'desmarcar tudo: PATCH com familias = null, e ele volta a "falta marcar"');
    confere(await login(T).innerText().then(t => /falta marcar/.test(t)), '...na lista também');
    await fam('LIGAÇÃO DE ÁGUA').click(); await page.waitForSelector('[data-salvo]');

    // a busca acha pelo nome da pessoa; o parado aparece pedindo
    await page.locator('[data-escala] input[placeholder^="procurar"]').fill('ailson'); await page.waitForTimeout(150);
    confere(await page.locator('[data-escala] [data-login]').count() === 1 && await login(G).count() === 1, 'a busca acha o login pelo nome de quem usa');
    await page.locator('[data-escala] input[placeholder^="procurar"]').fill(''); await page.waitForTimeout(150);
    await page.locator('[data-escala]').getByText(/mostrar 1 login que não foi para a rua/).click(); await page.waitForTimeout(150);
    confere(await login('SAN INT - ESGOTO - PEDRO').count() === 1, 'o login parado aparece quando se pede');
    const sem1 = await sem();
    console.log('   sem login no fim:', sem1, '(esgoto 8, do login parado)');
    confere(sem1 === 8 && /ESGOTO \(8 serviços\)/.test(await page.locator('[data-sem-login]').innerText()), 'sobra só o ESGOTO, que só tem login parado');

    // gravação que falha: volta ao que estava e diz
    falhar = true;
    await login(M).click(); await page.waitForTimeout(150); await fam('HIDRÔMETRO').click(); await page.waitForTimeout(900);
    confere(/Não gravou SAN INT - REPOSICAO - MARCOS/.test(await txt()) && await on('HIDRÔMETRO') === '0', 'gravação que falha: a marca volta e a tela diz que não gravou');
    falhar = false;

    // fechar e ver o Sugerir obedecer
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    confere(await page.locator('[data-escala]').count() === 0, 'Esc fecha, sem perguntar nada');
    await page.locator('button', { hasText: /^Sugerir$/ }).click(); await page.waitForTimeout(500);
    await page.locator('div', { hasText: /^GUSTAVO$/ }).first().click().catch(() => {}); await page.waitForTimeout(300);
    const corpo = await page.locator('body').innerText();
    const doGustavo = corpo.split('Livres para esta equipe')[0];
    confere(/DESOBSTRUIR/.test(doGustavo) && !/VAZAMENTO DE AGUA NO/.test(doGustavo.split('SAN INT - VAZAMENTO - GUSTAVO').pop()), 'o Sugerir dá desobstrução (e não vazamento) para o login do Gustavo');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_4_sugerir.png' });
  }
  console.log('erros de página:', JSON.stringify(erros));
  console.log(falhas.length ? '=== ' + falhas.length + ' FALHA(S) ===' : '=== PASSOU ===');
  await b.close();
})();
