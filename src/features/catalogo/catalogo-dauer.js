let unidadesCatalogo = [];
let previaCatalogo;
let migracaoDauer;
let indiceTcl;
let versaoTcl;
let tokenTcl = 0;
let tokenUnidadesTcl = 0;
let timerBuscaTcl;
let codigoPendenteTcl;
let carregandoTcl = false;
let bancoCacheTcl;
const indicesTcl = new WeakMap();
const cacheCatalogos = new Map();
const cachePartesTcl = new Map();
const colunasIndiceTcl = ['codigo','titulo','preco','estoque','localizacao','autor','editora','categoria','genero','assunto',
  'isbn','codigoBarras','codigoInterno','tipoProduto','fabricante'];

function* registrosDoIndiceTcl(produtos,partes){
  let posicao = 0;
  for(const [indice,{quantidade}] of partes.entries()){
    for(let i=0;i<quantidade;i++){
      const produto = produtos[posicao++];
      const locais = produto.distribuicao?.map(s=>s.localizacao);
      const sessoes = locais?.length===1 && locais[0]===produto.localizacao?true:locais?.length?locais:null;
      const campos = colunasIndiceTcl.map(campo=>produto[campo]??null);
      for(let j=10;j<campos.length;j++)if(campos[j]===campos[0])campos[j]=true;
      while(campos.at(-1)===null)campos.pop();
      yield [indice,sessoes,...campos];
    }
  }
}

function produtoDoIndiceTcl([parteDetalhes,sessoes,...campos]){
  const produto = Object.fromEntries(campos.map((valor,i)=>[colunasIndiceTcl[i],i>=10 && valor===true?campos[0]:valor]));
  produto.parteDetalhes = parteDetalhes;
  if(sessoes===true)produto.distribuicao = [{localizacao:produto.localizacao}];
  else if(Array.isArray(sessoes))produto.distribuicao = sessoes.map(localizacao=>({localizacao}));
  return produto;
}
let unidadesParaConferencia = [];

function operarCacheTcl(modo,operar,colecao='catalogos'){
  bancoCacheTcl ||= new Promise((resolver,rejeitar)=>{
    const pedido = indexedDB.open('blulivro-tcl',2);
    pedido.onupgradeneeded = ()=>{
      if(!pedido.result.objectStoreNames.contains('catalogos'))pedido.result.createObjectStore('catalogos');
      pedido.result.createObjectStore('bibliografia',{keyPath:'isbn'});
    };
    pedido.onblocked = ()=>rejeitar(new Error('Outra aba está usando uma versão antiga do catálogo.'));
    pedido.onsuccess = ()=>resolver(pedido.result);
    pedido.onerror = ()=>rejeitar(pedido.error);
  });
  return bancoCacheTcl.then(banco=>new Promise((resolver,rejeitar)=>{
    const tx = banco.transaction(colecao,modo);
    const pedido = operar(tx.objectStore(colecao));
    tx.oncomplete = ()=>resolver(pedido.result);
    tx.onabort = ()=>rejeitar(tx.error);
  }));
}

function cnpjDoCatalogo(valor){
  return txt(valor).toUpperCase().replace(/[.\/\s-]/g,'');
}

function formatarCnpjCatalogo(cnpj){
  return cnpj?cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/,'$1.$2.$3/$4-$5'):'';
}

function rotuloUnidadeCatalogo(unidade,limite=Infinity){
  const empresa = unidade.cnpj?' · '+formatarCnpjCatalogo(unidade.cnpj):'';
  return unidade.nome.slice(0,limite-empresa.length)+empresa;
}

const repositorioDauer = {
  colecao(){return db.collection('catalogosDauer');},
  async unidades(incluirBaixas=false){
    const snap = await this.colecao().get(servidor);
    return snap.docs.filter(doc=>incluirBaixas || !doc.get('baixaDe')).map(doc=>({id:doc.id,...doc.data()})).sort((a,b)=>rotuloUnidadeCatalogo(a).localeCompare(rotuloUnidadeCatalogo(b),'pt-BR'));
  },
  async produtos(unidade,guardarNoNavegador=false){
    if(!unidade?.versao)return [];
    const chave = JSON.stringify([firebase.app().options.projectId,ME.uid,unidade.id,unidade.versao]);
    if(!cacheCatalogos.has(chave)){
      const ref = this.colecao().doc(unidade.id).collection('versoes').doc(unidade.versao);
      const leitura = (async()=>{
        // A versão vem do manifesto autorizado. Catálogos publicados são imutáveis.
        const chaveLocal = JSON.stringify([firebase.app().options.projectId,ME.uid,unidade.id]);
        if(guardarNoNavegador){
          const salvo = await operarCacheTcl('readonly',store=>store.get(chaveLocal)).catch(()=>null);
          if(salvo?.versao===unidade.versao && Array.isArray(salvo.produtos) && salvo.produtos.length===unidade.total)return salvo.produtos;
        }
        const produtos = await lerPartes(ref.collection('partes'),unidade.versao,unidade.partes);
        if(guardarNoNavegador)operarCacheTcl('readwrite',store=>store.put({versao:unidade.versao,produtos},chaveLocal)).catch(()=>{});
        return produtos;
      })().catch(erro=>{
        if(cacheCatalogos.get(chave)===leitura)cacheCatalogos.delete(chave);
        throw erro;
      });
      cacheCatalogos.set(chave,leitura);
      if(cacheCatalogos.size>6)cacheCatalogos.delete(cacheCatalogos.keys().next().value);
    }
    return cacheCatalogos.get(chave);
  },
  async indice(unidade){
    if(!unidade?.versao)return [];
    if(!unidade.partesIndice)return this.produtos(unidade,true);
    const chaveLocal = JSON.stringify(['indice',firebase.app().options.projectId,ME.uid,unidade.id]);
    const chave = chaveLocal+'/'+unidade.versao;
    if(!cacheCatalogos.has(chave)){
      const leitura = (async()=>{
        const salvo = await operarCacheTcl('readonly',store=>store.get(chaveLocal)).catch(()=>null);
        if(salvo?.versao===unidade.versao && Array.isArray(salvo.registros) && salvo.registros.length===unidade.total){
          return salvo.registros.map(produtoDoIndiceTcl);
        }
        const ref = this.colecao().doc(unidade.id).collection('versoes').doc(unidade.versao).collection('indiceTcl');
        const registros = await lerPartes(ref,unidade.versao,unidade.partesIndice);
        if(registros.length!==unidade.total)throw new Error('O índice de busca está incompleto.');
        operarCacheTcl('readwrite',store=>store.put({versao:unidade.versao,registros},chaveLocal)).catch(()=>{});
        return registros.map(produtoDoIndiceTcl);
      })().catch(erro=>{if(cacheCatalogos.get(chave)===leitura)cacheCatalogos.delete(chave);throw erro;});
      cacheCatalogos.set(chave,leitura);
      if(cacheCatalogos.size>6)cacheCatalogos.delete(cacheCatalogos.keys().next().value);
    }
    return cacheCatalogos.get(chave);
  },
  async detalhes(unidade,produto){
    const indice = produto?.parteDetalhes;
    if(!Number.isInteger(indice) || indice<0 || indice>=unidade?.partes)return produto;
    const chave = JSON.stringify([firebase.app().options.projectId,ME.uid,unidade.id,unidade.versao,indice]);
    if(!cachePartesTcl.has(chave)){
      const ref = this.colecao().doc(unidade.id).collection('versoes').doc(unidade.versao)
        .collection('partes').doc(unidade.versao+'_'+indice);
      const leitura = ref.get(servidor).then(doc=>{
        if(!doc.exists || doc.get('versao')!==unidade.versao || doc.get('indice')!==indice){
          throw new Error('A ficha do catálogo não está disponível.');
        }
        return JSON.parse(doc.get('dados'));
      }).catch(erro=>{if(cachePartesTcl.get(chave)===leitura)cachePartesTcl.delete(chave);throw erro;});
      cachePartesTcl.set(chave,leitura);
      if(cachePartesTcl.size>6)cachePartesTcl.delete(cachePartesTcl.keys().next().value);
    }
    return (await cachePartesTcl.get(chave)).find(p=>p.codigo===produto.codigo)||produto;
  },
  async publicar(previa){
    const {id,nome,cnpj,anterior,produtos,resumo,arquivo} = previa;
    const versao = crypto.randomUUID();
    const ref = this.colecao().doc(id);
    const nova = ref.collection('versoes').doc(versao);
    const partes = await serializarPartesCatalogo(produtos);
    const indice = await serializarPartesCatalogo(registrosDoIndiceTcl(produtos,partes));
    await Promise.all([gravarPartes(nova.collection('partes'),versao,partes.map(parte=>parte.dados)),
      gravarPartes(nova.collection('indiceTcl'),versao,indice.map(parte=>parte.dados))]);
    await db.runTransaction(async tx=>{
      const atual = await tx.get(ref);
      if(atual.data()?.baixaDe && !anterior){
        const baixa = await tx.get(ref.collection('versoes').doc(atual.get('baixaDe')));
        if(!baixa.get('excluidaEm'))throw new Error('Conclua a exclusão da base antes de importar novamente.');
      }else if((atual.data()?.versao||null)!==anterior)throw new Error('Outro administrador publicou esta unidade. Gere uma nova prévia.');
      const publicacao = {nome,...(cnpj?{cnpj}:{}),versao,partes:partes.length,partesIndice:indice.length,total:produtos.length,at:timestamp(),uid:ME.uid,autor:ME.nome};
      tx.set(nova,{...publicacao,arquivo,resumo});
      tx.set(ref,publicacao);
    });
  }
};
const repositorioProdutos = repositorioDauer;

