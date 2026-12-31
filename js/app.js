import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import * as C from './core.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

let model = C.sampleModel();
let selected = null;
let issues = [];
const hidden = new Set();

/* ---------- 3D view (the rest of the page still works without WebGL) ---------- */
let scene, camera, controls, renderer, group;
const meshes = [];
function initView() {
  const box = $('#view');
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
  catch { box.textContent = 'This browser cannot show the 3D view (WebGL is unavailable).'; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  box.append(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.5, 5000);
  controls = new OrbitControls(camera, renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(40, 80, 30);
  scene.add(sun);
  group = new THREE.Group();
  scene.add(group);
  new ResizeObserver(() => {
    const w = box.clientWidth, h = box.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }).observe(box);
  let down;
  renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(meshes)[0];
    if (hit) select(hit.object.userData.id);
  });
  renderer.setAnimationLoop(() => renderer.render(scene, camera));
}

function frame() {
  if (!camera) return;
  const pts = model.parcels.flatMap((p) => p.polygon);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 30);
  controls.target.set(cx, 0, -cy);
  camera.position.set(cx - size * 0.7, size * 0.75, -cy + size * 1.05);
  controls.update();
}

// Plan polygon (x east, y north) extruded up; three.js is y-up so north maps to -z.
function solid(ring, z0, z1) {
  const shape = new THREE.Shape(ring.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, z0, 0);
  return g;
}

function draw() {
  if (!group) return;
  group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  group.clear();
  meshes.length = 0;
  for (const p of model.parcels) {
    const pts = [...p.polygon, p.polygon[0]].map((q) => new THREE.Vector3(q[0], 0.05, -q[1]));
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x14231f })));
  }
  const spread = Number($('#explode').value);
  const conflicted = new Set(issues.filter((i) => i.severity === 'error').flatMap((i) => i.ids));
  for (const u of model.units) {
    if (hidden.has(u.type)) continue;
    const lift = ['A', 'C', 'P', 'R'].includes(u.type) ? u.level * spread : 0;
    const geo = solid(u.polygon, u.zmin + lift, u.zmax + lift);
    const on = u.id === selected;
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
      color: conflicted.has(u.id) ? 0xdc2626 : C.TYPES[u.type].color,
      transparent: true, opacity: on ? 0.95 : u.type === 'R' ? 0.18 : 0.62, depthWrite: on,
      emissive: on ? 0x333300 : 0,
    }));
    mesh.userData.id = u.id;
    meshes.push(mesh);
    group.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: on ? 0x000000 : 0x40524a })));
  }
}

/* ---------- panels ---------- */
function select(id) {
  selected = id;
  renderDetail();
  draw();
  document.querySelectorAll('#units tbody tr').forEach((r) => r.classList.toggle('on', r.dataset.id === id));
}

function renderDetail() {
  const u = model.units.find((x) => x.id === selected);
  if (!u) { $('#detail').innerHTML = '<p>Select a volume in the 3D view or the table.</p>'; return; }
  const parcel = model.parcels.find((p) => p.key === u.parcel);
  const mid = u.polygon.reduce((s, p) => [s[0] + p[0] / u.polygon.length, s[1] + p[1] / u.polygon.length], [0, 0]);
  const [lon, lat] = C.toLonLat(mid, model.origin);
  $('#detail').innerHTML = `<h3>${esc(u.name)}</h3><code>${esc(u.id)}</code>
    <p>${esc(C.TYPES[u.type].name)}<br>Parcel: ${esc(parcel?.name)}<br>Right: ${esc(u.right)}<br>Holder: ${esc(u.owner || 'not recorded')}<br>
    Floor area: ${C.area(u.polygon).toFixed(1)} m²<br>Volume: ${C.volume(u).toFixed(1)} m³<br>Centre: ${lat.toFixed(6)}, ${lon.toFixed(6)}</p>
    <button id="remove">Remove volume</button>`;
  $('#remove').onclick = () => { model.units = model.units.filter((x) => x !== u); selected = null; render(); };
}

