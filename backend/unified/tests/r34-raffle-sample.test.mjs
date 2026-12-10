import test from 'node:test';
import assert from 'node:assert/strict';
import {validRaffleSample} from '../supabase/functions/_shared/raffle-sample.mjs';
const sample=(eligible_tickets,selected_index,entropy_hex)=>({eligible_tickets,selected_index,entropy_hex});
test('shared receipt validator rejects biased final 64-bit remainder and wrong index',()=>{
 assert.equal(validRaffleSample(sample(3,2,'fffffffffffffffe')),true);
 assert.equal(validRaffleSample(sample(3,0,'ffffffffffffffff')),false);
 assert.equal(validRaffleSample(sample(3,0,'fffffffffffffffe')),false);
 assert.equal(validRaffleSample(sample(1,0,'ffffffffffffffff')),true);
 assert.equal(validRaffleSample(sample(2,1,'ffffffffffffffff')),true);
});
test('shared receipt validator enforces count, index and fixed-width entropy shape',()=>{
 assert.equal(validRaffleSample(sample(500000,0,'0000000000000000')),true);
 for(const x of [null,undefined,{},sample(0,0,'0000000000000000'),sample(500001,0,'0000000000000000'),sample(3,3,'0000000000000000'),sample(3,-1,'0000000000000000'),sample(3,0,'0000'),sample(3,0,'ZZZZZZZZZZZZZZZZ')]) assert.equal(validRaffleSample(x),false);
});
