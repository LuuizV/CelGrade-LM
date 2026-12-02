const {demo}=require('./fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),C=require('../dist/core'),{Store}=require('../dist/storage');
const tick=()=>new Promise(r=>setTimeout(r,10));
async function app(configure){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'celgrade-dom-')),store=new Store(path.join(dir,'test.sqlite'));const d=demo();d.offers.forEach(o=>o.load=2);d.plans=[{id:'p',name:'Grade',period:'2027.1',created:'2027-01-01',lessons:[{id:'a',offer:'o1',day:2,slot:0,length:2,room:'r1',locked:false},{id:'b',offer:'o2',day:0,slot:0,length:2,room:'r1',locked:false},{id:'c',offer:'o3',day:1,slot:0,length:2,room:'r2',locked:false}]}];if(configure)configure(d);store.save(d);const dom=new JSDOM(fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8'),{url:'https://celgrade.test',runScripts:'outside-only'});const w=dom.window;w.structuredClone=structuredClone;w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};let decision=true,confirmations=[],pdfs=0,words=[];w.confirm=msg=>{confirmations.push(msg);return decision;};w.desktop={read:async()=>store.read(),save:async(d,r)=>store.save(d,r),history:async()=>store.history(),restoreHistory:async(id,rev)=>store.restore(id,rev),pdf:async()=>{pdfs++;return true;},word:async(...args)=>{words.push(args);return true;},folder:async()=>{},export:async()=>true,import:async()=>null};w.eval(fs.readFileSync(path.join(__dirname,'../web/core.js'),'utf8'));w.eval(fs.readFileSync(path.join(__dirname,'../web/renderer.js'),'utf8'));await tick();w.document.querySelector('#release-history')?.close();await tick();const $=s=>{const el=w.document.querySelector(s);assert(el,'Missing '+s);return el;};return {w,$,store,confirmations,words,get pdfs(){return pdfs;},setDecision(v){decision=v;},async close(){w.close();store.close();fs.rmSync(dir,{recursive:true,force:true});}};}
test('renderer: yellow cancel/accept, red block, context room and undo',async()=>{const a=await app();try{const {w,$,store}=a;assert.equal(w.document.querySelectorAll('.grid').length,2);const before=store.read();$('.lesson[data-lesson="c"]').click();const dest=$('td[data-cohort="c2"][data-day="0"][data-slot="0"]');assert(dest.classList.contains('yellow'));a.setDecision(false);dest.click();await tick();w.document.querySelector('.cel-confirm [data-choice="cancel"]').click();await tick();assert.deepEqual(store.read(),before);a.setDecision(true);$('.lesson[data-lesson="c"]').click();$('td[data-cohort="c2"][data-day="0"][data-slot="0"]').click();await tick();w.document.querySelector('.cel-confirm [data-choice="yes"]').click();await tick();assert.equal(store.read().plans[0].lessons.find(l=>l.id==='c').day,0);assert(!w.document.querySelector('.cel-confirm'));const revision=store.read().revision;$('.lesson[data-lesson="c"]').click();const red=$('td[data-cohort="c2"][data-day="2"][data-slot="0"]');assert(red.classList.contains('red'));red.click();await tick();assert.equal(store.read().revision,revision);assert($('#notice').textContent.includes('bloqueado'));$('[data-undo-cohort="c2"]').click();await tick();assert.equal(store.read().plans[0].lessons.find(l=>l.id==='c').day,1);assert.equal(w.document.querySelector('#move-room'),null);$('.lesson[data-lesson="b"]').dispatchEvent(new w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));$('#room-select').value='r2';$('#room-select').dispatchEvent(new w.Event('change'));$('#room-save').click();await tick();assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').day,0);$('.lesson[data-lesson="b"]').click();$('td[data-cohort="c1"][data-day="3"][data-slot="0"]').click();await tick();assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').room,'r2');}finally{await a.close();}});
test('renderer: actual rename form, editing, recovery and individual notes',async()=>{const a=await app();try{const {$,w,store}=a;$('#rename-plan').click();$('input[name="name"]').value='Alternativa revisada';$('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();assert.equal(store.read().plans[0].name,'Alternativa revisada');$('[data-page="teachers"]').click();$('[data-edit="t1"]').click();$('input[name="name"]').value='Ana Revisada';$('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();assert.equal(store.read().teachers[0].name,'Ana Revisada');$('[data-page="backup"]').click();$('#recovery').click();await tick();$('[data-recover]').click();await tick();w.document.querySelector('.cel-confirm [data-choice="yes"]').click();await tick();assert.equal(store.read().teachers[0].name,'Ana Oliveira');$('[data-page="schedule"]').click();$('#view').value='graduate';$('#view').dispatchEvent(new w.Event('change'));assert.equal(w.document.querySelectorAll('.grid').length,1);assert($('#tables').textContent.includes('Todas as disciplinas'));$('#pdf').click();await tick();assert.equal(a.pdfs,1);}finally{await a.close();}});
test('worker cancellation preserves original plans',async()=>{const a=await app();try{let terminated=false;a.w.Worker=class{postMessage(){}terminate(){terminated=true;}};const before=a.store.read();a.$('#generate').click();assert.equal(a.$('#cancel-generation').hidden,false);assert(a.$('#period').disabled);a.$('#cancel-generation').click();await tick();assert(terminated);assert.deepEqual(a.store.read(),before);assert(!a.$('#period').disabled);assert([...a.w.document.querySelectorAll('.cohort-actions button[disabled]')].length>=2);}finally{await a.close();}});


test('room editor keyboard access, failed save, retry and undo',async()=>{const a=await app();try{const {w,$,store}=a;const before=store.read();$('.lesson[data-lesson="b"]').dispatchEvent(new w.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}));assert($('#room-editor').open);$('#room-select').value='r2';$('#room-select').dispatchEvent(new w.Event('change'));const original=w.desktop.save;w.desktop.save=async()=>{throw Error('disco cheio')};$('#room-save').click();await tick();assert.deepEqual(store.read(),before);assert($('#room-status').textContent.includes('disco cheio'));w.desktop.save=original;$('#room-save').click();await tick();assert.equal(w.document.querySelector('#room-editor'),null);assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').room,'r2');$('[data-undo-cohort="c1"]').click();await tick();assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').room,'r1');}finally{await a.close()}});

