"""Looks for quiet, beautiful roads between two loose pieces of the network, over Overture Maps (roads from OpenStreetMap, ODbL).
  WERK=/tmp/werk python3 verbindingen/zoek.py jobs.json uit [P=4 for the number of processes]
Each kilometre has a price: busy and rough roads are dear, cycle routes, water, nature and views are cheap (see README.md)."""
import sys, os, io, json, math, pickle, time, traceback, urllib.request, functools, collections as C
import numpy as np, pyarrow as pa, pyarrow.fs as fs, pyarrow.parquet as pq, pyarrow.compute as pc, shapely
from shapely import STRtree
from scipy.sparse import csr_matrix; from scipy.sparse.csgraph import dijkstra
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed
D=os.path.join(os.environ.get('WERK','/tmp/werk'),''); IDX=pickle.load(open(D+'index.pickle','rb')); BB={k:np.array([x[2:6] for x in v]) for k,v in IDX.items()}; S=None; pa.set_memory_pool(pa.system_memory_pool()); NET=None
_z=np.load(D+'fietsroute-wegen.npz'); RK,RV=_z['k'],_z['v']
SP,SQ=[np.load(D+f,mmap_mode='r') if os.path.exists(D+f) else None for f in('sporen.npy','sporen-zeker.npy')] # squares crossed by bike, from sporen.c, sorted; the second list says which are sure (tagged as cycling, or two different tracks)
def sporen(lo,la,near=30):
    """Per point: did a public GPS trace of a cyclist pass within about 30 m? 1 sure, .5 one trace without a label, 0 none."""
    lo,la=np.asarray(lo,float),np.asarray(la,float); o=np.zeros(len(lo))
    if SP is None or not len(lo): return o
    dy=near/111320; dx=dy/np.maximum(.1,np.cos(np.radians(la)))
    for a in(-1,0,1):
        for b in(-1,0,1): k=(((la+a*dy+90)*2000).astype(np.uint64)<<np.uint64(20))|((lo+b*dx+180)*2000).astype(np.uint64); i=np.minimum(np.searchsorted(SP,k),len(SP)-1); o=np.maximum(o,(SP[i]==k)*(.5+.5*SQ[i]))
    return o
def route(w): i=np.searchsorted(RK,w); return int(RV[i]) if i<len(RK) and RK[i]==w else 0
def fsys():
    global S
    if S is None: S=fs.S3FileSystem(anonymous=True,region='us-west-2',**({'proxy_options':os.environ['HTTPS_PROXY']} if os.environ.get('HTTPS_PROXY') else {}))
    return S
def hav(la,lo,lb,lp):
    la,lo,lb,lp=map(np.radians,(la,lo,lb,lp)); x=np.sin((lb-la)/2)**2+np.cos(la)*np.cos(lb)*np.sin((lp-lo)/2)**2; return 12742017.6*np.arcsin(np.sqrt(x))
def decode(s):
    o=[];i=y=x=0
    while i<len(s):
        for t in(0,1):
            r=k=0
            while 1:
                b=ord(s[i])-63;i+=1;r|=(b&31)<<k;k+=5
                if b<32: break
            v=~(r>>1) if r&1 else r>>1
            if t: x+=v
            else: y+=v
        o.append((x/1e4,y/1e4))
    return o
