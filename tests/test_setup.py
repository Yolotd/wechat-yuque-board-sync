import unittest,tempfile,subprocess,sys,json,shutil,os
from pathlib import Path
S=Path(__file__).resolve().parents[1]/'scripts/start.py'
class Setup(unittest.TestCase):
 def setUp(self):
  t=tempfile.TemporaryDirectory()
  self.addCleanup(t.cleanup)
  self.base=Path(t.name); self.home=self.base/'tools (local)';self.v=self.base/'文档 样例'
  self.cmd=[sys.executable,'-B','-X','utf8',str(S),'prepare','--home',str(self.home),'--vault',str(self.v),'--board','demo-board','--originals','710','--inbox','711','--archive','712','--drafts','713','--worker','demo-inbox-abcde']
 def runcli(self,args,ok=True):
  p=subprocess.run(args,capture_output=True,env={**os.environ,'PYTHONUTF8':'1'})
  self.assertEqual(p.returncode==0,ok, p.stderr.decode()[:180]);return p.stdout.decode()
 def test_dry_run_and_isolation(self):
  self.runcli(self.cmd); self.assertFalse(self.v.exists());self.assertFalse(self.home.exists())
  self.runcli(self.cmd+['--apply'])
  self.assertTrue((self.home/'engine/kb.py').is_file())
  self.assertTrue((self.home/'receiver/src/worker.mjs').is_file())
  self.assertTrue((self.v/'首页.md').exists())
  self.assertEqual(json.loads((self.home/'engine/pages.json').read_bytes()),{})
  self.assertIn('demo-board',(self.home/'receiver/src/board.mjs').read_text('utf8'))
  self.runcli(self.cmd+['--apply'],False)
  self.assertNotIn('demo-board',self.runcli([sys.executable,'-I','-B','-X','utf8',str(self.home/'engine/kb.py'),'list']))
 def test_no_accidental_overwrite(self):
  self.v.mkdir(); (self.v/'首页.md').write_text('keep')
  self.runcli(self.cmd+['--apply'],False)
  self.assertEqual((self.v/'首页.md').read_text(),'keep')
 def test_invalid_values(self):
  for option,value in [('--board','../../bad'),('--archive','711'),('--home',str(self.v)),('--worker','a/b'),('--vault',str(S.parent))]:
   self.runcli(self.cmd+[option,value,'--apply'],False)
if __name__=='__main__':unittest.main()
