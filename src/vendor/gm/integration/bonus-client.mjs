import {bonusConfig,bonusWrite,bonusState} from '../supabase/functions/_shared/bonus-windows.mjs';
export {bonusState};
export function createBonusClient({campaignId,enabled=false,call}){
 const check=()=>{if(!enabled)throw Error('FEATURE_NOT_ACCEPTED')};
 return Object.freeze({async read(){check();return bonusConfig(await call('bonus-windows-read',{}),campaignId);},async save(input){check();const fields=bonusWrite(input);const out=bonusConfig(await call('bonus-windows-save',fields),campaignId);if(out.version!==fields.version+1||JSON.stringify(out.windows)!==JSON.stringify(fields.windows))throw Error('INVALID_ACK');return out;}});
}
