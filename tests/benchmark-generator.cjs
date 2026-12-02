const {demo}=require('./fixture.cjs');
// Cenários sintéticos, sementes fixas. Mede o núcleo sem modificar sua política de busca.
const C=require('../dist/core'),{performance}=require('node:perf_hooks'),fs=require('node:fs');
const all=()=>Array(30).fill(1);
function scenario(n,per,restricted){
 const d=C.empty('2027.1');
 for(let i=0;i<n+2;i++){d.rooms.push({id:'r'+i,name:'Sala '+i,available:all()});d.teachers.push({id:'t'+i,name:'Professor '+i,available:all()});}
 for(let i=0;i<n;i++){
  d.cohorts.push({id:'c'+i,name:'Turma '+i,stage:i+1,room:'r'+i});
  for(let j=0;j<per;j++){
   const k=i*per+j,id='s'+k;
   d.subjects.push({id,name:'Disciplina '+k});
   const o={id:'o'+k,subject:id,teacher:'t'+((i+j)%(n+2)),cohort:'c'+i,period:'2027.1',load:j%3===0?4:2};
   if(j===0&&i%2===0){o.practiceLoad=4;o.splitPractice=true;o.practiceRoom='r'+n;}
   d.offers.push(o);
  }
 }
 if(restricted)for(let i=0;i<d.teachers.length;i++)d.teachers[i].available=all().map((v,k)=>((k+i*3)%7===0?0:1));
 for(let i=0;i<n;i++)d.graduates.push({id:'g'+i,name:'Formando '+i,period:'2027.1',active:true,subjects:[0,1,2].map(j=>'s'+(((i+j)%n)*per+(j%per)))});
 return d;
}
const simple=demo(),medium=scenario(4,5,false),complex=scenario(8,7,true),impossible=demo();
impossible.teachers[0].available=Array(30).fill(0);
function measures(d,p){
 const q=C.quality(d,p),byOffer=new Map(d.offers.map(o=>[o.id,o]));
 let teacherGaps=0,transitions=0;
 for(const t of d.teachers)for(const a of [false,true])for(let day=0;day<5;day++){
  const slots=new Set(p.lessons.filter(l=>l.day===day&&byOffer.get(l.offer)?.teacher===t.id&&C.isAfternoon(byOffer.get(l.offer))===a).flatMap(l=>Array.from({length:l.length},(_,i)=>l.slot+i)));
  if(slots.size)teacherGaps+=Math.max(...slots)-Math.min(...slots)+1-slots.size;
 }
 for(const c of d.cohorts)for(let day=0;day<5;day++){
  const rooms=Array.from({length:6},(_,i)=>new Set(p.lessons.filter(l=>l.day===day&&byOffer.get(l.offer)?.cohort===c.id&&l.slot<=i&&l.slot+l.length>i).map(l=>l.room)));
  for(let i=1;i<6;i++)if(rooms[i-1].size&&rooms[i].size&&![...rooms[i]].some(r=>rooms[i-1].has(r)))transitions++;
 }
 return {...q,teacherGaps,transitions,hard:C.hardIssues(d,p.lessons).length,incomplete:C.completeness(d,p).length};
}
const results=[];
for(const [name,d] of [['simples',simple],['intermediário',medium],['complexo',complex],['impossível',impossible]]){
 const samples=[],unique=new Set(),semantic=new Set();
 for(let i=0;i<6;i++){
  const seed=42+i*7919,t=performance.now();
  try{
   const p=C.generate(d,'2027.1',undefined,seed),ms=performance.now()-t,q=measures(d,p);
   unique.add(C.signature(p));
   semantic.add(p.lessons.flatMap(l=>Array.from({length:l.length},(_,k)=>[l.offer,l.day,l.slot+k,l.room,C.lessonKind(l)].join(':'))).sort().join('|'));
   samples.push({seed,ms:Math.round(ms*100)/100,...q});
  }catch(e){samples.push({seed,ms:Math.round((performance.now()-t)*100)/100,error:e.message});}
 }
 const ok=samples.filter(x=>!x.error),avg=k=>ok.length?Math.round(ok.reduce((s,x)=>s+x[k],0)/ok.length*100)/100:null;
 const summary={name,offers:d.offers.length,teachers:d.teachers.length,cohorts:d.cohorts.length,success:ok.length,attempts:samples.length,meanMs:Math.round(samples.reduce((s,x)=>s+x.ms,0)/samples.length*100)/100,maxMs:Math.max(...samples.map(x=>x.ms)),unique:unique.size,semantic:semantic.size,attended:avg('attended'),total:d.graduates.length,fulfilled:avg('fulfilled'),gaps:avg('gaps'),teacherGaps:avg('teacherGaps'),roomChanges:avg('roomChanges'),transitions:avg('transitions'),hard:ok.reduce((s,x)=>s+x.hard,0),incomplete:ok.reduce((s,x)=>s+x.incomplete,0),errors:[...new Set(samples.filter(x=>x.error).map(x=>x.error))]};
 results.push({summary,samples});console.log('BENCH '+JSON.stringify(summary));
 if(ok.some(x=>x.hard||x.incomplete))process.exitCode=1;
}
fs.mkdirSync('visual-check',{recursive:true});fs.writeFileSync('visual-check/benchmark.json',JSON.stringify(results,null,2));
