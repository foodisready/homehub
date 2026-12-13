/**
 * The figure that does each tai chi move and stretch, slowly, in the app (movement.component.ts). Drawn here, not a
 * video: it works without the internet, in every home, and it's ours to ship.
 *
 * Each move is a few key poses: where the hands and feet are, how far the waist turns, how low the body sinks. Elbows
 * and knees are worked out from those (two-bone reach), so the limbs keep their length whatever the pose, and the
 * figure eases from pose to pose. It's seen from a three-quarter view, so moves forward and to the side both read.
 *
 * Space: metres; x to the figure's left (the viewer's right as it faces us), y up, z towards the viewer. Hands are
 * placed from the pelvis, in the body's own frame (they turn with the waist); feet on the floor, in the room's.
 */
export type V3 = [number, number, number];

export interface Pose {
  /** The waist's turn, in degrees: positive turns the chest to the figure's left. */
  waist?: number;
  /** How far the pelvis drops into the knees (standing). */
  sink?: number;
  /** Weight shifted: the pelvis moved this far along x, and z. */
  shiftX?: number;
  shiftZ?: number;
  /** The head's turn, in degrees (neck turns). */
  look?: number;
  /** Shoulders lifted (shoulder rolls). */
  shrug?: number;
  /** The body bent forward from the hips, in degrees: 90 is flat, as in a plank; more is head lower than hips. */
  lean?: number;
  /** The pelvis this high off the floor (floor moves), in place of standing less `sink`. */
  hipY?: number;
  /** Hands placed in the room (on the floor, by the feet), not from the pelvis in the body's frame. */
  handsInRoom?: boolean;
  /** The whole figure turned, in degrees, about the middle of the floor: side-on, a floor move reads. */
  facing?: number;
  /** Elbows out to the sides (hands behind the head), 0 to 1, rather than down as tai chi asks. */
  elbowsOut?: number;
  /** A side bend, in degrees: positive leans the body over to the figure's left. */
  tilt?: number;
  /** Knees hang down (a heel drawn up behind, for a thigh stretch) rather than bending forward. */
  kneeDown?: boolean;
  /** Hands, from the pelvis, in the body's frame: left, right. */
  lh: V3;
  rh: V3;
  /** Feet, in the room: left, right. Feet together when left out. */
  lf?: V3;
  rf?: V3;
}

export interface Move {
  /** Key poses, evenly in time, looping back to the first. */
  keys: Pose[];
  /** Seconds for one loop. */
  loop: number;
  seated?: boolean;
  /**
   * A chair: at the side to hold (balance moves), beside the standing leg unless `chairSide` says (1 the figure's
   * left, -1 its right); 'front' to hold its back while bending forward; 'seat' behind, to sit down on and stand up from.
   */
  chair?: true | 'front' | 'seat';
  chairSide?: 1 | -1;
}

// ── Body sizes ──
const PELVIS_STANDING = 0.95;
const PELVIS_SEATED = 0.5;
const SHOULDER: V3 = [0.17, 0.5, 0];
const HIP: V3 = [0.09, 0, 0];
const UPPER_ARM = 0.3;
const FOREARM = 0.29;
const THIGH = 0.45;
const SHIN = 0.46;
const HEAD = 0.11;
const NECK = 0.62;

const FEET_TOGETHER: [V3, V3] = [[0.1, 0, 0], [-0.1, 0, 0]];
const FEET_WIDE: [V3, V3] = [[0.22, 0, 0], [-0.22, 0, 0]];
const FEET_SEATED: [V3, V3] = [[0.14, 0, 0.42], [-0.14, 0, 0.42]];
const HANDS_DOWN: [V3, V3] = [[0.22, -0.1, 0.03], [-0.22, -0.1, 0.03]];
const HANDS_ON_THIGHS: [V3, V3] = [[0.14, 0.02, 0.3], [-0.14, 0.02, 0.3]];

/** The same pose on the other side: left and right swapped, as in a mirror. Seen from the same side (`facing`). */
export function mirror(p: Pose): Pose {
  const m = (v: V3): V3 => [-v[0], v[1], v[2]];
  return {
    ...p, waist: p.waist !== undefined ? -p.waist : undefined, shiftX: p.shiftX !== undefined ? -p.shiftX : undefined,
    tilt: p.tilt !== undefined ? -p.tilt : undefined,
    look: p.look !== undefined ? -p.look : undefined,
    lh: m(p.rh), rh: m(p.lh), lf: p.rf ? m(p.rf) : undefined, rf: p.lf ? m(p.lf) : undefined,
  };
}

/** A move done on one side, then the other. */
const bothSides = (keys: Pose[]): Pose[] => [...keys, ...keys.map(mirror)];

const standing = (p: Partial<Pose>): Pose => ({ lh: HANDS_DOWN[0], rh: HANDS_DOWN[1], lf: FEET_WIDE[0], rf: FEET_WIDE[1], ...p });
/** How far in front a chair stands, for holding its back while bending forward. */
export const FRONT_CHAIR = 0.6;
/** The right hand resting on the back of a chair at the figure's right. */
const ON_CHAIR: V3 = [-0.3, -0.06, 0.02];
/** Hip-width feet, hands behind the head with the elbows out, hands on the hips: the workout's. */
const WORK_FEET: Partial<Pose> = { lf: [0.12, 0, 0], rf: [-0.12, 0, 0] };
const BEHIND_HEAD: Partial<Pose> = { lh: [0.12, 0.66, -0.08], rh: [-0.12, 0.66, -0.08], elbowsOut: 1 };
const ON_HIPS: Partial<Pose> = { lh: [0.2, 0.06, 0.0], rh: [-0.2, 0.06, 0.0], elbowsOut: 0.7 };
/** On the floor, side-on: hands placed in the room; feet back for a plank. */
const floor = (p: Partial<Pose>, facing = 70): Pose =>
  ({ lf: [0.1, 0, -0.75], rf: [-0.1, 0, -0.75], lh: HANDS_DOWN[0], rh: HANDS_DOWN[1], handsInRoom: true, facing, ...p });
