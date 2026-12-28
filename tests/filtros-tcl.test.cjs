const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('TCL filtra por tipo, combina com seção e volta a Todos',()=>{
  const campos = new Map();
  const document = {getElementById(id){
    if(!campos.has(id))campos.set(id,{value:'',parentElement:{}});
    return campos.get(id);
  }};
  const texto = v=>String(v??'').toLowerCase();
  const tcl = new Function('document','textoDeBusca','txt','isbnCanonico','renderTcl',
    fs.readFileSync('src/features/tcl/tcl-filtros.js','utf8')+
    ';return {alterarTipoTcl,filtrarDetalhesTcl,filtrosAtuaisTcl,limparFiltrosTcl}')(document,texto,texto,texto,()=>{});
  const livro = {titulo:'Atlas',localizacao:'Mapas'};
  const mapa = {tipoProduto:'outro',fabricante:'GLOMAPAS',localizacao:'Mapas'};
  const caneta = {fabricante:'Glomapas Sul',tipoProduto:'outro',localizacao:'Escrita'};
  const produtos = [livro,mapa,caneta];
  const resultado = ()=>tcl.filtrarDetalhesTcl(produtos,tcl.filtrosAtuaisTcl());
  assert.deepEqual(resultado(),produtos);
  document.getElementById('tcl-tipo').value='livro';
  assert.deepEqual(resultado(),[livro]);
  document.getElementById('tcl-tipo').value='outro';
  const campo = nome=>document.getElementById('tcl-'+nome);
  campo('autor').value='Autor anterior';
  tcl.alterarTipoTcl();
  assert.equal(campo('autor').parentElement.hidden,true);
  assert.equal(campo('editora').parentElement.hidden,true);
  assert.equal(campo('fabricante').parentElement.hidden,false);
  assert.deepEqual(resultado(),[mapa,caneta]);
  campo('fabricante').value='glomapas';
  assert.deepEqual(resultado(),[mapa]);
  campo('tipo').value='livro';
  tcl.alterarTipoTcl();
  assert.equal(campo('fabricante').value,'');
  assert.equal(campo('autor').parentElement.hidden,false);
  assert.equal(campo('editora').parentElement.hidden,false);
  assert.deepEqual(resultado(),[livro]);
  campo('tipo').value='outro';
  tcl.alterarTipoTcl();
  document.getElementById('tcl-sessao').value='Mapas';
  assert.deepEqual(resultado(),[mapa]);
  tcl.limparFiltrosTcl();
  assert.equal(campo('fabricante').parentElement.hidden,true);
  assert.deepEqual(resultado(),produtos);
});

function documentoLista(select){
  return {getElementById:()=>select,createDocumentFragment:()=>({opcoes:[],append(o){this.opcoes.push(o);}})};
}

test('Fabricantes da unidade em ordem, sem vazios ou duplicatas',()=>{
  const select = {value:'',replaceChildren({opcoes}){this.opcoes=opcoes;}};
  const listar = new Function('document','Option','txt','textoDeBusca',
    fs.readFileSync('src/features/tcl/tcl-filtros.js','utf8')+';return inserirFabricantesTcl')(
    documentoLista(select),class {constructor(text,value){this.text=text;this.value=value;}},
    v=>String(v??'').trim(),v=>v.toLowerCase());
  const unidade = (...nomes)=>({produtos:nomes.map(fabricante=>({tipoProduto:'outro',fabricante}))});
  listar(unidade('Zeta',' Alfa ','ALFA',undefined,''));
  assert.deepEqual(select.opcoes.map(o=>o.text),['Todos os fabricantes','Alfa','Zeta']);
  select.value='alfa';
  listar(unidade('ALFA'));
  assert.equal(select.value,'alfa');
  listar(unidade('Beta'));
  assert.equal(select.value,'');
  assert.deepEqual(select.opcoes.map(o=>o.value),['','beta']);
});

test('Autor e editora por unidade, sem correspondências parciais',()=>{
  const select = {value:'',replaceChildren({opcoes}){this.opcoes=opcoes;}};
  const txt = v=>String(v??'').trim();
  const {listar,filtrar} = new Function('document','Option','txt','textoDeBusca',
    fs.readFileSync('src/features/tcl/tcl-filtros.js','utf8')+
    ';return {listar:preencherListaTcl,filtrar:filtrarDetalhesTcl}')(
    documentoLista(select),class {constructor(text){this.text=text;}},txt,v=>txt(v).toLowerCase());
  const produtos = [{autor:'Ana',editora:'Sol'},{autor:'ANA',editora:'Sol Sul'},
    {autor:'Ana Maria',editora:'Sol'},{tipoProduto:'outro',autor:'Ignorar'},{}];
  listar({produtos},'autor','Todos');
  assert.deepEqual(select.opcoes.map(o=>o.text),['Todos','Ana','Ana Maria']);
  listar({produtos},'editora','Todas');
  assert.deepEqual(select.opcoes.map(o=>o.text),['Todas','Sol','Sol Sul']);
  assert.deepEqual(filtrar(produtos,{autor:'ana',editora:'sol'}),[produtos[0]]);
  select.value='sol';
  listar({produtos:[]},'editora','Todas');
  assert.equal(select.value,'');
});

test('Listas de temas usam apenas os produtos da unidade e combinam gênero e assunto',()=>{
  const select = {value:'',replaceChildren({opcoes}){this.opcoes=opcoes;}};
  const txt = v=>String(v??'').trim();
  const {listar,filtrar} = new Function('document','Option','txt','textoDeBusca','isbnCanonico',
    fs.readFileSync('src/features/tcl/tcl-filtros.js','utf8')+
    ';bibliografiaTcl.set("123",{assunto:"Arte"});return {listar:preencherListaTcl,filtrar:filtrarDetalhesTcl}')(
    documentoLista(select),class {constructor(text){this.text=text;}},txt,v=>txt(v).toLowerCase(),txt);
  const produtos = [{genero:'Drama',assunto:'Amor'},{genero:'DRAMA',assunto:'Amor à vida'},
    {codigo:'123',categoria:'Brasil'},{genero:'Drama histórico',assunto:'Amor'}];
  listar({produtos},'genero','Todos');
  assert.deepEqual(select.opcoes.map(o=>o.text),['Todos','Drama','Drama histórico']);
  listar({produtos},'assunto','Todos');
  assert.deepEqual(select.opcoes.map(o=>o.text),['Todos','Amor','Amor à vida','Arte','Brasil']);
  assert.deepEqual(filtrar(produtos,{genero:'drama',assunto:'amor'}),[produtos[0]]);
  select.value='arte';
  listar({produtos:[produtos[0]]},'assunto','Todos');
  assert.equal(select.value,'');
  assert.equal(select.opcoes.length,2);
});
