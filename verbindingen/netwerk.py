"""Reads the pieces, the straight jumps and the shared journeys from a finished build, and writes the jobs for zoek.py, most useful first.
  WERK=/tmp/werk python3 verbindingen/netwerk.py <build folder with reizen.json>"""
import json,os,sys,pickle,collections as C,numpy as np,csv,math
from zoek import decode,hav
D=os.path.join(os.environ.get('WERK','/tmp/werk'),''); P=sys.argv[1]+'/'; net=json.load(open(P+'net.json')); n0=len(net); net+=json.load(open(P+'knoop-net.json')); p={}
jump=lambda i:net[i][4]==3 and i>=n0 # in net.json a 3 is the short hook of a tour or a harbour, in knoop-net.json it is a straight jump; a 4 is a jump that the junctions replaced
net=[[*e[:4],99 if jump(i) else e[4],*e[5:]] for i,e in enumerate(net) if e[4]!=4 or i>=n0]
def f(x):
    p.setdefault(x,x)
    while p[x]!=x: p[x]=p[p[x]]; x=p[x]
    return x
for e in net:
    if e[4]!=99 and len(e)<8: p[f(e[0])]=f(e[1])
km=C.Counter(); real=C.Counter()
for e in net:
    if e[4]!=99: km[f(e[0])]+=e[2]/1000
    if e[4]==0: real[f(e[0])]+=e[2]/1000
L=[decode(e[6]) for e in net]; keep=[i for i,e in enumerate(net) if e[4] in(0,2,5)]; bb=np.array([(min(q[0] for q in L[i]),min(q[1] for q in L[i]),max(q[0] for q in L[i]),max(q[1] for q in L[i])) for i in keep])
tl=[]
for r in json.load(open(P+'reizen.json'))['reizen']:
    for v,_,l in r['delen']:
        if v!='fiets': continue
        q=decode(l); tl+=[q[k:k+60] for k in range(0,len(q)-1,59)]
tl=[t for t in tl if len(t)>1]; tb=np.array([(min(q[0] for q in t),min(q[1] for q in t),max(q[0] for q in t),max(q[1] for q in t)) for t in tl])
pickle.dump(dict(bb=bb,comp=[f(net[i][0]) for i in keep],g=[net[i][6] for i in keep],tb=tb,tl=tl),open(D+'netwerk.pickle','wb'))
J=[]
for i,e in enumerate(net):
    if e[4]!=99: continue
    a,b=L[i][0],L[i][-1]; A,B=f(e[0]),f(e[1])
    if km[A]>km[B]: a,b,A,B=b,a,B,A
    J.append(dict(id=f'{a[1]:.3f}_{a[0]:.3f}_{b[1]:.3f}_{b[0]:.3f}',a=[a[1],a[0]],b=[b[1],b[0]],A=A,B=B,m=e[2],km=round(min(km[A],km[B]),1),bew=round(min(real[A],real[B]),1)))
json.dump(J,open(D+'sprongen.json','w')); print(len(J),'jumps',len(km),'pieces',len(tl),'track parts')
J=[j for j in J if 500<=j['m']<=60000]; J.sort(key=lambda j:-j['km']/(j['m']/1000+3)); json.dump(J,open(D+'jobs.json','w')); print(len(J),'jobs')
