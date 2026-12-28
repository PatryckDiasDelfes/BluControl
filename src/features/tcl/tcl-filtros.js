const bibliografiaTcl = new Map();
let recuperacaoBibliografia, timerTemasTcl;
const camposFiltroTcl = ['tipo','fabricante','autor','editora','sessao','genero','assunto'];

function recuperarBibliografiaTcl(){
  recuperacaoBibliografia ||= operarCacheTcl('readonly',store=>store.getAll(),'bibliografia').then(itens=>{
    for(const item of itens)if(!bibliografiaTcl.has(item.isbn))bibliografiaTcl.set(item.isbn,item);
    if(indiceTcl){indiceTcl.preparacaoGrafias = null;indiceTcl.grafias = null;indiceTcl.ultimaGrafia = null;}
    atualizarTemasTcl();
    renderTcl();
  }).catch(()=>{});
  return recuperacaoBibliografia;
}

function gravarBibliografiaTcl(registro){
  bibliografiaTcl.set(registro.isbn,registro);
  operarCacheTcl('readwrite',store=>store.put(registro),'bibliografia').catch(()=>{});
}

function guardarBibliografiaTcl(isbn,livro){
  const anterior = bibliografiaTcl.get(isbn)||{};
  const registro = {...anterior,isbn,at:Date.now()};
  for(const campo of ['titulo','autor','editora','genero','assunto','sinopse']){
    const valor = livro?.[campo];
    if(typeof valor==='string' && valor)registro[campo] = valor.slice(0,campo==='sinopse'?1400:400);
  }
  gravarBibliografiaTcl(registro);
  if(indiceTcl && (registro.genero!==anterior.genero || registro.assunto!==anterior.assunto)){
    clearTimeout(timerTemasTcl);
    timerTemasTcl = setTimeout(atualizarTemasTcl,500);
  }
  if(indiceTcl && registro.autor!==anterior.autor){
    indiceTcl.preparacaoGrafias = null;indiceTcl.grafias = null;
    indiceTcl.ultimaGrafia = null;
  }
}

function registrarConsultaBibliografiaTcl(isbn){
  if(!isbn)return;
  recuperarBibliografiaTcl().then(()=>{
    const anterior = bibliografiaTcl.get(isbn)||{};
    gravarBibliografiaTcl({...anterior,isbn,consultas:(anterior.consultas||0)+1,ultimaConsulta:Date.now()});
  });
}

function isbnsParaCompletarTcl(produtos,limite,{apenasSinopse=true}={}){
  const corte = Date.now()-7*86400000;
  const vistos = new Set();
  return produtos.flatMap(produto=>{
    const isbn = isbnDoProdutoTcl(produto);
    if(!isbn || vistos.has(isbn))return [];
    vistos.add(isbn);
    const meta = bibliografiaTcl.get(isbn);
    const temSinopse = produto.sinopse || meta?.sinopse;
    const temTema = produto.genero || produto.assunto || meta?.genero || meta?.assunto;
    if((temSinopse && (apenasSinopse || temTema)) || meta?.at>=corte)return [];
    return [{isbn,consultas:meta?.consultas||0,ultimaConsulta:meta?.ultimaConsulta||0}];
  }).sort((a,b)=>b.consultas-a.consultas || b.ultimaConsulta-a.ultimaConsulta)
    .slice(0,limite).map(({isbn})=>isbn);
}

async function completarFichaBibliograficaTcl(isbn){
  const livro = await consultarLivroTcl(isbn);
  if(!livro)guardarBibliografiaTcl(isbn,null);
  return livro;
}

function isbnDoProdutoTcl(p){
  if(p.tipoProduto==='outro')return '';
  return isbnCanonico(p.isbn)||isbnCanonico(p.codigoBarras)||isbnCanonico(p.codigo);
}

function sessoesDoProdutoTcl(produto){
  return produto.distribuicao?.length?produto.distribuicao.map(s=>s.localizacao):txt(produto.localizacao).split(' / ').filter(Boolean);
}

