// A tilted, gravitationally lensed disc. Lengths use the photon ring as the
// unit. The same projection, phase and sampled voice envelope drive all views.
const plane = `#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(2.*p-1.,0.,1.);
}`;
// Instanced strips in camera space. A bundle has one broad, low-opacity
// sheath and many fine strands. No particle buffers or CPU geometry uploads.
const strandSteps = 54,
  strandsPerBundle = 32,
  bundles = 31;
const threads = `#version 300 es
precision highp float;
uniform vec2 size,center;
uniform float radius,time,drift;
out vec3 dye;
out vec2 strand;
flat out vec2 seed;
float hash(float x){x=fract(x*.1031);x*=x+33.33;return fract(x*(x+x));}
void main(){
 float bundle=float(gl_InstanceID/${strandsPerBundle})+1.;
 float id=float(gl_InstanceID)+10.;
 float u=float(gl_VertexID/2)/${strandSteps}.;
 float side=float(gl_VertexID&1)*2.-1.;
 float b=hash(bundle+33.),c=hash(bundle+71.),d=hash(bundle+15.);
 float f=hash(id+4.),j=hash(id+93.),k=hash(id+36.);
 bool haze=gl_InstanceID%${strandsPerBundle}==0;
 float bearing=bundle*2.39996+.32*d;
 vec2 axis=vec2(cos(bearing),sin(bearing));
 vec2 perp=vec2(-axis.y,axis.x);
 float layer=fract(bundle*.382);
 float s=u*.965;
 float z=1.05-s*.934;
 float flex=sin(u*3.14159), df=3.14159*cos(u*3.14159);
 float phase=bundle*4.89;
 float a=4.2*u+.3,m=8.6*u+phase+time*.29;
 float v=6.8*u+phase+.15*time,w=u*9.+k*6.-.31*time;
 float bend=(b-.5)*1.86*sin(a)+.27*sin(m)*flex;
 float db=(b-.5)*7.812*cos(a)+.27*(8.6*cos(m)*flex+sin(m)*df);
 float fork=sin(v)*(j-.5)+.28*cos(w);
 float dk=6.8*cos(v)*(j-.5)-2.52*sin(w);
 float offset=(f-.5)*(.22+u*.83)+fork*(.16+.66*layer)*flex;
 float dd=(f-.5)*.83+(dk*flex+fork*df)*(.16+.66*layer);
 float wave=.084*sin(time*1.3+u*6.+phase)*u;
 float across=(bend+wave+(haze ? 0.:offset))*(.8+1.1*u);
 float da=(db+(haze ? 0.:dd))*(.8+1.1*u)+1.1*(bend+wave+(haze ? 0.:offset));
 float reach=1.04+u*(1.3+1.8*c)+.26*cos(phase)*flex;
 float dr=1.3+1.8*c+.26*cos(phase)*df;
 float h=4.8*u+6.28*f;
 vec3 path=vec3(axis*reach+perp*across,z+.072*sin(h)*flex);
 float dz=-.901+.072*(4.8*cos(h)*flex+sin(h)*df);
 vec2 parallax=vec2(drift+.48*sin(time*.54),.37*cos(.87*time))*u*u*.53;
 // Project the tangent before computing screen-space width. A fixed
 // lateral offset would collapse to dotted lines at sharp turns.
 vec2 tangent=path.z*(axis*dr+perp*da)-path.xy*dz;
 vec2 normal=haze?perp:normalize(vec2(-tangent.y,tangent.x));
 float blur=.34+2.7*pow(abs(u-.41),2.)+3.1*smoothstep(.82,.98,k);
 float width=haze ? radius*.43 : (.89+blur*.83)*max(1.,size.y/970.);
 vec2 pos=path.xy+parallax+normal*side*width/radius;
 // Clip W carries depth, so pulses interpolate in world space.
 vec2 clip=(2.*center/size-1.)*path.z+2.*radius/size*pos;
 gl_Position=vec4(clip,0.,path.z);
 float warm=smoothstep(.36,.86,d*.68+.29*axis.x+.13);
 vec3 ink=mix(vec3(.115,.45,1.),vec3(1.,.61,.235),warm);
 ink=mix(ink,vec3(.88,.93,1.),.13+.53*j);
 float alpha=haze ? .155 : (.041+.262*pow(f,4.))/(.78+blur);
 dye=ink*alpha*(.58+.64*b);
 strand=vec2(side,u);
 seed=vec2(b+.35*j,.62+.5*c);
}`;
const silk = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float flight,level,listening,split,compact;
in vec3 dye;
in vec2 strand;
flat in vec2 seed;
out vec4 color;
float bell(float x){return exp(-x*x);}
void main(){
 vec2 uv=gl_FragCoord.xy/size;
 float u=strand.y;
 float shade=mix(.04+.96*smoothstep(.36+.06*compact,.61+.04*compact,uv.y),1.,smoothstep(.19,.52,abs(uv.x-.5)));
 shade=mix(shade,1.-.94*smoothstep(.32,.56,uv.x),split);
 shade*=1.-.69*smoothstep(.77,.99,uv.y)*smoothstep(.12,.43,abs(uv.x-.5));
 float rays=bell(strand.x*1.86);
 float signal=fract(u*1.48-flight*seed.y+seed.x)-.5;
 float pulse=.77+(.92+.41*level)*bell(signal*5.1)+2.36*bell(signal*27.);
 float reveal=smoothstep(.05,.63,listening-.31*u)*smoothstep(-.02,.12,u)*(1.-smoothstep(.9,.999,u));
 color=vec4(dye*pulse*rays*shade*reveal*(1.+.27*level),1.);
}`;
// A single strip over the last quarter second of the real mouse path.
// Hermite tangents keep sharp changes in direction continuous.
const wakeVertex = `#version 300 es
precision highp float;
uniform vec2 size, mousePath[12];
uniform float radius, speed;
out vec2 uv;
void main(){
 float u=float(gl_VertexID/2)/44.;
 float side=float(gl_VertexID&1)*2.-1.;
 float t=u*11.;
 int i=min(int(t),10);
 t-=float(i);
 vec2 a=mousePath[i],b=mousePath[i+1];
 vec2 m=.5*(b-mousePath[max(0,i-1)]);
 vec2 n=.5*(mousePath[min(11,i+2)]-a);
 vec2 c=3.*(b-a)-2.*m-n;
 vec2 d=m+n+2.*(a-b);
 vec2 p=a+t*(m+t*(c+t*d));
 vec2 v=(m+t*(2.*c+t*3.*d))*size;
 vec2 normal=vec2(-v.y,v.x)/max(.001,length(v));
 float width=radius*(.078+.094*speed)*(.46+.68*sin(u*2.63));
 gl_Position=vec4(p*2.-1.+2.*normal*width*side/size,0.,1.);
 uv=vec2(u,side);
}`;
const wakeFragment = `#version 300 es
precision highp float;
uniform vec2 size,center;
uniform float speed,lens;
in vec2 uv;
out vec4 color;
float bell(float x){return exp(-x*x);}
void main(){
 float t=uv.x;
 float y=uv.y-.21*sin(t*4.9);
 float w=smoothstep(.00,.048,t)*(1.-smoothstep(.14,1.,t));
 float warm=smoothstep(-.17,.17,(gl_FragCoord.x-center.x)/size.x);
 vec3 silk=mix(vec3(.29,.67,1.),vec3(1.,.56,.24),warm);
 float aa=clamp(.92*fwidth(y),.052,.17);
 float line=bell(y/aa)+.56*bell((y-.28*sin(t*4.4))/aa)+.39*bell((y+.46*sin(t*3.2))/aa);
 line+=.23*bell((y-.46*sin(t*5.1))/aa);
 float glow=.39*bell(y*2.8);
 color=vec4(mix(silk,vec3(1.,.98,.91),min(.9,.76*line)),(glow+.57*line)*lens*speed*w);
}`;
const space = `#version 300 es
precision highp float;
uniform vec2 center,size;
uniform float radius,time,level,speech,listening,thinking,openness,compact,drift,turn,field;
uniform float orbit,depth,split;
uniform vec2 pointer;
uniform float lens,speed;
uniform float trace[32];
uniform sampler2D cloud;
out vec4 color;
const vec3 copper=vec3(1.,.325,.102), ice=vec3(.20,.49,1.), pearl=vec3(1.,.852,.68);
float n(vec2 p){return texture(cloud,p/256.).r;}
float bell(float v){return exp(-v*v);}
float sat(float a){return clamp(a,0.,1.);}
float sq(float x){return x*x;}
mat2 spin(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float echo(float d){
 float j=clamp(d,0.,1.)*30.;
 int k=int(j);
 return mix(trace[k],trace[k+1],fract(j));
}
float cloudscape(vec2 p) {
 return dot(vec4(n(p),n(p*2.13),n(p*4.53),n(p*9.01)),vec4(.51,.26,.15,.08));
}
// Streaked turbulent density sampled in the plane of the disk. Faster
// circulation at small radii keeps the arms moving relative to one another.
float streams(float r,float phi,float t,float blur){
 float a=phi-1.85*r+1.42*t+orbit+.71*sin(t*.8-r*1.53)+.44*cos(2.*phi-r*.71+t*.53);
 vec2 dir=vec2(cos(a),sin(a));
 vec2 p=vec2(r*39.,5.)+dir*(3.7-1.3*depth);
 float fog=n(p*.154)+.54*n(p*.48)-.76;
 float k=r+.032*fog+.009*(n(p*1.12)-.5);
 vec2 v=vec2(57.*k,11.)+dir*(2.56-1.56*depth);
 float vein=n(v)+.68*n(v*vec2(2.48,1.8))+.29*n(v*vec2(5.5,6.1))-.985;
 float bands=.5+.5*sin(83.*k+1.2*fog+.29*cos(a*4.));
 float density=(.105+.32*bands+1.93*pow(max(vein+.52,0.),3.22))*exp(fog*1.23);
 return mix(density,.91+.64*fog,blur);
}
// Above the disc, resolve long curved filaments in log-polar coordinates.
// The bright knots travel along slower strands. Both are periodic in angle.
vec3 spiral(vec2 p, float r, float phase, float energy){
 vec2 plane=vec2(p.x-.21*p.y,p.y*1.46);
 float d=length(plane);
 vec2 radial=plane/max(.001,d);
 float pitch=1.52*log(max(.4,d-.39));
 vec2 line=spin(pitch-.164*phase)*radial;
 vec2 gas=spin(-.33*phase+.36*sin(pitch*.84))*line;
 float arc=.5+.5*gas.x;
 float core=bell(2.3*gas.y);
 float body=.14+.72*core+.34*sq(arc);
 vec2 lane=line*12.+vec2(.8*d,.16*phase);
 float clump=n(4.3*gas+.3*d);
 float wisps=n(lane)+.73*n(lane*2.62)+.32*n(lane*5.44);
 float thread=pow(max(.0,wisps-.66),3.);
 float veil=.14+.64*clump+1.4*thread;
 float knot=line.x+.17*sin(1.1*d-.34*phase);
 float fringe=bell((knot+.23)*5.2)+.44*bell((knot-.22)*8.);
 float streak=bell(knot*15.)+.47*bell((knot+.21)*29.);
 vec2 fiber=spin(pitch-.029*phase)*radial;
 float silver=n(fiber*48.+vec2(2.*pitch,d*.83));
 float filaments=sq(silver)*fringe+.23*streak;

 vec3 tone=mix(ice,copper,smoothstep(-.84,.56,radial.x+.17*radial.y));
 tone=mix(tone,pearl,.42*core*clump+.26*streak);
 vec3 glint=mix(ice,vec3(1.,.54,.26),smoothstep(-.61,.17,radial.x));

 float falloff=exp(-.215*max(0.,d-1.18));
 return (tone*(body*veil+.19*streak)+glint*filaments*(.63+1.44*core))*falloff*smoothstep(.98,1.26,r)*(.83+.19*energy);
}
void main() {
 vec2 screen=gl_FragCoord.xy/size;
 vec2 q=(gl_FragCoord.xy-center)/radius;
 float t=time;
 float power=.45*level+.26*speech+.19*listening+.14*thinking;
 float phaseAngle=1.42*t+orbit;
 float tilt=mix(.178+.014*sin(t*.69)+.05*openness,1.06,depth);
 float roll=.101+.034*sin(t*.65)+.025*drift+.043*turn+.59*depth;
 // A local inverse lens pulls the gas toward the mouse. Measure the
 // horizon in the original plane so its silhouette never moves.
 vec2 ray=q;
 vec2 mouse=(pointer*size-center)/radius;
 vec2 delta=q-mouse;
 float glass=0.;
 if(lens>.001){
   glass=exp(-5.4*dot(delta,delta))*lens;
   ray-=glass*(.58*delta+.12*vec2(-delta.y,delta.x));
 }
 vec2 p=spin(-roll)*ray;
 float r=max(.0001,length(q));
 float ang=atan(p.y,p.x);
 vec2 h=p/max(.0001,length(p));
 // The receive view looks through the same horizon, into the volume.
 // No spinning texture or concentric pressure wave in the listening state.
 vec3 receiving=vec3(0.);
 if(listening>.001){
   vec2 ear=q/r;
   vec2 wind=spin(.13*sin(1.39*r+3.*ear.x))*ear;
   float strand=n(wind*8.+.14*r);
   float air=cloudscape(3.4*wind+.35*r);
   float haze=.3+.55*air+.31*strand;
   vec3 iceLight=mix(vec3(.18,.42,1.),vec3(1.,.63,.27),smoothstep(-.65,1.,ear.x+.4*ear.y));
   float rim=r-1.;
   receiving=vec3(.002,.004,.012)+iceLight*(.24*exp(-abs(rim)*.29)+.32*exp(-abs(rim)*1.48))*haze;
   receiving*=smoothstep(.84,1.25,r);
   vec2 rimRay=spin(.78*exp(-abs(rim)*1.71))*ear;
   float veil=cloudscape(rimRay*6.+r);
   receiving+=mix(iceLight,pearl,.27)*exp(-abs(rim)*3.6)*smoothstep(-.08,.05,rim)*pow(veil,2.)*1.4;

   receiving+=mix(iceLight,pearl,.43)*(.62*exp(-abs(rim)*8.)+2.2*bell(rim*39.))*(.68+.32*air);
 }
 vec3 light=receiving;
 if(listening<.98){
   // The camera rises over the disc. Sound can move light along the
   // orbit, but never changes the horizon or displaces the image plane.
   float x=p.x,y=p.y;
   float dop=sat(.57+.361*h.x+.1*h.y);
   vec3 tint=mix(ice,copper,smoothstep(-.95,.48,h.x+.22*h.y+.18*sin(t*.46)));
   tint=mix(tint,ice,.35*listening);
   vec2 ray=h;
   // Long diffuse lanes occupy the whole field of view, even on tall screens.
   float shell=r*(1.+.11*h.y*h.y);
   vec2 wind=spin(.71*log(1.+r)-t*.087)*ray;
   vec2 arm=wind*3.1+vec2(1.,shell*1.37);
   float mist=cloudscape(arm);
   float wisps=cloudscape(vec2(arm.x*1.9,arm.y*5.1+mist*3.));
   float density=pow(max(.0,mist+.35*wisps-.27),2.5);
   float veil=bell((y+.41*sin(.9*x+1.)-.1)*.51);
   float edge=smoothstep(.8,4.8,r);
   light=vec3(.0018,.0026,.006);
   if(depth>.0001) light+=depth*spiral(p,r,phaseAngle,power);
   light+=mix(vec3(.07,.084,.16),tint,.64)*(.029+.49*density)*(.13+.8*veil+.19*edge);
   light+=.073*tint*bell((r-1.27)*.92)*(.48+dop+.54*power);
   // Solve the inverse projected impact parameter for the lensed primary
   // image. Front material can occult part of the dark shadow.
   float co=-h.y*inversesqrt(h.y*h.y+tilt*tilt);
   float A=max(.001,1.-co*co), W=sq(1.-co);
   float R=(-.116*W+sqrt(max(0.,sq(.116*W)+4.*A*(dot(p,p)-.136*W))))/(2.*A);
   float phi=atan(co,h.x*sqrt(A));
   float stretch=fwidth(R);
   float gate=smoothstep(1.31,1.81,R)*(1.-smoothstep(8.,14.,R));
   float angular=clamp(x/max(R,.4),-1.,1.);
   float boost=pow(1.+.435*angular,3.)*(.76+.5*dop);
   float inner=max(.0,R-1.76);
   float energy=gate*(.78*exp(-inner*1.63)+.185*exp(-inner*.54)+.012*exp(-inner*.153));
   float thin=1.-smoothstep(-.43,-.05,co);
   float jet=0.,disk=0.;
   if(R>1.28 && R<14.1){
     jet=streams(R,phi,t,smoothstep(.017,.122,stretch));
     float wave=echo((R-1.36)*.12);
     float rip=.86+.29*sin(R*4.+phaseAngle*1.21+phi*3.)+.22*wave;
     disk=energy*(.195+jet*1.7)*rip;
     disk+=.34*bell((R-1.536)*71.)+.16*bell((R-1.69)*143.);
     disk*=.97+.33*power+.35*wave;
   }
   // Photon ring and the compressed second image curve below the primary.
   float z=(r-1.013)/(.124+.164*pow(abs(h.x),3.));
   float mirror=0.;
   if(z>0. && z<5.){
     mirror=streams(z*.78+1.44,-ang,t*.96,smoothstep(.24,1.,z)*.53)*
      smoothstep(0.,.23,z)*exp(-z*1.371)*(1.-smoothstep(-.23,.63,h.y))*(.64+.78*dop);
   }
   float rim=r-1.;
   float hot=1.68*bell(rim/.009)+3.2*bell(rim/.004)+.57*exp(-abs(rim)*35.)+.103*exp(-abs(rim)*9.);
   float sweep=pow(.5+.5*cos(ang*2.-phaseAngle*2.),7.);
   float head=.65+.26*cos(ang*2.+.8)+.2*n(h*6.+t*.72)+(.21*depth+.5*thinking)*sweep;
   vec3 rimTone=mix(vec3(.53,.72,1.),pearl,smoothstep(-.97,.2,h.x+.37));
   light+=mirror*mix(rimTone,tint,.31)*1.45;
   light*=smoothstep(.955,1.018,r);
   light+=rimTone*hot*head*(.71+.49*dop+power);
   light+=rimTone*sweep*(.09+.37*depth+.19*level)*(.78*bell((rim-.048)*72.)+.32*bell((rim-.09)*11.));
   // Rotate the highlights along each orbit with the voice envelope.
   float wave=echo((r-1.)*.32);
   float sound=pow(max(.0,wave-.045),1.25);
   float phase=3.*ang+.42*sin(ang*5.+t*2.)-phaseAngle*1.64;
   float scattering=(.22+.78*sq(cos(phase)))*exp(-max(0.,r-1.)*.64)*smoothstep(.99,1.1,r);
   light+=mix(tint,pearl,.39)*(.32*sound+.034*speech)*scattering;
   light+=mix(ice,pearl,dop)*(.46*level+.19*listening)*bell((rim-.08)*8.)*(.6+.37*sin(phase));
   light+=vec3(1.,.72,.53)*.12*bell((rim-.043)*5.)*smoothstep(-.08,.0,rim);
   vec3 heat=mix(tint,pearl,.061+.836*exp(-inner*1.15));
   light+=disk*heat*boost*(1.03+thin*.42)*(1.-.89*depth);
   light+=tint*.124*(1.-.53*depth)*gate*bell((R-1.68)*.75)*(1.+.45*power)*boost;
   // Diffusion extending from the moving approaching limb. No point sprites.
   vec2 fl=p-vec2(1.62,-tilt*.89);
   float beam=bell(fl.y*113.)+.32*bell(fl.y*21.)+.12*bell(fl.y*4.);
   light+=pearl*smoothstep(.34,1.63,x)*(.22*bell(length(fl)*1.54)+.23*beam*bell(fl.x*.56))*(1.+.58*power)*(1.-depth);
   light+=ice*bell(length(p+vec2(1.72,.13))*1.36)*.11;
   light+=vec3(.36,.5,.69)*bell((rim+.016)*230.)*.27+vec3(1.,.63,.33)*bell((rim-.018)*274.)*.43;
   if(lens>.001){
     // Keep the glancing reflection asymmetrical, with a fine spectral
     // edge and a wider, softer reflection on the material underneath.
     vec2 axis=normalize(vec2(-.29+.33*clamp(mouse.x,-1.7,1.7),.86));
     float u=dot(delta,axis);
     float v=dot(delta,vec2(-axis.y,axis.x));
     float a=u+1.39*v*v-.158;
     float b=u+.84*v*v-.109;
     vec3 frost=vec3(.23,.62,1.);
     vec3 amber=vec3(1.,.49,.16);
     vec3 reflected=mix(frost,amber,smoothstep(-1.,1.,mouse.x));
     float spec=bell(a*92.)+.24*bell(a*24.);
     float flare=lens*bell((v-.083)*4.7);
     light*=1.-.76*glass;
     light+=glass*reflected*(.092+.083*speed);
     light+=flare*spec*mix(reflected,pearl,.69);
     light+=flare*(.34*frost*bell((a-.014)*106.)+.28*amber*bell((a+.012)*86.));
     light+=glass*bell((v+.06)*4.)*(.36*bell(b*86.)+.09*bell(b*16.))*reflected;
     float facing=sat(dot(q/r,mouse/max(.001,length(mouse))));
     float edge=lens*smoothstep(.1,.65,length(mouse))*bell((length(mouse)-1.)*.96);
     light+=edge*pow(facing,8.)*rimTone*(.58*bell((rim-.02)*7.)+1.14*bell((rim-.04)*78.));
   }
   light=mix(light,receiving,smoothstep(.02,.98,listening));
 }
 // A gentle exposure roll-off leaves a quiet area for live captions.
 float edgeText=1.-smoothstep(.19,.54,abs(screen.x-.5));
 edgeText=mix(edgeText,.68+.32*edgeText,1.-smoothstep(.68,1.23,size.x/size.y));
 float shade=mix(1.,.13+.87*smoothstep(.28+.16*depth,.52+.12*compact,screen.y),edgeText);
 shade=mix(shade,1.-.89*smoothstep(.34,.57,screen.x),split);
 vec3 rgb=pow(1.-exp(-max(vec3(0.),light)*1.27),vec3(.697));
 float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
 float corners = smoothstep(.72,1.,screen.y)*smoothstep(.05,.45,abs(screen.x-.5));
 float dim = mix(.52,1.,field) * (1.-.72*corners);
 color=vec4(rgb*mix(1.,shade,field)*dim+grain*.011,1.);
}`;
export function makeHorizon(canvas, poster = false) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    depth: false,
    antialias: false,
    preserveDrawingBuffer: poster,
  });
  if (!gl) return null;
  const names = [
    "center",
    "size",
    "radius",
    "level",
    "turn",
    "time",
    "speech",
    "listening",
    "thinking",
    "openness",
    "drift",
    "trace[0]",
    "field",
    "compact",
    "orbit",
    "depth",
    "split",
    "flight",
    "lens",
    "speed",
    "pointer",
    "mousePath[0]",
  ];
  const noTrace = new Float32Array(32);
  const origin = new Float32Array(2);
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const checks = [];
  function shader(vertex, fragment) {
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    // Do not synchronize the main thread with each shader compilation.
    // A preview still has a synchronous render path for export.
    let u;
    function uniforms() {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const log = gl
          .getAttachedShaders(p)
          ?.map((s) => gl.getShaderInfoLog(s))
          .join(" ");
        throw Error(log || gl.getProgramInfoLog(p));
      }
      u = Object.fromEntries(
        names.map((key) => [key, gl.getUniformLocation(p, key)]),
      );
    }
    checks.push(() => {
      if (u) return true;
      if (
        parallel &&
        !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)
      )
        return false;
      uniforms();
      return true;
    });
    return (values) => {
      if (!values) {
        gl.deleteProgram(p);
        return;
      }
      if (!u) uniforms();
      gl.useProgram(p);
      for (const key of names) {
        if (!u[key]) continue;
        if (key === "size" || key === "center")
          gl.uniform2fv(u[key], values[key]);
        else if (key === "pointer")
          gl.uniform2fv(u[key], values.pointer || origin);
        else if (key === "mousePath[0]")
          gl.uniform2fv(u[key], values.mousePath);
        else if (key === "trace[0]")
          gl.uniform1fv(u[key], values.trace || noTrace);
        else gl.uniform1f(u[key], values[key] || 0);
      }
    };
  }
  const backdrop = shader(plane, space);
  const fibers = shader(threads, silk);
  const trail = shader(wakeVertex, wakeFragment);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  let seed = 913;
  const vals = new Uint8Array(256 * 256);
  for (let i = 0; i < vals.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    vals[i] = seed >>> 24;
  }
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    256,
    256,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    vals,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  return {
    ready: () => checks.every((check) => check()),
    render(values) {
      gl.viewport(0, 0, ...values.size);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      backdrop(values);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (values.lens > 0.001 && values.speed > 0.03 && values.mousePath) {
        trail(values);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 90);
        gl.disable(gl.BLEND);
      }
      if (values.listening > 0.09) {
        fibers(values);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
        gl.drawArraysInstanced(
          gl.TRIANGLE_STRIP,
          0,
          2 * (strandSteps + 1),
          strandsPerBundle * bundles,
        );
        gl.disable(gl.BLEND);
      }
    },
    dispose() {
      gl.deleteTexture(tex);
      backdrop();
      fibers();
      trail();
    },
  };
}
