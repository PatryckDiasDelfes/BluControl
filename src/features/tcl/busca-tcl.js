const conectivosBuscaTcl = new Set(['a','o','as','os','de','da','das','do','dos','e','em']);

function palavrasBuscaTcl(texto){
  return textoDeBusca(texto).match(/[a-z0-9]+/g)||[];
}

// Distância de edição com troca de letras adjacentes.
function distanciaBuscaTcl(a,b){
  let anterior = Array.from({length:b.length+1},(_,i)=>i);
  let duasAntes;
  for(let i=1;i<=a.length;i++){
    const atual = [i];
    for(let j=1;j<=b.length;j++){
      atual[j] = Math.min(anterior[j]+1,atual[j-1]+1,anterior[j-1]+Number(a[i-1]!==b[j-1]));
      if(i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1])atual[j] = Math.min(atual[j],duasAntes[j-2]+1);
    }
    duasAntes = anterior;
    anterior = atual;
  }
  return anterior[b.length];
}

function indexarGrafiasTcl(indice){
  if(indice.grafias)return indice.grafias;
  const porTamanho = new Map();
  const registros = [];
  for(const produto of indice.produtos){
    for(const rotulo of [produto.titulo,produto.autor||bibliografiaTcl.get(isbnDoProdutoTcl(produto))?.autor]){
      if(!rotulo)continue;
      const palavras = palavrasBuscaTcl(rotulo).filter(p=>!conectivosBuscaTcl.has(p));
      if(!palavras.length)continue;
      registros.push({produto,rotulo,palavras});
      for(const palavra of palavras){
        if(palavra.length>32)continue;
        if(!porTamanho.has(palavra.length))porTamanho.set(palavra.length,new Set());
        porTamanho.get(palavra.length).add(palavra);
      }
    }
  }
  return indice.grafias = {porTamanho,registros,termosRecentes:new Map()};
}

function grafiasDoTermoTcl(termo,porTamanho){
  const grafias = new Map([[termo,0]]);
  if(termo.length<3 || termo.length>28 || /\d/.test(termo))return grafias;
  const maximo = termo.length===3?1:termo.length<=7?2:Math.min(4,Math.floor(termo.length/3));
  const pares = Array.from({length:termo.length-1},(_,i)=>termo.slice(i,i+2));
  for(let n=termo.length-maximo;n<=termo.length+maximo;n++){
    for(const palavra of porTamanho.get(n)||[]){
      if(palavra===termo)continue;
      if(Math.max(termo.length,palavra.length)>6 && !pares.some(par=>palavra.includes(par)))continue;
      const distancia = distanciaBuscaTcl(termo,palavra);
      if(distancia<=maximo)grafias.set(palavra,distancia);
    }
  }
  return grafias;
}

function encontrarGrafiasTcl(indice,q){
  if(indice.ultimaGrafia?.q===q)return indice.ultimaGrafia;
  const resultado = indice.ultimaGrafia = {q,itens:[],sugestoes:[]};
  if(q.length<3 || q.length>110 || !/[a-z]/.test(q) || /^[\d\sx-]+$/i.test(q))return resultado;
  const termos = [...new Set(palavrasBuscaTcl(q).filter(p=>!conectivosBuscaTcl.has(p)))];
  if(!termos.length || termos.length>8)return resultado;
  const {porTamanho,registros,termosRecentes} = indexarGrafiasTcl(indice);
  const grafias = termos.map(termo=>{
    const salvo = termosRecentes.get(termo);
    if(salvo)return salvo;
    const opcoes = grafiasDoTermoTcl(termo,porTamanho);
    if(termosRecentes.size>=96)termosRecentes.delete(termosRecentes.keys().next().value);
    termosRecentes.set(termo,opcoes);
    return opcoes;
  });
  const achados = [];
  for(const {produto,rotulo,palavras} of registros){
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
    if(Number.isFinite(custo))achados.push({produto,rotulo,custo,forte,extras:palavras.length-termos.length});
  }
  achados.sort((a,b)=>a.custo-b.custo||a.extras-b.extras);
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
