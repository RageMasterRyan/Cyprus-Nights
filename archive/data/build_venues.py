import csv,re,json,unicodedata,collections
from urllib.parse import urlparse
V=list(csv.DictReader(open('data/db/venues.csv',encoding='utf-8')))
Hh=list(csv.DictReader(open('data/db/hours.csv',encoding='utf-8')))
E=list(csv.DictReader(open('data/db/events.csv',encoding='utf-8')))
S=list(csv.DictReader(open('data/db/sports.csv',encoding='utf-8')))
DAYS={'mon':1,'tue':2,'wed':3,'thu':4,'fri':5,'sat':6,'sun':0,'mo':1,'tu':2,'we':3,'th':4,'fr':5,'sa':6,'su':0}
DN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
SKIP=re.compile(r'kitchen|take ?away|delivery|breakfast|lunch|dinner|spa\b|gym|food|coffee|reception|office|check|tickets|menu|happy hour|brunch|pool|restaurant|show|karaoke|quiz|bingo|doors|from \d+ ?(am|pm) ?(until|till) ?(late)|season',re.I)
TT=r'(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*(a\.?m\.?|p\.?m\.?|hrs|h)?'
RNG=re.compile(TT+r'\s*(?:-|–|—|to|until|till)\s*'+TT,re.I)
def tm(h,m,ap):
    h=int(h);m=int(m or 0)
    if ap:
        a=ap.lower()[0]
        if a=='p' and h<12:h+=12
        if a=='a' and h==12:h=0
    return h*60+m
def parse_text(t):
    t=t.replace(' ',' ')
    if SKIP.search(t) or len(t)>110: return None
    m=RNG.search(t)
    if not m: return None
    g=m.groups()
    a1,a2=g[2],g[5]
    o=tm(g[0],g[1],a1 or (a2 if a2 and a1 is None and int(g[0])<=int(g[3]) and False else a1)); c=tm(g[3],g[4],a2)
    if a1 is None and a2 and a2.lower()[0]=='p' and tm(g[0],g[1],'p')<c: o=tm(g[0],g[1],'p')
    if int(g[0])>24 or int(g[3])>24: return None
    if c<=o: c+=1440
    if c-o<120 and c-o<1440: return None
    pre=t[:m.start()]
    low=pre.lower()
    days=set()
    if re.search(r'daily|every ?day|7 days|everyday|mon\w*\s*[-–—to]+\s*sun',low) or re.search(r'\bmo-su\b',low): days=set(range(7))
    else:
        rs=re.findall(r'\b(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)[a-z]*\.?\s*(?:-|–|—|to)\s*(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)[a-z]*',low)
        for a,b in rs:
            i=DAYS[a];j=DAYS[b]
            while True:
                days.add(i)
                if i==j:break
                i=(i+1)%7
        low2=re.sub(r'\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\s*(?:-|–|—|to)\s*(mon|tue|wed|thu|fri|sat|sun)[a-z]*','',low)
        for a in re.findall(r'\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*',low2): days.add(DAYS[a])
    if not days: 
        if re.match(r'^\s*(open|opening|hours)?[\s:]*$',pre,re.I) or re.search(r'open',low): days=set(range(7))
        else: return None
    return days,(o,c)
def osm(oh):
    if not oh: return None
    if oh.strip()=='24/7': return [(0,1440)]*7
    wk=[None]*7;seen=False
    for part in oh.split(';'):
        part=part.strip()
        m=re.match(r'^([A-Za-z,\- ]+?)\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$',part)
        if not m: 
            if re.search(r'off|PH|SH|"',part) : continue
            return None
        ds=set()
        for seg in m.group(1).split(','):
            seg=seg.strip().lower()[:2]
            mm=re.match(r'^(\w\w)-(\w\w)$',m.group(1).strip().lower().replace(' ',''))
            if '-' in m.group(1) and mm:
                i=DAYS.get(mm.group(1));j=DAYS.get(mm.group(2))
                if i is None or j is None:return None
                while True:
                    ds.add(i)
                    if i==j:break
                    i=(i+1)%7
                break
            if seg in DAYS: ds.add(DAYS[seg])
            else: return None
        o=tm(*m.group(2).split(':'),None);c=tm(*m.group(3).split(':'),None)
        if c<=o:c+=1440
        for d in ds: wk[d]=(o,c)
        seen=True
    return wk if seen else None
