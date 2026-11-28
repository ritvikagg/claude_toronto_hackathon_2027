/* Claude Toronto Hackathon 2027 — night cloud deck shared by the orbital drop (earth.js) and the city (scene.js).
   One tileable noise texture, a sheet material for cloud layers, and a screen-filling layer for "inside the cloud",
   so the clouds look the same on both sides of the hand-over from space to the city. */
window.ClaudeClouds = (() => {
  // night clouds: moonlit grey on top, glowing orange underneath from the city lights
  const TOP = 0x5E6478, MID = 0x8A6A60, LOW = 0xB8775A;
  let tex = null;

  function texture(THREE, size = 512) {
    if (tex) return tex;
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
    let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'lighter';
    // three octaves of soft blobs, wrapped at the edges so the texture tiles
    for (const [n, r0, r1, a] of [[70, 0.07, 0.18, 0.2], [260, 0.025, 0.07, 0.17], [900, 0.008, 0.024, 0.14]]) {
      for (let i = 0; i < n; i++) {
        const x = rand() * size, y = rand() * size, r = (r0 + rand() * (r1 - r0)) * size;
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
          const cx = x + dx, cy = y + dy; if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) continue;
          const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r); rg.addColorStop(0, `rgba(255,255,255,${a})`); rg.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = rg; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }
    // stretch the result to the full 0..1 range and store it in alpha
    const im = g.getImageData(0, 0, size, size), d = im.data; let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
    for (let i = 0; i < d.length; i += 4) { const v = (d[i] - lo) / Math.max(1, hi - lo) * 255; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = v; }
    g.globalCompositeOperation = 'copy'; g.putImageData(im, 0, 0);
    tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
    const dispose = tex.dispose.bind(tex); tex.dispose = () => { dispose(); tex = null; };
    return tex;
  }

  // one cloud layer. cover: 0 = scattered puffs .. 1 = solid overcast; tone: 0 = moonlit top .. 1 = warm underside
  function sheetMaterial(THREE, map, o = {}) {
    const top = new THREE.Color(TOP), low = new THREE.Color(LOW);
    return new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, uOp: { value: 1 }, uRep: { value: new THREE.Vector2(...(o.repeat || [4, 4])) }, uOff: { value: new THREE.Vector2(...(o.offset || [0, 0])) }, uCover: { value: o.cover ?? 0.5 }, uFeather: { value: o.feather ? 1 : 0 },
        uLit: { value: top.clone().lerp(low, o.tone ?? 0.5) }, uShade: { value: top.clone().lerp(low, (o.tone ?? 0.5) * 0.6).multiplyScalar(0.45) } },
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float uOp; uniform vec2 uRep; uniform vec2 uOff; uniform float uCover; uniform float uFeather; uniform vec3 uLit; uniform vec3 uShade; varying vec2 vUv;
        void main(){
          vec2 q = vUv * uRep + uOff;
          float d = texture2D(map, q).a * 0.68 + texture2D(map, q * 2.37 + 0.31).a * 0.32;
          float t = 1.0 - uCover;
          float a = smoothstep(t - 0.16, t + 0.22, d);
          float e = mix(1.0, smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x) * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y), uFeather);
          vec3 c = mix(uShade, uLit, smoothstep(0.25, 1.0, d));
          gl_FragColor = vec4(c, a * e * uOp);
        }`
    });
  }

  // screen-filling cloud for the moments you're inside the deck; uZoom grows as you fall so it streams past
  function fogQuad(THREE, map) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, uOp: { value: 0 }, uZoom: { value: 1 }, uAspect: { value: 1 }, uA: { value: new THREE.Color(MID).multiplyScalar(0.55) }, uB: { value: new THREE.Color(LOW).lerp(new THREE.Color(0xD9A48A), 0.3) } },
      transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float uOp; uniform float uZoom; uniform float uAspect; uniform vec3 uA; uniform vec3 uB; varying vec2 vUv;
        void main(){
          vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
          float z1 = fract(uZoom), z2 = fract(uZoom + 0.5);
          // two copies zooming outward, cross-faded, so the cloud keeps rushing past without ever resetting
          float n1 = texture2D(map, q / (1.0 + z1 * 1.5) * 0.9 + 0.17).a, n2 = texture2D(map, q / (1.0 + z2 * 1.5) * 0.9 + 0.63).a;
          float w = abs(z1 - 0.5) * 2.0;
          float n = mix(n1, n2, w) * 0.8 + texture2D(map, q * 2.1 + uZoom * 0.05).a * 0.2;
          float r = length(q);
          vec3 c = mix(uA, uB, smoothstep(0.15, 0.95, n)) * (1.05 - r * 0.35);
          gl_FragColor = vec4(c, uOp);
        }`
    }));
    m.frustumCulled = false; m.renderOrder = 50;
    return m;
  }

  return { texture, sheetMaterial, fogQuad, MID };
})();
