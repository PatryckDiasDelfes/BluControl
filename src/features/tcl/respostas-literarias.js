// A bibliografia básica permite responder perguntas sobre estas séries sem o provedor de IA.
const seriesTcl = [
  {nome:'Harry Potter',autor:'J. K. Rowling',pagina:'Harry_Potter',livros:[
    'Harry Potter e a Pedra Filosofal','Harry Potter e a Câmara Secreta','Harry Potter e o Prisioneiro de Azkaban',
    'Harry Potter e o Cálice de Fogo','Harry Potter e a Ordem da Fênix','Harry Potter e o Enigma do Príncipe','Harry Potter e as Relíquias da Morte']},
  {nome:'Percy Jackson e os Olimpianos',apelido:'percy jackson',autor:'Rick Riordan',pagina:'Percy_Jackson_%26_the_Olympians',livros:[
    'O Ladrão de Raios','O Mar de Monstros','A Maldição do Titã','A Batalha do Labirinto','O Último Olimpiano',
    'O Cálice dos Deuses','A Fúria da Deusa Tríplice']},
  {nome:'As Crônicas de Nárnia',apelido:'narnia',autor:'C. S. Lewis',pagina:'The_Chronicles_of_Narnia',livros:[
    'O Leão, a Feiticeira e o Guarda-Roupa','Príncipe Caspian','A Viagem do Peregrino da Alvorada','A Cadeira de Prata',
    'O Cavalo e seu Menino','O Sobrinho do Mago','A Última Batalha'],cronologia:[5,0,4,1,2,3,6]},
  {nome:'Jogos Vorazes',autor:'Suzanne Collins',pagina:'The_Hunger_Games',livros:[
    'Jogos Vorazes','Em Chamas','A Esperança','A Cantiga dos Pássaros e das Serpentes','Amanhecer na Colheita'],cronologia:[3,4,0,1,2]},
  {nome:'O Senhor dos Anéis',apelido:'senhor dos aneis',autor:'J. R. R. Tolkien',pagina:'The_Lord_of_the_Rings',livros:[
    'A Sociedade do Anel','As Duas Torres','O Retorno do Rei']},
  {nome:'Duna',autor:'Frank Herbert',pagina:'Dune_(franchise)',livros:[
    'Duna','Messias de Duna','Filhos de Duna','Imperador-Deus de Duna','Hereges de Duna','As Herdeiras de Duna']}
];

function parecePerguntaLiterariaTcl(texto){
  const q = normalizarSimilaresTcl(texto);
  return !/\b(?:parecid\w*|semelhant\w*|estoque|disponivel|recomend\w*)\b/.test(q) &&
    (/^(?:(?:e )?(?:qual|quais|quem|quando|quantos|quantas|como)|em que|(?:e )?por que)\b/.test(q) ||
      /^(?:e )?(?:o |a )?(?:primeiro|segundo|terceiro|quarto|quinto|sexto|setimo|depois|proximo)\b/.test(q) ||
      /\b(?:ordem|autor|primeiro livro|primeiro volume)\b/.test(q));
}

function localizarTituloDaConversaTcl(indice,alvo,{aproximar=true}={}){
  if(!indice || !alvo)return [];
  const texto = normalizarSimilaresTcl(alvo);
  const codigo = indice.porCodigo.get(codigoNormalizado(alvo))||
    indice.porCodigo.get(isbnCanonico(alvo));
  if(codigo)return [codigo];
  const semArtigo = valor=>valor.replace(/^(?:o|a|os|as) /,'');
  const alvoSemArtigo = semArtigo(texto);
  const titulos = indice.titulosDaConversa ||= indice.produtos.map(produto=>normalizarSimilaresTcl(produto.titulo));
  const exatos = [];
  const parciais = [];
  for(const [i,titulo] of titulos.entries()){
    if(titulo===texto || semArtigo(titulo)===alvoSemArtigo)exatos.push(indice.produtos[i]);
    else if(aproximar && texto.length>=5 && (' '+titulo+' ').includes(' '+texto+' '))parciais.push(indice.produtos[i]);
  }
  if(exatos.length)return exatos;
  if(parciais.length)return parciais;
  if(!aproximar || !podeCorrigirGrafiaTcl(texto) || (indice.produtos.length>4000 && !indice.grafias))return [];
  const {itens} = encontrarGrafiasTcl(indice,texto);
  return itens.filter(produto=>normalizarSimilaresTcl(produto.titulo).split(' ').length>=2 || texto.length>=5);
}

function esclarecerTituloTcl(produtos){
  const exibir = produtos.slice(0,3).map(p=>p.titulo+(p.isbn?' (ISBN '+p.isbn+')':''));
  return {resposta:'Encontrei mais de uma opção. Qual delas você procura?\n'+exibir.join('\n'),origem:'catalogo'};
}

function partesDaPerguntaTcl(consulta){
  return consulta.split(/(?:\?\s*(?:e\s+)?|[,;]?\s+e\s+)(?=(?:por qu[eê]|como|qual|quais|quem|quando|quanto|quantos|onde|tem|vale|explica|recomenda|sugere)\b)/iu,2);
}

