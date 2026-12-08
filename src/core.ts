export type Resource = {
  id: string;
  name: string;
  available: number[];
  /** Disponibilidade vespertina opcional para professores (30 horários: 5 dias × 6 aulas). Ausente = sempre disponível à tarde. */
  afternoonAvailable?: number[];
  description?: string;
  module?: string;
};
/** Localização física da sala é independente de seu nome. Registros antigos são compatíveis. */
export function roomFields(room: Resource): {name: string; module: string} {
  return {name:room.name,module:typeof room.module === 'string' ? room.module : ''};
}
export function roomLabel(room: Resource): string {
  const {name,module} = roomFields(room);
  return module.trim() ? name + ' - ' + module : name;
}

export type Subject = {
  id: string;
  name: string;
  /** Código da disciplina (ex.: MAT101). Obrigatório no cadastro; registros antigos podem não ter. */
  code?: string;
};
/** Código normalizado: sem espaços nas pontas, em maiúsculas. Aceita A-Z, 0-9, espaço, ponto, hífen e sublinhado (1 a 20 caracteres). */
export const SUBJECT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9 ._-]{0,19}$/;
export const SUBJECT_CODE_HELP = 'Use letras (sem acento), números, espaço, ponto, hífen ou sublinhado, até 20 caracteres.';
export function normalizeSubjectCode(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}
export function subjectLabel(subject: {name: string; code?: string}): string {
  const code = typeof subject.code === 'string' ? subject.code.trim() : '';
  return code ? code + ' · ' + subject.name : subject.name;
}
export type Cohort = {
  id: string;
  name: string;
  stage: number;
  room: string;
};
export type Offer = {
  id: string;
  subject: string;
  teacher: string;
  secondTeacher?: string;
  /** Para ofertas matutinas, ID da turma. Para ofertas vespertinas, vazio ('' — sem vínculo com turma). */
  cohort: string;
  period: string;
  /** Carga total de períodos ministrados (normal + prática). */
  load: number;
  /** Ausente em ofertas antigas: toda a carga é normal. */
  practiceLoad?: number;
  splitPractice?: boolean;
  /** Parceira de rodízio obrigatório (vínculo recíproco). */
  rotationPartner?: string;
  practiceRoom?: string | null;
  practiceAfternoon?: boolean;
  /** Quando true, a oferta pertence à grade vespertina (13:00–18:20). Ausente ou false = matutina. */
  afternoon?: boolean;
  /** Sala selecionada para a oferta vespertina. */
  room?: string | null;
};
export type Graduate = {
  id: string;
  name: string;
  period: string;
  subjects: string[];
  active: boolean;
};
export type Lesson = {
  id: string;
  offer: string;
  day: number;
  slot: number;
  length: number;
  room: string;
  locked: boolean;
  kind?: 'normal' | 'practice';
  /** Identificador da repetição prática dentro de uma oferta, sem associação a alunos. */
  practiceSession?: 1 | 2;
  practiceAfternoon?: boolean;
};
export function offerTeachers(o: Offer): string[] {
  return o.secondTeacher ? [o.teacher, o.secondTeacher] : [o.teacher];
}
export function offerTeacherLabel(d: DB, o: Offer): string {
  return offerTeachers(o).map(id => d.teachers.find(t => t.id === id)?.name ?? 'Professor não cadastrado').join(' / ');
}
/** Preserva a carga normal conforme o armazenamento histórico. */
export function storedOfferLoads(o: Offer) {
  const practice = o.practiceLoad ?? 0;
  return {normal:o.load-practice,practice};
}
/** Compatibilidade: o formato anterior com 2 períodos em uma prática dividida
 * é interpretado como 2 por aluno na geração atual; não reescreve os dados. */
