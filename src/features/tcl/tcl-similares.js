const palavrasComunsTcl = new Set('a o as os um uma uns umas de do da dos das no na nos nas em e ou com que por para sobre livro livros titulo titulos nome nomes parecido parecidos semelhante semelhantes algo quero tem tenha the and of in'.split(' '));
const buscasRelacionadasTcl = new Map();
for(const grupo of [
  ['magia','magico','bruxaria','bruxo','feitiço','fantasia'],
  ['misterio','suspense','detetive','investigação','policial','thriller'],
  ['terror','horror','sobrenatural','assombração'],
  ['amor','romance','romantico','paixão'],
  ['distopia','distopico','totalitarismo','autoritario'],
  ['espacial','espaço','futurista','ficção científica'],
  ['infantil','criança','juvenil','infantojuvenil']
]){
  const termos = grupo.flatMap(termosSimilaresTcl);
  for(const termo of termos)buscasRelacionadasTcl.set(termo,termos);
}

function normalizarSimilaresTcl(valor){
  return String(valor||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

function termosSimilaresTcl(texto){
  return normalizarSimilaresTcl(texto).split(' ').filter(t=>t.length>1 && !palavrasComunsTcl.has(t))
    .map(t=>t.length>4 && t.endsWith('s')?t.slice(0,-1):t);
}

function sinaisSimilaresTcl(produto,meta){
  return {
    titulo:produto?.titulo||meta?.titulo||'',
    autor:produto?.autor||meta?.autor||'',
    assuntos:[produto?.genero,produto?.categoria,produto?.assunto,produto?.assuntos,meta?.genero,meta?.assunto].filter(Boolean).join(' · '),
    sinopse:produto?.sinopse||meta?.sinopse||''
  };
}

function ranquearSimilaresTcl(produtos,consulta,base,metadados){
  const frase = normalizarSimilaresTcl(consulta);
  const sinaisBase = base?.sinais||{};
  const termosConsulta = new Set(termosSimilaresTcl(consulta));
  const termosContexto = new Set(termosSimilaresTcl(sinaisBase.assuntos));
  const termosSinopse = new Set(termosSimilaresTcl(sinaisBase.sinopse).slice(0,100));
  const termosExpandidos = new Set([...termosConsulta,...termosContexto].flatMap(t=>buscasRelacionadasTcl.get(t)||[]));
  const autorBase = normalizarSimilaresTcl(sinaisBase.autor);
  const tituloBase = normalizarSimilaresTcl(sinaisBase.titulo);
  const contar = (termos,campo)=>termos.reduce((total,t)=>total+Number(campo.has(t)),0);
  const resultados = [];
  for(const produto of produtos){
    if(!(Number(produto.estoque)>0) || !produto.titulo || produto.codigo===base?.codigo)continue;
    const titulo = normalizarSimilaresTcl(produto.titulo);
    if(titulo===tituloBase)continue;
    const sinais = sinaisSimilaresTcl(produto,metadados(produto));
    const tituloTermos = termosSimilaresTcl(titulo);
    const assuntos = termosSimilaresTcl(sinais.assuntos);
    const sinopse = termosSimilaresTcl(sinais.sinopse).slice(0,100);
    const coincidencias = [tituloTermos,assuntos,sinopse].map(t=>contar([...new Set(t)],termosConsulta));
    const mesmaAutoria = autorBase && normalizarSimilaresTcl(sinais.autor)===autorBase;
    const mesmaFrase = frase && titulo.includes(frase);
    const contexto = contar([...new Set(assuntos)],termosContexto);
    const temaExpandido = contar([...new Set([...tituloTermos,...assuntos,...sinopse])],termosExpandidos);
    const sinopseEmComum = contar([...new Set(sinopse)],termosSinopse);
    const pontos = (mesmaFrase?20:0)+coincidencias[0]*8+coincidencias[1]*3+coincidencias[2]*2
      +(mesmaAutoria?7:0)+Math.min(contexto,5)*4+Math.min(temaExpandido,4)*2+Math.min(sinopseEmComum,8);
    if(!pontos || (!mesmaFrase && !mesmaAutoria && !contexto && !temaExpandido && !coincidencias.some(Boolean) && sinopseEmComum<3))continue;
    const motivos = [];
    if(mesmaFrase || coincidencias[0]>1)motivos.push('Título parecido');
    else if(coincidencias[0])motivos.push('Palavra em comum no título');
    if(mesmaAutoria)motivos.push('Mesmo autor');
    const mesmoTema = Boolean(contexto || (!termosContexto.size && coincidencias[1]));
    if(mesmoTema)motivos.push('Tema em comum');
    if(sinopseEmComum>=3 || coincidencias[2])motivos.push('Termos relacionados na sinopse');
    if(!motivos.length)motivos.push('Termos associados ao tema');
    resultados.push({produto,sinais,pontos,motivos,mesmaAutoria:Boolean(mesmaAutoria),mesmoTema});
  }
  return resultados.sort((a,b)=>b.pontos-a.pontos || a.produto.titulo.localeCompare(b.produto.titulo,'pt-BR'));
}

function selecionarSimilaresTcl(resultados,limite,filtros={}){
  const vistos = new Set();
  const selecionados = [];
  for(const item of resultados){
    if((filtros.autor && !item.mesmaAutoria) || (filtros.tema && !item.mesmoTema))continue;
    if(filtros.preco!=null){
      const preco = precoDeVendaDauer(item.produto.preco);
      if(preco==null || preco>filtros.preco)continue;
    }
    const chave = normalizarSimilaresTcl(item.produto.titulo)+'/'+normalizarSimilaresTcl(item.sinais.autor);
    if(vistos.has(chave))continue;
    vistos.add(chave);
    selecionados.push(item);
    if(selecionados.length===limite)break;
  }
  return selecionados;
}

let consultaSimilaresTcl;
let resultadosSimilaresTcl;
let proximoEnriquecimentoSimilaresTcl = 0;

function mostrarEstadoIaTcl(texto='',estado='catalogo'){
  const indicador = document.getElementById('tcl-ia-estado');
  indicador.textContent = texto;
  indicador.hidden = !texto;
  indicador.dataset.estado = estado;
}

function limparSimilaresTcl(){
  consultaSimilaresTcl?.abort();
  resultadosSimilaresTcl = null;
  document.getElementById('tcl-similares-autor').disabled = true;
  document.getElementById('tcl-similares-preco').removeAttribute('aria-invalid');
  document.getElementById('tcl-similares-resultados').replaceChildren();
  document.getElementById('tcl-similares-status').textContent = 'Digite um título, ISBN ou tema para começar.';
  mostrarEstadoIaTcl();
  document.getElementById('tcl-similares-enviar').disabled = false;
}

function mostrarSimilaresTcl(resultados){
  const html = resultados.slice(0,8).map(({produto,motivos,sinais})=>
    `<li class="tcl-alternativa">
      <header><button class="tcl-livro-link" type="button" onclick="mostrarProdutoTcl(${arg(produto.codigo)})">${esc(produto.titulo)}</button>
        ${sinais.autor?'<small>'+esc(sinais.autor)+'</small>':''}</header>
      <div class="tcl-motivos">${motivos.map(motivo=>'<span>'+esc(motivo)+'</span>').join('')}</div>
      <footer><strong>${formatarPrecoTcl(produto.preco)}</strong>
        <span class="tcl-saldo" data-saldo="disponivel">${esc(produto.estoque)} em estoque</span></footer>
    </li>`
  ).join('');
  document.getElementById('tcl-similares-resultados').innerHTML = html;
}

function atualizarFiltrosSimilaresTcl(){
  if(!resultadosSimilaresTcl)return;
  const {locais,ordenados,mensagem} = resultadosSimilaresTcl;
  const campoAutor = document.getElementById('tcl-similares-autor');
  const campoPreco = document.getElementById('tcl-similares-preco');
  const valor = campoPreco.value.trim();
  const preco = valor?precoDeVendaDauer(valor):null;
  const estado = document.getElementById('tcl-similares-status');
  if(valor && preco==null){
    campoPreco.setAttribute('aria-invalid','true');
    mostrarSimilaresTcl([]);
    estado.textContent = 'Informe um preço máximo válido, como 59,90.';
    return;
  }
  campoPreco.removeAttribute('aria-invalid');
  const filtros = {autor:!campoAutor.disabled && campoAutor.checked,
    tema:document.getElementById('tcl-similares-tema').checked,preco};
  const filtrado = filtros.autor || filtros.tema || preco!=null;
  // A IA recebe os primeiros candidatos. Com filtros, também entram as opções
  // do catálogo que ficaram fora do grupo enviado ao modelo.
  const base = !ordenados.length?locais:filtrado?[...ordenados,...locais]:ordenados;
  const opcoes = selecionarSimilaresTcl(base,8,filtros);
  mostrarSimilaresTcl(opcoes);
  estado.textContent = filtrado&&locais.length
    ? opcoes.length?(opcoes.length===1?'1 alternativa com os filtros selecionados.':opcoes.length+' alternativas com os filtros selecionados.')
      :'Nenhuma alternativa corresponde aos filtros selecionados.'
    : mensagem;
}

function exibirResultadosSimilaresTcl(locais,referencia,mensagem,ordenados=[]){
  const campoAutor = document.getElementById('tcl-similares-autor');
  campoAutor.disabled = !normalizarSimilaresTcl(referencia?.sinais.autor);
  if(campoAutor.disabled)campoAutor.checked = false;
  resultadosSimilaresTcl = {locais,ordenados,mensagem};
  atualizarFiltrosSimilaresTcl();
}

function sugerirAPartirDaFichaTcl(){
  const ficha = fichaTclAtual;
  if(!ficha)return;
  const sinais = sinaisSimilaresTcl(ficha.produto,ficha.bibliografia);
  if(!sinais.titulo)return;
  document.getElementById('tcl-modal').close();
  alternarModoTcl('ia');
  document.getElementById('tcl-similares-busca').value = sinais.titulo;
  buscarSimilaresTcl(null,{codigo:ficha.produto?.codigo,sinais,isbn:ficha.isbnValidado});
}

async function referenciaExternaTcl(titulo,controle){
  const usuario = auth.currentUser;
  if(!usuario || usuario.uid!==ME.uid || titulo.length>100)return null;
  try{
    const token = await usuario.getIdToken();
    if(auth.currentUser?.uid!==usuario.uid)return null;
    const resposta = await fetch('/api/livro?'+new URLSearchParams({titulo}),{
      headers:{Authorization:'Bearer '+token},cache:'no-store',
      signal:AbortSignal.any([controle.signal,AbortSignal.timeout(7500)])
    });
    return resposta.ok?await resposta.json():null;
  }catch{return null;}
}

async function buscarSimilaresTcl(event,referencia){
  event?.preventDefault();
  limparSimilaresTcl();
  const campo = document.getElementById('tcl-similares-busca');
  const consulta = campo.value.trim();
  const estado = document.getElementById('tcl-similares-status');
  if(consulta.length<2){estado.textContent = 'Informe um título ou um tema.';return;}
  const indice = indiceTcl;
  if(!indice){estado.textContent = 'Selecione uma unidade com catálogo carregado.';return;}
  const controle = consultaSimilaresTcl = new AbortController();
  const atual = ()=>!controle.signal.aborted && indiceTcl===indice && telaAtual==='tcl' && campo.value.trim()===consulta;
  const botao = document.getElementById('tcl-similares-enviar');
  botao.disabled = true;
  estado.textContent = 'Buscando alternativas com estoque nesta unidade…';
  try{
    await recuperarBibliografiaTcl();
    if(!atual())return;
    const isbn = isbnCanonico(consulta);
    const tituloBusca = normalizarSimilaresTcl(consulta);
    const produto = indice.porCodigo.get(isbn) ||
      indice.produtos.find(p=>normalizarSimilaresTcl(p.titulo)===tituloBusca);
    if(!referencia && produto)referencia = {codigo:produto.codigo,isbn:isbnDoProdutoTcl(produto),
      sinais:sinaisSimilaresTcl(produto,bibliografiaTcl.get(isbnDoProdutoTcl(produto)))};
    if(!referencia && isbn)referencia = {isbn,sinais:{}};
    if(referencia?.isbn && !referencia.sinais.sinopse){
      const meta = await consultarLivroTcl(referencia.isbn).catch(()=>null);
      if(!atual())return;
      if(meta)referencia.sinais = sinaisSimilaresTcl(referencia.sinais,meta);
    }
    const ranquear = ()=>ranquearSimilaresTcl(indice.produtos,referencia?.sinais.titulo||consulta,referencia,
      livro=>bibliografiaTcl.get(isbnDoProdutoTcl(livro)));
    let locais = ranquear();
    if(!referencia && !locais.length){
      estado.textContent = 'Procurando o título nas fontes bibliográficas…';
      const externo = await referenciaExternaTcl(consulta,controle);
      if(!atual())return;
      if(externo?.titulo){
        referencia = {sinais:sinaisSimilaresTcl(null,externo)};
        locais = ranquear();
      }
    }
    exibirResultadosSimilaresTcl(locais,referencia,locais.length?'Sugestões do catálogo da unidade.':
      'Nenhum livro relacionado com estoque. Tente incluir o gênero, o autor ou o tema.');
    const usuario = auth.currentUser;
    if(!usuario || usuario.uid!==ME.uid)return;
    const lote = isbnsParaCompletarTcl(selecionarSimilaresTcl(locais,8).map(({produto})=>produto),2);
    if(lote.length && Date.now()>=proximoEnriquecimentoSimilaresTcl){
      proximoEnriquecimentoSimilaresTcl = Date.now()+60000;
      exibirResultadosSimilaresTcl(locais,referencia,'Sugestões do catálogo · consultando sinopses de até dois livros…');
      await Promise.allSettled(lote.map(completarFichaBibliograficaTcl));
      if(!atual())return;
      locais = ranquear();
      exibirResultadosSimilaresTcl(locais,referencia,'Sugestões do catálogo da unidade.');
    }
    const candidatos = selecionarSimilaresTcl(locais,24);
    if(candidatos.length<2){
      if(candidatos.length)mostrarEstadoIaTcl('Busca no catálogo · a IA reordena a partir de duas alternativas');
      return;
    }
    const token = await usuario.getIdToken();
    if(!atual() || auth.currentUser?.uid!==usuario.uid)return;
    mostrarEstadoIaTcl('Ordenando sugestões com IA…','carregando');
    const resposta = await fetch('/api/similares',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',
      signal:AbortSignal.any([controle.signal,AbortSignal.timeout(12000)]),
      body:JSON.stringify({consulta,referencia:referencia?.sinais,candidatos:candidatos.map(({sinais})=>({
        titulo:sinais.titulo.slice(0,160),autor:sinais.autor.slice(0,100),
        assuntos:sinais.assuntos.slice(0,180),sinopse:sinais.sinopse.slice(0,380)
      }))})
    });
    if(!atual())return;
    if(!resposta.ok){mostrarEstadoIaTcl('Busca no catálogo · IA indisponível nesta consulta');return;}
    const dados = await resposta.json();
    if(!atual())return;
    if(dados.origem==='catalogo'){mostrarEstadoIaTcl('Busca no catálogo · IA ainda não configurada');return;}
    if(dados.origem!=='ia' || !Array.isArray(dados.indices))throw new Error('Resposta de IA inválida');
    const ordenados = dados.indices.filter(i=>Number.isInteger(i)).map(i=>candidatos[i]).filter(Boolean);
    if(!ordenados.length){mostrarEstadoIaTcl('Busca no catálogo · nenhuma opção selecionada pela IA');return;}
    mostrarEstadoIaTcl('Sugestões ordenadas com IA','ativo');
    exibirResultadosSimilaresTcl(locais,referencia,(ordenados.length===1?'1 alternativa encontrada.':ordenados.length+' alternativas encontradas.'),ordenados);
  }catch{
    if(atual()){
      if(resultadosSimilaresTcl)mostrarEstadoIaTcl('Busca no catálogo · IA indisponível nesta consulta');
      else estado.textContent = 'Não foi possível buscar alternativas. Tente novamente.';
    }
  }finally{
    if(consultaSimilaresTcl===controle)botao.disabled = false;
  }
}

if(typeof module!=='undefined')module.exports = {ranquearSimilaresTcl};
