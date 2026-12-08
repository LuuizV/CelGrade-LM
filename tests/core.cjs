const {demo}=require('./fixture.cjs');
const {test}=require('node:test');const assert=require('node:assert/strict');const C=require('../dist/core');
test('generate exact workloads, valid resources and distinct schedules',()=>{const d=demo();const a=C.generate(d,'2027.1',undefined,12),b=C.generate(d,'2027.1',undefined,44);assert.deepEqual(C.hardIssues(d,a.lessons),[]);assert.deepEqual(C.completeness(d,a),[]);assert.notEqual(C.signature(a),C.signature(b));});
test('locked lessons preserved and periods isolated',()=>{const d=demo();d.periods.push('2027.2');const a=C.generate(d,'2027.1',undefined,7);a.lessons[0].locked=true;const b=C.generate(d,'2027.1',a,98);assert.deepEqual(b.lessons.find(l=>l.id===a.lessons[0].id),a.lessons[0]);assert.throws(()=>C.generate(d,'2027.2',undefined,2));});
test('red blocked move does not mutate original',()=>{const d=demo(),p=C.generate(d,'2027.1',undefined,7);p.lessons[0].locked=true;const before=JSON.stringify(p);const r=C.move(d,p,p.lessons[0].id,0,0,'r1');assert(r.red.length);assert.equal(JSON.stringify(p),before);});
test('yellow student conflict and alternate offering selection',()=>{const d=demo();d.offers.forEach(o=>o.load=2);let p={id:'p',name:'Test',period:'2027.1',created:'',lessons:[{id:'l1',offer:'o2',day:0,slot:0,length:2,room:'r1',locked:false},{id:'l2',offer:'o3',day:1,slot:0,length:2,room:'r2',locked:false}]};assert(C.graduateReport(d,p)[0].ok);const r=C.move(d,p,'l2',0,0,'r2');assert.equal(r.red.length,0);assert.equal(r.yellow.length,1);d.offers.push({...d.offers[1],id:'o4',cohort:'c2'});r.plan.lessons.push({id:'l3',offer:'o4',day:2,slot:0,length:2,room:'r1',locked:false});assert(C.graduateReport(d,r.plan)[0].ok);});
test('both directions of swap checked',()=>{const d=demo();d.offers.forEach(o=>o.load=2);const p={id:'p',name:'Test',period:'2027.1',created:'',lessons:[{id:'a',offer:'o1',day:0,slot:0,length:2,room:'r1',locked:false},{id:'b',offer:'o2',day:1,slot:0,length:2,room:'r1',locked:false}]};d.teachers[1].available[0]=0;assert(C.move(d,p,'a',1,0,'r1').red.some(s=>s.includes('não está marcado como disponível')));});
test('invalid references and impossible availability',()=>{let d=demo();d.offers[0].teacher='missing';assert.throws(()=>C.validate(d));d=demo();d.teachers[0].available.fill(0);assert.throws(()=>C.generate(d,'2027.1',undefined,1));});
test('SQLite persistence and backup round trip',()=>{const {DatabaseSync}=require('node:sqlite');const fs=require('node:fs'),os=require('node:os'),path=require('node:path');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'celgrade-'));const file=path.join(dir,'test.sqlite');let sql=new DatabaseSync(file);sql.exec('CREATE TABLE state(data TEXT)');const d=demo();d.plans.push(C.generate(d,'2027.1',undefined,9));sql.prepare('INSERT INTO state VALUES(?)').run(JSON.stringify(d));sql.close();sql=new DatabaseSync(file);const result=JSON.parse(sql.prepare('SELECT data FROM state').get().data);C.validate(result);assert.deepEqual(result,d);sql.close();});

