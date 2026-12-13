import { BackSide, Matrix4, NoColorSpace, Quaternion, ShaderMaterial, SkinnedMesh, TextureLoader, Vector3, type IUniform, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIGURE_PARTS, type Joints, type V3 } from './movement-figure';
import { BODY_FRAG, BODY_VERT, OUTLINE_FRAG, SKINNED_OUTLINE_VERT } from './movement-sketch';

/**
 * The tai chi figure as a whole body (movement-figure-3d.ts): a muscular man in shorts, drawn as a pencil sketch, its
 * skeleton turned each frame so it stands where the move's joints are (movement-figure.ts `joints`). The body is
 * Quaternius's "Superhero Male" from the Universal Base Characters kit (CC0 1.0), cut down to the body and skeleton by
 * scripts/pack-figure-body.py: public/figure/body.glb, its muscles in public/figure/body-normal.jpg.
 *
 * Each bone keeps its resting shape and only turns the least it must: the hips and chest to face as the move's hips and
 * shoulders do, the upper arms and thighs towards the elbows and knees, then twisted so the elbows and knees bend the
 * way they can; the forearms and shins towards the hands and feet, the hands along the fingers with the palms facing as
 * asked, and the feet pointing where the toes do.
 */

const BONE_NAMES = [
  'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'middle_01_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'middle_01_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r',
] as const;
type BoneName = (typeof BONE_NAMES)[number];

/** Shared with the simple figure, so a resize reaches both: pixels per CSS pixel, and the outline's width and canvas size. */
export interface SketchUniforms { uPx: IUniform<number>; uWidth: IUniform<number>; uSize: IUniform<unknown> }

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);
const v3 = (v: V3) => new Vector3(v[0], v[1], v[2]);
const wq = (o: Object3D) => o.getWorldQuaternion(new Quaternion());
const wp = (o: Object3D) => o.getWorldPosition(new Vector3());
const yawQ = (rad: number) => new Quaternion().setFromAxisAngle(UP, rad);
const dirOf = (a: Object3D, b: Object3D) => wp(b).sub(wp(a)).normalize();

/** A turn that takes one frame (an up and a side) to another. */
function frame(up: Vector3, side: Vector3): Quaternion {
  const y = up.clone().normalize();
  const x = side.clone().sub(y.clone().multiplyScalar(side.dot(y))).normalize();
  const z = new Vector3().crossVectors(x, y);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}
const between = (fromUp: Vector3, fromSide: Vector3, toUp: Vector3, toSide: Vector3) =>
  frame(toUp, toSide).multiply(frame(fromUp, fromSide).invert());

/** The angle, around `axis`, from `a` to `b` (both seen across the axis). */
function twist(axis: Vector3, a: Vector3, b: Vector3): number {
  const pa = a.clone().projectOnPlane(axis), pb = b.clone().projectOnPlane(axis);
  if (pa.lengthSq() < 1e-8 || pb.lengthSq() < 1e-8) return 0;
  pa.normalize(); pb.normalize();
  return Math.atan2(new Vector3().crossVectors(pa, pb).dot(axis), pa.dot(pb));
}

export class Body {
  private readonly bones = {} as Record<BoneName, Object3D>;
  private readonly rest = new Map<Object3D, Quaternion>();
  /** At rest, in the world: the head's and feet's turn; each limb's hinge (the way its joint bends) in its own frame; each palm's facing in the hand's. */
  private readonly restWorld = {} as Record<'Head' | 'foot_l' | 'foot_r', Quaternion>;
  private readonly hinge = new Map<Object3D, Vector3>();
  private readonly palm = new Map<Object3D, Vector3>();

