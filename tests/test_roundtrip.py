"""No real Board, network, or user notes are touched."""
import unittest,test_setup
S=test_setup.S
import sys, subprocess, json, os
class RoundTrip(unittest.TestCase):
 setUp=test_setup.Setup.setUp
 runcli=test_setup.Setup.runcli
 def test_bind_and_two_way(self):
  self.runcli(self.cmd+['--apply'])
  args=[sys.executable,'-I','-B','-X','utf8','-c',r"""
import sys, json
from pathlib import Path
home=Path(sys.argv[1])
sys.path.insert(0,str(home/'engine'))
sys.path.insert(0,str(Path(sys.argv[2]).parent))
import start,bridge as b
from types import SimpleNamespace
from unittest.mock import patch
data={'id':'12345','boardId':'demo-board','kind':'craft','parentId':'820','title':'演练页'}
obj=dict(data,parentGroupId='820',status='ready',version=1,updatedAt='t1',contentRaw='# 演练\n\n核对一段话。\n')
a=SimpleNamespace(id='12345',path='Wiki/演练页.md',title='演练页',apply=False,home=str(home))
assert b.BOARD=='demo-board'
def run(self,act,*args,**kw):
 if act=='ls':return {'resources':[data]}
 if act=='list-resources':return [obj.copy()]
 if act=='get-resource':return obj.copy()
 if act=='update-resource':
  obj.update(contentRaw=kw['stdin'].decode(),version=obj['version']+1,updatedAt='t2')
  return obj.copy()
 raise RuntimeError(act)
with patch.object(b.Board,'run',run):
 a.sha=start.bind(a)['sha256'];a.apply=True
 pending=b.Bridge().root / a.path
 oldread=b.Board.read
 reads=[]
 def concurrent(self,i):
  reads.append(i)
  if len(reads)==2:
   pending.parent.mkdir(exist_ok=True)
   pending.write_bytes(b'local-edit')
  return oldread(self,i)
 with patch.object(b.Board,'read',concurrent):
  try:start.bind(a)
  except b.local_wiki.LocalWikiError as e:assert str(e)=='concurrent-file-change'
  else:raise AssertionError('concurrent local write overwritten')
 assert pending.read_bytes()==b'local-edit'
 pending.unlink()
 assert start.bind(a)['bound']==a.id
 k=b.Bridge()
 assert k.sync()['counts']=={'clean':1}
 f=k.path(a.id); f.write_bytes(f.read_bytes()+'本地新增。\n'.encode())
 assert k.sync(apply=True)['counts']=={'pushed':1}
 obj.update(contentRaw=obj['contentRaw']+'云端新增。\n',version=3,updatedAt='t3')
 assert k.sync(apply=True)['counts']=={'pulled':1}
 assert '本地新增。\n云端新增。' in k.local(a.id)
 assert k.sync()['counts']=={'clean':1}
 msg=dict(day='2030-01-01',event_id='claw.'+'a'*64,text='仅用于演练')
 assert not k.w.ingest(msg)['duplicate'] and k.w.ingest(msg)['duplicate']
 assert k.w.ingest(dict(msg,event_id='claw.'+'b'*64))['entry']==2
 assert b.local_wiki.sensitive('hello@demo.invalid')=='email'
print('offline-roundtrip-ok')
""",str(self.home),str(S)]
  self.assertIn('offline-roundtrip-ok',self.runcli(args))
