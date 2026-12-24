/**
 * The golf hole. One fragment shader draws terrain, trees, water, sand and sky with real sun light,
 * once per change of scene (see render.ts), so it costs a few frames and then nothing.
 *
 * World: +x right, +y up, +z toward the green. The ball sits at the origin, the green at z = uD.
 */
export const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

export const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform vec3 uCam;      // camera position
uniform float uPitch;   // radians, positive looks down
uniform float uFocal;   // focal length in half-widths of the frame
uniform float uCy;      // vertical shift of the optical centre, in half-widths
uniform float uD, uE;   // green distance, green height
uniform vec4 uTrouble;  // left water, right water, short sand, long sand
uniform float uVista;   // 1 = the composed home hole, 0 = a plain hole for a shot
uniform float uLie;     // 0 tee, 1 fairway, 2 first cut, 3 rough, 4 deep rough, 5 bunker, 6 hardpan
uniform vec3 uSun, uSunCol, uSkyTop, uSkyLow, uGlow, uAmb;
uniform float uHaze, uExp;

const float FAR = 260.;

float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float noise3(vec3 p){float i=floor(p.y),f=fract(p.y);f=f*f*(3.-2.*f);
  return mix(noise(p.xz+i*vec2(37.1,17.7)),noise(p.xz+(i+1.)*vec2(37.1,17.7)),f);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}

// Where the fairway runs: straight for a shot, a lazy bend on the home hole.
float mid(float z){return uVista*7.*sin(z*.052+.35)*smoothstep(0.,14.,z)*smoothstep(uD+4.,uD-22.,z);}
float greenR(vec2 p){vec2 q=p-vec2(0.,uD);float a=atan(q.y,q.x);return length(q*vec2(.92,1.))*(1.+.07*sin(a*2.+.6)+.05*sin(a*3.+2.));}
float blob(vec2 p,vec2 c,vec2 r,float s){vec2 q=(p-c)/r;float a=atan(q.y,q.x);return length(q)*(1.+.13*sin(a*3.+s)+.08*sin(a*5.-s*2.));}

// <1 inside sand
float sand(vec2 p){
  float d=9.;
  if(uTrouble.z>.5){d=min(d,blob(p,vec2(-3.6,uD-10.6),vec2(3.9,1.9),1.));d=min(d,blob(p,vec2(4.1,uD-9.8),vec2(3.3,1.7),2.6));}
  if(uTrouble.w>.5){d=min(d,blob(p,vec2(-3.8,uD+10.8),vec2(4.2,2.1),.4));d=min(d,blob(p,vec2(5.2,uD+10.6),vec2(3.6,2.),4.));}
  if(uVista>.5){
    d=min(d,blob(p,vec2(9.6,uD-6.5),vec2(3.6,2.5),1.2));
    d=min(d,blob(p,vec2(-8.2,uD+5.5),vec2(3.,2.),3.));
    d=min(d,blob(p,vec2(14.4,uD-22.),vec2(3.6,2.8),2.2));
  }
  if(uLie>4.5&&uLie<5.5)d=min(d,blob(p,vec2(.4,1.),vec2(6.6,4.6),1.7));
  return d;
}
// <1 inside a pond
float pond(vec2 p){
  float d=9.;
  if(uTrouble.x>.5)d=min(d,blob(p,vec2(-16.5,uD-3.),vec2(8.6,11.),.7));
  if(uTrouble.y>.5)d=min(d,blob(p,vec2(16.5,uD-3.),vec2(8.6,11.),2.9));
  if(uVista>.5)d=min(d,blob(p,vec2(-13.5,uD-14.),vec2(8.4,10.5),.7));
  return d;
}
float level(){return uE-.75;}

float corridor(vec2 p){return abs(p.x-mid(p.y)-1.5*sin(p.y*.19+1.)*smoothstep(2.,12.,p.y));}

