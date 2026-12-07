"""Shared local knowledge access. No credentials and no HTTP listener."""
from pathlib import Path
from datetime import datetime,timedelta,timezone
import hashlib, json, difflib, subprocess, re, sys, os, html
from collections import Counter

HOME=Path(__file__).resolve().parent
profile=json.loads((HOME.parent/'settings.json').read_bytes())
VAULT=Path(profile['vault'])
BOARD=profile['board']
BIN=Path(profile['cli'])
import local_wiki
PAGES=json.loads((HOME/'pages.json').read_bytes())
SAFE_READ_ONLY=set(profile.get('readonly',[]))
def writable(i): return i in PAGES and i not in SAFE_READ_ONLY
def now(): return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='seconds')
def sha(x): return hashlib.sha256(x.encode() if isinstance(x,str) else x).hexdigest()
def encode(x): return (json.dumps(x,ensure_ascii=False,indent=2)+'\n').encode()
class Blocked(Exception): pass
def need(ok,reason):
    if not ok: raise Blocked(reason)
def failure(out):
    return bool(out.get('error') or out.get('missing') or out.get('index',{}).get('missing')
                or any(x.get('status') in ('error','conflict') for x in out.get('results',[])))
def body(raw):
    need(raw is not None and 0<len(raw)<4_000_000,'missing_or_invalid')
    return raw.decode('utf-8-sig')
def canonical(text): return text.replace('\r\n','\n')
def version(doc): return (doc['version'],doc['updatedAt'],sha(doc['contentRaw']))
def changes(a,b):
    return ''.join(difflib.unified_diff(a.splitlines(True),b.splitlines(True),fromfile='before',tofile='after'))
def safe_add(text):
    need(not local_wiki.sensitive(text),'privacy_review')
    need(not re.search(r'(?i)(?:[a-z]:[\\/](?!/)|file:|obsidian:|javascript:|data:|\\\\|!\[|\[\[|<[/!a-z]|~~~|^\s*---\s*$|\x00|\bbrd_[\w-]{10,}|\bsk-[\w-]{15,})',text,re.M),'local_reference_or_markup')
def rich(text):
    return bool(re.match(r'^\s*<(?:p|h[1-6]|ul|ol|div|table|blockquote|pre)(?:\s|>)',text,re.I))
def plain_blocks(text):
    # Rich tables, links, media, nested and attributed nodes need individual review.
    token=re.compile(r'\s*<(p|h[1-6])>([^<>]*)</\1>')
    nodes=[]
    while text.strip():
        m=token.match(text)
        need(m,'complex_rich_text')
        tag=m[1]
        line=('' if tag=='p' else '#'*int(tag[1])+' ')+html.unescape(m[2])
        need('\n' not in line and '\r' not in line,'complex_rich_text')
        nodes.append(line)
        text=text[m.end():]
    return nodes
def render_lines(text):
    result=[]
    for line in text.splitlines():
        if not line.strip():continue
        need(not re.search(r'!\[|\]\(|^\s*(?:\||[-+*>] |[0-9]+\. )',line),'rich_format_review')
        m=re.match(r'^(#{1,6}) (.+)',line)
        tag='h'+str(len(m[1])) if m else 'p'
        result.append('<'+tag+'>'+html.escape(m[2] if m else line,quote=False)+'</'+tag+'>')
    need(result,'empty_document')
    return ''.join(result)
