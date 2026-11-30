// Gera um ICO multirresolução e o SVG do jasmim do CelGrade LM sem dependências externas.
const fs=require('node:fs'),path=require('node:path');
const art=[
  {
    "id": "bottom-right",
    "d": "M 49.7 50.2 C 56.2 48.9 68.3 54.0 73.1 63.8 C 76.3 70.4 75.7 77.0 73.0 82.0 Q 72.0 83.7 69.3 83.4 C 59.6 82.4 52.8 78.3 49.9 70.1 C 47.0 62.0 47.6 55.1 49.7 50.2 Z",
    "g": [
      69,
      78,
      49,
      50
    ],
    "st": [
      [
        0,
        "#f8f4e9"
      ],
      [
        0.6,
        "#faf6ed"
      ],
      [
        1,
        "#e7d9bb"
      ]
    ]
  },
  {
    "id": "bottom-left",
    "d": "M 49.7 50.1 C 52.4 56.5 51.8 63.6 49.4 70.5 C 45.8 79.1 37.8 82.6 29.4 83.5 Q 26.9 83.9 25.9 82.0 C 23.0 76.8 23.0 70.3 25.2 64.4 C 28.4 55.5 39.3 50.4 49.7 50.1 Z",
    "g": [
      28,
      79,
      50,
      50
    ],
    "st": [
      [
        0,
        "#f7f2e6"
      ],
      [
        0.62,
        "#faf6ed"
      ],
      [
        1,
        "#e8dcc0"
      ]
    ]
  },
  {
    "id": "left",
    "d": "M 49.7 50.2 C 44.2 41.1 39.0 35.2 32.0 33.5 C 24.9 31.4 17.1 34.2 12.1 38.7 Q 10.5 40.1 11.7 43.3 C 14.5 51.2 21.2 57.6 28.4 57.9 C 36.6 58.3 43.9 54.2 49.7 50.2 Z",
    "g": [
      17,
      40,
      50,
      50
    ],
    "st": [
      [
        0,
        "#faf6ed"
      ],
      [
        0.68,
        "#f9f4e9"
      ],
      [
        1,
        "#e7d9bc"
      ]
    ]
  },
  {
    "id": "top",
    "d": "M 49.8 50.4 C 40.7 46.0 36.4 39.2 37.1 29.0 C 37.7 22.2 42.5 15.8 48.2 12.3 Q 49.8 11.1 51.5 12.3 C 58.0 16.9 62.6 23.3 62.4 30.7 C 62.2 39.3 57.0 46.0 49.8 50.4 Z",
    "g": [
      49,
      15,
      49.8,
      50.4
    ],
    "st": [
      [
        0,
        "#faf6ed"
      ],
      [
        0.69,
        "#f9f5eb"
      ],
      [
        1,
        "#e8dcc0"
      ]
    ]
  },
  {
    "id": "right",
    "d": "M 49.8 50.2 C 56.0 39.0 63.5 33.3 71.5 33.0 C 78.0 32.7 83.4 35.7 87.4 39.0 Q 88.9 40.2 87.7 43.5 C 84.7 51.8 78.1 57.7 71.7 57.9 C 64.0 58.2 55.6 54.5 49.8 50.2 Z",
    "g": [
      82,
      39,
      50,
      50
    ],
    "st": [
      [
        0,
        "#faf6ed"
      ],
      [
        0.62,
        "#f9f4e9"
      ],
      [
        1,
        "#e8dcc2"
      ]
    ]
  }
];
function flatten(d){
 const a=d.match(/[MCQZ]|-?\d+(?:\.\d+)?/g);let i=0,x=0,y=0,out=[];
 while(i<a.length){const cmd=a[i++];if(cmd==="M"){x=+a[i++];y=+a[i++];out.push([x,y]);}
 else if(cmd==="C"){const x1=+a[i++],y1=+a[i++],x2=+a[i++],y2=+a[i++],x3=+a[i++],y3=+a[i++];for(let j=1;j<=20;j++){let t=j/20,u=1-t;out.push([u*u*u*x+3*u*u*t*x1+3*u*t*t*x2+t*t*t*x3,u*u*u*y+3*u*u*t*y1+3*u*t*t*y2+t*t*t*y3]);}x=x3;y=y3;}
 else if(cmd==="Q"){const x1=+a[i++],y1=+a[i++],x2=+a[i++],y2=+a[i++];for(let j=1;j<=12;j++){let t=j/12,u=1-t;out.push([u*u*x+2*u*t*x1+t*t*x2,u*u*y+2*u*t*y1+t*t*y2]);}x=x2;y=y2;}
 else if(cmd!=="Z")throw Error("Invalid path");}return out;
}

function rgb(h){return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];}

function mix(a,b,t){return a.map((v,i)=>v+(b[i]-v)*t)}

function color(g,st,x,y){const [x1,y1,x2,y2]=g,dx=x2-x1,dy=y2-y1;const t=Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy)));let j=1;while(j<st.length-1&&st[j][0]<t)j++;return mix(st[j-1][1],st[j][1],(t-st[j-1][0])/(st[j][0]-st[j-1][0]));}