test('0.8.4: erros de oferta identificam campo e disciplina',()=>{
 const d=demo();d.offers[0].teacher='missing';
 assert.throws(()=>C.validate(d),e=>/professor selecionado não está cadastrado/.test(e.message)&&/Algoritmos/.test(e.message));
});
test('0.8.4: cargas de turma listam disciplinas e excesso',()=>{
 const d=demo();d.offers[0].load=30;
 assert.throws(()=>C.validate(d),e=>/Computação A/.test(e.message)&&/34 aulas/.test(e.message)&&/limite é 30/.test(e.message));
});
test('0.8.4: disponibilidade identifica dia e intervalo',()=>{
 const d=demo();d.rooms[0].available[8]=3;
 assert.throws(()=>C.validate(d),e=>/Sala 101/.test(e.message));
});
test('0.8.4: formando aponta disciplina ausente',()=>{
 const d=demo();d.graduates[0].subjects=['unknown'];
 assert.throws(()=>C.validate(d),e=>/João/.test(e.message)&&/disciplina unknown não está cadastrada/.test(e.message));
});
test('0.8.4: aula inválida indica grade, disciplina e campo',()=>{
 const d=demo();d.plans=[{id:'p',name:'Minha Grade',period:'2027.1',created:'',lessons:[{id:'a',offer:'o1',day:1,slot:2,length:2,room:'inexistente',locked:false}]}];
 assert.throws(()=>C.validate(d),e=>/Minha Grade/.test(e.message)&&/Algoritmos/.test(e.message)&&/sala selecionada não está cadastrada/.test(e.message));
});

test('0.8.5: pendências nomeiam as disciplinas realmente sobrepostas',()=>{
 const d=demo();d.offers.forEach(o=>o.load=2);
 const p={id:'p',name:'Teste',period:'2027.1',created:'',lessons:[
   {id:'a',offer:'o2',day:0,slot:0,length:2,room:'r1',locked:false},
   {id:'b',offer:'o3',day:0,slot:0,length:2,room:'r2',locked:false}
 ]};
 const report=C.graduateReport(d,p)[0];
 assert(!report.ok);
 assert(report.reasons.some(x=>x.includes('Banco de Dados')&&x.includes('Cálculo I')&&x.includes('coincide')));
 assert(!report.reasons.some(x=>/encaixe|combinação encontrada|Como resolver|\d{2}:\d{2}/.test(x)));
});
test('0.8.5: pendência mostra todas as disciplinas com choque real',()=>{
 const d=demo();d.offers[0].load=2;d.offers[1].load=2;d.offers[2].load=4;
 d.graduates[0].subjects=['s1','s2','s3'];
 const p={id:'p',name:'Teste',period:'2027.1',created:'',lessons:[
   {id:'a',offer:'o1',day:0,slot:0,length:2,room:'r1',locked:false},
   {id:'b',offer:'o2',day:0,slot:2,length:2,room:'r1',locked:false},
   {id:'c',offer:'o3',day:0,slot:0,length:2,room:'r2',locked:false},
   {id:'d',offer:'o3',day:0,slot:2,length:2,room:'r2',locked:false}
 ]};
 const report=C.graduateReport(d,p)[0];
 assert(report.reasons.some(x=>x.includes('Banco de Dados')&&x.includes('Algoritmos')&&x.includes('Cálculo I')));
});

test('0.9.0: nome da alternativa inclui periodo e horario sem segundos',()=>{
  const d=demo(), p=C.generate(d,'2027.1',undefined,8);
  assert.match(p.name,/^Alternativa 2027\.1 - \d{2}:\d{2}$/);
  assert(!/\d{2}:\d{2}:\d{2}/.test(p.name));
});
test('0.9.0: avisos explicam causa da indisponibilidade ou ocupação',()=>{
  const d=demo();d.offers.forEach(o=>o.load=2);
  d.rooms[0].available[0]=0;
  const a={id:'a',offer:'o1',day:0,slot:0,length:2,room:'r1',locked:false};
  const b={id:'b',offer:'o2',day:0,slot:0,length:2,room:'r1',locked:false};
  const issues=C.hardIssues(d,[a,b]);
  assert(issues.some(s=>s.includes('não está marcada como disponível')&&s.includes('Algoritmos')));
  assert(issues.some(s=>s.includes('já está ocupada por')&&s.includes('Algoritmos')&&s.includes('Cálculo I')));
});

test('nomes de salas nunca são interpretados como localização nem alterados',()=>{
 const d=demo();d.rooms[0].name='Sala 06 - Setor Arbitrário';
 const before=structuredClone(d);
 assert.equal(C.roomLabel(d.rooms[0]),d.rooms[0].name);
 C.validate(d);assert.deepEqual(d,before);
});

