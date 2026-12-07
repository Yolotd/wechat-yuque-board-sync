from __future__ import annotations
import argparse
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import time
import unicodedata
TZ = timezone(timedelta(hours=8))

class LocalWikiError(ValueError):
    """A safe error code; never include submitted text or credentials."""

def digest(data):
    return hashlib.sha256(data).hexdigest()

def sensitive(text):
    text = unicodedata.normalize('NFKC', text)
    text = re.sub('[\\u200b-\\u200f\\u2060\\ufeff]', '', text)
    patterns = {'phone': '(?<!\\d)(?:\\+?86[\\s-]*)?1[3-9](?:[\\s-]*\\d){9}(?!\\d)|(?<!\\d)0\\d{2,3}[\\s-]*[2-9]\\d{6,7}(?!\\d)|(?<!\\w)\\+\\d[\\d\\s().-]{7,}\\d', 'identity-or-card': '(?<!\\d)\\d{15,19}[Xx]?(?!\\d)', 'email': '[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}', 'credential': '(?:password|passwd|secret|api[_ -]?key|access[_ -]?token|密码|口令|密钥|验证码|校验码|短信码)\\s*(?:[:=：]|是|为|is)?\\s*[^\\s，。；;]+', 'account': '(?:账号|帐号|账户|卡号|银行卡号|微信号|微信ID|wxid|account|username|user[_ -]?id)\\s*(?:[:=：]|是|为)?\\s*[^\\s，。；;]+', 'address': '(?:住址|家庭地址|收货地址|收件地址|门牌地址|我住在|住在|家在)\\s*[:：=]?\\s*[^\\s，。；;]+|[\\u4e00-\\u9fff]{2,30}(?:路|街|巷|弄)\\s*[\\d零〇一二两三四五六七八九十百千万]+号|[\\u4e00-\\u9fff]{2,30}(?:小区|花园|公寓)\\s*[\\d零〇一二两三四五六七八九十百千万]+(?:栋|幢|号楼|单元|室)'}
    return next((name for name, pattern in patterns.items() if re.search(pattern, text, re.I)), None)

def parse_time(value):
    try:
        result = datetime.fromisoformat(value)
        if result.tzinfo is None:
            raise ValueError()
        return result.astimezone(TZ)
    except (TypeError, ValueError):
        raise LocalWikiError('invalid-time') from None

class LocalWiki:

    def __init__(self, root, clock=None):
        self.root = Path(os.path.abspath(root))
        self.clock = clock or (lambda: datetime.now(TZ))
        self._safe(self.root)
        if not self.root.is_dir():
            raise LocalWikiError('root-must-exist')
        self.work = self.root / '.自动整理'
        self.state_path = self.work / 'local-wiki-state.json'

        self.batch = self.now().strftime('%Y%m%d-%H%M%S-%f') + '-' + secrets.token_hex(4)

    def now(self):
        return parse_time(self.clock().isoformat())

    def _safe(self, path):
        path = Path(os.path.abspath(path))
        if not path.is_relative_to(self.root):
            raise LocalWikiError('path-outside-root')
        for part in (path, *path.parents):
            try:
                info = part.lstat()
            except FileNotFoundError:
                continue
            if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 1024:
                raise LocalWikiError('linked-path-refused')
            if stat.S_ISREG(info.st_mode) and info.st_nlink > 1:
                raise LocalWikiError('hardlinked-file-refused')
        return path

    def _read(self, path):
        path = self._safe(path)
        return path.read_bytes() if path.exists() else None

    def _mkdir(self, path):
        self._safe(path).mkdir(parents=True, exist_ok=True)
        self._safe(path)

    def _new_file(self, path, data):
        path = self._safe(path)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0)
        with os.fdopen(os.open(path, flags, 384), 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())

    def _backup(self, path, old):
        folder = self.root / '.历史版本' / (self.now().strftime('%Y-%m-%d') + '-本地LLM-Wiki') / '本地工具' / '运行' / self.batch
        self._mkdir(folder)
        backup = folder / (path.name + '-' + secrets.token_hex(6) + '.bak')
        data = old if old is not None else (json.dumps({'path': path.relative_to(self.root).as_posix(), 'existed': False}, ensure_ascii=False) + '\n').encode()
        self._new_file(backup, data)
        if self._read(backup) != data:
            raise LocalWikiError('backup-verification-failed')

    def _write(self, path, data, expected_old=...):
        path = self._safe(path)
        self._mkdir(path.parent)
        old = self._read(path)
        if expected_old is not ... and old != expected_old:
            raise LocalWikiError('concurrent-file-change')
        if old == data:
            return
        self._backup(path, old)
        temp = path.with_name(path.name + '.' + secrets.token_hex(8) + '.tmp')
        try:
            self._new_file(temp, data)
            if self._read(path) != old:
                raise LocalWikiError('concurrent-file-change')
            self._safe(path)
            self._safe(temp)
            os.replace(temp, path)
            if os.name != 'nt':
                fd = os.open(path.parent, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
            if self._read(path) != data:
                raise LocalWikiError('write-verification-failed')
        finally:
            if self._safe(temp).exists():
                temp.unlink()

    @contextmanager
    def locked(self):
        self._mkdir(self.work)
        path = self._safe(self.work / 'local-wiki.lock')
        if not path.exists():
            self._backup(path, None)
        fd = os.open(path, os.O_RDWR | os.O_CREAT | getattr(os, 'O_NOFOLLOW', 0), 384)
        acquired = False
        try:
            deadline = time.monotonic() + 20
            while not acquired:
                try:
                    if os.name == 'nt':
                        import msvcrt
                        os.lseek(fd, 0, os.SEEK_SET)
                        msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl
                        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    acquired = True
                except OSError:
                    if time.monotonic() >= deadline:
                        raise LocalWikiError('local-lock-timeout') from None
                    time.sleep(0.025)
            self._safe(path)
            yield
        finally:
            if acquired:
                if os.name == 'nt':
                    import msvcrt
                    os.lseek(fd, 0, os.SEEK_SET)
                    msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)

    def ingest(self, payload):
        # Stable event key is stored only in the local daily note. Verify its exact contents on retry.
        date_key = date.fromisoformat(payload['day']).isoformat()
        event = payload['event_id']
        if not re.fullmatch(r'claw\.[a-p]{64}',event):
            raise LocalWikiError('bad-event')
        note = payload['text']
        if not note or sensitive(note) or '\x00' in note:
            raise LocalWikiError('bad-local-note')
        key = digest(event.encode())
        target = self.root/'收件箱'/(date_key+'.md')
        mark = '<!-- receipt '+key+' -->'
        with self.locked():
            old = self._read(target)
            text = old.decode('utf-8-sig') if old else '# '+date_key+'\n'
            m = re.search(r'(?m)^## E(\d+) '+re.escape(mark)+r'$' ,text)
            if m:
                if not text[m.end():].startswith('\n\n'+note+'\n'):
                    raise LocalWikiError('original-changed')
                idx = int(m[1])
            else:
                idx = max([0]+[int(n) for n in re.findall(r'(?m)^## E(\d+) ',text)])+1
                block = f'\n## E{idx:03d} '+mark+'\n\n'+note+'\n'
                raw = (old or text.encode())+block.encode()
                self._write(target,raw,expected_old=old)
                if self._read(target)!=raw:
                    raise LocalWikiError('readback')
            return {'path':target.relative_to(self.root).as_posix(),'entry':idx,'duplicate':bool(m)}
