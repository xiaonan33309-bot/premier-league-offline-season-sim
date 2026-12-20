import re,sys,json,glob
def lit(s,i):
    # s[i]=='"' ; returns end index after closing quote, raw content
    assert s[i]=='"'
    if s.startswith('"""',i): return None
    j=i+1
    while j<len(s):
        c=s[j]
        if c=='\\':
            if s[j+1]=='(':
                d=0;k=j+1
                while True:
                    ch=s[k]
                    if ch=='"':  # nested literal inside interpolation
                        e=lit(s,k); 
                        if e is None: return None
                        k=e[0];continue
                    if ch=='(':d+=1
                    elif ch==')':
                        d-=1
                        if d==0:break
                    k+=1
                j=k+1;continue
            j+=2;continue
        if c=='"': return (j+1,s[i+1:j])
        if c=='\n': return None
        j+=1
    return None
def ws(s,i):
    while s[i] in ' \t\n': i+=1
    return i
CALL=re.compile(r'(?<![A-Za-z0-9_])(?:[A-Za-z_][A-Za-z0-9_]*\.)?(tr|text)\(')
def calls(s):
    out=[]
    for m in CALL.finditer(s):
        i=ws(s,m.end())
        args=[];ok=True;start=i
        for n in range(3):
            if s[i]!='"':ok=False;break
            r=lit(s,i)
            if not r:ok=False;break
            i,raw=r;args.append(raw);i=ws(s,i)
            if n<2:
                if s[i]!=',':ok=False;break
                i=ws(s,i+1)
        if ok and s[i]==')':
            out.append((m.start(),start,i,args))
    return out
def key_of(raw):
    out='';i=0;n=0
    while i<len(raw):
        c=raw[i]
        if c=='\\':
            d=raw[i+1]
            if d=='(':
                depth=0;k=i+1
                while True:
                    ch=raw[k]
                    if ch=='"':
                        k=lit(raw,k)[0];continue
                    if ch=='(':depth+=1
                    elif ch==')':
                        depth-=1
                        if depth==0:break
                    k+=1
                out+='{}';i=k+1;n+=1;continue
            if d=='u':
                j=raw.index('}',i);out+=chr(int(raw[i+3:j],16));i=j+1;continue
            out+={'n':'\n','t':'\t','"':'"','\\':'\\',"'":"'",'0':'\0','r':'\r'}[d];i+=2;continue
        out+=c;i+=1
    return out
def catalog(folder):
    """English key ({} per interpolation) -> source triple, as LocalizedTemplate builds it at run time."""
    import glob,re,os
    keys={}
    for f in sorted(glob.glob(os.path.join(folder,'*.swift'))):
        s=open(f,encoding='utf-8').read()
        for c in calls(s):
            zh,en,ja=c[3];keys.setdefault(key_of(en),{'zh':key_of(zh),'ja':key_of(ja)})
    s=open(os.path.join(folder,'LeagueViews.swift'),encoding='utf-8').read()
    for zh,en,ja in re.findall(r'\["([^"\\]*)","([^"\\]*)","([^"\\]*)"\]',s):
        keys.setdefault(en,{'zh':zh,'ja':ja})
    return keys

if __name__=='__main__':
    # python3 Tools/translations.py            -> lists English strings missing a translation
    # Translations live in Touchline/Resources/translations.json: language -> English key -> text,
    # where {0}, {1}... stand for the interpolated values in order.
    import json,os,re,sys
    root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    keys=catalog(os.path.join(root,'Touchline'))
    table=json.load(open(os.path.join(root,'Touchline/Resources/translations.json'),encoding='utf-8'))
    bad=0
    for lang,entries in sorted(table.items()):
        for k in keys:
            if k not in entries: print('missing',lang,repr(k));bad+=1;continue
            n=k.count('{}')
            if any(int(x)>=n for x in re.findall(r'\{(\d+)\}',entries[k])): print('placeholder',lang,repr(k));bad+=1
    print(len(keys),'strings,',', '.join(sorted(table)),'checked')
    sys.exit(1 if bad else 0)
