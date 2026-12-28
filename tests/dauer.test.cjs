const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const XLSX = require('../vendor/xlsx.full.min.js');
const {lerArquivoDauer,lerCatalogoDauer} = new Function('XLSX',
  fs.readFileSync('src/features/conferencia/leitor-dauer.js','utf8')+';return {lerArquivoDauer,lerCatalogoDauer}')(XLSX);

function arquivo(linhas){
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(linhas));
  return new Blob([XLSX.write(wb,{type:'buffer',bookType:'xls'})]);
}

test('Dauer: mercadorias com saldo negativo e custo sem venda',async()=>{
  const xls = arquivo([
    [,,,,,,,,,'Est. Atual','Preço Custo'],
    ['Produto',,,,,'Cód. Barras',,'Fabricante'],
    ['Localização:','Papelaria'],
    ['Mapa',,,,,'9780000000002',,'Fábrica',,-1,10],
    ['Mapa B',,,,,'00012',,'Fábrica',,0,2],
    [,,,,,,,'Total da localização:',,-1]
  ]);
  const {itens} = await lerCatalogoDauer(xls);
  assert.equal(itens.length,2);
  assert.ok(itens.every(p=>p.tipoProduto==='outro' && !p.isbn && p.preco==null && p.fabricante==='Fábrica'));
  assert.equal(itens[0].codigo,'00012');
  assert.equal((await lerArquivoDauer(xls)).sessoes[0].exemplares,-1);
});

test('Dauer: livros continuam em A/G/K',async()=>{
  const {itens} = await lerCatalogoDauer(arquivo([['Localização:','Literatura'],['Livro',,,,,,'9780000000002',,,,3]]));
  assert.equal(itens[0].isbn,'9780000000002');
  assert.equal(itens[0].estoque,3);
});

if(process.env.AMOSTRA)test('Relatório original de mapas',async()=>{
  const xls = new Blob([fs.readFileSync(process.env.AMOSTRA)]);
  const {itens,erros} = await lerCatalogoDauer(xls);
  const {sessoes} = await lerArquivoDauer(xls);
  assert.equal(itens.length,57);
  assert.equal(erros,0);
  assert.ok(itens.every(p=>p.tipoProduto==='outro' && !p.isbn && p.preco==null));
  assert.equal(sessoes[0].exemplares,44);
  assert.equal(itens.reduce((n,p)=>n+Math.max(0,p.estoque),0),46);
});
