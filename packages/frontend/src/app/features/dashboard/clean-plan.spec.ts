import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { labelWidth, mergePins, planSvg, PLAN_SIDE, turnPins, turnPlan, type Plan } from './clean-plan.ts';

const plan: Plan = {
  aspect: 2, front: 'top',
  rooms: [
    { label: 'Master Bedroom', room: '主人房', kind: 'bedroom', x: 0, y: 0, w: 0.5, h: 1 },
    { label: 'Bath & <WC>', room: null, kind: 'bathroom', x: 0.5, y: 0, w: 0.25, h: 0.5 },
    { label: 'Stairs', room: null, kind: 'stairs', x: 0.75, y: 0, w: 0.25, h: 0.5 },
    { label: '書房', room: 'Office', kind: 'office', x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  ],
};

describe('a clean plan', () => {
  it('fits the floor in the picture, keeping its shape, with room for FRONT', () => {
    const p = planSvg(plan);
    assert.equal(p.width, PLAN_SIDE);
    assert.equal(p.height, (PLAN_SIDE - 80) / 2 + 80 + 56);
    assert.match(p.svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1600" height="896"/);
    assert.match(p.svg, />FRONT</);
    const tall = planSvg({ ...plan, aspect: 0.5, front: null });
    assert.deepEqual([tall.width, tall.height], [Math.round((PLAN_SIDE - 80) * 0.5) + 80, PLAN_SIDE]);
  });

  it('labels every room, safely, and draws stairs', () => {
    const p = planSvg(plan);
    assert.match(p.svg, />Master Bedroom</);
    assert.match(p.svg, />Bath &amp; &lt;WC&gt;</, 'a label is text, never markup');
    assert.match(p.svg, />書房</);
    assert.ok((p.svg.match(/<line /g) ?? []).length >= 2, 'treads on the stairs');
    assert.ok(labelWidth('書房', 10) > labelWidth('ab', 10));
  });

  it('puts each matched room’s marker in the middle of its box', () => {
    const p = planSvg(plan);
    // The floor starts 40 px in, 96 down (40 + FRONT's 56); it's 1520 × 760.
    assert.deepEqual(p.pins, [
      { room: '主人房', x: Math.round(((40 + 380) / 1600) * 10_000) / 10_000, y: Math.round(((96 + 380) / 896) * 10_000) / 10_000 },
      { room: 'Office', x: Math.round(((40 + 1140) / 1600) * 10_000) / 10_000, y: Math.round(((96 + 570) / 896) * 10_000) / 10_000 },
    ]);
  });

  it('keeps markers it didn’t place, to check', () => {
    const old = [{ room: '主人房', x: 0.1, y: 0.1 }, { room: 'Garage', x: 0.9, y: 0.9 }];
    assert.deepEqual(mergePins(old, [{ room: '主人房', x: 0.3, y: 0.5 }]), {
      pins: [{ room: '主人房', x: 0.3, y: 0.5 }, { room: 'Garage', x: 0.9, y: 0.9 }],
      toCheck: ['Garage'],
    });
  });

  it('turns a quarter clockwise, four turns back to where it was', () => {
    const t = turnPlan(plan);
    assert.equal(t.aspect, 0.5);
    assert.equal(t.front, 'right');
    // The master bedroom, the left half, is now the top half.
    assert.deepEqual(t.rooms[0], { ...plan.rooms[0], x: 0, y: 0, w: 1, h: 0.5 });
    // The office, bottom right, is now bottom left.
    assert.deepEqual(t.rooms[3], { ...plan.rooms[3], x: 0, y: 0.5, w: 0.5, h: 0.5 });
    assert.deepEqual(turnPlan(turnPlan(turnPlan(t))), plan);
    assert.match(planSvg(t).svg, />Master Bedroom</, 'still drawn, upright');
  });

  it('turns markers with the picture', () => {
    assert.deepEqual(turnPins([{ room: 'Office', x: 0.25, y: 0.1 }]), [{ room: 'Office', x: 0.9, y: 0.25 }]);
    const pins = [{ room: 'A', x: 0.3, y: 0.7 }];
    assert.deepEqual(turnPins(turnPins(turnPins(turnPins(pins)))), pins);
  });
});
