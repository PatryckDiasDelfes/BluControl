/* A fila local é separada por UID. O Firestore confirma cada evento uma única vez. */
let bancoFilaBipes;
let sincronizacaoBipes;
let erroFilaBipes = '';
let pararAtividade;
let listaAtividade;
let atividadeConfirmada = [];
const toleranciaBipagem = 40000;
let indicadorAtividade = medirAtividade([]);
let criadoUltimoEvento = 0;
const gravacoesLocaisAtivas = new Set();
let eventosMedidos;
let bipesMedidos;
let leiturasAntigasOperador = [];
let carregamentoAntigos;
const diretosAntigos = new Map();

function abrirFilaLocal(){
  if(!bancoFilaBipes){
    bancoFilaBipes = new Promise((resolve,reject)=>{
      const pedido = indexedDB.open('blulivro-fila-bipes',1);
      pedido.onupgradeneeded = ()=>{
        pedido.result.createObjectStore('eventos',{keyPath:'id'}).createIndex('uid','uid');
      };
      pedido.onsuccess = ()=>resolve(pedido.result);
      pedido.onerror = ()=>reject(pedido.error);
    }).catch(erro=>{bancoFilaBipes=null;throw erro;});
  }
  return bancoFilaBipes;
}

async function operarFilaLocal(modo,operar){
  const banco = await abrirFilaLocal();
  return new Promise((resolve,reject)=>{
    const tx = banco.transaction('eventos',modo);
    const pedido = operar(tx.objectStore('eventos'));
    tx.oncomplete = ()=>resolve(pedido.result);
    tx.onabort = ()=>reject(tx.error || new Error('Não foi possível acessar os bipes locais.'));
  });
}

async function pendenciasLocais(uid){
  const eventos = await operarFilaLocal('readonly',store=>store.index('uid').getAll(uid));
  const projeto = firebase.app().options.projectId;
  return eventos.filter(e=>(!e.projeto || e.projeto===projeto) &&
    typeof e.id==='string' && /^[a-zA-Z0-9_-]{1,160}$/.test(e.id) &&
    typeof e.listaId==='string' && /^[^/]{1,160}$/.test(e.listaId) &&
    (e.tipo==='pausa' || (e.tipo==='bipe' && typeof e.codigo==='string' && e.codigo.length>0 && e.codigo.length<=160))).sort((a,b)=>a.criado-b.criado || a.id.localeCompare(b.id));
}

async function guardarEventoLocal(listaId,tipo,codigo=''){
  criadoUltimoEvento = Math.max(Date.now(),criadoUltimoEvento+1);
  const evento = {id:crypto.randomUUID(),uid:ME.uid,projeto:firebase.app().options.projectId,listaId,tipo,codigo,criado:criadoUltimoEvento};
  const gravacao = operarFilaLocal('readwrite',store=>store.add(evento));
  gravacoesLocaisAtivas.add(gravacao);
  try{await gravacao;return evento;}
  finally{gravacoesLocaisAtivas.delete(gravacao);}
}

async function atualizarFilaVisivel(){
  const el = document.getElementById('fila-bipes-status');
  const pendentes = await pendenciasLocais(ME.uid);
  const bipes = pendentes.filter(evento=>evento.tipo==='bipe').length;
  el.textContent = (bipes?bipes+' bipagem(ns) pendente(s) neste navegador. ':'')+erroFilaBipes;
  document.getElementById('fila-bipes-retry').hidden = !bipes;
}

function referenciaAtividade(listaId){
  return listaRef(listaId).collection('atividadeBipagem');
}

async function carregarContextoDaFila(id){
  const local = abasBipe[id];
  if(catalogoPronto(local))return {lista:local,mapa:catalogosAtuais()};
  const pai = await listaRef(id).get(servidor);
  if(!pai.exists || pai.get('finalizadaEm') || pai.get('arquivadaEm') || pai.get('excluindo'))return null;
  const lista = await carregarCatalogoServidor(id);
  const legada = Object.values(lista.sessoes).some(s=>!s.excluindo && !s.catalogo);
  return {lista,mapa:montarCatalogos({[id]:lista},legada?await lerBaseLegadaNoServidor():new Map())};
}

