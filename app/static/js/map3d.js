/* Philippines choropleth. Geometry built once; data updates only touch colour
   (+ height on the 3D landing map). The dashboard map is flat (`flat: true`):
   colour only, top-down camera, Tilt 45° as an optional view.
   Click / keyboard selection, hover tooltip. */
import * as THREE from "three";
import { SCALES, scaleColor, FONT_CODE } from "./panels/common.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

const SCALE = 0.9;

function project([lon, lat]) {
  return [ (lon - 122.0) * SCALE, (lat - 12.6) * SCALE ];
}

function shapeFromRing(ring) {
  const s = new THREE.Shape();
  ring.forEach(([lon, lat], i) => {
    const [x, y] = project([lon, lat]);
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  });
  s.closePath();
  return s;
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = project(ring[i]);
    const [x2, y2] = project(ring[i + 1]);
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

function geometryFor(feature) {
  const geom = feature.geometry;
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  const shapes = [];
  polys.forEach((rings) => {
    if (!rings.length) return;
    if (ringArea(rings[0]) < 3e-5) return; // drop degenerate slivers only
    const outer = shapeFromRing(rings[0]);
    for (let i = 1; i < rings.length; i++) {
      const path = new THREE.Path();
      rings[i].forEach(([lon, lat], j) => {
        const [x, y] = project([lon, lat]);
        if (j === 0) path.moveTo(x, y); else path.lineTo(x, y);
      });
      path.closePath();
      outer.holes.push(path);
    }
    shapes.push(outer);
  });
  const shapeGeo = new THREE.ExtrudeGeometry(shapes, {
    depth: 1, bevelEnabled: false, curveSegments: 1,
  });
  shapeGeo.rotateX(-Math.PI / 2); // extrude +Y, map lies on the ground plane
  return shapeGeo;
}


function outlineGeometry(feature) {
  const geom = feature.geometry;
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  const pts = [];
  polys.forEach((rings) => rings.forEach((ring) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, z1] = project(ring[i]);
      const [x2, z2] = project(ring[i + 1]);
      pts.push(x1, 1.002, -z1, x2, 1.002, -z2);
    }
    const [x0, z0] = project(ring[0]);
    const [xn, zn] = project(ring[ring.length - 1]);
    pts.push(xn, 1.002, -zn, x0, 1.002, -z0);
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 3));
  return g;
}

export class PHMap {
  constructor(container, { onSelect, onHover, onClear, flat = false, wheelGuard = false } = {}) {
    this.el = container;
    this.flat = flat;
    this.wheelGuard = wheelGuard;
    this.view = flat ? "top" : "tilt";
    this.showLabels = false; // always-on codes collide (Region I/CAR, XI/XII); names show on hover, zoom and selection
    this._atHome = true; // camera still at the default framing (refit on resize)
    this.onSelect = onSelect || (() => {});
    this.onHover = onHover || (() => {});
    this.onClear = onClear || (() => {});
    this.regions = new Map();
    this.data = new Map();
    this.focusIndex = 0;
    this.selectedId = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._tweenRaf = null;
    this._dataRaf = null;
    this.hovered = null;
    this._init();
  }

