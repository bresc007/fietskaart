"""Lines of the hand-picked routes in mooi/routes.json, from the weekly OpenStreetMap planet file (all named bicycle and
mtb routes in the world, also regional and local ones). About 15 minutes, 5 GB of disk. Restartable: chunks are kept in --work.
  pip install osmium numpy
  python3 pipeline/fetch_named.py --work named-work --out raw/lines.json
"""
import argparse, collections as C, gc, hashlib, json, multiprocessing, os, pickle, subprocess, sys, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed
import numpy as np, osmium
from osmium.osm import NODE, WAY, RELATION
import fetch_planet as F
ids = None

def work(job):
    url,size,a,b,what,out=job; f=F.tmpfile(url,F.blobs(url,size,a,b),'d')
    try:
        if what=='r':
            o=[(r.id,dict(r.tags),[(m.type,m.ref,m.role) for m in r.members if m.type!='n']) for r in osmium.FileProcessor(f,RELATION).with_filter(osmium.filter.TagFilter(('route','bicycle'),('route','mtb')))]
            with open(out+'.tmp','wb') as h: pickle.dump(o,h)
            os.replace(out+'.tmp',out); return b-a
        if what=='w':
            wi,ln,ns=[],[],[]
            for w in osmium.FileProcessor(f,WAY).with_filter(ids.id_filter()):
                n=[x.ref for x in w.nodes]; wi.append(w.id); ln.append(len(n)); ns+=n
            r=dict(id=np.array(wi,'i8'),len=np.array(ln,'i4'),n=np.array(ns,'i8'))
        else:
            i,x,y=[],[],[]
            for n in osmium.FileProcessor(f,NODE).with_filter(ids.id_filter()): i.append(n.id); y.append(n.location.lat); x.append(n.location.lon)
            r=dict(id=np.array(i,'i8'),x=np.array(x,'f4'),y=np.array(y,'f4'))
    finally: os.remove(f)
    np.savez(out+'.tmp.npz',**r); os.replace(out+'.tmp.npz',out); return b-a
def stage(what,a,b,url,size,want,WD):
    global ids
    if want is not None:
        ids=osmium.IdTracker(); add=ids.add_way if what=='w' else ids.add_node
        for i in want: add(int(i))
    cuts=[(x,min(b,x+F.CHUNK)) for x in range(a,b,F.CHUNK)]; outs=[f'{WD}/{what}-{x}.npz' for x,_ in cuts]
    jobs=[(url,size,x,y,what,o) for (x,y),o in zip(cuts,outs) if not os.path.exists(o)]; t=time.time(); done=0; gc.collect(); gc.freeze()
    with ProcessPoolExecutor(10,mp_context=multiprocessing.get_context('fork')) as ex:
        for i,f in enumerate(as_completed([ex.submit(work,j) for j in jobs])):
            done+=f.result()
            if i%20==0: print(what,i+1,len(jobs),f'{done/1e6/(time.time()-t):.0f} MB/s',flush=True)
    return outs
def down(R,i,seen):
    if i in seen or i not in R: return
    seen.add(i)
    for k,r,role in R[i][1]:
        if k=='w': yield r
        else: yield from down(R,r,seen)

def km(a):
    r=np.radians(a); d=np.diff(r,axis=0); c=np.cos((r[1:,1]+r[:-1,1])/2); return float(np.hypot(d[:,0]*c,d[:,1]).sum()*6371)
def simp(a,tol=6e-4):
    keep=np.zeros(len(a),bool); keep[[0,-1]]=1; st=[(0,len(a)-1)]; k=np.cos(np.radians(a[:,1].mean())); b=a*[k,1]
    while st:
        i,j=st.pop()
        if j-i<2: continue
        d=b[j]-b[i]; L=(d@d); v=b[i+1:j]-b[i]; t=np.clip(v@d/L,0,1)[:,None] if L else 0; q=np.hypot(*(v-t*d).T); m=int(q.argmax())
        if q[m]>tol: m+=i+1; keep[m]=1; st+=[(i,m),(m,j)]
    return a[keep]