async function quantidadeDiretaAntiga(listaId,lista,codigo){
  if(lista.semBipesDiretosAntigos)return null;
  const revisao = lista.revisaoLegados||0;
  let cache = diretosAntigos.get(listaId);
  if(cache?.revisao!==revisao){
    const quantidades = new Map();
    const {leituras} = await consultarLeituras(listaId,{sessaoId:semSessaoId});
    for(const bipe of leituras){
      if(bipe.resultado || bipe.alerta)continue;
      const chave = codigoNormalizado(bipe.codigo);
      quantidades.set(chave,(quantidades.get(chave)||0)+1);
    }
    if(diretosAntigos.size>=6)diretosAntigos.delete(diretosAntigos.keys().next().value);
    cache = {revisao,quantidades};
    diretosAntigos.set(listaId,cache);
  }
  return {qtd:cache.quantidades.get(codigo)||0,revisao};
}

async function sincronizarBipesPendentes(){
  if(sincronizacaoBipes)return sincronizacaoBipes;
  if(!ME.uid || !navigator.onLine)return;
  const uid = ME.uid;
  sincronizacaoBipes = (async ()=>{
    erroFilaBipes = '';
    let falhou = 0;
    const bloqueadas = new Set(), contextos = new Map();
    for(const evento of await pendenciasLocais(uid)){
      if(ME.uid!==uid || auth.currentUser?.uid!==uid || !navigator.onLine)break;
      if(bloqueadas.has(evento.listaId))continue;
      try{
        if(evento.tipo==='pausa'){
          const ref = referenciaAtividade(evento.listaId).doc(evento.id);
          await db.runTransaction(async tx=>{
            const atual = await tx.get(ref);
            if(!atual.exists)tx.set(ref,{tipo:'pausa',uid,at:timestamp()});
          });
        }else{
          if(!contextos.has(evento.listaId))contextos.set(evento.listaId,await carregarContextoDaFila(evento.listaId));
          const contexto = contextos.get(evento.listaId);
          if(contexto)await enviarBipePendente(evento,contexto.lista,contexto.mapa);
          else{
            const recibo = await referenciaAtividade(evento.listaId).doc(evento.id).get(servidor);
            if(!recibo.exists || recibo.get('uid')!==uid || recibo.get('codigo')!==evento.codigo || recibo.get('tipo')!=='bipe'){
              throw new Error('A lista está fechada ou indisponível. O bipe continua guardado neste navegador.');
            }
          }
        }
        await operarFilaLocal('readwrite',store=>store.delete(evento.id));
      }catch(erro){
        if(erro.code==='unavailable' || erro.code==='deadline-exceeded'){
          erroFilaBipes = 'Sem confirmação do servidor. O sistema tentará sincronizar novamente.';
          break;
        }
        if(evento.tipo==='pausa'){
          // Uma pausa depois do fechamento já não altera o relatório arquivado.
          const pai = erro.code==='permission-denied'?await listaRef(evento.listaId).get(servidor).catch(()=>null):null;
          if(pai && (!pai.exists || pai.get('finalizadaEm') || pai.get('arquivadaEm') || pai.get('excluindo'))){
            await operarFilaLocal('readwrite',store=>store.delete(evento.id));
            continue;
          }
          falhou++;
          continue;
        }
        bloqueadas.add(evento.listaId);
        falhou++;
      }
    }
    if(falhou)erroFilaBipes = falhou+' evento(s) ainda sem confirmação. Confira se a lista está aberta e se seu perfil tem acesso.';
  })().catch(()=>{
    erroFilaBipes = 'O navegador não conseguiu acessar a fila de bipagens. Confira o armazenamento local.';
  }).finally(()=>{
    sincronizacaoBipes = null;
    atualizarFilaVisivel().catch(()=>{});
  });
  return sincronizacaoBipes;
}

const pedidosEstacao = new Map();

