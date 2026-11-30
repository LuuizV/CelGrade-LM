import { app, Menu, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import { setupUpdates } from './updates';
import { setupSolver } from './schedule-solver';
import { Store } from './storage';
import path from 'node:path';
import fs from 'node:fs/promises';
import { empty, validate, DB } from './core';
import { buildModel, fileName, isView } from './export-model';
import { createDocx } from './docx';
import { saveExport } from './export-file';
let win: BrowserWindow;
let store: Store;
const dataPath = () => path.join(app.getPath('userData'), 'celgrade.sqlite');
function read(): DB { return store.read(); }
if (!app.requestSingleInstanceLock())
    app.quit();
else
    app.whenReady().then(() => {
        Menu.setApplicationMenu(null);
        app.setAppUserModelId('br.com.celgrade.lm');
        store = new Store(dataPath());
        win = new BrowserWindow({ width: 1440, height: 920, minWidth: 900, minHeight: 600, title: 'CelGrade LM', icon: app.isPackaged ? path.join(process.resourcesPath,'icon.ico') : path.join(__dirname, '../build/icon.ico'), titleBarStyle: 'hidden', titleBarOverlay: { color: '#135F49', symbolColor: '#FFFFFF', height: 38 }, backgroundColor: '#F6F7F5', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
        setupSolver(win, read, app.isPackaged ? path.join(process.resourcesPath, 'solver') : path.join(__dirname, '../solver/dist/celgrade-solver'));
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.on('will-navigate', e => e.preventDefault());
        ipcMain.handle('release-seen', () => store.seenRelease());
        ipcMain.handle('release-ack', () => store.markReleaseSeen(app.getVersion()));
        ipcMain.handle('read', () => read());
        ipcMain.handle('save', (_e, next: DB, reason: string) => store.save(next, typeof reason === 'string' ? reason : 'Alteração'));
        ipcMain.handle('history', () => store.history());
        ipcMain.handle('restore-history', (_e, id: number, revision: number) => store.restore(id, revision));
        ipcMain.handle('folder', () => shell.openPath(app.getPath('userData')));
        ipcMain.handle('export', async () => { const out = await dialog.showSaveDialog(win, { defaultPath: 'CelGrade-LM-backup.json', filters: [{ name: 'Backup JSON', extensions: ['json'] }] }); if (!out.canceled && out.filePath) {
            await fs.writeFile(out.filePath, JSON.stringify(read(), null, 2));
            return true;
        } return false; });
        ipcMain.handle('import', async () => { const pick = await dialog.showOpenDialog(win, { filters: [{ name: 'Backup CelGrade LM', extensions: ['json'] }], properties: ['openFile'] }); if (pick.canceled)
            return null; const stat = await fs.stat(pick.filePaths[0]); if (stat.size > 10e6)
            throw Error('Backup maior que 10 MB'); const d = JSON.parse(await fs.readFile(pick.filePaths[0], 'utf8')); validate(d); d.revision = read().revision; return d; });
        ipcMain.handle('pdf', async (_e,period:unknown,view:unknown) => saveExport(
            ()=>dialog.showSaveDialog(win,{defaultPath:typeof period==='string'&&/^\d{4}\.[12]$/.test(period)&&isView(view)?fileName(period,view,'pdf'):'CelGrade-LM.pdf',filters:[{name:'PDF',extensions:['pdf']}]}),
            ()=>win.webContents.printToPDF({landscape:true,printBackground:true,pageSize:'A4',preferCSSPageSize:true}),
            (file,bytes)=>fs.writeFile(file,bytes)));
        ipcMain.handle('word',async (_e,id:unknown,view:unknown,revision:unknown)=>{
            if(typeof id!=='string'||!isView(view))throw Error('Visualização inválida.');
            const data=read();if(data.revision!==revision)throw Error('A grade mudou. Selecione novamente a alternativa.');
            const plan=data.plans.find(p=>p.id===id);if(!plan)throw Error('Alternativa não encontrada.');
            const model=buildModel(data,plan,view);
            return saveExport(()=>dialog.showSaveDialog(win,{defaultPath:fileName(plan.period,view,'docx'),filters:[{name:'Documento Word',extensions:['docx']}]}),()=>createDocx(model),(file,bytes)=>fs.writeFile(file,bytes));
        });
        app.on('second-instance', () => { if (win.isMinimized())
            win.restore(); win.focus(); });
        setupUpdates(win, store);
        win.loadFile(path.join(__dirname, '../web/index.html'));
    }).catch(error => { dialog.showErrorBox('CelGrade LM — não foi possível abrir', String(error) + '\nNenhum banco foi apagado. Preserve a pasta de dados.'); app.quit(); });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => store?.close());