float ground(vec2 p){
  float c=corridor(p);
  float side=smoothstep(7.,19.,c);
  float h=(noise(p*.075+3.)-.4)*3.4*side+(noise(p*.16)-.5)*.7*smoothstep(3.,9.,c);
  h+=(noise(p*.11+9.)-.5)*.5*smoothstep(3.,10.,p.y);
  h+=uE*smoothstep(5.,uD-9.,p.y);
  // the land climbs away behind the green into wooded hills
  float far=smoothstep(uD+16.,uD+130.,p.y);
  if(far>0.)h+=far*(6.5+30.*fbm(p*.017+vec2(4.,1.)));
  if(abs(p.x)>34.)h+=smoothstep(34.,120.,abs(p.x))*9.*fbm(p*.03);
  float g=greenR(p);
  h=mix(h,uE+.28+.012*p.x+.105*(p.y-uD),smoothstep(12.5,7.4,g));
  h=mix(h,0.,smoothstep(6.,2.6,length(p*vec2(.8,1.))));
  // trouble long sits on a bank that faces the golfer, or the green would hide it
  if(uTrouble.w>.5)h+=2.3*smoothstep(uD+7.6,uD+13.5,p.y)*smoothstep(17.,10.,abs(p.x));
  float w=pond(p);
  h=mix(h,level()-1.3,smoothstep(1.16,.72,w));
  float s=sand(p);
  h+=.34*smoothstep(1.5,1.06,s)*smoothstep(.9,1.06,s);
  h-=.62*smoothstep(1.04,.55,s);
  return h;
}

// Forest crowns on the far hills are part of the height field.
float map(vec2 p){
  float h=ground(p);
  float f=smoothstep(uD+26.,uD+44.,p.y);
  if(f>0.)h+=f*(2.4*noise(p*.62)+1.3*noise(p*1.5))*smoothstep(.34,.52,noise(p*.05+7.)+.12);
  return h;
}

const float CELL=7.6;
// The one tree in this cell. Returns distance to it; edge = distance to the cell wall, where the next tree may begin.
float tree(vec3 p,out float id,out float edge){
  // Shifted half a cell so a line of sight straight down the hole never runs along a cell wall.
  p.x+=CELL*.5;
  vec2 c=floor(p.xz/CELL);vec2 l=p.xz-(c+.5)*CELL;
  edge=.5*CELL-max(abs(l.x),abs(l.y));
  id=hash(c+17.3);
  if(p.y>uE+17.)return p.y-uE-15.;
  vec2 b=(c+.5)*CELL+(vec2(hash(c+3.1),hash(c+8.7))-.5)*1.7;
  float s=.74+.42*hash(c+5.5);
  float reach=length(p.xz-b)-3.*s;
  p.x-=CELL*.5;b.x-=CELL*.5;
  if(b.y<3.||b.y>uD+52.)return 50.;
  float ok=max(step(15.5-3.*smoothstep(uD,uD+10.,b.y),corridor(b)),step(uD+16.,b.y));
  if(ok<.5||noise(b*.07+20.)<.2||pond(b)<1.45||sand(b)<1.6)return 50.;
  if(reach>1.4)return reach;
  float g=ground(b);
  vec3 q=p-vec3(b.x,g,b.y);
  float trunk=max(length(q.xz)-.2*s,abs(q.y-1.3)-1.4);
  float lump=noise3(q*1.35+id*40.)*.6+noise3(q*3.3)*.4;
  float d;
  if(id>.46){
    // broadleaf: a low skirt and two offset crowns, so no two silhouettes match
    float k=id*6.28*7.;vec2 o=vec2(cos(k),sin(k));
    d=length((q-vec3(0.,3.*s,0.))*vec3(1.,1.18,1.))-2.35*s;
    d=min(d,length(q-vec3(o.x*.95*s,4.7*s,o.y*.8*s))-1.75*s);
    d=min(d,length(q-vec3(-o.x*1.15*s,3.6*s,-o.y*s))-1.7*s);
    d-=(lump-.42)*1.25;
    d*=.8;
  }else{
    float y=q.y-.7;float H=(7.4+3.4*fract(id*13.))*s;
    float saw=fract(y*.85/s);
    d=(length(q.xz)-1.95*s*pow(max(1.-y/H,0.),.85)*(1.08-.42*saw))*.66;
    d=max(d,max(-y,y-H));
    d-=(lump-.45)*.34;
  }
  return min(d,trunk);
}