test('0.9.4: janelas calculadas por turma e demanda dos formandos',()=>{
 const d=demo();d.offers.forEach(o=>o.load=2);
 const p={id:'p',period:'2027.1',created:'',name:'Teste',lessons:[
  {id:'a',offer:'o1',day:0,slot:0,length:2,room:'r1',locked:false},
  {id:'b',offer:'o2',day:0,slot:3,length:2,room:'r1',locked:false}
 ]};
 assert.deepEqual(C.cohortGaps(d,p).map(x=>x.slot),[2]);
 const count=C.graduateDemand(d,'2027.1');assert(Array.isArray(count));
 assert(count.every(x=>x.count>=1));
});


test('práticas: ofertas legadas mantêm carga normal; carga por tipo é verificada',()=>{
 const d=demo(),o=d.offers[0];assert.deepEqual(C.offerLoads(o),{normal:4,practice:0});
 o.practiceLoad=2;const p={id:'p',period:o.period,lessons:[{id:'l',offer:o.id,day:0,slot:0,length:2,room:'r1',locked:false},{id:'l2',offer:o.id,day:1,slot:0,length:2,room:'r1',locked:false}]};
 assert(C.completeness(d,p).some(x=>x.includes('práticas')));
 assert(C.completeness(d,p).some(x=>x.includes('normais')));
});
test('práticas: duas metades podem compartilhar horários, terceira e teoria não',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);
 for(const o of d.offers){o.practiceLoad=4;o.splitPractice=true;}
 const a={id:'a',offer:'o1',day:2,slot:2,length:2,room:'r1',locked:false,kind:'practice',practiceSession:1};
 const b={...a,id:'b',offer:'o2',room:'r2'};
 assert.deepEqual(C.hardIssues(d,[a,b]),[]);
 assert(C.hardIssues(d,[a,{...b,kind:'normal'}]).some(x=>x.includes('Choque na turma')));
 assert(C.hardIssues(d,[a,b,{...b,id:'c'}]).some(x=>x.includes('mais de duas')));
 assert(C.hardIssues(d,[a,{...b,room:'r1'}]).some(x=>x.includes('sala')));
});
test('práticas: gerador aceita exemplo de quarta-feira com quatro períodos para cada professor',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);
 for(let i=0;i<2;i++){const o=d.offers[i];o.practiceLoad=4;o.splitPractice=true;o.practiceRoom=d.rooms[i].id;d.teachers[i].available=Array.from({length:30},(_,k)=>k>=14&&k<=17?1:0);}
 const p=C.generate(d,'2027.1',undefined,12);
 assert.deepEqual(C.hardIssues(d,p.lessons),[]);
 assert.deepEqual(C.completeness(d,p),[]);
 assert.equal(p.lessons.length,4);assert(p.lessons.every(l=>l.kind==='practice'&&l.day===2));
});