  _init() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(this.el.clientWidth, this.el.clientHeight);
    this.renderer.setClearColor(0x0d2422, 1);
    this.el.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(this.el.clientWidth, this.el.clientHeight);
    Object.assign(this.labelRenderer.domElement.style, {
      position: "absolute", top: "0", left: "0", pointerEvents: "none",
    });
    this.el.appendChild(this.labelRenderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d2422);
    this.camera = new THREE.PerspectiveCamera(38, this.el.clientWidth / this.el.clientHeight, 0.1, 200);
    this.camera.position.set(0, 15.5, 11.5);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 40;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(85);
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener("change", () => this.render());
    this.controls.addEventListener("start", () => { this._cancelTween(); this._atHome = false; });
    if (this.flat) this.controls.enableRotate = false; // rotation only in the Tilt view

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    const dir = new THREE.DirectionalLight(0xffffff, 2.1);
    dir.position.set(-6, 12, 8);
    this.scene.add(dir);
    const rim = new THREE.DirectionalLight(0x88bbd0, 0.8);
    rim.position.set(8, 4, -6);
    this.scene.add(rim);

    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.labels = new THREE.Group();
    this.scene.add(this.labels);
    this._bindInput();
    this._resize = () => this.resize();
    window.addEventListener("resize", this._resize);
    this.render();
  }

  async load(geojson, meta) {
    this.meta = new Map((meta || []).map((m) => [m.geo_id, m]));
    geojson.features.forEach((f) => {
      const id = f.properties.geolocation;
      const geo = geometryFor(f);
      // Flat map: unlit material so the fill is exactly the legend colour.
      const mat = this.flat
        ? new THREE.MeshBasicMaterial({ color: 0x575d6d })
        : new THREE.MeshStandardMaterial({ color: 0x575d6d, roughness: 0.85, metalness: 0.05 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.scale.y = this.flat ? 0.02 : 0.15;
      const outlinePts = outlineGeometry(f);
      const edges = new THREE.LineSegments(
        outlinePts,
        new THREE.LineBasicMaterial({ color: 0x14201f, transparent: true, opacity: 0.55 }),
      );
      mesh.add(edges);
      const alert = new THREE.LineSegments(
        outlinePts.clone(),
        new THREE.LineBasicMaterial({ color: 0xff7a52, transparent: true, opacity: 0.95 }),
      );
      alert.visible = false;
      mesh.add(alert);
      mesh.userData = { id, alert, edges };
      const labelDiv = document.createElement("div");
      labelDiv.textContent = f.properties.region_short || "";
      Object.assign(labelDiv.style, {
        color: "#f2f5f1", fontSize: "12px", fontFamily: FONT_CODE, fontWeight: "500",
        letterSpacing: ".02em", textShadow: "0 0 3px #0d2422, 0 1px 2px rgba(0,0,0,.9)", opacity: ".95",
      });
      const label = new CSS2DObject(labelDiv);
      label.userData.regionId = id;
      const center = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
      label.position.set(center.x, 1.1, center.z);
      this.labels.add(label);
      this.group.add(mesh);
      this.regions.set(id, mesh);
    });
    this.bounds = new THREE.Box3().setFromObject(this.group);
    if (this.flat) this.fitTopDown(false);
    this.render();
  }

  // Camera straight above the islands, framed to fit the container.
  _topDownPose() {
    const b = this.bounds || new THREE.Box3(new THREE.Vector3(-5, 0, -8), new THREE.Vector3(5, 0, 8));
    const c = b.getCenter(new THREE.Vector3());
    const size = b.getSize(new THREE.Vector3());
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const aspect = this.camera.aspect || 1;
    const dist = Math.max((size.z / 2) / half, (size.x / 2) / (half * aspect)) * 1.06;
    return [new THREE.Vector3(c.x, dist, c.z + 0.001), new THREE.Vector3(c.x, 0, c.z)];
  }

  fitTopDown(animate = true) {
    this.view = "top";
    this._atHome = true;
    if (this.flat) this.controls.enableRotate = false;
    const [pos, target] = this._topDownPose();
    if (animate) this._tweenCamera(pos, target);
    else { this.camera.position.copy(pos); this.controls.target.copy(target); this.camera.lookAt(target); this.render(); }
  }

  update(rows, metric) {
    this.metric = metric;
    const stops = SCALES[metric] || SCALES.yoy;
    const [lo, hi] = [stops[0][0], stops[stops.length - 1][0]];
    this.data = new Map(rows.map((r) => [r.geo_id, r]));
    const targets = [];
    this.regions.forEach((mesh, id) => {
      const row = this.data.get(id);
      let color;
      let height;
      let alertWanted = false;
      if (row) {
        const v = Number(row.value);
        const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
        color = new THREE.Color(scaleColor(stops, v));
        height = this.flat ? 0.02 : 0.04 + Math.max(0.02, t) * 0.30;
        // Red outline always means year-on-year inflation above the 4% target.
        const yoy = row.yoy ?? (metric === "yoy" ? v : null);
        alertWanted = yoy != null && yoy > 4;
        mesh.userData.value = v;
        mesh.userData.yoy = row.yoy ?? null;
        mesh.userData.rank = row.rank;
      } else {
        color = new THREE.Color(0x6a7573);
        height = this.flat ? 0.02 : 0.04;
        mesh.userData.value = null;
        mesh.userData.rank = null;
      }
      mesh.userData.baseColor = color.clone();
      mesh.userData.alertWanted = alertWanted;
      targets.push({
        mesh,
        c0: mesh.material.color.clone(),
        c1: color,
        h0: mesh.scale.y,
        h1: height,
      });
    });
    this._animateData(targets);
  }

  _animateData(targets) {
    if (this._dataRaf) cancelAnimationFrame(this._dataRaf);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const apply = (e) => {
      targets.forEach((t) => {
        t.mesh.material.color.copy(t.c0).lerp(t.c1, e);
        t.mesh.scale.y = t.h0 + (t.h1 - t.h0) * e;
      });
    };
    if (reduce) {
      apply(1);
      this.highlight(this.selectedId);
      this.render();
      return;
    }
    const t0 = performance.now();
    const dur = 300;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      apply(e);
      this.render();
      if (k < 1) {
        this._dataRaf = requestAnimationFrame(step);
      } else {
        this._dataRaf = null;
        this.highlight(this.selectedId);
      }
    };
    this._dataRaf = requestAnimationFrame(step);
  }

  highlight(id) {
    this.selectedId = id;
    const GRAPHITE = new THREE.Color(0x6a7573);
    this.regions.forEach((mesh, rid) => {
      const on = rid === id;
      const base = mesh.userData.baseColor || mesh.material.color;
      if (id) {
        mesh.material.color.copy(on ? base : GRAPHITE);
        mesh.material.opacity = on ? 1 : 0.45;
        mesh.material.transparent = !on;
        mesh.userData.alert.visible = false;
      } else {
        mesh.material.color.copy(base);
        mesh.material.opacity = 1;
        mesh.material.transparent = false;
        mesh.userData.alert.visible = !!mesh.userData.alertWanted;
      }
      if (mesh.material.emissive) {
        mesh.material.emissive.setHex(on ? 0xb8791f : 0x000000);
        mesh.material.emissiveIntensity = on ? 0.28 : 0;
      }
    });
    this.hovered = null;
    this.render();
  }

  setView(kind) {
    if (kind === "top") this.fitTopDown();
    else if (kind === "tilt") {
      this.view = "tilt";
      this._atHome = false;
      this.controls.enableRotate = true;
      const [, target] = this._topDownPose();
      this._tweenCamera(new THREE.Vector3(target.x, 15, target.z + 15), target);
    } else this.resetView();
  }

  render() {
    if (!this.renderer) return;
    const zoomed = this.camera.position.distanceTo(this.controls.target) < (this.flat ? 15 : 13);
    this.labels.children.forEach((label) => {
      label.visible = this.selectedId
        ? label.userData.regionId === this.selectedId
        : zoomed || (this.flat && this.showLabels);
    });
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    if (this.flat && this._atHome && this.view === "top" && this.bounds) this.fitTopDown(false);
    this.render();
  }

  _pick(evt) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((evt.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((evt.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.regions.values()], false);
    return hits.length ? hits[0].object : null;
  }

  _bindInput() {
    const el = this.renderer.domElement;
    el.style.cursor = "grab";
    if (this.wheelGuard) this._guardWheel(el);
    el.addEventListener("pointermove", (e) => {
      const mesh = this._pick(e);
      if (mesh) {
        el.style.cursor = "pointer";
        const { id, value, yoy, rank } = mesh.userData;
        if (this.flat) this.setHover(id);
        this.onHover({ id, value, yoy, rank, x: e.clientX, y: e.clientY });
      } else {
        el.style.cursor = "grab";
        if (this.flat) this.setHover(null);
        this.onHover(null);
      }
    });
    el.addEventListener("pointerleave", () => { if (this.flat) this.setHover(null); this.onHover(null); });
    el.addEventListener("click", (e) => {
      const mesh = this._pick(e);
      if (!mesh) { this.highlight(null); this.onClear(); return; }
      if (mesh.userData.id === this.selectedId) {
        this.highlight(null);
        this.onClear();
      } else {
        this.highlight(mesh.userData.id);
        this.onSelect(mesh.userData.id);
      }
    });
    el.addEventListener("dblclick", (e) => {
      const mesh = this._pick(e);
      if (mesh) this.focusCamera(mesh);
    });
    this.el.addEventListener("keydown", (e) => {
      const ids = [...this.regions.keys()];
      if (!ids.length) return;
      if (e.key === "Escape") { this.highlight(null); this.onClear(); return; }
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        this.focusIndex = (this.focusIndex + 1) % ids.length; e.preventDefault();
        this.highlight(ids[this.focusIndex]); this.onSelect(ids[this.focusIndex], { keyboard: true });
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        this.focusIndex = (this.focusIndex - 1 + ids.length) % ids.length; e.preventDefault();
        this.highlight(ids[this.focusIndex]); this.onSelect(ids[this.focusIndex], { keyboard: true });
      }
      if (e.key === "Enter") {
        this.onSelect(ids[this.focusIndex], { keyboard: true });
      }
    });
  }

  // Scroll wheel scrolls the page; it zooms only with Ctrl/Cmd held or after the map is clicked.
  // Touch: one-finger vertical swipes scroll the page.
  _guardWheel(el) {
    this.controls.enableZoom = false;
    el.style.touchAction = "pan-y";
    const hint = document.createElement("div");
    hint.className = "map-hint";
    hint.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "Hold ⌘ and scroll to zoom, or click the map first" : "Hold Ctrl and scroll to zoom, or click the map first";
    this.el.appendChild(hint);
    let hintTimer = null;
    const arm = (on) => {
      this._armed = on;
      el.style.touchAction = on ? "none" : "pan-y";
    };
    this.el.addEventListener("wheel", (e) => {
      const ok = e.ctrlKey || e.metaKey || this._armed;
      this.controls.enableZoom = !!ok;
      if (!ok) {
        hint.classList.add("show");
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => hint.classList.remove("show"), 1400);
      }
    }, { capture: true, passive: true });
    el.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") arm(true); });
    this.el.addEventListener("pointerleave", () => arm(false));
  }

  _cancelTween() {
    if (this._tweenRaf) {
      cancelAnimationFrame(this._tweenRaf);
      this._tweenRaf = null;
    }
  }

  _tweenCamera(pos, target, duration = 600) {
    this._cancelTween();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.camera.lookAt(target);
      this.render();
      return;
    }
    const fromPos = this.camera.position.clone();
    const fromTarget = this.controls.target.clone();
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / duration);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(fromPos, pos, e);
      this.controls.target.lerpVectors(fromTarget, target, e);
      this.camera.lookAt(this.controls.target);
      this.render();
      if (k < 1) {
        this._tweenRaf = requestAnimationFrame(step);
      } else {
        this._tweenRaf = null;
      }
    };
    this._tweenRaf = requestAnimationFrame(step);
  }

  focusCamera(mesh, k = 2.8) { // k: camera distance in region widths
    const box = new THREE.Box3().setFromObject(mesh);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z, 0.7);
    this._atHome = false;
    const pos = this.view === "top"
      ? new THREE.Vector3(center.x, center.y + span * k * 1.5, center.z + 0.001) // stay overhead on the flat map
      : new THREE.Vector3(center.x, center.y + span * k, center.z + span * k);
    this._tweenCamera(pos, center);
  }

  zoomTo(id, k) {
    const mesh = this.regions.get(id);
    if (mesh) this.focusCamera(mesh, k);
  }

  setHover(id) {
    if (this.hovered === id) return;
    const prev = this.regions.get(this.hovered);
    if (prev && this.hovered !== this.selectedId) this.highlight(this.selectedId); // restore colours
    this.hovered = id;
    const mesh = this.regions.get(id);
    if (mesh && id !== this.selectedId) {
      const base = mesh.userData.baseColor || mesh.material.color;
      mesh.material.color.copy(base).lerp(new THREE.Color(0xffffff), 0.35);
      mesh.material.opacity = 1;
      mesh.material.transparent = false;
    }
    this.render();
  }

  startAt(pos, target) { // plain arrays so callers need no THREE import
    this.controls.target.set(...target);
    this.camera.position.set(...pos);
    this.camera.lookAt(this.controls.target);
    this.render();
  }

  flyTo(pos, target) {
    this._tweenCamera(new THREE.Vector3(...pos), new THREE.Vector3(...target));
  }

  resetView() {
    if (this.flat) { this.fitTopDown(); return; }
    this.controls.target.set(0, 0, 0);
    this._tweenCamera(new THREE.Vector3(0, 15.5, 11.5), new THREE.Vector3(0, 0, 0), 700);
  }
}
