// Part 13 (quality of the tests): each case kills a mutant that survived Stryker on the raffle receipt validators.
// A surviving mutant here means a changed rule that would let a forged or inconsistent draw receipt through, so the owner
// could be shown a winner the database never drew (or a ticket wallet with wrong sums). Validators are not edited here.
import test from 'node:test';import assert from 'node:assert/strict';
import {validRaffleSample} from '../supabase/functions/_shared/raffle-sample.mjs';
import {raffleAwards,rafflePrize,raffleUUID} from '../supabase/functions/_shared/raffle-awards.mjs';
import {finalTicketEntries} from '../supabase/functions/_shared/final-ticket-wallet.mjs';
import {dailySchedule,dailyApproval,dailyReceipt} from '../supabase/functions/campaign-workspace/daily-raffle.mjs';
import {finalApproval,finalInput,finalPrizes,finalStatus} from '../supabase/functions/campaign-workspace/final-raffle.mjs';
import {bonusConfig,bonusWindows} from '../supabase/functions/_shared/bonus-windows.mjs';

const id=n=>`abcdef13-0000-4000-8000-${String(n).padStart(12,'0')}`;
const BAD=/INVALID_RAFFLE_RECEIPT/;
const won=(prize,claim,tickets,index=0,hex='0000000000000000')=>({prize,state:'AWARDED',winning_claim_id:claim,winner_alias:'QA',eligible_tickets:tickets,selected_index:index,entropy_hex:hex});

test('sample: the entropy is exactly 16 hex characters, nothing more and not a number',()=>{
 assert.equal(validRaffleSample({eligible_tickets:3,selected_index:1,entropy_hex:'0000000000000001'}),true);
 assert.equal(validRaffleSample({eligible_tickets:3,selected_index:1,entropy_hex:'00000000000000001'}),false);
 assert.equal(validRaffleSample({eligible_tickets:3,selected_index:1,entropy_hex:'10000000000000001'}),false);
 // 1111111111111111 read as hex is 0x1111111111111111, which is 1 mod 3: only the type check refuses it
 assert.equal(validRaffleSample({eligible_tickets:3,selected_index:Number(0x1111111111111111n%3n),entropy_hex:'1111111111111111'}),true);
 assert.equal(validRaffleSample({eligible_tickets:3,selected_index:Number(0x1111111111111111n%3n),entropy_hex:1111111111111111}),false);
});

test('awards: count bounds, prize text, and a state other than AWARDED/UNAWARDED',()=>{
 const a=won('ספר תהילים',id(1),1);
 assert.throws(()=>raffleAwards([]),BAD);
 assert.deepEqual(raffleAwards([a]).length,1);
 const five=[5,4,3,2,1].map((t,i)=>won(`פרס ${i}`,id(10+i),t));
 assert.equal(raffleAwards(five).length,5);
 assert.throws(()=>raffleAwards([...[6,5,4,3,2,1].map((t,i)=>won(`פרס ${i}`,id(20+i),t))]),BAD);
 assert.throws(()=>raffleAwards([{...a,prize:'x|y'}]),BAD);
 assert.throws(()=>raffleAwards([{...a,state:'WON'}]),BAD);
 assert.equal(rafflePrize('abc'),true);assert.equal(rafflePrize('ab'),false);assert.equal(rafflePrize('a'.repeat(100)),true);assert.equal(rafflePrize('a'.repeat(101)),false);
 assert.equal(raffleUUID('z'+id(1)),false);assert.equal(raffleUUID(id(1)+'0'),false);
 assert.throws(()=>raffleAwards([{...a,winning_claim_id:'z'+id(1)}]),BAD);
});

test('awards: the winner alias may be null or up to 50 characters, never another type',()=>{
 const a=won('ספר תהילים',id(1),1);
 assert.equal(raffleAwards([{...a,winner_alias:null}])[0].winner_alias,null);
 assert.equal(raffleAwards([{...a,winner_alias:'א'.repeat(50)}])[0].winner_alias.length,50);
 for(const winner_alias of ['א'.repeat(51),5,{},undefined])assert.throws(()=>raffleAwards([{...a,winner_alias}]),BAD);
});

