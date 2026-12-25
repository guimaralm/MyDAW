"""Reads SoundFont 3 files into flat key/velocity regions plus their Ogg Vorbis samples."""
import struct

# Generator numbers of the SoundFont 2.04 specification, section 8.1.
G={0:'startOff',1:'endOff',2:'lsOff',3:'leOff',4:'startC',6:'vibP',5:'modLfoP',7:'modEnvP',8:'fc',9:'fq',10:'modLfoF',11:'modEnvF',12:'endC',13:'modLfoV',17:'pan',23:'vibDelay',24:'vibF',25:'mDel',26:'mAtt',27:'mHold',28:'mDec',29:'mSus',30:'mRel',33:'del',34:'att',35:'hold',36:'dec',37:'sus',38:'rel',39:'k2h',40:'k2d',41:'inst',43:'key',44:'vel',45:'lsC',48:'atten',50:'leC',51:'coarse',52:'fine',53:'sample',54:'mode',56:'scale',57:'excl',58:'root'}
ADD={'fc','fq','atten','coarse','fine','att','dec','rel','sus','hold','del','pan','scale','modEnvF','mAtt','mDec','mSus','mRel','mHold','vibP','modLfoP','modLfoF','k2h','k2d'}
def load(p):
    b=open(p,'rb').read(); d={}
    def walk(o,e):
        while o+8<=e:
            i=b[o:o+4].decode('latin1'); n=struct.unpack('<I',b[o+4:o+8])[0]
            if i in('LIST','RIFF'): walk(o+12,o+8+n)
            else: d[i]=(o+8,n)
            o+=8+n
            if n&1 and b[o:o+1]==b'\0': o+=1  # some writers leave out the padding byte
    walk(0,len(b))
    def rec(k,f):
        o,n=d[k]; s=struct.calcsize(f); return [struct.unpack(f,b[o+i:o+i+s]) for i in range(0,n-s+1,s)]
    nm=lambda x:x.split(b'\0')[0].decode('latin1')
    ph=rec('phdr','<20sHHHIII');pb=rec('pbag','<HH');pg=rec('pgen','<HH');ih=rec('inst','<20sH');ib=rec('ibag','<HH');ig=rec('igen','<HH');sh=rec('shdr','<20sIIIIIBbHH')
    im=rec('imod','<HHhHH')
    def zones(bags,gens,a,z,end):
        glob={};out=[]
        for j in range(a,z):
            g={}
            for k in range(bags[j][0],bags[j+1][0]):
                op,v=gens[k]; n=G.get(op,str(op))
                g[n]=(v&255,v>>8) if n in('key','vel') else (v if n in('inst','sample','mode','excl') else (v-65536 if v>32767 else v))
            if end not in g:
                if j==a: glob=g
                continue
            out.append({**glob,**g})
        return out
    R=[]
    for i in range(len(ph)-1):
        name,prog,bank=nm(ph[i][0]),ph[i][1],ph[i][2]; regs=[]
        for pz in zones(pb,pg,ph[i][3],ph[i+1][3],'inst'):
            for iz in zones(ib,ig,ih[pz['inst']][1],ih[pz['inst']+1][1],'sample'):
                r=dict(iz)
                for k in('key','vel'):
                    x=iz.get(k,(0,127));y=pz.get(k,(0,127)); r[k]=(max(x[0],y[0]),min(x[1],y[1]))
                if r['key'][0]>r['key'][1] or r['vel'][0]>r['vel'][1]: continue
                DEF={'fc':13500,'scale':100,'att':-12000,'dec':-12000,'rel':-12000,'hold':-12000,'del':-12000,'mAtt':-12000,'mDec':-12000,'mRel':-12000,'mHold':-12000}
                for k in ADD:
                    if k in pz: r[k]=r.get(k,DEF.get(k,0))+pz[k]
                regs.append(r)
        R.append(dict(name=name,prog=prog,bank=bank,regs=regs))
    base=d['smpl'][0]
    S=[dict(name=nm(s[0]),start=s[1],end=s[2],ls=s[3],le=s[4],rate=s[5],root=s[6],corr=s[7],link=s[8],type=s[9]) for s in sh]
    return R,S,(lambda s:b[base+s['start']:base+s['end']])
