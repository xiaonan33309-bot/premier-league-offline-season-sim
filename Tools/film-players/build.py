"""Builds players.glb: one football kit body and seven heads from the Microsoft Rocketbox avatars (MIT), put on the
skeleton the captured movement is stored for.  build.py AVATAR_DIR SKELETON.glb OUT.glb
AVATAR_DIR holds the engine/ files of https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb
SKELETON.glb is the players.glb in the app (or any body on that skeleton). Afterwards: gltf-transform webp, then meshopt."""
import io,json,struct,sys
import numpy as np
from PIL import Image,ImageFilter
from scipy.spatial.transform import Rotation as R
from scipy.sparse import identity
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from rig import load,worlds,acc
src,skeleton,out=sys.argv[1:4]
HEADS=['sports-male-02','sports-male-03','business-male-05','male-adult-12','male-adult-08','male-adult-16','business-male-06']
SCALE=.98
# Per head: down to where the forehead is bare; darker than this share of the skin is hair (1: fair, told by its place); how low the hair goes at the neck.
HAIRLINE=[.15,.13,.12,.11,.12,.14,.13]
GROWS=[(.62,0,.36),(.5,0,.3),(.72,0,.33),(.62,0,.36),(.72,0,.38),(1,0,.27),(.5,0,.36)]
# --- the skeleton the movement was made for
pj,_=load(skeleton);PW=worlds(pj);PN={n.get('name'):i for i,n in enumerate(pj['nodes'])}
bones=[pj['nodes'][i]['name'] for i in pj['skins'][0]['joints'] if pj['nodes'][i]['name'] not in('Jaw','LeftEye','RightEye','WeaponR')]
up={}
for i,n in enumerate(pj['nodes']):
    for c in n.get('children',[]):up[c]=i
parent={b:(pj['nodes'][up[PN[b]]]['name'] if up.get(PN[b]) in pj['skins'][0]['joints'] else None) for b in bones}
pos=lambda b:PW[PN[b]][:3,3];rot=lambda b:R.from_matrix(PW[PN[b]][:3,:3])
own={'Hips':'Pelvis','Spine':'Spine','Spine1':'Spine1','Spine2':'Spine2','Neck':'Neck','Head':'Head'}
for s,l in(('Left','L'),('Right','R')):
    own|={s+'Shoulder':l+' Clavicle',s+'Arm':l+' UpperArm',s+'ForeArm':l+' Forearm',s+'Hand':l+' Hand',s+'UpLeg':l+' Thigh',s+'Leg':l+' Calf',s+'Foot':l+' Foot',s+'ToeBase':l+' Toe0'}
    for k,f in enumerate(('Thumb','Index','Middle','Ring','Pinky')):
        for d in range(3):own[f'{s}Hand{f}{d+1}']=f'{l} Finger{k}'+('' if d==0 else str(d))
back={v:k for k,v in own.items()}
def heir(j,W):
    """Each avatar joint's place and the bone that takes over its skin."""
    P,to={},{};kids={c:i for i,n in enumerate(j['nodes']) for c in n.get('children',[])}
    for i in j['skins'][0]['joints']:
        n=j['nodes'][i]['name'].replace('Bip01 ','');k=i
        while j['nodes'][k]['name'].replace('Bip01 ','') not in back:k=kids[k]
        to[i]=back[j['nodes'][k]['name'].replace('Bip01 ','')];
        if n in back:P[back[n]]=W[i][:3,3]*SCALE
    return P,to
