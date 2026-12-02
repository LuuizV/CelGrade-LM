import {Model,days,palette as c,entryTitle,entryKind,entryDetail} from './export-model';
// Open Packaging Convention: ZIP sem compressão, sem dependências ou macros.
const xml=(s:unknown)=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]!));
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function crc32(b:Buffer){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function zip(parts:Record<string,string>):Buffer{
 const local:Buffer[]=[],central:Buffer[]=[];let offset=0;
 for(const [name,content] of Object.entries(parts)){
  const n=Buffer.from(name),b=Buffer.from(content),crc=crc32(b),h=Buffer.alloc(30),k=Buffer.alloc(46);
  h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);h.writeUInt16LE(33,12);h.writeUInt32LE(crc,14);h.writeUInt32LE(b.length,18);h.writeUInt32LE(b.length,22);h.writeUInt16LE(n.length,26);
  k.writeUInt32LE(0x02014b50);k.writeUInt16LE(20,4);k.writeUInt16LE(20,6);k.writeUInt16LE(0x800,8);k.writeUInt16LE(33,14);k.writeUInt32LE(crc,16);k.writeUInt32LE(b.length,20);k.writeUInt32LE(b.length,24);k.writeUInt16LE(n.length,28);k.writeUInt32LE(offset,42);
  local.push(h,n,b);central.push(k,n);offset+=h.length+n.length+b.length;
 }
 const cd=Buffer.concat(central),end=Buffer.alloc(22),count=Object.keys(parts).length;end.writeUInt32LE(0x06054b50);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,cd,end]);
}
type Opt={bold?:boolean;size?:number;color?:string;align?:string;after?:number;before?:number;fill?:string;rule?:boolean};
function p(text:string,o:Opt={}):string{
 return '<w:p><w:pPr>'+ (o.rule?'<w:pBdr><w:top w:val="single" w:sz="4" w:space="3" w:color="'+c.line+'"/></w:pBdr>':'')+
 (o.fill?'<w:shd w:val="clear" w:fill="'+o.fill+'"/>':'')+'<w:spacing w:before="'+(o.before??0)+'" w:after="'+(o.after??0)+'" w:line="220" w:lineRule="auto"/><w:jc w:val="'+(o.align??'left')+'"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>'+(o.bold?'<w:b/>':'')+'<w:color w:val="'+(o.color??c.ink)+'"/><w:sz w:val="'+(o.size??19)+'"/></w:rPr><w:t xml:space="preserve">'+xml(text)+'</w:t></w:r></w:p>';
}
function cell(body:string,width:number,opts:{fill?:string;merge?:'restart'|'continue';span?:number}={}){
 return '<w:tc><w:tcPr><w:tcW w:w="'+width+'" w:type="dxa"/>'+(opts.span?'<w:gridSpan w:val="'+opts.span+'"/>':'')+(opts.merge?'<w:vMerge'+(opts.merge==='restart'?' w:val="restart"':'')+'/>':'')+'<w:shd w:val="clear" w:fill="'+(opts.fill??c.white)+'"/><w:vAlign w:val="center"/></w:tcPr>'+ (body||'<w:p/>')+'</w:tc>';
}
function row(cells:string[],height=0,header=false){
 return '<w:tr><w:trPr><w:cantSplit/>'+(height?'<w:trHeight w:val="'+height+'" w:hRule="atLeast"/>':'')+(header?'<w:tblHeader/>':'')+'</w:trPr>'+cells.join('')+'</w:tr>';
}
const WIDTH=15700;
function table(widths:number[],rows:string[]){
 const borders=['top','left','bottom','right','insideH','insideV'].map(x=>'<w:'+x+' w:val="single" w:sz="4" w:color="'+c.line+'"/>').join('');
 return '<w:tbl><w:tblPr><w:tblW w:w="'+WIDTH+'" w:type="dxa"/><w:tblBorders>'+borders+'</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="48" w:type="dxa"/><w:left w:w="75" w:type="dxa"/><w:bottom w:w="48" w:type="dxa"/><w:right w:w="75" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+rows.join('')+'</w:tbl>';
}
const head=(t:string,w:number)=>cell(p(t,{bold:true,color:c.green,size:19,align:'center'}),w,{fill:c.header});
export function createDocx(m:Model):Buffer{
 const widths=[1600,...Array(6).fill(2350)],legend=[2600,8400,4700];
 const sheets=m.sheets.map(s=>{
  const rows=[row(['Horário',...days].map((d,i)=>head(d,widths[i])),360,true)];
  for(const r of s.rows){
   if(r.interval){rows.push(row([cell(p('INTERVALO · '+r.time,{size:16,color:c.green,align:'center',bold:true}),WIDTH,{span:7,fill:c.header})],240));continue;}
   rows.push(row([cell(p(r.time,{size:18,bold:true,align:'center'}),widths[0]),...r.cells.map((a,i)=>cell(a.entries.map((e,j)=>p(entryTitle(e),{size:a.entries.length>1?19:20,bold:true,align:'center',rule:j>0,before:j>0?45:0})+(entryKind(e)?p(entryKind(e),{size:17,bold:true,color:c.green,align:'center'}):'')+p(entryDetail(e,m.mode),{size:17,color:c.secondary,align:'center'})).join(''),widths[i+1],{merge:a.continuation?'continue':a.span>1?'restart':undefined}))],360));
  }
  return p('QUADRO DE HORÁRIOS · CIÊNCIA DA COMPUTAÇÃO · PERÍODO LETIVO '+m.period,{bold:true,size:22,align:'center',color:c.white,fill:c.green,after:80})+
   p(m.alternative,{size:17,color:c.secondary,after:45})+p(s.title,{bold:true,size:28,color:c.green,after:100})+
   (m.draft?p('RASCUNHO — a alternativa apresenta pendências.',{size:18,bold:true,color:c.warning,after:60}):'')+(s.note?p(s.note,{size:18,color:c.warning,after:60}):'')+
   table(widths,rows)+p('',{size:4,after:30})+
   table(legend,[row(['Código','Disciplina','Professor(a)'].map((v,i)=>head(v,legend[i])),300,true),...s.legend.map(e=>row([e.code,e.subject,e.teacher].map((v,i)=>cell(p(v,{size:19}),legend[i])),280))]);
 });
 const body=sheets.join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')||p('Nenhuma aula disponível nesta visualização.');
 const document=decl+'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="567" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>';
 return zip({'[Content_Types].xml':decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>','_rels/.rels':decl+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>','word/document.xml':document});
}
