"""Compose the music and render it: python scripts/music.py in an empty folder with subfolders w and out.

Needs mido, fluidsynth, ffmpeg and the MuseScore General soundfont (MIT licence). Copy out/*.mp3 to src/audio.
"""
import mido,random,subprocess,sys
from concurrent.futures import ThreadPoolExecutor
random.seed(4); T=480
class Song:
    def __init__(s,bpm): s.bpm=bpm; s.ev=[]; s.ch={}
    def inst(s,name,prog,vol=100,pan=64,rev=60,drum=False):
        used=len([c for c in s.ch.values() if c!=9]); c=9 if drum else (used if used<9 else used+1); s.ch[name]=c
        for m in [mido.Message('program_change',channel=c,program=prog)]+[mido.Message('control_change',channel=c,control=k,value=v) for k,v in((7,vol),(10,pan),(91,rev),(93,0))]: s.ev.append((0,0,m))
    def n(s,name,beat,dur,notes,vel,loose=6):
        c=s.ch[name]
        for p in ([notes] if isinstance(notes,int) else notes):
            t=max(1,int(beat*T)+random.randint(-loose,loose)); v=max(1,min(127,vel+random.randint(-6,6)))
            s.ev+=[(t,2,mido.Message('note_on',channel=c,note=p,velocity=v)),(t+max(20,int(dur*T)),1,mido.Message('note_off',channel=c,note=p))]
    def swell(s,name,b,d,a,z):
        for i in range(17): s.ev.append((int((b+d*i/16)*T),0,mido.Message('control_change',channel=s.ch[name],control=11,value=int(a+(z-a)*i/16))))
    def save(s,f):
        m=mido.MidiFile(ticks_per_beat=T); tr=mido.MidiTrack(); m.tracks.append(tr); tr.append(mido.MetaMessage('set_tempo',tempo=mido.bpm2tempo(s.bpm))); last=0
        for t,_,e in sorted(s.ev,key=lambda x:(x[0],x[1])): tr.append(e.copy(time=t-last)); last=t
        m.save(f)
def chord(r,q): return [r,r+(3 if q=='m' else 4),r+7]

def orchestral():
    s=Song(126)
    s.inst('cello',42,112,76,50); s.inst('bass',43,115,80,45); s.inst('stac',48,96,44,55); s.inst('horn',60,118,50,75); s.inst('tbn',57,104,84,65); s.inst('tpt',56,92,72,70); s.inst('choir',52,88,64,90); s.inst('timp',47,118,60,65); s.inst('taiko',116,122,64,60)
    s.inst('high',48,92,40,75); s.inst('kit',48,100,64,60,True)
    prog=[(38,'m'),(38,'m'),(34,'M'),(36,'M'),(38,'m'),(41,'M'),(31,'m'),(33,'M')]
    ost=[0,0,12,0,7,0,12,10]
    theme=[(0,1.5,62),(1.5,.5,65),(2,2,69),(4,1.5,67),(5.5,.5,65),(6,2,64),(8,1.5,65),(9.5,.5,69),(10,2,74),(12,1,72),(13,1,70),(14,2,67),
           (16,1.5,62),(17.5,.5,65),(18,2,69),(20,1.5,72),(21.5,.5,74),(22,2,77),(24,1.5,74),(25.5,.5,70),(26,2,67),(28,1,69),(29,1,73),(30,2,76)]
    for bar in range(24):
        r,q=prog[bar%8]; b=bar*4; full=bar>=12; quiet=bar<4
        for i in range(8):
            a=108 if i in(0,3,6) else 80; a-=14 if quiet else 0
            s.n('cello',b+i/2,.3,r+ost[i],a); 
            if not quiet: s.n('bass',b+i/2,.3,r-12+(0 if r>=36 else 12),a-8)
        if bar>=4:
            for i in range(16): s.n('stac',b+i/4,.16,r+24+[0,7,3 if q=='m' else 4,7][i%4],88 if i%4==0 else 62,3)
        hits=[0,1.5,3] if bar%2==0 else [0,1.5,2.5,3,3.5]
        for h in hits: s.n('taiko',b+h,.5,[45,50][h%1!=0],118 if h==0 else 96)
        if bar>=4: s.n('timp',b,1,r+(12 if r<36 else 0),112); s.n('timp',b+3.5,.4,r+(12 if r<36 else 0),88)
        if bar>=4:
            for h in (1,3): s.n('kit',b+h,.3,38,72 if not full else 96)
            if bar%4==3:
                for i in range(8): s.n('kit',b+2+i/4,.1,38,45+i*8,2)
        if bar in(4,12,20): s.n('kit',b,3,49,112); s.n('kit',b,3,57,100)
        if full:
            c=[n+24 for n in chord(r,q)]; s.n('choir',b,3.9,c,100); s.n('tbn',b,1.2,[r+12,r+19],108); s.n('tbn',b+1.5,.4,[r+12,r+19],104); s.n('tbn',b+3,.8,[r+12,r+19],108)
        if bar>=20: 
            s.n('high',b,3.9,[n+36 for n in chord(r,q)],96)
    for rep,insts in ((4,['horn']),(12,['horn','tpt'])):
        for t,d,p in theme:
            for i in insts: s.n(i,rep*4+t,d*.96,p if i=='horn' else p+12 if p<72 else p,112 if i=='horn' else 92)
            if rep==12: s.n('horn',rep*4+t,d*.96,p-12,96)
    s.n('tbn',96,3,[38,50,57],118); s.n('horn',96,3,[62,65,69],118); s.n('taiko',96,1,45,125); s.n('timp',96,2,38,120); s.n('kit',96,4,49,120)
    s.save('w/battle-orchestral.mid')

