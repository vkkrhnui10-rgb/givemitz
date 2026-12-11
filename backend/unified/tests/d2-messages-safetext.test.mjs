// D2: messages.mjs must hold no \u escapes so the deployed copy is byte-exact,
// and the sanitiser must still strip control, bidi and markup characters.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const files=['campaign-workspace','givemitz-mcp'].map(f=>new URL(`../supabase/functions/${f}/messages.mjs`,import.meta.url));
test('messages.mjs files are plain ASCII with no \\u escapes',()=>{
  for(const f of files){const t=readFileSync(f,'utf8');
    assert.equal(/\\u[0-9a-fA-F]{4}/.test(t),false,String(f));
    assert.equal(/[‪-‮⁦-⁩\u0000-\u0008]/.test(t),false,String(f));}
});
test('safeText still strips control, bidi and markup characters',()=>{
  for(const f of files){const src=readFileSync(f,'utf8');
    const m=src.match(/const unsafeChar=[^\n]*\nconst safeText=[^\n]*/);assert.ok(m,String(f));
    const safeText=new Function(m[0]+';return safeText;')();
    const bad='a‮b⁦c\u0000d\u007fe*f_g~h`i<j>k\tl';
    assert.equal(safeText(bad),'a b c d e f g h i j k l');
    assert.equal(safeText('  שלום   עולם '),'שלום עולם');
    assert.equal(safeText('x'.repeat(200)).length,100);
    assert.equal(safeText(null),'');}
});
