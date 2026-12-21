// Finish 3, part ד: no `as any` and no @ts-ignore / @ts-nocheck / @ts-expect-error in the Edge functions, src (outside the vendored
// backend) and e2e. A caught database error is read through a narrow type ({code?:unknown}), not by switching types off.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
const walk=(d,out=[])=>{for(const n of readdirSync(d)){const p=path.join(d,n);if(statSync(p).isDirectory()){if(!['node_modules','vendor'].includes(n))walk(p,out);}else if(/\.(ts|tsx)$/.test(n)&&!n.endsWith('.d.ts'))out.push(p);}return out;};
test('no type escape hatches in Edge functions, src and e2e',()=>{
 const bad=[];
 for(const dir of ['backend/unified/supabase/functions','src','e2e'])
  for(const f of walk(path.join(ROOT,dir)))
   readFileSync(f,'utf8').split('\n').forEach((l,i)=>{if(/\bas any\b|@ts-ignore|@ts-nocheck|@ts-expect-error/.test(l))bad.push(`${path.relative(ROOT,f)}:${i+1}`);});
 assert.deepEqual(bad,[]);
});
