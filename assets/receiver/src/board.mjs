import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { digest } from './core.mjs';

export const BOARD='__BOARD__', FOLDER='__ORIGINALS__';
const origin='https://board.antdigital.com/api/v1',route='/boards/'+BOARD;
function resource(id){
  if(!/^[1-9]\d{0,18}$/.test(String(id)))throw Error('bad_board_id');
  return route+'/resources/'+id;
}
async function request(token,path,init={},send=fetch) {
  if(!token?.startsWith('brd_'))throw Error('board_auth');
  let r;
  try {
    const {duplex,...options}=init;
    r=await send(origin+path,{...options,headers:{'User-Agent':'ClawInbox/1.0',...init.headers,Authorization:'Bearer '+token},
      redirect:'manual',signal:init.signal??AbortSignal.timeout(180000)});
  } catch(e){
    const detail=String(e?.message);
    throw Error('board_'+(/redirect/i.test(detail)?'redirect':/network|connection|disconnected/i.test(detail)?'network':/timeout/i.test(detail)?'timeout':/illegal invocation/i.test(detail)?'binding':'fetch_'+String(e?.name).toLowerCase()));
  }
  if(!r.ok){await r.body?.cancel();throw Error('board_http_'+r.status)}
  return r;
}
async function unpack(r){
  if(!r.headers.get('content-type')?.includes('json'))throw Error('board_nonjson');
  const j=await r.json();
  if(j.success===false)throw Error('board_rejected');
  return j.data??j;
}
export async function downloadHash(token,id,send=fetch) {
  const res=await request(token,resource(id)+'/download',{},send);
  const h=createHash('sha256');let size=0;
  for await (const b of res.body){size+=b.byteLength;h.update(b)}
  return {size,sha:h.digest('hex')};
}
export async function archiveRows(o,id){
  if(o.remaining!==undefined&&o.running){
    if(o.remaining<1)throw Error('queue_yield');
    o.remaining--;
  }
  const path=id===null?route+'/resources':resource(id);
  return unpack(await request(o.env.BOARD_KEY,path,{signal:AbortSignal.timeout(2000)},o.send));
}
export async function verify(token,id,spec,send=fetch){
  const meta=await unpack(await request(token,resource(id),{},send));
  if(String(meta.id)!==String(id)||String(meta.parentGroupId)!==FOLDER||meta.title!==spec.title||meta.kind!=='snip'||meta.snipKind!=='file')throw Error('board_destination');
  const actual=await downloadHash(token,id,send);
  if(actual.size!==spec.size||actual.sha!==spec.sha)throw Error('board_integrity');
  return String(id);
}
export async function upload(token,spec,send=fetch,previous=null,remember=()=>{}){
  if((!spec.title.startsWith('[本地] ')&&!/^微信记录#[1-9]\d*(?: · [^\r\n]+)?$/.test(spec.title))||!/^[a-zA-Z0-9._-]+$/.test(spec.name))throw Error('board_name');
  const mime=spec.mime||'application/octet-stream';
  let fileUrl=previous?.url;
  if(previous?.id)return verify(token,previous.id,spec,send);
  if(fileUrl){
    // A failed network response may hide a successful create. Recover by title and exact bytes.
    const rows=await unpack(await request(token,route+'/resources',{},send));
    if(!Array.isArray(rows))throw Error('board_listing');
    const found=rows.filter(r=>r.title===spec.title&&(!r.fileUrl||r.fileUrl===fileUrl)&&String(r.parentGroupId)===FOLDER&&
      (!r.boardId||r.boardId===BOARD)&&r.kind==='snip'&&r.snipKind==='file');
    if(found.length>1)throw Error('board_duplicate_review');
    if(found.length===1){
      const id=await verify(token,found[0].id,spec,send);remember({id});return id;
    }
  }
  if(!fileUrl){
    let body=spec.body(),pumping;
    if(body instanceof ReadableStream && typeof FixedLengthStream!=='undefined'){
      const stream=new FixedLengthStream(spec.size);
      pumping=body.pipeTo(stream.writable);
      pumping.catch(()=>{});body=stream.readable;
    }
    const posted=await unpack(await request(token,'/upload',{method:'POST',body,duplex:'half',
      headers:{'Content-Type':mime,'X-Board-Filename':spec.name,'X-Board-Mime-Type':mime}},send));
    await pumping;
    fileUrl=posted.url;
    if(!/^\/api\/upload\/media\/[a-zA-Z0-9_.-]+$/.test(fileUrl))throw Error('board_upload_url');
    remember({url:fileUrl});
  }
  const body={fileMimeType:mime,fileName:spec.displayName||spec.name,fileSize:spec.size,fileStorageUrl:fileUrl,fileUrl,
    parentGroupId:FOLDER,title:spec.title,type:'file'};
  const created=await unpack(await request(token,route+'/snips',{method:'POST',body:JSON.stringify(body),
    headers:{'Content-Type':'application/json','Idempotency-Key':digest('claw-v1|'+spec.key+'|'+spec.sha)}},send));
  const id=String(created.boardItemId??'');
  resource(id);remember({id});
  return verify(token,id,spec,send);
}
export function textSpec(id,text){
  const raw=Buffer.from(text),short=id.slice(0,16);
  return {name:short+'.txt',key:id+'.note',title:'[本地] 微信原件 · '+short+'.txt',size:raw.length,sha:digest(raw),mime:'text/plain',body:()=>raw};
}
