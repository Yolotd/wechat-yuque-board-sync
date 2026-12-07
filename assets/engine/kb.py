"""Command-line and MCP entry point. Use python -I -B -X utf8 kb.py ..."""
from pathlib import Path
import sys, argparse, json, os
sys.path.insert(0,str(Path(__file__).resolve().parent))
from bridge import Bridge, now, Blocked, encode, failure
from mcp_stdio import invoke, validate, TOOLS, serve
from retrieval import Index

def command(k,a):
    if a.action=='bootstrap':return k.bootstrap()
    if a.action=='index':return Index(k).build()
    if a.action=='hold':return k.hold(a.id)
    if a.action=='accept':return k.accept(a.id,a.local,a.cloud,a.version)
    if a.action=='edit':
        v=json.loads(sys.stdin.buffer.read(100000))
        v['apply']=a.apply
    else:
        v={f:getattr(a,f) for f in ('page','query','live','offset','limit','apply') if getattr(a,f,None)!=None}
    name='kb_'+a.action
    validate(next(t for t in TOOLS if t['name']==name),v)
    result=invoke(k,name,v)
    if a.action=='sync' and a.apply:result['index']=Index(k).build()
    return result

def main():
    parser=argparse.ArgumentParser(description='个人库。sync 默认只预览。edit 从标准输入接收 JSON。')
    actions=parser.add_subparsers(dest='action',required=True)
    for verb in ('list','bootstrap','search','index','read','edit','sync','mcp','hold','accept','status'):
        p=actions.add_parser(verb)
        if verb=='search':p.add_argument('query')
        if verb=='read':
            p.add_argument('page')
            p.add_argument('--live',action='store_true')
        if verb in ('list','search','read'):
            p.add_argument('--offset',type=int,default=0)
            p.add_argument('--limit',type=int)
        if verb in ('hold','accept'):p.add_argument('id')
        if verb=='accept':
            p.add_argument('--local',required=True)
            p.add_argument('--cloud',required=True)
            p.add_argument('--version',required=True,type=int)
        if verb=='sync':p.add_argument('--page')
        if verb in ('edit','sync'):p.add_argument('--apply',action='store_true')
    a=parser.parse_args()
    k=Bridge()
    if a.action=='mcp':return serve(k)
    scheduled=a.action=='sync' and a.apply and not a.page
    status=k.store/'last-run.json'
    try:
        if a.action=='status':out=json.loads(k.w._read(status) or b'{}')
        else:out=command(k,a)
        failed=failure(out) or not out
    except Exception as ex:
        failed=True
        out=dict(at=now(),error=str(ex) if isinstance(ex,Blocked) else type(ex).__name__)
        if scheduled:
            try:out['index']=Index(k).build()
            except Exception as e:out['index_error']=type(e).__name__
    if scheduled:
        # A single rolling health report, separate from the versioned knowledge and change receipts.
        k.w._mkdir(k.store)
        tmp=k.w._safe(status.with_suffix('.'+os.urandom(6).hex()+'.tmp'))
        k.w._new_file(tmp,encode(out))
        os.replace(tmp,k.w._safe(status))
    if sys.stdout:sys.stdout.buffer.write(encode(out))
    return 1 if failed else 0

if __name__=='__main__':sys.exit(main())
