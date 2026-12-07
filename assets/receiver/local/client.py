import json, re, urllib.request, urllib.error, socket
from .secure import PRIVATE, load_secret
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):return None
class Client:
    def __init__(self):
        self.cfg=load_secret('client.dpapi')
        self.origin=load_secret('endpoint.dpapi')['url']
        if not re.fullmatch(r'https://__WORKER__\.[a-z0-9-]+\.workers\.dev',self.origin):
            raise ValueError('endpoint')
        self.net=urllib.request.build_opener(NoRedirect)
    def call(self,op,**params):
        role='SYNC' if op in {'list','ack','read'} else 'ADMIN'
        req=urllib.request.Request(self.origin+'/v1/'+op,data=json.dumps(params).encode(),headers={'Authorization':'Bearer '+self.cfg[role],'Content-Type':'application/json','User-Agent':'ClawInbox-Sync/1.0'})
        try:
            with self.net.open(req,timeout=130) as res:
                raw=res.read(8*1024*1024)
                return raw if op=='read' else json.loads(raw)
        except urllib.error.HTTPError as e:
            try:err=json.loads(e.read(300)).get('error')
            except Exception:err=''
            raise RuntimeError('HTTP '+str(e.code)+' '+(err if isinstance(err,str) and re.fullmatch('[a-z0-9_-]{1,70}',err) else '')) from None
        except (OSError,socket.timeout) as e:raise RuntimeError('network_'+type(e).__name__) from None
if __name__=='__main__':
    import sys
    if len(sys.argv)!=2 or sys.argv[1] not in ['status','pause','resume','selftest','canary']:raise SystemExit('status / pause / resume / selftest / canary')
    print(json.dumps(Client().call(sys.argv[1]),ensure_ascii=False))
