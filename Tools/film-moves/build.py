"""Packs the captured moves into Touchline/Resources/Film/moves.bin.

python3 build.py RETARGETED.json ../../Touchline/Resources/Film/moves.bin

Per frame (30 a second): path and heading of the body, hips and ankles in the body's own frame and the turn
of every bone, then where the hands are and which foot stands, as 16-bit whole numbers. Kicks carry the moment and place of contact. The goalkeeper's
saves and the slide on both knees after a goal come from ordinary video (capture.py, video.py); without those
clips the poses written down below stand in for them.
"""
import json,sys
import numpy as np
D=json.load(open(sys.argv[1]));R=D['rig'];B=D['bones'];C={k:np.array(v[1:],float) for k,v in D['clips'].items()}
def qm(a,b):
    ax,ay,az,aw=np.moveaxis(a,-1,0);bx,by,bz,bw=np.moveaxis(b,-1,0)
    return np.stack([aw*bx+ax*bw+ay*bz-az*by,aw*by-ax*bz+ay*bw+az*bx,aw*bz+ax*by-ay*bx+az*bw,aw*bw-ax*bx-ay*by-az*bz],-1)
def qr(q,v):
    v=np.broadcast_to(np.asarray(v,float),q.shape[:-1]+(3,));u=q[...,:3];w=q[...,3:];t=2*np.cross(u,v);return v+w*t+np.cross(u,t)
def fk(a):
    P={};Q={}
    for i,b in enumerate(B):
        q=a[:,3+i*4:7+i*4]
        if b=='Hips':P[b]=a[:,:3].copy();Q[b]=q
        else:
            p=R['parent'][b];P[b]=P[p]+qr(Q[p],R['off'][b]);Q[b]=qm(Q[p],q)
    for s in('Left','Right'):
        for t in('ToeBase','Toe_End'):
            p=R['parent'][s+t];P[s+t]=P[p]+qr(Q[p],R['off'][s+t]);Q[s+t]=qm(Q[p],np.broadcast_to(R['off'][s+t+'q'],Q[p].shape))
    return P,Q
def g(x,s):
    r=int(s*3*30)+1;k=np.exp(-np.arange(-r,r+1)**2/(2*(s*30)**2));k/=k.sum()
    # linear continuation at both ends keeps speed
    n=len(x);i=np.arange(-r,n+r);e=min(6,n-1);y=np.interp(np.clip(i,0,n-1),np.arange(n),x);y[:r]+=(np.arange(-r,0))*(x[e]-x[0])/e;y[-r:]+=np.arange(1,r+1)*(x[-1]-x[-1-e])/e
    return np.convolve(y,k,'valid')
def frm(d,h):
    d=d/np.linalg.norm(d);h=h-d*np.dot(h,d);h=h/np.linalg.norm(h);return np.stack([d,h,np.cross(d,h)],1)
def m2q(m):
    w=np.sqrt(max(0,1+m[0,0]+m[1,1]+m[2,2]))/2
    if w>.05:return np.array([m[2,1]-m[1,2],m[0,2]-m[2,0],m[1,0]-m[0,1],4*w*w])/(4*w)
    i=np.argmax(np.diag(m));j,k=(i+1)%3,(i+2)%3;s=np.sqrt(1+m[i,i]-m[j,j]-m[k,k])*2;q=np.zeros(4);q[i]=s/4;q[3]=(m[k,j]-m[j,k])/s;q[j]=(m[j,i]+m[i,j])/s;q[k]=(m[k,i]+m[i,k])/s;return q
inv=lambda q:q*np.array([-1,-1,-1,1])
rest=np.concatenate([R['off']['Hips'],*[R['off'][b+'q'] for b in B]])[None];P0,Q0=fk(rest)
kid={}
for s in('Left','Right'):kid.update({s+'Arm':s+'ForeArm',s+'ForeArm':s+'Hand',s+'UpLeg':s+'Leg',s+'Leg':s+'Foot'})
X=np.array([1.,0,0])
def pose(k,bend=None):
    # k: hips x,y,z; tilt towards +x (degrees), lean forward, twist about the long axis; then limb directions
    hx,hy,hz,tilt,lean,twist=k[:6];d=np.array(k[6:]).reshape(8,3);D=np.radians
    rx=lambda a:np.array([np.sin(a/2),0,0,np.cos(a/2)]);ry=lambda a:np.array([0,np.sin(a/2),0,np.cos(a/2)]);rz=lambda a:np.array([0,0,np.sin(a/2),np.cos(a/2)])
    rp=qm(rz(-D(tilt)*.86),qm(ry(D(twist)),rx(D(lean)*.5)));rc=qm(rz(-D(tilt)*1.06),qm(ry(D(twist)*1.2),rx(D(lean))))
    W={'Hips':qm(rp,Q0['Hips'][0])}
    def mix(a,b,t):
        b=b if a@b>0 else -b;q=a*(1-t)+b*t;return q/np.linalg.norm(q)
    for b,t in(('Spine',.3),('Spine1',.65),('Spine2',1.),('LeftShoulder',1),('RightShoulder',1)):W[b]=qm(mix(rp,rc,t),Q0[b][0])
    look=qm(rz(-D(tilt)*.75),rx(D(5)));W['Neck']=qm(mix(rc,look,.5),Q0['Neck'][0]);W['Head']=qm(look,Q0['Head'][0])
    lat=qr(rp,X);clat=qr(rc,X)
    for i,s in enumerate(('Left','Right')):
        for j,(u,l,hinge) in enumerate((('UpLeg','Leg',lat),('Arm','ForeArm',None))):
            a,b=d[i*4+j*2],d[i*4+j*2+1];a=a/np.linalg.norm(a);b=b/np.linalg.norm(b)
            if j:
                # A raised arm takes the collar bone with it, up and forward; without that the arm looks pulled out of its socket.
                c=qr(inv(rc),a);o=1 if P0[s+'Arm'][0][0]>P0['Spine2'][0][0] else -1
                W[s+'Shoulder']=qm(qm(rc,qm(ry(-o*D(20)*max(0,c[2])),rz(o*D(36)*((1+c[1])/2)**1.4))),Q0[s+'Shoulder'][0])
            if j==0:
                h=np.cross(b,a) ;h=h if np.linalg.norm(h)>.12 else hinge;h=h if h@hinge>0 else -h
                h=h/np.linalg.norm(h)*.6+hinge*.4;r0=X
            else:
                h=np.cross(a,b);r=np.cross(P0[s+'ForeArm'][0]-P0[s+'Arm'][0],P0[s+'Hand'][0]-P0[s+'ForeArm'][0]);r0=r/np.linalg.norm(r)
                h=h/np.linalg.norm(h) if np.linalg.norm(h)>.05 else qr(rc,r0)
                if bend is not None:h=bend[i]
            for bone,v in((s+u,a),(s+l,b)):
                M=frm(v,h)@frm(P0[kid[bone]][0]-P0[bone][0],r0).T;W[bone]=qm(m2q(M),Q0[bone][0])
        W[s+'Hand']=qm(qm(W[s+'ForeArm'],inv(Q0[s+'ForeArm'][0])),Q0[s+'Hand'][0])
        W[s+'Foot']=qm(qm(W[s+'Leg'],inv(Q0[s+'Leg'][0])),qm(rx(D(35*min(1,tilt/60)) ),Q0[s+'Foot'][0]))
    out=[hx,hy,hz]
    for b in B:
        p=R['parent'][b];out+=list(W[b] if b=='Hips' else qm(inv(W[p]),W[b]))
    return np.array(out)
