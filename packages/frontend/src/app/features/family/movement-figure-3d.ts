import {
  BackSide, BoxGeometry, CircleGeometry, DirectionalLight, Group, LatheGeometry, Matrix4, Mesh, PCFShadowMap,
  PerspectiveCamera, Quaternion, Scene, ShaderMaterial, ShadowMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderer,
  type BufferGeometry, type Material, type Object3D,
} from 'three';
import { FIGURE_PARTS, type Joints, type V3 } from './movement-figure';
import { OUTLINE_FRAG, OUTLINE_VERT, SKETCH_FRAG, SKETCH_VERT } from './movement-sketch';
import type { Body } from './movement-body';

/**
 * The tai chi figure in 3D (movement-figure.component.ts), drawn as a pencil sketch on grid paper: ink outlines round
 * every part, the shaded side hatched in pencil strokes (crossed where it's darkest), and a shadow on the floor, so the
 * body's shape and which way each part faces read at a glance. An athletic figure in shorts, barefoot: broad shoulders
 * and chest, a narrow waist, arms and calves with muscle; chest, waist and hips turning separately, hands with the palm
 * facing as the move asks, feet pointing where they do, and a bald head with nose and ears showing where it looks.
 *
 * It only draws: where every joint is comes from movement-figure.ts (`joints`), the same as the flat drawing used when
 * a device has no 3D. Built from simple shapes here, needing nothing downloaded; once the full body has loaded
 * (movement-body.ts, a real man's shape with muscles), that's drawn instead, and these shapes stay for when it can't.
 */

/** How light each kind of part is drawn, 1 = paper white in full light; darker tones get hatched sooner. */
const TONES = { skin: 1, shorts: 0.66, chair: 0.8 };


/** From the front and a little to the figure's left, as the flat drawing (movement-figure.ts `seen`). */
export const VIEW_YAW = 28;
const LOOK_AT = new Vector3(0, 0.86, 0);
/** Sitting, the feet come forward and lower on the screen: look a little lower, so they aren't cut off. */
const LOOK_AT_SEATED = 0.72;
const DISTANCE = 5.2;

/** A rounded, tapering shape along +y from 0 to `length`: radii at points along it, with round ends. */
function limb(length: number, radii: [number, number][], segments = 18): BufferGeometry {
  const pts: Vector2[] = [];
  const r0 = radii[0][1], r1 = radii[radii.length - 1][1];
  // The near end, a half-sphere.
  for (let i = 0; i <= 6; i++) { const a = (-Math.PI / 2) + (i / 6) * (Math.PI / 2); pts.push(new Vector2(Math.cos(a) * r0, Math.sin(a) * r0)); }
  for (const [t, r] of radii.slice(1, -1)) pts.push(new Vector2(r, t * length));
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); pts.push(new Vector2(Math.cos(a) * r1, length + Math.sin(a) * r1)); }
  return new LatheGeometry(pts, segments);
}

/** A body shape around +y: half-widths along its height, rounded at the top; `depth` squashes it front to back. */
function trunk(profile: [number, number][], segments = 28): BufferGeometry {
  const g = new LatheGeometry(profile.map(([y, r]) => new Vector2(r, y)), segments);
  return g;
}

/** A chair to sit on (`seated`), to hold at the side (`holdX`), or in front (`front`: how far, and the figure's facing). */
export interface Chair { seated: boolean; holdX: number | null; front?: { z: number; facing: number } | null }

const UP = new Vector3(0, 1, 0);
const v3 = (v: V3) => new Vector3(v[0], v[1], v[2]);

export class Figure3D {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(24, 1, 0.1, 30);
  private readonly mats: Record<keyof typeof TONES, ShaderMaterial>;
  private readonly outline: ShaderMaterial;
  private readonly contour: ShaderMaterial;
  private readonly contourWidth = { value: 1 };
  /** Shared by every sketch material: pixels per CSS pixel; the outlines' width in pixels and the canvas size. */
  private readonly uniforms = { uPx: { value: 1 }, uWidth: { value: 2 }, uSize: { value: new Vector2(1, 1) } };
  private readonly simple = new Group();
  private body: Body | null = null;
  private last: { j: Joints; chair: Chair } | null = null;
  private disposed = false;
  private readonly owned: (BufferGeometry | Material)[] = [];
  private viewYaw = VIEW_YAW;
  private lookY = LOOK_AT.y;