async function prepararCatalogo(anterior,leitura,substituir=false){
  const novos = new Map();
  const precosConflitantes = new Set();
  let duplicados = 0;
  let limite = performance.now()+8;
  async function cederTela(){
    await new Promise(resolver=>setTimeout(resolver,0));
    limite = performance.now()+8;
  }
  for(const [i,produto] of leitura.itens.entries()){
    if(i%256===0 && performance.now()>=limite)await cederTela();
    const atual = novos.get(produto.codigo);
    if(atual || produto.repetido)duplicados++;
    if(atual){
      if(leitura.porLocalizacao){
        atual.estoque += produto.estoque;
        const local = atual.locais.get(produto.localizacao)||{estoque:0,repetido:false};
        local.estoque += produto.estoque;
        local.repetido ||= Boolean(produto.repetido);
        atual.locais.set(produto.localizacao,local);
      }else{
        if(atual.preco!=null && produto.preco!=null && atual.preco!==produto.preco)precosConflitantes.add(produto.codigo);
        for(const [campo,valor] of Object.entries(produto))atual[campo] ??= valor;
      }
      continue;
    }
    const {repetido,...campos} = produto;
    const locais = new Map();
    if(produto.localizacao && Number.isInteger(produto.estoque)){
      locais.set(produto.localizacao,{estoque:produto.estoque,repetido:Boolean(produto.repetido)});
    }
    novos.set(produto.codigo,{...campos,locais});
  }
  const porCodigo = new Map();
  const aliases = new Map();
  const chaves = produto=>[...new Set([produto.codigo,produto.isbn,produto.codigoBarras,produto.codigoInterno,
    /^\d{9}[\dX]$/.test(codigoNormalizado(produto.isbn))?isbnCanonico(produto.isbn):''].map(codigoNormalizado).filter(Boolean))];
  function indexar(produto){
    for(const alias of chaves(produto)){
      if(!aliases.has(alias))aliases.set(alias,new Set());
      aliases.get(alias).add(produto.codigo);
    }
  }
  for(const [i,produto] of anterior.entries()){
    if(i%256===0 && performance.now()>=limite)await cederTela();
    porCodigo.set(produto.codigo,produto);
    indexar(produto);
  }
  const processados = new Set();
  const substitutos = [];
  const resumo = {encontrados:novos.size,novos:0,atualizados:0,iguais:0,erros:leitura.erros+precosConflitantes.size,duplicados,precosAplicados:0};
  let lidos = 0;
  for(const [codigo,{locais,...importado}] of novos){
    if(lidos++%256===0 && performance.now()>=limite)await cederTela();
    if(precosConflitantes.has(codigo))delete importado.preco;
    if(!importado.titulo && importado.preco==null && !importado.capa)continue;
    if(locais.size){
      importado.localizacao = [...locais.keys()].join(' / ');
      importado.distribuicao = [...locais].map(([localizacao,local])=>({localizacao,...local}));
    }
    const encontrados = new Set(chaves(importado).flatMap(alias=>[...(aliases.get(alias)||[])]));
    if(encontrados.size>1){resumo.erros++;continue;}
    const chave = encontrados.values().next().value||codigo;
    if(processados.has(chave)){resumo.duplicados++;continue;}
    processados.add(chave);
    const antigo = porCodigo.get(chave);
    if(substituir && (!importado.titulo || !Number.isSafeInteger(importado.estoque))){resumo.erros++;continue;}
    if(!antigo && !importado.titulo){resumo.erros++;continue;}
    const atualizado = importado.titulo?{...antigo,...importado,codigo:chave}:{...antigo,
      ...(importado.preco!=null?{preco:importado.preco}:{}),...(importado.capa?{capa:importado.capa}:{})};
    if(!importado.distribuicao && (Number.isInteger(importado.estoque) || importado.localizacao) && atualizado.localizacao){
      atualizado.distribuicao = atualizado.localizacao.includes(' / ') || !Number.isInteger(atualizado.estoque)?[]:
        [{localizacao:atualizado.localizacao,estoque:atualizado.estoque,repetido:false}];
    }
    if(!antigo)resumo.novos++;
    else if(Object.entries(atualizado).some(([k,v])=>k==='distribuicao'?JSON.stringify(antigo[k])!==JSON.stringify(v):antigo[k]!==v))resumo.atualizados++;
    else resumo.iguais++;
    porCodigo.set(chave,atualizado);
    if(importado.preco!=null)resumo.precosAplicados++;
    if(substituir)substitutos.push(atualizado);
    indexar(atualizado);
  }
  if(substituir){
    resumo.removidos = anterior.length-substitutos.length+resumo.novos;
    return {produtos:substitutos,resumo};
  }
  return {produtos:[...porCodigo.values()],resumo};
}