def rich_transfer(a,b,c):
    if rich(c):
        need(not rich(a) and not rich(b),'nested_format')
        if b.startswith(a) and (a.endswith('\n') or b[len(a):].startswith('\n')):
            add=b[len(a):]
            safe_add(add)
            need(0<len(add)<=16000 and render_lines(add) not in c,'duplicate_or_large')
            return c+render_lines(add)
        original='\n'.join(plain_blocks(c))+'\n'
        merged=transfer(a,b,original)
        need(render_lines(original)==c,'noncanonical_rich_text')
        return render_lines(merged)
    need(rich(b),'format_review')
    if rich(a) and b.startswith(a):
        return transfer('anchor\n','anchor\n'+'\n'.join(plain_blocks(b[len(a):]))+'\n',c)
    old=plain_blocks(a) if rich(a) else [line for line in a.splitlines() if line.strip()]
    new=plain_blocks(b)
    if old==new:return c
    return transfer('\n'.join(old)+'\n','\n'.join(new)+'\n',c)
def transfer(a,b,c):
    """Replay only unambiguous edits. Preserve the other side's nonmatching material."""
    a,b,c=map(canonical,(a,b,c))
    need(b.strip() and c.strip() and a.strip(),'empty_document')
    need(a!=b,'format_only')
    if rich(a) or rich(b) or rich(c):return rich_transfer(a,b,c)
    if b.startswith(a) and (a.endswith('\n') or b[len(a):].startswith('\n')):
        extra=b[len(a):]
        need(extra.strip() and len(extra)<=16000,'invalid_append')
        safe_add(extra)
        need(extra.strip() not in c,'already_present')
        return c.rstrip('\n')+'\n'*(max(1,len(a)-len(a.rstrip('\n'))+len(extra)-len(extra.lstrip('\n'))))+extra.lstrip('\n')
    left,right,dest=a.splitlines(True),b.splitlines(True),c.splitlines(True)
    def anchor_position(lines):
        def positions(seq):
            return [n for n in range(len(seq)) if seq[n:n+len(lines)]==lines]
        src,dst=positions(left),positions(dest)
        need(len(src)==len(dst)==1,'ambiguous_context')
        return sum(map(len,dest[:dst[0]]))
    planned=[]
    for op,i,j,k,l in difflib.SequenceMatcher(None,left,right,autojunk=False).get_opcodes():
        if op=='equal': continue
        need(op!='delete' and i>0,'deletion_or_header')
        old,new=''.join(left[i:j]),''.join(right[k:l])
        need(new.strip() and len(new)<=16000 and len(new)>=len(old)*0.55,'unsafe_change')
        safe_add(new)
        if op=='insert':
            anchor=left[i-1:i+1]
            need(''.join(anchor).strip(),'ambiguous_context')
            pos=anchor_position(anchor)+len(left[i-1])
        else:
            need(old.strip() and c.count(old)==1 and len(old)<max(64,len(a)*0.65),'ambiguous_context')
            pos=anchor_position(left[i:j])
            need(new.endswith('\n') or pos+len(old)==len(c),'line_boundary')
        need(not planned or pos>=planned[-1][1],'reordered')
        planned.append((pos,pos+len(old),new))
    need(0<len(planned)<=20,'review_large_change')
    for start,end,add in reversed(planned): c=c[:start]+add+c[end:]
    return c

