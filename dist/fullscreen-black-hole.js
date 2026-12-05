const vertexSource = `
attribute vec2 position;

void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const fragmentSource = `
precision highp float;

uniform vec2 resolution;
uniform vec3 camera;
uniform float time;

const vec3 ember = vec3(1.0, 0.39, 0.12);
const vec3 ivory = vec3(1.0, 0.83, 0.73);

float hash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * 0.1031);
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float band(float distance, float width) {
  float d = distance / width;
  return exp(-d * d);
}

// Sample along the orbit, with the inner gas moving faster and slowly spiralling inward.
float gas(float radius, float angle, float detail) {
  float phase = angle - time * 0.58 / pow(max(radius, 1.0), 1.5);
  phase += 1.6 * log(max(radius, 0.7));
  vec2 orbit = vec2(cos(phase), sin(phase));
  float eddy = noise(orbit * 15.0 + vec2(radius * 11.0, -radius * 4.0));
  float lanes = radius + time * 0.026 + (eddy - 0.5) * 0.05;
  float large = noise(orbit * 8.0 + vec2(lanes * 17.0, lanes * 5.0));
  float fine = noise(orbit * 33.0 + vec2(lanes * detail, lanes * 41.0));
  float filaments = noise(orbit * 61.0 + vec2(lanes * 237.0, lanes * 73.0));
  return large * 0.52 + fine * 0.33 + filaments * 0.15;
}

float stars(vec2 p) {
  vec2 cell = floor(p);
  float seed = hash(cell);
  vec2 point = fract(p) - vec2(hash(cell + 17.0), hash(cell - 12.0)) * 0.64 - 0.18;
  return (1.0 - smoothstep(0.0, 0.09, length(point))) * step(0.986, seed) * (0.32 + seed * 0.3);
}