function render() {
  issues = C.validate(model);
  $('#units tbody').innerHTML = model.units.map((u) => `<tr data-id="${esc(u.id)}" tabindex="0"><td>${esc(u.id)}</td><td>${esc(u.name)}</td>
    <td>${esc(C.TYPES[u.type].name)}</td><td>${u.zmin.toFixed(1)} to ${u.zmax.toFixed(1)}</td><td>${C.volume(u).toFixed(0)}</td><td>${esc(u.owner || '—')}</td></tr>`).join('')
    || '<tr><td colspan="6">No property volumes yet. Add one, or register point cloud results.</td></tr>';
  $('#issues').innerHTML = issues.map((i) => `<li class="${i.severity}"><b>${i.rule}</b> — ${esc(i.message)}</li>`).join('')
    || '<li class="ok">No conflicts found.</li>';
  $('#add [name=parcel]').innerHTML = model.parcels.map((p) => `<option value="${p.key}">${esc(p.name)}</option>`).join('');
  select(selected);
}

function load(next) {
  model = C.assignIds(next);
  selected = null;
  render();
  frame();
}

function download(name, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#layers').innerHTML = Object.entries(C.TYPES).filter(([k]) => k !== 'S').map(([k, t]) =>
  `<label><input type="checkbox" value="${k}" checked> <i style="background:${hex(t.color)}"></i>${t.name}</label>`).join('') +
  '<span><i style="background:#dc2626"></i>In conflict</span>';
$('#layers').onchange = (e) => { e.target.checked ? hidden.delete(e.target.value) : hidden.add(e.target.value); draw(); };
$('#explode').oninput = draw;
$('#units tbody').onclick = (e) => { const r = e.target.closest('tr[data-id]'); if (r) select(r.dataset.id); };
$('#units tbody').onkeydown = (e) => { if (e.key === 'Enter') select(e.target.dataset.id); };
$('#add [name=type]').innerHTML = Object.entries(C.TYPES).filter(([k]) => k !== 'S').map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
$('#add').onsubmit = (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const n = (k) => Number(f[k]);
  const unit = { name: f.name, type: f.type, parcel: f.parcel, level: Math.trunc(n('level')), owner: f.owner.trim(), right: 'Ownership',
    polygon: C.rect(n('x'), n('y'), n('w'), n('d')), zmin: n('zmin'), zmax: n('zmax') };
  model.units.push(unit);
  C.assignIds(model);
  selected = unit.id;
  render();
};
$('#reset').onclick = () => load(C.sampleModel());
$('#exp-geo').onclick = () => download('ulpin3d.geojson', C.toGeoJSON(model));
$('#exp-city').onclick = () => download('ulpin3d.city.json', C.toCityJSON(model));
$('#geojson').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try { load(C.parcelsFromGeoJSON(JSON.parse(await file.text()))); }
  catch (err) { alert('Could not import: ' + err.message); }
  e.target.value = '';
};
$('#conflict').onclick = () => {
  if (model.units.some((u) => u.name === 'Disputed basement')) return;
  const p = model.units.find((u) => u.zmin < 0) || model.units[0];
  if (!p) return;
  model.units.push({ name: 'Disputed basement', type: 'P', parcel: p.parcel, level: p.level, owner: '', right: 'Claimed',
    polygon: p.polygon.map(([x, y]) => [x + 3, y + 3]), zmin: p.zmin, zmax: p.zmax });
  C.assignIds(model);
  render();
};
$('#lookup').onsubmit = (e) => {
  e.preventDefault();
  const r = C.parse3dUlpin($('#code').value);
  const out = $('#decoded');
  if (!r) { out.textContent = 'Not a 3D ULPIN. Expected: 14 characters-type-level-serial-check.'; return; }
  if (!r.valid) { out.textContent = 'Check character does not match. The ID was probably mistyped.'; return; }
  const u = model.units.find((x) => x.id === $('#code').value.trim().toUpperCase());
  out.textContent = `Well formed: ${C.TYPES[r.type].name}, level ${r.level}, serial ${r.serial}, parcel ${r.base}. ` +
    (u ? `Registered here as ${u.name}.` : 'Not in the current registry.');
  if (u) select(u.id);
};

