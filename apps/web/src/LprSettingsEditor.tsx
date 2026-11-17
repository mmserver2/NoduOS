import {useState} from 'react';
export type LprSettings={minConfidence:number;votes:number;cooldownSeconds:number};
export const DEFAULT_LPR_SETTINGS:LprSettings={minConfidence:.85,votes:2,cooldownSeconds:60};

export function LprSettingsEditor({name,initial,saving,onSave,onClose}:{name:string;initial:LprSettings|null;saving:boolean;onSave:(value:LprSettings)=>void;onClose:()=>void}){
 const [confidence,setConfidence]=useState(Math.round((initial??DEFAULT_LPR_SETTINGS).minConfidence*100));
 const [votes,setVotes]=useState((initial??DEFAULT_LPR_SETTINGS).votes);
 const [cooldown,setCooldown]=useState((initial??DEFAULT_LPR_SETTINGS).cooldownSeconds);
 const valid=Number.isInteger(confidence)&&confidence>=50&&confidence<=99&&Number.isInteger(votes)&&votes>=2&&votes<=5&&Number.isInteger(cooldown)&&cooldown>=10&&cooldown<=3600;
 return <section className="vi-settings" aria-label={`Ajustes de leitura de ${name}`}>
  <h3>Ajustes de leitura · {name}</h3><p>Os padrões são um ponto de partida. Confira os resultados antes de reduzir a confiança.</p>
  <div className="vi-settings-grid">
   <label>Confiança mínima (%)<input type="number" min="50" max="99" step="1" value={Number.isNaN(confidence)?'':confidence} onChange={e=>setConfidence(e.currentTarget.valueAsNumber)}/><small>Aceita leituras a partir deste nível.</small></label>
   <label>Confirmações<select value={votes} onChange={e=>setVotes(Number(e.target.value))}>{[2,3,4,5].map(n=><option key={n} value={n}>{n} leituras</option>)}</select><small>A mesma placa precisa aparecer em mais de um quadro.</small></label>
   <label>Intervalo de repetição (segundos)<input type="number" min="10" max="3600" step="1" value={Number.isNaN(cooldown)?'':cooldown} onChange={e=>setCooldown(e.currentTarget.valueAsNumber)}/><small>Evita registrar a mesma placa repetidamente.</small></label>
  </div>
  {!valid&&<p role="alert">Informe confiança entre 50 e 99% e intervalo entre 10 e 3.600 segundos.</p>}
  <div className="vi-region-actions"><button type="button" onClick={()=>{setConfidence(85);setVotes(2);setCooldown(60)}}>Restaurar padrões</button><button type="button" onClick={onClose}>Cancelar</button><button type="button" disabled={!valid||saving} onClick={()=>onSave({minConfidence:confidence/100,votes,cooldownSeconds:cooldown})}>Salvar ajustes</button></div>
 </section>
}
