import importlib.util, os, pathlib, unittest
from unittest.mock import patch
p=pathlib.Path(__file__).resolve().parents[1]/'operations/r12_pg17_acceptance.py'
spec=importlib.util.spec_from_file_location('qa',p);qa=importlib.util.module_from_spec(spec);spec.loader.exec_module(qa)
class RunnerTest(unittest.TestCase):
 def test_names(self):
  for db in ['postgres','production','postgresql://localhost/givemitz_r12_qa','givemitz_r12_qa;drop','givemitz_r12_qa/']:
   with self.assertRaises(RuntimeError):qa.validate_target(db,54322,8,2,4)
  qa.validate_target('givemitz_r12_qa_100',54322,8,40,350)
 def test_limits(self):
  for values in [(0,8,2,4),(54322,99,2,4),(54322,8,41,4),(54322,8,2,351)]:
   with self.assertRaises(RuntimeError):qa.validate_target('givemitz_r12_qa',*values)
 def test_remote_env_not_inherited(self):
  with patch.dict(os.environ,{'PGHOST':'remote','PGHOSTADDR':'1.2.3.4','PGSERVICE':'cloud','PGDATABASE':'prod','PGOPTIONS':'-c something=bad','PGPASSWORD':'local-test'}):
   env=qa.pg_env()
   self.assertNotIn('PGHOST',env);self.assertNotIn('PGHOSTADDR',env);self.assertNotIn('PGSERVICE',env);self.assertNotIn('PGDATABASE',env);self.assertEqual(env['PGPASSWORD'],'local-test');self.assertIn('statement_timeout',env['PGOPTIONS'])
 def test_stats(self):self.assertEqual(qa.stats([1,2,3,4,5]),{'p50_ms':3,'p95_ms':5,'p99_ms':5})
 def test_ack_requires_exact_request(self):
  class D:
   def call(self,*a):return [{'client_request_id':'wrong','status':'accepted','submission_id':'fake'}],1
  with self.assertRaises(RuntimeError):qa.batch(D(),[{'client_request_id':'correct'}])
 def test_literal_escaping(self):self.assertEqual(qa.lit("O'Reilly"),"'O''Reilly'")
if __name__=='__main__':unittest.main()