test('visual refresh preserves controls and expandable graduate details',async()=>{const a=await app();try{const {$,w,store}=a;const before=store.read();assert.equal(w.document.querySelectorAll('.command-group').length,3);for(const id of ['generate','plans','delete-plan','rename-plan','pdf','view'])assert($('#'+id));const detail=$('.graduate-list details');assert(!detail.open);$('#expand-graduates').click();assert(detail.open);$('#expand-graduates').click();assert(!detail.open);assert.deepEqual(store.read(),before);assert($('.lesson').className.includes('offer-colored'));}finally{await a.close()}});

test('indicadores da grade e ícones de navegação permanecem acessíveis',async()=>{
 const a=await app();try{
  const {w,$}=a;
  const status=$('#schedule-status');
  assert.equal(status.querySelectorAll('.status-pill').length,3);
  assert.equal(w.document.querySelectorAll('.metrics .metric-card').length,0);
  assert($('#gap-details'));
  assert($('#schedule-diagnostics'));
  assert.equal(w.document.querySelectorAll('nav button[data-page] .ui-icon').length,10);
  assert($('#generate').querySelector('svg'));
  assert($('[data-undo-cohort]').querySelector('svg'));
  assert($('#pdf').querySelector('svg'));
 }finally{await a.close();}
});

test('0.8.3: SVG dos cadeados, informação de erro e tooltip junto ao mouse',async()=>{
 const a=await app();try{
  const {w,$}=a;
  const lock=$('[data-lock]');
  assert(lock.querySelector('.lock-shackle'));
  lock.click();await tick();
  assert($('[data-lock]').querySelector('.lock-shackle'));
  $('.lesson[data-lesson="c"]').click();
  const cell=$('td[data-cohort="c2"][data-day="0"][data-slot="0"]');
  cell.dispatchEvent(new w.MouseEvent('mousemove',{clientX:110,clientY:90,bubbles:true}));
  assert.equal($('#tip').hidden,false);
  assert($('#tip').style.left.endsWith('px'));
  assert($('#tip').style.top.endsWith('px'));
  assert($('#tip').textContent.includes('Segunda'));
 }finally{await a.close();}
});

test('0.8.5: relatório dos formandos usa explicação clara do choque',async()=>{
 const a=await app();try{
  const {w}=a;
  const txt=w.document.querySelector('.graduate-list')?.textContent||'';
  assert(!txt.includes('sem encaixe na combinação encontrada'));
  assert(!txt.includes('Como resolver:'));
 }finally{await a.close();}
});

