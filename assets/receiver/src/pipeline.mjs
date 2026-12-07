import {Buffer} from 'node:buffer';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {classify,contentDigest,encodeId,box,unbox,seal,open,mediaKey,unsealMedia,split,digest,MIB} from './core.mjs';
import {reply,callWx} from './weixin.mjs';
import {upload,textSpec} from './board.mjs';
import {crc32,archiveHeaders} from './zip.mjs';
import {assign,checkArchive,duplicateLabel,joinCapture} from './numbers.mjs';

const PART_MIB=48, MAX_FILE=384*MIB, MAX_LIVE=700*MIB;
function reserve(o,count){
  if(o.remaining<count)throw Error('queue_yield');
  o.remaining-=count;
}
export function removeParts(o,id){
  o.sql.exec('DELETE FROM parts WHERE id=?',id);
  o.partBytes=undefined;
}
function storePart(o,id,n,bytes){
  // Database page high-water marks can stay high after DELETE. Count live blobs instead.
  if(o.partBytes===undefined)o.partBytes=o.rows('SELECT COALESCE(SUM(length(bytes)),0) AS n FROM parts')[0].n;
  if(o.partBytes+bytes.length>MAX_LIVE)throw Error('queue_capacity');
  o.sql.exec('INSERT INTO parts VALUES(?,?,?)',id,n,bytes);
  o.partBytes+=bytes.length;
}
const mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',mp4:'video/mp4',mov:'video/quicktime',pdf:'application/pdf',txt:'text/plain',md:'text/markdown',csv:'text/csv',
 docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