async function gerarPreviaCatalogo(event){
  event.preventDefault();
  if(!exigirPermissao('admin'))return;
  const estado = document.getElementById('catalogo-estado');
  const arquivo = document.getElementById('catalogo-arquivo').files[0];
  const nome = txt(document.getElementById('catalogo-unidade').value);
  const cnpj = cnpjDoCatalogo(document.getElementById('catalogo-cnpj').value);
  if(!arquivo || !nome)return;
  if(cnpj && !/^[A-Z0-9]{12}\d{2}$/.test(cnpj)){
    estado.textContent = 'Confira o CNPJ informado.';
    return;
  }
  const btn = document.getElementById('catalogo-prever');
  const publicar = document.getElementById('catalogo-publicar');
  btn.disabled = publicar.disabled = true;
  previaCatalogo = null;
  document.getElementById('catalogo-amostra').hidden = true;
  estado.textContent = 'Lendo arquivo e comparando com a última versão da unidade…';
  const leitor = criarLeitorDauer('catalogo');
  try{
    const chaveNome = nomeNormalizado(nome);
    let anterior;
    if(migracaoDauer){
      const atual = await repositorioDauer.colecao().doc(migracaoDauer.id).get(servidor);
      if(atual.get('versao')!==migracaoDauer.versao)throw new Error('A base ativa mudou. Feche o modal e reabra a migração.');
      anterior = {id:atual.id,...atual.data()};
    }else{
      const homonimas = (await repositorioDauer.unidades()).filter(u=>nomeNormalizado(u.nome)===chaveNome);
      if(!cnpj && homonimas.length>1)throw new Error('Informe o CNPJ para identificar a unidade com este nome.');
      anterior = cnpj?(homonimas.find(u=>u.cnpj===cnpj)||homonimas.find(u=>!u.cnpj)):homonimas[0];
    }
    const id = anterior?.id||await assinatura(cnpj?JSON.stringify([chaveNome,cnpj]):chaveNome);
    const [atuais,leitura] = await Promise.all([repositorioProdutos.produtos(anterior),leitor.ler(arquivo)]);
    if(!leitura.itens.length)throw new Error('Nenhum produto válido encontrado.');
    const migracao = Boolean(migracaoDauer);
    const {produtos,resumo} = await prepararCatalogo(atuais,leitura,migracao);
    if(document.getElementById('catalogo-arquivo').files[0]!==arquivo ||
      txt(document.getElementById('catalogo-unidade').value)!==nome ||
      cnpjDoCatalogo(document.getElementById('catalogo-cnpj').value)!==cnpj)throw new Error('Arquivo ou unidade alterados. Gere uma nova prévia.');
    if(migracao && !produtos.length)throw new Error('Selecione o relatório completo, com títulos e saldos.');
    if(!resumo.novos && !resumo.atualizados && !resumo.iguais)throw new Error('Nenhuma linha corresponde ao catálogo da unidade. Confira os ISBNs ou os códigos.');
    previaCatalogo = {id,nome,cnpj:cnpj||anterior?.cnpj,cnpjInformado:cnpj,origem:arquivo,migracao,anterior:anterior?.versao||null,produtos,resumo,arquivo:arquivo.name};
    const {novos,atualizados,iguais,erros,duplicados,encontrados} = resumo;
    const precificados = produtos.filter(p=>precoDeVendaDauer(p.preco)!==null).length;
    const precosNoArquivo = leitura.itens.some(p=>p.preco!=null);
    estado.textContent = `${nome} · ${encontrados} produtos únicos · ${novos} novos · ${atualizados} atualizados · ${iguais} iguais · ${erros} inconsistência(s) · ${duplicados} repetição(ões) · ${resumo.precosAplicados} preços de venda aproveitados deste arquivo · ${precificados} produtos com preço no catálogo após a publicação.`+
      (precosNoArquivo?'':' Nenhum preço de venda encontrado neste arquivo.')+
      (migracao?' Produtos da versão anterior que sairão do catálogo ativo: '+resumo.removidos+'.':'');
    renderAmostraCatalogo(atuais,produtos);
    publicar.disabled = false;
  }catch(erro){estado.textContent = mensagemErro(erro);}
  finally{btn.disabled = false;leitor.fechar();}
}

function invalidarPreviaCatalogo(){
  previaCatalogo = null;
  document.getElementById('catalogo-publicar').disabled = true;
  document.getElementById('catalogo-amostra').hidden = true;
}

function renderAmostraCatalogo(anteriores,produtos){
  const base = new Map(anteriores.map(p=>[p.codigo,p]));
  const destaques = [], mudancas = [];
  let totalDestaques = 0;
  for(const p of produtos){
    const anterior = base.get(p.codigo);
    const preco = precoDeVendaDauer(p.preco), precoAnterior = precoDeVendaDauer(anterior?.preco);
    const precoMudou = preco!==precoAnterior;
    const alerta = anterior && ((precoAnterior>0 && preco!=null && Math.abs(preco-precoAnterior)/precoAnterior>=.3) ||
      (anterior.estoque>0 && p.estoque===0));
    if(alerta){totalDestaques++;if(destaques.length<8)destaques.push(p);}
    else if(mudancas.length<8 && (!anterior || precoMudou || p.estoque!==anterior.estoque || p.localizacao!==anterior.localizacao))mudancas.push(p);
  }
  const amostra = [...destaques,...mudancas].slice(0,8);
  const celula = (novo,antigo)=>esc(novo)+(antigo!=null && novo!==antigo?'<small class="subtabela">Antes: '+esc(antigo)+'</small>':'');
  const painel = document.getElementById('catalogo-amostra');
  painel.hidden = false;
  painel.innerHTML = `<h3>Amostra da publicação</h3><p class="ajuda">${totalDestaques?esc(totalDestaques)+' mudanças para conferir, com preço variando 30% ou mais ou estoque passando para zero.':'Confira os dados que serão publicados.'}</p>`+
    `<div class="tbl-wrap"><table><thead><tr><th>ISBN / código</th><th>Produto</th><th>Preço de venda</th><th>Estoque</th><th>Localização</th></tr></thead><tbody>${(amostra.length?amostra:produtos.slice(0,8)).map(p=>{
      const a = base.get(p.codigo);
      return '<tr><td>'+esc(p.isbn||p.codigo)+'</td><td>'+esc(p.titulo)+'</td><td>'+celula(formatarPrecoTcl(p.preco),a&&formatarPrecoTcl(a.preco))+'</td><td>'+celula(p.estoque??'—',a?.estoque)+'</td><td>'+celula(p.localizacao||'—',a?.localizacao)+'</td></tr>';
    }).join('')}</tbody></table></div>`;
}

