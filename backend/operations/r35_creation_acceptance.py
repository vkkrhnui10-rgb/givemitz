#!/usr/bin/env python3
"""Small local-only PG17 creation/replay/ACL and two-connection race acceptance.
Requires prepared EMPTY disposable DB and all verified source SQL already installed.
Leaves only synthetic fixtures in disposable DB; operator must discard it after run.
No install, deploy, external network, or providers. No cloud or remote DB.
"""
import argparse, concurrent.futures, json, re, subprocess, sys, threading
from pathlib import Path
from r12_pg17_acceptance import DB, check, pg_env, uid, lit, js, digest
from r34_verify_release import verify, ROOT
DB_NAME=re.compile(r'^givemitz_r35_qa(?:_[a-z0-9]{1,20})?$')
DRAFT={'name':'R35 concurrent QA','org_kind':'community','competition':'none','duration_hours':72,'start_mode':'now','tasks':[{'kind':'custom','title':'QA task','points':1,'repeat':'unlimited'}]}
def validate_target(a):
    check(a.confirm_disposable_local,'Explicit disposable local DB confirmation required')
    check(DB_NAME.fullmatch(a.database),'Refusing non-disposable database name')
    check(1<=a.port<=65535 and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{0,62}',a.user),'Invalid local connection options')

def parallel_replay(db,expr,id_field):
    barrier=threading.Barrier(2)
    def call():
        barrier.wait(timeout=5)
        return db.call(expr,hold=0.15)[0]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        jobs=[pool.submit(call) for _ in range(2)]
        a,b=[job.result(timeout=100) for job in jobs]
    check(a[id_field]==b[id_field] and {a['replayed'],b['replayed']}=={True,False},'Concurrent calls did not return one creation and one replay')
    return a[id_field]

def run(a):
    validate_target(a);verify();db=DB(a);version=db.preflight()
    exists,_=db.query("SELECT to_jsonb(to_regprocedure('public.gm_create_campaign_idempotent(uuid,uuid,jsonb)') IS NOT NULL AND to_regprocedure('public.gm_enroll_idempotent(uuid,uuid,text,uuid,text,text,text)') IS NOT NULL);")
    check(exists is True,'R35 candidate schema missing')
    fixture=ROOT/'unified/tests/r35_creation_idempotency_pg17.sql'
    p=subprocess.run(db.cmd,input=fixture.read_text(),text=True,capture_output=True,env=pg_env(),timeout=90)
    check(p.returncode==0 and p.stdout.strip()=='R35_CREATION_IDEMPOTENCY_PG17_PASS','Rolled-back SQL fixture failed; inspect local DB privately')
    # Verify rollback before committed two-connection race fixtures.
    db.preflight()
    owner=uid();q=uid()
    db.query(f"BEGIN; INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ({lit(owner)},{lit('qa-'+owner+'@example.invalid')},now()); SELECT to_jsonb(true); COMMIT;")
    campaign=parallel_replay(db,f'public.gm_create_campaign_idempotent({lit(owner)}::uuid,{lit(q)}::uuid,{js(DRAFT)})','campaign_id')
    run_id=db.call(f'public.gm_activate_free({lit(owner)}::uuid,{lit(campaign)}::uuid)')[0]['run_id']
    req,credential,recovery=[digest(uid()+uid()) for _ in range(3)]
    profile=parallel_replay(db,f"public.gm_enroll_idempotent({lit(campaign)}::uuid,{lit(run_id)}::uuid,'QA member',NULL,{lit(req)},{lit(credential)},{lit(recovery)})",'profile_id')
    counts,_=db.query("SELECT json_build_object('campaigns',(SELECT count(*) FROM public.campaigns),'missions',(SELECT count(*) FROM public.missions),'profiles',(SELECT count(*) FROM public.participant_profiles),'participations',(SELECT count(*) FROM public.participations),'credentials',(SELECT count(*) FROM public.profile_credentials),'recovery',(SELECT count(*) FROM public.gm_profile_recovery),'creation_receipts',(SELECT count(*) FROM public.gm_campaign_creation_requests),'enrollment_receipts',(SELECT count(*) FROM public.gm_enrollment_requests),'payments',(SELECT count(*) FROM public.payment_orders));")
    check(counts=={'campaigns':1,'missions':1,'profiles':1,'participations':1,'credentials':1,'recovery':1,'creation_receipts':1,'enrollment_receipts':1,'payments':0},'Concurrent persisted row counts differ')
    return {'status':'PASS','pg_version_num':version,'rolled_back_sql_fixture':True,'concurrent_create_two_connections':True,'concurrent_enroll_two_connections':True,'counts':counts,'synthetic_disposable_db_requires_discard':True,'commercial_release':'NO_GO'}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--database',required=True);p.add_argument('--port',type=int,required=True);p.add_argument('--user',default='postgres');p.add_argument('--confirm-disposable-local',action='store_true');p.add_argument('--output',type=Path,default=Path('r35_creation_result.json'));a=p.parse_args()
    try: result=run(a);code=0
    except Exception as e: result={'status':'NOT_PASS','error':str(e)[:300],'commercial_release':'NO_GO'};code=2
    a.output.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(json.dumps(result));return code
if __name__=='__main__':sys.exit(main())