/** Straight from heels to head, on the hands under the shoulders. */
const PLANK: Partial<Pose> = { hipY: 0.42, lean: 75, shiftZ: 0.05, lh: [0.2, 0.03, 0.55], rh: [-0.2, 0.03, 0.55] };
const seated = (p: Partial<Pose>): Pose => ({ lh: HANDS_ON_THIGHS[0], rh: HANDS_ON_THIGHS[1], lf: FEET_SEATED[0], rf: FEET_SEATED[1], ...p });

export const MOVES: Record<string, Move> = {
  // 起勢: step out, float the arms up, press down as the knees bend.
  commencing: { loop: 10, keys: [
    standing({ lf: FEET_TOGETHER[0], rf: FEET_TOGETHER[1] }),
    standing({}),
    standing({ lh: [0.2, 0.47, 0.42], rh: [-0.2, 0.47, 0.42] }),
    standing({ sink: 0.08, lh: [0.2, 0.08, 0.32], rh: [-0.2, 0.08, 0.32] }),
  ] },
  // 卷肱勢: one hand circles back past the ear and pushes forward as the other draws back to the hip.
  'repulse-monkey': { loop: 14, keys: bothSides([
    standing({ sink: 0.05, waist: 30, lf: [0.12, 0, 0.12], rf: [-0.12, 0, -0.18], lh: [0.3, 0.05, -0.22], rh: [-0.05, 0.35, 0.42] }),
    standing({ sink: 0.05, waist: 20, lf: [0.12, 0, 0.12], rf: [-0.12, 0, -0.18], lh: [0.2, 0.55, -0.05], rh: [-0.08, 0.3, 0.38] }),
    standing({ sink: 0.05, waist: 0, shiftZ: -0.05, lf: [0.12, 0, 0.12], rf: [-0.12, 0, -0.18], lh: [0.05, 0.38, 0.45], rh: [-0.22, 0.0, 0.05] }),
  ]) },
  // 摟膝拗步: step forward; one hand brushes past the knee as the other pushes forward from the ear.
  'brush-knee': { loop: 14, keys: bothSides([
    standing({ lf: [0.1, 0, 0], rf: [-0.12, 0, -0.05], lh: [0.12, 0.2, 0.2], rh: [-0.18, 0.55, 0.05], waist: -15 }),
    standing({ sink: 0.06, lf: [0.14, 0.02, 0.38], rf: [-0.12, 0, -0.05], lh: [0.05, 0.05, 0.3], rh: [-0.15, 0.5, 0.15], waist: -5 }),
    standing({ sink: 0.08, shiftZ: 0.14, lf: [0.14, 0, 0.38], rf: [-0.12, 0, -0.05], lh: [0.3, -0.05, 0.15], rh: [-0.02, 0.38, 0.52] }),
  ]) },
  // 野馬分鬃: hold a ball, step out to the side, part the hands: one up to eye level, one down by the hip.
  'wild-horse': { loop: 14, keys: bothSides([
    standing({ lf: FEET_TOGETHER[0], rf: FEET_TOGETHER[1], lh: [0.0, 0.18, 0.3], rh: [0.02, 0.45, 0.28], waist: -20 }),
    standing({ sink: 0.06, lf: [0.32, 0.02, 0.2], rf: [-0.1, 0, 0], lh: [0.05, 0.2, 0.32], rh: [0.02, 0.42, 0.3], waist: 0 }),
    standing({ sink: 0.08, shiftX: 0.1, lf: [0.32, 0, 0.2], rf: [-0.1, 0, 0], lh: [0.38, 0.6, 0.42], rh: [-0.26, 0.0, 0.05], waist: 25 }),
  ]) },
  // 雲手: hands in slow circles, one high and one low, the waist turning side to side.
  'cloud-hands': { loop: 12, keys: [
    standing({ sink: 0.06, waist: -30, rh: [-0.05, 0.55, 0.35], lh: [0.05, 0.05, 0.3] }),
    standing({ sink: 0.06, waist: 0, rh: [-0.1, 0.3, 0.35], lh: [0.1, 0.3, 0.35] }),
    standing({ sink: 0.06, waist: 30, lh: [0.05, 0.55, 0.35], rh: [-0.05, 0.05, 0.3] }),
    standing({ sink: 0.06, waist: 0, lh: [0.1, 0.3, 0.35], rh: [-0.1, 0.3, 0.35] }),
  ] },
  // 金雞獨立: lift one knee a little, the same hand rising; holding a chair.
  'golden-rooster': { loop: 12, chair: true, keys: bothSides([
    standing({ lf: FEET_TOGETHER[0], rf: FEET_TOGETHER[1] }),
    standing({ shiftX: -0.06, lf: [0.1, 0.28, 0.2], rf: FEET_TOGETHER[1], lh: [0.15, 0.55, 0.3], rh: [-0.22, -0.08, 0.05] }),
    standing({ shiftX: -0.06, lf: [0.1, 0.28, 0.2], rf: FEET_TOGETHER[1], lh: [0.15, 0.55, 0.3], rh: [-0.22, -0.08, 0.05] }),
  ]) },
  // 蹬腳: cross the wrists, open the arms wide as one heel pushes forward, low; holding a chair.
  'heel-kick': { loop: 12, chair: true, keys: bothSides([
    standing({ lf: FEET_TOGETHER[0], rf: FEET_TOGETHER[1], lh: [-0.04, 0.35, 0.3], rh: [0.04, 0.37, 0.3] }),
    standing({ shiftX: -0.05, lf: [0.12, 0.22, 0.42], rf: FEET_TOGETHER[1], lh: [0.6, 0.45, 0.1], rh: [-0.6, 0.45, 0.1] }),
    standing({ lf: FEET_TOGETHER[0], rf: FEET_TOGETHER[1], lh: [0.3, 0.2, 0.2], rh: [-0.3, 0.2, 0.2] }),
  ]) },
  // 攬雀尾: ward off, roll back, press, push.
  'grasp-sparrow': { loop: 16, keys: bothSides([
    standing({ sink: 0.06, lf: [0.14, 0, 0.36], rf: [-0.12, 0, -0.05], lh: [0.0, 0.32, 0.42], rh: [-0.15, 0.08, 0.28], shiftZ: 0.1 }),
    standing({ sink: 0.08, lf: [0.14, 0, 0.36], rf: [-0.12, 0, -0.05], lh: [-0.18, 0.25, 0.2], rh: [-0.28, 0.12, 0.05], waist: -25, shiftZ: -0.06 }),
    standing({ sink: 0.06, lf: [0.14, 0, 0.36], rf: [-0.12, 0, -0.05], lh: [0.02, 0.32, 0.48], rh: [-0.02, 0.3, 0.45], shiftZ: 0.1 }),
    standing({ sink: 0.06, lf: [0.14, 0, 0.36], rf: [-0.12, 0, -0.05], lh: [0.17, 0.35, 0.52], rh: [-0.17, 0.35, 0.52], shiftZ: 0.14 }),
  ]) },
  // 十字手: arms open in a big circle, down, and up to cross at the chest.
  'cross-hands': { loop: 10, keys: [
    standing({ lh: [0.6, 0.65, 0.1], rh: [-0.6, 0.65, 0.1] }),
    standing({ sink: 0.08, lh: [0.38, -0.05, 0.18], rh: [-0.38, -0.05, 0.18] }),
    standing({ lh: [-0.04, 0.35, 0.32], rh: [0.04, 0.37, 0.32] }),
  ] },
  // 收勢: palms down, arms float down, feet together.
  closing: { loop: 10, keys: [
    standing({ lh: [-0.04, 0.35, 0.32], rh: [0.04, 0.37, 0.32] }),
    standing({ lh: [0.2, 0.38, 0.35], rh: [-0.2, 0.38, 0.35] }),
    standing({ sink: 0.04, lh: HANDS_DOWN[0], rh: HANDS_DOWN[1] }),
    standing({ lf: FEET_TOGETHER[0], rf: FEET_TOGETHER[1] }),
  ] },

  // ── Seated ──
  'seated-breathing': { loop: 8, seated: true, keys: [
    seated({ lh: [0.07, 0.14, 0.15], rh: [-0.07, 0.14, 0.15] }),
    seated({ shrug: 0.02, lh: [0.09, 0.17, 0.19], rh: [-0.09, 0.17, 0.19] }),
  ] },
  'seated-neck': { loop: 10, seated: true, keys: [seated({ look: 0 }), seated({ look: 55 }), seated({ look: 0 }), seated({ look: -55 })] },
  'seated-shoulders': { loop: 6, seated: true, keys: [seated({}), seated({ shrug: 0.07 }), seated({ shrug: 0.04 }), seated({ shrug: -0.01 })] },
  'seated-cloud-hands': { loop: 12, seated: true, keys: [
    seated({ waist: -25, rh: [-0.05, 0.55, 0.32], lh: [0.05, 0.12, 0.28] }),
    seated({ waist: 0, rh: [-0.1, 0.32, 0.32], lh: [0.1, 0.32, 0.32] }),
    seated({ waist: 25, lh: [0.05, 0.55, 0.32], rh: [-0.05, 0.12, 0.28] }),
    seated({ waist: 0, lh: [0.1, 0.32, 0.32], rh: [-0.1, 0.32, 0.32] }),
  ] },
  'seated-open-chest': { loop: 8, seated: true, keys: [
    seated({ lh: [0.02, 0.4, 0.33], rh: [-0.02, 0.4, 0.33] }),
    seated({ lh: [0.6, 0.45, 0.02], rh: [-0.6, 0.45, 0.02] }),
  ] },
  'seated-twist': { loop: 12, seated: true, keys: bothSides([
    seated({}),
    seated({ waist: 40, look: 20, rh: [0.12, 0.05, 0.32], lh: [0.3, 0.1, -0.15] }),
  ]) },
  'seated-circles': { loop: 6, seated: true, keys: [
    seated({ lh: [0.22, 0.38, 0.47], rh: [-0.22, 0.38, 0.47], lf: [0.14, 0.06, 0.45] }),
    seated({ lh: [0.25, 0.35, 0.47], rh: [-0.19, 0.35, 0.47], lf: [0.17, 0.04, 0.45] }),
    seated({ lh: [0.22, 0.32, 0.47], rh: [-0.22, 0.32, 0.47], lf: [0.14, 0.02, 0.45] }),
    seated({ lh: [0.19, 0.35, 0.47], rh: [-0.25, 0.35, 0.47], lf: [0.11, 0.04, 0.45] }),
  ] },
  'seated-knees': { loop: 8, seated: true, keys: bothSides([
    seated({}),
    seated({ lf: [0.14, 0.16, 0.36] }),
  ]) },

  // ── Standing stretch and balance, with a chair: gentle, for anyone ──
  'stretch-side-reach': { loop: 12, keys: bothSides([
    standing({ ...WORK_FEET, lh: [0.15, 1.0, 0.08], rh: [-0.15, 1.0, 0.08] }),
    standing({ ...WORK_FEET, tilt: 14, lh: [0.24, -0.12, 0.04], rh: [0.02, 1.0, 0.06] }),
  ]) },
  'stretch-chest': { loop: 8, keys: [
    standing({ ...WORK_FEET, ...BEHIND_HEAD, elbowsOut: 0.15 }),
    standing({ ...WORK_FEET, ...BEHIND_HEAD, elbowsOut: 1, lean: -4 }),
  ] },
  'stretch-chair-bend': { loop: 12, chair: 'front', keys: [
    floor({ lf: [0.12, 0, -0.4], rf: [-0.12, 0, -0.4], shiftZ: -0.35, lean: 50, lh: [0.2, 0.9, FRONT_CHAIR], rh: [-0.2, 0.9, FRONT_CHAIR] }, 60),
    floor({ lf: [0.12, 0, -0.4], rf: [-0.12, 0, -0.4], hipY: 0.92, shiftZ: -0.5, lean: 85, lh: [0.2, 0.9, FRONT_CHAIR], rh: [-0.2, 0.9, FRONT_CHAIR] }, 60),
  ] },
  'stretch-calf': { loop: 14, chair: true, chairSide: -1, keys: [
    standing({ ...WORK_FEET, lh: ON_HIPS.lh, rh: ON_CHAIR, elbowsOut: 0.4 }),
    standing({ lf: [0.1, 0, 0.25], rf: [-0.1, 0, -0.45], sink: 0.08, shiftZ: 0.04, lean: 8, lh: ON_HIPS.lh, rh: ON_CHAIR, elbowsOut: 0.4 }),
    standing({ ...WORK_FEET, lh: ON_HIPS.lh, rh: ON_CHAIR, elbowsOut: 0.4 }),
    standing({ lf: [0.1, 0, -0.45], rf: [-0.1, 0, 0.25], sink: 0.08, shiftZ: 0.04, lean: 8, lh: ON_HIPS.lh, rh: ON_CHAIR, elbowsOut: 0.4 }),
  ] },
  'stretch-sit-stand': { loop: 7, chair: 'seat', keys: [
    standing({ lf: [0.14, 0, 0.3], rf: [-0.14, 0, 0.3], hipY: 0.5, shiftZ: -0.04, lean: 20, lh: [-0.06, 0.4, 0.14], rh: [0.06, 0.42, 0.14] }),
    standing({ lf: [0.14, 0, 0.3], rf: [-0.14, 0, 0.3], hipY: 0.93, shiftZ: 0.26, lh: [-0.06, 0.4, 0.14], rh: [0.06, 0.42, 0.14] }),
  ] },
  'stretch-march': { loop: 6, chair: true, chairSide: -1, keys: [
    standing({ ...WORK_FEET, rh: ON_CHAIR }),
    standing({ ...WORK_FEET, lf: [0.1, 0.2, 0.16], rh: ON_CHAIR, lh: [0.2, 0.12, 0.2] }),
    standing({ ...WORK_FEET, rh: ON_CHAIR }),
    standing({ ...WORK_FEET, rf: [-0.1, 0.2, 0.16], rh: ON_CHAIR, lh: [0.22, -0.12, -0.08] }),
  ] },
  'stretch-side-leg': { loop: 8, chair: true, chairSide: -1, keys: [
    standing({ ...WORK_FEET, rh: ON_CHAIR, lh: ON_HIPS.lh, elbowsOut: 0.4 }),
    standing({ ...WORK_FEET, lf: [0.42, 0.17, 0.02], shiftX: -0.05, tilt: -5, rh: ON_CHAIR, lh: ON_HIPS.lh, elbowsOut: 0.4 }),
  ] },
  'stretch-heel-raise': { loop: 5, chair: true, chairSide: -1, keys: [
    standing({ ...WORK_FEET, rh: ON_CHAIR, lh: ON_HIPS.lh, elbowsOut: 0.4 }),
    standing({ lf: [0.12, 0.07, 0], rf: [-0.12, 0.07, 0], hipY: 1.02, rh: [-0.3, -0.13, 0.02], lh: ON_HIPS.lh, elbowsOut: 0.4 }),
  ] },
  'stretch-thigh': { loop: 10, chair: true, chairSide: -1, keys: [
    standing({ ...WORK_FEET, rh: ON_CHAIR }),
    standing({ ...WORK_FEET, lf: [0.1, 0.78, -0.3], kneeDown: true, lean: 8, rh: ON_CHAIR, lh: [0.14, -0.1, -0.24] }),
    standing({ ...WORK_FEET, lf: [0.1, 0.78, -0.3], kneeDown: true, lean: 8, rh: ON_CHAIR, lh: [0.14, -0.1, -0.24] }),
  ] },
  'stretch-breathe': { loop: 10, keys: [
    standing({ ...WORK_FEET }),
    standing({ ...WORK_FEET, lh: [0.15, 1.0, 0.12], rh: [-0.15, 1.0, 0.12] }),
  ] },

  // ── The workout, for younger family (floor moves turned side-on, so they read) ──
  'workout-march': { loop: 4, keys: bothSides([
    standing({ ...WORK_FEET, ...BEHIND_HEAD }),
    standing({ ...WORK_FEET, ...BEHIND_HEAD, waist: 20, lean: 8, lf: [0.09, 0.42, 0.36] }),
  ]) },
  'workout-squat': { loop: 4, keys: [
    standing({ lf: [0.2, 0, 0.02], rf: [-0.2, 0, 0.02], ...BEHIND_HEAD }),
    standing({ lf: [0.2, 0, 0.02], rf: [-0.2, 0, 0.02], ...BEHIND_HEAD, sink: 0.42, lean: 30, shiftZ: -0.12 }),
  ] },
  'workout-lunge': { loop: 7, keys: bothSides([
    standing({ ...ON_HIPS, lf: [0.1, 0, 0], rf: [-0.1, 0, 0], facing: 70 }),
    standing({ ...ON_HIPS, lf: [0.1, 0, 0.08], rf: [-0.1, 0.04, -0.62], sink: 0.38, shiftZ: -0.18, facing: 70 }),
  ]) },
  'workout-inchworm': { loop: 12, keys: [
    floor({ shiftZ: -0.75, lh: [0.2, 0.86, -0.72], rh: [-0.2, 0.86, -0.72] }),
    floor({ shiftZ: -0.85, hipY: 0.8, lean: 120, lh: [0.15, 0.03, -0.42], rh: [-0.15, 0.03, -0.42] }),
    floor({ shiftZ: -0.45, hipY: 0.62, lean: 100, lh: [0.15, 0.03, 0.12], rh: [-0.15, 0.03, 0.12] }),
    floor({ ...PLANK }),
    floor({ shiftZ: -0.45, hipY: 0.62, lean: 100, lh: [0.15, 0.03, 0.12], rh: [-0.15, 0.03, 0.12] }),
    floor({ shiftZ: -0.85, hipY: 0.8, lean: 120, lh: [0.15, 0.03, -0.42], rh: [-0.15, 0.03, -0.42] }),
  ] },
  'workout-pushup': { loop: 3, keys: [
    floor({ ...PLANK }),
    floor({ ...PLANK, hipY: 0.3, lean: 82, shiftZ: 0.1 }),
  ] },
  'workout-down-dog': { loop: 6, keys: [
    floor({ lf: [0.12, 0, -0.5], rf: [-0.12, 0, -0.5], hipY: 0.8, shiftZ: -0.05, lean: 143, lh: [0.2, 0.03, 0.7], rh: [-0.2, 0.03, 0.7] }),
    floor({ lf: [0.12, 0, -0.5], rf: [-0.12, 0, -0.5], hipY: 0.84, shiftZ: -0.08, lean: 146, lh: [0.2, 0.03, 0.7], rh: [-0.2, 0.03, 0.7] }),
  ] },
  'workout-toe-reach': { loop: 8, keys: bothSides([
    floor({ lf: [0.1, 0, 0], rf: [-0.1, 0, 0], lh: [0.22, 0.85, 0.03], rh: [-0.22, 0.85, 0.03] }, 35),
    floor({ lf: [0.12, 0, 0.3], rf: [-0.1, 0, -0.05], sink: 0.15, shiftZ: -0.15, lean: 115, lh: [0.15, 0.12, 0.38], rh: [0.04, 0.12, 0.36] }, 35),
  ]) },
  'workout-knee-elbow': { loop: 2.4, keys: bothSides([
    standing({ ...WORK_FEET, ...BEHIND_HEAD }),
    standing({ ...WORK_FEET, ...BEHIND_HEAD, waist: 30, lean: 14, lf: [0.06, 0.48, 0.34] }),
  ]) },
  'workout-puppy': { loop: 8, keys: [
    floor({ lf: [0.12, 0.04, -0.45], rf: [-0.12, 0.04, -0.45], hipY: 0.55, shiftZ: -0.02, lean: 115, lh: [0.15, 0.03, 0.95], rh: [-0.15, 0.03, 0.95] }),
    floor({ lf: [0.12, 0.04, -0.45], rf: [-0.12, 0.04, -0.45], hipY: 0.58, shiftZ: -0.04, lean: 111, lh: [0.15, 0.03, 0.95], rh: [-0.15, 0.03, 0.95] }),
  ] },
  'workout-fold': { loop: 10, keys: [
    floor({ ...WORK_FEET, lh: [0.16, 2.06, 0.1], rh: [-0.16, 2.06, 0.1] }, 35),
    floor({ ...WORK_FEET, sink: 0.1, lean: 120, shiftZ: -0.12, lh: [0.12, 0.1, 0.2], rh: [-0.12, 0.1, 0.2] }, 35),
  ] },
  'workout-rest': { loop: 6, keys: [
    standing({ ...ON_HIPS, ...WORK_FEET }),
    standing({ ...ON_HIPS, ...WORK_FEET, shrug: 0.03 }),
  ] },
};

