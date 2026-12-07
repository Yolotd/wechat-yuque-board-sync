import {DurableObject} from 'cloudflare:workers';
import {Buffer} from 'node:buffer';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {equal,box,unbox,digest,seal,open} from './core.mjs';
import {pair,scan} from './weixin.mjs';
import {poll,drain,removeParts} from './pipeline.mjs';
import {upload} from './board.mjs';
import {checkArchive,numberStatus} from './numbers.mjs';

const scopes={admin:['status','pair','scan','pause','resume','selftest','canary','diagnose'],sync:['list','read','ack']};
export function problem(e){
  const detail=String(e?.message);
  return /^(?:wx_|board_|bad_|no_|untrusted_|invalid_|queue_|media_|service_|check_)[a-z0-9_-]{1,55}$/.test(detail)?detail:'operation_failed';
}
function response(data,status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
export default {
  async fetch(req,env){
    const path=new URL(req.url).pathname;
    if(req.method!=='POST'||!/^\/v1\/[a-z]+$/.test(path))return response({error:'not_found'},404);
    const op=path.slice(4), token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    if(!(scopes.admin.includes(op)&&equal(token,env.ADMIN))&&!(scopes.sync.includes(op)&&equal(token,env.SYNC)))return response({error:'unauthorized'},401);
    if(Number(req.headers.get('content-length'))>8192)return response({error:'limit'},413);
    try{
      const raw=await req.text();if(raw.length>8192)return response({error:'limit'},413);
      const result=await env.INBOX.getByName('personal').handle(op,JSON.parse(raw||'{}'));
      if(op==='read' && result instanceof ArrayBuffer)return new Response(result,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'}});
      return response(result);
    }catch(e){return response({error:problem(e)},502)}
  },
  async scheduled(_,env){await env.INBOX.getByName('personal').watchdog()}
};
export class Inbox extends DurableObject{
  constructor(ctx,env){
    super(ctx,env);
    this.sql=ctx.storage.sql;this.key=Buffer.from(env.SERVICE_KEY,'base64');
    this.sql.exec('CREATE TABLE IF NOT EXISTS config(k TEXT PRIMARY KEY,v TEXT NOT NULL)');
    this.sql.exec("CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,stage TEXT NOT NULL,secret TEXT,envelope TEXT,proof TEXT,attempt INTEGER DEFAULT 0,again INTEGER DEFAULT 0,error TEXT)");
    this.sql.exec('CREATE INDEX IF NOT EXISTS progress ON events(stage,again)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS fingerprints(fp TEXT PRIMARY KEY,original TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS parts(id TEXT,n INTEGER,bytes BLOB NOT NULL, PRIMARY KEY(id,n))');
  }
  rows(q,...v){return this.sql.exec(q,...v).toArray()}
  get(k){const row=this.rows('SELECT v FROM config WHERE k=?',k)[0];return row?unbox(this.key,row.v,k):null}
  set(k,v){this.sql.exec('INSERT OR REPLACE INTO config VALUES (?,?)',k,box(this.key,v,k))}
  async wrap(key){
    const pub=await crypto.subtle.importKey('spki',Buffer.from(this.env.RECEIVE_PUBLIC,'base64'),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
    return Buffer.from(await crypto.subtle.encrypt({name:'RSA-OAEP'},pub,key)).toString('base64');
  }
  async handle(op,data){
    if(op==='status')return {revision:17,mediaCheck:this.get('lastMediaCheck'),receipts:numberStatus(this),indexed:this.rows('SELECT COUNT(*) n FROM fingerprints')[0].n,lastDuplicate:this.get('lastDuplicate'),lastSkip:this.get('lastSkip'),bound:!!this.get('auth'),paused:!!this.get('paused'),lastPoll:this.get('last'),error:this.get('error'),
       failures:this.rows("SELECT seq,stage,error,attempt FROM events WHERE error IS NOT NULL ORDER BY seq DESC LIMIT 10"),
       counts:this.rows('SELECT stage,COUNT(*) AS n FROM events GROUP BY stage'),bytes:this.sql.databaseSize};
    if(op==='selftest'){
      const k=randomBytes(16),x=createCipheriv('aes-128-ecb',k,null),y=createDecipheriv('aes-128-ecb',k,null);
      const z=Buffer.concat([x.update(Buffer.from('hello')),x.final()]);
      const a=Buffer.concat([y.update(z),y.final()]).toString();
      const trial=seal(this.key,Buffer.from('hello'),'self');
      return {crypto:a==='hello'&&open(this.key,trial,'self').toString()===a&&!!(await this.wrap(this.key))};
    }
    if(op==='diagnose'){
      const result={};
      for(const [target,url] of [['board','https://board.antdigital.com/api/v1/auth/me'],['wx','https://ilinkai.weixin.qq.com/']]){
        try{
          const r=await fetch(url,{redirect:'manual',headers:{'User-Agent':'ClawInbox/1.0'},signal:AbortSignal.timeout(15000)});
          result[target]={status:r.status,type:r.headers.get('content-type')?.slice(0,50),redirect:!!r.headers.get('location')};
          await r.body?.cancel();
        }catch(e){result[target]={name:e.name,code:problem(e)}}
      }
      return result;
    }
    if(op==='canary'){
      // Fixed, synthetic, owner-only streaming check. No caller-provided URL, content or destination.
      const raw=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGOUyuhkwAaYsIoOWgkA1RsBG1B3Ay8AAAAASUVORK5CYII=','base64');
      const sample={name:'stream-test.png',title:'[本地] ClawBot 联通校验 · 云端分块样本.png',mime:'image/png',
        key:'stream-test-1',size:raw.length,sha:digest(raw),body:()=>new ReadableStream({start(c){
          c.enqueue(raw.subarray(0,11));c.enqueue(raw.subarray(11));c.close();
        }})};
      return {board:await upload(this.env.BOARD_KEY,sample,fetch,this.get('lab'),ref=>this.set('lab',ref))};
    }
    if(op==='pair'){
      if(this.get('auth')&&!this.get('paused'))throw Error('service_already_bound');
      const r=await pair();this.set('ticket',r.ticket);return {qr:r.qr};
    }
    if(op==='scan'){
      const ticket=this.get('ticket'),r=await scan(ticket,data.pin);
      if(this.get('ticket')?.qr!==ticket?.qr)throw Error('service_pair_changed');
      if(r.ticket)this.set('ticket',r.ticket);
      if(r.auth){
        if(this.get('auth')?.user && this.get('auth').user!==r.auth.user)throw Error('service_owner_changed');
        this.ctx.storage.transactionSync(()=>{this.set('auth',r.auth);this.set('paused',false);this.set('ticket',null);this.set('cursor','');this.set('error',null);this.set('cooldown',null)});
        await this.ctx.storage.setAlarm(Date.now()+250);
      }
      return {status:r.status};
    }
    if(op==='pause'){this.set('paused',true);await this.ctx.storage.deleteAlarm();return {paused:true}}
    if(op==='resume'){this.set('paused',false);await this.watchdog();return {paused:false}}
    if(op==='list')return {items:this.rows("SELECT id,seq,envelope,stage!='done' AS pending FROM events WHERE envelope IS NOT NULL AND stage IN ('queued','reply','done') AND seq>? ORDER BY seq LIMIT 12",Number(data.after)||0)};
    if(op==='read'||op==='ack'){
      if(!/^[a-f0-9]{64}$/.test(data.id))throw Error('bad_id');
      const row=this.rows("SELECT stage,proof FROM events WHERE id=? AND envelope IS NOT NULL",data.id)[0];
      if(!row||(op==='ack'&&row.stage!=='done'))throw Error('bad_state');
      if(op==='read'){
        if(!Number.isSafeInteger(data.n)||data.n<0)throw Error('bad_part');
        const part=this.rows('SELECT bytes FROM parts WHERE id=? AND n=?',data.id,data.n)[0];
        if(!part)throw Error('bad_part');return part.bytes;
      }
      if(!equal(digest(String(data.proof)),row.proof))throw Error('bad_proof');
      this.ctx.storage.transactionSync(()=>{
        this.sql.exec("UPDATE events SET stage='released',secret=NULL,envelope=NULL,proof=NULL WHERE id=?",data.id);
        removeParts(this,data.id);
      });
      return {released:true};
    }
    throw Error('bad_action');
  }
  async watchdog(){
    if(this.get('auth')&&!this.get('paused')&&!this.running)this.ctx.waitUntil(checkArchive(this));
    if(!this.get('paused'))this.ctx.waitUntil(drain(this));
    if(this.get('auth')&&!this.get('paused')&&!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+500);
  }
  async alarm(){await poll(this)}
}