def pose(P):
    """The avatar turned into the stance the skeleton rests in; legs as long as the skeleton's."""
    D,Q,S={},{},{};aim={}
    for s in('Left','Right'):
        aim|={s+'Shoulder':s+'Arm',s+'Arm':s+'ForeArm',s+'ForeArm':s+'Hand',s+'Hand':s+'HandMiddle1',s+'UpLeg':s+'Leg',s+'Leg':s+'Foot'}
        for f in('Thumb','Index','Middle','Ring','Pinky'):aim|={f'{s}Hand{f}{d}':f'{s}Hand{f}{d+1}' for d in(1,2)}
    sole=-.0164*SCALE;ankle=P['LeftFoot'][1]-sole;legs=sum(np.linalg.norm(P[b]-P[a]) for a,b in(('LeftUpLeg','LeftLeg'),('LeftLeg','LeftFoot')))
    stretch=(pos('LeftUpLeg')[1]-ankle)/legs
    for b in bones:
        if b not in P:continue
        p=parent[b];D[b]=D[p] if p else R.identity();S[b]=1.
        if b in aim:
            v=D[b].apply(P[aim[b]]-P[b]);w=pos(aim[b])-pos(b);v/=np.linalg.norm(v);w=w/np.linalg.norm(w)
            if 'Shoulder' in b:w=v
            if 'Leg' in b:w=np.array([v[0]*.4+w[0]*.6,w[1],w[2]]);w/=np.linalg.norm(w)
            c=np.cross(v,w);n=np.linalg.norm(c)
            if n>1e-6:D[b]=R.from_rotvec(c/n*np.arctan2(n,v@w))*D[b]
        if b.endswith('Foot'):D[b]=R.identity()
        if b.endswith('UpLeg') or b.endswith('Leg'):S[b]=stretch
        if p is None:Q[b]=P[b]+[0,pos('LeftUpLeg')[1]-P['LeftUpLeg'][1],0]
        else:Q[b]=Q[p]+D[p].apply(P[b]-P[p])*(S[p] if p.endswith('Leg') else 1)
    return D,Q,S
blob=bytearray();g=dict(asset=dict(version='2.0',generator='Tools/film-players/build.py',copyright='Microsoft Rocketbox Avatar Library, (c) 2020 Microsoft, MIT License'),scene=0,scenes=[dict(nodes=[])],nodes=[],meshes=[],accessors=[],bufferViews=[],materials=[],textures=[],images=[],samplers=[dict(wrapS=10497,wrapT=10497)],skins=[])
def view(b,**k):
    while len(blob)%4:blob.append(0)
    g['bufferViews'].append(dict(buffer=0,byteOffset=len(blob),byteLength=len(b),**k));blob.extend(b);return len(g['bufferViews'])-1
def put(a,kind,comp,target=None):
    d=dict(bufferView=view(a.tobytes(),**({'target':target} if target else {})),componentType=comp,count=len(a),type=kind)
    if kind=='VEC3':d.update(min=a.min(0).tolist(),max=a.max(0).tolist())
    g['accessors'].append(d);return len(g['accessors'])-1
def picture(im,name,**k):
    f=io.BytesIO();im.save(f,'PNG');g['images'].append(dict(name=name,mimeType='image/png',bufferView=view(f.getvalue())));g['textures'].append(dict(source=len(g['images'])-1,sampler=0));return dict(index=len(g['textures'])-1)
def image(j,b,m,slot):
    t=m['normalTexture'] if slot=='normal' else m['pbrMetallicRoughness']['baseColorTexture'];i=j['images'][j['textures'][t['index']]['source']];v=j['bufferViews'][i['bufferView']];o=v.get('byteOffset',0);return Image.open(io.BytesIO(b[o:o+v['byteLength']]))
def tidy(im,size):
    """The kit without its stripes, badges and numbers: plain cloth, and which part of the kit each texel is."""
    a=np.asarray(im.convert('RGB')).astype(float);h=a.shape[0];y,x=np.mgrid[0:h,0:h]*660/h;r,gr,b=a[...,0],a[...,1],a[...,2]
    side=lambda lo,hi:((x>=lo)&(x<hi))|((x>660-hi)&(x<=660-lo));shirt=((y>45)&(y<560)&side(212,331))|((y>195)&(y<415)&side(166,331));shorts=((y<133)&side(0,183))|((y<207)&side(180,232)&~shirt)
    trim=shirt&(r>70)&(r>gr*1.6)&~((y>385)&(y<450)&side(270,331));socks=(y>=207)&(y<378)&side(0,172)&~shirt
    skin=(y>=133)&~shirt&~shorts&~socks&(r-b>28);boots=(y>465)&side(135,260)&~skin&~shirt;shirt&=~trim;shorts|=(y>=130)&(y<137)&side(0,183)&(r>gr*1.8);skin&=~shorts
    k=np.stack([shirt,shorts,socks,trim,boots,skin]).astype(np.uint8)*255;return a,[Image.fromarray(np.moveaxis(k[i:i+3],0,-1)).resize((size,size),Image.BOX) for i in(0,3)],shirt|shorts|socks|trim
