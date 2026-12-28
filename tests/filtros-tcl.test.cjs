const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('TCL filtra por tipo, combina com seção e volta a Todos',()=>{
  const campos = new Map();
  const document = {getElementById(id){
    if(!campos.has(id))campos.set(id,{value:''});
    return campos.get(id);
  }};
  const texto = v=>String(v??'').toLowerCase();
  const tcl = new Function('document','textoDeBusca','txt','isbnCanonico','renderTcl',
    fs.readFileSync('src/features/tcl/tcl-filtros.js','utf8')+
    ';return {filtrarDetalhesTcl,filtrosAtuaisTcl,limparFiltrosTcl}')(document,texto,texto,texto,()=>{});
  const livro = {titulo:'Atlas',localizacao:'Mapas'};
  const mapa = {tipoProduto:'outro',localizacao:'Mapas'};
  const caneta = {tipoProduto:'outro',localizacao:'Escrita'};
  const produtos = [livro,mapa,caneta];
  const resultado = ()=>tcl.filtrarDetalhesTcl(produtos,tcl.filtrosAtuaisTcl());
  assert.deepEqual(resultado(),produtos);
  document.getElementById('tcl-tipo').value='livro';
  assert.deepEqual(resultado(),[livro]);
  document.getElementById('tcl-tipo').value='outro';
  assert.deepEqual(resultado(),[mapa,caneta]);
  document.getElementById('tcl-sessao').value='Mapas';
  assert.deepEqual(resultado(),[mapa]);
  tcl.limparFiltrosTcl();
  assert.deepEqual(resultado(),produtos);
});