test('práticas: formandos escolhem sessões alternadas e casos ambíguos exigem revisão',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);d.graduates[0].subjects=['s1','s2'];
 for(const o of d.offers){o.practiceLoad=4;o.splitPractice=true;}
 const lessons=[];for(let j=0;j<2;j++)for(let i=0;i<2;i++)lessons.push({id:'l'+j+i,offer:d.offers[j].id,day:2,slot:2+i*2,length:2,room:d.rooms[j].id,locked:false,kind:'practice'});
 const p={id:'p',period:'2027.1',lessons};
 const report=C.graduateReport(d,p)[0];assert(report.ok);assert.equal(report.lessonIds.length,2);
 assert.deepEqual(C.cohortGaps(d,p),[]);
 p.lessons=lessons.flatMap(l=>[{...l,length:1},{...l,id:l.id+'b',slot:l.slot+1,length:1}]);
 assert(C.graduateReport(d,p)[0].limited);
});
test('práticas: blocos separados, cadeados e alteração de sala',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);
 for(let i=0;i<2;i++){const o=d.offers[i];o.practiceLoad=4;o.splitPractice=true;o.practiceRoom=d.rooms[i].id;d.teachers[i].available=Array.from({length:30},(_,k)=>[2,3,4,5].includes(k-i*6)?1:0);}
 const p=C.generate(d,'2027.1',undefined,9);assert.deepEqual(C.hardIssues(d,p.lessons),[]);assert.deepEqual(C.completeness(d,p),[]);
 assert.equal(new Set(p.lessons.map(l=>l.day)).size,2);
 const l=p.lessons[0];l.locked=true;
 assert.deepEqual(C.generate(d,'2027.1',p,2).lessons.find(x=>x.id===l.id),l);
 assert(C.changeRoom(d,p,l.id,l.room).red.length);
 l.locked=false;
 const other=d.rooms.find(r=>r.id!==l.room);
 other.available[l.day*6+l.slot]=0;
 assert(C.changeRoom(d,p,l.id,other.id).red.length);
});
test('práticas: backup e recuperação preservam dados antigos e cadeados',()=>{
 const {Store}=require('../dist/storage'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'celgrade-pratica-')),store=new Store(path.join(dir,'db.sqlite'));
 try {const d=demo();d.plans=[C.generate(d,'2027.1',undefined,3)];d.plans[0].lessons[0].locked=true;const old=store.save(d);
 const backup=JSON.parse(JSON.stringify(old));C.validate(backup);
 const changed=structuredClone(old);changed.offers[0].practiceLoad=2;store.save(changed);
 const restored=store.restore(store.history()[0].id,store.read().revision);
 assert.deepEqual(restored.plans,backup.plans);assert.deepEqual(restored.offers,backup.offers);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('práticas: sessões de 100 minutos ocupam blocos diferentes',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);d.graduates[0].subjects=['s1','s2'];
 for(let i=0;i<2;i++){
  const o=d.offers[i];o.load=4;o.practiceLoad=4;o.splitPractice=true;o.practiceRoom=d.rooms[i].id;
  d.teachers[i].available=Array.from({length:30},(_,k)=>[2,3,4,5].includes(k)?1:0);
 }
 const p=C.generate(d,'2027.1',undefined,5);
 assert.deepEqual(C.hardIssues(d,p.lessons),[]);assert.deepEqual(C.completeness(d,p),[]);
 for(const o of d.offers)for(const id of [1,2])assert.equal(p.lessons.filter(l=>l.offer===o.id&&l.practiceSession===id).reduce((n,l)=>n+l.length,0),2);
 const report=C.graduateReport(d,p)[0];
 assert(!report.limited);
});

test('práticas: conflitos por período para três disciplinas distintas, turma inteira e professor repetido',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);
 d.rooms.push({id:'r3',name:'Laboratório C',available:Array(30).fill(1)});
 d.teachers.push({id:'t3',name:'Professor C',available:Array(30).fill(1)});
 d.offers.push({id:'o4',subject:'s3',teacher:'t3',cohort:'c1',period:'2027.1',load:4});
 for(const o of d.offers){o.practiceLoad=o.load;o.splitPractice=true;}
 const a={id:'a',offer:'o1',day:2,slot:2,length:2,room:'r1',kind:'practice',locked:false,practiceSession:1};
 const b={...a,id:'b',offer:'o2',room:'r2'};
 const third={...b,id:'c',offer:'o4',room:'r3'};
 assert.deepEqual(C.hardIssues(d,[a,b]),[]);
 assert(C.hardIssues(d,[a,b,third]).some(x=>x.includes('mais de duas')));
 d.offers[1].splitPractice=false;assert(C.hardIssues(d,[a,b]).some(x=>x.includes('Choque na turma')));
 d.offers[1].splitPractice=true;d.offers[1].teacher='t1';
 assert(C.hardIssues(d,[a,b]).some(x=>x.includes('professor')));
 d.offers[1].teacher='t2';const p={id:'p',period:'2027.1',lessons:[a,{...b,day:1,slot:2,length:2}]};
 assert.equal(C.move(d,p,'b',2,2,'r2').red.length,0);
 assert(C.move(d,p,'b',2,2,'r1').red.some(x=>x.includes('sala')));
});

