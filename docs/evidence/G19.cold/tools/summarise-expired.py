import json,sys,datetime,math
d=json.load(open(sys.argv[1]+'/g19-cold-card-timing.json'))
w=[(int(l.split()[0]),float(l.split()[-1]),l.split()[3]) for l in open(sys.argv[2]) if ' load ' in l]
px=json.load(open(sys.argv[1]+'/proxy-log.json'))
tok=[datetime.datetime.fromisoformat(e['at'].replace('Z','+00:00')).timestamp() for e in px if e['path']=='/auth/v1/token']
def pct(v,p):
    v=sorted(v); return v[max(0,math.ceil(p/100*len(v))-1)] if v else None
res=[]
for s in d['starts']:
    t0=float(s['lines'][0].split()[0])
    t1=float([l for l in s['lines'] if 'FLTRACE gym-card-cached ' in l][0].split()[0])
    load=max([l for t,l,_ in w if t0-5<=t<=t1+5] or [0])
    res.append((round((t1-t0)*1000),load,'offline' if 'cold-start-offline' in s['stages'] else 'online',sum(t0-1<=t<=t1 for t in tok),t0))
v=[r[0] for r in res]
print('phone',d['phoneClock']['cached']); print('host drawn',d['drawn'],'failures',d['failures'])
print('starts',len(v),'p50',pct(v,50),'p95',pct(v,95),'max',max(v),'maxload',max(r[1] for r in res),'over8',sum(r[1]>=8 for r in res),'LOST',sum(o=='LOST' for _,_,o in w))
for p in ('online','offline'):
    x=[r[0] for r in res if r[2]==p]; print(p,len(x),'p50',pct(x,50),'p95',pct(x,95))
print('with token request',sum(r[3]>0 for r in res))
f=lambda t: datetime.datetime.fromtimestamp(t).strftime('%T'); print('window',f(res[0][4]),f(res[-1][4]))
