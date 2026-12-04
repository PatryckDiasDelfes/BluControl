const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname,'..');
const saida = path.join(raiz,'dist');
fs.rmSync(saida,{recursive:true,force:true});
fs.cpSync(path.join(raiz,'public'),saida,{recursive:true});
for(const arquivo of ['index.html','app.css','vendor','src/core/acesso','src/core/app','src/core/dados','src/features','src/shared']){
  const origem = path.join(raiz,arquivo);
  const destino = path.join(saida,arquivo);
  fs.mkdirSync(path.dirname(destino),{recursive:true});
  fs.cpSync(origem,destino,{recursive:true});
}