export function isLegacySplitLoad(o: Offer): boolean {
  return o.splitPractice===true && o.practiceLoad===2;
}
export function offerLoads(o: Offer) {
  const loads=storedOfferLoads(o);
  return {normal:loads.normal,practice:isLegacySplitLoad(o)?loads.practice*2:loads.practice};
}
export function offerTotal(o: Offer) {
  const {normal,practice}=offerLoads(o);
  return normal+practice;
}
/** Regras de geração; a leitura de backups antigos não é bloqueada. */
export function practiceRuleIssues(offers: Offer[]) {
  const issues: {offer: string; reason: string}[]=[];
  for (const o of offers) {
    if (o.splitPractice && offerLoads(o).practice!==4)
      issues.push({offer:o.id,reason:'Revise a oferta: informe 2 períodos práticos por aluno. P1 e P2 exigem 100 minutos cada.'});
    if (!o.rotationPartner) continue;
    const p=offers.find(a=>a.id===o.rotationPartner);
    if (!p || p.id===o.id || p.rotationPartner!==o.id || !o.splitPractice || !p.splitPractice ||
        !o.cohort || o.cohort!==p.cohort || o.period!==p.period || o.subject===p.subject ||
        partIsAfternoon(o,'practice')!==partIsAfternoon(p,'practice'))
      issues.push({offer:o.id,reason:'Rodízio inválido: escolha outra disciplina com prática dividida na mesma turma, período e turno.'});
    else if (offerTeachers(o).some(id=>offerTeachers(p).includes(id)) || (!!o.practiceRoom && o.practiceRoom===p.practiceRoom))
      issues.push({offer:o.id,reason:'Rodízio exige professores e laboratórios distintos.'});
  }
  return issues;
}
export function practiceRotationPairs(offers: Offer[]): [Offer,Offer][] {
  const invalid=new Set(practiceRuleIssues(offers).map(i=>i.offer));
  return offers.flatMap((o): [Offer,Offer][] => {
    const p=offers.find(a=>a.id===o.rotationPartner);
    return p && p.rotationPartner===o.id && o.id<p.id && !invalid.has(o.id) && !invalid.has(p.id) ? [[o,p]] : [];
  });
}
export function rotationScheduleIssues(d: DB, lessons: Lesson[], focus?: Set<string>): string[] {
  const issues: string[]=[];
  for (const [a,b] of practiceRotationPairs(d.offers)) {
    const ls=lessons.filter(l=>(l.offer===a.id||l.offer===b.id)&&lessonKind(l)==='practice');
    if (focus && !ls.some(l=>focus.has(l.id))) continue;
    const title=[a,b].map(o=>d.subjects.find(s=>s.id===o.subject)?.name||o.subject).join(' / ');
    for (const session of [1,2]) {
      const x=ls.find(l=>l.offer===a.id&&l.practiceSession===session);
      const y=ls.find(l=>l.offer===b.id&&l.practiceSession===session);
      if (x&&y&&(x.day!==y.day||x.slot!==y.slot||x.length!==2||y.length!==2))
        issues.push('Rodízio '+title+': as duas P'+session+' devem coincidir no mesmo bloco de 100 minutos.');
    }
    const first=ls.filter(l=>l.practiceSession===1), second=ls.filter(l=>l.practiceSession===2);
    if (first.some(x=>second.some(y=>x.day!==y.day||Math.abs(x.slot-y.slot)!==2)))
      issues.push('Rodízio '+title+': P1 e P2 devem ocupar blocos consecutivos no mesmo dia.');
  }
  return issues;
}
/** Condições necessárias da agenda do docente, antes de combinar salas, turmas e cadeados. */
export function semesterTeacherIssues(db: DB, period: string) {
  const issues: {teacher: string; afternoon: boolean; offers: string[]; reasons: string[]}[] = [];
  const offers = db.offers.filter(o => o.period === period);
  for (const teacher of db.teachers) for (const afternoon of [false,true]) {
    let doubles=0;
    const linked = new Set<string>(), reasons: string[]=[];
    for (const o of offers.filter(o=>offerTeachers(o).includes(teacher.id))) {
      const loads=offerLoads(o);
      for (const kind of ['normal','practice'] as const) {
        if (!loads[kind] || partIsAfternoon(o,kind)!==afternoon) continue;
        linked.add(o.id);
        const sessions = kind==='practice' && o.splitPractice ? 2 : 1;
        const load=loads[kind]/sessions;
        const title=db.subjects.find(s=>s.id===o.subject)?.name || o.subject;
        if (sessions===2 && loads[kind]!==4) {
          reasons.push(title+': P1 e P2 exigem 100 minutos cada (4 períodos práticos no total).');
          continue;
        }
        if (load%2) reasons.push(title+' tem carga ímpar para aulas em duplas.');
        doubles+=Math.floor(load/2)*sessions;
      }
    }
    if (!linked.size) continue;
    const slots=afternoon ? teacherAfternoonAvailable(teacher) : teacher.available;
    let complete=0;
    for (let i=0;i<30;i+=2) if (slots[i] && slots[i+1]) complete++;
    const available=slots.filter(Boolean).length;
    if (doubles>complete) reasons.push('Blocos de 100 minutos exigidos: '+doubles+'. Com '+available+' períodos marcados, há '+complete+' duplas completas. Déficit: '+(doubles-complete)+'.');
    if (reasons.length) issues.push({teacher:teacher.id,afternoon,offers:[...linked],reasons});
  }
  return issues;
}
export function validateDoubleBlocks(d: DB, offers: Offer[], fixed: Lesson[]) {
  const title = (o: Offer) => d.subjects.find(s => s.id === o.subject)?.name ?? o.subject;
  const issues: string[] = [];
  for (const o of offers) {
    const {normal,practice} = offerLoads(o);
    if (normal % 2) issues.push(title(o) + ': ' + normal + ' períodos normais. Informe uma quantidade par.');
    if (!o.splitPractice && practice % 2) issues.push(title(o) + ': informe uma quantidade par de períodos práticos.');
  }
  for (const issue of practiceRuleIssues(offers)) {
    const offer=offers.find(o=>o.id===issue.offer)!;
    issues.push(title(offer)+': '+issue.reason);
  }
  for (const lesson of fixed) {
    const offer = offers.find(o => o.id === lesson.offer);
    if (lesson.length !== 2) {
      issues.push((offer ? title(offer) : 'Oferta') + ': há uma aula avulsa fixada. Retire o cadeado antes de gerar.');
    }
  }
  if (issues.length) throw Error('A geração exige blocos de dois períodos.\n' + [...new Set(issues)].join('\n'));
}
export function practiceBlock(lesson: Pick<Lesson, 'slot'>): number {
  return Math.floor(lesson.slot / 2);
}
export function partIsAfternoon(offer: Offer, kind: 'normal' | 'practice'): boolean {
  return isAfternoon(offer) || (kind === 'practice' && offer.practiceAfternoon === true);
}
export function lessonIsAfternoon(offer: Offer | undefined, lesson: Lesson): boolean {
  return isAfternoon(offer) || (lessonKind(lesson) === 'practice' && lesson.practiceAfternoon === true);
}
function splitBlockConflict(a: Offer, la: Lesson, b: Offer, lb: Lesson): boolean {
  return a.cohort === b.cohort && isSplitPractice(a, la) && isSplitPractice(b, lb) &&
    !!la.practiceSession && !!lb.practiceSession && la.practiceSession !== lb.practiceSession &&
    la.day === lb.day && practiceBlock(la) === practiceBlock(lb);
}
export function offerLocation(o: Offer, kind: 'normal' | 'practice'): string | null | undefined {
  return kind === 'practice' ? o.practiceRoom : o.room;
}
/** Identifica incompatibilidades de cadeados sem alterar cadastros ou horários. */
export function fixedOfferIssues(db: DB, offers: Offer[], fixed: Lesson[]): string[] {
  const issues: string[] = [];
  const location = (id: string) => {
    if (!id) return 'Sem local definido';
    const room = db.rooms.find(r => r.id === id);
    return room ? roomLabel(room) : 'Local não cadastrado';
  };
  const context = (o: Offer, l: Lesson) => {
    const subject = db.subjects.find(s => s.id === o.subject)?.name || o.subject;
    const cohort = db.cohorts.find(c => c.id === o.cohort)?.name;
    const afternoon = lessonIsAfternoon(o,l);
    const times = shiftTimes(afternoon);
    const start = times[l.slot]?.split('–')[0];
    const end = times[l.slot+l.length-1]?.split('–')[1];
    const when = start && end ? (weekDays[l.day] || 'Dia inválido') + ', ' + start + '–' + end : lessonWhen(l.day,l.slot,afternoon);
    const kind = lessonKind(l) === 'normal' ? 'Teórica' : l.practiceSession ? 'Prática P' + l.practiceSession : 'Prática sem divisão';
    return [subject, cohort ? 'Turma ' + cohort : 'Oferta sem turma', kind, when].join(' · ');
  };
  for (const o of offers) {
    const locks = fixed.filter(l=>l.offer===o.id);
    for (const l of locks) {
      const required = offerLocation(o,lessonKind(l));
      if (required === null ? l.room !== '' : required && l.room !== required) {
        const field = lessonKind(l)==='practice' ? 'Laboratório' : 'Sala';
        issues.push(context(o,l) + ' — ' + field + ' fixado: ' + location(l.room) + '. Local exigido pela oferta: ' + location(required || '') + '. Destrave a aula e corrija seu local ou revise o cadastro da oferta.');
      }
      if (lessonKind(l)==='practice' && Boolean(l.practiceSession)!==Boolean(o.splitPractice)) {
        issues.push(context(o,l) + ' — A oferta exige ' + (o.splitPractice ? 'práticas divididas em P1 e P2' : 'prática sem divisão de turma') + '. Retire o cadeado para permitir a geração conforme o cadastro.');
      }
    }
    const loads = offerLoads(o);
    const groups: {kind:'normal'|'practice';session?:number;limit:number}[] = [
      {kind:'normal',limit:loads.normal},
      ...(o.splitPractice ? [{kind:'practice' as const,session:1,limit:loads.practice/2},{kind:'practice' as const,session:2,limit:loads.practice/2}] : [{kind:'practice' as const,limit:loads.practice}])
    ];
    for (const g of groups) {
      const lessons = locks.filter(l=>lessonKind(l)===g.kind&&l.practiceSession===g.session);
      const total = lessons.reduce((n,l)=>n+l.length,0);
      if (total > g.limit) issues.push(context(o,lessons[0]) + ' — Carga fixada: ' + total + ' períodos; carga cadastrada: ' + g.limit + '. Aulas envolvidas: ' + lessons.map(l=>lessonWhen(l.day,l.slot,lessonIsAfternoon(o,l))).join('; ') + '. Retire os cadeados excedentes ou confira a carga da oferta.');
    }
  }
  return issues;
}
export function lessonKind(l: Lesson): 'normal' | 'practice' {
  return l.kind === 'practice' ? 'practice' : 'normal';
}
export function isSplitPractice(o: Offer, l: Lesson): boolean {
  return o.splitPractice === true && lessonKind(l) === 'practice';
}
export function canShareCohort(a: Offer, la: Lesson, b: Offer, lb: Lesson): boolean {
  return a.cohort === b.cohort && a.subject !== b.subject &&
    !offerTeachers(a).some(id=>offerTeachers(b).includes(id)) && (!la.room || !lb.room || la.room !== lb.room) &&
    (!a.rotationPartner && !b.rotationPartner || a.rotationPartner===b.id && b.rotationPartner===a.id) &&
    isSplitPractice(a, la) && isSplitPractice(b, lb) &&
    !!la.practiceSession && la.practiceSession === lb.practiceSession;
}
export type Plan = {
  id: string;
  name: string;
  period: string;
  lessons: Lesson[];
  created: string;
};
export type DB = {
  revision: number;
  periods: string[];
  rooms: Resource[];
  teachers: Resource[];
  subjects: Subject[];
  cohorts: Cohort[];
  offers: Offer[];
  graduates: Graduate[];
  plans: Plan[];
};
export type RecordKind = 'offers' | 'subjects' | 'teachers' | 'rooms' | 'cohorts' | 'graduates';
export function previewDeletion(db: DB, kind: RecordKind, id: string) {
  const next=structuredClone(db);
  const item=next[kind].find(x=>x.id===id);
  if (!item) throw Error('O cadastro já foi excluído.');
  const offerName=(o: Offer)=>[next.subjects.find(s=>s.id===o.subject)?.name,
    next.cohorts.find(c=>c.id===o.cohort)?.name || 'Vespertina',o.period].join(' · ');
  const title='subject' in item ? offerName(item) : item.name;
  const impact:string[]=[];
  const removed=new Set<string>();
  for (const o of next.offers) {
    if ((kind==='offers' && o.id===id) || (kind==='subjects' && o.subject===id) ||
        (kind==='teachers' && o.teacher===id) || (kind==='cohorts' && o.cohort===id)) {
      removed.add(o.id);
      if (kind!=='offers') impact.push('Excluir oferta: '+offerName(o));
    } else if (kind==='teachers' && o.secondTeacher===id) {
      delete o.secondTeacher;
      impact.push('Retirar segundo professor: '+offerName(o));
    } else if (kind==='rooms') {
      if (o.room===id) { o.room=null; impact.push('Deixar sem sala: '+offerName(o)); }
      if (o.practiceRoom===id) { o.practiceRoom=null; impact.push('Deixar sem laboratório: '+offerName(o)); }
    }
  }
  next.plans=next.plans.filter(p=>{
    if (!p.lessons.some(l=>removed.has(l.offer) || (kind==='rooms' && l.room===id))) return true;
    impact.push('Apagar alternativa inteira: '+p.name+' · '+p.period);
    return false;
  });
  if (kind==='rooms') for (const c of next.cohorts.filter(c=>c.room===id)) {
    c.room=''; impact.push('Usar sala automática na turma '+c.name);
  }
  if (kind==='subjects') for (const g of next.graduates.filter(g=>g.subjects.includes(id))) {
    g.subjects=g.subjects.filter(s=>s!==id);
    impact.push('Retirar disciplina das pendências de '+g.name+' · '+g.period);
  }
  next.offers=next.offers.filter(o=>!removed.has(o.id));
  for (const o of next.offers) if (o.rotationPartner && removed.has(o.rotationPartner)) {
    delete o.rotationPartner;
    impact.push('Desvincular rodízio: '+offerName(o));
  }
  if (kind!=='offers') {
    const index=next[kind].findIndex(x=>x.id===id);
    next[kind].splice(index,1);
  }
  return {next,title,impact};
}
export const times = ['07:30–08:20', '08:20–09:10', '09:20–10:10', '10:10–11:00', '11:00–11:50', '11:50–12:40'];
export const afternoonTimes = ['13:00–13:50', '13:50–14:40', '14:40–15:30', '15:30–16:30', '16:40–17:20', '17:20–18:20'];
export function isAfternoon(offer?: { afternoon?: boolean }): boolean {
  return Boolean(offer?.afternoon);
}
export function shiftTimes(afternoon = false): string[] {
  return afternoon ? afternoonTimes : times;
}
export function teacherAfternoonAvailable(teacher: Resource): number[] {
  return Array.isArray(teacher.afternoonAvailable) && teacher.afternoonAvailable.length === 30
    ? teacher.afternoonAvailable
    : Array(30).fill(1);
}
export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
export function empty(period = new Date().getFullYear()+'.'+(new Date().getMonth()<6?'1':'2')): DB { return { revision: 0, periods: [period], rooms: [], teachers: [], subjects: [], cohorts: [], offers: [], graduates: [], plans: [] }; }
const weekDays = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira'];
function lessonWhen(day: number, slot: number, afternoon = false): string {
  const dayName = weekDays[day] || 'Dia inválido (' + day + ')';
  return dayName + ', ' + (shiftTimes(afternoon)[slot] || 'horário inválido (' + slot + ')');
}

