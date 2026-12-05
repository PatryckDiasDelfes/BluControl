const conectivosBuscaTcl = new Set(['a','o','as','os','de','da','das','do','dos','e','em']);

function palavrasBuscaTcl(texto){
  return textoDeBusca(texto).match(/[a-z0-9]+/g)||[];
}

// Distância de edição com troca de letras adjacentes.
function distanciaBuscaTcl(a,b,maximo){
  const limite = maximo+1;
  let duasAntes = new Uint8Array(b.length+1);
  let anterior = new Uint8Array(b.length+1);
  let atual = new Uint8Array(b.length+1);
  anterior.fill(limite);
  for(let j=0;j<=Math.min(b.length,maximo);j++)anterior[j] = j;
  for(let i=1;i<=a.length;i++){
    const de = Math.max(1,i-maximo);
    const ate = Math.min(b.length,i+maximo);
    atual[de-1] = de===1?Math.min(i,limite):limite;
    for(let j=de;j<=ate;j++){
      let custo = Math.min(anterior[j]+1,atual[j-1]+1,anterior[j-1]+Number(a[i-1]!==b[j-1]));
      if(i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1])custo = Math.min(custo,duasAntes[j-2]+1);
      atual[j] = custo;
    }
    if(ate<b.length)atual[ate+1] = limite;
    const proxima = duasAntes;
    duasAntes = anterior;
    anterior = atual;
    atual = proxima;
  }
  return anterior[b.length];
}

function* montarIndiceGrafiasTcl(produtos){
  const porTamanho = new Map();
  const porPar = new Map();
  const porPalavra = new Map();
  let ordem = 0;
  for(const [i,produto] of produtos.entries()){
    if(i && i%256===0)yield;
    for(const rotulo of [produto.titulo,produto.autor||bibliografiaTcl.get(isbnDoProdutoTcl(produto))?.autor]){
      if(!rotulo)continue;
      const palavras = palavrasBuscaTcl(rotulo).filter(p=>!conectivosBuscaTcl.has(p));
      if(!palavras.length)continue;
      const registro = {produto,rotulo,palavras,ordem:ordem++};
      for(const palavra of new Set(palavras)){
        const ocorrencias = porPalavra.get(palavra);
        if(ocorrencias){ocorrencias.push(registro);continue;}
        porPalavra.set(palavra,[registro]);
        if(palavra.length>32)continue;
        if(!porTamanho.has(palavra.length))porTamanho.set(palavra.length,[]);
        porTamanho.get(palavra.length).push(palavra);
        for(const par of paresDaPalavraTcl(palavra)){
          if(!porPar.has(par))porPar.set(par,[]);
          porPar.get(par).push(palavra);
        }
      }
    }
  }
  return {porTamanho,porPar,porPalavra,palavrasOrdenadas:[...porPalavra.keys()].sort(),termosRecentes:new Map()};
}

function indexarGrafiasTcl(indice){
  if(indice.grafias)return indice.grafias;
  const gerador = montarIndiceGrafiasTcl(indice.produtos);
  let etapa = gerador.next();
  while(!etapa.done)etapa = gerador.next();
  return indice.grafias = etapa.value;
}

function iniciarIndiceGrafiasTcl(indice){
  if(indice.grafias || indice.preparacaoGrafias)return;
  const gerador = montarIndiceGrafiasTcl(indice.produtos);
  const preparacao = {};
  indice.preparacaoGrafias = preparacao;
  function continuar(){
    if(indice.preparacaoGrafias!==preparacao)return;
    if(indiceTcl!==indice || telaAtual!=='tcl'){
      indice.preparacaoGrafias = null;
      return;
    }
    const limite = performance.now()+8;
    let etapa;
    do{etapa = gerador.next();}while(!etapa.done && performance.now()<limite);
    if(!etapa.done){setTimeout(continuar,0);return;}
    indice.preparacaoGrafias = null;
    indice.grafias = etapa.value;
    if(indiceTcl===indice)renderTcl();
  }
  setTimeout(continuar,0);
}

function paresDaPalavraTcl(palavra){
  const pares = new Set();
  for(let i=0;i<palavra.length-1;i++)pares.add(palavra.slice(i,i+2));
  return pares;
}

function grafiasDoTermoTcl(termo,porTamanho,porPar){
  const grafias = new Map([[termo,0]]);
  if(termo.length<3 || termo.length>28 || /\d/.test(termo))return grafias;
  const maximo = termo.length===3?1:termo.length<=7?2:Math.min(4,Math.floor(termo.length/3));
  const candidatas = new Set();
  for(const par of paresDaPalavraTcl(termo)){
    for(const palavra of porPar.get(par)||[]){
      if(Math.abs(palavra.length-termo.length)<=maximo)candidatas.add(palavra);
    }
  }
  if(termo.length<=6){
    for(let n=termo.length-maximo;n<=Math.min(6,termo.length+maximo);n++){
      for(const palavra of porTamanho.get(n)||[])candidatas.add(palavra);
    }
  }
  for(const palavra of candidatas){
    if(palavra===termo)continue;
    const distancia = distanciaBuscaTcl(termo,palavra,maximo);
    if(distancia<=maximo)grafias.set(palavra,distancia);
  }
  return grafias;
}

