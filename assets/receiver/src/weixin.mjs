import { randomBytes } from 'node:crypto';
import { trusted,parseUpdate,digest } from './core.mjs';
const ORIGIN='https://ilinkai.weixin.qq.com';
const app={'iLink-App-Id':'bot','iLink-App-ClientVersion':String(0x030000)};
export async function callWx(auth,method,payload,send=fetch){
  const url=new URL('/ilink/bot/'+method,trusted(auth?.base || ORIGIN));
  const headers={...app,'Content-Type':'application/json',AuthorizationType:'ilink_bot_token',
    'X-WECHAT-UIN':btoa(String(randomBytes(4).readUInt32BE()))};
  if(auth?.token){
    headers.Authorization='Bearer '+auth.token;
    payload={...payload,base_info:{channel_version:'3.0.0/clawinbox-1.0',bot_agent:'ClawInbox/1.0'}};
  }
  const res=await send(url.href,{method:'POST',headers,body:JSON.stringify(payload),redirect:'manual',
    signal:AbortSignal.timeout(method==='getupdates'?50000:18000)});
  if(!res.ok)throw Error('wx_http_'+res.status);
  const obj=parseUpdate(await res.text());
  if(obj.ret||obj.errcode)throw Error('wx_code_'+Number(obj.errcode||obj.ret));
  return obj;
}
export async function pair(send=fetch){
  const r=await callWx(null,'get_bot_qrcode?bot_type=3',{local_token_list:[]},send);
  if(!r.qrcode||!r.qrcode_img_content)throw Error('wx_no_qr');
  return {ticket:{qr:r.qrcode,host:ORIGIN,expires:Date.now()+280000},qr:r.qrcode_img_content};
}
export async function scan(ticket,pin,send=fetch){
  if(!ticket||ticket.expires<=Date.now())return {status:'expired'};
  const u=new URL('/ilink/bot/get_qrcode_status',trusted(ticket.host));u.searchParams.set('qrcode',ticket.qr);
  if(pin){if(!/^\d{4,10}$/.test(pin))throw Error('wx_pin');u.searchParams.set('verify_code',pin)}
  const r=await send(u.href,{headers:app,redirect:'manual',signal:AbortSignal.timeout(40000)});
  if(!r.ok)throw Error('wx_http_'+r.status);
  const data=await r.json();
  if(data.status==='confirmed'){
    if(!data.ilink_user_id||!data.ilink_bot_id||!data.bot_token)throw Error('wx_missing_identity');
    return {status:'confirmed',auth:{user:data.ilink_user_id,bot:data.ilink_bot_id,token:data.bot_token,base:trusted(data.baseurl||ORIGIN).origin}};
  }
  if(data.status==='scaned_but_redirect'&&data.redirect_host){
    return {status:'wait',ticket:{...ticket,host:trusted('https://'+data.redirect_host).origin}};
  }
  if(String(data.status).includes('need_verifycode'))return {status:'pin'};
  if(data.status==='verify_code_blocked')return {status:'expired'};
  return {status:['wait','scaned','expired','binded_redirect','canceled'].includes(data.status)?data.status:'unexpected'};
}
export function reply(auth,m,id,text,send=fetch){
  if(auth.user!==m.from_user_id||!m.context_token||m.group_id)throw Error('wx_untrusted_recipient');
  return callWx(auth,'sendmessage',{msg:{from_user_id:'',to_user_id:auth.user,
    client_id:'clawinbox-'+digest(id+'|'+text).slice(0,30),message_type:2,message_state:2,
    context_token:m.context_token,item_list:[{type:1,text_item:{text}}]}},send);
}