def spline(keys,T):
    t=np.array([k[0] for k in keys]);y=np.array([k[1] for k in keys],float);m=np.gradient(y,t,axis=0);m[0]=m[-1]=0;o=[]
    for u in T:
        i=min(max(np.searchsorted(t,u)-1,0),len(t)-2);h=t[i+1]-t[i];s=min(1,max(0,(u-t[i])/h));o.append((2*s**3-3*s*s+1)*y[i]+(s**3-2*s*s+s)*h*m[i]+(3*s*s-2*s**3)*y[i+1]+(s**3-s*s)*h*m[i+1])
    return np.array(o)
# The two dives, after broadcast pictures of keepers at penalties: wide and low before it, weight over the
# near knee, far leg pushing long, hands leading; down on hand and forearm, then shoulder, ribs and hip, the
# upper leg last; the slide rolls him towards his chest and the knees come up under him.
#        hips            tilt lean twist | near thigh,shin | near upper arm, forearm | far thigh, shin | far upper arm, forearm
S0=[0,.8,-.05, 0,38,0, .42,-.72,.55, .12,-.9,-.42, .55,-.72,.35, .25,-.35,.9, -.42,-.72,.55, -.12,-.9,-.42, -.55,-.72,.35, -.25,-.35,.9]
# The near foot steps out towards the ball, and both hands start for it together, across the front of the chest.
S1=[.25,.75,.03, 18,36,8, .5,-.55,.67, -.02,-.95,-.32, .55,-.62,.55, .62,-.05,.78, -.66,-.68,.32, -.62,-.76,-.2, -.22,-.72,.66, .42,-.12,.9]
high=[(0,S0),(.18,S1),
 (.36,[.8,.92,.04, 44,22,6, -.18,-.96,.2, -.52,-.85,-.05, .8,.2,.56, .8,.42,.42, -.55,-.76,.34, -.8,-.6,-.1, .32,.12,.94, .74,.36,.56]),
 (.52,[1.32,1.03,.04, 65,13,4, -.62,-.76,.18, -.84,-.5,-.2, .86,.36,.36, .89,.42,.18, -.52,-.5,.69, -.75,-.6,-.28, .7,.58,.42, .9,.4,.17]),
 (.7,[1.86,1.0,.02, 81,9,3, -.88,-.4,.24, -.9,-.12,-.42, .92,.26,.28, .95,.26,.15, -.78,-.16,.6, -.88,-.26,-.4, .83,.42,.36, .94,.3,.14]),
 (.86,[2.27,.74,0, 94,10,13, -.9,-.18,.4, -.88,.02,-.48, .9,-.22,.38, .88,-.28,.38, -.88,.1,.46, -.94,-.04,-.34, .84,.12,.52, .86,-.12,.5]),
 (1.0,[2.58,.37,0, 96,14,14, -.86,-.14,.5, -.8,-.04,-.6, .84,-.16,.5, .86,-.12,.48, -.9,.2,.36, -.93,.1,-.34, .62,-.05,.78, .72,-.4,.56]),
 # He lands on his side: lower forearm, shoulder, hip; the upper hand comes down in front of his face.
 (1.2,[2.92,.2,0, 92,14,16, -.76,-.06,.64, -.76,-.06,-.64, .84,-.12,.52, .9,-.05,.42, -.8,.1,.58, -.92,-.05,-.4, .3,-.36,.88, .62,-.68,.4]),
 (1.42,[3.05,.18,0, 90,16,20, -.66,-.06,.75, -.7,-.05,-.71, .82,-.12,.55, .9,-.04,.42, -.68,.02,.73, -.88,-.14,-.46, .12,-.46,.88, .5,-.8,.32]),
 (1.6,[3.07,.18,0, 88,18,28, -.6,-.06,.8, -.66,-.05,-.75, .74,-.12,.66, .88,-.04,.48, -.68,.02,.73, -.87,-.14,-.48, .1,-.46,.88, .48,-.8,.34])]
low=[(0,S0),(.17,S1),
 (.34,[.66,.56,.05, 46,30,8, .42,-.42,.8, -.3,-.85,-.43, .84,-.45,.35, .8,-.45,.4, -.62,-.7,.36, -.78,-.6,-.12, .3,-.5,.81, .75,-.45,.48]),
 (.52,[1.1,.34,.04, 74,20,14, -.2,-.2,.96, -.78,-.2,-.58, .93,-.24,.28, .92,-.28,.26, -.8,-.36,.48, -.92,-.3,-.24, .78,-.1,.62, .92,-.2,.33]),
 (.7,[1.5,.21,.02, 90,14,14, -.66,-.06,.75, -.84,-.04,-.54, .92,-.12,.36, .94,-.07,.33, -.88,.12,.46, -.94,.0,-.34, .72,.0,.7, .9,-.2,.38]),
 (.9,[1.76,.19,0, 91,14,16, -.66,-.06,.75, -.74,-.05,-.67, .86,-.12,.48, .92,-.05,.38, -.8,.1,.58, -.92,-.04,-.38, .32,-.34,.88, .62,-.66,.42]),
 (1.15,[1.92,.18,0, 90,16,20, -.64,-.06,.77, -.68,-.05,-.73, .82,-.12,.55, .9,-.04,.42, -.7,.02,.71, -.88,-.14,-.46, .12,-.46,.88, .5,-.8,.32]),
 (1.5,[1.95,.18,0, 88,18,28, -.6,-.06,.8, -.66,-.05,-.75, .74,-.12,.66, .88,-.04,.48, -.68,.02,.73, -.87,-.14,-.48, .1,-.46,.88, .48,-.8,.34])]
