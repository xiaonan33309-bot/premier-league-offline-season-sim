"""Follows one person through a video and writes his body, frame by frame: input for video.py.

python3 capture.py MODELS VIDEO FROM TO x0,y0,x1,y1 BODY.npz

MODELS: sam3d_backbone.onnx, sam3d_decoder.onnx and mhr_body.onnx from https://huggingface.co/fernandotonon/QtMeshEditor-sam3dbody-onnx
(Meta's SAM 3D Body, SAM License). FROM and TO in seconds, the box around him in pixels at FROM. About seven seconds a frame on
four cores. BODY.jpg shows the joints found on top of the pictures, to look at; neither it nor the video belongs in the repository.
Used for the app: Pexels videos 6084024 (2.5 to 6.6 s, a save), 6077713 (1.4 to 4.9, another), 6077710 (8.5 to 10.2, stance and
split), 9502513 (0 to 3.3, a roar on both knees), 6084022 (1.3 to 4.9, a leap after a high ball), 8533445 (1.9 to 3.6, a run) and
10042936 (1.25 to 3.6, a sprint, arms only), 7005830 (5.75 to 7.9 and 3.3 to 4.9, clenched fists), 15449387 (1.5 to 3.1, a long
kick in a match), 15448993 (.9 to 2.6, a man closing down) and 19004835 (1.5 to 3.3, two men shoulder to shoulder)."""
import sys,cv2,numpy as np,onnx,onnxruntime as ort
from onnx import numpy_helper
def decoder(path):
    # An empty choice cannot be turned into a single number: those steps are left out, the result is the same.
    m=onnx.load(path);const={n.output[0]:numpy_helper.to_array(n.attribute[0].t) for n in m.graph.node if n.op_type=='Constant' and n.attribute[0].type==4}
    skip={n.output[0]:n.input[0] for n in m.graph.node if n.op_type=='Reshape' and n.input[1] in const and const[n.input[1]].size==0}
    for n in m.graph.node:
        if n.op_type=='Expand':
            for i,x in enumerate(n.input):n.input[i]=skip.get(x,x)
    for n in [n for n in m.graph.node if n.output[0] in skip]:m.graph.node.remove(n)
    return ort.InferenceSession(m.SerializeToString())
LIMBS=((5,7),(7,62),(6,8),(8,41),(5,6),(5,9),(6,10),(9,10),(9,11),(11,13),(10,12),(12,14),(13,15),(14,18),(0,69))
KEYS=('kp3d','kp2d','cam_t','shape')
def main(models,video,t0,t1,box,out):
    t0,t1=float(t0),float(t1);box=np.array([float(v) for v in box.split(',')])
    B=ort.InferenceSession(models+'/sam3d_backbone.onnx');D=decoder(models+'/sam3d_decoder.onnx');M=ort.InferenceSession(models+'/mhr_body.onnx')
    names=[o.name for o in D.get_outputs()];c=cv2.VideoCapture(video);fps=c.get(cv2.CAP_PROP_FPS);R={k:[] for k in(*KEYS,'joint_t','joint_q','t','background')};shown=[];i=0;last=None;move=np.eye(3)
    while True:
        ok,im=c.read()
        if not ok or i/fps>t1:break
        if i/fps<t0-1e-6:i+=1;continue
        H,W=im.shape[:2];F=float(np.hypot(H,W));cx,cy=(box[0]+box[2])/2,(box[1]+box[3])/2;w,h=box[2]-box[0],box[3]-box[1];s=1.25*max(h,w/.75);k=512/s
        A=np.array([[k,0,256-k*cx],[0,k,256-k*cy]],np.float32);x=cv2.warpAffine(im,A,(512,512))[:,:,::-1].astype(np.float32)/255
        u,v=np.meshgrid(np.arange(512,dtype=np.float32),np.arange(512,dtype=np.float32));ray=np.stack([((u-A[0,2])/k-W/2)/F,((v-A[1,2])/k-H/2)/F])[None].astype(np.float32)
        f=B.run(None,{B.get_inputs()[0].name:x.transpose(2,0,1)[None].copy()})[0]
        r=dict(zip(names,D.run(None,dict(features=f,ray_cond=ray,cond_info=np.array([[(cx-W/2)/F,(cy-H/2)/F,s/F]],np.float32),bbox_center=np.array([[cx,cy]],np.float32),bbox_scale=np.array([s],np.float32),
            cam_int=np.array([[[F,0,W/2],[0,F,H/2],[0,0,1]]],np.float32),affine=A[None],crop_size=np.array([[512,512]],np.float32)))))
        _,joints,turns=M.run(None,{'shape':r['shape'],'model_params':r['model_params']})
        for q in KEYS:R[q].append(r[q][0])
        R['joint_t'].append(joints[0]);R['joint_q'].append(turns[0]);R['t'].append(i/fps);p=r['kp2d'][0][:21];lo,hi=p.min(0),p.max(0)
        # How the camera moved since the first picture, from everything but the man himself.
        g=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY);rest=np.full(g.shape,255,np.uint8);a,b=np.maximum(lo-40,0).astype(int),np.maximum(hi+40,0).astype(int);rest[a[1]:b[1],a[0]:b[0]]=0
        if last is not None:
            o=cv2.goodFeaturesToTrack(last[0],400,.005,8,mask=last[1]);n,st,_=cv2.calcOpticalFlowPyrLK(last[0],g,o,None);st=st[:,0]>0;E,_=cv2.estimateAffinePartial2D(n[st],o[st],ransacReprojThreshold=1.)
            if E is not None:move=move@np.vstack([E,[0,0,1]])
        last=(g,rest);R['background'].append(move[:2].copy())
        z=(x[:,:,::-1]*255).astype(np.uint8).copy();P=(r['kp2d'][0]*k+A[:,2]).astype(int)
        for a,b in LIMBS:cv2.line(z,tuple(map(int,P[a])),tuple(map(int,P[b])),(0,255,255) if a%2 else (255,120,0),3)
        shown.append(cv2.resize(z,(200,200)));pad=.06*(hi-lo).max();new=np.concatenate([lo-pad,hi+pad]);box=new if len(shown)<2 else .3*box+.7*new;i+=1
    np.savez(out,**{q:np.array(v) for q,v in R.items()});shown+=[np.zeros((200,200,3),np.uint8)]*(-len(shown)%10);cv2.imwrite(out[:-4]+'.jpg',np.vstack([np.hstack(shown[j:j+10]) for j in range(0,len(shown),10)]))
if __name__=='__main__':main(*sys.argv[1:7])
