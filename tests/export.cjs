const {demo}=require('./fixture.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),C=require('../dist/core'),E=require('../dist/export-model'),W=require('../dist/docx');
function sample(){const d=demo();d.offers=d.offers.slice(0,2);d.cohorts=d.cohorts.slice(0,1);d.graduates[0].subjects=['s1','s2'];for(let i=0;i<2;i++){const o=d.offers[i];o.load=4;o.practiceLoad=4;o.splitPractice=true;o.practiceRoom=d.rooms[i].id;d.teachers[i].available=Array.from({length:30},(_,k)=>k>=14&&k<=17?1:0);}const p=C.generate(d,'2027.1',undefined,11);d.plans=[p];return {d,p};}
function unpack(b){let i=0,files={};while(b.readUInt32LE(i)===0x04034b50){const len=b.readUInt32LE(i+18),n=b.readUInt16LE(i+26),x=b.readUInt16LE(i+28),name=b.subarray(i+30,i+30+n).toString(),start=i+30+n+x;files[name]=b.subarray(start,start+len).toString();i=start+len;}return files;}
test('exportação: sábado, sessões, mesclagem, tabela e dados intactos',()=>{const {d,p}=sample(),before=structuredClone(d),m=E.buildModel(d,p,'cohort'),s=m.sheets[0];assert.equal(s.rows.length,7);assert(s.rows.filter(r=>!r.interval).every(r=>r.cells.length===6&&!r.cells[5].entries.length));assert.equal(s.rows.filter(r=>r.cells.some(c=>c.span===2&&c.entries.length===2)).length,2);assert.equal(s.legend.length,2);assert(E.html(m).includes('rowspan="2"'));assert(E.html(m).includes('Sábado'));assert.deepEqual(d,before);});
test('exportação: não mescla através do intervalo, professor e formando filtrados',()=>{const {d,p}=sample();const t=E.buildModel(d,p,'teacher'),g=E.buildModel(d,p,'graduate');assert.equal(t.sheets.length,2);for(const s of [...t.sheets,...g.sheets])assert(s.rows.every(r=>r.cells.every(c=>c.entries.length<=1)));p.lessons=[{...p.lessons[0],slot:1,length:2}];const m=E.buildModel(d,p,'cohort');assert(!m.sheets[0].rows.some(r=>r.cells.some(c=>c.span>1)));assert(m.draft);});
test('exportação: DOCX é pacote OOXML editável sem imagens e sem perda de conteúdo',()=>{const {d,p}=sample();d.subjects[0].name='A & B < teste';const m=E.buildModel(d,p,'cohort'),b=W.createDocx(m),files=unpack(b),xml=files['word/document.xml'];assert(files['[Content_Types].xml']);assert(files['_rels/.rels']);assert(xml.includes('<w:tbl>'));assert(xml.includes('<w:vMerge w:val="restart"/>'));assert(xml.includes('A &amp; B &lt; teste'));assert(xml.includes('Sábado'));assert(xml.includes('Professor(a)'));assert(!xml.includes('<w:drawing'));assert.equal(E.fileName(p.period,'cohort','docx'),'CelGrade-LM-2027.1-Por-Turma.docx');});

test('exportação: cancelar diálogo não gera bytes nem cria arquivo; sucesso grava uma vez',async()=>{
 const {saveExport}=require('../dist/export-file'),calls=[];
 assert.equal(await saveExport(async()=>({canceled:true}),()=>{calls.push('make');return Buffer.from('doc');},async()=>{calls.push('write');}),false);
 assert.deepEqual(calls,[]);
 assert.equal(await saveExport(async()=>({canceled:false,filePath:'grade.docx'}),()=>{calls.push('make');return Buffer.from('doc');},async(p,b)=>{calls.push([p,b.toString()]);}),true);
 assert.deepEqual(calls,['make',['grade.docx','doc']]);
});
test('exportação: vespertino, nomes longos, códigos e professores diferentes',()=>{
 const d=demo();d.subjects[0].code='DCET-0723';d.subjects[0].name='Algoritmos e Programação Aplicada à Engenharia de Software';
 d.offers=[{id:'o1',subject:'s1',teacher:'t1',cohort:'',period:'2027.1',load:2,afternoon:true,room:'r1'}];const p=C.generate(d,'2027.1',undefined,5);
 const m=E.buildModel(d,p,'cohort'),s=m.sheets[0],xml=unpack(W.createDocx(m))['word/document.xml'];
 assert.equal(s.title,'Grade Vespertina');assert.equal(s.rows[0].time,C.shiftTimes(true)[0]);assert.equal(s.rows[4].time,'16:30–16:40');
 assert.equal(s.legend[0].code,'DCET-0723');assert(xml.includes(d.subjects[0].name));assert(E.html(m).includes('DCET-0723'));
});

test('exportação: nome abreviado só na célula, tipo em linha própria e legenda integral',()=>{
 const {d,p}=sample();d.subjects[0].name='APII - Teórica e Prática';const before=structuredClone(d);
 const m=E.buildModel(d,p,'cohort'),h=E.html(m),x=unpack(W.createDocx(m))['word/document.xml'];
 assert(h.includes('<strong>APII</strong><span class="print-kind">Prática P'));
 assert(h.includes('APII - Teórica e Prática'));assert(!h.includes('Teórica e Prática · Prática'));
 assert(x.includes('>APII</w:t>'));assert(x.includes('>APII - Teórica e Prática</w:t>'));assert(!x.includes('Teórica e Prática · Prática'));
 assert.deepEqual(d,before);
});

test('exports include both professors and expose the same offer in each teacher view', () => {
  const data = demo();
  data.teachers.push({id:'t3',name:'Clara Apoio',available:Array(30).fill(0)});
  data.offers[0].secondTeacher = 't3';
  const plan = C.generate(data,data.periods[0],undefined,7);
  const model = E.buildModel(data,plan,'teacher');
  assert(model.sheets.some(s=>s.title.includes('Clara Apoio')));
  assert(model.sheets.some(s=>s.legend.some(entry=>entry.teacher.includes('Ana Oliveira / Clara Apoio'))));
});


test('locais indefinidos não ocupam uma sala e podem ser definidos em nova geração', () => {
    const d=demo();
    d.offers[0].room=null;
    d.offers[0].practiceLoad=2;
    d.offers[0].practiceRoom=null;
    d.offers[1].room='r1';
    const p=C.generate(d,d.periods[0],undefined,5);
    assert.deepEqual(C.hardIssues(d,p.lessons),[]);
    assert.deepEqual(C.completeness(d,p),[]);
    assert(p.lessons.filter(l=>l.offer==='o1').every(l=>l.room===''));
    assert(p.lessons.filter(l=>l.offer==='o2').every(l=>l.room==='r1'));
    const model=E.buildModel(d,p,'cohort');
    assert(E.html(model).includes('Sem sala definida'));
    assert(E.html(model).includes('Sem laboratório definido'));
    const word=unpack(W.createDocx(model))['word/document.xml'];
    assert(word.includes('Sem laboratório definido'));
    d.offers[0].room='r2';
    d.offers[0].practiceRoom='r1';
    const regenerated=C.generate(d,d.periods[0],undefined,5);
    assert(regenerated.lessons.filter(l=>l.offer==='o1').every(l=>l.room===(C.lessonKind(l)==='practice'?'r1':'r2')));
});

test('PDF identifica a legenda, abrevia células densas e ordena as turmas',()=>{
 const {d,p}=sample();
 d.subjects[0].name='Disciplina com nome longo para práticas simultâneas';
 d.subjects[0].code='DCET-0737';
 d.rooms[0].name='Laboratório Temporário de Sistemas de Computação';
 const m=E.buildModel(d,p,'cohort');
 m.sheets=[{...m.sheets[0],title:'Turma tardia',stage:7},{...m.sheets[0],title:'Turma inicial',stage:1}];
 const html=E.html(m);
 assert(html.indexOf('Turma inicial')<html.indexOf('Turma tardia'));
 assert(html.includes('<strong>DCET-0737 · Disciplina</strong>'));
 assert(html.includes('Lab. Temporário'));
 assert(!html.includes('print-alternative'));
 assert(html.includes('Laboratório Temporário de Sistemas de Computação'));
 assert(html.includes('Disciplina com nome longo para práticas simultâneas'));
 assert(html.includes('print-legend-context'));
 assert(html.includes('print-saturday-col'));
});
