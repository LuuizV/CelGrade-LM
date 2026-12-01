import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { BrowserWindow, ipcMain } from 'electron';
import { DB, Lesson, Plan, completeness, hardIssues, partIsAfternoon, lessonKind, offerLoads, offerLocation, isSplitPractice,
    roomLabel, shiftTimes, teacherAfternoonAvailable, uid, validate, validateDoubleBlocks } from './core';

export type SearchPhase = 'searching' | 'validating' | 'attendance' | 'optimizing';
export type SearchEvent = { status: 'candidate'; plan: Plan } | { status: 'progress'; phase: SearchPhase };
export type SearchResult = { status: 'complete' | 'timeout' | 'infeasible' | 'cancelled'; maximum?: boolean; attended?: number; diagnosis?: string[] };

type InfeasibleDiagnostics = {
    shortages?: {offer: string; kind: 'normal' | 'practice'; session?: number; afternoon: boolean;
        length: number; needed: number; available: number; split?: boolean}[];
    teachers?: {teacher: string; afternoon: boolean; needed: number; available: number;
        doubles: number; complete: number; blocks: number[]; offers: string[]}[];
    offers?: string[];
    unlock?: boolean;
};

function describeInfeasible(db: DB, fixed: Lesson[], detail: InfeasibleDiagnostics): string[] {
    const shift = (afternoon: boolean) => afternoon ? 'à tarde' : 'pela manhã';
    const title = (id: string) => {
        const o = db.offers.find(offer => offer.id === id);
        return db.subjects.find(s => s.id === o?.subject)?.name ?? id;
    };
    if (detail.unlock) return ['O motor encontrou uma grade viável sem os cadeados. Destrave uma ou mais aulas fixadas e gere de novo.'];
    const lines = (detail.teachers ?? []).map(row => {
        const teacher = db.teachers.find(t => t.id === row.teacher)?.name ?? 'Professor';
        const days = ['seg', 'ter', 'qua', 'qui', 'sex'];
        const times = shiftTimes(row.afternoon);
        const windows = row.blocks.map(block => days[Math.floor(block / 3)] + ' ' + times[(block % 3) * 2].split('–')[0]);
        const count = row.doubles > row.complete
            ? 'precisa de ' + row.doubles + ' blocos duplos completos, mas tem ' + row.complete
            : 'precisa de ' + row.needed + ' blocos distintos, mas tem ' + row.available;
        return teacher + ' (' + row.offers.map(title).join(', ') + ') ' + count + ' ' + shift(row.afternoon) +
            (windows.length ? ' (' + windows.join(', ') + ').' : '.') +
            ' Revise a disponibilidade do professor ou o turno das práticas.';
    });
    for (const row of detail.shortages ?? []) {
        const offer = db.offers.find(o => o.id === row.offer);
        if (!offer) continue;
        const teacher = db.teachers.find(t => t.id === offer.teacher)?.name;
        const room = db.rooms.find(r => r.id === offerLocation(offer, row.kind));
        const kind = row.kind === 'normal' ? 'aulas normais' : row.split ? 'P1 e P2' : 'prática' + (row.session ? ' P' + row.session : '');
        const unit = row.split ? 'blocos duplos distintos' : row.length === 2 ? 'blocos duplos' : 'períodos';
        lines.push(title(row.offer) + ' (' + kind + ') precisa de ' + row.needed + ' ' + unit + ' ' + shift(row.afternoon) +
            ' e tem ' + row.available + '. Confira a disponibilidade de ' + (teacher ?? 'docente') +
            (room ? ' e de ' + roomLabel(room) : '') + '.');
    }
    if (lines.length) return lines;
    if (detail.offers?.length) {
        lines.push('Estas ofertas já entram em conflito entre si com as restrições atuais. Confira os cadastros abaixo.');
        for (const id of detail.offers) {
            const o = db.offers.find(offer => offer.id === id);
            if (!o) continue;
            const resources = [db.cohorts.find(c => c.id === o.cohort)?.name,
                db.teachers.find(t => t.id === o.teacher)?.name,
                ...db.rooms.filter(r => r.id === o.room || r.id === o.practiceRoom).map(roomLabel)];
            lines.push([title(id), ...resources.filter(Boolean)].join(' · '));
        }
        if (fixed.length) lines.push('O diagnóstico considerou ' + fixed.length + ' aula(s) fixada(s).');
        return lines;
    }
    return fixed.length ? ['A busca considerou ' + fixed.length + ' aula(s) fixada(s). Revise os cadeados e os horários disponíveis.']
        : ['O motor comprovou o conflito, mas não isolou as ofertas no tempo de diagnóstico.'];
}

