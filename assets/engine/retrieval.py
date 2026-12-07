"""Local, incremental BGE Chinese vectors + lexical search with line citations."""
from pathlib import Path
import json, sqlite3, re, functools, contextlib, unicodedata
from bridge import HOME, BOARD, sha, need, Blocked

MODEL='15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc'
TOKENIZER='48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26'
REV='bge-zh-small-1.5:q8:v1:'+MODEL

def words(text):
    text=unicodedata.normalize('NFKC',text).lower()
    for w in re.findall(r'[\u3400-\u9fff]+|[a-z0-9_-]+',text):
        if ord(w[0])>127:
            yield from w
            yield from (w[j:j+2] for j in range(len(w)-1))
        else: yield w

def chunks(text,title):
    section=''
    parts=[]
    start=1
    for n,line in enumerate(text.splitlines(),1):
        head=re.match('^#{1,6} +(.*)',line)
        if head or sum(map(len,parts))+len(line)>320:
            if ''.join(parts).strip():yield start,n-1,section,'\n'.join(parts).strip()
            parts=[]
        if head:section=head[1][:100]
        if not parts:start=n
        while len(line)>320:
            yield n,n,section,line[:320]
            line=line[280:]
        parts.append(line)
    if ''.join(parts).strip():yield start,n,section,'\n'.join(parts).strip()

@functools.lru_cache(1)
def encoder():
    from tokenizers import Tokenizer
    import onnxruntime as ort
    import numpy as np
    files=HOME/'model'
    raw=(files/'model_quantized.onnx').read_bytes()
    tok=(files/'tokenizer.json').read_bytes()
    need(sha(raw)==MODEL and sha(tok)==TOKENIZER,'model_hash')
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=3
    opts.inter_op_num_threads=1
    session=ort.InferenceSession(raw,sess_options=opts,providers=['CPUExecutionProvider'])
    tokenizer=Tokenizer.from_str(tok.decode())
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding(pad_id=0,pad_token='[PAD]')
    def embed(txts):
        rows=tokenizer.encode_batch(txts)
        values={k:np.array([getattr(x,f) for x in rows],dtype='int64') for k,f in [
            ('input_ids','ids'),('attention_mask','attention_mask'),('token_type_ids','type_ids')]}
        v=session.run(['last_hidden_state'],values)[0][:,0,:]
        return (v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-8)).astype('<f4')
    return embed

class Index:
    def __init__(self,k):
        self.k=k
        self.path=k.store/'retrieval.sqlite'
    @contextlib.contextmanager
    def open(self):
        self.k.w._mkdir(self.path.parent)
        self.k.w._safe(self.path)
        with contextlib.closing(sqlite3.connect(self.path,timeout=45)) as db:
            db.executescript("""
             CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY,fingerprint TEXT);
             CREATE TABLE IF NOT EXISTS chunks(id TEXT,first INT,last INT,heading TEXT,excerpt TEXT,h TEXT,vec BLOB);
             CREATE INDEX IF NOT EXISTS cp ON chunks(id);
             CREATE INDEX IF NOT EXISTS ch ON chunks(h);
             CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(tokens);
            """)
            with db:yield db
    def build(self):
        changed=embedded=0
        missing=[]
        with self.open() as db:
            db.execute('BEGIN IMMEDIATE')
            saved=dict(db.execute('SELECT * FROM pages'))
            for i in set(saved)|set(self.k.pages):
                title=self.k.pages[i][1] if i in self.k.pages else ''
                if i in self.k.pages:
                    raw=self.k.w._read(self.k.path(i))
                    if not raw:missing.append(i)
                else:raw=None
                key=sha(raw)+':'+REV+':'+title if raw else None
                if key==saved.get(i):continue
                changed+=1
                data=[];todo={}
                for a,b,section,s in chunks(raw.decode('utf-8-sig') if raw else '',title):
                    clean=re.sub(r'\[([^\]]+)\]\(https?://[^)]+\)',r'\1',s)
                    clean=re.sub(r'\[\[([^]|]+)\|([^]]+)\]\]',r'\2',clean)
                    src=title+' '+section+'\n'+clean
                    h=sha(REV+src)
                    found=db.execute('SELECT vec FROM chunks WHERE h=? LIMIT 1',(h,)).fetchone()
                    if not found:todo[h]=src
                    data.append((a,b,section,s,h,found[0] if found else None,' '.join(words(src))))
                new={}
                cache=list(todo)
                for j in range(0,len(cache),12):
                    keys=cache[j:j+12]
                    vectors=encoder()([todo[h] for h in keys])
                    for h,v in zip(keys,vectors):new[h]=v.tobytes()
                embedded+=len(new)
                db.execute('DELETE FROM terms WHERE rowid IN (SELECT rowid FROM chunks WHERE id=?)',(i,))
                db.execute('DELETE FROM chunks WHERE id=?',(i,))
                db.execute('DELETE FROM pages WHERE id=?',(i,))
                if key:
                    db.execute('INSERT INTO pages VALUES(?,?)',(i,key))
                    for a,b,sec,s,h,v,t in data:
                        row=db.execute('INSERT INTO chunks VALUES(?,?,?,?,?,?,?)',(i,a,b,sec,s,h,v or new[h])).lastrowid
                        db.execute('INSERT INTO terms(rowid,tokens) VALUES(?,?)',(row,t))
            n,c=db.execute('SELECT (SELECT COUNT(*) FROM pages),COUNT(*) FROM chunks').fetchone()
            return dict(pages=n,chunks=c,changed=changed,embedded=embedded,dimensions=512,missing=missing,device='CPU')
    def search(self,query,limit=6,offset=0):
        import numpy as np
        need(0<len(query.strip())<=500 and 0<limit<=30 and 0<=offset<=5000,'invalid_query')
        self.build()
        q=encoder()(['为这个句子生成表示以用于检索相关文章：'+query])[0]
        with self.open() as db:
            db.execute('BEGIN')
            kw=list(dict.fromkeys(words(query)))[:80]
            ids=[]
            if kw:
                expr=' OR '.join('"'+w+'"' for w in kw)
                ids=[row[0] for row in db.execute('SELECT rowid FROM terms WHERE terms MATCH ? ORDER BY rank LIMIT 500',(expr,))]
            rank={v:j for j,v in enumerate(ids)}
            sims=[]
            cur=db.execute('SELECT rowid,vec FROM chunks')
            while rows:=cur.fetchmany(1024):
                matrix=np.frombuffer(b''.join(r[1] for r in rows),dtype='<f4').reshape(-1,512)
                scores=np.einsum('ij,j->i',matrix,q)
                sims.extend((r[0],float(score)) for r,score in zip(rows,scores))
            candidates=sorted(sims,key=lambda x:x[1]+(0.095/(1+rank[x[0]]/8) if x[0] in rank else 0),reverse=True)
            result=[]
            for row,sim in candidates[offset:offset+limit]:
                i,a,b,sec,s=db.execute('SELECT id,first,last,heading,excerpt FROM chunks WHERE rowid=?',(row,)).fetchone()
                result.append(dict(id=i,path=self.k.pages[i][0],lines=[a,b],heading=sec,excerpt=s,cosine=round(sim,4),
                    url='https://board.antdigital.com/boards/'+BOARD+'?resource='+i))
            return result