def metal():
    s=Song(138)
    s.inst('gl',30,96,18,18); s.inst('gr',29,96,110,18); s.inst('ml',28,100,26,12); s.inst('mr',28,100,102,12); s.inst('bass',34,120,64,8); s.inst('syn',38,92,64,14)
    s.inst('str',48,92,64,70); s.inst('horn',60,108,56,70); s.inst('lead',81,58,70,60); s.inst('kit',16,122,64,24,True); s.inst('taiko',116,110,64,40)
    riff=[(0,'x'),(.5,'x'),(.75,'x'),(1.25,'C'),(2,'x'),(2.25,'x'),(2.75,'x'),(3,'D')]
    prog=[0,0,3,-2, 0,0,5,-4]
    E=40
    mel=[(0,3,64),(3,1,67),(4,3,66),(7,1,62),(8,3,67),(11,1,71),(12,2,69),(14,2,66),(16,3,64),(19,1,67),(20,3,71),(23,1,74),(24,3,72),(27,1,71),(28,2,69),(30,2,67)]
    for bar in range(28):
        b=bar*4; r=E+prog[bar%8]; intro=bar<4; chorus=12<=bar<20; brk=20<=bar<24
        for i in range(8): s.n('syn',b+i/2,.35,r-0 if i%3 else r+12,82,2)
        if not intro and not brk:
            if chorus:
                for h,d in((0,1.9),(2,1.4),(3.5,.45)):
                    s.n('gl',b+h,d,[r,r+7,r+12],112,3); s.n('gr',b+h,d,[r,r+7,r+12],108,8); s.n('bass',b+h,d,r-12,116,2)
            else:
                for h,k in riff:
                    if k=='x': s.n('ml',b+h,.2,[r,r+7],118,2); s.n('mr',b+h,.2,[r,r+7],116,6); s.n('gl',b+h,.13,r,92,2); s.n('gr',b+h,.13,r,92,6); s.n('bass',b+h,.22,r-12,114,2)
                    else:
                        o=3 if k=='C' else 5; s.n('gl',b+h,.6,[r+o,r+o+7],112,2); s.n('gr',b+h,.6,[r+o,r+o+7],110,6); s.n('bass',b+h,.6,r-12+o,114,2)
        if intro or brk:
            for h in (0,.75,1.5,2.5,3): s.n('taiko',b+h,.4,45 if h in(0,1.5) else 50,112)
        else:
            kick=[0,.5,.75,2,2.25,2.75] if not chorus else [0,.5,1.5,2,2.5,3.5]
            for h in kick: s.n('kit',b+h,.2,36,118,1)
            for h in (1,3): s.n('kit',b+h,.2,38,122,1); s.n('kit',b+h,.2,40,80,1)
            for i in range(8): s.n('kit',b+i/2,.2,(42 if not chorus else 51),92 if i%2==0 else 66,2)
            if bar%4==0: s.n('kit',b,2,49,118)
            if bar%4==3:
                for i,d in enumerate((50,50,48,48,45,45,43,43)): s.n('kit',b+2+i/4,.2,d,100+i*3,1)
        if brk or chorus or intro: s.n('str',b,3.95,[r+24,r+31,r+36],84 if not chorus else 98)
    for t,d,p in mel:
        s.n('horn',48+t,d*.96,p,112); s.n('lead',48+t,d*.96,p+12,84); s.n('horn',48+t,d*.96,p-12,96)
        if t<16: s.n('horn',80+t,d*.96,p,92)
    s.n('gl',112,3,[40,47,52],120); s.n('gr',112,3,[40,47,52],120); s.n('bass',112,3,28,118); s.n('kit',112,3,49,124); s.n('kit',112,.3,36,124); s.n('horn',112,3,[52,59,64],110)
    s.save('w/battle-metal.mid')