test('0.8.5: prévia do arraste une título e aviso sem sobreposição',async()=>{
 const a=await app();try{
  const {w,$}=a;
  const el=$('.lesson[data-lesson="b"]');
  const cell=$('td[data-cohort="c1"][data-day="3"][data-slot="0"]');
  let underneath = el;
  w.document.elementFromPoint = () => underneath;
  el.dispatchEvent(new w.MouseEvent('mousedown',{bubbles:true,button:0,buttons:1,clientX:100,clientY:95}));
  el.dispatchEvent(new w.MouseEvent('mousemove',{bubbles:true,buttons:1,clientX:120,clientY:95}));
  underneath = cell;
  w.dispatchEvent(new w.Event('scroll'));
  const tip=$('#tip');
  assert.equal(tip.hidden,false);
  assert.equal(tip.querySelectorAll('.drag-tip-title').length,1);
  assert.equal(tip.querySelectorAll('.drag-tip-description').length,1);
  assert.match(tip.querySelector('.drag-tip-title').textContent,/Cálculo I/);
  assert.match(tip.querySelector('.drag-tip-description').textContent,/Quinta/);
  assert(!tip.querySelector('.drag-tip-title').contains(tip.querySelector('.drag-tip-description')));
  w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(tip.hidden,true);
 }finally{await a.close();}
});

test('0.9.0: controles, tarde habilitada e visual de impressão',async()=>{
 const a=await app();try{const {w,$,store}=a;
  assert(!w.document.querySelector('footer'));
  assert.equal($('#rename-plan').closest('.command-group').querySelector('small').textContent,'GERAÇÃO');
  assert.equal($('#delete-plan').closest('.command-group').querySelector('small').textContent,'ALTERNATIVAS');
  assert.equal(w.document.querySelectorAll('.afternoon-switch').length,0);
  assert.equal(w.document.querySelectorAll('.cohort-actions button:disabled').length,2);
  assert($('#print-document').textContent.includes('Quadro de horários'));
  assert.equal($('#tables').textContent.includes('CelGrade LM · Grade'),false);
  assert.equal($('#tables').textContent.includes(' · dupla'),false);
  assert.equal(store.read().plans.length,1);
 }finally{await a.close();}
});
test('0.9.0: exclusão pede confirmação e preserva cadastros',async()=>{
 const a=await app();try{const {$,store,w}=a;
  a.setDecision(false);$('#delete-plan').click();await tick();w.document.querySelector('.cel-confirm [data-choice="cancel"]').click();await tick();assert.equal(store.read().plans.length,1);
  a.setDecision(true);$('#delete-plan').click();await tick();w.document.querySelector('.cel-confirm [data-choice="yes"]').click();await tick();
  assert.equal(store.read().plans.length,0);assert.equal(store.read().teachers.length,2);
 }finally{await a.close();}
});

test('0.9.0: PDF separado agrupa aulas duplas e exibe professores e salas',async()=>{
 const a=await app();try{const {$,w}=a;
  const doc=$('#print-document');
  assert.match(doc.textContent,/Quadro de horários/);
  assert.match(doc.textContent,/Período letivo 2027.1/);
  assert.match(doc.textContent,/Ana Oliveira/);
  assert.match(doc.textContent,/Sala 101/);
  assert.equal(doc.textContent.includes(' · dupla'),false);
  assert.equal(doc.querySelectorAll('.print-grid').length,2);
  assert(doc.querySelectorAll('.print-grid td[rowspan]').length>0,'Blocos consecutivos são mesclados');
  assert.equal([...doc.querySelectorAll('.print-sheet:first-of-type .print-lesson strong')]
    .filter(x=>x.textContent==='Algoritmos').length,1,'Disciplina aparece uma vez no bloco mesclado');
  assert.equal(doc.querySelectorAll('.print-grid').length,2);
  assert.equal(doc.querySelectorAll('.print-interval').length,2);
  assert.equal(doc.querySelectorAll('.print-slot-row').length,12);
  assert.equal(doc.textContent.includes('CelGrade LM · Grade'),false);
 }finally{await a.close();}
});
test('0.9.0: desfazer movimento em uma turma preserva outra',async()=>{
 const a=await app();try{const {$,w,store}=a;
  $('.lesson[data-lesson="c"]').click();
  $('td[data-cohort="c2"][data-day="3"][data-slot="0"]').click();await tick();
  assert.equal(store.read().plans[0].lessons.find(l=>l.id==='c').day,3);
  $('.lesson[data-lesson="b"]').click();
  $('td[data-cohort="c1"][data-day="4"][data-slot="0"]').click();await tick();
  assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').day,4);
  $('[data-undo-cohort="c2"]').click();await tick();
  assert.equal(store.read().plans[0].lessons.find(l=>l.id==='c').day,1);
  assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').day,4);
  assert.equal($('[data-undo-cohort="c1"]').disabled,false);
  $('[data-undo-cohort="c1"]').click();await tick();
  assert.equal(store.read().plans[0].lessons.find(l=>l.id==='b').day,0);
 }finally{await a.close();}
});

