"""Offline source verifier. No DB, credentials, network or execution of SQL."""
import hashlib,json,re,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
ORDER=(3,4,5,13,17,21,22,27,28,29,30,33,35,36,37,38,39,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,65,66,67,68,69)
def verify(root=ROOT):
    plan=json.loads((root/'operations/r34_release_plan.json').read_text())
    if plan.get('schema')!=1 or plan.get('status')!='LOCAL_ACCEPTANCE_ONLY_NOT_DEPLOYABLE':raise ValueError('INVALID_PLAN')
    baseline=plan['baseline']; candidates=plan['candidates']; ops=plan['operator_review_only']
    if len(baseline)!=46 or [e['path'] for e in baseline]!=sorted(p.relative_to(root).as_posix() for p in (root/'unified/supabase/migrations').glob('*.sql')):raise ValueError('BASELINE_SET_OR_ORDER')
    actual=[e['path'] for e in candidates]
    if len(actual)!=len(ORDER) or set(actual)!={p.relative_to(root).as_posix() for p in (root/'unified/supabase/candidates').glob('*.sql')} or [int(re.fullmatch(r'unified/supabase/candidates/r(\d+)_\w+\.sql',p)[1]) for p in actual]!=list(ORDER):raise ValueError('CANDIDATE_SET_OR_ORDER')
    if [e['path'] for e in ops]!=['operations/r15_network_acl_candidate.sql','operations/r17_scheduler_install_candidate.sql','operations/r17_scheduler_activation_template.sql']:raise ValueError('OPERATOR_PLAN')
    if plan['superseded_never_install']!=['operations/r15_scheduler_install_candidate.sql','operations/r15_scheduler_activation_template.sql']:raise ValueError('SUPERSEDED_PLAN')
    for e in baseline+candidates+ops:
        p=root/e['path']
        if p.is_symlink() or not p.resolve().is_relative_to(root.resolve()) or not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=e['sha256']:raise ValueError('HASH_OR_PATH_MISMATCH '+e['path'])
    return plan
if __name__=='__main__':
    try:
        plan=verify()
        print(f'VERIFIED SOURCE ONLY: 46 baseline migrations, {len(plan["candidates"])} ordered candidates, 3 manual operator files. NO SQL EXECUTED.')
        for group in ('baseline','candidates','operator_review_only'):
            print(group+':');print('\n'.join(e['path'] for e in plan[group]))
    except Exception as e:
        print('FAIL:',e,file=sys.stderr);sys.exit(2)
