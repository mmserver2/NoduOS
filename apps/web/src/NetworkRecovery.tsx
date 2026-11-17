export interface NetworkConfiguration {
  version:string;
  installationStatus:string;
  routingPolicy:string;
  wanFailoverStatus:string;
  recoveryScript:string;
  rollbackCommand:string;
  diagnosticsCommand:string;
}

export function NetworkRecovery({configuration,notify}:{configuration:NetworkConfiguration;notify:(message:string)=>void}) {
  async function copy(value:string) {
    try {await navigator.clipboard.writeText(value);notify('Comando copiado. Nada foi executado no equipamento.');}
    catch {notify('Não foi possível copiar. Selecione e copie o texto exibido.');}
  }
  return <section className="panel tunnel-setup" aria-label="Recuperação do túnel">
    <p className="eyebrow">Configuração padrão NodeOS · {configuration.version}</p>
    <h2>Recuperação automática (opcional)</h2>
    <p>Use esta opção somente se o túnel apresentar quedas recorrentes e após verificar a internet e a conexão. Ela não faz parte da instalação inicial e não é necessária para ativar ou usar o túnel.</p>
    <p>Usa o link escolhido pelas rotas da MikroTik. Não altera os links, prioridades, chaves ou redes de telefonia. A troca automática de internet precisa estar configurada e ser testada em cada link.</p>
    <p>Após falhas consecutivas de comunicação, renova somente a conexão UDP do túnel, com intervalo entre tentativas. Não reinicia a MikroTik, a interface WireGuard ou o PPPoE.</p>
    <details><summary>Ver script opcional de recuperação</summary>
      <p>Se decidir usar, instale separadamente na MikroTik após verificar a compatibilidade. Este script não recria o túnel nem corrige rotas de internet ausentes.</p>
      <pre className="script-box">{configuration.recoveryScript}</pre>
      <button className="secondary" onClick={()=>void copy(configuration.recoveryScript)}>Copiar script opcional</button>
    </details>
    <details><summary>Diagnóstico e reversão</summary>
      <pre className="script-box compact">{configuration.diagnosticsCommand}</pre>
      <button className="secondary" onClick={()=>void copy(configuration.diagnosticsCommand)}>Copiar diagnóstico</button>
      <p>Para desativar somente a recuperação automática, preservando túnel, chaves e rotas:</p>
      <pre className="script-box compact">{configuration.rollbackCommand}</pre>
      <button className="secondary" onClick={()=>void copy(configuration.rollbackCommand)}>Copiar desativação da recuperação</button>
    </details>
  </section>;
}