order=ring=None
# Faces: four looks out of the avatars' own expression shapes. 0 a roar, 1 full effort, 2 eyes shut, 3 a smile.
LOOKS=[{'AK_25_JawOpen':.85,'AK_46_MouthStretchLeft':.5,'AK_47_MouthStretchRight':.5,'AK_48_MouthUpperUpLeft':.45,'AK_49_MouthUpperUpRight':.45,'AK_07_CheekSquintLeft':.8,'AK_08_CheekSquintRight':.8,'AK_19_EyeSquintLeft':.55,'AK_20_EyeSquintRight':.55,'AK_01_BrowDownLeft':.5,'AK_02_BrowDownRight':.5,'AK_44_MouthSmileLeft':.35,'AK_45_MouthSmileRight':.35},
    {'AK_25_JawOpen':.22,'AK_46_MouthStretchLeft':.5,'AK_47_MouthStretchRight':.5,'AK_01_BrowDownLeft':.9,'AK_02_BrowDownRight':.9,'AK_19_EyeSquintLeft':.5,'AK_20_EyeSquintRight':.5,'AK_50_NoseSneerLeft':.45,'AK_51_NoseSneerRight':.45,'AK_34_MouthLowerDownLeft':.4,'AK_35_MouthLowerDownRight':.4},
    {'AK_09_EyeBlinkLeft':1,'AK_10_EyeBlinkRight':1},
    {'AK_44_MouthSmileLeft':.85,'AK_45_MouthSmileRight':.85,'AK_07_CheekSquintLeft':.5,'AK_08_CheekSquintRight':.5,'AK_25_JawOpen':.2,'AK_48_MouthUpperUpLeft':.3,'AK_49_MouthUpperUpRight':.3}]
def finer(v,n,ix,more):
    """Every triangle in four, the new points on the curve the normals describe: round arms and shoulders, no corners."""
    same=connected_components(cKDTree(v).sparse_distance_matrix(cKDTree(v),2e-4,output_type='coo_matrix')+identity(len(v)))[1];N=np.zeros((same.max()+1,3));np.add.at(N,same,n);N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-9;N=N[same]
    t=ix.reshape(-1,3);e=np.sort(np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]),1);u,back=np.unique(e,axis=0,return_inverse=True);back=back.ravel();a,b=u.T
    d=v[b]-v[a];hard=np.sum(N[a]*N[b],1)<.35;h=(np.sum(d*N[a],1)[:,None]*N[a]-np.sum(d*N[b],1)[:,None]*N[b])/8;h=np.where(hard[:,None],0,h);l=np.linalg.norm(h,axis=1,keepdims=True);h*=np.minimum(1,.12*np.linalg.norm(d,axis=1,keepdims=True)/(l+1e-9))
    mid=(v[a]+v[b])/2-h;nm=n[a]+n[b];nm/=np.linalg.norm(nm,axis=1,keepdims=True)+1e-9
    k=len(t);m=back+len(v);x,y,z=m[:k],m[k:2*k],m[2*k:];new=np.concatenate([np.stack(q,1) for q in((t[:,0],x,z),(x,t[:,1],y),(z,y,t[:,2]),(x,y,z))])
    return np.concatenate([v,mid]),np.concatenate([n,nm]),new.astype('u2').ravel(),[np.concatenate([q,(q[a]+q[b])/2]) for q in more]
def hem(v,ix):
    """The lower edge of the neck."""
    _,same=np.unique(v.round(5),axis=0,return_inverse=True);same=same.ravel();e=np.sort(same[ix.reshape(-1,3)[:,[0,1,1,2,2,0]].reshape(-1,2)],1);u,n=np.unique(e,axis=0,return_counts=True);edge=np.isin(same,u[n==1]);return edge&(v[:,1]<1.56*SCALE)&(np.hypot(v[:,0],v[:,2]+.01)>.035)
def lengthen(v,ix):
    """Every neck reaches down to where the football shirt's collar is."""
    global ring
    turn=lambda q:np.arctan2(q[:,0],q[:,2]+.02);e=v[hem(v,ix)]
    if ring is None:ring=e;return v
    o=np.argsort(turn(ring));w=np.sort(turn(ring));target=lambda a:np.stack([np.interp(a,w,ring[o,k],period=2*np.pi) for k in range(3)],1)
    far=np.linalg.norm(v[:,None]-e[None],axis=2);n=far.argmin(1);k=np.clip(1-far.min(1)/.045,0,1)[:,None];return v+(target(turn(e[n]))-e[n])*k*k*(3-2*k)