# Out at a man's feet he makes himself big, as Schmeichel did: one leg flung out along the grass, the other knee down,
# trunk up, both arms wide and low, palms to the ball. Then he is up again.
star=[(0,S0),(.14,[0,.72,.08, 2,30,0, .62,-.6,.5, .35,-.9,-.25, .78,-.55,.3, .7,-.2,.68, -.5,-.6,.62, -.22,-.85,-.48, -.78,-.55,.3, -.7,-.2,.68]),
 (.32,[.02,.5,.2, 4,16,3, .9,-.36,.24, .93,-.36,.02, .88,-.34,.32, .84,-.36,.4, -.42,-.78,.46, -.2,-.18,-.96, -.86,-.2,.46, -.82,-.1,.56]),
 (.62,[.03,.47,.24, 3,14,2, .92,-.32,.22, .94,-.33,.0, .86,-.42,.3, .82,-.42,.4, -.4,-.8,.44, -.18,-.16,-.97, -.86,-.3,.42, -.82,-.2,.54]),
 (.95,[.02,.6,.2, 3,30,0, .6,-.55,.58, .3,-.94,-.18, .6,-.72,.35, .5,-.5,.7, -.4,-.74,.54, -.16,-.6,-.78, -.6,-.72,.35, -.5,-.5,.7]),
 (1.3,S0),(1.5,S0)]
T=np.arange(0,1.55,1/30)
def lowest(P):return np.min([P[b][:,1]-(.12 if b in('Hips','Spine','Spine1','Spine2','Head') else .085 if 'Foot' in b else .06) for b in P if 'End' not in b],0)
def dive(keys):
    # Nothing of him goes into the grass.
    # An elbow goes straight and bends again, it does not spin: its axis follows the bend slowly and never flips.
    K=spline(keys,T);H=[]
    for k in K:
        d=np.array(k[6:]).reshape(8,3);now=[]
        for i in(0,1):
            a,b=(v/np.linalg.norm(v) for v in d[i*4+2:i*4+4]);c=np.cross(a,b);h=H[-1][i] if H else c/np.linalg.norm(c)
            h=h-a*(h@a);h/=np.linalg.norm(h)
            if c@h>0:t=h+c*.9;t-=a*(t@a);h=t/np.linalg.norm(t)
            now.append(h)
        H.append(now)
    a=np.array([pose(k,h) for k,h in zip(K,H)])
    for _ in range(3):a[:,1]+=np.maximum(0,g(np.maximum(0,-.09-lowest(fk(a)[0])),.05))
    return a
C['dive high'],C['dive low'],C['dive star']=dive(high),dive(low),dive(star)
# A defender's block: from the hips a long step across to his right, hands behind his back.
if 'ArmsBehindBack_SR' in C:C['block']=C['ArmsBehindBack_SR'][1041:1086]
def part(a,f,far=1.):
    # The pose between two captured frames.
    i=int(f);j=min(i+1,len(a)-1);k=f-i;b=a[j].copy();o=a[i].copy()
    for q in range(3,len(o),4):
        if o[q:q+4]@b[q:q+4]<0:b[q:q+4]*=-1
        o[q:q+4]=o[q:q+4]*(1-k)+b[q:q+4]*k;o[q:q+4]/=np.linalg.norm(o[q:q+4])
    o[:3]=o[:3]*(1-k)+b[:3]*k;return o
def mix(x,y,k):return part(np.stack([x,y,y]),k)
def aim(r,b,to,way,w):
    # Turns one bone so that the next joint lies the given way, as far as w says.
    P,Q=fk(r[None]);v=P[to][0]-P[b][0];v/=np.linalg.norm(v);way=way/np.linalg.norm(way);c=np.cross(v,way);q=np.append(c,1+v@way);q/=np.linalg.norm(q);z=np.array([0,0,0,1.]);q=z*(1-w)+q*w;q/=np.linalg.norm(q)
    p=Q[R['parent'][b]][0];i=3+4*B.index(b);r=r.copy();r[i:i+4]=qm(inv(p),qm(q,Q[b][0]));return r
def warp(a,src):return np.array([part(a,f) for f in src])
def tidy(a,s=.07):
    # Some part of him is always on the grass.
    a=a.copy();a[:,1]-=g(lowest(fk(a)[0]),s);return a
def footed(a):
    # A camera that turns after a man does not say how far he goes: his feet do. The one that is down stays where it is.
    a=tidy(a);a[:,[0,2]]=0;P,_=fk(a);k=['LeftFoot','LeftToeBase','RightFoot','RightToeBase'];p=np.stack([P[b] for b in k],1);h=p[:,:,1]-[.09,.02,.09,.02]
    w=np.exp(-(h[1:]+h[:-1])/2/.018)+1e-9;w/=w.sum(1,keepdims=True);v=-((p[1:]-p[:-1])[:,:,[0,2]]*w[:,:,None]).sum(1);down=(h[1:]+h[:-1]).min(1)/2<.05
    # With both feet off the ground he goes on as he left it.
    i=np.arange(len(v))
    if down.any():v=np.stack([np.interp(i,i[down],v[down,c]) for c in(0,1)],1)
    a[1:,[0,2]]=np.cumsum(np.stack([g(v[:,c],.05) for c in(0,1)],1),0);return a
for n in('strike','press','shield'):
    if n in C:C[n]=footed(C[n]);print(n,'goes',(np.linalg.norm(np.diff(C[n][:,[0,2]],axis=0),axis=1)*30)[::4].round(1))
