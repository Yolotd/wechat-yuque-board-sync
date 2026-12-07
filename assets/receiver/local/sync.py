"""Pull sealed messages, verify the Board originals and commit only verified receipts."""
import os, re, sys, json, base64, hashlib, shutil, zipfile, urllib.request, subprocess, tempfile, importlib.util, sqlite3
from pathlib import Path
from datetime import datetime, timezone, timedelta
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.asymmetric.padding import OAEP,MGF1
from .client import Client,NoRedirect
from .secure import PRIVATE

SETTINGS=json.loads((Path(__file__).resolve().parents[2]/'settings.json').read_bytes())
VAULT=Path(SETTINGS['vault'])
EXE=Path(SETTINGS['cli'])
ORIGIN='https://board.antdigital.com'
BOARD='__BOARD__'
FOLDER='__ORIGINALS__'
BJ=timezone(timedelta(hours=8))
MAX=384*1024**2
spec=importlib.util.spec_from_file_location('local_wiki',Path(__file__).resolve().parents[2]/'engine/local_wiki.py')
wiki=importlib.util.module_from_spec(spec)
spec.loader.exec_module(wiki)
EXT=re.compile(r'\.(?:bin|pdf|docx?|xlsx?|pptx?|csv|txt|md|json|png|jpe?g|webp|gif|bmp|avif|heic|mp4|m4v|webm|mkv|mov|avi)$',re.I)
def ensure(test,reason):
    if not test:raise ValueError(reason)
def encoded(hexid):
    return hexid.translate(str.maketrans('0123456789abcdef','abcdefghijklmnop'))
def check_receipt(receipt):
    return receipt.get('local') is True and receipt.get('remote') is True
def safe_target(folder,name):
    ensure(isinstance(name,str) and 0<len(name)<=160 and EXT.search(name) and not re.search(r'[\x00-\x1f/\\:*?"<>|]',name)
        and not name.startswith(('.',' ')) and not re.match(r'^(con|prn|aux|nul|com\d|lpt\d)(\.|$)',name,re.I),'unsafe_name')
    p=folder/name
    ensure(p.resolve().parent==folder.resolve() and not p.is_symlink(),'unsafe_path')
    return p
def verify_payload(path,info):
    ensure(path.is_file() and path.stat().st_size==info['size'] and 0<=info['size']<=MAX+1024*1024,'size_mismatch')
    with path.open('rb') as f:ensure(hashlib.file_digest(f,'sha256').hexdigest()==info['sha'],'hash_mismatch')
def archive(root,item,files):
    # Owner-directed originals are preserved even when the shared Wiki writer
    # cannot accept their literal content in a Markdown note.
    raw=item['text']
    if '\0' in raw or wiki.sensitive(raw):
        data=raw.encode('utf-8')
        info={'name':'original.txt','size':len(data),'sha':hashlib.sha256(data).hexdigest()}
        links=[x for x in re.findall(r'https?://[^\s<>]+',raw) if not wiki.sensitive(x) and '\0' not in x]
        label='微信分享原文见最后一个文本附件。'
        if links:label+='\n\n'+'\n'.join(dict.fromkeys(links))
        with tempfile.TemporaryDirectory(dir=root/'.自动整理') as t:
            src=Path(t)/'original.txt';src.write_bytes(data)
            return _archive(root,{**item,'text':label,'files':[*item['files'],info]},[*files,src])
    return _archive(root,item,files)
