"""Reads the loose pieces of regional routes from a finished build and writes jobs for zoek.py: for each piece the shortest gap to the rest,
piece by piece until all hang together. Most useful first.
  WERK=/tmp/werk python3 verbindingen/regio.py <build folder with streek/ and reizen.json> [shortest piece in km, default 2]"""
import json,glob,os,sys,pickle,collections as C,numpy as np
from scipy.spatial import cKDTree
from zoek import decode,hav
D=os.path.join(os.environ.get('WERK','/tmp/werk'),''); P=sys.argv[1]+'/'; MIN=float(sys.argv[2]) if len(sys.argv)>2 else 2; MAX=60000
rd=lambda f:json.load(open(P+f)); net=rd('net.json')+rd('knoop-net.json'); n0=len(net)
for f in sorted(glob.glob(P+'streek/*.json')):
    d=json.load(open(f))
    for q in ([d] if 'net' in d else d.values()): net+=q['net']
p={}
def find(x):
    p.setdefault(x,x)
    while p[x]!=x: p[x]=p[p[x]]; x=p[x]
    return x
for e in net: p[find(e[0])]=find(e[1]) # with the straight jumps: those are the work of netwerk.py
km=C.Counter()
for e in net: km[find(e[0])]+=e[2]/1000
main=km.most_common(1)[0][0]; keep=[i for i,e in enumerate(net) if e[4] in(0,2,5)]; L=[decode(net[i][6]) for i in keep]; comp=[0 if (c:=find(net[i][0]))==main else c for i in keep]
bb=np.array([(min(q[0] for q in l),min(q[1] for q in l),max(q[0] for q in l),max(q[1] for q in l)) for l in L]); tl=[]
for r in rd('reizen.json')['reizen']:
    for v,_,l in r['delen']:
        if v=='fiets': q=decode(l); tl+=[t for k in range(0,len(q)-1,59) if len(t:=q[k:k+60])>1]
tb=np.array([(min(q[0] for q in t),min(q[1] for q in t),max(q[0] for q in t),max(q[1] for q in t)) for t in tl]); pickle.dump(dict(bb=bb,comp=comp,g=[net[i][6] for i in keep],tb=tb,tl=tl),open(D+'netwerk-regio.pickle','wb'))
# points at most 400 m apart along every line
def dense(l):
    a=np.array(l); d=hav(a[:-1,1],a[:-1,0],a[1:,1],a[1:,0]); o=[a[:1]]
    for k,m in enumerate(d): n=int(m//400)+1; o.append(a[k]+(a[k+1]-a[k])*np.arange(1,n+1)[:,None]/n)
    return np.vstack(o)
X=[dense(l) for l in L]; c=np.repeat(np.array(comp),[len(x) for x in X]); X=np.vstack(X); r=np.radians(X); V=np.c_[np.cos(r[:,1])*np.cos(r[:,0]),np.cos(r[:,1])*np.sin(r[:,0]),np.sin(r[:,1])]*6371008.8
small=np.array([km[x]<MIN for x in c])&(c!=0); X,V,c=X[~small],V[~small],c[~small]; m=c==0; T0=cKDTree(V[m]); X0=X[m]; Vl,Xl,cl=V[~m],X[~m],c[~m]; T1=cKDTree(Vl); E=[]
d,i=T0.query(Vl,workers=-1)
for q in np.unique(cl): j=np.flatnonzero(cl==q); b=j[d[j].argmin()]; E.append((d[b],q,0,Xl[b],X0[i[b]]))
K=200; dd,ii=T1.query(Vl,k=K,workers=-1,distance_upper_bound=MAX); near={}
for a in range(len(Vl)):
    o=ii[a]; o=o[o<len(Vl)]; w=np.flatnonzero(cl[o]!=cl[a])
    if len(w):
        s=dd[a][w[0]]; t=o[w[0]]; k=tuple(sorted((cl[a],cl[t])))
        if k not in near or near[k][0]>s: near[k]=(s,cl[a],cl[t],Xl[a],Xl[t])
E+=near.values(); E.sort(key=lambda e:e[0]); u={}
def g(x):
    u.setdefault(x,x)
    while u[x]!=x: u[x]=u[u[x]]; x=u[x]
    return x
size=C.Counter({q:km[q] for q in np.unique(cl)}); size[0]=1e9; J=[]
for s,a,b,x,y in E:
    A,B=g(a),g(b)
    if A==B: continue
    if size[A]>size[B]: a,b,x,y,A,B=b,a,y,x,B,A
    win=min(size[A],size[B]); u[A]=B; size[B]+=size[A]
    if 200<=s<=MAX: J.append(dict(id=f'{x[1]:.3f}_{x[0]:.3f}_{y[1]:.3f}_{y[0]:.3f}',a=[round(float(x[1]),5),round(float(x[0]),5)],b=[round(float(y[1]),5),round(float(y[0]),5)],A=int(a),B=int(b),m=round(float(s)),km=round(float(win),1),bew=0,regio=1))
J.sort(key=lambda j:-j['km']/(j['m']/1000+3)); json.dump(J,open(D+'jobs-regio.json','w')); print(len(np.unique(cl)),'loose pieces,',len(J),'jobs,',round(sum(j['m'] for j in J)/1000),'km of gaps',C.Counter(next(h for h in(1,3,10,25,60) if j['m']<=h*1000) for j in J))