// Metadado do fechamento, sem campo "versao" para não entrar nas partes do relatório.
// Apenas a supervisão pode gravar. Cada aparelho encerra sua própria estação.
function pedidoEncerramentoRef(id){
  return db.collection('conferencias').doc(id).collection('partes').doc('pedidoEncerramento');
}

function observarPedidoEstacao(id){
  if(pedidosEstacao.has(id))return;
  const parar = pedidoEncerramentoRef(id).onSnapshot({includeMetadataChanges:true},async snap=>{
    if(!snap.exists || snap.metadata.fromCache || snap.metadata.hasPendingWrites)return;
    const pedido = snap.get('solicitadoEm');
    if(!pedido)return;
    try{
      if(await liberarEstacaoBipagem(id,pedido)){
        toast('Estação sincronizada e encerrada a pedido da supervisão.');
      }
    }catch(erro){toast('Não foi possível encerrar a estação. '+mensagemErro(erro));}
  },()=>pedidosEstacao.delete(id));
  pedidosEstacao.set(id,parar);
}

async function estacoesDesteAparelho(){
  await prepararEstacaoBipagem();
  const chave = chaveEstacaoBipagem();
  const snap = await db.collection('abas').get(servidor);
  return snap.docs.filter(d=>d.get('estacoesBipagem')?.[chave] && !d.get('finalizadaEm')).map(d=>d.id);
}

async function solicitarEncerramento(id){
  const ref = listaRef(id);
  const estacoes = (await ref.get(servidor)).get('estacoesBipagem')||{};
  if(!Object.keys(estacoes).some(k=>k!==chaveEstacaoBipagem()))return;
  await pedidoEncerramentoRef(id).set({solicitadoEm:timestamp(),uid:ME.uid});
  await new Promise((resolve,reject)=>{
    const fim = setTimeout(()=>{parar();resolve();},8000);
    const parar = ref.onSnapshot(snap=>{
      if(Object.keys(snap.get('estacoesBipagem')||{}).some(k=>k!==chaveEstacaoBipagem()))return;
      clearTimeout(fim);
      parar();
      resolve();
    },erro=>{clearTimeout(fim);reject(erro);});
  });
}


function iniciarContinuidade(){
  const retomar = ()=>estacoesDesteAparelho().then(ids=>ids.forEach(observarPedidoEstacao)).catch(()=>{});
  retomar();
  window.addEventListener('online',retomar);
  window.addEventListener('online',sincronizarBipesPendentes);
  window.addEventListener('offline',()=>{
    erroFilaBipes = 'Sem conexão. As novas leituras desta lista ficam pendentes neste navegador.';
    atualizarFilaVisivel().catch(()=>{});
  });
  setInterval(()=>{if(document.visibilityState==='visible')sincronizarBipesPendentes();},5000);
  sincronizarBipesPendentes();
  atualizarFilaVisivel().catch(()=>{});
}

let idEstacaoBipagem;
const operacoesEstacao = new Map();
const confirmacoesEstacao = new Set();

function chaveEstacaoBipagem(){
  let id = idEstacaoBipagem;
  if(!id && navigator.locks){
    try{id = localStorage.getItem('blu-id-estacao');}catch{}
  }
  return id?ME.uid+'_'+id:'';
}

function prepararEstacaoBipagem(){
  if(chaveEstacaoBipagem())return Promise.resolve();
  if(!navigator.locks){
    idEstacaoBipagem = crypto.randomUUID();
    return Promise.resolve();
  }
  return navigator.locks.request('blu-id-estacao',()=>{
    if(chaveEstacaoBipagem())return;
    const id = crypto.randomUUID();
    try{localStorage.setItem('blu-id-estacao',id);}
    catch{idEstacaoBipagem = id;}
  });
}

function marcadorEstacaoBipagem(listaId){
  return 'blu-estacao:'+firebase.app().options.projectId+':'+chaveEstacaoBipagem()+':'+listaId;
}

function estacaoConfirmada(listaId){
  const chave = marcadorEstacaoBipagem(listaId);
  try{
    if(navigator.locks)return localStorage.getItem(chave)==='aberta';
  }catch{ /* O estado em memória é exclusivo desta aba. */ }
  return confirmacoesEstacao.has(chave);
}