export function validateCandidate(db: DB, plan: Plan, fixed: Lesson[]) {
    validate({...db, plans: [plan]});
    if (hardIssues(db, plan.lessons).length || completeness(db, plan).length)
        throw Error('O motor devolveu uma grade com conflitos ou carga incompleta.');
    for (const lock of fixed) {
        const lesson = plan.lessons.find(x => x.id === lock.id);
        if (!lesson || !lesson.locked || lesson.offer !== lock.offer || lesson.room !== lock.room ||
            lesson.day !== lock.day || lesson.slot !== lock.slot || lesson.length !== lock.length ||
            lessonKind(lesson) !== lessonKind(lock) || lesson.practiceSession !== lock.practiceSession ||
            !!lesson.practiceAfternoon !== !!lock.practiceAfternoon)
            throw Error('O motor não preservou uma aula fixada.');
    }
    for (const lesson of plan.lessons) {
        const offer = db.offers.find(o => o.id === lesson.offer)!;
        if (lesson.length !== 2 && !isSplitPractice(offer,lesson))
            throw Error('O motor devolveu uma aula avulsa fora de uma prática dividida.');
        const required = offerLocation(offer,lessonKind(lesson));
        if (required === null ? lesson.room !== '' : !lesson.locked && !lesson.room || !!required && lesson.room !== required)
            throw Error('A grade não respeita uma sala obrigatória.');
        if (lessonKind(lesson) === 'practice' && Boolean(lesson.practiceSession) !== Boolean(offer.splitPractice))
            throw Error('A grade não identifica corretamente as sessões práticas.');
    }

}