  private readonly upperArm: [Mesh, Mesh];
  private readonly forearm: [Mesh, Mesh];
  private readonly thigh: [Mesh, Mesh];
  private readonly shin: [Mesh, Mesh];
  private readonly shortsLeg: [Mesh, Mesh];
  private readonly shoulder: [Mesh, Mesh];
  private readonly hand: [Group, Group];
  private readonly shoe: [Mesh, Mesh];
  private readonly chest = new Group();
  private readonly hips = new Group();
  private readonly neck: Mesh;
  private readonly head = new Group();
  private readonly seat = new Group();
  private readonly rail = new Group();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);

    const sketch = (tone: number) => {
      return this.own(new ShaderMaterial({ vertexShader: SKETCH_VERT, fragmentShader: SKETCH_FRAG, uniforms: { uTone: { value: tone }, uPx: this.uniforms.uPx } }));
    };
    this.mats = { skin: sketch(TONES.skin), shorts: sketch(TONES.shorts), chair: sketch(TONES.chair) };
    // The body's outline in ink; the muscles' contours in finer, lighter pencil.
    const line = (ink: number, width: { value: number }) => this.own(new ShaderMaterial({
      vertexShader: OUTLINE_VERT, fragmentShader: OUTLINE_FRAG, side: BackSide,
      uniforms: { uWidth: width, uSize: this.uniforms.uSize, uInk: { value: ink } },
    }));
    this.outline = line(0.1, this.uniforms.uWidth);
    this.contour = line(0.3, this.contourWidth);

    // The light only casts the shadow on the floor; the sketch shades itself, lit from above front-left.
    const key = new DirectionalLight(0xffffff, 1);
    key.position.set(1.6, 3.4, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 2.2, bottom: -0.4, near: 0.5, far: 8 });
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    this.scene.add(key);

    const floor = new Mesh(this.own(new CircleGeometry(0.75, 48)), this.own(new ShadowMaterial({ opacity: 0.22, color: 0x202028 })));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const { upperArm: UA, forearm: FA, thigh: TH, shin: SH } = FIGURE_PARTS;
    const both = <T>(make: () => T): [T, T] => [make(), make()];
    // Bare arms and legs with muscle: biceps, forearms tapering to the wrist, thighs, calves.
    const gUpper = this.own(limb(UA, [[0, 0.054], [0.3, 0.058], [0.55, 0.063], [0.82, 0.045], [1, 0.038]]));
    const gFore = this.own(limb(FA, [[0, 0.038], [0.2, 0.051], [0.55, 0.038], [1, 0.028]]));
    const gThigh = this.own(limb(TH, [[0, 0.078], [0.35, 0.083], [0.75, 0.062], [0.95, 0.046], [1, 0.045]]));
    const gShin = this.own(limb(SH, [[0, 0.044], [0.2, 0.063], [0.4, 0.058], [0.78, 0.035], [1, 0.031]]));
    // Shorts over the top of each thigh.
    const gLegOfShorts = this.own(limb(TH * 0.38, [[0, 0.084], [1, 0.08]]));
    this.upperArm = both(() => this.part(gUpper, this.mats.skin));
    this.forearm = both(() => this.part(gFore, this.mats.skin));
    this.thigh = both(() => this.part(gThigh, this.mats.skin));
    this.shortsLeg = both(() => this.part(gLegOfShorts, this.mats.shorts));
    this.shin = both(() => this.part(gShin, this.mats.skin));
    const gShoulder = this.own(new SphereGeometry(0.063, 20, 14));
    this.shoulder = both(() => this.part(gShoulder, this.mats.skin));

    // Hands: a palm with the fingers together, and a thumb; built along +y (fingers), palm facing +z.
    const gPalm = this.own(new SphereGeometry(1, 18, 12));
    const gThumb = this.own(limb(0.05, [[0, 0.014], [1, 0.011]], 10));
    this.hand = both(() => {
      const g = new Group();
      const palm = this.part(gPalm, this.mats.skin, g);
      palm.scale.set(0.043, 0.088, 0.02);
      palm.position.y = 0.08;
      const thumb = this.part(gThumb, this.mats.skin, g);
      thumb.position.set(0.034, 0.035, 0.01);
      thumb.rotation.z = -0.7;
      this.simple.add(g);
      return g;
    });
    // Bare feet: along +z from the ankle, flat on the floor.
    const gFoot = this.own(new SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.62));
    this.shoe = both(() => { const m = this.part(gFoot, this.mats.skin); m.scale.set(0.047, 0.06, 0.118); return m; });

    // Chest and shoulders, from the waist up, broad at the top; turns with the waist. Half-widths, squashed front to back.
    const chest = this.part(this.own(trunk([[0, 0], [0, 0.118], [0.08, 0.124], [0.18, 0.142], [0.27, 0.165], [0.35, 0.18], [0.41, 0.172], [0.46, 0.14], [0.5, 0.092], [0.52, 0.055], [0.53, 0]])), this.mats.skin, this.chest);
    chest.scale.z = 0.66;
    // Pectorals, and the stomach muscles below them.
    const gMuscle = this.own(new SphereGeometry(1, 18, 12));
    for (const s of [1, -1]) {
      const pec = this.part(gMuscle, this.mats.skin, this.chest, 'contour');
      pec.scale.set(0.1, 0.064, 0.034);
      pec.rotation.z = s * -0.12;
      pec.position.set(s * 0.074, 0.35, 0.094);
      // The trapezius, from the neck down to the shoulder.
      const trap = this.part(gMuscle, this.mats.skin, this.chest, 'contour');
      trap.scale.set(0.09, 0.042, 0.06);
      trap.rotation.z = s * -0.45;
      trap.position.set(s * 0.085, 0.5, -0.01);
      for (const [y, z] of [[0.235, 0.078], [0.175, 0.074], [0.115, 0.07]]) {
        const ab = this.part(gMuscle, this.mats.skin, this.chest, 'contour');
        ab.scale.set(0.044, 0.03, 0.02);
        ab.position.set(s * 0.042, y, z);
      }
    }
    this.simple.add(this.chest);
    // Waist and hips, the shorts from the waist down; turn less than the chest.
    const belly = this.part(this.own(trunk([[0, 0], [0, 0.17], [0.08, 0.165], [0.16, 0.14], [0.24, 0.124], [0.34, 0.118], [0.34, 0]])), this.mats.skin, this.hips);
    belly.scale.z = 0.68;
    belly.position.y = -0.1;
    const shorts = this.part(this.own(trunk([[-0.09, 0], [-0.09, 0.168], [-0.03, 0.17], [0.03, 0.164], [0.03, 0]])), this.mats.shorts, this.hips);
    shorts.scale.z = 0.72;
    const seatOf = this.part(this.own(new SphereGeometry(1, 24, 14)), this.mats.shorts, this.hips);
    seatOf.scale.set(0.15, 0.1, 0.11);
    seatOf.position.set(0, -0.05, -0.02);
    this.simple.add(this.hips);

    this.neck = this.part(this.own(limb(0.1, [[0, 0.056], [1, 0.046]], 14)), this.mats.skin);

    // The head, bald and a little taller than wide; nose and ears to show where it looks.
    const skull = this.part(this.own(new SphereGeometry(0.1, 28, 20)), this.mats.skin, this.head);
    skull.scale.set(0.86, 1.04, 0.95);
    const nose = this.part(this.own(new SphereGeometry(0.018, 12, 8)), this.mats.skin, this.head);
    nose.scale.set(0.8, 1, 1.2);
    nose.position.set(0, -0.012, 0.094);
    const gEar = this.own(new SphereGeometry(0.022, 10, 8));
    for (const s of [1, -1]) { const ear = this.part(gEar, this.mats.skin, this.head); ear.scale.set(0.5, 1, 0.8); ear.position.set(s * 0.085, -0.005, 0); }
    this.simple.add(this.head);
    this.scene.add(this.simple);

    this.buildChairs();
    void this.loadBody();
  }

  /** Where every joint is, now. `chair`: a chair to sit on, or to hold at the side (x) or in front, or none. */
  draw(j: Joints, chair: Chair): void {
    this.last = { j, chair };
    const lookY = chair.seated ? LOOK_AT_SEATED : LOOK_AT.y;
    if (lookY !== this.lookY) { this.lookY = lookY; this.aim(); }
    this.seat.visible = chair.seated;
    this.rail.visible = chair.holdX !== null || !!chair.front;
    if (chair.holdX !== null) { this.rail.position.set(chair.holdX, 0, 0); this.rail.rotation.y = chair.holdX > 0 ? 0 : Math.PI; }
    if (chair.front) {
      // In front, its back towards the figure, turned with it.
      const f = (chair.front.facing * Math.PI) / 180;
      this.rail.position.set(Math.sin(f) * chair.front.z, 0, Math.cos(f) * chair.front.z);
      this.rail.rotation.y = f - Math.PI / 2;
    }
    if (this.body) { this.body.pose(j); this.render(); return; }
    const L = 0, R = 1;
    this.bone(this.upperArm[L], j.lShoulder, j.lElbow);
    this.bone(this.forearm[L], j.lElbow, j.lHand);
    this.bone(this.upperArm[R], j.rShoulder, j.rElbow);
    this.bone(this.forearm[R], j.rElbow, j.rHand);
    this.bone(this.thigh[L], j.lHip, j.lKnee);
    this.bone(this.shin[L], j.lKnee, j.lFoot);
    this.bone(this.thigh[R], j.rHip, j.rKnee);
    this.bone(this.shortsLeg[L], j.lHip, j.lKnee);
    this.bone(this.shortsLeg[R], j.rHip, j.rKnee);
    this.bone(this.shin[R], j.rKnee, j.rFoot);
    this.shoulder[L].position.copy(v3(j.lShoulder));
    this.shoulder[R].position.copy(v3(j.rShoulder));
    this.place(this.hand[L], j.lHand, j.lFingers, j.lPalm, 1);
    this.place(this.hand[R], j.rHand, j.rFingers, j.rPalm, -1);
    this.foot(this.shoe[L], j.lFoot, j.lToe);
    this.foot(this.shoe[R], j.rFoot, j.rToe);

    // The chest faces square to the line between the shoulders; the hips to the line between the hips.
    // Square to the shoulders and hips, leaning as the back does from the pelvis to the neck.
    const up = v3(j.neck).sub(v3(j.pelvis)).normalize();
    const facingOf = (l: V3, r: V3) => {
      const x = v3(l).sub(v3(r)); x.addScaledVector(up, -x.dot(up)).normalize();
      return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, up, new Vector3().crossVectors(x, up)));
    };
    const shoulders = v3(j.lShoulder).add(v3(j.rShoulder)).multiplyScalar(0.5);
    this.chest.quaternion.copy(facingOf(j.lShoulder, j.rShoulder));
    this.chest.position.copy(shoulders).addScaledVector(up, -0.42);
    this.hips.position.copy(v3(j.pelvis));
    this.hips.quaternion.copy(facingOf(j.lHip, j.rHip));

    this.bone(this.neck, j.neck, [j.neck[0], j.neck[1] + 0.06, j.neck[2]]);
    this.head.position.set(j.head[0], j.head[1], j.head[2]);
    this.head.rotation.y = (j.look * Math.PI) / 180;

    this.render();
  }

  /** Turn the view around the figure (degrees from the front, positive towards its left). */
  setViewYaw(deg: number): void { this.viewYaw = deg; this.aim(); }

  resize(): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    const px = this.renderer.getPixelRatio();
    this.uniforms.uPx.value = px;
    // Finer lines on a small card's figure, so they don't crowd it.
    const small = h < 300;
    this.uniforms.uWidth.value = (small ? 1.2 : 2.1) * px;
    this.contourWidth.value = (small ? 0.7 : 1.1) * px;
    this.uniforms.uSize.value.set(w * px, h * px);
    this.camera.aspect = w / h;
    // The figure fits, arms out wide or standing tall.
    const tall = Math.max(2.1, 1.75 / this.camera.aspect);
    this.camera.fov = 2 * Math.atan(tall / 2 / DISTANCE) * (180 / Math.PI);
    this.camera.updateProjectionMatrix();
    this.aim();
  }

  dispose(): void {
    this.disposed = true;
    this.body?.dispose();
    for (const o of this.owned) o.dispose();
    this.renderer.dispose();
    // Phones allow only a few 3D canvases at once: give this one back now, not whenever the page lets it go.
    this.renderer.forceContextLoss();
  }

  /** The full body, in place of the simple shapes once it's here; if it can't be had, the simple shapes stay. */
  private async loadBody(): Promise<void> {
    try {
      const { Body } = await import('./movement-body');
      const body = await Body.load(document.baseURI, this.uniforms);
      if (this.disposed) { body.dispose(); return; }
      this.body = body;
      this.scene.add(body.root);
      this.simple.visible = false;
      if (this.last) this.draw(this.last.j, this.last.chair);
    } catch (e) {
      console.warn('Tai chi figure: drawing the simple figure', e);
    }
  }

  private aim(): void {
    const r = (this.viewYaw * Math.PI) / 180;
    this.camera.position.set(Math.sin(r) * DISTANCE, 1.45, Math.cos(r) * DISTANCE);
    this.camera.lookAt(LOOK_AT.x, this.lookY, LOOK_AT.z);
    this.render();
  }

  private render(): void { this.renderer.render(this.scene, this.camera); }

  private own<T extends BufferGeometry | Material>(x: T): T { this.owned.push(x); return x; }

  /** A part drawn with its ink outline, or a muscle with a finer pencil contour. */
  private part(g: BufferGeometry, m: Material, parent: Object3D = this.simple, line: 'ink' | 'contour' = 'ink'): Mesh {
    const mesh = new Mesh(g, m);
    mesh.castShadow = true;
    parent.add(mesh);
    mesh.add(new Mesh(g, line === 'ink' ? this.outline : this.contour));
    return mesh;
  }

  /** A limb part from one joint to the next. */
  private bone(m: Mesh, a: V3, b: V3): void {
    const from = v3(a), dir = v3(b).sub(from).normalize();
    m.position.copy(from);
    m.quaternion.setFromUnitVectors(UP, dir);
  }

  /** A hand at the wrist: fingers towards `tips`, palm facing `palm`; the thumb on the inside. */
  private place(g: Group, wrist: V3, tips: V3, palm: V3, side: number): void {
    const y = v3(tips).sub(v3(wrist)).normalize(), z = v3(palm).normalize();
    const x = new Vector3().crossVectors(y, z).normalize();
    // The model is a right hand, thumb on +x; the left hand is its mirror image.
    g.scale.set(-side, 1, 1);
    g.position.copy(v3(wrist));
    g.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  }

  private foot(m: Mesh, ankle: V3, toe: V3): void {
    const d = v3(toe).sub(v3(ankle));
    const flat = new Vector3(d.x, 0, d.z).normalize();
    m.position.set(ankle[0] + flat.x * 0.045, ankle[1] + 0.022, ankle[2] + flat.z * 0.045);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), d.clone().normalize());
    m.quaternion.copy(q);
  }

  /** A chair to sit on (behind), and one beside to hold for the balance moves, its back towards the figure. */
  private buildChairs(): void {
    const gLeg = this.own(new BoxGeometry(0.035, 1, 0.035));
    const gSeat = this.own(new BoxGeometry(0.46, 0.04, 0.42));
    const gBack = this.own(new BoxGeometry(0.46, 0.22, 0.03));
    const leg = (parent: Group, x: number, z: number, h: number) => { const m = this.part(gLeg, this.mats.chair, parent); m.scale.y = h; m.position.set(x, h / 2, z); };
    // Seated: its seat under the figure, its back behind.
    const s = this.seat;
    const top = this.part(gSeat, this.mats.chair, s); top.position.set(0, 0.46, -0.04);
    for (const [x, z] of [[-0.21, 0.15], [0.21, 0.15], [-0.21, -0.23], [0.21, -0.23]]) leg(s, x, z, 0.46);
    leg(s, -0.21, -0.23, 0.95); leg(s, 0.21, -0.23, 0.95);
    const back = this.part(gBack, this.mats.chair, s); back.position.set(0, 0.82, -0.23);
    this.scene.add(s);
    // To hold: beside the figure, its back the rail to rest a hand on.
    const r = this.rail;
    const seat2 = this.part(gSeat, this.mats.chair, r); seat2.rotation.y = Math.PI / 2; seat2.position.set(0.21, 0.46, 0);
    for (const [x, z] of [[0, -0.21], [0, 0.21], [0.42, -0.21], [0.42, 0.21]]) leg(r, x, z, 0.46);
    leg(r, 0, -0.21, 0.9); leg(r, 0, 0.21, 0.9);
    const back2 = this.part(gBack, this.mats.chair, r); back2.rotation.y = Math.PI / 2; back2.position.set(0, 0.8, 0);
    this.scene.add(r);
  }
}

/** Whether this device can draw in 3D. */
export function canDraw3D(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

