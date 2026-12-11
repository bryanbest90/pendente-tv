// A janela "Logins e serviços" da aba Itinerário: grade login × família,
// as pistas do Resumo do Dia, a máxima (serviço sem login) e o que é gravado.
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
  const gravados = [];
  await page.route(u => /supabase\.co\/rest\/v1\/(equipe|rpc\/escala_pistas|tss_tipo|canteiro|itinerario)/.test(u.href), async route => {
    const u = new URL(route.request().url()), m = route.request().method();
    const j = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.endsWith('/rpc/escala_pistas')) return semFuncao ? j({ code: 'PGRST202', message: 'not found' }, 404) : j(PISTAS);
    if (u.pathname.endsWith('/equipe')) {
      if (m === 'GET') return j(EQUIPES);
      const corpo = JSON.parse(route.request().postData() || '{}');
      if (m === 'PATCH') { const nome = decodeURIComponent((u.search.match(/nome=eq\.([^&]+)/) || [])[1] || ''); gravados.push({ m, nome, corpo }); const e = EQUIPES.find(x => x.nome === nome); return j([{ ...e, ...corpo }]); }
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
  const cel = (login, fam) => page.locator(`tr[data-login="${login}"] [data-cel="${fam}"]`);
  const on = async (login, fam) => await cel(login, fam).getAttribute('data-on');
  const txt = () => page.locator('[data-escala]').innerText();
  await page.screenshot({ path: '/home/claude/e2e/out/escala_1.png' });

  if (semColuna) { confere(/não tem a coluna nova/.test(await txt()), 'sem a coluna no banco: a janela diz para rodar o SQL'); confere(await page.locator('[data-escala] button', { hasText: /^Salvar/ }).isDisabled(), '...e não deixa salvar'); }
  else if (semFuncao) { confere(/Não consegui ler o que cada login levou/.test(await txt()), 'sem a função: avisa, e a grade continua'); await cel('SAN INT - ESGOTO - PEDRO', 'ESGOTO').click().catch(() => {}); confere(await page.locator('tr[data-login]').count() === 5, 'os 5 logins do cadastro aparecem mesmo sem as pistas'); }
  else {
    const t0 = await txt();
    confere(await page.locator('tr[data-login]').count() === 5, 'na lista: 4 do cadastro que foram para a rua + 1 fora do cadastro (o parado fica recolhido)');
    confere(/AILSON DA SILVA ARAUJO/.test(t0) && /assumiu em 02\/12/.test(t0), 'o login do Gustavo mostra quem usa hoje e desde quando');
    confere(/não vai para a rua desde 02\/12/.test(t0), 'login que parou de ir para a rua é apontado');
    confere(/fora do cadastro/.test(t0), 'login que foi para a rua sem estar no cadastro aparece');
    confere(await on('SAN INT - REPOSICAO - MARCOS', 'REPOSIÇÃO') === '1' && /✓ −1/.test(await cel('SAN INT - REPOSICAO - MARCOS', 'REPOSIÇÃO').innerText()), 'login já marcado: REPOSIÇÃO menos 1 serviço');
    // a máxima, antes de marcar: os não marcados valem pelo cadastro antigo
    const sem0 = +((t0.match(/(\d+) serviços? abertos? sem nenhum login/) || [])[1] || 0);
    console.log('   sem login no começo:', sem0, '(hidrômetro 6 + o que as frentes antigas não cobrem)');
    confere(sem0 >= 6, 'serviço sem login aparece no topo');
    confere(await page.locator('th[data-fam="HIDRÔMETRO"]').innerText().then(t => /6 sem login/.test(t)), 'a família sem login fica marcada na coluna');

    // marcar pelo que fizeram
    await page.locator('button', { hasText: /pelo que fizeram/ }).click(); await page.waitForTimeout(300);
    confere(await on('SAN INT - VAZAMENTO - GUSTAVO', 'DESOBSTRUÇÃO') === '1' && await on('SAN INT - VAZAMENTO - GUSTAVO', 'VAZAMENTO DE ÁGUA') === '0', 'o login do Gustavo é marcado em DESOBSTRUÇÃO (o que fez nos últimos 5 dias), não em VAZAMENTO (o nome)');
    confere(await on('SAN INT - VAZAMENTO - JOSUE RODRIGUES', 'VAZAMENTO DE ÁGUA') === '1', 'o do Josué fica em VAZAMENTO');
    confere(await on('SAN INT-PROG - TIAGO ALVES (PROVISORIO)', 'LIGAÇÃO DE ÁGUA') === '1', 'o provisório fica em LIGAÇÃO');
    confere(await on('SAN INT - ASFALTO - CARLOS', 'REPOSIÇÃO') === '1', 'o do asfalto, parado há 5 dias, é marcado pelo período todo');
    confere(await on('SAN INT - REPOSICAO - MARCOS', 'REPOSIÇÃO') === '1' && /✓ −1/.test(await cel('SAN INT - REPOSICAO - MARCOS', 'REPOSIÇÃO').innerText()), 'quem já estava marcado não é mexido pelo botão');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_2.png' });

    // serviço por serviço: o asfalto só faz a capa
    await page.locator('tr[data-login="SAN INT - ASFALTO - CARLOS"] div', { hasText: /^▸ SAN INT - ASFALTO - CARLOS$/ }).click(); await page.waitForTimeout(200);
    await page.locator('[data-tss="REPOR PASSEIO CIMENTADO"]').click(); await page.waitForTimeout(200);
    confere(/✓ −1/.test(await cel('SAN INT - ASFALTO - CARLOS', 'REPOSIÇÃO').innerText()), 'tirar um serviço de dentro da família: REPOSIÇÃO menos 1');
    // marcar na mão uma família e ver a máxima mudar
    await cel('SAN INT - VAZAMENTO - JOSUE RODRIGUES', 'HIDRÔMETRO').click(); await page.waitForTimeout(200);
    confere(await page.locator('th[data-fam="HIDRÔMETRO"]').innerText().then(t => !/sem login/.test(t)), 'marcar HIDRÔMETRO num login tira o vermelho da coluna');
    // um serviço só, sem a família: a esgoto continua sem login → marca só o conserto no Josué
    const t1 = await txt(); const sem1 = +((t1.match(/(\d+) serviços? abertos? sem nenhum login/) || [])[1] || 0);
    console.log('   sem login depois de marcar:', sem1, '(o que sobra: esgoto 8, do login parado e recolhido)');
    await page.screenshot({ path: '/home/claude/e2e/out/escala_3.png' });

    // salvar
    await page.locator('[data-escala] button', { hasText: /^Salvar \(\d+\)/ }).click(); await page.waitForTimeout(800);
    const g = Object.fromEntries(gravados.map(x => [x.nome, x]));
    console.log('   gravados:', gravados.map(x => x.m + ' ' + x.nome.replace('SAN INT', '').slice(0, 24) + ' ' + JSON.stringify(x.corpo.familias) + (x.corpo.tss_bloqueado?.length ? ' −' + JSON.stringify(x.corpo.tss_bloqueado) : '')).join('\n             '));
    confere(gravados.length === 4, 'grava só os 4 logins mexidos (o Marcos, que já estava marcado, fica de fora)');
    confere(g['SAN INT - VAZAMENTO - GUSTAVO']?.m === 'PATCH' && JSON.stringify(g['SAN INT - VAZAMENTO - GUSTAVO'].corpo.familias) === '["DESOBSTRUÇÃO"]', 'Gustavo: PATCH com familias = [DESOBSTRUÇÃO]');
    confere(g['SAN INT-PROG - TIAGO ALVES (PROVISORIO)']?.m === 'POST' && g['SAN INT-PROG - TIAGO ALVES (PROVISORIO)'].corpo.tipo === 'OUTROS', 'o que está fora do cadastro é criado (POST)');
    confere(JSON.stringify(g['SAN INT - ASFALTO - CARLOS']?.corpo.tss_bloqueado) === '["REPOR PASSEIO CIMENTADO"]', 'asfalto: REPOSIÇÃO com o passeio bloqueado');
    confere(JSON.stringify(g['SAN INT - VAZAMENTO - JOSUE RODRIGUES']?.corpo.familias) === '["VAZAMENTO DE ÁGUA","HIDRÔMETRO"]', 'Josué: VAZAMENTO + HIDRÔMETRO');
    confere(!/mudança ainda não salva/.test(await txt()), 'depois de salvar, não sobra mudança pendente');

    // fechar e ver o Sugerir obedecer
    await page.locator('[data-escala] button', { hasText: '✕ Fechar' }).click(); await page.waitForTimeout(300);
    confere(await page.locator('[data-escala]').count() === 0, 'fecha');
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
