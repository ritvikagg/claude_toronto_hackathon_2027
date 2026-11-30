/* Claude Toronto Hackathon 2027 — drone flight from Harbourfront to U of T (v4, "real Toronto").
   Layout follows Toronto's street grid ("grid north" = up University Ave). Landmark positions come from
   their real coordinates, converted to metres and halved (1 unit ≈ 2 m). Not to scale in places.
   Axes: x = east, z = south (the lake is +z), y = up. University Ave is x = 0, Front St is z ≈ -30. */
(() => {
  THREE.ColorManagement.legacyMode = false;   // treat hex colours as sRGB so the palette isn't washed out
  const canvas = document.getElementById('scene');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ================= renderer / scene / camera ================= */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  // resolution adapts to the device: start at up to 1.5x, then step down (or back up) to hold a smooth frame rate
  const DPR_MAX = Math.min(devicePixelRatio || 1, 1.5);
  const quality = { pr: DPR_MAX, ema: 16, frames: 0, last: 0, ups: 0, locked: /[?&]hq\b/.test(location.search) };
  renderer.setPixelRatio(quality.pr);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;   // re-rendered only while the camera moves (see frame)
  renderer.shadowMap.needsUpdate = true;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xF6D2B8, 600, 4600);
  scene.background = new THREE.Color(0xF6D2B8);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 7000);

  const hemi = new THREE.HemisphereLight(0xFFF1E4, 0x8A6A5A, 0.7);
  const sun = new THREE.DirectionalLight(0xFFD2A8, 1.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -520, right: 520, top: 520, bottom: -520, near: 10, far: 2600 });
  sun.shadow.bias = -0.0006;
  scene.add(hemi, sun, sun.target);

  /* soft sky environment so glass towers and the lake pick up reflections */
  (() => {
    const pm = new THREE.PMREMGenerator(renderer);
    const es = new THREE.Scene();
    es.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.05,0.11,0.19); vec3 hor = vec3(0.28,0.44,0.54); vec3 gnd = vec3(0.30,0.16,0.08); vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.55)) : mix(hor, gnd, pow(-h, 0.35)); gl_FragColor = vec4(c, 1.0); }'
    })));
    scene.environment = pm.fromScene(es, 0, 1, 1000).texture;
  })();

  /* gradient sky dome that follows the time of day */
  const skyU = { uTop: { value: new THREE.Color(0xC9D4E0) }, uHor: { value: new THREE.Color(0xF6D2B8) } };
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(5200, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uTop; uniform vec3 uHor; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); gl_FragColor = linearToOutputTexel(vec4(mix(uHor, uTop, pow(h, 0.6)), 1.0)); }'
  }));
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  /* ================= helpers ================= */
  const rnd = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  const allMats = [];
  const std = (color, extra = {}) => { const m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0.02 }, extra)); m.userData.env = m.metalness > 0.3 ? 0.9 : 0.2; allMats.push(m); return m; };
  const add = (geo, mat, x, y, z, o = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false;
    if (o.rx) m.rotation.x = o.rx;
    if (o.ry) m.rotation.y = o.ry;
    if (o.rz) m.rotation.z = o.rz;
    if (o.scale) m.scale.set(...o.scale);
    (o.parent || scene).add(m);
    return m;
  };
  const box = (w, h, d, mat, x, y0, z, o) => add(new THREE.BoxGeometry(w, h, d), mat, x, y0 + h / 2, z, o);
  const cyl = (rt, rb, h, seg, mat, x, y0, z, o) => add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y0 + h / 2, z, o);
  const flat = (w, d, mat, x, z, y = 0.2, o = {}) => add(new THREE.PlaneGeometry(w, d), mat, x, y, z, Object.assign({ rx: -Math.PI / 2, cast: false }, o));
  const disc = (rx, rz, mat, x, z, y = 0.25, seg = 48) => add(new THREE.CircleGeometry(1, seg), mat, x, y, z, { rx: -Math.PI / 2, cast: false, scale: [rx, rz, 1] });
  // footprint polygon [[x,z],...] extruded up from y0
  const shapeXZ = pts => { const s = new THREE.Shape(); pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z))); s.closePath(); return s; };
  const prismGeo = (pts, h) => { const g = new THREE.ExtrudeGeometry(shapeXZ(pts), { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return g; };
  const prism = (pts, h, mat, y0 = 0, o) => add(prismGeo(pts, h), mat, 0, y0, 0, o);
  const arcPts = (cx, cz, r0, r1, a0, a1, n = 24) => {
    const p = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push([cx + Math.cos(a) * r1, cz + Math.sin(a) * r1]); }
    for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * i / n; p.push([cx + Math.cos(a) * r0, cz + Math.sin(a) * r0]); }
    return p;
  };
  // hip roof (ridge along the long side); gable=true gives a gable roof
  function roofGeo(w, d, h, gable) {
    const swap = d > w; if (swap) [w, d] = [d, w];
    const r = gable ? w / 2 : Math.max(0, (w - d) / 2);
    const A = [-w / 2, 0, -d / 2], B = [w / 2, 0, -d / 2], C = [w / 2, 0, d / 2], D = [-w / 2, 0, d / 2], E = [-r, h, 0], F = [r, h, 0];
    const tris = [D, C, F, D, F, E, B, A, E, B, E, F, A, D, E, C, B, F];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
    g.computeVertexNormals();
    if (swap) g.rotateY(Math.PI / 2);
    return g;
  }
  const roof = (w, d, h, mat, x, y0, z, o = {}) => add(roofGeo(w, d, h, o.gable), mat, x, y0, z, o);
  const pyramid = (w, h, mat, x, y0, z, o = {}) => { const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4); g.translate(0, 0.5, 0); return add(g, mat, x, y0, z, Object.assign({ scale: [w, h, o.d || w] }, o)); };

  // small repeated details (columns, battlements, pinnacles...) are batched into instanced meshes
  const decoGeos = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), cone: (() => { const g = new THREE.ConeGeometry(0.5, 1, 6); return g; })() };
  const decoSets = new Map();
  const deco = (kind, mat, x, y, z, sx, sy, sz, ry = 0) => {
    const k = kind + '|' + mat.uuid;
    if (!decoSets.has(k)) decoSets.set(k, { kind, mat, list: [] });
    decoSets.get(k).list.push([x, y, z, sx, sy, sz, ry]);
  };
  // battlements around a rectangle's top edge
  function battlements(mat, x, z, w, d, y, step = 2.2, s = 1.1) {
    for (let i = -w / 2; i <= w / 2 + 0.01; i += step) { deco('box', mat, x + i, y + s / 2, z - d / 2, s, s, s); deco('box', mat, x + i, y + s / 2, z + d / 2, s, s, s); }
    for (let i = -d / 2 + step; i <= d / 2 - step + 0.01; i += step) { deco('box', mat, x - w / 2, y + s / 2, z + i, s, s, s); deco('box', mat, x + w / 2, y + s / 2, z + i, s, s, s); }
  }

  /* ================= facade shader: windows laid out in world units ================= */
  // Windows are computed from world position, so every wall gets correctly sized floors whatever
  // the building's size. At night a random share of windows lights up.
  const U_NIGHT = { value: 0 };
  function facade(o) {
    const m = std(o.color ?? 0xffffff, { roughness: o.rough ?? 0.85, metalness: o.metal ?? 0.02 });
    const u = {
      uCell: { value: new THREE.Vector2(o.cell[0], o.cell[1]) },
      uWin: { value: new THREE.Vector4(o.win[0], o.win[1], o.win[2], o.win[3] || 0) },
      uGlass: { value: new THREE.Color(o.glass) },
      uGlassRM: { value: new THREE.Vector2(o.glassRough ?? 0.2, o.glassMetal ?? 0.5) },
      uLit: { value: new THREE.Color(o.lit ?? 0xFFC07A) },
      uLitFrac: { value: o.litFrac ?? 0.45 },
      uNight: U_NIGHT
    };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vWPos; varying vec3 vWNrm; varying vec3 vLoc; varying vec3 vLocN; varying vec4 vInstS; varying vec3 vInstT;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 fwp = vec4(transformed, 1.0);
        vec3 fwn = objectNormal;
        vLoc = position; vLocN = objectNormal; vInstS = vec4(0.0); vInstT = vec3(0.0);
        #ifdef USE_INSTANCING
          fwp = instanceMatrix * fwp; fwn = mat3(instanceMatrix) * fwn;
          vInstS = vec4(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz), 1.0);
          vInstT = instanceMatrix[3].xyz;
        #endif
        vWPos = (modelMatrix * fwp).xyz; vWNrm = normalize(mat3(modelMatrix) * fwn);`);
      sh.fragmentShader = `varying vec3 vWPos; varying vec3 vWNrm; varying vec3 vLoc; varying vec3 vLocN; varying vec4 vInstS; varying vec3 vInstT;
        uniform vec2 uCell; uniform vec4 uWin; uniform vec3 uGlass; uniform vec2 uGlassRM; uniform vec3 uLit; uniform float uLitFrac; uniform float uNight;
        float fHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        ` + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float fWall = 1.0 - step(0.55, abs(vWNrm.y));
          vec2 fT = normalize(vec2(-vWNrm.z, vWNrm.x) + vec2(1e-4, 0.0));
          vec2 fUV = vec2(dot(vWPos.xz, fT) / uCell.x, (vWPos.y - uWin.w) / uCell.y);
          vec2 fCell = floor(fUV); vec2 fF = fract(fUV);
          vec2 fW = max(fwidth(fUV), vec2(1e-4));
          float fAA = clamp(1.0 - (max(fW.x, fW.y) - 0.22) * 2.2, 0.0, 1.0);   // fade the pattern out before it aliases
          float fWx = clamp(min(fF.x - uWin.x, 1.0 - uWin.x - fF.x) / fW.x + 0.5, 0.0, 1.0);
          float fWy = clamp(min(fF.y - uWin.y, 1.0 - uWin.z - fF.y) / fW.y + 0.5, 0.0, 1.0);
          float fCov = (1.0 - 2.0 * uWin.x) * (1.0 - uWin.y - uWin.z);
          float fWin = mix(fCov, fWx * fWy, fAA) * fWall * step(0.0, fUV.y);
          float fH = mix(0.5, fHash(fCell + vWNrm.xz * 13.0 + floor(vWPos.xz / 40.0) * 3.0), fAA);
          // --- night detail: per-building identity, Claude-orange floodlit towers, roof crowns, corner LEDs
          float fNN = clamp(uNight * 0.74, 0.0, 1.0);
          float fBH = vInstS.y;
          float fBid = fHash(floor(vInstT.xz * 0.37) + vec2(vInstT.y * 0.11, 3.7));
          float fTall = vInstS.w * step(36.0, fBH);
          float fHero = fTall * step(fBid, 0.24);
          float fCrown = fTall * step(fBid, 0.62);
          float fEdgeD = abs(vLocN.x) > 0.5 ? (0.5 - abs(vLoc.z)) * vInstS.z : (0.5 - abs(vLoc.x)) * vInstS.x;
          float fLy = vLoc.y * fBH;
          vec3 fHeroCol = mix(vec3(0.80, 0.09, 0.025), vec3(1.0, 0.20, 0.015), fract(fBid * 7.3));
          float fHF = fHash(vec2(fCell.y, fBid * 91.0 + vWNrm.x * 7.0 + vWNrm.z * 3.0));
          vec3 fFrame = mix(diffuseColor.rgb * 0.5 + 0.1, diffuseColor.rgb, fWall) * mix(1.0, 0.3, fNN);
          fFrame = mix(fFrame, fFrame * 0.15, fHero);
          diffuseColor.rgb = mix(fFrame, uGlass * (0.82 + 0.36 * fH), fWin);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, uGlassRM.x, fWin);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, uGlassRM.y, fWin);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // whole floors tend to be lit together, with per-window variation in colour and brightness
          float fP = 0.55 * fHF + 0.45 * fH;
          float fOn = mix(uLitFrac * 0.7, step(1.0 - uLitFrac * 0.8, fP) * (0.55 + 0.8 * fract(fH * 17.0)), fAA);
          float fK = fract(fH * 31.0);
          vec3 fWinCol = fK < 0.68 ? uLit : (fK < 0.93 ? vec3(1.0, 0.80, 0.55) : vec3(1.0, 0.35, 0.12));
          float fGrad = mix(1.0, 0.7 + 0.5 * fF.y, fAA);                    // ceiling lights: brighter towards the top of each window
          totalEmissiveRadiance += fWinCol * fWin * fOn * fGrad * uNight * 0.6 * (1.0 - fHero);
          float fWash = 0.35 + 0.65 * vLoc.y;                                // floodlit from below, brighter towards the roof
          totalEmissiveRadiance += fHeroCol * fHero * fWall * fNN * (fWash * 0.55 + fWin * (0.75 + 0.45 * fH));
          float fEW = max(fwidth(fEdgeD), 0.02);
          float fCorner = 1.0 - smoothstep(0.22, 0.22 + fEW * 1.5, fEdgeD);
          float fCr = 1.0 - smoothstep(0.32, 0.32 + fwidth(fLy) * 1.5 + 0.01, abs(fLy - (fBH - 0.9)));
          vec3 fCrCol = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.72, 0.42), fract(fBid * 3.1));
          totalEmissiveRadiance += fWall * fNN * (fHero * fCorner * vec3(1.0, 0.55, 0.25) * 2.2 + fCrown * fCr * fCrCol * 2.4);`);
    };
    m.customProgramCacheKey = () => 'facade-v2';
    m.userData.opts = o; m.userData.env = 0.6;
    return m;
  }
  const tintCache = new Map();
  const tint = (f, color) => { const key = f.uuid + color; if (!tintCache.has(key)) tintCache.set(key, facade(Object.assign({}, f.userData.opts, { color }))); return tintCache.get(key); };

  const F = {
    condo:  facade({ glass: 0x4E8088, cell: [1.6, 1.5], win: [0.03, 0.26, 0.02], glassRough: 0.08, glassMetal: 0.75, rough: 0.6, litFrac: 0.5 }),
    condo2: facade({ glass: 0x50677F, cell: [1.4, 1.5], win: [0.05, 0.2, 0.03], glassRough: 0.08, glassMetal: 0.75, rough: 0.6, litFrac: 0.5 }),
    office: facade({ glass: 0x56636E, cell: [0.8, 2.0], win: [0.08, 0.12, 0.04], glassRough: 0.06, glassMetal: 0.8, rough: 0.5, litFrac: 0.35 }),
    dark:   facade({ glass: 0x232426, cell: [0.75, 1.9], win: [0.13, 0.08, 0.04], glassRough: 0.1, glassMetal: 0.8, rough: 0.45, metal: 0.3, litFrac: 0.38 }),
    brick:  facade({ glass: 0x3A3532, cell: [1.6, 1.7], win: [0.27, 0.3, 0.16], glassRough: 0.25, glassMetal: 0.3, litFrac: 0.5 }),
    stone:  facade({ glass: 0x3C3A38, cell: [2.3, 2.4], win: [0.32, 0.26, 0.2], glassRough: 0.25, glassMetal: 0.3, litFrac: 0.3 }),
    gold:   facade({ color: 0xB08D3E, glass: 0xD4A84A, cell: [0.7, 1.8], win: [0.04, 0.06, 0.02], glassRough: 0.18, glassMetal: 0.95, rough: 0.35, metal: 0.8, lit: 0xFFD27A, litFrac: 0.3 }),
    white:  facade({ color: 0xF2F0EA, glass: 0x8A9AA4, cell: [0.8, 2.0], win: [0.16, 0.12, 0.05], glassRough: 0.08, glassMetal: 0.7, rough: 0.5, litFrac: 0.35 }),
    stadium: facade({ color: 0xE9E6E0, glass: 0x4E5358, cell: [4.5, 6], win: [0.18, 0.3, 0.12], glassRough: 0.3, glassMetal: 0.4, rough: 0.7, litFrac: 0.8 })
  };

  // instanced building collector: one InstancedMesh per facade style
  const bSets = new Map();
  const bld = (mat, x, y0, z, w, h, d, color, ry = 0) => {
    if (!bSets.has(mat)) bSets.set(mat, []);
    bSets.get(mat).push([x, y0, z, w, h, d, color, ry]);
  };

  /* ================= materials ================= */
  const M = {
    land: std(0x5A5652), sidewalk: std(0x6E6A66), road: std(0x302E2C, { roughness: 0.95 }), rail: std(0x4A443E),
    park: std(0x3F5A3A), park2: std(0x3A5234), turf: std(0x4E8546), sand: std(0x8A7C64), plaza: std(0x6A6560),
    concrete: std(0x8A847C), concreteDark: std(0x5E5953), steel: std(0x9EA3A6, { metalness: 0.6, roughness: 0.4 }),
    cn: std(0x9C968E, { roughness: 0.7, emissive: new THREE.Color(0xE0623F), emissiveIntensity: 0 }),
    white: std(0xF1EEE8, { roughness: 0.6 }), glassDark: std(0x2A3036, { roughness: 0.08, metalness: 0.85 }),
    copper: std(0x6E9C88, { roughness: 0.6 }), slate: std(0x56605E, { roughness: 0.8 }), slateDark: std(0x40474A),
    brickRed: std(0x9A4E3A), pinkStone: std(0xBF8A76), buff: std(0xC9B193), greyStone: std(0xA9A398), ucStone: std(0xBBA78E),
    green: std(0x6E8A5E, { flatShading: true }), trunk: std(0x6A5040),
    coral: std(0xE0623F, { emissive: new THREE.Color(0xE0623F), emissiveIntensity: 0.4 }),
    water: std(0x7FA3A8, { roughness: 0.3, metalness: 0.55 }), pool: std(0x6C98A6, { roughness: 0.1, metalness: 0.5 }),
    goGreen: std(0x2E7D4F), goWhite: std(0xEDEDE6), ttcRed: std(0xD3232B, { roughness: 0.5 }),
    titanium: std(0x5E83AE, { metalness: 0.6, roughness: 0.35 }), redGranite: std(0x8C3D30)
  };

  /* pixel font for signs (5 rows x 3 cols) */
  const FONT = { T: ['111', '010', '010', '010', '010'], O: ['111', '101', '101', '101', '111'], R: ['110', '101', '110', '101', '101'], N: ['101', '111', '111', '111', '101'],
    U: ['101', '101', '101', '101', '111'], I: ['111', '010', '010', '010', '111'], S: ['111', '100', '111', '001', '111'], A: ['010', '101', '111', '101', '101'], ' ': ['000', '000', '000', '000', '000'] };
  function pixelText(text, mat, x0, y0, z, px, dir = 1) { // letters along +x (dir 1) facing -z
    [...text].forEach((ch, li) => FONT[ch].forEach((row, ry) => [...row].forEach((b, rx) => {
      if (b === '1') deco('box', mat, x0 + dir * (li * 4 + rx) * px, y0 + (4 - ry) * px, z, px * 0.92, px * 0.92, px * 0.6);
    })));
  }

  /* ================= ground, roads, lake ================= */
  flat(14000, 9000, M.land, 0, -4200, 0);
  const water = add(new THREE.PlaneGeometry(7000, 3000), M.water, 0, 0.35, 1780, { rx: -Math.PI / 2, cast: false });
  // shoreline with quays / slips poking into the harbour
  flat(2400, 10, M.plaza, 0, 285, 0.45);
  [-560, -440, -330, -210, -60, 70, 200, 330].forEach((x, i) => flat(i % 2 ? 26 : 18, 46, M.plaza, x, 305, 0.42));

  // street grid
  const R = (x, z, w, d, y = 0.3) => flat(w, d, M.road, x, z, y);
  const XS = [[-640, 12], [-520, 9], [-420, 16], [-260, 10], [-150, 10], [-75, 9], [0, 36], [90, 10], [230, 14], [320, 14], [420, 10], [530, 12]];
  const ZS = [[255, 14, -720, 720], [75, 12, -330, 240], [-30, 14, -700, 700], [-105, 10, -700, 700], [-185, 14, -700, 700], [-255, 10, -700, 700], [-310, 10, -700, 700],
    [-375, 14, -700, 700], [-600, 14, -700, 700], [-720, 10, -700, 700], [-880, 18, -700, 700], [-1150, 10, -700, -90], [-1110, 10, 90, 700], [-1350, 16, -700, 700]];
  ZS.forEach(([z, w, a, b]) => R((a + b) / 2, z, b - a, w));
  XS.forEach(([x, w]) => {
    if (x === 0) { R(0, -455, w, 850, 0.32); return; }                               // University Ave: Front → College
    if (x === -75) { R(x, -315, w, 570); return; }                                    // Simcoe: Front → Dundas
    if (x === -260) { R(x, -455, w, 850); return; }                                   // Peter / Beverley
    if (x === -150) { R(x, -20, w, 190); R(x, -490, w, 780); return; }                // John / McCaul
    if (x === 90) { R(x, -200, w, 350); R(x, 140, w, 140); return; }                  // York St
    R(x, -540, w, 1620);
  });
  R(-320, -1110, 10, 460);                                                            // St George St (campus)
  // Queen's Park Crescent around the Legislature and the park
  add(new THREE.RingGeometry(0.93, 1, 64, 1), M.road, 0, 0.33, -1120, { rx: -Math.PI / 2, cast: false, scale: [98, 240, 1] });
  // University Ave median gardens
  for (let z = -60; z > -870; z -= 30) flat(9, 24, M.park, 0, z, 0.36);

  // Gardiner Expressway (elevated) + Lake Shore Blvd
  box(1800, 2.4, 17, M.concrete, -100, 13, 200);
  for (let x = -990; x <= 790; x += 42) box(3.2, 13, 3.2, M.concreteDark, x, 0, 200, { cast: false });
  R(-100, 214, 1800, 12);
  // rail corridor into Union
  flat(1800, 40, M.rail, -100, 36, 0.32);
  const railGeo = new THREE.BoxGeometry(1800, 0.5, 0.7);
  for (let i = 0; i < 8; i++) add(railGeo, std(0x4A3E36), -100, 0.7, 19 + i * 4.8, { cast: false });

  /* ================= CN TOWER ================= */
  // Real structure: Y-shaped concrete shaft (three tapering wings around a hexagonal core), white
  // microwave radome ring, main pod with two dark glass bands and the EdgeWalk ledge, SkyPod, antenna.
  const cnX = -150, cnZ = 85;
  const cnGroup = new THREE.Group(); cnGroup.position.set(cnX, 0, cnZ); scene.add(cnGroup);
  function yProfile(L, w) {
    const pts = [], j = w / Math.sin(Math.PI / 3);
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + Math.PI / 6 + k * 2 * Math.PI / 3, ux = Math.cos(a), uz = Math.sin(a), nx = -uz, nz = ux, jb = a - Math.PI / 3;
      pts.push([Math.cos(jb) * j, Math.sin(jb) * j], [ux * L - nx * w, uz * L - nz * w], [ux * (L + w * 0.3), uz * (L + w * 0.3)], [ux * L + nx * w, uz * L + nz * w]);
    }
    return pts;
  }
  function loft(rings) { // rings: [{y, pts}] -> flat-shaded side surface
    const pos = [], n = rings[0].pts.length;
    for (let r = 0; r < rings.length - 1; r++) {
      const A = rings[r], B = rings[r + 1];
      for (let i = 0; i < n; i++) {
        const i2 = (i + 1) % n;
        const a = [A.pts[i][0], A.y, A.pts[i][1]], b = [A.pts[i2][0], A.y, A.pts[i2][1]], c = [B.pts[i2][0], B.y, B.pts[i2][1]], d = [B.pts[i][0], B.y, B.pts[i][1]];
        pos.push(...a, ...c, ...b, ...a, ...d, ...c);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    return g;
  }
  const WING_TOP = 158, L0 = 17, L1 = 4.2, W0 = 3.4, W1 = 2.7;
  const wingAt = y => [L0 + (L1 - L0) * y / WING_TOP, W0 + (W1 - W0) * y / WING_TOP];
  const rings = [];
  for (let i = 0; i <= 8; i++) { const y = WING_TOP * i / 8, [L, w] = wingAt(y); rings.push({ y, pts: yProfile(L, w) }); }
  const shaft = add(loft(rings), M.cn, 0, 0, 0, { parent: cnGroup });
  shaft.material.side = THREE.DoubleSide;
  cyl(3.3, 4.3, 225, 6, M.cn, 0, 0, 0, { parent: cnGroup });                      // hexagonal core to the SkyPod
  // glass elevators on the outside of each wing, with cabins that ride up and down
  const cabins = [];
  const elevMat = std(0x30363C, { roughness: 0.1, metalness: 0.8, emissive: new THREE.Color(0xFF6A2A), emissiveIntensity: 2.6 });   // LED strips up each wing at night
  const cabinMat = new THREE.MeshBasicMaterial({ color: 0xFFE2B0 });
  for (let k = 0; k < 3; k++) {
    const a = -Math.PI / 2 + Math.PI / 6 + k * 2 * Math.PI / 3, u = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const tip = y => { const [L, w] = wingAt(y); return u.clone().multiplyScalar(L + w * 0.3 + 0.15).setY(y); };
    const p0 = tip(4), p1 = tip(WING_TOP), dir = p1.clone().sub(p0), len = dir.length(); dir.normalize();
    const xv = new THREE.Vector3(-u.z, 0, u.x), zv = new THREE.Vector3().crossVectors(xv, dir);
    if (zv.dot(u) < 0) xv.negate(), zv.negate();
    const strip = add(new THREE.PlaneGeometry(2.2, len), elevMat, 0, 0, 0, { parent: cnGroup, cast: false });
    strip.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xv, dir, zv));
    strip.position.copy(p0).add(p1).multiplyScalar(0.5);
    for (let c = 0; c < 2; c++) {
      const cab = add(new THREE.BoxGeometry(0.9, 1.6, 0.4), cabinMat, 0, 0, 0, { parent: cnGroup, cast: false });
      cab.quaternion.copy(strip.quaternion);
      cabins.push({ m: cab, p0, p1, off: k * 0.37 + c * 0.5, side: (c ? 0.5 : -0.5), xv, u });
    }
  }
  // main pod
  add(new THREE.TorusGeometry(13.2, 3.1, 14, 48), M.white, 0, 161, 0, { parent: cnGroup, rx: Math.PI / 2 }); // radome ring
  cyl(16.5, 10.5, 6, 40, M.white, 0, 163, 0, { parent: cnGroup });               // lower pod (cone)
  cyl(18.2, 16.5, 4.6, 48, M.glassDark, 0, 169, 0, { parent: cnGroup });          // LookOut windows
  cyl(19.2, 19.2, 1.2, 48, M.white, 0, 173.6, 0, { parent: cnGroup });            // EdgeWalk ledge
  const ring = add(new THREE.TorusGeometry(19.25, 0.45, 8, 64), M.coral, 0, 174.2, 0, { parent: cnGroup, rx: Math.PI / 2, cast: false });
  cyl(17.3, 18.1, 4.4, 48, M.glassDark, 0, 174.8, 0, { parent: cnGroup });        // 360 Restaurant windows
  cyl(13.5, 17.3, 2.6, 48, M.white, 0, 179.2, 0, { parent: cnGroup });
  cyl(7.5, 13.5, 2.2, 40, M.white, 0, 181.8, 0, { parent: cnGroup });
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; deco('box', M.white, cnX + Math.cos(a) * 14.2, 166, cnZ + Math.sin(a) * 14.2, 1.4, 6, 0.5, -a); }
  // SkyPod
  cyl(6.4, 3.4, 2.4, 32, M.white, 0, 221, 0, { parent: cnGroup });
  cyl(6.6, 6.6, 3.6, 32, M.glassDark, 0, 223.4, 0, { parent: cnGroup });
  cyl(3.2, 6.6, 2.4, 32, M.white, 0, 227, 0, { parent: cnGroup });
  // antenna mast
  cyl(2.3, 2.9, 8, 12, M.white, 0, 229.4, 0, { parent: cnGroup });
  cyl(0.35, 1.9, 40, 10, std(0xBFC2C2, { roughness: 0.5, metalness: 0.4 }), 0, 237.4, 0, { parent: cnGroup });
  [244, 252, 261].forEach((y, i) => cyl(1.9 - i * 0.4, 1.9 - i * 0.4, 0.6, 12, M.steel, 0, y, 0, { parent: cnGroup }));
  const beacon = add(new THREE.SphereGeometry(1.1, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff4b3a }), 0, 278, 0, { parent: cnGroup, cast: false });
  // base pavilion and plaza
  disc(34, 34, M.plaza, cnX, cnZ, 0.4);
  prism(arcPts(cnX, cnZ, 18, 26, -0.4, 2.2, 16), 5, tint(F.office, 0xBFC6CA), 0);
  /* Ripley's Aquarium (curving grey roof) and Roundhouse Park */
  box(64, 9, 34, F.office, -80, 0, 104);
  add(new THREE.CylinderGeometry(20, 20, 64, 32, 1, false, 0, Math.PI), M.concreteDark, -80, 9, 104, { rz: Math.PI / 2, scale: [0.42, 1, 1] });
  disc(60, 30, M.park, -130, 162, 0.38);
  prism(arcPts(-120, 165, 18, 30, Math.PI * 0.9, Math.PI * 2.1, 20), 6, tint(F.brick, 0x9A4E3A), 0);
  disc(9, 9, M.concreteDark, -120, 165, 0.5);

  /* ================= ROGERS CENTRE ================= */
  // Bowl with white ribbed walls; closed roof of four panels: two quarter domes at the ends, two barrel vaults between.
  (() => {
    const x = -265, z = 118, R0 = 50, half = 11, WALL = 28, k = 0.34;
    const outline = [];
    for (let i = 0; i <= 24; i++) { const a = Math.PI + Math.PI * i / 24; outline.push([x + Math.cos(a) * R0, z - half + Math.sin(a) * R0]); }
    for (let i = 0; i <= 24; i++) { const a = Math.PI * i / 24; outline.push([x + Math.cos(a) * R0, z + half + Math.sin(a) * R0]); }
    prism(outline, WALL, F.stadium, 0);
    const g = new THREE.Group(); g.position.set(x, WALL, z); g.scale.set(1, k, 1); scene.add(g);
    const pA = std(0xE8E6E1, { roughness: 0.55, metalness: 0.15 }), pB = std(0xDCDAD5, { roughness: 0.55, metalness: 0.15 }), rib = std(0xA9A7A2);
    const dome = (r, south, mat) => add(new THREE.SphereGeometry(r, 40, 12, south ? 0 : Math.PI, Math.PI, 0, Math.PI / 2), mat, 0, 0, south ? half : -half, { parent: g });
    const barrel = (r, z0, len, mat) => { const geo = new THREE.CylinderGeometry(r, r, len, 40, 1, true, -Math.PI / 2, Math.PI); geo.rotateX(-Math.PI / 2); return add(geo, mat, 0, 0, z0, { parent: g }); };
    dome(R0 + 0.3, false, pA); dome(R0 + 0.9, true, pB);
    barrel(R0 + 0.6, -half / 2, half + 0.5, pB); barrel(R0, half / 2, half + 0.5, pA);
    for (let i = -2; i <= 2; i++) add(new THREE.TorusGeometry(R0 + 1, 0.45, 5, 40, Math.PI), rib, 0, 0, i * half / 2, { parent: g, cast: false });
    for (let i = 1; i < 6; i++) {
      [false, true].forEach(s => { const t = add(new THREE.TorusGeometry(R0 + 1.2, 0.45, 5, 24, Math.PI / 2), rib, 0, 0, s ? half : -half, { parent: g, cast: false }); t.rotation.y = (s ? -1 : 1) * (i / 6) * Math.PI; t.rotation.order = 'YXZ'; });
    }
    // perimeter walkway ring + light towers
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; deco('box', M.concrete, x + Math.cos(a) * (R0 + 1), WALL + 1, z + Math.sin(a) * (R0 + 1 + (Math.abs(Math.sin(a)) * half)), 2, 2, 2); }
  })();

  /* ================= UNION STATION + Front St ================= */
  (() => {
    const x = 160, zf = -21; // front (north) face on Front St
    bld(F.stone, x, 0, zf + 16, 128, 13, 32, 0xC4B293);                          // long Beaux-Arts body
    box(56, 19, 26, std(0xC9B99B), x, 0, zf + 13);                                 // Great Hall block
    box(58, 2.4, 28, std(0xD8CDB8), x, 19, zf + 13);
    roof(54, 24, 7, M.slate, x, 21.4, zf + 13, { gable: true });                   // Great Hall roof
    box(50, 12, 0.6, M.glassDark, x, 0.5, zf + 0.2, { cast: false });              // recessed wall behind the colonnade
    pixelText('UNION STATION', std(0x4A3A30), x - 25.2, 15.2, zf - 3.9, 0.52);
    const colM = std(0xE6DCCB);
    for (let i = 0; i < 22; i++) deco('cyl', colM, x - 26 + i * (52 / 21), 7, zf - 2.2, 1.6, 14, 1.6);   // 22 Roman Doric columns
    box(57, 5, 4, std(0xD8CDB8), x, 14, zf - 2.2);                                 // entablature + attic
    flat(56, 7, M.plaza, x, zf - 3, 0.4);
    // glass train shed behind
    box(150, 9, 36, std(0x8FA6AE, { roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.75 }), x, 0, 38, { cast: false });
    for (let i = 0; i < 6; i++) box(150, 0.8, 1.2, M.steel, x, 9, 22 + i * 6.4);
  })();
  bld(F.office, -30, 0, -5, 200, 8, 28, 0xBFC6CA);   // Metro Toronto Convention Centre (low, along the south side of Front)
  // Royal York Hotel — château style, stepped massing, green copper roofs
  (() => {
    const x = 52, z = -68, stone = F.stone;
    bld(stone, x, 0, z, 66, 18, 54, 0xBCA88E);
    bld(stone, x, 18, z - 6, 52, 22, 20, 0xBCA88E);
    bld(stone, x - 20, 18, z + 4, 14, 26, 32, 0xBCA88E); bld(stone, x + 20, 18, z + 4, 14, 26, 32, 0xBCA88E);
    bld(stone, x, 18, z - 6, 18, 38, 18, 0xBCA88E);
    pyramid(19, 12, M.copper, x, 56, z - 6);
    roof(52, 20, 6, M.copper, x, 40, z - 6, {});
    roof(14, 32, 7, M.copper, x - 20, 44, z + 4); roof(14, 32, 7, M.copper, x + 20, 44, z + 4);
    deco('box', M.copper, x, 70, z - 6, 1.5, 6, 1.5);
  })();
  // Royal Bank Plaza — two gold triangular towers with sawtooth faces
  (() => {
    const saw = (A, B, C, teeth) => { // triangle A,B,C with serrated hypotenuse B→C
      const p = [A, B];
      for (let i = 1; i <= teeth; i++) {
        const t0 = (i - 1) / teeth, t1 = i / teeth;
        const P0 = [B[0] + (C[0] - B[0]) * t0, B[1] + (C[1] - B[1]) * t0], P1 = [B[0] + (C[0] - B[0]) * t1, B[1] + (C[1] - B[1]) * t1];
        p.push([P1[0], P0[1]], P1); // stair-step corner -> sawtooth facade
      }
      return p;
    };
    prism(saw([110, -44], [182, -44], [110, -96], 11), 92, F.gold);
    prism(saw([214, -100], [150, -100], [214, -56], 9), 58, F.gold);
    box(40, 26, 30, std(0xD9C27A, { roughness: 0.15, metalness: 0.85, transparent: true, opacity: 0.85 }), 165, 0, -72);
  })();
  // TD Centre — black Mies towers
  [[132, -130, 28, 112, 18], [190, -150, 26, 94, 16], [130, -168, 22, 48, 14], [190, -118, 32, 6, 26]].forEach(([x, z, w, h, d]) => bld(F.dark, x, 0, z, w, h, d, 0x1E1D1C));
  // First Canadian Place — tall white tower with notched corners
  (() => {
    const x = 190, z = -222, s = 16, n = 3.2;
    prism([[x - s + n, z - s], [x + s - n, z - s], [x + s - n, z - s + n], [x + s, z - s + n], [x + s, z + s - n], [x + s - n, z + s - n], [x + s - n, z + s], [x - s + n, z + s], [x - s + n, z + s - n], [x - s, z + s - n], [x - s, z - s + n], [x - s + n, z - s + n]], 150, F.white);
    box(20, 4, 20, M.concreteDark, x, 150, z);
    cyl(0.4, 0.6, 18, 6, M.steel, x - 4, 154, z); cyl(0.4, 0.6, 14, 6, M.steel, x + 5, 154, z + 3);
  })();
  // Scotia Plaza — red granite, chevron plan with a stepped V crown
  (() => {
    const x = 278, z = -222;
    prism([[x - 16, z - 16], [x + 3, z - 16], [x + 16, z - 3], [x + 16, z + 16], [x - 16, z + 16]], 124, tint(F.stone, 0x8C3D30));
    box(22, 8, 22, M.redGranite, x - 2, 124, z + 2); box(14, 6, 14, M.redGranite, x - 3, 132, z + 3);
  })();
  // Commerce Court (stainless), Brookfield Place (glass, pointed crown), Bay Adelaide, CIBC Square
  bld(F.office, 272, 0, -145, 28, 120, 28, 0xA9ACAE);
  bld(F.office, 280, 0, -70, 30, 128, 26, 0x7C8E96); pyramid(18, 14, M.steel, 280, 128, -70, { d: 14 });
  bld(F.condo2, 268, 0, -290, 30, 110, 26, 0x9AA6B0);
  bld(F.office, 255, 0, 118, 32, 120, 26, 0xBFC6CA); bld(F.office, 292, 0, 118, 24, 100, 24, 0xBFC6CA);
  // Scotiabank Arena
  box(66, 18, 54, F.office, 165, 0, 112); add(new THREE.CylinderGeometry(27, 27, 66, 32, 1, false, 0, Math.PI), std(0xD9D5CE), 165, 18, 112, { rz: Math.PI / 2, scale: [0.25, 1, 1] });
  // Roy Thomson Hall — glass "upturned bowl"
  cyl(19, 30, 24, 40, facade({ glass: 0x3A4A58, cell: [2.2, 2.2], win: [0.06, 0.06, 0.06], glassRough: 0.05, glassMetal: 0.85, rough: 0.4, litFrac: 0.6 }), -112, 0, -146);
  cyl(17, 19, 2, 40, M.concreteDark, -112, 24, -146);

  /* ================= QUEEN & UNIVERSITY: City Hall, Osgoode Hall, Canada Life ================= */
  (() => {
    // Nathan Phillips Square, reflecting pool, the arches and the TORONTO sign
    flat(118, 56, M.plaza, 160, -412, 0.38);
    flat(46, 16, M.pool, 160, -402, 0.45);
    for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(9, 0.6, 6, 24, Math.PI), M.white, 145 + i * 15, 0, -402, { cast: true });
    // City Hall: two curved towers around the saucer council chamber
    const cx = 160, cz = -470;
    bld(F.office, cx, 0, cz, 110, 7, 42, 0xE6E2DA);
    prism(arcPts(cx, cz, 28, 37, Math.PI * 0.62, Math.PI * 1.38, 20), 40, F.white, 0);   // west tower
    prism(arcPts(cx, cz, 28, 37, -Math.PI * 0.38, Math.PI * 0.38, 20), 50, F.white, 0);  // east tower
    for (let i = 0; i <= 18; i++) {
      const aw = Math.PI * 0.64 + (Math.PI * 0.72) * i / 18, ae = -Math.PI * 0.36 + (Math.PI * 0.72) * i / 18;
      deco('box', M.white, cx + Math.cos(aw) * 37.6, 20, cz + Math.sin(aw) * 37.6, 1.6, 40, 0.6, -aw);
      deco('box', M.white, cx + Math.cos(ae) * 37.6, 25, cz + Math.sin(ae) * 37.6, 1.6, 50, 0.6, -ae);
    }
    add(new THREE.SphereGeometry(16, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.white, cx, 9, cz, { scale: [1, 0.32, 1] });
    add(new THREE.SphereGeometry(16, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.white, cx, 9, cz, { scale: [1, 0.18, 1] });
    cyl(4, 5, 7, 16, M.concreteDark, cx, 0, cz);
    // pixel-letter TORONTO sign in front of the pool (lit at night)
    window.__signMats = [];
    'TORONTO'.split('').forEach((ch, li) => {
      const mat = new THREE.MeshStandardMaterial({ color: 0xFBF6F1, emissive: new THREE.Color(0xE0623F), emissiveIntensity: 0.5, roughness: 0.4 });
      window.__signMats.push(mat);
      FONT[ch].forEach((row, ry) => [...row].forEach((b, rx) => { if (b === '1') deco('box', mat, 127.6 + li * 9.6 + rx * 2.4, 1.6 + (4 - ry) * 2.4, -388, 2.3, 2.3, 1.6); }));
    });
    bld(F.office, 160, 0, -335, 120, 9, 56, 0xB8BEC2);   // low podium across Queen St keeps the square in view
    // Old City Hall — Romanesque with its clock tower
    bld(F.stone, 275, 0, -420, 70, 18, 50, 0x9C7E64);
    roof(70, 50, 10, M.slate, 275, 18, -420);
    bld(F.stone, 275, 0, -396, 12, 44, 12, 0x9C7E64);
    pyramid(13, 14, M.copper, 275, 44, -396);
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dx, dz]) => disc(2.4, 2.4, M.white, 275 + dx * 6.1, -396 + dz * 6.1, 38, 20));
    // Osgoode Hall — pale Palladian law courts behind the cast-iron fence
    flat(70, 30, M.park, 58, -398, 0.38);
    bld(F.stone, 58, 0, -425, 66, 11, 22, 0xE2D9C8);
    bld(F.stone, 58, 0, -423, 22, 14, 24, 0xE2D9C8);
    roof(22, 4, 4, M.white, 58, 14, -411, { gable: true });
    for (let i = 0; i < 6; i++) deco('cyl', M.white, 50 + i * 3.2, 5.5, -410.5, 1, 9, 1);
    for (let i = 0; i < 70; i++) deco('box', M.slateDark, 24 + i, 1.2, -383.5, 0.15, 2.4, 0.15);
    // Canada Life Building with its weather beacon
    bld(F.stone, -50, 0, -345, 56, 30, 40, 0xD6CDBF);
    bld(F.stone, -50, 30, -345, 24, 18, 22, 0xD6CDBF);
    box(14, 4, 14, M.white, -50, 48, -345);
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0x3FA0FF), emissiveIntensity: 1 });
    window.__canadaLife = beaconMat;
    cyl(1.6, 2.4, 14, 10, beaconMat, -50, 52, -345, { cast: false });
    // Campbell House (Georgian brick) and the South African War Memorial in the median
    box(13, 7, 10, M.brickRed, -38, 0, -395); roof(13, 10, 3, M.slate, -38, 7, -395);
    cyl(1.1, 1.5, 22, 10, M.greyStone, 0, 0, -390); cyl(1.6, 1.6, 3, 10, M.copper, 0, 22, -390);
  })();

  /* ================= Dundas → College: AGO, OCAD, Hospital Row ================= */
  // Art Gallery of Ontario: Gehry's glass "galleria" along Dundas, blue titanium stair tower behind
  bld(F.stone, -205, 0, -632, 92, 16, 44, 0xDCD4C8);
  add(new THREE.CylinderGeometry(62, 62, 15, 40, 1, true, -0.8, 1.6), std(0x9BB5C4, { roughness: 0.05, metalness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }), -205, 9, -621, { scale: [1, 1, 0.24] });
  box(60, 26, 10, M.titanium, -205, 0, -658);
  disc(50, 26, M.park, -205, -692, 0.38);
  // OCAD Sharp Centre: the black-and-white "tabletop" on coloured stilts
  (() => {
    const x = -130, z = -625, y = 24;
    box(30, 9, 11, M.white, x, y, z);
    for (let i = 0; i < 26; i++) deco('box', M.slateDark, x - 14 + rnd(i, 1) * 28, y + 1 + rnd(i, 2) * 7, z + (i % 2 ? 5.6 : -5.6), 1.6, 1.6, 0.4);
    const legCols = [0xE0623F, 0xF2C230, 0x6A4FA0, 0x3A8FD0, 0xE0623F, 0x5AAA60, 0xF2C230, 0x3A8FD0];
    legCols.forEach((c, i) => { const leg = add(new THREE.CylinderGeometry(0.5, 0.5, y + 2, 6), std(c), x - 12 + i * 3.4, (y + 2) / 2 - 1, z + (i % 2 ? 3 : -3)); leg.rotation.z = (rnd(i, 7) - 0.5) * 0.5; leg.rotation.x = (rnd(i, 9) - 0.5) * 0.3; });
  })();
  // Hospital Row on University Ave + MaRS + Ontario Power Building
  [[-70, -640, 80, 34, 40, F.stone, 0xD8CFC0], [-70, -690, 80, 44, 34, F.condo2, 0xC8D0D6], [-80, -770, 100, 40, 46, F.office, 0x9DB3C0], [-70, -842, 80, 28, 40, F.brick, 0xA0704F],
    [72, -650, 100, 30, 40, F.brick, 0x8E5E46], [72, -692, 100, 38, 30, F.stone, 0xCFC4B4], [62, -770, 80, 44, 40, F.office, 0x86A0A8], [60, -848, 80, 18, 40, F.brick, 0x9A5E44]].forEach(([x, z, w, h, d, f, c]) => bld(f, x, 0, z, w, h, d, c));
  bld(F.condo, 72, 18, -848, 36, 26, 28, 0xBFD0D4);

  /* ================= QUEEN'S PARK: Ontario Legislative Building ================= */
  (() => {
    const z0 = -1030, stone = facade({ glass: 0x2E2A28, cell: [3.4, 3.6], win: [0.36, 0.2, 0.3], glassRough: 0.3, glassMetal: 0.2, litFrac: 0.18 }), col = 0xC28C78;
    disc(98 * 0.93, 240 * 0.93, M.park, 0, -1120, 0.34, 64);
    flat(20, 110, M.plaza, 0, -950, 0.42);                                         // front walk from College St
    add(new THREE.RingGeometry(0.75, 1, 40, 1), M.road, 0, 0.44, -975, { rx: -Math.PI / 2, cast: false, scale: [26, 18, 1] });
    // wings, central block, end pavilions
    bld(stone, -38, 0, z0, 54, 17, 30, col); bld(stone, 38, 0, z0, 54, 17, 30, col);
    roof(54, 30, 9, M.slate, -38, 17, z0); roof(54, 30, 9, M.slate, 38, 17, z0);
    bld(stone, -66, 0, z0, 16, 21, 38, col); bld(stone, 66, 0, z0, 16, 21, 38, col);
    pyramid(16, 10, M.slate, -66, 21, z0, { d: 38 }); pyramid(16, 10, M.slate, 66, 21, z0, { d: 38 });
    bld(stone, 0, 0, z0 + 2, 32, 22, 38, col);
    roof(32, 38, 13, M.slate, 0, 22, z0 + 2);
    [-11, 11].forEach(dx => { bld(stone, dx, 0, z0 + 20, 9, 32, 9, col); pyramid(9.5, 11, M.slateDark, dx, 32, z0 + 20); deco('box', M.copper, dx, 44, z0 + 20, 0.6, 3, 0.6); });
    // three Romanesque entrance arches + porch
    box(16, 9, 5, std(col), 0, 0, z0 + 22);
    for (let i = -1; i <= 1; i++) add(new THREE.TorusGeometry(2.2, 0.5, 6, 16, Math.PI), M.pinkStone, i * 5, 5.6, z0 + 24.6, { cast: false });
    for (let i = -1; i <= 1; i++) box(4.2, 5.6, 0.6, M.slateDark, i * 5, 0, z0 + 24.4, { cast: false });
    // cresting along the ridges
    for (let i = -60; i <= 60; i += 3) if (Math.abs(i) > 16) deco('box', M.copper, i, 26.3, z0, 0.3, 0.9, 0.3);
  })();

  /* ================= U OF T — St. George campus ================= */
  const kcX = -215, kcZ = -1000;
  (() => {
    // King's College Circle and Front Campus field
    add(new THREE.RingGeometry(0.88, 1, 64, 1), M.road, kcX, 0.33, kcZ, { rx: -Math.PI / 2, cast: false, scale: [62, 68, 1] });
    disc(62 * 0.88, 68 * 0.88, M.park2, kcX, kcZ, 0.31, 64);
    flat(60, 84, M.turf, kcX, kcZ, 0.36);
    const line = std(0xF4F1EA);
    [[60, 0.5, 0, -42], [60, 0.5, 0, 42], [0.5, 84, -30, 0], [0.5, 84, 30, 0], [60, 0.5, 0, 0]].forEach(([w, d, dx, dz]) => flat(w, d, line, kcX + dx, kcZ + dz, 0.4));
    R(kcX, -918, 9, 60); // King's College Rd down to College St

    // University College (1859): Romanesque Revival, Norman central tower, quad behind
    const ucZ = -1088, uc = F.stone, ucC = 0xBDAA90;
    bld(uc, kcX, 0, ucZ, 92, 14, 16, ucC);
    roof(92, 16, 8, M.slate, kcX, 14, ucZ);
    bld(uc, kcX - 40, 0, ucZ - 26, 14, 13, 44, ucC); bld(uc, kcX + 40, 0, ucZ - 26, 14, 13, 44, ucC); bld(uc, kcX, 0, ucZ - 46, 92, 12, 12, ucC);
    roof(14, 44, 7, M.slate, kcX - 40, 13, ucZ - 26); roof(14, 44, 7, M.slate, kcX + 40, 13, ucZ - 26); roof(92, 12, 6, M.slate, kcX, 12, ucZ - 46);
    bld(uc, kcX, 0, ucZ + 3, 13, 31, 13, ucC);                                    // central tower
    battlements(M.ucStone, kcX, ucZ + 3, 13, 13, 31, 2.6, 1.2);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dz]) => { cyl(1.6, 1.6, 36, 10, M.ucStone, kcX + dx * 6.6, 0, ucZ + 3 + dz * 6.6); add(new THREE.ConeGeometry(2, 5, 10), M.slate, kcX + dx * 6.6, 38.5, ucZ + 3 + dz * 6.6); });
    add(new THREE.TorusGeometry(3, 0.7, 6, 16, Math.PI), M.ucStone, kcX, 4, ucZ + 9.6, { cast: false });
    box(5.2, 4, 0.5, M.slateDark, kcX, 0, ucZ + 9.5, { cast: false });
    // west end: round tower
    cyl(5, 5, 22, 16, M.ucStone, kcX - 46, 0, ucZ + 4); add(new THREE.ConeGeometry(6, 9, 16), M.slate, kcX - 46, 26.5, ucZ + 4);

    // Soldiers' Tower (1924): Gothic memorial bell tower beside Hart House
    const stX = kcX + 56, stZ = -1094, gs = M.greyStone;
    bld(F.stone, stX, 0, stZ, 8, 40, 8, 0xAEA79C);
    battlements(gs, stX, stZ, 8, 8, 40, 1.6, 0.9);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dz]) => { deco('box', gs, stX + dx * 4.4, 21, stZ + dz * 4.4, 1.4, 42, 1.4); deco('cone', M.greyStone, stX + dx * 4.4, 44, stZ + dz * 4.4, 1.6, 4, 1.6); });
    for (let s = 0; s < 4; s++) { const a = s * Math.PI / 2; deco('box', M.slateDark, stX + Math.sin(a) * 4.05, 33, stZ + Math.cos(a) * 4.05, Math.abs(Math.cos(a)) * 2 + 0.2, 7, Math.abs(Math.sin(a)) * 2 + 0.2); }

    // Hart House (1919): Collegiate Gothic quadrangle
    const hhX = kcX + 84, hhZ = -1122;
    [[0, -18, 56, 10], [0, 18, 56, 10], [-24, 0, 10, 28], [24, 0, 10, 28]].forEach(([dx, dz, w, d]) => { bld(F.stone, hhX + dx, 0, hhZ + dz, w, 13, d, 0xA89C88); roof(w, d, 6, M.slate, hhX + dx, 13, hhZ + dz); });
    flat(36, 24, M.park, hhX, hhZ, 0.4);

    // Convocation Hall (1907): drum, copper dome, Ionic portico facing the circle
    const chX = kcX + 58, chZ = -935, face = Math.atan2(kcZ - chZ, kcX - chX);
    cyl(17, 17, 13, 40, tint(F.stone, 0xD2B48C), chX, 0, chZ);
    cyl(15.5, 15.5, 3, 40, M.buff, chX, 13, chZ);
    add(new THREE.SphereGeometry(15.5, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.copper, chX, 16, chZ, { scale: [1, 0.55, 1] });
    cyl(2.5, 2.5, 3, 12, M.copper, chX, 24, chZ);
    const por = new THREE.Group(); por.position.set(chX + Math.cos(face) * 19, 0, chZ + Math.sin(face) * 19); por.rotation.y = -face + Math.PI / 2; scene.add(por);
    add(new THREE.BoxGeometry(16, 1.4, 8), M.buff, 0, 0.7, 0, { parent: por });
    for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.6, 0.7, 10, 12), M.white, -6.5 + i * 2.6, 6.4, 2.8, { parent: por });
    add(new THREE.BoxGeometry(16, 1.6, 8), M.white, 0, 12.2, 0, { parent: por });
    add(roofGeo(16, 8, 3.5, true), M.white, 0, 13, 0, { parent: por });
    // Simcoe Hall (south of Con Hall) and the Medical Sciences Building (brutalist)
    bld(F.stone, -190, 0, -912, 34, 13, 14, 0xD6C7AF);
    bld(F.stone, kcX + 95, 0, -965, 40, 18, 36, 0xB8B0A4); bld(F.stone, kcX + 105, 0, -982, 8, 30, 8, 0xB8B0A4);
    // Gerstein Library (Sigmund Samuel building) on the east side
    bld(F.brick, kcX + 80, 0, -1030, 30, 14, 34, 0xA4705A); roof(30, 34, 8, M.slate, kcX + 80, 14, -1030);
    // Knox College on the west side, along St George St
    const kxX = kcX - 75;
    bld(F.stone, kxX, 0, -1010, 18, 14, 76, 0xA89E8E); roof(18, 76, 8, M.slate, kxX, 14, -1010);
    bld(F.stone, kxX + 3, 0, -1010, 9, 30, 9, 0xA89E8E); battlements(M.greyStone, kxX + 3, -1010, 9, 9, 30, 1.8, 0.9);
    pyramid(7, 10, M.slate, kxX + 3, 31, -1010);
    // Robarts Library (the "peacock") and Trinity College further north
    const rbX = -365, rbZ = -1215;
    const rbM = tint(F.stone, 0xB5ADA2);
    prism([[rbX - 34, rbZ + 28], [rbX + 34, rbZ + 28], [rbX, rbZ - 32]], 10, rbM, 0);
    prism([[rbX - 24, rbZ + 20], [rbX + 24, rbZ + 20], [rbX, rbZ - 22]], 34, rbM, 0);
    prism([[rbX - 10, rbZ + 9], [rbX + 10, rbZ + 9], [rbX, rbZ - 9]], 44, rbM, 0);
    bld(F.brick, -130, 0, -1225, 70, 13, 16, 0xB0805E); roof(70, 16, 7, M.slate, -130, 13, -1225);
    bld(F.brick, -130, 0, -1222, 10, 24, 10, 0xB0805E);
    [-1, 1].forEach(s => { cyl(1.4, 1.4, 6, 8, M.copper, -130 + s * 4, 24, -1218); add(new THREE.SphereGeometry(1.8, 10, 8), M.copper, -130 + s * 4, 31, -1218); });
  })();
  // Royal Ontario Museum and its Crystal at Bloor & Queen's Park
  bld(F.stone, -110, 0, -1316, 70, 16, 28, 0xCDBFA8); roof(70, 28, 7, M.slate, -110, 16, -1316);
  const romM = std(0xD8DCDD, { metalness: 0.5, roughness: 0.35 });
  [[-128, 0.4, 0.3], [-112, -0.3, -0.2], [-96, 0.25, 0.35]].forEach(([x, rz, rx], i) => { const c = box(16, 22, 14, romM, x, 4, -1332 - i * 1.5); c.rotation.z = rz; c.rotation.x = rx; });

  // warm floodlights that come on at night (University College, the Legislature, City Hall)
  const floodMat = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.35, 'rgba(255,255,255,.45)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0xFFB476, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  })();
  const floods = [[kcX, -1040, 230], [0, -985, 200], [160, -425, 180]].map(([x, z, d]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(d * 1.2, d * 1.2), floodMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.8, z); m.renderOrder = 2; scene.add(m); return m; });

  /* ================= city fill: blocks between real streets ================= */
  const keepOut = [
    [-210, -30, 40, 205], [-140, 92, -26, 16], [-330, -195, 45, 200], [85, 245, -30, 62], [8, 92, -100, -36], [95, 225, -102, -36], [95, 225, -182, -108], [148, 226, -252, -188],
    [236, 312, -252, -188], [236, 312, -182, -108], [236, 312, -100, -36], [236, 312, -312, -265], [130, 335, 90, 140], [-145, -78, -178, -112],
    [96, 226, -510, -382], [92, 228, -370, -298], [20, 96, -445, -382], [236, 316, -462, -382], [-82, -18, -370, -318], [-60, -20, -405, -382],
    [-255, -155, -720, -604], [-148, -112, -640, -608], [-20, 125, -870, -620], [-130, -18, -870, -620],
    [-98, 98, -1365, -878], [-320, -95, -1170, -885], [-400, -328, -1250, -1180], [-170, -90, -1240, -1205], [-150, -70, -1345, -1290]
  ];
  const blocked = (x0, x1, z0, z1) => keepOut.some(([a, b, c, d]) => x1 > a && x0 < b && z1 > c && z0 < d);
  const zone = (x, z) => {
    if (z > 205) return 'harbour';
    if (z > 55) return x < -320 ? 'cityplace' : 'south';
    if (z > -380 && x > 85 && x < 430) return 'fin';
    if (z > -380 && x < -20) return 'king';
    if (z > -380) return 'east';
    if (z > -880 && x > 140) return 'bay';
    if (z > -880 && x < -160) return 'grange';
    if (z > -880) return 'hosp';
    if (x < -300) return 'campus';
    if (x > 90) return 'yorkville';
    return 'campus';
  };
  const bricks = [0xA0573F, 0x8E4A36, 0xB86F52, 0xC9A27C, 0x7E5A48, 0xD8C3A5, 0x9A6B55];
  const condoFrames = [0xE9ECEC, 0xD9DFE2, 0xC4CDD2, 0xF2EFEA];
  const officeFrames = [0x9AA6AE, 0x7F8C94, 0xB8BEC2, 0x5F6A72, 0xC9C2B4];
  function fillLot(x0, x1, z0, z1, seed) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, k = rnd(cx * 0.37 + seed, cz * 0.21);
    const zn = zone(cx, cz), r2 = rnd(k * 9.1, seed), pick = a => a[Math.floor(rnd(k, cx) * a.length)];
    const tower = (style, podH, podStyle, podCol, th, frame) => {
      bld(podStyle, cx, 0, cz, w, podH, d, podCol);
      const tw = Math.min(w * 0.7, 26 + r2 * 6), td = Math.min(d * 0.7, 22 + r2 * 6);
      const ox = (rnd(k, 3) - 0.5) * (w - tw) * 0.8, oz = (rnd(k, 4) - 0.5) * (d - td) * 0.8;
      bld(style, cx + ox, podH, cz + oz, tw, th, td, frame, rnd(k, 8) > 0.85 ? 0.15 : 0);
      bld(F.stone, cx + ox, podH + th, cz + oz, tw * 0.4, 3, td * 0.4, 0x9E968C);
    };
    const rows = (hMin, hMax, n) => { // narrow Victorian / warehouse frontages
      for (let i = 0; i < n; i++) {
        const a = x0 + w * i / n, b = x0 + w * (i + 1) / n, h = hMin + rnd(a, k) * (hMax - hMin);
        bld(F.brick, (a + b) / 2, 0, cz, b - a - 0.6, h, d, bricks[Math.floor(rnd(a, z0) * bricks.length)]);
      }
    };
    switch (zn) {
      case 'fin': {
        const dist = Math.hypot(cx - 220, cz + 200), h = 45 + 95 * Math.exp(-dist / 170) + r2 * 30;
        if (r2 > 0.3) bld(F.office, cx, 0, cz, w, h, d, pick(officeFrames)); else tower(F.office, 10, F.stone, 0xC9C2B4, h, pick(officeFrames));
        break;
      }
      case 'south': tower(r2 > 0.5 ? F.condo : F.condo2, 10, F.office, 0xBFC6CA, 70 + r2 * 55, pick(condoFrames)); break;
      case 'cityplace': if (k < 0.15) break; tower(r2 > 0.4 ? F.condo : F.condo2, 8, F.brick, 0xC9A27C, 50 + r2 * 60, pick(condoFrames)); break;
      case 'harbour': if (r2 > 0.55) tower(F.condo, 8, F.brick, 0xD8C3A5, 20 + r2 * 40, pick(condoFrames)); else bld(F.brick, cx, 0, cz, w, 8 + r2 * 18, d, pick(bricks)); break;
      case 'king': if (r2 > 0.55) tower(r2 > 0.75 ? F.condo : F.condo2, 10, F.brick, pick(bricks), 35 + r2 * 60, pick(condoFrames)); else rows(7, 16, 2 + Math.floor(rnd(k, 5) * 3)); break;
      case 'east': if (r2 > 0.6) bld(F.office, cx, 0, cz, w, 35 + r2 * 60, d, pick(officeFrames)); else rows(8, 20, 2 + Math.floor(rnd(k, 5) * 2)); break;
      case 'bay': if (r2 > 0.4) tower(F.condo2, 9, F.stone, 0xCFC4B4, 40 + r2 * 85, pick(condoFrames)); else bld(F.stone, cx, 0, cz, w, 14 + r2 * 20, d, pick(bricks)); break;
      case 'grange': rows(5, 12, 3 + Math.floor(rnd(k, 5) * 3)); break;
      case 'hosp': bld(r2 > 0.5 ? F.stone : F.office, cx, 0, cz, w, 18 + r2 * 26, d, r2 > 0.5 ? 0xCFC4B4 : 0x9DB3C0); break;
      case 'yorkville': if (r2 > 0.5) tower(F.condo2, 8, F.brick, pick(bricks), 30 + r2 * 70, pick(condoFrames)); else rows(6, 14, 3); break;
      default: if (r2 > 0.8) bld(F.stone, cx, 0, cz, w, 18 + r2 * 16, d, 0xB8B0A4); else rows(6, 14, 2 + Math.floor(rnd(k, 5) * 2));
    }
  }
  // block edges = street centre lines with their half-widths
  const xLines = [[-760, 0], ...XS, [760, 0]], zLines = [[285, 0], [255, 14], [214, 6], [200, 9], [75, 6], [56, 0], [16, 0], ...ZS.slice(2), [-1500, 0]];
  zLines.sort((a, b) => b[0] - a[0]);
  for (let i = 0; i < xLines.length - 1; i++) for (let j = 0; j < zLines.length - 1; j++) {
    const bx0 = xLines[i][0] + xLines[i][1] / 2 + 3, bx1 = xLines[i + 1][0] - xLines[i + 1][1] / 2 - 3;
    const bz1 = zLines[j][0] - zLines[j][1] / 2 - 3, bz0 = zLines[j + 1][0] + zLines[j + 1][1] / 2 + 3;
    if (bx1 - bx0 < 12 || bz1 - bz0 < 12) continue;
    if (bz0 > 15 && bz1 < 57) continue;                                         // rail corridor
    if (bz0 > 195 && bz1 < 220) continue;                                        // Gardiner / Lake Shore
    if (bz0 > 280) continue;                                                     // the lake
    const nx = Math.max(1, Math.round((bx1 - bx0) / 40)), nz = Math.max(1, Math.round((bz1 - bz0) / 40));
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const x0 = bx0 + (bx1 - bx0) * a / nx + 1.5, x1 = bx0 + (bx1 - bx0) * (a + 1) / nx - 1.5;
      const z0 = bz0 + (bz1 - bz0) * b / nz + 1.5, z1 = bz0 + (bz1 - bz0) * (b + 1) / nz - 1.5;
      if (blocked(x0, x1, z0, z1)) continue;
      if (Math.abs(x0) > 700 || z0 < -1480) continue;
      if (rnd(x0, z0) < 0.05) { flat(x1 - x0, z1 - z0, M.park, (x0 + x1) / 2, (z0 + z1) / 2, 0.36); continue; }  // pocket parks
      fillLot(x0, x1, z0, z1, i * 31 + j);
    }
  }

  /* ================= Toronto Islands, airport, boats ================= */
  const island = (pts, mat, y = 0.6) => prism(pts, y, mat, 0, { cast: false });
  const blob = (cx, cz, rx, rz, n = 18, s = 1) => { const p = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = 1 + (rnd(i, cx + s) - 0.5) * 0.25; p.push([cx + Math.cos(a) * rx * r, cz + Math.sin(a) * rz * r]); } return p; };
  island(blob(-220, 640, 330, 70, 22, 1), M.sand, 0.8); island(blob(-220, 640, 300, 56, 22, 2), M.park, 1.2);
  island(blob(240, 610, 240, 58, 20, 3), M.sand, 0.8); island(blob(240, 610, 215, 46, 20, 4), M.park, 1.2);
  island(blob(-690, 600, 190, 70, 18, 5), M.sand, 0.8); island(blob(-690, 600, 170, 56, 18, 6), M.park2, 1.2);
  flat(300, 14, M.road, -690, 600, 1.3); flat(200, 10, M.road, -700, 625, 1.3, { rz: 0.5 });
  box(30, 6, 14, M.white, -640, 0, 560);
  // ferry + sailboats
  const boats = [];
  [[-150, 420, 0], [110, 470, 1], [-420, 380, 2], [330, 520, 3], [-10, 760, 4]].forEach(([x, z, i]) => {
    const g = new THREE.Group(); g.position.set(x, 0.6, z); g.rotation.y = i * 1.3; scene.add(g); boats.push(g);
    if (i === 0) { add(new THREE.BoxGeometry(26, 3, 9), M.white, 0, 1.5, 0, { parent: g }); add(new THREE.BoxGeometry(16, 3, 7), M.coral, 0, 4.5, 0, { parent: g }); }
    else { add(new THREE.BoxGeometry(9, 1.6, 3), M.white, 0, 0.8, 0, { parent: g }); const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(4, 0); s.lineTo(0, 10); add(new THREE.ShapeGeometry(s), std(0xFBF6F1, { side: THREE.DoubleSide }), -1, 1.6, 0, { parent: g }); }
  });

  /* ================= trees ================= */
  const trees = [];
  for (let z = -62; z > -868; z -= 15) { trees.push([-2.5, z], [2.5, z - 7]); }                                    // University Ave median
  for (let z = -62; z > -868; z -= 18) { trees.push([-20, z], [20, z - 9]); }                                       // University Ave sidewalks
  for (let i = 0; i < 360; i++) { const a = i * 2.39996, r = Math.sqrt((i + 20) / 380); const x = Math.cos(a) * 84 * r, z = -1120 + Math.sin(a) * 216 * r; if (z < -1065 && z > -1300) trees.push([x, z]); }  // Queen's Park
  for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; trees.push([kcX + Math.cos(a) * 52, kcZ + Math.sin(a) * 58]); trees.push([kcX + Math.cos(a) * 70, kcZ + Math.sin(a) * 76]); }
  for (let i = 0; i < 26; i++) trees.push([-222 + (rnd(i, 1) - 0.5) * 100, -690 + (rnd(i, 2) - 0.5) * 50]);         // Grange Park
  for (let i = 0; i < 18; i++) trees.push([-160 + (rnd(i, 3) - 0.5) * 110, 160 + (rnd(i, 4) - 0.5) * 50]);           // Roundhouse Park
  for (let i = 0; i < 14; i++) trees.push([30 + i * 4.6, -395]);                                                     // Osgoode lawn
  for (let i = 0; i < 70; i++) trees.push([-1010 + rnd(i, 5) * 1500, 590 + rnd(i, 6) * 80]);                         // islands
  for (let z = -890; z > -1340; z -= 14) trees.push([-310, z], [-330, z - 7]);                                   // St George St
  for (let x = -300; x < -95; x += 14) trees.push([x, -1143], [x + 7, -1158]);                                     // Hoskin Ave
  for (let z = -1170; z > -1300; z -= 9) trees.push([-80 + Math.sin(z * 0.05) * 4, z]);                             // Philosopher's Walk
  for (let i = 0; i < 16; i++) trees.push([-205 + (rnd(i, 11) - 0.5) * 80, -1112 + (rnd(i, 12) - 0.5) * 30]);        // UC quad
  const treeList = trees;
  const tGeo = new THREE.IcosahedronGeometry(1, 1);
  const tm = new THREE.InstancedMesh(tGeo, M.green, treeList.length);
  const tmp = new THREE.Object3D(), col = new THREE.Color();
  const leaf = [0x6E8A5E, 0x7A955F, 0x5F7D52, 0x8AA068, 0xC98B4B, 0x6E8A5E];
  treeList.forEach(([x, z], i) => { const s = 3.4 + rnd(x, z) * 2.6; tmp.position.set(x, s * 1.25, z); tmp.scale.set(s, s * 1.15, s); tmp.rotation.set(0, rnd(z, x) * 6, 0); tmp.updateMatrix(); tm.setMatrixAt(i, tmp.matrix); tm.setColorAt(i, col.set(leaf[Math.floor(rnd(z, i) * leaf.length)])); });
  tm.castShadow = true; tm.receiveShadow = true; scene.add(tm);

  /* ================= GO trains + TTC streetcars ================= */
  const goTrains = [];
  [[27, 1], [41, -1]].forEach(([z, dir], t) => {
    const g = new THREE.Group(); scene.add(g);
    for (let c = 0; c < 10; c++) {
      add(new THREE.BoxGeometry(12.6, 2.6, 3.2), M.goGreen, c * 13, 1.3 + 0.5, 0, { parent: g });
      add(new THREE.BoxGeometry(12.6, 2.4, 3.2), M.goWhite, c * 13, 3.9 + 0.5, 0, { parent: g });
    }
    g.position.set(0, 0, z); goTrains.push({ g, dir, off: t * 700 });
  });
  const cars = [];
  [[-185, 1, 0], [-185, -1, 400], [-375, 1, 200], [-375, -1, 650]].forEach(([z, dir, off]) => {
    const g = new THREE.Group(); scene.add(g);
    add(new THREE.BoxGeometry(15, 2.8, 2.8), M.ttcRed, 0, 2, 0, { parent: g });
    add(new THREE.BoxGeometry(14, 0.8, 2.9), M.white, 0, 1.5, 0, { parent: g });
    g.position.set(0, 0, z + dir * 2.6); cars.push({ g, dir, off });
  });

  /* ================= street lights (night) ================= */
  const lamps = [];
  for (let z = -40; z > -870; z -= 14) lamps.push(-17, 3.5, z, 17, 3.5, z);
  [-30, -185, -375, -600, -880].forEach(z => { for (let x = -640; x <= 640; x += 16) lamps.push(x, 3.5, z - 7, x, 3.5, z + 7); });
  [-150, 90, 230, 320].forEach(x => { for (let z = 40; z > -870; z -= 16) lamps.push(x - 6, 3.5, z); });
  for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2; lamps.push(kcX + Math.cos(a) * 65, 3, kcZ + Math.sin(a) * 71); lamps.push(Math.cos(a) * 96, 3, -1120 + Math.sin(a) * 236); }
  const lampGeo = new THREE.BufferGeometry(); lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  const lampMat = new THREE.PointsMaterial({ color: 0xFFC27A, size: 2.2, transparent: true, opacity: 0, depthWrite: false });
  scene.add(new THREE.Points(lampGeo, lampMat));

  /* ================= floating pixel squares ================= */
  const pxGeo = new THREE.BufferGeometry(), pxCount = 260, pxPos = new Float32Array(pxCount * 3);
  for (let i = 0; i < pxCount; i++) { pxPos[i * 3] = (rnd(i, 1) - 0.5) * 1200 - 100; pxPos[i * 3 + 1] = 40 + rnd(i, 2) * 260; pxPos[i * 3 + 2] = 300 - rnd(i, 3) * 1500; }
  pxGeo.setAttribute('position', new THREE.BufferAttribute(pxPos, 3));
  const pixels = new THREE.Points(pxGeo, new THREE.PointsMaterial({ color: 0xE0623F, size: 2.6, transparent: true, opacity: 0.55 }));
  scene.add(pixels);

  /* ================= build the batched meshes ================= */
  const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
  bSets.forEach((list, mat) => {
    const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
    list.forEach(([x, y0, z, w, h, d, c, ry], i) => { tmp.position.set(x, y0, z); tmp.rotation.set(0, ry, 0); tmp.scale.set(w, h, d); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); im.setColorAt(i, col.set(c)); });
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
  });
  decoSets.forEach(({ kind, mat, list }) => {
    const im = new THREE.InstancedMesh(decoGeos[kind], mat, list.length);
    list.forEach(([x, y, z, sx, sy, sz, ry], i) => { tmp.position.set(x, y, z); tmp.rotation.set(0, ry, 0); tmp.scale.set(sx, sy, sz); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
  });

  /* ================= the Claude starburst over U of T (finale) ================= */
  const burst = new THREE.Group();
  const rayShape = new THREE.Shape();
  rayShape.moveTo(-1.2, 0); rayShape.lineTo(1.2, 0); rayShape.lineTo(5, 26); rayShape.absarc(0, 26, 5, 0, Math.PI, false); rayShape.lineTo(-1.2, 0);
  const rayGeo = new THREE.ShapeGeometry(rayShape, 12); rayGeo.translate(0, 8, 0);
  const rayMats = [new THREE.MeshBasicMaterial({ color: 0xF7A26B, side: THREE.DoubleSide, transparent: true }), new THREE.MeshBasicMaterial({ color: 0xE0623F, side: THREE.DoubleSide, transparent: true })];
  for (let i = 0; i < 12; i++) { const r = new THREE.Mesh(rayGeo, rayMats[i % 2]); r.rotation.z = i / 12 * Math.PI * 2; r.scale.setScalar(i % 2 ? 0.86 : 1); burst.add(r); }
  burst.position.set(kcX, 108, -1125);
  burst.scale.setScalar(0.001);
  scene.add(burst);

  /* ================= FLASH: neon route line, light beams, searchlights, fireworks ================= */
  const fxMats = [];  // shader materials whose uTime / uGlow we drive each frame
  const fxU = () => ({ uTime: { value: 0 }, uGlow: { value: 0 } });

  // glowing route painted along the real streets: lake → CN → Union → Bay → Queen → University → College → King's College Circle
  const routePts = [[-330, 300], [-240, 262], [-150, 255], [-150, 130], [-150, 75], [60, 75], [160, 62], [160, -30], [230, -30], [230, -375], [0, -375], [0, -880], [-215, -880], [-215, -935]];
  (() => {
    const path = new THREE.CurvePath();
    for (let i = 0; i < routePts.length - 1; i++) path.add(new THREE.LineCurve3(new THREE.Vector3(routePts[i][0], 0.7, routePts[i][1]), new THREE.Vector3(routePts[i + 1][0], 0.7, routePts[i + 1][1])));
    const ring = []; for (let i = 0; i <= 48; i++) { const a = Math.PI / 2 + i / 48 * Math.PI * 2; ring.push(new THREE.Vector3(kcX + Math.cos(a) * 65, 0.7, kcZ + Math.sin(a) * 71)); }
    const pts = path.getSpacedPoints(900).concat(ring);
    const pos = [], side = [], dist = [], W = 2.2; let d = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
      const dir = q.clone().sub(o).setY(0).normalize(), n = new THREE.Vector3(-dir.z, 0, dir.x);
      if (i > 0) d += p.distanceTo(pts[i - 1]);
      pos.push(p.x + n.x * W, p.y, p.z + n.z * W, p.x - n.x * W, p.y, p.z - n.z * W); side.push(1, -1); dist.push(d, d);
    }
    const idx = []; for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1)); g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: fxU(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aSide; attribute float aDist; varying float vS; varying float vD; void main(){ vS = aSide; vD = aDist; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; uniform float uGlow; varying float vS; varying float vD;
        void main(){
          float core = 1.0 - smoothstep(0.15, 1.0, abs(vS));
          float chev = fract(vD / 14.0 - uTime * 1.4);
          float dash = smoothstep(0.0, 0.08, chev) * (1.0 - smoothstep(0.35, 0.5, chev));
          float pulse = exp(-pow(fract(vD / 900.0 - uTime * 0.12) * 9.0, 2.0));
          vec3 col = mix(vec3(0.88, 0.38, 0.25), vec3(1.0, 0.75, 0.55), dash);
          float a = core * (0.35 + 0.9 * dash + 2.5 * pulse) * (0.55 + uGlow * 2.4);
          gl_FragColor = vec4(col * a, 1.0);
        }`
    });
    fxMats.push(m);
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 2; scene.add(mesh);
  })();

  // vertical light beams + pulsing ground rings at the stops
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true); beamGeo.translate(0, 0.5, 0);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: fxU(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform float uGlow; varying vec2 vUv;
      void main(){
        float fade = pow(1.0 - vUv.y, 2.2);
        float bands = 0.6 + 0.4 * sin(vUv.y * 60.0 - uTime * 6.0);
        float edge = 0.5 + 0.5 * sin(vUv.x * 6.2832 * 3.0 + uTime);
        gl_FragColor = vec4(vec3(1.0, 0.45, 0.28) * fade * bands * (0.25 + 0.75 * edge) * (0.1 + uGlow * 0.55), 1.0);
      }`
  });
  fxMats.push(beamMat);
  const ringMat = new THREE.ShaderMaterial({
    uniforms: fxU(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform float uGlow; varying vec2 vUv;
      void main(){
        float r = length(vUv - 0.5) * 2.0;
        float w = fract(r - uTime * 0.5);
        float ringA = smoothstep(0.0, 0.05, w) * (1.0 - smoothstep(0.05, 0.18, w)) * (1.0 - r);
        float hard = smoothstep(0.9, 0.94, r) * (1.0 - smoothstep(0.96, 1.0, r));
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.3) * (ringA * 1.4 + hard) * (0.3 + uGlow * 1.1), 1.0);
      }`
  });
  fxMats.push(ringMat);
  [[-330, 300, 9], [-150, 140, 8], [160, -38, 9], [104, -400, 10], [0, -600, 8], [kcX, kcZ, 14]].forEach(([x, z, r], i) => {
    if (i < 5) add(beamGeo, beamMat, x, 0.5, z, { cast: false, receive: false, scale: [r * 0.35, 420, r * 0.35] });
    const ringM = add(new THREE.PlaneGeometry(1, 1), ringMat, x, 0.8, z, { rx: -Math.PI / 2, cast: false, receive: false, scale: [r * 6, r * 6, 1] });
    ringM.renderOrder = 3;
  });

  // sweeping searchlights (City Hall at dusk, U of T at midnight)
  const coneGeo = new THREE.ConeGeometry(1, 1, 32, 1, true); coneGeo.translate(0, -0.5, 0); coneGeo.rotateX(Math.PI); // apex at origin, opening upward
  const searchMat = new THREE.ShaderMaterial({
    uniforms: Object.assign(fxU(), { uDim: { value: 1 } }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uGlow; uniform float uDim; varying float vY; void main(){ float a = pow(1.0 - clamp(vY, 0.0, 1.0), 1.8) * 0.2 * smoothstep(0.35, 0.9, uGlow) * uDim; gl_FragColor = vec4(vec3(1.0, 0.86, 0.7) * a, 1.0); }'
  });
  fxMats.push(searchMat);
  const searchlights = [];
  [[110, -500, 0], [212, -500, 2], [kcX - 80, -1160, 1], [kcX + 80, -1160, 3], [kcX - 120, -1060, 4], [kcX + 130, -1070, 5]].forEach(([x, z, k]) => {
    const pivot = new THREE.Group(); pivot.position.set(x, 1, z); scene.add(pivot);
    const cone = new THREE.Mesh(coneGeo, searchMat); cone.scale.set(15, 560, 15); cone.renderOrder = 4; pivot.add(cone);
    searchlights.push({ pivot, k });
  });

  // fireworks over University College for the finale
  const FW_N = 6, FW_P = 110;
  const fwPos = new Float32Array(FW_N * FW_P * 3), fwCol = new Float32Array(FW_N * FW_P * 3);
  const fwGeo = new THREE.BufferGeometry();
  fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3)); fwGeo.setAttribute('color', new THREE.BufferAttribute(fwCol, 3));
  const fwMat = new THREE.PointsMaterial({ size: 2.6, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  fwMat.color.setRGB(1.7, 1.7, 1.7);
  const fwPts = new THREE.Points(fwGeo, fwMat); fwPts.frustumCulled = false; scene.add(fwPts);
  const fwPalette = [[1.0, 0.42, 0.25], [1.0, 0.68, 0.42], [1.0, 0.93, 0.85], [0.95, 0.3, 0.45], [1.0, 0.55, 0.2]];
  const bursts = Array.from({ length: FW_N }, () => ({ t: 99, c: [1, 1, 1], o: new THREE.Vector3(), v: [] }));
  let fwNext = 0;
  function launch(b) {
    b.t = 0; b.c = fwPalette[Math.floor(Math.random() * fwPalette.length)];
    b.o.set(kcX + (Math.random() - 0.5) * 170, 75 + Math.random() * 70, kcZ - 110 - Math.random() * 90);
    b.v = Array.from({ length: FW_P }, () => { const u = Math.random() * 2 - 1, a = Math.random() * 6.2832, r = Math.sqrt(1 - u * u), s = 26 + Math.random() * 10; return [r * Math.cos(a) * s, u * s, r * Math.sin(a) * s]; });
  }
  function updateFireworks(dt, active) {
    if (active && performance.now() > fwNext) { const b = bursts.find(x => x.t > 2.2); if (b) launch(b); fwNext = performance.now() + 450 + Math.random() * 700; }
    bursts.forEach((b, bi) => {
      b.t += dt;
      const life = Math.max(0, 1 - b.t / 2.2), drag = 1 - Math.exp(-b.t * 1.6);
      for (let i = 0; i < FW_P; i++) {
        const k = (bi * FW_P + i) * 3, v = b.v[i] || [0, 0, 0];
        fwPos[k] = b.o.x + v[0] * drag / 1.6; fwPos[k + 1] = b.o.y + v[1] * drag / 1.6 - 9 * b.t * b.t; fwPos[k + 2] = b.o.z + v[2] * drag / 1.6;
        const tw = life * life * (0.6 + 0.4 * Math.sin(i * 7.1 + b.t * 30));
        fwCol[k] = b.c[0] * tw; fwCol[k + 1] = b.c[1] * tw; fwCol[k + 2] = b.c[2] * tw;
      }
    });
    fwGeo.attributes.position.needsUpdate = true; fwGeo.attributes.color.needsUpdate = true;
  }

  /* ================= NIGHT CITY DETAIL: light trails, roof beacons, lights to the horizon ================= */
  // moving head/tail-light streaks on the main streets (one merged mesh, animated in the shader)
  (() => {
    const pos = [], aD = [], aL = [], idx = []; let v = 0;
    const lane = (x0, z0, x1, z1, dir, kind, seed) => {
      const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz * 0.45, nz = ux * 0.45;
      pos.push(x0 + nx, 0.55, z0 + nz, x0 - nx, 0.55, z0 - nz, x1 + nx, 0.55, z1 + nz, x1 - nx, 0.55, z1 - nz);
      aD.push(0, 0, L, L); for (let i = 0; i < 4; i++) aL.push(dir, kind, seed);
      idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); v += 4;
    };
    const road = (x0, z0, x1, z1, w, seed) => {
      const L = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / L * w * 0.22, nz = (x1 - x0) / L * w * 0.22;
      lane(x0 + nx, z0 + nz, x1 + nx, z1 + nz, 1, 0, seed);          // headlights one way
      lane(x0 - nx, z0 - nz, x1 - nx, z1 - nz, -1, 1, seed + 0.37);  // tail lights the other
    };
    ZS.forEach(([z, w, a, b], i) => { if (w >= 12) road(a, z, b, z, w, i * 0.13); });
    XS.forEach(([x, w], i) => { if (x === 0) road(0, -40, 0, -870, w * 0.6, 0.71); else if (w >= 12) road(x, 270, x, -1350, w, 0.3 + i * 0.11); });
    road(-990, 200, 790, 200, 14, 0.52); road(-990, 214, 790, 214, 12, 0.91);   // Gardiner + Lake Shore
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDist', new THREE.Float32BufferAttribute(aD, 1));
    g.setAttribute('aLane', new THREE.Float32BufferAttribute(aL, 3));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: fxU(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aDist; attribute vec3 aLane; varying float vD; varying vec3 vL; varying float vFog; void main(){ vD = aDist; vL = aLane; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFog = smoothstep(2600.0, 600.0, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uTime; uniform float uGlow; varying float vD; varying vec3 vL; varying float vFog;
        void main(){
          float sp = mix(38.0, 30.0, vL.y);
          float f = fract(vD / 34.0 - vL.x * uTime * sp / 34.0 + vL.z * 7.0);
          float car = fract(sin(floor(vD / 34.0 - vL.x * uTime * sp / 34.0 + vL.z * 7.0) * 12.9898) * 43758.5453);
          float streak = smoothstep(0.0, 0.5, f) * (1.0 - smoothstep(0.5, 0.62, f)) * step(0.35, car);
          vec3 c = vL.y < 0.5 ? vec3(1.0, 0.82, 0.55) : vec3(1.0, 0.16, 0.06);
          gl_FragColor = vec4(c * (streak * 1.6 + 0.06) * vFog * smoothstep(0.3, 0.6, uGlow), 1.0);
        }`
    });
    fxMats.push(m);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; scene.add(mesh);
  })();

  // blinking red aviation lights + antennas on the tallest roofs
  (() => {
    const pts = [], ph = [], ants = [];
    bSets.forEach(list => list.forEach(([x, y0, z, w, h, d]) => {
      const top = y0 + h;
      if (top < 62 || w < 10) return;
      const r = rnd(x * 0.3, z * 0.7);
      if (r < 0.45) { const ah = 6 + r * 14; ants.push([x, top + ah / 2, z, 0.45, ah, 0.45]); pts.push(x, top + ah + 0.6, z); ph.push(r * 6.28); }
      else { pts.push(x - w * 0.45, top + 0.8, z - d * 0.45, x + w * 0.45, top + 0.8, z + d * 0.45); ph.push(r * 6.28, r * 6.28); }
    }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('aPh', new THREE.Float32BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: fxU(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aPh; uniform float uTime; varying float vB; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vB = pow(0.5 + 0.5 * sin(uTime * 2.6 + aPh), 6.0); gl_PointSize = clamp(1400.0 / -mv.z, 2.0, 9.0); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying float vB; void main(){ float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(vec3(1.0, 0.12, 0.05) * (0.25 + vB * 2.2) * (1.0 - r * 2.0), 1.0); }'
    });
    fxMats.push(m);
    const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p);
    // antennas on the roofs that carry a single beacon
    if (ants.length) {
      const im = new THREE.InstancedMesh(decoGeos.cyl, M.steel, ants.length);
      ants.forEach(([x, y, z, sx, sy, sz], i) => { tmp.position.set(x, y, z); tmp.rotation.set(0, 0, 0); tmp.scale.set(sx, sy, sz); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
      scene.add(im);
    }
  })();

  // the rest of the city: thousands of cheap stand-in buildings out to the horizon (one instanced draw,
  // Lambert shading, no shadows, windows drawn in the shader and faded to an average before they shimmer)
  (() => {
    const list = [], STEP = 62;
    const clusters = [[0, -3300, 520, 120], [-1150, 80, 380, 70], [1250, 60, 420, 60], [900, -2300, 380, 55], [-1500, -2600, 420, 45], [0, -5000, 700, 130], [-2600, -900, 500, 40], [2500, -1400, 520, 45]];
    for (let gx = -4400; gx <= 4400; gx += STEP) for (let gz = 250; gz >= -5600; gz -= STEP) {
      if (Math.abs(gx) < 770 && gz > -1500) continue;                      // modelled downtown
      if (gz > 120 && Math.abs(gx) < 770) continue;
      const shore = 230 + Math.sin(gx * 0.0011) * 60 - Math.abs(gx) * 0.03;  // ragged shoreline east and west
      if (gz > shore) continue;
      const r = rnd(gx * 0.013, gz * 0.017), dist = Math.hypot(gx, gz + 600);
      if (dist > 4300) continue;                                           // fully in the haze past here
      if (r > 0.9 - Math.min(0.45, dist / 9000)) continue;
      let h = 6 + Math.pow(rnd(gz, gx), 2.6) * 34, tall = 0;
      clusters.forEach(([cx, cz, rad, hh]) => { const k = Math.exp(-Math.hypot(gx - cx, gz - cz) / rad); if (rnd(gx, gz * 3.1) < k * 1.3) { h = Math.max(h, hh * (0.4 + rnd(gz, gx * 1.7) * 0.9)); tall = 1; } });
      const n = h > 40 || dist > 2600 ? 1 : 1 + Math.floor(rnd(gx, 7) * 2);
      for (let i = 0; i < n; i++) {
        const w = n === 1 ? 22 + rnd(gx, gz + i) * 22 : 14 + rnd(gx + i, gz) * 12, d = n === 1 ? 20 + rnd(gz, gx + i) * 22 : 16 + rnd(gz + i, gx) * 16;
        const ox = n === 1 ? (rnd(i, gx) - 0.5) * 8 : (i - (n - 1) / 2) * 20, oz = (rnd(gz, i) - 0.5) * 10;
        list.push([gx + ox, gz + oz, w, n === 1 ? h : h * (0.5 + rnd(i, gz) * 0.6), d, rnd(gx + i, gz - i)]);
      }
    }
    const farMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    farMat.onBeforeCompile = sh => {
      sh.uniforms.uNight = U_NIGHT;
      sh.vertexShader = 'varying vec3 vFP; varying vec3 vFN; varying vec4 vFI;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 fp = vec4(transformed, 1.0); vec3 fn = objectNormal; vFI = vec4(0.0);
        #ifdef USE_INSTANCING
          fp = instanceMatrix * fp; fn = mat3(instanceMatrix) * fn;
          vFI = vec4(instanceMatrix[3].xz, length(instanceMatrix[1].xyz), position.y);
        #endif
        vFP = (modelMatrix * fp).xyz; vFN = normalize(fn);`);
      sh.fragmentShader = 'uniform float uNight; varying vec3 vFP; varying vec3 vFN; varying vec4 vFI;\nfloat gH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float gWall = 1.0 - step(0.5, abs(vFN.y));
          vec2 gT = normalize(vec2(-vFN.z, vFN.x) + vec2(1e-4, 0.0));
          vec2 gUV = vec2(dot(vFP.xz, gT) / 1.7, vFP.y / 1.9);
          vec2 gC = floor(gUV), gF = fract(gUV), gW = max(fwidth(gUV), vec2(1e-4));
          float gAA = clamp(1.0 - (max(gW.x, gW.y) - 0.22) * 2.2, 0.0, 1.0);
          float gWin = mix(0.33, step(0.22, gF.x) * step(gF.x, 0.78) * step(0.25, gF.y) * step(gF.y, 0.8), gAA) * gWall * step(1.0, vFP.y);
          float gId = gH(floor(vFI.xy * 0.3));
          float gHero = step(gId, 0.07) * step(30.0, vFI.z);
          diffuseColor.rgb *= mix(0.3, 0.18, gWin) * mix(0.55, 1.0, gWall);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float gP = 0.55 * gH(vec2(gC.y, gId * 77.0)) + 0.45 * gH(gC + gId * 13.0);
          float gOn = mix(0.12, step(0.7, gP), gAA);
          vec3 gCol = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.82, 0.6), gH(gC * 1.7 + gId));
          totalEmissiveRadiance += gCol * gWin * gOn * uNight * 0.5 * (1.0 - gHero);
          totalEmissiveRadiance += vec3(0.85, 0.13, 0.03) * gHero * gWall * (0.25 + 0.5 * vFI.w + gWin * 0.5) * min(uNight, 1.0);
          float gTop = 1.0 - smoothstep(0.4, 0.4 + fwidth(vFP.y) * 1.5 + 0.02, abs(vFP.y - vFI.z + 0.8));
          totalEmissiveRadiance += vec3(1.0, 0.5, 0.18) * gTop * gWall * step(gId, 0.35) * step(25.0, vFI.z) * 1.6 * min(uNight, 1.0);`);
    };
    farMat.customProgramCacheKey = () => 'far-city-v1';
    const im = new THREE.InstancedMesh(boxGeo, farMat, list.length);
    const tints = [0x3E4A5A, 0x465060, 0x3A4450, 0x4A4E58, 0x4C4648, 0x36404E];
    list.forEach(([x, z, w, h, d, r], i) => { tmp.position.set(x, 0, z); tmp.rotation.set(0, 0, 0); tmp.scale.set(w, h, d); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); im.setColorAt(i, col.set(tints[Math.floor(r * tints.length)])); });
    im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false;
    im.renderOrder = 1;   // drawn after downtown so hidden fragments are rejected by the depth test
    scene.add(im); window.__far = im;
    window.__farCount = list.length;
  })();

  // the rest of the city: street-grid lights stretching to the horizon, beyond the modelled blocks
  (() => {
    const N = 16000, pos = new Float32Array(N * 3), colr = new Float32Array(N * 3);
    const warm = [[1.0, 0.62, 0.3], [1.0, 0.78, 0.5], [1.0, 0.45, 0.18], [0.9, 0.85, 0.75]];
    let n = 0, guard = 0;
    while (n < N && guard++ < N * 6) {
      let x = (Math.random() * 2 - 1) * 4200, z = 260 - Math.random() * 5200;
      if (Math.abs(x) < 760 && z > -1480) continue;               // modelled downtown
      if (z > 220 && Math.abs(x) < 4200) continue;                   // lake
      if (Math.random() < 0.7) { if (Math.random() < 0.5) x = Math.round(x / 70) * 70; else z = Math.round(z / 70) * 70; }  // along streets
      const c = warm[Math.floor(Math.random() * warm.length)], b = 0.4 + Math.random() * 0.9;
      pos[n * 3] = x; pos[n * 3 + 1] = 1.5 + Math.random() * (Math.random() < 0.08 ? 30 : 3); pos[n * 3 + 2] = z;
      colr[n * 3] = c[0] * b; colr[n * 3 + 1] = c[1] * b; colr[n * 3 + 2] = c[2] * b; n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(colr.subarray(0, n * 3), 3));
    const m = new THREE.PointsMaterial({ size: 2.6, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p);
  })();

  /* ================= UTMIST logo firework (University Ave stop) ================= */
  // Paste the real UTMIST logo here as a data URL (PNG or SVG, transparent background).
  // Until then the firework spells the name in the site's type.
  const UTMIST_LOGO = window.UTMIST_LOGO || null;
  const LOGO_STOP = 4, LG_N = 5200, LG_GLITTER = 420, LG_SIZE = 330;
  const lgC = new THREE.Vector3(kcX + 10, 190, kcZ - 40);           // burst point, high over King's College Circle
  const lgFrom = new THREE.Vector3(kcX + 10, 4, kcZ - 20);          // launch from the front field
  const lgPos = new Float32Array(LG_N * 3), lgCol = new Float32Array(LG_N * 3);
  const lgGeo = new THREE.BufferGeometry();
  lgGeo.setAttribute('position', new THREE.BufferAttribute(lgPos, 3)); lgGeo.setAttribute('color', new THREE.BufferAttribute(lgCol, 3));
  const lgMat = new THREE.PointsMaterial({ size: 2.2, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const lgPts = new THREE.Points(lgGeo, lgMat); lgPts.frustumCulled = false; lgPts.visible = false; scene.add(lgPts);
  const lgT = [], lgTc = [], lgRnd = [];
  let lgAspect = 2.9;
  for (let i = 0; i < LG_N; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.2832, r = Math.sqrt(1 - u * u); lgRnd.push([r * Math.cos(a), u, r * Math.sin(a), Math.random()]); }
  function sampleLogo(draw, aspect) {
    lgAspect = aspect;
    const W = 420, H = Math.round(W / aspect), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d'); draw(cx, W, H);
    const d = cx.getImageData(0, 0, W, H).data, hits = [];
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const k = (y * W + x) * 4; if (d[k + 3] > 140) hits.push([x, y, d[k], d[k + 1], d[k + 2]]); }
    if (!hits.length) return;
    lgT.length = 0; lgTc.length = 0;
    for (let i = 0; i < LG_N - LG_GLITTER; i++) {
      const h = hits[Math.floor(Math.random() * hits.length)];
      lgT.push([(h[0] / W - 0.5) * LG_SIZE, (0.5 - h[1] / H) * LG_SIZE / aspect]);
      let c = [h[2] / 255, h[3] / 255, h[4] / 255];
      if (c[0] + c[1] + c[2] < 0.6) c = [1, 0.55, 0.35];               // dark logo ink reads as coral fire against the night
      lgTc.push(c.map(v => 0.18 + v * 1.0));   // kept below the bloom blow-out so the letters stay crisp
    }
  }
  const sampleText = () => sampleLogo((cx, W, H) => {
    const g = cx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#FF6A3D'); g.addColorStop(0.5, '#FFD2A8'); g.addColorStop(1, '#FF4F7E');
    cx.fillStyle = g; cx.font = `900 ${Math.round(H * 0.78)}px "Space Grotesk", "Arial Black", sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText('UTMIST', W / 2, H * 0.54);
  }, 2.9);
  if (UTMIST_LOGO) {
    const img = new Image();
    img.onload = () => { const a = (img.naturalWidth || 1) / (img.naturalHeight || 1); sampleLogo((cx, W, H) => cx.drawImage(img, 0, 0, W, H), a); };
    img.onerror = sampleText; img.src = UTMIST_LOGO;
  }
  sampleText();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!UTMIST_LOGO) sampleText(); });

  const logoFw = { t: -1, next: 0, look: new THREE.Vector3(), w: 0, k: 1 };
  const lgRight = new THREE.Vector3(), lgUp = new THREE.Vector3(), lgTmp = new THREE.Vector3();
  function logoBasis(eye) {                                         // logo faces the drone
    const f = lgTmp.copy(eye).sub(lgC).normalize();
    lgRight.crossVectors(new THREE.Vector3(0, 1, 0), f).normalize(); lgUp.crossVectors(f, lgRight).normalize();
  }
  // where the camera should aim so the burst sits clear of the text panel
  // free screen area for the logo: right of the text panel on desktop, between HUD and panel on phones.
  // Measured from the real layout so the panel never covers the firework, whatever the window size.
  function logoSlot() {
    const W = innerWidth, H = innerHeight, portrait = W < H * 0.9;
    const rect = el => { const r = el && el.getBoundingClientRect(); return r && r.width > 0 ? r : null; };
    const panel = rect(panels[LOGO_STOP]), hud = rect(document.querySelector('.hud')), route = rect(document.getElementById('route'));
    let x0, x1, y0, y1;
    if (portrait) { x0 = 14; x1 = W - 14; y0 = (hud ? hud.bottom : H * 0.2) + 14; y1 = (panel ? panel.top : H * 0.5) - 86; }
    else {
      x0 = (panel ? panel.right : W * 0.42) + 28; x1 = (route ? route.left : W - 170) - 24;
      y0 = (hud ? hud.bottom : 220) + 18; y1 = Math.min(H * 0.74, (panel ? panel.bottom : H * 0.7)) - 74;
    }
    if (x1 - x0 < 160) { x0 = W * 0.5; x1 = W - 20; }
    if (y1 - y0 < 60) { y0 = H * 0.12; y1 = H * 0.4; }
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }
  function layoutLogo() {
    const sl = logoFw.slot = logoSlot(), eye = posFor(STOPS[LOGO_STOP]);
    const tv = Math.tan(THREE.MathUtils.degToRad(50) / 2), worldPerPx = 2 * eye.distanceTo(lgC) * tv / innerHeight;
    const wPx = Math.min(sl.w * 0.92, sl.h * 0.92 * lgAspect, 760);
    logoFw.k = wPx * worldPerPx / LG_SIZE;
    lgMat.size = 2.5 * Math.min(1.2, Math.max(0.8, logoFw.k));
  }
  // where the camera should aim so the burst lands in that slot
  function logoLook(eye) {
    const sl = logoFw.slot || logoSlot();
    const dist = eye.distanceTo(lgC), fwd = lgTmp.copy(lgC).sub(eye).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, fwd);
    const tv = Math.tan(THREE.MathUtils.degToRad(50) / 2);
    const nx = sl.cx / innerWidth * 2 - 1, ny = 1 - sl.cy / innerHeight * 2;
    return lgC.clone().addScaledVector(right, -dist * nx * tv * camera.aspect).addScaledVector(up, -dist * ny * tv);
  }
  addEventListener('resize', () => { if (current === LOGO_STOP) layoutLogo(); });
  const fwLabel = document.getElementById('fwLabel');
  const lblV = new THREE.Vector3();
  function updateLogo(dt, here, now) {
    if (here && logoFw.t < 0 && now > logoFw.next) { logoFw.t = 0; logoBasis(posFor(STOPS[LOGO_STOP])); layoutLogo(); }
    // camera eases over to the firework once the rocket goes up, and stays on it at this stop
    logoFw.w += ((here && logoFw.t >= 0 || here && logoFw.w > 0.01 ? 1 : 0) - logoFw.w) * (1 - Math.exp(-dt * (here ? 1.1 : 3)));
    if (!here && logoFw.t > 10.5) logoFw.t = -1;
    let show = 0;
    if (logoFw.t >= 0) {
      const t = (logoFw.t += dt);
      lgPts.visible = true;
      const RISE = 1.15, FORM = 1.0, HOLD = 6.5, FALL = 1.8;
      if (t > RISE + FORM + 1.0) logoFw.seen = true;   // logo fully formed and shown for 1 s: the visitor may scroll on
      for (let i = 0; i < LG_N; i++) {
        const k = i * 3, r = lgRnd[i], glitter = i >= LG_N - LG_GLITTER;
        let x, y, z, b = 0, cr = 1, cg = 0.8, cb = 0.6;
        if (t < RISE) {                                             // rocket + spark trail
          const e = 1 - Math.pow(1 - t / RISE, 2), lag = r[3] * 0.22;
          const tt = Math.max(0, e - lag);
          x = lgFrom.x + (lgC.x - lgFrom.x) * tt + r[0] * 1.5 * lag * 10; y = lgFrom.y + (lgC.y - lgFrom.y) * tt; z = lgFrom.z + (lgC.z - lgFrom.z) * tt + r[2] * 1.5 * lag * 10;
          b = i < 300 ? (1 - r[3]) * 1.6 : 0; cr = 1.4; cg = 0.9; cb = 0.55;
        } else {
          const u = t - RISE;
          if (glitter) {                                            // outer shell of glitter
            const e = 1 - Math.exp(-u * 2.2), sp = 150 + r[3] * 60;
            x = lgC.x + r[0] * sp * e; y = lgC.y + r[1] * sp * e - 14 * u * u; z = lgC.z + r[2] * sp * e;
            b = Math.max(0, 1 - u / 2.4) * (0.5 + 0.5 * Math.sin(i * 3.7 + u * 40)) * 1.8; cr = 1.6; cg = 1.1; cb = 0.7;
          } else {
            const T0 = lgT[i] || [0, 0], T = [T0[0] * logoFw.k, T0[1] * logoFw.k], c = lgTc[i] || [1.6, 1, 0.7];
            const e = Math.min(1, u / FORM), ee = 1 - Math.pow(1 - e, 4);
            const sc = r[3] * 40 * Math.sin(Math.PI * e);           // scatter that collapses into the shape
            const fall = Math.max(0, u - FORM - HOLD), g = 10 * fall * fall;
            x = lgC.x + (lgRight.x * T[0] + lgUp.x * T[1]) * ee + r[0] * sc + r[0] * fall * 14;
            y = lgC.y + (lgRight.y * T[0] + lgUp.y * T[1]) * ee + r[1] * sc - g;
            z = lgC.z + (lgRight.z * T[0] + lgUp.z * T[1]) * ee + r[2] * sc + r[2] * fall * 14;
            const tw = 0.86 + 0.14 * Math.sin(i * 12.9 + u * 18);
            b = Math.min(1, u * 3) * Math.max(0, 1 - fall / FALL) * tw; cr = c[0]; cg = c[1]; cb = c[2];
            if (u < 0.25) { cr = cg = cb = 1.6; }                      // white flash at the moment of burst
          }
          show = Math.min(1, Math.max(0, (u - FORM * 0.6) * 2)) * Math.max(0, 1 - Math.max(0, u - FORM - HOLD) / 1.0);
        }
        lgPos[k] = x; lgPos[k + 1] = y; lgPos[k + 2] = z;
        lgCol[k] = cr * b; lgCol[k + 1] = cg * b; lgCol[k + 2] = cb * b;
      }
      lgGeo.attributes.position.needsUpdate = true; lgGeo.attributes.color.needsUpdate = true;
      if (t > RISE + FORM + HOLD + FALL) { logoFw.t = -1; lgPts.visible = false; logoFw.next = now + (here ? 1600 : 0); }
    }
    // "Co-hosted by UTMIST" hangs under the burst
    if (fwLabel) {
      camera.updateMatrixWorld(); lblV.copy(lgC).addScaledVector(lgUp, -LG_SIZE * logoFw.k / lgAspect / 2 - 26 * logoFw.k).project(camera);
      const vis = here ? show : 0;
      fwLabel.style.opacity = vis.toFixed(3);
      fwLabel.style.transform = `translate(-50%, -50%) translate(${((lblV.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - lblV.y) / 2 * innerHeight).toFixed(1)}px) scale(${(0.9 + vis * 0.1).toFixed(3)})`;
    }
  }

  /* ================= bloom post-processing (neon glow) ================= */
  const post = (() => {
    const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false };
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), qScene = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; qScene.add(quad);
    const sm = (u, fs) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false });
    const bright = sm({ tex: { value: null }, thr: { value: 1 } }, `uniform sampler2D tex; uniform float thr; varying vec2 vUv;
      vec3 safe(vec3 c){
        #if __VERSION__ >= 300
          if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
        #endif
        if (!(c.r + c.g + c.b < 1e4)) return vec3(0.0);
        return clamp(c, 0.0, 24.0); }
      void main(){ vec3 c = safe(texture2D(tex, vUv).rgb); float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(thr, thr + 0.4, l), 1.0); }`);
    const blur = sm({ tex: { value: null }, dir: { value: new THREE.Vector2() } }, `uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tex, vUv).rgb * 0.227027;
        c += (texture2D(tex, vUv + dir * 1.3846).rgb + texture2D(tex, vUv - dir * 1.3846).rgb) * 0.316216;
        c += (texture2D(tex, vUv + dir * 3.2308).rgb + texture2D(tex, vUv - dir * 3.2308).rgb) * 0.070270;
        gl_FragColor = vec4(c, 1.0); }`);
    const comp = sm({ tex: { value: null }, b1: { value: null }, b2: { value: null }, str: { value: 0.5 }, ab: { value: 0 } }, `uniform sampler2D tex; uniform sampler2D b1; uniform sampler2D b2; uniform float str; uniform float ab; varying vec2 vUv;
      vec3 safe(vec3 c){
        #if __VERSION__ >= 300
          if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
        #endif
        if (!(c.r + c.g + c.b < 1e4)) return vec3(0.0);
        return clamp(c, 0.0, 24.0); }
      void main(){
        vec2 o = (vUv - 0.5) * ab;
        vec3 c = vec3(safe(texture2D(tex, vUv + o).rgb).r, safe(texture2D(tex, vUv).rgb).g, safe(texture2D(tex, vUv - o).rgb).b);
        c += str * (safe(texture2D(b1, vUv).rgb) * 0.7 + safe(texture2D(b2, vUv).rgb) * 1.1);
        gl_FragColor = vec4(c, 1.0);
        #ifdef TONE_MAPPING
          gl_FragColor.rgb = toneMapping(gl_FragColor.rgb);
        #endif
        gl_FragColor = linearToOutputTexel(gl_FragColor);
      }`);
    let main, h1, h2, q1, q2, W = 1, H = 1, ok = true;
    function size() {
      const v = renderer.getDrawingBufferSize(new THREE.Vector2()); W = v.x; H = v.y;
      [main, h1, h2, q1, q2].forEach(r => r && r.dispose());
      main = new THREE.WebGLRenderTarget(W, H, Object.assign({}, rtOpts, { depthBuffer: true }));
      if (renderer.capabilities.isWebGL2) main.samples = quality.pr > 1.2 ? 2 : 4;
      h1 = new THREE.WebGLRenderTarget(W >> 1, H >> 1, rtOpts); h2 = h1.clone();
      q1 = new THREE.WebGLRenderTarget(W >> 2, H >> 2, rtOpts); q2 = q1.clone();
    }
    size();
    const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qScene, qCam); };
    function render(glow, aberration, sc = scene, cm = camera) {
      if (!ok) { renderer.setRenderTarget(null); renderer.render(sc, cm); return; }
      try {
        // scene goes into an HDR buffer without tone mapping; tone mapping happens once, in the composite
        const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
        renderer.setRenderTarget(main); renderer.render(sc, cm);
        renderer.toneMapping = tm;
        bright.uniforms.thr.value = THREE.MathUtils.lerp(1.7, 1.05, glow); bright.uniforms.tex.value = main.texture; pass(bright, h1);
        blur.uniforms.tex.value = h1.texture; blur.uniforms.dir.value.set(1 / (W >> 1), 0); pass(blur, h2);
        blur.uniforms.tex.value = h2.texture; blur.uniforms.dir.value.set(0, 1 / (H >> 1)); pass(blur, h1);
        blur.uniforms.tex.value = h1.texture; blur.uniforms.dir.value.set(1 / (W >> 2), 0); pass(blur, q1);
        blur.uniforms.tex.value = q1.texture; blur.uniforms.dir.value.set(0, 1 / (H >> 2)); pass(blur, q2);
        blur.uniforms.tex.value = q2.texture; blur.uniforms.dir.value.set(2 / (W >> 2), 0); pass(blur, q1);
        blur.uniforms.tex.value = q1.texture; blur.uniforms.dir.value.set(0, 2 / (H >> 2)); pass(blur, q2);
        Object.assign(comp.uniforms, {}); comp.uniforms.tex.value = main.texture; comp.uniforms.b1.value = h1.texture; comp.uniforms.b2.value = q2.texture;
        comp.uniforms.str.value = THREE.MathUtils.lerp(0.45, 1.15, glow); comp.uniforms.ab.value = aberration;
        pass(comp, null);
      } catch (e) { ok = false; console.warn('bloom disabled', e); }
    }
    // render the city once into the offscreen buffer, with the exact settings of a real frame, so no shader compiles mid-flight
    function warm(sc, cm) {
      const tm = renderer.toneMapping;
      try {
        renderer.toneMapping = THREE.NoToneMapping; renderer.setRenderTarget(ok ? main : null);
        renderer.compile(sc, cm);
        sc.traverse(o => { const ms = o.material ? [].concat(o.material) : []; ms.forEach(m => ['map', 'emissiveMap', 'alphaMap', 'roughnessMap', 'normalMap'].forEach(k => m[k] && m[k].isTexture && renderer.initTexture(m[k]))); });
        renderer.shadowMap.needsUpdate = true; renderer.render(sc, cm);
      } catch (e) { console.warn('warm-up skipped', e); }
      renderer.toneMapping = tm; renderer.setRenderTarget(null);
    }
    return { render, size, warm };
  })();
  function applyQuality() { renderer.setPixelRatio(quality.pr); renderer.setSize(innerWidth, innerHeight, false); post.size(); }
  // frame-time watcher: a long hitch (tab switch, a compile) is ignored, a sustained slow frame rate lowers resolution
  function tuneQuality(now, dtMs) {
    if (dtMs > 200 || quality.locked) return;
    quality.ema += (dtMs - quality.ema) * 0.05; quality.frames++;
    if (quality.frames < 45 || now - quality.last < 1500) return;
    if (quality.ema > 25 && quality.pr > 0.6) { quality.pr = Math.max(0.6, quality.pr * 0.8); quality.last = now; quality.frames = 0; applyQuality(); }
    else if (quality.ema < 12.5 && quality.pr < DPR_MAX && quality.ups < 3) { quality.pr = Math.min(DPR_MAX, quality.pr * 1.15); quality.ups++; quality.last = now; quality.frames = 0; applyQuality(); }
  }

  /* ================= stops ================= */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const STOPS = [
    { name: 'HARBOURFRONT', time: '20:05', pos: V(-330, 38, 470), look: V(-240, 110, 40), pl: V(-150, 80, 85), sky: 0x5F8CA4, top: 0x24435E, hemi: [0x86AACB, 0x2A1E18, 0.8], sun: [0xA9C6E4, 0.5, V(450, 320, 650)], glow: 0.7, hint: 'Scroll to fly to the CN Tower' },
    { name: 'CN TOWER', time: '20:40', pos: V(-40, 170, 200), look: V(-175, 150, 85), pl: V(-150, 128, 85), sky: 0x56829C, top: 0x1F3C56, hemi: [0x80A4C6, 0x2A1E18, 0.78], sun: [0xA9C6E4, 0.48, V(450, 320, 650)], glow: 0.72, hint: 'Scroll to fly down to Union' },
    { name: 'UNION STATION', time: '21:15', pos: V(340, 70, 40), look: V(100, 30, 50), pl: V(60, 18, 55), sky: 0x4A7590, top: 0x1A3550, hemi: [0x7A9CC0, 0x281C16, 0.74], sun: [0xA0BCDC, 0.45, V(450, 320, 650)], glow: 0.78, hint: 'Scroll to fly to City Hall' },
    { name: 'CITY HALL', time: '22:00', pos: V(178, 50, -306), look: V(128, 16, -445), pl: V(161, -30, -400), pp: V(162, 90, -215), sky: 0x3E6682, top: 0x162D46, hemi: [0x7092B8, 0x261A14, 0.7], sun: [0x98B4D6, 0.42, V(450, 320, 650)], glow: 0.85, hint: 'Scroll to fly up University Ave' },
    { name: 'UNIVERSITY AVE', time: '23:00', pos: V(45, 92, -560), look: V(-35, 22, -980), pl: V(0, -8, -950), sky: 0x305470, top: 0x10223A, hemi: [0x6486AE, 0x221812, 0.64], sun: [0x8EAAD0, 0.38, V(450, 320, 650)], glow: 0.92, hint: 'Scroll to land at U of T' },
    { name: 'U OF T', time: '00:00', pos: V(-165, 48, -935), look: V(-250, 40, -1095), pl: V(-215, -12, -1090), sky: 0x24425C, top: 0x0B1828, hemi: [0x587AA2, 0x1E140E, 0.58], sun: [0x88A2C8, 0.34, V(450, 320, 650)], glow: 1.0, hint: 'Scroll up to fly back' }
  ];

  // portrait phones: the panel sits at the bottom, so aim the camera to keep the landmark centred up top
  const isPortrait = () => innerWidth < innerHeight * 0.9;
  const lookFor = st => (isPortrait() && st.pl ? st.pl : st.look);
  const posFor = st => (isPortrait() && st.pp ? st.pp : st.pos);

  /* ================= time-of-day blend ================= */
  let current = 0, flying = false, flight = null, lastArrive = 0, progress = 0;
  const camPos = posFor(STOPS[0]).clone(), camLook = lookFor(STOPS[0]).clone();
  const cA = new THREE.Color(), cB = new THREE.Color();
  const mixColor = (a, b, t) => cA.set(a).lerp(cB.set(b), t).clone();
  let glowNow = 0;
  function applyTime(a, b, t) {
    const A = STOPS[a], B = STOPS[b];
    const sky = mixColor(A.sky, B.sky, t);
    scene.background.copy(sky); scene.fog.color.copy(sky);
    skyU.uHor.value.copy(sky); skyU.uTop.value.copy(mixColor(A.top, B.top, t));
    hemi.color.copy(mixColor(A.hemi[0], B.hemi[0], t));
    hemi.groundColor.copy(mixColor(A.hemi[1], B.hemi[1], t));
    hemi.intensity = THREE.MathUtils.lerp(A.hemi[2], B.hemi[2], t) * 0.62;
    sun.color.copy(mixColor(A.sun[0], B.sun[0], t));
    sun.intensity = THREE.MathUtils.lerp(A.sun[1], B.sun[1], t) * 0.55;   // soft moonlight from the lake side
    sun.userData.offset = A.sun[2].clone().lerp(B.sun[2], t);
    const g = glowNow = THREE.MathUtils.lerp(A.glow, B.glow, t);
    U_NIGHT.value = g * 1.35;
    allMats.forEach(m => { m.envMapIntensity = (m.userData.env ?? 0.4) * (1.25 - g * 0.35); });
    M.coral.emissiveIntensity = 0.6 + g * 3.2;
    lampMat.opacity = Math.max(0, g - 0.1);
    floodMat.opacity = Math.max(0, g - 0.3) * 0.55;
    water.material.color.copy(mixColor(0x2C6272, 0x163A48, g));
    progress = a + (b - a) * t;
    const bg = '#' + sky.getHexString(); if (bg !== applyTime.bg) { applyTime.bg = bg; document.body.style.background = bg; }
    document.body.classList.toggle('night', g > 0.5);
  }
  applyTime(0, 0, 0);

  /* ================= flight ================= */
  const aimer = new THREE.PerspectiveCamera(), aimQ = new THREE.Quaternion(), rollQ = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
  let hoverAmt = 1, snapCam = true;
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function startFlight(from, to, start, dur) {
    const mid = camPos.clone().lerp(posFor(STOPS[to]), 0.5);
    mid.y = Math.max(camPos.y, posFor(STOPS[to]).y) + Math.max(45, camPos.distanceTo(posFor(STOPS[to])) * 0.16);
    // orientation is blended start→end as a quaternion so the camera never swings or snaps
    aimer.position.copy(posFor(STOPS[to])); aimer.lookAt(lookFor(STOPS[to]));
    flight = { from, to, start, dur, path: new THREE.CatmullRomCurve3([camPos.clone(), mid, posFor(STOPS[to]).clone()]), lookTo: lookFor(STOPS[to]).clone(), qFrom: camera.quaternion.clone(), qTo: aimer.quaternion.clone() };
    flying = true; document.body.classList.add('flying');
    if (window.ClaudeAudio && from !== to) ClaudeAudio.flight(dur);
    setPanel(-1);
  }
  function flyTo(next) {
    if (flying || booting || next < 0 || next >= STOPS.length || next === current) return;
    startFlight(current, next, performance.now(), reduce ? 10 : 3200 + Math.min(1800, camPos.distanceTo(posFor(STOPS[next])) * 2.2));
  }
  /* ================= scroll-driven travel between stops =================
     The visitor's scroll moves the camera along the route (scrub.u = where the scroll says, scrub.v = where the camera is,
     eased toward it). Reaching a stop holds you there for LOCK_MS before you can scroll on past it. */
  const LOCK_MS = 1500, SEG_PX = 2600, MAX_SPEED = 0.32;   // px of scrolling per stop; camera top speed in stops per second
  const scrub = { lockMs: LOCK_MS, u: 0, v: 0, parked: true, auto: false, kick: 0, segs: null, lockK: null, lockDir: 0, lockUntil: 0 };
  function buildSegs() {
    scrub.segs = STOPS.slice(0, -1).map((A, i) => {
      const B = STOPS[i + 1], a = posFor(A).clone(), b = posFor(B).clone(), mid = a.clone().lerp(b, 0.5);
      mid.y = Math.max(a.y, b.y) + Math.max(45, a.distanceTo(b) * 0.16);
      aimer.up.set(0, 1, 0);
      aimer.position.copy(a); aimer.lookAt(lookFor(A)); const qFrom = aimer.quaternion.clone();
      aimer.position.copy(b); aimer.lookAt(lookFor(B));
      return { path: new THREE.CatmullRomCurve3([a, mid, b]), qFrom, qTo: aimer.quaternion.clone() };
    });
  }
  const canScroll = () => drop.phase === 'done' && !booting && !flying;
  // move the scroll target by du stops; crossing a stop stops you on it, and you can't go further that way until the hold is over
  function scrollBy(du) {
    if (!canScroll() || !du) return;
    const N = STOPS.length - 1, now = performance.now(), dir = Math.sign(du);
    // the UTMIST firework stop: stay until the logo has been up for a second
    if (scrub.parked && current === LOGO_STOP && !reduce && !logoFw.seen) return;
    if (scrub.lockK != null) {
      const held = !scrub.lockUntil || now < scrub.lockUntil;
      if (held && dir === scrub.lockDir) return;
      scrub.lockK = null; scrub.lockUntil = 0;
    }
    const from = scrub.u, kNext = dir > 0 ? Math.floor(from) + 1 : Math.ceil(from) - 1;
    let to = Math.min(N, Math.max(0, from + du));
    if (kNext >= 0 && kNext <= N && (dir > 0 ? to >= kNext : to <= kNext)) { to = kNext; scrub.lockK = kNext; scrub.lockDir = dir; scrub.lockUntil = 0; }
    scrub.auto = false; scrub.u = to; scrub.lastInput = now;
  }
  // buttons, keys and route links: glide to a stop on their own
  function goTo(i, viaKey) {
    if (!canScroll()) return;
    i = Math.min(STOPS.length - 1, Math.max(0, i));
    if (viaKey) { scrollBy(i > scrub.u ? Math.max(1e-3, i - scrub.u) : Math.min(-1e-3, i - scrub.u)); scrub.auto = true; return; }
    scrub.lockK = null; scrub.lockUntil = 0; scrub.u = i; scrub.auto = true;
  }
  // per frame: ease the camera toward the scroll position; returns true while it is between stops
  function scrubFrame(now, dt) {
    if (scrub.parked && scrub.u === scrub.v) return false;
    if (!scrub.segs) buildSegs();
    // let go just short of (or just past) a stop and it settles onto that stop
    const near = Math.round(scrub.u);
    if (!scrub.auto && scrub.u !== near && Math.abs(scrub.u - near) < 0.15 && now - (scrub.lastInput || 0) > 600) { scrub.u = near; scrub.auto = true; }
    const N = STOPS.length - 1, prev = scrub.v;
    // eased toward the scroll position, but never faster than MAX_SPEED, so a hard flick still glides
    const lim = MAX_SPEED * (scrub.auto ? 1.3 : 1) * dt;
    scrub.v += Math.max(-lim, Math.min(lim, (scrub.u - scrub.v) * (1 - Math.exp(-dt * (scrub.auto ? 1.4 : 2.2)))));
    if (Math.abs(scrub.u - scrub.v) < 0.0015) scrub.v = scrub.u;
    const vel = Math.abs(scrub.v - prev) / Math.max(dt, 1e-3);
    scrub.kick += (Math.min(1, vel * 1.6) - scrub.kick) * (1 - Math.exp(-dt * 5));
    if (scrub.parked) { scrub.parked = false; setPanel(-1); document.body.classList.add('flying'); }
    if (scrub.v === scrub.u && Number.isInteger(scrub.u)) {   // arrived at a stop
      const k = scrub.u;
      scrub.parked = true; scrub.auto = false; scrub.kick = 0;
      camPos.copy(posFor(STOPS[k])); camLook.copy(lookFor(STOPS[k])); applyTime(k, k, 0);
      arrive(k);
      if (scrub.lockK === k && !scrub.lockUntil) scrub.lockUntil = now + scrub.lockMs;
      return false;
    }
    const i = Math.min(N - 1, Math.max(0, Math.floor(scrub.v))), p = Math.min(1, Math.max(0, scrub.v - i)), seg = scrub.segs[i];
    seg.path.getPoint(p, camPos);
    applyTime(i, i + 1, p);
    aimQ.slerpQuaternions(seg.qFrom, seg.qTo, p * p * (3 - 2 * p));
    return true;
  }
  function arrive(i) {
    current = i; flying = false; flight = null; lastArrive = performance.now();
    if (!scrub.parked || scrub.u !== i) { scrub.u = scrub.v = i; scrub.parked = true; }
    if (window.ClaudeAudio) ClaudeAudio.land(i);
    if (i === LOGO_STOP) { logoFw.next = performance.now() + 500; logoFw.seen = false; }
    document.body.classList.remove('flying');
    setPanel(i);
  }

  /* ================= UI sync ================= */
  const panels = [...document.querySelectorAll('.panel')];
  const routeItems = [...document.querySelectorAll('#route li')];
  const hint = document.getElementById('hint');
  const $ = id => document.getElementById(id);
  const hud = { stop: $('hudStop'), time: $('hudTime'), alt: $('hudAlt'), hdg: $('hudHdg'), step: $('hudStep'), spd: $('hudSpd'), prog: $('hudProg'), coord: $('hudCoord') };
  function setPanel(i) {
    panels.forEach(p => { const on = +p.dataset.stop === i; if (on && !p.classList.contains('on')) reveal(p); p.classList.toggle('on', on); });
    if (i < 0) return;
    routeItems.forEach((li, k) => { li.classList.toggle('on', k === i); li.classList.toggle('done', k < i); });
    // touch screens say swipe, everything else says scroll
    hint.innerHTML = (matchMedia('(pointer: coarse)').matches ? STOPS[i].hint.replace(/^Scroll up/, 'Swipe down').replace(/^Scroll/, 'Swipe') : STOPS[i].hint) + (i === STOPS.length - 1 ? ' <i>↑</i>' : ' <i>↓</i>');
    hud.stop.textContent = STOPS[i].name; hud.time.textContent = STOPS[i].time; hud.step.textContent = (i + 1) + '/' + STOPS.length;
  }
  // headline "decode" effect: letters scramble, then lock in left to right
  const GLYPHS = '01<>/\\[]{}#*+=_-?!$%&';
  function reveal(panel) {
    if (reduce) return;
    panel.querySelectorAll('.scramble').forEach(el => {
      const nodes = []; const walk = n => n.childNodes.forEach(c => (c.nodeType === 3 ? nodes.push(c) : walk(c))); walk(el);
      nodes.forEach(n => { if (n.__orig == null) n.__orig = n.textContent; });
      const total = nodes.reduce((s, n) => s + n.__orig.length, 0), t0 = performance.now(), dur = 650;
      const step = now => {
        const k = Math.min(1, (now - t0) / dur), lock = Math.floor(k * total); let c = 0;
        nodes.forEach(n => { n.textContent = [...n.__orig].map(ch => (c++ < lock || ch === ' ' || ch === ' ' ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(''); });
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    panel.querySelectorAll('[data-count]').forEach(el => { const end = +el.dataset.count, t0 = performance.now(); const step = now => { const k = Math.min(1, (now - t0) / 900); el.textContent = Math.round(end * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); });
  }

  /* ================= intro: orbital drop onto Toronto ================= */
  let booting = !reduce;
  (() => {
    const track = $('ticker'), items = ['48 HOURS', 'ONE CITY', 'BUILD WITH CLAUDE', 'HARBOURFRONT → U OF T', '[DATES]', 'AGENTS · CIVIC · CREATIVE · DEV TOOLS', 'CO-HOSTED BY UTMIST', 'MIDNIGHT RAMEN', 'SEE YOU AT 3 AM'];
    const row = items.map(x => `<span>${x}</span><b>✦</b>`).join('');
    track.innerHTML = row + row;
  })();
  const dropEl = $('drop'), dropHeat = $('dropHeat');
  const dUI = { title: $('dropTitle'), count: $('dropCount'), alt: $('dropAlt'), spd: $('dropSpd'), status: $('dropStatus'), go: $('dropGo') };
  function endBoot() { booting = false; document.body.classList.remove('booting'); }
  // waits in orbit until the visitor scrolls/swipes, then: dive → re-entry → fall into the cloud deck → hand over to the city inside the cloud
  const drop = { phase: booting ? 'space' : 'done', space: null, t0: 0, goT: 0, spdKm: 27600, clouds: null, fog: null, paints: 0, zoom: 0 };
  const D_DIVE = 6800, D_CITY = 8600, A0 = 1500, A1 = 7.0;
  const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const smoother = k => k * k * k * (k * (k * 6 - 15) + 10);
  const CLOUD_C = new THREE.Color(ClaudeClouds.MID);

  // the same cloud deck on the city side: sheets between y = 1850 and 1000 (≈3.7 km to 2 km), plus the in-cloud layer
  function buildCityClouds() {
    const tex = ClaudeClouds.texture(THREE, 512), grp = new THREE.Group(), ys = [1900, 1700, 1500, 1300, 1100, 900];
    ys.forEach((y, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), ClaudeClouds.sheetMaterial(THREE, tex, { repeat: [11, 11], offset: [i * 0.29, i * 0.53], cover: 0.62 - i * 0.05, tone: 0.35 + i * 0.12, feather: true }));
      m.rotation.x = -Math.PI / 2; m.position.set(-150, y, 100); m.renderOrder = 20 + i; grp.add(m);
    });
    scene.add(grp);
    const fog = ClaudeClouds.fogQuad(THREE, tex); scene.add(fog);
    return [grp, fog];
  }
  function finishDrop() {
    if (drop.phase === 'done') return;
    drop.phase = 'done';
    if (drop.space) { drop.space.dispose(); drop.space = null; }
    if (drop.clouds) { scene.remove(drop.clouds); drop.clouds.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); drop.clouds = null; }
    if (drop.fog) { scene.remove(drop.fog); drop.fog.geometry.dispose(); drop.fog.material.dispose(); drop.fog = null; }
    if (window.ClaudeClouds) { const t = ClaudeClouds.texture(THREE); t.dispose(); }
    scene.fog.near = 600; scene.fog.far = 4600;
    dropEl.classList.add('gone'); dropHeat.style.opacity = 0;
    document.body.classList.remove('dropping');
  }
  function skipDrop() {
    if (drop.phase === 'done') return;
    finishDrop(); endBoot();
    flying = false; flight = null; snapCam = true; hoverAmt = 1;
    camPos.copy(posFor(STOPS[0])); camLook.copy(lookFor(STOPS[0])); applyTime(0, 0, 0); arrive(0);
  }

  // the visitor starts the descent with a click or tap (or Enter/Space), which also lets the browser start the music
  function goDrop() {
    if (drop.phase !== 'space' || drop.goT || !drop.t0) return;
    drop.goT = performance.now();
    dUI.count.textContent = 'DROP'; dUI.count.classList.remove('tick'); void dUI.count.offsetWidth; dUI.count.classList.add('tick', 'go');
    dropEl.classList.add('diving'); document.body.classList.add('dropping');
    if (window.ClaudeAudio) { ClaudeAudio.setLevel(0); ClaudeAudio.start(); ClaudeAudio.flight(D_DIVE); }   // music comes on with the first scroll
  }
  dUI.go.addEventListener('click', goDrop);
  // a click or tap anywhere on the orbit screen also drops. A click lets the browser play audio, so the music starts with the dive
  document.addEventListener('click', e => { if (drop.phase === 'space' && !e.target.closest('a, button:not(#dropGo), input')) goDrop(); });

  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  const setTxt = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  // get the city onto the GPU (shaders, textures, geometry, cloud deck) while Earth is on screen, so the hand-over doesn't stutter
  function warmCity() {
    drop.warmed = true;
    if (!drop.clouds) [drop.clouds, drop.fog] = buildCityClouds();
    const p = camera.position.clone(), q = camera.quaternion.clone();
    camera.position.set(-200, 2050, 330); camera.lookAt(-200, 0, 329); camera.updateMatrixWorld(); post.warm(scene, camera);
    camera.position.copy(posFor(STOPS[0])); camera.lookAt(lookFor(STOPS[0])); camera.updateMatrixWorld(); post.warm(scene, camera);
    camera.position.copy(p); camera.quaternion.copy(q);
  }
  function dropFrame(now) {
    if (!drop.t0) { drop.t0 = now; dropEl.classList.add('live'); }
    const t = now - drop.t0, sp = drop.space;
    if (drop.paints < 2 && t > 250 + drop.paints * 900) { drop.paints++; sp.more(); }
    else if (!drop.warmed && (drop.goT || t > 2000)) warmCity();
    let alt, f = 0, plasma = 0, k = 0;
    if (!drop.goT) {
      // holding in orbit: a slow drift so it's alive while waiting
      alt = A0 + 60 + Math.sin(t * 0.0005) * 25;
      setTxt(dUI.status, 'HOLDING ORBIT · READY');
      drop.spdKm = 27600;
    } else {
      k = Math.min(1, (now - drop.goT) / D_DIVE);
      // fast through the thin upper air, then the atmosphere bleeds the speed off as you sink into the clouds
      alt = A0 * Math.pow(A1 / A0, smoother(k));
      f = 1 - (alt - A1) / (A0 - A1);
      plasma = smooth(0.08, 0.3, k) * (1 - smooth(0.55, 0.75, k));
      setTxt(dUI.status, k < 0.08 ? 'DEORBIT BURN' : plasma > 0.4 ? 'RE-ENTRY · HOLD ON' : alt > 14 ? 'DESCENDING' : 'IN THE CLOUDS');
      drop.spdKm = 900 + 26700 * Math.pow(1 - smooth(0.2, 0.85, k), 1.6);
    }
    const inCloud = sp.pose(alt, f, reduce ? 0 : plasma * 1.4);
    drop.zoom += (alt < 30 ? 0.016 * (1 - k * 0.4) : 0);
    sp.fogQuad.material.uniforms.uZoom.value = drop.zoom; sp.fogQuad.material.uniforms.uAspect.value = innerWidth / innerHeight;
    if (now - (dropFrame.hud || 0) > 90) { dropFrame.hud = now; dUI.alt.textContent = alt < 20 ? alt.toFixed(1) : fmt(alt); dUI.spd.textContent = fmt(drop.spdKm); }
    dropHeat.style.display = plasma > 0.004 ? 'block' : 'none'; if (plasma > 0.004) dropHeat.style.opacity = (plasma * (reduce ? 1 : 0.86 + Math.random() * 0.14)).toFixed(3);
    setKick(drop.goT ? Math.sin(Math.PI * Math.min(1, k * 1.15)) * 0.9 : 0);
    if (window.ClaudeAudio) ClaudeAudio.air(drop.goT ? Math.sin(Math.PI * Math.min(1, k * 1.1)) : 0);
    post.render(0.95, reduce ? 0 : 0.003 + plasma * 0.018, sp.scene, sp.cam);
    if (k > 0.8 && inCloud > 0.97) startDropCity(now);
  }
  // hand over from space to the city while we're deep in the cloud, then sink out of its base above downtown
  function startDropCity(now) {
    drop.space.dispose(); drop.space = null;
    drop.phase = 'city'; drop.cityT0 = now;
    if (!drop.clouds) [drop.clouds, drop.fog] = buildCityClouds();
    // drop out of the cloud base over the harbour, level off up high, then swing round to the CN Tower and glide in from the lake
    const p0 = V(-200, 2050, 330), end = posFor(STOPS[0]), stopLook = lookFor(STOPS[0]), towerTop = V(-175, 235, 85), tgt = new THREE.Vector3(), qLook = new THREE.Quaternion();
    camPos.copy(p0); camLook.copy(stopLook);
    aimer.position.copy(p0); aimer.up.set(0, 0, -1); aimer.lookAt(p0.x, 0, p0.z - 1); const qDown = aimer.quaternion.clone(); aimer.up.set(0, 1, 0);
    flight = { from: 0, to: 0, start: now, dur: D_CITY, path: new THREE.CatmullRomCurve3([p0, V(-230, 1150, 420), V(-270, 640, 570), V(-305, 470, 640), end.clone()]), lookTo: stopLook.clone(),
      ease: p => 1 - Math.pow(1 - p, 2.2), kick: p => 0.35 * Math.pow(1 - p, 1.2),
      qFn: (p, out) => {
        tgt.copy(towerTop).lerp(stopLook, smooth(0.55, 1, p));
        aimer.position.copy(camera.position); aimer.lookAt(tgt); qLook.copy(aimer.quaternion);
        return out.slerpQuaternions(qDown, qLook, smooth(0.12, 0.45, p));
      } };
    camera.quaternion.copy(qDown); snapCam = false;
    flying = true; document.body.classList.add('flying'); setPanel(-1);
    dropEl.classList.add('city');
    dropCity(now);
  }
  // runs after the flight update each frame: fog and cloud layers clear as the camera drops out of the cloud base
  function dropCity(now) {
    const p = Math.min(1, (now - drop.cityT0) / D_CITY), y = camera.position.y;
    const clear = smooth(1750, 850, y);               // 0 inside the cloud, 1 once below its base: the city shows through the gaps on the way
    scene.fog.color.lerp(CLOUD_C, 1 - smooth(0.55, 1, clear));   // stays cloud-coloured until you're clear of it
    scene.fog.near = 600 * clear; scene.fog.far = 40 + 4560 * Math.pow(clear, 1.6);
    if (drop.fog) {
      drop.zoom += 0.016 * (1 - p);
      const u = drop.fog.material.uniforms; u.uZoom.value = drop.zoom; u.uAspect.value = innerWidth / innerHeight;
      u.uOp.value = 1 - smooth(2030, 1850, y);         // the streaming in-cloud layer hands over to the real sheets
    }
    if (drop.clouds) drop.clouds.children.forEach(c => { c.material.uniforms.uOp.value = 1 - smooth(0.7, 0.95, p); });
    if (p > 0.15 && booting) endBoot();                 // HUD fades in once the city starts to show
    if (p > 0.15) dropEl.classList.add('gone');
    if (p >= 1 || !flying) finishDrop();
  }
  if (booting) {
    try { drop.space = window.ClaudeSpace(THREE, { small: Math.max(innerWidth, innerHeight) < 900 }); }
    catch (e) { console.warn('space intro unavailable', e); drop.phase = 'done'; }
    panels.forEach(p => p.classList.remove('on'));
    if (drop.phase === 'done') skipDropFallback();
  } else { endBoot(); dropEl.classList.add('gone'); setPanel(0); }
  function skipDropFallback() { dropEl.classList.add('gone'); endBoot(); camPos.set(-60, 520, 1500); camLook.set(-150, 140, 85); camera.position.copy(camPos); camera.lookAt(camLook); snapCam = false; startFlight(0, 0, performance.now(), 4600); }

  /* ================= input: scroll / swipe / keys ================= */
  // the drop itself starts with a click or tap only (so the music can start with it); after that, scrolling moves you along the route
  addEventListener('wheel', e => {
    e.preventDefault();
    const px = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1);
    scrollBy(px / SEG_PX);
  }, { passive: false });
  let touchY = null;
  addEventListener('touchstart', e => { touchY = e.touches[0].clientY; }, { passive: true });
  addEventListener('touchmove', e => {
    if (touchY == null) return;
    const y = e.touches[0].clientY; scrollBy((touchY - y) / (innerHeight * 2.4)); touchY = y;
  }, { passive: true });
  addEventListener('touchend', () => { touchY = null; }, { passive: true });
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (drop.phase === 'space') { if ([' ', 'Enter'].includes(e.key) && e.target.tagName !== 'BUTTON') { e.preventDefault(); goDrop(); } else if (['ArrowDown', 'PageDown', 'ArrowUp', 'PageUp'].includes(e.key)) e.preventDefault(); return; }
    if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); goTo(Math.floor(scrub.u) + 1, true); }
    if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); goTo(Math.ceil(scrub.u) - 1, true); }
  });
  document.querySelectorAll('[data-goto]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const target = +a.dataset.goto;
    if (target !== scrub.u) goTo(target);
  }));
  // pixel cursor trail (mouse / trackpad only)
  if (matchMedia('(pointer: fine)').matches && !reduce) {
    let last = 0;
    addEventListener('pointermove', e => {
      const now = performance.now(); if (now - last < 28) return; last = now;
      const d = document.createElement('i'); d.className = 'px-trail';
      d.style.left = (e.clientX + (Math.random() - 0.5) * 10) + 'px'; d.style.top = (e.clientY + (Math.random() - 0.5) * 10) + 'px';
      if (Math.random() > 0.6) d.style.background = '#F7A26B';
      document.body.appendChild(d); setTimeout(() => d.remove(), 650);
    });
  }
  window.__fly = { next: () => goTo(current + 1), prev: () => goTo(current - 1), scrollBy: px => scrollBy(px / SEG_PX), set lockMs(v) { scrub.lockMs = v; }, get scrub() { return { logoSeen: !!logoFw.seen, u: scrub.u, v: scrub.v, parked: scrub.parked, lockK: scrub.lockK, lockUntil: scrub.lockUntil }; }, get flying() { return flying || !scrub.parked; }, get current() { return current; }, get cam() { return camera; }, get scene() { return scene; }, get info() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, pts: renderer.info.render.points }; }, logoAt: v => { logoFw.t = v; logoFw.w = 1; }, get lg() { return { c: lgC, up: lgUp, right: lgRight, k: logoFw.k }; }, get flying() { return flying; },
    dropHold: ms => { drop.hold = ms; },
    dropGo: () => goDrop(),
    get dropPhase() { return drop.phase; },
    get quality() { return { pr: quality.pr, ema: Math.round(quality.ema) }; },
    stats: () => { const ar = renderer.info.autoReset; renderer.info.autoReset = false; renderer.info.reset(); renderer.setRenderTarget(null); renderer.render(scene, camera); const r = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, pts: renderer.info.render.points, programs: renderer.info.programs.length, tex: renderer.info.memory.textures, geo: renderer.info.memory.geometries, pr: renderer.getPixelRatio() }; renderer.info.autoReset = ar; return r; },
    jump: i => { finishDrop(); endBoot(); snapCam = true; hoverAmt = 1; camPos.copy(posFor(STOPS[i])); camLook.copy(lookFor(STOPS[i])); applyTime(i, i, 0); arrive(i); },
    view: (p, l, i = current) => { finishDrop(); endBoot(); snapCam = true; hoverAmt = 1; flying = false; flight = null; camPos.set(...p); camLook.set(...l); applyTime(i, i, 0); } };

  /* ================= soundtrack toggle ================= */
  (() => {
    const btn = document.getElementById('snd');
    if (!btn || !window.ClaudeAudio) { if (btn) btn.hidden = true; return; }
    const sync = () => { const v = ClaudeAudio.on; btn.classList.toggle('on', v); btn.setAttribute('aria-pressed', v); btn.setAttribute('aria-label', v ? 'Turn music off' : 'Turn music on'); btn.querySelector('.snd-l').textContent = v ? 'Sound on' : 'Sound off'; };
    const toggle = () => { ClaudeAudio.setLevel(current); ClaudeAudio.toggle(); };
    btn.addEventListener('click', toggle);
    addEventListener('keydown', e => { if ((e.key === 'm' || e.key === 'M') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggle(); });
    document.addEventListener('claudeaudio', sync); sync();
  })();

  /* ================= loop ================= */
  const beaconCols = [0x3FA0FF, 0x3FA0FF, 0xFF4B3A, 0xFFFFFF];
  const dirV = new THREE.Vector3(), lastCam = new THREE.Vector3(), hsl = new THREE.Color();
  const showCols = [0xE0623F, 0xFF8A3D, 0xFFB46B, 0xFF4F3A, 0xF7A26B];   // warm, Claude-adjacent
  let lastT = performance.now(), spd = 0;
  // grid → lat/lon for the HUD readout (inverse of the layout transform)
  const toLatLon = (x, z) => { const ge = (x - 145) * 2, gn = -z * 2, c = Math.cos(0.29147), s = Math.sin(0.29147); const e = ge * c - gn * s, n = ge * s + gn * c; return [43.6453 + n / 110540, -79.3806 + e / (Math.cos(0.76175) * 111320)]; };
  const speedEl = document.querySelector('.speed'); let kickShown = -1, hudT = 0, frameN = 0;
  function setKick(k) { const v = Math.round(k * 90) / 100; if (v === kickShown) return; kickShown = v; speedEl.style.display = v > 0.01 ? 'block' : 'none'; speedEl.style.opacity = v; }
  function frame(now) {
    tuneQuality(now, now - lastT);
    const t = now / 1000, dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; frameN++;
    if (drop.hold != null) {   // test hook: pin the intro at a given moment
      if (drop.phase === 'space') { if (!drop.goT && drop.t0) goDrop(); if (drop.goT) drop.goT = now - drop.hold; }
      else if (drop.phase === 'city' && flight) flight.start = drop.cityT0 = now - (drop.hold - D_DIVE);
    }
    if (drop.phase === 'space') { dropFrame(now); requestAnimationFrame(frame); return; }
    let fp = 0;
    if (flying) {
      const p = Math.min(1, Math.max(0, (now - flight.start) / flight.dur)), e = (flight.ease || ease)(p); fp = p;
      flight.path.getPoint(e, camPos);
      if (p >= 1) camLook.copy(flight.lookTo);
      applyTime(flight.from, flight.to, e);
      if (p >= 1) arrive(flight.to);
    }
    if (drop.phase === 'city') dropCity(now);
    const scrubbing = !flying && drop.phase === 'done' && scrubFrame(now, dt);
    const moving = flying || scrubbing;
    const kick = flying ? (flight.kick ? flight.kick(fp) : Math.sin(Math.PI * fp)) : scrubbing ? scrub.kick : 0;
    // idle hover fades in/out instead of switching on, so arriving never jolts the camera
    hoverAmt += ((moving ? 0 : 1) - hoverAmt) * (1 - Math.exp(-dt * 1.2));
    const hover = reduce ? 0 : hoverAmt;
    camera.position.set(camPos.x + Math.sin(t * 0.6) * 1.4 * hover, camPos.y + Math.sin(t * 1.1) * 1.0 * hover, camPos.z + Math.cos(t * 0.5) * 1.4 * hover);
    if (flying && flight) {
      if (flight.qFn) flight.qFn(fp, aimQ); else aimQ.slerpQuaternions(flight.qFrom, flight.qTo, (flight.qEase || ease)(fp));
      const tan = flight.path.getTangent((flight.ease || ease)(fp));
      aimQ.multiply(rollQ.setFromAxisAngle(zAxis, -tan.x * 0.12 * kick)); // banking that is zero at both ends
    } else if (!scrubbing) {
      aimer.position.copy(camera.position);
      if (logoFw.w > 0.001 && current === LOGO_STOP) { logoFw.look.copy(camLook).lerp(logoLook(camPos), logoFw.w); aimer.lookAt(logoFw.look); } else aimer.lookAt(camLook);
      aimQ.copy(aimer.quaternion);
    }
    if (snapCam) { camera.quaternion.copy(aimQ); snapCam = false; }
    else camera.quaternion.slerp(aimQ, 1 - Math.exp(-dt * 9));
    camera.fov = 50 + (reduce ? 0 : kick * 16); camera.updateProjectionMatrix();
    setKick(kick);
    renderer.shadowMap.needsUpdate = moving ? frameN % 2 === 0 : frameN % 10 === 0;
    if (window.ClaudeAudio) ClaudeAudio.air(kick);
    skyDome.position.copy(camera.position);
    sun.target.position.copy(camLook).setY(0);
    sun.position.copy(sun.target.position).add(sun.userData.offset);

    fxMats.forEach(m => { m.uniforms.uTime.value = t; m.uniforms.uGlow.value = glowNow; });
    if (!reduce) {
      beacon.visible = Math.floor(t * 1.4) % 2 === 0;
      cabins.forEach(c => { const s = (Math.sin(t * 0.25 + c.off * 6.28) + 1) / 2; c.m.position.lerpVectors(c.p0, c.p1, s).addScaledVector(c.u, 0.35).addScaledVector(c.xv, c.side); });
      goTrains.forEach(tr => { tr.g.position.x = ((tr.dir * t * 22 + tr.off) % 1700 + 1700) % 1700 - 950; });
      cars.forEach(c => { c.g.position.x = ((c.dir * t * 9 + c.off) % 1300 + 1300) % 1300 - 650; });
      boats.forEach((b, i) => { b.position.x += Math.sin(i + 1) * 0.04; b.position.y = 0.6 + Math.sin(t * 1.5 + i) * 0.3; });
      pixels.rotation.y = Math.sin(t * 0.05) * 0.05;
      for (let i = 1; i < pxPos.length; i += 3) pxPos[i] = pxPos[i] > 320 ? 40 : pxPos[i] + 0.08;
      pxGeo.attributes.position.needsUpdate = true;
      if (window.__canadaLife) window.__canadaLife.emissive.set(beaconCols[Math.floor(t / 2) % beaconCols.length]);
      // CN Tower LED show after dark: colours chase through the brand palette
      const ci = (t * 0.25) % showCols.length, c0 = showCols[Math.floor(ci)], c1 = showCols[(Math.floor(ci) + 1) % showCols.length];
      M.cn.emissive.copy(mixColor(c0, c1, ci % 1)); M.cn.emissiveIntensity = 0.03 + glowNow * 0.2;
      M.coral.emissive.copy(M.cn.emissive);
      // TORONTO sign cycles colours letter by letter
      (window.__signMats || []).forEach((m, i) => { m.emissive.setHSL((0.975 + 0.135 * (0.5 + 0.5 * Math.sin(t * 0.9 - i * 0.7))) % 1, 0.95, 0.52); m.color.copy(m.emissive); m.emissiveIntensity = 0.25 + glowNow * 0.9; });
      searchlights.forEach(({ pivot, k }) => { pivot.rotation.set(0.32 + 0.12 * Math.sin(t * 0.7 + k), t * 0.45 + k * 1.05, 0, 'YXZ'); });
      updateFireworks(dt, current === STOPS.length - 1 && !moving);
      updateLogo(dt, current === LOGO_STOP && !moving, now);
      searchMat.uniforms.uDim.value = 1 - (current === LOGO_STOP ? logoFw.w : 0) * 0.85; // let the logo own the sky
    }
    const near = Math.max(0, 1 - camera.position.distanceTo(burst.position) / 420);
    burst.scale.setScalar(THREE.MathUtils.lerp(burst.scale.x, near > 0.3 ? 1.0 : 0.001, 0.05));
    burst.lookAt(camera.position); burst.rotateZ(t * 0.3);

    // HUD telemetry
    const rawSpd = camera.position.distanceTo(lastCam) / Math.max((now - frame.last) / 1000, 1e-3) * 2 * 3.6; spd = rawSpd > 4000 ? 0 : THREE.MathUtils.lerp(spd, rawSpd, 0.2); frame.last = now; lastCam.copy(camera.position);
    if (now - hudT > 100) { hudT = now;
    hud.spd.textContent = Math.round(Math.min(spd, 1200));
    hud.alt.textContent = Math.round(camera.position.y * 2);
    camera.getWorldDirection(dirV);
    const ang = (Math.atan2(dirV.x, -dirV.z) * 180 / Math.PI + 360) % 360;
    hud.hdg.textContent = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(ang / 45) % 8];
    const [la, lo] = toLatLon(camera.position.x, camera.position.z);
    hud.coord.textContent = la.toFixed(4) + '°N ' + Math.abs(lo).toFixed(4) + '°W';
    hud.prog.style.width = (progress / (STOPS.length - 1) * 100).toFixed(1) + '%'; }

    post.render(glowNow, reduce ? 0 : 0.004 + kick * 0.012);
    requestAnimationFrame(frame);
  }
  camera.position.copy(camPos); camera.lookAt(camLook);
  frame.last = performance.now();
  requestAnimationFrame(frame);

  addEventListener('resize', () => {
    if (drop.space) drop.space.resize();
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    post.size();
    scrub.segs = null;
    if (!flying && scrub.parked) { camPos.copy(posFor(STOPS[current])); camLook.copy(lookFor(STOPS[current])); }
  });
})();