test('a geração rejeita carga normal ímpar, prática integral ímpar e cadeado avulso',()=>{
 const d=demo(),period=d.periods[0],o=d.offers[0],base=C.generate(d,period,undefined,2);
 o.load=3;
 assert.throws(()=>C.generate(d,period,undefined,2),/3 períodos normais/);
 Object.assign(o,{load:5,practiceLoad:3,splitPractice:false});
 assert.throws(()=>C.generate(d,period,undefined,2),/quantidade par de períodos práticos/);
 Object.assign(o,{load:4,practiceLoad:0,splitPractice:false});
 Object.assign(base.lessons[0],{length:1,locked:true});
 C.validate({...d,plans:[base]});
 assert.throws(()=>C.generate(d,period,base,2),/aula avulsa fixada/);
});

test('P1 e P2 exigem 100 minutos e backups antigos continuam legíveis',()=>{
 const d=demo(),o=d.offers[0],period=d.periods[0];d.offers=[o];d.graduates=[];
 Object.assign(o,{load:2,practiceLoad:2,splitPractice:true});
 C.validate(d);
 const old=structuredClone(d);
 const generated=C.generate(d,period,undefined,2);
 assert.deepEqual(generated.lessons.map(l=>l.length),[2,2]);
 assert.deepEqual(C.completeness(d,generated),[]);
 assert.deepEqual(d,old);
 Object.assign(o,{load:4,practiceLoad:4});
 const p=C.generate(d,period,undefined,2);
 assert.deepEqual(p.lessons.map(l=>l.length),[2,2]);
 assert.equal(new Set(p.lessons.map(l=>[l.day,C.practiceBlock(l)].join(':'))).size,2);
 const sameBlock=[{...p.lessons[0],day:0,slot:0},{...p.lessons[1],day:0,slot:0}];
 assert(C.hardIssues(d,sameBlock).some(x=>x.includes('blocos duplos diferentes')));
 assert(C.move(d,p,p.lessons[1].id,p.lessons[0].day,p.lessons[0].slot,p.lessons[1].room).red.length);
});

test('rodízio usa P1 com P1 e P2 com P2 e preserva o cadeado',()=>{
 const d=demo(); d.offers=d.offers.slice(0,2);
 for(const [i,o] of d.offers.entries()){
   Object.assign(o,{practiceLoad:4,load:4,splitPractice:true,practiceRoom:d.rooms[i].id,rotationPartner:d.offers[1-i].id});
   d.teachers.find(t=>t.id===o.teacher).available=Array.from({length:30},(_,s)=>Number(s<4));
 }
 const p=C.generate(d,d.periods[0],undefined,12);
 const sections=[0,2].map(slot=>p.lessons.filter(l=>l.slot===slot).map(l=>l.practiceSession));
 assert(sections.every(ids=>ids.length===2&&ids[0]===ids[1]));
 assert.notEqual(sections[0][0],sections[1][0]);
 p.lessons[0].locked=true;
 const q=C.generate(d,d.periods[0],p,35);
 assert.deepEqual(q.lessons.find(l=>l.locked),p.lessons[0]);
 const wrong=[p.lessons[0],{...p.lessons.find(l=>l.offer!==p.lessons[0].offer&&l.slot===p.lessons[0].slot),
   locked:true,practiceSession:p.lessons[0].practiceSession===1?2:1}];
 assert.throws(()=>C.generate(d,d.periods[0],{...p,lessons:wrong},12),/blocos duplos diferentes/);
});
test('excluir uma sala preserva ofertas e outras alternativas e permite restaurar a base',()=>{
 const d=demo(),p=C.generate(d,d.periods[0],undefined,51);
 const room=p.lessons[0].room;
 d.offers[0].room=room; d.cohorts[0].room=room;
 d.plans=[p,{...p,id:'preservada',lessons:[]}];
 const before=structuredClone(d);
 const {next,impact}=C.previewDeletion(d,'rooms',room);
 assert.deepEqual(d,before); C.validate(next);
 assert.deepEqual(next.plans.map(p=>p.id),['preservada']);
 assert.equal(next.offers[0].room,null); assert.equal(next.cohorts[0].room,'');
 assert(impact.some(i=>i.includes(p.name)));
});