test('0.9.0: lista de alternativas inclui classificação individual e cor',async()=>{
 const a=await app();try{const {$,w}=a;
  const item=$('#plans').querySelector('option[data-status]');
  assert(item);
  assert.equal(item.dataset.status,'green');
  assert.equal($('#plans').dataset.status,'green');
  assert.match(item.textContent,/🟢/);
 }finally{await a.close();}
});

test('0.10.1: impressão possui página branca e blocos mesclados',async()=>{
 const a=await app();try {
  const {w,$}=a;
  const documentPrint=$('#print-document');
  assert(documentPrint.querySelectorAll('.print-grid td[rowspan]').length>0);
  assert(documentPrint.querySelectorAll('.print-slot-row').length>=6);
  const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'../web/style.css'),'utf8');
  assert.match(css,/:root,html,body,main,#content,#tables,#print-document,.print-sheet\s*\{\s*background:#fff!important/);
  assert.match(css,/\.institutional-export \.print-grid tbody tr\.print-slot-row\{height:9mm!important/);
  assert.match(css,/\.print-grid \.print-lesson strong\{font-size:11px!important/);
 }finally{await a.close();}
});

test('0.9.2: botões compactos e diálogo integrado sem janela nativa',async()=>{
 const a=await app();try{const {w,$,store}=a;
  assert($('#delete-all-plans'));assert($('#delete-plan'));
  $('#delete-all-plans').click();await tick();
  assert(w.document.querySelector('dialog.cel-confirm[open]'));
  w.document.querySelector('.cel-confirm [data-choice="cancel"]').click();await tick();
  assert.equal(store.read().plans.length,1);
  $('#delete-all-plans').click();await tick();
  w.document.querySelector('.cel-confirm [data-choice="yes"]').click();await tick();
  assert.equal(store.read().plans.length,0);
 }finally{await a.close();}
});
test('0.9.2: salas mostram módulo em coluna separada',async()=>{
 const a=await app();try{const {w,$,store}=a;
  $('[data-page="rooms"]').click();assert($('#content').textContent.includes('Módulo'));
  $('[data-edit="r1"]').click();assert($('input[name="module"]'));
  $('input[name="module"]').value='Módulo I';
  $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.equal(store.read().rooms[0].module,'Módulo I');
 }finally{await a.close()}
});

test('0.9.4: painel dos formandos, graficos e janelas expansíveis',async()=>{
 const a=await app();try{const {w,$}=a;
  assert($('#graduate-dashboard-body'));
  assert.equal(w.document.querySelector('#chart-bar'),null);assert.equal(w.document.querySelector('#chart-pie'),null);
  assert($('#gap-details'));
  assert($('.graduate-title-icon svg'));
  assert.equal(w.document.querySelector('.demand-bars'),null);
  $('#toggle-graduate-dashboard').click();assert.equal($('#graduate-dashboard-body').hidden,true);
  $('#toggle-graduate-dashboard').click();assert.equal($('#graduate-dashboard-body').hidden,false);
 }finally{await a.close();}
});
test('0.9.4: cartões por formando, professor e oferta com busca',async()=>{
 const a=await app();try{const {w,$}=a;
  for(const page of ['graduates','teachers','offers']){
   $('[data-page="'+page+'"]').click();
   assert(w.document.querySelectorAll('.record-card').length>0);
   const query=$('#record-search');query.value='informacao sem correspondencia';
   query.dispatchEvent(new w.Event('input',{bubbles:true}));
   assert.equal(w.document.querySelectorAll('.record-card:not([hidden])').length,0);
  }
 }finally{await a.close();}
});

test('0.9.5: sem graficos, com icone, notificacoes e titulo semantico',async()=>{
 const a=await app();try{const {w,$}=a;
  assert($('.graduate-title-icon svg'));assert.equal(w.document.querySelector('.demand-pie'),null);
  assert.equal(w.document.querySelector('.chart-switch'),null);
  assert($('#title').textContent==='Quadro de horários');
  assert($('.window-motto').textContent.includes('Menos conflitos'));
  assert($('.window-title .jasmine-mark'));assert($('#notice-close'));
  $('.lesson[data-lesson="c"]').click();
  assert($('#notice-text').textContent.includes('Aula selecionada'));
  $('#notice-close').click();assert(!$('#notice').classList.contains('visible'));
  $('[data-page="about"]').click();assert($('.about-dedication').textContent.includes('jasmim'));
 }finally{await a.close();}
});

test('0.9.6: seletor de períodos somente na aba apropriada e seleção persistente',async()=>{
 const a=await app();try{const {w,$}=a;
  assert.equal($('#period').closest('#period-anchor')?.id,'period-anchor');
  $('[data-page="periods"]').click();
  assert($('#period').closest('#period-mount'));
  assert($('.periods-list'));
  assert($('.period-current').textContent.includes('2027.1')||$('.period-current').textContent.includes('2027.2'));
  const selectable=w.document.querySelector('[data-use-period]');
  if(selectable){selectable.click();assert.equal($('#period').value,selectable.dataset.usePeriod);assert.equal(w.localStorage.getItem('celgrade-active-period'),selectable.dataset.usePeriod);}
  $('[data-page="schedule"]').click();
  assert($('#period').closest('#period-anchor'));
 }finally{await a.close();}
});
test('0.9.6: animação de entrada ocorre ao trocar de aba, não ao editar aula',async()=>{
 const a=await app();try{const {w,$}=a;
  assert($('#content').classList.contains('page-enter'));
  $('[data-page="periods"]').click();
  assert($('#content').classList.contains('page-enter'));
  $('#period').dispatchEvent(new w.Event('change',{bubbles:true}));
  assert(!$('#content').classList.contains('page-enter'));
  $('[data-page="schedule"]').click();
  assert($('#content').classList.contains('page-enter'));
  $('[data-lock]').click();await tick();
  assert(!$('#content').classList.contains('page-enter'));
 }finally{await a.close();}
});
test('0.9.6: marca não repete o nome e possui wordmark lateral',async()=>{
 const a=await app();try{const {$,w}=a;
 assert.equal(w.document.querySelector('.window-title strong'),null);
 assert($('.window-motto').textContent.includes('Menos conflitos'));
 assert.equal($('.brand-lockup').getAttribute('src'),'brand-original.png');
 }finally{await a.close();}
});

test('0.9.7: indicadores compactos, avisos próximos à geração e aulas travadas',async()=>{
 const a=await app();try{const {w,$}=a;
  assert($('#schedule-status').closest('.schedule-tools'));
  assert($('#schedule-diagnostics').closest('.schedule-tools'));
  assert.equal(w.document.querySelectorAll('.metrics-panel').length,0);
  const lesson=$('.lesson[data-lesson="a"]');
  assert(!lesson.classList.contains('locked'));
  $('[data-lock="a"]').click();await tick();
  const locked=$('.lesson[data-lesson="a"]');
  assert(locked.classList.contains('locked'));
  assert(locked.querySelector('.lesson-lock-badge').textContent.includes('Travada'));
  assert($('#schedule-status').textContent.includes('1'));
 }finally{await a.close();}
});

test('práticas: cadastro mostra total, confirma mudanças e mantém identificadores',async()=>{
 const a=await app();try{
 const {$,w,store}=a;
 $('[data-page="offers"]').click();$('[data-edit="o1"]').click();
 assert($('#offer-practice-fields').hidden);
 $('#offer-has-practice').checked=true;$('#offer-has-practice').dispatchEvent(new w.Event('change'));
 assert(!$('#offer-practice-fields').hidden);
 $('input[name="load"]').value='0';$('input[name="practiceLoad"]').value='2';
 $('input[name="practiceLoad"]').dispatchEvent(new w.Event('input'));
 $('input[name="splitPractice"]').click();
 assert($('#offer-load-total').textContent.includes('4'));
 $('input[name="practiceAfternoon"]').click();
 $('select[name="practiceRoom"]').value='r2';
 const before=store.read();
 $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 $('.cel-confirm [data-choice="cancel"]').click();await tick();assert.deepEqual(store.read(),before);
 $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 $('.cel-confirm [data-choice="yes"]').click();await tick();
 const after=store.read(),o=after.offers.find(x=>x.id==='o1');
 assert.equal(o.load,4);assert.equal(o.practiceLoad,4);assert(o.splitPractice);assert(o.practiceAfternoon);assert.equal(o.practiceRoom,'r2');
 assert.deepEqual(after.plans,before.plans);
 }finally{await a.close();}
});
test('práticas: duas aulas no quadro e PDF, professor individual e cadeado por bloco',async()=>{
 const a=await app(d=>{
  d.offers=d.offers.slice(0,2);d.graduates[0].subjects=['s1','s2'];
  for(const o of d.offers){o.load=4;o.practiceLoad=4;o.splitPractice=true;}
  d.plans[0].lessons=[];
  for(let j=0;j<2;j++)for(let i=0;i<2;i++)d.plans[0].lessons.push({id:'p'+j+i,offer:d.offers[j].id,day:2,slot:2+i*2,length:2,room:d.rooms[j].id,locked:false,kind:'practice',practiceSession:i+1});
 });try{
 const {$,w,store}=a;
 const cell=$('td[data-cohort="c1"][data-day="2"][data-slot="2"]');
 assert.equal(cell.querySelectorAll('.lesson').length,2);
 assert(cell.textContent.includes('Algoritmos'));assert(cell.textContent.includes('Cálculo I'));
 assert([...w.document.querySelectorAll('#print-document td')].some(x=>x.querySelectorAll('.print-lesson').length===2));
 $('[data-lock="p00"]').click();await tick();
 assert(store.read().plans[0].lessons.find(l=>l.id==='p00').locked);
 assert(!store.read().plans[0].lessons.find(l=>l.id==='p10').locked);
 $('#view').value='teacher';$('#view').dispatchEvent(new w.Event('change'));
 assert([...w.document.querySelectorAll('#print-document td')].every(x=>x.querySelectorAll('.print-lesson').length<=1));
 $('#view').value='graduate';$('#view').dispatchEvent(new w.Event('change'));
 assert([...w.document.querySelectorAll('#print-document td')].every(x=>x.querySelectorAll('.print-lesson').length<=1));
 }finally{await a.close();}
});

test('exportação: controles Salvar PDF e Word, visualização, cancelamento e rascunho',async()=>{
 const a=await app();try{
 const {$,w,store}=a,before=store.read();
 assert.equal($('#pdf').textContent.trim(),'Salvar PDF');assert.equal($('#word').textContent.trim(),'Salvar Word');
 $('#view').value='teacher';$('#view').dispatchEvent(new w.Event('change'));
 $('#word').click();await tick();assert.equal(a.words.length,1);assert.deepEqual(a.words[0],['p','teacher',before.revision]);
 assert.deepEqual(store.read(),before);
 w.desktop.word=async()=>false;
 $('#notice-close').click();$('#word').click();await tick();assert(!$('#notice').classList.contains('visible'));assert.deepEqual(store.read(),before);
 }finally{await a.close();}
 const b=await app(d=>{d.offers[0].load=4;});try{
 const {$,store}=b,before=store.read();$('#word').click();await tick();$('.cel-confirm [data-choice="cancel"]').click();await tick();assert.equal(b.words.length,0);
 $('#word').click();await tick();$('.cel-confirm [data-choice="yes"]').click();await tick();assert.equal(b.words.length,1);assert($('#print-document').textContent.includes('RASCUNHO'));assert.deepEqual(store.read(),before);
 }finally{await b.close();}
});

test('offer choices filter accents and codes without changing the saved selection', async () => {
    const a = await app(d => {
        d.subjects[0].code = 'ZZZ';
        d.subjects[1].code = 'AAA';
        d.subjects[2].code = 'BBB';
    });
    try {
        const {w,$,store} = a;
        $('[data-page=offers]').click();
        $('[data-edit=o1]').click();
        const select = $('[name=subject]');
        const search = $('[aria-controls=offer-choice-subject]');
        assert.deepEqual(Array.from(select.options, o => o.value), ['s1','s3','s2']);
        search.value = 'aaa calculo';
        search.dispatchEvent(new w.Event('input'));
        assert.equal(select.value, 's1');
        assert.deepEqual(Array.from(select.options, o => o.value), ['s1','s2']);
        search.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter',cancelable:true}));
        assert.equal(select.value, 's2');
        assert.equal(store.read().offers[0].subject, 's1');
        search.value = 'sem resultados';
        search.dispatchEvent(new w.Event('input'));
        assert.equal(select.value, 's2');
        assert.equal(select.parentElement.querySelector('[role=status]').hidden, false);
    } finally { await a.close(); }
});

test('offers, cohorts and rooms can be sorted without reordering stored records', async () => {
    const a = await app();
    try {
        const {w,$,store} = a;
        const before = store.read();
        const ids = () => Array.from(w.document.querySelectorAll('[data-edit]'), el => el.dataset.edit);
        for (const key of ['offers','cohorts','rooms']) {
            $('[data-page='+key+']').click();
            for (const order of ['newest','oldest','alpha']) {
                $('#record-order').value = order;
                $('#record-order').dispatchEvent(new w.Event('change'));
                assert.equal($('#record-order').value, order);
                if (order !== 'alpha') {
                    const original = before[key].map(row => row.id);
                    assert.deepEqual(ids(), order === 'newest' ? original.reverse() : original);
                }
            }
        }
        assert.deepEqual(store.read(), before);
    } finally { await a.close(); }
});

test('a second professor is visible in the offer and schedule, with only the principal used by generation',async()=>{
 const a=await app(d=>{d.teachers.push({id:'t3',name:'Clara Apoio',available:Array(30).fill(0)});});
 try{
  const {w,$,store}=a;
  $('[data-page=offers]').click();
  $('[data-edit=o1]').click();
  assert($('#offer-second-wrap').hidden);
  $('#offer-add-teacher').click();
  assert(!$('#offer-second-wrap').hidden);
  const selector=$('[name=secondTeacher]');
  selector.value='t3';
  selector.dispatchEvent(new w.Event('change'));
  $('#editor form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await tick();
  const db=store.read();
  assert.equal(db.offers[0].secondTeacher,'t3');
  const candidate=C.generate(db,db.periods[0],undefined,1);
  assert.deepEqual(C.hardIssues(db,candidate.lessons),[]);
  assert.deepEqual(C.completeness(db,candidate),[]);
  $('[data-page=schedule]').click();
  assert($('.lesson[data-lesson=a]').textContent.includes('Clara Apoio'));
  $('[data-page=offers]').click();
  $('[data-edit=o1]').click();
  $('#offer-add-teacher').click();
  $('#editor form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await tick();
  assert.equal(store.read().offers[0].secondTeacher,undefined);
 }finally{await a.close();}
});

test('busca por nome, módulo, código e semestre nas abas de cadastro', async () => {
    const a = await app(d => {
        d.rooms[0].module = 'Módulo Verde';
        d.subjects[1].code = 'DCET 0741';
    });
    try {
        const {w,$}=a;
        for (const [page, term, id] of [['rooms','modulo verde','r1'],['subjects','0741 calculo','s2'],['cohorts','5º semestre','c2']]) {
            $('[data-page='+page+']').click();
            const search=$('#record-search');
            search.value=term;
            search.dispatchEvent(new w.Event('input'));
            assert.equal($('#record-count').textContent,'1 registro(s)');
            assert.equal($('[data-record-row]:not([hidden]) [data-edit]').dataset.edit,id);
            $('#record-search-clear').click();
            assert.equal(search.value,'');
        }
    } finally { await a.close(); }
});

test('aviso de locais indefinidos conta cada oferta uma vez e lista sala e laboratório', async () => {
    const a=await app(d => {
        Object.assign(d.offers[0],{room:null,practiceRoom:null,practiceLoad:1});
        d.offers[1].room=null;
    });
    try {
        assert.match(a.$('#pending-locations summary').textContent,/\(2\)/);
        assert.match(a.$('#pending-locations li').textContent,/sala e laboratório/);
    } finally { await a.close(); }
});

test('semestre: filtro, sala pendente, revisão e correção de uma dupla docente',async()=>{
 const a=await app(d=>{
   d.offers[0].room=null;
   d.teachers[0].available=Array.from({length:30},(_,i)=>Number([0,1,2,4].includes(i)));
 });try{
  const {$,w}=a, summary=()=>$('.semester-summary').textContent;
  assert.match(summary(),/1 professor com impedimento/);assert.match(summary(),/1 oferta sem local/);
  assert.equal($('.semester-count').textContent,'1');
  $('[data-page=teachers]').click();$('#pending-teachers').click();
  assert.equal($('#record-count').textContent,'1 registro(s)');
  $('#record-search').value='Carlos';$('#record-search').dispatchEvent(new w.Event('input'));
  assert.equal($('#record-count').textContent,'0 registro(s)');$('#record-search-clear').click();
  $('[data-review-teacher]').click();assert.equal(w.document.querySelectorAll('.isolated-period').length,2);
  $('input[name=available][value="3"]').click();
  $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.equal(w.document.querySelector('.semester-count'),null);
  $('[data-page=schedule]').click();assert.match(summary(),/Nenhum impedimento/);
  $('.semester-summary [data-review-offer]').click();assert($('#editor').open);
 }finally{await a.close();}
});

test('formandos preservam marcações fora da busca e × cancela edições',async()=>{
 const a=await app();try {
  const {$,w,store}=a;
  $('[data-page=graduates]').click(); $('[data-edit]').click();
  const search=$('#graduate-subject-search'), boxes=[...w.document.querySelectorAll('input[name=subject]')];
  boxes.forEach(box=>box.checked=true);
  search.value='algoritmos';search.dispatchEvent(new w.Event('input'));
  assert(boxes.some(box=>box.closest('label').hidden));
  $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.equal(store.read().graduates[0].subjects.length,boxes.length);
  $('[data-edit]').click();
  $('input[name=subject]').checked=false;$('#editor .dialog-close').click();
  assert.equal(store.read().graduates[0].subjects.length,boxes.length);
 } finally {await a.close();}
});

test('reabrir a oferta dividida conserva 2 por aluno e 4 no armazenamento',async()=>{
 const a=await app(d=>Object.assign(d.offers[0],{load:6,practiceLoad:4,splitPractice:true}));try{
  const {$,w,store}=a;
  $('[data-page=offers]').click();
  for(let i=0;i<2;i++){
   $('[data-edit=o1]').click();assert.equal($('input[name=practiceLoad]').value,'2');
   $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
   const o=store.read().offers.find(o=>o.id==='o1');assert.equal(o.practiceLoad,4);assert.equal(o.load,6);
  }
 }finally{await a.close();}
});

test('cadastro dividido anterior gera sem recadastro e salvar sem mudar carga não regrava a convenção',async()=>{
 const a=await app(d=>Object.assign(d.offers[0],{load:4,practiceLoad:2,splitPractice:true}));try{
 const {$,w,store}=a;const before=store.read();const p=C.generate(before,before.periods[0],undefined,19);
 assert.deepEqual(C.completeness(before,p),[]);assert.deepEqual(store.read(),before);
 $('[data-page=offers]').click();$('[data-edit=o1]').click();
 assert.equal($('input[name=practiceLoad]').value,'2');assert($('#offer-load-total').textContent.includes('6'));
 $('#form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.equal(store.read().offers[0].practiceLoad,2);assert.equal(store.read().offers[0].load,4);
 }finally{await a.close();}
});

test('seleciona P1 e P2, move as duas e desfaz de uma vez', async () => {
 const a = await app(d => {
  d.graduates = [];
  Object.assign(d.offers[0], {load:6, practiceLoad:4, splitPractice:true});
  d.plans[0].lessons = [
   {id:'theory',offer:'o1',day:0,slot:0,length:2,room:'r1',locked:false},
   {id:'p1',offer:'o1',day:1,slot:0,length:2,room:'r1',locked:false,kind:'practice',practiceSession:1},
   {id:'p2',offer:'o1',day:1,slot:2,length:2,room:'r2',locked:false,kind:'practice',practiceSession:2}
  ];
 });
 try {
  const {$,store,w} = a, before = store.read().plans[0];
  $('[data-move-practices="p1"]').click();
  assert($('.lesson[data-lesson="p1"]').classList.contains('selected'));
  assert($('.lesson[data-lesson="p2"]').classList.contains('selected'));
  const destination = $('td[data-cohort="c1"][data-day="2"][data-slot="0"]');
  destination.dispatchEvent(new w.MouseEvent('mousemove',{bubbles:true}));
  assert.match($('#tip').textContent,/P1.*Quarta/);
  assert.match($('#tip').textContent,/P2.*Quarta/);
  destination.click();
  await tick();
  assert.deepEqual(store.read().plans[0].lessons.map(l=>[l.day,l.slot,l.room]),[[0,0,'r1'],[2,0,'r1'],[2,2,'r2']]);
  $('[data-undo-cohort="c1"]').click();
  await tick();
  assert.deepEqual(store.read().plans[0],before);
 } finally { await a.close(); }
});
