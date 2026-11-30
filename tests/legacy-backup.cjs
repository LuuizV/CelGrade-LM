// Exercita a estrutura exportada pelo núcleo exato da versão 0.9.8.
const {execFileSync}=require('node:child_process'),ts=require('typescript'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const C=require('../dist/core'),{Store}=require('../dist/storage');
const source=execFileSync('git',['show','c93fbe3cc8b57d90fa699178cacf13d13baf9a26:src/core.ts'],{encoding:'utf8'});
const old={};new Function('exports',ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(old);
const fixture=old.demo();fixture.plans=[old.generate(fixture,'2027.1',undefined,6)];fixture.plans[0].lessons[0].locked=true;old.validate(fixture);
const backup=JSON.parse(JSON.stringify(fixture));C.validate(backup);
assert(backup.offers.every(o=>C.offerLoads(o).practice===0));
assert(backup.plans[0].lessons.every(l=>C.lessonKind(l)==='normal'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'celgrade-legacy-')),store=new Store(path.join(dir,'backup.sqlite'));
try{
 const imported=store.save(backup,'Restaurar backup 0.9.8');assert.deepEqual(imported.plans,fixture.plans);
 const changed=structuredClone(imported);changed.offers[0].practiceLoad=2;store.save(changed);
 const restored=store.restore(store.history()[0].id,store.read().revision);
 assert.deepEqual(restored.plans,fixture.plans);assert.deepEqual(restored.offers,fixture.offers);assert(restored.plans[0].lessons[0].locked);
 console.log('PASS: backup produzido pelo núcleo 0.9.8, importação, histórico, IDs e cadeados.');
}finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