def _archive(root,item,files):
    ident=item['id'];ensure(re.fullmatch('[0-9a-f]{64}',ident),'id')
    stamp=datetime.fromtimestamp(item['time']/1000,BJ)
    ensure(len(files)==len(item['files']) and (item['text'].strip() or files),'empty')
    folder=root/'收件箱'/'附件'/'ClawBot'
    ensure(folder.resolve().is_relative_to(root.resolve()) and not folder.is_symlink(),'attachment_path')
    folder.mkdir(parents=True,exist_ok=True)
    paths=[]
    for src,info in zip(files,item['files']):
        verify_payload(src,info)
        safe_target(folder,info['name'])
        suffix=Path(info['name']).suffix.lower()
        # Keep downloaded Markdown as inert text. File bytes are never rewritten.
        if suffix=='.md':suffix='.md.txt'
        name=encoded(info['sha'])+suffix
        paths.append(safe_target(folder,name))
    links=['- [['+p.relative_to(root).as_posix()+'|附件 '+str(i+1)+']]'
           for i,p in enumerate(paths)]
    raw=item['text']
    note='微信 ClawBot 主动收件 · '+stamp.strftime('%H:%M:%S')+' · '+encoded(ident[:16])+'\n\n'+raw
    if links:note+='\n\n'+'\n'.join(links)
    ensure(not wiki.sensitive(note),'private_note')
    for src,p,info in zip(files,paths,item['files']):
        if not p.exists():
            # Only link a complete file into the live attachment tree.
            with tempfile.NamedTemporaryFile(dir=root/'.自动整理',prefix='.claw-stage-',delete=False) as f:
                tmp=Path(f.name)
                with src.open('rb') as inp:shutil.copyfileobj(inp,f)
                f.flush();os.fsync(f.fileno())
            try:
                verify_payload(tmp,info)
                try:os.link(tmp,p)
                except FileExistsError:pass
            finally:tmp.unlink(missing_ok=True)
        verify_payload(p,info)
    args={'source':'local-material','day':stamp.date().isoformat(),'text':note,'event_id':'claw.'+encoded(ident)}
    receipt=wiki.LocalWiki(root).ingest(args)
    ensure(receipt.get('path') and receipt.get('entry'),'ingest_failed')
    # The existing ingest implementation verifies the exact stored prefix/block on a duplicate.
    second=wiki.LocalWiki(root).ingest(args)
    ensure(second.get('duplicate') and second['entry']==receipt['entry'],'local_readback')
    return (receipt['path'],receipt['entry'])