async function publicarCatalogo(){
  if(!exigirPermissao('admin') || !previaCatalogo)return;
  const atual = previaCatalogo;
  if(document.getElementById('catalogo-arquivo').files[0]!==atual.origem ||
    txt(document.getElementById('catalogo-unidade').value)!==atual.nome ||
    cnpjDoCatalogo(document.getElementById('catalogo-cnpj').value)!==atual.cnpjInformado){toast('Gere uma nova prévia antes de publicar.');return;}
  const estado = document.getElementById('catalogo-estado');
  const btn = document.getElementById('catalogo-publicar');
  if(btn.disabled)return;
  if(atual.migracao && (atual.resumo.removidos || atual.resumo.erros) &&
    !confirm('Publicar a substituta com '+atual.resumo.removidos+' produto(s) a retirar e '+atual.resumo.erros+' inconsistência(s) no arquivo?'))return;
  btn.disabled = document.getElementById('catalogo-prever').disabled = true;
  estado.textContent = 'Gravando versão e publicando catálogo…';
  try{
    await repositorioDauer.publicar(atual);
    previaCatalogo = null;
    document.getElementById('catalogo-amostra').hidden = true;
    estado.textContent = 'Catálogo atualizado para '+atual.nome+'.';
    registrarAuditoria('Catálogo Dauer atualizado · '+atual.nome+' · '+atual.resumo.encontrados+' produtos.');
    if(atual.migracao){
      fecharMigracaoDauer(true);
      document.getElementById('catalogo-historico-estado').textContent = 'Base substituída. Agora você pode excluir a versão anterior.';
    }
    await renderFonteDados();
  }catch(erro){estado.textContent = mensagemErro(erro);btn.disabled=false;}
  finally{document.getElementById('catalogo-prever').disabled = false;}
}

const avisoCatalogoAtivo = 'Esta base está em uso pelo TCL, por Furos e na preparação de conferências. Publique uma nova base para a mesma unidade antes de excluir esta versão.';

function prepararAtualizacaoDauer(nome,cnpj){
  invalidarPreviaCatalogo();
  document.getElementById('catalogo-unidade').value = nome;
  document.getElementById('catalogo-cnpj').value = cnpj;
  const arquivo = document.getElementById('catalogo-arquivo');
  arquivo.value = '';
  document.getElementById('catalogo-estado').textContent = 'Selecione o arquivo da nova base, gere a prévia e publique para esta unidade.';
  arquivo.focus();
}

function alternarEditorDauer(migrando){
  const destino = migrando?'catalogo-migracao-editor':'catalogo-editor-origem';
  document.getElementById(destino).append(document.getElementById('catalogo-editor'));
  for(const id of ['catalogo-unidade','catalogo-cnpj'])document.getElementById(id).readOnly = migrando;
  document.getElementById('catalogo-dica-complemento').hidden = migrando;
  document.getElementById('catalogo-publicar').textContent = migrando?'Publicar substituta':'Publicar catálogo';
}

function abrirMigracaoDauer(unidade){
  const modal = document.getElementById('modal-migrar-catalogo');
  if(modal.open || document.getElementById('catalogo-prever').disabled)return;
  migracaoDauer = unidade;
  alternarEditorDauer(true);
  prepararAtualizacaoDauer(unidade.nome,unidade.cnpj||'');
  modal.showModal();
  document.getElementById('catalogo-arquivo').focus();
}

function fecharMigracaoDauer(publicada=false){
  if(!publicada && document.getElementById('catalogo-prever').disabled)return;
  migracaoDauer = null;
  alternarEditorDauer(false);
  invalidarPreviaCatalogo();
  document.getElementById('catalogo-arquivo').value = '';
  if(!publicada)document.getElementById('catalogo-estado').textContent = '';
  document.getElementById('modal-migrar-catalogo').close();
}

async function renderFonteDados(){
  if(!pode('admin'))return;
  const corpo = document.getElementById('historico-catalogo');
  try{
    const unidades = await repositorioDauer.unidades(true);
    const versoes = await Promise.all(unidades.map(async u=>{
      if(u.baixaDe){
        const anterior = await repositorioDauer.colecao().doc(u.id).collection('versoes').doc(u.baixaDe).get(servidor);
        return anterior.get('excluidaEm')?[]:[{...u,unidadeId:u.id}];
      }
      const snap = await repositorioDauer.colecao().doc(u.id).collection('versoes').orderBy('at','desc').limit(20).get(servidor);
      return snap.docs.filter(d=>!d.get('baixaDe')).map(d=>({...d.data(),unidadeId:u.id,ativa:u.versao===d.id,versao:d.id}));
    }));
    corpo.innerHTML = versoes.flat().map(v=>{
      const apagarBase = v.ativa || v.baixaDe?`<button type="button" class="btn sec btn-sm" onclick="excluirBaseDauer(${arg(v.unidadeId)},${arg(v.versao)},this)">${v.baixaDe?'Concluir exclusão da base':'Excluir base'}</button>`:'';
      if(v.baixaDe)return `<tr><td>${esc(rotuloUnidadeCatalogo(v))}</td><td colspan="5">Exclusão pendente ${apagarBase}</td></tr>`;
      const restaurar = v.ativa || v.excluindo || v.excluidaEm?'':`<button type="button" class="btn sec btn-sm" onclick="restaurarVersaoDauer(${arg(v.unidadeId)},${arg(v.versao)},this)">Restaurar</button>`;
      const excluir = v.excluidaEm?'':`<button type="button" class="btn sec btn-sm" onclick="excluirVersaoDauer(${arg(v.unidadeId)},${arg(v.versao)},this)">${v.excluindo?'Concluir exclusão':v.ativa?'Substituir base':'Excluir versão'}</button>`;
      const atualizar = v.ativa?`<button type="button" class="btn sec btn-sm" onclick="prepararAtualizacaoDauer(${arg(v.nome)},${arg(v.cnpj||'')})">Atualizar base</button>`:'';
      const situacao = v.ativa?'Ativa':v.excluidaEm?'Excluída':v.excluindo?'Exclusão pendente':'Anterior';
      return `<tr><td>${esc(rotuloUnidadeCatalogo(v))}</td><td>${esc(v.arquivo)}</td><td>${esc(v.autor)}</td><td>${v.at?dataBr.format(dataMs(v.at)):'—'}</td><td>${v.total}</td><td>${situacao}<div class="row-btn">${atualizar}${restaurar}${excluir}${apagarBase}</div></td></tr>`;
    }).join('')||'<tr><td colspan="6">Nenhuma publicação.</td></tr>';
  }catch(erro){corpo.innerHTML = `<tr><td colspan="6">${esc(mensagemErro(erro))}</td></tr>`;}
}

