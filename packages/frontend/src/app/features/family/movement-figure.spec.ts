import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BREATHS, FIGURE_PARTS, MOVES, headingAt, joints, mirror, poseAt, reach, seen, type V3 } from './movement-figure.ts';

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The moves the backend's routines name (backend family/movement/routines.ts `pose`).
const ROUTINE_POSES = [
  'commencing', 'repulse-monkey', 'brush-knee', 'wild-horse', 'cloud-hands', 'golden-rooster', 'heel-kick', 'grasp-sparrow', 'cross-hands', 'closing',
  'seated-breathing', 'seated-neck', 'seated-shoulders', 'seated-cloud-hands', 'seated-open-chest', 'seated-twist', 'seated-circles', 'seated-knees',
  'workout-march', 'workout-squat', 'workout-lunge', 'workout-inchworm', 'workout-pushup', 'workout-down-dog', 'workout-toe-reach',
  'workout-knee-elbow', 'workout-puppy', 'workout-fold', 'workout-rest',
];
/** A pose as the figure itself has it, not turned side-on for the view: forward is +z. */
const own = (move: { keys: unknown[] }, t: number, seated?: boolean) => joints({ ...poseAt(move as never, t), facing: 0 }, seated);

describe('the tai chi figure', () => {
  it('has a drawing for every move in the routines', () => {
    for (const p of ROUTINE_POSES) assert.ok(MOVES[p], p);
  });

  it('keeps its limbs their length through every move, with nothing out of place', () => {
    for (const [id, move] of Object.entries(MOVES)) {
      for (let t = 0; t < move.loop; t += 0.37) {
        const j = joints(poseAt(move, t), move.seated);
        for (const v of Object.values(j)) if (Array.isArray(v)) assert.ok(v.every(Number.isFinite), `${id} at ${t}`);
        assert.ok(Math.abs(dist(j.lShoulder, j.lElbow) - FIGURE_PARTS.upperArm) < 1e-6, `${id} upper arm`);
        assert.ok(Math.abs(dist(j.lElbow, j.lHand) - FIGURE_PARTS.forearm) < 1e-6, `${id} forearm`);
        assert.ok(Math.abs(dist(j.rHip, j.rKnee) - FIGURE_PARTS.thigh) < 1e-6, `${id} thigh`);
        assert.ok(Math.abs(dist(j.rKnee, j.rFoot) - FIGURE_PARTS.shin) < 1e-6, `${id} shin`);
        // Knees bend forward, never backwards; feet stay on or above the floor.
        const o = own(move, t, move.seated);
        assert.ok(o.lKnee[2] >= Math.min(o.lHip[2], o.lFoot[2]) - 0.02, `${id} left knee bends forward at ${t}`);
        assert.ok(j.lFoot[1] >= -1e-6 && j.rFoot[1] >= -1e-6, `${id} feet`);
      }
    }
  });

  it('eases from pose to pose and loops', () => {
    const m = MOVES['cloud-hands'];
    assert.deepEqual(poseAt(m, 0), poseAt(m, m.loop));
    const a = joints(poseAt(m, 1)).lHand, b = joints(poseAt(m, 1.05)).lHand;
    assert.ok(dist(a, b) < 0.02, 'slow: a small change in a twentieth of a second');
  });

  it('mirrors a pose for the other side', () => {
    const p = MOVES['wild-horse'].keys[2];
    const m = mirror(p);
    assert.deepEqual(m.rh, [-p.lh[0], p.lh[1], p.lh[2]]);
    assert.equal(m.waist, -(p.waist ?? 0));
    assert.deepEqual(mirror(m).lh, p.lh);
  });

  it('reaches only as far as the limb goes', () => {
    const r = reach([0, 0, 0], [0, -2, 0], 0.3, 0.29, [0, 0, 1]);
    assert.ok(Math.abs(dist([0, 0, 0], r.end) - 0.59 * 0.999) < 1e-9);
    assert.ok(seen([1, 1, 0]).y < 0, 'up is up on the screen');
  });

  it('turns a floor move side-on as a whole, limbs and all, the same pose seen from the side', () => {
    const plank = MOVES['workout-pushup'].keys[0];
    const side = joints(plank), front = joints({ ...plank, facing: 0 });
    assert.ok(Math.abs(dist(side.head, side.lFoot) - dist(front.head, front.lFoot)) < 1e-9);
    assert.ok(Math.abs(side.head[1] - front.head[1]) < 1e-9, 'heights stay');
    assert.ok(front.head[1] < 0.75 && front.head[2] > 0.6, 'a plank: the head low and forward of the hips');
    assert.ok(front.lHand[1] < 0.1 && front.lPalm[1] === -1, 'hands flat on the floor');
  });

  it('breathes in time with each move: a mark for every key pose, in and out taking turns', () => {
    for (const [id, move] of Object.entries(MOVES)) {
      const b = BREATHS[id];
      assert.ok(b && b.length === move.keys.length, id);
      const said = b.filter(Boolean);
      for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1], `${id}: in and out take turns`);
    }
    const m = MOVES['commencing'];
    assert.deepEqual(headingAt(m, 0), { key: 1, loop: 0 });
    assert.deepEqual(headingAt(m, m.loop / 2 + 0.1), { key: 3, loop: 0 });
    assert.deepEqual(headingAt(m, m.loop + 0.1), { key: 1, loop: 1 });
  });

  it('moves like a person: hands and palms, feet turned out, the eyes on the leading hand, steps that lift', () => {
    for (const [id, move] of Object.entries(MOVES)) {
      for (let t = 0; t < move.loop; t += 0.53) {
        const j = joints(poseAt(move, t), move.seated);
        for (const [hand, tips, palm] of [[j.lHand, j.lFingers, j.lPalm], [j.rHand, j.rFingers, j.rPalm]] as const) {
          assert.ok(Math.abs(dist(hand, tips) - 0.17) < 1e-6, `${id} hand length`);
          assert.ok(Math.abs(Math.hypot(...palm) - 1) < 1e-6, `${id} palm is a direction`);
          const f = [tips[0] - hand[0], tips[1] - hand[1], tips[2] - hand[2]].map((x) => x / 0.17);
          assert.ok(Math.abs(f[0] * palm[0] + f[1] * palm[1] + f[2] * palm[2]) < 1e-6, `${id} palm square to the fingers`);
        }
        // Toes point forward-ish, never back, and a foot on the floor lies flat.
        const o = own(move, t, move.seated);
        assert.ok(o.lToe[2] > o.lFoot[2] && o.rToe[2] > o.rFoot[2], `${id} toes forward at ${t}`);
        if (j.lFoot[1] < 1e-6) assert.equal(j.lToe[1], 0, `${id} left foot flat`);
        assert.ok(Math.abs(j.look) < 120, `${id} head turns as a neck can`);
      }
    }
    // The back foot of a step turns out more than the front one.
    const step = joints(MOVES['brush-knee'].keys[2]);
    // The right foot is behind: it turns out (to its right, -x) further than the front left foot turns out (+x).
    assert.ok(step.rFoot[0] - step.rToe[0] > step.lToe[0] - step.lFoot[0] + 0.03, 'back foot turned out more');
    // Stepping out in 起勢, the moving foot leaves the floor halfway and the weight is on the other leg.
    const m = MOVES['commencing'], each = m.loop / m.keys.length;
    const half = poseAt(m, each * 0.5);
    assert.ok((half.lf?.[1] ?? 0) > 0.01, 'the foot lifts as it steps');
    assert.ok((half.shiftX ?? 0) < -0.02, 'the weight goes onto the right leg');
    // Flowing on through a pose: still moving at a key the hand passes through, never beyond the poses' reach.
    const c = MOVES['cloud-hands'];
    for (let t = 0; t < c.loop; t += 0.1) {
      const p = poseAt(c, t);
      assert.ok(p.lh[1] <= 0.55 + 1e-9 && p.lh[1] >= 0.05 - 1e-9, `no overshoot at ${t}`);
    }
    // The eyes follow the raised hand in 雲手.
    assert.ok(joints(c.keys[2]).look > 30, 'looks towards the high left hand');
  });
});