def add(j,b,W,select,name,material,loose=None):
    global order
    P,to=heir(j,W);D,Q,S=pose(P)
    if order is None:
        order=[b for b in bones if b in Q]
        for s in('Left','Right'):
            t=s+'Toe_End';order.append(t);
        for q in order:
            if q.endswith('Toe_End'):Q[q]=Q[parent[q]]+np.array([0,-.004,.085])
        idx={q:i for i,q in enumerate(order)};M={q:np.block([[rot(q).as_matrix(),Q[q][:,None]],[np.zeros((1,3)),np.ones((1,1))]]) for q in order}
        for q in order:
            L=np.linalg.inv(M[parent[q]])@M[q] if parent[q] else M[q];n=dict(name=q,translation=L[:3,3].tolist(),rotation=R.from_matrix(L[:3,:3]).as_quat().tolist());c=[idx[k] for k in order if parent[k]==q]
            if c:n['children']=c
            g['nodes'].append(n)
        ib=np.stack([np.linalg.inv(M[q]).T for q in order]).astype('f4').reshape(-1,16);g['accessors'].append(dict(bufferView=view(ib.tobytes()),componentType=5126,count=len(order),type='MAT4'));g['skins'].append(dict(joints=list(range(len(order))),skeleton=0,inverseBindMatrices=len(g['accessors'])-1));g['scenes'][0]['nodes'].append(0)
        print('height of joints',{k:Q[k].round(3).tolist() for k in('Hips','LeftUpLeg','LeftLeg','LeftFoot','LeftHand','Head')})
    idx={q:i for i,q in enumerate(order)};prims=[]
    for p in [p for m in j['meshes'] for p in m['primitives']]:
        mat=j['materials'][p['material']]
        if not any(mat['name'].endswith(s) for s in select):continue
        A=p['attributes'];v=acc(j,b,A['POSITION'])*SCALE;n=acc(j,b,A['NORMAL']);ix=acc(j,b,p['indices']).astype('u2')
        if mat['name'].endswith('head'):v=lengthen(v,ix)
        jo=acc(j,b,A['JOINTS_0']);w=acc(j,b,A['WEIGHTS_0']).astype(float);w=w/w.sum(1,keepdims=True);full=np.zeros((len(v),len(J:=j['skins'][0]['joints'])))
        for c in range(4):np.add.at(full,(np.arange(len(v)),jo[:,c]),w[:,c])
        names=j['meshes'][0].get('extras',{}).get('targetNames') or p['extras']['targetNames'];looks=[sum(q*acc(j,b,p['targets'][names.index(t)]['POSITION']) for t,q in l.items())*SCALE for l in LOOKS] if mat['name'].endswith('head') else []
        uv=acc(j,b,A['TEXCOORD_0']);v,n,ix,(full,uv,*looks)=finer(v,n,ix,[full,uv,*looks]);jo=np.broadcast_to(np.arange(len(J)),full.shape);w=full
        moved=[np.zeros_like(v,float) for _ in looks];nv=np.zeros_like(v,float);nn=np.zeros_like(v,float);W2=np.zeros((len(v),len(order)))
        for k,i in enumerate(J):
            t=to[i];a=full[:,k];h=a>0
            if not h.any():continue
            e=v[h]-P[t];q=D[t].apply(e)
            if S[t]!=1:
                c=Q[t.replace('UpLeg','Leg') if t.endswith('UpLeg') else t.replace('Leg','Foot')]-Q[t];c/=np.linalg.norm(c);along=q@c;q=q+np.outer(np.clip(along,0,None)*(S[t]-1),c)
            nv[h]+=a[h,None]*(q+Q[t]);nn[h]+=a[h,None]*D[t].apply(n[h]);W2[h,idx[t]]+=a[h]
            for m,l in zip(moved,looks):m[h]+=a[h,None]*D[t].apply(l[h])
        nn/=np.linalg.norm(nn,axis=1,keepdims=True)+1e-9;top=np.argsort(-W2,1)[:,:4];tw=np.take_along_axis(W2,top,1);tw/=tw.sum(1,keepdims=True)
        at=dict(POSITION=put(nv.astype('f4'),'VEC3',5126,34962),NORMAL=put(nn.astype('f4'),'VEC3',5126,34962),TEXCOORD_0=put(uv.astype('f4'),'VEC2',5126,34962),JOINTS_0=put(top.astype('u2'),'VEC4',5123,34962),WEIGHTS_0=put(tw.astype('f4'),'VEC4',5126,34962))
        if loose:at['_LOOSE']=put(loose(nv,uv,nn).astype('f4'),'VEC4',5126,34962)
        prims.append(dict(attributes=at,indices=put(ix,'SCALAR',5123,34963),material=material(mat),**(dict(targets=[dict(POSITION=put(m.astype('f4'),'VEC3',5126,34962)) for m in moved]) if moved else {})))
        print(name,mat['name'],nv.min(0).round(3),nv.max(0).round(3))
    g['meshes'].append(dict(name=name,primitives=prims));g['nodes'].append(dict(name=name,mesh=len(g['meshes'])-1,skin=0));g['scenes'][0]['nodes'].append(len(g['nodes'])-1)