// O Firestore só permite apagar partes de versões substituídas.
// A nova versão contém um único recibo administrativo, sem produtos.
async function registrarBaixaDauer(ref,versao){
  const recibo = ref.collection('versoes').doc();
  return db.runTransaction(async tx=>{
    const atual = await tx.get(ref);
    if(!atual.exists || atual.get('versao')!==versao)throw new Error('A base mudou. Confira a versão e tente novamente.');
    if(atual.get('baixaDe'))return atual.get('baixaDe');
    const baixa = {nome:atual.get('nome'),cnpj:atual.get('cnpj')||'',versao:recibo.id,baixaDe:versao,
      partes:1,total:1,partesIndice:0,uid:ME.uid,autor:ME.nome,at:timestamp()};
    tx.set(recibo.collection('partes').doc(recibo.id+'_0'),{
      indice:0,versao:recibo.id,dados:JSON.stringify([{baixaDe:versao}])
    });
    tx.set(recibo,{...baixa,arquivo:'Registro de exclusão'});
    tx.set(ref,baixa);
    return versao;
  });
}

async function apagarVersoesDauer(ref,ultima){
  const versoes = ref.collection('versoes');
  const snap = await versoes.get(servidor);
  // A antiga versão ativa é o marcador de conclusão, sempre apagada por último.
  const alvos = snap.docs.filter(d=>!d.get('baixaDe') && !d.get('excluidaEm'));
  alvos.sort((a,b)=>Number(a.id===ultima)-Number(b.id===ultima));
  for(const doc of alvos){
    if(!doc.get('excluindo'))await doc.ref.update({excluindo:true});
    await Promise.all(['partes','indiceTcl'].map(nome=>apagarColecao(doc.ref.collection(nome))));
    await doc.ref.update({excluidaEm:timestamp()});
  }
}

async function excluirBaseDauer(id,versao,botao){
  if(!exigirPermissao('admin') || botao.disabled)return;
  const estado = document.getElementById('catalogo-historico-estado');
  const ref = repositorioDauer.colecao().doc(id);
  botao.disabled = true;
  try{
    const atual = await ref.get(servidor);
    if(!atual.exists || atual.get('versao')!==versao)throw new Error('A base mudou. Confira a versão e tente novamente.');
    const nome = rotuloUnidadeCatalogo(atual.data());
    if(!confirm('Excluir definitivamente a base de '+nome+'?\n\nTodos os produtos e índices de TODAS as versões desta unidade serão apagados. A base sairá do TCL, de Furos e das novas conferências. Conferências já importadas serão mantidas.\n\nEsta ação não pode ser desfeita.'))return;
    estado.textContent = 'Excluindo base de '+nome+'…';
    const ultima = await registrarBaixaDauer(ref,versao);
    invalidarPreviaCatalogo();
    cacheCatalogos.clear();
    cachePartesTcl.clear();
    unidadesCatalogo = unidadesCatalogo.filter(u=>u.id!==id);
    if(document.getElementById('tcl-unidade').value===id){
      tokenTcl++;
      indiceTcl = versaoTcl = null;
      document.getElementById('tcl-resultados').replaceChildren();
    }
    const chave = [firebase.app().options.projectId,ME.uid,id];
    for(const k of [chave,['indice',...chave]]){
      await operarCacheTcl('readwrite',store=>store.delete(JSON.stringify(k))).catch(()=>{});
    }
    await apagarVersoesDauer(ref,ultima);
    registrarAuditoria('Base Dauer excluída · '+nome+' · '+ultima);
    estado.textContent = 'Base excluída · '+nome+'. Conferências importadas preservadas.';
  }catch(erro){
    estado.textContent = mensagemErro(erro)+' Se a exclusão estiver pendente, use “Concluir exclusão da base”.';
  }finally{
    botao.disabled = false;
    await renderFonteDados();
  }
}

async function excluirVersaoDauer(id,versao,botao){
  if(!exigirPermissao('admin') || botao.disabled)return;
  const estado = document.getElementById('catalogo-historico-estado');
  const unidade = repositorioDauer.colecao().doc(id);
  const alvo = unidade.collection('versoes').doc(versao);
  botao.disabled = true;
  try{
    const atual = await unidade.get(servidor);
    if(atual.get('versao')===versao){
      estado.textContent = avisoCatalogoAtivo;
      abrirMigracaoDauer({id,...atual.data()});
      return;
    }
    if(!atual.get('versao'))throw new Error('Publique uma base para esta unidade antes de excluir versões.');
    const registro = await alvo.get(servidor);
    if(!registro.exists || registro.get('excluidaEm'))return;
    if(!registro.get('excluindo') && !confirm('Excluir definitivamente os livros desta versão anterior? As conferências já importadas conservam seus dados. Rascunhos antigos desta versão podem exigir uma nova prévia.'))return;
    await db.runTransaction(async tx=>{
      const [publicada,anterior] = await Promise.all([tx.get(unidade),tx.get(alvo)]);
      if(!publicada.get('versao') || publicada.get('versao')===versao)throw new Error(avisoCatalogoAtivo);
      if(!anterior.exists)throw new Error('Versão indisponível.');
      if(!anterior.get('excluindo'))tx.update(alvo,{excluindo:true});
    });
    await Promise.all([apagarColecao(alvo.collection('partes')),apagarColecao(alvo.collection('indiceTcl'))]);
    await db.runTransaction(async tx=>{
      const anterior = await tx.get(alvo);
      if(!anterior.get('excluidaEm'))tx.update(alvo,{excluidaEm:timestamp()});
    });
    registrarAuditoria('Versão do catálogo Dauer excluída · '+rotuloUnidadeCatalogo(atual.data()));
    estado.textContent = 'Versão anterior excluída. A base ativa continua disponível.';
    await renderFonteDados();
  }catch(erro){
    estado.textContent = mensagemErro(erro);
    await renderFonteDados();
  }finally{botao.disabled = false;}
}

