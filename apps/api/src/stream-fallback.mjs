export function retryWithSubstream({sourceVariant,substreamPath,authRejected}) {
 return sourceVariant==='main' && !!substreamPath && !authRejected;
}
