// Optional final-pool projection; strings preserve exact ledger sums without JS rounding.
const decimal=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,39})$/.test(x);
export function finalTicketEntries(wallet){
 if(!Object.hasOwn(wallet,'final_entries'))return {};
 const x=wallet.final_entries;
 if(!x||typeof x!=='object'||Array.isArray(x)||!decimal(x.earned)||!decimal(x.issued)||!decimal(x.remaining)||!Number.isSafeInteger(x.bonus)||x.bonus<0||x.bonus>365||x.bonus!==wallet.issued_tickets||!['NOT_DRAWN','AWAITING_DRAW','DRAWN','CANCELLED'].includes(x.state)||BigInt(x.earned)+BigInt(x.bonus)!==BigInt(x.issued)||x.remaining!==(['DRAWN','CANCELLED'].includes(x.state)?'0':x.issued))throw Error('INVALID_FINAL_TICKET_WALLET');
 return {final_entries:{earned:x.earned,bonus:x.bonus,issued:x.issued,remaining:x.remaining,state:x.state}};
}