/* ---------- point cloud ---------- */
let cloud = [], found = [];
function process(points, label) {
  try {
    const t = performance.now();
    found = C.extractBuildings(points);
    cloud = points;
    $('#cloud-status').textContent = `${label}: ${points.length.toLocaleString()} points, ${found.length} building(s) in ${((performance.now() - t) / 1000).toFixed(2)} s.`;
  } catch (err) {
    cloud = []; found = [];
    $('#cloud-status').textContent = err.message;
  }
  $('#register').disabled = !found.length;
  $('#found tbody').innerHTML = found.map((b, i) => `<tr><td>B${i + 1}</td><td>${C.area(b.footprint).toFixed(0)}</td><td>${b.height.toFixed(1)}</td><td>${b.floors}</td><td>${b.method}</td></tr>`).join('');
  drawPlan();
}

function drawPlan() {
  const cv = $('#plan'), g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  if (!cloud.length) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, y, z] of cloud) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const s = Math.min((cv.width - 20) / (x1 - x0 || 1), (cv.height - 20) / (y1 - y0 || 1));
  const px = (x, y) => [10 + (x - x0) * s, cv.height - 10 - (y - y0) * s];
  for (const [x, y, z] of [...cloud].sort((a, b) => a[2] - b[2])) {
    const t = (z - z0) / (z1 - z0 || 1);
    g.fillStyle = `hsl(${160 - 120 * t} 60% ${30 + 40 * t}%)`;
    g.fillRect(...px(x, y), 2, 2);
  }
  g.lineWidth = 2; g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.font = '16px system-ui';
  found.forEach((b, i) => {
    g.beginPath();
    b.footprint.forEach((p, k) => (k ? g.lineTo(...px(...p)) : g.moveTo(...px(...p))));
    g.closePath(); g.stroke();
    g.fillText(`B${i + 1}`, ...px(...b.footprint[0]));
  });
}

$('#run').onclick = () => process(C.syntheticCloud(), 'Synthetic scene');
$('#xyz').onchange = async (e) => {
  const file = e.target.files[0];
  if (file) process(C.parseXYZ(await file.text()), file.name);
  e.target.value = '';
};
// Builds a new site from the extracted buildings, with one provisional parcel around each.
$('#register').onclick = () => {
  const per = Math.min(8, Math.max(1, Math.trunc(Number($('#per').value)) || 1));
  const next = { origin: model.origin, parcels: [], units: [] };
  // Shift large projected coordinates (e.g. UTM) back to a local origin.
  const ox = Math.min(...cloud.map((p) => p[0]).slice(0, 50000)), oy = Math.min(...cloud.map((p) => p[1]).slice(0, 50000));
  found.forEach((b, i) => {
    const ring = b.footprint.map(([x, y]) => [x - ox, y - oy]);
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    const key = 'P' + (i + 1);
    next.parcels.push({ key, name: `Provisional parcel B${i + 1}`, polygon: C.rect(Math.min(...xs) - 3, Math.min(...ys) - 3,
      Math.max(...xs) - Math.min(...xs) + 6, Math.max(...ys) - Math.min(...ys) + 6) });
    for (let f = 0; f < b.floors; f++)
      C.splitFootprint(ring, per).forEach((polygon, k) => next.units.push({ name: `B${i + 1} floor ${f} unit ${k + 1}`, type: 'A', parcel: key,
        level: f, polygon, zmin: b.levels[f], zmax: b.levels[f + 1], owner: '', right: 'Unassigned' }));
  });
  load(next);
  $('#registry').scrollIntoView();
};

initView();
render();
frame();
process(C.syntheticCloud(), 'Synthetic scene');
