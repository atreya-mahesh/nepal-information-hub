#!/usr/bin/env python3
"""Nepal Information Hub - send locally scraped data to the website's GitHub repository (Vercel then redeploys).

Use this when the scrapers run on your own computer (a Nepal IP), because nepalstock.com / nrb.org.np may refuse
GitHub's servers. Only changed files are uploaded, in one commit.

Setup once: create data/github_config.json (private; never upload it anywhere):
  {"owner": "atreya-mahesh", "repo": "nepal-information-hub", "branch": "main", "dir": "", "token": "github_pat_..."}
The token needs "Contents: Read and write" on the repository.

Run:  python scrapers/push_to_github.py --market --floorsheet --sources     (any combination; default = all data)
      python scrapers/push_to_github.py --code      the website itself (pages, scripts, styles) from the exported
                                                    website folder - run  python server.py --export  first
"""
import argparse, base64, datetime as dt, hashlib, json, os, re, sys, time
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
CFG = os.path.join(DATA, 'github_config.json')   # kept in the private data folder, never in scrapers/ or website/
NO_DOCS = False
FIELDS = ['sym', 'o', 'h', 'l', 'c', 'v', 't', 'vw', 'pc', 'tr', 'pct', 'hi52', 'lo52', 'a120', 'a180', 'ltp']


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