def menu():
    s=Song(72)
    s.inst('str',48,104,64,85); s.inst('bass',43,106,72,70); s.inst('horn',60,116,52,95); s.inst('piano',0,84,60,85); s.inst('choir',52,84,64,100); s.inst('timp',47,104,60,80); s.inst('taiko',116,104,64,80); s.inst('tpt',56,80,74,95); s.inst('kit',48,80,64,80,True)
    prog=[(38,'m'),(34,'M'),(41,'M'),(36,'M'),(38,'m'),(31,'m'),(34,'M'),(33,'M')]
    th=[(0,2,62),(2,1,65),(3,1,69),(4,3,70),(7,1,69),(8,2,69),(10,1,67),(11,1,65),(12,4,67),(16,2,62),(18,1,65),(19,1,69),(20,3,74),(23,1,72),(24,2,70),(26,1,69),(27,1,67),(28,2,69),(30,2,73)]
    for bar in range(16):
        r,q=prog[bar%8]; b=bar*4; c=chord(r,q); big=bar>=8
        s.n('str',b,4.05,[c[0]+12,c[2]+12,c[1]+24,c[0]+24],78 if not big else 100,2); s.n('bass',b,4,r if r>=36 else r,88)
        for i in range(8): s.n('piano',b+i/2,.6,[c[0]+12,c[2]+12,c[0]+24,c[1]+24,c[2]+24,c[1]+24,c[0]+24,c[2]+12][i],60 if not big else 74,5)
        if big: s.n('choir',b,4,[x+24 for x in c],92); s.n('timp',b,1.5,r+(12 if r<36 else 0),98); s.n('taiko',b,1,45,100); s.n('taiko',b+2.5,1,45,78); s.n('taiko',b+3,1,45,88)
        if bar==7:
            for i in range(16): s.n('timp',b+i/4,.2,45,34+i*5,2)
        if bar==8: s.n('kit',b,4,49,100)
    for t,d,p in th:
        s.n('horn',t,d*.98,p,92); s.n('horn',32+t,d*.98,[p,p-12],114); s.n('tpt',32+t,d*.98,p+(12 if p<70 else 0),88)
    s.n('str',64,5,[38,50,57,62,65],90); s.n('horn',64,5,[50,57,62],100); s.n('timp',64,3,38,100)
    s.save('w/menu.mid')

