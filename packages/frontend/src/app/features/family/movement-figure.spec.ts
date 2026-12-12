import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BREATHS, FIGURE_PARTS, MOVES, headingAt, joints, mirror, poseAt, reach, seen, type V3 } from './movement-figure.ts';

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The moves the backend's routines name (backend family/movement/routines.ts `pose`).
const ROUTINE_POSES = [
  'commencing', 'repulse-monkey', 'brush-knee', 'wild-horse', 'cloud-hands', 'golden-rooster', 'heel-kick', 'grasp-sparrow', 'cross-hands', 'closing',
  'seated-breathing', 'seated-neck', 'seated-shoulders', 'seated-cloud-hands', 'seated-open-chest', 'seated-twist', 'seated-circles', 'seated-knees',
];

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
        assert.ok(j.lKnee[2] >= Math.min(j.lHip[2], j.lFoot[2]) - 0.02, `${id} left knee bends forward at ${t}`);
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
});
