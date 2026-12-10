#!/usr/bin/env python3
"""Run only the R37 rolled-back fixture on an empty disposable local PG17 DB."""
import argparse,json,re,subprocess,sys
from pathlib import Path
from r12_pg17_acceptance import DB,check,pg_env
from r34_verify_release import verify,ROOT

def run(a):
    check(a.confirm_disposable_local,'Explicit disposable local DB confirmation required')
    check(re.fullmatch(r'givemitz_r37_qa(?:_[a-z0-9]{1,20})?',a.database),'Refusing non-disposable database name')
    check(1<=a.port<=65535 and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{0,62}',a.user),'Invalid local connection options')
    verify();db=DB(a);version=db.preflight()
    exists,_=db.query("SELECT to_jsonb(to_regprocedure('public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])') IS NOT NULL);")
    check(exists is True,'R37 candidate schema missing')
    fixture=ROOT/'unified/tests/r37_raffle_eligibility_pg17.sql'
    p=subprocess.run(db.cmd,input=fixture.read_text(),text=True,capture_output=True,env=pg_env(),timeout=90)
    check(p.returncode==0 and p.stdout.strip()=='R37_RAFFLE_ELIGIBILITY_PG17_PASS','Rolled-back SQL fixture failed; inspect local DB privately')
    db.preflight()
    return {'status':'PASS_FIXTURE_ONLY','pg_version_num':version,'fixture_rolled_back':True,'concurrency_and_runtime_not_accepted':True,'commercial_release':'NO_GO'}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--database',required=True);p.add_argument('--port',required=True,type=int);p.add_argument('--user',default='postgres');p.add_argument('--confirm-disposable-local',action='store_true');p.add_argument('--output',type=Path,default=Path('r37_raffle_eligibility_result.json'));a=p.parse_args()
    try: result=run(a);code=0
    except Exception as e: result={'status':'NOT_PASS','error':str(e)[:300],'commercial_release':'NO_GO'};code=2
    a.output.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(json.dumps(result));return code
if __name__=='__main__':sys.exit(main())
