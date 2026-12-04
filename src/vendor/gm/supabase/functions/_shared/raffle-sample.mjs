// Private receipt validation only. Server-side selection remains in PostgreSQL.
export function validRaffleSample(value){
 if(!value||typeof value!=='object')return false;
 const {eligible_tickets:n,selected_index:i,entropy_hex:hex}=value;
 if(!Number.isSafeInteger(n)||n<1||n>500000||!Number.isSafeInteger(i)||i<0||i>=n||typeof hex!=='string'||!/^[a-f0-9]{16}$/.test(hex))return false;
 const count=BigInt(n),sample=BigInt('0x'+hex),limit=((1n<<64n)/count)*count;
 return sample<limit&&Number(sample%count)===i;
}