test('daily pool: after a winner exactly one ticket leaves (one ticket per person), never zero and never two',()=>{
 assert.equal(raffleAwards([won('פרס א',id(1),3),won('פרס ב',id(2),2)]).length,2);
 assert.throws(()=>raffleAwards([won('פרס א',id(1),3),won('פרס ב',id(2),3)]),BAD);
 assert.throws(()=>raffleAwards([won('פרס א',id(1),3),won('פרס ב',id(2),1)]),BAD);
 // nobody left only when the last ticket was drawn
 assert.equal(raffleAwards([won('פרס א',id(1),1),{prize:'פרס ב',state:'UNAWARDED'}])[1].state,'UNAWARDED');
 assert.throws(()=>raffleAwards([won('פרס א',id(1),2),{prize:'פרס ב',state:'UNAWARDED'}]),BAD);
});

test('an unawarded prize carries no winner of any kind',()=>{
 const a=won('פרס א',id(1),1);
 for(const extra of [{winning_claim_id:id(2)},{winning_reward_id:id(2)},{winning_reward_ordinal:0}])
  assert.throws(()=>raffleAwards([a,{prize:'פרס ב',state:'UNAWARDED',...extra}]),BAD);
});

test('final pool: task and bonus tickets are separate entries, an entry has one kind, and the ordinal stays inside the pick',()=>{
 const opts={onePerProfile:false,max:50};
 const task=(prize,reward,tickets,ordinal,index=0,hex='0000000000000000')=>({prize,state:'AWARDED',winning_reward_id:reward,winning_reward_ordinal:ordinal,winner_alias:'QA',eligible_tickets:tickets,selected_index:index,entropy_hex:hex});
 // the same uuid may be a task reward and a bonus claim: two different tickets, two different pools
 assert.equal(raffleAwards([task('פרס א',id(1),5,0),won('פרס ב',id(1),3)],opts).length,2);
 assert.throws(()=>raffleAwards([won('פרס א',id(1),5),won('פרס ב',id(1),3)],opts),BAD);
 assert.throws(()=>raffleAwards([task('פרס א',id(1),5,0),task('פרס ב',id(1),3,0)],opts),BAD);
 // one award, two kinds of winner: refused whichever field comes first
 assert.throws(()=>raffleAwards([{...won('פרס א',id(1),5),winning_reward_ordinal:0}],opts),BAD);
 assert.throws(()=>raffleAwards([{...won('פרס א',id(1),5),winning_reward_id:id(2)}],opts),BAD);
 // ordinal 0 and ordinal == selected index are inside the pick; one past it is not
 assert.equal(raffleAwards([task('פרס א',id(1),5,0,3,'0000000000000003')],opts)[0].winning_reward_ordinal,0);
 assert.equal(raffleAwards([task('פרס א',id(1),5,3,3,'0000000000000003')],opts)[0].winning_reward_ordinal,3);
 assert.throws(()=>raffleAwards([task('פרס א',id(1),5,4,3,'0000000000000003')],opts),BAD);
 // in the final the pool must shrink after each winner (all the winner's tickets leave), by any amount
 assert.equal(raffleAwards([won('פרס א',id(1),7),won('פרס ב',id(2),2)],opts).length,2);
 assert.throws(()=>raffleAwards([won('פרס א',id(1),7),won('פרס ב',id(2),7)],opts),BAD);
});

