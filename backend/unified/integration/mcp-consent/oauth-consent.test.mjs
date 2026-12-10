import {test} from 'node:test';import assert from 'node:assert/strict';import {validateClient,checkedRedirect} from './oauth-consent.mjs';
const cb='https://example.invalid/callback';const clients=[{id:'test',name:'Test',callbacks:[cb],scopes:['openid']}];const d={client:{id:'test'},redirect_uri:cb,scope:'openid'};
test('approved exact callback and scope',()=>assert.equal(validateClient(d,clients).callback,cb));
test('unknown client',()=>assert.throws(()=>validateClient({...d,client:{id:'other'}},clients)));
test('wrong callback',()=>assert.throws(()=>validateClient({...d,redirect_uri:cb+'/wrong'},clients)));
test('unexpected scope',()=>assert.throws(()=>validateClient({...d,scope:'openid phone'},clients)));
test('valid redirect',()=>assert.equal(checkedRedirect(cb+'?code=abc&state=xyz',[cb]),cb+'?code=abc&state=xyz'));
test('wrong origin, scheme, path, credentials and arbitrary parameters',()=>{for(const x of ['https://example.invalid.evil.invalid/callback?code=a','http://example.invalid/callback','https://example.invalid/other','https://x@example.invalid/callback',cb+'?next=https://evil.invalid',cb+'?code=a&code=b'])assert.throws(()=>checkedRedirect(x,[cb]));});
