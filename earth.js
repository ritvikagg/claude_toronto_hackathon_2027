/* Claude Toronto Hackathon 2027 — the orbital drop: night-side Earth seen from space, diving onto Toronto.
   Everything is painted at load time onto canvases (no image files): coastlines, the Great Lakes, city lights,
   highways and, close in, Toronto's street grid. Detail comes from three nested texture patches on the globe
   (North America → Golden Horseshoe → Toronto), so the dive stays sharp all the way down.
   Units: 1 = 1 km. window.ClaudeSpace(THREE, opts) → { scene, cam, pose(alt, f, shake), resize(), dispose() } */
window.ClaudeSpace = function (THREE, opts = {}) {
  const R = 6371, D2R = Math.PI / 180;
  const small = !!opts.small;

  /* ---------- geography (lat, lon) ---------- */
  const NA = [[25.2,-80.4],[27,-80.1],[30.5,-81.4],[32,-80.9],[33.8,-78],[35.2,-75.5],[36.9,-76],[38.9,-74.9],[40.5,-74],[40.9,-72.6],[41.2,-72],[41.6,-70],[42.5,-70.8],[43.8,-69.9],[44.5,-67.5],[45.2,-66],[43.5,-65.7],[44.6,-63.5],[45.3,-61],[46.9,-60.5],[45.9,-64],[47,-65],[48.9,-64.3],[48.5,-68.5],[47.6,-69.6],[48.3,-69.3],[49.2,-68.2],[50.2,-66.4],[50.3,-61],[51.5,-57],[52.5,-55.7],[54.5,-57.5],[56.5,-61.5],[60,-64.5],[58.5,-67.5],[62.5,-72],[62,-77.5],[58,-77],[55,-77.5],[51.3,-79.5],[52,-81],[55,-82.3],[57,-92.5],[59,-94.8],[63,-91],[68,-96],[70,-120],[69,-140],[70,-156],[66,-166],[60,-165],[58,-157],[60,-147],[55,-131],[48.4,-124.7],[40,-124.3],[34.5,-120.6],[32.5,-117.1],[23,-110],[16,-95],[18.5,-88],[21.5,-87],[19.5,-96.5],[25.9,-97.2],[29.5,-94.5],[29.2,-89.5],[30.4,-88],[30.3,-86.5],[29.8,-84.5],[29,-82.8],[26.5,-82],[25.2,-80.4]];
  const NFLD = [[47.6,-59.3],[49.6,-57.8],[51.6,-55.4],[49.7,-54.5],[48.5,-53],[46.6,-53.1],[47,-55.9]];
  const CUBA = [[23.1,-84.9],[23.2,-82],[23.1,-80],[22,-77.5],[20.2,-74.2],[19.9,-77.5],[21.6,-79.5],[22.2,-81.6],[21.9,-84.5]];
  const LAKES = [
    // Ontario
    [[43.27,-79.77],[43.33,-79.79],[43.37,-79.73],[43.43,-79.66],[43.48,-79.6],[43.53,-79.55],[43.57,-79.52],[43.595,-79.5],[43.618,-79.475],[43.628,-79.45],[43.634,-79.42],[43.637,-79.40],[43.640,-79.383],[43.644,-79.36],[43.652,-79.34],[43.66,-79.32],[43.67,-79.29],[43.69,-79.25],[43.715,-79.21],[43.745,-79.17],[43.775,-79.12],[43.81,-79.06],[43.83,-79],[43.85,-78.93],[43.87,-78.85],[43.89,-78.7],[43.92,-78.55],[43.95,-78.35],[43.96,-78.15],[43.96,-77.95],[43.9,-77.7],[43.85,-77.55],[43.92,-77.35],[43.95,-77.15],[44.05,-77],[44.1,-76.75],[44.2,-76.55],[44.15,-76.35],[43.95,-76.2],[43.75,-76.22],[43.5,-76.3],[43.46,-76.52],[43.35,-76.9],[43.28,-77.4],[43.27,-77.6],[43.3,-77.9],[43.35,-78.3],[43.37,-78.6],[43.3,-78.9],[43.26,-79.07],[43.21,-79.3],[43.2,-79.55],[43.23,-79.7]],
    // Erie
    [[41.7,-83.4],[42.05,-83.15],[42.0,-82.6],[41.95,-82.5],[42.3,-81.8],[42.6,-80.9],[42.55,-80.3],[42.78,-80.0],[42.85,-79.6],[42.88,-78.92],[42.5,-79.3],[42.13,-80.08],[41.9,-80.8],[41.5,-81.7],[41.45,-82.7],[41.6,-83.2]],
    // Huron + Georgian Bay
    [[43.0,-82.42],[43.75,-81.72],[44.5,-81.4],[45.25,-81.65],[44.95,-81.25],[44.6,-80.95],[44.5,-80.2],[44.75,-79.9],[45.35,-80.05],[45.95,-80.6],[46.05,-81.3],[46.2,-81.8],[46.25,-83],[46.3,-84],[45.95,-84],[45.8,-84.6],[45.4,-84],[45.0,-83.35],[44.3,-83.4],[44.05,-83.6],[43.6,-83.85],[44.0,-83.0],[43.9,-82.65],[43.4,-82.5]],
    // Michigan
    [[45.8,-84.75],[46.0,-85.5],[45.95,-86.5],[45.6,-87.0],[44.55,-88.0],[44.8,-87.4],[45.3,-86.9],[44.6,-87.5],[43.6,-87.7],[43.05,-87.88],[41.88,-87.6],[41.6,-87.3],[41.75,-86.8],[42.1,-86.5],[42.8,-86.2],[43.2,-86.3],[44.0,-86.5],[44.9,-85.6],[45.3,-85.2],[45.75,-84.9]],
    // Superior
    [[46.5,-84.6],[46.8,-85.0],[47.6,-84.9],[47.95,-84.8],[48.6,-86.4],[48.85,-87.6],[48.4,-89.2],[47.9,-90.0],[46.75,-92.1],[46.6,-91.0],[46.9,-90.2],[46.55,-89.5],[47.0,-88.5],[47.45,-87.7],[46.95,-88.4],[46.55,-87.4],[46.4,-86.6],[46.75,-85.0]],
    // Simcoe, Nipissing, St Clair
    [[44.53,-79.45],[44.45,-79.25],[44.3,-79.25],[44.22,-79.38],[44.3,-79.55],[44.42,-79.6]],
    [[46.27,-80.1],[46.3,-79.75],[46.2,-79.6],[46.12,-79.95],[46.2,-80.15]],
    [[42.62,-82.6],[42.55,-82.45],[42.35,-82.6],[42.4,-82.85],[42.55,-82.85]]
  ];
  const MANITOULIN = [[45.95,-81.6],[46.05,-82.3],[45.95,-83.1],[45.75,-82.8],[45.65,-82.0],[45.75,-81.65]];
  const ISLANDS = [[43.627,-79.4],[43.632,-79.385],[43.633,-79.365],[43.628,-79.35],[43.62,-79.36],[43.614,-79.38],[43.616,-79.398]];
  const ST_LAWRENCE = [[44.15,-76.4],[44.35,-76.0],[44.6,-75.6],[44.95,-74.9],[45.25,-74.3],[45.45,-73.8],[45.55,-73.5],[46.05,-72.95],[46.35,-72.5],[46.8,-71.2],[47.4,-70.2],[48.1,-69.6],[48.6,-68.5],[49.2,-66.5]];
  // name, lat, lon, size 0..1
  const CITIES = [['Toronto',43.65,-79.38,1],['Montreal',45.5,-73.57,.8],['New York',40.71,-74,1],['Chicago',41.88,-87.63,.9],['Detroit',42.33,-83.05,.65],['Boston',42.36,-71.06,.65],['Philadelphia',39.95,-75.17,.7],['Washington',38.9,-77.04,.6],['Baltimore',39.29,-76.61,.45],['Pittsburgh',40.44,-80,.4],['Cleveland',41.5,-81.69,.42],['Buffalo',42.89,-78.88,.32],['Ottawa',45.42,-75.7,.38],['Quebec',46.81,-71.21,.3],['Columbus',39.96,-83,.4],['Cincinnati',39.1,-84.51,.4],['Indianapolis',39.77,-86.16,.4],['Milwaukee',43.04,-87.91,.38],['Minneapolis',44.98,-93.27,.5],['St Louis',38.63,-90.2,.45],['Atlanta',33.75,-84.39,.6],['Charlotte',35.23,-80.84,.4],['Nashville',36.16,-86.78,.35],['Louisville',38.25,-85.76,.3],['Kansas City',39.1,-94.58,.35],['Dallas',32.78,-96.8,.6],['Houston',29.76,-95.37,.6],['Miami',25.76,-80.19,.55],['Tampa',27.95,-82.46,.4],['Orlando',28.54,-81.38,.4],['Jacksonville',30.33,-81.66,.3],['Raleigh',35.78,-78.64,.3],['Richmond',37.54,-77.44,.28],['Norfolk',36.85,-76.29,.3],['Hartford',41.76,-72.67,.28],['Providence',41.82,-71.41,.3],['Rochester',43.16,-77.61,.28],['Syracuse',43.05,-76.15,.2],['Albany',42.65,-73.75,.22],['London',42.98,-81.25,.22],['Hamilton',43.25,-79.87,.32],['Kitchener',43.45,-80.49,.26],['Windsor',42.3,-83.02,.2],['Halifax',44.65,-63.57,.2],['Memphis',35.15,-90.05,.3],['New Orleans',29.95,-90.07,.33],['Birmingham',33.52,-86.8,.28],['Denver',39.74,-104.99,.5],['Winnipeg',49.9,-97.14,.3],['Grand Rapids',42.96,-85.67,.25],['Toledo',41.65,-83.54,.25],['Dayton',39.76,-84.19,.24],['Harrisburg',40.27,-76.88,.2],['Portland',43.66,-70.26,.15],['Sudbury',46.49,-80.99,.12],['Barrie',44.39,-79.69,.16],['Kingston',44.23,-76.49,.12],['Peterborough',44.3,-78.32,.12],['Oshawa',43.9,-78.86,.24],['Mississauga',43.59,-79.64,.45],['Brampton',43.73,-79.76,.36],['Markham',43.86,-79.34,.3],['Vaughan',43.84,-79.5,.28],['Oakville',43.45,-79.69,.2],['Burlington',43.33,-79.8,.18],['St Catharines',43.16,-79.24,.18],['Niagara Falls',43.09,-79.07,.15],['Guelph',43.55,-80.25,.16],['Erie',42.13,-80.08,.15],['Thunder Bay',48.38,-89.25,.1],['Sault Ste Marie',46.5,-84.33,.08],['Duluth',46.79,-92.1,.12],['Madison',43.07,-89.4,.25],['Des Moines',41.59,-93.6,.22],['Omaha',41.26,-95.93,.25],['Oklahoma City',35.47,-97.52,.3],['San Antonio',29.42,-98.49,.45],['Austin',30.27,-97.74,.4],['Saint John',45.27,-66.06,.08],['Moncton',46.09,-64.78,.08],['Sherbrooke',45.4,-71.89,.1],['Trois-Rivieres',46.34,-72.54,.1],['Saguenay',48.43,-71.07,.08],['Springfield',42.1,-72.59,.2],['Worcester',42.26,-71.8,.2],['New Haven',41.31,-72.92,.22],['Allentown',40.6,-75.49,.2],['Scranton',41.41,-75.66,.15],['Wilmington',39.74,-75.55,.18],['Akron',41.08,-81.52,.2],['Youngstown',41.1,-80.65,.14],['Fort Wayne',41.08,-85.14,.15],['South Bend',41.68,-86.25,.13],['Lansing',42.73,-84.55,.15],['Flint',43.01,-83.69,.14],['Saginaw',43.42,-83.95,.1],['Kalamazoo',42.29,-85.59,.12],['Green Bay',44.51,-88.01,.12],['Lexington',38.04,-84.5,.2],['Knoxville',35.96,-83.92,.2],['Greenville',34.85,-82.4,.18],['Columbia',34,-81.03,.18],['Charleston',32.78,-79.93,.18],['Savannah',32.08,-81.09,.14],['Chattanooga',35.05,-85.31,.15],['Roanoke',37.27,-79.94,.1],['Havana',23.11,-82.37,.25],['Monterrey',25.69,-100.32,.4],['Belleville',44.16,-77.38,.08],['Cobourg',43.96,-78.17,.06],['Brantford',43.14,-80.26,.12],['Welland',42.99,-79.25,.08],['Orillia',44.61,-79.42,.07],['Newmarket',44.05,-79.46,.14],['Ajax',43.85,-79.03,.15],['Milton',43.52,-79.88,.1]];
  const C = n => { const c = CITIES.find(x => x[0] === n); return [c[1], c[2]]; };
  const ROUTES = [
    ['Windsor','London','Kitchener','Mississauga','Toronto','Oshawa','Belleville','Kingston','Montreal','Trois-Rivieres','Quebec','Saguenay'],
    ['Toronto','Oakville','Burlington','Hamilton','St Catharines','Niagara Falls','Buffalo','Rochester','Syracuse','Albany','Springfield','Worcester','Boston','Portland'],
    ['Toronto','Barrie','Orillia','Sudbury','Sault Ste Marie'],['Ottawa','Montreal'],['Kingston','Ottawa'],['Toronto','Peterborough','Ottawa'],
    ['Albany','New York'],['Boston','Providence','New Haven','New York','Philadelphia','Wilmington','Baltimore','Washington','Richmond','Raleigh','Columbia','Savannah','Jacksonville','Orlando','Miami'],
    ['Jacksonville','Tampa','Orlando'],['Chicago','Toledo','Cleveland','Erie','Buffalo'],['Chicago','Milwaukee','Madison','Minneapolis'],['Milwaukee','Green Bay'],
    ['Chicago','Indianapolis','Louisville','Nashville','Chattanooga','Atlanta'],['Detroit','Toledo','Dayton','Cincinnati','Lexington','Knoxville','Atlanta'],
    ['Pittsburgh','Harrisburg','Philadelphia'],['Cleveland','Akron','Pittsburgh'],['Pittsburgh','Columbus','Indianapolis','St Louis','Kansas City','Denver'],
    ['Detroit','Lansing','Grand Rapids'],['Detroit','Flint','Saginaw'],['Chicago','South Bend','Kalamazoo','Detroit'],['Chicago','St Louis'],
    ['Atlanta','Greenville','Charlotte','Raleigh'],['Atlanta','Birmingham','Memphis'],['Dallas','Houston','San Antonio','Austin','Dallas','Oklahoma City','Kansas City','Omaha','Des Moines','Minneapolis'],
    ['Houston','New Orleans','Birmingham'],['New York','Allentown','Harrisburg'],['New York','Scranton','Syracuse'],['Montreal','Sherbrooke','Portland'],
    ['Saint John','Moncton','Halifax'],['Toronto','Newmarket','Barrie'],['Kitchener','Guelph','Brampton','Toronto'],['Hamilton','Brantford','London'],['Windsor','Detroit']
  ];
  // GTA highways for the close-up patches
  const HWY = [
    [[43.43,-80.5],[43.53,-80.2],[43.59,-79.95],[43.64,-79.72],[43.68,-79.6],[43.71,-79.52],[43.725,-79.46],[43.745,-79.4],[43.765,-79.33],[43.78,-79.25],[43.8,-79.17],[43.83,-79.08],[43.87,-78.95],[43.9,-78.84],[43.95,-78.5],[44.0,-78.1]],
    [[43.641,-79.37],[43.635,-79.42],[43.623,-79.48],[43.605,-79.55],[43.55,-79.62],[43.48,-79.7],[43.4,-79.78],[43.32,-79.82],[43.25,-79.75],[43.2,-79.55],[43.17,-79.25],[43.1,-79.07],[42.95,-78.95]],
    [[43.66,-79.35],[43.72,-79.335],[43.77,-79.34],[43.85,-79.37],[44.0,-79.45]],
    [[43.73,-79.53],[43.85,-79.53],[44.0,-79.6],[44.39,-79.69]],
    [[43.62,-79.55],[43.72,-79.6],[43.8,-79.63]],
    [[43.37,-79.83],[43.5,-79.73],[43.62,-79.68],[43.8,-79.55],[43.84,-79.42],[43.86,-79.3],[43.88,-79.15],[43.93,-78.95]]
  ];

  /* ---------- helpers ---------- */
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2832 * v); };
  const inPoly = (lat, lon, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[0] > lat) !== (b[0] > lat) && lon < (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]) + a[1]) c = !c; } return c; };
  const isLand = (lat, lon) => (inPoly(lat, lon, NA) || inPoly(lat, lon, NFLD) || inPoly(lat, lon, CUBA)) && (!LAKES.some(L => inPoly(lat, lon, L)) || inPoly(lat, lon, MANITOULIN));
  const kmDist = (la1, lo1, la2, lo2) => { const x = (lo2 - lo1) * 111.32 * Math.cos((la1 + la2) * 0.5 * D2R), y = (la2 - la1) * 110.57; return Math.sqrt(x * x + y * y); };
  // Toronto street grid ("grid north" is ~16.7° west of true north)
  const G0 = [43.6465, -79.377], GT = 16.7 * D2R, kmLon = 111.32 * Math.cos(G0[0] * D2R);
  const gridToLL = (u, v) => { const x = u * Math.cos(GT) - v * Math.sin(GT), y = u * Math.sin(GT) + v * Math.cos(GT); return [G0[0] + y / 110.57, G0[1] + x / kmLon]; };

  const sprite = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,.75)'); r.addColorStop(0.45, 'rgba(255,255,255,.18)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return c; })();
  const tinted = {};
  const tint = col => { if (tinted[col]) return tinted[col]; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.drawImage(sprite, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, 64, 64); return (tinted[col] = c); };
  const LIGHT = ['#FFB45E', '#FFC879', '#FF9A45', '#FFE0A8', '#FFD08A'];

  /* ---------- painter: paints any lat/lon box at any resolution ---------- */
  function paint(W, H, box, level) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const { lon0, lon1, lat0, lat1 } = box;
    const X = lon => (lon - lon0) / (lon1 - lon0) * W, Y = lat => (lat1 - lat) / (lat1 - lat0) * H;
    const kmpp = (lon1 - lon0) * 111.32 * Math.cos((lat0 + lat1) * 0.5 * D2R) / W;
    const poly = (P, fill) => { g.beginPath(); P.forEach(([la, lo], i) => (i ? g.lineTo(X(lo), Y(la)) : g.moveTo(X(lo), Y(la)))); g.closePath(); g.fillStyle = fill; g.fill(); };
    const line = (P, w, col, a = 1) => { g.globalAlpha = a; g.beginPath(); P.forEach(([la, lo], i) => (i ? g.lineTo(X(lo), Y(la)) : g.moveTo(X(lo), Y(la)))); g.lineWidth = w; g.strokeStyle = col; g.lineCap = g.lineJoin = 'round'; g.stroke(); g.globalAlpha = 1; };
    let lastCol = '';
    const dot = (la, lo, km, a, col) => {
      const s = Math.max(0.7, km / kmpp); g.globalAlpha = Math.min(1, a * Math.min(1, km / kmpp / 0.7 + 0.3));
      if (s < 2.4) { if (col !== lastCol) { g.fillStyle = col; lastCol = col; } g.globalAlpha *= 0.7; g.fillRect(X(lo) - s * 0.6, Y(la) - s * 0.6, s * 1.2, s * 1.2); }   // tiny lights: a plain square is plenty
      else g.drawImage(tint(col), X(lo) - s, Y(la) - s, s * 2, s * 2);
    };
    const inBox = (la, lo, m) => la > lat0 - m && la < lat1 + m && lo > lon0 - m && lo < lon1 + m;

    // ocean and land
    g.fillStyle = '#03060C'; g.fillRect(0, 0, W, H);
    [NA, NFLD, CUBA].forEach(P => poly(P, '#0A0E13'));
    poly(MANITOULIN, '#0A0E13');
    // land mask at quarter resolution (fast lookups instead of point-in-polygon tests)
    const MW = Math.ceil(W / 4), MH = Math.ceil(H / 4), mc = document.createElement('canvas'); mc.width = MW; mc.height = MH;
    const mg = mc.getContext('2d'), mpoly = (P, f) => { mg.beginPath(); P.forEach(([la, lo], i) => (i ? mg.lineTo(X(lo) / 4, Y(la) / 4) : mg.moveTo(X(lo) / 4, Y(la) / 4))); mg.closePath(); mg.fillStyle = f; mg.fill(); };
    mg.fillStyle = '#000'; mg.fillRect(0, 0, MW, MH); [NA, NFLD, CUBA].forEach(P => mpoly(P, '#fff')); LAKES.forEach(L => mpoly(L, '#000')); mpoly(MANITOULIN, '#fff');
    const md = mg.getImageData(0, 0, MW, MH).data;
    const land = (la, lo) => { const x = (X(lo) / 4) | 0, y = (Y(la) / 4) | 0; return x >= 0 && y >= 0 && x < MW && y < MH && md[(y * MW + x) * 4] > 127; };
    // light density on a coarse grid
    const near = CITIES.filter(c => inBox(c[1], c[2], 6));
    const DW = 160, DH = 120, dens = new Float32Array(DW * DH);
    for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) {
      const la = lat1 - (j + 0.5) / DH * (lat1 - lat0), lo = lon0 + (i + 0.5) / DW * (lon1 - lon0);
      let d = lo > -100 ? (lo > -90 && la < 46 ? 0.07 : 0.035) : 0.01;
      for (const c of near) { const km = kmDist(la, lo, c[1], c[2]); d += c[3] * Math.exp(-km / (30 + 90 * c[3])) * 0.8; }
      if (la > 46.3) d *= 0.22;
      dens[j * DW + i] = Math.min(1, d);
    }
    const densAt = (la, lo) => dens[Math.min(DH - 1, ((lat1 - la) / (lat1 - lat0) * DH) | 0) * DW + Math.min(DW - 1, ((lo - lon0) / (lon1 - lon0) * DW) | 0)];
    g.globalCompositeOperation = 'lighter';
    // rural / small-town lights, denser near cities
    const cand = Math.min(level === 0 ? 420000 : 140000, W * H / (level === 0 ? 10 : level === 1 ? 20 : 45));
    const rs = level === 0 ? 1 : 0.45;
    for (let i = 0; i < cand; i++) {
      const la = lat0 + rand() * (lat1 - lat0), lo = lon0 + rand() * (lon1 - lon0);
      if (rand() > densAt(la, lo) || !land(la, lo)) continue;
      dot(la, lo, (0.3 + rand() * 0.6) * rs, level ? 0.15 + rand() * 0.3 : 0.5 + rand() * 0.5, LIGHT[(rand() * 5) | 0]);
    }
    // highway corridors
    ROUTES.forEach(r => { for (let k = 0; k < r.length - 1; k++) { const [a1, o1] = C(r[k]), [a2, o2] = C(r[k + 1]); const km = kmDist(a1, o1, a2, o2), n = Math.ceil(km / Math.max(0.6, kmpp * 1.2)); for (let s = 0; s < n; s++) { const t = s / n, la = a1 + (a2 - a1) * t + Math.sin(t * 9 + k) * 0.03, lo = o1 + (o2 - o1) * t + Math.cos(t * 7 + k) * 0.03; if (!inBox(la, lo, 0.2) || rand() > 0.55) continue; dot(la, lo, 0.5, 0.35, '#FFB45E'); } } });
    // city clusters
    near.forEach(([name, la, lo, s]) => {
      if (level >= 1 && ['Toronto', 'Mississauga', 'Markham', 'Vaughan', 'Brampton'].includes(name)) return;   // drawn as a street grid below
      const rKm = 4 + 22 * s, n = Math.round((level === 0 ? 900 : 3600) * s);
      for (let i = 0; i < n; i++) { const r = Math.abs(gauss()) * rKm * (0.35 + rand() * 0.65), a = rand() * 6.2832; const pla = la + Math.sin(a) * r / 110.57, plo = lo + Math.cos(a) * r / (111.32 * Math.cos(la * D2R)); dot(pla, plo, level ? 0.12 + rand() * 0.2 : 0.5 + rand() * 1.2, (level ? 0.25 : 0.35) + 0.4 * Math.exp(-r / rKm), LIGHT[(rand() * 5) | 0]); }
      dot(la, lo, rKm * (level ? 0.45 : 0.8), (level ? 0.1 : 0.3) + s * (level ? 0.15 : 0.45), '#FF9A45');
    });
    // Toronto: glow, street grid and highways (close-up patches only)
    if (level >= 1) {
      // urban footprint: overlapping blobs for the GTA's built-up areas, so the city edge is ragged, not a box
      const blobs = [['Toronto', 7, 1.2], ['Mississauga', 7, 1], ['Brampton', 6, 0.9], ['Vaughan', 6, 0.85], ['Markham', 6, 0.9], ['Oakville', 4, 0.8], ['Burlington', 4, 0.7], ['Hamilton', 5, 0.8], ['Ajax', 4, 0.75], ['Oshawa', 5, 0.8], ['Newmarket', 3, 0.6], ['Milton', 3, 0.5]]
        .map(([n, sg, w]) => { const [la, lo] = C(n), x = (lo - G0[1]) * kmLon, y = (la - G0[0]) * 110.57; return [x * Math.cos(GT) + y * Math.sin(GT), -x * Math.sin(GT) + y * Math.cos(GT), sg, w]; });
      blobs.push([0, 11, 6, 1], [13, 9, 6, 1], [-11, 6, 5, 0.9], [24, 13, 5, 0.8], [-3, 19, 5, 0.8]);   // North York, Scarborough, Etobicoke, Pickering, Richmond Hill
      const dense = (u, v) => { let d = 0; for (const [bu, bv, sg, w] of blobs) d += w * Math.exp(-((u - bu) ** 2 + (v - bv) ** 2) / (2 * sg * sg)); return Math.min(1, d * (0.85 + 0.3 * Math.sin(u * 0.7) * Math.sin(v * 0.9 + 1.3))); };
      for (let i = 0; i < 160; i++) { const u = -36 + rand() * 88, v = -2 + rand() * 32, k = dense(u, v); const [la, lo] = gridToLL(u, v); dot(la, lo, 3 + rand() * 5, 0.045 * k, '#FF8A3D'); }
      // arterial roads every 2 km, broken into lit segments that thin out past the city's edge (batched by brightness)
      const NB = 5, buckets = Array.from({ length: NB }, () => new Path2D());
      const seg = (u0, v0, u1, v1) => { const n = Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 0.5); for (let k = 0; k < n; k++) { const ua = u0 + (u1 - u0) * k / n, va = v0 + (v1 - v0) * k / n, ub = u0 + (u1 - u0) * (k + 1) / n, vb = v0 + (v1 - v0) * (k + 1) / n; const d = dense((ua + ub) / 2, (va + vb) / 2); if (rand() > d * 1.1) continue; const [a1, o1] = gridToLL(ua, va), [a2, o2] = gridToLL(ub, vb), P = buckets[Math.min(NB - 1, (d * NB) | 0)]; P.moveTo(X(o1), Y(a1)); P.lineTo(X(o2), Y(a2)); } };
      for (let u = -40; u <= 54; u += 2) seg(u, -3, u, 34);
      for (let v = -2; v <= 34; v += 2) seg(-40, v, 54, v);
      g.lineCap = 'round';
      buckets.forEach((P, i) => { const d = (i + 0.5) / NB; g.globalAlpha = 0.07 * d; g.lineWidth = Math.max(0.8, 0.4 / kmpp); g.strokeStyle = '#FF8A3D'; g.stroke(P); g.globalAlpha = (level === 2 ? 0.55 : 0.4) * d; g.lineWidth = Math.max(0.5, 0.05 / kmpp); g.strokeStyle = '#FFB86A'; g.stroke(P); });
      g.globalAlpha = 1;
      // local streets: a mesh of dimmer lights, thinning with distance from downtown
      const step = level === 2 ? 0.3 : 0.55;
      for (let u = -36; u <= 50; u += step) for (let v = -2; v <= 30; v += step) {
        const k = dense(u, v) * (0.45 + 0.55 * Math.exp(-Math.hypot(u, v) / 14));
        if (rand() > k * 0.75) continue;
        const [la, lo] = gridToLL(u + (rand() - 0.5) * 0.12, v + (rand() - 0.5) * 0.12);
        dot(la, lo, level === 2 ? 0.035 + rand() * 0.035 : 0.07, 0.1 + rand() * 0.18, LIGHT[(rand() * 5) | 0]);
      }
      // downtown core + CN Tower beacon
      for (let i = 0; i < (level === 2 ? 900 : 300); i++) { const u = gauss() * 1.5, v = Math.abs(gauss()) * 1.6; const [la, lo] = gridToLL(u, v); dot(la, lo, level === 2 ? 0.035 + rand() * 0.04 : 0.08, 0.35 + rand() * 0.4, rand() > 0.5 ? '#FFF0D8' : '#FFD08A'); }
      dot(43.6426, -79.3871, level === 2 ? 0.08 : 0.2, 1, '#FF5038');
      HWY.forEach(P => { line(P, Math.max(1, 0.6 / kmpp), '#FF9A45', 0.12); line(P, Math.max(0.6, 0.08 / kmpp), '#FFE2B8', 0.75); });
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    // water on top: crisp, dark shorelines with a faint moon sheen
    LAKES.forEach(L => poly(L, '#050B14'));
    poly(MANITOULIN, '#0B1016');
    line(ST_LAWRENCE, Math.max(1, 2.5 / kmpp), '#050B14');
    if (level >= 1) { poly(ISLANDS, '#0D1410'); line([[43.656, -79.33], [43.635, -79.325], [43.62, -79.322]], Math.max(1, 0.25 / kmpp), '#0D1410'); dot(43.628, -79.39, 0.3, 0.3, '#FFB45E'); }
    g.globalAlpha = 1;
    return cv;
  }

  // soft alpha falloff at a patch's edges so it melts into the coarser layer below
  function feather(cv, px) {
    const g = cv.getContext('2d'); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in';
    const W = cv.width, H = cv.height;
    const lx = g.createLinearGradient(0, 0, W, 0); lx.addColorStop(0, 'rgba(0,0,0,0)'); lx.addColorStop(px / W, '#000'); lx.addColorStop(1 - px / W, '#000'); lx.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lx; g.fillRect(0, 0, W, H);
    const ly = g.createLinearGradient(0, 0, 0, H); ly.addColorStop(0, 'rgba(0,0,0,0)'); ly.addColorStop(px / H, '#000'); ly.addColorStop(1 - px / H, '#000'); ly.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = ly; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    return cv;
  }

  /* ---------- three.js scene ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000004);
  const cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 400000);
  const ll = (lat, lon, r = R, out = new THREE.Vector3()) => { const phi = (lon + 180) * D2R, th = (90 - lat) * D2R; return out.set(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th)); };
  const disposables = [];
  const texOf = cv => { const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; disposables.push(t); return t; };
  const sunDir = ll(30, -20, 1).normalize();   // dawn is coming up over the Atlantic
  const layerMat = (map, opacity = 1, boost = 2.6) => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uOp: { value: opacity }, uBoost: { value: boost }, uSun: { value: sunDir }, uRim: { value: 1 } },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D map; uniform float uOp; uniform float uBoost; uniform float uRim; uniform vec3 uSun; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vec4 t = texture2D(map, vUv); vec3 c = t.rgb; float l = max(c.r, max(c.g, c.b));
        c *= 1.0 + uBoost * smoothstep(0.45, 1.0, l);                         // city lights push into the bloom
        float rim = pow(1.0 - max(dot(vN, vV), 0.0), 6.0) * uRim;
        float day = smoothstep(0.0, 0.6, dot(vN, uSun));
        c += rim * mix(vec3(0.06, 0.14, 0.36), vec3(0.9, 0.42, 0.16), day) * 0.5;
        gl_FragColor = vec4(c, t.a * uOp); }`
  });
  const patch = (box, segs, map, order, opacity, rOff = 0, boost) => {
    const phiS = (box.lon0 + 180) * D2R, phiL = (box.lon1 - box.lon0) * D2R, thS = (90 - box.lat1) * D2R, thL = (box.lat1 - box.lat0) * D2R;
    const geo = new THREE.SphereGeometry(R + rOff, segs, Math.max(8, Math.round(segs * thL / phiL)), phiS, phiL, thS, thL);
    const m = new THREE.Mesh(geo, layerMat(map, opacity, boost)); m.renderOrder = order; m.frustumCulled = false; scene.add(m); disposables.push(geo, m.material); return m;
  };

  // stars
  (() => {
    const n = 4200, p = new Float32Array(n * 3), c = new Float32Array(n * 3), v = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i < n; i++) { v.set(gauss(), gauss(), gauss()).normalize().multiplyScalar(150000); p.set([v.x, v.y, v.z], i * 3); const b = 0.25 + Math.pow(rand(), 6) * 2.2; col.setHSL(rand() > 0.8 ? 0.08 : 0.6, 0.3, 0.6).multiplyScalar(b); c.set([col.r, col.g, col.b], i * 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const st = new THREE.Points(geo, new THREE.PointsMaterial({ size: small ? 1.6 : 1.4, sizeAttenuation: false, vertexColors: true, transparent: true, depthTest: false, depthWrite: false }));
    st.renderOrder = -2; st.frustumCulled = false; scene.add(st); disposables.push(geo, st.material);
  })();

  // atmosphere shell
  const atmoU = { uSun: { value: sunDir }, uOp: { value: 1 } };
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.022, 96, 48), new THREE.ShaderMaterial({
    uniforms: atmoU, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uSun; uniform float uOp; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 v = normalize(vW - cameraPosition); float edge = dot(-v, vN); float f = pow(clamp(1.0 - abs(edge) * 1.0, 0.0, 1.0), 5.0) ;
        float day = smoothstep(0.0, 0.7, dot(vN, uSun));
        vec3 c = mix(vec3(0.16, 0.36, 1.0), vec3(1.0, 0.5, 0.2), day) * (0.5 + day * 1.4);
        gl_FragColor = vec4(c * f * 0.9 * uOp, 1.0); }`
  }));
  atmo.renderOrder = -1; atmo.frustumCulled = false; scene.add(atmo); disposables.push(atmo.geometry, atmo.material);

  // globe + nested detail patches
  const S = small ? 0.67 : 1;
  const base = paint(2048 * S | 0, 1024 * S | 0, { lon0: -180, lon1: 180, lat0: -90, lat1: 90 }, 0);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(R, 160, 80), layerMat(texOf(base), 1, 2.0)); globe.renderOrder = 0; globe.frustumCulled = false; scene.add(globe); disposables.push(globe.geometry, globe.material);
  const BOX1 = { lon0: -100, lon1: -56, lat0: 24, lat1: 56 }, BOX2 = { lon0: -81.2, lon1: -77.4, lat0: 42.7, lat1: 44.7 }, BOX3 = { lon0: -79.78, lon1: -79.02, lat0: 43.5, lat1: 43.94 };
  patch(BOX1, 160, texOf(feather(paint(3072 * S | 0, 2304 * S | 0, BOX1, 0), 90 * S)), 1, 1, 0, 2.2);
  // the close-up patches are painted a moment later, during the countdown, so the first frame shows up sooner
  const deferred = [
    () => patch(BOX2, 64, texOf(feather(paint(2048 * S | 0, 1400 * S | 0, BOX2, 1), 120 * S)), 2, 1, 0, 2.4),
    () => patch(BOX3, 48, texOf(feather(paint(2048 * S | 0, 1500 * S | 0, BOX3, 2), 220 * S)), 3, 1, 0, 2.6)
  ];
  // cloud deck over southern Ontario: stacked sheets you can see from orbit and then fall through
  const CL = { lon0: -81.8, lon1: -77.0, lat0: 42.3, lat1: 45.0 };
  const cloudTex = window.ClaudeClouds.texture(THREE, 512);

  const CLOUD_ALTS = [11.5, 10.2, 8.9, 7.7, 6.4];
  const cloudLayers = CLOUD_ALTS.map((a, i) => {
    const phiS = (CL.lon0 + 180) * D2R, phiL = (CL.lon1 - CL.lon0) * D2R, thS = (90 - CL.lat1) * D2R, thL = (CL.lat1 - CL.lat0) * D2R;
    const geo = new THREE.SphereGeometry(R + a, 72, 48, phiS, phiL, thS, thL);
    const mat = window.ClaudeClouds.sheetMaterial(THREE, cloudTex, { repeat: [16 + i * 3, 12 + i * 2.2], offset: [i * 0.37, i * 0.61], cover: [0.36, 0.4, 0.46, 0.55, 0.66][i], tone: i / (CLOUD_ALTS.length - 1), feather: true });
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 4 + (CLOUD_ALTS.length - i); m.frustumCulled = false; scene.add(m); disposables.push(geo, mat);
    return m;
  });
  // inside the deck: a screen-filling layer of the same cloud, so it's never a flat wash
  const fogQuad = window.ClaudeClouds.fogQuad(THREE, cloudTex); scene.add(fogQuad); disposables.push(fogQuad.geometry, fogQuad.material);

  /* ---------- camera pose ---------- */
  const T = ll(43.645, -79.385), up0 = T.clone().normalize(), east = new THREE.Vector3(0, 1, 0).cross(up0).normalize(), north = up0.clone().cross(east).normalize();
  const m4 = new THREE.Matrix4(), upV = new THREE.Vector3(), eye = new THREE.Vector3();
  // alt: km above the ground; f: 0 = far south looking north across the curve of the Earth, 1 = straight above Toronto looking down
  function pose(alt, f, shake = 0) {
    const lat = 43.645 - (1 - f) * 9.5, lon = -79.385;
    ll(lat, lon, R + alt, eye);
    const look = T.clone();
    look.addScaledVector(north, (1 - f) * 900);      // aim past Toronto at first so the horizon shows, then onto it
    upV.copy(eye).normalize().lerp(north, Math.pow(f, 3)).normalize();
    if (shake) { eye.addScaledVector(east, (Math.random() - 0.5) * shake * alt * 0.004); eye.addScaledVector(north, (Math.random() - 0.5) * shake * alt * 0.004); }
    cam.position.copy(eye); cam.up.copy(upV); cam.lookAt(look);
    cam.near = Math.min(Math.max(0.02, alt * 0.25), 0.6 * Math.max(0.02, alt - 6.4)); cam.far = 400000; cam.updateProjectionMatrix();
    atmoU.uOp.value = THREE.MathUtils.smoothstep(alt, 60, 600);
    // the deck fades in as you come down out of orbit; once you're in it, the fog layer takes over
    const vis = 0.55 + 0.45 * (1 - THREE.MathUtils.smoothstep(alt, 40, 900));
    // upper layers are visible from orbit; the lower, thicker ones build in as you get close, so the deck thickens naturally
    cloudLayers.forEach((m, i) => { const near = i < 2 ? 1 : 1 - THREE.MathUtils.smoothstep(alt, 25, 140 + i * 40); m.material.uniforms.uOp.value = vis * near * (alt < CLOUD_ALTS[i] ? 0.0 : 1); });
    fogQuad.material.uniforms.uOp.value = 1 - THREE.MathUtils.smoothstep(alt, 7.0, 11.0);
    // skip drawing anything that can't be seen: faded-out layers, and everything behind the cloud once it fills the screen
    const fq = fogQuad.material.uniforms.uOp.value, solid = fq > 0.995;
    scene.children.forEach(o => { if (o !== fogQuad) o.visible = !solid; });
    if (!solid) { atmo.visible = atmoU.uOp.value > 0.003; cloudLayers.forEach(m => { m.visible = m.material.uniforms.uOp.value > 0.003; }); }
    fogQuad.visible = fq > 0.003;
    return fq;
  }
  pose(1700, 0);

  return {
    scene, cam, pose, fogQuad,
    // paints the next close-up patch; returns false once everything is painted
    more() { const f = deferred.shift(); if (f) f(); return deferred.length > 0; },
    resize() { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); },
    dispose() { disposables.forEach(d => d.dispose && d.dispose()); },
    _paint: paint, _boxes: { BOX1, BOX2, BOX3 }
  };
};
