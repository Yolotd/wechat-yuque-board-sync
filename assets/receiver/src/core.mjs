import { Buffer } from 'node:buffer';
import { createHash, createDecipheriv, createCipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

export const MIB = 1024 * 1024;
export const digest = b => createHash('sha256').update(b).digest('hex');
// Match only a bare Douyin short link or a stock app share. A new comment is new material.
export function contentDigest(text,files=[]){
  const raw=text.trim();
  if(!files.length){
    const plain=/^https:\/\/v\.douyin\.com\/([a-zA-Z0-9_-]+)\/?$/.exec(raw);
    const share=/^(?:\d{1,3}(?:\.\d+)?\s+)?复制打开抖音[，,][^\r\n]*?\shttps:\/\/v\.douyin\.com\/([a-zA-Z0-9_-]+)\/(?:\s+[A-Za-z0-9.@:_/-]{1,14}\s+\d\d\/\d\d\s+[a-zA-Z0-9.@:_/-]{1,14}(?:\s+[a-zA-Z0-9.@:_/-]{1,14})?)?$/.exec(raw);
    if((plain||share)&&raw.split('https://').length===2)return digest('douyin-v1:'+(plain||share)[1]);
  }
  return digest(JSON.stringify(['raw-v1',digest(text),files.map(f=>f.sha)]));
}
export const equal = (a,b) => typeof a==='string' && typeof b==='string' && b.length>24 &&
  timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));
export const encodeId = (m,b) => digest(JSON.stringify([b.bot,b.user,m.message_id || m.client_id ||
  [m.seq,m.create_time_ms,m.item_list]]));
export function parseUpdate(raw) {
  // Preserve 64-bit identifiers even on runtimes without the JSON source-text extension.
  return JSON.parse(raw.replace(/"(?:[^"\\]|\\.)*"|(-?\d{16,})(?=\s*[,}\]])/g,(whole,n)=>n?'"'+n+'"':whole));
}
export function trusted(value,kind='api') {
  const u=new URL(value);
  const allowed=kind==='api'? /^(?:[a-z0-9-]+\.)*weixin\.qq\.com$/ : /^(?:[a-z0-9-]+\.)*(?:weixin\.qq\.com|weixin\.qq\.com\.cn|wechat\.com|weixin\.com|qpic\.cn|c2c\.qq\.com)$/;
  if(u.protocol!=='https:' || u.port || u.username || u.password || !allowed.test(u.hostname)) throw Error('untrusted_host');
  return u;
}
export function messageURL(media) {
  if(media?.full_url)return trusted(media.full_url,'media').href;
  if(!media?.encrypt_query_param)throw Error('no_original');
  return 'https://novac2c.cdn.weixin.qq.com/c2c/download?encrypted_query_param='+encodeURIComponent(media.encrypt_query_param);
}
export const allowed = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|json|png|jpe?g|webp|gif|bmp|avif|heic|mp4|m4v|webm|mkv|mov|avi)$/i;
export function fileName(input,kind) {
  let name=(input||'').normalize('NFKC').split(/[\\/]/).at(-1).replace(/[\x00-\x1f<>:"|?*\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(-110);
  if(!allowed.test(name)||/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name))
    name=({image:'image.jpg',video:'video.mp4'})[kind]||'file.bin';
  return name;
}
export function classify(m,b) {
  if(!m||!b.user||!b.bot||m.from_user_id!==b.user||m.to_user_id!==b.bot||
    m.group_id||m.message_type!==1||m.message_state===1||m.delete_time_ms||m.is_completed===false)return null;
  if(!Array.isArray(m.item_list))return {skip:'unsupported'};
  if(m.item_list.some(i=>i?.is_completed===false))return null;
  const texts=[],files=[];
  for(const item of m.item_list){
    if(!item||!Number.isInteger(item.type))return {skip:'unsupported'};
    // Save only the message sent by the owner, never the implicit quote history.
    if(item.type===3)return {skip:'voice'};
    if(item.type===1 && typeof item.text_item?.text==='string'){texts.push(item.text_item.text);continue}
    const kind=({2:'image',4:'file',5:'video'})[item.type], f=item[kind+'_item'];
    if(!kind||!f)return {skip:'unsupported'};
    if(f.file_name!=null&&typeof f.file_name!=='string')return {skip:'unsupported'};
    const name=fileName(f.file_name,kind);

    if(!f.media || (!f.media.full_url&&!f.media.encrypt_query_param))return {skip:'unsupported'};
    let url;try{url=messageURL(f.media)}catch{return {skip:'unsupported'}}
    const key=kind==='image' && f.aeskey?f.aeskey:f.media.aes_key;
    if((!key&&kind!=='image')||(key&&typeof key!=='string')||url.length>16384)return {skip:'unsupported'};
    files.push({kind,name,originalName:f.file_name?.slice(0,512)||name,url,key:key||null,size:Number(f.len)||0,wire:Number(f.mid_size||f.video_size)||0,md5:f.md5||f.video_md5||''});
  }
  const text=texts.join('\n');
  if(text.length>64000||files.length>20||files.reduce((sum,f)=>sum+Math.max(0,f.size,f.wire-16),0)>384*MIB)return {skip:'limit'};
  if(!files.length&&/^这条不记[。！!]*$/.test(text.trim()))return {skip:'private'};
  if(!files.length&&!text.trim())return {skip:'unsupported'};
  return {text,files,kind:files[0]?.kind || (/https?:\/\//i.test(text)?'link':'text')};
}
export function mediaKey(s){
  if(!s)return null;
  if(/^[0-9a-f]{32}$/i.test(s))return Buffer.from(s,'hex');
  const b=Buffer.from(s,'base64');
  if(b.length===16)return b;
  if(/^[a-f0-9]{32}$/i.test(b.toString()))return Buffer.from(b.toString(),'hex');
  throw Error('bad_media_key');
}
export async function* unsealMedia(stream,key) {
  const decrypt=key?createDecipheriv('aes-128-ecb',key,null):null;
  for await(const buf of stream)yield decrypt?decrypt.update(buf):Buffer.from(buf);
  if(decrypt)yield decrypt.final();
}
export async function* split(chunks,max=MIB) {
  let buf=Buffer.allocUnsafe(max),used=0;
  for await (const chunk of chunks){
    let offset=0;
    while(offset<chunk.length){
      const n=Math.min(chunk.length-offset,max-used);
      buf.set(chunk.subarray(offset,offset+n),used);offset+=n;used+=n;
      if(used===max){yield buf;buf=Buffer.allocUnsafe(max);used=0}
    }
  }
  if(used)yield buf.subarray(0,used);
}
export function seal(key,bytes,aad){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(aad));
  return Buffer.concat([iv,c.update(bytes),c.final(),c.getAuthTag()]);
}
export function open(key,bytes,aad){
  const data=Buffer.from(bytes),c=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  c.setAAD(Buffer.from(aad));c.setAuthTag(data.subarray(-16));
  return Buffer.concat([c.update(data.subarray(12,-16)),c.final()]);
}
export function box(key,value,aad){return seal(key,Buffer.from(JSON.stringify(value)),aad).toString('base64')}
export function unbox(key,value,aad){return JSON.parse(open(key,Buffer.from(value,'base64'),aad).toString())}
