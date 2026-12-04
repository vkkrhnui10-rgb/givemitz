// Use only records approved by Control. Host licensed WOFF2 at /studio-fonts/.
// No font binaries are distributed by this package.
export const suggestedFamilies=[
 {name:'Gveret Levin',license:'OFL-1.1',use:'כתב יד עברי, כותרת קצרה',source:'https://github.com/google/fonts/tree/main/ofl/gveretlevin'},
 {name:'Suez One',license:'OFL-1.1',use:'כותרות בולטות בסגנון סריפי',source:'https://github.com/google/fonts/tree/main/ofl/suezone'},
 {name:'Noto Sans Hebrew',license:'OFL-1.1',use:'כללי, נקי, בית ספר',source:'https://github.com/google/fonts/tree/main/ofl/notosanshebrew'},
 {name:'Noto Serif Hebrew',license:'OFL-1.1',use:'תורני, יוקרתי',source:'https://github.com/notofonts/hebrew'},
 {name:'Heebo',license:'OFL-1.1',use:'כותרות ומספרים',source:'https://github.com/OdedEzer/heebo'},
 {name:'Secular One',license:'OFL-1.1',use:'מספרים וכותרות גדולות',source:'https://github.com/googlefonts/secular'},
 {name:'Frank Ruhl Libre',license:'OFL-1.1',use:'תורני ומוסדי',source:'https://github.com/google/fonts/tree/main/ofl/frankruhllibre'},
 {name:'Assistant',license:'OFL-1.1',use:'טקסט משני ומסרים נקיים',source:'https://github.com/google/fonts/tree/main/ofl/assistant'}
];
export function validateFontAsset(entry,origin){
 const s=entry?.spec;if(entry?.kind!=='font'||!s||s.redistribution_approved!==true||typeof s.license!=='string'||s.license.length<3||s.license.length>500||!/^([a-f0-9]{64})$/.test(s.sha256)||!(/^[A-Za-z0-9_-]{1,60}$/).test(s.family)||typeof s.path!=='string'||!/^\/studio-fonts\/[A-Za-z0-9_-]{1,100}\.woff2$/.test(s.path))throw Error('Unapproved font');
 const url=new URL(s.path,origin);if(url.origin!==origin||url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Invalid font URL');return {url,sha256:s.sha256,family:`GM-${s.family}-${s.sha256.slice(0,12)}`};
}
export async function loadLicensedFont(entry,origin=location.origin){
 const {url,sha256,family}=validateFontAsset(entry,origin);
 const response=await fetch(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(10000)});if(!response.ok||!response.body)throw Error('Font unavailable');const reader=response.body.getReader();let parts=[],size=0;try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>2000000)throw Error('Font too large');parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length}if(new TextDecoder().decode(bytes.slice(0,4))!=='wOF2')throw Error('Invalid font format');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');if(hash!==sha256)throw Error('Font integrity mismatch');const face=new FontFace(family,bytes);await face.load();document.fonts.add(face);return family;
}