void main() {
  vec2 p = (gl_FragCoord.xy / resolution - camera.xy) * vec2(resolution.x / resolution.y, 1.0) / camera.z;
  // Rotate the disk so its right edge rises, while the central shadow stays round.
  vec2 disk = mat2(0.974, -0.226, 0.226, 0.974) * p;
  float radius = length(p);
  float angle = atan(disk.y, disk.x + 0.00001);
  float side = disk.y / max(radius, 0.0001);
  float shadow = smoothstep(0.982, 1.017, radius);
  float approaching = 0.56 + 0.55 * (1.0 - smoothstep(-0.92, 0.72, disk.x / max(radius, 0.0001)));

  vec3 light = vec3(0.002, 0.0022, 0.003);
  light += shadow * vec3(0.08, 0.039, 0.017) * band(radius - 1.13, 1.09);
  light += shadow * (stars(p * 17.0) * 0.08 + stars(p * 31.0 + 29.0) * 0.029) * vec3(1.0, 0.81, 0.72);

  // The far side of the disk bends over and under the shadow. Compress the lower image.
  float bend = pow(abs(side), 0.68) * mix(0.36, 0.62, smoothstep(-0.2, 0.7, side));
  float arc = radius - 1.04 - bend * 0.75;
  float lensedGas = 0.0;
  if (radius > 0.96 && radius < 2.45) {
    lensedGas = gas(1.38 + arc * 1.23, angle, 110.0);
  }
  float dust = 0.24 + 1.42 * lensedGas * lensedGas;
  float arcs = band(arc, 0.147) * dust
             + band(arc + 0.11, 0.11) * 0.50
             + band(arc - 0.15, 0.19) * lensedGas * 0.67;
  float lensReveal = shadow * (0.64 + 0.36 * smoothstep(0.0, 0.70, abs(side)));
  light += lensReveal * approaching * (
    ivory * arcs * 1.48 + ember * band(arc - 0.18, 0.36) * dust * 0.52
  );
  light += lensReveal * approaching * band(arc + 0.061 + 0.05 * lensedGas, 0.018) * ivory * 0.44;
  light += band(radius - 1.008, 0.019) * approaching * ivory * (0.56 + lensedGas * 0.82);
  light += shadow * band(radius - 1.04, 0.125) * ivory * approaching * 0.28;
  light += shadow * band(disk.x + 1.0, 0.73) * band(disk.y - 0.12, 0.36) * ivory * 0.36;

  // Deproject the thin disk. Its near side crosses in front of the shadow.
  float inclination = mix(0.116, 0.199, smoothstep(0.6, 3.6, abs(disk.x)));
  vec2 plane = disk / vec2(1.0, inclination);
  float orbitRadius = length(plane);
  float orbitAngle = atan(plane.y, plane.x + 0.00001);
  float foreground = 1.0 - smoothstep(-0.055, 0.07, disk.y);
  float visible = mix(shadow, 1.0, foreground);
  float diskEdge = smoothstep(1.04, 1.39, orbitRadius);
  float falloff = exp(-0.66 * max(orbitRadius - 1.4, 0.0)) * (1.0 - smoothstep(5.1, 7.6, orbitRadius));
  float diskGas = 0.0;
  if (diskEdge * visible * falloff > 0.007) {
    diskGas = gas(orbitRadius, orbitAngle, 87.0);
  }
  float heat = exp(-0.97 * max(orbitRadius - 1.4, 0.0));
  float lanes = pow(diskGas * 1.22, 3.4);
  float diskLight = visible * diskEdge * falloff * approaching;
  vec3 plasma = mix(ember, ivory, heat * 0.88);
  light *= 1.0 - foreground * diskEdge * falloff * 0.62;
  light += plasma * diskLight * (lanes * 3.25 + heat * 0.26);
  light += ember * approaching * band(disk.y, 0.16 + 0.12 * abs(disk.x))
       * exp(-0.49 * abs(disk.x)) * shadow * 0.11;

  vec3 color = pow(1.0 - exp(-light * 1.38), vec3(0.79));
  color += (hash(gl_FragCoord.xy) - 0.5) * 0.013;
  gl_FragColor = vec4(color, 1.0);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function createRenderer(gl) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (vertex && fragment && program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (!program) return null;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const triangle = gl.createBuffer();
  if (!triangle) {
    gl.deleteProgram(program);
    return null;
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const resolution = gl.getUniformLocation(program, 'resolution');
  const camera = gl.getUniformLocation(program, 'camera');
  const clock = gl.getUniformLocation(program, 'time');

  return {
    resize(width, height, mobile) {
      gl.viewport(0, 0, width, height);
      gl.uniform2f(resolution, width, height);
      const radius = Math.min(mobile ? 0.25 : 0.315, width / height * (mobile ? 0.39 : 0.265));
      gl.uniform3f(camera, mobile ? 0.86 : 0.825, mobile ? 0.665 : 0.64, radius);
    },
    draw(seconds) {
      gl.uniform1f(clock, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      gl.deleteBuffer(triangle);
      gl.deleteProgram(program);
    }
  };
}

export function startFullscreenBlackHole(room) {
  const scene = room.querySelector('.fullscreen-black-hole-scene');
  const canvas = scene.querySelector('canvas');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = window.matchMedia('(max-width: 720px)');
  const gl = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power'
  });
  let renderer = gl && createRenderer(gl);
  let frame = 0;
  let previous = 0;
  let seconds = 0;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
  }

  function tick(now) {
    if (previous) seconds += Math.min((now - previous) / 1000, 0.05);
    previous = now;
    renderer.draw(seconds);
    frame = requestAnimationFrame(tick);
  }

  function refresh() {
    stop();
    const width = room.clientWidth;
    const height = room.clientHeight;
    scene.style.height = `${height}px`;
    if (!renderer || !width || !height || document.hidden) return;
    const pixelBudget = mobile.matches ? 360000 : 900000;
    const scale = Math.min(window.devicePixelRatio || 1, 1.35, Math.sqrt(pixelBudget / (width * height)));
    const pixelWidth = Math.max(1, Math.round(width * scale));
    const pixelHeight = Math.max(1, Math.round(height * scale));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    renderer.resize(pixelWidth, pixelHeight, mobile.matches);
    renderer.draw(seconds);
    canvas.hidden = false;
    if (!reducedMotion.matches) frame = requestAnimationFrame(tick);
  }

  function contextLost(event) {
    event.preventDefault();
    stop();
    renderer = null;
    canvas.hidden = true;
  }

  function contextRestored() {
    renderer = createRenderer(gl);
    refresh();
  }

  const observer = new ResizeObserver(refresh);
  observer.observe(room);
  document.addEventListener('visibilitychange', refresh);
  reducedMotion.addEventListener('change', refresh);
  mobile.addEventListener('change', refresh);
  canvas.addEventListener('webglcontextlost', contextLost);
  canvas.addEventListener('webglcontextrestored', contextRestored);
  refresh();

  return () => {
    stop();
    observer.disconnect();
    document.removeEventListener('visibilitychange', refresh);
    reducedMotion.removeEventListener('change', refresh);
    mobile.removeEventListener('change', refresh);
    canvas.removeEventListener('webglcontextlost', contextLost);
    canvas.removeEventListener('webglcontextrestored', contextRestored);
    renderer?.destroy();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