class Repo:
    def __init__(self, c):
        self.c = c; self.s = requests.Session()
        self.s.headers.update({'Authorization': 'Bearer ' + c['token'], 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'})
        self.base = os.environ.get('GITHUB_API', 'https://api.github.com') + f"/repos/{c['owner']}/{c['repo']}"

    def p(self, path):
        d = (self.c.get('dir') or '').strip('/')
        return f'{d}/{path}' if d else path

    def api(self, method, path, **kw):
        for i in range(6):
            try:
                r = self.s.request(method, self.base + path, timeout=300, **kw)
            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as e:   # dropped connection: wait and retry
                if i == 5:
                    raise
                log(f'  connection dropped ({type(e).__name__}), retrying in {10 * (i + 1)} s'); time.sleep(10 * (i + 1)); continue
            if r.status_code in (502, 503, 504) or (r.status_code == 403 and 'rate limit' in r.text.lower()):
                time.sleep(5 * (i + 1)); continue
            if r.status_code >= 400:
                raise RuntimeError(f'GitHub {r.status_code} {method} {path}: {r.text[:300]}')
            return r.json() if r.text else None
        raise RuntimeError('GitHub keeps failing: ' + path)

    def tree(self):
        ref = self.api('GET', f"/git/ref/heads/{self.c['branch']}")['object']['sha']
        commit = self.api('GET', f'/git/commits/{ref}')
        t = self.api('GET', f"/git/trees/{commit['tree']['sha']}?recursive=1")
        return ref, commit['tree']['sha'], {x['path']: x['sha'] for x in t.get('tree', []) if x['type'] == 'blob'}

    def raw(self, path):
        r = self.s.get(f"{self.base}/contents/{self.p(path)}", params={'ref': self.c['branch']}, headers={'Accept': 'application/vnd.github.raw+json'}, timeout=120)
        return r.content if r.status_code == 200 else None


def blob_sha(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()


def jbytes(o):
    return json.dumps(o, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def market_files(repo, months_back):
    p = os.path.join(DATA, 'market.json')
    if not os.path.exists(p):
        log('no data/market.json yet (run nepse_update.py --store local first)'); return {}
    m = json.load(open(p, encoding='utf-8')); days = m.get('days') or {}
    if not days:
        return {}
    last = max(days)[:7]; y, mo = int(last[:4]), int(last[5:7]); want = []
    for k in range(months_back):
        want.append(f'{y:04d}-{mo:02d}'); mo -= 1
        if mo == 0:
            y, mo = y - 1, 12
    out = {}
    for k in want:
        local = {d: r for d, r in days.items() if d.startswith(k)}
        if not local:
            continue
        rem = repo.raw(f'data/market/{k}.json')
        merged = dict(json.loads(rem).get('days', {})) if rem else {}
        merged.update(local)                                   # this computer wins for the days it has
        out[f'data/market/{k}.json'] = jbytes({'v': 1, 'fields': m.get('fields') or FIELDS, 'days': dict(sorted(merged.items()))})
    rix = repo.raw('data/market/index.json'); ix = json.loads(rix) if rix else {}
    months = sorted(set(ix.get('months', [])) | {k[len('data/market/'):-5] for k in out})
    if not rix or months != sorted(ix.get('months', [])):           # rewrite the index only when a month was added
        out['data/market/index.json'] = jbytes({**ix, 'v': 1, 'fields': m.get('fields') or FIELDS, 'months': months, 'updated': dt.datetime.now().isoformat(timespec='seconds'), 'source': 'nepalstock.com (from the admin computer)'})
    fp = os.path.join(DATA, 'market', 'fundamentals.json')
    if os.path.exists(fp):
        out['data/market/fundamentals.json'] = open(fp, 'rb').read()
    for sub, ext in (('statements', '.json'), ('docs/uploads', '.pdf')):   # reviewed statements and uploaded (actuarial) reports
        d_ = os.path.join(DATA, 'market', *sub.split('/'))
        for f in sorted(os.listdir(d_)) if os.path.isdir(d_) else []:
            if f.endswith(ext) and os.path.getsize(os.path.join(d_, f)) < 38 * 1024 * 1024:
                out[f'data/market/{sub}/{f}'] = open(os.path.join(d_, f), 'rb').read()
    pj = os.path.join(DATA, 'market', 'docs', 'public.json')
    if os.path.exists(pj):
        out['data/market/docs/public.json'] = open(pj, 'rb').read()
    cdir = os.path.join(DATA, 'market', 'company')      # one file per company (report PDFs stay on this computer)
    if os.path.isdir(cdir):
        for f in sorted(os.listdir(cdir)):
            if f.endswith('.json'):
                out['data/market/company/' + f] = open(os.path.join(cdir, f), 'rb').read()
    cp = os.path.join(DATA, 'market', 'companies.json')
    if os.path.exists(cp):
        out['data/market/companies.json'] = open(cp, 'rb').read()
    return out


def folder_files(sub):
    base = os.path.join(DATA, sub); out = {}
    for d, _, fs in os.walk(base):
        for f in fs:
            if f.endswith('.tmp'):
                continue
            full = os.path.join(d, f); rel = os.path.relpath(full, DATA).replace(os.sep, '/')
            if os.path.getsize(full) > 40e6:
                log('skip (over 40 MB):', rel); continue
            if NO_DOCS and rel.startswith('sources/files/'):
                continue
            out['data/' + rel] = open(full, 'rb').read()
    return out


def code_files():
    """the public website (everything in website/ except data/): pages, assets, scrapers, workflows, vercel.json"""
    base = os.path.join(ROOT, 'website'); out = {}
    if not os.path.isdir(base):
        log('No website folder: run  python server.py --export  first.'); return out
    for d, dirs, fs in os.walk(base):
        rel_d = os.path.relpath(d, base).replace(os.sep, '/')
        if rel_d == 'data' or rel_d.startswith('data/') or '__pycache__' in rel_d:
            dirs[:] = []; continue
        for f in fs:
            rel = f if rel_d == '.' else rel_d + '/' + f
            if f.endswith(('.pyc', '.tmp')) or re.search(r'github_config|secrets|wto_key', f):
                continue
            out[rel] = open(os.path.join(d, f), 'rb').read()
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--market', action='store_true'); ap.add_argument('--floorsheet', action='store_true'); ap.add_argument('--sources', action='store_true'); ap.add_argument('--code', action='store_true', help='upload the website code (pages, assets) from website/'); ap.add_argument('--news', action='store_true', help='upload the daily news files (data/news)')
    ap.add_argument('--no-docs', action='store_true', help='with --sources: leave out the downloaded documents (PDF, Word, Excel originals); charts and tables still go')
    ap.add_argument('--batch', type=int, default=120, help='files per commit (default 120; progress is kept if the connection drops)')
    ap.add_argument('--months', type=int, default=2, help='how many recent months of prices to send (default 2)')
    ap.add_argument('--config', default=CFG)
    a = ap.parse_args()
    global NO_DOCS
    NO_DOCS = a.no_docs
    if not (a.market or a.floorsheet or a.sources or a.code or a.news):
        a.market = a.floorsheet = a.sources = a.news = True
    if not os.path.exists(a.config):
        log(f'Missing {a.config}. Create it with owner, repo, branch, dir and token (see the top of this file).'); return 2
    c = json.load(open(a.config, encoding='utf-8')); c.setdefault('branch', 'main')
    repo = Repo(c)
    ref, base_tree, have = repo.tree()
    files = {}
    if a.market:
        files.update(market_files(repo, a.months))
    if a.floorsheet:
        fl = folder_files('floorsheet')
        rix = repo.raw('data/floorsheet/index.json')                 # keep days uploaded from elsewhere
        if rix and 'data/floorsheet/index.json' in fl:
            loc = json.loads(fl['data/floorsheet/index.json']); dates = {x['date'] for x in loc}
            loc += [x for x in json.loads(rix) if x.get('date') not in dates and repo.p(f"data/floorsheet/{x.get('date')}.json") in have]
            fl['data/floorsheet/index.json'] = jbytes(sorted(loc, key=lambda x: x['date']))
        files.update(fl)
    if a.sources:
        files.update(folder_files('sources'))
    if a.news and os.path.isdir(os.path.join(DATA, 'news')):
        files.update(folder_files('news'))
    if a.code:
        cf = code_files(); log(f'website code: {len(cf)} files'); files.update(cf)
    changed = {k: v for k, v in files.items() if have.get(repo.p(k)) != blob_sha(v)}
    log(f'{len(files)} files checked, {len(changed)} changed')
    if not changed:
        log('Website is already up to date.'); return 0
    items = sorted(changed.items()); done = 0
    for k0 in range(0, len(items), a.batch):           # one commit per batch, so a dropped connection loses at most one batch
        part = items[k0:k0 + a.batch]; tree = []
        for path, data in part:
            b = repo.api('POST', '/git/blobs', json={'content': base64.b64encode(data).decode(), 'encoding': 'base64'})
            tree.append({'path': repo.p(path), 'mode': '100644', 'type': 'blob', 'sha': b['sha']}); done += 1
            if done % 25 == 0:
                log(f'uploaded {done}/{len(items)}')
        t = repo.api('POST', '/git/trees', json={'base_tree': base_tree, 'tree': tree})
        cm = repo.api('POST', '/git/commits', json={'message': f"Data from admin computer {dt.datetime.now():%Y-%m-%d %H:%M} ({k0 // a.batch + 1}/{(len(items) - 1) // a.batch + 1})", 'tree': t['sha'], 'parents': [ref]})
        try:
            repo.api('PATCH', f"/git/refs/heads/{c['branch']}", json={'sha': cm['sha']})
        except RuntimeError as e:
            log('Someone else pushed at the same moment; run again.', e); return 1
        ref, base_tree = cm['sha'], t['sha']; log(f'saved {done}/{len(items)} files on GitHub')
    log(f'Pushed {len(changed)} files. The website updates in about a minute.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
