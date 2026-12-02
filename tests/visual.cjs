const {demo}=require('./fixture.cjs');
// Verificação do renderer real no Electron com dados exclusivamente fictícios.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const C=require('../dist/core'),{Store}=require('../dist/storage'),E=require('../dist/export-model'),W=require('../dist/docx');
const root=path.resolve(__dirname,'..'),out=path.join(root,'visual-check'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'celgrade-visual-'));
const version=require('../package.json').version;
fs.mkdirSync(out,{recursive:true});
app.setPath('userData',temp);app.disableHardwareAcceleration();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const preview=(name,im)=>{const b64=im.resize({width:Math.min(1100,im.getSize().width)}).toJPEG(65).toString('base64');for(let i=0;i<b64.length;i+=6000)console.log('PREVIEW '+name+' '+String(i/6000).padStart(4,'0')+' '+b64.slice(i,i+6000));};
let win,store;
async function run(){
 const icon=fs.readFileSync(path.join(root,'build/icon.ico')),count=icon.readUInt16LE(4);
 assert.equal(icon.readUInt16LE(2),1);assert.equal(count,6);
 const sizes=[];for(let i=0;i<count;i++){const off=6+i*16,n=icon[off]||256; sizes.push(n);const p=icon.readUInt32LE(off+12);assert.equal(icon.subarray(p,p+8).toString('hex'),'89504e470d0a1a0a');assert.equal(icon.readUInt32BE(p+16),n);assert.equal(icon.readUInt32BE(p+20),n);}
 assert.deepEqual(sizes,[16,32,48,64,128,256]);
 store=new Store(path.join(temp,'visual.sqlite'));
 const d=demo();d.cohorts=d.cohorts.slice(0,1);d.offers=d.offers.slice(0,2);d.subjects[0].name='APII - Teórica e Prática';d.subjects[0].code='DCET-0723';d.subjects[1].name='Estatística';d.subjects[1].code='DCET-0726';d.rooms[0].name='Laboratório de Engenharia de Software';d.rooms[1].name='Laboratório de Estatística';d.graduates[0].subjects=['s1','s2'];
 for(let i=0;i<2;i++){const o=d.offers[i];o.load=4;o.practiceLoad=4;o.splitPractice=true;o.practiceRoom=d.rooms[i].id;d.teachers[i].available=Array.from({length:30},(_,k)=>k>=14&&k<=17?1:0);}
 const p=C.generate(d,'2027.1',undefined,11);assert.deepEqual(C.hardIssues(d,p.lessons),[]);assert.deepEqual(C.completeness(d,p),[]);assert(C.graduateReport(d,p)[0].ok);
 d.plans=[p];store.save(d);
 ipcMain.handle('read',()=>store.read());ipcMain.handle('save',(_e,n,reason)=>store.save(n,reason));ipcMain.handle('release-seen',()=>version);ipcMain.handle('release-ack',()=>{});ipcMain.handle('update-state',()=>({text:'Atual',ready:false,available:false}));
 ipcMain.handle('pdf',async()=>{const pdf=await win.webContents.printToPDF({landscape:true,printBackground:true,pageSize:'A4',preferCSSPageSize:true});fs.writeFileSync(path.join(out,'grade.pdf'),pdf);return true;});
 ipcMain.handle('word',(_e,id,view,revision)=>{const data=store.read();assert.equal(data.revision,revision);const plan=data.plans.find(p=>p.id===id);fs.writeFileSync(path.join(out,'grade.docx'),W.createDocx(E.buildModel(data,plan,view)));return true;});
 win=new BrowserWindow({width:1440,height:920,useContentSize:true,show:false,icon:path.join(root,'build/icon.ico'),backgroundColor:'#F6F7F5',webPreferences:{offscreen:true,preload:path.join(root,'dist/preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
 const failures=[];win.webContents.on('render-process-gone',(_e,info)=>failures.push(info.reason));win.webContents.on('preload-error',(_e,_p,error)=>failures.push(String(error)));
 await win.loadFile(path.join(root,'web/index.html'));
 const js=code=>win.webContents.executeJavaScript(code);
 const wait=async code=>{for(let i=0;i<80;i++){if(await js(code))return;await delay(100);}throw Error('Interface não ficou pronta: '+code);};
 const shot=async(name)=>{await js("Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))).then(()=>true)");win.webContents.invalidate();await delay(180);const im=await win.webContents.capturePage();assert(!im.isEmpty());fs.writeFileSync(path.join(out,name+'.png'),im.toPNG());preview(name,im);};
 await wait("!!document.querySelector('.grid .lesson')");
 const metrics=await js(`(()=>{const cell=document.querySelector('td[data-cohort="c1"][data-day="2"][data-slot="2"]'),cards=Array.from(cell.querySelectorAll('.lesson'));cell.scrollIntoView({block:'center',inline:'center'});const rects=cards.map(x=>x.getBoundingClientRect());return {count:cards.length,visible:rects.every(r=>r.width>0&&r.height>0),separate:rects[0].bottom<=rects[1].top+1,contents:cards.map(x=>x.textContent),textFits:cards.every(c=>Array.from(c.querySelectorAll('b,small')).every(t=>t.scrollWidth<=t.clientWidth+2))};})()`);
 assert.equal(metrics.count,2);assert(metrics.visible&&metrics.separate&&metrics.textFits);assert(metrics.contents.some(x=>x.includes('APII')));assert(metrics.contents.some(x=>x.includes('Estatística')));
 assert(await js("document.querySelector('#print-document .print-kind').textContent.includes('Prática')"));
 assert(await js("document.querySelector('#print-document .print-legend').textContent.includes('APII - Teórica e Prática')"));
 const colors=await js("Array.from(document.querySelectorAll('td[data-cohort=c1][data-day=\"2\"][data-slot=\"2\"] .lesson'),e=>getComputedStyle(e).backgroundColor)");
 assert.equal(new Set(colors).size,2);
 await shot('grade');
 win.webContents.debugger.attach('1.3');
 try {
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'print'});
  const m=await js(`(()=>{const cells=[...document.querySelectorAll('#print-document td.print-multiple')];return cells.map(cell=>{const box=cell.querySelector('.print-slot-content').getBoundingClientRect(),cards=[...cell.querySelectorAll('.print-lesson')].map(c=>{const r=c.getBoundingClientRect(),title=c.querySelector('strong').getBoundingClientRect(),last=c.lastElementChild.getBoundingClientRect();return {height:r.height,center:(title.top+last.bottom)/2,mid:r.top+r.height/2,clipped:c.scrollHeight>c.clientHeight+2};});return {height:box.height,cards};});})()`);
  assert(m.length>0);for(const c of m){assert.equal(c.cards.length,2);assert(Math.abs(c.cards[0].height-c.cards[1].height)<2);assert(c.cards.every(v=>!v.clipped&&Math.abs(v.center-v.mid)<3));}
 }finally{await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:''});win.webContents.debugger.detach();}
 await js("window.scrollTo(0,0);document.querySelector('main').scrollTo(0,0);true");await shot('controles');
 await js("document.querySelector('#pdf').click();true");
 for(let i=0;i<80&&!fs.existsSync(path.join(out,'grade.pdf'));i++)await delay(100);
 const pdf=fs.readFileSync(path.join(out,'grade.pdf'));assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert(pdf.length>5000);
 await js("document.querySelector('#word').click();true");
 for(let i=0;i<80&&!fs.existsSync(path.join(out,'grade.docx'));i++)await delay(100);
 assert.equal(fs.readFileSync(path.join(out,'grade.docx')).readUInt32LE(0),0x04034b50);
 assert.deepEqual(store.read().plans,d.plans);
 await js("document.querySelector('[data-page=offers]').click();document.querySelector('[data-edit=o1]').click();true");
 await wait("document.querySelector('#editor').open && !document.querySelector('#offer-practice-fields').hidden");
 assert(await js("document.querySelector('#offer-load-total').textContent.includes('4')"));
 await js("Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))).then(()=>true)");
 await shot('oferta');
 const formFits=await js("(()=>{const total=document.querySelector('#offer-load-total').getBoundingClientRect(),dialog=document.querySelector('#editor').getBoundingClientRect();return {visible:total.bottom<=dialog.bottom&&total.top>=dialog.top,totalBottom:total.bottom,dialogBottom:dialog.bottom,viewport:innerHeight};})()");
 assert(formFits.visible,'Total da oferta deve permanecer visível na janela de referência: '+JSON.stringify(formFits));
 assert(await js("(()=>{const b=document.querySelector('#form button[type=submit]').getBoundingClientRect(),d=document.querySelector('#editor').getBoundingClientRect();return b.bottom<=d.bottom&&b.top>=d.top;})()"),'Salvar oferta deve ficar visível.');
 await js("Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))) .then(()=>true)");
 const overlay=await js(`(async()=>{
   const form=document.querySelector('#editor'),field=document.querySelector('.offer-choice summary');
   const before=form.getBoundingClientRect().height,save=form.querySelector('[type=submit]').getBoundingClientRect().top;
   field.click(); await new Promise(r=>setTimeout(r,100));
   const popup=field.nextElementSibling.getBoundingClientRect(),anchor=field.getBoundingClientRect();
   return {stable:Math.abs(before-form.getBoundingClientRect().height)<1 && Math.abs(save-form.querySelector('[type=submit]').getBoundingClientRect().top)<1,
     aligned:Math.abs(anchor.left-popup.left)<2 && Math.abs(anchor.width-popup.width)<2,visible:popup.height>50 && popup.bottom<=innerHeight};
 })()`);
 assert.deepEqual(overlay,{stable:true,aligned:true,visible:true});
 await js("document.querySelector('#editor').close(); document.querySelector('[data-delete=o1]').click();true");
 const yes=".cel-confirm [data-choice=yes]";
 await js("document.querySelector('"+yes+"').click();true");
 await wait("document.querySelector('.cel-confirm-message')?.textContent.includes('Apagar alternativa inteira')");
 await js("document.querySelector('.cel-confirm [data-choice=cancel]').click();true");
 assert.equal(store.read().plans.length,1);
 await js("document.querySelector('[data-delete=o1]').click(); document.querySelector('"+yes+"').click();true");
 await wait("document.querySelector('.cel-confirm-message')?.textContent.includes('Apagar alternativa inteira')");
 await js("document.querySelector('"+yes+"').click();true");
 await wait("!document.querySelector('[data-delete=o1]')");
 assert.equal(store.read().plans.length,0);
 assert.equal(store.read().offers.length,1);
 const example=demo();
 example.teachers[0].available=Array.from({length:30},(_,i)=>Number([0,1,2,3,4,5,6,8].includes(i)));
 example.offers[0].room=null;
 example.revision=store.read().revision;
 store.save(example);
 await win.loadFile(path.join(root,'web/index.html'));
 await wait("!!document.querySelector('.semester-summary')");
 await js("document.querySelector('.semester-summary').open=true;true");
 await shot('semestre');
 await js("document.querySelector('[data-page=teachers]').click();document.querySelector('#pending-teachers').click();true");
 assert.equal(await js("document.querySelectorAll('.record-card:not([hidden])').length"),1);
 await shot('professores');
 await js("document.querySelector('[data-review-teacher]').click();true");
 assert.equal(await js("document.querySelectorAll('.isolated-period').length"),2);
 await js(`document.querySelector('input[name=available][value="7"]').click(); document.querySelector('#form').requestSubmit(); true`);
 await wait("!document.querySelector('.semester-count')");
 assert.deepEqual(failures,[]);
 console.log('PASS: Electron, cartões práticos sem sobreposição, formulário, ícone multirresolução e PDF real.');
}
app.whenReady().then(run).then(()=>{store?.close();win?.destroy();app.exit(0);}).catch(e=>{console.error(e);store?.close();win?.destroy();app.exit(1);});
