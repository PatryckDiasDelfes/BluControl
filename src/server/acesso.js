const {createHash} = require('node:crypto');
const projetoFirebase = process.env.BLULIVRO_FIREBASE_PROJECT_ID||'conferencia-blu';
const dadosFirebase = 'projects/'+projetoFirebase+'/databases/(default)/documents';
const validacoesAtivas = new Map();

function lerToken(authorization){
  if(typeof authorization!=='string' || authorization.length>8192)return null;
  const partes = /^Bearer ([\w-]+\.([\w-]+)\.[\w-]+)$/i.exec(authorization);
  if(!partes)return null;
  try{
    const payload = JSON.parse(Buffer.from(partes[2],'base64url').toString('utf8'));
    const anonimo = payload.firebase?.sign_in_provider==='anonymous';
    const agora = Math.floor(Date.now()/1000);
    if(payload.aud!==projetoFirebase || payload.iss!=='https://securetoken.google.com/'+projetoFirebase ||
      typeof payload.sub!=='string' || !/^[^/]{1,128}$/.test(payload.sub) ||
      (!anonimo && typeof payload.email!=='string') || !Number.isInteger(payload.exp) || payload.exp<=agora ||
      !Number.isInteger(payload.auth_time) || payload.auth_time>agora)return null;
    return {token:partes[1],uid:payload.sub,email:anonimo?'':payload.email.toLowerCase(),inicio:payload.auth_time,anonimo};
  }catch{return null;}
}

async function verificarPerfil({token,uid,email,inicio,anonimo}){
  const perfil = dadosFirebase+'/perfis/'+uid;
  const sessao = dadosFirebase+'/configuracao/sessao';
  try{
    // O Firestore valida a assinatura e aplica as regras aos dois documentos.
    const resposta = await fetch('https://firestore.googleapis.com/v1/'+dadosFirebase+':batchGet',{
      method:'POST',body:JSON.stringify({documents:anonimo?[sessao]:[perfil,sessao]}),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      signal:AbortSignal.timeout(4000),redirect:'error'
    });
    if([401,403].includes(resposta.status))return resposta.status;
    if(!resposta.ok)return 503;
    const documentos = await resposta.json();
    if(anonimo)return Array.isArray(documentos) && documentos.some(d=>d.found?.name===sessao || d.missing===sessao)?200:403;
    const campos = documentos.find(d=>d.found?.name===perfil)?.found.fields;
    const prazo = documentos.find(d=>d.found?.name===sessao)?.found.fields?.dias?.integerValue;
    const dias = prazo==null?7:Number(prazo);
    const ativo = campos?.ativo?.booleanValue===true && campos?.email?.stringValue===email &&
      ['operador','supervisor','administrador'].includes(campos?.perfil?.stringValue);
    return ativo && Number.isInteger(dias) && dias>=1 && dias<=30 && Date.now()-inicio*1000<dias*86400000?200:403;
  }catch{return 503;}
}

function autorizar(token){
  const chave = createHash('sha256').update(token.token).digest('hex');
  if(validacoesAtivas.has(chave))return validacoesAtivas.get(chave);
  if(validacoesAtivas.size>=256)return 503;
  const pedido = verificarPerfil(token).finally(()=>validacoesAtivas.delete(chave));
  validacoesAtivas.set(chave,pedido);
  return pedido;
}

module.exports = {lerToken,autorizar};
