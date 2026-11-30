/** Só gera e grava os bytes após a confirmação do destino. Não modifica a base de dados. */
export async function saveExport(choose:()=>Promise<{canceled:boolean;filePath?:string}>,make:()=>Buffer|Promise<Buffer>,write:(path:string,bytes:Buffer)=>Promise<void>):Promise<boolean>{
 const selected=await choose();
 if(selected.canceled||!selected.filePath)return false;
 const bytes=await make();await write(selected.filePath,bytes);return true;
}
