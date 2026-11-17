export function streamFailureMessage(detail) {
 const text=String(detail||'');
 if (/401\s*Unauthorized|401 Unauthorized|authorization failed/i.test(text)) return 'A câmera recusou o acesso ao vídeo. Confira o usuário e a senha cadastrados para este equipamento.';
 if (/403\s*Forbidden/i.test(text)) return 'A câmera recusou a permissão para acessar o vídeo. Confira as permissões do usuário do equipamento.';
 return 'A transmissão parou de receber imagens. Reconecte a câmera.';
}
