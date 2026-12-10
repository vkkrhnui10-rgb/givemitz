// R23: offline diagnostic. Inputs are normalized, separately obtained snapshots.
// No network, no mutation, no receipt acceptance or refund decisions.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ident=/^[A-Za-z0-9_-]{1,100}$/;
const amount=x=>Number.isSafeInteger(x)&&x>=100&&x<=10000000;
const states={PENDING:'PENDING',VERIFIED:'PAID',CANCELLED:'CANCELLED',REFUNDED:'REFUNDED'};
function object(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function envelope(x){if(!object(x)||x.environment!=='sandbox'||typeof x.as_of!=='string'||!Number.isFinite(Date.parse(x.as_of))||!Array.isArray(x.rows)||x.rows.length>10000)throw Error('INVALID_SNAPSHOT');return x.rows;}
function normalize(x,provider){
 if(!object(x)||typeof x.order_id!=='string'||!uuid.test(x.order_id)||!amount(x.amount_agorot)||x.currency!=='ILS')throw Error('INVALID_ORDER');
 if(x.link_id!==null&&(typeof x.link_id!=='string'||!ident.test(x.link_id)))throw Error('INVALID_LINK');
 if(x.transaction_id!==null&&(typeof x.transaction_id!=='string'||!ident.test(x.transaction_id)))throw Error('INVALID_TRANSACTION');
 if(provider){if(!Object.values(states).includes(x.state)||!x.link_id||(['PAID','REFUNDED'].includes(x.state)&&!x.transaction_id))throw Error('INVALID_PROVIDER_ROW');}
 else if(!Object.hasOwn(states,x.state)||typeof x.activated!=='boolean'||(['VERIFIED','REFUNDED'].includes(x.state)&&(!x.link_id||!x.transaction_id)))throw Error('INVALID_INTERNAL_ROW');
 return {order_id:x.order_id.toLowerCase(),state:x.state,amount_agorot:x.amount_agorot,link_id:x.link_id,transaction_id:x.transaction_id,...(!provider?{activated:x.activated}:{})};
}
export function reconcileSandbox(internal,external){
 const issues=[];const add=(order_id,code,source)=>issues.push({order_id,code,source});
 function collect(doc,provider){const source=provider?'provider':'internal',orders=new Map(),links=new Map(),transactions=new Map();for(const row of envelope(doc)){const r=normalize(row,provider);if(orders.has(r.order_id))add(r.order_id,'DUPLICATE_ORDER',source);else orders.set(r.order_id,r);
 for(const [v,map,code] of [[r.link_id,links,'DUPLICATE_LINK'],[r.transaction_id,transactions,'DUPLICATE_TRANSACTION']]){if(v===null)continue;if(map.has(v)&&map.get(v)!==r.order_id){add(r.order_id,code,source);add(map.get(v),code,source);}else map.set(v,r.order_id);}}
 return orders;}
 const a=collect(internal,false),b=collect(external,true);
 for(const [id,r] of a){const x=b.get(id);
 if(r.state==='VERIFIED'&&!r.activated)add(id,'VERIFIED_UNAPPLIED','internal');
 if(r.activated&&r.state!=='VERIFIED')add(id,'ACTIVATION_REQUIRES_REVIEW','internal');
 if(!x){add(id,'NOT_IN_PROVIDER_INPUT','comparison');continue;}
 if(r.amount_agorot!==x.amount_agorot)add(id,'AMOUNT_MISMATCH','comparison');
 if(r.link_id!==x.link_id)add(id,'LINK_MISMATCH','comparison');
 if(r.transaction_id!==x.transaction_id)add(id,'TRANSACTION_MISMATCH','comparison');
 if(states[r.state]!==x.state)add(id,'STATE_MISMATCH','comparison');

 }
 for(const id of b.keys())if(!a.has(id))add(id,'NOT_IN_INTERNAL_INPUT','comparison');
 const distinct=[...new Map(issues.map(x=>[JSON.stringify(x),x])).values()].sort((x,y)=>x.order_id.localeCompare(y.order_id)||x.code.localeCompare(y.code)||x.source.localeCompare(y.source));
 const affected=new Set(distinct.map(x=>x.order_id));
 return {environment:'sandbox',internal_as_of:internal.as_of,provider_as_of:external.as_of,internal_orders:a.size,provider_orders:b.size,matched_without_findings:[...a.keys()].filter(id=>b.has(id)&&!affected.has(id)).length,issues:distinct,complete_provider_coverage_proven:false,action:'manual_review_only'};
}
