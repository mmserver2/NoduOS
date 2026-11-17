import {AppIcon} from './AppIcon.js';
import './resident-home.css';

type Feature = {id:string; title:string; description:string; icon:string; onOpen:()=>void};
type Props = {name:string; building:string; unit?:string|null; logo?:string|null; features:Feature[]; onAccount:()=>void};

// Only capabilities confirmed by the caller are rendered. The card never
// infers access rights or payment status from an empty response.
export function ResidentHome({name,building,unit,logo,features,onAccount}:Props){
 const firstName=name.trim().split(/\s+/)[0]||'morador';
 const initials=name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
 return <div className="resident-home-light">
  <section className="resident-home-top">
   <div className="resident-home-brand"><span className="resident-home-mark">{logo?<img src={logo} alt=""/>:<AppIcon name="spaces" size={20}/>}</span><span><small>MEU ESPAÇO</small><strong>{building}</strong></span><button className="resident-home-avatar" onClick={onAccount} aria-label="Abrir meu perfil">{initials}</button></div>
   <div className="resident-home-greeting"><span>Que bom ter você aqui</span><h2>Olá, {firstName}.</h2><p>Tudo o que você precisa para o seu dia a dia, em um só lugar.</p></div>
   <div className="resident-home-place"><span className="resident-home-place-icon"><AppIcon name="spaces" size={23}/></span><span><small>SEU ESPAÇO</small><strong>{unit||building}</strong>{unit&&<span>{building}</span>}</span><AppIcon name="check" size={19}/></div>
  </section>
  <section className="resident-home-content"><div className="resident-home-heading"><div><small>PRATICIDADE NO DIA A DIA</small><h2>O que você precisa?</h2></div></div>
   <div className="resident-home-features">{features.filter(feature=>feature.id==='openings'||feature.id==='visits').map(feature=><button className="resident-home-feature" key={feature.id} onClick={feature.onOpen}><span className="resident-home-feature-icon"><AppIcon name={feature.icon} size={22}/></span><span className="resident-home-feature-copy"><strong>{feature.title}</strong><small>{feature.description}</small></span><AppIcon name="arrow" size={18}/></button>)}
    <section className="resident-home-board" aria-label="Mural do condomínio"><div className="resident-home-board-heading"><span className="resident-home-feature-icon"><AppIcon name="notices" size={22}/></span><div><strong>Mural do condomínio</strong><small>Últimos comunicados</small></div></div><p>Os comunicados aparecerão aqui quando o mural estiver disponível.</p></section>
   </div><p className="resident-home-note"><AppIcon name="access" size={15}/> Suas informações são pessoais e protegidas.</p>
  </section>
 </div>;
}
