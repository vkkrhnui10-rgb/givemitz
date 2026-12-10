import argparse, unittest
from r35_creation_acceptance import validate_target, parallel_replay
class TestRunner(unittest.TestCase):
 def opts(self,**kw):return argparse.Namespace(**({'confirm_disposable_local':True,'database':'givemitz_r35_qa','port':54322,'user':'postgres'}|kw))
 def test_refuses_unsafe_targets(self):
  for kw in ({'database':'postgres'},{'database':'givemitz_r35_qa/other'},{'database':'postgresql://localhost/givemitz_r35_qa'},{'confirm_disposable_local':False},{'port':0},{'user':'--host=remote'}):
   with self.assertRaises(RuntimeError):validate_target(self.opts(**kw))
 def test_accepts_only_disposable_shape(self):validate_target(self.opts(database='givemitz_r35_qa_ab12'))
 def test_race_oracle_rejects_two_creates(self):
  class Fake:
   def call(self,*a,**k):return {'campaign_id':'same','replayed':False},0
  with self.assertRaises(RuntimeError):parallel_replay(Fake(),'fake','campaign_id')
 def test_race_oracle_rejects_two_distinct_ids(self):
  import threading
  class Fake:
   def __init__(self):self.lock=threading.Lock();self.i=0
   def call(self,*a,**k):
    with self.lock:self.i+=1;return {'campaign_id':str(self.i),'replayed':self.i==2},0
  with self.assertRaises(RuntimeError):parallel_replay(Fake(),'fake','campaign_id')
if __name__=='__main__':unittest.main()