// ── Where everything is, at a moment ──

export interface Joints {
  head: V3; neck: V3; pelvis: V3;
  lShoulder: V3; lElbow: V3; lHand: V3; rShoulder: V3; rElbow: V3; rHand: V3;
  lHip: V3; lKnee: V3; lFoot: V3; rHip: V3; rKnee: V3; rFoot: V3;
  /** Fingertips, and the way each palm faces (a unit vector): wrists settle and palms push as in a class. */
  lFingers: V3; rFingers: V3; lPalm: V3; rPalm: V3;
  /** Where each foot points: its toe. */
  lToe: V3; rToe: V3;
  /** The head's turn, for where the face looks: the waist's, the move's own, and following the leading hand. */
  look: number;
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.sqrt(dot(a, a));
const norm = (a: V3): V3 => { const l = len(a) || 1; return scale(a, 1 / l); };
/** Bent sideways by `deg`: up tips towards the figure's left (+x). */
const roll = (v: V3, deg: number): V3 => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
};
/** Bent forward by `deg`: up tips towards the front (+z). */
const pitch = (v: V3, deg: number): V3 => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
};
const yaw = (v: V3, deg: number): V3 => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const DEG = 180 / Math.PI;
const HAND = 0.17;
const FOOT = 0.15;

