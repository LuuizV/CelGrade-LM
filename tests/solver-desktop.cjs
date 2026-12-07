const {demo}=require('./fixture.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {app, BrowserWindow, ipcMain} = require('electron');
const Core = require('../dist/core');
const {Store} = require('../dist/storage');
const {setupSolver, validateCandidate} = require('../dist/schedule-solver');

const root = path.resolve(__dirname, '..');
const appRoot = process.env.CELGRADE_APP_TEST_ROOT || root;
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'celgrade-solver-test-'));
app.setPath('userData', directory);
app.disableHardwareAcceleration();
const file = process.env.CELGRADE_TEST_BACKUP;

async function waitFor(check, limit = 35000) {
    const started = Date.now();
    while (Date.now() - started < limit) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('A busca não enviou o resultado esperado.');
}
async function testWheelDrag(win, store) {
    const db = demo();
    db.revision = store.read().revision;
    db.offers = [db.offers[0]];
    db.graduates = [];
    const offer = db.offers[0];
    Object.assign(offer, {load:4, practiceLoad:4, splitPractice:true});
    const anchor = {offer:offer.id,slot:0,length:2,room:db.rooms[0].id,kind:'practice',locked:false};
    db.plans = [{
        id:'wheel', name:'Teste de rolagem', period:db.periods[0], created:new Date().toISOString(),
        lessons:[{...anchor,id:'wheel-p1',day:0,practiceSession:1},{...anchor,id:'wheel-p2',day:1,practiceSession:2}]
    }];
    store.save(db);
    win.setContentSize(1220, 490);
    win.showInactive();
    await win.loadFile(path.join(appRoot, 'web/index.html'));
    const js = code => win.webContents.executeJavaScript(code);
    await waitFor(() => js("Boolean(document.querySelector('[data-move-practices=wheel-p1]'))"));
    const source = '[data-move-practices=wheel-p1]';
    const target = 'td[data-cohort=c1][data-day="0"][data-slot="4"]';
    const point = selector => js(`(() => {
        const {left, top, width, height} = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return {x:Math.round(left+width/2), y:Math.round(top+height/2)};
    })()`);
    await js(`document.querySelector('main').scrollBy(0,document.querySelector('${source}').getBoundingClientRect().top - 315); true`);
    assert((await point(target)).y >= await js('innerHeight'));
    const start = await point(source);
    const devtools = win.webContents.debugger;
    devtools.attach('1.3');
    const mouse = (type, point, fields) => devtools.sendCommand('Input.dispatchMouseEvent', {type,...point,...fields});
    try {
        await mouse('mousePressed', start, {button:'left',buttons:1,clickCount:1});
        await mouse('mouseMoved', {x:start.x,y:start.y+12}, {buttons:1});
        assert(await js("document.body.classList.contains('dragging-schedule')"));
        const before = await js("document.querySelector('main').scrollTop");
        await mouse('mouseWheel', start, {deltaX:0,deltaY:520,buttons:1});
        await waitFor(() => js(`document.querySelector('main').scrollTop > ${before}`));
        const end = await point(target);
        assert(end.y > 50 && end.y < await js('innerHeight'));
        await mouse('mouseMoved', end, {buttons:1});
        assert(await js("document.querySelector('#tip').textContent.includes('P1') && document.querySelector('#tip').textContent.includes('P2')"));
        await mouse('mouseReleased', end, {button:'left',buttons:0,clickCount:1});
        await waitFor(() => store.read().plans[0].lessons.every(l => l.slot===4));
        await waitFor(() => js("document.querySelector('[data-undo-cohort=c1]')?.disabled === false"), 5000);
        await js("document.querySelector('[data-undo-cohort=c1]').click(); true");
        await waitFor(() => store.read().plans[0].lessons.every(l => l.slot===0));
    } finally {
        devtools.detach();
    }
}

async function testConsecutiveBlocks(win, store) {
    const js = code => win.webContents.executeJavaScript(code);
    for (const scenario of [
        {slots:[0,1,6,7], kind:'normal', afternoon:true, expected:[[0,0],[1,0]]},
        {slots:[0,1,6,7], kind:'normal', afternoon:false, expected:[[0,0],[1,0]]},
        {slots:[0,1,2,3], kind:'practice', afternoon:true, expected:[[0,0],[0,2]]}
    ]) {
        const db = demo();
        db.revision = store.read().revision;
        db.offers = [db.offers[0]];
        db.graduates = [];
        const teacher = db.teachers[0], offer = db.offers[0];
        if (scenario.kind === 'practice') Object.assign(offer,{practiceLoad:4,practiceAfternoon:true});
        else if (scenario.afternoon) Object.assign(offer,{afternoon:true,cohort:'',room:'r1'});
        const shift = scenario.afternoon ? 'afternoonAvailable' : 'available';
        teacher[shift] = Array(30).fill(1);
        offer.secondTeacher=db.teachers[1].id;
        db.teachers[1][shift] = Array.from({length:30}, (_, slot) => Number(scenario.slots.includes(slot)));
        store.save(db);
        await win.loadFile(path.join(appRoot, 'web/index.html'));
        await waitFor(() => js("Boolean(document.querySelector('#generate'))"));
        await js("document.querySelector('#generate').click(); true");
        await waitFor(() => store.read().plans.length > 0);
        const lessons = store.read().plans[0].lessons;
        assert.deepEqual(lessons.map(l => [l.day,l.slot]).sort(), scenario.expected);
        assert(lessons.every(l => Core.lessonKind(l)===scenario.kind));
        assert.deepEqual(Core.hardIssues(db,lessons),[]);
        await waitFor(() => js("document.querySelector('#cancel-generation').hidden"));
    }
}