vec3 sky(vec3 d){
  float y=max(d.y,0.);
  vec3 c=mix(uSkyLow,uSkyTop,1.-exp(-y*5.6));
  float s=max(dot(d,uSun),0.);
  c+=uGlow*(.42*pow(s,7.)+.4*pow(s,36.));
  c+=uSunCol*smoothstep(.9993,.9997,s)*.9;
  // long, thin high cloud
  vec2 q=d.xz/(y+.12);
  float cl=fbm(vec2(q.x*.55,q.y*1.5)+vec2(2.,5.));
  cl=smoothstep(.5,.86,cl)*smoothstep(.015,.14,y)*smoothstep(.75,.2,y);
  c=mix(c,mix(uSkyLow,uSunCol,.35)*1.04+uGlow*.2*s,cl*.5);
  return c;
}

float shadow(vec3 p){
  float r=1.,t=.35+.18*hash(gl_FragCoord.xy*.37+p.xz);
  for(int i=0;i<40;i++){
    vec3 q=p+uSun*t;float id,e;
    float dt=tree(q,id,e);
    float dg=q.y-ground(q.xz);
    float d=min(dg,dt);
    r=min(r,min(16.*(dg+.05),4.6*dt)/t);
    if(r<.01||t>42.)break;
    t+=clamp(min(d*.8,max(e,0.)+.35),.2,2.);
  }
  return smoothstep(0.,1.,clamp(r,0.,1.));
}

vec3 normalAt(vec2 p,float t){
  float e=.02+.0025*t;
  float h=map(p);
  return normalize(vec3(h-map(p+vec2(e,0.)),e,h-map(p+vec2(0.,e))));
}

vec3 turf(vec2 p,float t,inout vec3 n,out float gloss){
  gloss=0.;
  float c=corridor(p),g=greenR(p);
  float near=1./(1.+t*.05);
  float fine=noise(p*9.)*.6+noise(p*23.)*.4;
  float blade=noise(p*vec2(42.,15.));
  float clump=noise(p*1.7)*.55+noise(p*4.4)*.45;
  // rough
  vec3 rough=mix(vec3(.045,.098,.026),vec3(.112,.180,.048),clump);
  rough=mix(rough,vec3(.235,.225,.085),.45*smoothstep(.56,.9,noise(p*.31+4.)));
  rough*=.66+.36*fine+.26*blade*near;
  // mown fairway, cut in alternating diagonals so it reads as a chequer
  vec2 q=mat2(.8,.6,-.6,.8)*p;
  float m1=smoothstep(-.1,.1,sin(q.x*1.15)),m2=smoothstep(-.1,.1,sin(q.y*1.15));
  float mow=mix(m1,m2,.5);
  vec3 fair=mix(vec3(.080,.185,.046),vec3(.132,.262,.064),mow);
  fair*=.86+.2*fine+.09*blade*near;
  // green: tight stripes, pale and smooth
  float gs=smoothstep(-.18,.18,sin(p.x*2.3+p.y*.25));
  vec3 grn=mix(vec3(.185,.365,.120),vec3(.235,.425,.145),gs)*(.95+.07*fine);
  float fw=smoothstep(7.2,6.8,c+2.2*(noise(p*vec2(.12,.16)+5.)-.5))*smoothstep(uD+7.,uD+4.,p.y);
  // a plain hole starts on the lie the golfer has; the fairway picks up from there
  float lieR=length(p*vec2(.62,.8));
  if(uLie>1.5&&uLie<4.5)fw*=smoothstep(4.6,5.2,p.y+.8*noise(p*.6));
  vec3 col=mix(rough,fair,fw);
  if(uLie>1.5&&uLie<2.5)col=mix(col,mix(rough,fair,.55),smoothstep(5.2,4.5,p.y));
  if(uLie>3.5&&uLie<4.5)col*=mix(1.,.72,smoothstep(6.,4.,p.y));
  if(uLie<.5){ // tee box
    float tb=max(abs(p.x)-3.6,abs(p.y-.2)-3.);
    vec3 tee=mix(vec3(.130,.275,.075),vec3(.180,.345,.098),smoothstep(-.1,.1,sin(p.x*2.6)))*(.88+.16*fine+.08*blade);
    float on=smoothstep(.1,-.1,tb);
    col=mix(col,rough,smoothstep(1.7,.4,tb));
    col=mix(col,tee,on);
  }
  if(uLie>5.5){ // hardpan: bare, dry, cracked
    float hp=smoothstep(5.,3.4,length(p*vec2(.7,1.))+1.6*noise(p*1.3));
    vec3 dirt=mix(vec3(.30,.215,.125),vec3(.42,.32,.20),clump)*(.72+.42*fine);
    dirt*=1.-.4*smoothstep(.05,.0,abs(noise(p*2.4)-.5));
    col=mix(col,dirt,hp);
  }
  float fr=smoothstep(8.5,8.2,g);
  col=mix(col,mix(fair,grn,.45),fr);
  float on=smoothstep(6.95,6.8,g);
  col=mix(col,grn,on);
  gloss=max(on*.5,fw*.22);
  float s=sand(p);
  float in_=smoothstep(1.02,.97,s);
  // ragged grass lip
  col*=1.-.4*smoothstep(1.14,1.02,s)*(1.-in_);
  vec3 sd=mix(vec3(.70,.555,.36),vec3(.86,.72,.50),.5*noise(p*3.)+.5*fine);
  sd*=1.+.07*sin((p.y+.12*p.x+.5*noise(p*.5))*13.)*near;
  col=mix(col,sd,in_);
  float amp=mix(mix(.34,.07,max(fw,fr)),.09,in_)*near;
  amp*=1.-.75*on;
  n=normalize(n+vec3(noise(p*13.)-.5,0.,noise(p*13.+40.)-.5)*amp*2.4);
  return col;
}