/**
 * The middle joint of a two-bone limb from `root` to `end` (shoulder to hand, hip to foot), bending towards `pole`.
 * An end out of reach is brought in, so the limb straightens rather than stretches.
 */
export function reach(root: V3, end: V3, a: number, b: number, pole: V3): { mid: V3; end: V3 } {
  let d = sub(end, root);
  let dist = len(d);
  const most = (a + b) * 0.999;
  if (dist > most) { d = scale(norm(d), most); dist = most; end = add(root, d); }
  if (dist < Math.abs(a - b) + 1e-3) { dist = Math.abs(a - b) + 1e-3; d = scale(norm(d), dist); end = add(root, d); }
  const dir = norm(d);
  // Along the root-to-end line, then out towards the pole.
  const along = (a * a - b * b + dist * dist) / (2 * dist);
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  const side = norm(sub(pole, scale(dir, dot(pole, dir))));
  return { mid: add(add(root, scale(dir, along)), scale(side, out)), end };
}

/** One pose's joints. */
export function joints(p: Pose, seatedMove = false): Joints {
  const j = upright(p, seatedMove);
  const f = p.facing ?? 0;
  if (!f) return j;
  // Turned as a whole about the middle of the floor: points and the palms' facing alike.
  const out = {} as Joints;
  for (const [k, v] of Object.entries(j) as [keyof Joints, Joints[keyof Joints]][]) {
    (out as unknown as Record<string, unknown>)[k] = typeof v === 'number' ? (k === 'look' ? v + f : v) : yaw(v as V3, f);
  }
  return out;
}

