import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { BrowserWindow, ipcMain } from 'electron';
import { DB, Lesson, Plan, completeness, hardIssues, isAfternoon, lessonKind, offerLoads, offerLocation, isSplitPractice, splitSessionsDisjoint, splitPracticesAreAdjacent,
    roomLabel, teacherAfternoonAvailable, uid, validate, validateDoubleBlocks } from './core';

export type SearchPhase = 'searching' | 'validating' | 'attendance' | 'optimizing';
export type SearchEvent = { status: 'candidate'; plan: Plan } | { status: 'progress'; phase: SearchPhase };
export type SearchResult = { status: 'complete' | 'timeout' | 'infeasible' | 'cancelled'; maximum?: boolean; attended?: number };

export function validateCandidate(db: DB, plan: Plan, fixed: Lesson[]) {
    validate({...db, plans: [plan]});
    if (hardIssues(db, plan.lessons).length || completeness(db, plan).length)
        throw Error('O motor devolveu uma grade com conflitos ou carga incompleta.');
    for (const lock of fixed) {
        const lesson = plan.lessons.find(x => x.id === lock.id);
        if (!lesson || !lesson.locked || lesson.offer !== lock.offer || lesson.room !== lock.room ||
            lesson.day !== lock.day || lesson.slot !== lock.slot || lesson.length !== lock.length ||
            lessonKind(lesson) !== lessonKind(lock) || lesson.practiceSession !== lock.practiceSession)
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
    if (!splitSessionsDisjoint(db.offers, plan.lessons)) throw Error('Duas práticas ocupam o mesmo subgrupo no mesmo horário.');
    if (!splitPracticesAreAdjacent(db.offers,plan.lessons))
        throw Error('O motor devolveu práticas divididas com sessões não adjacentes.');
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
            const load = offers.filter(o => o.teacher === teacher.id && isAfternoon(o) === afternoon)
                .reduce((sum, o) => sum + o.load, 0);
            const available = (afternoon ? teacherAfternoonAvailable(teacher) : teacher.available).filter(Boolean).length;
            if (load > available)
                throw Error(teacher.name + ' precisa de ' + load + ' períodos no turno ' +
                    (afternoon ? 'vespertino' : 'matutino') + ' e tem ' + available + ' disponíveis.');
        }
        for (const room of db.rooms) {
            const practice = offers.filter(o => o.practiceRoom === room.id);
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
                        case 'infeasible':
                            outcome = message;
                            break;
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
