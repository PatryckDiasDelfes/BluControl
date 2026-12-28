const CACHE = 'blulivro-v39-lista-fabricantes';
const ARQUIVOS = [
  '/index.html','/app.css','/src/shared/tema.js','/src/shared/recursos.js','/src/features/conferencia/consultas-conferencia.js','/src/features/conferencia/leitor-dauer.js','/src/features/tcl/rascunho-dauer.js','/src/core/dados/dados.js','/src/features/conferencia/continuidade.js','/src/shared/isbn.js','/src/features/tcl/ficha-tcl.js','/src/features/tcl/tcl-filtros.js','/src/features/tcl/busca-tcl.js','/src/features/tcl/respostas-literarias.js','/src/features/tcl/tcl-similares.js','/src/features/catalogo/catalogo-dauer.js','/src/features/divergencias/furos.js','/src/features/listas/administrar-listas.js','/src/features/revisao/revisao.js','/src/core/acesso/acesso.js','/src/features/relatorios/relatorios.js','/src/core/app/app.js','/src/features/conferencia/camera-bipe.js','/vendor/zxing-browser.min.js','/manifest.webmanifest',
  '/assets/icon/icon-192.png','/assets/icon/icon-512.png',
  '/vendor/firebase-app-compat.js','/vendor/firebase-firestore-compat.js','/vendor/firebase-auth-compat.js'
];
const locais = new Set(ARQUIVOS);
const opcionais = new Set([
  '/vendor/xlsx.full.min.js','/vendor/exceljs.min.js','/vendor/jspdf.umd.min.js','/vendor/jspdf.plugin.autotable.min.js'
]);

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ARQUIVOS)));
});

self.addEventListener('activate',event=>{
  event.waitUntil((async ()=>{
    const nomes = await caches.keys();
    await Promise.all(nomes.filter(n=>n.startsWith('blulivro-') && n!==CACHE).map(n=>caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url = new URL(event.request.url);
  if(url.origin!==self.location.origin)return;
  if(event.request.mode==='navigate'){
    event.respondWith(fetch(event.request).catch(()=>caches.match('/index.html',{cacheName:CACHE})));
    return;
  }
  if(opcionais.has(url.pathname)){
    event.respondWith((async()=>{
      const cache = await caches.open(CACHE);
      const guardado = await cache.match(url.pathname);
      if(guardado)return guardado;
      const resposta = await fetch(event.request);
      if(resposta.ok)await cache.put(url.pathname,resposta.clone());
      return resposta;
    })());
    return;
  }
  if(!locais.has(url.pathname))return;
  event.respondWith(fetch(event.request).catch(()=>caches.match(url.pathname,{cacheName:CACHE})));
});