function responderLiteraturaLocalTcl(consulta,contexto,indice){
  const q = normalizarSimilaresTcl(consulta);
  const citado = seriesTcl.find(serie=>(' '+q+' ').includes(' '+(serie.apelido||normalizarSimilaresTcl(serie.nome))+' '));
  const continuacao = /^(?:e |qual (?:e )?)?(?:(?:o |a )?(?:primeiro|segundo|terceiro|quarto|quinto|sexto|setimo|proximo|seguinte)(?: (?:livro|volume))?|depois)$/.test(q) ||
    /\b(?:dessa saga|dessa serie|desses livros)\b/.test(q);
  const serie = citado||(continuacao?contexto?.serie:null);
  const ordem = /\bcronolog\w*/.test(q)?'cronologica':/\bpublica\w*/.test(q)?'publicacao':
    !citado && contexto?.ordem || 'publicacao';
  const autor = /\b(?:autor|autora|escreveu|escrito|escrita)\b/.test(q);
  const numero = ['primeiro','segundo','terceiro','quarto','quinto','sexto','setimo'].findIndex(p=>q.split(' ').includes(p))+1;
  const proximo = /\b(?:depois|proximo|seguinte)\b/.test(q) && contexto?.numero;
  if(serie && (autor || numero || proximo || /\bordem\b/.test(q) || /\b(?:comeco|comecar|inicio)\b/.test(q))){
    if(ordem==='cronologica' && !serie.cronologia && !autor)return null;
    const livros = ordem==='cronologica' && serie.cronologia?serie.cronologia.map(i=>serie.livros[i]):serie.livros;
    const volume = numero || (proximo?contexto.numero+1:1);
    const rotulo = ordem==='cronologica'?'cronológica':'de publicação';
    let resposta;
    let livroCitado;
    if(autor)resposta = serie.nome+' tem autoria de '+serie.autor+'.';
    else if(/\bordem\b/.test(q) && !numero && !proximo){
      resposta = 'Ordem '+rotulo+' de '+serie.nome+'\n'+livros.map((livro,i)=>(i+1)+'. '+livro).join('\n');
    }else{
      livroCitado = livros[volume-1];
      resposta = livroCitado?'Na ordem '+rotulo+' de '+serie.nome+', o livro '+volume+' é '+livroCitado+'.':'Minha referência de '+serie.nome+' termina no livro '+livros.length+'.';
    }
    return {resposta,livroCitado,contexto:{serie,ordem,numero:livroCitado?volume:contexto?.numero},
      fonte:'https://en.wikipedia.org/wiki/'+serie.pagina};
  }
  if(autor && indice){
    const alvo = q.replace(/^(?:quem escreveu|qual (?:e )?[oa] autor[a]?)\s+(?:(?:do|da|o|a) )?(?:livro )?/,'');
    const encontrados = localizarTituloDaConversaTcl(indice,alvo);
    if(encontrados.length>1)return esclarecerTituloTcl(encontrados);
    const [produto] = encontrados;
    const nome = produto && sinaisSimilaresTcl(produto,bibliografiaTcl.get(isbnDoProdutoTcl(produto))).autor;
    if(nome)return {resposta:produto.titulo+' tem autoria de '+nome+'.',livroCitado:produto.titulo};
  }
  return null;
}

function responderCatalogoLocalTcl(consulta,indice){
  if(!indice)return null;
  const q = normalizarSimilaresTcl(consulta);
  const pedido = /^(quanto custa|qual (?:e )?o preco(?: do| da| de)?|onde (?:encontro|fica)(?: o| a)?|quantos exemplares (?:de|do|da)|tem(?: em estoque)?) (.+)$/.exec(q);
  if(!pedido)return null;
  const alvo = pedido[2].replace(/^o livro /,'');
  const encontrados = localizarTituloDaConversaTcl(indice,alvo);
  if(encontrados.length>1)return esclarecerTituloTcl(encontrados);
  const [produto] = encontrados;
  if(!produto)return null;
  const estoque = produto.estoque;
  let resposta;
  if(pedido[1].includes('custa') || pedido[1].includes('preco')){
    const preco = precoDeVendaDauer(produto.preco);
    resposta = preco===null?'O preço de venda de '+produto.titulo+' ainda não foi cadastrado nesta unidade.':
      'O preço de venda de '+produto.titulo+' nesta unidade é '+formatarPrecoTcl(preco)+'.';
  }else if(pedido[1].startsWith('onde')){
    resposta = produto.localizacao?produto.titulo+' fica em '+produto.localizacao+'.':
      'A localização de '+produto.titulo+' ainda não foi cadastrada nesta unidade.';
  }else{
    resposta = Number.isSafeInteger(estoque)?produto.titulo+' tem '+estoque+' '+(estoque===1?'exemplar':'exemplares')+' no estoque desta unidade.':
      'O estoque de '+produto.titulo+' ainda não foi informado para esta unidade.';
  }
  return {resposta,livroCitado:produto.titulo,origem:'catalogo'};
}