function marcarEstacaoBipagem(listaId,aberta){
  const chave = marcadorEstacaoBipagem(listaId);
  if(aberta)confirmacoesEstacao.add(chave);
  else confirmacoesEstacao.delete(chave);
  if(navigator.locks){
    try{localStorage.setItem(chave,aberta?'aberta':'encerrada');}catch{ /* Usa o estado em memória. */ }
  }
}

async function operarEstacaoBipagem(listaId,operacao){
  await prepararEstacaoBipagem();
  const chave = marcadorEstacaoBipagem(listaId);
  if(navigator.locks)return navigator.locks.request(chave,operacao);
  const atual = (operacoesEstacao.get(chave)||Promise.resolve()).catch(()=>{}).then(operacao);
  operacoesEstacao.set(chave,atual);
  return atual.finally(()=>{if(operacoesEstacao.get(chave)===atual)operacoesEstacao.delete(chave);});
}

async function registrarBipeNestaEstacao(listaId,codigo){
  return operarEstacaoBipagem(listaId,async()=>{
    if(!estacaoConfirmada(listaId)){
      if(!navigator.onLine)throw new Error('Conecte esta estação antes de registrar a primeira leitura da lista.');
      const ref = listaRef(listaId);
      const chave = chaveEstacaoBipagem();
      await db.runTransaction(async tx=>{
        const pai = await tx.get(ref);
        listaAberta(pai);
        const estacoes = pai.get('estacoesBipagem')||{};
        if(!estacoes[chave])tx.update(ref,{estacoesBipagem:{...estacoes,[chave]:{uid:ME.uid,nome:ME.nome,inicio:timestamp()}},estacaoAlterada:chave});
      });
      marcarEstacaoBipagem(listaId,true);
    }
    observarPedidoEstacao(listaId);
    return guardarEventoLocal(listaId,'bipe',codigo);
  });
}

async function conferirPendenciasDaEstacao(listaId){
  await Promise.all([...gravacoesLocaisAtivas]);
  await sincronizarBipesPendentes();
  if((await pendenciasLocais(ME.uid)).some(e=>e.listaId===listaId && e.tipo==='bipe')){
    throw new Error('Esta estação ainda tem bipagens pendentes. Conecte o navegador e sincronize antes de encerrar.');
  }
}

async function liberarEstacaoBipagem(listaId,pedido=null){
  return operarEstacaoBipagem(listaId,async()=>{
    const chave = chaveEstacaoBipagem();
    await conferirPendenciasDaEstacao(listaId);
    const ref = listaRef(listaId);
    const encerrada = await db.runTransaction(async tx=>{
      const lista = await tx.get(ref);
      const estacoes = {...(lista.get('estacoesBipagem')||{})};
      const estacao = estacoes[chave];
      if(!estacao)return null;
      // Um pedido anterior nunca encerra uma estação reaberta.
      if(pedido && (!estacao.inicio || estacao.inicio.valueOf()>=pedido.valueOf()))return false;
      delete estacoes[chave];
      tx.update(ref,{estacoesBipagem:estacoes,estacaoAlterada:chave});
      return true;
    });
    if(encerrada!==false){
      marcarEstacaoBipagem(listaId,false);
      pedidosEstacao.get(listaId)?.();
      pedidosEstacao.delete(listaId);
    }
    return encerrada;
  });
}

function exigirEstacoesEncerradas(estacoes){
  const nomes = Object.entries(estacoes||{}).map(([id,e])=>e.nome+' · '+id.slice(-6));
  if(nomes.length)throw new Error('Aguardando encerramento de '+nomes.length+' estação(ões): '+[...new Set(nomes)].join(', ')+
    '. Abra a lista no navegador original, conecte à internet e use “Encerrar nesta estação”.');
}

