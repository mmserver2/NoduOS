// Match only IDs generated for people in the current, already-authorized scope.
export function resolveIntelbrasEventNames(events,people,personId) {
 const names=new Map();
 for(const person of people){
  if(typeof person.external_reference==='string'&&person.external_reference&&person.name)
   names.set(personId(person.external_reference),person.name);
 }
 return events.map(event=>{
  const name=event.source==='intelbras'&&event.device_user_id?names.get(event.device_user_id):null;
  return name?{...event,person_name:name}:event;
 });
}
