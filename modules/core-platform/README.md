# Core Platform

Núcleo obrigatório do NodeOS.

## Responsabilidade estrutural

O Core Platform autentica, contextualiza, autoriza, licencia, audita, protege e conecta.

## Limite desta etapa

Os contratos e a API Boundary em `src` continuam sem HTTP ou pool de banco.

O ponto público `runtime.mjs` implementa a rotação atômica de sessão, responsabilidade do Core. Recebe uma transação já contextualizada por injeção; consome o hash anterior uma única vez e nega sessão expirada, revogada ou fora do escopo. A API fornece transporte, hashing dos tokens, transação e auditoria, sem permitir que o navegador forneça decisão de autorização.

Esta implementação parcial não declara toda a autenticação, política e persistência do Core migradas para este módulo. Não inicia servidor, não cria pool e não executa domínio comercial. O contrato externo de login/refresh permanece compatível.