void main(){
  vec2 uv=(2.*gl_FragCoord.xy-uRes)/uRes.x;
  uv.y-=uCy;
  float cp=cos(uPitch),sp=sin(uPitch);
  vec3 rd=normalize(vec3(uv.x,uv.y*cp-uFocal*sp,uv.y*sp+uFocal*cp));
  vec3 ro=uCam;
  float t=.3,id=0.,e;bool hit=false,isTree=false;
  float skyLine=1.;
  for(int i=0;i<170;i++){
    vec3 p=ro+rd*t;
    float dh=p.y-map(p.xz);
    float wl=pond(p.xz)<1.2?p.y-level():99.;
    float d=min(dh*.62,wl);
    float dt=p.z<uD+62.&&p.z>0.?tree(p,id,e):50.;
    if(p.z<uD+62.&&p.z>0.&&dt>.0)dt=min(dt,max(e,0.)+.5+.02*t);
    if(dt<.012+.0012*t&&dt<49.){hit=true;isTree=true;break;}
    if(d<.0011*t){hit=true;break;}
    t+=max(min(d,dt*.8),.004*t);
    if(t>FAR||(p.y>46.&&rd.y>0.))break;
  }
  vec3 bg=sky(rd);
  vec3 col=bg;
  if(hit){
    vec3 p=ro+rd*t;
    if(isTree){
      float k,ee;float d0=tree(p,k,ee);
      vec2 o=vec2(.09,0.);
      vec3 n=normalize(vec3(tree(p+o.xyy,k,ee)-d0,tree(p+o.yxy,k,ee)-d0,tree(p+o.yyx,k,ee)-d0)+1e-4);
      tree(p,id,ee);
      float hy=clamp((p.y-ground(p.xz))/6.5,0.,1.);
      vec3 a=id>.42?mix(vec3(.060,.125,.030),vec3(.165,.195,.048),fract(id*7.3)):mix(vec3(.030,.090,.048),vec3(.055,.125,.055),fract(id*9.));
      a*=.55+.8*noise3(p*4.2);
      if(hy<.2)a=mix(vec3(.10,.07,.045),a,smoothstep(.12,.22,hy));
      float sh=shadow(p+n*.22);
      float dif=clamp(dot(n,uSun)*.62+.38,0.,1.);
      float back=pow(clamp(dot(rd,uSun),0.,1.),3.)*.55*sh;
      col=a*(uSunCol*2.5*dif*mix(.12,1.,sh)+uAmb*(.42+.62*hy)*(.62+.38*n.y))+a*uSunCol*back;
      col*=mix(.45,1.,smoothstep(.12,.55,hy));
    }else{
      bool wet=pond(p.xz)<1.2&&p.y-level()<.05&&ground(p.xz)<level()+.012;
      if(wet){
        vec2 q=p.xz;
        vec3 n=normalize(vec3((noise(q*vec2(1.5,4.4))-.5)*.05+(noise(q*vec2(5.,13.))-.5)*.03,1.,(noise(q*vec2(1.3,4.)+9.)-.5)*.09));
        vec3 r=reflect(rd,n);r.y=abs(r.y)+.01;
        vec3 rc=sky(r);
        // reflect the tree line by marching the mirrored ray
        float rt=.5,rid,re;float occ=0.;
        for(int i=0;i<44;i++){
          vec3 q3=p+r*rt;
          float dt=tree(q3,rid,re);float dg=q3.y-map(q3.xz);
          if(dt<.12||dg<.02){occ=1.;break;}
          rt+=clamp(min(min(dt,max(re,0.)+.5),dg*.7),.22,6.);
          if(rt>150.)break;
        }
        vec3 bank=vec3(.050,.085,.036)*(uSunCol*1.1+uAmb*1.1);
        bank=mix(bank,uSkyLow,1.-exp(-rt*uHaze*1.3));
        rc=mix(rc,bank,occ*.78);
        float fr=.10+.9*pow(1.-max(dot(-rd,n),0.),4.);
        float depth=clamp((level()-ground(q))*1.3,0.,1.);
        vec3 deep=mix(vec3(.10,.13,.07),vec3(.018,.060,.062),depth)*(uAmb*1.2+uSunCol*.7);
        col=mix(deep,rc,clamp(fr,0.,.92));
        col+=uSunCol*pow(max(dot(r,uSun),0.),220.)*1.6;
        col*=mix(.72,1.,smoothstep(0.,.22,level()-ground(q)));
      }else{
        vec3 n=normalAt(p.xz,t);
        float forest=smoothstep(uD+28.,uD+44.,p.z);
        float gloss;vec3 a=turf(p.xz,t,n,gloss);
        float cr=map(p.xz)-ground(p.xz);
        vec3 fo=mix(vec3(.036,.076,.034),vec3(.082,.118,.042),noise(p.xz*.4))*(.5+.26*cr);
        a=mix(a,mix(a*.8,fo,smoothstep(.25,.9,cr)),forest);
        float sh=t<80.?shadow(p+n*.09):1.;
        // the green is what the golfer is looking for, so a passing tree never blacks it out
        sh=max(sh,.62*smoothstep(8.6,6.6,greenR(p.xz)));
        float dif=max(dot(n,uSun),0.);
        // cheap ambient occlusion: is the land around higher than here?
        float hh=ground(p.xz);
        float ao=1.-clamp((ground(p.xz+vec2(.9,0.))+ground(p.xz-vec2(.9,0.))+ground(p.xz+vec2(0.,.9))+ground(p.xz-vec2(0.,.9))-4.*hh)*.5,0.,.55);
        float sandy=smoothstep(1.02,.97,sand(p.xz));
        col=a*(uSunCol*3.1*dif*sh+uAmb*ao*(.55+.45*n.y)+sandy*(uSunCol*.34+uAmb*.35));
        // low sun rakes across short grass
        float gz=pow(1.-max(dot(-rd,n),0.),3.);
        col+=a*uSunCol*gz*sh*(.35+gloss)*max(dot(rd,uSun)*.5+.5,0.);
      }
    }
    // aerial perspective, warmer toward the sun
    float f=1.-exp(-max(t-14.,0.)*uHaze);
    vec3 hz=mix(uSkyLow,sky(normalize(vec3(rd.x,.03,rd.z))),.6);
    col=mix(col,hz,f);
  }
  // filmic curve, then a touch of grain so gradients never band
  col=max(col,0.)*uExp;
  col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);
  col=pow(col,vec3(1./2.2));
  col+=(hash(gl_FragCoord.xy*.731)-.5)*.013;
  gl_FragColor=vec4(col,1.);
}
`;
