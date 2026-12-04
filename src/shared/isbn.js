function isbnCanonico(valor){
  const isbn = typeof valor==='string'?valor.trim().toUpperCase().replace(/[\s-]/g,''):'';
  const digito13 = corpo=>(10-[...corpo].reduce((s,d,i)=>s+Number(d)*(i%2?3:1),0)%10)%10;
  if(/^(978|979)\d{10}$/.test(isbn))return digito13(isbn.slice(0,-1))===Number(isbn[12])?isbn:'';
  if(!/^\d{9}[\dX]$/.test(isbn))return '';
  const soma = [...isbn].reduce((s,d,i)=>s+(d==='X'?10:Number(d))*(10-i),0);
  if(soma%11)return '';
  const corpo = '978'+isbn.slice(0,9);
  return corpo+digito13(corpo);
}

function isbnDez(valor){
  const isbn = isbnCanonico(valor);
  if(!isbn.startsWith('978'))return '';
  const corpo = isbn.slice(3,-1);
  const soma = [...corpo].reduce((total,d,i)=>total+Number(d)*(10-i),0);
  const digito = (11-soma%11)%11;
  return corpo+(digito===10?'X':digito);
}

if(typeof module!=='undefined')module.exports = {isbnCanonico,isbnDez};
