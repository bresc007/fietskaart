"""Scores every option, picks the best per jump and looks whether cyclists rode there in OpenStreetMap's public GPS traces.
  WERK=/tmp/werk python3 verbindingen/kies.py <folder from zoek.py> [most requests for traces, default 0]
Keep the requests low (a few hundred a week, one at a time): the OpenStreetMap API is meant for mappers. Answers are kept in WERK/gps."""
import json,glob,sys,os,time,urllib.request,re,csv,math,numpy as np,shapely,collections as C
from shapely import STRtree
D=os.path.join(os.environ.get('WERK','/tmp/werk'),''); os.makedirs(D+'gps',exist_ok=True); MAXQ=int(sys.argv[2]) if len(sys.argv)>2 else 0
WEIGHT=dict(rust=30,uitzicht=25,fietsers=20,wegdek=10,omweg=10,klim=5)
def parts(o,gps=None):
    r=o['km']/max(.3,o['straight']); c=1-(1-o['route'])*(1-o['ridden'])
    c=1-(1-c)*(1-.6*min(1,o.get('des',0)+o['cls'].get('cycleway',0)/(sum(o['cls'].values()) or 1))) # a cycle path, or a road that is officially meant for cyclists
    if gps is not None: c=1-(1-c)*(1-min(1,1.2*gps))
    return dict(rust=min(1,o['quiet']/.9),uitzicht=min(1,o['beauty']/.6),fietsers=c,wegdek=min(1,max(0,(o['surf']-.25)/.65)),omweg=min(1,max(0,(2.4-r)/1.2)),klim=min(1,max(0,(.14-o['steep'])/.08))*min(1,max(.3,(35-o['up']/max(o['km'],1))/20)))
score=lambda p:sum(WEIGHT[k]*v for k,v in p.items())
def hard(o,s):
    if o['prim']>.2 and o['km']>1.5: return 'te veel drukke weg'
    if o['primrun']>3000: return 'te lang stuk drukke weg'
    if o['km']>2.6*s/1000+3: return 'te grote omweg'
    if o['steep']>.2: return 'te steil'
N=0; last=0
def trace(line): # share of the line with a public GPS trace at cycling speed, and with any trace
    global N,last
    if NET_SPOREN is not None: # the archive on disk: no requests at all
        a=np.array(line); d=np.append(0,np.cumsum(np.hypot(np.diff(a[:,0])*math.cos(math.radians(a[0,1])),np.diff(a[:,1]))*111320)); s=np.arange(0,d[-1]+1,50); v=float(zoek.sporen(np.interp(s,d,a[:,0]),np.interp(s,d,a[:,1])).mean()); return v,v
    k=math.cos(math.radians(line[0][1])); L=shapely.LineString([(x*k,y) for x,y in line]); n=max(1,round(L.length*111.32/4)); pts=[]; cyc=[]; some=range(n) if n<=5 else [int((k+.5)*n/5) for k in range(5)]; seen=[]
    for i in some:
        q=shapely.ops.substring(L,i/n,(i+1)/n,True) if n>1 else L; b=q.bounds; seen.append(q); bb=','.join(f'{v:.4f}' for v in(b[0]/k-.001,b[1]-.0007,b[2]/k+.001,b[3]+.0007)); f=f'{D}gps/{bb}.json'
        if os.path.exists(f): d=json.load(open(f))
        else:
            if N>=MAXQ: return None
            time.sleep(max(0,1.2-(time.time()-last))); last=time.time(); N+=1
            try: t=urllib.request.urlopen(urllib.request.Request(f'https://api.openstreetmap.org/api/0.6/trackpoints?bbox={bb}&page=0',headers={'User-Agent':'fietskaart/0.1 (open source; +https://github.com/bresc007/fietskaart)'}),timeout=40).read().decode()
            except Exception as e:
                print('trace',e,flush=True)
                if getattr(e,'code',0) in(429,509,403): N=MAXQ
                return None
            d=[]
            for s in t.split('<trkseg>')[1:]:
                g=re.findall(r'<trkpt lat="([-\d.]+)" lon="([-\d.]+)"(?:/>|>\s*(?:<ele>[^<]*</ele>\s*)?(?:<time>([^<]*)</time>)?)',s); o=None; m=[]
                for la,lo,ti in g:
                    la,lo=float(la),float(lo); v=0
                    if ti:
                        T=time.mktime(time.strptime(ti[:19],'%Y-%m-%dT%H:%M:%S'))
                        if o and 0<T-o[2]<=60: v=111320*math.hypot(la-o[0],(lo-o[1])*k)/(T-o[2])*3.6
                        o=(la,lo,T)
                    m.append((round(lo,5),round(la,5),v))
                w=[x[2] for x in m if x[2]>2]; md=float(np.median(w)) if len(w)>4 else 0; d+=[(x,y,9<=md<=32) for x,y,_ in m] # only positions and yes or no are kept, no names
            json.dump(d,open(f,'w'))
        for x,y,c in d: pts.append((x*k,y)); (cyc.append((x*k,y)) if c else 0)
    s=shapely.points([q.interpolate(a).coords[0] for q in seen for a in np.arange(0,max(q.length,1e-9),100/111320)])
    cov=lambda P:float(np.mean(shapely.dwithin(s,shapely.MultiPoint(P),35/111320))) if P else 0.
    return cov(cyc),cov(pts)