/** O que será removido junto com um período letivo. Salas, professores, disciplinas e turmas não pertencem a um período. */
export function periodImpact(d: DB, period: string) {
  const plans = d.plans.filter(p => p.period === period);
  return {
    offers: d.offers.filter(o => o.period === period).length,
    graduates: d.graduates.filter(g => g.period === period).length,
    plans: plans.length,
    lessons: plans.reduce((n, p) => n + p.lessons.length, 0)
  };
}
/** Devolve uma cópia sem o período e sem as ofertas, formandos e alternativas dele. Não altera o original. */
export function deletePeriod(d: DB, period: string): DB {
  if (!d.periods.includes(period))
    throw Error('O período ' + period + ' não está cadastrado.');
  if (d.periods.length <= 1)
    throw Error('Não é possível excluir o único período letivo. Cadastre outro período antes.');
  const next = structuredClone(d);
  next.periods = next.periods.filter(p => p !== period);
  next.offers = next.offers.filter(o => o.period !== period);
  next.graduates = next.graduates.filter(g => g.period !== period);
  next.plans = next.plans.filter(p => p.period !== period);
  return next;
}
function validationError(local: string, _field: string, problem: string, _solution: string): never {
  const subject = local
    .replace(/^(Salas|Professores|Disciplinas|Turmas \/ etapas|Ofertas de disciplinas|Formandos) — /, '')
    .replace(/^Quadro de horários — /, 'Grade ')
    .replace(/ \(ID [^)]+\)/g, '')
    .replace(/ · (?:Segunda|Terça|Quarta|Quinta|Sexta)-feira[^:]*/, '');
  throw Error(subject + ': ' + problem);
}
export function validate(d: DB) {
  if (!d || !Number.isInteger(d.revision))
    validationError('Dados e backup', 'Revisão do banco', 'Banco inválido: número de revisão ausente ou incorreto.', 'Restaure um backup válido ou reabra os dados originais.');
  if (!Array.isArray(d.periods) || !d.periods.length)
    validationError('Períodos letivos', 'Período', 'Nenhum período letivo foi cadastrado.', 'Cadastre um período no formato AAAA.1 ou AAAA.2.');
  const periods = new Set<string>();
  for (const p of d.periods) {
    if (typeof p !== 'string' || !/^\d{4}\.[12]$/.test(p))
      validationError('Períodos letivos', 'Período', 'Período inválido: "' + String(p) + '".', 'Use AAAA.1 ou AAAA.2.');
    if (periods.has(p))
      validationError('Períodos letivos', 'Período', 'O período ' + p + ' foi cadastrado duas vezes.', 'Remova o período repetido.');
    periods.add(p);
  }
  const collections: {key: keyof DB; label: string}[] = [
    {key:'rooms',label:'Salas'}, {key:'teachers',label:'Professores'},
    {key:'subjects',label:'Disciplinas'}, {key:'cohorts',label:'Turmas / etapas'},
    {key:'offers',label:'Ofertas de disciplinas'}, {key:'graduates',label:'Formandos'},
    {key:'plans',label:'Quadro de horários'}
  ];
  for (const {key,label} of collections) {
    const list = d[key];
    if (!Array.isArray(list) || list.length > 1000)
      validationError(label, 'Registros', 'Coleção inválida: ' + key + ' (ausente ou com mais de 1000 registros).', 'Verifique o arquivo de dados ou restaure um backup válido.');
    const ids = new Set<string>();
    for (const x of list as {id:string;name?:string}[]) {
      const where = label + ' — ' + (x?.name || 'registro sem nome') + ' (ID ' + String(x?.id) + ')';
      if (!x || typeof x.id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(x.id))
        validationError(where, 'Identificador', 'ID inválido.', 'Restaure um backup íntegro; o identificador deve ter letras, números, _ ou -.');
      if (ids.has(x.id))
        validationError(where, 'Identificador', 'O ID "' + x.id + '" está duplicado em ' + label + '.', 'Remova ou corrija o registro duplicado no arquivo de dados.');
      ids.add(x.id);
    }
  }
  const display = (key: 'rooms' | 'teachers' | 'subjects' | 'cohorts', id: string) =>
    d[key].find(x => x.id === id)?.name || 'ID "' + String(id) + '"';
  const has = (key: 'rooms' | 'teachers' | 'subjects' | 'cohorts', id: string) => d[key].some(x => x.id === id);
  for (const room of d.rooms) {
    if (room.module !== undefined && (typeof room.module !== 'string' || room.module.length > 200))
      validationError('Salas — ' + room.name, 'Módulo', 'O módulo da sala deve ter até 200 caracteres.', 'Informe um módulo válido.');
  }
  for (const [kind,label] of [['rooms','Salas'],['teachers','Professores']] as const) {
    for (const r of d[kind]) {
      const local = label + ' — ' + r.name;
      if (!Array.isArray(r.available) || r.available.length !== 30)
        validationError(local, 'Disponibilidade semanal', 'A disponibilidade deve conter exatamente 30 horários (5 dias × 6 aulas).', 'Abra o cadastro, revise a disponibilidade e salve novamente.');
      const invalid = r.available.findIndex(value => value !== 0 && value !== 1);
      if (invalid !== -1)
        validationError(local, 'Disponibilidade semanal', 'A disponibilidade semanal está incorreta.', 'Marque ou desmarque o horário correspondente.');
      if (kind === 'teachers' && r.afternoonAvailable !== undefined) {
        if (!Array.isArray(r.afternoonAvailable) || r.afternoonAvailable.length !== 30)
          validationError(local, 'Disponibilidade vespertina', 'A disponibilidade vespertina deve conter exatamente 30 horários (5 dias × 6 aulas).', 'Abra o cadastro, revise a disponibilidade vespertina e salve novamente.');
        const invalidAfternoon = r.afternoonAvailable.findIndex(value => value !== 0 && value !== 1);
        if (invalidAfternoon !== -1)
          validationError(local, 'Disponibilidade vespertina', 'A disponibilidade vespertina está incorreta.', 'Marque ou desmarque o horário correspondente.');
      }
    }
  }
  for (const {key,label} of collections.filter(x => x.key !== 'offers') as {key:'rooms'|'teachers'|'subjects'|'cohorts'|'graduates'|'plans';label:string}[]) {
    for (const r of d[key] as {id:string;name:string}[]) {
      if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 200)
        validationError(label + ' — ' + (r.name || 'registro sem nome') + ' (ID ' + r.id + ')', 'Nome', 'Nome obrigatório, até 200 caracteres.', 'Preencha um nome válido, sem deixá-lo em branco.');
    }
  }
  const codes = new Map<string, string>();
  for (const sub of d.subjects) {
    if (sub.code === undefined || sub.code === null || sub.code === '')
      continue; // registros anteriores à exigência do código continuam válidos
    const code = normalizeSubjectCode(sub.code);
    if (typeof sub.code !== 'string' || !SUBJECT_CODE_PATTERN.test(code))
      validationError('Disciplinas — ' + sub.name, 'Código', 'O código "' + String(sub.code) + '" é inválido. ' + SUBJECT_CODE_HELP, 'Edite a disciplina e informe um código válido.');
    const owner = codes.get(code);
    if (owner !== undefined)
      validationError('Disciplinas — ' + sub.name, 'Código', 'O código ' + code + ' já pertence à disciplina ' + owner + '.', 'Use um código diferente para cada disciplina.');
    codes.set(code, sub.name);
  }
  for (const c of d.cohorts) {
    if (!Number.isInteger(c.stage) || c.stage <= 0)
      validationError('Turmas / etapas — ' + c.name, 'Semestre do curso', 'O semestre da turma está incorreto.', 'Informe um número inteiro maior que zero.');
    if (c.room && !has('rooms', c.room))
      validationError('Turmas / etapas — ' + c.name, 'Sala preferencial', 'A sala "' + c.room + '" não está cadastrada.', 'Selecione uma sala existente ou Automática.');
  }
  for (const o of d.offers) {
    const afternoon = isAfternoon(o);
    const localTarget = afternoon ? (o.room ? display('rooms', o.room) : 'Vespertina') : display('cohorts', o.cohort);
    const local = 'Ofertas de disciplinas — ' + display('subjects',o.subject) + ' / ' + localTarget + ' (ID ' + o.id + ')';
    if (!has('subjects',o.subject))
      validationError(local,'Disciplina','A disciplina selecionada não está cadastrada.', 'Selecione uma disciplina cadastrada.');
    if (o.secondTeacher !== undefined && (typeof o.secondTeacher !== 'string' ||
        !has('teachers', o.secondTeacher) || o.secondTeacher === o.teacher))
      validationError(local,'Segundo professor','Selecione outro professor cadastrado.', 'Informe um professor diferente do principal.');
    if (!has('teachers',o.teacher))
      validationError(local,'Professor','O professor selecionado não está cadastrado.', 'Selecione um professor cadastrado.');
    if (o.afternoon !== undefined && typeof o.afternoon !== 'boolean')
      validationError(local,'Turno','A marcação de grade vespertina está incorreta.', 'Marque ou desmarque a opção Vespertina.');
    if (afternoon) {
      // Ofertas vespertinas anteriores à seleção de sala continuam abrindo o banco sem erro; novas exigem sala no formulário.
      if (o.room && !has('rooms', o.room))
        validationError(local,'Sala','A sala selecionada para a oferta vespertina não está cadastrada.', 'Selecione uma sala cadastrada.');
      if (o.cohort && !has('cohorts', o.cohort))
        validationError(local,'Turma','A turma informada não está cadastrada.', 'Remova ou selecione uma turma válida.');
    } else {
      if (!has('cohorts',o.cohort))
        validationError(local,'Turma','A turma selecionada não está cadastrada.', 'Selecione uma turma cadastrada.');
      if (o.room && !has('rooms', o.room))
        validationError(local,'Sala','A sala selecionada não está cadastrada.', 'Selecione uma sala cadastrada.');
    }
    if (!d.periods.includes(o.period))
      validationError(local,'Período letivo','O período "' + o.period + '" não existe.', 'Selecione um período letivo cadastrado.');
    if (!Number.isInteger(o.load) || o.load <= 0 || o.load > 30)
      validationError(local,'Aulas semanais de 50 minutos','A carga semanal deve ter de 1 a 30 aulas.', 'Informe um número inteiro de 1 a 30.');
    const practical = o.practiceLoad ?? 0;
    if (!Number.isInteger(practical) || practical < 0 || practical > o.load)
      validationError(local,'Aulas práticas','Carga prática inválida.', 'Informe uma quantidade entre zero e a carga total.');
    if (o.rotationPartner !== undefined && (typeof o.rotationPartner !== 'string' || !o.rotationPartner))
      validationError(local,'Rodízio','Identificador de oferta parceira inválido.', 'Revise a oferta.');
    if (o.splitPractice !== undefined && typeof o.splitPractice !== 'boolean')
      validationError(local,'Divisão de turma','Marcação inválida.', 'Marque ou desmarque a divisão.');
    if (o.splitPractice && (practical === 0 || practical % 2 !== 0))
      validationError(local,'Divisão de turma','A carga prática dividida deve ser positiva e par.', 'Informe cargas iguais para as duas metades.');
    if (o.practiceAfternoon !== undefined && (typeof o.practiceAfternoon !== 'boolean' ||
        (o.practiceAfternoon && (!practical || afternoon))))
      validationError(local,'Práticas à tarde','A opção exige uma oferta de turma com aulas práticas.', 'Revise o turno e a carga prática.');
    if (afternoon && (practical || o.splitPractice || o.practiceRoom))
      validationError(local,'Turno','Aulas práticas são configuradas apenas pela manhã.', 'Desmarque as opções práticas.');
    if (o.practiceRoom != null && (typeof o.practiceRoom !== 'string' || (o.practiceRoom && !has('rooms',o.practiceRoom))))
      validationError(local,'Laboratório','O laboratório não está cadastrado.', 'Selecione uma sala cadastrada.');
  }
  for (const c of d.cohorts) for (const p of d.periods) for (const afternoon of [false, true]) {
    const offers = d.offers.filter(o => o.cohort === c.id && o.period === p && !isAfternoon(o));
    const practical = offers.filter(o => partIsAfternoon(o, 'practice') === afternoon);
    const splitLoads = practical.filter(o => o.splitPractice).map(o => storedOfferLoads(o).practice);
    const split = splitLoads.reduce((n, load) => n + load, 0);
    const largest = Math.max(0, ...splitLoads);
    const normal = afternoon ? 0 : offers.reduce((n, o) => n + storedOfferLoads(o).normal, 0);
    const total = normal + practical.reduce((n, o) => n + storedOfferLoads(o).practice, 0)
      - split + Math.max(largest, Math.ceil(split / 2));
    if (total > 30)
      validationError('Turmas / etapas — ' + c.name + ' · ' + p, 'Aulas semanais de 50 minutos', 'A turma tem ' + total + ' aulas por semana ' + (afternoon ? 'à tarde' : 'pela manhã') + '. O limite é 30.', 'Reduza a carga de uma das ofertas dessa turma até o total ser no máximo 30.');
  }
  for (const r of d.rooms) for (const p of d.periods) {
    const total = d.offers.filter(o => o.period === p).reduce((n, o) => n +
      (isAfternoon(o) && o.room === r.id ? storedOfferLoads(o).normal : 0) +
      (o.practiceAfternoon && o.practiceRoom === r.id ? storedOfferLoads(o).practice : 0), 0);
    if (total > 30)
      validationError('Salas — ' + roomLabel(r) + ' · ' + p, 'Aulas semanais de 50 minutos', 'A sala tem ' + total + ' aulas vespertinas por semana. O limite é 30.', 'Distribua parte das ofertas vespertinas em outra sala ou reduza a carga.');
  }
  for (const g of d.graduates) {
    const local = 'Formandos — ' + g.name;
    if (typeof g.active !== 'boolean')
      validationError(local,'Ativo','O estado do formando está incorreto.', 'Marque ou desmarque a opção de considerar no planejamento.');
    if (!d.periods.includes(g.period))
      validationError(local,'Período letivo','O período "' + g.period + '" não existe.', 'Vincule o formando a um período cadastrado.');
    if (!Array.isArray(g.subjects))
      validationError(local,'Disciplinas necessárias','A lista de disciplinas está incorreta.', 'Selecione as disciplinas necessárias novamente.');
    for (const subject of g.subjects) {
      if (!has('subjects',subject))
        validationError(local,'Disciplinas necessárias','A disciplina ' + subject + ' não está cadastrada.', 'Remova a referência ou cadastre a disciplina.');
    }
    if (new Set(g.subjects).size !== g.subjects.length)
      validationError(local,'Disciplinas necessárias','A mesma disciplina foi selecionada duas vezes.', 'Deixe cada disciplina marcada apenas uma vez.');
  }
  for (const p of d.plans) {
    const local = 'Quadro de horários — ' + p.name;
    if (!d.periods.includes(p.period))
      validationError(local,'Período letivo','O período "' + p.period + '" não existe.', 'Selecione um período válido para a grade.');
    if (!Array.isArray(p.lessons) || p.lessons.length > 1500)
      validationError(local,'Aulas','A lista de aulas da grade está inválida.', 'Restaure um backup consistente.');
    const ids = new Set<string>();
    for (const l of p.lessons) {
      const offer = d.offers.find(o => o.id === l?.offer);
      const row = local + ' — ' + (offer ? display('subjects',offer.subject) : 'disciplina desconhecida');
      if (!l || typeof l.id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(l.id))
        validationError(row,'Identificador da aula','Aula inválida: identificador ausente ou incorreto.', 'Restaure um backup íntegro.');
      if (ids.has(l.id))
        validationError(row,'Identificador da aula','Aula duplicada (ID ' + l.id + ').', 'Remova a duplicação no arquivo de dados.');
      ids.add(l.id);
      if (!offer || offer.period !== p.period)
        validationError(row,'Oferta','A disciplina não tem uma oferta válida neste período.', 'Verifique a oferta e o período da grade.');
      if (l.room !== '' && !has('rooms',l.room))
        validationError(row,'Sala','A sala selecionada não está cadastrada.', 'Selecione uma sala cadastrada para a aula.');
      if (!Number.isInteger(l.day) || l.day < 0 || l.day >= 5)
        validationError(row,'Dia','O dia da aula está incorreto.', 'Selecione um dia entre segunda e sexta.');
      if (!Number.isInteger(l.slot) || l.slot < 0 || l.slot >= 6)
        validationError(row,'Horário','O horário da aula está incorreto.', 'Use um dos seis horários válidos da grade.');
      if (!Number.isInteger(l.length) || l.length < 1 || l.length > 2 || l.slot + l.length > 6)
        validationError(row,'Duração','A duração da aula está incorreta.', 'Use uma aula simples ou dupla dentro do mesmo dia.');
      if (l.kind !== undefined && l.kind !== 'normal' && l.kind !== 'practice')
        validationError(row,'Tipo de aula','Tipo de aula inválido.', 'Selecione normal ou prática.');
      if (l.practiceSession !== undefined && (lessonKind(l)!=='practice' || (l.practiceSession!==1 && l.practiceSession!==2)))
        validationError(row,'Sessão prática','Identificador de sessão inválido.', 'Restaure um backup consistente.');
      if (l.practiceAfternoon !== undefined && (typeof l.practiceAfternoon !== 'boolean' || lessonKind(l) !== 'practice'))
        validationError(row,'Turno da prática','Identificador de turno inválido.', 'Restaure um backup consistente.');
      if (typeof l.locked !== 'boolean')
        validationError(row,'Bloco fixo','O cadeado da aula está com um valor incorreto.', 'Restaure uma grade válida ou recrie a aula.');
    }
  }
}
function overlap(a: Lesson, b: Lesson) { return a.day === b.day && a.slot < b.slot + b.length && b.slot < a.slot + a.length; }
function consecutiveTheoryBlocks(a: Pick<Lesson, 'day' | 'slot' | 'length'>,
    b: Pick<Lesson, 'day' | 'slot' | 'length'>): boolean {
  return a.day === b.day && a.length === 2 && b.length === 2 && Math.abs(a.slot - b.slot) === 2;
}
function weeklySlot(day: number, slot: number, afternoon: boolean) {
  return day * 12 + Number(afternoon) * 6 + slot;
}
export function hardIssues(d: DB, lessons: Lesson[], focus?: Set<string>, checkSessionLength=true): string[] {
  const issues = new Set<string>();
  for (let i = 0; i < lessons.length; i++) {
    const a = lessons[i], o = d.offers.find(x => x.id === a.offer);
    if (!o) {
      issues.add('Uma aula está ligada a uma disciplina que não está cadastrada.');
      continue;
    }
    const r = d.rooms.find(x => x.id === a.room);
    const teachers = offerTeachers(o).map(id=>d.teachers.find(x=>x.id===id));
    if ((!r && a.room !== '') || teachers.some(t=>!t)) {
      issues.add((d.subjects.find(x => x.id === o.subject)?.name || o.subject) + ': ' + (teachers.some(t=>!t) ? 'o professor não está cadastrado.' : 'a sala não está cadastrada.'));
      continue;
    }
    if ((!focus || focus.has(a.id)) && (a.day < 0 || a.day > 4 || a.slot < 0 || a.slot + a.length > 6 || (a.length === 2 && a.slot % 2 !== 0)))
      issues.add((d.subjects.find(x => x.id === o.subject)?.name || o.subject) + ': aula dupla fora de um bloco permitido.');
    const afternoon = lessonIsAfternoon(o, a);
    if (checkSessionLength && isSplitPractice(o,a) && (a.length!==2 || !a.practiceSession) && (!focus || focus.has(a.id)))
      issues.add((d.subjects.find(s=>s.id===o.subject)?.name || o.subject)+': P1 e P2 exigem um bloco de 100 minutos cada.');
    if (lessonKind(a) === 'practice' && (isAfternoon(o) || afternoon !== partIsAfternoon(o, 'practice')) && (!focus || focus.has(a.id)))
      issues.add((d.subjects.find(s => s.id === o.subject)?.name || o.subject) + ': prática fora do turno configurado. Regenere a grade.');
    for (let k = 0; k < a.length && (!focus || focus.has(a.id)); k++) {
      // Salas são sempre consideradas disponíveis no turno vespertino.
      if (!afternoon && r && !r.available[a.day * 6 + a.slot + k])
        issues.add((d.subjects.find(x=>x.id===o.subject)?.name || o.subject) + ': a sala ' + roomLabel(r) + ' não está marcada como disponível no cadastro.');
      for (const t of teachers) {
        const available = afternoon ? teacherAfternoonAvailable(t!) : t!.available;
        if (!available[a.day * 6 + a.slot + k])
          issues.add((d.subjects.find(x=>x.id===o.subject)?.name || o.subject) + ': ' + t!.name + ' não está marcado como disponível no cadastro.');
      }
    }
    for (let j = 0; j < i; j++) {
      const b = lessons[j], ob = d.offers.find(x => x.id === b.offer);
      if (!ob || (focus && !focus.has(a.id) && !focus.has(b.id))) continue;
      const otherAfternoon = lessonIsAfternoon(ob, b);
      if (a.offer === b.offer && lessonKind(a) !== lessonKind(b)) {
        const [normal, practice] = lessonKind(a) === 'normal' ? [a, b] : [b, a];
        if (weeklySlot(normal.day, normal.slot + normal.length, lessonIsAfternoon(o, normal)) >
            weeklySlot(practice.day, practice.slot, lessonIsAfternoon(o, practice)))
          issues.add((d.subjects.find(s => s.id === o.subject)?.name || o.subject) +
            ': todas as aulas teóricas devem terminar antes da primeira prática.');
      }
      if (a.offer===b.offer && a.day===b.day && lessonKind(a)==='normal' && lessonKind(b)==='normal')
        issues.add((d.subjects.find(s=>s.id===o.subject)?.name || o.subject)+': os blocos teóricos da mesma oferta devem ocorrer em dias diferentes.');
      if (afternoon !== otherAfternoon) continue;
      if (splitBlockConflict(o, a, ob, b))
        issues.add('Práticas P1 e P2 da mesma turma precisam ficar em blocos duplos diferentes.');
      if (!overlap(a, b)) continue;
      if (r && a.room === b.room)
        issues.add((d.subjects.find(x=>x.id===o.subject)?.name || o.subject) + ': a sala ' + roomLabel(r) + ' já está ocupada por ' + (d.subjects.find(x=>x.id===ob.subject)?.name || ob.subject) + '.');
      for (const t of teachers) if (offerTeachers(ob).includes(t!.id))
        issues.add((d.subjects.find(x=>x.id===o.subject)?.name || o.subject) + ': o professor ' + t!.name + ' já está dando aula de ' + (d.subjects.find(x=>x.id===ob.subject)?.name || ob.subject) + '.');
      if (o.cohort && o.cohort === ob.cohort && !canShareCohort(o,a,ob,b))
        issues.add('Choque na turma: ' + d.cohorts.find(x => x.id === o.cohort)?.name + ' tem ' + (d.subjects.find(x=>x.id===o.subject)?.name || o.subject) + ' e ' + (d.subjects.find(x=>x.id===ob.subject)?.name || ob.subject) + ' ao mesmo tempo.');
    }
  }
  const bySlot = new Map<string, Lesson[]>();
  for (const l of lessons) {
    const o = d.offers.find(x => x.id === l.offer);
    if (!o?.cohort) continue;
    for (let k = 0; k < l.length; k++) {
      const key = [o.cohort,lessonIsAfternoon(o,l),l.day,l.slot+k].join(':');
      const group = bySlot.get(key) ?? [];
      group.push(l); bySlot.set(key,group);
      if (group.length > 2 && (!focus || group.some(x => focus.has(x.id))))
        issues.add('Choque na turma: mais de duas aulas simultâneas em '+lessonWhen(l.day,l.slot+k)+'.');
    }
  }
  for (const issue of rotationScheduleIssues(d,lessons,focus)) issues.add(issue);
  return [...issues];
}
export function completeness(d: DB, p: Plan) {
  const offers=d.offers.filter(o=>o.period===p.period);
  const rules=practiceRuleIssues(offers);
  return offers.flatMap(o => {
    const given = p.lessons.filter(l => l.offer === o.id).reduce((n, l) => n + l.length, 0);
    const difference = offerTotal(o) - given;
    const actualPractice = p.lessons.filter(l => l.offer === o.id && lessonKind(l) === 'practice').reduce((n,l) => n+l.length,0);
    const expected = offerLoads(o);
    const sessionMismatch = o.splitPractice && [1,2].some(session=>{const ls=p.lessons.filter(l=>l.offer===o.id&&lessonKind(l)==='practice'&&l.practiceSession===session);return ls.length!==1||ls[0].length!==2;});
    const reasons=rules.filter(r=>r.offer===o.id).map(r=>r.reason);
    if (!difference && actualPractice === expected.practice && !sessionMismatch && !reasons.length) return [];
    const target = isAfternoon(o)
      ? ('Vespertina' + (o.room ? ' · ' + (d.rooms.find(r => r.id === o.room)?.name || 'Sala') : ''))
      : (d.cohorts.find(x => x.id === o.cohort)?.name || 'Turma');
    const title = (d.subjects.find(s => s.id === o.subject)?.name || 'Disciplina') + ' (' + target + ')';
    if (sessionMismatch) reasons.push('A alternativa salva precisa de um bloco duplo para cada sessão. Gere outra após revisar a oferta.');
    if (!expected.practice && !actualPractice && !reasons.length)
      return [title + ': ' + (difference > 0 ? 'faltam ' + difference + ' aulas na grade.' : 'há ' + (-difference) + ' aulas a mais na grade.')];
    const differences=([
      ['normais', expected.normal - (given - actualPractice)],
      ['práticas', expected.practice - actualPractice]
    ] as const).filter(([,delta]) => delta !== 0).map(([kind,delta]) =>
      (delta > 0 ? 'Faltam ' : 'Há a mais ') + Math.abs(delta) + ' aulas ' + kind + '.');
    return [title+': '+[...reasons,...differences].join(' ')];
  });
}
export function planWarnings(d: DB,p: Plan) {
  // completeness já agrupa a duração de P1/P2 com os demais motivos da oferta.
  return [...hardIssues(d,p.lessons,undefined,false),...completeness(d,p)];
}
function lessonBitMask(l: Lesson): number { return ((1 << l.length) - 1) << (l.day * 6 + l.slot); }
function lessonMask60(l: Lesson, afternoon: boolean): bigint {
  return ((1n << BigInt(l.length)) - 1n) << BigInt((afternoon ? 30 : 0) + l.day * 6 + l.slot);
}
function bitCount(x: number): number { let n = 0; while (x) {
  x &= x - 1;
  n++;
} return n; }
/** Horários possíveis por oferta. Uma divisão sem sessões identificáveis exige revisão. */
function attendanceOptions(o: Offer, lessons: Lesson[]) {
  const normal = lessons.filter(l=>lessonKind(l)==='normal');
  const practical = lessons.filter(l=>lessonKind(l)==='practice');
  const count = (ls:Lesson[])=>ls.reduce((n,l)=>n+l.length,0);
  const expected=offerLoads(o);
  const choice=(ls:Lesson[])=>({id:o.id,mask:ls.reduce((m,l)=>m|lessonMask60(l,lessonIsAfternoon(o,l)),0n),lessonIds:ls.map(l=>l.id)});
  if(count(normal)!==expected.normal || count(practical)!==expected.practice)
    return {choices:[] as ReturnType<typeof choice>[],review:false};
  if(!o.splitPractice) return {choices:[choice(lessons)],review:false};
  const half=expected.practice/2;
  const identified=practical.filter(l=>l.practiceSession!==undefined);
  if(identified.length===practical.length){
    const sessions=[1,2].map(id=>practical.filter(l=>l.practiceSession===id));
    if(sessions.every(ls=>count(ls)===half))
      return {choices:sessions.map(ls=>choice([...normal,...ls])),review:false};
    return {choices:[] as ReturnType<typeof choice>[],review:true};
  }
  // Dois blocos completos representam as duas repetições de forma inequívoca.
  if(!identified.length && practical.length===2 && practical.every(l=>l.length===half))
    return {choices:practical.map(l=>choice([...normal,l])),review:false};
  // Sem identificação das sessões, não presumir que períodos avulsos sejam intercambiáveis.
  return {choices:[] as ReturnType<typeof choice>[],review:true};
}
export function graduateReport(d: DB, p: Plan) {
  const offers=d.offers.filter(o=>o.period===p.period),names=new Map(d.subjects.map(s=>[s.id,s.name]));
  const choicesByOffer=new Map(offers.map(o=>[o.id,attendanceOptions(o,p.lessons.filter(l=>l.offer===o.id))]));
  type Choice = ReturnType<typeof attendanceOptions>['choices'][number];
  return d.graduates.filter(g=>g.active&&g.period===p.period).map(g=>{
    const groups=g.subjects.map(subject=>({subject,choices:offers.filter(o=>o.subject===subject).flatMap(o=>choicesByOffer.get(o.id)!.choices)})).sort((a,b)=>a.choices.length-b.choices.length);
    let best:Choice[]=[],nodes=0,limited=false;
    function choose(i:number,picked:Choice[],used:bigint){
      if(picked.length>best.length)best=[...picked];
      if(best.length===groups.length||picked.length+groups.length-i<=best.length)return;
      if(++nodes>20000){limited=true;return;}
      if(i===groups.length)return;
      for(const choice of groups[i].choices){
        if(!(used&choice.mask))choose(i+1,[...picked,choice],used|choice.mask);
        if(best.length===groups.length)return;
      }
      choose(i+1,picked,used);
    }
    choose(0,[],0n);
    const fulfilled=new Set(best.map(c=>offers.find(o=>o.id===c.id)!.subject));
    const missingIds=g.subjects.filter(id=>!fulfilled.has(id));
    const needsReview=(subject:string)=>offers.some(o=>o.subject===subject&&choicesByOffer.get(o.id)?.review);
    const reasons=missingIds.map(subject=>{
      const subjectName=names.get(subject)||'Disciplina';
      const offered=offers.filter(o=>o.subject===subject);
      const choices=groups.find(x=>x.subject===subject)?.choices||[];
      if(!offered.length)return subjectName+': não é oferecida neste período.';
      if(needsReview(subject))return subjectName+': revisar a distribuição das sessões práticas com a coordenação.';
      if(!choices.length)return subjectName+': faltam aulas dessa disciplina na grade.';
      const conflicts=[...new Set(choices.flatMap(choice=>best.filter(other=>(choice.mask&other.mask)!==0n).map(other=>names.get(offers.find(o=>o.id===other.id)!.subject)||'Disciplina')))];
      if(conflicts.length)return subjectName+': coincide com as aulas de '+(conflicts.length===1?conflicts[0]:conflicts.slice(0,-1).join(', ')+' e '+conflicts.at(-1))+'.';
      return subjectName+': não foi possível confirmar um horário sem conflito.';
    });
    return {id:g.id,name:g.name,offers:best.map(c=>c.id),lessonIds:best.flatMap(c=>c.lessonIds),ok:best.length===g.subjects.length,limited:(limited||missingIds.some(needsReview))&&best.length!==g.subjects.length,missingIds,missing:missingIds.map(id=>names.get(id)!),reasons};
  });
}
export function graduateChanges(d: DB, before: Plan, after: Plan): string[] {
  const old = new Map(graduateReport(d,before).map(r=>[r.id,r]));
  return graduateReport(d,after).filter(r=>{
    const previous=old.get(r.id)!;
    return !r.ok&&(r.limited||r.offers.length<previous.offers.length||r.missingIds.some(id=>!previous.missingIds.includes(id)));
  }).map(r=>{
    if(d.offers.some(o=>o.period===after.period&&o.splitPractice&&d.graduates.find(g=>g.id===r.id)?.subjects.includes(o.subject)))
      return r.name+': '+r.reasons.join('; ');
    const selected=d.offers.filter(o=>r.offers.includes(o.id));
    const reasons=r.missingIds.map(subject=>{
      const title=d.subjects.find(s=>s.id===subject)?.name||subject;
      const available=d.offers.filter(o=>o.period===after.period&&o.subject===subject);
      const found=new Set<string>();
      for(const offer of available){
        const target=after.lessons.filter(l=>l.offer===offer.id);
        if(target.reduce((n,l)=>n+l.length,0)!==offerTotal(offer))continue;
        for(const selectedOffer of selected){
          for(const a of target)for(const b of after.lessons.filter(l=>l.offer===selectedOffer.id)){
            if(lessonIsAfternoon(offer,a)!==lessonIsAfternoon(selectedOffer,b)||!overlap(a,b))continue;
            const cohort=selectedOffer.cohort?d.cohorts.find(c=>c.id===selectedOffer.cohort):undefined;
            const suffix=cohort?' ('+cohort.stage+'º semestre)':isAfternoon(selectedOffer)?' (Vespertina)':'';
            found.add((d.subjects.find(s=>s.id===selectedOffer.subject)?.name||selectedOffer.subject)+suffix);
          }
        }
      }
      const semesters=[...new Set(available.map(o=>o.cohort?d.cohorts.find(c=>c.id===o.cohort)?.stage:undefined).filter((s):s is number=>s!==undefined))];
      const origin=title+(semesters.length?' ('+semesters.map(s=>s+'º semestre').join(', ')+')':'');
      return found.size?origin+': coincide com as aulas de '+[...found].join(', ')+'.':origin+': '+(r.reasons.find(x=>x.startsWith(title+':'))?.slice(title.length+2)||'há uma pendência.');
    });
    return r.name+': '+reasons.join('; ');
  });
}