test('final ticket wallet: each consistency rule refuses on its own',()=>{
 const W=/INVALID_FINAL_TICKET_WALLET/;
 const wallet=(fe,issued_tickets=fe.bonus)=>({issued_tickets,final_entries:{state:'NOT_DRAWN',...fe}});
 const ok=(earned,bonus)=>{const issued=String(BigInt(earned)+BigInt(bonus));return {earned,bonus,issued,remaining:issued};};
 assert.equal(finalTicketEntries(wallet(ok('5',0))).final_entries.issued,'5');
 assert.equal(finalTicketEntries(wallet(ok('5',365))).final_entries.bonus,365);
 assert.equal(finalTicketEntries(wallet({...ok('5',2),state:'AWAITING_DRAW'})).final_entries.state,'AWAITING_DRAW');
 assert.throws(()=>finalTicketEntries(wallet(ok('5',366))),W);
 assert.throws(()=>finalTicketEntries(wallet({earned:'6',bonus:-1,issued:'5',remaining:'5'})),W);
 assert.throws(()=>finalTicketEntries(wallet(ok('5',3),2)),W); // bonus differs from the tickets the person was given
 assert.throws(()=>finalTicketEntries(wallet({earned:'5',bonus:2,issued:'8',remaining:'8'})),W); // 5 + 2 is not 8
 assert.throws(()=>finalTicketEntries(wallet({...ok('5',2),earned:5})),W); // a number, not an exact decimal string
 assert.throws(()=>finalTicketEntries(wallet({earned:'05',bonus:2,issued:'7',remaining:'7'})),W);
 assert.throws(()=>finalTicketEntries(wallet({earned:'5 ',bonus:2,issued:'7',remaining:'7'})),W);
});

test('daily receipt and approval are bound to this campaign, run, day and request, and to the exact approved plan',()=>{
 const c=id(31),r=id(32),q=id(33),day='2027-01-03',D=/INVALID_DAILY_RAFFLE/;
 const receipt={campaign_id:c,run_id:r,day,request_id:q,awards:[won('פרס א',id(1),1)],already_drawn:false};
 assert.equal(dailyReceipt(receipt,c,r,day,q).day,day);
 for(const k of ['campaign_id','run_id','request_id'])assert.throws(()=>dailyReceipt({...receipt,[k]:id(99)},c,r,day,q),D);
 assert.throws(()=>dailyReceipt({...receipt,day:'2027-01-04'},c,r,day,q),D);
 assert.throws(()=>dailyReceipt({...receipt,already_drawn:'no'},c,r,day,q),D);
 const schedule={'2027-01-04':['פרס ב'],[day]:['פרס א']};
 assert.deepEqual(Object.keys(dailySchedule(schedule)),[day,'2027-01-04']);
 assert.throws(()=>dailySchedule({[day]:[]}),D);
 assert.throws(()=>dailySchedule({[day]:['פרס א','x|y']}),D);
 assert.equal(Object.keys(dailySchedule(Object.fromEntries(Array.from({length:31},(_,i)=>[`2027-01-${String(i+1).padStart(2,'0')}`,['פרס']])))).length,31);
 assert.throws(()=>dailySchedule(Object.fromEntries(Array.from({length:32},(_,i)=>[`2027-${i<31?'01':'02'}-${String(i<31?i+1:1).padStart(2,'0')}`,['פרס']]))),D);
 assert.equal(dailySchedule({[day]:['פ1ר','פ2ר','פ3ר','פ4ר','פ5ר']})[day].length,5);
 for(const d of ['x2027-01-03','2027-01-033','0000-01-01'])assert.throws(()=>dailySchedule({[d]:['פרס']}),D);
 const approval={campaign_id:c,schedule,approved:true};
 assert.deepEqual(dailyApproval(approval,c,schedule),{campaign_id:c,schedule:dailySchedule(schedule),approved:true});
 assert.throws(()=>dailyApproval({...approval,approved:'yes'},c,schedule),D);
 assert.throws(()=>dailyApproval({...approval,campaign_id:id(99)},c,schedule),D);
 assert.throws(()=>dailyApproval({...approval,schedule:{[day]:['פרס אחר']}},c,schedule),D);
});