function upright(p: Pose, seatedMove: boolean): Joints {
  const height = seatedMove ? PELVIS_SEATED : p.hipY ?? PELVIS_STANDING - (p.sink ?? 0);
  const pelvis: V3 = [p.shiftX ?? 0, height, p.shiftZ ?? 0];
  const w = p.waist ?? 0;
  const lean = p.lean ?? 0;
  // The body's frame: bent forward from the hips, then turned at the waist.
  const turn = (v: V3): V3 => yaw(pitch(roll(v, p.tilt ?? 0), lean), w);
  const body = (v: V3): V3 => add(pelvis, turn(v));
  const shrug = p.shrug ?? 0;
  const lShoulder = body([SHOULDER[0], SHOULDER[1] + shrug, 0]);
  const rShoulder = body([-SHOULDER[0], SHOULDER[1] + shrug, 0]);
  const neck = body([0, SHOULDER[1] + 0.06 + shrug * 0.4, 0]);
  const head = body([0, NECK + HEAD * 0.7, 0.01]);
  const lHandAt = p.handsInRoom ? p.lh : body(p.lh), rHandAt = p.handsInRoom ? p.rh : body(p.rh);
  // Elbows sink: they bend down and a little out, as tai chi asks; or out to the sides, hands behind the head.
  const out = clamp01(p.elbowsOut ?? 0);
  const elbow = (side: number): V3 => turn(add(scale([0.45 * side, -1, -0.15], 1 - out), scale([side, 0.15, -0.3], out)));
  const lArm = reach(lShoulder, lHandAt, UPPER_ARM, FOREARM, elbow(1));
  const rArm = reach(rShoulder, rHandAt, UPPER_ARM, FOREARM, elbow(-1));
  const lHip = add(pelvis, yaw(HIP, w * 0.4)), rHip = add(pelvis, yaw(scale(HIP, -1), w * 0.4));
  const [lfDefault, rfDefault] = seatedMove ? FEET_SEATED : FEET_TOGETHER;
  const lf = p.lf ?? lfDefault, rf = p.rf ?? rfDefault;
  // Feet turn out a little; the back foot of a step turns out more, as people stand.
  const back = 0.15;
  const lOut = seatedMove ? 6 : lf[2] < rf[2] - back ? 40 : 12;
  const rOut = seatedMove ? 6 : rf[2] < lf[2] - back ? 40 : 12;
  const lDir = yaw([0, 0, 1], lOut), rDir = yaw([0, 0, 1], -rOut);
  // Knees bend the way the toes point.
  const down: V3 = [0, -1, 0.15];
  const lLeg = reach(lHip, lf, THIGH, SHIN, p.kneeDown ? down : add(lDir, [0.1, 0, 0]));
  const rLeg = reach(rHip, rf, THIGH, SHIN, p.kneeDown ? down : add(rDir, [-0.1, 0, 0]));
  const toe = (f: V3, d: V3): V3 => {
    // On the floor the foot lies flat; lifted, the toes come up a little (a heel leads a kick).
    const up = f[1] > 0.03 ? 0.04 : 0;
    return [f[0] + d[0] * FOOT, f[1] > 0.03 ? f[1] + up : 0, f[2] + d[2] * FOOT];
  };
  const lHand = hand(lArm.mid, lArm.end, pelvis, w, 1, lean), rHand = hand(rArm.mid, rArm.end, pelvis, w, -1, lean);
  return {
    head, neck, pelvis, lShoulder, lElbow: lArm.mid, lHand: lArm.end, rShoulder, rElbow: rArm.mid, rHand: rArm.end,
    lHip, lKnee: lLeg.mid, lFoot: lLeg.end, rHip, rKnee: rLeg.mid, rFoot: rLeg.end,
    lFingers: lHand.fingers, rFingers: rHand.fingers, lPalm: lHand.palm, rPalm: rHand.palm,
    lToe: toe(lLeg.end, lDir), rToe: toe(rLeg.end, rDir),
    look: w + (p.look ?? 0) + (p.handsInRoom || lean ? 0 : gaze(p, pelvis[1])),
  };
}