const skips={boundary:'已分开，下一条从新编号开始。',private:'按你说的“这条不记”，已跳过。',voice:'暂不收录语音。',limit:'内容过长，请拆开发送。',unsupported:'没有收到可保存的正文或原件，请复制链接或直接发送文件。'};
export function safeError(e){
  return /^(?:board_|wx_|media_|queue_)[a-z0-9_-]{1,48}$/.test(e?.message)?e.message:'service_retry';
}
export function accept(o,auth,msgs,cursor){
  if(!Array.isArray(msgs)||typeof cursor!=='string')throw Error('wx_bad_poll');
  const batch=[];
  for(const msg of msgs){
    const parsed=classify(msg,auth);if(!parsed)continue;
    const id=encodeId(msg,auth);
    if(o.rows('SELECT seq FROM events WHERE id=?',id).length)continue;
    const time=Number(msg.create_time_ms);
    const job={...parsed,time:Number.isSafeInteger(time)&&time>1e12&&time<Date.now()+600000?time:Date.now(),
      peer:{from_user_id:auth.user,context_token:msg.context_token||''},key:randomBytes(32).toString('base64'),slots:[],refs:{}};
    batch.push([id,job]);
  }
  o.ctx.storage.transactionSync(()=>{
    let active=o.get('activeCapture');
    for(const [id,job] of batch){
      if(o.rows('SELECT seq FROM events WHERE id=?',id).length)continue;
      if(!job.skip&&!job.files.length&&job.text.trim()==='下一条'){
        active=null;job.skip='boundary';
      }else if(!job.skip){
        const delta=job.time-(active?.time||0);
        // Media and its caption can arrive in reverse timestamp order.
        if(!active||Math.abs(delta)>60000)active={group:id,time:job.time};
        active={group:active.group,time:Math.max(job.time,active.time)};
        job.group=active.group;
      }
      o.sql.exec("INSERT INTO events(id,stage,secret) VALUES(?,'queued',?)",id,box(o.key,job,id));
    }
    if(batch.length)o.set('activeCapture',active);
    o.set('cursor',cursor);
  });
}
function save(o,id,job){
  o.sql.exec('UPDATE events SET secret=? WHERE id=?',box(o.key,job,id),id);
}
export function claimOriginal(o,id,hash){
  const fp=createHmac('sha256',o.key).update('claw-content:'+hash).digest('hex');
  o.sql.exec('INSERT OR IGNORE INTO fingerprints(fp,original) VALUES(?,?)',fp,id);
  const first=o.rows('SELECT e.id,e.seq,e.stage FROM fingerprints f JOIN events e ON e.id=f.original WHERE f.fp=?',fp)[0];
  if(!first)throw Error('queue_orphan');
  return first;
}
function chunk(o,id,n,key){
  const r=o.rows('SELECT bytes FROM parts WHERE id=? AND n=?',id,n)[0];if(!r)throw Error('media_missing_part');
  return open(key,r.bytes,id+':'+n);
}
// An inbound CDN original may differ from the sender's mid_size. Only accept a
// mismatch for a recognizable, framed image with independent transport evidence.
function imageFraming(head,tail,size,verifiedTrailer=false){
  if(!head||size<24)return false;
  const jpegEnd=tail.length>=2&&tail.readUInt16BE(tail.length-2)===0xffd9;
  const jpegTrailer=verifiedTrailer&&tail.length>=26&&tail.readUInt16BE(tail.length-26)===0xffd9;
  if(head.readUInt16BE(0)===0xffd8 && (jpegEnd||jpegTrailer)){
    let frame=false;
    for(let i=2;i+4<=head.length;){
      if(head[i++]!==0xff)return false;
      while(head[i]===0xff)i++;
      if(i+3>head.length)return false;
      const marker=head[i++],length=head.readUInt16BE(i);
      if(length<2||i+length>head.length)return false;
      if([0xc0,0xc1,0xc2,0xc3,0xc9,0xca].includes(marker))
        frame=length>=11 && head.readUInt16BE(i+3)>0 && head.readUInt16BE(i+5)>0;
      if(marker===0xda)return frame && length>=8 && size-(jpegTrailer?24:0)>i+length+2;
      i+=length;
    }
    return false;
  }
  if(head.subarray(0,16).toString('hex')==='89504e470d0a1a0a0000000d49484452')
    return size>=57 && head.readUInt32BE(16)>0 && head.readUInt32BE(20)>0 &&
      tail.subarray(-12).toString('hex')==='0000000049454e44ae426082';
  if(/^GIF8[79]a$/.test(head.toString('latin1',0,6)))
    return head.readUInt16LE(6)>0 && head.readUInt16LE(8)>0 && tail.at(-1)===0x3b;
  return head.toString('latin1',0,4)==='RIFF' && head.readUInt32LE(4)+8===size &&
    /^WEBPVP8[ LX]$/.test(head.toString('latin1',8,16));
}
// Once per upgrade, retry only deliveries that failed media integrity. Keep their
// encrypted jobs, attempts, source identity and display-number state intact.
export function retryCheckedMedia(o){
  if(o.get('mediaRetryV17'))return;
  o.ctx.storage.transactionSync(()=>{
    if(o.get('mediaRetryV17'))return;
    o.sql.exec("UPDATE events SET again=0 WHERE stage='queued' AND error='media_integrity'");
    o.set('mediaRetryV17',true);
  });
}
async function receive(o,id,job){
  const k=Buffer.from(job.key,'base64'),files=[];
  // A cold restart can safely redownload an unfinished attachment. Nothing has been acknowledged yet.
  removeParts(o,id);
  let n=0,total=0;
  for(const spec of job.files){
    if(spec.size>MAX_FILE||spec.wire>MAX_FILE+16)throw Error('media_too_large');
    const res=await (o.send??fetch)(spec.url,{redirect:'manual',signal:AbortSignal.timeout(330000)});
    if(!res.ok||!res.body||res.status!==200)throw Error('media_http_'+res.status);
    const start=n,h=createHash('sha256'),md=createHash('md5'),wm=createHash('md5');let size=0,wire=0;
    let head,tail=Buffer.alloc(0);
    const stream=(async function*(){for await(const b of res.body){wire+=b.byteLength;wm.update(b);yield b}})();
    for await(const b of split(unsealMedia(stream,mediaKey(spec.key)))){
      size+=b.length;total+=b.length;if(total>MAX_FILE)throw Error('media_too_large');
      h.update(b);md.update(b);
      if(spec.kind==='image' && spec.wire){
        head??=b;
        tail=b.length>=26?b.subarray(-26):Buffer.concat([tail,b]).subarray(-26);
      }
      const bytes=seal(k,b,id+':'+n);
      storePart(o,id,n++,bytes);
    }
    const checkSum=/^[a-f0-9]{32}$/i.test(spec.md5);
    const mdOk=!checkSum||[md.digest('hex'),wm.digest('hex')].includes(spec.md5.toLowerCase());
    const image=spec.kind==='image',length=res.headers.get('content-length');
    const transportOk=!image||(!res.headers.has('content-range') &&
      (length===null||(/^\d+$/.test(length)&&Number(length)===wire)));
    const matched=!spec.wire||[size,wire].includes(spec.wire);
    const rendition=image && !matched && (spec.key||length!==null||checkSum) &&
      (size>spec.wire||checkSum) && imageFraming(head,tail,size,!!spec.key&&length!==null&&transportOk);
    const lengthOk=transportOk&&(!spec.size||[size,wire].includes(spec.size))&&(matched||rendition);
    if(!size||!lengthOk||!mdOk){
      o.set('lastMediaCheck',{kind:spec.kind,declared:spec.size,advertised:spec.wire,size,wire,mdOk,checkSum,transportOk,at:Date.now()});
      throw Error('media_integrity');
    }
    files.push({name:spec.name,originalName:spec.originalName||spec.name,kind:spec.kind,size,sha:h.digest('hex'),start,count:n-start});
  }
  // Permit a local copy even during a Board outage, without granting release rights.
  const envelope=JSON.stringify({key:await o.wrap(k),manifest:box(k,{id,time:job.time,text:job.text,files,slots:[]},id)});
  const staged={...job,files,staged:true};
  // Claim identity and make the original available to the PC in the same transaction.
  o.ctx.storage.transactionSync(()=>{
    const first=claimOriginal(o,id,contentDigest(job.text,files));
    if(first.id!==id){
      const duplicate={peer:job.peer,duplicate:first.seq};
      removeParts(o,id);
      save(o,id,duplicate);
      job.duplicate=first.seq;
    }else{
      o.sql.exec('UPDATE events SET secret=?,envelope=? WHERE id=?',box(o.key,staged,id),envelope,id);
      Object.assign(job,staged);
    }
  });
}
function fragment(o,id,key,f,index,part){
  const multiple=f.size>96*MIB||f.name.endsWith('.bin');
  const first=f.start+(multiple?part*PART_MIB:0);
  const end=multiple?Math.min(first+PART_MIB,f.start+f.count):f.start+f.count;
  const h=createHash('sha256');let size=0,crc=0;
  for(let n=first;n<end;n++){const b=chunk(o,id,n,key);if(multiple)crc=crc32(b,crc);else h.update(b);size+=b.length}
  const ext=f.name.split('.').at(-1).toLowerCase();
  const root=id.slice(0,16)+'-'+(index+1);
  const file=root+(multiple?'.part'+(part+1)+'.zip':'.'+ext);
  const member=multiple?root+'.'+ext+'.part'+(part+1):null;
  const [head,tail]=multiple?archiveHeaders(member,size,crc):[null,null];
  if(multiple){
    h.update(head);for(let n=first;n<end;n++)h.update(chunk(o,id,n,key));h.update(tail);
    size+=head.length+tail.length;
  }
  const title='[本地] 微信原件 · '+id.slice(0,16)+' · '+(index+1)+' · '+f.name+
     (multiple?' · 分卷 '+(part+1)+'/'+Math.ceil(f.count/PART_MIB)+'.zip':'');
  return {name:file,title,key:id+'.'+index+'.'+part,size,member,sha:h.digest('hex'),mime:multiple?'application/zip':mime[ext]||'application/octet-stream',
    body:()=>{
      let n=first;
      return new ReadableStream({start(ctrl){if(head)ctrl.enqueue(head)},pull(ctrl){
        if(n>=end){if(tail)ctrl.enqueue(tail);ctrl.close();return}
        ctrl.enqueue(chunk(o,id,n++,key));
      }});
    }};
}
async function publish(o,id,job,seq){
  const k=Buffer.from(job.key,'base64');
  if(job.receiptLabel===undefined){
    // Keep the legacy title for a pre-upgrade upload whose create response may have been lost.
    job.exactNote=true;
    if(job.slots.length||Object.keys(job.refs).length)job.receiptLabel=null;
    else{
      const rec=joinCapture(o,seq,job.group||id);
      job.receiptLabel=rec.label;job.parentSeq=rec.seq;job.piece=rec.piece;
    }
    save(o,id,job);
  }
  async function put(spec,index,part){
    if(job.slots.some(s=>s.index===index&&s.part===part))return;
    if(job.receiptLabel){
      const label='微信记录#'+job.receiptLabel+(job.piece>1?' · 续'+job.piece:'');
      const file=job.files[index];
      const type=({video:'视频',image:'图片',file:'文件'})[file?.kind]||'附件';
      const suffix=spec.member?'-分卷'+(part+1)+'.zip':'.'+spec.name.split('.').at(-1);
      spec.title=index===-1?label:label+' · '+type+(index+1)+suffix;
      spec.displayName=index===-1?label+'.txt':spec.title;
    }
    reserve(o,5);
    const rid=await upload(o.env.BOARD_KEY,spec,o.send,job.refs[spec.key],ref=>{job.refs[spec.key]=ref;save(o,id,job)});
    job.slots.push({rid,title:spec.title,size:spec.size,sha:spec.sha,index,part,member:spec.member||null});
    delete job.refs[spec.key];save(o,id,job);
  }
  for(let i=0;i<job.files.length;i++){
    const f=job.files[i],parts=(f.size>96*MIB||f.name.endsWith('.bin'))?Math.ceil(f.count/PART_MIB):1;
    for(let p=0;p<parts;p++){
      if(job.slots.some(s=>s.index===i&&s.part===p))continue;
      if(o.remaining<5)throw Error('queue_yield');
      await put(fragment(o,id,k,f,i,p),i,p);
    }
  }
  // File integrity and association live in the encrypted manifest and local receipts.
  // Never add a separate checksum document for a pure attachment.
  if(job.text.trim()||job.refs[id+'.note']){
    let entry=job.text;
    if(!job.exactNote&&job.refs[id+'.note']&&job.files.length){
      const legacy=job.files.map((f,i)=>[f.originalName||f.name,'SHA-256 '+f.sha,'bytes '+f.size,
        'Board '+job.slots.filter(s=>s.index===i).map(s=>s.rid).join(', ')].join('\n')).join('\n\n');
      entry+='\n\n---\n'+legacy;
    }
    await put(textSpec(id,entry),-1,0);
  }
  const primary=job.slots.find(s=>s.index===-1)??job.slots[0];
  if(!primary)throw Error('board_missing_entry');
  const itemKey='receiptItems:'+(job.parentSeq||seq);
  const prior=o.get(itemKey);
  o.set(itemKey,{note:prior?.note||String(primary.rid),group:job.group||id,
    ids:[...new Set([...(prior?.ids||[]),...job.slots.map(s=>String(s.rid))])]});
  const proof=randomBytes(32).toString('base64');
  const manifest={id,group:job.group||id,label:job.receiptLabel,piece:job.piece||1,time:job.time,text:job.text,files:job.files,slots:job.slots,proof};
  const envelope=JSON.stringify({key:await o.wrap(k),manifest:box(k,manifest,id)});
  const label=job.files.length?(job.files.length+' 个附件'+(job.files.some(f=>f.size>96*MIB)?'（大件已分卷）':'')):(job.kind==='link'?'链接':'文字');
  job.note=label+'已存入 Board，原件已回读。';
  o.sql.exec("UPDATE events SET stage='reply',attempt=0,again=0,error=NULL,envelope=?,proof=?,secret=? WHERE id=?",envelope,digest(proof),
   box(o.key,{peer:job.peer,note:job.note},id),id);
}
async function tell(o,job,id,text){
  if(!job.peer.context_token)return false;
  const auth=o.get('auth');if(!auth||auth.user!==job.peer.from_user_id||o.get('paused'))return false;
  await reply(auth,job.peer,id,text,o.send);
  return true;
}
async function one(o,row){
  const {id,seq}=row;let job;
  try{
    job=unbox(o.key,row.secret,id);
    reserve(o,1);
    if(job.skip){
      await tell(o,job,id,skips[job.skip]);
      o.set('lastSkip',{seq,reason:job.skip});
      o.sql.exec("UPDATE events SET stage='skipped',secret=NULL,error=NULL WHERE id=?",id);return;
    }
    if(row.stage==='queued'&&!job.duplicate){
      if(!job.staged)reserve(o,job.files.length+(job.files.length&&!job.started?1:0));
      if(job.files.length&&!job.started){
        job.started=true;save(o,id,job);
        await tell(o,job,id,'正在接收附件，请稍候。').catch(()=>{});
      }
      if(!job.staged)await receive(o,id,job);
      if(!job.duplicate)await publish(o,id,job,seq);
    }
    if(job.duplicate){
      const sent=await tell(o,job,id,duplicateLabel(o,job.duplicate));
      o.sql.exec("UPDATE events SET stage='duplicate',secret=NULL,envelope=NULL,proof=NULL,error=? WHERE id=?",sent?null:'wx_missing_context',id);
      o.set('lastDuplicate',{seq,original:job.duplicate});return;
    }
    const sent=await tell(o,job,id,job.note+' #'+assign(o,seq));
    o.sql.exec("UPDATE events SET stage='done',secret=NULL,error=? WHERE id=?",sent?null:'wx_missing_context',id);
  }catch(e){
    const err=safeError(e);
    if(err==='queue_yield')return;
    const current=o.rows('SELECT stage,attempt FROM events WHERE id=?',id)[0];
    const stage=current.stage,attempt=current.attempt+1;
    if(job&&!job.staged&&stage==='queued')removeParts(o,id);
    if(err==='media_too_large'){
      const reason='limit';
      o.sql.exec("UPDATE events SET stage='skipped',secret=NULL,envelope=NULL,error=NULL WHERE id=?",id);
      await tell(o,job,id,skips[reason]).catch(()=>{});return;
    }
    if(job?.duplicate&&attempt>=4){
      o.sql.exec("UPDATE events SET stage='duplicate',secret=NULL,error=? WHERE id=?",err,id);return;
    }
    if((stage==='reply'||job?.skip)&&attempt>=4){
      if(job?.skip){o.sql.exec("UPDATE events SET stage='skipped',secret=NULL,error=? WHERE id=?",err,id);return}
      o.sql.exec("UPDATE events SET stage='done',secret=NULL,error=? WHERE id=?",err,id);return;
    }
    if(row.attempt===0&&job&&!job.skip&&!job.duplicate&&stage!=='reply'){
      const warning=err==='media_integrity'?'附件校验未通过，暂未入库。会自动重试，请先保留原件。':'附件未收全，暂未入库。请保留原件。';
      await tell(o,job,id,job.staged?'云端已暂存，Board 尚未核验，稍后重试。':warning).catch(()=>{});
    }
    o.sql.exec('UPDATE events SET error=?,attempt=?,again=? WHERE id=?',err,attempt,
      Date.now()+Math.min(1800000,5000*2**Math.min(9,attempt)),id);
  }
}
export async function drain(o){
  if(o.running)return;
  o.running=true;o.remaining=42;
  try{
    retryCheckedMedia(o);
    for(let batch=0;batch<3&&o.remaining>=6&&!o.get('paused');batch++){
      const rows=o.rows("SELECT seq,id,stage,secret,attempt FROM events WHERE stage IN ('queued','reply') AND again<=? ORDER BY seq LIMIT 3",Date.now());
      if(!rows.length)return;
      if(batch===0)await checkArchive(o);
      // Claim and publish in delivery order, even when the first item is a slow file.
      for(const row of rows)await one(o,row);
    }
  } finally{
    o.running=false;
    if(!o.get('paused')&&o.ctx.storage.setAlarm&&o.rows("SELECT seq FROM events WHERE stage IN ('queued','reply') AND again<=? LIMIT 1",Date.now()).length)
      await o.ctx.storage.setAlarm(Date.now()+300);
  }
}
export async function poll(o){
  if(o.polling||o.get('paused'))return;
  const auth=o.get('auth');if(!auth)return;
  o.polling=true;let delay=250;
  try{
    const cooldown=(o.get('cooldown')||0)-Date.now();
    if(cooldown>0){delay=Math.min(cooldown,60000);return}
    if(o.rows("SELECT seq FROM events WHERE stage IN ('queued','reply') AND again<=? LIMIT 1",Date.now()).length){
      delay=300;return;
    }
    const cursor=o.get('cursor')||'';
    const update=await callWx(auth,'getupdates',{get_updates_buf:cursor},o.send);
    if(o.get('paused')||o.get('auth')?.token!==auth.token)return;
    accept(o,auth,update.msgs??[],update.get_updates_buf??cursor);
    o.set('last',Date.now());o.set('error',null);
    if(!update.msgs?.length)delay=1250;
  }catch(e){
    const reason=safeError(e);
    o.set('error',reason);delay=reason==='queue_capacity'?60000:12000;
    if(reason==='wx_code_-14'||reason==='wx_http_401'){
      o.set('cooldown',Date.now()+3600000);delay=60000;
    }
  }finally{
    o.polling=false;
    if(!o.get('paused')){
      await o.ctx.storage.setAlarm(Date.now()+delay);
      o.ctx.waitUntil(drain(o));
    }
  }
}