def lines(wk):
    out=[];order=[1,2,3,4,5,6,0];i=0
    def f(x):
        h,m=divmod(x%1440,60);ap='am' if h<12 else 'pm';hh=h%12 or 12
        s=f"{hh}{'' if not m else ':%02d'%m}{ap}"
        return 'midnight' if x%1440==0 else s
    groups=[]
    for d in order:
        w=wk[d]
        if groups and groups[-1][2]==w: groups[-1][1]=d
        else: groups.append([d,d,w])
    for a,b,w in groups:
        lab=DN[a] if a==b else f"{DN[a]}–{DN[b]}"
        out.append(f"{lab} "+("closed" if w is None else f"{f(w[0])}–{f(w[1])}"))
    if len(groups)==1 and groups[0][2] and groups[0][0]==1 and groups[0][1]==0: return ["Daily "+out[0].split(' ',1)[1]]
    return out
hb=collections.defaultdict(list)
for r in Hh: hb[r['venue_key']].append(r['text'])
sb=collections.defaultdict(set)
for r in S:
    s=r['sport']
    if not s.startswith('Live sport'): sb[r['venue_key']].add(s)
eb=collections.defaultdict(list)
for r in E: eb[r['venue_key']].append(r)
dom=lambda u: ((urlparse(u if '://' in (u or '') else 'http://'+(u or '')).hostname or '').replace('www.','')).lower()
norm=lambda s: re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',s or '').lower())
CORE=['themeetingbar','pitstop','beeroom','monaralive','theflyingpig','baracaslounge','piedra','sapphirebar','therosepub','oneillsirish','schaschlik']
CODE={'S tier':'S','Tier 1':'1','Tier 2':'2','Tier 3':'3'}
out=[];stats=collections.Counter();seen=set()
for v in V:
    t=CODE.get(v['tier'][:6])
    if not t or v['classification']!='include' or not v['lat'] or v['open_status'] in('Likely closed','Confirmed closed'): continue
    nn=norm(v['name'])
    if any(nn.startswith(c[:8]) for c in CORE): stats['core dup']+=1; continue
    key=(nn,round(float(v['lat']),3))
    if key in seen: continue
    seen.add(key)
    vk=f"{v['district']} | {v['name']}"
    texts=hb.get(vk,[])
    week=[None]*7;conflict=False;hit=False;sets=[None]*7
    for tx in texts:
        p=parse_text(tx)
        if not p: continue
        ds,w=p;hit=True
        for d in ds:
            if sets[d] is None:sets[d]=w
            elif sets[d]!=w: conflict=True
    st=None;src='';
    if hit and not conflict:
        listed=sum(1 for x in sets if x)
        if listed>=6: st=sets;src='own website'
    if st is None and not hit:
        o=osm(v['opening_hours'])
        if o: st=[x for x in o];src='open map data'
    hl=lines(st) if st else []
    if not st and texts and not hit: pass
    web=v['own_website'] or ''
    wd=dom(web)
    sp=sorted(sb.get(vk,[]))
    ev=[];wk=[]
    for r in eb.get(vk,[]):
        if wd and dom(r['source_url'])!=wd: continue
        ti=re.sub(r'\s+',' ',r['title']).strip()
        if len(ti)>150 or 'sport' in r['method'] or re.search(r'reg\.? office|cyprus \d{4}',ti,re.I): continue
        if r['event_date']:
            if r['event_date']>='2026-12-07' and r['event_date']<='2027-12-31': ev.append([r['event_date'],r['event_time'],ti])
        elif 'Recurring' in r['recurring'] and 'poster' in r['method'] and len(wk)<7: wk.append(ti+' (poster read automatically, check)')
        elif 'Recurring' in r['recurring'] and len(wk)<4 and len(ti)<90 and 'poster' not in r['method']: wk.append(ti)
    if not hl and texts:
        tl=[re.sub(r'\s+',' ',t).strip() for t in texts if 2<len(t.strip())<=120 and not re.search(r'deliver',t,re.I)]
        if tl: hl=tl[:3]; src=src or 'own website'
    if not (hl or ev or wk): stats['dropped no hours or shows']+=1; continue
    out.append({'k':'v'+v['venue_id'].replace('-','')[:10],'n':v['name'].strip(),'d':v['district'],'s':v['settlement'],'h':v['neighbourhood'],'c':v['category'],'la':round(float(v['lat']),5),'lo':round(float(v['lon']),5),'w':web if wd else '','p':v['phone'],'t':t,'o':v['open_status'],'hl':hl,'hs':st,'hsrc':src,'sp':sp,'wk':wk,'ev':ev})
    stats[('hours',bool(st))]+=1; stats[t]+=1
print(len(out),stats, collections.Counter(x['d'] for x in out))
print(sum(len(x['ev']) for x in out),'dated events', sum(len(x['wk']) for x in out),'weekly')
for x in out[:0]: pass
import random;random.seed(1)
for x in random.sample([o for o in out if o['hs']],12): print(x['n'],x['hsrc'],x['hl'])
json.dump(out,open('public/data/venues.json','w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
import os;print(os.path.getsize('public/data/venues.json'))
