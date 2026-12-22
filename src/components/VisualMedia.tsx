import { useMemo } from 'react'
import { Text, View } from 'react-native'
import Svg, { Path, Text as Label } from 'react-native-svg'
import { WebView } from 'react-native-webview'
import { geometry } from '../lib/sceneGeometry'
import type { Drawing, Scene } from '../lib/visualization'

// Only locally computed numbers enter this offline renderer. No model strings or bridge.
function scenePage(scene: Scene) {
    const vertices=geometry(scene)
    return {html:`<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline'">
<style>body{margin:0}#floor{position:absolute;height:15%;border-radius:50%;background:radial-gradient(ellipse,#0008,transparent 70%);filter:blur(5px)}
canvas{position:relative;display:block;background:radial-gradient(ellipse at 45% 38%,#96a9be17,transparent 72%);width:100vw;height:100vh;touch-action:none}</style>
<div id="floor"></div><canvas></canvas><script>
const canvas=document.querySelector('canvas'), gl=canvas.getContext('webgl',{antialias:true,preserveDrawingBuffer:true});
const program=gl.createProgram();
function shader(type,code){
 const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);gl.attachShader(program,s)
}
shader(gl.VERTEX_SHADER,\`
attribute vec3 pos,normal,tint;
uniform vec3 right,up,eye;
uniform vec2 scale,center;
varying vec3 shade;
void main(){
 vec3 p=vec3(dot(pos,right),dot(pos,up),dot(pos,eye));
 vec3 n=vec3(dot(normal,right),dot(normal,up),dot(normal,eye));
 if(n.z<0.) n=-n;
 float key=max(0.,dot(n,normalize(vec3(-.55,.78,.55))));
 float fill=max(0.,dot(n,normalize(vec3(.7,.25,.4))));
 float rim=pow(1.-clamp(n.z,0.,1.),3.)*max(0.,n.y+.45);
 float gloss=pow(max(0.,dot(n,normalize(vec3(-.36,.48,1.)))),28.);
 shade=tint*(.45+.58*key+.22*fill)+vec3(.58,.76,1.)*rim*.26+vec3(1.,.97,.9)*gloss*.28;
 gl_Position=vec4((p.xy-center)*scale,-p.z*.9,1.);
}\`);
shader(gl.FRAGMENT_SHADER,'precision mediump float; varying vec3 shade; void main(){gl_FragColor=vec4(shade,1.);}');
gl.linkProgram(program);gl.useProgram(program);gl.enable(gl.DEPTH_TEST);
const data=new Float32Array(${JSON.stringify(vertices)});
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
['pos','normal','tint'].forEach((name,i)=>{
 const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,36,i*12)
});
let yaw=Math.atan2(4,7),pitch=Math.atan2(3,Math.sqrt(65)),drag;
function draw(){
 const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(pitch),b=Math.sin(pitch);
 const loc=name=>gl.getUniformLocation(program,name);
 gl.uniform3f(loc('right'),c,0,-s);gl.uniform3f(loc('up'),-s*b,a,-c*b);gl.uniform3f(loc('eye'),s*a,b,c*a);
 let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
 for(let i=0;i<data.length;i+=9){
   const x=c*data[i]-s*data[i+2],y=a*data[i+1]-b*(s*data[i]+c*data[i+2]);
   left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);
 }
 const r=Math.min(1.78*canvas.width/Math.max(.001,right-left),1.65*canvas.height/Math.max(.001,top-bottom));
 gl.uniform2f(loc('center'),(left+right)/2,(bottom+top)/2);
 const shadow=document.getElementById('floor'),w=(right-left)*r/4;
 shadow.style.cssText='width:'+w+'px;left:'+((innerWidth-w)/2)+'px;top:'+(42+(top-bottom)*r*25/canvas.height)+'%';
 gl.uniform2f(loc('scale'),r/canvas.width,r/canvas.height);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,data.length/9)
}
onresize=()=>{canvas.width=innerWidth*2;canvas.height=innerHeight*2;gl.viewport(0,0,canvas.width,canvas.height);draw()};
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=e};
canvas.onpointermove=e=>{if(!drag)return;yaw-=(e.clientX-drag.clientX)*.014;
 pitch=Math.max(-1.56,Math.min(1.56,pitch+(e.clientY-drag.clientY)*.014));drag=e;draw()};
canvas.onlostpointercapture=()=>drag=null;
onresize();
</script>`}
}

export function VisualMedia({section,color}: {section: Scene|Drawing; color: string}) {
    const source=useMemo(()=>section.type==='scene3d'?scenePage(section):undefined,[section])
    return <View style={{gap:6}}>
        {!!section.title && <Text style={{color,fontWeight:'600'}}>{section.title}</Text>}
        {section.type==='drawing'? <View style={{aspectRatio:section.width/section.height,width:'100%'}}>
            <Svg width='100%' height='100%' viewBox={`0 0 ${section.width} ${section.height}`}>
                {section.elements.map((e,i)=>e.type==='path'?
                    <Path key={i} d={e.commands.map(c=>c.join(' ')).join(' ')} strokeLinecap='round' strokeLinejoin='round'
                        stroke={e.stroke} strokeWidth={e.strokeWidth??2} fill={e.fill??'none'} />:
                    <Label key={i} x={e.x} y={e.y+(e.size??16)*.85} fontSize={e.size??16} fill={e.fill??color}>{e.text}</Label>)}
            </Svg>
        </View>:<View style={{height:260}}>
            <WebView source={source} style={{backgroundColor:'transparent'}} scrollEnabled={false}
                originWhitelist={['about:blank']} onShouldStartLoadWithRequest={r=>r.url==='about:blank'}
                allowFileAccess={false} incognito accessibilityLabel='3D model, drag to rotate' />
        </View>}
    </View>
}