async function restaurarVersaoDauer(id,versao,botao){
  if(!exigirPermissao('admin') || botao.disabled || !confirm('Publicar uma cópia desta versão como catálogo ativo da unidade?'))return;
  botao.disabled = true;
  const estado = document.getElementById('catalogo-estado');
  estado.textContent = 'Restaurando versão…';
  const ref = repositorioDauer.colecao().doc(id);
  try{
    const [atual,alvo] = await Promise.all([ref.get(servidor),ref.collection('versoes').doc(versao).get(servidor)]);
    if(!atual.exists || atual.get('baixaDe') || !alvo.exists || alvo.get('baixaDe') || alvo.get('excluindo'))throw new Error('Esta versão não está mais disponível.');
    if(atual.get('versao')===versao){estado.textContent='Esta versão já está ativa.';return;}
    const produtos = await repositorioDauer.produtos({id,...alvo.data(),versao});
    if(!produtos.length || produtos.length!==alvo.get('total'))throw new Error('A versão selecionada está incompleta.');
    await repositorioDauer.publicar({id,nome:atual.get('nome'),cnpj:atual.get('cnpj'),anterior:atual.get('versao'),produtos,
      resumo:{restauradaDe:versao},arquivo:'Restauração · '+alvo.get('arquivo')});
    previaCatalogo = null;
    document.getElementById('catalogo-publicar').disabled = true;
    document.getElementById('catalogo-amostra').hidden = true;
    estado.textContent = 'Versão restaurada para '+atual.get('nome')+'.';
    registrarAuditoria('Versão do Dauer restaurada · '+atual.get('nome')+' · '+versao);
    await renderFonteDados();
  }catch(erro){estado.textContent = mensagemErro(erro);}
  finally{botao.disabled = false;}
}

async function abrirTcl(){
  const lista = document.getElementById('tcl-unidade');
  const rodada = ++tokenUnidadesTcl;
  recuperarBibliografiaTcl();
  if(!indiceTcl){
    carregandoTcl = true;
    document.getElementById('tcl-status').textContent = 'Carregando unidades…';
  }
  try{
    const unidades = await repositorioProdutos.unidades();
    if(rodada!==tokenUnidadesTcl || telaAtual!=='tcl')return;
    unidadesCatalogo = unidades;
    const atual = lista.value;
    lista.innerHTML = unidadesCatalogo.map(u=>`<option value="${esc(u.id)}">${esc(rotuloUnidadeCatalogo(u))}</option>`).join('')||'<option value="">Nenhuma unidade cadastrada</option>';
    if(unidadesCatalogo.some(u=>u.id===atual))lista.value = atual;
    carregarTcl();
  }catch(erro){
    if(rodada!==tokenUnidadesTcl || telaAtual!=='tcl')return;
    tokenTcl++;
    indiceTcl = versaoTcl = null;
    carregandoTcl = false;
    document.getElementById('tcl-resultados').replaceChildren();
    document.getElementById('pag-tcl').hidden = true;
    document.getElementById('tcl-status').textContent = 'Falha ao consultar as unidades. '+mensagemErro(erro);
    resolverCodigoPendenteTcl(document.getElementById('tcl-unidade').value);
  }
}

async function carregarTcl(){
  const rodada = ++tokenTcl;
  const unidade = unidadesCatalogo.find(u=>u.id===document.getElementById('tcl-unidade').value);
  const estado = document.getElementById('tcl-status');
  const chave = unidade && unidade.id+'/'+unidade.versao;
  if(chave && chave===versaoTcl && indiceTcl){renderTcl();return;}
  if(versaoTcl)limparSimilaresTcl(false);
  indiceTcl = versaoTcl = null;
  document.getElementById('tcl-resultados').replaceChildren();
  document.getElementById('pag-tcl').hidden = true;
  carregandoTcl = Boolean(unidade?.versao);
  if(!carregandoTcl){
    estado.textContent = 'Nenhum catálogo publicado para consulta.';
    resolverCodigoPendenteTcl(unidade?.id);
    return;
  }
  estado.textContent = 'Carregando produtos…';
  try{
    const itens = await repositorioProdutos.indice(unidade);
    if(rodada!==tokenTcl)return;
    const indice = await prepararBuscaTcl(itens,()=>rodada===tokenTcl);
    if(!indice || rodada!==tokenTcl)return;
    indiceTcl = indice;
    inserirSessoesTcl(indiceTcl);
    inserirFabricantesTcl(indiceTcl);
    atualizarTemasTcl();
    preencherListaTcl(indiceTcl,'autor','Todos os autores');
    preencherListaTcl(indiceTcl,'editora','Todas as editoras');
    versaoTcl = chave;
    carregandoTcl = false;
    if(telaAtual!=='tcl'){codigoPendenteTcl=null;return;}
    renderTcl();
    if(indice.produtos.length>4000)iniciarIndiceGrafiasTcl(indice);
    resolverCodigoPendenteTcl(unidade.id);
  }catch(erro){
    if(rodada!==tokenTcl)return;
    carregandoTcl = false;
    estado.textContent = 'Falha ao carregar os produtos. '+mensagemErro(erro);
    resolverCodigoPendenteTcl(unidade.id);
  }
}

function resolverCodigoPendenteTcl(unidade){
  const pendente = codigoPendenteTcl;
  codigoPendenteTcl = null;
  if(telaAtual==='tcl' && pendente && (!pendente.unidade || pendente.unidade===unidade))abrirCodigoTcl(pendente.codigo,pendente.campo);
}

async function prepararBuscaTcl(produtos,aindaAtual){
  if(indicesTcl.has(produtos))return indicesTcl.get(produtos);
  const porCodigo = new Map(), porId = new Map();
  const textos = [];
  let limite = performance.now()+8;
  for(const [i,produto] of produtos.entries()){
    if(i%256===0 && performance.now()>=limite){
      await new Promise(resolver=>setTimeout(resolver,0));
      if(!aindaAtual())return null;
      limite = performance.now()+8;
    }
    porId.set(produto.codigo,produto);
    for(const campo of ['codigo','isbn','codigoBarras','codigoInterno']){
      const codigo = codigoNormalizado(produto[campo]);
      if(codigo && !porCodigo.has(codigo))porCodigo.set(codigo,produto);
      const isbn = campo!=='codigoInterno' && /^\d{9}[\dX]$/.test(codigo)?isbnCanonico(codigo):'';
      if(isbn && !porCodigo.has(isbn))porCodigo.set(isbn,produto);
    }
    textos.push(textoDeBusca([produto.titulo,produto.fabricante,produto.autor,produto.editora,produto.categoria,
      produto.codigo,produto.isbn,produto.codigoBarras,produto.codigoInterno].join('\u0000')));
  }
  const indice = {produtos,textos,porId,porCodigo,consulta:null,resultados:produtos};
  indicesTcl.set(produtos,indice);
  return indice;
}

function filtrarProdutosTcl(indice,consulta){
  if(indice.consulta!==consulta){
    indice.resultados = consulta?indice.produtos.filter((_,i)=>indice.textos[i].includes(consulta)):indice.produtos;
    indice.consulta = consulta;
  }
  return indice.resultados;
}