# In the filmed high dive: the picture (30 a second) in which he leaves the ground, and that in which his knee is back on it.
HIGH=(24,34)
def saves(name,begin,push,catch):
    # A keeper in training, taken from video: step, push-off, stretch, the catch on the ground, rolling on with the ball
    # and up on one knee. He plays it at half pace for a match, so the way to the ball is quicker here.
    a=tidy(C[name]);src=[float(begin)]
    while src[-1]<len(a)-2:src.append(src[-1]+1.5-.4*min(1,max(0,(src[-1]-catch-2)/12)))
    a=warp(a,src);a[:,0]-=a[0,0];src=np.array(src)
    if 'stance' in C:
        # Out of the ready stance.
        s=tidy(C['stance'])[0]
        for i in range(8):k=i/8;k=k*k*(3-2*k);b=mix(s,a[i],k);b[[0,2]]=a[i][[0,2]];a[i]=b
    # The high one: the same push-off, carried up into the air and down again as anything falls, arms after the ball.
    t=np.arange(len(a))/30;u0=t[np.searchsorted(src,push)];T=.76;u=np.clip((t-u0)/T,0,1);h=a.copy();h[:,1]+=4.905*T*T*u*(1-u);h[:,0]+=.35*u
    for i in range(len(h)):
        w=np.sin(np.pi*min(1,max(0,(t[i]-u0+.12)/(T+.05))));w=min(1,w*1.4)
        for s,z in(('Left',.1),('Right',.3)):
            h[i]=aim(h[i],s+'Arm',s+'ForeArm',np.array([.78,.6,z]),w*.8);h[i]=aim(h[i],s+'ForeArm',s+'Hand',np.array([.8,.55,z]),w*.8)
    return a,h
def spread():
    # From close range: he drops into a wide split, trunk up, hands out, as the ball is struck.
    a=tidy(C['leg']);a[:,0]-=a[0,0];m=len(a)-1;return warp(a,m*(1-np.exp(-np.arange(47)*1.55/m)))
