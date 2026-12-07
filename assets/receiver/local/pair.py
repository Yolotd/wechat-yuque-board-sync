"""Pair the owner's account. QR and phone PIN never enter application logs."""
from .client import Client
from .secure import PRIVATE,ROOT
import subprocess,time,getpass,sys,os
def pair():
    c=Client()
    if c.call('status')['bound'] and not c.call('status')['paused']:raise SystemExit('already_bound')
    qr=c.call('pair')['qr']
    if not isinstance(qr,str) or not qr or len(qr)>3500:raise SystemExit('invalid_qr')
    file=PRIVATE/'微信扫码.png'
    subprocess.run(['node','--input-type=module','-e',"""import QRCode from 'qrcode';import fs from 'node:fs';
    await QRCode.toFile(process.argv[1],fs.readFileSync(0,'utf8'),{width:380,margin:4,errorCorrectionLevel:'M'});""",str(file)],input=qr.encode(),cwd=ROOT,check=True)
    if '--window' in sys.argv:os.startfile(file)
    print('qr_ready',flush=True)
    until=time.monotonic()+270;pin=None;last=None;failures=0
    try:
        while time.monotonic()<until:
            try:
                result=c.call('scan',pin=pin);failures=0;pin=None
            except RuntimeError as e:
                failures+=1
                if failures>5:raise
                time.sleep(2);continue
            status=result['status']
            if last!=status:print(status,flush=True);last=status
            if status=='confirmed':return
            if status=='pin':
                if '--window' in sys.argv:
                    from tkinter import Tk,simpledialog
                    root=Tk();root.withdraw();root.attributes('-topmost',True)
                    pin=simpledialog.askstring('微信 ClawBot','请在此窗口输入微信手机端显示的数字验证码',show='*',parent=root)
                    root.destroy()
                else:pin=getpass.getpass('Please enter the phone PIN: ')
                if not pin:raise SystemExit('canceled')
            elif status not in ('wait','scaned'):raise SystemExit('not_bound')
            time.sleep(1.5)
        raise SystemExit('expired')
    finally:file.unlink(missing_ok=True)
if __name__=='__main__':pair()