async function verificarFilaFechamento(listaId,solicitar=false){
  const lista = await listaRef(listaId).get(servidor);
  if(lista.get('estacoesBipagem')?.[chaveEstacaoBipagem()])await liberarEstacaoBipagem(listaId);
  else await conferirPendenciasDaEstacao(listaId);
  if(solicitar && Object.keys(lista.get('estacoesBipagem')||{}).length)await solicitarEncerramento(listaId);
  const atual = await listaRef(listaId).get(servidor);
  exigirEstacoesEncerradas(atual.get('estacoesBipagem'));
}

async function forcarEncerramentoEstacao(listaId,id,estacao,botao){
  if(!exigirPermissao('admin') || botao.disabled || listaId!==ME.listaAtiva)return;
  const nome = abasBipe[listaId]?.nome;
  const rotulo = estacao.nome+' · '+id.slice(-6);
  if(!nome || !confirm('Forçar o encerramento da estação '+rotulo+' na lista “'+nome+'”?\n\nUse apenas se não tiver mais acesso ao aparelho. As leituras já sincronizadas serão mantidas. Leituras pendentes no aparelho podem ficar fora do relatório se você finalizar a lista.\n\nEncerrar somente esta estação?'))return;
  botao.disabled = true;
  try{
    const ref = listaRef(listaId);
    const registro = db.collection('auditoria').doc();
    await db.runTransaction(async tx=>{
      const pai = await tx.get(ref);
      listaAberta(pai);
      const estacoes = {...pai.get('estacoesBipagem')};
      const atual = estacoes[id];
      if(!atual || atual.uid!==estacao.uid || !atual.inicio?.isEqual(estacao.inicio) || pai.get('nome')!==nome){
        throw new Error('A estação ou a lista mudou. Confira os dados e tente novamente.');
      }
      delete estacoes[id];
      tx.update(ref,{estacoesBipagem:estacoes,estacaoAlterada:id});
      tx.set(registro,{uid:ME.uid,nome:ME.nome,at:timestamp(),
        texto:'Encerramento forçado · '+nome+' ('+listaId+') · '+rotulo+' · '+id});
    });
    toast('Estação '+rotulo+' encerrada. Confira o resumo antes de finalizar.');
  }catch(erro){
    toast(erro.code==='permission-denied'?'O Firebase não autorizou o encerramento. Confira o perfil e as regras de estações.':mensagemErro(erro));
  }finally{botao.disabled=false;}
}

function renderEstacoesBipagem(lista){
  const estacoes = lista?.estacoesBipagem||{};
  const nomes = Object.entries(estacoes).map(([id,e])=>e.nome+' · '+id.slice(-6)+(id===chaveEstacaoBipagem()?' (este aparelho)':''));
  const painel = document.getElementById('bipe-forcar-estacoes');
  const listaId = ME.listaAtiva;
  painel.replaceChildren();
  if(pode('admin')){
    for(const [id,estacao] of Object.entries(estacoes)){
      if(id===chaveEstacaoBipagem() || !estacao.inicio)continue;
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'btn sec btn-sm';
      botao.textContent = 'Forçar encerramento · '+estacao.nome+' · '+id.slice(-6)+' · '+dataBr.format(dataMs(estacao.inicio));
      botao.onclick = ()=>forcarEncerramentoEstacao(listaId,id,estacao,botao);
      painel.append(botao);
    }
  }
  painel.hidden = !painel.childElementCount;
  document.getElementById('bipe-estacoes-abertas').textContent = nomes.length?
    nomes.length+' estação(ões) em aberto: '+[...new Set(nomes)].join(', '):'';
  document.getElementById('bipe-ajuda-encerramento').hidden = !modoGestao ||
    !Object.keys(estacoes).some(id=>id!==chaveEstacaoBipagem());
  document.getElementById('bipe-encerrar-estacao').hidden = !ME.uid || !estacoes[chaveEstacaoBipagem()];
}

async function encerrarEstacaoAtual(){
  const id = ME.listaAtiva;
  const btn = document.getElementById('bipe-encerrar-estacao');
  if(!id || btn.disabled)return;
  btn.disabled = true;
  fecharCamera();
  try{await liberarEstacaoBipagem(id);toast('Estação encerrada após sincronizar as leituras.');}
  catch(erro){toast(mensagemErro(erro));}
  finally{btn.disabled=false;}
}