test('pendências docentes consideram duplas completas, turno e ambos os professores',()=>{
 const d=demo(), t=d.teachers[0],o=d.offers[0],period=o.period;
 d.offers=[o]; o.load=8; o.secondTeacher=d.teachers[1].id;
 t.available=Array.from({length:30},(_,i)=>Number([0,1,2,3,4,5,6,8].includes(i)));
 d.teachers[1].available.fill(0);
 const read=()=>C.semesterTeacherIssues(d,period);
 assert.equal(read().length,2);assert.match(read()[0].reasons[0],/Déficit: 1/);
 assert.equal(read()[1].teacher,d.teachers[1].id);assert.match(read()[1].reasons[0],/Déficit: 4/);
 d.teachers[1].available.fill(1);
 assert.deepEqual(C.semesterTeacherIssues(d,'2028.1'),[]);
 t.available[7]=1;assert.deepEqual(read(),[]);
 o.practiceAfternoon=true;o.load=12;o.practiceLoad=4;o.splitPractice=true;
 t.afternoonAvailable=Array(30).fill(0);t.afternoonAvailable[0]=t.afternoonAvailable[1]=1;
 assert.equal(read()[0].afternoon,true);assert.match(read()[0].reasons[0],/Déficit: 1/);
 t.available[7]=0;assert.equal(read().length,2);
 t.available[7]=1;t.afternoonAvailable[2]=t.afternoonAvailable[3]=1;
 assert.deepEqual(read(),[]);
});

test('rodízio obrigatório não aceita dias distintos, práticas independentes continuam possíveis',()=>{
 const d=demo(),period=d.periods[0];d.offers=d.offers.slice(0,2);d.graduates=[];
 for(const [i,o] of d.offers.entries()){
   Object.assign(o,{load:4,practiceLoad:4,splitPractice:true,practiceRoom:d.rooms[i].id,rotationPartner:d.offers[1-i].id});
   d.teachers[i].available=Array.from({length:30},(_,s)=>Number(s>=i*6&&s<i*6+4));
 }
 assert.throws(()=>C.generate(d,period,undefined,10),/Não existe grade viável|Limite de busca/);
 for(const o of d.offers)delete o.rotationPartner;
 assert.equal(C.generate(d,period,undefined,10).lessons.length,4);
});
test('mover isoladamente uma sessão do rodízio acusa quebra; exclusão desvincula parceira',()=>{
 const d=demo();d.offers=d.offers.slice(0,2);d.graduates=[];
 for(const [i,o] of d.offers.entries())Object.assign(o,{load:4,practiceLoad:4,splitPractice:true,practiceRoom:d.rooms[i].id,rotationPartner:d.offers[1-i].id});
 const p=C.generate(d,d.periods[0],undefined,8),l=p.lessons[0];
 assert.deepEqual(C.hardIssues(d,p.lessons),[]);
 assert(C.move(d,p,l.id,(l.day+1)%5,l.slot,l.room).red.some(s=>s.includes('Rodízio')));
 const next=C.previewDeletion(d,'offers',d.offers[0].id).next;
 assert.equal(next.offers[0].rotationPartner,undefined);
 C.validate(next);
});

test('compatibilidade: cargas antigas e atuais têm a mesma geração efetiva sem regravar',()=>{
 const d=demo(),o=d.offers[0];d.offers=[o];d.graduates=[];
 Object.assign(o,{load:4,practiceLoad:2,splitPractice:true});
 const before=structuredClone(d),a=C.generate(d,d.periods[0],undefined,23);
 assert.deepEqual(C.offerLoads(o),{normal:2,practice:4});assert.deepEqual(C.completeness(d,a),[]);
 assert.deepEqual(d,before);
 const current=structuredClone(d);Object.assign(current.offers[0],{load:6,practiceLoad:4});
 const b=C.generate(current,current.periods[0],undefined,23);
 assert.equal(C.signature(a),C.signature(b));
 assert.deepEqual(C.hardIssues(d,a.lessons),[]);
 const renamed=structuredClone(d),ids=new Map();
 for(const k of ['rooms','teachers','subjects','cohorts','offers','graduates'])for(const [i,r] of renamed[k].entries()){ids.set(r.id,k+'-arbitrario-'+i);r.id=ids.get(r.id);if('name' in r)r.name='Nome arbitrário '+k+' '+i;}
 for(const c of renamed.cohorts)c.room=ids.get(c.room)||c.room;
 for(const r of renamed.offers)for(const k of ['subject','teacher','cohort','room','practiceRoom','rotationPartner'])if(ids.has(r[k]))r[k]=ids.get(r[k]);
 const p=C.generate(renamed,renamed.periods[0],undefined,23);
 assert.deepEqual(C.completeness(renamed,p),[]);assert.deepEqual(C.hardIssues(renamed,p.lessons),[]);
 assert.deepEqual(C.quality(d,a),C.quality(renamed,p));
});
test('período inicial segue a data e não instala dados demonstrativos',()=>{
 const d=C.empty();const now=new Date();assert.deepEqual(d.periods,[now.getFullYear()+'.'+(now.getMonth()<6?'1':'2')]);
 assert.equal(d.offers.length+d.rooms.length+d.teachers.length+d.subjects.length+d.plans.length,0);
 assert.equal(C.demo,undefined);
});