j,b=load(f'{src}/sports-male-02.glb');W=worlds(j)
def hang(v,uv,n):
    """How far the cloth stands off the body: nothing at the shoulders and the waistband, most at the hems; and which way is out,
    the same for both sides of a seam."""
    im=image(j,b,[m for m in j['materials'] if m['name'].endswith('body')][0],'colour').convert('RGB').resize((1024,1024));_,(one,two),_=tidy(im,1024);q=(uv*1024).astype(int)%1024;one,two=np.asarray(one)[q[:,1],q[:,0]],np.asarray(two)[q[:,1],q[:,0]]
    shirt=(np.maximum(one[:,0],two[:,0])>90)&(v[:,1]>.8);shorts=(one[:,1]>90)&~shirt;up=v[:,1];out=np.abs(v[:,0]);S=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1));low=up[shirt&(out<.2)].min();leg=up[shorts].min();top=up[shorts].max();print('hems',low,leg,top,'waist',up[shirt].min())
    sleeve=S(.22,.36,out);h=np.where(shirt,np.maximum(S(low+.42,low+.04,up)*(1-sleeve),sleeve*.75),np.where(shorts,S(top-.08,leg+.03,up),0));side=v[:,0]>0;way=np.zeros_like(v)
    for part in(shirt&(out<.24),shirt&(out>=.24)&side,shirt&(out>=.24)&~side,shorts&side,shorts&~side):
        i=np.where(part)[0];w=np.exp(-((v[i,None]-v[None,i])**2).sum(2)/.03**2);way[i]=w@n[i]
    return np.concatenate([way/(np.linalg.norm(way,axis=1,keepdims=True)+1e-9),h[:,None]],1)
def cloth(m):
    colour=image(j,b,m,'colour');a,masks,kit=tidy(colour,1024);nm=image(j,b,m,'normal').convert('RGB')
    # Folds: where the cloth turns inwards it is darker.
    f=np.asarray(nm.filter(ImageFilter.GaussianBlur(3))).astype(float)/127.5-1;turn=np.gradient(f[...,0],axis=1)-np.gradient(f[...,1],axis=0);turn=np.asarray(Image.fromarray((np.clip(turn*9+.5,0,1)*255).astype('u1')).filter(ImageFilter.GaussianBlur(5))).astype(float)/255-.5
    fold=np.clip(.93+turn*.7,.6,1)*255;a[kit]=fold[kit][:,None]
    g['materials'].append(dict(name='Kit',pbrMetallicRoughness=dict(metallicFactor=0,roughnessFactor=.8,baseColorTexture=picture(Image.fromarray(a.astype('u1')).resize((1024,1024),Image.LANCZOS),'kit')),normalTexture=picture(nm.resize((1536,1536),Image.LANCZOS),'kit normal')))
    # The two part maps travel in slots the kit does not use; film.js moves them to its own shader.
    m=g['materials'][0];m['emissiveTexture']=picture(masks[0],'parts');m['emissiveFactor']=[1,1,1];m['pbrMetallicRoughness']['metallicRoughnessTexture']=picture(masks[1],'more parts')
    s=a[(~kit)&(np.asarray(masks[1].resize(colour.size))[...,2]>200)];print('body skin',np.median(s,0));return 0
