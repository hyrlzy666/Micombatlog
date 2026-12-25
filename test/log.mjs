const gear=id=>Array.from({length:19},(_,i)=>i===15?'('+id+',70,(123,0,0),(),())':i===1?'(18205,68,(),(),())':'(0,0,(),(),())').join(',')
function pull(t,id,k){
 const stamp='12/24/2026 21:'+t+':'
 return [
  stamp+'00.123+8  ENCOUNTER_START,1084,"奥妮克希亚",9,20',
  stamp+'00.125+8  COMBATANT_INFO,Player-111-ABC,0,0,0,(),(),[],['+gear(id)+'],[]',
  stamp+'00.999+8  SPELL_DAMAGE,Player-111-ABC,"测试甲-一区",0x0,0x0',
  stamp+'55.000+8  ENCOUNTER_END,1084,"奥妮克希亚",9,20,'+k
 ].join('\n')
}
export const sample=pull('20',17075,0)+'\n'+pull('35',17068,1)
