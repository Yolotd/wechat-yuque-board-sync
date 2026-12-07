import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Buffer} from 'node:buffer';
import {randomBytes,createCipheriv} from 'node:crypto';
import {accept,drain,retryCheckedMedia} from '../src/pipeline.mjs';
import {numberStatus} from '../src/numbers.mjs';
import {BOARD,FOLDER} from '../src/board.mjs';

// Entirely generated fixtures. No live account, network or local configuration is used.
function jpeg(){
 return Buffer.concat([Buffer.from('ffd8fffe0800','hex'),Buffer.alloc(2046,65),
  Buffer.from('ffdb004300','hex'),Buffer.alloc(64,1),
  Buffer.from('ffc0000b080001000101011100ffc40026','hex'),
  Buffer.from([0,1]),Buffer.alloc(16),Buffer.from([16,1]),Buffer.alloc(16),
  Buffer.from('ffda0008010100003f003fffd9','hex')]);
}
function fixture(t,source,headerOverrides={},imageFields={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,stage TEXT NOT NULL,secret TEXT,envelope TEXT,proof TEXT,attempt INTEGER DEFAULT 0,again INTEGER DEFAULT 0,error TEXT); CREATE TABLE fingerprints(fp TEXT PRIMARY KEY,original TEXT NOT NULL); CREATE TABLE parts(id TEXT,n INTEGER,bytes BLOB NOT NULL,PRIMARY KEY(id,n))");
 const auth={bot:'demo-bot',user:'demo-sender',token:'synthetic',base:'https://ilinkai.weixin.qq.com'};
 const config=new Map([['auth',auth]]),stored=[],replies=[],key=randomBytes(16);
 const cipher=createCipheriv('aes-128-ecb',key,null);
 const encrypted=Buffer.concat([cipher.update(source),cipher.final()]);
 const headers={'Content-Length':String(encrypted.length),...headerOverrides};
 for(const k of Object.keys(headers))if(headers[k]===null)delete headers[k];
 const o={key:randomBytes(32),env:{BOARD_KEY:'brd_'+'synthetic'},get:k=>config.get(k),set:(k,v)=>config.set(k,v),
  rows:(q,...args)=>db.prepare(q).all(...args),sql:{exec:(q,...args)=>db.prepare(q).run(...args)},
  ctx:{storage:{transactionSync:fn=>fn()}},wrap:async()=> 'synthetic',
  send:async(url,init)=>{
   if(url.includes('novac2c.'))return new Response(encrypted,{headers});
   if(url.endsWith('sendmessage')){
    replies.push(JSON.parse(init.body).msg.item_list[0].text_item.text);
    return Response.json({ret:0});
   }
   if(url.endsWith('/upload')){
    const id=stored.push({raw:Buffer.from(await new Response(init.body).arrayBuffer())});
    return Response.json({url:'/api/upload/media/'+id+'.bin'});
   }
   if(url.endsWith('/snips')){
    const data=JSON.parse(init.body),id=Number(data.fileUrl.split('/').pop().split('.')[0]);
    Object.assign(stored[id-1],{title:data.title,fileName:data.fileName});
    return Response.json({boardItemId:String(id)});
   }
   const meta=id=>({id:String(id),boardId:BOARD,title:stored[id-1].title,kind:'snip',snipKind:'file',parentGroupId:FOLDER});
   if(url.endsWith('/resources'))return Response.json(stored.map((_,i)=>meta(i+1)));
   const id=Number(url.match(/resources\/(\d+)/)[1]);
   if(url.endsWith('/download'))return new Response(stored[id-1].raw);
   return Response.json(meta(id));
  }};
 async function send(id){
  accept(o,auth,[{from_user_id:auth.user,to_user_id:auth.bot,message_id:String(id),message_type:1,
   create_time_ms:1700000000000+id*1000,context_token:'synthetic',
   item_list:[{type:2,image_item:{mid_size:601,aeskey:key.toString('hex'),media:{encrypt_query_param:'synthetic'},...imageFields}}]}],String(id));
  await drain(o);
 }
 return {o,stored,replies,send};
}
test('full encrypted JPEG with a smaller mid_size is kept byte for byte and duplicate deliveries reuse its number',async t=>{
 for(const trailer of [0,24]){
  const bytes=Buffer.concat([jpeg(),Buffer.alloc(trailer,7)]),h=fixture(t,bytes);
  await h.send(1);
  assert.equal(h.stored.length,1);
  assert.ok(h.stored[0].raw.equals(bytes));
  assert.equal(h.stored[0].title,'微信记录#1 · 图片1.jpg');
  assert.match(h.replies.at(-1),/已回读。 #1$/);
  await h.send(2);
  assert.equal(h.stored.length,1);
  assert.match(h.replies.at(-1),/重复内容.*#1/);
  assert.equal(numberStatus(h.o).next,2);
 }
});
test('only the observed 24-byte trailer is eligible for compatibility',async t=>{
 for(const n of [23,25]){
  const h=fixture(t,Buffer.concat([jpeg(),Buffer.alloc(n,7)]));
  await h.send(1);
  assert.equal(h.stored.length,0);
  assert.equal(h.o.rows('SELECT error FROM events')[0].error,'media_integrity');
  assert.equal(numberStatus(h.o).next,1);
 }
});
test('trailer compatibility requires a full length-verified response',async t=>{
 const source=Buffer.concat([jpeg(),Buffer.alloc(24,7)]);
 for(const headers of [{'Content-Length':null},{'Content-Length':'999999'},{'Content-Range':'bytes 0-4095/8192'}]){
  const h=fixture(t,source,headers);
  await h.send(1);
  assert.equal(h.stored.length,0);
  assert.equal(h.o.rows('SELECT error FROM events')[0].error,'media_integrity');
  assert.equal(h.o.rows('SELECT COUNT(*) AS n FROM parts')[0].n,0);
 }
});
test('truncated image structure and explicit checksum or length disagreement stay queued',async t=>{
 for(const [source,fields] of [[jpeg().subarray(0,-2),{}],[jpeg(),{md5:'0'.repeat(32)}],[jpeg(),{len:99}]]){
  const h=fixture(t,source,{},fields);await h.send(1);
  assert.equal(h.stored.length,0);
  assert.equal(h.o.rows('SELECT error FROM events')[0].error,'media_integrity');
  assert.equal(h.o.rows('SELECT COUNT(*) AS n FROM parts')[0].n,0);
 }
});
test('the upgrade retries existing failed media once without changing payloads, counters or other errors',async t=>{
 const h=fixture(t,jpeg(),{}, {len:99});await h.send(1);
 const o=h.o;
 o.sql.exec("INSERT INTO events(id,stage,attempt,again,error) VALUES('synthetic-other','queued',3,12345,'board_http_503')");
 const before=o.rows('SELECT * FROM events ORDER BY seq');
 const configBefore=numberStatus(o);
 o.set('mediaRetryV17',false);retryCheckedMedia(o);
 const after=o.rows('SELECT * FROM events ORDER BY seq');
 assert.equal(after[0].again,0);
 for(const k of Object.keys(before[0]).filter(k=>k!=='again'))assert.equal(after[0][k]===before[0][k],true,k);
 assert.deepEqual(after[1],before[1]);
 assert.deepEqual(numberStatus(o),configBefore);
 o.sql.exec("UPDATE events SET again=888 WHERE error='media_integrity'");
 retryCheckedMedia(o);
 assert.equal(o.rows("SELECT again FROM events WHERE error='media_integrity'")[0].again,888);
});
