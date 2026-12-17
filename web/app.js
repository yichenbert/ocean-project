import {stories} from './stories.js'
import * as T from './three.js'
const $=id=>document.getElementById(id), stage=$('stage')
function icon(el,name){el.style.setProperty('--icon','url(icons/'+name+'.svg)')}
document.querySelectorAll('i').forEach(i=>icon(i,i.dataset.i))
const routes=[
 ['黑潮',139,32,'暖流，沿台湾和日本东侧向东北流动。'],
 ['亲潮',155,45,'寒流，从白令海一带沿千岛群岛向西南流动。'],
 ['北太平洋暖流',179,39,'向东横穿北太平洋，将热量输往北美沿岸。'],
 ['北赤道暖流',155,14,'受信风推动，在低纬海域由东向西流动。'],
 ['南赤道暖流',176,-13,'主要向西流动，向西太平洋输送暖水。'],
 ['东澳大利亚暖流',154,-30,'沿澳大利亚东岸向南输送热带暖水。'],
 ['加利福尼亚寒流',-125,32,'沿北美西岸向南流动。'],
 ['秘鲁寒流',-78,-20,'沿南美西岸向北流动，伴随沿岸上升流。'],
 ['墨西哥湾流',-73,36,'暖流，沿北美东岸向东北进入大西洋。'],
 ['北大西洋暖流',-30,50,'向东北输送热量，影响欧洲西北部气候。'],
 ['巴西暖流',-40,-24,'沿南美东岸向南流动。'],
 ['本格拉寒流',12,-24,'沿非洲西南岸向北流动。'],
 ['厄加勒斯暖流',32,-32,'沿非洲东南岸向西南流动。'],
 ['西澳大利亚寒流',109,-26,'在澳大利亚西部外海向北流动。'],
 ['南极绕极流',158,-55,'受西风推动，自西向东环绕南极洲。']
]
const meta=await fetch('meta.json').then(r=>r.json())
$('source').href=meta.url
$('method').textContent='原始网格按 0.25° × 0.25° 分区取有效值平均。读数与动画共用这一网格，沿岸和高纬地区存在简化。'
document.querySelector('time').textContent=meta.time
const [data,land]=await Promise.all([fetch(meta.file).then(r=>r.arrayBuffer()).then(b=>new Int16Array(b)),new T.TextureLoader().loadAsync('land.png')])
const W=1440,H=720, rad=Math.PI/180, clamp=T.MathUtils.clamp
const palettes=[['2157be','168cfc','1bdfee','50f2b4','ffda60','ff694d'],['384abc','259def','2de4cd','efe879','ff903e','e03248']]
const colors=palettes.map(list=>list.map(h=>new T.Color('#'+h).convertLinearToSRGB()))
function color(layer,t){
 const p=colors[layer],a=clamp(t,0,.99999)*5,b=Math.floor(a)
 return p[b].clone().lerp(p[b+1],a-b)
}
const pixels=new Uint8Array(W*H*4), wet=[]
function lengthAt(i){return Math.hypot(data[i],data[i+1])/1000}
for(let j=0;j<W*H;j++){
 const i=j*3
 if(data[i]===-32768||data[i+1]===-32768) continue
 wet.push(j)
 const speed=lengthAt(i)
 pixels.set([Math.min(255,speed*170),clamp((data[i+2]+200)*255/3400,0,255),255,255],j*4)
}
const field=new T.DataTexture(pixels,W,H)
field.flipY=true
field.magFilter=field.minFilter=T.LinearFilter
field.needsUpdate=true
const trails=document.createElement('canvas')
trails.width=W*2;trails.height=H*2
const ctx=trails.getContext('2d',{willReadFrequently:true}), ink=new T.CanvasTexture(trails)
ink.generateMipmaps=false;ink.minFilter=T.LinearFilter
const particles=Array.from({length:29000},()=>({age:0}))
const pens=Array.from({length:32},(_,i)=>'#'+color(0,i/31).lerp(new T.Color(1,1,1),.22).getHexString(T.LinearSRGBColorSpace))
function advance(){
 ctx.globalCompositeOperation='destination-out'
 ctx.fillStyle='rgba(0,0,0,.105)'
 ctx.fillRect(0,0,trails.width,trails.height)
 ctx.globalCompositeOperation='source-over'
 const lines=pens.map(()=>new Path2D())
 for(const p of particles){
   if(p.age--<=0){
     const j=wet[Math.floor(Math.random()*wet.length)]
     p.x=j%W+Math.random();p.y=Math.floor(j/W)+Math.random();p.age=15+Math.random()*55
   }
   const i=3*(Math.floor(p.y)*W+Math.floor(p.x))
   if(data[i]===-32768||data[i+1]===-32768){p.age=0;continue}
   const s=lengthAt(i),f=.00082/Math.sqrt(.025+s)
   const x=p.x+data[i]*f/Math.max(.35,Math.sin(p.y*Math.PI/H)),y=p.y-data[i+1]*f
   const line=lines[Math.min(31,Math.floor(s*21))]
   line.moveTo(p.x*2,p.y*2);line.lineTo(x*2,y*2)
   p.x=(x+W)%W;p.y=y
   if(y<0||y>=H)p.age=0
 }
 ctx.lineCap='round'
 lines.forEach((line,i)=>{ctx.strokeStyle=pens[i];ctx.lineWidth=1.35+i*.038;ctx.stroke(line)})
 ink.needsUpdate=true
}
// Approximate paths in degrees. Keep longitudes continuous across the date line.
const paths={
 '黑潮':[[122,19],[122.5,25],[126,28],[129,30],[132,31],[136,32],[139,32],[142,35],[147,35],[154,36]],
 '亲潮':[[166,53],[160,49],[155,45],[149,42],[144,40],[143,37]],
 '北太平洋暖流':[[149,36],[163,37],[179,39],[195,41],[211,43],[226,45]],
 '北赤道暖流':[[253,13],[230,14],[205,13],[179,14],[155,14],[137,13],[126,13]],
 '南赤道暖流':[[268,-6],[245,-7],[220,-9],[195,-11],[176,-13],[160,-15],[149,-17]],
 '东澳大利亚暖流':[[149,-17],[153,-23],[154,-30],[152,-35],[154,-38]],
 '加利福尼亚寒流':[[-128,47],[-126,40],[-125,35],[-123,32],[-118,27],[-112,22]],
 '秘鲁寒流':[[-76,-43],[-74,-34],[-73,-23],[-76,-16],[-81,-9],[-83,-5],[-90,-4]],
 '墨西哥湾流':[[-82,24],[-79.5,25],[-79.5,29],[-77,33],[-75,35],[-73,36],[-69,38],[-60,39],[-51,42]],
 '北大西洋暖流':[[-51,42],[-44,46],[-30,50],[-20,54],[-12,59],[-6,63]],
 '巴西暖流':[[-35,-10],[-38,-18],[-40,-24],[-46,-29],[-51,-35],[-52,-39]],
 '本格拉寒流':[[16,-35],[14,-30],[12,-24],[10,-18],[6,-15],[0,-13]],
 '厄加勒斯暖流':[[36,-24],[34,-29],[32,-32],[28,-35],[21,-38],[19,-40],[26,-41]],
 '西澳大利亚寒流':[[113,-36],[110,-31],[109,-26],[110,-21],[106,-16]],
 '南极绕极流':[[-180,-56],[-135,-57],[-90,-58],[-65,-58],[-45,-53],[-10,-49],[40,-47],[80,-51],[120,-53],[158,-55],[180,-56]]
}
const highlight=document.createElement('canvas')
highlight.width=W;highlight.height=H
const brush=highlight.getContext('2d'),band=new T.CanvasTexture(highlight)
band.wrapS=T.RepeatWrapping
function focusRoute(route){
 uniforms.focused.value=!!route
 if(!route)return
 const points=paths[route[0]]
 brush.fillStyle='black'
 brush.fillRect(0,0,W,H)
 brush.lineJoin=brush.lineCap='round'
 brush.beginPath()
 for(const offset of [-W,0,W]){
  points.forEach(([x,y],i)=>{
   const u=(x+180)*W/360+offset,v=(90-y)*H/180
   if(i===0)brush.moveTo(u,v)
   else brush.lineTo(u,v)
  })
 }
 // Red controls brightness, green marks the outline.
 const width=['黑潮','墨西哥湾流','厄加勒斯暖流','东澳大利亚暖流'].includes(route[0])?22:34
 for(const [size,color] of [[width+10,'#440000'],[width+3,'#aaff00'],[width,'#ff0000']]){
  brush.lineWidth=size;brush.strokeStyle=color;brush.stroke()
 }
 band.needsUpdate=true
}
const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
renderer.setPixelRatio(Math.min(2,devicePixelRatio))
const canvas=renderer.domElement
stage.append(canvas)
canvas.addEventListener('webglcontextrestored',()=>{dirty=true;ink.needsUpdate=true})
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,20)
camera.position.z=5
const vertexShader=`varying vec2 tex; varying vec3 n;
void main(){tex=uv;n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
const uniforms={band:{value:band},focused:{value:false},land:{value:land},field:{value:field},ink:{value:ink},heat:{value:false},palette:{value:colors[0]}}
const globe=new T.Mesh(new T.SphereGeometry(1,192,128),new T.ShaderMaterial({uniforms,vertexShader,fragmentShader:`
varying vec2 tex; varying vec3 n;
uniform sampler2D land,field,ink,band;
uniform bool heat,focused;
uniform vec3 palette[6];
void main(){
 vec3 l=texture2D(land,tex).rgb;
 vec3 v=texture2D(field,tex).rgb;
 float t=clamp((heat?v.g:v.r)*5.,0.,4.999);
 vec3 c=mix(palette[int(t)],palette[int(t)+1],fract(t));
 vec4 p=texture2D(ink,tex);
 vec3 ocean=vec3(.018,.083,.19)+c*(heat?.70:.24+.32*v.r)*v.b;
 ocean+=p.a*(heat?vec3(.66):p.rgb*1.34);
 if(focused){
  vec2 mark=texture2D(band,tex).rg;
  ocean*=mix(heat?.57:.44,heat?1.:1.32,mark.r);
  ocean+=vec3(.01,.09,.12)*mark.r*(heat?0.:1.);
  ocean=mix(ocean,vec3(.48,1.,1.),mark.g*.92);
 }
 vec3 rock=vec3(.17,.246,.32)+(l.g-.81)*.68;
 vec3 col=mix(ocean,rock,l.r);
 float edge=abs(l.r-texture2D(land,tex+vec2(.00045,.0008)).r);
 col+=edge*vec3(.17,.28,.32);
 vec2 coord=tex*vec2(24.,12.);
 vec2 g=abs(fract(coord-.5)-.5)/max(fwidth(coord),vec2(.0001));
 col+=vec3(.06,.10,.13)*(1.-smoothstep(.0,.8,min(g.x,g.y)));
 float rim=1.-max(0.,normalize(n).z);
 col*=1.-.36*rim;
 col+=vec3(.06,.35,.66)*pow(rim,4.)+vec3(.4,.68,.83)*pow(rim,22.);
 gl_FragColor=vec4(col,1.);
}`}))
scene.add(globe)
const halo=new T.Mesh(new T.PlaneGeometry(2.6,2.6),new T.ShaderMaterial({transparent:true,vertexShader,fragmentShader:`
varying vec2 tex;
void main(){float d=max(0.,length(tex-.5)*2.6-1.);
gl_FragColor=vec4(.1,.54,1.,.42*exp(-d*50.)+.14*exp(-d*12.));}`}))
halo.position.z=-1.2;scene.add(halo)
const stars=[]
for(let i=0;i<2500;i++)stars.push(Math.random()*12-6,Math.random()*10-5,-2)
scene.add(new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(stars,3)),new T.PointsMaterial({size:1.4,transparent:true,opacity:.36,color:0xb0dbff})))
let lon=146,lat=15,zoom=1,width,height,radius,cy,dx=0,dy=0,drag=null,pointer=null,playing=true,dirty=true
const mobile=matchMedia('(max-width:870px)')
function resize(){
 width=stage.clientWidth;height=stage.clientHeight
 cy=mobile.matches?height/2:(height-96)/2
 radius=Math.min(width*.46,cy-30)*zoom
 Object.assign(camera,{left:-width/2/radius,right:width/2/radius,top:cy/radius,bottom:(cy-height)/radius})
 camera.updateProjectionMatrix()
 renderer.setSize(width,height)
 dirty=true
}
new ResizeObserver(resize).observe(stage)
resize()
let manualZoom=false
function setZoom(value){manualZoom=true;zoom=clamp(value,.68,2.6);resize()}
$('inside').onclick=()=>setZoom(zoom*1.18)
$('out').onclick=()=>setZoom(zoom/1.18)
canvas.onwheel=e=>{e.preventDefault();setZoom(zoom*Math.exp(-e.deltaY*.0015))}
const select=$('currents')
const tags=routes.map(([name,x,y],i)=>{
 select.add(new Option(name))
 const el=document.createElement('button')
 el.className='tag';el.textContent=name
 el.onpointermove=position
 el.onclick=()=>{select.selectedIndex=i+1;select.onchange()}
 stage.append(el)
 return {el,pos:new T.Vector3().setFromSphericalCoords(1,(90-y)*rad,(90+x)*rad)}
})
const story=$('story')
function explain(){
 const [name]=routes[select.selectedIndex-1]
 const [question,body,task,target]=stories[name]
 $('currentName').textContent=name
 $('question').textContent=question
 $('explanation').textContent=body
 $('observation').textContent=task
 $('observe').textContent='在地图上看'+$(target).textContent
 $('observe').onclick=()=>{
  story.close()
  layer(target==='heat')
  stage.scrollIntoView({block:'nearest'})
 }
 story.showModal()
 story.scrollTop=0
}
$('dismiss').onclick=()=>story.close()
function openStory(name){
 const index=routes.findIndex(route=>route[0]===name)
 if(index<0)return
 select.selectedIndex=index+1
 select.onchange()
}
$('reopen').onclick=()=>{
 if(select.selectedIndex)explain()
 else openStory('黑潮')
}
select.onchange=()=>{
 const route=routes[select.selectedIndex-1]
 focusRoute(route)
 stage.classList.toggle("focused",!!route)
 if(route){lon=route[1];lat=route[2]}
 dx=dy=0;pointer=null
 $('desc').textContent=route?route[3]+' 高亮带为大致路径示意。':''
 tags.forEach(({el},i)=>el.classList.toggle('selected',select.selectedIndex===i+1))
 if(route&&!manualZoom){zoom=1.25;resize()}
 if(route)explain()
 dirty=true
}
$('reset').onclick=()=>{
 lon=146;lat=15;zoom=1;manualZoom=false;pin(null)
 select.selectedIndex=0;select.onchange();resize()
}
$('names').onchange=()=>dirty=true
function updateTags(){
 const placed=[]
 const ordered=tags.slice().sort((a,b)=>Number(b.el.matches('.selected'))-Number(a.el.matches('.selected')))
 for(const {el,pos} of ordered){
  const v=pos.clone().applyQuaternion(globe.quaternion)
  const x=width/2+v.x*radius,y=cy-v.y*radius-(el.matches('.selected')?radius*.12+15:0),w=el.textContent.length*(mobile.matches?11:13)+30
  el.hidden=!$('names').checked||v.z<.37||x<8||x+w>width||y<20||y>cy*2-15||placed.some(([a,b,c])=>Math.abs(y-b)<36&&a<x+w&&x<a+c)
  if(!el.hidden){el.style.left=x+'px';el.style.top=y+'px';placed.push([x,y,w])}
 }
}
function layer(h){
 uniforms.heat.value=h;uniforms.palette.value=colors[+h]
 $('flow').classList.toggle('active',!h);$('heat').classList.toggle('active',h)
 $('metric').textContent=h?'温度':'流速';$('unit').textContent=h?'°C':'m/s'
 $('bar').style.background='linear-gradient(90deg,#'+palettes[+h].join(',#')+')'
 $('ticks').innerHTML=(h?[-2,4.8,11.6,18.4,25.2,32]:[0,.3,.6,.9,1.2,1.5]).map(n=>'<span>'+n+'</span>').join('')
 dirty=true
}
layer(false)
$('flow').onclick=()=>layer(false)
$('heat').onclick=()=>layer(true)
$('toggle').onclick=()=>{
 playing=!playing;icon($('toggle').firstChild,playing?'pause':'play')
 $('toggle').title=playing?'暂停动画':'播放动画'
}
$('rate').oninput=()=>{const n=+$('rate').value;$('factor').value=n.toFixed(n*2%1?2:1)+'×'}
const mask=document.createElement('canvas')
mask.width=4096;mask.height=2048
const mc=mask.getContext('2d')
mc.drawImage(land.image,0,0)
const coast=mc.getImageData(0,0,4096,2048).data
const ray=new T.Raycaster()
let previous=''
function show(html){if(previous!==html){$('readout').innerHTML=html;previous=html}}
let pinned=null,moved=false
const marker=$('marker')
function sample(){
 if(!pointer)return null
 ray.setFromCamera(pointer,camera)
 const hit=ray.intersectObject(globe)[0]
 if(!hit)return null
 const u=hit.uv.x%1,v=clamp(1-hit.uv.y,0,.999999)
 const x=u*360-180,y=90-v*180
 const i=3*(Math.floor(v*H)*W+Math.floor(u*W))
 const valid=pixels[i/3*4+2]&&coast[4*(Math.floor(v*2048)*4096+Math.floor(u*4096))]<=128
 return {x,y,i,valid}
}
function pin(point){
 pinned=point
 $('unpin').hidden=!point
 $('locationTitle').textContent=point?'位置已固定':'位置读数'
 dirty=true
}
$('unpin').onclick=()=>{pointer=null;pin(null)}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&pinned)$('unpin').click()
})
function updateMarker(){
 marker.hidden=true
 if(!pinned)return
 const {x,y,i,valid}=pinned
 const normal=new T.Vector3().setFromSphericalCoords(1,(90-y)*rad,(90+x)*rad)
 const pos=normal.clone().applyQuaternion(globe.quaternion)
 if(pos.z<=0)return
 marker.hidden=false
 marker.style.left=width/2+pos.x*radius+'px'
 marker.style.top=cy-pos.y*radius+'px'
 // Rotate the local east/north velocity into the orthographic view.
 const east=new T.Vector3(-Math.sin(x*rad),0,-Math.cos(x*rad))
 const north=new T.Vector3().crossVectors(normal,east)
 const flow=east.multiplyScalar(data[i]).addScaledVector(north,data[i+1]).applyQuaternion(globe.quaternion)
 marker.style.transform='rotate('+Math.atan2(-flow.y,flow.x)+'rad)'
 $('direction').style.display=valid&&Math.hypot(flow.x,flow.y)>.0001?'':'none'
}
function read(){
 if(drag&&!pinned)return
 const point=pinned||sample()
 if(point){
   const {x,y,i,valid}=point
   const coords='<div>'+Math.abs(x).toFixed(2)+'°'+(x<0?'W':'E')+'　'+Math.abs(y).toFixed(2)+'°'+(y<0?'S':'N')+'</div>'
   if(!valid)return show(coords+'陆地或无有效海流数据')
   const angle=(Math.atan2(data[i],data[i+1])/rad+360)%360
   const dir=lengthAt(i)?'向'+['北','东北','东','东南','南','西南','西','西北'][Math.round(angle/45)%8]+' '+Math.round(angle)%360+'°':'静止'
   show(coords+'<div>'+lengthAt(i).toFixed(2)+' m/s　'+dir+'</div><div>U '+(data[i]/1000).toFixed(3)+'　V '+(data[i+1]/1000).toFixed(3)+' m/s</div>海温 '+(data[i+2]===-32768?'缺测':(data[i+2]/100).toFixed(1)+' °C'))
   return
 }
 show('<i style="--icon:url(icons/map-pin.svg)"></i>'+(mobile.matches?'轻触地球固定读数':'悬停查看，点击固定读数'))
}
function position(e){
 const bounds=canvas.getBoundingClientRect()
 pointer=new T.Vector2((e.clientX-bounds.left)/width*2-1,1-(e.clientY-bounds.top)/height*2)
 dirty=true
}
canvas.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary)return
 canvas.setPointerCapture(e.pointerId);drag=e;moved=false;dx=dy=0
}
canvas.onpointermove=e=>{
 if(!e.isPrimary)return
 if(drag){
  if(!moved&&Math.hypot(e.clientX-drag.clientX,e.clientY-drag.clientY)<5)return
  moved=true
  dx=(drag.clientX-e.clientX)*64/radius
  dy=(e.clientY-drag.clientY)*64/radius
  lon+=dx;lat=clamp(lat+dy,-89,89);drag=e
 }
 position(e)
}
canvas.onpointerup=e=>{
 if(!e.isPrimary)return
 if(!drag)return
 position(e)
 if(!moved&&Math.hypot(e.clientX-drag.clientX,e.clientY-drag.clientY)<5)pin(sample())
 if(e.timeStamp-drag.timeStamp>80)dx=dy=0
 drag=null
}
canvas.onpointercancel=()=>{drag=pointer=null;dirty=true}
stage.onpointerleave=e=>{if(e.pointerType==='mouse'){pointer=null;dirty=true}}
for(let i=0;i<9;i++)advance()
$('loading').remove()
let last=0
function frame(now){
 requestAnimationFrame(frame)
 if(!drag&&Math.abs(dx)+Math.abs(dy)>.01){
  dx*=.87;dy*=.87;lon+=dx;lat=clamp(lat+dy,-89,89);dirty=true
 }
 const step=playing&&now-last>=33/+$('rate').value
 if(!dirty&&!step)return
 if(step){advance();last=now}
 if(dirty)globe.rotation.set(lat*rad,-(90+lon)*rad,0,'XYZ')
 renderer.render(scene,camera)
 if(dirty){updateTags();updateMarker();read();dirty=false}
}
$('reopen').disabled=false
openStory(new URLSearchParams(location.search).get('story'))
frame(0)
