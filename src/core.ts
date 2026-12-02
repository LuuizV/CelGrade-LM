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
    else if (o.teacher===p.teacher || (!!o.practiceRoom && o.practiceRoom===p.practiceRoom))
      issues.push({offer:o.id,reason:'Rodízio exige professores principais e laboratórios distintos.'});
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