class Board:
    def run(self,action,*argv,stdin=None):
        p=subprocess.run([str(BIN),action,'-b',BOARD,'--json',*argv],input=stdin,
            capture_output=True,timeout=75,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        need(p.returncode==0,'board_'+action+'_failed')
        return json.loads(p.stdout)
    def heads(self):
        ls=self.run('ls')
        tree={str(a['id']):a for a in ls['resources'] if a.get('boardId')==BOARD}
        self.inbox={f:sum(str(a['parentId'])==f for a in tree.values()) for f in [profile['originals'],profile['inbox']]}
        out={}
        for r in self.run('list-resources'):
            i=str(r['id'])
            x=tree.get(i)
            if i in PAGES and x and (r.get('boardId') or BOARD)==BOARD and x['kind']==r['kind']=='craft' and x['title']==r['title'] and x['parentId']==r['parentGroupId']:
                out[i]=r
        return out
    def read(self,i): return self.run('get-resource','--resource',i,'--full')
    def put(self,i,text): self.run('update-resource','--resource',i,'--content','-',stdin=text.encode())

class Bridge:
    def __init__(self,root=VAULT,remote=None,pages=PAGES):
        self.root=Path(root)
        self.w=local_wiki.LocalWiki(root)
        self.remote=remote or Board()
        self.pages=pages
        self.store=self.root/'.自动整理/knowledge-bridge'
        self.mirror=self.root/'.自动整理/cloud-mirror'
    def path(self,i):
        need(i in self.pages and i in PAGES and PAGES[i]==self.pages[i],'unknown_page')
        return self.w._safe(self.root/self.pages[i][0])
    def file(self,i):
        self.path(i)
        return self.store/(i+'.json')
    def state(self,i):
        s=json.loads(self.w._read(self.file(i)) or b'{}')
        need(s.get('id')==i and s.get('board')==BOARD and s.get('path')==self.pages[i][0],'missing_baseline')
        need(sha(s['local'])==s['local_sha'] and sha(s['cloud'])==s['cloud_sha'],'invalid_baseline')
        return s
    def valid(self,i,d):
        _,title,g=self.pages[i]
        need(d and str(d.get('id'))==i and d.get('kind')=='craft' and d.get('title')==title and
             d.get('parentGroupId')==g and (d.get('boardId') or BOARD)==BOARD and
             d.get('status','ready')=='ready' and isinstance(d.get('version'),int) and d.get('updatedAt'),'board_identity')
        return d
    def fetch(self,i):
        d=self.valid(i,self.remote.read(i))
        need(isinstance(d.get('contentRaw'),str) and d['contentRaw'].strip(),'missing_body')
        return d
    def local(self,i): return body(self.w._read(self.path(i)))
    def save(self,p,data):
        old=self.w._read(p)
        if old!=data:self.w._write(p,data,expected_old=old)
        need(self.w._read(p)==data,'verify_file_failed')
    def record(self,i,local,doc,initial=False):
        self.valid(i,doc)
        path,title,g=self.pages[i]
        raw=doc['contentRaw']
        when=now()
        s=dict(id=i,board=BOARD,path=path,local=local,cloud=raw,local_sha=sha(local),
             cloud_sha=sha(raw),version=doc['version'],updatedAt=doc['updatedAt'],checked=when,held=False)
        if not initial:
            index=self.mirror/'index.json'
            old=self.w._read(index)
            ix=json.loads(old) if old else dict(board_id=BOARD,resources={},canonical_by_working_path={path:i})
            need(ix['board_id']==BOARD and ix['canonical_by_working_path'].get(path)==i,'mirror_mapping')
            dest=self.mirror/'resources'/(i+'.md')
            meta={k:doc[k] for k in ('id','title','version','updatedAt','kind','parentGroupId')}
            meta.update(board_id=BOARD,cloud_sha256=sha(raw),local_working_path=path)
            self.save(dest,raw.encode())
            self.save(dest.with_suffix('.json'),encode(meta))
            ix['resources'].setdefault(i,{}).update(title=title,version=doc['version'],updatedAt=doc['updatedAt'],
                sha256=sha(raw),working_sha256=sha(self.w._read(self.path(i))),working_path=path,
                local_path=dest.relative_to(self.root).as_posix(),parent_group_id=g,verified_bjt=when)
            self.w._write(index,encode(ix),expected_old=old)
        self.save(self.file(i),encode(s))
    def init_one(self,i,doc,lsha,csha):
        need(not self.file(i).exists(),'already_initialized')
        need(sha(self.w._read(self.path(i)))==lsha and sha(doc['contentRaw'])==csha,'baseline_mismatch')
        self.record(i,self.local(i),doc,initial=True)
    def bootstrap(self):
        heads=self.remote.heads()
        with self.w.locked():
            ix=json.loads(self.w._read(self.mirror/'index.json'))
            need(ix['board_id']==BOARD,'wrong_board')
            count=0
            for i,(path,title,g) in self.pages.items():
                if not writable(i) or self.file(i).exists():continue
                need(ix['canonical_by_working_path'][path]==i,'wrong_mapping')
                r=ix['resources'][i]
                h=self.valid(i,heads.get(i))
                need((r['version'],r['updatedAt'])==(h['version'],h['updatedAt']),'baseline_changed')
                raw=body(self.w._read(self.mirror/'resources'/(i+'.md')))
                self.init_one(i,dict(h,contentRaw=raw),r['working_sha256'],r['sha256'])
                count+=1
        return dict(initialized=count)
    def read(self,page,live=False,offset=0,limit=6000):
        i=page
        local=self.local(i)
        d=dict(id=i,path=self.pages[i][0],writable=writable(i),local_sha=sha(local),
               local=local[offset:offset+limit],local_length=len(local),url='https://board.antdigital.com/boards/'+BOARD+'?resource='+i)
        if live:
            self.valid(i,self.remote.heads().get(i))
            r=self.fetch(i)
            d.update(cloud=r['contentRaw'][offset:offset+limit],cloud_length=len(r['contentRaw']),
                     cloud_sha=sha(r['contentRaw']),version=r['version'],updatedAt=r['updatedAt'])
        return d
    def audit(self,i,local,remote,lnew,rnew,kind):
        folder=self.root/'.历史版本'/'知识库双向同步'/self.w.now().strftime('%Y-%m-%d')/(i+'-'+self.w.now().strftime('%H%M%S%f')+'-'+os.urandom(3).hex())
        self.w._mkdir(folder)
        for name,data in [('local.bak',self.w._read(self.path(i))),('board.bak',remote['contentRaw'].encode()),
                          ('local.diff',changes(local,lnew).encode()),('board.diff',changes(remote['contentRaw'],rnew).encode()),
                          ('plan.json',encode(dict(time=now(),action=kind,page=i,path=self.pages[i][0],version=remote['version'],
                            local_sha=sha(local),cloud_sha=sha(remote['contentRaw']),target_local=sha(lnew),target_cloud=sha(rnew))))]:
            self.w._new_file(folder/name,data)
            need(self.w._read(folder/name)==data,'backup_error')
        return folder
    def finish(self,i,doc,old,target,rnew,direction):
        orig=self.w._read(self.path(i))
        need(body(orig)==old,'local_changed')
        folder=self.audit(i,old,doc,target,rnew,direction)
        latest=self.fetch(i)
        need(version(latest)==version(doc) and self.w._read(self.path(i))==orig,'concurrent_change')
        if target!=old:
            data=target.encode()
            if orig.startswith(b'\xef\xbb\xbf'):data=b'\xef\xbb\xbf'+data
            self.w._write(self.path(i),data,expected_old=orig)
        if rnew!=doc['contentRaw']:
            need(self.local(i)==target,'local_changed')
            if target!=old:
                need(version(self.fetch(i))==version(doc),'concurrent_change')
            self.remote.put(i,rnew)
        final=self.fetch(i)
        if rnew!=doc['contentRaw'] and final['version']!=doc['version']+1:
            s=self.state(i)
            self.save(self.file(i),encode(dict(s,held=True,reason='version_jump',review_version=final['version'])))
            raise Blocked('version_jump_check_board_history')
        need(final['contentRaw']==rnew and self.local(i)==target,'readback_mismatch')
        self.record(i,target,final)
        result=dict(id=i,status=direction,version=final['version'],cloud_sha=sha(rnew),local_sha=sha(target),time=now())
        self.w._new_file(folder/'verified.json',encode(result))
        return result
    def one(self,i,h,apply):
        self.path(i)
        need(writable(i),'read_only')
        self.valid(i,h)
        s=self.state(i)
        raw=self.local(i)
        if s['held']:return dict(id=i,status='held')
        if raw==s['local'] and (h['version'],h['updatedAt'])==(s['version'],s['updatedAt']):
            return dict(id=i,status='clean')
        doc=self.fetch(i)
        remote=doc['contentRaw']
        try:
            need(doc['version']>=s['version'],'version_reversed')
            if raw!=s['local']:
                proposed=transfer(s['local'],raw,s['cloud'])
                if remote==s['cloud']:target,rnew,how=raw,proposed,'pushed'
                elif remote==proposed:
                    need(doc['version']==s['version']+1,'version_jump_check_board_history')
                    target,rnew,how=raw,remote,'aligned'
                else:raise Blocked('both_changed')
            elif remote!=s['cloud']:
                target,rnew,how=transfer(s['cloud'],remote,raw),remote,'pulled'
            else:target,rnew,how=raw,remote,'aligned'
        except Blocked as ex:
            if apply:
                loc=self.store/'conflicts'/(i+'-'+sha(raw)[:12]+'-'+sha(remote)[:12]+'.json')
                if not loc.exists():
                    self.save(loc,encode(dict(id=i,reason=str(ex),time=now(),version=doc['version'],local=raw,cloud=remote,
                        local_delta=changes(s['local'],raw),cloud_delta=changes(s['cloud'],remote))))
            return dict(id=i,status='conflict',reason=str(ex))
        if not apply:return dict(id=i,status={'pushed':'would_push','pulled':'would_pull','aligned':'would_align'}[how])
        return self.finish(i,doc,raw,target,rnew,how)
    def sync(self,ids=None,apply=False):
        heads=self.remote.heads()
        results=[]
        for i in (ids if ids is not None else [i for i in self.pages if writable(i)]):
            try:
                with self.w.locked():
                    results.append(self.one(i,heads.get(i),apply))
            except Exception as ex:
                results.append(dict(id=i,status='error',reason=str(ex) if isinstance(ex,Blocked) else type(ex).__name__))
        return dict(at=now(),counts=dict(Counter(r['status'] for r in results)),results=results,
                    inbox=getattr(self.remote,'inbox',{}))
    def edit(self,page,expected_local,expected_cloud,expected_version,old,new,apply=False):
        i=page
        need(writable(i) and i in self.pages and new.strip() and len(new)<=16000,'write_not_allowed')
        with self.w.locked():
            self.valid(i,self.remote.heads().get(i))
            s=self.state(i)
            l=self.local(i)
            doc=self.fetch(i)
            need(not s['held'] and sha(l)==s['local_sha']==expected_local and
                 sha(doc['contentRaw'])==s['cloud_sha']==expected_cloud and
                 doc['version']==s['version']==expected_version,'refresh_first')
            need(not old or (l.count(old)==1 and doc['contentRaw'].count(old)==1),'ambiguous_quote')
            safe_add(new)
            target=l.replace(old,new,1) if old else l.rstrip('\n')+'\n\n'+new.strip()+'\n'
            rnew=transfer(l,target,doc['contentRaw'])
            if not apply:return dict(status='would_push',id=i,local_sha=sha(target),cloud_sha=sha(rnew))
            return self.finish(i,doc,l,target,rnew,'pushed')
    def hold(self,i):
        need(writable(i),'read_only')
        with self.w.locked():
            s=self.state(i)
            need(s['held'] or sha(self.local(i))==s['local_sha'],'sync_before_hold')
            if not s['held']:self.save(self.file(i),encode(dict(s,held=True)))
        return dict(id=i,status='held')
    def accept(self,i,lh,rh,v):
        need(writable(i),'read_only')
        with self.w.locked():
            self.valid(i,self.remote.heads().get(i))
            self.state(i)
            d=self.fetch(i)
            l=self.local(i)
            need(sha(l)==lh and sha(d['contentRaw'])==rh and d['version']==v,'refresh_first')
            return self.finish(i,d,l,l,d['contentRaw'],'reviewed')
