const palavrasComunsTcl = new Set('a o as os um uma uns umas de do da dos das no na nos nas em e ou com que por para sobre livro livros titulo titulos nome nomes recomende recomendar recomendacao sugira indica indique baseado semelhante parecida parecido parecidos semelhante semelhantes algo quero tem tenha the and of in'.split(' '));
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

function ranquearSimilaresTcl(produtos,consulta,base,metadados,termosExcluidos=[],indicados=new Set(),somenteTitulo=false){
  const frase = normalizarSimilaresTcl(consulta);
  const sinaisBase = base?.sinais||{};
  const termosConsulta = new Set(termosSimilaresTcl(consulta));
  const termosContexto = new Set(termosSimilaresTcl(sinaisBase.assuntos));
  const termosSinopse = new Set(termosSimilaresTcl(sinaisBase.sinopse).slice(0,100));
  const termosExpandidos = new Set([...termosConsulta,...termosContexto].flatMap(t=>buscasRelacionadasTcl.get(t)||[]));
  const exclusoes = termosExcluidos.map(normalizarSimilaresTcl).filter(Boolean);
  const autorBase = normalizarSimilaresTcl(sinaisBase.autor);
  const tituloBase = normalizarSimilaresTcl(sinaisBase.titulo);
  const contar = (termos,campo)=>termos.reduce((total,t)=>total+Number(campo.has(t)),0);
  const resultados = [];
  for(const produto of produtos){
    if(produto.tipoProduto==='outro')continue;
    if(!(Number(produto.estoque)>0) || !produto.titulo || produto.codigo===base?.codigo)continue;
    const titulo = normalizarSimilaresTcl(produto.titulo);
    if(titulo===tituloBase)continue;
    const sinais = sinaisSimilaresTcl(produto,metadados(produto));
    const textoLivro = ' '+normalizarSimilaresTcl([sinais.titulo,sinais.assuntos,sinais.sinopse].join(' '))+' ';
    if(exclusoes.some(termo=>textoLivro.includes(' '+termo+' ')))continue;
    const tituloTermos = termosSimilaresTcl(titulo);
    const assuntos = termosSimilaresTcl(sinais.assuntos);
    const sinopse = termosSimilaresTcl(sinais.sinopse).slice(0,100);
    const coincidencias = [tituloTermos,assuntos,sinopse].map(t=>contar([...new Set(t)],termosConsulta));
    const mesmaAutoria = autorBase && normalizarSimilaresTcl(sinais.autor)===autorBase;
    const mesmaFrase = frase && titulo.includes(frase);
    const contexto = contar([...new Set(assuntos)],termosContexto);
    const temaExpandido = contar([...new Set([...tituloTermos,...assuntos,...sinopse])],termosExpandidos);
    const sinopseEmComum = contar([...new Set(sinopse)],termosSinopse);
    const indicado = indicados.has(produto.codigo);
    const pesoTitulo = somenteTitulo?12:base?2:4;
    const evidencias = contexto || coincidencias[1] || coincidencias[2] ||
      sinopseEmComum>=3 || temaExpandido>coincidencias[0] || mesmaAutoria;
    if(somenteTitulo && !coincidencias[0])continue;
    if(base && !somenteTitulo && !evidencias && coincidencias[0]<2 && !indicado)continue;
    const pontos = (mesmaFrase?(somenteTitulo?20:6):0)+coincidencias[0]*pesoTitulo+coincidencias[1]*8+coincidencias[2]*5
      +(mesmaAutoria?7:0)+Math.min(contexto,5)*8+Math.min(temaExpandido,4)*2+Math.min(sinopseEmComum,8)*3+(indicado?16:0);
    if(!pontos)continue;
    const motivos = [];
    if(mesmaFrase || coincidencias[0]>1)motivos.push('Título parecido');
    else if(coincidencias[0])motivos.push('Palavra em comum no título');
    if(mesmaAutoria)motivos.push('Mesmo autor');
    const mesmoTema = Boolean(contexto || (!termosContexto.size && coincidencias[1]));
    if(mesmoTema)motivos.push('Tema em comum');
    if(sinopseEmComum>=3 || coincidencias[2])motivos.push('Termos relacionados na sinopse');
    if(!motivos.length)motivos.push(indicado?'Indicação da IA para comparar':'Termos associados ao tema');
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
let conversaSimilaresTcl = [];
let leituraDaConversaTcl;
let referenciaDaConversaTcl;
let temasDaConversaTcl = [];
let exclusoesDaConversaTcl = [];

function mensagemConversaTcl(papel,texto){
  if(!texto)return;
  conversaSimilaresTcl = [...conversaSimilaresTcl.slice(-7),(papel==='atendente'?'Cliente: ':'Assistente: ')+texto.slice(0,520)];
  const painel = document.getElementById('tcl-historico-ia');
  const mensagem = document.createElement('li');
  mensagem.dataset.papel = papel;
  const autor = document.createElement('strong');
  autor.textContent = papel==='atendente'?'Você':'Assistente';
  const corpo = document.createElement('p');
  corpo.textContent = texto;
  mensagem.append(autor,corpo);
  painel.append(mensagem);
  painel.hidden = false;
  document.getElementById('tcl-exemplos').hidden = true;
  if(painel.children.length>30)painel.firstElementChild.remove();
  painel.scrollTop = painel.scrollHeight;
}

function reiniciarConversaTcl(){
  limparSimilaresTcl();
  document.getElementById('tcl-similares-busca').value = '';
  document.getElementById('tcl-similares-busca').focus();
}

function aplicarOrcamentoDaConversaTcl(consulta){
  const campo = document.getElementById('tcl-similares-preco');
  if(/\b(?:sem (?:teto|limite|restrição de preço)|qualquer preço)\b/i.test(consulta)){campo.value='';return true;}
  const valor = /\b(?:at[eé]|m[aá]ximo de|menos de)\s*(?:(R\$)\s*)?(\d+(?:[.,]\d{1,2})?)(\s*reais)?/i.exec(consulta);
  if(!valor || (!valor[1] && !valor[3] && /^(?:\s+)?(?:p[aá]ginas|anos|meses)\b/i.test(consulta.slice(valor.index+valor[0].length))))return false;
  if(precoDeVendaDauer(valor[2])==null)return false;
  campo.value = /^menos/i.test(valor[0])?String(Math.max(0,(Math.round(precoDeVendaDauer(valor[2])*100)-1)/100)):valor[2];
  return true;
}
let proximoEnriquecimentoSimilaresTcl = 0;

function mostrarEstadoIaTcl(texto='',estado='catalogo'){
  const indicador = document.getElementById('tcl-ia-estado');
  indicador.textContent = texto;
  indicador.hidden = !texto;
  indicador.dataset.estado = estado;
}

function limparSimilaresTcl(novaConversa=true){
  consultaSimilaresTcl?.abort();
  resultadosSimilaresTcl = null;
  if(novaConversa){
    conversaSimilaresTcl = [];
    leituraDaConversaTcl = null;
  }
  referenciaDaConversaTcl = null;
  temasDaConversaTcl = [];
  exclusoesDaConversaTcl = [];
  const historico = document.getElementById('tcl-historico-ia');
  if(novaConversa){
    historico.replaceChildren();
    historico.hidden = true;
    document.getElementById('tcl-exemplos').hidden = false;
  }
  ocultarConsultaLiterariaTcl();
  document.getElementById('tcl-similares-autor').checked = false;
  document.getElementById('tcl-similares-tema').checked = false;
  document.getElementById('tcl-similares-preco').value = '';
  document.getElementById('tcl-similares-autor').disabled = true;
  document.getElementById('tcl-similares-preco').removeAttribute('aria-invalid');
  document.getElementById('tcl-similares-resultados').replaceChildren();
  document.getElementById('tcl-similares-status').textContent = 'Digite um título, ISBN ou tema para começar.';
  mostrarEstadoIaTcl();
  document.getElementById('tcl-similares-enviar').disabled = false;
}

function mostrarSimilaresTcl(resultados){
  const html = resultados.slice(0,8).map(({produto,motivos,sinais,motivoIa})=>
    `<li class="tcl-alternativa">
      <header><button class="tcl-livro-link" type="button" onclick="mostrarProdutoTcl(${arg(produto.codigo)})">${esc(produto.titulo)}</button>
        ${sinais.autor?'<small>'+esc(sinais.autor)+'</small>':''}</header>
      ${motivoIa?'<p class="tcl-motivo-ia">'+esc(motivoIa)+'</p>':''}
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
  limparSimilaresTcl(false);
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

async function pedirIaDoTcl(usuario,controle,dados){
  if(!usuario || usuario.uid!==ME.uid || controle.signal.aborted)return {motivo:'acesso'};
  const sinal = AbortSignal.any([controle.signal,AbortSignal.timeout(22500)]);
  for(const renovar of [false,true]){
    const token = await usuario.getIdToken(renovar);
    if(auth.currentUser?.uid!==usuario.uid || sinal.aborted)return {motivo:'acesso'};
    const resposta = await fetch('/api/similares',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',
      signal:sinal,body:JSON.stringify(dados)
    });
    if(resposta.status===401 && !renovar)continue;
    if(!resposta.headers.get('content-type')?.includes('application/json'))return {motivo:'rota'};
    const retorno = await resposta.json();
    return {...retorno,motivo:retorno.motivo || (resposta.status===403 || resposta.status===401?'acesso':!resposta.ok?'provedor':undefined)};
  }
}

function motivoIaTcl(retorno){
  return ({
    'sem-chave':'IA sem chave configurada na Vercel',
    credencial:'Credencial da OpenAI recusada',
    cota:'Limite da OpenAI atingido',
    modelo:'Modelo da OpenAI indisponível',
    acesso:'Acesso à IA recusado pelo Firebase',
    rota:'A rota da IA está indisponível',
    limite:'Limite de consultas atingido. Tente em um minuto.',
    rede:'A conexão com a IA falhou',
    provedor:'IA temporariamente indisponível'
  })[retorno?.motivo] || 'IA temporariamente indisponível';
}

function exemploDeConsultaTcl(botao){
  const campo = document.getElementById('tcl-similares-busca');
  campo.value = botao.textContent.trim();
  campo.focus();
}

function ocultarConsultaLiterariaTcl(){
  const painel = document.getElementById('tcl-livro-citado');
  painel.hidden = true;
  painel.replaceChildren();
}

function mostrarConsultaLiterariaTcl(plano,indice){
  const resposta = plano?.resposta || 'Não consegui confirmar essa informação agora. Tente informar o nome completo da obra ou da saga.';
  mensagemConversaTcl('assistente',resposta);
  if(plano?.contexto)leituraDaConversaTcl = plano.contexto;
  const painel = document.getElementById('tcl-livro-citado');
  if(plano?.fonte){
    const fonte = document.createElement('a');
    fonte.href = plano.fonte;
    fonte.target = '_blank';
    fonte.rel = 'noopener noreferrer';
    fonte.textContent = 'Fonte bibliográfica';
    painel.append(fonte);
    painel.hidden = false;
  }
  const citado = normalizarSimilaresTcl(plano?.livroCitado);
  const produtos = citado && indice?.produtos.filter(p=>normalizarSimilaresTcl(p.titulo)===citado);
  if(!produtos?.length)return;
  const produto = produtos.find(p=>Number(p.estoque)>0)||produtos[0];
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'btn sec btn-sm';
  botao.textContent = 'Ver no catálogo: '+produto.titulo;
  botao.onclick = ()=>mostrarProdutoTcl(produto.codigo);
  painel.append(botao);
  painel.hidden = false;
}

async function buscarSimilaresTcl(event,referencia){
  event?.preventDefault();
  const campo = document.getElementById('tcl-similares-busca');
  const botao = document.getElementById('tcl-similares-enviar');
  const estado = document.getElementById('tcl-similares-status');
  const consulta = campo.value.trim();
  if(botao.disabled || consulta.length<2)return;
  const indice = indiceTcl;
  const controle = consultaSimilaresTcl = new AbortController();
  const atual = ()=>!controle.signal.aborted && telaAtual==='tcl';
  const historico = conversaSimilaresTcl.slice(-8);
  mensagemConversaTcl('atendente',consulta);
  campo.value = '';
  botao.disabled = true;
  ocultarConsultaLiterariaTcl();
  mostrarEstadoIaTcl('Processando seu pedido…','carregando');
  const usuario = auth.currentUser;
  try{
    const [primeira,complemento] = partesDaPerguntaTcl(consulta);
    const pergunta = parecePerguntaLiterariaTcl(primeira);
    const local = responderCatalogoLocalTcl(primeira,indiceTcl) ||
      (pergunta?responderLiteraturaLocalTcl(primeira,leituraDaConversaTcl,indiceTcl):null);
    if(/^(?:oi|ola|bom dia|boa tarde|boa noite|ajuda)$/.test(normalizarSimilaresTcl(consulta))){
      mensagemConversaTcl('assistente','Olá! Posso responder perguntas sobre livros e sagas ou sugerir títulos em estoque. Experimente perguntar qual é o primeiro livro de Percy Jackson.');
      mostrarEstadoIaTcl();
      return;
    }
    const precisaComplemento = Boolean(local && complemento);
    const plano = local && !precisaComplemento?null:await pedirIaDoTcl(usuario,controle,{
      acao:'interpretar',consulta,historico,fatoVerificado:precisaComplemento?local.resposta:undefined
    }).catch(()=>({motivo:'rede'}));
    if(!atual())return;
    if(local || plano?.tipo==='pergunta' || (!plano?.tipo && pergunta)){
      const complementada = precisaComplemento && plano?.tipo==='pergunta' && plano.resposta;
      const resposta = complementada?{...local,resposta:plano.resposta}:precisaComplemento?
        {...local,resposta:local.resposta+'\n\nPosso confirmar essa parte. Para completar a pergunta, preciso da IA.'}:local||plano;
      if(!local)leituraDaConversaTcl = null;
      mostrarConsultaLiterariaTcl(resposta,indiceTcl);
      mostrarEstadoIaTcl(complementada?'Resposta com IA':precisaComplemento?'Resposta parcial · '+motivoIaTcl(plano):
        local?(local.origem==='catalogo'?'Catálogo da unidade':'Referência bibliográfica'):
          resposta?.resposta?'Resposta com IA':motivoIaTcl(plano),resposta?.resposta?'ativo':'catalogo');
      estado.textContent = resultadosSimilaresTcl?'As últimas recomendações continuam disponíveis.':'Peça sugestões para ver livros em estoque nesta unidade.';
      if((!resposta?.resposta || (precisaComplemento && !complementada)) && !campo.value)campo.value = consulta;
      return;
    }
    if(!indice){
      mensagemConversaTcl('assistente','Selecione uma unidade com catálogo para ver recomendações em estoque.');
      mostrarEstadoIaTcl();
      return;
    }
    estado.textContent = 'Buscando alternativas com estoque nesta unidade…';
    const consultaDePreco = aplicarOrcamentoDaConversaTcl(consulta);
    await recuperarBibliografiaTcl();
    if(!atual())return;
    const isbn = isbnCanonico(consulta);
    const buscarTitulo = valor=>{
      const encontrados = localizarTituloDaConversaTcl(indice,valor);
      return encontrados.length===1?encontrados[0]:null;
    };
    const produtoInicial = indice.porCodigo.get(isbn)||buscarTitulo(consulta);
    const montarReferencia = p=>({codigo:p.codigo,isbn:isbnDoProdutoTcl(p),
      sinais:sinaisSimilaresTcl(p,bibliografiaTcl.get(isbnDoProdutoTcl(p)))});
    referencia ||= produtoInicial?montarReferencia(produtoInicial):isbn?{isbn,sinais:{}}:referenciaDaConversaTcl;
    let termos = consultaDePreco && historico.length?temasDaConversaTcl.join(' '):[...temasDaConversaTcl,consulta].join(' ').slice(-480);
    const meta = livro=>bibliografiaTcl.get(isbnDoProdutoTcl(livro));
    const indicados = new Set();
    const somenteTitulo = /\b(?:no|nos) (?:titulo|titulos|nome|nomes)\b/.test(normalizarSimilaresTcl(consulta));
    const ranquear = ()=>ranquearSimilaresTcl(indice.produtos,termos || referencia?.sinais.titulo || consulta,
      referencia,meta,exclusoesDaConversaTcl,indicados,somenteTitulo);
    let locais = ranquear();
    const mostrarLocais = mensagem=>exibirResultadosSimilaresTcl(locais,referencia,mensagem);
    if(locais.length && !resultadosSimilaresTcl)mostrarLocais('Alternativas do catálogo da unidade.');
    if(plano?.origem==='ia'){
      const assuntos = Array.isArray(plano.temas)?plano.temas.filter(t=>typeof t==='string'):[];
      const excluir = Array.isArray(plano.excluir)?plano.excluir.filter(t=>typeof t==='string'):[];
      if(!somenteTitulo && (assuntos.length || plano.titulo))termos = [...assuntos,plano.titulo||''].join(' ').trim();
      exclusoesDaConversaTcl = excluir;
      if(!somenteTitulo && Array.isArray(plano.livrosRelacionados)){
        for(const titulo of plano.livrosRelacionados.slice(0,8)){
          for(const produto of localizarTituloDaConversaTcl(indice,titulo,{aproximar:false}))indicados.add(produto.codigo);
        }
      }
      if(plano.titulo && !isbn && normalizarSimilaresTcl(plano.titulo)!==normalizarSimilaresTcl(referencia?.sinais.titulo)){
        const p = buscarTitulo(plano.titulo);
        if(p)referencia = montarReferencia(p);
        else{
          const externo = await referenciaExternaTcl(plano.titulo,controle);
          if(!atual())return;
          referencia = externo?.titulo?{sinais:sinaisSimilaresTcl(null,externo)}:{sinais:{titulo:plano.titulo}};
        }
      }
    }
    if(referencia?.isbn && !referencia.sinais.sinopse){
      const livro = await consultarLivroTcl(referencia.isbn).catch(()=>null);
      if(!atual())return;
      if(livro)referencia.sinais = sinaisSimilaresTcl(referencia.sinais,livro);
    }
    locais = ranquear();
    if(!referencia && !locais.length && !historico.length && plano?.origem==='ia'){
      const externo = await referenciaExternaTcl(consulta,controle);
      if(!atual())return;
      if(externo?.titulo){referencia = {sinais:sinaisSimilaresTcl(null,externo)};locais = ranquear();}
    }
    referenciaDaConversaTcl = referencia;
    temasDaConversaTcl = [termos];
    const mensagemLocal = locais.length?'Alternativas do catálogo da unidade.':'Nenhuma alternativa relacionada com estoque.';
    mostrarLocais(mensagemLocal);
    if(plano?.origem!=='ia'){
      mostrarEstadoIaTcl('Busca no catálogo · '+motivoIaTcl(plano));
      mensagemConversaTcl('assistente',locais.length?'Separei opções do catálogo. Você pode refinar o tema ou o preço.':'Tente informar outro livro ou tema.');
      return;
    }
    const preco = precoDeVendaDauer(document.getElementById('tcl-similares-preco').value);
    const preparacao = selecionarSimilaresTcl(locais,24,{preco});
    if(!preparacao.length){
      mostrarEstadoIaTcl();
      mensagemConversaTcl('assistente','Não encontrei opções em estoque com esse recorte. Você pode tentar outro tema ou ajustar o limite.');
      return;
    }
    const lote = isbnsParaCompletarTcl(preparacao.slice(0,10).map(({produto})=>produto),3);
    if(usuario && lote.length && Date.now()>=proximoEnriquecimentoSimilaresTcl){
      proximoEnriquecimentoSimilaresTcl = Date.now()+60000;
      await Promise.allSettled(lote.map(completarFichaBibliograficaTcl));
      if(!atual())return;
      locais = ranquear();
      mostrarLocais(mensagemLocal);
    }
    const candidatos = selecionarSimilaresTcl(locais,24,{preco});
    if(!candidatos.length){
      mostrarEstadoIaTcl();
      mensagemConversaTcl('assistente','Nenhuma opção em estoque corresponde aos filtros atuais.');
      return;
    }
    mostrarEstadoIaTcl('Comparando os livros…','carregando');
    const dados = await pedirIaDoTcl(usuario,controle,{consulta,historico,referencia:referencia?.sinais,
      candidatos:candidatos.map(({sinais})=>({
        titulo:sinais.titulo.slice(0,160),autor:sinais.autor.slice(0,100),
        assuntos:sinais.assuntos.slice(0,220),sinopse:sinais.sinopse.slice(0,650)
      }))}).catch(()=>({motivo:'rede'}));
    if(!atual())return;
    if(dados?.origem!=='ia' || !Array.isArray(dados.indices)){
      mostrarEstadoIaTcl('Busca no catálogo · '+motivoIaTcl(dados));
      mensagemConversaTcl('assistente','As alternativas do catálogo estão disponíveis. Você pode ajustar os filtros ou tentar outra pergunta.');
      return;
    }
    const ordenados = dados.indices.filter(i=>Number.isInteger(i)&&candidatos[i]).map(i=>({...candidatos[i],motivoIa:dados.motivos?.[i]}));
    mensagemConversaTcl('assistente',dados.resposta|| (ordenados.length?'Comparei as opções com seu pedido.':'Não encontrei uma boa correspondência.'));
    if(!ordenados.length){mostrarEstadoIaTcl('Alternativas do catálogo sem seleção pela IA');return;}
    mostrarEstadoIaTcl('Sugestões ordenadas com IA','ativo');
    exibirResultadosSimilaresTcl(locais,referencia,ordenados.length+' alternativa(s) comparada(s).',ordenados);
  }catch{
    if(atual()){
      mostrarEstadoIaTcl();
      mensagemConversaTcl('assistente','Houve uma falha ao concluir a consulta. Tente enviar novamente.');
      if(!campo.value)campo.value = consulta;
    }
  }finally{
    if(consultaSimilaresTcl===controle)botao.disabled = false;
  }
}

if(typeof module!=='undefined')module.exports = {ranquearSimilaresTcl};