test('final approval and status are bound to the approved terms and stay consistent',()=>{
 const c=id(41),r=id(42),q=id(43),F=/INVALID_FINAL_RAFFLE/,h='a'.repeat(64),prizes=['אופניים','קסדה'];
 const approval={campaign_id:c,prizes,terms_sha256:h,approved:true};
 assert.deepEqual(finalApproval(approval,c,prizes,h),approval);
 for(const bad of [{approved:'yes'},{campaign_id:id(99)},{terms_sha256:'b'.repeat(64)}])assert.throws(()=>finalApproval({...approval,...bad},c,prizes,h),F);
 assert.throws(()=>finalApproval({...approval,terms_sha256:'A'.repeat(64)},c,prizes,'A'.repeat(64)),F);
 assert.throws(()=>finalApproval({...approval,terms_sha256:h+'0'},c,prizes,h+'0'),F);
 assert.throws(()=>finalApproval({...approval,terms_sha256:'0'+h},c,prizes,'0'+h),F);
 const terms='ההגרלה בין כל המשתתפים בקמפיין, בלי תשלום.\nFINAL: '+prizes.join(' | ');
 assert.equal(finalInput(prizes,'  '+terms+'  ').terms_text,terms);
 assert.throws(()=>finalInput(prizes,'קצר\nFINAL: '+prizes.join(' | ')),F);
 assert.throws(()=>finalInput(['אופניים'],terms),F);
 assert.throws(()=>finalInput(Array.from({length:51},(_,i)=>`פרס ${i}`),terms),F);
 // the final prize list on its own: 2 to 50 valid prizes
 const many=n=>Array.from({length:n},(_,i)=>`פרס ${i}`);
 assert.equal(finalPrizes(many(2)).length,2);assert.equal(finalPrizes(many(50)).length,50);
 for(const bad of [[],many(1),many(51),['אופניים','x|y'],'אופניים'])assert.throws(()=>finalPrizes(bad),F);
 assert.equal(finalInput(['אופניים','קסדה'],'ההגרלה בין כל המשתתפים בקמפיין, בלי תשלום.\nFINAL: אופניים | קסדה').prizes.length,2);
 assert.throws(()=>finalInput(['אופניים'],'ההגרלה בין כל המשתתפים בקמפיין, בלי תשלום.\nFINAL: אופניים'),F);
 const status={campaign_id:c,run_id:r,prizes,terms_sha256:h,closed:false,result:null};
 assert.equal(finalStatus(status,c,r).closed,false);
 for(const bad of [{campaign_id:id(99)},{run_id:id(99)},{closed:'no'},{terms_sha256:null},{prizes:null},{prizes:null,result:{request_id:q,awards:[]}},{result:{request_id:'x',awards:[]}}])assert.throws(()=>finalStatus({...status,...bad},c,r),F);
 assert.deepEqual(finalStatus({...status,prizes:null,terms_sha256:null},c,r).prizes,null);
});

test('bonus windows: a 24-hour window is allowed, longer is not; the server must say double, nothing else',()=>{
 const B=/INVALID_BONUS_WINDOWS/;
 const w=(s,e)=>({starts_at:s,ends_at:e});
 assert.equal(bonusWindows([w('2027-01-03T00:00:00.000Z','2027-01-04T00:00:00.000Z')]).length,1);
 assert.throws(()=>bonusWindows([w('2027-01-03T00:00:00.000Z','2027-01-04T00:00:00.001Z')]),B);
 assert.equal(bonusWindows(Array.from({length:5},(_,i)=>w(`2027-01-0${i+1}T00:00:00.000Z`,`2027-01-0${i+1}T01:00:00.000Z`))).length,5);
 assert.throws(()=>bonusWindows(Array.from({length:6},(_,i)=>w(`2027-01-0${i+1}T00:00:00.000Z`,`2027-01-0${i+1}T01:00:00.000Z`))),B);
 for(const s of ['x2027-01-03T00:00:00.000Z','2027-01-03T00:00:00.000Zx'])assert.throws(()=>bonusWindows([w(s,'2027-01-03T01:00:00.000Z')]),B);
 const cfg={campaign_id:'c1',editable:true,version:0,multiplier:2,windows:[]};
 assert.equal(bonusConfig(cfg,'c1').multiplier,2);
 for(const bad of [{multiplier:3},{multiplier:'2'},{editable:'yes'},{version:-1},{version:2147483647},{campaign_id:'c2'}])assert.throws(()=>bonusConfig({...cfg,...bad},'c1'),B);
 assert.equal(bonusConfig({...cfg,version:2147483646},'c1').version,2147483646);
});