export function setupSolver(win: BrowserWindow, read: () => DB, directory: string) {
    let active: { cancel: () => void } | undefined;
    win.webContents.on('destroyed', () => active?.cancel());
    ipcMain.handle('schedule-cancel', e => {
        if (e.sender === win.webContents) active?.cancel();
    });
    ipcMain.handle('schedule-search', (e, period: string, baseId: string, revision: number) => {
        if (e.sender !== win.webContents || active) throw Error('Já existe uma busca em andamento.');
        const db = read();
        if (db.revision !== revision || !db.periods.includes(period)) throw Error('Os dados mudaram. Reabra o período e tente novamente.');
        validate(db);
        const offers = db.offers.filter(o => o.period === period);
        if (!offers.length) throw Error('Cadastre ofertas para este período.');
        const fixed = db.plans.find(p => p.id === baseId && p.period === period)?.lessons.filter(l => l.locked) ?? [];
        validateDoubleBlocks(db, offers, fixed);
        const issues = hardIssues(db, fixed);
        if (issues.length) throw Error('Aulas fixadas inválidas. ' + issues.join(' '));
        for (const offer of offers) {
            const locks = fixed.filter(l => l.offer === offer.id);
            const loads = offerLoads(offer);
            for (const l of locks) {
                const required = offerLocation(offer,lessonKind(l));
                if ((required === null ? l.room !== '' : required && l.room !== required) || (lessonKind(l) === 'practice' && Boolean(l.practiceSession) !== Boolean(offer.splitPractice)))
                    throw Error('Revise a sala ou a sessão das aulas fixadas antes de gerar.');
            }
            const total = (kind: 'normal' | 'practice', session?: number) => locks
                .filter(l => lessonKind(l) === kind && l.practiceSession === session).reduce((n, l) => n + l.length, 0);
            if (total('normal') > loads.normal || (offer.splitPractice
                ? [1, 2].some(s => total('practice', s) > loads.practice / 2)
                : total('practice') > loads.practice))
                throw Error('Aulas fixadas excedem a carga cadastrada.');
        }
        for (const teacher of db.teachers) for (const afternoon of [false, true]) {
            const load = offers.filter(o => o.teacher === teacher.id).reduce((sum, o) => {
                const loads = offerLoads(o);
                return sum + (partIsAfternoon(o, 'normal') === afternoon ? loads.normal : 0)
                    + (partIsAfternoon(o, 'practice') === afternoon ? loads.practice : 0);
            }, 0);
            const available = (afternoon ? teacherAfternoonAvailable(teacher) : teacher.available).filter(Boolean).length;
            if (load > available)
                throw Error(teacher.name + ' precisa de ' + load + ' períodos no turno ' +
                    (afternoon ? 'vespertino' : 'matutino') + ' e tem ' + available + ' disponíveis.');
        }
        for (const room of db.rooms) {
            const practice = offers.filter(o => o.practiceRoom === room.id && !partIsAfternoon(o, 'practice'));
            const load = practice.reduce((sum, o) => sum + offerLoads(o).practice, 0);
            const available = room.available.filter(Boolean).length;
            if (load > available)
                throw Error(roomLabel(room) + ' precisa de ' + load + ' períodos práticos e tem ' + available + ' disponíveis.');
            for (const offer of practice) {
                const availableToTeacher = db.teachers.find(t => t.id === offer.teacher)!.available;
                const common = room.available.filter((slot, i) => slot && availableToTeacher[i]).length;
                const required = offerLoads(offer).practice;
                if (required > common) {
                    const subject = db.subjects.find(x => x.id === offer.subject)!.name;
                    throw Error(subject + ' precisa de ' + required + ' períodos práticos. O docente e ' +
                        roomLabel(room) + ' compartilham apenas ' + common + ' horários disponíveis.');
                }
            }
        }
        const input = { db: {...db, plans: []}, period, fixed, seed: Date.now() };
        return new Promise<SearchResult>((resolve, reject) => {
            const child = spawn(path.join(directory, 'celgrade-solver.exe'), [], {
                windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
            });
            const lines = createInterface({input: child.stdout});
            let outcome: SearchResult | undefined;
            let failure: Error | undefined;
            let stopped: 'cancelled' | 'timeout' | undefined;
            const timer = setTimeout(() => stop('timeout'), 30000);
            function stop(status: 'cancelled' | 'timeout') {
                stopped = status;
                child.kill();
            }
            active = {cancel: () => stop('cancelled')};
            child.on('error', () => { failure = Error('Não foi possível iniciar o motor de geração. Confira a instalação do CelGrade.'); });
            child.stdin.on('error', () => { /* O fechamento do processo define o resultado. */ });
            lines.on('line', line => {
                if (stopped || failure) return;
                try {
                    const message = JSON.parse(line);
                    const sendProgress = (phase: SearchPhase) => {
                        if (!e.sender.isDestroyed()) e.sender.send('schedule-candidate', {status: 'progress', phase} satisfies SearchEvent);
                    };
                    switch (message.status) {
                        case 'progress':
                            if (['searching', 'attendance', 'optimizing'].includes(message.phase)) sendProgress(message.phase);
                            break;
                        case 'candidate': {
                            const now = new Date();
                            const plan: Plan = {
                                id: uid(), period, created: now.toISOString(),
                                name: 'Alternativa ' + period + ' - ' + now.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'}),
                                lessons: message.lessons
                            };
                            sendProgress('validating');
                            validateCandidate(db, plan, fixed);
                            if (!e.sender.isDestroyed()) e.sender.send('schedule-candidate', {status: 'candidate', plan} satisfies SearchEvent);
                            break;
                        }
                        case 'complete':
                        case 'timeout':
                            outcome = message;
                            break;
                        case 'infeasible':
                            outcome = {status: 'infeasible', diagnosis: describeInfeasible(db, fixed, message)};
                            break;
                        case 'invalid_fixed':
                            throw Error('As aulas fixadas não permitem completar a carga cadastrada. Revise os cadeados e a duração dos blocos.');
                        default:
                            throw Error('O motor de geração encontrou um erro.');
                    }
                } catch (error) {
                    failure = error instanceof Error ? error : Error(String(error));
                    child.kill();
                }
            });
            child.on('close', (code) => {
                clearTimeout(timer);
                lines.close();
                active = undefined;
                if (stopped) resolve({status: stopped});
                else if (failure) reject(failure);
                else if (code === 0 && outcome) resolve(outcome);
                else reject(Error('O motor de geração encerrou inesperadamente.'));
            });
            child.stdin.end(JSON.stringify(input));
        });
    });
}
