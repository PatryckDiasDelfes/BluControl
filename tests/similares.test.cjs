const assert = require('node:assert/strict');
const test = require('node:test');
const tratarConsulta = require('../api/similares');

test('assistente distingue configuração, falhas do provedor e respostas válidas',async t=>{
  const agora = Math.floor(Date.now()/1000);
  const payload = Buffer.from(JSON.stringify({
    aud:'conferencia-blu',iss:'https://securetoken.google.com/conferencia-blu',
    sub:'uid-teste',firebase:{sign_in_provider:'anonymous'},exp:agora+600,auth_time:agora-5
  })).toString('base64url');
  const req = {method:'POST',headers:{authorization:'Bearer header.'+payload+'.fixture'},
    body:{acao:'interpretar',consulta:'Quem escreveu Dom Casmurro?',historico:['Cliente: Machado de Assis']}};
  const chaveAnterior = process.env.OPENAI_API_KEY;
  t.after(()=>{
    if(chaveAnterior===undefined)delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = chaveAnterior;
  });
  let chamadasIa = 0;
  let statusIa = 200;
  t.mock.method(globalThis,'fetch',async (url,opcoes)=>{
    if(url.startsWith('https://firestore.googleapis.com/')){
      const [sessao] = JSON.parse(opcoes.body).documents;
      return Response.json([{missing:sessao}]);
    }
    assert.equal(url,'https://api.openai.com/v1/responses');
    chamadasIa++;
    assert.match(JSON.parse(opcoes.body).input,/Machado de Assis/);
    if(statusIa!==200)return Response.json({error:{message:'detalhe privado'}},{status:statusIa});
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({
      tipo:'pergunta',resposta:'Dom Casmurro foi escrito por Machado de Assis.',livroCitado:'Dom Casmurro',
      titulo:'',temas:[],excluir:[]
    })}]}]});
  });
  const enviar = async ()=>{
    const res = {setHeader(){},status(codigo){this.codigo=codigo;return this;},json(corpo){return {codigo:this.codigo,corpo};}};
    return tratarConsulta(req,res);
  };
  delete process.env.OPENAI_API_KEY;
  assert.deepEqual(await enviar(),{codigo:200,corpo:{origem:'catalogo',motivo:'sem-chave'}});
  assert.equal(chamadasIa,0);
  process.env.OPENAI_API_KEY = 'fixture-local';
  statusIa = 401;
  const rejeitada = await enviar();
  assert.equal(rejeitada.corpo.motivo,'credencial');
  assert.ok(!JSON.stringify(rejeitada).includes('detalhe privado'));
  statusIa = 200;
  const resposta = await enviar();
  assert.equal(resposta.codigo,200);
  assert.equal(resposta.corpo.tipo,'pergunta');
  assert.match(resposta.corpo.resposta,/Machado de Assis/);
});

test('recomendações privilegiam tema e aceitam obras da IA verificadas no estoque',()=>{
  const {ranquearSimilaresTcl} = require('../src/features/tcl/tcl-similares');
  const produtos = [
    {codigo:'manual',titulo:'Manual de Política',estoque:2},
    {codigo:'fundacao',titulo:'Fundação',estoque:1},
    {codigo:'sem-estoque',titulo:'Outro livro',estoque:0}
  ];
  const base = {sinais:{titulo:'Duna',assuntos:'ficção científica, intriga política'}};
  const consulta = 'parecido com Duna, com intriga política';
  assert.deepEqual(ranquearSimilaresTcl(produtos,consulta,base,()=>null),[]);
  const dados = produto=>produto.codigo==='fundacao'?{sinopse:'Intriga política e disputas por um império fictício.'}:null;
  assert.equal(ranquearSimilaresTcl(produtos,consulta,base,dados)[0].produto.codigo,'fundacao');
  const indicados = ranquearSimilaresTcl(produtos,consulta,base,()=>null,[],new Set(['fundacao','sem-estoque']));
  assert.deepEqual(indicados.map(item=>item.produto.codigo),['fundacao']);
  const porTitulo = ranquearSimilaresTcl(produtos,'politica',base,dados,[],new Set(),true);
  assert.deepEqual(porTitulo.map(item=>item.produto.codigo),['manual']);
});
