const {isbnCanonico,isbnDez} = require('../src/shared/isbn.js');

function texto(valor,limite=400){
  return typeof valor==='string'?valor.replace(/<br\s*\/?\s*>|<\/p>/gi,'\n')
    .replace(/<[^>]*>/g,'').trim().slice(0,limite):'';
}

function urlPublica(valor){
  if(typeof valor!=='string')return '';
  try{
    const url = new URL(valor.replace(/^http:\/\//i,'https://'));
    return url.protocol==='https:' && !url.username && !url.password?url.href:'';
  }catch{return '';}
}

function listaDeNomes(items){
  const nomes = (Array.isArray(items)?items:[]).slice(0,30).map(item=>texto(typeof item==='string'?item:item?.name,100)).filter(Boolean);
  return [...new Set(nomes)].slice(0,8).join(', ');
}

function generoDeAssuntos(assuntos){
  const termos = (Array.isArray(assuntos)?assuntos:[]).map(item=>typeof item==='string'?item:item?.name);
  return listaDeNomes(termos.filter(termo=>typeof termo==='string' && /^(?:ficção|fiction|fantasia|fantasy|romance|literatura|literature|poesia|poetry|biografia|biography|distopia|dystopia|terror|horror)(?:$|[\s;,])/i.test(termo)));
}

function anoPublicacao(valor){
  return Number(texto(valor).match(/\b\d{4}\b/)?.[0])||null;
}

async function buscarJson(url,prazo,headers={}){
  const resposta = await fetch(url,{signal:AbortSignal.timeout(prazo),headers:{Accept:'application/json','User-Agent':'Blulivro-TCL/1.0',...headers}});
  if(resposta.status===404)return {};
  if(!resposta.ok)throw new Error('Provedor indisponível');
  return resposta.json();
}

async function volumesGoogle(consulta){
  const url = new URL('https://www.googleapis.com/books/v1/volumes');
  url.searchParams.set('q',consulta);
  url.searchParams.set('maxResults','8');
  if(process.env.GOOGLE_BOOKS_API_KEY)url.searchParams.set('key',process.env.GOOGLE_BOOKS_API_KEY);
  const resposta = await buscarJson(url,2600);
  return (resposta.items||[]).map(item=>item.volumeInfo).filter(livro=>livro?.title);
}

function capasGoogle(livro){
  const imagem = livro.imageLinks||{};
  return [imagem.thumbnail,imagem.smallThumbnail,imagem.medium,imagem.large].map(urlPublica).filter(Boolean);
}

async function googleBooks(isbn){
  const edicoes = (await volumesGoogle('isbn:'+isbn)).filter(livro=>
    livro.industryIdentifiers?.some(id=>isbnCanonico(id.identifier)===isbn));
  const livro = edicoes.find(item=>capasGoogle(item).length)||edicoes[0];
  if(!livro)return null;
  const capas = [...new Set([livro,...edicoes.filter(item=>item!==livro)].flatMap(capasGoogle))].slice(0,4);
  return {...dadosGoogleBooks(livro),capas};
}

function dadosGoogleBooks(livro){
  return {
    titulo:texto(livro.title),autor:listaDeNomes(livro.authors),editora:texto(livro.publisher),
    ano:anoPublicacao(livro.publishedDate),paginas:livro.pageCount||null,genero:listaDeNomes(livro.categories),
    sinopse:texto(livro.description,5000),capa:capasGoogle(livro)[0]||'',
    fonte:'Google Books',link:urlPublica(livro.infoLink)
  };
}

async function brasilApi(isbn,provedor=''){
  const url = new URL('https://brasilapi.com.br/api/isbn/v1/'+isbn);
  if(provedor)url.searchParams.set('providers',provedor);
  const livro = await buscarJson(url,provedor?3200:4500);
  if(!livro?.title || isbnCanonico(livro.isbn)!==isbn)return null;
  return {
    titulo:texto(livro.title),autor:listaDeNomes(livro.authors),editora:texto(livro.publisher),
    ano:Number(livro.year)||null,paginas:Number(livro.page_count)||null,assunto:listaDeNomes(livro.subjects),genero:generoDeAssuntos(livro.subjects),
    sinopse:texto(livro.synopsis,5000),capa:urlPublica(livro.cover_url),fonte:'BrasilAPI'
  };
}

async function isbnDb(isbn){
  const {book:livro} = await buscarJson('https://api2.isbndb.com/book/'+isbn,4500,{Authorization:process.env.ISBNDB_API_KEY});
  if(!livro?.title || ![livro.isbn13,livro.isbn].some(id=>isbnCanonico(id)===isbn))return null;
  return {
    titulo:texto(livro.title),autor:listaDeNomes(livro.authors),editora:texto(livro.publisher),
    ano:anoPublicacao(livro.date_published),paginas:Number(livro.pages)||null,assunto:listaDeNomes(livro.subjects),genero:generoDeAssuntos(livro.subjects),
    sinopse:texto(livro.synopsis,5000),capa:urlPublica(livro.image),fonte:'ISBNdb'
  };
}

async function openLibrary(isbn){
  const chave = 'ISBN:'+isbn;
  const url = new URL('https://openlibrary.org/api/books');
  url.search = new URLSearchParams({bibkeys:chave,format:'json',jscmd:'data'});
  const livro = (await buscarJson(url,4500))[chave];
  if(!livro?.title)return null;
  const identificadores = [...(livro.identifiers?.isbn_13||[]),...(livro.identifiers?.isbn_10||[])];
  if(identificadores.length && !identificadores.some(id=>isbnCanonico(id)===isbn))return null;
  return {
    titulo:texto(livro.title),autor:listaDeNomes(livro.authors),editora:listaDeNomes(livro.publishers),
    ano:anoPublicacao(livro.publish_date),paginas:livro.number_of_pages||null,
    assunto:listaDeNomes(livro.subjects),genero:generoDeAssuntos(livro.subjects),sinopse:texto(typeof livro.description==='object'?livro.description?.value:livro.description,5000),
    capa:urlPublica(livro.cover?.medium||livro.cover?.large),
    capas:[livro.cover?.medium,livro.cover?.large,livro.cover?.small].map(urlPublica).filter(Boolean),
    fonte:'Open Library',link:urlPublica(livro.url)
  };
}

async function internetArchive(isbn){
  const url = new URL('https://archive.org/advancedsearch.php');
  const dez = isbnDez(isbn);
  url.searchParams.set('q',`mediatype:texts AND (isbn:"${isbn}"${dez?' OR isbn:"'+dez+'"':''})`);
  for(const campo of ['isbn','title','identifier','creator','publisher','date','subject','description']){
    url.searchParams.append('fl[]',campo);
  }
  url.searchParams.set('rows','6');
  url.searchParams.set('output','json');
  const dados = await buscarJson(url,2000);
  const livro = dados.response?.docs?.find(doc=>doc.title && [doc.isbn].flat().some(id=>isbnCanonico(id)===isbn));
  if(!livro)return null;
  const id = typeof livro.identifier==='string' && /^[a-zA-Z0-9_.-]+$/.test(livro.identifier)?livro.identifier:'';
  const lista = valor=>(Array.isArray(valor)?valor:[valor]);
  return {
    titulo:texto(livro.title),autor:listaDeNomes(lista(livro.creator)),editora:listaDeNomes(lista(livro.publisher)),
    ano:anoPublicacao(livro.date),assunto:listaDeNomes(lista(livro.subject)),genero:generoDeAssuntos(lista(livro.subject)),
    sinopse:lista(livro.description).map(v=>texto(v,5000)).find(Boolean)||'',fonte:'Internet Archive',
    capa:id?'https://archive.org/download/'+encodeURIComponent(id)+'/page/cover_w320.jpg':'',
    link:id?'https://archive.org/details/'+encodeURIComponent(id):''
  };
}

async function capasGooglePorIsbn(isbn){
  const identificadores = [isbn,isbnDez(isbn)].filter(Boolean).map(codigo=>'ISBN:'+codigo);
  const url = new URL('https://books.google.com/books');
  url.search = new URLSearchParams({jscmd:'viewapi',bibkeys:identificadores.join(','),callback:'blulivroCapas'});
  const resposta = await fetch(url,{signal:AbortSignal.timeout(3200)});
  if(!resposta.ok)throw new Error('Capas do Google Books indisponíveis');
  // A API retorna JSONP. Leia o conteúdo como dados, sem executar a resposta.
  const corpo = /^blulivroCapas\(([\s\S]*)\);?\s*$/.exec((await resposta.text()).trim());
  if(!corpo)throw new Error('Resposta inválida do Google Books');
  const registros = JSON.parse(corpo[1]);
  return identificadores.map(chave=>{
    const thumb = urlPublica(registros[chave]?.thumbnail_url);
    if(!thumb)return '';
    const imagem = new URL(thumb);
    return imagem.hostname==='books.google.com' && imagem.pathname==='/books/content'?imagem.href:'';
  });
}

async function capasEdicaoOpenLibrary(isbn){
  const livro = await buscarJson('https://openlibrary.org/isbn/'+isbn+'.json',3200);
  const codigos = [...(livro.isbn_13||[]),...(livro.isbn_10||[])];
  if(!codigos.some(codigo=>isbnCanonico(codigo)===isbn))return [];
  return (livro.covers||[]).filter(id=>Number.isSafeInteger(id) && id>0).slice(0,2)
    .map(id=>'https://covers.openlibrary.org/b/id/'+id+'-M.jpg?default=false');
}

async function consultarCapasReserva(isbn){
  const respostas = await Promise.allSettled([
    brasilApi(isbn,'mercado-editorial').then(livro=>[livro?.capa]),
    capasGooglePorIsbn(isbn),
    capasEdicaoOpenLibrary(isbn),
    internetArchive(isbn).then(livro=>[livro?.capa])
  ]);
  const capas = [...new Set(respostas.flatMap(r=>r.value||[]).filter(Boolean))];
  const falhaTotal = respostas.every(r=>r.status==='rejected');
  return {capas,falhaTotal};
}

function normalizarTitulo(titulo){
  return texto(titulo,160).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

async function buscarReferenciaPorTitulo(titulo){
  const exato = normalizarTitulo(titulo);
  const [google,biblioteca] = await Promise.allSettled([
    volumesGoogle('intitle:"'+titulo.replace(/["\\]/g,' ')+'"'),
    buscarJson('https://openlibrary.org/search.json?'+new URLSearchParams({
      title:titulo,limit:'6',fields:'title,author_name,subject'
    }),2600)
  ]);
  const livro = google.value?.find(l=>normalizarTitulo(l.title)===exato);
  const assunto = biblioteca.value?.docs?.find(l=>normalizarTitulo(l.title)===exato);
  if(livro){
    const dados = dadosGoogleBooks(livro);
    return {...dados,assunto:listaDeNomes(assunto?.subject)};
  }
  if(assunto)return {titulo:texto(assunto.title),autor:listaDeNomes(assunto.author_name),
    assunto:listaDeNomes(assunto.subject),fonte:'Open Library'};
  return null;
}

const {lerToken,autorizar} = require('../src/server/acesso.js');
const fichasPorIsbn = new Map();

module.exports = async function(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET'){
    res.setHeader('Allow','GET');
    return res.status(405).json({erro:'Método não permitido'});
  }
  const token = lerToken(req.headers?.authorization);
  if(!token)return res.status(401).json({erro:'Entre para consultar o catálogo.'});
  const status = await autorizar(token);
  if(status!==200)return res.status(status).json({erro:status===503?'Validação de acesso indisponível.':'Acesso à consulta indisponível. Use um perfil ativo.'});
  if(req.query?.titulo!==undefined && req.query?.isbn===undefined){
    const titulo = typeof req.query.titulo==='string'?req.query.titulo.trim():'';
    if(titulo.length<2 || titulo.length>100 || !normalizarTitulo(titulo)){
      return res.status(400).json({erro:'Título inválido'});
    }
    const ficha = await buscarReferenciaPorTitulo(titulo);
    return ficha?res.status(200).json(ficha):res.status(404).json({erro:'Título sem ficha bibliográfica'});
  }
  const isbn = isbnCanonico(req.query?.isbn);
  if(!isbn)return res.status(400).json({erro:'ISBN inválido'});
  const reservaDeCapas = req.query?.capas==='reserva';
  const chaveCache = reservaDeCapas?'capas:'+isbn:isbn;
  const salvo = fichasPorIsbn.get(chaveCache);
  if(salvo?.expira>Date.now())return res.status(salvo.status).json(salvo.body);
  const salvarFicha = (status,body,duracao)=>{
    fichasPorIsbn.delete(chaveCache);
    if(fichasPorIsbn.size>=256)fichasPorIsbn.delete(fichasPorIsbn.keys().next().value);
    fichasPorIsbn.set(chaveCache,{status,body,expira:Date.now()+duracao});
    return res.status(status).json(body);
  };
  if(reservaDeCapas){
    const {capas,falhaTotal} = await consultarCapasReserva(isbn);
    if(falhaTotal)return res.status(503).json({erro:'Fontes de capa indisponíveis'});
    return salvarFicha(200,{isbn,capas},capas.length?3600000:120000);
  }
  const fontes = [googleBooks,openLibrary,brasilApi];
  if(process.env.ISBNDB_API_KEY)fontes.push(isbnDb);
  const respostas = await Promise.allSettled(fontes.map(buscar=>buscar(isbn)));
  const livros = respostas.map(r=>r.value).filter(Boolean);
  // Consulte a fonte de reserva se ainda faltar uma ficha ou algum dado essencial.
  if(!livros.length || ['autor','editora','sinopse'].some(campo=>!livros.some(livro=>livro[campo]))){
    const [reserva] = await Promise.allSettled([internetArchive(isbn)]);
    respostas.push(reserva);
    if(reserva.value)livros.push(reserva.value);
  }
  if(livros.length){
    const capas = [...new Set(livros.flatMap(livro=>[livro.capa,...(livro.capas||[])]).filter(Boolean))];
    const ficha = {...livros[0]};
    const fontesUsadas = new Set([ficha.fonte]);
    for(const campo of ['autor','editora','ano','paginas','genero','assunto','sinopse']){
      if(ficha[campo])continue;
      const origem = livros.find(livro=>livro[campo]);
      if(origem){ficha[campo]=origem[campo];fontesUsadas.add(origem.fonte);}
    }
    return salvarFicha(200,{isbn,...ficha,fontes:[...fontesUsadas],capa:capas[0]||'',capas},capas.length?3600000:300000);
  }
  if(respostas.some(r=>r.status==='rejected'))return res.status(503).json({erro:'Consulta bibliográfica indisponível'});
  return salvarFicha(404,{erro:'ISBN sem ficha bibliográfica'},300000);
};
