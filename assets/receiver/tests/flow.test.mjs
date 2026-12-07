import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createCipheriv} from 'node:crypto';
import {accept,drain} from '../src/pipeline.mjs';
import {numberStatus,checkArchive} from '../src/numbers.mjs';
import {BOARD,FOLDER} from '../src/board.mjs';
test('isolated receive, deduplication, group boundary, attachment and archive',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,stage TEXT NOT NULL,secret TEXT,envelope TEXT,proof TEXT,attempt INTEGER DEFAULT 0,again INTEGER DEFAULT 0,error TEXT);CREATE TABLE fingerprints(fp TEXT PRIMARY KEY,original TEXT NOT NULL);CREATE TABLE parts(id TEXT,n INTEGER,bytes BLOB NOT NULL,PRIMARY KEY(id,n))");
 const auth={bot:'demo',user:'sender',base:'https://ilinkai.weixin.qq.com',token:'test'};
 const config=new Map([['auth',auth]]),stored=[],replies=[];
 const key=randomBytes(16),c=createCipheriv('aes-128-ecb',key,null);
 let payload=Buffer.concat([c.update('demo-image'),c.final()]);
 let archived=false,complete=false;
 const o={key:randomBytes(32),env:{BOARD_KEY:'brd_'+'test'},rows:(q,...a)=>db.prepare(q).all(...a),sql:{exec:(q,...a)=>db.prepare(q).run(...a)},
   ctx:{storage:{transactionSync:fn=>fn()}},get:k=>config.get(k),set:(k,v)=>config.set(k,v),wrap:async()=> 'mock',
   send:async(url,init)=>{
    if(url.endsWith('sendmessage')){replies.push(JSON.parse(init.body).msg.item_list[0].text_item.text);return Response.json({ret:0})}
    if(url.includes('novac2c.')){await new Promise(resolve=>setTimeout(resolve,20));return new Response(payload)}
    if(url.endsWith('/upload')){const n=stored.push({raw:Buffer.from(await new Response(init.body).arrayBuffer())});return Response.json({url:'/api/upload/media/'+n+'.bin'})}
    if(url.endsWith('/snips')){const data=JSON.parse(init.body);const n=Number(data.fileUrl.split('/').pop().split('.')[0]);Object.assign(stored[n-1],{title:data.title,fileName:data.fileName});return Response.json({boardItemId:String(n)})}
    const meta=(i)=>({id:String(i),title:stored[i-1].title,kind:'snip',snipKind:'file',parentGroupId:archived&&i<=2?'__ARCHIVE__':FOLDER});
    const analysis={id:'90001',title:'[本地] 演练',kind:'craft',parentGroupId:'__DRAFTS__',contentRaw:'收件分析稿 [原件 1](https://board.antdigital.com/boards/'+BOARD+'?resource=1)'};
    if(complete)analysis.contentRaw+=' [原件 2](https://board.antdigital.com/boards/'+BOARD+'?resource=2)';
    if(url.endsWith('/resources'))return Response.json([...stored.map((s,j)=>meta(j+1)),analysis]);
    if(url.endsWith('/90001'))return Response.json(analysis);
    const id=Number(url.match(/resources\/(\d+)/)[1]);
    if(url.endsWith('/download'))return new Response(stored[id-1].raw);
    return Response.json(meta(id));
   }};
 const receive=async(i,t,text,pic=false,queue=false)=>{
  const m={from_user_id:auth.user,to_user_id:auth.bot,message_id:String(i),message_type:1,create_time_ms:1700000000000+t*1000,context_token:'mock',item_list:pic?[{type:2,image_item:{aeskey:key.toString('hex'),media:{encrypt_query_param:'test'},mid_size:10}}]:[{type:1,text_item:{text}}]};
  accept(o,auth,[m],String(i));if(!queue)await drain(o);
 };
 await receive(1,1,'one');await receive(2,61,'',true);
 assert.equal(stored.length,2);assert.equal(stored[0].title,'微信记录#1');assert.match(stored[1].title,/微信记录#1 · 续2/);
 await receive(3,62,'下一条');await receive(4,63,'two');await receive(5,64,'two');
 assert.equal(stored.length,3);assert.equal(stored[2].title,'微信记录#2');
 archived=true;await checkArchive(o);assert.equal(numberStatus(o).next,3);
 complete=true;await checkArchive(o);assert.equal(numberStatus(o).next,1);
 const fresh=createCipheriv('aes-128-ecb',key,null);
 payload=Buffer.concat([fresh.update('next-image'),fresh.final()]);
 await receive(6,130,'',true,true);
 await receive(7,129.9,'caption',false,true);
 await receive(8,132,'additional');
 assert.equal(o.rows('SELECT COUNT(*) n FROM events')[0].n,8);
 assert.deepEqual(stored.slice(-3).map(x=>x.title),['微信记录#1 · 图片1.jpg','微信记录#1 · 续2','微信记录#1 · 续3']);
 assert.equal(numberStatus(o).next,2);db.close();
});
