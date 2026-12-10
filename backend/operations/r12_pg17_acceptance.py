#!/usr/bin/env python3
"""Local disposable PG17 concurrency acceptance; no external providers or cloud endpoints."""
import argparse, concurrent.futures as cf, hashlib, json, math, os, re, shutil, subprocess, sys, time, uuid
from pathlib import Path

DB_RE = re.compile(r'^givemitz_r12_qa(?:_[a-z0-9]{1,20})?$')

def check(ok, msg):
    if not ok: raise RuntimeError(msg)

def uid(): return str(uuid.uuid4())
def lit(s): return "'" + str(s).replace("'", "''") + "'"
def js(x): return lit(json.dumps(x, separators=(',', ':'))) + '::jsonb'
def digest(s): return hashlib.sha256(s.encode()).hexdigest()

def validate_target(db, port, workers, campaigns, profiles):
    check(DB_RE.fullmatch(db), 'Refusing non-disposable database name')
    check(1 <= port <= 65535 and 2 <= workers <= 32, 'Invalid port/workers')
    check(2 <= campaigns <= 40 and 4 <= profiles <= 350, 'Invalid fixture size')

def pg_env():
    # Never inherit a remote service/host/URI/options. Local password or .pgpass is allowed.
    env = {k:v for k,v in os.environ.items() if not k.startswith('PG')}
    for k in ('PGPASSWORD','PGPASSFILE'):
        if k in os.environ: env[k]=os.environ[k]
    env.update(PGCONNECT_TIMEOUT='5', PGSSLMODE='disable', PGAPPNAME='givemitz-r12-local-qa',
               PGOPTIONS='-c statement_timeout=60000 -c lock_timeout=15000')
    return env

class DB:
    def __init__(self, a):
        self.db = a.database
        psql = shutil.which('psql')
        check(psql, 'BLOCKED: psql not installed; run on a local disposable PG17 instance')
        self.cmd=[psql,'-X','-w','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',str(a.port),'-U',a.user,'-d',a.database]
    def query(self, sql, timeout=90):
        t=time.monotonic()
        p=subprocess.run(self.cmd,input=sql,text=True,capture_output=True,env=pg_env(),timeout=timeout)
        # Do not echo SQL, credentials, row data, or connection stderr to evidence.
        if p.returncode: raise RuntimeError('psql failed (exit %s); inspect local DB privately' % p.returncode)
        lines=[x for x in p.stdout.splitlines() if x.strip()]
        check(len(lines)==1, 'Unexpected query response count')
        return json.loads(lines[0]), (time.monotonic()-t)*1000
    def preflight(self):
        x,_=self.query("""SELECT json_build_object('db',current_database(),'addr',host(inet_server_addr()),'version',current_setting('server_version_num')::int,'users',(SELECT count(*) FROM auth.users),'campaigns',(SELECT count(*) FROM public.campaigns),'submissions',(SELECT count(*) FROM public.submissions),'cron',(SELECT count(*) FROM cron.job WHERE active),'grant_rpc',to_regprocedure('public.gm_s46_grant(uuid,uuid,uuid,text,integer,text)') IS NOT NULL,'batch_rpc',to_regprocedure('public.gm_submit_batch(jsonb)') IS NOT NULL);""")
        check(x['db']==self.db and x['addr']=='127.0.0.1' and 170000<=x['version']<180000,'Not local PG17 target')
        check(x['users']==x['campaigns']==x['submissions']==x['cron']==0,'Refusing nonempty DB or active Cron')
        check(x['grant_rpc'] and x['batch_rpc'],'Required source schema absent')
        return x['version']
    def call(self, expr, hold=0):
        # Output exactly one JSON value, commit before returning to caller.
        hold_sql=f'DO $$ BEGIN PERFORM pg_sleep({hold}); END $$;' if hold else ''
        return self.query(f'BEGIN; SET LOCAL ROLE service_role; SELECT to_jsonb({expr}); {hold_sql} COMMIT;')


