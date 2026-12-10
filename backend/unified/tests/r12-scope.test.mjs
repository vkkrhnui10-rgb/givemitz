import {test} from 'node:test';import assert from 'node:assert/strict';
import {packReports,createReportBatchClient} from '../integration/report-batch-client.mjs';
const id=n=>`abcdef00-0000-4000-8000-${String(n).padStart(12,'0')}`;
const r=(n,extra={})=>({campaign_id:id(1),run_id:id(2),profile_id:id(3),mission_id:id(4),client_request_id:id(n+10),device_token:'a'.repeat(64),quantity:1,answers:{},...extra});
test('case-distinct credential bytes never share a batch',()=>assert.throws(()=>packReports([r(1),r(2,{device_token:'A'.repeat(64)})]),/INVALID_REPORT/));
test('changed credential case requires a new queue instance',async()=>{let calls=0;const q=createReportBatchClient({transport:async p=>{calls++;return {status:200,data:{results:p.reports.map(x=>({client_request_id:x.client_request_id,status:'accepted',submission_id:id(99)}))}}}});await q.submit([r(1)]);await assert.rejects(q.submit([r(2,{device_token:'A'.repeat(64)})]),/REPORT_SCOPE_CHANGED/);assert.equal(calls,1)});
test('UUID case alone does not split participant scope',()=>assert.equal(packReports([r(1),r(2,{campaign_id:id(1).toUpperCase(),run_id:id(2).toUpperCase(),profile_id:id(3).toUpperCase()})]).length,1));