/**
 * The eyes follow the leading hand, as tai chi is taught: the head turns part of the way towards the higher hand when
 * it's raised in front and clearly higher than the other. Degrees, in the body's frame.
 */
function gaze(p: Pose, pelvisY: number): number {
  const [hi, lo] = p.lh[1] >= p.rh[1] ? [p.lh, p.rh] : [p.rh, p.lh];
  const lead = clamp01((hi[1] - lo[1]) / 0.25) * clamp01((hi[1] - 0.2) / 0.2) * clamp01((hi[2] - 0.1) / 0.15);
  if (lead === 0 || pelvisY <= 0) return 0;
  const toward = Math.max(-40, Math.min(40, Math.atan2(hi[0], Math.max(0.05, hi[2])) * DEG));
  return toward * 0.55 * lead;
}

/**
 * A hand from the elbow and wrist: its fingertips and the way the palm faces. Pushing forward at chest height the
 * wrist settles, fingers up and palm out; low in front the palm faces down (pressing); otherwise the palm faces in,
 * fingers carrying on from the forearm; floating up to the shoulders in front, palm down. `side`: 1 for the left hand, -1 for the right.
 */
function hand(elbow: V3, wrist: V3, pelvis: V3, w: number, side: number, lean = 0): { fingers: V3; palm: V3 } {
  const fore = norm(sub(wrist, elbow));
  // On the floor: flat, fingers forward.
  if (wrist[1] < 0.1) {
    const ahead = norm([Math.sin((w * Math.PI) / 180), 0, Math.cos((w * Math.PI) / 180)]);
    return { fingers: add(wrist, scale(ahead, HAND)), palm: [0, -1, 0] };
  }
  // Bent forward, a hand hangs or reaches as the arm does, palm facing in.
  if (lean > 30) {
    const inward = yaw([-side, 0, 0], w);
    let palm = sub(inward, scale(fore, dot(inward, fore)));
    if (len(palm) < 1e-4) palm = norm(cross(fore, [0, 1, 0]));
    return { fingers: add(wrist, scale(fore, HAND)), palm: norm(palm) };
  }
  // The hand's place in the body's own frame.
  const rel = yaw(sub(wrist, pelvis), -w);
  // A push is at chest height; arms floating up to the shoulders in front (起勢) have the palms down, as when pressing.
  const push = clamp01((rel[2] - 0.3) / 0.15) * clamp01((rel[1] - 0.2) / 0.12) * clamp01((0.48 - rel[1]) / 0.08);
  const float = clamp01((rel[1] - 0.42) / 0.06) * clamp01((rel[2] - 0.2) / 0.1) * clamp01((0.26 - Math.abs(rel[0])) / 0.04);
  const press = (1 - push) * Math.max(float, clamp01((rel[2] - 0.15) / 0.1) * clamp01((0.28 - rel[1]) / 0.12));
  const forward = yaw([0, 0, 1], w), inward = yaw([-side, 0, 0], w);
  const level = norm([fore[0], 0, fore[2]]);
  const fingers = norm(add(add(scale(fore, Math.max(0.05, 1 - 0.7 * push - float)), scale([0, 1, 0], 1.1 * push)), scale(level, float)));
  let palm = norm(add(add(scale(forward, push), scale([0, -1, 0], press)), scale(inward, Math.max(0.05, 1 - push - press))));
  // Square to the fingers.
  palm = sub(palm, scale(fingers, dot(palm, fingers)));
  if (len(palm) < 1e-4) palm = norm(cross(fingers, [0, 1, 0]));
  return { fingers: add(wrist, scale(fingers, HAND)), palm: norm(palm) };
}

