// Coordinates are fractions of the original frame. Grid cells make it possible
// to follow a diagonal lane or exclude areas that frequently cause false reads.
function invalid(message='Área de análise inválida') {
  throw Object.assign(new Error(message), {status:400,code:'LPR_REGION_INVALID'});
}

function rectangle(value) {
  const keys=['x','y','width','height'];
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)||typeof value[key]!=='number'||!Number.isFinite(value[key])))invalid();
  const {x,y,width,height}=value;
  if(x<0||y<0||width<.05||height<.05||x+width>1||y+height>1)invalid('Área fora da imagem ou pequena demais');
  return {x,y,width,height};
}

function grid(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)||value.type!=='grid'||!Number.isInteger(value.columns)||!Number.isInteger(value.rows)||!Array.isArray(value.cells)||Object.keys(value).some(key=>!['type','columns','rows','cells'].includes(key)))invalid();
  const {columns,rows}=value;
  if(columns<4||columns>32||rows<3||rows>24||columns*rows>576)invalid('Malha de leitura inválida');
  const unique=[...new Set(value.cells)];
  if(!unique.length||unique.length>columns*rows||unique.some(cell=>!Number.isInteger(cell)||cell<0||cell>=columns*rows))invalid('Células de leitura inválidas');
  return {type:'grid',columns,rows,cells:unique.sort((a,b)=>a-b)};
}

export function validateLprRegion(value) {
  if(value===null)return null;
  return value&&typeof value==='object'&&!Array.isArray(value)&&value.type==='grid'?grid(value):rectangle(value);
}