def fixture(db, campaigns, profiles):
    op, ga1, ga2, gb = [uid() for _ in range(4)]
    owners=[uid() for _ in range(campaigns)]
    users=[op,ga1,ga2,gb]+owners
    emails={u:f'r12-{i}@example.invalid' for i,u in enumerate(users)}
    rows=','.join(f'({lit(u)},{lit(emails[u])},now())' for u in users)
    spec={'name':'R12 disposable QA','org_kind':'youth','competition':'group','duration_hours':24,'start_mode':'now','groups':[{'name':'A','color':'sky'},{'name':'B','color':'sun'}],'tasks':[{'kind':'good-deed','title':'QA task','points':30,'repeat':'unlimited','approval':'MANUAL'},{'kind':'custom','title':'QA once','points':10,'repeat':'once','approval':'MANUAL'}]}
    # Use real grant/enrollment/team APIs, not bypassing capacity or authorization by direct inserts.
    sql=f"""BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES {rows};
INSERT INTO public.gm_platform_operators(user_id) VALUES ({lit(op)});
SET LOCAL ROLE service_role;
CREATE TEMP TABLE r12_fixture(row jsonb) ON COMMIT DROP;
DO $fixture$ DECLARE c uuid;r uuid;m uuid;once_m uuid;g1 uuid;g2 uuid;p uuid;h text; rec text; o uuid;i int;j int;actor uuid;grp uuid;invite text;owners uuid[]:=ARRAY[{','.join(lit(x) for x in owners)}]::uuid[];
BEGIN
 FOR i IN 1..{campaigns} LOOP
  o:=owners[i]; c:=public.gm_create_campaign_s39(o,{js(spec)});
  r:=(public.gm_s46_grant({lit(op)}::uuid,c,gen_random_uuid(),'extended',1,'R12 local synthetic QA')->>'run_id')::uuid;
  SELECT id INTO STRICT g1 FROM public.campaign_groups WHERE campaign_id=c AND name='A';
  SELECT id INTO STRICT g2 FROM public.campaign_groups WHERE campaign_id=c AND name='B';
  SELECT id INTO STRICT m FROM public.missions WHERE campaign_id=c AND title='QA task';
  SELECT id INTO STRICT once_m FROM public.missions WHERE campaign_id=c AND title='QA once';
  IF i=1 THEN
   FOR actor,grp IN SELECT * FROM (VALUES ({lit(ga1)}::uuid,g1),({lit(ga2)}::uuid,g1),({lit(gb)}::uuid,g2)) v(a,g) LOOP
    invite:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
    PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email',(SELECT email FROM auth.users WHERE id=actor),'role','guide','group_id',grp,'permissions',jsonb_build_array('read','review'),'token_hash',invite));
    PERFORM public.gm_s42_team(actor,'accept',NULL,jsonb_build_object('token_hash',invite));
   END LOOP;
  END IF;
  FOR j IN 1..{profiles} LOOP
   h:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
   rec:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
   p:=public.gm_enroll_with_recovery(c,r,'QA '||j,CASE WHEN j%2=1 THEN g1 ELSE g2 END,h,rec);
   INSERT INTO r12_fixture VALUES (jsonb_build_object('campaign_id',c,'run_id',r,'mission_id',m,'once_id',once_m,'profile_id',p,'credential_hash',h,'owner',o,'campaign_index',i,'profile_index',j));
  END LOOP;
 END LOOP;
END $fixture$;
SELECT jsonb_agg(row ORDER BY (row->>'campaign_index')::int,(row->>'profile_index')::int) FROM r12_fixture;
COMMIT;"""
    # Service role cannot necessarily select auth.users directly; use explicit synthetic email mapping.
    sql=sql.replace('(SELECT email FROM auth.users WHERE id=actor)',f"CASE actor WHEN {lit(ga1)}::uuid THEN {lit(emails[ga1])} WHEN {lit(ga2)}::uuid THEN {lit(emails[ga2])} ELSE {lit(emails[gb])} END")
    data,_=db.query(sql,timeout=900)
    check(len(data)==campaigns*profiles,'Fixture count mismatch')
    return data,ga1,ga2,gb

def report(p, request=None, mission=None, quantity=1):
    return {**{k:p[k] for k in ('campaign_id','run_id','profile_id','credential_hash')},'mission_id':mission or p['mission_id'],'client_request_id':request or uid(),'quantity':quantity,'answers':{'quantity':quantity}}

