// Explicit manufacturer-listed names, never a Cartesian product of invented variants.
const guardian='https://guardian.intelbras.com.br/manual/gravacao/pt-br/compatibilidade.pdf';
const accessories='https://backend.intelbras.com/sites/default/files/2025-08/Tabela-de-Compatibilidade-Caixas-de-Passagens%20-%20ago.2025.pdf';
const products='https://www.intelbras.com/pt-br/seguranca-eletronica/cameras/cameras-ip';
const vipc='https://www.intelbras.com/pt-br/ajuda-download/download/camera-ip-custo-beneficio-com-poe-vipc-1230-b';
export const intelbras1230Models=Object.freeze([
 ['VIP 1230','https://forum.intelbras.com.br/viewtopic.php?t=75881'],
 ['VIP 1230 B',guardian],['VIP 1230 D',guardian],['VIP 1230 W',accessories],
 ['VIP 1230 B G2',guardian],['VIP 1230 B G3',guardian],['VIP 1230 B G4',guardian],['VIP 1230 B G5',guardian],
 ['VIP 1230 D G2',guardian],['VIP 1230 D G3',guardian],['VIP 1230 D G4',guardian],['VIP 1230 D G5',guardian],
 ['VIP 1230 B BLACK G4',guardian],['VIP 1230 D BLACK G4',guardian],
 ['VIP 1230 D W',accessories],['VIP 1230 W G4',guardian],['VIP 1230 D W G4',guardian],
 ['VIP 1230 FC+',products],['VIP 1230 D FC+',products],['VIP 1230 FC+ AP',products],['VIP 1230 D FC+ AP',products],
 ['VIPW 1230 B',accessories],['VIPW 1230 D',accessories],
 ['VIPC 1230',vipc],['VIPC 1230 B',vipc],['VIPC 1230 D',vipc],['VIPC 1230 B G2',vipc],['VIPC 1230 D G2',vipc],
 ['VIPC 1230 D FC+ AP','https://www.intelbras.com/en/smart-full-color-camera-vipc-1230-d-fc-ap'],
].map(([model,source])=>Object.freeze({model,source})));
