"""Windows DPAPI for per-user local configuration. No secrets are written to stdout."""
from pathlib import Path
import os, base64, json, ctypes, secrets
from ctypes import wintypes
ROOT=Path(__file__).resolve().parents[1]
PRIVATE=ROOT/'.private'
class Blob(ctypes.Structure):
    _fields_=[('size',wintypes.DWORD),('data',ctypes.c_void_p)]
def dpapi(raw,protect):
    inp=ctypes.create_string_buffer(raw)
    src=Blob(len(raw),ctypes.addressof(inp));dst=Blob()
    call=ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not call(ctypes.byref(src),None,None,None,None,1,ctypes.byref(dst)):raise OSError('dpapi')
    try:return ctypes.string_at(dst.data,dst.size)
    finally:ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(dst.data))
def write_secret(name,data):
    path=PRIVATE/name
    tmp=PRIVATE/(name+'.'+secrets.token_hex(4))
    tmp.write_bytes(dpapi(json.dumps(data).encode(),True))
    os.replace(tmp,path)
def load_secret(name):
    return json.loads(dpapi((PRIVATE/name).read_bytes(),False))
def generate():
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives import serialization as s
    if (PRIVATE/'client.dpapi').exists():return
    private=rsa.generate_private_key(public_exponent=65537,key_size=3072)
    b64=lambda data:base64.b64encode(data).decode()
    conf={'ADMIN':b64(secrets.token_bytes(32)),'SYNC':b64(secrets.token_bytes(32)),'SERVICE_KEY':b64(secrets.token_bytes(32)),
          'RECEIVE_PUBLIC':b64(private.public_key().public_bytes(s.Encoding.DER,s.PublicFormat.SubjectPublicKeyInfo)),
          'PRIVATE':b64(private.private_bytes(s.Encoding.DER,s.PrivateFormat.PKCS8,s.NoEncryption()))}
    write_secret('client.dpapi',conf)
def deploy(dry_run):
    import subprocess, tempfile, re
    PRIVATE.mkdir(exist_ok=True)
    if not (PRIVATE/'client.dpapi').is_file() and (PRIVATE/'cloud.dpapi').exists():raise RuntimeError('recover original private key before redeploy')
    generate()
    cfg=load_secret('client.dpapi')
    path=PRIVATE/'cloud-auth/config.json'
    if path.is_file():
        auth=json.loads(path.read_text(encoding='utf-8-sig'))
        original=json.loads((Path.home()/'.board-cli/config.json').read_text(encoding='utf-8-sig'))
        if auth.get('publicBaseUrl','https://board.antdigital.com')!='https://board.antdigital.com' or original['token']==auth['token'] or not auth['token'].startswith('brd_'):raise ValueError('independent Board authorization required')
        write_secret('cloud.dpapi',auth)
        if load_secret('cloud.dpapi')==auth:path.unlink()
    token=load_secret('cloud.dpapi')['token']
    cfg.pop('PRIVATE');cfg['BOARD_KEY']=token
    cf=ROOT/'node_modules/.bin/cf.cmd'
    subs=subprocess.run([cf,'accounts','subscriptions','get'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,cwd=ROOT,timeout=45)
    if json.loads(subs.stdout)!=[]:raise RuntimeError('verify-free-plan')
    with tempfile.NamedTemporaryFile('w',suffix='.json',dir=PRIVATE,delete=False) as f:json.dump(cfg,f)
    try:
        args=[cf,'deploy','--secrets-file',f.name]+(['--dry-run'] if dry_run else [])
        p=subprocess.run(args,cwd=ROOT,capture_output=True,timeout=210,env={**os.environ,'CI':'1','NO_COLOR':'1'})
        out=(p.stdout+p.stderr).decode('utf8','replace')
        for value in cfg.values():out=out.replace(value,'***')
        print(re.sub(r'brd_[a-zA-Z0-9_-]+|\b[a-f0-9]{32}\b','***',out)[-2000:])
        if p.returncode:raise SystemExit(p.returncode)
    finally:Path(f.name).unlink(missing_ok=True)
if __name__=='__main__':
    import sys
    if sys.argv[1:] not in [['--dry-run'],['--deploy']]:raise SystemExit('explicit --dry-run / --deploy required')
    deploy('--dry-run' in sys.argv)
