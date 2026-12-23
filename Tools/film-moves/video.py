"""Adds moves taken from ordinary video to the captured ones.

python3 video.py MHR_REST.npz CAPTURED.json OUT.json NAME=BODY.npz[:from:to[:turn]] ... , then build.py OUT.json

BODY.npz holds one person, frame by frame, as Meta's SAM 3D Body sees him: joint_t and joint_q (the 127 joints of
Meta's MHR body, centimetres), kp3d and kp2d (its 70 key points, metres and pixels), cam_t, shape, t (seconds) and
background (how the camera itself moved: a 2x3 matrix from each picture to the first). MHR_REST.npz holds t and q of
the same joints at rest. The videos come from Pexels (free licence, commercial use allowed); neither pictures nor
the network are part of the app, only the angles of the joints."""
import json,os,sys,numpy as np
from scipy.signal import savgol_filter
from scipy.spatial.transform import Rotation as R
HERE=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,HERE+'/../film-players')
from rig import load,worlds
REST,CAPTURED,OUT=sys.argv[1:4];D=json.load(open(CAPTURED));B=D['bones'];rest=np.load(REST)
def unit(M):M=M[:3,:3];return R.from_matrix(M/np.linalg.norm(M,axis=0))
oj,_=load(HERE+'/../../Touchline/Resources/Film/players.glb');OW=worlds(oj);ON={n.get('name'):i for i,n in enumerate(oj['nodes'])}
own={'Hips':1,'Spine':35,'Spine1':36,'Spine2':37,'Neck':110,'Head':113,'LeftShoulder':74,'LeftArm':75,'LeftForeArm':76,'LeftHand':77,'RightShoulder':38,'RightArm':39,'RightForeArm':40,'RightHand':41,
     'LeftUpLeg':2,'LeftLeg':3,'LeftFoot':4,'RightUpLeg':18,'RightLeg':19,'RightFoot':20}
aim={}
for s in('Left','Right'):aim|={s+'Arm':s+'ForeArm',s+'ForeArm':s+'Hand',s+'UpLeg':s+'Leg',s+'Leg':s+'Foot'}
up={c:i for i,n in enumerate(oj['nodes']) for c in n.get('children',[])}
def parent(b):
    p=up.get(ON[b])
    while p is not None and oj['nodes'][p].get('name') not in B:p=up.get(p)
    return None if p is None else oj['nodes'][p]['name']
# From the stance their body rests in to the one ours rests in: limbs along the same lines.
L={}
for b in B:
    p=parent(b);L[b]=L[p] if p else R.identity()
    if b in aim:
        v=L[b].apply(rest['t'][own[aim[b]]]-rest['t'][own[b]]);w=OW[ON[aim[b]]][:3,3]-OW[ON[b]][:3,3];v/=np.linalg.norm(v);w=w/np.linalg.norm(w);c=np.cross(v,w);n=np.linalg.norm(c)
        if n>1e-6:L[b]=R.from_rotvec(c/n*np.arctan2(n,v@w))*L[b]
    if b.endswith('Foot') or b in('Hips','Spine','Spine1','Spine2','Neck','Head'):L[b]=R.identity()
turn={b:R.from_quat(rest['q'][own[b]]).inv()*L[b].inv()*unit(OW[ON[b]]) for b in B}
hip=OW[ON['Hips']][1,3];root=up.get(ON['Hips']);root=unit(OW[root]) if root is not None else R.identity()
def smooth(x,w):w=min(w,len(x)-1+len(x)%2);return savgol_filter(x,w,2,axis=0) if w>3 else x
for job in sys.argv[4:]:
    name,rest_=job.split('=');f,*cut=rest_.split(':');z=np.load(f);t=z['t'];n=len(t)
    # Turn from their body's own space into the camera's, picture by picture the same; then y up and z towards the lens.
    a=z['joint_t'][:,[2,3,18,19,75,39]]/100;k=z['kp3d'][:,[9,11,10,12,5,6]];a=a-a.mean(1,keepdims=True);k=k-k.mean(1,keepdims=True)
    H=np.einsum('nij,nik->jk',a,k);U,_,V=np.linalg.svd(H);C=V.T@np.diag([1,1,np.sign(np.linalg.det(V.T@U.T))])@U.T
    if cut and len(cut)>3:C=R.from_euler('x',float(cut[3]),degrees=True).as_matrix()@C
    print(name,n,'frames, fit',np.abs(np.einsum('ij,nkj->nki',C,a)-k).mean().round(3));C=R.from_matrix(np.diag([1.,-1,-1])@C)
    if cut and len(cut)>2:C=R.from_euler('y',float(cut[2]),degrees=True)*C
    # Where he is: the middle of the hips in the picture, at one distance from the lens, without the camera's own movement.
    mid=(z['kp2d'][:,9]+z['kp2d'][:,10])/2;zoom=np.ones(n)
    if 'background' in z:
        G=z['background'];mid=np.einsum('nij,nj->ni',G[:,:,:2],mid)+G[:,:,2];zoom=np.sqrt(np.abs(np.linalg.det(G[:,:,:2])))
    deep=np.median(z['cam_t'][:,2]/zoom)+.0;pos=np.stack([mid[:,0],-mid[:,1],0*mid[:,0]],1)*deep/np.hypot(1280,720)
    tall=rest['t'][1,1]/100;pos*=hip/tall;pos-=pos[0];pos=smooth(pos,5)
    T=np.arange(t[0],t[-1],1/30);W={}
    for b in B:
        q=(C*R.from_quat(z['joint_q'][:,own[b]])*turn[b]).as_quat()
        for i in range(1,n):
            if q[i]@q[i-1]<0:q[i]*=-1
        q=smooth(q,5);q=np.stack([np.interp(T,t,q[:,i]) for i in range(4)],1);W[b]=R.from_quat(q)
    P=np.stack([np.interp(T,t,pos[:,i]) for i in range(3)],1)
    rows=np.concatenate([P]+[((W[parent(b)].inv() if parent(b) else root.inv())*W[b]).as_quat() for b in B],1)
    if len(cut)>1:rows=rows[int(float(cut[0])*30):int(float(cut[1])*30)]
    D['clips'][name]=[[round(float(v),5) for v in r] for r in rows];print(' ',len(rows),'rows',rows[:,:3].min(0).round(2),rows[:,:3].max(0).round(2))
json.dump(D,open(OUT,'w'))
