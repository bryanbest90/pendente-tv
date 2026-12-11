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
// serviços que a carteira já teve e hoje não têm nada aberto
const HIST = [['DESOBSTRUIR COLETOR TRONCO', 'DESOBSTRUÇÃO'], ['REPOR PASSEIO EM PEDRA', 'REPOSIÇÃO']];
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
  await page.route(u => /supabase\.co\/rest\/v1\/(equipe|v_tss_familia|rpc\/escala_pistas|tss_tipo|canteiro|itinerario)/.test(u.href), async route => {
    const u = new URL(route.request().url()), m = route.request().method();
    const j = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.endsWith('/v_tss_familia')) return j([...SERV.map(([tss, familia]) => ({ tss, familia })), ...HIST.map(([tss, familia]) => ({ tss, familia }))].sort((x, y) => x.tss.localeCompare(y.tss)));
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
  const jan = () => page.locator('[data-servicos]');
  const serv = t => page.locator(`[data-servicos] [data-tss="${t}"]`);
  const acao = a => page.locator(`[data-servicos] [data-acao="${a}"]`);
  const txt = () => page.locator('[data-escala]').innerText();
  const sem = async () => +(await page.locator('[data-sem-login]').getAttribute('data-sem-login'));
  const salvou = () => page.waitForSelector('[data-salvo]', { timeout: 5000 });
  const G = 'SAN INT - VAZAMENTO - GUSTAVO', J = 'SAN INT - VAZAMENTO - JOSUE RODRIGUES', M = 'SAN INT - REPOSICAO - MARCOS', A = 'SAN INT - ASFALTO - CARLOS', T = 'SAN INT-PROG - TIAGO ALVES (PROVISORIO)';
  await page.screenshot({ path: '/home/claude/e2e/out/escala_1.png' });

  if (semColuna) {
    confere(/não tem a coluna nova/.test(await txt()), 'sem a coluna no banco: a janela diz para rodar o SQL');
    await login(G).click(); await page.waitForTimeout(200);
    confere(await fam('DESOBSTRUÇÃO').isDisabled(), '...e não deixa marcar');
    confere(gravados.length === 0, '...nem grava nada');
  } else if (semFuncao) {
    confere(await page.locator('[data-escala] [data-login]').count() === 5, 'sem a função: os 5 logins do cadastro aparecem assim mesmo');
    await login(G).click(); await page.waitForTimeout(200); await fam('DESOBSTRUÇÃO').click(); await acao('confirmar').click(); await page.waitForTimeout(500);
    confere(await on('DESOBSTRUÇÃO') === '1' && gravados.length === 1, '...e marcar funciona');
    confere(!/fez \d+/.test(await txt()), '...só não aparece o "fez N"');
  } else {
    const t0 = await txt();
    confere(await page.locator('[data-escala] [data-login]').count() === 5, 'na lista: 4 do cadastro que foram para a rua + 1 fora do cadastro (o parado fica recolhido)');
    confere(/1 de 5 marcados/.test(t0), 'o contador diz quantos já foram marcados');
    confere(await login(M).innerText().then(t => /REPOSIÇÃO \(2 de 3\)/.test(t)), 'login já marcado mostra na lista o que faz: REPOSIÇÃO (2 de 3)');
    confere(await login(G).innerText().then(t => /sem família/.test(t) && /AILSON DA SILVA ARAUJO/.test(t)), 'login sem família diz "sem família" e mostra quem usa');
    confere((await sem()) >= 6 && /Sem nenhum login que faça:.*HIDRÔMETRO \(6 serviços\)/.test(t0), 'a faixa de cima diz que família está sem login');

    // clicar na família ABRE os serviços dela, e ainda não marca nada
    await login(G).click(); await page.waitForTimeout(200);
    confere(await fam('DESOBSTRUÇÃO').innerText().then(t => /fez 25 nos últimos 5 dias/.test(t)), 'a família que ele fez nos últimos 5 dias diz quantos');
    await fam('DESOBSTRUÇÃO').click(); await page.waitForSelector('[data-servicos]');
    const j0 = await jan().innerText();
    confere(/^DESOBSTRUÇÃO/.test(j0) && j0.includes(G), 'a janelinha diz a família e o login');
    confere(await page.locator('[data-servicos] [data-tss]').count() === 3, 'lista os serviços da família, inclusive o que não tem nada aberto hoje (3)');
    confere(await page.locator('[data-servicos] [data-faz="1"]').count() === 3, 'família nova abre com tudo marcado');
    confere(await serv('DESOBSTRUIR RAMAL DE ESGOTO').innerText().then(t => /18 abertos · fez 25/.test(t)), 'cada serviço diz quantos há abertos e quantos o login fez');
    confere(await serv('DESOBSTRUIR COLETOR TRONCO').innerText().then(t => !/abert|fez/.test(t)), '...e o que não tem nada aberto não diz nada');
    confere(await on('DESOBSTRUÇÃO') === '0' && gravados.length === 0, 'abrir não marca nem grava');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_2.png' });
    await acao('cancelar').click(); await page.waitForTimeout(150);
    confere(await jan().count() === 0 && await on('DESOBSTRUÇÃO') === '0' && gravados.length === 0, 'Cancelar fecha sem marcar');
    await fam('DESOBSTRUÇÃO').click(); await page.waitForSelector('[data-servicos]');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    confere(await jan().count() === 0 && await page.locator('[data-escala]').count() === 1, 'Esc fecha só a janelinha, não a janela inteira');

    // "só os que ele fez" + Confirmar
    await fam('DESOBSTRUÇÃO').click(); await page.waitForSelector('[data-servicos]');
    await acao('fez').click(); await page.waitForTimeout(100);
    confere(await page.locator('[data-servicos] [data-faz="1"]').count() === 1 && await acao('confirmar').innerText() === 'Confirmar (1 de 3)', '"só os que ele fez" deixa 1 marcado, e o botão diz "Confirmar (1 de 3)"');
    await acao('confirmar').click(); await salvou();
    const g0 = gravados[0];
    confere(gravados.length === 1 && g0.m === 'PATCH' && g0.nome === G && JSON.stringify(g0.corpo.familias) === '["DESOBSTRUÇÃO"]'
      && JSON.stringify([...g0.corpo.tss_bloqueado].sort()) === '["DESOBSTRUIR COLETOR TRONCO","DESOBSTRUIR REDE DE ESGOTO"]', 'Confirmar grava a família e os dois serviços desmarcados');
    confere(!('ativa' in g0.corpo) && !('tss_extra' in g0.corpo) && !('tipo' in g0.corpo), '...sem mexer em nada mais do cadastro');
    confere(await fam('DESOBSTRUÇÃO').innerText().then(t => /1 de 3 serviços/.test(t)) && await on('DESOBSTRUÇÃO') === '1', 'o botão da família passa a dizer "1 de 3 serviços"');
    confere(await login(G).innerText().then(t => /DESOBSTRUÇÃO \(1 de 3\)/.test(t)), '...e a lista de logins também');
    confere(/DESOBSTRUÇÃO: DESOBSTRUIR REDE DE ESGOTO \(7\)/.test(await page.locator('[data-sem-login]').innerText()), 'a faixa de cima passa a dizer o SERVIÇO que ficou sem ninguém, não a família inteira');

    // reabrir mostra como está; marcar todos
    await fam('DESOBSTRUÇÃO').click(); await page.waitForSelector('[data-servicos]');
    confere(await page.locator('[data-servicos] [data-faz="1"]').count() === 1 && await serv('DESOBSTRUIR RAMAL DE ESGOTO').getAttribute('data-faz') === '1', 'reabrir a família marcada mostra o que estava gravado');
    await acao('todos').click(); await acao('confirmar').click(); await salvou();
    confere(JSON.stringify(gravados[1].corpo.tss_bloqueado) === '[]' && await fam('DESOBSTRUÇÃO').innerText().then(t => /todos os serviços/.test(t)), '"marcar todos" + Confirmar: nenhum bloqueado, e o botão diz "todos os serviços"');

    // duas famílias seguidas no mesmo login chegam na ordem
    await login(J).click(); await page.waitForTimeout(150);
    await fam('VAZAMENTO DE ÁGUA').click(); await acao('confirmar').click();
    await fam('HIDRÔMETRO').click(); await acao('confirmar').click(); await salvou();
    const dj = gravados.filter(x => x.nome === J);
    confere(dj.length === 2 && JSON.stringify(dj[1].corpo.familias) === '["VAZAMENTO DE ÁGUA","HIDRÔMETRO"]', 'duas famílias seguidas: dois pedidos, e o último leva as duas');
    confere(!/HIDRÔMETRO/.test(await page.locator('[data-sem-login]').innerText()), 'marcar HIDRÔMETRO tira a família da faixa de cima');

    // o asfalto só faz a capa: desmarca os outros dois
    await login(A).click(); await page.waitForTimeout(150);
    await fam('REPOSIÇÃO').click(); await page.waitForSelector('[data-servicos]');
    await serv('REPOR PASSEIO CIMENTADO').locator('input').click(); await serv('REPOR PASSEIO EM PEDRA').locator('input').click();
    await acao('confirmar').click(); await salvou();
    const da = gravados.filter(x => x.nome === A).pop();
    confere(JSON.stringify(da.corpo.familias) === '["REPOSIÇÃO"]' && JSON.stringify([...da.corpo.tss_bloqueado].sort()) === '["REPOR PASSEIO CIMENTADO","REPOR PASSEIO EM PEDRA"]', 'asfalto: REPOSIÇÃO só com a capa');
    confere(await login(A).innerText().then(t => /REPOSIÇÃO \(1 de 3\)/.test(t)), '...e a lista mostra "REPOSIÇÃO (1 de 3)"');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_3.png' });

    // o Marcos já estava marcado com 1 bloqueado: mexer em outra família não perde isso
    await login(M).click(); await page.waitForTimeout(150);
    await fam('HIDRÔMETRO').click(); await acao('confirmar').click(); await salvou();
    const dm = gravados.filter(x => x.nome === M).pop();
    confere(JSON.stringify(dm.corpo.familias) === '["REPOSIÇÃO","HIDRÔMETRO"]' && JSON.stringify(dm.corpo.tss_bloqueado) === '["REPOR CAPA ASFALTICA"]', 'marcar outra família não mexe no serviço já desmarcado da primeira');
    // tirar a família: sai ela e os bloqueados dela, ficam os das outras
    await fam('HIDRÔMETRO').click(); await page.waitForSelector('[data-servicos]'); await acao('tirar').click(); await salvou();
    const dm2 = gravados.filter(x => x.nome === M).pop();
    confere(JSON.stringify(dm2.corpo.familias) === '["REPOSIÇÃO"]' && JSON.stringify(dm2.corpo.tss_bloqueado) === '["REPOR CAPA ASFALTICA"]', '"Tirar esta família" tira só ela');

    // login fora do cadastro: o primeiro Confirmar cria; desmarcar todos tira a família
    await login(T).click(); await page.waitForTimeout(150);
    await fam('LIGAÇÃO DE ÁGUA').click(); await acao('confirmar').click(); await salvou();
    const dt = gravados.filter(x => x.nome === T);
    confere(dt.length === 1 && dt[0].m === 'POST' && dt[0].corpo.tipo === 'OUTROS' && JSON.stringify(dt[0].corpo.familias) === '["LIGAÇÃO DE ÁGUA"]', 'login fora do cadastro é criado no primeiro Confirmar (POST)');
    await fam('LIGAÇÃO DE ÁGUA').click(); await page.waitForSelector('[data-servicos]');
    confere(await page.locator('[data-servicos] [data-acao="todos"]').count() === 0, 'família de um serviço só não mostra "marcar todos"');
    await serv('LIGACAO DE AGUA').locator('input').click(); await acao('confirmar').click(); await salvou();
    const dt2 = gravados.filter(x => x.nome === T);
    confere(dt2.length === 2 && dt2[1].m === 'PATCH' && dt2[1].corpo.familias === null, 'confirmar sem nenhum serviço = não faz a família: familias volta a null');
    confere(await login(T).innerText().then(t => /sem família/.test(t)), '...e o login volta a "sem família"');
    confere(await page.locator('[data-sem-familia]').innerText().then(t => /não recebe serviço nenhum do Sugerir/.test(t)), '...com o aviso de que assim ele não recebe serviço');
    await fam('LIGAÇÃO DE ÁGUA').click(); await acao('confirmar').click(); await salvou();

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
    await login(M).click(); await page.waitForTimeout(150); await fam('HIDRÔMETRO').click(); await acao('confirmar').click(); await page.waitForTimeout(900);
    confere(/Não gravou SAN INT - REPOSICAO - MARCOS/.test(await txt()) && await on('HIDRÔMETRO') === '0', 'gravação que falha: a marca volta e a tela diz que não gravou');
    falhar = false;

    // fechar e ver o Sugerir obedecer
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    confere(await page.locator('[data-escala]').count() === 0, 'Esc fecha a janela');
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