/**
 * One value between key b and key c (a before, d after), flowing on through a key rather than stopping at each:
 * a cubic through the keys whose speed at a key carries on from one side to the other. At a turn (the value goes
 * back the way it came) or a hold it slows to a stop there, so nothing overshoots: hands and feet go no further
 * than the poses take them.
 */
function flow(a: number, b: number, c: number, d: number, t: number): number {
  const slope = (prev: number, at: number, next: number) => ((at - prev) * (next - at) <= 0 ? 0 : (next - prev) / 2);
  let m1 = slope(a, b, c), m2 = slope(b, c, d);
  // Kept gentle enough not to bulge past the next key.
  const step = c - b;
  if (step !== 0) { m1 = Math.max(Math.min(m1 / step, 3), 0) * step; m2 = Math.max(Math.min(m2 / step, 3), 0) * step; }
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c + (t3 - t2) * m2;
}

const feetOf = (p: Pose): [V3, V3] => [p.lf ?? FEET_TOGETHER[0], p.rf ?? FEET_TOGETHER[1]];

function between(a: Pose, b: Pose, c: Pose, d: Pose, t: number): Pose {
  const n = (k: 'waist' | 'sink' | 'shiftX' | 'shiftZ' | 'look' | 'shrug' | 'lean' | 'facing' | 'elbowsOut' | 'tilt') => flow(a[k] ?? 0, b[k] ?? 0, c[k] ?? 0, d[k] ?? 0, t);
  const hip = (p: Pose) => p.hipY ?? PELVIS_STANDING - (p.sink ?? 0);
  const v = (f: (p: Pose) => V3): V3 => [0, 1, 2].map((i) => flow(f(a)[i], f(b)[i], f(c)[i], f(d)[i], t)) as V3;
  const pose: Pose = {
    waist: n('waist'), sink: n('sink'), shiftX: n('shiftX'), shiftZ: n('shiftZ'), look: n('look'), shrug: n('shrug'),
    lean: n('lean'), facing: n('facing'), elbowsOut: n('elbowsOut'), tilt: n('tilt'), handsInRoom: b.handsInRoom, kneeDown: b.kneeDown || c.kneeDown,
    lh: v((p) => p.lh), rh: v((p) => p.rh), lf: v((p) => feetOf(p)[0]), rf: v((p) => feetOf(p)[1]),
  };
  if ([a, b, c, d].some((p) => p.hipY !== undefined)) pose.hipY = flow(hip(a), hip(b), hip(c), hip(d), t);
  // A step: the foot lifts as it moves over the floor, and the weight goes onto the other leg first.
  const [bl, br] = feetOf(b), [cl, cr] = feetOf(c);
  const moved = (x: V3, y: V3) => (x[1] < 0.03 && y[1] < 0.03 ? Math.hypot(x[0] - y[0], x[2] - y[2]) : 0);
  const dl = moved(bl, cl), dr = moved(br, cr);
  const arc = Math.sin(Math.PI * t);
  if (dl > 0.04 && dl >= dr) {
    pose.lf = [pose.lf![0], Math.max(pose.lf![1], Math.min(0.07, dl * 0.3) * arc), pose.lf![2]];
    pose.shiftX = (pose.shiftX ?? 0) - 0.05 * arc;
  } else if (dr > 0.04) {
    pose.rf = [pose.rf![0], Math.max(pose.rf![1], Math.min(0.07, dr * 0.3) * arc), pose.rf![2]];
    pose.shiftX = (pose.shiftX ?? 0) + 0.05 * arc;
  }
  return pose;
}