def cli(*args):
    r=subprocess.run([EXE,*args],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=80,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if r.returncode:raise RuntimeError('cli_failed')
    return r.stdout
def download(slot,path):
    rid=str(slot['rid']);ensure(re.fullmatch('[1-9][0-9]{0,18}',rid),'invalid_rid')
    ensure(cli('config','get','publicBaseUrl').decode().strip()==ORIGIN,'board_url')
    row=json.loads(cli('get-resource','-b',BOARD,'--resource',rid,'--json','--full'))
    ensure(str(row['id'])==rid and str(row['parentGroupId']) in (FOLDER,'__ARCHIVE__') and row['title']==slot['title']
        and row['kind']=='snip' and row['snipKind']=='file','board_metadata')
    token=cli('config','get','token').decode().strip()
    req=urllib.request.Request(ORIGIN+'/api/v1/boards/'+BOARD+'/resources/'+rid+'/download',
       headers={'Authorization':'Bearer '+token,'User-Agent':'ClawInbox-Sync/1.0'})
    size=0
    with urllib.request.build_opener(NoRedirect).open(req,timeout=150) as response,path.open('wb') as out:
        while chunk:=response.read(1024*1024):
            size+=len(chunk);ensure(size<=slot['size'],'oversize')
            out.write(chunk)
    verify_payload(path,slot)
def board_verify(item,temp,fetch=download):
    ensure(1<=len(item['slots'])<=180,'slot_count')
    groups={}
    labels=set()
    for slot in item['slots']:
        ensure(0<slot['size']<=100*1024**2,'slot_size')
        pattern=r'微信记录#([1-9]\d*)(?: · 续[1-9]\d*)?'+(r' · (?:图片|视频|文件|附件)[1-9]\d*(?:-分卷[1-9]\d*)?\.[a-z0-9]+' if slot['index']!=-1 else '')
        m=re.fullmatch(pattern,slot['title'],re.I)
        ensure(m or slot['title'].startswith('[本地] '),'slot_title')
        labels.add(m[1] if m else 'legacy')
        groups.setdefault(slot['index'],[]).append(slot)
    ensure(len(labels)==1,'mixed_receipts')
    first=-1 if item['text'].strip() or -1 in groups else 0
    ensure(set(groups)==set(range(first,len(item['files']))),'slot_coverage')
    for i,volumes in groups.items():
        h=hashlib.sha256();total=0
        for n,slot in enumerate(sorted(volumes,key=lambda v:v['part'])):
            ensure(n==slot['part'],'out_of_order')
            dest=temp/'board.part';fetch(slot,dest);verify_payload(dest,slot)
            if slot.get('member'):
                with zipfile.ZipFile(dest) as z:
                    ensure(z.namelist()==[slot['member']],'zip_entries')
                    member=z.infolist()[0]
                    ensure(member.compress_type==zipfile.ZIP_STORED and member.file_size<=48*1024**2,'zip_limits')
                    with z.open(member) as stream:
                        while b:=stream.read(1024**2):h.update(b);total+=len(b)
            else:
                ensure(len(volumes)==1,'missing_volume')
                with dest.open('rb') as stream:
                    while b:=stream.read(1024**2):h.update(b);total+=len(b)
        if i>=0:
            f=item['files'][i];ensure(h.hexdigest()==f['sha'] and total==f['size'],'board_reassembly')
        else:
            ensure(len(volumes)==1 and not volumes[0].get('member'),'bad_note')
            note=dest.read_bytes().decode('utf-8')
            ensure(note.startswith(item['text']) and (item['files'] or note==item['text']),'text_mismatch')
def decrypt(cfg,row):
    e=json.loads(row['envelope']);identifier=row['id']
    ensure(re.fullmatch('[a-f0-9]{64}',identifier),'id')
    private=serialization.load_der_private_key(base64.b64decode(cfg['PRIVATE']),None)
    k=private.decrypt(base64.b64decode(e['key']),OAEP(mgf=MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
    aes=AESGCM(k);data=base64.b64decode(e['manifest'])
    item=json.loads(aes.decrypt(data[:12],data[12:],identifier.encode()))
    ensure(item['id']==identifier and len(item['files'])<=20,'invalid_manifest')
    return aes,item
def process(client,row,root,db,fetch=download):
    aes,item=decrypt(client.cfg,row)
    identifier=item['id']
    with tempfile.TemporaryDirectory(dir=PRIVATE) as work:
        temp=Path(work);files=[]
        for f in item['files']:
            ensure(0<f['size']<=MAX and 0<f['count']<=384 and f['start']>=0,'file_size')
            dest=temp/str(len(files))
            with dest.open('wb') as out:
                for n in range(f['start'],f['start']+f['count']):
                    enc=client.call('read',id=identifier,n=n)
                    buf=aes.decrypt(enc[:12],enc[12:],(identifier+':'+str(n)).encode())
                    ensure(len(buf)<=1024**2,'chunk_size');out.write(buf)
            verify_payload(dest,f);files.append(dest)
        rel,num=archive(root,item,files)
        if row.get('pending'):return 'staged'
        board_verify(item,temp,fetch)
        proof={'local':True,'remote':True,'group':item.get('group',identifier),'label':item.get('label'),'piece':item.get('piece',1),'receipt':rel+'#E'+str(num).zfill(3),
           'resources':[{'id':s['rid'],'sha256':s['sha']} for s in item['slots']],'attachments':[f['sha'] for f in item['files']]}
        ensure(check_receipt(proof),'verification')
        with db:db.execute('INSERT OR REPLACE INTO receipts VALUES(?,?,?)',(identifier,json.dumps(proof,ensure_ascii=False),datetime.now(BJ).isoformat()))
        ensure(client.call('ack',id=identifier,proof=item['proof']).get('released') is True,'ack_failed')
        return 'synced'
def sync():
    import msvcrt
    with (PRIVATE/'sync.lock').open('a+b') as lock:
        lock.seek(0)
        try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        except OSError:return {'running':True}
        client=Client();db=sqlite3.connect(PRIVATE/'receipts.sqlite')
        db.execute('CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY,data TEXT,at TEXT)')
        info={'synced':0,'staged':0,'errors':[],'checked':datetime.now(BJ).isoformat()}
        cursor=0
        while True:
            rows=client.call('list',after=cursor)['items']
            if not rows:break
            for row in rows:
                ensure(row['seq']>cursor,'cursor');cursor=row['seq']
                try:info[process(client,row,VAULT,db)]+=1
                except Exception as e:
                    code=str(e) if isinstance(e,(ValueError,RuntimeError,wiki.LocalWikiError)) and re.fullmatch('[a-z_-]{2,55}',str(e)) else type(e).__name__
                    info['errors'].append({'seq':cursor,'reason':code})
        db.close()
        return info
if __name__=='__main__':
    try:result=sync()
    except Exception as e:result={'errors':[{'reason':type(e).__name__}],'checked':datetime.now(BJ).isoformat()}
    if not result.get('running'):
        tmp=PRIVATE/'last-sync.tmp';tmp.write_text(json.dumps(result,ensure_ascii=False),encoding='utf-8');os.replace(tmp,PRIVATE/'last-sync.json')
    print(json.dumps(result,ensure_ascii=True))
    raise SystemExit(int(bool(result.get('errors'))))