import shapely.ops, zoek
NET_SPOREN=zoek.SP
towns=[(float(r[3]),float(r[2]),r[0],float(r[4] or 0)) for r in csv.reader(open(D+'plaatsen.tsv'),delimiter='\t',quoting=csv.QUOTE_NONE) if len(r)>4]; TT=STRtree(shapely.points([(t[0],t[1]) for t in towns]))
def town(x,y,no=None):
    b=None
    for i in TT.query(shapely.box(x-.35,y-.25,x+.35,y+.25)):
        t=towns[i]
        if t[2]==no: continue
        d=math.hypot((t[0]-x)*math.cos(math.radians(y)),t[1]-y)*111; v=d-1.5*math.log10(t[3]+100)
        if b is None or v<b[0]: b=(v,t[2])
    return b and b[1]
def hooks(j,o):
    r=[]
    for (x,y),c,p,n in((o['line'][0],j['A'],j['a'],0),(o['line'][-1],j['A'] if (o.get('alle') or j.get('alle')) else j['B'],j['b'],(o.get('alle') or j.get('alle',0)))):
        k=math.cos(math.radians(y)); L=[shapely.LineString([(X*k,Y) for X,Y in l]) for l in NET.lines(c,(x-.01/k,y-.01,x+.01/k,y+.01),n)]; d=min([111320*shapely.distance(shapely.Point(x*k,y),l) for l in L]+[111320*math.hypot((x-p[1])*k,y-p[0])]); r.append(d)
    return max(r)
def main():
    global NET; NET=zoek.Net()
    R=[json.load(open(f)) for f in glob.glob(sys.argv[1]+'/*.json')]; why=C.Counter(); L=[]
    for j in R:
        if j.get('fout'): why[j['fout']]+=1; continue
        ok=[(score(parts(o)),o) for o in j['opties'] if not hard(o,j['m']) and hooks(j,o)<400]
        if not ok: why[hard(j['opties'][0],j['m']) or 'haakt niet aan']+=1; continue
        ok.sort(key=lambda q:-q[0]); L.append((j,ok))
    L.sort(key=lambda q:-q[0]['km']/(q[0]['m']/1000+3)); G=[]
    from exporteer import goed
    past=lambda o,p:goed({**o,'delen':p,'score':score(p)})
    for j,ok in L:
        best=None
        for s,o in ok:
            if s<ok[0][0]-12: continue
            p=parts(o); t=None
            if NET_SPOREN is not None or (not past(o,p) and past(o,{**p,'fietsers':1}) and not(best and best[0])): # requests only where traces decide
                t=trace(o['line']); p=parts(o,t and t[0]*1.+.4*max(0,t[1]-t[0])) if t else p
            q=(past(o,p),score(p),o,p,t)
            if best is None or q[:2]>best[:2]: best=q
        best=best[1:]
        q,o,p,t=best; a,b=o['line'][0],o['line'][-1]; n=town(*a); m=town(*b,no=n); G.append(dict(id=j['id'],A=j['A'],B=j['B'],a=j['a'],b=j['b'],regio=j.get('regio',0),sprong=j['m'],winst=j['km'],score=round(q,1),delen={k:round(v,2) for k,v in p.items()},gps=t,van=n,naar=m,**o))
    json.dump(G,open(D+(sys.argv[3] if len(sys.argv)>3 else 'keuze.json'),'w')); print('trace requests',N,'chosen',len(G),dict(why)); s=np.array([g['score'] for g in G]); print(np.histogram(s,[0,30,40,45,50,55,60,65,70,80,100])); print('with traces',sum(g['gps'] is not None for g in G),'cycling >30%',sum(bool(g['gps']) and g['gps'][0]>.3 for g in G))
    print({k:round(float(np.mean([g['delen'][k] for g in G])),2) for k in WEIGHT})
if __name__=='__main__': main()