COLS={'segment':['subtype','class','connectors','sources','road_surface','access_restrictions','speed_limits','geometry','bbox'],'land_use':['subtype','class','geometry','bbox'],'water':['subtype','class','geometry','bbox'],'land':['subtype','class','geometry','bbox'],'infra':['class','geometry','bbox']}
KEEP={'infra':('class',['viewpoint','pier']),'land':('class',['forest','wood','beach','cliff','peak','ridge','saddle','heath','wetland','grassland','bare_rock','scree','scrub','sand','volcano','glacier']),'water':('class',['river','canal','lake','water','reservoir','oxbow','lagoon','bay','ocean','sea','waterfall','fjord','strait']),'land_use':('subtype',['residential','developed','resource_extraction','landfill','protected','park','horticulture','agriculture','transportation','military'])}
@functools.lru_cache(400)
def meta(p): return pq.read_metadata(fsys().open_input_file(p))
def one(k,g,box,veer=0):
    p,n=IDX[k][g][:2]
    for t in range(4):
        try: T=pq.ParquetFile(fsys().open_input_file(p),metadata=meta(p),pre_buffer=True).read_row_group(n,columns=COLS[k]); break
        except Exception:
            if t==3: raise
            time.sleep(2*t+1)
    b=T['bbox'].combine_chunks(); x0,y0,x1,y1=[np.asarray(b.field(q)) for q in('xmin','ymin','xmax','ymax')]
    m=(x1>box[0])&(x0<box[2])&(y1>box[1])&(y0<box[3])
    if k=='segment':
        u=np.array(T['subtype'].to_pylist(),object); m&=(u=='road')|((u=='water')&bool(veer))
        if veer: i=T.schema.get_field_index('class'); T=T.set_column(i,'class',pa.array(np.where(u=='water','ferry',np.array(T['class'].to_pylist(),object)).tolist(),pa.string()))
    else: c,v=KEEP[k]; m&=np.asarray(pc.is_in(T[c],pa.array(v)).combine_chunks())
    return T.filter(pa.array(m)).drop(['bbox'])
def read(k,box,veer=0):
    b=BB[k]; hit=np.flatnonzero((b[:,2]>box[0])&(b[:,0]<box[2])&(b[:,3]>box[1])&(b[:,1]<box[3]))
    with ThreadPoolExecutor(3) as ex: L=list(ex.map(lambda g:one(k,g,box,veer),hit))
    return pa.concat_tables(L)
from PIL import Image
Z=11
os.makedirs(D+'dem',exist_ok=True)
def tile(x,y):
    f=f'{D}dem/{Z}-{x}-{y}.png'
    if not os.path.exists(f):
        for t in range(4):
            try: d=urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png',timeout=30).read(); break
            except Exception:
                if t==3: raise
                time.sleep(1+t)
        open(f+str(os.getpid()),'wb').write(d); os.replace(f+str(os.getpid()),f)
    a=np.asarray(Image.open(f).convert('RGB')).astype(float); return a[...,0]*256+a[...,1]+a[...,2]/256-32768
