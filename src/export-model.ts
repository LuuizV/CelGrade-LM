import * as Core from './core';
import type {DB,Plan,Lesson} from './core';
export type View = 'cohort'|'teacher'|'graduate';
export type Group = {id:string;title:string;lessons:Lesson[];afternoon:boolean;offerIds:string[];note:string};
export const days = ['Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
export const isView=(v:unknown):v is View=>v==='cohort'||v==='teacher'||v==='graduate';
export const viewName=(v:View)=>({cohort:'Por-Turma',teacher:'Por-Professor',graduate:'Por-Formando'}[v]);
export const fileName=(period:string,v:View,ext:'pdf'|'docx')=>'CelGrade-LM-'+period+'-'+viewName(v)+'.'+ext;
export const palette={green:'135F49',gold:'B18B45',header:'F0F3F1',line:'D4D9D6',ink:'24352D',white:'FFFFFF',secondary:'4B5550',warning:'984B39'};
export function groupsFor(d:DB,p:Plan,mode:View):Group[]{
 const groups:Group[]=[];const isA=(l:Lesson)=>Core.lessonIsAfternoon(d.offers.find(o=>o.id===l.offer),l);
 const add=(id:string,title:string,lessons:Lesson[],afternoon:boolean,offerIds:string[],note='')=>groups.push({id,title,lessons,afternoon,offerIds,note});
 const offers=d.offers.filter(o=>o.period===p.period);
 if(mode==='cohort'){
  for(const c of d.cohorts){
   const os=offers.filter(o=>o.cohort===c.id&&!Core.isAfternoon(o));
   const morning=p.lessons.filter(l=>!isA(l)&&os.some(o=>o.id===l.offer));
   const ids=os.filter(o=>!o.practiceAfternoon||Core.offerLoads(o).normal>0||morning.some(l=>l.offer===o.id)).map(o=>o.id);
   if(ids.length)add(c.id,c.name+' · '+c.stage+'º semestre',morning,false,ids);
  }
  const afternoon=p.lessons.filter(isA);
  const ids=[...new Set([...offers.filter(o=>Core.isAfternoon(o)||o.practiceAfternoon).map(o=>o.id),...afternoon.map(l=>l.offer)])];
  if(ids.length)add('__afternoon__','Grade Vespertina',afternoon,true,ids);
 }
 if(mode==='teacher')for(const t of d.teachers)for(const afternoon of [false,true]){
  const ls=p.lessons.filter(l=>isA(l)===afternoon&&offers.some(o=>o.id===l.offer&&Core.offerTeachers(o).includes(t.id)));
  const ids=[...new Set(ls.map(l=>l.offer))];
  if(ls.length)add(t.id,t.name+(afternoon?' · Vespertino':''),ls,afternoon,ids);
 }
 if(mode==='graduate')for(const g of Core.graduateReport(d,p)){
  const ls=p.lessons.filter(l=>g.lessonIds.includes(l.id));
  const morning=ls.filter(l=>!isA(l)),afternoon=ls.filter(isA);
  const title=g.name+(g.ok?'':' · atendimento parcial');
  const note=(!g.ok?g.reasons.join('; '):'')+(g.limited?' Revisão necessária.':'');
  if(morning.length||!afternoon.length)add(g.id,title,morning,false,[...new Set(morning.map(l=>l.offer))],note);
  if(afternoon.length)add(g.id,title+' · Vespertino',afternoon,true,[...new Set(afternoon.map(l=>l.offer))],note);
 }
 return groups;
}
export type Entry={id:string;code?:string;subject:string;room:string;teacher:string;cohort:string;practice:boolean;session?:1|2};
export type Cell={span:number;entries:Entry[];continuation:boolean};
export type Row={time:string;interval:boolean;cells:Cell[]};
export type Sheet={title:string;stage?:number;note:string;rows:Row[];legend:{code:string;subject:string;teacher:string}[]};
export type Model={period:string;alternative:string;mode:View;draft:boolean;sheets:Sheet[]};
export function buildModel(d:DB,p:Plan,mode:View):Model{
 const lookup=(l:Lesson):Entry=>{
  const o=d.offers.find(o=>o.id===l.offer),s=d.subjects.find(s=>s.id===o?.subject),r=d.rooms.find(r=>r.id===l.room);
  return {id:l.id,code:s?.code,subject:s?.name||'Disciplina não cadastrada',room:r?Core.roomLabel(r):l.room?'Sala não cadastrada':Core.lessonKind(l)==='practice'?'Sem laboratório definido':'Sem sala definida',teacher:o ? Core.offerTeacherLabel(d,o) : 'Professor não cadastrado',cohort:d.cohorts.find(c=>c.id===o?.cohort)?.name||'',practice:Core.lessonKind(l)==='practice',session:o?.splitPractice?l.practiceSession:undefined};
 };
 const sheets=groupsFor(d,p,mode).map(g=>{
  const times=Core.shiftTimes(g.afternoon),breakSlot=g.afternoon?4:2;
  const matrix=times.map((_,slot)=>days.map((_,day)=>g.lessons.filter(l=>l.day===day&&slot>=l.slot&&slot<l.slot+l.length).map(lookup).sort((a,b)=>a.subject.localeCompare(b.subject,'pt-BR')||a.id.localeCompare(b.id))));
  const key=(slot:number,day:number)=>matrix[slot][day].map(e=>e.id).join('|');
  const rows:Row[]=[];
  for(let slot=0;slot<times.length;slot++){
   if(slot===breakSlot)rows.push({time:g.afternoon?'16:30–16:40':'09:10–09:20',interval:true,cells:[]});
   rows.push({time:times[slot],interval:false,cells:days.map((_,day)=>{
    const entries=matrix[slot][day],k=key(slot,day);
    if(!entries.length)return {span:1,entries,continuation:false};
    if(slot>0&&slot!==breakSlot&&key(slot-1,day)===k)return {span:0,entries:[],continuation:true};
    let span=1;while(slot+span<times.length&&slot+span!==breakSlot&&key(slot+span,day)===k)span++;
    return {span,entries,continuation:false};
   })});
  }
  const legend=new Map<string,Sheet['legend'][number]>();
  for(const id of g.offerIds){
   const o=d.offers.find(o=>o.id===id);if(!o)continue;
   const s=d.subjects.find(s=>s.id===o.subject);
   legend.set(JSON.stringify([o.subject,...Core.offerTeachers(o)]),{code:s?.code||'—',subject:s?.name||'Disciplina não cadastrada',teacher:Core.offerTeacherLabel(d,o)});
  }
  return {title:g.title,stage:mode==='cohort'?d.cohorts.find(c=>c.id===g.id)?.stage:undefined,note:g.note,rows,legend:[...legend.values()].sort((a,b)=>a.subject.localeCompare(b.subject,'pt-BR')||a.teacher.localeCompare(b.teacher,'pt-BR'))};
 });
 return {period:p.period,alternative:p.name,mode,draft:!!(Core.hardIssues(d,p.lessons).length||Core.completeness(d,p).length),sheets};
}
// Abrevia apenas o sufixo explícito de modalidade, sem mudar o cadastro ou a legenda.
export const entryTitle=(e:Entry)=>e.subject.replace(/\s*[-–—·]\s*(?:te[oó]ric[ao]\s+e\s+pr[aá]tic[ao]|pr[aá]tic[ao]\s+e\s+te[oó]ric[ao])\s*$/iu,'').trim()||e.subject;
export const entryKind=(e:Entry)=>e.practice?'Prática'+(e.session?' P'+e.session:''):'';

export const entryDetail=(e:Entry,mode:View)=>e.room+(mode==='cohort'||!e.cohort?'':' · '+e.cohort);
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function html(m:Model):string{
 const header='<div class="print-document-header"><div class="print-band">Quadro de horários · Ciência da Computação · Período letivo '+esc(m.period)+'</div></div>';
 const ordered=m.mode==='cohort'?[...m.sheets].sort((a,b)=>(a.stage??Infinity)-(b.stage??Infinity) || a.title.localeCompare(b.title,'pt-BR')):m.sheets;
 const sections=ordered.map(s=>{
  const rooms=new Map<string,string>();
  const shortRoom=(e:Entry,dense:boolean)=> {
   const detail=entryDetail(e,m.mode);
   if (e.room.startsWith('Sem ')) return dense ? 'Sem local' : detail;
   if (!dense && detail.length <= 28) return detail;
   if (!rooms.has(detail)) {
    const short=e.room.split(/\s+[-—]\s+/u)[0].replace(/^Laborat[oó]rio(?:\s+d[aeo]s?)?\s+/iu,'Lab. ');
    const base=short.startsWith('Lab. ') ? short.split(/\s+/).slice(0,2).join(' ') : short;
    const used=new Set(rooms.values());
    let label=base, index=2;
    while (used.has(label)) label=base+' ('+(index++)+')';
    rooms.set(detail,label);
   }
   return rooms.get(detail)!;
  };
  const cellHtml=(c:Cell)=>{
   const dense=c.entries.length>1;
   const content=c.entries.map(e=>{
    const title=entryTitle(e);
    const compact=dense && title.length>27;
    const display=compact ? (e.code ? e.code+' · '+title.split(/\s+/)[0] : title.slice(0,25).trimEnd()+'…') : title;
    const kind=entryKind(e), room=shortRoom(e,dense);
    const detail=dense && kind
      ? '<span class="print-kind">'+esc(kind+' · '+room)+'</span>'
      : (kind?'<span class="print-kind">'+esc(kind)+'</span>':'')+'<span class="print-room">'+esc(room)+'</span>';
    return '<div class="print-lesson"><strong>'+esc(display)+'</strong>'+detail+'</div>';
   }).join('');
   return '<td class="'+(dense?'print-multiple':c.entries.length?'print-single':'print-vacant')+'"'+
     (c.span>1?' rowspan="'+c.span+'"':'')+'><div class="print-slot-content" style="--span:'+c.span+'">'+content+'</div></td>';
  };
  const grid=s.rows.map(r=>r.interval
   ? '<tr class="print-interval"><td colspan="7">INTERVALO · '+esc(r.time)+'</td></tr>'
   : '<tr class="print-slot-row"><th scope="row">'+esc(r.time)+'</th>'+r.cells.filter(c=>!c.continuation).map(cellHtml).join('')+'</tr>').join('');
  const roomKey=rooms.size ? '<p class="print-room-key"><strong>Locais</strong> · '+[...rooms].map(([name,code])=>'<span><strong>'+esc(code)+'</strong> '+esc(name)+'</span>').join(' · ')+'</p>' : '';
  return '<section class="print-sheet institutional-sheet">'+header+'<div class="print-group-heading"><h2>'+esc(s.title)+'</h2></div>'+
   (m.draft?'<p class="print-draft">RASCUNHO — a alternativa apresenta pendências.</p>':'')+(s.note?'<p class="print-group-alert">'+esc(s.note)+'</p>':'')+
   '<table class="print-grid" style="--slot-height:'+((s.legend.length<=8 && rooms.size<=5)?16:14)+'mm"><colgroup><col class="print-time-col">'+days.map((_,i)=>i===5?'<col class="print-saturday-col">':'<col>').join('')+'</colgroup><thead><tr><th scope="col">Horário</th>'+days.map(d=>'<th scope="col">'+esc(d)+'</th>').join('')+'</tr></thead><tbody>'+grid+'</tbody></table>'+
   roomKey+'<table class="print-legend"><colgroup><col class="print-code-col"><col class="print-subject-col"><col></colgroup><thead><tr class="print-legend-context"><th colspan="3">'+esc(s.title)+' · '+esc(m.period)+'</th></tr><tr><th>Código</th><th>Disciplina</th><th>Professor(a)</th></tr></thead><tbody>'+
   s.legend.map(e=>'<tr><td>'+esc(e.code)+'</td><td>'+esc(e.subject)+'</td><td>'+esc(e.teacher)+'</td></tr>').join('')+'</tbody></table></section>';
 }).join('');
 return '<div id="print-document" class="institutional-export" aria-hidden="true">'+(sections||header+'<p>Nenhuma aula disponível nesta visualização.</p>')+'</div>';
}