  private constructor(readonly root: Object3D, private readonly owned: { dispose(): void }[]) {
    root.traverse((o) => { if ((BONE_NAMES as readonly string[]).includes(o.name)) this.bones[o.name as BoneName] = o; });
    for (const n of BONE_NAMES) if (!this.bones[n]) throw new Error(`figure body: no bone ${n}`);
    // As tall in the leg as the move's figure, so its feet stand on the floor.
    root.updateMatrixWorld(true);
    const b = this.bones;
    const leg = wp(b.thigh_l).distanceTo(wp(b.calf_l)) + wp(b.calf_l).distanceTo(wp(b.foot_l));
    root.scale.setScalar((FIGURE_PARTS.thigh + FIGURE_PARTS.shin) / leg);
    root.updateMatrixWorld(true);
    root.traverse((o) => { if ((o as { isBone?: boolean }).isBone) this.rest.set(o, o.quaternion.clone()); });
    for (const n of ['Head', 'foot_l', 'foot_r'] as const) this.restWorld[n] = wq(b[n]);
    // Elbows bend forwards from the T-pose; knees bend backwards.
    const hingeOf = (bone: Object3D, child: Object3D, bend: Vector3) =>
      this.hinge.set(bone, new Vector3().crossVectors(dirOf(bone, child), bend).normalize().applyQuaternion(wq(bone).invert()));
    hingeOf(b.upperarm_l, b.lowerarm_l, FORWARD); hingeOf(b.upperarm_r, b.lowerarm_r, FORWARD);
    hingeOf(b.thigh_l, b.calf_l, FORWARD.clone().negate()); hingeOf(b.thigh_r, b.calf_r, FORWARD.clone().negate());
    // Palms face down in the T-pose.
    for (const h of [b.hand_l, b.hand_r]) this.palm.set(h, new Vector3(0, -1, 0).applyQuaternion(wq(h).invert()));
  }