def dem(box):
    n=2**Z*256; fx=lambda lo:(lo+180)/360*n; fy=lambda la:(1-np.arcsinh(np.tan(np.radians(la)))/np.pi)/2*n
    X0,X1,Y0,Y1=int(fx(box[0])//256),int(fx(box[2])//256),int(fy(box[3])//256),int(fy(box[1])//256)
    with ThreadPoolExecutor(8) as ex: T=dict(zip([(x,y) for y in range(Y0,Y1+1) for x in range(X0,X1+1)],ex.map(lambda q:tile(*q),[(x,y) for y in range(Y0,Y1+1) for x in range(X0,X1+1)])))
    M=np.vstack([np.hstack([T[x,y] for x in range(X0,X1+1)]) for y in range(Y0,Y1+1)]); return M,lambda lo,la:(np.clip((fy(la)-Y0*256).astype(int),0,M.shape[0]-1),np.clip((fx(lo)-X0*256).astype(int),0,M.shape[1]-1)),40075017*np.cos(np.radians((box[1]+box[3])/2))/n
def bike(rules,at):
    gen=spec=None; one=False
    for r in rules or []:
        if r['between'] and not r['between'][0]<=at<=r['between'][1]: continue
        w=r['when'] or {}
        if w.get('during') or w.get('vehicle'): continue
        md=w.get('mode'); 
        if md and 'bicycle' not in md: continue
        v=r['access_type']
        if w.get('heading'):
            if v=='denied': one=True
            continue
        if w.get('using'): v='denied' if v!='denied' and not md else v
        if md: spec=v
        else: gen=v
    return spec or gen,one,spec
def pick(L,at,key):
    for r in L or []:
        if not r['between'] or r['between'][0]<=at<=r['between'][1]: return key(r)
QUIET={'cycleway':1,'living_street':.95,'track':1,'path':1,'unclassified':.9,'residential':.8,'pedestrian':.8,'footway':.8,'service':.75,'tertiary':.65,'unknown':.5,'secondary':.3,'primary':0,'trunk':0,'ferry':1}
BASE={'cycleway':1,'living_street':1.1,'track':1.3,'path':1.9,'unclassified':1,'residential':1.25,'pedestrian':1.7,'footway':2.2,'service':1.7,'tertiary':1.2,'unknown':2.5,'secondary':2,'primary':4,'trunk':9,'ferry':2.5}
SURF={'paved':1,'paving_stones':.85,'metal':.9,'gravel':.65,'unpaved':.5,'dirt':.3}
def graph(box,tracks,veer=0,groot=0):
    ex=ThreadPoolExecutor(6); F={k:ex.submit(read,k,box,veer) for k in('segment','water','land','land_use','infra')}; F['dem']=ex.submit(dem,box); T=F['segment'].result(); T=T.filter(pc.is_in(T['class'],pa.array([c for c in BASE if not(groot and c in('service','footway','pedestrian','unknown','residential'))]+['motorway'])))
    if not len(T): return None
    con=T['connectors'].combine_chunks(); off=np.asarray(con.offsets); off=off-off[0]; el=con.flatten(); ids=el.field('connector_id').dictionary_encode(); node=np.asarray(ids.indices); at=np.asarray(el.field('at')).astype(float)
    G=shapely.from_wkb(T['geometry'].to_numpy(zero_copy_only=False)); xy,gi=shapely.get_coordinates(G,return_index=True); d=np.zeros(len(xy)); s=gi[1:]==gi[:-1]; d[1:][s]=hav(xy[:-1,1],xy[:-1,0],xy[1:,1],xy[1:,0])[s]
    L=np.bincount(gi,d,len(G)); start=np.append(np.searchsorted(gi,np.arange(len(G))),len(xy)); seg=np.repeat(np.arange(len(T)),np.diff(off)); k=np.flatnonzero(seg[1:]==seg[:-1]); sg=seg[k]; u,v=node[k],node[k+1]; ln=(at[k+1]-at[k])*L[sg]
    cum=np.cumsum(d); cum-=np.repeat(cum[start[:-1]],np.diff(start))
    n=node.max()+1; nx=np.zeros((n,2)); base=np.concatenate([[0],np.cumsum(L+1)[:-1]]); glob=cum+np.repeat(base,np.diff(start)); nx[node]=xy[np.clip(np.searchsorted(glob,at*L[seg]+base[seg]-1e-6),0,len(xy)-1)]
    cls=T['class'].to_pylist(); acc=T['access_restrictions'].to_pylist(); src=T['sources'].to_pylist(); sur=T['road_surface'].to_pylist(); spd=T['speed_limits'].to_pylist()
    m=len(k); mid=(at[k]+at[k+1])/2; big=np.array([c in('motorway','trunk') for c in cls]); cost=np.full(m,np.inf); quiet=np.zeros(m); surf=np.full(m,.7); lvl=np.zeros(m,int); des=np.zeros(m,bool); prim=np.zeros(m,bool)
    for i in range(m):
        q=sg[i]; c=cls[q]
        if c=='motorway': continue
        a,oneway,spec=bike(acc[q],mid[i]); w=pick(src[q],mid[i],lambda r:r['record_id']); l=route(int(w[1:].split('@')[0])) if w and w[0]=='w' else 0
        if a=='denied' and not(l and spec!='denied'): continue
        if c=='trunk' and not(l or spec=='designated'): continue
        if c in('footway','pedestrian') and not(l or spec in('allowed','designated')): continue
        x=BASE[c]; z=QUIET[c]
        if c=='path' and not(l or spec): x*=1.8
        if c in('unclassified','service','track','unknown') and spec=='designated': x*=.9
        km=pick(spd[q],mid[i],lambda r:(r['max_speed'] or {}).get('value') and r['max_speed']['value']*(1.609 if r['max_speed']['unit']=='mph' else 1))
        if km and c in('tertiary','secondary','primary','unclassified'):
            if km>=85: x*=1.25; z*=.8
            elif km<=50: x*=.95; z=min(1,z*1.12)
            if km<=30: x*=.9; z=min(1,z*1.15)
        f=pick(sur[q],mid[i],lambda r:r['value']); y=SURF.get(f,.9 if c in('primary','secondary','tertiary','residential','cycleway','living_street') else .7 if c in('unclassified','service') else .45); x*=1.45-.45*y
        if l: x*=.62; z=max(z,min(1,z+.25))
        elif spec=='designated': x*=.85
        if oneway: x*=1.15
        cost[i]=x; quiet[i]=z; surf[i]=y; lvl[i]=l; des[i]=spec=='designated'; prim[i]=c in('primary','trunk')
    ok=np.isfinite(cost)&(u!=v); keep=np.flatnonzero(ok); P=(nx[u]+nx[v])/2
    # the middle of each piece, along the road
    t=mid*L[sg]+base[sg]; P=xy[np.clip(np.searchsorted(glob,t),0,len(xy)-1)]
    kx=np.cos(np.radians((box[1]+box[3])/2)); pt=shapely.points(P[keep]*[kx,1]); de=1/111320; tree=STRtree(pt); wide=.03
    def near(geoms,dist):
        o=np.zeros(m,bool)
        if len(geoms): 
            gg=shapely.transform(shapely.clip_by_rect(geoms,box[0]-wide,box[1]-wide,box[2]+wide,box[3]+wide),lambda c:c*[kx,1]); gg=gg[~shapely.is_empty(gg)]; o[keep[np.unique(tree.query(gg,predicate='dwithin',distance=dist*de)[1])]]=True # the polygons ask the points: they are prepared once, which is far faster for a large forest
        return o
    def layer(name,sel=None):
        t=F[name].result(); return t,(shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False)) if len(t) else np.array([],object))
    wt,wg=layer('water'); lt,lg=layer('land'); ut,ug=layer('land_use'); _t,ig=layer('infra')
    c=lambda t,k:np.array(t[k].to_pylist(),object) if len(t) else np.array([],object)
    lc=c(lt,'class'); us=c(ut,'subtype'); uc=c(ut,'class'); isin=lambda a,v:np.isin(a.astype(str),v)
    water=near(wg,250); nat=near(lg[isin(lc,['forest','wood','heath','wetland','grassland','scrub','sand','bare_rock','scree','glacier'])],80); special=near(lg[isin(lc,['beach','cliff','peak','ridge','saddle','volcano'])],500)|near(ig,500)
    prot=near(ug[isin(us,['protected','park'])],50); vine=near(ug[isin(us,['horticulture','agriculture'])&~isin(uc,['greenhouse_horticulture'])],60); built=near(ug[us=='residential'],10); ind=near(ug[isin(us,['developed','resource_extraction','landfill'])],120); busy=near(G[big],200)
    M,ix,res=F['dem'].result(); r=max(3,int(1000/res)); from scipy.ndimage import maximum_filter,minimum_filter; st=max(1,r//4); Ms=M[::st,::st]; h=maximum_filter(Ms,2*(r//st)+1)-minimum_filter(Ms,2*(r//st)+1); iy,jx=ix(P[:,0],P[:,1]); relief=np.clip((h[np.minimum(iy//st,h.shape[0]-1),np.minimum(jx//st,h.shape[1]-1)]-40)/310,0,1)
    b=np.clip(.12+.38*water+.24*nat+.2*prot+.32*relief+.16*special+.12*vine-.14*built-.45*ind-.35*busy,0,1)
    ridden=near(np.array(tracks,object),70) if len(tracks) else np.zeros(m,bool)
    gps=np.zeros(m); gps[keep]=sporen(P[keep,0],P[keep,1])
    cost=cost*(1.4-.7*b)*np.where(ridden,.78,1-.2*gps)
    iy,jx=ix(nx[:,0],nx[:,1]); 
    return dict(u=u,v=v,ln=ln,cost=cost,ok=ok,nx=nx,sg=sg,a0=at[k],a1=at[k+1],xy=xy,start=start,cum=cum,L=L,cls=cls,quiet=quiet,surf=surf,lvl=lvl,prim=prim,des=des,cyc=np.array([cls[q]=='cycleway' for q in sg]),beauty=b,ridden=ridden,gps=gps,built=built,ind=ind,water=water,nat=nat,prot=prot,relief=relief,special=special,vine=vine,kx=kx,M=M,ix=ix)
def ends(g,lines,dist=90): # road nodes beside these network lines
    if not len(lines): return np.array([],int)
    gg=shapely.transform(np.array(lines,object),lambda c:c*[g['kx'],1]); deg=np.zeros(len(g['nx']),bool); deg[g['u'][g['ok']]]=deg[g['v'][g['ok']]]=True; c=np.flatnonzero(deg); return c[np.unique(STRtree(gg).query(shapely.points(g['nx'][c]*[g['kx'],1]),predicate='dwithin',distance=dist/111320)[0])]
def search(g,A,B,cost):
    n=len(g['nx']); e=np.flatnonzero(g['ok']); u,v=g['u'][e],g['v'][e]; c=np.maximum(g['ln'][e]*cost[e],.01); i=np.concatenate([u,v]); j=np.concatenate([v,u]); cc=np.concatenate([c,c]); ee=np.concatenate([e,e]); o=np.lexsort((cc,j,i)); i,j,cc,ee=i[o],j[o],cc[o],ee[o]; q=np.append(True,(i[1:]!=i[:-1])|(j[1:]!=j[:-1])); i,j,cc,ee=i[q],j[q],cc[q],ee[q]
    M=csr_matrix((cc,(i,j)),shape=(n,n)); dist,pre,_=dijkstra(M,True,A,return_predecessors=True,min_only=True); t=B[np.argmin(dist[B])]
    if not np.isfinite(dist[t]): return None
    ns=[int(t)]
    while pre[ns[-1]]>=0: ns.append(int(pre[ns[-1]]))
    ns.reverse(); key=i.astype(np.int64)*n+j; ed=[int(ee[np.searchsorted(key,p*n+q)]) for p,q in zip(ns,ns[1:])]; return ns,ed
def shape(g,ns,ed):
    pts=[]
    for p,k in zip(ns,ed):
        s=g['sg'][k]; f0,f1=g['a0'][k]*g['L'][s],g['a1'][k]*g['L'][s]; a0,a1=g['start'][s],g['start'][s+1]; cu=g['cum'][a0:a1]; z=g['xy'][a0:a1][(cu>f0+.01)&(cu<f1-.01)]; z=np.vstack([g['nx'][g['u'][k]],z,g['nx'][g['v'][k]]]); pts.append(z if g['u'][k]==p else z[::-1])
    return np.vstack(pts)
def measure(g,ed,line,straight):
    w=g['ln'][ed]; km=w.sum(); av=lambda x:float((x[ed]*w).sum()/km); d=np.append(0,np.cumsum(hav(line[:-1,1],line[:-1,0],line[1:,1],line[1:,0]))); s=np.arange(0,d[-1],60); lo,la=np.interp(s,d,line[:,0]),np.interp(s,d,line[:,1]); z=g['M'][g['ix'](lo,la)]; z=np.convolve(np.pad(z,3,'edge'),np.ones(7)/7,'valid'); up=float(np.clip(np.diff(z),0,None).sum()) if len(z)>1 else 0
    st=len(z)>8 and np.abs(z[8:]-z[:-8]).max()/480 or 0; run=mx=0
    for e in ed: run=run+g['ln'][e] if g['prim'][e] else 0; mx=max(mx,run)
    cl=C.Counter()
    for e in ed: cl[g['cls'][g['sg'][e]]]+=g['ln'][e]
    return dict(des=av((g['des']&~g['cyc'])*1.),km=round(km/1000,2),straight=round(straight/1000,2),quiet=av(g['quiet']),beauty=av(g['beauty']),surf=av(g['surf']),route=av((g['lvl']>0)*1.),ridden=av(g['ridden']*1.),prim=av(g['prim']*1.),primrun=round(mx),water=av(g['water']*1.),nat=av(g['nat']*1.),prot=av(g['prot']*1.),relief=av(g['relief']),special=av(g['special']*1.),vine=av(g['vine']*1.),built=av(g['built']*1.),ind=av(g['ind']*1.),up=round(up),steep=round(float(st),3),cls={k:round(v) for k,v in cl.items()})
def do(job):
    global NET
    t0=time.time(); NET=NET or Net(); pa.default_memory_pool().release_unused()
    try:
        (la,lo),(lb,lp)=job['a'],job['b']; s=job['m']; pad=max(job.get('rand',3000 if s>1000 else 1500),min(job.get('ruim',15000),.45*s))/111320; co=max(.1,math.cos(math.radians((la+lb)/2))); box=(min(lo,lp)-pad/co,min(la,lb)-pad,max(lo,lp)+pad/co,max(la,lb)+pad)
        inb=shapely.box(*box); clip=lambda L:[x for x in (shapely.LineString(l) for l in L) if x.intersects(inb)]
        A=clip(NET.lines(job['A'],box)); B=clip(NET.lines(job['A'],box,1) if job.get('alle') else NET.lines(job['B'],box)); g=graph(box,clip(NET.tracks(box)),job.get('veer',0),s>45000)
        if g is None: return {**job,'fout':'geen wegen'}
        a,b=ends(g,A),ends(g,B); a,b=[x if len(x) else next((y for d in(300,1000,2500) if len(y:=ends(g,[shapely.LineString([(q[1],q[0]),(q[1]+1e-5,q[0])])],d))),x) for x,q in((a,job['a']),(b,job['b']))]
        if not len(a) or not len(b): return {**job,'fout':'geen weg bij het netwerk'}
        out=[]; cost=g['cost'].copy(); plan=[(cost,b,0)]*3
        if job.get('breed'): # more ways to look at the same roads: where cyclists ride, as quiet as can be, the finest views; also towards any other piece of the network
            e=ends(g,clip(NET.lines(job['A'],box,1))); e=np.setdiff1d(e,a); sign=(g['lvl']>0)|g['ridden']|(g['gps']>.6)|g['cyc']|g['des']; P=[g['cost']*np.where(sign,.45 if job['breed']<2 else .25,1),g['cost']*(1.8-g['quiet']),g['cost']*(1.6-g['beauty'])]; plan=plan[:2]+[(p,b,0) for p in P]+([(p,e,1) for p in [g['cost'],*P]] if len(e) else [])
        for cost,b,other in plan:
            q=search(g,a,b,cost)
            if not q or not q[1]: continue
            ns,ed=q; line=shape(g,ns,ed); mm=measure(g,ed,line,float(hav(line[0,1],line[0,0],line[-1,1],line[-1,0])))
            if not any(len(set(ed)&set(o['ed']))>.75*len(ed) for o in out): out.append({**mm,**({'alle':1} if other else {}),'ed':ed,'line':np.round(line,5).tolist()})
            cost[ed]*=1.5
        for o in out: o.pop('ed')
        return {**job,'opties':out,'t':round(time.time()-t0,1),**({} if out else {'fout':'geen rustige weg'})}
    except Exception: return {**job,'fout':'err','err':traceback.format_exc()[-900:]}
class Net:
    def __init__(s):
        s.E=pickle.load(open(D+os.environ.get('NETWERK','netwerk')+'.pickle','rb')); s.bb=s.E['bb']; s.comp=s.E['comp']; s.g=s.E['g']; s.tb=s.E['tb']; s.tl=s.E['tl']
    def hit(s,b,x): return np.flatnonzero((b[:,2]>x[0])&(b[:,0]<x[2])&(b[:,3]>x[1])&(b[:,1]<x[3]))
    def lines(s,c,x,niet=0): return [decode(s.g[i]) for i in s.hit(s.bb,x) if (s.comp[i]==c)!=niet]
    def tracks(s,x): return [s.tl[i] for i in s.hit(s.tb,x)]
def main():
    jobs=json.load(open(sys.argv[1])); out=sys.argv[2]; os.makedirs(out,exist_ok=True); jobs=[j for j in jobs if not os.path.exists(f"{out}/{j['id']}.json")]; print(len(jobs),'jobs',flush=True)
    with ProcessPoolExecutor(int(os.environ.get('P','4')),max_tasks_per_child=20) as ex:
        for f in as_completed([ex.submit(do,j) for j in jobs]):
            o=f.result(); json.dump(o,open(f"{out}/{o['id']}.json",'w')); q=o.get('opties') or [{}]; print(o['id'],round(o['m']/1000,1),'km',o.get('fout',''),q[0].get('km'),o.get('t'),o.get('err','')[-300:],flush=True)
if __name__=='__main__': main()