def batch(db, rs, hold=0):
    value,ms=db.call(f'public.gm_submit_batch({js(rs)})',hold)
    check(isinstance(value,list) and len(value)==len(rs),'ACK length')
    check({a['client_request_id'] for a in value}=={r['client_request_id'] for r in rs},'ACK identity')
    return value,ms

def accepted(x):
    check(x['status']=='accepted' and x.get('submission_id'),'Expected accepted; got '+str(x.get('code',x.get('status'))));return x['submission_id']

def expected(x, code): check(x['status']=='rejected' and x.get('code')==code, 'Expected '+code+'; got '+str(x.get('code',x.get('status'))))

def stats(ms):
    s=sorted(ms)
    return {f'p{p}_ms':round(s[max(0,math.ceil(len(s)*p/100)-1)],2) for p in (50,95,99)}

def run(a):
    validate_target(a.database,a.port,a.workers,a.campaigns,a.profiles)
    db=DB(a);version=db.preflight(); data,g1,g2,other=fixture(db,a.campaigns,a.profiles)
    log={'postgres_version_num':version,'campaigns':a.campaigns,'profiles':len(data),'workers':a.workers,'checks':[]}
    def mark(n): log['checks'].append(n);print(n,flush=True)
    with cf.ThreadPoolExecutor(max_workers=a.workers) as pool:
        r=report(data[0]);f=[pool.submit(batch,db,[r],0.3) for _ in range(2)]
        ids=[accepted(z.result()[0][0]) for z in f];check(ids[0]==ids[1],'Concurrent replay duplicated receipt');sid=ids[0];mark('same_request_concurrent_single_receipt')
        x,_=batch(db,[{**r,'quantity':2,'answers':{'quantity':2}}]);expected(x[0],'IDEMPOTENCY_CONFLICT');mark('changed_payload_conflict')
        once=[report(data[0],mission=data[0]['once_id']) for _ in range(2)]
        f=[pool.submit(batch,db,[z],0.3) for z in once];rows=[z.result()[0][0] for z in f]
        check(sorted(z['status'] for z in rows)==['accepted','rejected'],'Once race accepted more/fewer than one');expected(next(z for z in rows if z['status']=='rejected'),'DAILY_LIMIT_REACHED');mark('once_mission_concurrent_limit')
        wrong=report(data[0]);wrong['credential_hash']=digest('invalid');x,_=batch(db,[wrong]);expected(x[0],'FORBIDDEN');mark('wrong_credential_denied')
        foreign=report(data[0]);foreign.update({k:data[-1][k] for k in ('campaign_id','run_id','mission_id')});x,_=batch(db,[foreign]);expected(x[0],'FORBIDDEN');mark('cross_campaign_profile_denied')
        # Expected forbidden via actual RPC, catch SQLSTATE only inside DB transaction.
        x,_=db.query(f"BEGIN; SET LOCAL ROLE service_role; DO $$ BEGIN PERFORM public.gm_approve({lit(other)}::uuid,{lit(sid)}::uuid); RAISE EXCEPTION 'unexpected approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$; SELECT to_jsonb(true); COMMIT;")
        check(x is True,'Wrong group not denied');mark('wrong_group_review_denied')
        jobs=[pool.submit(db.call,f'public.gm_approve({lit(g)}::uuid,{lit(sid)}::uuid)',0.3) for g in (g1,g2)]
        check(sorted(z.result()[0] for z in jobs)==['ALREADY_APPROVED','APPROVED'],'Concurrent approval outcomes');mark('two_guides_one_approval')
        x,_=db.query(f"SELECT json_build_object('score_count',(SELECT count(*) FROM public.score_ledger WHERE submission_id={lit(sid)}),'score',(SELECT sum(amount) FROM public.score_ledger WHERE submission_id={lit(sid)}),'impact_count',(SELECT count(*) FROM public.impact_ledger WHERE submission_id={lit(sid)}),'reward_count',(SELECT count(*) FROM public.reward_ledger WHERE submission_id={lit(sid)}));")
        check(x=={'score_count':1,'score':30,'impact_count':1,'reward_count':1},'Ledger mismatch');mark('single_authoritative_ledger_entry')
        # Bulk correctness, bounded connection count. Every independent profile gets two reports.
        reports=[[report(p),report(p)] for p in data];start=time.monotonic()
        results=list(pool.map(lambda rs:batch(db,rs),reports)); elapsed=time.monotonic()-start
        bulk_ids=[accepted(x) for rr,_ in results for x in rr];check(len(set(bulk_ids))==2*len(data),'Bulk duplicate receipt')
        log['bulk']={'reports':len(bulk_ids),'elapsed_seconds':round(elapsed,3),'reports_per_second_including_psql':round(len(bulk_ids)/elapsed,2),**stats([ms for _,ms in results])};mark('bulk_reports_unique')
        # Replay first 10% of profile batches; same receipt list required.
        n=max(1,len(reports)//10);retry=list(pool.map(lambda rs:batch(db,rs),reports[:n]));
        check([[accepted(x) for x in rr] for rr,_ in retry]==[[accepted(x) for x in rr] for rr,_ in results[:n]],'Retry receipts changed');mark('bulk_replay_identical')
        # Per-profile rate cap: two existing reports + 48 new ones = 50. No quota on replay.
        quota_rows=[report(data[1]) for _ in range(48)]
        for start in range(0,48,20):
            x,_=batch(db,quota_rows[start:start+20]);[accepted(z) for z in x]
        x,_=batch(db,[report(data[1])]);check(x[0]['status']=='retry' and x[0]['code']=='RATE_LIMITED','Report rate cap not enforced');
        x,_=batch(db,reports[1]);check([accepted(z) for z in x]==[accepted(z) for z in results[1][0]],'Quota blocked valid replay');mark('quota_enforced_replay_exempt')
        # Competing report and cancellation, then verify committed boundary in DB.
        p=data[-1];race=report(p);f=pool.submit(batch,db,[race],0.3);g=pool.submit(db.call,f'public.gm_cancel_public_campaign({lit(p["owner"])}::uuid,{lit(p["campaign_id"])}::uuid)');
        g.result();ra=f.result()[0][0];race_count=int(ra['status']=='accepted')
        if not race_count: expected(ra,'CAMPAIGN_NOT_ACTIVE')
        x,_=db.query(f"SELECT to_jsonb(count(*)) FROM public.submissions s JOIN public.campaigns c ON c.id=s.campaign_id WHERE c.id={lit(p['campaign_id'])} AND s.created_at>c.public_revoked_at;")
        check(x==0,'Late report after revocation');mark('cancel_race_boundary')
        x,_=batch(db,[report(p)]);expected(x[0],'CAMPAIGN_NOT_ACTIVE');x,_=batch(db,reports[-1]);check([accepted(z) for z in x]==[accepted(z) for z in results[-1][0]],'Replay after cancel');mark('cancel_new_write_denied_replay_preserved')
    actual,_=db.query('SELECT json_build_object(\'submissions\',(SELECT count(*) FROM public.submissions),\'score\',(SELECT count(*) FROM public.score_ledger),\'impact\',(SELECT count(*) FROM public.impact_ledger),\'payment_orders\',(SELECT count(*) FROM public.payment_orders));')
    check(actual=={'submissions':len(data)*2+2+48+race_count,'score':1,'impact':1,'payment_orders':0},'Final ledger/row reconciliation');mark('final_counts_exact_no_payment');log['counts']=actual;log['status']='PASS';return log

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--database',required=True);p.add_argument('--port',type=int,required=True);p.add_argument('--user',default='postgres');p.add_argument('--workers',type=int,default=8);p.add_argument('--campaigns',type=int,default=2);p.add_argument('--profiles',type=int,default=4);p.add_argument('--confirm-disposable-local',action='store_true');p.add_argument('--output',type=Path,default=Path('r12_pg17_result.json'));a=p.parse_args()
    try:
        check(a.confirm_disposable_local,'Explicit disposable local DB confirmation required');result=run(a);code=0
    except Exception as e:
        result={'status':'NOT_PASS','error':str(e)[:300]};code=2
    a.output.write_text(json.dumps(result,indent=2),encoding='utf8');print(json.dumps(result,ensure_ascii=False));return code
if __name__=='__main__':sys.exit(main())
