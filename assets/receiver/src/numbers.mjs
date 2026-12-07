// A receipt is a display label. events.seq always remains the private delivery cursor.
import {archiveRows,BOARD,FOLDER} from './board.mjs';

function state(o){
  let s=o.get('receiptCounters');
  if(s)return s;
  return o.ctx.storage.transactionSync(()=>{
    o.sql.exec('CREATE TABLE IF NOT EXISTS receipt_numbers(seq INTEGER PRIMARY KEY, batch INTEGER NOT NULL, label INTEGER NOT NULL, watch INTEGER NOT NULL, UNIQUE(batch,label))');
    o.sql.exec('CREATE INDEX IF NOT EXISTS receipt_open ON receipt_numbers(watch,batch)');
    s={batch:1,n:o.rows('SELECT COALESCE(MAX(label),0) AS n FROM receipt_numbers')[0].n};
    o.set('receiptCounters',s);return s;
  });
}
export function numberStatus(o){
  const s=state(o);
  return {batch:s.batch,next:s.n+1,watching:o.rows('SELECT COUNT(*) AS n FROM receipt_numbers WHERE watch>0')[0].n,
    lastReset:s.lastReset||null,check:o.get('receiptCheck')};
}
export function assign(o,seq){
  const member=o.get('piece:'+seq);
  if(member)return member.label;
  state(o);
  return o.ctx.storage.transactionSync(()=>{
    const prev=o.rows('SELECT label FROM receipt_numbers WHERE seq=?',seq)[0];
    if(prev)return prev.label;
    const s=state(o);
    const next={...s,n:s.n+1};
    o.sql.exec('INSERT INTO receipt_numbers VALUES(?,?,?,1)',seq,s.batch,next.n);
    o.set('receiptCounters',next);return next.n;
  });
}
export function joinCapture(o,seq,group){
  const s=state(o);
  return o.ctx.storage.transactionSync(()=>{
    const prior=o.get('piece:'+seq);
    if(prior)return prior;
    const last=o.get('group:'+group);
    let piece;
    if(last&&last.batch===s.batch){
      piece={...last,piece:last.piece+1};
    }else{
      const existing=o.rows('SELECT label FROM receipt_numbers WHERE seq=?',seq)[0];
      const label=existing?.label??s.n+1;
      if(!existing){
        o.sql.exec('INSERT INTO receipt_numbers VALUES(?,?,?,1)',seq,s.batch,label);
        o.set('receiptCounters',{...s,n:label});
      }
      piece={seq,label,batch:s.batch,piece:1};
    }
    o.set('piece:'+seq,piece);o.set('group:'+group,piece);
    return piece;
  });
}
export function duplicateLabel(o,seq){
  const s=state(o);
  const r=o.get('piece:'+seq)||o.rows('SELECT batch,label FROM receipt_numbers WHERE seq=?',seq)[0];
  if(!r||o.rows('SELECT stage FROM events WHERE seq=?',seq)[0]?.stage==='queued')return '同一份内容正在处理，已合并。';
  return '重复内容，沿用'+(r.batch===s.batch?'原记录':'此前的记录')+' #'+r.label+'。';
}
const here=x=>!x.boardId||x.boardId===BOARD;
const draft=x=>here(x)&&x.kind==='craft'&&String(x.parentGroupId)==='__DRAFTS__'&&x.title?.startsWith('[本地]');
const isFile=x=>here(x)&&x.kind==='snip'&&x.snipKind==='file';
function sourceIds(doc){
  const s=doc.contentRaw;
  if(!draft(doc)||typeof s!=='string'||(!s.includes('kb-entry-type: analysis')&&!s.includes('收件分析稿')))return [];
  const refs=Array.from(s.matchAll(/\[原件\s*(\d+)\]\(https:\/\/board\.antdigital\.com\/boards\/([\w-]+)\?resource=(\d+)\)/g));
  const ids=refs.filter(m=>m[1]===m[3]&&m[2]===BOARD).map(m=>m[1]);
  // Board's browser editor can turn Markdown references into internal page links.
  for(const [,attrs,id] of s.matchAll(/<span\b([^>]{1,1500})>@?原件\s*(\d+)<\/span>/g)){
    if(/\bdata-page-link="(\d+)"/.exec(attrs)?.[1]===id&&/\bdata-href="\?resource=(\d+)"/.exec(attrs)?.[1]===id)ids.push(id);
  }
  for(const [,board,id,label] of s.matchAll(/<a\b[^>]{0,1500}\bhref="https:\/\/board\.antdigital\.com\/boards\/([\w-]+)\?resource=(\d+)"[^>]{0,1500}>原件\s*(\d+)<\/a>/g)){
    if(board===BOARD&&id===label)ids.push(id);
  }
  return ids;
}
async function inspect(o){
  const start=state(o);
  const open=o.rows('SELECT r.seq,r.label,r.watch,e.id FROM receipt_numbers r JOIN events e ON e.seq=r.seq WHERE r.watch>0');
  if(!open.length)return;
  const list=await archiveRows(o,null);
  if(!Array.isArray(list))throw Error('board_listing');
  const files=list.filter(isFile);
  const paired=new Map();
  for(const row of open){
    const keys=['','#'+row.label+' · '].map(n=>'[本地] 微信原件 · '+n+row.id.slice(0,16));
    const saved=o.get('receiptItems:'+row.seq);
    const active=o.get('activeCapture');
    if(saved?.group&&active?.group===saved.group&&Date.now()-active.time<=60000)continue;
    const legacyFile=row.id.slice(0,16)+'.txt';
    const group=saved?files.filter(x=>saved.ids.includes(String(x.id))):
      files.filter(x=>x.fileName===legacyFile||keys.some(key=>x.title===key+'.txt'||x.title?.startsWith(key+' · ')));
    if(saved&&group.length!==saved.ids.length)continue;
    const notes=saved?group.filter(x=>String(x.id)===saved.note):
      group.filter(x=>x.fileName===legacyFile||keys.some(key=>x.title===key+'.txt'));
    if(notes.length!==1)continue;
    if(group.every(x=>String(x.parentGroupId)==='__ARCHIVE__')){
      for(const x of group)paired.set(String(x.id),row.seq);
    }
  }
  const hits=new Set();
  if(paired.size){
    const drafts=list.filter(draft).sort((a,b)=>Number(b.id)-Number(a.id));
    // Rotate the bounded scan so a large archive cannot starve a late analysis.
    const offset=(o.get('receiptOffset')||0)%Math.max(1,drafts.length);
    const group=drafts.slice(offset,offset+5);
    const docs=await Promise.allSettled(group.map(async d=>{
      const doc=await archiveRows(o,d.id);
      if(String(doc.id)!==String(d.id))throw Error('board_wrong_draft');
      return doc;
    }));
    // A single analysis must cite every original of a group, including media parts.
    const expected=new Map();
    for(const [id,seq] of paired){
      if(!expected.has(seq))expected.set(seq,[]);
      expected.get(seq).push(id);
    }
    for(const d of docs)if(d.status==='fulfilled'){
      const refs=new Set(sourceIds(d.value));
      for(const [seq,ids] of expected)if(ids.every(id=>refs.has(id)))hits.add(seq);
    }
    o.set('receiptOffset',offset+group.length>=drafts.length?0:offset+group.length);
  }
  o.ctx.storage.transactionSync(()=>{
    if(hits.size){
      for(const seq of hits)o.sql.exec('UPDATE receipt_numbers SET watch=0 WHERE seq=?',seq);
      const s=state(o);
      // Adjacent pages can prove more pairs from the same observed archive later.
      // watch=3 means this original was already in the archive at the batch boundary.
      const fresh=open.some(r=>r.watch===1&&hits.has(r.seq));
      if(fresh&&s.batch===start.batch){
        for(const seq of paired.values())o.sql.exec('UPDATE receipt_numbers SET watch=3 WHERE seq=? AND watch=1',seq);
        if(s.n>0){o.set('receiptCounters',{batch:s.batch+1,n:0,lastReset:Date.now()});o.set('activeCapture',null)}
      }
    }
    const result=new Set(paired.values()).size>hits.size?'waiting_for_analysis':'checked';
    if(o.get('receiptCheck')!==result)o.set('receiptCheck',result);
  });
}
export function checkArchive(o){
  // Reuse one check across concurrent receives. A Board outage never stops ingestion.
  if(!o.receiptCheck)o.receiptCheck=inspect(o).catch(()=>{
    if(o.get('receiptCheck')!=='retry')o.set('receiptCheck','retry');
  }).finally(()=>{o.receiptCheck=null});
  return o.receiptCheck;
}
