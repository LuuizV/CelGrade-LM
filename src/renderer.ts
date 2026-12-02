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
    $('#notice-text').textCon