function medirAtividade(eventos){
  const ordenados = [...eventos].filter(evento=>Number.isFinite(evento.ms)).sort((a,b)=>a.ms-b.ms);
  let acumulado = 0, inicio = null, ultimo = null, fim = null;
  let bipes = 0;
  for(const evento of ordenados){
    if(evento.tipo==='pausa'){
      if(ultimo!==null){
        fim = evento.ms;
        acumulado += Math.max(0,Math.min(fim-ultimo,toleranciaBipagem));
      }
      ultimo = null;
      continue;
    }
    inicio ??= evento.ms;
    if(ultimo!==null)acumulado += Math.min(evento.ms-ultimo,toleranciaBipagem);
    ultimo = fim = evento.ms;
    bipes++;
  }
  return {acumulado,inicio,ultimo,fim,bipes};
}

function totalAtivo(medicao,agora){
  return medicao.acumulado+(medicao.ultimo===null?0:Math.max(0,Math.min(agora-medicao.ultimo,toleranciaBipagem)));
}

function eventosDaConferencia(atividade,bipes){
  return [
    ...atividade.filter(evento=>!evento.desfeitoEm).map(evento=>({uid:evento.uid,tipo:evento.tipo,ms:dataMs(evento.at)||NaN})),
    ...bipes.filter(bipe=>!bipe.eventoId).map(bipe=>({uid:bipe.uid||bipe.operador,tipo:'bipe',ms:dataMs(bipe.at)||NaN}))
  ];
}

function agregarAtividade(atividade,bipes,agora=Date.now()){
  const grupos = new Map();
  for(const evento of eventosDaConferencia(atividade,bipes)){
    if(!grupos.has(evento.uid))grupos.set(evento.uid,[]);
    grupos.get(evento.uid).push(evento);
  }
  let ativo = 0, decorrido = 0;
  for(const eventos of grupos.values()){
    const medicao = medirAtividade(eventos);
    ativo += totalAtivo(medicao,agora);
    const fim = medicao.ultimo===null?medicao.fim:Math.max(medicao.ultimo,agora);
    if(medicao.inicio!==null)decorrido += Math.max(0,fim-medicao.inicio);
  }
  return {ativo,decorrido,inativo:Math.max(0,decorrido-ativo),media:ativo?bipes.length*60000/ativo:0};
}

function observarAtividade(id){
  if(listaAtividade===id)return;
  pararAtividade?.();
  listaAtividade = id;
  atividadeConfirmada = [];
  leiturasAntigasOperador = [];
  carregamentoAntigos = null;
  if(id && !abasBipe[id]?.semBipesDiretosAntigos){
    const consulta = consultarLeituras(id,{uid:ME.uid});
    carregamentoAntigos = consulta;
    consulta.then(({leituras})=>{
      if(carregamentoAntigos!==consulta)return;
      leiturasAntigasOperador = leituras.filter(bipe=>!bipe.eventoId);
      recalcularAtividade();
    }).catch(()=>{});
  }
  bipesMedidos = null;
  indicadorAtividade = medirAtividade([]);
  pararAtividade = id?referenciaAtividade(id).where('uid','==',ME.uid).onSnapshot(snap=>{
    atividadeConfirmada = snap.docs.filter(doc=>!doc.metadata.hasPendingWrites).map(doc=>doc.data());
    recalcularAtividade();
  },()=>{}):null;
}

function recalcularAtividade(){
  if(!listaAtividade)return;
  if(eventosMedidos===atividadeConfirmada && bipesMedidos===leiturasAntigasOperador)return;
  eventosMedidos = atividadeConfirmada;
  bipesMedidos = leiturasAntigasOperador;
  indicadorAtividade = medirAtividade(eventosDaConferencia(atividadeConfirmada,leiturasAntigasOperador));
}

function registrarParada(listaId){
  if(!listaId || !ME.uid)return Promise.resolve();
  return guardarEventoLocal(listaId,'pausa').then(()=>{
    sincronizarBipesPendentes();
  }).catch(()=>{});
}