function candidatosDeGrafiaTcl(termo,grafias,porPalavra,palavrasOrdenadas){
  let inicio = 0, fim = palavrasOrdenadas.length;
  while(inicio<fim){
    const meio = Math.floor((inicio+fim)/2);
    if(palavrasOrdenadas[meio]<termo)inicio = meio+1;
    else fim = meio;
  }
  const candidatos = new Set();
  for(let i=inicio;palavrasOrdenadas[i]?.startsWith(termo);i++){
    for(const registro of porPalavra.get(palavrasOrdenadas[i]))candidatos.add(registro);
  }
  for(const palavra of grafias.keys()){
    if(palavra.startsWith(termo))continue;
    for(const registro of porPalavra.get(palavra)||[])candidatos.add(registro);
  }
  return candidatos;
}

function podeCorrigirGrafiaTcl(q){
  return q.length>=3 && q.length<=110 && /[a-z]/.test(q) && !/^[\d\sx-]+$/i.test(q);
}

function encontrarGrafiasTcl(indice,q){
  if(indice.ultimaGrafia?.q===q)return indice.ultimaGrafia;
  const resultado = indice.ultimaGrafia = {q,itens:[],sugestoes:[]};
  if(!podeCorrigirGrafiaTcl(q))return resultado;
  const termos = [...new Set(palavrasBuscaTcl(q).filter(p=>!conectivosBuscaTcl.has(p)))];
  if(!termos.length || termos.length>8)return resultado;
  const {porTamanho,porPar,porPalavra,palavrasOrdenadas,termosRecentes} = indexarGrafiasTcl(indice);
  const grafias = termos.map(termo=>{
    const salvo = termosRecentes.get(termo);
    if(salvo)return salvo;
    const opcoes = grafiasDoTermoTcl(termo,porTamanho,porPar);
    if(termosRecentes.size>=96)termosRecentes.delete(termosRecentes.keys().next().value);
    termosRecentes.set(termo,opcoes);
    return opcoes;
  });
  const achados = [];
  for(const {produto,rotulo,palavras,ordem} of candidatosDeGrafiaTcl(termos[0],grafias[0],porPalavra,palavrasOrdenadas)){
    let custo = 0, proxima = 0, forte = true;
    for(const [i,opcoes] of grafias.entries()){
      let melhor = Infinity, posicao = -1;
      for(let p=proxima;p<palavras.length;p++){
        const palavra = palavras[p];
        const distancia = palavra.startsWith(termos[i])?0:opcoes.get(palavra);
        if(distancia!=null && distancia<melhor){melhor=distancia;posicao=p;}
        if(melhor===0)break;
      }
      if(posicao<0){custo=Infinity;break;}
      forte &&= melhor<=(termos[i].length>=9?2:1);
      custo += melhor;
      proxima = posicao+1;
    }
    if(Number.isFinite(custo))achados.push({produto,rotulo,custo,forte,ordem,extras:palavras.length-termos.length});
  }
  achados.sort((a,b)=>a.custo-b.custo||a.extras-b.extras||a.ordem-b.ordem);
  const melhor = achados[0];
  if(!melhor)return resultado;
  if(melhor.forte && melhor.custo<=Math.min(3,termos.length+1)){
    const vistos = new Set();
    for(const item of achados){
      if(!item.forte || item.custo>melhor.custo || vistos.has(item.produto))continue;
      vistos.add(item.produto);
      resultado.itens.push(item.produto);
    }
  }
  if(melhor.custo>0){
    const rotulos = new Map();
    for(const item of achados){
      if(item.custo!==melhor.custo || item.extras>melhor.extras+1)break;
      rotulos.set(textoDeBusca(item.rotulo),item.rotulo);
      if(rotulos.size===3)break;
    }
    resultado.sugestoes = [...rotulos.values()];
  }
  return resultado;
}

function sugerirBuscaTcl(sugestoes,automatica){
  const linha = document.getElementById('tcl-correcao');
  const botoes = document.getElementById('tcl-correcao-opcoes');
  linha.hidden = !sugestoes.length;
  document.getElementById('tcl-correcao-titulo').textContent = automatica?'Resultados com grafia aproximada.':'Você quis dizer?';
  botoes.replaceChildren(...sugestoes.map(rotulo=>{
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'btn sec btn-sm';
    botao.textContent = rotulo;
    botao.onclick = ()=>{
      const campo = document.getElementById('tcl-busca');
      campo.value = rotulo;
      programarBuscaTcl();
      campo.focus();
    };
    return botao;
  }));
}