add(j,b,W,['body'],'body',cloth,hang)
for k,h in enumerate(HEADS):
    j,b=load(f'{src}/{h}.glb');W=worlds(j)
    def face(m,k=k):
        im=image(j,b,m,'colour');hair=m['name'].endswith('opacity');a=np.asarray(im.convert('RGB')).astype(float)
        if not hair:
            s=a.shape[0];neck=a[int(s*.50):int(s*.60),int(s*.25):int(s*.75)].reshape(-1,3);neck=neck[neck.sum(1)>60];tone=np.median(neck,0)
            # Below the old collar the picture is empty: the football shirt is cut lower, so skin goes on.
            y,x=np.mgrid[0:s,0:s]/s;void=np.asarray(Image.fromarray(((a.sum(2)<45)&(y>.52)&(y<.8)&~((x<.36)&(y>.59))).astype('u1')*255).filter(ImageFilter.MaxFilter(25))).astype(bool)&(y>.5);a[void]=tone;im=Image.fromarray(a.astype('u1'))
        q=dict(name=f'{"Hair" if hair else "Face"}{k}',pbrMetallicRoughness=dict(metallicFactor=0,roughnessFactor=.7 if not hair else .9,baseColorTexture=picture(im.resize((256,256) if hair else (1024,1024),Image.LANCZOS),f'{"hair" if hair else "face"}{k}')))
        if hair:q.update(alphaMode='MASK',alphaCutoff=.4,doubleSided=True)
        if not hair:
            q['normalTexture']=picture(image(j,b,m,'normal').convert('RGB').resize((768,768),Image.LANCZOS),f'face normal{k}')
            # Where hair grows (red) and how it shines (green: skin, with an oily nose and brow, wet lips, eyes and teeth).
            c=np.asarray(im.resize((512,512),Image.LANCZOS)).astype(float);y,x=np.mgrid[0:512,0:512]/512;rel=c/(tone+1);hue=c[...,0]/(c[...,2]+8);skin_hue=tone[0]/(tone[2]+8)
            blur=lambda q,r:np.asarray(Image.fromarray((np.clip(q,0,1)*255).astype('u1')).filter(ImageFilter.GaussianBlur(r))).astype(float)/255
            lum=c.mean(2)/tone.mean();e=np.abs(x-.5);face=((e/.205)**2+((y-.3)/(.3-HAIRLINE[k]))**2<1)|((y>=.3)&(e<.2))|(((e-.265)/.036)**2+((y-.235)/.062)**2<1);hairy=blur((lum<GROWS[k][0]) if GROWS[k][0]<1 else (y<.27),3)
            grown=blur((hairy>.45)&~face&(y<GROWS[k][2]),2.5)*(y<.6)
            shine=np.full((512,512),.57);shine-=.1*np.exp(-(((x-.5)/.035)**2+((y-.33)/.05)**2));shine-=.07*np.exp(-(((x-.5)/.12)**2+((y-.21)/.045)**2));shine[(np.abs(x-.5)<.055)&(np.abs(y-.405)<.022)]=.44;shine=blur(shine,3);shine[(x<.19)&(y>.6)]=.25;shine[(x>.18)&(x<.36)&(y>.83)]=.05
            grown[(y>.6)]=0;q['occlusionTexture']=picture(Image.fromarray(np.stack([grown*255,shine*255,0*shine],-1).astype('u1')),f'hair and shine{k}')
        if not hair:q['extras']=dict(skin=[round(float(v)) for v in tone]);print('  tone',tone)
        g['materials'].append(q);return len(g['materials'])-1
    add(j,b,W,['head','opacity'],f'head{k}',face)
g['buffers']=[dict(byteLength=len(blob))]
t=json.dumps(g,separators=(',',':')).encode();t+=b' '*(-len(t)%4);blob+=b'\0'*(-len(blob)%4)
open(out,'wb').write(struct.pack('<III',0x46546c67,2,28+len(t)+len(blob))+struct.pack('<II',len(t),0x4e4f534a)+t+struct.pack('<II',len(blob),0x4e4942)+blob);print(len(blob)//1000,'k')