  /** The body, its muscles and its outline, drawn with the figure's sketch. Fails if the files can't be loaded. */
  static async load(base: string, uniforms: SketchUniforms): Promise<Body> {
    const [gltf, normalMap] = await Promise.all([
      new GLTFLoader().loadAsync(new URL('figure/body.glb', base).href),
      new TextureLoader().loadAsync(new URL('figure/body-normal.jpg', base).href),
    ]);
    normalMap.flipY = false;
    normalMap.colorSpace = NoColorSpace;
    const material = new ShaderMaterial({
      vertexShader: BODY_VERT, fragmentShader: BODY_FRAG,
      uniforms: { uPx: uniforms.uPx, uNormalMap: { value: normalMap }, uShorts: { value: [0.68, 1.02] }, uShortsTone: { value: 0.5 } },
    });
    const outline = new ShaderMaterial({
      vertexShader: SKINNED_OUTLINE_VERT, fragmentShader: OUTLINE_FRAG, side: BackSide,
      uniforms: { uWidth: uniforms.uWidth, uSize: uniforms.uSize, uInk: { value: 0.1 } },
    });
    const owned: { dispose(): void }[] = [material, outline, normalMap as Texture];
    let skinned: SkinnedMesh | null = null;
    gltf.scene.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) skinned = o as SkinnedMesh; });
    const mesh = skinned as SkinnedMesh | null;
    if (!mesh) throw new Error('figure body: no skinned mesh');
    mesh.material = material;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    owned.push(mesh.geometry);
    const ink = new SkinnedMesh(mesh.geometry, outline);
    ink.bind(mesh.skeleton, mesh.bindMatrix);
    ink.frustumCulled = false;
    ink.position.copy(mesh.position); ink.quaternion.copy(mesh.quaternion); ink.scale.copy(mesh.scale);
    mesh.parent!.add(ink);
    return new Body(gltf.scene, owned);
  }

  pose(j: Joints): void {
    const b = this.bones;
    for (const [bone, q] of this.rest) bone.quaternion.copy(q);
    this.root.position.set(0, 0, 0);
    this.root.updateMatrixWorld(true);

    // Hips: turned as the move's hips are, and tipped forward with the body as it bends from them.
    const hipSide = v3(j.lHip).sub(v3(j.rHip));
    const upTo = v3(j.neck).sub(v3(j.pelvis)).normalize();
    this.turn(b.pelvis, between(UP, dirOf(b.thigh_r, b.thigh_l), upTo, hipSide));

    // Chest: leaning and turned as the move's back and shoulders, a third at each spine bone.
    const upNow = dirOf(b.spine_01, b.neck_01);
    const chest = between(upNow, dirOf(b.upperarm_r, b.upperarm_l), upTo, v3(j.lShoulder).sub(v3(j.rShoulder)));
    const third = new Quaternion().slerp(chest, 1 / 3);
    for (const s of [b.spine_01, b.spine_02, b.spine_03]) this.turn(s, third);

    // Head: upright as the back leans, facing where the move looks.
    const lean = new Quaternion().setFromUnitVectors(UP, upTo);
    this.setWorld(b.Head, yawQ((j.look * Math.PI) / 180).multiply(lean).multiply(this.restWorld.Head));

    this.limb(b.upperarm_l, b.lowerarm_l, b.hand_l, j.lShoulder, j.lElbow, j.lHand, null);
    this.limb(b.upperarm_r, b.lowerarm_r, b.hand_r, j.rShoulder, j.rElbow, j.rHand, null);
    this.hand(b.lowerarm_l, b.hand_l, b.middle_01_l, j.lHand, j.lFingers, j.lPalm);
    this.hand(b.lowerarm_r, b.hand_r, b.middle_01_r, j.rHand, j.rFingers, j.rPalm);
    const toeL = v3(j.lToe).sub(v3(j.lFoot)).setY(0).normalize(), toeR = v3(j.rToe).sub(v3(j.rFoot)).setY(0).normalize();
    this.limb(b.thigh_l, b.calf_l, b.foot_l, j.lHip, j.lKnee, j.lFoot, toeL);
    this.limb(b.thigh_r, b.calf_r, b.foot_r, j.rHip, j.rKnee, j.rFoot, toeR);
    this.setWorld(b.foot_l, yawQ(Math.atan2(toeL.x, toeL.z)).multiply(this.restWorld.foot_l));
    this.setWorld(b.foot_r, yawQ(Math.atan2(toeR.x, toeR.z)).multiply(this.restWorld.foot_r));

    // Standing where the move's hips are.
    const hipsNow = wp(b.thigh_l).add(wp(b.thigh_r)).multiplyScalar(0.5);
    this.root.position.copy(v3(j.lHip).add(v3(j.rHip)).multiplyScalar(0.5).sub(hipsNow));
    this.root.updateMatrixWorld(true);
  }

  dispose(): void { for (const o of this.owned) o.dispose(); }

  /** An arm or leg: towards the elbow or knee, twisted so it bends the way it can, then on towards the hand or foot. */
  private limb(upper: Object3D, lower: Object3D, end: Object3D, a: V3, mid: V3, z: V3, toe: Vector3 | null): void {
    const u = v3(mid).sub(v3(a)).normalize(), f = v3(z).sub(v3(mid)).normalize();
    this.aim(upper, lower, u);
    const bend = new Vector3().crossVectors(u, f);
    // A straight leg's knee points the way its toes do.
    if (toe) bend.addScaledVector(new Vector3().crossVectors(u, toe.clone().negate()), 0.12);
    if (bend.lengthSq() > 0.004) {
      const now = this.hinge.get(upper)!.clone().applyQuaternion(wq(upper));
      this.turn(upper, new Quaternion().setFromAxisAngle(u, twist(u, now, bend.normalize())));
    }
    this.aim(lower, end, f);
  }

  /** A hand: along the fingers, the palm facing as asked; half the twist taken in the forearm, as a wrist does. */
  private hand(fore: Object3D, hand: Object3D, finger: Object3D, wrist: V3, tips: V3, palm: V3): void {
    const along = v3(tips).sub(v3(wrist)).normalize(), facing = v3(palm).normalize();
    const forearm = dirOf(fore, hand);
    const spin = twist(forearm, this.palm.get(hand)!.clone().applyQuaternion(wq(hand)), facing);
    this.turn(fore, new Quaternion().setFromAxisAngle(forearm, spin / 2));
    this.aim(hand, finger, along);
    const now = this.palm.get(hand)!.clone().applyQuaternion(wq(hand));
    this.turn(hand, new Quaternion().setFromAxisAngle(along, twist(along, now, facing)));
  }

  /** Turn `bone` the least it takes to point at `dir` (towards its `child`). */
  private aim(bone: Object3D, child: Object3D, dir: Vector3): void {
    this.turn(bone, new Quaternion().setFromUnitVectors(dirOf(bone, child), dir));
  }

  /** Turn `bone` by `q`, in the world, about itself. */
  private turn(bone: Object3D, q: Quaternion): void { this.setWorld(bone, q.clone().multiply(wq(bone))); }

  private setWorld(bone: Object3D, q: Quaternion): void {
    bone.quaternion.copy(wq(bone.parent!).invert().multiply(q));
    bone.updateMatrixWorld(true);
  }
}
