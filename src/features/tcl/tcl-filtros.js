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
    if(oculto){entrada.value = '';entrada.sincronizarLista?.();}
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
  for(const campo of camposFiltroTcl)document.getElementById('tcl-'+campo).sincronizarLista?.();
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

// O select continua sendo a fonte do valor aplicado ao catálogo.
function iniciarListasTcl(){
  const painel = document.getElementById('tcl-lista');
  const busca = document.getElementById('tcl-lista-busca');
  const lista = document.getElementById('tcl-lista-opcoes');
  let atual, opcoes, proxima;

  function adicionarPagina(){
    const fim = Math.min(proxima+80,opcoes.length);
    const fragmento = document.createDocumentFragment();
    while(proxima<fim){
      const opcao = opcoes[proxima++];
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.textContent = opcao.text;
      botao.setAttribute('aria-pressed',String(opcao.selected));
      botao.onclick = ()=>{
        atual.value = opcao.value;
        painel.close();
        atual.dispatchEvent(new Event('change',{bubbles:true}));
      };
      fragmento.append(botao);
    }
    lista.append(fragmento);
  }

  function pesquisar(){
    const termo = textoDeBusca(busca.value);
    opcoes = Array.from(atual.options).filter(o=>!termo || (o.value && textoDeBusca(o.text).includes(termo)));
    lista.replaceChildren();
    lista.scrollTop = proxima = 0;
    if(!opcoes.length)lista.textContent = 'Nenhuma opção encontrada.';
    else adicionarPagina();
  }

  busca.oninput = pesquisar;
  lista.onscroll = ()=>{
    if(proxima<opcoes.length && lista.scrollHeight-lista.scrollTop-lista.clientHeight<150)adicionarPagina();
  };
  painel.onkeydown = e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();painel.close();return;}
    if(e.target===busca && e.key==='Enter'){
      e.preventDefault();
      if(busca.value.trim())lista.firstElementChild?.click();
    }
    if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      e.preventDefault();
      if(e.key==='ArrowUp'){
        if(e.target!==busca)(e.target.previousElementSibling || busca).focus();
      }else{
        if(e.target===lista.lastElementChild)adicionarPagina();
        (e.target===busca?lista.firstElementChild:e.target.nextElementSibling)?.focus();
      }
    }
  };
  painel.onclose = ()=>{opcoes=[];lista.replaceChildren();atual=null;};
  for(const select of document.querySelectorAll('.tcl-filtros-campos select:not(#tcl-tipo)')){
    const rotulo = select.parentElement;
    const nome = rotulo.firstChild.textContent.trim();
    const abrir = document.createElement('button');
    abrir.type = 'button';
    abrir.className = 'tcl-abrir-lista';
    abrir.id = select.id+'-abrir';
    abrir.setAttribute('aria-haspopup','dialog');
    rotulo.htmlFor = abrir.id;
    select.hidden = true;
    rotulo.append(abrir);
    function sincronizar(){
      abrir.textContent = select.selectedOptions[0]?.text || '';
      abrir.setAttribute('aria-label',nome+' · '+abrir.textContent);
      if(atual===select && painel.open)pesquisar();
    }
    abrir.onclick = ()=>{
      atual = select;
      document.getElementById('tcl-lista-titulo').textContent = nome;
      busca.value = '';
      busca.placeholder = 'Pesquisar '+nome.toLowerCase()+'…';
      busca.setAttribute('aria-label',busca.placeholder);
      pesquisar();
      painel.showModal();
      busca.focus();
    };
    select.addEventListener('change',sincronizar);
    select.sincronizarLista = sincronizar;
    new MutationObserver(sincronizar).observe(select,{childList:true});
    sincronizar();
  }
}
if(typeof window!=='undefined')iniciarListasTcl();
