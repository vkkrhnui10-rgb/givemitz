import unittest,tempfile,shutil,json
from pathlib import Path
from r34_verify_release import ROOT,verify
class PlanTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name);shutil.copytree(ROOT/'unified/supabase/migrations',self.root/'unified/supabase/migrations');shutil.copytree(ROOT/'unified/supabase/candidates',self.root/'unified/supabase/candidates');shutil.copytree(ROOT/'operations',self.root/'operations');self.file=self.root/'operations/r34_release_plan.json'
 def tearDown(self):self.temp.cleanup()
 def test_exact(self):self.assertEqual(len(verify(self.root)['candidates']),21)
 def test_changed(self):
  p=next((self.root/'unified/supabase/candidates').glob('*.sql'));p.write_text(p.read_text()+'\n-- changed');self.assertRaisesRegex(ValueError,'HASH',verify,self.root)
 def test_unknown(self):
  (self.root/'unified/supabase/candidates/extra.sql').write_text('select 1;');self.assertRaisesRegex(ValueError,'SET_OR_ORDER',verify,self.root)
 def test_wrong_order(self):
  p=json.loads(self.file.read_text());p['candidates'][0],p['candidates'][1]=p['candidates'][1],p['candidates'][0];self.file.write_text(json.dumps(p));self.assertRaisesRegex(ValueError,'SET_OR_ORDER',verify,self.root)
 def test_scheduler_not_automatic(self):
  p=json.loads(self.file.read_text());p['operator_review_only'].reverse();self.file.write_text(json.dumps(p));self.assertRaisesRegex(ValueError,'OPERATOR_PLAN',verify,self.root)
if __name__=='__main__':unittest.main()
