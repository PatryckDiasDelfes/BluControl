const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname } = require('node:path');
const { once } = require('node:events');
const { chromium, expect } = require('@playwright/test');

const auth = 'http://127.0.0.1:9098';
const firestore = 'http://127.0.0.1:8797';
const project = 'demo-blucontrol-qa';
const isbn = '9788535914849';
const title = 'Livro de teste BluControl';
const unit = 'Unidade de teste';
const titleSaga = 'Harry Potter e a Pedra Filosofal';
const question = 'Qual é o primeiro livro de Harry Potter?';
const password = 'BluControl-teste-2026';
const dist = resolve(__dirname, '../dist');
const remote = process.env.BLUC_PREVIEW_URL ? new URL(process.env.BLUC_PREVIEW_URL) : null;
if (remote && (remote.protocol !== 'https:' || !remote.hostname.endsWith('.vercel.app') ||
    remote.username || remote.password || remote.port || remote.pathname !== '/' || remote.search || remote.hash)) {
  throw new Error('Informe a origem HTTPS de um Preview .vercel.app.');
}
const origin = remote?.origin || 'http://127.0.0.1:8796';
const bypass = remote?.hostname === process.env.BLUC_PREVIEW_HOST ? process.env.BLUC_PREVIEW_BYPASS : undefined;

async function fixture(profile, name) {
  const email = profile + '@example.test';
  const account = await fetch(auth + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  assert.ok(account.ok, await account.clone().text());
  const { localId } = await account.json();
  const result = await fetch(firestore + '/v1/projects/' + project + '/databases/(default)/documents/perfis/' + localId, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {
      ativo: { booleanValue: true }, perfil: { stringValue: profile },
      nome: { stringValue: name }, email: { stringValue: email }
    } })
  });
  assert.ok(result.ok, await result.text());
  return email;
}

async function login(browser, email) {
  const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', bypassCSP: true });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === auth || url.origin === firestore) return route.continue();
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/livro') {
      assert.equal(url.searchParams.get('isbn'), isbn);
      return route.fulfill({ json: { isbn, titulo: title, sinopse: 'Sinopse do catálogo de teste.' } });
    }
    if (url.pathname === '/api/similares') {
      const data = route.request().postDataJSON();
      if (data.acao === 'interpretar' && data.consulta.includes('por que começar')) {
        assert.match(data.fatoVerificado,/Pedra Filosofal/);
        return route.fulfill({ json: { origem: 'ia', tipo: 'pergunta',
          resposta: 'Comece pela Pedra Filosofal porque ela apresenta Hogwarts e os personagens.' } });
      }
      if (data.acao === 'interpretar' && data.consulta === 'Quem escreveu A Hora da Estrela?') {
        assert.ok(data.historico.some(linha => linha.includes(titleSaga)));
        return route.fulfill({ json: { origem: 'ia', tipo: 'pergunta', resposta: 'A Hora da Estrela foi escrita por Clarice Lispector.' } });
      }
      return route.fulfill({ status: 403, json: { motivo: 'acesso' } });
    }
    if (url.pathname.startsWith('/api/')) return route.abort();
    const headers = { ...route.request().headers() };
    if (bypass) headers['x-vercel-protection-bypass'] = bypass;
    if (url.pathname === '/src/core/app/app.js' || url.pathname === '/src/features/conferencia/consultas-conferencia.js') {
      const response = await route.fetch({ headers, maxRedirects: 0 });
      if (!response.ok()) return route.abort();
      const source = await response.text();
      const emulated = url.pathname.endsWith('/app.js')
        ? source.replace(/firebase\.initializeApp\(\{[\s\S]*?\}\);/,
          'firebase.initializeApp({apiKey:"local",projectId:"' + project + '",authDomain:"localhost"});')
          .replace('const auth = appAcesso.auth();', 'const auth = appAcesso.auth(); auth.useEmulator("' + auth +
            '",{disableWarnings:true}); db.useEmulator("127.0.0.1",8797);')
        : source.replace('https://firestore.googleapis.com', firestore);
      if (source === emulated || (url.pathname.endsWith('/app.js') &&
          (!emulated.includes('projectId:"' + project + '"') || !emulated.includes('db.useEmulator')))) return route.abort();
      return route.fulfill({ response, body: emulated });
    }
    if (bypass) {
      const response = await route.fetch({ headers, maxRedirects: 0 });
      return route.fulfill({ response });
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(email ? origin + '/?acesso=gestao' : origin);
  if (email) {
    await page.locator('#login-email').fill(email);
    await page.locator('#login-senha').fill(password);
    await page.locator('#btn-login').click();
  } else {
    await expect(page.locator('#login-email')).toBeHidden();
  }
  await expect(page.locator('#nav-bipe'), () => errors.join('\n')).toBeVisible({ timeout: 25000 });
  if (!email) {
    await expect(page.locator('#user-perfil')).toHaveText('Operador');
    await expect(page.locator('#nav-importar')).toBeHidden();
    const refused = await page.evaluate(async () => {
      try { await db.doc('configuracao/sessao').set({dias:4}); return ''; }
      catch(error) { return error.code; }
    });
    assert.equal(refused,'permission-denied');
  }
  return { page, context };
}