function inserirSessoesTcl(indice){
  const select = document.getElementById('tcl-sessao');
  const valor = select.value;
  const opcoes = [...new Set(indice.produtos.flatMap(sessoesDoProdutoTcl))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  select.replaceChildren(new Option('Todas as seções',''),...opcoes.map(s=>new Option(s,s)));
  if(opcoes.includes(valor))select.value = valor;
}

function temasProdutoTcl(p,campo){
  const meta = bibliografiaTcl.size?bibliografiaTcl.get(isbnDoProdutoTcl(p)):null;
  return campo==='genero'?[p.genero,meta?.genero]:[p.assunto,p.categoria,meta?.assunto];
}

function atualizarTemasTcl(){
  if(!indiceTcl)return;
  preencherListaTcl(indiceTcl,'genero','Todos os gêneros');
  preencherListaTcl(indiceTcl,'assunto','Todos os assuntos');
}

function inserirFabricantesTcl(indice){
  preencherListaTcl(indice,'fabricante','Todos os fabricantes');
}

function preencherListaTcl(indice,campo,titulo){
  const select = document.getElementById('tcl-'+campo);
  const anterior = select.value;
  const nomes = new Map();
  for(const produto of indice.produtos){
    if(campo==='genero' || campo==='assunto'){
      for(const valor of temasProdutoTcl(produto,campo)){
        const nome = txt(valor);
        const chave = textoDeBusca(nome);
        if(chave && !nomes.has(chave))nomes.set(chave,nome);
      }
      continue;
    }
    if((produto.tipoProduto==='outro')!==(campo==='fabricante'))continue;
    const nome = txt(produto[campo]);
    const chave = textoDeBusca(nome);
    if(chave && !nomes.has(chave))nomes.set(chave,nome);
  }
  const comparar = new Intl.Collator('pt-BR').compare;
  const opcoes = [...nomes].sort((a,b)=>comparar(a[1],b[1]));
  const lista = document.createDocumentFragment();
  lista.append(new Option(titulo,''));
  for(const [chave,nome] of opcoes)lista.append(new Option(nome,chave));
  select.replaceChildren(lista);
  select.value = nomes.has(anterior)?anterior:'';
}

function alterarTipoTcl(){
  const outros = document.getElementById('tcl-tipo').value==='outro';
  for(const campo of ['fabricante','autor','editora']){
    const entrada = document.getElementById('tcl-'+campo);
    const oculto = campo==='fabricante'?!outros:outros;
    entrada.parentElement.hidden = oculto;
    if(oculto)entrada.value = '';
  }
  renderTcl();
}

function filtrosAtuaisTcl(){
  return Object.fromEntries(camposFiltroTcl.map(campo=>[campo,textoDeBusca(document.getElementById('tcl-'+campo).value)]));
}

function filtrarDetalhesTcl(produtos,filtros,apenasLocal=false){
  if(!Object.values(filtros).some(Boolean))return produtos;
  return produtos.filter(p=>{
    if(filtros.tipo && (p.tipoProduto || 'livro')!==filtros.tipo)return false;
    if(filtros.sessao && !sessoesDoProdutoTcl(p).some(s=>textoDeBusca(s)===filtros.sessao))return false;
    if(filtros.fabricante && textoDeBusca(p.fabricante)!==filtros.fabricante)return false;
    if((filtros.autor || filtros.editora) && p.tipoProduto==='outro')return false;
    if(filtros.autor && textoDeBusca(p.autor)!==filtros.autor)return false;
    if(filtros.editora && textoDeBusca(p.editora)!==filtros.editora)return false;
    if(apenasLocal || (!filtros.genero && !filtros.assunto))return true;
    return ['genero','assunto'].every(campo=>!filtros[campo] ||
      temasProdutoTcl(p,campo).some(v=>textoDeBusca(v)===filtros[campo]));
  });
}

function limparFiltrosTcl(){
  for(const campo of camposFiltroTcl)document.getElementById('tcl-'+campo).value = '';
  alterarTipoTcl();
}

async function enriquecerResultadosTcl(){
  if(!indiceTcl)return;
  const botao = document.getElementById('tcl-enriquecer');
  if(botao.disabled)return;
  const indice = indiceTcl;
  const estado = document.getElementById('tcl-dados-filtros');
  botao.disabled = true;
  try{
    await recuperarBibliografiaTcl();
    if(indiceTcl!==indice || telaAtual!=='tcl')return;
    const valor = textoDeBusca(document.getElementById('tcl-busca').value);
    const itens = filtrarDetalhesTcl(filtrarProdutosTcl(indice,valor),filtrosAtuaisTcl(),true);
    const lote = isbnsParaCompletarTcl(itens,20,{apenasSinopse:false});
    if(!lote.length){estado.textContent = 'Os ISBNs disponíveis neste recorte já foram consultados.';return;}
    let completos=0, falhas=0;
    for(let i=0;i<lote.length;i+=4){
      if(indiceTcl!==indice || telaAtual!=='tcl'){estado.textContent='Consulta interrompida ao mudar de catálogo.';return;}
      estado.textContent = 'Consultando ISBNs · '+i+'/'+lote.length;
      const respostas = await Promise.allSettled(lote.slice(i,i+4).map(async isbn=>{
        const livro = await completarFichaBibliograficaTcl(isbn);
        if(livro?.sinopse)completos++;
      }));
      falhas += respostas.filter(r=>r.status==='rejected').length;
      // Evita insistir em lote quando todas as fontes estão indisponíveis.
      if(falhas===i+respostas.length)break;
    }
    estado.textContent = completos+' ISBN(s) com sinopse encontrada neste lote.'+
      (falhas?' Algumas consultas falharam. Tente novamente.':' Clique novamente para consultar o próximo lote, se houver.');
    renderTcl();
  }finally{botao.disabled = false;}
}
