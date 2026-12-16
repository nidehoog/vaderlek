(() => {
const panel = document.querySelector('#fractalPanel');
let canvas = document.querySelector('#fractalCanvas');
let gpu, context, active = false;
const palette = [[72,23,105],[61,78,138],[41,123,142],[33,165,133],[101,203,94],[216,226,25]];

function createGPU(surface) {
  let gl;
  try { gl=surface.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false}); }
  catch { return null; }
  if (!gl) return null;
  const sources = [
    [gl.VERTEX_SHADER, `#version 300 es
      void main() {
        vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(p * 2.0 - 1.0, 0, 1);
      }`],
    [gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      precision highp int;
      uniform vec2 center, size, spanXY;
      uniform int limit;
      uniform vec3 colors[6];
      out vec4 pixel;
      void main() {
        // Match the top-down, integer pixel coordinates of the CPU renderer.
        vec2 pos = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - 0.5;
        vec2 c = center + (pos / size - 0.5) * spanXY;
        float x = c.x - 0.25, yy = c.y * c.y, q = x*x + yy;
        pixel = vec4(0,0,0,1);
        if (q*(q+x) < 0.25*yy || dot(c+vec2(1,0),c+vec2(1,0)) < 0.0625) return;
        vec2 z = vec2(0);
        for (int i=1; i<limit; ++i) {
          z = vec2(z.x*z.x-z.y*z.y, 2.0*z.x*z.y) + c;
          float mag = dot(z,z);
          if (mag > 4.0) {
            float n = float(i)+1.0-log2(0.5*log2(mag));
            int band = int(floor(n*0.075));
            if (band >= 0) pixel.rgb = floor(colors[band%6]*(0.48+0.52*min(1.0,n/85.0)))/255.0;
            return;
          }
        }
      }`]
  ];
  const program = gl.createProgram();
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  gl.uniform3fv(gl.getUniformLocation(program,'colors[0]'),palette.flat());
  const loc = Object.fromEntries(['center','size','spanXY','limit'].map(
    name => [name,gl.getUniformLocation(program,name)]));
  return {gl, render(frame) {
    resize(surface,frame.width,frame.height);
    gl.viewport(0,0,frame.width,frame.height);
    gl.uniform2f(loc.center,frame.centerX,frame.centerY);
    gl.uniform2f(loc.size,frame.width,frame.height);
    gl.uniform2f(loc.spanXY,frame.spanX,frame.spanY);
    gl.uniform1i(loc.limit,frame.maxIter);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }};
}

function resize(surface,width,height) {
  if (surface.width !== width) surface.width = width;
  if (surface.height !== height) surface.height = height;
}

// A canvas can only have one context type. Keep both surfaces for shake/reset.
const gpuCanvas = canvas.cloneNode(false);
const cpuCanvas = canvas;
function showSurface(surface) {
  if (surface !== canvas) {
    canvas.replaceWith(surface);
    canvas = surface;
  }
}
gpuCanvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  gpu = null;
});
gpuCanvas.addEventListener('webglcontextrestored', () => { gpu = createGPU(gpuCanvas); });
let worker, neutral, dx, dy, span, centerX, centerY, speed, lastFrame, lastShake, tapTimer;
function resetView() {
  span = 3.2;
  centerX = -0.743643887037151;
  centerY = 0.131825904205330;
  speed = 1;
}
function orient(event) {
  if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
  if(!neutral)neutral = [event.gamma,event.beta];
  const axis = (value,base) => {
    const difference = (value-base+540)%360-180;
    return Math.sign(difference)*Math.min(1,Math.max(0,Math.abs(difference)-2)/25);
  };
  const x = axis(event.gamma,neutral[0]), y = axis(event.beta,neutral[1]);
  const angle = (screen.orientation?.angle ?? window.orientation ?? 0)*Math.PI/180;
  dx = x*Math.cos(angle)+y*Math.sin(angle);
  dy = y*Math.cos(angle)-x*Math.sin(angle);
}
function shake(event) {
  const a = event.acceleration;
  if (a && Math.hypot(a.x,a.y,a.z)>17 && performance.now()-lastShake>900) {
    resetView();
    lastShake = performance.now();
  }
}
function draw() {
  if (!active || document.hidden || !canvas.clientWidth) return;
  const now = performance.now();
  const dt = Math.min(0.2,(now-lastFrame)/1000);
  lastFrame = now;
  const ratio = canvas.clientHeight/canvas.clientWidth;
  centerX += dx*span*dt*0.48;
  centerY += dy*span*ratio*dt*0.48;
  span = Math.max(1e-13,span*Math.exp(-dt*0.12*speed));
  const steering = Math.hypot(dx,dy)>0.03;
  const width = Math.min(workerUnavailable?220:steering?240:820,Math.round(canvas.clientWidth*devicePixelRatio));
  const height = Math.max(1,Math.round(width*ratio));

  const frame = {width,height,yStart:0,yEnd:height,centerX,centerY,spanX:span,spanY:span*ratio,
    maxIter:Math.round((steering?70:170)+12*Math.log2(3.2/span)),palette};
  const pixelSize = Math.min(span/width,frame.spanY/height);
  const safeSpacing = Math.max(1,Math.abs(centerX),Math.abs(centerY))*2**-20;
  if (gpu && pixelSize > safeSpacing) {
    showSurface(gpuCanvas);
    gpu.render(frame);
    frameRequest = requestAnimationFrame(draw);
  } else {
    showSurface(cpuCanvas);
    if(!context)context=cpuCanvas.getContext('2d');
    if(!context)return;
    if(!worker && !workerUnavailable)startWorker();
    if(worker)worker.postMessage(frame);
    else drawInSlices(frame);
  }
}
function clamp255(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : v);
}

function renderRegion(d) {
  const width = d.width;
  const height = d.height;
  const yStart = d.yStart;
  const yEnd = d.yEnd;
  const centerX = d.centerX;
  const centerY = d.centerY;
  const spanX = d.spanX;
  const spanY = d.spanY;
  const maxIter = d.maxIter;
  const token = d.token;
  const palette = d.palette;

  const rowCount = yEnd - yStart;
  const pixels = new Uint8ClampedArray(width * rowCount * 4);

  let p = 0;
  for (let py = yStart; py < yEnd; py++) {
    const cy = centerY + (py / height - 0.5) * spanY;

    for (let px = 0; px < width; px++) {
      const cx = centerX + (px / width - 0.5) * spanX;

      let zx = 0.0;
      let zy = 0.0;
      let zx2 = 0.0;
      let zy2 = 0.0;
      let iter = 0;

      while (zx2 + zy2 <= 4.0 && iter < maxIter) {
        zy = 2.0 * zx * zy + cy;
        zx = zx2 - zy2 + cx;
        zx2 = zx * zx;
        zy2 = zy * zy;
        iter++;
      }

      let r = 0;
      let g = 0;
      let b = 0;

      if (iter < maxIter) {
        const mag2 = zx2 + zy2;
        const logZn = Math.log(mag2) * 0.5;
        const nu = Math.log(Math.max(logZn / Math.log(2), 1e-12)) / Math.log(2);
        const smooth = iter + 1 - nu;

        // Endast sex huvudsakliga färger används per tema.
        const band = Math.floor(smooth * 0.075);
        const color = palette[band % palette.length];

        // Mild ljusvariation ger djup utan att lägga till fler kulörer.
        const brightness = 0.48 + 0.52 * Math.min(1, smooth / 85);

        r = clamp255(color[0] * brightness);
        g = clamp255(color[1] * brightness);
        b = clamp255(color[2] * brightness);
      }

      pixels[p++] = r | 0;
      pixels[p++] = g | 0;
      pixels[p++] = b | 0;
      pixels[p++] = 255;
    }
  }

  return {width,height,yStart,buffer:pixels.buffer};
}

let workerUnavailable=false;
function present(data){
  if(!active)return;
  resize(cpuCanvas,data.width,data.height);
  const bytes=new Uint8ClampedArray(data.buffer);
  const image=new ImageData(bytes,data.width,bytes.length/(4*data.width));
  context.putImageData(image,0,data.yStart);
}
function startWorker(){
  let url;
  try{
    const code=[clamp255.toString(),renderRegion.toString(),
      'self.onmessage=e=>{const result=renderRegion(e.data);self.postMessage(result,[result.buffer])}'].join('\n');
    url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    const task=new Worker(url);
    worker=task;
    task.onmessage=({data})=>{
      if(!active || task!==worker)return;
      present(data);
      frameRequest=requestAnimationFrame(draw);
    };
    task.onerror=event=>{
      event.preventDefault();
      if(task!==worker)return;
      task.terminate();
      worker=null;
      workerUnavailable=true;
      if(active)frameRequest=requestAnimationFrame(draw);
    };
  }catch{
    workerUnavailable=true;
  }finally{
    if(url)URL.revokeObjectURL(url);
  }
}
// Small time slices keep touches responsive when the browser disallows workers.
function drawInSlices(frame){
  let y=0;
  function slice(){
    if(!active||document.hidden)return;
    const deadline=performance.now()+5;
    do{
      const end=Math.min(frame.height,y+6);
      present(renderRegion({...frame,yStart:y,yEnd:end}));
      y=end;
    }while(y<frame.height && performance.now()<deadline);
    frameRequest=requestAnimationFrame(y<frame.height?slice:draw);
  }
  slice();
}
let frameRequest;
function closeFractal() {
  active = false;
  worker?.terminate();
  worker = null;
  cancelAnimationFrame(frameRequest);
  clearTimeout(tapTimer);
  tapTimer = null;
  window.removeEventListener('deviceorientation',orient);
  window.removeEventListener('devicemotion',shake);
  panel.hidden = true;
  panel.classList.remove('expanded');
  document.querySelector('[aria-controls=fractalPanel]')?.setAttribute('aria-expanded','false');
}
window.toggleFractal = function toggleFractal(egg) {
  if (!panel.hidden) return closeFractal();
  for (const api of [window.DeviceOrientationEvent,window.DeviceMotionEvent]) {
    if(api?.requestPermission){try{api.requestPermission().catch(()=>{})}catch{}}
  }
  neutral = null;
  dx = dy = 0;
  lastShake = -Infinity;
  lastFrame = performance.now();
  resetView();
  panel.hidden = false;
  egg.setAttribute('aria-expanded','true');
  panel.scrollIntoView({block:'center'});
  window.addEventListener('deviceorientation',orient);
  window.addEventListener('devicemotion',shake);
  active = true;
  if (gpu === undefined) gpu = createGPU(gpuCanvas);
  draw();
};
panel.addEventListener('click', event => {
  if (event.target !== canvas) return;
  if (tapTimer) {
    clearTimeout(tapTimer);
    tapTimer = null;
    if (document.fullscreenElement === panel) document.exitFullscreen();
    else if (panel.classList.contains('expanded')) panel.classList.remove('expanded');
    else if (panel.requestFullscreen) panel.requestFullscreen().catch(()=>panel.classList.add('expanded'));
    else panel.classList.add('expanded');
  } else tapTimer = setTimeout(()=>{speed = speed%5+1; tapTimer = null;},320);
});
document.querySelector('#viewMode').addEventListener('change',closeFractal);
document.addEventListener('visibilitychange',()=>{
  if (document.hidden && active) closeFractal();
});
})();