/** Horários livres estritamente entre aulas da mesma turma em um mesmo dia e turno. */
export function cohortGaps(d: DB, p: Plan): {cohort:string; day:number; slot:number; afternoon?:boolean}[] {
  const gaps: {cohort:string;day:number;slot:number;afternoon?:boolean}[]=[];
  for (const cohort of d.cohorts) for (const afternoon of [false, true]) for(let day=0;day<5;day++) {
    const slots=new Set(p.lessons.filter(l=>{
      const offer=d.offers.find(o=>o.id===l.offer);
      return l.day===day&&offer?.cohort===cohort.id&&lessonIsAfternoon(offer,l)===afternoon;
    }).flatMap(l=>Array.from({length:l.length},(_,i)=>l.slot+i)));
    if(!slots.size)continue;
    const min=Math.min(...slots),max=Math.max(...slots);
    for(let slot=min+1;slot<max;slot++) if(!slots.has(slot))gaps.push(afternoon?{cohort:cohort.id,day,slot,afternoon:true}:{cohort:cohort.id,day,slot});
  }
  return gaps;
}
export function graduateDemand(d: DB, period:string): {subject:string;name:string;count:number}[] {
  const counts=new Map<string,number>();
  for(const g of d.graduates.filter(x=>x.active&&x.period===period))
    for(const subject of new Set(g.subjects)) counts.set(subject,(counts.get(subject)||0)+1);
  return [...counts].map(([subject,count])=>({subject,name:d.subjects.find(s=>s.id===subject)?.name||subject,count}))
    .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'pt-BR'));
}
export function quality(d: DB, p: Plan) {
  const reports = graduateReport(d, p);
  let roomChanges = 0, gaps = 0;
  for (const c of d.cohorts) {
    const ls = p.lessons.filter(l => d.offers.find(o => o.id === l.offer)?.cohort === c.id);
    roomChanges += ls.filter(l => c.room && l.room && l.room !== c.room).reduce((n, l) => n + l.length, 0);
    for (const afternoon of [false, true]) {
      const shiftLs = ls.filter(l => lessonIsAfternoon(d.offers.find(o => o.id === l.offer), l) === afternoon);
      for (let day = 0; day < 5; day++) {
        const slots = shiftLs.filter(l => l.day === day).flatMap(l => Array.from({ length: l.length }, (_, k) => l.slot + k));
        if (slots.length)
          gaps += Math.max(...slots) - Math.min(...slots) + 1 - new Set(slots).size;
      }
    }
  }
  const theory = p.lessons.filter(l => lessonKind(l) === 'normal');
  const consecutiveTheory = theory.reduce((count, l) => count + theory.filter(other =>
    other.offer === l.offer && other.slot > l.slot && consecutiveTheoryBlocks(l, other)).length, 0);
  return { attended: reports.filter(r => r.ok).length, total: reports.length, fulfilled: reports.reduce((n, r) => n + r.offers.length, 0), roomChanges, gaps, consecutiveTheory };
}
export function practiceMoveGroup(d: DB, p: Plan, id: string): Lesson[] {
  const source = p.lessons.find(l => l.id === id);
  const offer = d.offers.find(o => o.id === source?.offer);
  if (!source?.practiceSession || !offer || !isSplitPractice(offer, source)) return [];
  const partner = d.offers.find(o => o.id === offer.rotationPartner && o.rotationPartner === offer.id);
  const group = p.lessons.filter(l => (l.offer === offer.id || l.offer === partner?.id) &&
    lessonKind(l) === 'practice' && l.practiceSession);
  return [offer, ...(partner ? [partner] : [])].every(o => [1, 2].every(session =>
    group.filter(l => l.offer === o.id && l.practiceSession === session).length === 1)) ? group : [];
}