test('todas as teóricas precedem a prática e um cadeado incompatível indica a oferta', () => {
 const d=demo(), o=d.offers[0];
 d.offers=[o]; d.graduates=[];
 Object.assign(o,{load:6,practiceLoad:2,practiceAfternoon:true,room:'r1',practiceRoom:'r2'});
 d.teachers[0].available=Array.from({length:30},(_,i)=>Number(i<2||(i>=6&&i<8)));
 d.teachers[0].afternoonAvailable=Array.from({length:30},(_,i)=>Number(i>=6&&i<8));
 const p=C.generate(d,d.periods[0],undefined,1);
 assert.deepEqual(p.lessons.map(l=>l.day).sort(),[0,1,1]);
 assert.deepEqual(C.hardIssues(d,p.lessons),[]);
 const theory=p.lessons.find(l=>C.lessonKind(l)==='normal'&&l.day===0);
 d.teachers[0].available.fill(1);
 assert(C.move(d,p,theory.id,2,0,'r1').red.some(x=>x.includes('teóricas')));
 const fixed={...p,lessons:p.lessons.map(l=>l.id===theory.id?{...l,day:2,locked:true}:{...l,locked:true})};
 assert.throws(()=>C.generate(d,d.periods[0],fixed,2),/teóricas/);
});

test('movimento conjunto preserva a distância e inclui a oferta parceira do rodízio', () => {
 const d=demo(); d.offers=d.offers.slice(0,2); d.graduates=[];
 for(const [i,o] of d.offers.entries())Object.assign(o,{load:4,practiceLoad:4,splitPractice:true,
  practiceRoom:d.rooms[i].id,rotationPartner:d.offers[1-i].id});
 const p=C.generate(d,d.periods[0],undefined,12);
 const source=p.lessons.find(l=>l.offer==='o1'&&l.practiceSession===1);
 const day=(source.day+1)%5;
 const moved=C.movePractices(d,p,source.id,day,source.slot);
 assert.deepEqual(moved.red,[]);
 assert(moved.plan.lessons.every(l=>l.day===day));
 assert.deepEqual(moved.plan.lessons.map(l=>[l.slot,l.room]), p.lessons.map(l=>[l.slot,l.room]));
 const second=p.lessons.find(l=>l.offer==='o2'&&l.practiceSession===2);
 second.locked=true;
 assert(C.movePractices(d,p,source.id,day,source.slot).red.some(x=>x.includes('Destrave')));
 second.locked=false;
 d.rooms.find(r=>r.id===second.room).available[day*6+second.slot]=0;
 assert(C.movePractices(d,p,source.id,day,source.slot).red.some(x=>x.includes('sala')));
 assert(p.lessons.every(l=>l.day===source.day));
});