/** The pose `seconds` into a move, flowing from key to key and looping. */
export function poseAt(move: Move, seconds: number): Pose {
  const n = move.keys.length;
  if (n === 1) return move.keys[0];
  const each = move.loop / n;
  const at = ((seconds % move.loop) + move.loop) % move.loop;
  const i = Math.floor(at / each);
  const k = (j: number) => move.keys[(j + n) % n];
  return between(k(i - 1), k(i), k(i + 1), k(i + 2), (at - i * each) / each);
}

// ── Seen from the front and a little to the side ──

const VIEW_YAW = 28;
export interface Point { x: number; y: number; depth: number }

export function seen(v: V3): Point {
  const r = yaw(v, -VIEW_YAW);
  return { x: r[0], y: -r[1], depth: r[2] };
}

export const FIGURE_PARTS = {
  upperArm: UPPER_ARM, forearm: FOREARM, thigh: THIGH, shin: SHIN, head: HEAD,
};

// ── Breathing, in time with the poses ──

export type Breath = 'in' | 'out' | null;
const twice = (b: Breath[]): Breath[] => [...b, ...b];

/**
 * For each move, the breath taken while heading into each of its key poses (same order as `keys`): in as the arms rise
 * or open, out as they press down or close, as tai chi is led in a class. The player says it as the figure starts
 * towards that pose (movement.component.ts), so the voice and the figure share one clock.
 */
export const BREATHS: Record<string, Breath[]> = {
  commencing: [null, null, 'in', 'out'],
  'repulse-monkey': twice([null, 'in', 'out']),
  'brush-knee': twice([null, 'in', 'out']),
  'wild-horse': twice([null, 'in', 'out']),
  'cloud-hands': ['out', 'in', 'out', 'in'],
  'golden-rooster': twice(['out', 'in', null]),
  'heel-kick': twice(['in', 'out', null]),
  'grasp-sparrow': twice([null, 'in', 'out', null]),
  'cross-hands': ['in', 'out', 'in'],
  closing: [null, 'in', 'out', null],
  'seated-breathing': ['out', 'in'],
  'seated-neck': [null, null, null, null],
  'seated-shoulders': [null, 'in', null, 'out'],
  'seated-cloud-hands': ['out', 'in', 'out', 'in'],
  'seated-open-chest': ['out', 'in'],
  'seated-twist': twice(['in', 'out']),
  'seated-circles': [null, null, null, null],
  'seated-knees': twice(['out', 'in']),
  // Standing stretch and balance.
  'stretch-side-reach': ['in', 'out', 'in', 'out'],
  'stretch-chest': ['out', 'in'],
  'stretch-chair-bend': ['in', 'out'],
  'stretch-calf': ['in', 'out', 'in', 'out'],
  'stretch-sit-stand': ['in', 'out'],
  'stretch-march': [null, null, null, null],
  'stretch-side-leg': ['in', 'out'],
  'stretch-heel-raise': ['in', 'out'],
  'stretch-thigh': [null, 'out', null],
  'stretch-breathe': ['out', 'in'],
  // The workout: out on the effort (standing up, pushing up), in on the way down; none for the quick or flowing ones.
  'workout-march': [null, null, null, null],
  'workout-squat': ['out', 'in'],
  'workout-lunge': ['out', 'in', 'out', 'in'],
  'workout-inchworm': [null, null, null, null, null, null],
  'workout-pushup': ['out', 'in'],
  'workout-down-dog': ['in', 'out'],
  'workout-toe-reach': ['in', 'out', 'in', 'out'],
  'workout-knee-elbow': [null, null, null, null],
  'workout-puppy': ['out', 'in'],
  'workout-fold': ['in', 'out'],
  'workout-rest': ['in', 'out'],
};

/** Which key pose the figure is heading into, `seconds` into a move, and how many loops it has done. */
export function headingAt(move: Move, seconds: number): { key: number; loop: number } {
  const n = move.keys.length;
  const at = Math.max(0, seconds);
  const i = Math.floor((at % move.loop) / (move.loop / n));
  return { key: (i + 1) % n, loop: Math.floor(at / move.loop) };
}