function render(size,art){
 const ss=size<=64?4:2,N=size*ss,buf=new Uint8Array(N*N*4);
 const bg1=rgb("#03431e"),bg2=rgb("#023b19");
 for(let yy=0;yy<N;yy++)for(let xx=0;xx<N;xx++){const v=Math.min(1,Math.hypot((xx+.5)/N-.5,(yy+.5)/N-.5)*1.4),c=mix(bg1,bg2,v);let o=(yy*N+xx)*4;for(let k=0;k<3;k++)buf[o+k]=Math.round(c[k]);buf[o+3]=255;}
 for(const a of art){const p=flatten(a.d),st=a.st.map(([v,h])=>[v,rgb(h)]);let ymin=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1]))*N/100)),ymax=Math.min(N-1,Math.ceil(Math.max(...p.map(v=>v[1]))*N/100));
 for(let yy=ymin;yy<=ymax;yy++){let y=(yy+.5)*100/N,xs=[];for(let i=0,j=p.length-1;i<p.length;j=i++){const [x1,y1]=p[j],[x2,y2]=p[i];if((y1>y)!==(y2>y))xs.push(x1+(y-y1)*(x2-x1)/(y2-y1));}xs.sort((a,b)=>a-b);for(let i=0;i+1<xs.length;i+=2){const x0=Math.max(0,Math.ceil(xs[i]*N/100-.5)),x1=Math.min(N-1,Math.floor(xs[i+1]*N/100-.5));for(let xx=x0;xx<=x1;xx++){const c=color(a.g,st,(xx+.5)*100/N,y),o=(yy*N+xx)*4;for(let k=0;k<3;k++)buf[o+k]=Math.round(c[k]);}}}}
 const st=[[0,rgb("#ffcc4e")],[1,rgb("#e7a008")]];
 for(let yy=Math.floor(44*N/100);yy<Math.ceil(56*N/100);yy++)for(let xx=Math.floor(44*N/100);xx<Math.ceil(56*N/100);xx++){const x=(xx+.5)*100/N,y=(yy+.5)*100/N;if(Math.hypot(x-49.8,y-50.6)<=4.9){const c=color([46,47,53,54],st,x,y),o=(yy*N+xx)*4;for(let k=0;k<3;k++)buf[o+k]=Math.round(c[k]);}}
 const raw=new Uint8Array(size*(size*4+1));for(let y=0;y<size;y++)for(let x=0;x<size;x++){let sum=[0,0,0,0];for(let j=0;j<ss;j++)for(let i=0;i<ss;i++){let o=((y*ss+j)*N+x*ss+i)*4;for(let k=0;k<4;k++)sum[k]+=buf[o+k];}let o=y*(size*4+1)+1+x*4;for(let k=0;k<4;k++)raw[o+k]=Math.round(sum[k]/(ss*ss));}return raw;
}

function concat(arr){let n=arr.reduce((s,x)=>s+x.length,0),out=new Uint8Array(n),p=0;for(const a of arr){out.set(a,p);p+=a.length;}return out}

function u32(n){return Uint8Array.of((n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255)}

function crc32(a){let c=0xffffffff;for(let i=0;i<a.length;i++){c^=a[i];for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0}

function pngChunk(type,data){const t=Uint8Array.from([...type].map(c=>c.charCodeAt(0)));return concat([u32(data.length),t,data,u32(crc32(concat([t,data])))])}

function zlibStore(data){const parts=[Uint8Array.of(0x78,0x01)];let a=1,b=0;for(let i=0;i<data.length;i++){a=(a+data[i])%65521;b=(b+a)%65521;}for(let p=0;p<data.length;p+=65535){const len=Math.min(65535,data.length-p),inv=(~len)&65535;parts.push(Uint8Array.of(p+len===data.length?1:0,len&255,len>>>8,inv&255,inv>>>8),data.subarray(p,p+len));}parts.push(u32((b<<16)|a));return concat(parts)}

function png(size,art){return concat([Uint8Array.of(137,80,78,71,13,10,26,10),pngChunk("IHDR",concat([u32(size),u32(size),Uint8Array.of(8,6,0,0,0)])),pngChunk("IDAT",zlibStore(render(size,art))),pngChunk("IEND",new Uint8Array(0))])}

function ico(sizes,images){const h=new Uint8Array(6+16*sizes.length),v=new DataView(h.buffer);v.setUint16(2,1,true);v.setUint16(4,sizes.length,true);let off=h.length;for(let i=0;i<sizes.length;i++){const p=6+i*16;h[p]=sizes[i]===256?0:sizes[i];h[p+1]=h[p];v.setUint16(p+4,1,true);v.setUint16(p+6,32,true);v.setUint32(p+8,images[i].length,true);v.setUint32(p+12,off,true);off+=images[i].length;}return concat([h,...images])}

function svg(art){const defs=art.map(a=>'<linearGradient id="'+a.id+'" gradientUnits="userSpaceOnUse" x1="'+a.g[0]+'" y1="'+a.g[1]+'" x2="'+a.g[2]+'" y2="'+a.g[3]+'">'+a.st.map(([v,h])=>'<stop offset="'+v+'" stop-color="'+h+'"/>').join('')+'</linearGradient>').join('');return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Jasmim do CelGrade LM"><defs><radialGradient id="bg" r="71%"><stop stop-color="#03431e"/><stop offset="1" stop-color="#023b19"/></radialGradient>'+defs+'<linearGradient id="center" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffcc4e"/><stop offset="1" stop-color="#e7a008"/></linearGradient></defs><rect width="100" height="100" fill="url(#bg)"/>'+art.map(a=>'<path d="'+a.d+'" fill="url(#'+a.id+')"/>').join('')+'<circle cx="49.8" cy="50.6" r="4.9" fill="url(#center)"/></svg>\n'}
const sizes=[16,32,48,64,128,256],images=sizes.map(s=>png(s,art));
fs.mkdirSync(path.join(__dirname,'../build'),{recursive:true});
fs.writeFileSync(path.join(__dirname,'../build/icon.ico'),ico(sizes,images));
fs.writeFileSync(path.join(__dirname,'../web/app-icon.svg'),svg(art));
console.log('Ícone Windows gerado: '+sizes.join(', ')+' px.');