def main():
    p=argparse.ArgumentParser(); p.add_argument('--work',default='named-work'); p.add_argument('--out',default='raw/lines.json'); p.add_argument('--key'); opt=p.parse_args()
    key=opt.key or subprocess.run([sys.executable,F.__file__,'--print-key'],capture_output=True,text=True,check=True).stdout.strip()
    WD=os.path.join(opt.work,os.path.basename(key).split('.')[0]); os.makedirs(WD,exist_ok=True); url=F.BUCKET+key
    size=int(urllib.request.urlopen(urllib.request.Request(url,method='HEAD')).headers['Content-Length']); bf=WD+'/bounds.json'
    if not os.path.exists(bf):
        rb=F.boundary(url,size,size//2,size,'r'); wb=F.boundary(url,size,0,rb,'wr'); json.dump([wb,rb],open(bf,'w'))
    wb,rb=json.load(open(bf)); R={i:(t,m) for o in stage('r',rb,size,url,size,None,WD) for i,t,m in pickle.load(open(o,'rb'))}
    picked={i for e in json.load(open('mooi/routes.json')) for r in e['routes'] for i in r['osm']}; gone=picked-set(R)
    if gone: print('NA TE KIJKEN: niet meer in OpenStreetMap:',sorted(gone))
    W={i:list(dict.fromkeys(down(R,i,set()))) for i in picked-gone}; want={w for v in W.values() for w in v}; print(len(W),'routes,',len(want),'ways',flush=True)
    tag=hashlib.sha1(repr(sorted(want)).encode()).hexdigest()[:8]; WL=os.path.join(WD,tag); os.makedirs(WL,exist_ok=True); ways={} # another list of routes needs other chunks
    for o in stage('w',wb,min(size,rb+F.CHUNK),url,size,want,WL):
        z=np.load(o); off=np.concatenate([[0],np.cumsum(z['len'])]); n=z['n']
        for k,i in enumerate(z['id']): ways[int(i)]=n[off[k]:off[k+1]]
    nn=np.unique(np.concatenate(list(ways.values()))); X=np.full(len(nn),np.nan); Y=X.copy()
    for o in stage('n',0,min(size,wb+F.CHUNK),url,size,nn,WL):
        z=np.load(o)
        if len(z['id']): p=np.searchsorted(nn,z['id']); X[p]=z['x']; Y[p]=z['y']
    out={}
    for i,ws in W.items():
        segs=[ways[w] for w in ws if w in ways and len(ways[w])>1]; ch=[]; ends=C.defaultdict(list)
        for s in segs: ends[s[0]].append(id(s)); ends[s[-1]].append(id(s))
        by={id(s):s for s in segs}; used=set(); total=0
        for s in segs:
            if id(s) in used: continue
            used.add(id(s)); c=list(s)
            for side in (0,1):
                while 1:
                    e=c[-1]; nx=next((x for x in ends[e] if x not in used),None)
                    if nx is None: break
                    used.add(nx); y=list(by[nx]); y=y if y[0]==e else y[::-1]; c+=y[1:]
                c.reverse()
            p=np.searchsorted(nn,np.array(c)); a=np.stack([X[p],Y[p]],1); a=a[~np.isnan(a[:,0])]
            if len(a)>1: total+=km(a); ch.append(a)
        # drop crumbs, but never everything
        big=[a for a in ch if km(a)>.4] or ch
        out[i]={'km':round(total,1),'net':R[i][0].get('network'),'name':R[i][0].get('name') or R[i][0].get('ref'),'web':R[i][0].get('website'),'lines':[[[round(float(x),4),round(float(y),4)] for x,y in simp(a)] for a in big]}
    os.makedirs(os.path.dirname(opt.out) or '.',exist_ok=True); json.dump(out,open(opt.out,'w')); print(len(out),'lines')

if __name__=='__main__': main()