test('teóricas da mesma oferta exigem dias distintos; práticas preservadas', () => {
 const d=demo(), o=d.offers[0]; d.offers=[o]; d.graduates=[];
 d.teachers[0].available=Array.from({length:30},(_,i)=>Number(i<6));
 assert.throws(()=>C.generate(d,d.periods[0],undefined,1),/Não existe grade viável/);
 d.teachers[0].available[6]=d.teachers[0].available[7]=1;
 const p=C.generate(d,d.periods[0],undefined,1);
 assert.equal(new Set(p.lessons.map(l=>l.day)).size,2);
 const a=p.lessons[0], b=p.lessons[1];
 const sameDay={...b,day:a.day,slot:(a.slot+2)%6};
 assert(C.hardIssues(d,[a,sameDay]).some(x=>x.includes('dias diferentes')));
 assert(C.move(d,p,b.id,a.day,(a.slot+2)%6,'r1').red.some(x=>x.includes('dias diferentes')));
 assert.throws(()=>C.generate(d,d.periods[0],{...p,lessons:[{...a,locked:true},{...sameDay,locked:true}]},1),/dias diferentes/);
 Object.assign(o,{practiceLoad:4, practiceAfternoon:true,practiceRoom:'r1'});
 d.teachers[0].afternoonAvailable=Array.from({length:30},(_,i)=>Number(i<4));
 const practice=C.generate(d,d.periods[0],undefined,1);
 assert.deepEqual(practice.lessons.map(l=>l.slot).sort(),[0,2]);
 assert.equal(C.quality(d,practice).consecutiveTheory,0);
});

test('professores duplos: disponibilidade comum, choque e cadeados',()=>{
 const d=demo(),o=d.offers[0],other=d.offers[2];
 d.offers=[o,other];d.graduates=[];o.load=2;other.load=2;o.secondTeacher='t2';other.teacher='t2';
 d.teachers[1].available=Array.from({length:30},(_,i)=>Number(i===6||i===7||i===12||i===13));
 const p=C.generate(d,o.period,undefined,8);
 assert.deepEqual(C.hardIssues(d,p.lessons),[]);
 assert(p.lessons.every(l=>[1,2].includes(l.day)&&l.slot===0));
 const a=p.lessons.find(l=>l.offer===o.id),b=p.lessons.find(l=>l.offer===other.id);
 assert.notEqual(a.day,b.day);
 assert(C.hardIssues(d,[a,{...b,day:a.day}]).some(x=>x.includes('Carlos Santos')&&x.includes('já está dando aula')));
 assert(C.move(d,p,b.id,a.day,a.slot,'r2').red.some(x=>x.includes('Carlos Santos')));
 assert(C.hardIssues(d,[{...a,day:0}]).some(x=>x.includes('Carlos Santos')&&x.includes('disponível')));
 assert.throws(()=>C.generate(d,o.period,{...p,lessons:[{...a,day:0,locked:true}]},1),/Carlos Santos/);
 d.teachers[0].available=Array.from({length:30},(_,i)=>Number(i<2));
 assert.throws(()=>C.generate(d,o.period,undefined,1),/Não existe grade viável/);
});

test('diagnóstico de cadeados identifica oferta, turma, horário e local, sem modificar dados',()=>{
 const d=demo(),o=d.offers[0]; Object.assign(o,{room:'r1',practiceRoom:null,practiceLoad:2});
 const a={id:'a',offer:o.id,day:1,slot:2,length:2,room:'r2',locked:true};
 const b={id:'b',offer:o.id,day:2,slot:4,length:2,room:'r1',kind:'practice',practiceSession:1,locked:true};
 const before=JSON.stringify(d), locks=[a,b],snapshot=JSON.stringify(locks);
 const issues=C.fixedOfferIssues(d,[o],locks);
 assert.equal(issues.length,3);
 assert(issues.some(x=>x.includes(d.subjects[0].name)&&x.includes(d.cohorts[0].name)&&x.includes('Terça-feira')&&x.includes('09:20–11:00')&&x.includes(d.rooms[1].name)&&x.includes(d.rooms[0].name)));
 assert(issues.some(x=>x.includes('Prática P1')&&x.includes('Sem local definido')));
 assert(issues.some(x=>x.includes('prática sem divisão de turma')));
 assert.equal(JSON.stringify(d),before);assert.equal(JSON.stringify(locks),snapshot);
 Object.assign(o,{room:'',practiceRoom:'',splitPractice:true,load:6,practiceLoad:4});
 assert.deepEqual(C.fixedOfferIssues(d,[o],locks),[]);
 const extra={...a,id:'c',day:3};
 assert(C.fixedOfferIssues(d,[o],[a,extra]).some(x=>x.includes('Carga fixada: 4 períodos; carga cadastrada: 2')));
});