if 'save' in C:C['dive low'],C['dive high']=saves('save',4,21,36)
if 'save 2' in C:
    # Another one, beaten at full stretch with one hand. Once he rolls over, the video hides his arms and legs: from there on he gets up as in the first.
    a,b=tidy(C['save 2']),tidy(C['save']);i,j,n=34,52,12;b=b.copy();b[:,[0,2]]+=a[i+n//2,[0,2]]-b[j+n//2,[0,2]]
    C['save 2']=np.concatenate([a[:i],[mix(a[i+k],b[j+k],(1-np.cos(np.pi*(k+1)/(n+1)))/2) for k in range(n)],b[j+n:]]);C['dive low 2'],C['dive high 2']=saves('save 2',3,15,29)
def square(a,t):
    # Turned so that he faces the pitch at moment t and travels along his goal line, to his left.
    _,Q=fk(a);f=qr(qm(Q['Spine2'],np.broadcast_to(inv(Q0['Spine2'][0]),Q['Spine2'].shape)),[0,0,1.])[t:t+6].mean(0);y=-np.arctan2(f[0],f[2]);u=np.broadcast_to([0,np.sin(y/2),0,np.cos(y/2)],(len(a),4))
    a=a.copy();a[:,3:7]=qm(u,a[:,3:7]);a[:,2]=0;return a
def leap(name,push,land,peak=.24,quick=1.12,end=96):
    # A real leap after a high ball, taken from video: crouch, push-off from the near foot, both hands up to it, down over
    # knee, hip and forearm, legs thrown up behind, up again. The video does not say how high he is; falling does.
    a=square(tidy(C[name][:end]),max(0,push-12));n=len(a);t=np.arange(n);u=np.clip((t-push)/(land-push),0,1);a[:,1]+=g(4*peak*u*(1-u),.02);begin=push-9
    src=[float(begin)]
    air=(land-push)/30/(8*peak/9.81)**.5
    while src[-1]<n-2:src.append(src[-1]+(air if push<=src[-1]<land else quick+.5*min(1,max(0,(src[-1]-land-8)/14))))
    a=warp(a,src);a[:,0]-=a[0,0]
    if 'stance' in C:
        s=tidy(C['stance'])[0]
        for i in range(6):k=i/6;k=k*k*(3-2*k);b=mix(s,a[i],k);b[[0,2]]=a[i][[0,2]];a[i]=b
    # Seconds from the start to push-off, to full stretch and to the ground again.
    P,_=fk(a);at=lambda f:int(np.searchsorted(src,f));o=at(push);l=at(land);far=np.maximum(P['LeftHand'][o:l],P['RightHand'][o:l])@np.array([.7,.7,0]);return a,[round(o/30,3),round((o+int(far.argmax()))/30,3),round(l/30,3)]
flight=None
if 'high' in C:C['dive high'],flight=leap('high',*HIGH);C.pop('dive high 2',None);print('high dive',flight)
if 'dive low 2' not in C:C['dive low 2']=C['dive low']
if 'leg' in C:C['dive star']=spread()
def knees(joy=None):
    # A goal: down on both knees out of the sprint, sliding on over the grass, then up from the heels with a roar, arms
    # thrown wide and head back, as a player did it on video.
    a=tidy(C['roar']);_,Q=fk(a);f=qr(qm(Q['Hips'][0],inv(Q0['Hips'][0])),[0,0,1.]);y=-np.arctan2(f[0],f[2]);u=np.array([0,np.sin(y/2),0,np.cos(y/2)])
    a[:,:3]=qr(np.broadcast_to(u,(len(a),4)),a[:,:3]);a[:,3:7]=qm(np.broadcast_to(u,(len(a),4)),a[:,3:7]);a[:,[0,2]]-=a[0,[0,2]];a[:,[0,2]]*=.6
    # He stays there, swaying, as long as the picture lasts.
    n=len(a)-2;a=np.concatenate([a[:n],warp(a,n-1-9*(1-np.cos(np.arange(1,111)/55*np.pi*2)))])
    # Then head, chest and arms go on as those of a man who has just won, filmed from the waist up.
    if joy:
        up=[b for b in B if b not in('Hips','Spine') and 'Leg' not in b and 'Foot' not in b];o=C[joy];h=len(o)-2;o=np.concatenate([o[:h],warp(o,h-1-12*(1-np.cos(np.arange(1,91)/45*np.pi)))]);m=int(2.0*30);w=11
        for i in range(m,len(a)):
            k=min(1,(i-m)/w);k=k*k*(3-2*k);j=min(len(o)-1,i-m);r=mix(a[i],o[j],k)
            for b in up:c=3+4*B.index(b);a[i,c:c+4]=r[c:c+4]
        a=a[:m+len(o)]
    t=np.arange(len(a))/30;v,b=6.2,6.4;s=np.minimum(t,v/b);a[:,2]+=v*s-b*s*s/2;return a
if 'roar' in C:
    C['knees']=knees('fists down' if 'fists down' in C else None)
    if 'fists up' in C:C['knees 2']=knees('fists up')
def slide():
    # A sliding tackle out of real pieces: the last stride of a run, down on the hip with one leg
    # out in front (a man coming out of a roll passes through exactly that), then up and running again.
    a=C['128_11'];out=[];x=0.;d=a[90,[0,2]]-a[0,[0,2]];d/=np.linalg.norm(d);down=a[35,[0,2]].copy()
    n=len(a);T0,T1=.24,.95
    for i in range(int((T1+(n-1-38)/30)*30)):
        t=i/30
        if t<T0:k=t/T0;k=k*k*(3-2*k);r=mix(part(a,min(5,t*30*.6)),part(a,34.5),k)
        elif t<T1:r=part(a,34.5+3.5*((t-T0)/(T1-T0))**2)
        else:r=part(a,38+(t-T1)*30)
        # The leg that goes for the ball is stretched along the grass, the arm on that side out for balance.
        w=min(1,max(0,(t-.06)/.2))*min(1,max(0,(T1+.1-t)/.3));w=w*w*(3-2*w);f=np.array([d[0],0,d[1]]);o=np.array([f[2],0,-f[0]])*(1 if LEAD=='LeftLeg' else -1);u=np.array([0,1.,0]);e=LEAD[:-3]
        r=aim(r,e+'UpLeg',e+'Leg',f+o*.2-u*.17,w);r=aim(r,e+'Leg',e+'Foot',f+o*.05-u*.27,w);r=aim(r,e+'Foot',e+'ToeBase',f*.8+u*.42+o*.1,w*.8)
        r=aim(r,e+'Arm',e+'ForeArm',o*.9+f*.25-u*.25,w*.85);r=aim(r,e+'ForeArm',e+'Hand',o*.55+f*.7+u*.1,w*.85)
        v=5.6 if t<T0 else 5.6-4.2*((t-T0)/(T1-T0))
        if t<T1:x+=v/30;r[[0,2]]=down+d*x
        else:r[[0,2]]=r[[0,2]]-part(a,38)[[0,2]]+down+d*x
        out.append(r)
    return np.array(out)
def lead():
    P,_=fk(C['128_11'][35:36]);return 'LeftLeg' if P['LeftFoot'][0][1]>P['RightFoot'][0][1] else 'RightLeg'
LEAD=lead();C['slide']=slide()
def mend(a,name=''):
    # Where a marker was lost a joint spins for a few frames: it goes straight from the last good turn to the next.
    a=a.copy();n=len(a)
    for i,b in enumerate(B):
        q=a[:,3+i*4:7+i*4];lim=.62 if 'Foot' in b or 'Hand' in b else .8;w=2*np.arccos(np.clip(np.abs((q[1:]*q[:-1]).sum(1)),0,1));bad=np.zeros(n,bool)
        for j in np.where(w>lim)[0]:bad[max(0,j-1):j+3]=True
        j=0
        while j<n:
            if not bad[j]:j+=1;continue
            e=j
            while e<n and (bad[e] or bad[e:e+5].any()):e+=1
            x=q[j-1] if j else q[min(e,n-1)];y=q[e] if e<n else x;y=y if x@y>=0 else -y
            for c in range(j,e):k=(c-j+1)/(e-j+1);v=x*(1-k)+y*k;q[c]=v/np.linalg.norm(v)
            print('mended',name,b,j,e);j=e
        a[:,3+i*4:7+i*4]=q
    return a
def swing(a):
    # In the narrow capture room people ran with their arms held in. The swing they have is kept in time with
    # the legs but widened, about its own middle, to that of somebody running in the open.
    P,Q=fk(a);pace=np.linalg.norm(np.diff(P['Hips'][:,[0,2]],axis=0),axis=1).mean()*30
    if pace<2.2 or len(a)<20:return a
    f=qr(qm(Q['Spine2'],np.broadcast_to(inv(Q0['Spine2'][0]),Q['Spine2'].shape)),[0,0,1.]);f[:,1]=0;f/=np.linalg.norm(f,axis=1)[:,None]
    now=(((P['LeftHand']-P['LeftArm'])-(P['RightHand']-P['RightArm']))*f).sum(1).std();more=np.clip(min(.3,.1+.045*pace)/now,1,1.9);a=a.copy()
    for b in('LeftArm','RightArm'):
        i=3+4*B.index(b);q=a[:,i:i+4]*np.where(a[:,i:i+4]@a[0,i:i+4]<0,-1,1)[:,None];m=q.mean(0);m/=np.linalg.norm(m);d=qm(np.broadcast_to(inv(m),q.shape),q);d*=np.where(d[:,3:]<0,-1,1)
        w=np.arccos(np.clip(d[:,3],-1,1));u=d[:,:3]/(np.sin(w)[:,None]+1e-9);w=np.minimum(w*more,1.);a[:,i:i+4]=qm(np.broadcast_to(m,q.shape),np.concatenate([u*np.sin(w)[:,None],np.cos(w)[:,None]],1))
    return a
def loose(a):
    # The markers put knees and elbows some degrees more bent than they were: nobody walked upright, or let an arm
    # hang. The least bend in a clip is taken for a straight leg (6 degrees) and a hanging arm (14). Feet keep
    # their turn, and the way from hip to ankle stays, so he only stands taller.
    a=a.copy();P,Q=fk(a);before=np.minimum(P['LeftFoot'][:,1],P['RightFoot'][:,1]);v=np.linalg.norm(np.gradient(np.stack([g(P['Hips'][:,i],.2) for i in(0,2)],1),axis=0),axis=1)*30;slow=np.clip((2.6-v)/1.,0,1)
    col=lambda b:slice(3+4*B.index(b),7+4*B.index(b));own=lambda b,w:qm(inv(fk(a)[1][R['parent'][b]]),w)
    def about(ax,z):return np.concatenate([ax*np.sin(z/2)[:,None],np.cos(z/2)[:,None]],1)
    for s in('Left','Right'):
        for up,low,end,least,most in((s+'UpLeg',s+'Leg',s+'Foot',6,20),(s+'Arm',s+'ForeArm',s+'Hand',14,26)):
            P,Q=fk(a);u=P[low]-P[up];f=P[end]-P[low];ax=np.cross(u,f);n=np.linalg.norm(ax,axis=1);k=np.degrees(np.arctan2(n,(u*f).sum(1)));ax/=n[:,None]
            e=np.clip((110-k)/60,0,1);leg='Leg' in low;z=np.radians(np.clip(np.percentile(k,4)-least,-10,most)*e*e*(3-2*e))
            # Hands held up in front of him are for running, not for a stroll.
            if not leg:z=np.maximum(z,np.radians(g(np.clip(k-42,0,90)*.75*slow,.12)))
            foot=Q[end].copy()
            if leg:a[:,col(up)]=own(up,qm(about(ax,z/2),Q[up]))
            a[:,col(low)]=own(low,qm(about(ax,-z/2 if leg else -z),Q[low]))
            if leg:a[:,col(end)]=own(end,foot)
    P,_=fk(a);a[:,1]+=g(before-np.minimum(P['LeftFoot'][:,1],P['RightFoot'][:,1]),.06);return a
def upright(a,most):
    # Men who watch the ball carry the chest over the hips and the head up; the captured ones often looked at the floor.
    # A trunk bent forward further than `most` degrees at walking pace is brought back, and the head goes level.
    a=a.copy();col=lambda b:slice(3+4*B.index(b),7+4*B.index(b))
    def about(ax,z):return np.concatenate([ax*np.sin(z/2)[:,None],np.cos(z/2)[:,None]],1)
    def turned(b,ax,z):_,Q=fk(a);a[:,col(b)]=qm(inv(Q[R['parent'][b]]),qm(about(ax,z),Q[b]))
    P,Q=fk(a);v=np.linalg.norm(np.gradient(np.stack([g(P['Hips'][:,i],.2) for i in(0,2)],1),axis=0),axis=1)*30;slow=np.clip((3.4-v)/1.2,0,1)
    f=qr(qm(Q['Hips'],np.broadcast_to(inv(Q0['Hips'][0]),Q['Hips'].shape)),[0,0,1.]);f[:,1]=0;f/=np.linalg.norm(f,axis=1)[:,None];ax=np.cross([0,1.,0],f)
    d=P['LeftArm']+P['RightArm']-P['LeftUpLeg']-P['RightUpLeg'];lean=np.degrees(np.arctan2((d*f).sum(1),d[:,1]));back=np.radians(g(np.clip(lean-most,0,40)*.85*slow,.1))
    for b,w in(('Spine',.4),('Spine1',.35),('Spine2',.25)):turned(b,ax,-back*w)
    _,Q=fk(a);h=qr(qm(Q['Head'],np.broadcast_to(inv(Q0['Head'][0]),Q['Head'].shape)),[0,0,1.]);dip=np.degrees(np.arcsin(np.clip(-h[:,1],-1,1)));x=np.cross([0,1.,0],h);x/=np.linalg.norm(x,axis=1)[:,None]
    lift=np.radians(g(np.clip(dip-6,-30,40)*.8,.1))
    for b,w in(('Neck',.5),('Head',.5)):turned(b,x,-lift*w)
    return a
def under(P,Q,s):
    # How high the heel and the ball of a foot are.
    return np.stack([(P[s+'Foot']+qr(qm(Q[s+'Foot'],inv(np.broadcast_to(Q0[s+'Foot'][0],Q[s+'Foot'].shape))),[0,-.115,-.05]))[:,1],P[s+'ToeBase'][:,1]-.02])
def tread(P,Q):
    # Which foot stands on the ground: its lowest point, heel or ball of the foot, is down and at rest.
    v=np.linalg.norm(np.gradient(np.stack([g(P['Hips'][:,i],.1) for i in(0,2)],1),axis=0),axis=1)*30;out=[]
    for s in('Left','Right'):
        # Under the heel, and under the ball of the foot.
        heel=P[s+'Foot']+qr(qm(Q[s+'Foot'],inv(np.broadcast_to(Q0[s+'Foot'][0],Q[s+'Foot'].shape))),[0,-.115,-.05]);ball=P[s+'ToeBase']-[0,.02,0]
        sp=[np.linalg.norm(np.gradient(p[:,[0,2]],axis=0),axis=1)*30 for p in(heel,ball)]
        on=((heel[:,1]<.05)&(sp[0]<.45+.22*v))|((ball[:,1]<.045)&(sp[1]<.45+.22*v))
        for want in(False,True):
            i=0
            while i<len(on):
                j=i
                while j<len(on) and on[j]==on[i]:j+=1
                if on[i]==want and j-i<3 and i>0 and j<len(on):on[i:j]=not want
                i=j
        out.append(on.astype(float))
    return np.stack(out,1)
if __name__=='__main__':
    # Not used: basketball (102), where the arms are busy with a ball, runs with arms that hardly swing,
    # and subject 104, whose feet were lost in every step.
    loco='16_08 16_55 16_11 16_13 16_17 16_19 16_15 16_33 35_17 35_19 127_03 127_06 127_09 127_11 127_13 127_14 127_15 127_16 127_18 127_20 128_02 128_03 128_05 128_06 141_01 141_20 141_31 141_32 143_01 143_02 143_04 143_39 139_02 139_12 38_03 Rushed_FR Rushed_BR Rushed_SR WideLegs_SR Crouched_SR OnToesCrouched_FR OnToesCrouched_BR OnToesCrouched_SR OnToesCrouched_ID Neutral_SR Neutral_FW Neutral_FR Neutral_BR Neutral_SW Neutral_TR1 38_04 40_02 41_02 09_12'.split()
    # Closing a man down and holding him off, from matches on video.
    loco+=['press','shield']
    # Standing and waiting: a man who stays where he is plays one of these through.
    idle=['Neutral_ID','WideLegs_ID','77_02','113_21']
    act=['10_01','10_02','10_03','10_05','10_06','11_01','block','16_03','13_39','140_01','140_02','dive high','dive low','dive star','dive high 2','dive low 2','slide','128_11','127_23','124_06','127_21','18_05','19_05']
    trim={'141_33':(0,6),'143_39':(0,5),'143_40':(0,5),'139_02':(1,6),'140_01':(.8,5.6),'140_02':(1.1,5.8),'m-cheer-05':(.2,6.3),'m-cheer-04':(.2,5),'f-cheer-02':(.4,15),'WideLegs_SR':(4,14),'Crouched_SR':(4,12),
          'Rushed_FR':(3.3,20),'Rushed_BR':(3.3,16),'Rushed_SR':(2,16),'OnToesCrouched_FR':(3.3,12),'OnToesCrouched_BR':(3.3,16),'OnToesCrouched_SR':(3.3,18),'OnToesCrouched_ID':(0,3),'Neutral_SR':(3.3,12),'Neutral_FW':(4,22),'Neutral_FR':(4,24),'Neutral_BR':(4,18),'Neutral_SW':(4,16),'Neutral_TR1':(4,44),'Neutral_ID':(1,13),'WideLegs_ID':(1,10),'124_06':(1.6,5.3),'18_05':(.4,3.6),'19_05':(.4,3.6)}
    # Moves over the ground: the body has no clear front there, so the way he travels is his heading.
    roll=['slide','knees','knees 2','128_11','127_23'];ups=('140_01','140_02')
    # A shot in a real match, from video.
    shots=act[:6]+['strike'];act.append('strike')
    # Joy after a goal: whole captured cheers.
    cheers=['knees','knees 2','m-cheer-05','m-cheer-04','f-cheer-02']
    rows=[];index=[]
    for n in [x for x in loco+act+cheers+idle if x in C]:
        a=C[n].copy()
        if n in trim:a=a[int(trim[n][0]*30):int(trim[n][1]*30)]
        if n not in act[:6] and 'dive' not in n:a=mend(a,n)
        P,Q=fk(a)
        # drop spells where capture jumps
        j=np.abs(np.linalg.norm(np.diff(P['Hips'],axis=0),axis=1))*30;bad=np.where(j>9)[0]
        for i in range(len(B)):
            q=a[:,3+i*4:7+i*4];q/=np.linalg.norm(q,axis=1,keepdims=True)
            for k in range(1,len(q)):
                if q[k]@q[k-1]<0:q[k]*=-1
        if n in loco:a=swing(a)
        if n in loco+idle:a=upright(loose(a) if 'Crouched' not in n else a,16 if 'Crouched' in n else 5)
        P,Q=fk(a);ankle=np.minimum(P['LeftFoot'][:,1],P['RightFoot'][:,1])
        if 'dive' not in n:
            if n in ups:floor=np.median(ankle[-20:])-.09
            elif n in roll:floor=0
            else:floor=np.percentile(np.minimum(*[under(P,Q,s).min(0) for s in('Left','Right')]),10)
            if n in ups or n in roll:
                # Some part of him is always on the grass.
                floor=g(lowest(P),.12)
            a[:,1]-=floor
            for j in P:P[j][:,1]-=floor
        lying=n in ups or 'dive' in n
        def yaw(q,v):f=qr(q,v);return np.arctan2(f[:,0],f[:,2])
        w=qm(Q['Hips'],np.broadcast_to(inv(Q0['Hips'][0]),Q['Hips'].shape));c=qm(Q['Spine2'],np.broadcast_to(inv(Q0['Spine2'][0]),w.shape))
        f=qr(w,[0,0,1.])*.6+qr(c,[0,0,1.])*.4;h=np.unwrap(np.arctan2(f[:,0],f[:,2]))
        if lying:h=np.zeros(len(a));rx,rz=(a[:,0]*0,a[:,2]*0)
        elif n in roll:h=0*h+np.arctan2(a[-1,0]-a[0,0],a[-1,2]-a[0,2]);rx,rz=g(a[:,0],.16),g(a[:,2],.16)
        else:h=g(h,.12);rx,rz=g(a[:,0],.16),g(a[:,2],.16)
        s,co=np.sin(h),np.cos(h)
        loc=lambda p:np.stack([(p[:,0]-rx)*co-(p[:,2]-rz)*s,p[:,1],(p[:,0]-rx)*s+(p[:,2]-rz)*co],1)
        u=np.stack([0*h,np.sin(-h/2),0*h,np.cos(h/2)],1);hq=qm(u,a[:,3:7])
        kind=2 if n in act+cheers else 5 if n in idle else 6 if 'Crouched' in n else 1
        q=a[:,3:].copy();q[:,:4]=hq
        for i in range(len(B)):
            z=q[:,i*4:i*4+4];z*=np.where(z[:,3:]<0,-1,1)
        index.append([n,sum(map(len,rows)),len(a),kind]);rows.append(np.concatenate([np.stack([rx-rx[0],rz-rz[0],h],1),loc(a[:,:3]),loc(P['LeftFoot']),loc(P['RightFoot']),q[:,[i for i in range(len(B)*4) if i%4<3]],loc(P['LeftHand']),loc(P['RightHand']),tread(P,Q)],1))
    # Walking and running straight on: whole strides at a few speeds, from three men, all beginning at the same moment of the stride.
    import run
    U=run.Runs(globals())
    if 'run arms' in C:U.jog,late=U.arms(C['run arms']);U.sprint,_=U.arms(C['sprint arms'],late)
    stroll=[.7,1.1,1.5,2.];speeds=stroll+[2.4,3.4,4.9,6.4,7.8,9.2];rates=[];men=[(['09_01','09_02','09_03','09_06'],0.,['08_05','07_12']),(['128_02','128_03'],.3,['35_01','35_02']),(['16_35','35_17','35_19'],.3,['16_47','16_15'])]
    for m,(names,keep,walks) in enumerate(men):
        S=U.stride([C[n] for n in names]);W=U.stride([C[n] for n in walks])
        for v in speeds:
            a,on,rate=U.at(v,W,.25,True) if v in stroll else U.at(v,S,keep);P,Q=fk(a);z=np.arange(len(a))*v/rate/len(a);o=0*z;q=a[:,3:].copy()
            for i in range(len(B)):
                w=q[:,i*4:i*4+4];w*=np.where(w[:,3:]<0,-1,1)
            index.append([f'run {m} {v}',sum(map(len,rows)),len(a),4]);rows.append(np.concatenate([np.stack([o,z,o],1),a[:,:3],P['LeftFoot'],P['RightFoot'],q[:,[i for i in range(len(B)*4) if i%4<3]],P['LeftHand'],P['RightHand'],on],1))
            if m==0:rates.append(round(float(rate),3))
    starts={n:(f,l) for n,f,l,_ in index}
    # The moment of contact: the toe passes the standing ankle; the ball lies just beyond the toe.
    kicks=[]
    for n in [n for n in shots if n in C]:
        a=C[n];P,Q=fk(a);v=np.linalg.norm(np.gradient(P['RightToeBase'],axis=0),axis=1);i=v.argmax()
        d=P['RightToeBase'][i+1]-P['RightToeBase'][i-1];hd=np.arctan2(d[0],d[2]);al=lambda k:((P['RightToeBase'][k]-P['LeftFoot'][k])*[np.sin(hd),0,np.cos(hd)]).sum()
        k=i
        while al(k)<.02:k+=1
        c=k-(al(k)-.02)/(al(k)-al(k-1));z=int(c);u=c-z;toe=P['RightToeBase'][z]*(1-u)+P['RightToeBase'][z+1]*u
        row=rows[[x[0] for x in index].index(n)];r=row[z]*(1-u)+row[z+1]*u;x0=a[:,0];rx0=g(a[:,0],.16)[0];rz0=g(a[:,2],.16)[0]
        # ball centre, .13 m past the toe joint, in the frame of the body
        bx=toe[0]+np.sin(hd)*.13-(r[0]+rx0);bz=toe[2]+np.cos(hd)*.13-(r[1]+rz0);h=r[2];kicks.append([n,round(starts[n][0]+c,3),round(bx*np.cos(h)-bz*np.sin(h),3),round(bx*np.sin(h)+bz*np.cos(h),3),round(float(hd-h),3)])
        print(kicks[-1],'speed',np.linalg.norm(row[z+1][:2]-row[z][:2])*30,'pre',[round(float(np.linalg.norm(row[max(0,z-j)][:2]-row[max(0,z-j-1)][:2])*30),1) for j in(6,12,18,24)])
    # Getting up starts from the captured pose nearest to the end of a dive.
    mirrorq=lambda a:np.concatenate([a[...,:1]*[-1],a[...,1:2],a[...,2:3]]+[a[...,3+4*(B.index(b.replace('Left','~').replace('Right','Left').replace('~','Right'))):7+4*(B.index(b.replace('Left','~').replace('Right','Left').replace('~','Right')))]*[1,-1,-1,1] for b in B],-1)
    _,E=fk(C['dive low'][-1:]);best=(9e9,)
    for n in ups:
        a=C[n];o=int(trim.get(n,(0,0))[0]*30)
        for m in(0,1):
            _,G=fk(mirrorq(a) if m else a)
            for f in range(o,min(len(a),o+36),3):
                for y in np.arange(0,2*np.pi,.2):
                    u=np.array([0,np.sin(y/2),0,np.cos(y/2)]);e=sum(w*(1-abs((qm(u,G[b][f])*E[b][0]).sum())) for b,w in(('Hips',3),('Spine2',3),('Head',1),('LeftUpLeg',1),('RightUpLeg',1),('LeftLeg',1),('RightLeg',1),('LeftArm',.6),('RightArm',.6)))
                    if e<best[0]:best=(e,n,starts[n][0]+f-o,m,round(float(y),2),starts[n][0]+starts[n][1]-1)
    # Where the man whose shirt is pulled stands, seen from the man who pulls it.
    o=int(trim['18_05'][0]*30);ra=rows[[x[0] for x in index].index('18_05')][0];rb=rows[[x[0] for x in index].index('19_05')][0]
    w=[np.array([g(C[n][o:int(trim[n][1]*30),0],.16)[0],g(C[n][o:int(trim[n][1]*30),2],.16)[0]]) for n in('18_05','19_05')];e=w[1]-w[0];pair=[round(float(v),3) for v in(e[0]*np.cos(ra[2])-e[1]*np.sin(ra[2]),e[0]*np.sin(ra[2])+e[1]*np.cos(ra[2]),rb[2]-ra[2])];print('pair',pair)
    print('getup',best);apex={n:int(starts[n][0]+C[n][:,1].argmax()) for n in('16_03','13_39','127_21')};apex['124_06']=int(starts['124_06'][0]+C['124_06'][48:159,1].argmax())
    M=np.concatenate(rows);print(M.shape,np.abs(M).max(0)[:12].round(2))
    scale=np.array([1000]*2+[2000]+[4000]*9+[32767]*(len(B)*3)+[4000]*6+[1]*2);Z=np.clip(np.round(M*scale),-32767,32767).astype('<i2')
    head=json.dumps({'bones':B,'fps':30,'width':M.shape[1],'clips':index,'kicks':kicks,'getup':best[2:],'apex':apex,'pair':pair,'moves':{n:list(starts[n]) for n in('dive low','dive low 2','slide','128_11','127_23','18_05','19_05','block','dive high',*cheers) if n in starts},'run':{'speeds':speeds,'walks':len(stroll),'rates':rates,'men':len(men),'from':starts[f'run 0 {speeds[0]}'][0],'length':run.N},'dives':[starts['dive low'][0],starts['dive high'][0],starts['dive star'][0],starts['dive low 2'][0],starts['dive high'][0]],'flight':flight}).encode();head+=b' '*((4-len(head)%4)%4)
    open(sys.argv[2],'wb').write(np.uint32(len(head)).tobytes()+head+Z.tobytes());print(len(Z.tobytes())/1e6,'MB')
