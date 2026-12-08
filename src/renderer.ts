import type { SearchEvent, SearchPhase, SearchResult } from './schedule-solver';
import type { DB, Plan, Lesson } from './core';
declare const ReleaseHistory: {version:string; releases: {version:string; date:string; title:string; changes:Record<string,string[]>}[]};
declare const Core: typeof import('./core');
declare const ExportModel: typeof import('./export-model');
declare global {
    interface Window {
        desktop?: {
            seenRelease?: () => Promise<string | null>;
            markReleaseSeen?: () => Promise<void>;
            updateState?: () => Promise<{text: string; ready: boolean; available?: boolean}>;
            checkUpdates?: () => Promise<void>;
            downloadUpdate?: () => Promise<void>;
            installUpdate?: () => Promise<boolean>;
            onUpdate?: (callback: (state: {text: string; ready: boolean; available?: boolean}) => void) => void;
            searchSchedule?: (period: string, plan: string, revision: number) => Promise<SearchResult>;
            cancelSchedule?: () => Promise<void>;
            onScheduleCandidate?: (callback: (event: SearchEvent) => void) => () => void;
            read: () => Promise<DB>;
            save: (d: DB, reason?: string) => Promise<DB>;
            history: () => Promise<{
                id: number;
                created: string;
                reason: string;
            }[]>;
            restoreHistory: (id: number, revision: number) => Promise<DB>;
            folder: () => Promise<void>;
            export: () => Promise<boolean>;
            import: () => Promise<DB | null>;
            pdf: (period?:string, view?:string) => Promise<boolean>;
            word?: (id:string, view:string, revision:number) => Promise<boolean>;
        };
    }
}
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const $$ = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
const esc = (x: unknown) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
let db: DB, period = '', page = 'schedule', planId = '', busy = false, dragId = '', editing: string | null = null;
let undo: {plan: Plan; cohort: string}[] = [];
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let selectedView = 'cohort', saving = false, exporting = false;
let graduateExpanded = localStorage.getItem('celgrade-graduates-expanded') !== 'false';
let renamingPlan: string | null = null;
let lastRenderedPage: string | null = null;
let movingPracticeGroup = false;
let mouseDrag: {id: string; x: number; y: number; group: boolean; started: boolean} | undefined;
let suppressScheduleClick = false;
const dropCache = new Map<HTMLElement, ReturnType<typeof Core.move>>();
const labels: Record<string, string> = { schedule: 'Quadro de horários', rooms: 'Salas', teachers: 'Professores', subjects: 'Disciplinas', cohorts: 'Turmas / etapas', offers: 'Ofertas de disciplinas', graduates: 'Formandos', periods: 'Períodos letivos', backup: 'Dados e backup', about: 'Sobre' };
// Ícones sem dependência de fontes ou bibliotecas externas: o mesmo traço em toda a interface.
const svgIcon = (paths: string) => '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
const iconPaths: Record<string,string> = {
    schedule: '<rect x="3.5" y="4.5" width="17" height="16" rx="2"/><path d="M3.5 10h17M9.2 10v10.5M14.8 10v10.5M8 2.5v4M16 2.5v4"/>',
    rooms: '<path d="M3 21h18M5 21V5l10-2v18M15 8h5v13M9 7h2M9 11h2M9 15h2M9 21v-3h3"/>',
    teachers: '<path d="M10 4h11v11h-7M14 8h4M14 11h4"/><circle cx="7" cy="10" r="3"/><path d="M2 21v-2a5 5 0 0 1 10 0v2"/>',
    subjects: '<path d="M12 6c-3-2-6-2.5-10-1.5v14c4-1 7-.5 10 2 3-2.5 6-3 10-2v-14C18 3.5 15 4 12 6ZM12 6v14.5"/>',
    cohorts: '<circle cx="9" cy="8" r="3"/><path d="M2.5 20v-2a6.5 6.5 0 0 1 13 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3.5 5v1"/>',
    offers: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6M9 9h6M9 13h6M9 17h3"/><path d="m14 17 2 2 4-4"/>',
    graduates: '<path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11v5c4 3 8 3 12 0v-5M22 9v6"/>',
    periods: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18M8 15h3M14 15h3M8 18h3"/>',
    backup: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
    about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    folder: '<path d="M3 7V5a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M3 10h18"/>',
    edit: '<path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m15 4 5 5M10 16l-3 1 1-3L17 5a2.1 2.1 0 0 1 3 3l-10 8Z"/>',
    delete: '<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
    generate: '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15ZM4.5 14l.8 1.7L7 16.5l-1.7.8L4.5 19l-.8-1.7L2 16.5l1.7-.8L4.5 14Z"/>',
    add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    undo: '<path d="M3 8h12a6 6 0 0 1 0 12h-2M3 8l5-5M3 8l5 5"/>',
    word: '<path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 3v5h4M7 12l2 5 3-5 3 5 2-5"/>',
    pdf: '<path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 3v5h4M12 11v6m-3-3 3 3 3-3"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path class="lock-shackle" d="M8 10V7a4 4 0 1 1 8 0v3"/><path d="M12 14v3"/>',
    unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path class="lock-shackle" d="M8 10V7a4 4 0 0 1 7.5-2"/><path d="M12 14v3"/>',
    weekly: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3M14 18h3"/>',
    attended: '<path d="m2 8 10-5 10 5-10 5L2 8Z"/><path d="M6 10v5c3 2.5 6 3 9 2M22 8v5M15 18l2.5 2.5L22 16"/>',
    gaps: '<rect x="3" y="4" width="17" height="17" rx="2"/><path d="M7 2.5v3M16 2.5v3M3 9h17M7 13h4M7 17h3"/><circle cx="17" cy="17" r="5"/><path d="M17 14.5v2.7l1.6 1"/>'
};
const navIcons: Record<string,string> = Object.fromEntries(
    Object.entries(iconPaths).map(([key, paths]) => [key, svgIcon(paths)])
);
function metricCard(kind: string, icon: string, value: number | string, label: string) {
    return '<div class="metric-card metric-card--' + kind + '"><span class="metric-icon" aria-hidden="true">' +
        navIcons[icon] + '</span><div class="metric-content"><strong class="metric-value">' + esc(value) +
        '</strong><span class="metric-label">' + esc(label) + '</span></div></div>';
}
const days = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'];
function notice(s: string, bad = false, persistent = false) {
    if (noticeTimer) clearTimeout(noticeTimer);
    const el = $('#notice');
    $('#notice-text').textContent=s; el.className='visible'+(bad?' bad':'');
    $('#notice-close').onclick=()=>{el.classList.remove('visible');if(noticeTimer)clearTimeout(noticeTimer);noticeTimer=null;};
    if (!persistent) noticeTimer = setTimeout(() => { el.classList.remove('visible'); noticeTimer = null; }, bad ? 10000 : 4000);
}
function explainError(error: unknown, _location: string): string {
    const raw = error instanceof Error ? error.message : String(error);
    return raw.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '').replace(/^Local: [^\n]*\nCampo: [^\n]*\nProblema: /, '')
        .replace(/\nComo resolver: [\s\S]*$/, '');
}
function describeMovement(issues: string[], _location: string) {
    return issues.length ? issues.join('\n') : 'Movimento permitido';
}
function plan() { return db.plans.find(p => p.id === planId && p.period === period); }
function planStatus(p: Plan): 'green'|'yellow'|'red' {
    if (Core.hardIssues(db,p.lessons).length || Core.completeness(db,p).length) return 'red';
    if (Core.graduateReport(db,p).some(r=>!r.ok || r.limited)) return 'yellow';
    return 'green';
}
function updatePlanSelect() {
    const p=plan(), sel=$<HTMLSelectElement>('#plans');
    sel.dataset.status = p ? planStatus(p) : '';
    $('#rename-plan').toggleAttribute('disabled',!p);
    $('#delete-plan').toggleAttribute('disabled',!p);
    $('#delete-all-plans').toggleAttribute('disabled',!db.plans.some(x=>x.period===period));
}
function hasCohortUndo(cohort: string) {return undo.some(x=>x.plan.id===planId && x.cohort===cohort);}
async function deleteAllPlans() {
    const count=db.plans.filter(x=>x.period===period).length;
    if(!count || saving || busy) return;
    if(!await confirmInApp('Excluir todas as alternativas',
        'Excluir '+count+' alternativa(s) do período '+period+'? Os cadastros e as alternativas dos outros períodos serão preservados.',
        'Excluir todas',true))return;
    const n=structuredClone(db);n.plans=n.plans.filter(x=>x.period!==period);
    try{await save(n,'Antes de excluir todas as alternativas de '+period);planId='';undo=[];render();notice(count+' alternativa(s) excluída(s).');}
    catch(e){notice(explainError(e,'Excluir alternativas'),true)}
}
async function deletePlan() {
    const p=plan(); if (!p || busy || saving) return;
    if (!await confirmInApp('Excluir alternativa', 'Excluir "' + p.name + '"? As demais alternativas serão preservadas.', 'Excluir alternativa', true)) return;
    const n=structuredClone(db); n.plans=n.plans.filter(x=>x.id!==p.id);
    try {await save(n,'Antes de excluir alternativa');planId='';undo=[];render();notice('Alternativa excluída.');}
    catch(e){notice(explainError(e,'Excluir alternativa'),true);}
}
function name(kind: 'rooms' | 'teachers' | 'subjects' | 'cohorts', id: string) {
    const item=db[kind].find(x=>x.id===id);
    return item ? (kind==='rooms' ? Core.roomLabel(item as import('./core').Resource) : item.name) : 'Não encontrado';
}
function attachDialogClose(dialog: HTMLDialogElement, cancel: HTMLElement) {
    const close=document.createElement('button');
    close.type='button'; close.className='dialog-close'; close.textContent='×';
    close.setAttribute('aria-label','Fechar'); close.onclick=()=>cancel.click();
    dialog.append(close);
}
function confirmInApp(title: string, message: string, action = 'Confirmar', dangerous = false): Promise<boolean> {
    return new Promise(resolve => {
        const dialog=document.createElement('dialog'); dialog.className='cel-confirm'; dialog.setAttribute('aria-label',title);
        dialog.innerHTML='<div class="cel-confirm-head"><span class="cel-confirm-icon">!</span><h2>'+esc(title)+'</h2></div>'+
          '<p class="cel-confirm-message">'+esc(message)+'</p><div class="cel-confirm-actions">'+
          '<button type="button" data-choice="cancel">Cancelar</button><button type="button" class="'+(dangerous?'confirm-danger':'primary')+'" data-choice="yes">'+esc(action)+'</button></div>';
        const previous=document.activeElement as HTMLElement|null;
        let finished=false;
        const finish=(ok:boolean)=>{if(finished)return;finished=true;dialog.close();dialog.remove();previous?.focus();resolve(ok);};
        dialog.querySelector<HTMLButtonElement>('[data-choice="cancel"]')!.onclick=()=>finish(false);
        dialog.querySelector<HTMLButtonElement>('[data-choice="yes"]')!.onclick=()=>finish(true);
        dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false)});
        dialog.addEventListener('click',e=>{if(e.target===dialog)finish(false)});
        attachDialogClose(dialog,dialog.querySelector('[data-choice="cancel"]')!);
        document.body.append(dialog);dialog.showModal();
        dialog.querySelector<HTMLButtonElement>('[data-choice="cancel"]')!.focus();
    });
}
async function save(next: DB, reason = 'Alteração de ' + (labels[page] || page)) {
    if (saving)
        throw Error('Aguarde o salvamento em andamento.');
    Core.validate(next);
    saving = true;
    try {
        if (window.desktop)
            db = await window.desktop.save(next, reason);
        else {
            const raw = localStorage.getItem('celgrade-lm-v2');
            if (raw && JSON.parse(raw).revision !== next.revision)
                throw Error('Dados alterados em outra aba. Recarregue.');
            next.revision++;
            localStorage.setItem('celgrade-lm-v2', JSON.stringify(next));
            db = next;
        }
    }
    finally {
        saving = false;
    }
}
window.addEventListener('unhandledrejection', event => { event.preventDefault(); notice('Não foi possível concluir: ' + String(event.reason), true); });
function button(id: string, text: string, cls = '') { const key = ({generate:'generate',add:'add',undo:'undo','rename-plan':'edit',pdf:'pdf',word:'word',export:'backup',import:'folder'} as Record<string,string>)[id]; return `<button id="${id}" class="${cls}">${key ? navIcons[key] : ''}${text.replace(/^[✦+] /, '')}</button>`; }
type ChoiceItem = {id: string; name: string; sortName?: string};
const alphabetical = new Intl.Collator('pt-BR', {numeric: true, sensitivity: 'base'});
const searchable = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
function options(items: ChoiceItem[], value: string) {
    return [...items].sort((a,b) => Number(Boolean(a.id)) - Number(Boolean(b.id)) ||
        alphabetical.compare(a.sortName ?? a.name, b.sortName ?? b.name)).map(x => `<option value="${esc(x.id)}" ${x.id === value ? 'selected' : ''}>${esc(x.name)}</option>`).join(''); }