# ---- Longer pieces, made of sections that differ in key, instruments and rhythm. The tunes follow the chords:
# notes of the chord on the strong beats, steps of the scale between them, and a rhythm that returns within each section.
MINOR=[0,2,3,5,7,8,10]
def scale(key,lo,hi): return [n for n in range(lo,hi+1) if (n-key)%12 in MINOR]
def nearest(pool,p,ban=()): return min((x for x in pool if x not in ban),key=lambda x:(abs(x-p),x))
def tune(rng,key,bars,lo,hi,rhythms):
    out=[]; sc=scale(key,lo,hi); p=(lo+hi)//2; motif=[rng.choice(rhythms) for _ in range(2)]; n=len(bars)
    for i,(r,q) in enumerate(bars):
        ct=[x for x in range(lo,hi+1) if (x-r)%12 in {c%12 for c in chord(0,q)}]
        goal=lo+(hi-lo)*(0.35+0.5*[.2,.5,1,.4][i*4//n])            # each section climbs and comes back
        beat=0; row=motif[i%2] if i%4<3 else rng.choice(rhythms)
        for d in row:
            if d<0: beat-=d; continue
            if beat%2==0: p=nearest(ct,(p+goal)/2+rng.choice((-3,0,3)),(p,) if beat and len(ct)>1 else ())
            else: p=nearest(sc,p+(2 if goal>p else -2),(p,))
            out.append((i*4+beat,d,p)); beat+=d
    return out
def bars(root,degrees): return [(root+d,q) for d,q in degrees]
def low(r,floor): return floor+(r-floor)%12

def calm_night():
    # Quiet strings and a lonely horn, with long gaps
    rng=random.Random(11); s=Song(64)
    s.inst('str',48,84,64,95); s.inst('bass',43,92,70,80); s.inst('piano',0,78,54,95); s.inst('ob',69,88,76,95); s.inst('horn',60,88,48,100); s.inst('pad',89,70,64,90); s.inst('harp',46,80,84,90); s.inst('timp',47,84,60,95)
    A=bars(38,[(0,'m'),(0,'m'),(8,'M'),(8,'M'),(5,'m'),(5,'m'),(7,'m'),(7,'M')]); B=bars(38,[(3,'M'),(10,'M'),(8,'M'),(5,'m'),(3,'M'),(8,'M'),(7,'M'),(7,'M')]); C=bars(41,[(0,'m'),(8,'M'),(3,'M'),(10,'M'),(5,'m'),(0,'m'),(8,'M'),(7,'M')])
    b0=0
    for part,(ch,lead) in enumerate(((A,None),(A,'ob'),(B,'horn'),(C,'ob'))):
        for i,(r,q) in enumerate(ch):
            b=b0+i*4; c=chord(low(r,48),q)
            if i%2==0 or part>0: s.n('str',b,4.1,[c[0],c[2],c[1]+12],58+part*5,2)
            s.n('bass',b,3.8,low(r,31),66,2); s.n('pad',b,4,[c[0]+12,c[2]+12],52,2)
            if part in(0,2): 
                for k,x in enumerate(rng.sample([c[0]+24,c[1]+12,c[2]+12,c[2]+24],3)): s.n('piano',b+k*rng.choice((.5,1))+.5,2,x,52,8)
            if part==3:
                for k in range(6): s.n('harp',b+k/2,1.5,[c[0],c[2],c[0]+12,c[1]+12,c[2]+12,c[0]+24][k],50,6)
            if i%4==3: s.n('timp',b+2,.5,low(r,38),52); s.n('timp',b+3,.5,low(r,38),44)
        if lead:
            for t,d,p in tune(rng,A[0][0] if part<3 else 41,ch,62,79,[[-1,1,2],[3,1],[-2,2],[2,1,1],[4]]): s.n(lead,b0+t,d*1.02,p if lead=='ob' else p-12,72,8)
        b0+=32
    s.n('str',b0,6,[50,57,62],50); s.save('w/calm-night.mid')

def calm_watch():
    # A muted pulse for sneaking: plucked strings, marimba, a held high note
    rng=random.Random(23); s=Song(92)
    s.inst('pizz',45,96,46,65); s.inst('mar',12,84,86,65); s.inst('syn',38,74,64,20); s.inst('trem',44,70,64,85); s.inst('vib',11,76,92,85); s.inst('clar',71,86,56,80); s.inst('cello',42,84,74,70); s.inst('taiko',116,84,64,80); s.inst('kit',48,70,64,50,True)
    E1=bars(40,[(0,'m'),(0,'m'),(1,'M'),(0,'m')]*2); E2=bars(40,[(0,'m'),(5,'m'),(8,'M'),(7,'m')]*2); G=bars(43,[(0,'m'),(8,'M'),(5,'m'),(7,'M')]*2); b0=0
    pulses=[[0,1.5,3],[0,.75,2.5],[0,1,2.5,3.5],[.5,2,3.25],[0,1.5,2.25,3]]
    for part,ch in enumerate((E1,E2,G,E2[4:]+E1[4:],E1)):
        shape=rng.sample(pulses,2); arp=rng.sample([0,1,2,3,4,5],6)
        for i,(r,q) in enumerate(ch):
            b=b0+i*4; c=chord(low(r,52),q); six=c+[x+12 for x in c]
            for h in shape[i%2]: s.n('pizz',b+h,.3,low(r,40),84); s.n('syn',b+h,.25,low(r,28),70,2)
            if part in(1,2,3):
                for k in range(8 if part==2 else 6): s.n('mar',b+k/2+(0 if part!=3 else .25),.3,six[arp[(k+i)%6]],56+(12 if k%4==0 else 0),5)
            if part in(0,2,4): s.n('trem',b,4,[c[0]+24,c[2]+24] if part!=2 else [c[1]+24],44+i*2,2)
            if part==3: s.n('cello',b,3.9,[low(r,36),low(r,36)+7],70,3)
            if i%4==0: s.n('taiko',b,.5,40,70)
            if part>0:
                for k in (1,3): s.n('kit',b+k,.1,42,38)
            if i%4==2: s.n('vib',b+rng.choice((1,1.5,2.5)),3,[c[2]+12,c[1]+24],54)
        if part in(1,3):
            for t,d,p in tune(rng,40,ch,59,76,[[-2,1,1],[-1,3],[1.5,.5,-2],[-4]]): s.n('clar',b0+t,d,p,72,8)
        b0+=32
    s.n('trem',b0,5,[64,71],44); s.save('w/calm-watch.mid')

def advance():
    rng=random.Random(5); s=Song(118)
    s.inst('cello',42,110,76,50); s.inst('bass',43,112,80,45); s.inst('stac',48,96,44,55); s.inst('horn',60,116,50,75); s.inst('tbn',57,104,84,65); s.inst('tpt',56,92,72,70); s.inst('choir',52,86,64,90); s.inst('timp',47,114,60,65); s.inst('taiko',116,120,64,60); s.inst('legato',49,100,58,80); s.inst('kit',48,98,64,60,True)
    A=bars(36,[(0,'m'),(8,'M'),(3,'M'),(10,'M'),(0,'m'),(5,'m'),(8,'M'),(7,'M')]); B=bars(36,[(8,'M'),(10,'M'),(0,'m'),(0,'m'),(5,'m'),(8,'M'),(7,'M'),(7,'M')]); C=bars(39,[(0,'m'),(10,'M'),(8,'M'),(5,'m'),(0,'m'),(3,'M'),(8,'M'),(7,'M')])
    figures=[[0,.5,.75,1,1.5,2,2.5,2.75,3,3.5],[0,.75,1.5,2,2.75,3.5],[0,.5,1,1.25,1.5,2,2.5,3,3.25,3.5],[0,1.5,3]]; b0=0
    plan=[(A,0,None),(A,1,'horn'),(B,2,'legato'),(A,3,None),(C,2,'horn'),(B,1,'tpt'),(C,0,'horn')]
    for part,(ch,fig,lead) in enumerate(plan):
        soft=part in(0,3); full=part>=4
        for i,(r,q) in enumerate(ch):
            b=b0+i*4; c=chord(low(r,48),q); f=figures[fig]
            for k,h in enumerate(f): s.n('cello',b+h,.24,low(r,36)+(0 if k%3 else 0)+(12 if k%5==4 else 0),84 if soft else 104); s.n('bass',b+h,.24,low(r,28),78 if soft else 96)
            for h in ([0] if soft and i%2 else [0,1.5,3] if part%2 else [0,2,2.5,3.5]): s.n('taiko',b+h,.5,45 if h==0 else 50,92 if soft else 114)
            if not soft:
                for k in range(16): s.n('stac',b+k/4,.16,(c+[c[1]])[(k*(1+part%2)+i)%4]+12,86 if k%4==0 else 60,3)
                for h in (1,3): s.n('kit',b+h,.3,38,92 if full else 74)
                s.n('timp',b,1,low(r,38),108)
            if part==3: s.n('choir',b,3.95,[c[0]+12,c[1]+12,c[2]+12],70+i*4); s.n('timp',b+3,.5,low(r,38),70+i*5)
            if full: s.n('tbn',b,1.3,[low(r,48),low(r,48)+7],108); s.n('tbn',b+2,1.6,[low(r,48),low(r,48)+7],100)
            if part==6: s.n('choir',b,3.95,[x+12 for x in c],100)
            if i==7:
                for k in range(8): s.n('kit',b+2+k/4,.1,38,50+k*8,2)
            if i==0 and not soft: s.n('kit',b,3,49,112)
        if lead:
            key=39 if ch is C else 36
            for t,d,p in tune(rng,key,ch,60,77,[[1.5,.5,2],[2,1,1],[3,1],[1,1,2],[1.5,.5,1,1]]):
                s.n(lead,b0+t,d*.97,p,110 if lead=='horn' else 96)
                if part==6: s.n('tpt',b0+t,d*.97,p,92)
                if full and lead=='horn': s.n('horn',b0+t,d*.97,p-12,96)
        b0+=32
    s.n('tbn',b0,3,[39,51,58],116); s.n('horn',b0,3,[63,66,70],116); s.n('taiko',b0,1,45,124); s.n('kit',b0,4,49,118)
    s.save('w/battle-advance.mid')

def siege():
    rng=random.Random(9); s=Song(104)
    s.inst('gl',30,96,18,18); s.inst('gr',29,96,110,18); s.inst('ml',28,100,26,12); s.inst('mr',28,100,102,12); s.inst('bass',34,120,64,8); s.inst('str',48,90,64,70); s.inst('lead',29,92,70,60); s.inst('horn',60,104,56,70); s.inst('kit',16,122,64,24,True); s.inst('taiko',116,108,64,40)
    riffs=[[(0,0,1),(1,0,0),(1.5,0,0),(1.75,0,0),(2,3,1),(3,1,1)],[(0,0,0),(.25,0,0),(.5,0,0),(1,5,1),(2,0,0),(2.25,0,0),(2.5,0,0),(3,6,.5),(3.5,5,.5)],[(0,0,2),(2,-2,1),(3,3,1)],[(0,0,0),(.75,0,0),(1.5,0,0),(2,0,0),(2.75,3,.75),(3.5,1,.5)]]
    plan=[(38,0,'riff'),(38,1,'riff'),(38,2,'lead'),(41,3,'riff'),(38,None,'break'),(43,1,'riff'),(43,2,'lead')]; b0=0
    path=[0,0,-2,0,0,0,3,1]
    for part,(key,ri,kind) in enumerate(plan):
        ch=[]
        for i in range(8):
            r=key+path[i]; b=b0+i*4; ch.append((r,'m' if path[i]==0 else 'M'))
            if ri is None:
                s.n('str',b,3.95,[r+12,r+19,r+24],76+i*4)
                for h in ((0,1.5,2.5) if i%2 else (0,.75,1.5,3)): s.n('taiko',b+h,.4,45 if h==0 else 50,108)
                if i>3:
                    for h in (0,1,2,3): s.n('ml',b+h,.2,[r,r+7],100+i*2,2); s.n('mr',b+h,.2,[r,r+7],100+i*2,6); s.n('bass',b+h,.3,r-12,108,2)
                continue
            for h,o,d in riffs[ri]:
                if d==0: s.n('ml',b+h,.2,[r,r+7],116,2); s.n('mr',b+h,.2,[r,r+7],114,6); s.n('gl',b+h,.12,r,90,2); s.n('gr',b+h,.12,r,90,6)
                else: s.n('gl',b+h,d*.95,[r+o,r+o+7,r+o+12],110,3); s.n('gr',b+h,d*.95,[r+o,r+o+7],108,8)
                s.n('bass',b+h,max(.2,d*.9),r-12+o,114,2)
            kick=sorted({h for h,_,_ in riffs[ri]}) if kind=='riff' else [0,1.5,2.5]
            for h in kick: s.n('kit',b+h,.2,36,118,1)
            for h in ([1,3] if part%2 else [2]): s.n('kit',b+h,.2,38,122,1)
            for k in range(8 if kind=='riff' else 4): s.n('kit',b+k*(.5 if kind=='riff' else 1),.2,42 if kind=='riff' else 51,90 if k%2==0 else 64,2)
            if i%4==0: s.n('kit',b,2,49,116)
            if i==7:
                for k,d in enumerate((50,50,48,48,45,45,43,43)): s.n('kit',b+2+k/4,.2,d,98+k*3,1)
            if kind=='lead': s.n('str',b,3.95,[r+24,r+31],88)
        if kind=='lead':
            for t,d,p in tune(rng,key,ch,62,81,[[1,1,2],[1.5,.5,1,1],[3,1],[.5,.5,1,2]]): s.n('lead',b0+t,d*.98,p,104); s.n('horn',b0+t,d*.98,p-12,92)
        b0+=32
    s.n('gl',b0,3,[43,50,55],118); s.n('gr',b0,3,[43,50,55],118); s.n('bass',b0,3,31,116); s.n('kit',b0,3,49,122); s.n('kit',b0,.3,36,122)
    s.save('w/battle-siege.mid')
orchestral(); metal(); menu(); calm_night(); calm_watch(); advance(); siege()
FX={'battle-orchestral':'bass=g=3:f=90,equalizer=f=2800:t=q:w=1:g=1.5,acompressor=threshold=0.18:ratio=3:attack=15:release=180:makeup=2','battle-metal':'bass=g=3:f=80,equalizer=f=350:t=q:w=1:g=-2,acompressor=threshold=0.16:ratio=4:attack=8:release=120:makeup=2','menu':'bass=g=2:f=90,acompressor=threshold=0.2:ratio=2:makeup=1.5'}
FX['battle-advance']=FX['battle-orchestral']; FX['battle-siege']=FX['battle-metal']
FX['calm-night']='bass=g=1.5:f=90'; FX['calm-watch']='bass=g=2:f=80'
only=sys.argv[1:] or list(FX)
def render(n):
    subprocess.run(['fluidsynth','-ni','-q','-g','0.45','-r','44100','-o','synth.reverb.room-size=0.75','-o','synth.reverb.level=0.8','-o','synth.polyphony=512','-F',f'w/{n}.wav','/usr/share/sounds/sf3/MuseScore_General.sf3',f'w/{n}.mid'],check=True)
    subprocess.run(['ffmpeg','-y','-v','error','-i',f'w/{n}.wav','-af',FX[n]+f',loudnorm=I={-21 if n.startswith("calm") else -15}:TP=-1','-ar','44100','-b:a','128k' if n in('calm-night','calm-watch','battle-advance','battle-siege') else '160k',f'out/{n}.mp3'],check=True)
with ThreadPoolExecutor(3) as p: list(p.map(render,only))