export function movePractices(d: DB, p: Plan, id: string, day: number, slot: number) {
  const blocked = (reason: string) => ({plan: p, red: [reason], yellow: [] as string[]});
  const group = practiceMoveGroup(d, p, id);
  const source = group.find(l => l.id === id);
  if (!source) return blocked('A alternativa precisa ter os dois blocos práticos identificados.');
  if (group.some(l => l.locked)) return blocked('Destrave todos os blocos práticos antes de mover em conjunto.');
  if (!Number.isInteger(day) || day < 0 || day >= 5 || !Number.isInteger(slot) || slot < 0 || slot >= 6)
    return blocked('Destino inválido.');
  const focused = new Set(group.map(l => l.id));
  const dayOffset = day - source.day, slotOffset = slot - source.slot;
  const next = {...p, lessons: p.lessons.map(l => focused.has(l.id)
    ? {...l, day: l.day + dayOffset, slot: l.slot + slotOffset} : l)};
  const red = hardIssues(d, next.lessons, focused);
  return red.length ? {plan: next, red, yellow: []} : {plan: next, red, yellow: graduateChanges(d, p, next)};
}
export function move(d: DB, p: Plan, id: string, day: number, slot: number, room: string) {
  const next = structuredClone(p);
  if (!Number.isInteger(day) || day < 0 || day > 4 || !Number.isInteger(slot) || slot < 0 || slot > 5 || (room !== '' && !d.rooms.some(r => r.id === room)))
    return { plan: next, red: ['Destino inválido'], yellow: [] };
  const source = next.lessons.find(l => l.id === id);
  if (!source)
    return { plan: next, red: ['Aula não encontrada'], yellow: [] };
  if (source.locked)
    return { plan: next, red: ['Destrave a aula antes de mover'], yellow: [] };
  const offer = d.offers.find(o => o.id === source.offer)!;
  const sourceAfternoon = lessonIsAfternoon(offer,source);
  const targets = next.lessons.filter(l => {
    if (l.id === id) return false;
    const otherOffer = d.offers.find(o => o.id === l.offer);
    if (!otherOffer || lessonIsAfternoon(otherOffer,l) !== sourceAfternoon) return false;
    if (l.day !== day || slot < l.slot || slot >= l.slot + l.length) return false;
    if (sourceAfternoon) return !!room && l.room === room;
    return otherOffer.cohort === offer.cohort && !canShareCohort(offer,{...source,room},otherOffer,l);
  });
  // Movimentos práticos não deslocam implicitamente outro cartão: validar o bloco escolhido.
  if (lessonKind(source)==='practice' || targets.some(l=>lessonKind(l)==='practice')) {
    Object.assign(source,{day,slot,room});
    const red=hardIssues(d,next.lessons,new Set([source.id]));
    return {plan:next,red,yellow:red.length?[]:graduateChanges(d,p,next)};
  }
  if (targets.length > 1)
    return {plan:next,red:['Destino ocupado por mais de uma aula; mova os blocos separadamente.'],yellow:[]};
  const target = targets[0];
  if (target) {
    if (target.locked || target.length !== source.length || target.slot !== slot)
      return { plan: next, red: ['Troca exige blocos do mesmo tamanho, alinhados e destravados'], yellow: [] };
    const old = { day: source.day, slot: source.slot, room: source.room };
    Object.assign(source, { day, slot, room });
    Object.assign(target, old);
  }
  else
    Object.assign(source, { day, slot, room });
  const red = hardIssues(d, next.lessons, new Set([source.id, ...(target ? [target.id] : [])]));
  const yellow = red.length ? [] : graduateChanges(d, p, next);
  return { plan: next, red, yellow };
}
/** Change only the room of one complete lesson block, never swap other lessons. */
export function changeRoom(d: DB, p: Plan, id: string, room: string) {
  const next = structuredClone(p), lesson = next.lessons.find(l => l.id === id);
  const blocked = (reason: string) => ({ plan: next, red: [reason], yellow: [] as string[] });
  if (!lesson) return blocked('Aula não encontrada.');
  if (room !== '' && !d.rooms.some(r => r.id === room)) return blocked('Sala não encontrada.');
  if (lesson.locked) return blocked('Destrave a aula antes de alterar a sala.');
  lesson.room = room;
  return { plan: next, red: hardIssues(d, next.lessons, new Set([id])), yellow: [] as string[] };
}
/** Bounded randomized backtracking with 30-bit availability and occupancy masks per shift (morning/afternoon). */
export function generate(d: DB, period: string, base: Plan | undefined, seed: number): Plan {
  validate(d);
  if (base && base.period !== period)
    throw Error('A grade base pertence a outro período.');
  const offers = d.offers.filter(o => o.period === period);
  if (!offers.length)
    throw Error('Cadastre ofertas para este período.');
  const withoutRoom = d.rooms.length;
  const mask30 = (arr: number[]) => arr.reduce((m, v, i) => m | (v << i), 0);
  const ALL_30 = 0x3fffffff;
  const ti = new Map(d.teachers.map((r, i) => [r.id, i])), ci = new Map(d.cohorts.map((r, i) => [r.id, i])), ri = new Map(d.rooms.map((r, i) => [r.id, i]));
  const teacherFree = [
    d.teachers.map(r => mask30(r.available)),
    d.teachers.map(r => mask30(teacherAfternoonAvailable(r)))
  ];
  // Salas mantêm disponibilidade configurada de manhã e são sempre disponíveis à tarde.
  const roomFree = [
    d.rooms.map(r => mask30(r.available)),
    d.rooms.map(() => ALL_30)
  ];
  const fixed = structuredClone(base?.lessons.filter(l => l.locked) || []);
  validateDoubleBlocks(d,offers,fixed);
  const invalid = hardIssues(d, fixed);
  if (invalid.length)
    throw Error('Aulas fixas inválidas: ' + invalid.join('; '));
  const parts = offers.flatMap(o => (['normal', 'practice'] as const).map(kind => ({
    offer: o, load: offerLoads(o)[kind], afternoon: partIsAfternoon(o,kind), room: offerLocation(o,kind)
  })));
  for (const shift of [0, 1] as const) {
    const shiftParts = parts.filter(part => Number(part.afternoon) === shift);
    const shiftSuffix = shift ? ' no turno vespertino' : '';
    for (const teacher of d.teachers) {
      const load = shiftParts.filter(part => offerTeachers(part.offer).includes(teacher.id)).reduce((n, part) => n + part.load, 0);
      const free = bitCount(teacherFree[shift][ti.get(teacher.id)!]);
      if (load > free)
        throw Error(teacher.name + ' precisa de ' + load + ' aulas' + shiftSuffix + ', mas tem apenas ' + free + ' horários disponíveis.');
    }
    const demand = shiftParts.reduce((n, part) => n + (part.room === null ? 0 : part.load), 0);
    const capacity = roomFree[shift].reduce((n, m) => n + bitCount(m), 0);
    if (demand > capacity)
      throw Error('As salas oferecem ' + capacity + ' horários' + shiftSuffix + '; a carga exige ' + demand + '.');
  }
  let rng = seed >>> 0;
  const random = () => { rng = (1664525 * rng + 1013904223) >>> 0; return rng / 4294967296; };
  const start = Date.now();
  let anyTimeout = false;
  const si = new Map(d.subjects.map((s, i) => [s.id, i])), related = d.subjects.map(() => new Map<number, number>());
  for (const g of d.graduates.filter(g => g.active && g.period === period))
    for (const a of g.subjects)
      for (const b of g.subjects)
        if (a !== b) {
          const ai = si.get(a)!, bi = si.get(b)!;
          related[ai].set(bi, (related[ai].get(bi) || 0) + 1);
        }
  const deadline = start + 3000;
  {
    let expired = false, nodes = 0;
    const tb = [d.teachers.map(() => 0), d.teachers.map(() => 0)];
    const rb = [d.rooms.map(() => 0), d.rooms.map(() => 0)];
    const cb = [d.cohorts.map(() => 0), d.cohorts.map(() => 0)];
    const splitCounts = [0, 1].map(() => d.cohorts.map(() => Array<number>(30).fill(0)));
    const splitBusy = (shift: number, cohort: number, mask: number, split: boolean) =>
      splitCounts[shift][cohort].some((count,slot) => (mask & (1 << slot)) !== 0 && count >= (split ? 2 : 1));
    const sc = d.subjects.map(() => Array<number>(60).fill(0));
    const lessons = structuredClone(fixed);
    for (const l of lessons) {
      const o = offers.find(o => o.id === l.offer);
      if (!o)
        throw Error('Oferta de aula fixa não encontrada.');
      const sh = lessonIsAfternoon(o,l) ? 1 : 0;
      const m = lessonBitMask(l);
      for (const id of offerTeachers(o)) tb[sh][ti.get(id)!] |= m;
      if (l.room) rb[sh][ri.get(l.room)!] |= m;
      const cIdx = o.cohort ? ci.get(o.cohort) : undefined;
      if (cIdx !== undefined) {
        if (isSplitPractice(o,l)) for (let k=0;k<l.length;k++) splitCounts[sh][cIdx][l.day*6+l.slot+k]++;
        else cb[sh][cIdx] |= m;
      }
      for (let k = 0; k < l.length; k++)
        sc[si.get(o.subject)!][sh * 30 + l.day * 6 + l.slot + k]++;
    }
    type Choice = {
      start: number;
      room: number;
      mask: number;
      tie: number;
    };
    type Task = {
      o: Offer;
      kind: 'normal' | 'practice';
      split: boolean;
      session?: 1 | 2;
      shift: 0 | 1;
      t: number[];
      c: number;
      s: number;
      length: number;
      preferred: number;
      choices: Choice[];
    };
    const tasks: Task[] = [];
    for (const o of offers) for (const kind of ['normal','practice'] as const) for(const session of (kind==='practice'&&o.splitPractice?[1,2] as const:[undefined])){
      const split=kind==='practice'&&!!o.splitPractice;
      const existing=fixed.filter(l=>l.offer===o.id&&lessonKind(l)===kind);
      if(split&&existing.some(l=>l.practiceSession===undefined))
        throw Error('Aulas práticas fixas sem identificação de sessão. Destrave os blocos para regenerar.');
      const targetLoad=offerLoads(o)[kind]/(split?2:1);
      let remaining=targetLoad-existing.filter(l=>!split||l.practiceSession===session).reduce((n,l)=>n+l.length,0);
      if (remaining < 0)
        throw Error('Aulas fixas excedem a carga de ' + d.subjects.find(s => s.id === o.subject)?.name);
      const shift: 0 | 1 = partIsAfternoon(o,kind) ? 1 : 0;
      const requestedRoom = offerLocation(o,kind);
      const fixedRoom = requestedRoom ? (ri.get(requestedRoom) ?? -1) : -1;
      const c = o.cohort ? (ci.get(o.cohort) ?? -1) : -1;
      const preferred = fixedRoom >= 0 ? fixedRoom : (c >= 0 ? (ri.get(d.cohorts[c].room) ?? -1) : -1);
      while (remaining) {
        const length = Math.min(2,remaining), t = offerTeachers(o).map(id=>ti.get(id)!);
        const choices: Choice[] = [];
        for (let day = 0; day < 5; day++)
          for (let sl = 0; sl <= 6 - length; sl++) {
            if (length === 2 && sl % 2)
              continue;
            const start = day * 6 + sl, mask = ((1 << length) - 1) << start;
            if (t.some(i=>(teacherFree[shift][i] & mask)!==mask))
              continue;
            if (requestedRoom === null) {
              choices.push({ start, room: withoutRoom, mask, tie: random() });
            } else if (fixedRoom >= 0) {
              if ((roomFree[shift][fixedRoom] & mask) === mask)
                choices.push({ start, room: fixedRoom, mask, tie: random() });
            } else {
              for (let room = 0; room < roomFree[shift].length; room++)
                if ((roomFree[shift][room] & mask) === mask)
                  choices.push({ start, room, mask, tie: random() });
            }
          }
        tasks.push({ o, kind, split, session, shift, t, c, s: si.get(o.subject)!, length, preferred, choices });
        remaining -= length;
      }
    }
    const used = tasks.map(() => false);
    function search(left: number): boolean {
      if (!left)
        return true;
      if (++nodes > 150000 || Date.now() > deadline) {
        expired = true;
        return false;
      }
      let best = -1, options: Choice[] = [];
      const seen = new Set<string>();
      for (let i = 0; i < tasks.length; i++)
        if (!used[i]) {
          const task = tasks[i], key = task.o.id + ':' + task.kind + ':' + task.session + ':' + task.length;
          if (seen.has(key))
            continue;
          seen.add(key);
          const busy = task.t.reduce((mask,i)=>mask|tb[task.shift][i],0) | (task.c >= 0 ? cb[task.shift][task.c] : 0);
          const valid = task.choices.filter(ch => {
            if (ch.mask & (busy | rb[task.shift][ch.room])) return false;
            const day = Math.floor(ch.start / 6), slot = ch.start % 6;
            const start = weeklySlot(day, slot, Boolean(task.shift));
            if (lessons.some(l => {
              if (l.offer !== task.o.id) return false;
              const afternoon = lessonIsAfternoon(task.o, l);
              if (lessonKind(l) === task.kind)
                return task.kind === 'normal' && l.day===day;
              const other = weeklySlot(l.day, l.slot, afternoon);
              return task.kind === 'normal' ? start + task.length > other : other + l.length > start;
            })) return false;
            if (task.c < 0) return true;
            if (splitBusy(task.shift,task.c,ch.mask,task.split)) return false;
            if (task.split && lessons.some(l => {
              const o = offers.find(x => x.id === l.offer);
              if (!o || o.cohort !== task.o.cohort || !isSplitPractice(o,l) ||
                  Number(lessonIsAfternoon(o,l)) !== task.shift) return false;
              if (task.o.rotationPartner===o.id || (task.o.rotationPartner && o.id===task.o.id)) {
                if (l.practiceSession===task.session && o.id!==task.o.id)
                  return l.day!==day||l.slot!==slot;
                if (l.practiceSession!==task.session)
                  return l.day!==day||Math.abs(l.slot-slot)!==2;
              }
              if (o.id!==task.o.id && (o.rotationPartner||task.o.rotationPartner) && (lessonBitMask(l)&ch.mask)!==0)
                return true;
              return (l.practiceSession && l.practiceSession !== task.session && l.day === day &&
                  practiceBlock(l) === practiceBlock({slot})) ||
                (o.subject === task.o.subject && (lessonBitMask(l) & ch.mask) !== 0);
            })) return false;
            return true;
          });
          if (!valid.length)
            return false;
          if (best < 0 || valid.length < options.length) {
            best = i;
            options = valid;
            if (valid.length === 1)
              break;
          }
        }
      const task = tasks[best];
      const offset = task.shift * 30;
      const scored = options.map(ch => { let conflict = 0; for (const [sub, weight] of related[task.s])
        for (let k = 0; k < task.length; k++)
          if (sc[sub][offset + ch.start + k])
            conflict += weight;
        const shared = task.split && task.c >= 0 ? splitCounts[task.shift][task.c].slice(ch.start,ch.start+task.length).filter(n=>n===1).length : 0;
        const consecutive = task.kind === 'normal' && lessons.some(l => l.offer === task.o.id && lessonKind(l) === 'normal' &&
          consecutiveTheoryBlocks(l, {day:Math.floor(ch.start / 6), slot:ch.start % 6, length:task.length}));
        return { ch, score: conflict * 8 + (consecutive ? 4 : 0) + (task.preferred >= 0 && ch.room !== task.preferred ? 2 : 0) + ch.tie - shared * 4 }; }).sort((a, b) => a.score - b.score);
      used[best] = true;
      for (const { ch } of scored) {
        for (const i of task.t) tb[task.shift][i] |= ch.mask;
        if (task.c >= 0) {
          if (task.split) for (let k=0;k<task.length;k++) splitCounts[task.shift][task.c][ch.start+k]++;
          else cb[task.shift][task.c] |= ch.mask;
        }
        if (ch.room !== withoutRoom) rb[task.shift][ch.room] |= ch.mask;
        for (let k = 0; k < task.length; k++)
          sc[task.s][offset + ch.start + k]++;
        lessons.push({ id: uid(), offer: task.o.id, day: Math.floor(ch.start / 6), slot: ch.start % 6, length: task.length, room: d.rooms[ch.room]?.id ?? '', locked: false, ...(task.kind === 'practice' ? {kind:'practice' as const, ...(task.shift ? {practiceAfternoon:true} : {}), ...(task.session?{practiceSession:task.session}:{})} : {}) });
        if (search(left - 1))
          return true;
        lessons.pop();
        for (const i of task.t) tb[task.shift][i] &= ~ch.mask;
        if (task.c >= 0) {
          if (task.split) for (let k=0;k<task.length;k++) splitCounts[task.shift][task.c][ch.start+k]--;
          else cb[task.shift][task.c] &= ~ch.mask;
        }
        if (ch.room !== withoutRoom) rb[task.shift][ch.room] &= ~ch.mask;
        for (let k = 0; k < task.length; k++)
          sc[task.s][offset + ch.start + k]--;
        if (expired)
          break;
      }
      used[best] = false;
      return false;
    }
    const found = search(tasks.length);
    if (found) {
      const created = new Date();
      return { id: uid(), name: 'Alternativa ' + period + ' - ' + created.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false }), period, lessons, created: created.toISOString() };
    }
    anyTimeout ||= expired;
  }
  throw Error(anyTimeout ? 'Limite de busca atingido; isso não prova que não existe solução.' : 'Não existe grade viável com estas disponibilidades e aulas fixas.');
}
export function signature(p: Plan) { return p.lessons.flatMap(l => Array.from({ length: l.length }, (_, k) => [l.offer, l.day, l.slot + k, l.room, ...(lessonKind(l)==='practice'?['practice',l.practiceSession??'',l.practiceAfternoon?'afternoon':'']:[])].join(':'))).sort().join('|'); }