function offerChoice(name: string, label: string, items: ChoiceItem[], value: string, required = true) {
    const id = 'offer-choice-' + name;
    return '<div class="offer-choice"><label id="' + id + '-label">' + label + '</label>' +
        '<details><summary aria-labelledby="' + id + '-label ' + id + '-selected"><span id="' + id +
        '-selected"></span><span aria-hidden="true">⌄</span></summary><div class="offer-options">' +
        '<input type="search" autocomplete="off" aria-label="Filtrar ' + label.toLocaleLowerCase('pt-BR') +
        '" placeholder="Digite para filtrar" aria-controls="' + id + '">' +
        '<div class="offer-results" role="group" aria-labelledby="' + id + '-label"></div>' +
        '<small class="muted" role="status" hidden>Nenhuma opção encontrada.</small></div></details>' +
        '<select hidden id="' + id + '" name="' + name + '"' + (required ? ' required' : '') + '>' +
        options(items, value) + '</select></div>';
}
document.addEventListener('pointerdown', event => {
    for (const choice of Array.from(document.querySelectorAll<HTMLDetailsElement>('.offer-choice details[open]'))) {
        if (event.target instanceof Node && !choice.contains(event.target)) choice.open = false;
    }
});
function wireOfferChoices() {
    $$('.offer-choice').forEach(group => {
        const details = group.querySelector('details')!;
        const summary = group.querySelector('summary')!;
        const search = group.querySelector<HTMLInputElement>('input')!;
        const select = group.querySelector<HTMLSelectElement>('select')!;
        const selected = summary.querySelector('span')!;
        const results = group.querySelector<HTMLElement>('.offer-results')!;
        const status = group.querySelector('small')!;
        const originals = Array.from(select.options);
        function matches() {
            const terms = searchable(search.value).split(/\s+/).filter(Boolean);
            return originals.filter(option => terms.every(term => searchable(option.text).includes(term)));
        }
        function filter() {
            const value = select.value;
            const visible = matches();
            select.replaceChildren(...originals.filter(option => visible.includes(option) || option.value === value));
            select.value = value;
            selected.textContent = select.selectedOptions[0]?.text || 'Selecione';
            results.replaceChildren(...visible.map(option => {
                const item = document.createElement('button');
                item.type = 'button';
                item.textContent = option.text;
                item.setAttribute('aria-pressed', String(option.value === value));
                item.onclick = () => choose(option);
                return item;
            }));
            status.hidden = visible.length !== 0;
        }
        function choose(option: HTMLOptionElement) {
            select.value = option.value;
            select.dispatchEvent(new Event('change'));
            details.open = false;
            summary.focus();
        }
        details.ontoggle = () => {
            if (!details.open) return;
            for (const other of Array.from(document.querySelectorAll<HTMLDetailsElement>('.offer-choice details[open]')))
                if (other !== details) other.open = false;
            search.focus();
        };
        details.addEventListener('focusout', event => {
            if (event.relatedTarget instanceof Node && !details.contains(event.relatedTarget)) details.open = false;
        });
        details.onkeydown = event => {
            if (event.key === 'Escape' && details.open) {
                event.preventDefault();
                event.stopPropagation();
                details.open = false;
                summary.focus();
            }
        };
        search.oninput = filter;
        search.onkeydown = event => {
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                results.querySelector('button')?.focus();
            } else if (event.key === 'Enter') {
                event.preventDefault();
                const visible = matches();
                if (visible.length === 1) choose(visible[0]);
                else results.querySelector('button')?.focus();
            }
        };
        results.addEventListener('keydown', event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const buttons = Array.from(results.querySelectorAll('button'));
            const next = buttons.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
            if (next < 0) search.focus();
            else buttons[next]?.focus();
        });
        select.oninvalid = event => {
            event.preventDefault();
            details.open = true;
            search.focus();
        };
        select.onchange = () => { search.value = ''; filter(); };
        filter();
    });
}
function download(text: string, file: string) { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
let teacherIssues: ReturnType<typeof Core.semesterTeacherIssues> = [];
let onlyPendingTeachers = false;
let lastDiagnosis: {revision:number; period:string; label:string; reasons:string[]} | undefined;
function teacherIssueCard(issue: typeof teacherIssues[number]) {
    const offers = issue.offers.map(id => db.offers.find(o=>o.id===id)!);
    return '<section class="teacher-shortage"><strong>⚠ '+(issue.afternoon?'Tarde':'Manhã')+' · Impede a geração</strong>'+
        issue.reasons.map(reason=>'<p>'+esc(reason)+'</p>').join('')+
        '<button type="button" data-review-teacher="'+esc(issue.teacher)+'" data-shift="'+(issue.afternoon?'afternoonAvailable':'available')+'">Revisar disponibilidade</button>'+
        '<details><summary>Ver ofertas vinculadas ('+offers.length+')</summary>'+offers.map(offer=>
            '<button type="button" data-review-offer="'+esc(offer.id)+'">'+esc(name('subjects',offer.subject))+' · '+esc(offer.cohort?name('cohorts',offer.cohort):'Vespertina')+'</button>').join('')+'</details></section>';
}
function wireSemesterActions() {
    $$('[data-review-offer]').forEach(b=>b.onclick=()=>{
        if (busy) return;
        page='offers'; render(); edit(b.dataset.reviewOffer!);
    });
    $$('[data-review-teacher]').forEach(b=>b.onclick=()=>{
        if (busy) return;
        page='teachers'; render(); edit(b.dataset.reviewTeacher!);
        const boxes=Array.from(document.querySelectorAll<HTMLInputElement>('#editor input[name="'+b.dataset.shift+'"]'));
        const table=boxes[0]?.closest('table');
        if (!table) return;
        const cells=new Map(boxes.map(input=>[Number(input.value),input]));
        const highlight=()=>boxes.forEach(input=>{
            const isolated=input.checked && !cells.get(Number(input.value)^1)?.checked;
            input.closest('td')?.classList.toggle('isolated-period',isolated);
        });
        highlight();
        table.addEventListener('change',highlight);
        const editor=$('#editor');
        editor.addEventListener('click',highlight);
        editor.addEventListener('close',()=>editor.removeEventListener('click',highlight),{once:true});
        const hint=document.createElement('caption');
        hint.textContent=(b.dataset.shift==='available'?'Manhã':'Tarde')+' · Os horários destacados estão marcados sem o outro período da dupla.';
        table.prepend(hint);
        (boxes.find(input=>input.closest('.isolated-period'))||boxes[0]).focus();
    });
}
function render() {
    teacherIssues=Core.semesterTeacherIssues(db,period);
    const affected=new Set(teacherIssues.map(issue=>issue.teacher)).size;
    if (lastDiagnosis && (lastDiagnosis.revision!==db.revision || lastDiagnosis.period!==period)) {
        lastDiagnosis=undefined;
        $('#generation-followup')?.remove();
    }
    const changedPage=lastRenderedPage!==page;
    clearDrag();
    // Mantém o seletor fora do conteúdo antes que uma aba seja re-renderizada.
    const periodSelect=$<HTMLSelectElement>('#period');
    $('#period-anchor').append(periodSelect);
    $('#title').textContent = labels[page];
    $('#nav').innerHTML = Object.entries(labels).map(([key, label]) => `<button data-page="${key}" class="${page === key ? 'active' : ''}"><span class="nav-icon" aria-hidden="true">${navIcons[key]}</span>${label}${key==='teachers' && affected ? ' <span class="semester-count" aria-label="'+affected+' professores com pendências">'+affected+'</span>' : ''}</button>`).join('');
    $$('[data-page]').forEach(b => b.onclick = () => { if (busy)
        return; page = b.dataset.page!; render(); });
    $('#period').innerHTML = db.periods.map(p => `<option ${p === period ? 'selected' : ''}>${p}</option>`).join('');
    if (page === 'schedule')
        renderSchedule();
    else if (page === 'backup')
        renderBackup();
    else if (page === 'about')
        renderAbout();
    else if (page === 'periods')
        renderPeriods();
    else
        renderList();
    const content=$('#content');
    content.classList.remove('page-enter');
    if(changedPage){void content.offsetWidth;content.classList.add('page-enter');}
    lastRenderedPage=page;
}
let cancelDesktopSearch: (() => void) | undefined;
const controlsDisabledForSearch = new Set<HTMLElement>();
function locationIssues() {
    return db.offers.filter(o => o.period === period)
        .map(o => ({o, labels: [o.room === null && Core.offerLoads(o).normal > 0 ? 'sala' : '',
            o.practiceRoom === null && Core.offerLoads(o).practice > 0 ? 'laboratório' : ''].filter(Boolean)}))
        .filter(x => x.labels.length)
        .sort((a,b) => alphabetical.compare(name('subjects',a.o.subject),name('subjects',b.o.subject)));
}
function pendingLocations() {
    const pending=locationIssues();
    if (!pending.length) return '';
    return '<details class="status-gaps status-locations" id="pending-locations"><summary class="status-pill">' +
        'Ofertas sem sala definida (' + pending.length + ') <span class="gap-chevron" aria-hidden="true">⌄</span></summary>' +
        '<div class="status-gaps-menu"><ul>' + pending.map(({o,labels}) =>
            '<li><strong>' + esc(name('subjects',o.subject)) + '</strong> · ' +
            esc(o.afternoon ? 'Vespertina' : name('cohorts',o.cohort)) +
            ' · Falta ' + esc(labels.join(' e ')) + '</li>').join('') + '</ul></div></details>';
}
function semesterSummary(current: Plan | undefined) {
    const alternativeIssues=current ? Core.planWarnings(db,current) : [];
    const count=new Set(teacherIssues.map(i=>i.teacher)).size;
    const pending=locationIssues();
    const periodOffers=db.offers.filter(o=>o.period===period);
    const ruleIssues=Core.practiceRuleIssues(periodOffers);
    const pairs=Core.practiceRotationPairs(periodOffers);
    const caption=[count ? count+(count===1?' professor com impedimento':' professores com impedimento') : ruleIssues.length?'':'Nenhum impedimento identificado nos cadastros',
        ruleIssues.length?ruleIssues.length+' pendência(s) de regras práticas':'',
        pending.length ? pending.length+(pending.length===1?' oferta sem local definido':' ofertas sem local definido') : '',
        lastDiagnosis?'Diagnóstico da busca disponível':''].filter(Boolean).join(' · ');
    return '<details class="semester-summary"><summary><strong>Visão do semestre · '+esc(period)+'</strong><span>'+esc(caption)+'</span></summary>'+
        teacherIssues.map(i=>'<div class="semester-item"><strong>'+esc(name('teachers',i.teacher))+'</strong>'+teacherIssueCard(i)+'</div>').join('')+
        ruleIssues.map(i=>'<div class="semester-item"><strong>Impedimento · '+esc(name('subjects',periodOffers.find(o=>o.id===i.offer)!.subject))+'</strong><p>'+esc(i.reason)+'</p><button type="button" data-review-offer="'+esc(i.offer)+'">Revisar oferta</button></div>').join('')+
        pairs.map(([a,b])=>{
            const lessons=current?.lessons.filter(l=>l.offer===a.id||l.offer===b.id)||[];
            const practices=lessons.filter(l=>Core.lessonKind(l)==='practice');
            const valid=practices.length===4 && [a,b].every(o=>[1,2].every(s=>practices.filter(l=>l.offer===o.id&&l.practiceSession===s&&l.length===2).length===1)) && !Core.hardIssues(db,lessons).length;
            return '<div class="semester-item"><strong>Rodízio · '+esc(name('subjects',a.subject)+' / '+name('subjects',b.subject))+'</strong><p>'+(!current?'A verificar na geração.':valid?'Verificado: P1 com P1 e P2 com P2, em blocos consecutivos.':'Pendência: revise a alternativa ou gere outra.')+'</p><p>Metade A: '+esc(name('subjects',a.subject))+' P1 + '+esc(name('subjects',b.subject))+' P2. Metade B: '+esc(name('subjects',b.subject))+' P1 + '+esc(name('subjects',a.subject))+' P2.</p><button type="button" data-review-offer="'+esc(a.id)+'">Revisar rodízio</button></div>';
        }).join('')+
        pending.map(({o,labels})=>'<div class="semester-item"><strong>Atenção · '+esc(name('subjects',o.subject))+'</strong><p>Local pendente: '+esc(labels.join(' e '))+'. A geração continua disponível.</p><button type="button" data-review-offer="'+esc(o.id)+'">Revisar oferta</button></div>').join('')+
        (current?'<div class="semester-item"><strong>Alternativa · '+esc(current.name)+'</strong>'+(alternativeIssues.length?alternativeIssues.map(x=>'<p>'+esc(x)+'</p>').join(''):'<p>Cargas e conflitos de horário conferidos.</p>')+'</div>':'')+
        (lastDiagnosis?'<section class="semester-item"><strong>Última tentativa · '+esc(lastDiagnosis.label)+'</strong>'+lastDiagnosis.reasons.map(r=>'<p>'+esc(r)+'</p>').join('')+'</section>':'')+
        (!count?'<p>A geração verifica a combinação de horários, turmas, locais e cadeados.</p>':'')+'</details>';
}
function renderSchedule() {
    const plans = db.plans.filter(p => p.period === period);
    if (!plan())
        planId = plans.at(-1)?.id || '';
    const p = plan();
    $('#content').innerHTML = `<div class="panel no-print schedule-tools"><div id="schedule-status"></div>${semesterSummary(p)}<div class="actions"><div class="command-group"><small>GERAÇÃO</small><div class="actions">${button('generate','✦ Gerar outra alternativa','primary')}<select id="plans" aria-label="Selecionar alternativa" class="plan-select"><option value="">Selecione uma grade</option>${plans.map(x=>`<option value="${esc(x.id)}" data-status="${planStatus(x)}" ${x.id===planId?'selected':''}>${planStatus(x)==='green'?'🟢':planStatus(x)==='yellow'?'🟡':'🔴'} ${esc(x.name)}</option>`).join('')}</select>${button('rename-plan','Renomear')}${button('cancel-generation','Cancelar busca')}</div></div><div class="command-group"><small>ALTERNATIVAS</small><div class="actions"><div class="delete-pair"><button id="delete-plan" class="delete-action" type="button" title="Excluir apenas a alternativa selecionada">${navIcons.delete}Excluir uma</button><button id="delete-all-plans" class="delete-action" type="button" title="Excluir todas as alternativas deste período">Excluir todas</button></div></div></div><div class="command-group"><small>EXPORTAÇÃO E VISUALIZAÇÃO</small><div class="actions">${button('pdf','Salvar PDF')}${button('word','Salvar Word')}<select id="view"><option value="cohort">Por turma</option><option value="teacher">Por professor</option><option value="graduate">Por formando</option></select></div></div></div><p class="muted">As alternativas anteriores são preservadas. O cadeado fixa uma aula. Arraste ou clique na aula e depois no destino para mover ou trocar blocos da mesma turma. Esc cancela. Botão direito altera a sala.</p><div id="schedule-diagnostics"></div></div><div id="report"></div><div id="tables"></div>`;
    wireSemesterActions();
    $('#generate').onclick = generate;
    $('#cancel-generation').hidden = true;
    $<HTMLSelectElement>('#view').value = selectedView;
    $('#rename-plan').onclick = renamePlan;
    $('#plans').onchange = e => { planId = (e.target as HTMLSelectElement).value; undo = []; render(); };
    $('#delete-plan').onclick = deletePlan;
    $('#delete-all-plans').onclick = deleteAllPlans;
    updatePlanSelect();
    $('#pdf').onclick = () => void exportSchedule('pdf');
    $('#word').onclick = () => void exportSchedule('docx');
    $<HTMLButtonElement>('#word').disabled = !window.desktop?.word;
    $('#view').onchange = () => { selectedView = $<HTMLSelectElement>('#view').value; clearDrag(); renderTables(); };
    if (cancelDesktopSearch) showSearchControls();
    if (p) {
        const q=Core.quality(db,p),reports=Core.graduateReport(db,p),warnings=Core.planWarnings(db,p);
        const gaps=Core.cohortGaps(db,p);
        const attended=reports.filter(g=>g.ok).length;
        $('#schedule-status').innerHTML =
          '<div class="schedule-status-bar"><span class="schedule-status-heading">RESUMO DA ALTERNATIVA</span><div class="schedule-status-values">'+
          '<span class="status-pill" title="Aulas semanais">'+navIcons.weekly+'<strong>'+p.lessons.reduce((n,l)=>n+l.length,0)+'</strong> aulas</span>'+
          '<span class="status-pill" title="Blocos fixos">'+navIcons.lock+'<strong>'+p.lessons.filter(l=>l.locked).length+'</strong> blocos fixos</span>'+
          '<details id="gap-details" class="status-gaps"><summary class="status-pill" title="Ver janelas nas turmas">'+navIcons.gaps+'<strong>'+gaps.length+'</strong> janelas <span class="gap-chevron" aria-hidden="true">⌄</span></summary>'+
          '<div class="status-gaps-menu"><p class="muted">Janelas são horários vagos entre duas aulas da mesma turma no mesmo dia. Não são conflitos.</p>'+
          (gaps.length?'<div class="record-chips">'+gaps.map(x=>'<span class="record-chip">'+esc(db.cohorts.find(c=>c.id===x.cohort)?.name||'Turma')+' · '+esc(days[x.day])+' · '+esc(Core.shiftTimes(Boolean(x.afternoon))[x.slot])+'</span>').join('')+'</div>':'<p class="muted">Nenhuma janela nesta alternativa.</p>')+'</div></details>'+pendingLocations()+'</div></div>';
        $('#schedule-diagnostics').innerHTML = warnings.length?
          '<section class="diagnostics" role="status"><h3>⚠ Atenção à grade · '+warnings.length+' aviso(s)</h3>'+warnings.map(s=>'<p>'+esc(s)+'</p>').join('')+'</section>':'';
        $('#report').innerHTML =
          '<div class="panel no-print graduate-dashboard"><div class="graduate-dashboard-top"><div class="graduate-title-group"><span class="graduate-title-icon" aria-hidden="true">'+navIcons.attended+'</span><div><h2>Formandos</h2><p class="muted">'+attended+' de '+reports.length+' atendidos · '+(reports.length?Math.round(attended*100/reports.length):0)+'% compatíveis</p></div></div><button id="toggle-graduate-dashboard" type="button" aria-expanded="'+graduateExpanded+'">'+(graduateExpanded?'Recolher':'Expandir')+'</button></div>'+
          '<div id="graduate-dashboard-body" '+(graduateExpanded?'':'hidden')+'>'+ 
          '<section class="graduate-list"><div class="section-heading"><h3>Formandos · '+attended+'/'+reports.length+' compatíveis</h3><button id="expand-graduates" type="button">Expandir todos</button></div>'+
          reports.map(g=>'<details class="summary '+(g.ok?'ok':'warning')+'"><summary><span class="avatar" aria-hidden="true">'+esc(g.name.slice(0,1))+'</span><b>'+esc(g.name)+'</b><span>'+(g.ok?'Disciplinas compatíveis':'Pendências')+'</span></summary><p>'+(g.ok?'Todas as disciplinas necessárias estão compatíveis.':esc(g.reasons.join('; ')))+(g.limited?' (nem todos os horários puderam ser conferidos)':'')+'</p></details>').join('')+
          '</section></div></div>';
        $('#toggle-graduate-dashboard').onclick=()=>{graduateExpanded=!graduateExpanded;localStorage.setItem('celgrade-graduates-expanded',String(graduateExpanded));$('#graduate-dashboard-body').hidden=!graduateExpanded;$('#toggle-graduate-dashboard').textContent=graduateExpanded?'Recolher':'Expandir';$('#toggle-graduate-dashboard').setAttribute('aria-expanded',String(graduateExpanded))};
    }
    if(!p) $('#schedule-status').innerHTML = '<div class="schedule-status-bar"><span class="schedule-status-heading">RESUMO DA ALTERNATIVA</span><span class="muted">Selecione ou gere uma alternativa para visualizar os indicadores.</span><div class="schedule-status-values">'+pendingLocations()+'</div></div>';
    const expand=document.querySelector<HTMLButtonElement>('#expand-graduates');
    if(expand)expand.onclick=()=>{const entries=$$('.graduate-list details') as HTMLDetailsElement[];const open=entries.some(d=>!d.open);entries.forEach(d=>d.open=open);expand.textContent=open?'Recolher todos':'Expandir todos'};
    renderTables();
}
// Documento independente da interface: grade limpa para PDF e impressão A4.
function renderTables() {
    const hues=offerColors();
    const p = plan();
    if (!p) {
        $('#tables').innerHTML = '<div class="panel empty"><h2>Bem-vinda ao CelGrade LM</h2><p>Cadastre os recursos e as ofertas, ou carregue o exemplo para começar.</p></div>';
        return;
    }
    const mode = ($<HTMLSelectElement>('#view')?.value || 'cohort');
    const groups = ExportModel.groupsFor(db,p,ExportModel.isView(mode)?mode:'cohort');
    const printHeader = '<div id="print-header"><div class="print-eyebrow">PLANEJAMENTO ACADÊMICO</div><h1>Quadro de horários</h1><p>Período letivo ' + esc(period) + ' · ' + esc(p.name) + '</p></div>';
    $('#tables').classList.add('schedule-tables');
    $('#tables').innerHTML = groups.map(g => {
        const slotTimes = Core.shiftTimes(g.afternoon);
        const breakSlot = g.afternoon ? 4 : 2;
        const breakLabel = g.afternoon ? '16:30–16:40 · INTERVALO' : '09:10–09:20 · INTERVALO';
        const shiftKey = g.afternoon ? 'afternoon' : 'morning';
        return `<article class="panel"><div class="group-heading"><h2>${esc(g.title)} <span class="tag">${period}</span></h2>${mode==='cohort'?`<div class="cohort-actions"><button type="button" data-undo-cohort="${esc(g.id)}" ${hasCohortUndo(g.id)?'':'disabled'}>${navIcons.undo}Desfazer movimento</button></div>`:''}</div>${mode === 'graduate' ? graduateNote(g.id, p) : ''}<div class="print-warning">${[...Core.hardIssues(db, p.lessons), ...Core.completeness(db, p)].length ? 'RASCUNHO — esta grade contém conflitos ou cargas incompletas.' : ''}</div><div class="scroll"><table class="grid"><thead><tr><th>Horário</th>${days.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>${slotTimes.map((t, slot) => `${slot === breakSlot ? `<tr class="break"><td colspan="6">${breakLabel}</td></tr>` : ''}<tr><td class="time">${t}</td>${days.map((_, day) => { const ls = g.lessons.filter(l => l.day === day && slot >= l.slot && slot < l.slot + l.length); return `<td data-cohort="${mode === 'cohort' ? esc(g.id) : ''}" data-shift="${shiftKey}" data-day="${day}" data-slot="${slot}"><div class="slot-cards">${ls.map(l => { const o = db.offers.find(o => o.id === l.offer)!; return `<div class="lesson offer-colored ${l.locked ? 'locked' : ''}" data-offer-hue="${hues.get(o.id)}" tabindex="0" role="button" aria-label="${l.locked ? 'Aula travada. Esta posição será preservada. Botão direito para alterar sala' : 'Selecionar aula; botão direito ou Shift+F10 para alterar sala'}" data-movable="${mode === 'cohort' && !l.locked}" data-lesson="${l.id}">${slot === l.slot ? `<button data-lock="${l.id}" title="${l.locked ? 'Destravar aula' : 'Fixar aula'}">${navIcons[l.locked ? 'lock' : 'unlock']}</button>` : ''}${mode === 'cohort' && !l.locked && l.practiceSession && slot === l.slot ? `<button type="button" data-move-practices="${esc(l.id)}">Mover P1 e P2</button>` : ''}<b>${esc(name('subjects', o.subject))}${Core.lessonKind(l)==='practice'?' · Prática':''}</b><small>${esc(Core.offerTeacherLabel(db, o))}<br>${esc(l.room ? name('rooms', l.room) : Core.lessonKind(l) === 'practice' ? 'Sem laboratório definido' : 'Sem sala definida')}</small>${l.locked && slot === l.slot ? '<span class="lesson-lock-badge">Travada</span>' : ''}</div>`; }).join('') || '<div class="free">—</div>'}</div></td>`; }).join('')}</tr>`).join('')}</tbody></table></div></article>`;
    }).join('') || '<div class="panel">Nenhum registro para esta visualização.</div>';
    $('#tables').insertAdjacentHTML('beforeend', ExportModel.html(ExportModel.buildModel(db,p,ExportModel.isView(mode)?mode:'cohort')));
    $$('[data-undo-cohort]').forEach(b => b.onclick = () => undoMove(b.dataset.undoCohort!));
    $$('[data-lesson]').forEach(el => {
        el.style.setProperty('--offer-hue',el.dataset.offerHue!);
        el.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); openRoomEditor(el.dataset.lesson!); };
        el.addEventListener('keydown', e => { if (e.target === el && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); e.stopPropagation(); openRoomEditor(el.dataset.lesson!); } });
    });
    $$('[data-lock]').forEach(b => b.onclick = async (e) => { e.stopPropagation(); if (busy || saving)
        return; const n = structuredClone(db), p2 = n.plans.find(x => x.id === planId)!; const l = p2.lessons.find(x => x.id === b.dataset.lock)!; l.locked = !l.locked; await save(n, 'Antes de fixar/destravar aula'); undo = []; render(); const changed = document.querySelector<HTMLElement>('[data-lock="' + l.id + '"]'); changed?.classList.add('lock-transition'); changed?.addEventListener('animationend', () => changed.classList.remove('lock-transition'), {once:true}); });
    $$('[data-move-practices]').forEach(button => {
        const id = button.dataset.movePractices!;
        button.onmousedown = e => {
            e.stopPropagation();
            startMouseDrag(e, id, true);
        };
        button.onclick = e => {
            e.stopPropagation();
            if (busy || saving) return;
            if (dragId === id && movingPracticeGroup) { clearDrag(); return; }
            if (!selectMove(id, true)) return;
            notice('Práticas selecionadas. Clique no destino; Esc cancela.');
        };
    });
    $$('[data-movable=true]').forEach(el => {
        el.onmousedown = e => {
            if ((e.target as HTMLElement).closest('button')) return;
            const id = el.dataset.lesson!;
            startMouseDrag(e, id, movingPracticeGroup && dragId === id);
        };
        el.onclick = e => { e.stopPropagation(); if (busy)
            return; const id = el.dataset.lesson!; if (dragId) {
            if (dragId === id) {
                clearDrag();
                return;
            }
            void applyDrop(el.closest('td')!);
            return;
        } selectMove(id, false); notice('Aula selecionada. Clique no destino; Esc cancela.'); };
        el.onkeydown = e => { if (e.target !== el)
            return; if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            el.click();
        } };
    });
    $$('td[data-cohort]').forEach(cell => {
        cell.tabIndex = 0;
        cell.onmousemove = e => showDropPreview(cell, e.clientX, e.clientY);
        cell.onmouseleave = () => { $('#tip').hidden = true; };
        cell.onclick = () => { if (dragId)
            void applyDrop(cell); };
        cell.onkeydown = e => { if (e.target !== cell)
            return; if (dragId && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            void applyDrop(cell);
        } };
    });
}
function selectMove(id: string, group: boolean) {
    const current = plan();
    if (group && (!current || !Core.practiceMoveGroup(db, current, id).length)) {
        notice('A alternativa precisa ter os dois blocos práticos identificados.', true);
        return false;
    }
    dragId = id;
    movingPracticeGroup = group;
    paintTargets();
    return true;
}
function startMouseDrag(event: MouseEvent, id: string, group: boolean) {
    if (event.button !== 0 || busy || saving) return;
    mouseDrag = {id, x: event.clientX, y: event.clientY, group, started: false};
}
function cellAt(x: number, y: number) {
    return document.elementFromPoint(x, y)?.closest<HTMLElement>('td[data-cohort]');
}
function showDropPreview(cell: HTMLElement, x: number, y: number) {
    if (!dragId) return;
    const result = checkDrop(cell);
    const current = plan()!;
    const lesson = current.lessons.find(l => l.id === dragId);
    const offer = db.offers.find(o => o.id === lesson?.offer);
    const dates = (l: Lesson) => {
        const o = db.offers.find(o => o.id === l.offer);
        const times = Core.shiftTimes(Core.lessonIsAfternoon(o, l));
        return days[l.day] + ' · ' + times[l.slot].split('–')[0] + '–' + times[l.slot+l.length-1].split('–')[1];
    };
    const title = offer ? name('subjects', offer.subject) : 'Aula';
    const preview = movingPracticeGroup && lesson && !result.red.length
        ? result.plan.lessons.filter(l => l.offer === lesson.offer && l.practiceSession)
            .sort((a,b) => a.practiceSession! - b.practiceSession!)
            .map(l => 'P' + l.practiceSession + ' · ' + dates(l)).join('\n')
        : days[Number(cell.dataset.day)] + ' · ' +
            Core.shiftTimes(cell.dataset.shift === 'afternoon')[Number(cell.dataset.slot)];
    const detail = preview + '\n' + dropText(result);
    const tip = $('#tip');
    if (tip.dataset.dragTitle !== title || tip.dataset.dragDetail !== detail) {
        tip.innerHTML = '<div class="drag-tip-title">' + esc(title) + '</div>' +
            '<div class="drag-tip-description">' + esc(detail) + '</div>';
        tip.dataset.dragTitle = title;
        tip.dataset.dragDetail = detail;
    }
    tip.hidden = false;
    positionDropTip(x, y);
}
let pointerPosition = {x: 0, y: 0};
window.addEventListener('mousemove', event => {
    const drag = mouseDrag;
    if (!drag) return;
    if (!(event.buttons & 1)) { if (drag.started) clearDrag(); else mouseDrag = undefined; return; }
    if (!drag.started) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
        if (!selectMove(drag.id, drag.group)) { mouseDrag = undefined; return; }
        drag.started = true;
        document.body.classList.add('dragging-schedule');
    }
    pointerPosition = {x: event.clientX, y: event.clientY};
    const cell = cellAt(pointerPosition.x, pointerPosition.y);
    if (cell) showDropPreview(cell, pointerPosition.x, pointerPosition.y);
    else $('#tip').hidden = true;
});
window.addEventListener('scroll', () => {
    if (!mouseDrag?.started) return;
    const {x,y} = pointerPosition;
    const cell = cellAt(x,y);
    if (cell) showDropPreview(cell,x,y);
    else $('#tip').hidden = true;
}, true);
window.addEventListener('mouseup', event => {
    const dragging = mouseDrag?.started;
    mouseDrag = undefined;
    if (!dragging || event.button !== 0) return;
    suppressScheduleClick = true;
    setTimeout(() => { suppressScheduleClick = false; }, 0);
    const cell = cellAt(event.clientX,event.clientY);
    if (cell) void applyDrop(cell);
    else clearDrag();
});
window.addEventListener('click', event => {
    if (!suppressScheduleClick || !event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
}, true);
window.addEventListener('blur', () => { if (mouseDrag) clearDrag(); });
function offerColors() {
    // A ordem de cadastro é independente da posição da aula e da alternativa exibida.
    return new Map(db.offers.map((o,i)=>[o.id,((155+i*137.507764)%360).toFixed(4)]));
}
function graduateNote(id: string, p: Plan) { const r = Core.graduateReport(db, p).find(r => r.id === id)!; return `<p class="${r.ok ? 'ok' : 'warning'}">${r.ok ? 'Todas as disciplinas necessárias estão compatíveis.' : esc(r.reasons.join('; '))}${r.limited ? ' Nem todos os horários puderam ser conferidos.' : ''}</p>`; }
function dropText(r: ReturnType<typeof Core.move>) { return r.red.length ? describeMovement(r.red, 'Quadro de horários') : r.yellow.length ? 'Movimento exige confirmação:\n' + r.yellow.join('\n') : 'Movimento permitido'; }
function checkDrop(cell: HTMLElement) { const cached = dropCache.get(cell); if (cached)
    return cached; const p = plan()!, l = p.lessons.find(x => x.id === dragId); if (!l)
    return { plan: p, red: ['Aula não encontrada'], yellow: [] }; const o = db.offers.find(x => x.id === l.offer)!; const afternoon = Core.lessonIsAfternoon(o,l); if (cell.dataset.shift !== (afternoon ? 'afternoon' : 'morning'))
    return { plan: p, red: ['Mova dentro do mesmo turno (matutino ou vespertino).'], yellow: [] }; if (!afternoon && cell.dataset.cohort !== o.cohort)
    return { plan: p, red: ['Mova dentro da mesma turma. A oferta não muda de turma pelo arraste.'], yellow: [] }; return movingPracticeGroup
        ? Core.movePractices(db, p, l.id, +cell.dataset.day!, +cell.dataset.slot!)
        : Core.move(db, p, l.id, +cell.dataset.day!, +cell.dataset.slot!, l.room); }
function paintTargets() { dropCache.clear(); $$('td[data-cohort]').forEach(c => { c.classList.remove('red', 'yellow', 'green'); const r = checkDrop(c); dropCache.set(c, r); c.classList.add(r.red.length ? 'red' : r.yellow.length ? 'yellow' : 'green'); c.title = dropText(r); }); const ids = new Set(movingPracticeGroup && plan() ? Core.practiceMoveGroup(db, plan()!, dragId).map(l => l.id) : [dragId]); $$('[data-lesson]').forEach(el => el.classList.toggle('selected', ids.has(el.dataset.lesson!))); }
function clearDrag() { mouseDrag = undefined; movingPracticeGroup = false; document.body.classList.remove('dragging-schedule'); dragId = ''; dropCache.clear(); $('#tip').hidden = true; delete $('#tip').dataset.dragTitle; delete $('#tip').dataset.dragDetail; $$('td[data-cohort]').forEach(c => { c.classList.remove('red', 'yellow', 'green'); c.removeAttribute('title'); }); $$('.lesson.selected').forEach(c => c.classList.remove('selected')); }
window.addEventListener('keydown', e => { if (e.key === 'Escape')
    clearDrag(); });
async function applyDrop(cell: HTMLElement) {
    if (!dragId || busy || saving)
        return;
    const r = checkDrop(cell);
    clearDrag();
    if (r.red.length) {
        notice('Movimento bloqueado.\n' + describeMovement(r.red, 'Quadro de horários — movimentação de aula'), true);
        return;
    }
    if (r.yellow.length && !await confirmInApp('Confirmar exceção de horário', r.yellow.join('\n'), 'Permitir choque de horários'))
        return;
    const previous = structuredClone(plan()!);
    if (Core.signature(previous) === Core.signature(r.plan))
        return;
    const n = structuredClone(db);
    n.plans = n.plans.map(x => x.id === planId ? r.plan : x);
    try {
        await save(n, r.yellow.length ? 'Antes de movimento com exceção' : 'Antes de mover aula');
        const changed = r.plan.lessons.find(l=>{const old=previous.lessons.find(x=>x.id===l.id);return old&&(l.day!==old.day||l.slot!==old.slot||l.room!==old.room);});
        const changedOffer=db.offers.find(o=>o.id===changed?.offer); undo.push({plan:previous,cohort:changed&&Core.lessonIsAfternoon(changedOffer,changed)?'__afternoon__':(changedOffer?.cohort||'')});
        if (undo.length > 30)
            undo.shift();
        render();
        notice(r.yellow.length ? 'Alteração salva com exceção para formandos.' : 'Alteração salva.');
    }
    catch (e) {
        notice(explainError(e, labels[page] || 'Operação atual'), true);
    }
}
async function renamePlan() { const p = plan(); if (!p)
    return; renamingPlan = p.id; $('#edit-title').textContent = 'Renomear alternativa'; $('#error').textContent = ''; $('#fields').innerHTML = `<label>Nome da alternativa<input name="name" required maxlength="200" value="${esc(p.name)}"></label>`; $<HTMLDialogElement>('#editor').showModal(); }
async function undoMove(cohort: string) {
    const index=undo.map((x,i)=>x.cohort===cohort&&x.plan.id===planId?i:-1).filter(i=>i>=0).at(-1) ?? -1;
    if(index<0){notice('Não há movimento dessa turma para desfazer.');return;}
    const n=structuredClone(db), current=n.plans.find(p=>p.id===planId);
    if(!current)return;
    const belongs = (lesson: Lesson) => {
        const offer=n.offers.find(o=>o.id===lesson.offer);
        return Core.lessonIsAfternoon(offer,lesson) ? cohort==='__afternoon__' : offer?.cohort===cohort;
    };
    const previous=undo[index].plan;
    current.lessons=current.lessons.filter(l=>!belongs(l)).concat(previous.lessons.filter(belongs));
    const priorIssues=new Set(Core.hardIssues(db,plan()!.lessons));
    if(Core.hardIssues(n,current.lessons).some(issue=>!priorIssues.has(issue))){
       notice('Desfazer criaria novos conflitos na grade.',true);return;
    }
    try{await save(n,'Antes de desfazer movimento da turma');undo.splice(index,1);render();notice('Movimento desfeito.');}
    catch(e){notice(explainError(e,'Desfazer movimento'),true);}
}
async function exportSchedule(format:'pdf'|'docx') {
    if(exporting||busy||saving)return;
    const p=plan();if(!p){notice('Selecione uma grade primeiro.');return;}
    const view=ExportModel.isView(selectedView)?selectedView:'cohort';
    const issues=Core.planWarnings(db,p);
    exporting=true;
    try{
      if(issues.length&&!await confirmInApp('Exportar grade com pendências',issues.join('\n'),'Exportar rascunho'))return;
      if(format==='pdf'){
        if(window.desktop){if(await window.desktop.pdf(p.period,view))notice('PDF salvo.');}
        else window.print();
      }else if(window.desktop?.word){
        if(await window.desktop.word(p.id,view,db.revision))notice('Documento Word salvo.');
      }else notice('A exportação Word está disponível no aplicativo desktop.',true);
    }catch(e){notice(explainError(e,'Exportação'),true);}
    finally{exporting=false;}
}
function showSearchControls() {
    for (const control of $$('button,select')) {
        if (control.id === 'plans' || control.id === 'view' || control.id === 'notice-close' ||
            control.closest('.generation-progress') || control.hasAttribute('disabled')) continue;
        controlsDisabledForSearch.add(control);
        control.setAttribute('disabled', 'true');
    }
    const cancel = $('#cancel-generation');
    cancel.hidden = false;
    cancel.removeAttribute('disabled');
    cancel.onclick = () => cancelDesktopSearch?.();
}
function generationProgress(cancel: () => void) {
    $('#generation-followup')?.remove();
    const started = Date.now();
    const modal = document.createElement('dialog');
    modal.className = 'generation-progress generation-modal';
    modal.setAttribute('aria-labelledby', 'generation-modal-title');
    modal.innerHTML = '<header><h2 id="generation-modal-title">Gerar alternativa</h2><p class="muted">' +
        esc(period) + ' · ' + db.offers.filter(o => o.period === period).length + ' ofertas</p></header>' +
        '<div class="generation-clock"><span>Tempo decorrido <strong>00:00</strong></span><span>Limite da busca <strong>00:30</strong></span></div>' +
        '<ol></ol><div class="actions"><button type="button">Cancelar busca</button></div>';
    const followup = document.createElement('details');
    followup.id = 'generation-followup';
    followup.className = 'generation-progress generation-followup no-print';
    followup.hidden = true;
    followup.innerHTML = '<summary><strong>Grade válida · buscando melhorias</strong><span><time></time> <span aria-hidden="true">⌄</span></span></summary>' +
        '<div class="generation-detail"><p></p><p class="muted"></p><button type="button">Parar melhorias</button></div>';
    $('#notice').after(followup);
    document.body.append(modal);
    modal.querySelector('button')!.onclick = cancel;
    followup.querySelector('button')!.onclick = cancel;
    modal.addEventListener('cancel', event => {event.preventDefault();cancel();});
    let current = 'checking';
    let best = '';
    let status = 'Conferindo cadastros…';
    let saved = 0;
    let finished = false;
    const phases = [
        ['checking','Conferir cadastros','Cargas, disponibilidades, salas e aulas fixadas.'],
        ['searching','Montar a primeira grade','Buscar horários que respeitem as restrições.'],
        ['validating','Validar a alternativa','Conferir conflitos e cargas antes de exibir.'],
        ['attendance','Buscar melhorias','Comparar o atendimento aos formandos.']
    ];
    function draw() {
        const seconds = String(Math.min(30, Math.floor((Date.now()-started)/1000))).padStart(2,'0');
        modal.querySelector('.generation-clock strong')!.textContent = '00:' + seconds;
        followup.querySelector('time')!.textContent = '00:' + seconds + ' / 00:30';
        const index = phases.findIndex(([phase]) => phase === current);
        modal.querySelector('ol')!.innerHTML = phases.map(([,title,desc],i) =>
            '<li class="' + (i === index ? 'current' : '') + '"><span aria-hidden="true">' +
            (i < index ? '✓' : i === index ? '●' : '○') + '</span><div><strong>' + title +
            '</strong><small>' + desc + '</small></div><small>' +
            (i < index ? 'Concluída' : i === index ? 'Em andamento' : 'Aguardando') + '</small></li>').join('');
        const paragraphs = followup.querySelectorAll('p');
        paragraphs[0].textContent = finished ? status : best;
        paragraphs[1].textContent = finished ? '' : status;
        if (!finished && saved)
            followup.querySelector('summary strong')!.textContent = saved > 1 ? 'Melhoria salva · busca em andamento' : 'Grade válida · buscando melhorias';
    }
    draw();
    modal.showModal();
    const timer = window.setInterval(() => {
        const seconds = String(Math.min(30, Math.floor((Date.now()-started)/1000))).padStart(2,'0');
        modal.querySelector('.generation-clock strong')!.textContent = '00:' + seconds;
        followup.querySelector('time')!.textContent = '00:' + seconds + ' / 00:30';
    },250);
    return {
        setPhase(text: string) { status = text; draw(); },
        phase(phase: SearchPhase) {
            current = phase === 'optimizing' ? 'attendance' : phase;
            status = ({searching:'Buscando horários válidos.',validating:'Conferindo a alternativa encontrada.',
                attendance:'Testando metas de atendimento aos formandos.',optimizing:'Comparando atendimento, janelas e preferências de sala.'})[phase];
            draw();
        },
        candidate(count: number, attended: number, total: number) {
            saved = count;
            best = 'Melhor alternativa: ' + attended + ' de ' + total + ' formandos atendidos.';
            status = 'Buscando melhorias na grade.';
            if (modal.open) modal.close();
            followup.hidden = false;
            draw();
        },
        finish(message: string, bad: boolean, count: number, diagnosis: string[] = []) {
            window.clearInterval(timer);
            finished = true;
            status = message;
            if (modal.open) modal.close();
            modal.remove();
            followup.hidden = false;
            followup.open = true;
            followup.classList.toggle('bad',bad);
            followup.querySelector('summary strong')!.textContent = bad ? 'Busca encerrada' :
                count > 1 ? 'Busca concluída · melhoria salva' : 'Busca encerrada';
            const dismiss = followup.querySelector('button')!;
            dismiss.textContent = 'Fechar aviso';
            if (diagnosis.length) {
                const items = document.createElement('ul');
                for (const reason of diagnosis) {
                    const item = document.createElement('li');
                    item.textContent = reason;
                    items.append(item);
                }
                dismiss.before(items);
            }
            const expiry = diagnosis.length ? undefined : window.setTimeout(() => followup.remove(), bad ? 12000 : 8000);
            dismiss.onclick = () => {
                window.clearTimeout(expiry);
                followup.remove();
                $('#generate')?.focus();
            };
            draw();
        }
    };
}
async function generateDesktop(
    search: NonNullable<NonNullable<Window['desktop']>['searchSchedule']>,
    subscribe: NonNullable<NonNullable<Window['desktop']>['onScheduleCandidate']>,
    cancel: NonNullable<NonNullable<Window['desktop']>['cancelSchedule']>
) {
    busy = true;
    clearDrag();
    let cancelled = false;
    let saved = 0;
    let best: ReturnType<typeof Core.quality> | undefined;
    let pending = Promise.resolve();
    let saveError: unknown;
    const seen = new Set(db.plans.filter(p => p.period === period).map(Core.signature));
    const base = plan()?.id ?? '';
    lastDiagnosis=undefined;
    const attemptLabel=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+' · '+(plan()?.name || 'Sem alternativa de base');
    const progress = generationProgress(() => cancelDesktopSearch?.());
    cancelDesktopSearch = () => {
        cancelled = true;
        progress.setPhase('Encerrando busca…');
        void cancel().catch(() => {});
    };
    showSearchControls();
    const unsubscribe = subscribe(event => {
        if (event.status === 'progress') {
            progress.phase(event.phase);
            return;
        }
        const candidate = event.plan;
        pending = pending.then(async () => {
            if (cancelled || saveError) return;
            const signature = Core.signature(candidate);
            if (seen.has(signature)) return;
            const q = Core.quality(db, candidate);
            const rank = (x: typeof q) => [x.attended, x.fulfilled, -x.consecutiveTheory, -x.gaps, -x.roomChanges];
            if (best) {
                const previous = rank(best);
                const current = rank(q);
                const difference = current.findIndex((value, index) => value !== previous[index]);
                if (difference < 0 || current[difference] < previous[difference]) return;
            }
            const next = structuredClone(db);
            next.plans.push(candidate);
            await save(next, 'Antes de salvar alternativa gerada');
            seen.add(signature);
            best = q;
            if (++saved === 1) {
                planId = candidate.id;
                undo = [];
            }
            render();
            progress.candidate(saved, q.attended, q.total);
        }).catch(error => {
            saveError = error;
            void cancel().catch(() => {});
        });
    });
    let message: string;
    let bad = false;
    let diagnosis: string[] = [];
    try {
        const result = await search(period, base, db.revision);
        await pending;
        if (saveError) throw saveError;
        if (cancelled || result.status === 'cancelled') {
            message = saved ? 'Busca cancelada. As alternativas encontradas foram preservadas.' : 'Busca cancelada. Nenhuma grade foi alterada.';
        } else if (saved && best) {
            const proven = result.maximum && best.attended >= (result.attended ?? Infinity);
            message = saved + ' nova(s) alternativa(s). Melhor atendimento encontrado: ' + best.attended + ' de ' + best.total + ' formandos.' +
                (proven ? ' Máximo demonstrado pelo motor.' : ' Máximo ainda não demonstrado.');
        } else if (result.status === 'infeasible') {
            message = 'Não existe grade com as restrições atuais.';
            diagnosis = result.diagnosis ?? [];
            lastDiagnosis={revision:db.revision,period,label:attemptLabel,reasons:diagnosis.length?diagnosis:[message]};
            bad = true;
        } else if (result.status === 'timeout') {
            message = 'Tempo de busca encerrado sem encontrar outra grade válida. A viabilidade continua em aberto.';
            bad = true;
        } else {
            message = 'A busca não encontrou uma alternativa diferente das grades salvas.';
        }
    } catch (error) {
        await pending;
        const details = explainError(error, 'Geração de grade').split('\n').filter(Boolean);
        message = details.shift() || 'Não foi possível gerar a grade.';
        diagnosis = details.length ? details : [message];
        lastDiagnosis={revision:db.revision,period,label:attemptLabel,reasons:diagnosis};
        bad = true;
    } finally {
        unsubscribe();
        cancelDesktopSearch = undefined;
        busy = false;
        for (const control of controlsDisabledForSearch) control.removeAttribute('disabled');
        controlsDisabledForSearch.clear();
        render();
    }
    progress.finish(message, bad, saved, diagnosis);
}
async function generate() {
    if (busy || saving)
        return;
    const desktop = window.desktop;
    if (desktop?.searchSchedule && desktop.onScheduleCandidate && desktop.cancelSchedule)
        return generateDesktop(desktop.searchSchedule, desktop.onScheduleCandidate, desktop.cancelSchedule);
    busy = true;
    clearDrag();
    const controls = $$('button,select').map(el => ({el, disabled: el.hasAttribute('disabled')}));
    controls.forEach(x => x.el.setAttribute('disabled', 'true'));
    notice('Comparando alternativas e atendimento dos formandos…', false, true);
    const worker = new Worker('worker.js');
    let ended = false;
    const finish = () => { if (ended)
        return; ended = true; clearTimeout(timer); worker.terminate(); busy = false; controls.forEach(x => { if (!x.disabled) x.el.removeAttribute('disabled'); }); $('#cancel-generation').hidden = true; };
    const timer = setTimeout(() => { finish(); notice('Busca interrompida pelo tempo limite. A grade anterior foi preservada.', true); }, 16000);
    $('#cancel-generation').hidden = false;
    $('#cancel-generation').removeAttribute('disabled');
    $('#cancel-generation').onclick = () => { finish(); notice('Busca cancelada. Nenhuma grade foi alterada.'); };
    worker.onmessage = async (e) => { if (ended)
        return; if (e.data.progress) {
        notice(e.data.progress, false, true);
        return;
    } clearTimeout(timer); $('#cancel-generation').setAttribute('disabled', 'true'); try {
        if (e.data.error)
            throw Error(e.data.error);
        const p = e.data.plan as Plan;
        const n = structuredClone(db);
        n.plans.push(p);
        await save(n, 'Antes de gerar alternativa');
        planId = p.id;
        undo = [];
        finish();
        render();
        notice('Nova alternativa salva. Foram comparadas ' + e.data.candidates + ' opções válidas nesta busca.');
    }
    catch (err) {
        finish();
        notice(explainError(err, labels[page] || 'Operação atual'), true);
    } };
    worker.onerror = e => { finish(); notice('Falha no gerador: ' + e.message, true); };
    worker.postMessage({ db, period, base: plan(), seed: Date.now() });
}
type RecordOrder = 'alpha' | 'newest' | 'oldest';
function recordOrder(key: string): RecordOrder {
    const saved = localStorage.getItem('celgrade-record-order-' + key);
    return saved === 'newest' || saved === 'oldest' ? saved : 'alpha';
}
function renderList() {
    const key=page as 'rooms'|'teachers'|'subjects'|'cohorts'|'offers'|'graduates';
    const filters = {rooms:'nome ou módulo',subjects:'nome ou código',cohorts:'turma, semestre ou sala',
        graduates:'formando',teachers:'professor',offers:'disciplina, professor ou turma'};
    const rows=db[key].filter(x=>!('period' in x)||x.period===period);
    const sortable = key === 'offers' || key === 'rooms' || key === 'cohorts' ? key : undefined;
    const order = sortable ? recordOrder(sortable) : 'alpha';
    const titleOf = (row: typeof rows[number]) => 'name' in row ? row.name : name('subjects', row.subject);
    if (order === 'alpha') rows.sort((a,b) => alphabetical.compare(titleOf(a),titleOf(b)));
    if (order === 'newest') rows.reverse();
    const sorter = sortable ? '<label class="record-order">Ordenar por <select id="record-order">' +
        options([{id:'alpha',name:'Nome (A–Z)',sortName:'1'},{id:'newest',name:'Mais recentes primeiro',sortName:'2'},
            {id:'oldest',name:'Mais antigos primeiro',sortName:'3'}], order) + '</select></label>' : '';

    const searchBar = '<div class="record-search-bar"><input id="record-search" type="search" placeholder="Buscar '+filters[key]+'" aria-label="Buscar cadastros"><button type="button" id="record-search-clear" hidden>Limpar</button><span id="record-count" role="status">'+rows.length+' registro(s)</span></div>';
    const chips=(values:string[])=>'<div class="record-chips">'+values.map(v=>'<span class="record-chip">'+esc(v)+'</span>').join('')+'</div>';
    if(key==='graduates'||key==='offers'||key==='teachers'){
        const cards=rows.map(x=>{
            const id=x.id,title='name' in x?x.name:name('subjects',x.subject);
            let body='',subtitle='',badge='';
            if('subjects' in x){subtitle='Formando · '+period;badge='<span class="record-chip '+(x.active?'chip-ok':'chip-muted')+'">'+(x.active?'Ativo':'Inativo')+'</span>';
                body='<div class="record-card-label">DISCIPLINAS NECESSÁRIAS</div>'+chips(x.subjects.map(s=>name('subjects',s)));}
            else if('load' in x){subtitle='Oferta acadêmica · '+period;badge=x.afternoon?'<span class="record-chip chip-ok">Vespertina</span>':'';const cohort=x.cohort?db.cohorts.find(c=>c.id===x.cohort):undefined;
                body=x.afternoon
                    ? '<div class="record-card-pair"><div><span>PROFESSOR</span><strong>'+esc(Core.offerTeacherLabel(db,x))+'</strong></div><div><span>SALA</span><strong>'+esc(x.room === null ? 'Sem sala definida' : x.room ? name('rooms',x.room) : 'Automática')+'</strong></div></div>'+
                      chips([Core.offerTotal(x)+' aulas semanais','Vespertina (13:00–18:20)'])
                    : '<div class="record-card-pair"><div><span>PROFESSOR</span><strong>'+esc(Core.offerTeacherLabel(db,x))+'</strong></div><div><span>TURMA</span><strong>'+esc(name('cohorts',x.cohort))+'</strong></div></div>'+
                      chips([(cohort?cohort.stage+'º semestre':'Semestre não encontrado'),...(x.room === null ? ['Sem sala definida'] : x.room ? [name('rooms',x.room)] : []),Core.offerTotal(x)+' aulas semanais',...(x.practiceLoad?[Core.offerLoads(x).normal+' normais',Core.offerLoads(x).practice+' práticas',...(x.practiceAfternoon?['Práticas à tarde']:[]),...(x.splitPractice?['Turma dividida']:[]),...(x.rotationPartner?['Rodízio com '+name('subjects',db.offers.find(o=>o.id===x.rotationPartner)?.subject||'')]:[]),...(x.practiceRoom === null ? ['Sem laboratório definido'] : x.practiceRoom ? [name('rooms',x.practiceRoom)] : [])]:[]),'Matutina (07:30–12:40)']);}
            else if('available' in x){subtitle='Professor · '+period;badge='<span class="record-chip chip-ok">'+x.available.filter(Boolean).length+' horários</span>';
                const subjects=[...new Set(db.offers.filter(o=>Core.offerTeachers(o).includes(x.id)&&o.period===period).map(o=>name('subjects',o.subject)))];
                body='<div class="record-card-label">DISCIPLINAS MINISTRADAS</div>'+(subjects.length?chips(subjects):'<p class="muted">Sem ofertas neste período.</p>')+
                '<div class="record-card-label">DISPONIBILIDADE SEMANAL</div><div class="availability-mini">'+days.map((day,i)=>{
                    const count=x.available.slice(i*6,(i+1)*6).filter(Boolean).length;
                    return '<div><span>'+esc(day.slice(0,3))+'</span><strong>'+count+'/6</strong></div>';
                }).join('')+'</div>';}
            if(key==='teachers') body+=teacherIssues.filter(i=>i.teacher===id).map(teacherIssueCard).join('');
            return '<article data-record-id="'+esc(id)+'" class="record-card"><div class="record-card-head"><span class="record-card-icon">'+(navIcons[key]||'')+'</span><div class="record-card-title"><h3>'+esc(title)+'</h3><small>'+esc(subtitle)+'</small></div>'+badge+'</div>'+
            '<div class="record-card-body">'+body+'</div><div class="record-card-actions"><button type="button" class="edit-action" data-edit="'+esc(id)+'">'+navIcons.edit+'Editar</button><button type="button" class="delete-action" data-delete="'+esc(id)+'">'+navIcons.delete+'Excluir</button></div></article>';
        }).join('');
        $('#content').innerHTML='<div class="panel records-panel record-card-panel"><div class="actions">'+button('add','+ Adicionar','primary')+sorter+
          '<span class="muted">Cadastros preservam as grades. Alterações podem deixar avisos de inconsistência.</span></div>'+
          searchBar+(key==='teachers'?'<label class="pending-toggle"><input id="pending-teachers" type="checkbox" '+(onlyPendingTeachers?'checked':'')+'> Só com pendências</label>':'')+
          '<div class="record-card-grid">'+cards+'</div>'+(rows.length?'':'<p class="muted">Nenhum cadastro ainda.</p>')+'</div>';
    }else{
        const title=({rooms:'Sala',subjects:'Disciplina',cohorts:'Turma'} as Record<string,string>)[key];
        const body=rows.map(x=>{
            const label='name' in x?x.name:'';
            let details='',extra='';
            if('available' in x){details=chips([x.available.filter(Boolean).length+' horários disponíveis']);if(key==='rooms')extra='<td>'+chips([(x as import('./core').Resource).module||'Sem módulo'])+'</td>';}
            else if('stage' in x)details=chips([x.stage+'º semestre',x.room?name('rooms',x.room):'Sala automática']);
            else if(key==='subjects'){const code=(x as import('./core').Subject).code;extra='<td>'+(code?'<span class="record-chip">'+esc(code)+'</span>':'<span class="record-chip chip-muted" title="Edite a disciplina para informar o código.">Sem código</span>')+'</td>';}
            return '<tr data-record-row><td><span class="record-label">'+(navIcons[key]||'')+esc(label)+'</span></td>'+extra+'<td>'+details+'</td>'+
            '<td class="record-actions"><button class="edit-action" data-edit="'+esc(x.id)+'">'+navIcons.edit+'Editar</button> <button class="delete-action" data-delete="'+esc(x.id)+'">'+navIcons.delete+'Excluir</button></td></tr>';
        }).join('');
        $('#content').innerHTML='<div class="panel records-panel"><div class="actions">'+button('add','+ Adicionar','primary')+sorter+
        '<span class="muted">Cadastros preservam as grades. Alterações podem deixar avisos de inconsistência.</span></div>'+searchBar+'<div class="record-table-scroll"><table><thead><tr><th>'+title+'</th>'+(key==='rooms'?'<th>Módulo</th>':key==='subjects'?'<th>Código</th>':'')+
        '<th>Detalhes</th><th>Ações</th></tr></thead><tbody>'+body+'</tbody></table></div>'+(rows.length?'':'<p class="muted">Nenhum cadastro ainda.</p>')+'</div>';
    }
    const search = $<HTMLInputElement>('#record-search');
    const clearSearch = $('#record-search-clear');
    search.oninput = () => {
        const terms = searchable(search.value).split(/\s+/).filter(Boolean);
        let visible = 0;
        $$('.record-card, [data-record-row]').forEach(el => {
            const value = searchable(el.textContent || '');
            el.hidden = !terms.every(term => value.includes(term)) || (key==='teachers' && onlyPendingTeachers && !teacherIssues.some(i=>i.teacher===el.dataset.recordId));
            if (!el.hidden) visible++;
        });
        clearSearch.hidden = !search.value;
        $('#record-count').textContent = visible + ' registro(s)';
    };
    const toggle=$<HTMLInputElement>('#pending-teachers');
    if(toggle){toggle.onchange=()=>{onlyPendingTeachers=toggle.checked;search.dispatchEvent(new Event('input'));};search.dispatchEvent(new Event('input'));}
    wireSemesterActions();
    clearSearch.onclick = () => {
        search.value = '';
        search.dispatchEvent(new Event('input'));
        search.focus();
    };
    const orderControl = $<HTMLSelectElement>('#record-order');
    if (sortable && orderControl) orderControl.onchange = () => {
        const query = $<HTMLInputElement>('#record-search')?.value;
        localStorage.setItem('celgrade-record-order-' + sortable, orderControl.value);
        renderList();
        const search = $<HTMLInputElement>('#record-search');
        if (search && query) {
            search.value = query;
            search.dispatchEvent(new Event('input'));
        }
        $('#record-order').focus();
    };
    $('#add').onclick=()=>edit(null);
    $$('[data-edit]').forEach(b=>b.onclick=()=>edit(b.dataset.edit!));
    $$('[data-delete]').forEach(b=>b.onclick=()=>remove(b.dataset.delete!));
}

function edit(id: string | null) {
    renamingPlan = null;
    editing = id;
    const key = page as keyof DB;
    const list = db[key] as any[];
    const x = list.find(x => x.id === id) || {};
    $('#edit-title').textContent = (id ? 'Editar · ' : 'Adicionar · ') + labels[page];
    $('#error').textContent = '';
    let html = '';
    const field = (n: string, title: string, value: unknown = '', type = 'text') => `<label>${title}<input name="${n}" type="${type}" required value="${esc(value)}" ${type === 'number' ? 'min="1" max="30" step="1"' : 'maxlength="200"'}></label>`;
    const select = (n: string, title: string, items: {
        id: string;
        name: string;
    }[], value: string) => `<label>${title}<select name="${n}" ${n === 'room' ? '' : 'required'}>${options(items, value)}</select></label>`;
    if (page !== 'offers') html += field('name', 'Nome', x.name || '');
    if (page === 'subjects')
        html += `<label>Código da disciplina<input name="code" type="text" required maxlength="20" autocomplete="off" placeholder="Ex.: MAT101" value="${esc(x.code || '')}"></label><p class="muted">${esc(Core.SUBJECT_CODE_HELP)}</p>`;
    if (page === 'rooms') html += field('module', 'Módulo', x.module || '');
    if (page === 'rooms' || page === 'teachers') {
        html += '<p>Disponibilidade semanal — marque quando pode receber aulas</p><div class="actions"><button type="button" id="all">Marcar todos</button><button type="button" id="none">Desmarcar todos</button></div><table class="availability"><tr><th>Horário</th>' + days.map(d => '<th>' + d + '</th>').join('') + '</tr>' + Core.times.map((t, slot) => '<tr><th>' + t + '</th>' + days.map((d, day) => `<td><input type="checkbox" name="available" aria-label="${d} ${t}" value="${day * 6 + slot}" ${(x.available || Array(30).fill(1))[day * 6 + slot] ? 'checked' : ''}></td>`).join('') + '</tr>').join('') + '</table>';
    }
    if (page === 'teachers') {
        const afternoonAvail = Core.teacherAfternoonAvailable(x);
        html += '<p>Disponibilidade vespertina (13:00–18:20) — marque quando pode dar aulas à tarde</p><div class="actions"><button type="button" id="all-afternoon">Marcar todos (tarde)</button><button type="button" id="none-afternoon">Desmarcar todos (tarde)</button></div><table class="availability"><tr><th>Horário</th>' + days.map(d => '<th>' + d + '</th>').join('') + '</tr>' + Core.afternoonTimes.map((t, slot) => '<tr><th>' + t + '</th>' + days.map((d, day) => `<td><input type="checkbox" name="afternoonAvailable" aria-label="${d} ${t}" value="${day * 6 + slot}" ${afternoonAvail[day * 6 + slot] ? 'checked' : ''}></td>`).join('') + '</tr>').join('') + '</table>';
    }
    if (page === 'cohorts')
        html += field('stage', 'Semestre do curso', x.stage || 1, 'number') + select('room', 'Sala preferencial', [{ id: '', name: 'Automática' }, ...db.rooms], x.room || '');
    if (page === 'offers') {
        const isAft = Boolean(x.afternoon);
        const roomItems = db.rooms.map(r => ({ id: r.id, name: Core.roomLabel(r) }));
        const partners=db.offers.filter(o=>o.id!==x.id&&o.period===(x.period||period)&&o.splitPractice&&(!o.rotationPartner||o.rotationPartner===x.id))
            .map(o=>({id:o.id,name:name('subjects',o.subject)+' · '+name('cohorts',o.cohort)+(o.practiceAfternoon?' · Tarde':' · Manhã')}));
        html += offerChoice('subject', 'Disciplina', db.subjects.map(s => ({ id: s.id, name: Core.subjectLabel(s), sortName: s.name })), x.subject)
            + offerChoice('teacher', 'Professor', db.teachers, x.teacher)
            + `<label class="offer-check"><input type="checkbox" id="offer-add-teacher" ${x.secondTeacher ? 'checked' : ''}> Adicionar segundo professor</label><div id="offer-second-wrap">${offerChoice('secondTeacher', 'Segundo professor', [{id:'',name:'Selecione'}, ...db.teachers], x.secondTeacher || '')}</div>`
            + `<label class="offer-check"><input type="checkbox" name="afternoon" id="offer-afternoon" ${isAft ? 'checked' : ''}> Vespertina (13:00–18:20)</label>`
            + `<div id="offer-cohort-wrap">${offerChoice('cohort', 'Turma', db.cohorts, x.cohort || '')}</div>`
            + `<div id="offer-room-wrap">${offerChoice('room', 'Sala', [{id:'',name:'Automática'}, {id:'@none',name:'Sem sala definida'}, ...roomItems], x.room === null ? '@none' : x.room || '', false)}</div>`
            + `<label><span id="offer-load-title">Aulas normais semanais (50 minutos)</span><input name="load" type="number" required min="0" max="30" step="1" value="${esc(x.id ? Core.offerLoads(x).normal : 2)}"></label>`
            + `<label class="offer-check" id="offer-practice-toggle"><input type="checkbox" name="hasPractice" id="offer-has-practice" ${x.practiceLoad?'checked':''}> Possui aulas práticas</label>
              <div id="offer-practice-fields"><label>Períodos práticos semanais por aluno<input name="practiceLoad" type="number" min="1" max="30" step="1" value="${esc(x.splitPractice ? Core.offerLoads(x).practice/2 : x.practiceLoad||2)}"></label>
              <label class="offer-check"><input type="checkbox" name="splitPractice" ${x.splitPractice?'checked':''}> Dividir turma em duas partes</label>
              <p id="offer-practice-rule" role="status" class="muted"></p>
              <div id="offer-rotation-fields"><label>Rodízio obrigatório com<select name="rotationPartner">${options([{id:'',name:'Nenhum — prática independente'},...partners],x.rotationPartner||'')}</select></label><p class="muted">P1 com P1 e P2 com P2 em blocos consecutivos do mesmo dia. Escolha uma oferta da mesma turma e turno.</p></div>
              <label class="offer-check"><input type="checkbox" name="practiceAfternoon" ${x.practiceAfternoon?'checked':''}> Forçar aulas práticas à tarde</label>
              ${offerChoice('practiceRoom', 'Laboratório', [{id:'',name:'Automático'},{id:'@none',name:'Sem laboratório definido'},...roomItems], x.practiceRoom === null ? '@none' : x.practiceRoom || '', false)}
              ${x.id && Core.isLegacySplitLoad(x) ? '<p class="legacy-load">Formato anterior: 2 períodos por aluno são considerados como dois blocos na geração. O cadastro e as alternativas salvas permanecem intactos.</p>' : ''}</div>
              <p id="offer-load-total" role="status"></p>`
            + `<p class="muted">Oferta para ${period}. Quando "Vespertina" estiver marcada, a disciplina vai para a grade da tarde na sala escolhida, sem vínculo com turma.</p>`;
    }
    if (page === 'graduates')
        html += `<label><input type="checkbox" name="active" ${x.active !== false ? 'checked' : ''}> Considerar no planejamento de ${period}</label><h3>Disciplinas necessárias</h3><input type="search" id="graduate-subject-search" aria-label="Buscar disciplina por nome ou código" placeholder="Buscar disciplina por nome ou código"><small id="graduate-search-empty" hidden>Nenhuma disciplina encontrada.</small><div class="checks">${[...db.subjects].sort((a,b) => alphabetical.compare(a.name,b.name)).map(s => `<label><input type="checkbox" name="subject" value="${s.id}" ${(x.subjects || []).includes(s.id) ? 'checked' : ''}> ${esc(Core.subjectLabel(s))}</label>`).join('')}</div>`;
    $('#fields').innerHTML = html;
    const subjectSearch=$<HTMLInputElement>('#graduate-subject-search');
    if(subjectSearch) subjectSearch.oninput=()=>{
        const terms=searchable(subjectSearch.value).split(/\s+/).filter(Boolean);
        const choices=$$('#fields .checks label');
        for (const choice of choices) choice.hidden=!terms.every(term=>searchable(choice.textContent||'').includes(term));
        $('#graduate-search-empty').hidden=choices.some(choice=>!choice.hidden);
    };
    if ($('#all'))
        $('#all').onclick = () => document.querySelectorAll<HTMLInputElement>('[name=available]').forEach(x => x.checked = true);
    if ($('#none'))
        $('#none').onclick = () => document.querySelectorAll<HTMLInputElement>('[name=available]').forEach(x => x.checked = false);
    if ($('#all-afternoon'))
        $('#all-afternoon').onclick = () => document.querySelectorAll<HTMLInputElement>('[name=afternoonAvailable]').forEach(x => x.checked = true);
    if ($('#none-afternoon'))
        $('#none-afternoon').onclick = () => document.querySelectorAll<HTMLInputElement>('[name=afternoonAvailable]').forEach(x => x.checked = false);
    if ($('#offer-afternoon')) {
        wireOfferChoices();
        const addTeacher = $<HTMLInputElement>('#offer-add-teacher');
        const second = $<HTMLSelectElement>('[name=secondTeacher]');
        addTeacher.onchange = () => {
            $('#offer-second-wrap').hidden = !addTeacher.checked;
            second.disabled = !addTeacher.checked;
        };
        addTeacher.dispatchEvent(new Event('change'));
        const toggleOfferShift = () => {
            const isAft = $<HTMLInputElement>('#offer-afternoon').checked;
            const cohortWrap = $('#offer-cohort-wrap');
            const cohortSel = cohortWrap.querySelector<HTMLSelectElement>('select')!;
            cohortWrap.hidden = isAft;
            cohortWrap.style.display = isAft ? 'none' : '';
            cohortSel.disabled = isAft;
            cohortSel.required = !isAft;
        };
        const togglePractice = () => {
            const isAft=$<HTMLInputElement>('#offer-afternoon').checked;
            const has=$<HTMLInputElement>('#offer-has-practice');
            const normal=$<HTMLInputElement>('[name=load]');
            const practice=$<HTMLInputElement>('[name=practiceLoad]');
            const enabled=!isAft&&has.checked;
            $('#offer-practice-toggle').hidden=isAft;
            $('#offer-practice-toggle').style.display=isAft?'none':'';
            has.disabled=isAft;
            $('#offer-practice-fields').hidden=!enabled;
            $('#offer-practice-fields').style.display=enabled?'':'none';
            $('#offer-practice-fields').querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select').forEach(el=>el.disabled=!enabled);
            practice.required=enabled;
            const divided=enabled&&$<HTMLInputElement>('[name=splitPractice]').checked;
            const partner=$<HTMLSelectElement>('[name=rotationPartner]');
            $('#offer-rotation-fields').hidden=!divided;
            $('#offer-rotation-fields').style.display=divided?'':'none';
            partner.disabled=!divided;
            const perStudent=Number(practice.value);
            practice.setCustomValidity(divided && perStudent!==2?'Informe 2 períodos práticos por aluno.':'');
            $('#offer-practice-rule').textContent=divided?(perStudent===2?'P1: 2 períodos · P2: 2 períodos · Total prático da oferta: 4 períodos':'Informe 2 períodos práticos por aluno para formar as duas sessões.'):'';

            normal.min=enabled?'0':'1';
            $('#offer-load-title').textContent=isAft?'Aulas semanais de 50 minutos':'Aulas normais semanais (50 minutos)';
            $('#offer-load-total').textContent='Total: '+(Number(normal.value)+(enabled?perStudent*(divided?2:1):0))+' períodos semanais';
        };
        $('#offer-afternoon').onchange = () => {toggleOfferShift();togglePractice();};
        $('#offer-has-practice').onchange=togglePractice;
        $<HTMLInputElement>('[name=load]').oninput=togglePractice;
        $<HTMLInputElement>('[name=practiceLoad]').oninput=togglePractice;
        $<HTMLInputElement>('[name=splitPractice]').onchange=togglePractice;
        toggleOfferShift();togglePractice();
    }
    $<HTMLDialogElement>('#editor').showModal();
}
async function remove(id: string) {
    try {
        const {next,title,impact}=Core.previewDeletion(db,page as import('./core').RecordKind,id);
        if (!await confirmInApp('Excluir cadastro','Deseja excluir '+title+'?',
            impact.length ? 'Revisar impacto' : 'Excluir cadastro',true)) return;
        if (impact.length && !await confirmInApp('Confirmar exclusão de '+title,
            impact.join('\n'),'Confirmar exclusão',true)) return;
        await save(next,'Antes de excluir '+title);
        undo=[];
        render();
    } catch (e) {
        notice(explainError(e, labels[page]+' — exclusão'),true);
    }
}
$('#form').onsubmit = async (e) => { e.preventDefault(); if (renamingPlan) {
    const n = structuredClone(db);
    n.plans.find(p => p.id === renamingPlan)!.name = String(new FormData(e.target as HTMLFormElement).get('name')).trim();
    try {
        await save(n, 'Antes de renomear alternativa');
        renamingPlan = null;
        $<HTMLDialogElement>('#editor').close();
        render();
    }
    catch (err) {
        $('#error').textContent = explainError(err, $('#edit-title').textContent || 'Cadastro');
    }
    return;
} const f = new FormData(e.target as HTMLFormElement), n = structuredClone(db), rows = (n as any)[page] as any[], old = rows.find(x => x.id === editing); const x: any = { id: editing || Core.uid() }; if (page !== 'offers')
    x.name = String(f.get('name')).trim(); if (page === 'rooms' || page === 'teachers') {
    x.available = Array.from({ length: 30 }, (_, i) => f.getAll('available').includes(String(i)) ? 1 : 0);
    if (page === 'teachers') {
        x.afternoonAvailable = Array.from({ length: 30 }, (_, i) => f.getAll('afternoonAvailable').includes(String(i)) ? 1 : 0);
    }
    if (page === 'rooms') { const module=String(f.get('module') || '').trim(); if(module || old?.module!==undefined)x.module=module; }
} if (page === 'cohorts') {
    x.stage = Number(f.get('stage'));
    x.room = f.get('room');
} if (page === 'offers') {
    x.subject = f.get('subject');
    x.teacher = f.get('teacher');
    if ($<HTMLInputElement>('#offer-add-teacher').checked) {
        x.secondTeacher = String(f.get('secondTeacher') || '');
        if (!x.secondTeacher || x.secondTeacher === x.teacher) {
            $('#error').textContent = 'Selecione um segundo professor diferente do primeiro.';
            return;
        }
    }
    x.afternoon = f.has('afternoon');
    x.cohort = x.afternoon ? '' : f.get('cohort');
    x.room = f.get('room') === '@none' ? null : String(f.get('room') || '');
    const normal=Number(f.get('load'));
    const practical=!x.afternoon&&f.has('hasPractice')?Number(f.get('practiceLoad'))*(f.has('splitPractice')?2:1):0;
    if(!Number.isInteger(normal)||normal<0||!Number.isInteger(practical)||practical<0||(f.has('hasPractice')&&!x.afternoon&&!practical)){
        $('#error').textContent='Informe quantidades inteiras válidas de aulas normais e práticas.';return;
    }
    const preserveLegacy=old && Core.isLegacySplitLoad(old) && f.has('splitPractice') &&
        normal===Core.offerLoads(old).normal && practical===Core.offerLoads(old).practice;
    const storedPractice=preserveLegacy ? old.practiceLoad : practical;
    x.load=normal+storedPractice;
    if(practical){x.practiceLoad=storedPractice;x.splitPractice=f.has('splitPractice');x.practiceAfternoon=f.has('practiceAfternoon');x.practiceRoom=f.get('practiceRoom') === '@none' ? null : String(f.get('practiceRoom')||'');}
    x.period = old?.period || period;
    if(x.splitPractice && practical!==4){
        $('#error').textContent='Informe 2 períodos práticos por aluno. Cada sessão ocupa dois períodos.';return;
    }
    if(x.splitPractice && f.get('rotationPartner')) x.rotationPartner=String(f.get('rotationPartner'));
    const previousPartner=old?.rotationPartner;
    if(previousPartner && previousPartner!==x.rotationPartner){
        const p=n.offers.find(o=>o.id===previousPartner);
        if(p && p.rotationPartner===x.id) delete p.rotationPartner;
    }
    if(x.rotationPartner){
        const p=n.offers.find(o=>o.id===x.rotationPartner);
        if(!p || (p.rotationPartner&&p.rotationPartner!==x.id)){
            $('#error').textContent='Oferta parceira indisponível. Escolha outra.';return;
        }
        p.rotationPartner=x.id;
        const issue=Core.practiceRuleIssues([...n.offers.filter(o=>o.id!==x.id),x]).find(i=>i.offer===x.id||i.offer===p.id);
        if(issue){$('#error').textContent=issue.reason;return;}
    }
    if(old && (old.rotationPartner!==x.rotationPartner || old.load!==x.load || (old.practiceLoad||0)!==storedPractice || !!old.splitPractice!==!!x.splitPractice || !!old.practiceAfternoon!==!!x.practiceAfternoon || (old.practiceRoom === undefined ? '' : old.practiceRoom)!==(x.practiceRoom === undefined ? '' : x.practiceRoom) || (old.room === undefined ? '' : old.room)!==x.room || !!old.afternoon!==!!x.afternoon)){
        const affected=n.plans.filter(p=>p.lessons.some(l=>l.offer===x.id));
        if(affected.length){
          const before=Core.offerLoads(old),after=Core.offerLoads(x);
          const divergent=affected.filter(p=>{
            const ls=p.lessons.filter(l=>l.offer===x.id);
            return ls.filter(l=>Core.lessonKind(l)==='normal').reduce((n,l)=>n+l.length,0)!==after.normal||
              ls.filter(l=>Core.lessonKind(l)==='practice').reduce((n,l)=>n+l.length,0)!==after.practice;
          }).length;
          const message='Antes: '+before.normal+' normais e '+before.practice+' práticas. Depois: '+after.normal+' normais e '+after.practice+' práticas. '+affected.length+' alternativa(s) afetada(s); '+divergent+' com carga divergente.'+(!!old.practiceAfternoon!==!!x.practiceAfternoon?' Regenere a grade para aplicar o novo turno das práticas.':'')+' As aulas e cadeados serão preservados. Revise os conflitos, as sessões e as pendências antes de usar ou regenerar as grades.';
          if(!await confirmInApp('Alterar oferta com grades existentes',message,'Salvar oferta'))return;
        }
    }
} if (page === 'graduates') {
    x.subjects = f.getAll('subject');
    x.active = f.has('active');
    x.period = old?.period || period;
} if (page === 'subjects') {
    const code = Core.normalizeSubjectCode(f.get('code'));
    if (!code) { $('#error').textContent = 'Informe o código da disciplina.'; return; }
    if (!Core.SUBJECT_CODE_PATTERN.test(code)) { $('#error').textContent = 'Código inválido. ' + Core.SUBJECT_CODE_HELP; return; }
    const other = rows.find(r => r.id !== x.id && Core.normalizeSubjectCode(r.code) === code);
    if (other) { $('#error').textContent = 'O código ' + code + ' já está em uso pela disciplina ' + other.name + '.'; return; }
    x.code = code;
} if (old)
    rows[rows.indexOf(old)] = x;
else
    rows.push(x); try {
    await save(n);
    undo = [];
    $<HTMLDialogElement>('#editor').close();
    render();
    notice('Cadastro salvo. Grades existentes foram preservadas; confira os avisos no quadro.');
}
catch (err) {
    $('#error').textContent = explainError(err, $('#edit-title').textContent || 'Cadastro');
} };
attachDialogClose($<HTMLDialogElement>('#editor'),$('#cancel'));
$('#cancel').onclick = () => $<HTMLDialogElement>('#editor').close();
async function deleteAcademicPeriod(target: string) {
    if (saving || busy) return;
    if (db.periods.length < 2) { notice('É preciso manter ao menos um período letivo.', true); return; }
    const i = Core.periodImpact(db, target);
    const message = 'Excluir o período ' + target + '? Serão removidos junto com ele: ' + i.offers + ' oferta(s), ' + i.graduates + ' formando(s) e ' + i.plans + ' alternativa(s) de grade. ' +
        'Salas, professores, disciplinas e turmas são mantidos. Um ponto de recuperação é criado antes, em Dados e backup > Histórico de recuperação.';
    if (!await confirmInApp('Excluir período letivo', message, 'Excluir período', true)) return;
    try {
        const next = Core.deletePeriod(db, target);
        await save(next, 'Antes de excluir o período ' + target);
        if (period === target || !db.periods.includes(period)) period = db.periods[0];
        localStorage.setItem('celgrade-active-period', period);
        planId = ''; undo = [];
        render();
        notice('Período ' + target + ' excluído.');
    } catch (e) { notice(explainError(e, 'Períodos letivos'), true); }
}
function renderPeriods() {
    const items=db.periods.map(p=>'<div class="period-entry"><span class="period-entry-icon" aria-hidden="true">'+navIcons.periods+'</span><div class="period-entry-copy"><strong>'+esc(p)+'</strong><small>'+(p.endsWith('.1')?'1º semestre':'2º semestre')+' de '+esc(p.slice(0,4))+'</small></div>'+(p===period?'<span class="period-active-label">Em uso</span>':'<button type="button" data-use-period="'+esc(p)+'">Selecionar</button>')+'<button type="button" class="delete-action" data-delete-period="'+esc(p)+'"'+(db.periods.length<2?' disabled title="É preciso manter ao menos um período letivo."':'')+'>'+navIcons.delete+'Excluir</button></div>').join('');
    $('#content').innerHTML='<section class="periods-page"><div class="period-cards">'+
      '<div class="panel period-card"><div class="period-card-heading"><span class="period-card-icon">'+navIcons.periods+'</span><div><h2>Período em uso</h2><p class="muted">Aplicado às demais abas</p></div></div><div id="period-mount"></div><p class="period-current">Período selecionado: <strong>'+esc(period)+'</strong></p></div>'+
      '<div class="panel period-card"><div class="period-card-heading"><span class="period-card-icon">'+navIcons.add+'</span><div><h2>Cadastrar novo período</h2><p class="muted">Formato: ano e semestre</p></div></div><label for="new-period">Novo período</label><input id="new-period" placeholder="Ex.: AAAA.1" pattern="[0-9]{4}\\.[12]" inputmode="text"><div class="period-add-actions">'+button('add-period','Adicionar período','primary')+'</div></div>'+
      '</div><div class="panel periods-list"><div class="period-list-heading"><h2>Períodos cadastrados</h2><span>'+db.periods.length+' cadastrados</span></div>'+items+'</div>'+
      '<p class="muted period-note">O final .1 indica o primeiro semestre do ano. A etapa da turma (1º, 5º etc.) é cadastrada em Turmas / etapas.</p></section>';
    $('#period-mount').append($<HTMLSelectElement>('#period'));
    $$('[data-use-period]').forEach(button=>button.onclick=()=>{
        $<HTMLSelectElement>('#period').value=button.dataset.usePeriod!;
        $('#period').dispatchEvent(new Event('change',{bubbles:true}));
    });
    $$('[data-delete-period]').forEach(b=>b.onclick=()=>void deleteAcademicPeriod(b.dataset.deletePeriod!));
    $('#add-period').onclick=async()=>{
        const value=$<HTMLInputElement>('#new-period').value.trim();
        if(!/^\d{4}\.[12]$/.test(value)){notice('Informe um período válido no formato AAAA.1 ou AAAA.2.',true);return;}
        if(db.periods.includes(value)){notice('Esse período já está cadastrado.',true);return;}
        const n=structuredClone(db);n.periods.push(value);n.periods.sort();
        try{await save(n);period=value;localStorage.setItem('celgrade-active-period',period);planId='';undo=[];render();notice('Período '+value+' cadastrado e selecionado.');}
        catch(e){notice(explainError(e,'Períodos letivos'),true);}
    };
}
function renderBackup() { $('#content').innerHTML = `<div class="panel"><h2>Seus dados, no seu computador</h2><p>${window.desktop ? 'Banco SQLite salvo na pasta de dados do CelGrade LM.' : 'Modo navegador: dados no armazenamento local deste navegador.'}</p><p class="muted">O backup inclui cadastros, formandos, períodos, alternativas e aulas fixas. PDF é para consulta; JSON permite restaurar o trabalho.</p><div class="actions">${button('export', 'Exportar backup JSON')}${button('import', 'Restaurar backup')}${button('recovery', 'Histórico de recuperação')}</div><input type="file" id="file" accept=".json" hidden><div id="recovery-list"></div></div>`; $('#recovery').onclick = showRecovery; $('#export').onclick = () => { if (window.desktop)
    window.desktop.export().catch(e => notice(String(e), true));
else
    download(JSON.stringify(db, null, 2), 'CelGrade-LM-backup.json'); }; async function restore(n: DB | null) { if (!n)
    return; if (!await confirmInApp('Restaurar backup', 'Isso substituirá todos os dados atuais. Exporte um backup antes de continuar.', 'Restaurar dados', true))
    return; n.revision = db.revision; await save(n, 'Antes de restaurar backup'); undo = []; period = db.periods[0]; planId = ''; render(); notice('Backup restaurado, incluindo grades.'); } $('#import').onclick = async () => { try {
    if (window.desktop)
        await restore(await window.desktop.import());
    else
        $<HTMLInputElement>('#file').click();
}
catch (e) {
    notice(String(e), true);
} }; $('#file').onchange = async () => { try {
    const f = $<HTMLInputElement>('#file').files?.[0];
    if (f) {
        if (f.size > 10e6)
            throw Error('Backup maior que 10 MB');
        await restore(JSON.parse(await f.text()));
    }
}
catch (e) {
    notice(String(e), true);
} }; }
async function showRecovery() {
    if (!window.desktop) {
        notice('Histórico automático disponível no aplicativo desktop.');
        return;
    }
    const rows = await window.desktop.history();
    $('#recovery-list').innerHTML = '<h3>Últimos 30 estados anteriores</h3><p class="muted">Restaurar substitui todos os dados. O estado atual também é guardado antes da restauração.</p>' + rows.map(r => `<p><button data-recover="${r.id}">Restaurar</button> ${esc(new Date(r.created).toLocaleString('pt-BR'))} · ${esc(r.reason)}</p>`).join('');
    $$('[data-recover]').forEach(b => b.onclick = async () => { if (!await confirmInApp('Recuperar dados', 'Todos os cadastros e grades serão restaurados para este ponto.', 'Restaurar dados', true))
        return; db = await window.desktop!.restoreHistory(Number(b.dataset.recover), db.revision); undo = []; period = db.periods[0]; planId = ''; render(); notice('Estado anterior restaurado. O estado substituído está no histórico.'); });
}
$('#period').onchange = () => { period = $<HTMLSelectElement>('#period').value; localStorage.setItem('celgrade-active-period',period); planId = ''; undo = []; render(); };
$('#folder').onclick = () => window.desktop ? window.desktop.folder() : notice('No navegador, use Dados e backup para exportar os dados.');
(async () => { try {
    db = window.desktop ? await window.desktop.read() : JSON.parse(localStorage.getItem('celgrade-lm-v2') || 'null') || Core.empty();
    Core.validate(db);
    const rememberedPeriod=localStorage.getItem('celgrade-active-period');
    period = rememberedPeriod && db.periods.includes(rememberedPeriod) ? rememberedPeriod : db.periods[0];
    render();
    if (typeof ReleaseHistory !== 'undefined') void initReleaseHistory();
}
catch (e) {
    notice('Falha ao abrir os dados: ' + String(e), true);
} })();

function initUpdateControls(dialog: HTMLDialogElement) {
    if (!window.desktop?.updateState) return;
    const status=document.createElement('section');status.className='update-card';
    status.innerHTML='<div class="update-card-top"><span class="update-card-icon" aria-hidden="true">↻</span><div class="update-card-copy"><strong id="update-heading">Verificar atualizações</strong><p id="update-message" role="status">Consulte a versão disponível sem sair do CelGrade.</p></div></div>'+
       '<div id="update-progress-wrap" hidden><div class="update-progress-bar" role="progressbar" aria-label="Progresso do download" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="update-progress"></span></div><div id="update-progress-detail"></div></div>'+
       '<div class="update-actions"><button type="button" id="update-check">Verificar atualizações</button><button type="button" class="primary" id="update-download" hidden>Baixar atualização</button><button type="button" class="primary" id="update-install" hidden>Instalar e reiniciar</button><button type="button" id="update-later" hidden>Mais tarde</button></div>';
    dialog.querySelector('#release-intro')!.after(status);
    status.querySelector<HTMLElement>('.update-card-top')!.append(status.querySelector<HTMLElement>('.update-actions')!);
    const heading=status.querySelector<HTMLElement>('#update-heading')!,message=status.querySelector<HTMLElement>('#update-message')!,
      check=status.querySelector<HTMLButtonElement>('#update-check')!,download=status.querySelector<HTMLButtonElement>('#update-download')!,
      install=status.querySelector<HTMLButtonElement>('#update-install')!,later=status.querySelector<HTMLButtonElement>('#update-later')!,
      wrap=status.querySelector<HTMLElement>('#update-progress-wrap')!,bar=status.querySelector<HTMLElement>('.update-progress-bar')!,
      fill=status.querySelector<HTMLElement>('#update-progress')!,details=status.querySelector<HTMLElement>('#update-progress-detail')!;
    const show=(s:{text:string;ready:boolean;available?:boolean;downloading?:boolean;checking?:boolean;version?:string;percent?:number;transferred?:number;total?:number;bytesPerSecond?:number})=>{
        message.textContent=s.text;
        const active=!!s.available||s.ready;
        heading.textContent=s.ready?'Atualização pronta para instalar':s.downloading?'Baixando atualização'+(s.version?' '+s.version:''):active?'Nova versão '+(s.version||'')+' disponível':s.checking?'Procurando atualizações…':'Atualizações';
        check.disabled=!!s.checking||!!s.downloading;
        download.hidden=!active||!!s.ready||!!s.downloading;
        download.disabled=!!s.checking;
        install.hidden=!s.ready;
        later.hidden=!active||!!s.downloading;
        wrap.hidden=!s.downloading;
        if(s.downloading){
          const percent=Math.max(0,Math.min(100,s.percent||0));
          fill.style.width=percent+'%';bar.setAttribute('aria-valuenow',String(Math.round(percent)));
          const mb=(x:number)=> (x/1048576).toFixed(1)+' MB';
          details.textContent=Math.round(percent)+'% · '+mb(s.transferred||0)+' de '+mb(s.total||0)+(s.bytesPerSecond?' · '+mb(s.bytesPerSecond)+'/s':'');
        }
        const version=$('#app-version');version.classList.toggle('update-available',active);version.textContent='Versão '+ReleaseHistory.version+' · '+(active?'! Atualização disponível':'Ver mudanças');
        version.title=active?s.text:'Histórico de atualizações';
    };
    window.desktop.onUpdate?.(show);void window.desktop.updateState().then(show).catch(()=>{});
    check.onclick=async()=>{check.disabled=true;try{await window.desktop!.checkUpdates!()}catch(e){notice(String(e),true)}finally{check.disabled=false}};
    download.onclick=async()=>{download.disabled=true;try{await window.desktop!.downloadUpdate!()}catch(e){notice(String(e),true)}finally{download.disabled=false}};
    later.onclick=()=>dialog.close();
    install.onclick=async()=>{
      if(busy||saving||document.querySelector('dialog[open]:not(#release-history)')){notice('Conclua a operação atual antes de instalar.',true);return;}
      if(!await confirmInApp('Instalar atualização','Será criado um backup antes de instalar e reiniciar o aplicativo.','Instalar e reiniciar'))return;
      try{await window.desktop!.installUpdate!()}catch(e){notice('Instalação não iniciada: '+String(e),true)}
    };
}

async function initReleaseHistory() {
    const button = document.querySelector<HTMLButtonElement>('#app-version');
    if (!button) return;
    button.textContent = `Versão ${ReleaseHistory.version} · Ver mudanças`;
    let seen: string | null = null;
    try { seen = window.desktop?.seenRelease ? await window.desktop.seenRelease() : localStorage.getItem('celgrade-seen-release'); } catch { /* Display again rather than silently lose the notice. */ }
    const newer = (a: string, b: string) => { const aa = a.split('.').map(Number), bb = b.split('.').map(Number); for (let i=0;i<3;i++) { if (aa[i] !== bb[i]) return aa[i] > bb[i]; } return false; };
    const unread = ReleaseHistory.releases.filter(r => seen && /^\d+\.\d+\.\d+$/.test(seen) ? newer(r.version, seen) : r.version === ReleaseHistory.version);
    const dialog = document.createElement('dialog'); dialog.id = 'release-history'; dialog.setAttribute('aria-labelledby', 'release-title');
    dialog.innerHTML = '<div class="release-heading"><div><small>CELGRADE LM</small><h2 id="release-title">Histórico de atualizações</h2></div><button type="button" id="release-close" aria-label="Fechar histórico">×</button></div><p id="release-intro"></p><div id="release-list"></div><p id="release-error" role="status"></p>';
    const list = dialog.querySelector<HTMLElement>('#release-list')!;
    for (const r of ReleaseHistory.releases) {
        const details = document.createElement('details'); details.className = 'release-entry';
        details.open = unread.some(u => u.version === r.version) || r.version === ReleaseHistory.version;
        const summary = document.createElement('summary'); summary.textContent = `${r.version} — ${r.title} · ${r.date.split('-').reverse().join('/')}${r.version === ReleaseHistory.version ? ' · Atual' : ''}`; details.append(summary);
        for (const [category, items] of Object.entries(r.changes)) {
            const section=document.createElement('section');section.className='release-category';
            const h = document.createElement('h3'); h.textContent = category; const ul = document.createElement('ul');
            for (const text of items) { const li = document.createElement('li'); li.textContent = text; ul.append(li); }
            section.append(h,ul);details.append(section);
        }
        list.append(details);
    }
    document.body.append(dialog);
    initUpdateControls(dialog);
    const open = (automatic: boolean) => {
        if (dialog.open) return;
        dialog.querySelector('#release-title')!.textContent = automatic ? 'O que mudou no CelGrade LM' : 'Histórico de atualizações';
        dialog.querySelector('#release-intro')!.textContent = automatic ? `Você está na versão ${ReleaseHistory.version}. Confira as novidades abaixo. O histórico continua disponível pelo botão da versão.` : 'Consulte as novidades, melhorias e correções de cada versão. Clique em uma versão para expandir.';
        dialog.showModal();
    };
    dialog.querySelector<HTMLButtonElement>('#release-close')!.onclick = () => dialog.close();
    dialog.addEventListener('close', async () => {
        try { if (window.desktop?.markReleaseSeen) await window.desktop.markReleaseSeen(); else localStorage.setItem('celgrade-seen-release', ReleaseHistory.version); }
        catch { notice('Não foi possível registrar a leitura das novidades. O aviso poderá aparecer novamente.', true); }
        button.focus();
    });
    button.onclick = () => open(false);
    if (unread.length && !document.querySelector('dialog[open]')) open(true);
}


function openRoomEditor(id: string) {
    if (busy || saving || document.querySelector('dialog[open]')) return;
    clearDrag();
    const current = plan(), lesson = current?.lessons.find(l => l.id === id);
    if (!current || !lesson) return;
    if (lesson.locked) { notice('Destrave a aula antes de alterar a sala.', true); return; }
    const selectedPlan = current.id;
    const dialog = document.createElement('dialog'); dialog.id = 'room-editor'; dialog.setAttribute('aria-labelledby','room-title');
    dialog.innerHTML = `<h2 id="room-title">Alterar sala da aula</h2><p>O horário e a turma serão mantidos. A mudança vale para todo o bloco da aula.</p><label>Nova sala<select id="room-select">${options([{id:'',name:'Sem sala definida'}, ...db.rooms],lesson.room)}</select></label><p id="room-status" role="status"></p><div class="actions"><button id="room-cancel" type="button">Cancelar</button><button id="room-save" type="button" class="primary">Salvar sala</button></div>`;
    document.body.append(dialog);
    const select = dialog.querySelector<HTMLSelectElement>('#room-select')!, submit = dialog.querySelector<HTMLButtonElement>('#room-save')!, status = dialog.querySelector<HTMLElement>('#room-status')!;
    const check = () => { const p = plan(); return !p || p.id !== selectedPlan ? null : Core.changeRoom(db,p,id,select.value); };
    const preview = () => { const result = check(); status.textContent = result ? result.red.join('; ') || 'Sala disponível para este bloco.' : 'A grade mudou. Feche e tente novamente.'; status.className = !result || result.red.length ? 'bad' : 'ok'; submit.disabled = !result || !!result.red.length || select.value === lesson.room; };
    select.onchange = preview;
    const cancel = dialog.querySelector<HTMLButtonElement>('#room-cancel')!;
    let committing = false;
    cancel.onclick = () => { if (!committing) dialog.close(); };
    dialog.addEventListener('cancel', e => { if (committing) e.preventDefault(); });
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    submit.onclick = async () => {
        if (busy || saving) return;
        const result = check();
        if (!result || result.red.length) { preview(); return; }
        const previous = structuredClone(plan()!);
        if (Core.signature(previous) === Core.signature(result.plan)) { dialog.close(); return; }
        committing = true; cancel.disabled = true; submit.disabled = true; select.disabled = true;
        const n = structuredClone(db); n.plans = n.plans.map(p => p.id === selectedPlan ? result.plan : p);
        try { await save(n,'Antes de alterar sala'); const editedOffer=db.offers.find(o=>o.id===lesson.offer); undo.push({plan:previous,cohort:Core.lessonIsAfternoon(editedOffer,lesson)?'__afternoon__':(editedOffer?.cohort||'')}); if(undo.length>30)undo.shift(); dialog.close(); render(); notice('Sala alterada. O horário e a turma foram mantidos.'); }
        catch (error) { status.textContent = explainError(error, 'Quadro de horários — alteração da sala'); status.className='bad'; committing=false; cancel.disabled=false; submit.disabled=false; select.disabled=false; }
    };
    attachDialogClose(dialog,cancel);
    preview(); dialog.showModal(); select.focus();
}


function positionDropTip(x: number, y: number) {
    const tip = $('#tip');
    const offset = 16, margin = 12;
    const width = tip.offsetWidth || 330, height = tip.offsetHeight || 90;
    const maxX = Math.max(margin, window.innerWidth - width - margin);
    const maxY = Math.max(margin, window.innerHeight - height - margin);
    const preferLeft = x + width + offset > window.innerWidth - margin;
    const preferAbove = y + height + offset > window.innerHeight - margin;
    const left = preferLeft ? x - width - offset : x + offset;
    const top = preferAbove ? y - height - offset : y + offset;
    tip.style.left = Math.max(margin, Math.min(maxX, left)) + 'px';
    tip.style.top = Math.max(margin, Math.min(maxY, top)) + 'px';
    tip.style.right = 'auto'; tip.style.bottom = 'auto';
}
function renderAbout() {
    const icon = {
        code: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/></svg>',
        cap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11.5V16c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.5"/><path d="M22 9v6"/></svg>',
        heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5S3.5 15.4 3.5 9.3A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.5 2.3c0 6.1-8.5 11.2-8.5 11.2Z"/></svg>'
    };
    $('#content').innerHTML = `<article class="about">
<section class="about-hero">
<span class="about-badge">CelGrade LM</span>
<h2>Feito para facilitar o planejamento acadêmico</h2>
<p>Uma ferramenta criada para apoiar a organização dos horários, reduzir conflitos e dar mais espaço ao cuidado com cada estudante.</p>
</section>
<section class="panel about-section">
<h3><span class="about-icon">${icon.code}</span>Desenvolvedores</h3>
<div class="about-people">
<div class="about-person"><span class="about-avatar" aria-hidden="true">LJ</span><div><strong>Luiz Vicente Gomes Jirardi</strong><small>Desenvolvedor</small></div></div>
<div class="about-person"><span class="about-avatar" aria-hidden="true">MF</span><div><strong>Marcus Vinicius Magalhães França Filho</strong><small>Desenvolvedor</small></div></div>
</div>
<p class="about-note">Estudantes do 6º semestre de Ciência da Computação na Universidade Estadual do Sudoeste da Bahia (UESB).</p>
</section>
<section class="panel about-section">
<h3><span class="about-icon">${icon.cap}</span>Incentivo ao projeto</h3>
<p>Este projeto foi idealizado e desenvolvido com o incentivo do professor <strong>Roque Mendes Prado Trindade</strong>, no âmbito da disciplina de Análise de Algoritmos, aproximando os conhecimentos adquiridos em sala de aula das necessidades reais da comunidade acadêmica e demonstrando como a tecnologia pode contribuir para solucionar problemas do cotidiano.</p>
</section>
<blockquote class="about-dedication">
<span class="about-heart">${icon.heart}</span>
<h3>À Celina</h3>
<p>Dedicamos esta ferramenta à Celina, que, com carinho, paciência e dedicação, trabalha diariamente para tornar a jornada acadêmica dos estudantes mais leve e agradável. Seu compromisso em ajudar a todos faz a diferença nas nossas vidas.</p>
<p>Que o CelGrade LM possa contribuir para tornar suas tarefas mais simples e menos cansativas, retribuindo, pelo menos um pouco, todo o cuidado e a atenção que você dedica a nós. Esta ferramenta é também uma forma de expressar nossa gratidão por tudo o que você representa para os estudantes.</p>
<p>O jasmim foi escolhido como símbolo desta homenagem por representar delicadeza, serenidade e harmonia, qualidades que reconhecemos em Celina e no carinho que dedica aos estudantes.</p>
</blockquote>
</article>`;
}