function programarBuscaTcl(){
  codigoPendenteTcl = null;
  document.getElementById('tcl-consultar-isbn').disabled = !isbnCanonico(document.getElementById('tcl-busca').value);
  clearTimeout(timerBuscaTcl);
  timerBuscaTcl = setTimeout(renderTcl,110);
}

function alternarModoTcl(modo){
  const ia = modo==='ia';
  document.getElementById('tcl-catalogo').hidden = ia;
  document.getElementById('tcl-similares').hidden = !ia;
  document.getElementById('tcl-modo-catalogo').setAttribute('aria-pressed',String(!ia));
  document.getElementById('tcl-modo-ia').setAttribute('aria-pressed',String(ia));
  document.getElementById(ia?'tcl-similares-busca':'tcl-busca').focus({preventScroll:true});
}

function abrirAlternativasDaBuscaTcl(){
  alternarModoTcl('ia');
  const consulta = document.getElementById('tcl-busca').value.trim();
  if(consulta.length<2)return;
  document.getElementById('tcl-similares-busca').value = consulta;
  buscarSimilaresTcl();
}

function renderTcl(){
  clearTimeout(timerBuscaTcl);
  if(!indiceTcl || telaAtual!=='tcl')return;
  const valor = document.getElementById('tcl-busca').value;
  const q = textoDeBusca(valor);
  const exato = indiceTcl.porCodigo.get(codigoNormalizado(valor))||indiceTcl.porCodigo.get(isbnCanonico(valor));
  const filtrados = exato?[]:filtrarProdutosTcl(indiceTcl,q);
  const corrigir = !filtrados.length && !exato && podeCorrigirGrafiaTcl(q);
  const indiceGrande = indiceTcl.produtos.length>4000;
  const preparando = corrigir && indiceGrande && !indiceTcl.grafias;
  if(preparando)iniciarIndiceGrafiasTcl(indiceTcl);
  const aproximacao = corrigir && !preparando?encontrarGrafiasTcl(indiceTcl,q):null;
  const itensBase = exato?[exato]:aproximacao?.itens.length?aproximacao.itens:filtrados;
  sugerirBuscaTcl(aproximacao?.sugestoes||[],Boolean(aproximacao?.itens.length));
  const filtros = filtrosAtuaisTcl();
  const itens = filtrarDetalhesTcl(itensBase,filtros);
  document.getElementById('tcl-status').textContent = itens.length?(itens.length===1?'1 produto encontrado.':itens.length.toLocaleString('pt-BR')+' produtos encontrados.'):preparando?'Buscando variações de grafia…':'Nenhum produto encontrado.';
  document.getElementById('tcl-resultados').innerHTML = paginar('pag-tcl',itens,50,JSON.stringify([versaoTcl,q,filtros]))
    .map(p=>{
      const autor = p.tipoProduto==='outro'?['Outros produtos',p.fabricante].filter(Boolean).join(' · '):p.autor||bibliografiaTcl.get(isbnDoProdutoTcl(p))?.autor;
      const estoque = p.estoque==null?'—':p.estoque;
      const saldo = Number(p.estoque)>0?'disponivel':p.estoque==null?'desconhecido':'zerado';
      return `<tr>
        <td><button class="tcl-livro-link" type="button" onclick="mostrarProdutoTcl(${arg(p.codigo)})">${esc(p.titulo)}</button>
          ${autor?'<small class="tcl-autor-linha">'+esc(autor)+'</small>':''}</td>
        <td data-rotulo="Preço" class="tcl-preco-linha">${formatarPrecoTcl(p.preco)}</td>
        <td data-rotulo="Estoque"><span class="tcl-saldo" data-saldo="${saldo}">${esc(estoque)}</span></td>
        <td data-rotulo="Localização">${esc(p.localizacao||'—')}</td>
        <td data-rotulo="ISBN"><code>${esc(p.tipoProduto==='outro'?p.codigoBarras:isbnDoProdutoTcl(p)||p.isbn||'—')}</code></td>
      </tr>`;
    }).join('')||(preparando?'<tr><td colspan="5" class="empty">Buscando variações de grafia…</td></tr>':
      '<tr class="tcl-sem-resultado"><td colspan="5">Nenhum produto corresponde à busca. '+
      '<button type="button" class="tcl-livro-link" onclick="abrirAlternativasDaBuscaTcl()">Buscar alternativas com IA</button></td></tr>');
}

function localizarBipeTcl(event){
  if(event.key!=='Enter' || event.isComposing)return;
  event.preventDefault();
  if(!event.repeat)solicitarCodigoTcl(event.currentTarget);
}

function ultimoIsbnConcatenadoTcl(valor){
  const compacto = valor.toUpperCase().replace(/[\s-]/g,'');
  if(![20,23,26].includes(compacto.length))return '';
  const pares = [13,10].map(tamanho=>[isbnCanonico(compacto.slice(0,tamanho)),isbnCanonico(compacto.slice(tamanho))])
    .filter(([anterior,proximo])=>anterior && proximo);
  const anterior = fichaTclAtual?.isbnValidado || isbnCanonico(document.getElementById('tcl-busca').value);
  return pares.find(([isbn])=>isbn===anterior)?.[1] || (pares.length===1?pares[0][1]:'');
}

function solicitarCodigoTcl(campo){
  const bruto = codigoNormalizado(campo.value);
  if(!bruto)return;
  const codigo = indiceTcl?.porCodigo.has(bruto)?bruto:
    isbnCanonico(bruto)||ultimoIsbnConcatenadoTcl(bruto)||bruto;
  if(carregandoTcl){
    codigoPendenteTcl = {codigo,campo,unidade:document.getElementById('tcl-unidade').value};
    document.getElementById('tcl-status').textContent = 'Carregando catálogo para consultar este código…';
    campo.select();
    return;
  }
  abrirCodigoTcl(codigo,campo);
}

function abrirCodigoTcl(codigo,campo){
  const isbn = isbnCanonico(codigo);
  const exato = indiceTcl?.porCodigo.get(codigo)||indiceTcl?.porCodigo.get(isbn);
  const proximo = document.getElementById('tcl-proximo-isbn');
  const aviso = document.getElementById('tcl-proximo-status');
  if(!exato && !isbn){
    if(campo===proximo){
      aviso.textContent = 'Código não encontrado. Confira a leitura e tente novamente.';
      aviso.hidden = false;
      proximo.select();
    }else renderTcl();
    return;
  }
  const busca = document.getElementById('tcl-busca');
  busca.value = codigo;
  document.getElementById('tcl-consultar-isbn').disabled = !isbn;
  if(campo===busca){
    busca.focus();
    busca.select();
  }
  renderTcl();
  abrirFichaTcl(exato,isbn);
  proximo.focus({preventScroll:true});
}

function mostrarProdutoTcl(codigo){
  const p = indiceTcl?.porId.get(codigo);
  if(p)abrirFichaTcl(p);
}