async function catalogWorkbook(page, includeOldTitle) {
  return Buffer.from(await page.evaluate(async ({ isbn, title, titleSaga, includeOldTitle }) => {
    await carregarBiblioteca('xlsx');
    const book = XLSX.utils.book_new();
    for (const [i, section] of ['Literatura', 'Infantil'].entries()) {
      const rows = [
        ['ISBN', 'Produto', 'Preço de venda', 'Estoque', 'Localização', 'Autor'],
        [i ? '9788535908855' : isbn, i ? titleSaga : title, 49.90, 3, section, i ? 'J. K. Rowling' : 'Machado de Assis']
      ];
      if (!i && includeOldTitle) rows.push(['9788535902778', 'Livro apenas na base anterior', 35, 2, section, 'Autor de teste']);
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(book, sheet, section);
    }
    return [...new Uint8Array(XLSX.write(book, { bookType: 'xlsx', type: 'array' }))];
  }, { isbn, title, titleSaga, includeOldTitle }));
}

async function importCatalog(page) {
  await page.locator('#nav-config').click();
  await page.locator('#nav-fonte').click();
  const buffer = await catalogWorkbook(page, true);
  await page.locator('#catalogo-unidade').fill(unit);
  await page.locator('#catalogo-arquivo').setInputFiles({ name: 'dauer-teste.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await page.locator('#catalogo-prever').click();
  await page.locator('#catalogo-publicar').click({ timeout: 25000 });
  await expect(page.locator('#catalogo-estado')).toContainText('Catálogo atualizado', { timeout: 30000 });

  await page.locator('#nav-bipe').click();
  await page.locator('#conferencia-nova').click();
  const name = page.locator('#nova-lista-nome');
  await name.fill('Lista de teste');
  await name.press('Enter');
  await expect.poll(() => page.evaluate(() => ME.listaAtiva)).not.toBeNull();
  const list = await page.evaluate(() => ME.listaAtiva);
  await page.locator('#nav-importar').click();
  await page.locator('#catalogo-lista-unidade').selectOption({ label: unit });
  await page.locator('#catalogo-lista-prever').click();
  await expect(page.locator('#previa-sessoes tr')).toHaveCount(2);
  await page.locator('#btn-import').click();
  await expect.poll(() => page.evaluate(async id => (await listaRef(id).collection('sessoes').get({source:'server'})).size, list),
    { timeout: 30000 }).toBe(2);
  console.log('Importação do catálogo e das duas seções confirmada.');
  return list;
}

async function scan(page) {
  const input = page.locator('#inp-bipe');
  await input.fill(isbn);
  await input.press('Enter');
}

async function verifyStations(admin, worker, list) {
  await worker.page.locator('#nav-bipe').click();
  await expect.poll(() => worker.page.evaluate(id => Boolean(abasBipe[id]), list)).toBe(true);
  await worker.page.evaluate(id => { selecionarLista(id); abrirModoConferencia('bipar'); }, list);
  await scan(worker.page);
  await expect(worker.page.locator('#bipe-encerrar-estacao')).toBeVisible();
  const receipts = () => admin.evaluate(async id => (await listaRef(id).collection('atividadeBipagem').get({source:'server'})).size, list);
  await expect.poll(receipts, { timeout: 15000 }).toBe(1);
  await worker.context.setOffline(true);
  await scan(worker.page);
  await expect.poll(() => worker.page.evaluate(async () => (await pendenciasLocais(ME.uid)).length)).toBe(1);
  await expect.poll(() => admin.evaluate(async id => {
    try { await verificarFilaFechamento(id); return ''; }
    catch (error) { return error.message; }
  }, list)).toContain('Operador');
  const rejected = await admin.evaluate(async id => {
    try { await listaRef(id).update({ finalizadaEm: timestamp() }); return ''; }
    catch (error) { return error.code; }
  }, list);
  assert.equal(rejected, 'permission-denied');
  await worker.context.setOffline(false);
  const stationUid = await worker.page.evaluate(() => ME.uid);
  await worker.page.goto(origin);
  await expect(worker.page.locator('#nav-bipe')).toBeVisible();
  assert.equal(await worker.page.evaluate(() => ME.uid),stationUid);
  await worker.page.locator('#nav-bipe').click();
  await expect.poll(() => worker.page.evaluate(id => Boolean(abasBipe[id]), list)).toBe(true);
  await worker.page.evaluate(id => { selecionarLista(id); abrirModoConferencia('bipar'); }, list);
  await admin.locator('#nav-bipe').click();
  await admin.evaluate(id=>{selecionarLista(id);abrirModoConferencia('bipar');},list);
  await expect(admin.locator('#bipe-ajuda-encerramento')).toBeVisible();
  await admin.locator('#btn-finalizar').click();
  await expect(admin.locator('#modal-finalizar')).toBeVisible({timeout:12000});
  await admin.locator('#modal-finalizar .btn-x').click();
  await expect(admin.locator('#bipe-ajuda-encerramento')).toBeHidden();
  await expect(worker.page.locator('#bipe-encerrar-estacao')).toBeHidden();
  await scan(worker.page);
  await expect(worker.page.locator('#bipe-encerrar-estacao')).toBeVisible();
  await expect.poll(receipts).toBe(3);
  await worker.page.locator('#nav-config').click();
  await worker.page.locator('#conta-gestao').click();
  await expect(worker.page.locator('#login-email')).toBeVisible();
  await worker.page.goto(origin);
  await expect(worker.page.locator('#nav-bipe')).toBeVisible();

  await expect.poll(() => admin.evaluate(async id => Object.keys((await listaRef(id).get({source:'server'})).get('estacoesBipagem') || {}).length, list)).toBe(0);
  await admin.evaluate(id => verificarFilaFechamento(id), list);
  console.log('Leitura offline preservada e bloqueio entre estações confirmado na interface e no Firestore.');
}

async function verifyExportsAndTcl(page, list) {
  await page.locator('#nav-bipe').click();
  await page.evaluate(id => { selecionarLista(id); abrirModoConferencia('resumo'); }, list);
  for (const [label, signature] of [['Excel', 'PK'], ['PDF', '%PDF']]) {
    const pending = page.waitForEvent('download');
    await page.locator('#tela-resumo').getByRole('button', { name: new RegExp(label) }).click();
    const download = await pending;
    assert.ok((await readFile(await download.path())).subarray(0, signature.length).equals(Buffer.from(signature)));
  }
  await page.locator('#nav-tcl').click();
  await page.locator('#tcl-unidade').selectOption({ label: unit });
  await page.locator('#tcl-filtros summary').click();
  const buscaFiltro = page.locator('#tcl-lista-busca');
  await page.locator('#tcl-autor-abrir').click();
  await buscaFiltro.fill('inexistente');
  await expect(page.locator('#tcl-lista-opcoes')).toContainText('Nenhuma opção');
  await buscaFiltro.fill('ASSIS');
  await buscaFiltro.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#tcl-autor-abrir')).toHaveText('Machado de Assis');
  await expect(page.locator('#tcl-resultados')).not.toContainText(titleSaga);
  await page.locator('#tcl-filtros').getByText('Limpar filtros').click();
  await expect(page.locator('#tcl-autor-abrir')).toHaveText('Todos os autores');
  for(const campo of ['editora','sessao','genero','assunto','fabricante']){
    if(campo==='fabricante')await page.locator('#tcl-tipo').selectOption('outro');
    await page.locator('#tcl-'+campo+'-abrir').click();
    await expect(buscaFiltro).toBeFocused();
    await buscaFiltro.press('Escape');
  }
  await page.locator('#tcl-tipo').selectOption('');
  await page.locator('#tcl-filtros summary').click();
  await page.locator('#tcl-busca').fill(isbn);
  await page.locator('#tcl-busca').press('Enter');
  await expect(page.locator('#tcl-modal')).toBeVisible();
  await expect(page.locator('#tcl-titulo-ficha')).toHaveText(title);
  await expect(page.locator('#tcl-modal')).toContainText('Sinopse do catálogo de teste.');
  await expect(page.locator('#tcl-resultados')).toContainText('R$ 1.234,56');
  await expect(page.locator('#tcl-dados-unidade')).toContainText('R$ 1.234,56');
  await page.locator('#tcl-estoque summary').click();
  await expect(page.locator('#tcl-outras-resultado')).toContainText('R$ 1.234,56');
  await page.keyboard.press('Escape');
  const search = page.locator('#tcl-busca');
  await search.fill('Harri Poter');
  await expect(page.locator('#tcl-resultados')).toContainText(titleSaga);
  await expect(page.locator('#tcl-resultados')).toContainText('R$ 0,00');
  await search.fill('Mchado Assis');
  await expect(page.locator('#tcl-resultados')).toContainText(title);
  await search.fill('Harrri Poottr');
  await expect(page.locator('#tcl-correcao')).toContainText('Você quis dizer?');
  await page.locator('#tcl-correcao').getByRole('button', { name: titleSaga }).click();
  await expect(page.locator('#tcl-resultados')).toContainText(titleSaga);

  await page.locator('#tcl-modo-ia').click();
  await page.locator('#tcl-exemplos').getByRole('button', { name: question }).click();
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-historico-ia')).toContainText(titleSaga);
  await expect(page.locator('#tcl-livro-citado')).toContainText(titleSaga);
  await page.locator('#tcl-similares-busca').fill('E o segundo?');
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-historico-ia')).toContainText('Harry Potter e a Câmara Secreta');
  await expect(page.locator('#tcl-livro-citado').getByRole('link', { name: 'Fonte bibliográfica' })).toBeVisible();
  await page.locator('#tcl-similares-busca').fill('Qual é o primeiro livro de Harry Potter e por que começar por ele?');
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-historico-ia')).toContainText('porque ela apresenta Hogwarts');
  await page.locator('#tcl-similares-busca').fill('Qual o preço da Pedra Filosofal?');
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-historico-ia')).toContainText('O preço de venda de Harry Potter e a Pedra Filosofal');
  await page.locator('#tcl-similares-busca').fill('Quem escreveu A Hora da Estrela?');
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-historico-ia')).toContainText('Clarice Lispector');
  await page.locator('#tcl-similares-busca').fill('Quanto custa '+title+'?');
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-historico-ia')).toContainText('R$ 1.234,56');
  await expect(page.locator('#tcl-ia-estado')).toContainText('Catálogo da unidade');
  const consulta = 'Quem escreveu a obra desconhecida?';
  await page.locator('#tcl-similares-busca').fill(consulta);
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-ia-estado')).toContainText('Acesso à IA recusado pelo Firebase');
  await expect(page.locator('#tcl-similares-busca')).toHaveValue(consulta);
  await expect(page.locator('#tcl-similares-enviar')).toBeEnabled();
  console.log('Busca tolerante a erros e conversa sobre a ordem da saga confirmadas.');
  console.log('Exportações Excel e PDF e ficha do TCL confirmadas.');
}

async function replacementWithPrices(page) {
  return await page.evaluate(async ({ isbn, title, titleSaga }) => {
    await carregarBiblioteca('xlsx');
    const book = XLSX.utils.book_new();
    const headers = ['Produto', 'Autor', '', '', '', '', 'ISBN', '', '', 'Est. Atual', 'Preço Custo', 'Valor Total', 'Vlr. Unit. Venda (R$)'];
    const rows = Array.from({length:24},(_,i)=>['Informação do relatório '+i]);
    rows.push(['Localização:', 'Literatura'], headers,
      [title, 'Machado de Assis', '', '', '', '', isbn, '', '', '', 3, '19,99', '59,97', 'R$ 1.234,56'],
      ['Localização:', 'Infantil'], headers,
      [titleSaga, 'J. K. Rowling', '', '', '', '', '9788535908855', '', '', 3, 18.50, 55.50, 0]);
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Relatório Dauer');
    return XLSX.write(book, { bookType: 'xlml', type: 'string' });
  }, { isbn, title, titleSaga });
}

async function verifyCatalogDeletion(page, list) {
  await page.locator('#nav-config').click();
  await page.locator('#nav-fonte').click();
  const history = page.locator('#historico-catalogo');
  const buffer = Buffer.from(await replacementWithPrices(page));
  await history.getByRole('button', { name: 'Substituir base' }).click();
  const status = page.locator('#catalogo-historico-estado');
  await expect(status).toContainText('Publique uma nova base para a mesma unidade');
  const active = await page.evaluate(async () => (await repositorioDauer.unidades())[0]);
  const denied = await page.evaluate(async ({id, versao}) => {
    const ref = repositorioDauer.colecao().doc(id).collection('versoes').doc(versao);
    try { await ref.update({excluindo:true}); return ''; }
    catch (error) { return error.code; }
  }, active);
  assert.equal(denied,'permission-denied');

  const modal = page.locator('#modal-migrar-catalogo');
  await expect(modal).toBeVisible();
  await expect(modal.locator('#catalogo-unidade')).toHaveValue(unit);
  await modal.locator('#catalogo-arquivo').setInputFiles({ name: 'dauer-novo.xls', mimeType: 'application/vnd.ms-excel', buffer });
  await modal.getByRole('button', { name: 'Gerar prévia' }).click();
  await expect(modal.locator('#catalogo-estado')).toContainText('2 preços de venda aproveitados deste arquivo');
  await expect(modal.locator('#catalogo-estado')).toContainText('Produtos da versão anterior que sairão do catálogo ativo: 1.');
  page.once('dialog', dialog => dialog.accept());
  await modal.getByRole('button', { name: 'Publicar substituta' }).click();
  await expect(modal).toBeHidden();
  await expect(status).toContainText('Base substituída');
  await expect(history.getByRole('row').filter({ hasText: 'dauer-novo.xls' })).toContainText('Ativa');

  const old = history.getByRole('row').filter({ hasText: 'dauer-teste.xlsx' });
  page.once('dialog', dialog => dialog.accept());
  await old.getByRole('button', { name: 'Excluir versão' }).click();
  await expect(status).toContainText('Versão anterior excluída');
  await expect(old).toContainText('Excluída');
  const remaining = await page.evaluate(async ({id, versao}) => {
    const ref = repositorioDauer.colecao().doc(id).collection('versoes').doc(versao);
    const [partes,indice] = await Promise.all([ref.collection('partes').get(servidor),ref.collection('indiceTcl').get(servidor)]);
    return partes.size+indice.size;
  }, active);
  assert.equal(remaining,0);
  const { activeStillHasTitle, importedStillHasTitle } = await page.evaluate(async id => {
    const [unidade] = await repositorioDauer.unidades();
    const [produtos,conferencia] = await Promise.all([repositorioDauer.produtos(unidade),carregarCatalogoServidor(id)]);
    const temosTitulo = items => items.some(item => item.titulo === 'Livro apenas na base anterior');
    return { activeStillHasTitle: temosTitulo(produtos), importedStillHasTitle: Object.values(conferencia.sessoes).some(secao => temosTitulo(secao.itens)) };
  }, list);
  assert.equal(activeStillHasTitle,false);
  assert.equal(importedStillHasTitle,true);
  console.log('Migração pelo modal e exclusão confirmadas. A conferência preservou o livro que saiu da base ativa.');
}

async function verifyForceClose(browser,admin,worker,list){
  const supervisor = await login(browser,await fixture('supervisor','Supervisor QA'));
  await worker.evaluate(async id=>{
    for(const chave of ['perdida-111111','perdida-222222']){
      const ref = listaRef(id);
      const estacoes = (await ref.get(servidor)).get('estacoesBipagem')||{};
      await ref.update({estacaoAlterada:chave,estacoesBipagem:{...estacoes,
        [chave]:{uid:ME.uid,nome:ME.nome,inicio:timestamp()}}});
    }
  },list);
  for(const page of [admin,supervisor.page]){
    await page.locator('#nav-bipe').click();
    await expect.poll(()=>page.evaluate(id=>Boolean(abasBipe[id]),list)).toBe(true);
    await page.evaluate(id=>{selecionarLista(id);abrirModoConferencia('bipar');},list);
    await expect(page.locator('#bipe-estacoes-abertas')).toContainText('111111');
  }
  await expect(supervisor.page.locator('#bipe-forcar-estacoes')).toBeHidden();
  const negado = await supervisor.page.evaluate(async id=>{
    const ref = listaRef(id);
    const estacoes = (await ref.get(servidor)).get('estacoesBipagem');
    delete estacoes['perdida-111111'];
    try{await ref.update({estacoesBipagem:estacoes,estacaoAlterada:'perdida-111111'});return '';}
    catch(e){return e.code;}
  },list);
  assert.equal(negado,'permission-denied');
  await supervisor.context.close();
  const botoes = admin.locator('#bipe-forcar-estacoes button');
  const alvo = botoes.filter({hasText:'111111'});
  admin.once('dialog',d=>d.dismiss());
  await alvo.click();
  await expect(botoes).toHaveCount(2);
  admin.once('dialog',d=>d.accept());
  await alvo.click();
  await expect(botoes).toHaveCount(1);
  await expect(botoes).toContainText('222222');
  admin.once('dialog',d=>d.accept());
  await botoes.click();
  await expect(botoes).toHaveCount(0);
  await expect.poll(()=>admin.evaluate(async id=>Object.keys((await listaRef(id).get(servidor)).get('estacoesBipagem')).length,list)).toBe(0);
  console.log('Encerramento forçado individual, cancelamento e restrição administrativa confirmados.');
}

async function finalizeList(page, list) {
  await page.locator('#nav-bipe').click();
  await page.evaluate(id => { selecionarLista(id); abrirModoConferencia('bipar'); }, list);
  // Simula expiração da consulta global e falha no meio da resposta.
  await page.evaluate(()=>{
    const original = window.fetch;
    window.falhasConsulta = 0;
    window.fetch = async (url,opts)=>{
      if(String(url).endsWith(':runQuery') && JSON.parse(opts.body).structuredQuery.from[0].allDescendants){
        if(++window.falhasConsulta===1)throw new DOMException('timeout','TimeoutError');
        return Response.json([{error:{status:'UNAVAILABLE'}}]);
      }
      return original(url,opts);
    };
    window.restaurarFetch = ()=>{window.fetch=original;};
  });
  await page.locator('#btn-finalizar').click();
  await expect(page.locator('#modal-finalizar')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#btn-salvar-conferencia').click();
  await expect.poll(() => page.evaluate(async id => Boolean((await listaRef(id).get({source:'server'})).get('finalizadaEm')), list),
    { timeout: 15000 }).toBe(true);
  const gravado = await page.evaluate(async id=>{
    window.restaurarFetch();
    const doc = await db.collection('conferencias').doc(id).get(servidor);
    return {falhas:window.falhasConsulta,bipes:doc.get('totais.totalBipes')};
  },list);
  assert.ok(gravado.falhas>=2);
  assert.equal(gravado.bipes,3);
  console.log('Fechamento preservou os três bipes após falhas da consulta global.');
}

async function verifyFuros(page) {
  await page.locator('#nav-furos').click();
  await page.getByRole('button', { name: 'Novo furo' }).click();
  await page.locator('#furo-loja').fill(unit);
  await page.locator('#furo-codigo').fill(isbn);
  await page.locator('#furo-produto').fill(title);
  await page.locator('#furo-salvar').click();
  const row = page.locator('.furo-registro').filter({ hasText: title });
  await row.getByRole('button', { name: 'Abrir' }).click();
  await page.locator('#furo-proximaAcao').selectOption('Recontar');
  await page.getByRole('button', { name: 'Assumir' }).click();
  await page.locator('#furo-prazoFuro').fill('2020-01-01');
  await page.locator('#furo-salvar').click();
  await expect(row).toContainText('01/01/2020');
  await page.locator('#furos-unidade').selectOption(unit);
  await page.locator('#furos-responsavel').selectOption('Admin QA');
  await page.locator('#furos-prazo').selectOption('atrasado');
  await expect(row).toContainText('Recontar');
  await expect(row).toContainText('Em atraso');
  console.log('Acompanhamento e filtros de Furos confirmados.');
}

async function verifyOperatorChat(page) {
  await page.locator('#nav-tcl').click();
  await page.locator('#tcl-unidade').selectOption({ label: unit });
  await expect(page.locator('#tcl-resultados')).toContainText(title);
  await page.locator('#tcl-modo-ia').click();
  await page.locator('#tcl-similares-busca').fill('Recomende um livro com teste no título');
  await page.locator('#tcl-similares-enviar').click();
  await expect(page.locator('#tcl-similares-resultados')).toContainText(title);
  await expect(page.locator('#tcl-ia-estado')).toContainText('Busca no catálogo');
  console.log('O operador sem conta recebeu recomendações mesmo com a API de IA indisponível.');
}

async function verifyRoleSwitch(page, adminEmail) {
  const uid = await page.evaluate(() => ME.uid);
  await page.locator('#nav-config').click();
  await page.locator('#conta-gestao').click();
  await page.locator('#login-email').fill(adminEmail);
  await page.locator('#login-senha').fill(password);
  await page.locator('#btn-login').click();
  await expect(page.locator('#user-perfil')).toHaveText('Administrador');
  await page.locator('#nav-config').click();
  await page.locator('#conta-sair').click();
  await expect(page.locator('#user-perfil')).toHaveText('Operador');
  assert.equal(await page.evaluate(() => ME.uid),uid);
  console.log('A troca para a gestão preserva o identificador da estação ao voltar ao modo operador.');
}

async function verifyBaseDeletion(page,list){
  await page.locator('#nav-config').click();
  await page.locator('#nav-fonte').click();
  const button = page.getByRole('button',{name:'Excluir base',exact:true});
  const active = await page.evaluate(async ()=>(await repositorioDauer.unidades())[0]);
  page.once('dialog',dialog=>dialog.dismiss());
  await button.click();
  await expect(button).toBeEnabled();
  assert.equal(await page.evaluate(async ()=>(await repositorioDauer.unidades())[0].versao),active.versao);
  page.once('dialog',dialog=>dialog.accept());
  await button.click();
  await expect(page.locator('#catalogo-historico-estado')).toContainText('Base excluída',{timeout:15000});
  const result = await page.evaluate(async ({active,list})=>{
    const ref = repositorioDauer.colecao().doc(active.id).collection('versoes').doc(active.versao);
    const dados = await listaRef(list).collection('sessoes').get(servidor);
    return [(await repositorioDauer.unidades()).length,(await ref.collection('partes').get(servidor)).size,
      (await ref.collection('indiceTcl').get(servidor)).size,dados.size===2];
  },{active,list});
  assert.deepEqual(result,[0,0,0,true]);
  console.log('Cancelamento e exclusão integral da base confirmados.');
}

async function main() {
  const server = createServer(async (req, res) => {
    try {
      const file = resolve(dist, '.' + decodeURIComponent(new URL(req.url, origin).pathname.replace(/^\/$/, '/index.html')));
      if (!file.startsWith(dist + '/')) throw new Error('Caminho inválido');
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
      const body = await readFile(file);
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  if (!remote) { server.listen(8796, '127.0.0.1'); await once(server, 'listening'); }
  let browser;
  try {
    const adminEmail = await fixture('administrador', 'Admin QA');
    browser = await chromium.launch({
      executablePath: process.env.BLUC_CHROMIUM || undefined,
      args: ['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccess,PrivateNetworkAccessSendPreflights']
    });
    const [admin, worker] = await Promise.all([login(browser, adminEmail), login(browser)]);
    const list = await importCatalog(admin.page);
    await verifyCatalogDeletion(admin.page, list);
    await verifyStations(admin.page, worker, list);
    await verifyExportsAndTcl(admin.page, list);
    await verifyForceClose(browser,admin.page,worker.page,list);
    await finalizeList(admin.page, list);
    await verifyFuros(admin.page);
    await verifyOperatorChat(worker.page);
    await verifyBaseDeletion(admin.page,list);
    await verifyRoleSwitch(worker.page, adminEmail);
  } finally {
    await browser?.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