async function run() {
    const db = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : demo();
    const period = db.periods[0];
    if (!file) {
        const first = db.offers[0];
        first.load = 4;
        first.practiceLoad = 2;
        first.splitPractice = true;
        first.practiceRoom = db.rooms[0].id;
        const second = db.offers[1];
        second.practiceLoad = 4;
        second.splitPractice = true;
        second.practiceRoom = null;
        first.practiceAfternoon = second.practiceAfternoon = true;
        first.rotationPartner = second.id;
        second.rotationPartner = first.id;
        for (const teacher of db.teachers)
            teacher.afternoonAvailable = Array.from({length:30}, (_, slot) => Number(slot < 4));
        first.room = null;
        second.room = db.rooms[1].id;
        const base = Core.generate(db, period, undefined, 42);
        const locked = base.lessons.find(l => l.kind === 'practice');
        locked.locked = true;
        db.plans.push(base);
    }
    const fixed = db.plans.at(-1)?.lessons.filter(l => l.locked) ?? [];
    const store = new Store(path.join(directory, 'test.sqlite'));
    let win;
    try {
        db.revision = store.read().revision;
        store.save(db);
        win = new BrowserWindow({show: false, webPreferences: {
            preload: path.join(appRoot, 'dist/preload.js'), sandbox: true,
            contextIsolation: true, backgroundThrottling: false
        }});
        const read = () => store.read();
        ipcMain.handle('read', read);
        ipcMain.handle('save', (_event, next, reason) => store.save(next, reason));
        ipcMain.handle('release-seen', () => require('../package.json').version);
        ipcMain.handle('update-state', () => ({text:'Atual', ready:false, available:false}));
        setupSolver(win, read, process.env.CELGRADE_SOLVER_TEST_DIR || path.join(root, 'solver/dist/celgrade-solver'));
        await win.loadFile(path.join(appRoot, 'web/index.html'));
        const js = code => win.webContents.executeJavaScript(code);
        await waitFor(() => js("Boolean(document.querySelector('#generate'))"));
        if (!file) {
            const controls = await js(`(() => {
                document.querySelector('[data-page=offers]').click();
                document.querySelector('#add').click();
                document.querySelector('#offer-add-teacher').click();
                document.querySelector('#offer-has-practice').click();
                const groups = [...document.querySelectorAll('.offer-choice')];
                const hidden = groups.every(group => getComputedStyle(group.querySelector('select')).display === 'none');
                const visible = groups.filter(group => group.querySelector('summary').getClientRects().length).length;
                document.querySelector('#cancel').click();
                document.querySelector('[data-page=schedule]').click();
                return {hidden, visible};
            })()`);
            assert.deepEqual(controls, {hidden: true, visible: 6});
        }
        const started = Date.now();
        const initial = await js("document.querySelector('#generate').click(); const modal = document.querySelector('.generation-modal'); ({ open: modal?.open, steps: modal?.querySelectorAll('li').length, width: modal?.getBoundingClientRect().width });");
        assert(initial.open && initial.steps === 4 && initial.width > 300);
        await waitFor(() => read().plans.length > db.plans.length);
        const firstMs = Date.now() - started;
        const followup = await js("const bar = document.querySelector('#generation-followup'); ({ visible: bar && !bar.hidden, openModal: document.querySelector('.generation-modal')?.open || false });");
        assert(followup.visible && !followup.openModal);
        await waitFor(() => js("document.querySelector('#cancel-generation').hidden"));
        const result = read();
        assert(await js("['#app-version','#folder','#notice-close'].every(id => !document.querySelector(id).disabled)"));
        const maximum = await js("document.querySelector('#generation-followup').textContent.includes('Máximo demonstrado')");
        assert.deepEqual(result.plans.slice(0, db.plans.length), db.plans);
        const generated = result.plans.slice(db.plans.length);
        generated.forEach(plan => validateCandidate(result, plan, fixed));
        if (!file) {
            assert(generated.every(plan => plan.lessons.filter(l => l.offer === db.offers[0].id && Core.lessonKind(l) === 'normal').every(l => l.room === '')));
            assert(generated.every(plan => plan.lessons.filter(l => l.offer === db.offers[1].id && Core.lessonKind(l) === 'practice').every(l => l.room === '')));
            for (const plan of generated) {
                const labs = plan.lessons.filter(l => Core.lessonKind(l) === 'practice');
                assert(labs.every(l => l.practiceAfternoon));
                const blocks = [0,2].map(slot => labs.filter(l => l.day === 0 && l.slot === slot));
                assert(blocks.every(ls => ls.length === 2 && ls[0].practiceSession === ls[1].practiceSession));
                assert.notEqual(blocks[0][0].practiceSession, blocks[1][0].practiceSession);
            }
        }
        if (process.env.CELGRADE_TEST_PDF) {
            const pdf = await win.webContents.printToPDF({landscape:true, printBackground:true, pageSize:'A4', preferCSSPageSize:true});
            fs.writeFileSync(process.env.CELGRADE_TEST_PDF,pdf);
        }
        const scores = generated.map(plan => Core.quality(result, plan));
        console.log(JSON.stringify({
            firstMs, maximum, validated: generated.length,
            periods: generated[0].lessons.reduce((n, l) => n + l.length, 0),
            attended: Math.max(...scores.map(q => q.attended)), total: scores[0].total
        }));
        if (!file) {
            assert(scores.some(q => q.attended === q.total));
            assert(maximum);
            assert(await js("document.querySelector('#app-version').click(); document.querySelector('#release-history')?.open"));
            await js("document.querySelector('#release-close').click(); document.querySelector('#generation-followup button').click(); true");
            assert(await js("!document.querySelector('#generation-followup') && !document.querySelector('#notice').classList.contains('visible')"));
            const previous = result.plans;
            await js("document.querySelector('#generate').click(); document.querySelector('#cancel-generation').click(); true");
            await waitFor(() => js("document.querySelector('#cancel-generation').hidden"));
            assert.deepEqual(read().plans, previous);

            const impossible = demo();
            impossible.revision = read().revision;
            impossible.offers = impossible.offers.slice(0, 2);
            for (const offer of impossible.offers) {
                offer.load = 2;
                offer.practiceLoad = 2;
                offer.practiceRoom = impossible.rooms[0].id;
            }
            for (const teacher of impossible.teachers) {
                teacher.available = Array.from({length: 30}, (_, slot) => Number(slot === 0 || slot === 1));
            }
            store.save(impossible);
            await win.loadFile(path.join(appRoot, 'web/index.html'));
            await waitFor(() => js("Boolean(document.querySelector('#generate'))"));
            await js("document.querySelector('#generate').click(); true");
            await waitFor(() => js("document.querySelector('#generation-followup')?.textContent.includes('Não existe grade')"));
            assert(await js("!document.querySelector('#app-version').disabled"));
            const diagnostic = await js("document.querySelector('#generation-followup ul').textContent");
            assert(diagnostic.includes('Algoritmos') && diagnostic.includes('Cálculo I'));
            assert(diagnostic.includes(impossible.rooms[0].name));
            assert(await js("document.querySelector('.semester-summary').textContent.includes('Última tentativa') && document.querySelector('.semester-summary').textContent.includes('Algoritmos')"));
            await js("document.querySelector('#generation-followup button').click(); true");
            assert.equal(read().plans.length, 0);

            const overloaded = demo();
            overloaded.revision = read().revision;
            overloaded.offers = overloaded.offers.slice(0, 2);
            Object.assign(overloaded.offers[0], {teacher:'t1', load:6, practiceLoad:4, splitPractice:true});
            overloaded.offers[1].teacher = 't1';
            overloaded.teachers[0].available = Array.from({length:30}, (_, slot) => Number(slot < 2 || slot === 6 || slot === 7 || slot === 12 || slot === 13 || slot === 18 || slot === 19 || slot === 2 || slot === 8));
            store.save(overloaded);
            await win.loadFile(path.join(appRoot, 'web/index.html'));
            await waitFor(() => js("Boolean(document.querySelector('#generate'))"));
            await js("document.querySelector('#generate').click(); true");
            await waitFor(() => js("document.querySelector('#generation-followup ul')?.textContent.includes('precisa de 5 blocos duplos completos, mas tem 4')"));
            assert(await js("document.querySelector('.semester-summary').textContent.includes('5 blocos duplos completos')"));
            await js("document.querySelector('[data-review-teacher]').click();document.querySelector('#all').click();document.querySelector('#form').requestSubmit();true");
            await waitFor(() => js("!document.querySelector('#editor').open"));
            await js("document.querySelector('[data-page=schedule]').click();true");
            assert(await js("!document.querySelector('.semester-summary').textContent.includes('Última tentativa') && !document.querySelector('.semester-count')"));
            assert.equal(read().plans.length, 0);
            await testConsecutiveBlocks(win, store);
            await testWheelDrag(win, store);
        }
    } finally {
        win?.destroy();
        store.close();
        fs.rmSync(path.join(directory, 'test.sqlite'), {force: true});
        fs.rmSync(path.join(directory, 'test.sqlite-wal'), {force: true});
        fs.rmSync(path.join(directory, 'test.sqlite-shm'), {force: true});
    }
}
app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(file ? error.name + ': falha na validação privada' : error);
    app.exit(1);
});
app.on('window-all-closed', () => {});
process.on('exit', () => {
    try { fs.rmSync(directory, {recursive: true, force: true}); } catch {}
});