function produtoPorCodigo(produtos,codigo){
  return produtos.filter(p=>[p.codigo,p.isbn,p.codigoBarras,p.codigoInterno].some(v=>codigoNormalizado(v)===codigo));
}

async function carregarUnidadesParaConferencia(){
  const select = document.getElementById('catalogo-lista-unidade');
  const estado = document.getElementById('catalogo-lista-status');
  const atual = select.value;
  select.disabled = true;
  document.getElementById('catalogo-lista-prever').disabled = true;
  try{
    unidadesParaConferencia = await repositorioProdutos.unidades();
    select.innerHTML = '<option value="">Selecione uma unidade</option>'+unidadesParaConferencia.map(u=>
      `<option value="${esc(u.id)}">${esc(rotuloUnidadeCatalogo(u))}</option>`).join('');
    if(unidadesParaConferencia.some(u=>u.id===atual))select.value = atual;
    estado.textContent = unidadesParaConferencia.length?'':'Nenhum catálogo publicado. Um administrador pode publicar em Configurações → Fonte de dados.';
    select.disabled = !unidadesParaConferencia.length;
  }catch(erro){
    estado.textContent = mensagemErro(erro);
  }finally{atualizarBotaoPreviaDaBase();}
}

function atualizarBotaoPreviaDaBase(){
  const select = document.getElementById('catalogo-lista-unidade');
  document.getElementById('catalogo-lista-prever').disabled = select.disabled || !select.value;
}

async function lerSessoesDaBase(unidade,pendentes){
  const produtos = await repositorioProdutos.produtos(unidade);
  const sessoes = new Map();
  let semSaldo = 0, localIndefinido = 0;
  let limite = performance.now()+8;
  for(const [i,produto] of produtos.entries()){
    if(i%256===0 && performance.now()>=limite){
      await new Promise(resolver=>setTimeout(resolver,0));
      limite = performance.now()+8;
    }
    if(!Number.isSafeInteger(produto.estoque) || (produto.estoque<0 && produto.tipoProduto!=='outro')){semSaldo++;continue;}
    let distribuicao = produto.distribuicao||[];
    if(!distribuicao.length){
      const indefinido = !produto.localizacao || produto.localizacao.includes(' / ');
      if(indefinido)localIndefinido++;
      distribuicao = [{localizacao:indefinido?'Localização a revisar':produto.localizacao,estoque:produto.estoque}];
    }
    for(const posicao of distribuicao){
      if(!Number.isSafeInteger(posicao.estoque) || (posicao.estoque<0 && produto.tipoProduto!=='outro')){semSaldo++;continue;}
      const secao = posicao.localizacao||'Localização a revisar';
      const chave = nomeNormalizado(secao);
      if(pendentes && !pendentes.has(chave))continue;
      if(!sessoes.has(chave))sessoes.set(chave,{secao,chave,porCodigo:new Map(),nome:'Catálogo Dauer · '+unidade.nome,exemplares:0,repetidos:0});
      const destino = sessoes.get(chave);
      const codigo = codigoNormalizado(produto.isbn || produto.codigoBarras || produto.codigoInterno || produto.codigo);
      const repetido = Boolean(posicao.repetido);
      const encontrado = destino.porCodigo.get(codigo);
      if(encontrado){
        if(!encontrado.repetido)destino.repetidos++;
        encontrado.qtd += posicao.estoque;
        encontrado.repetido = true;
      }else{
        destino.porCodigo.set(codigo,{codigo,titulo:produto.titulo,qtd:posicao.estoque,repetido,...(produto.tipoProduto==='outro'?{tipoProduto:'outro'}:{})});
        destino.repetidos += Number(repetido);
      }
      destino.exemplares += posicao.estoque;
    }
  }
  const ordenacao = new Intl.Collator('pt-BR').compare;
  const lidas = [...sessoes.values()].map(({porCodigo,...secao})=>({...secao,itens:[...porCodigo.values()]}));
  for(let i=0;i<lidas.length;i+=24){
    await Promise.all(lidas.slice(i,i+24).map(async secao=>{
      secao.itens.sort((a,b)=>ordenacao(a.codigo,b.codigo));
      secao.versao = await assinatura(JSON.stringify(secao.itens));
    }));
  }
  return {lidas,semSaldo,localIndefinido};
}

async function carregarPreviaDaBase(event){
  event.preventDefault();
  if(!exigirPermissao('supervisao') || importando || leitorDauerAtivo)return;
  const unidade = unidadesParaConferencia.find(u=>u.id===document.getElementById('catalogo-lista-unidade').value);
  if(!unidade)return;
  if(arquivosPendentes.length && !confirm('Substituir a prévia atual pelo catálogo selecionado?'))return;
  const select = document.getElementById('catalogo-lista-unidade');
  const log = document.getElementById('log-import');
  select.disabled = true;
  atualizarBotaoPreviaDaBase();
  const leitura = ++leituraImportacao;
  const tarefa = {fechar(){}};
  leitorDauerAtivo = tarefa;
  renderPreviaImportacao();
  mostrarAndamentoImportacao('Preparando catálogo',unidade.nome,{});
  try{
    const {lidas,semSaldo,localIndefinido} = await lerSessoesDaBase(unidade);
    if(leitura!==leituraImportacao)return;
    if(!lidas.length)throw new Error('O catálogo desta unidade não tem seções com saldo utilizável.');
    arquivosPendentes = lidas;
    idRascunho = crypto.randomUUID();
    rascunhoIniciado = false;
    progressoGravacaoImportacao = null;
    destinoImportacao = ME.listaAtiva || document.getElementById('sel-lista-import').value || '';
    marcadasImportacao.clear();
    for(const secao of lidas)marcadasImportacao.add(secao.chave);
    document.getElementById('buscar-previa').value = '';
    document.getElementById('status-rascunho').textContent = '';
    log.style.display = 'block';
    log.textContent = unidade.nome+' · '+lidas.length+' seção(ões)\n';
    if(semSaldo)log.append(document.createTextNode(semSaldo+' registro(s) com saldo ausente ou inválido foram deixados fora da lista.\n'));
    if(localIndefinido)log.append(document.createTextNode(localIndefinido+' produto(s) ficaram em “Localização a revisar” porque o saldo por seção não estava disponível.'));
    await registrarAndamentoImportacao(lidas);
    if(leitura===leituraImportacao)mostrarAndamentoImportacao('Prévia pronta','Revise o destino e selecione as seções para aplicar à lista.');
  }catch(erro){
    if(leitura===leituraImportacao)mostrarAndamentoImportacao('Falha ao preparar catálogo',mensagemErro(erro));
  }finally{
    if(leitorDauerAtivo===tarefa)leitorDauerAtivo = null;
    select.disabled = false;
    atualizarBotaoPreviaDaBase();
    atualizarSelectImport();
    renderPreviaImportacao();
  }
}
