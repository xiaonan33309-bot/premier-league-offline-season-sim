"""Adds captured cheers from the Microsoft Rocketbox library (MIT) to the ones retarget.mjs and soma.py write.

python3 rocketbox.py AVATAR.glb CLIP_DIR CAPTURED.json OUT.json , then build.py OUT.json
AVATAR.glb: engine/male-adult-07 of https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb, for the stance its bones rest in.
CLIP_DIR: skeleton/*/*.glb of https://huggingface.co/datasets/codepawl/rocketbox-motions-glb.
CAPTURED.json: output of soma.py. The app uses m-cheer-04, m-cheer-05 and f-cheer-02."""
import glob,json,os,sys,numpy as np
from scipy.spatial.transform import Rotation as R,Slerp
HERE=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,HERE+'/../film-players')
from rig import load,worlds,acc
AVATAR,CLIPS,CAPTURED,OUT=sys.argv[1:5];D=json.load(open(CAPTURED));B=D['bones']
def unit(M):M=M[:3,:3];return R.from_matrix(M/np.linalg.norm(M,axis=0))
oj,_=load(HERE+'/../../Touchline/Resources/Film/players.glb');OW=worlds(oj);ON={n.get('name'):i for i,n in enumerate(oj['nodes'])}
aj,_=load(AVATAR);AW=worlds(aj);AN={n.get('name','').replace('Bip01 ',''):i for i,n in enumerate(aj['nodes'])}
own={'Hips':'Pelvis','Spine':'Spine','Spine1':'Spine1','Spine2':'Spine2','Neck':'Neck','Head':'Head'}
for s,l in(('Left','L'),('Right','R')):own|={s+'Shoulder':l+' Clavicle',s+'Arm':l+' UpperArm',s+'ForeArm':l+' Forearm',s+'Hand':l+' Hand',s+'UpLeg':l+' Thigh',s+'Leg':l+' Calf',s+'Foot':l+' Foot'}
aim={}
for s in('Left','Right'):aim|={s+'Arm':s+'ForeArm',s+'ForeArm':s+'Hand',s+'UpLeg':s+'Leg',s+'Leg':s+'Foot'}
up={c:i for i,n in enumerate(oj['nodes']) for c in n.get('children',[])}
def parent(b):
    p=up.get(ON[b])
    while p is not None and oj['nodes'][p].get('name') not in B:p=up.get(p)
    return None if p is None else oj['nodes'][p]['name']
# From the stance the avatar rests in to the one our skeleton rests in: limbs along the same lines.
L={}
for b in B:
    p=parent(b);L[b]=L[p] if p else R.identity()
    if b in aim:
        v=L[b].apply(AW[AN[own[aim[b]]]][:3,3]-AW[AN[own[b]]][:3,3]);w=OW[ON[aim[b]]][:3,3]-OW[ON[b]][:3,3];v/=np.linalg.norm(v);w=w/np.linalg.norm(w);c=np.cross(v,w);n=np.linalg.norm(c)
        if n>1e-6:L[b]=R.from_rotvec(c/n*np.arctan2(n,v@w))*L[b]
    if b.endswith('Foot') or b in('Hips','Spine','Spine1','Spine2','Neck','Head'):L[b]=R.identity()
bind={b:unit(AW[AN[own[b]]]) for b in B};turn={b:bind[b].inv()*L[b].inv()*unit(OW[ON[b]]) for b in B}
hip=OW[ON['Hips']][1,3]/AW[AN['Pelvis']][1,3];root=up.get(ON['Hips']);root=unit(OW[root]) if root is not None else R.identity()
for f in sorted(glob.glob(CLIPS+'/*.glb')):
    j,b=load(f);a=j['animations'][0];name=os.path.basename(f)[:-4];N=[n.get('name','').replace('Bip01 ','') for n in j['nodes']];T={}
    for c in a['channels']:
        s=a['samplers'][c['sampler']];T[c['target']['node'],c['target']['path']]=(acc(j,b,s['input'])[:,0],acc(j,b,s['output']))
    end=max(t[-1] for t,_ in T.values());K=np.arange(int(end*30))/30;frames=[]
    for (i,k),(t,v) in list(T.items()):
        if len(t)<2:T[i,k]=np.repeat(v[:1],len(K),0)
        elif k=='rotation':T[i,k]=Slerp(t,R.from_quat(v))(np.clip(K,t[0],t[-1])).as_quat()
        else:T[i,k]=np.stack([np.interp(K,t,v[:,q]) for q in range(v.shape[1])],1)
    for k in range(len(K)):
        for (i,q),v in T.items():j['nodes'][i][q]=v[k];j['nodes'][i].pop('matrix',None)
        W=worlds(j);w={b:unit(W[N.index(own[b])])*turn[b] for b in B};row=list(W[N.index('Pelvis')][:3,3]*hip)
        for b in B:p=parent(b);row+=list(((w[p] if p else root).inv()*w[b]).as_quat())
        frames.append([round(float(v),5) for v in row])
    D['clips'][name]=frames;print(name,len(frames),np.round(np.array(frames)[:,:3].min(0),2),np.round(np.array(frames)[:,:3].max(0),2))
json.dump(D,open(OUT,'w'))
