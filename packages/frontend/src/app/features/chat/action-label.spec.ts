/**
 * The green tags under a reply, in the reply's language. Run with `npm run test:unit`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { actionLabel, replyLang } from './action-label.ts';

const on = { tool: 'set_power_state', result: { success: true, alias: 'Kitchen ceiling lights', state: 'on' } };
const off = { tool: 'set_power_state', result: { success: true, alias: 'Kitchen ceiling lights', state: 'off' } };

describe('Action tags', () => {
  it('reads the reply’s language', () => {
    assert.equal(replyLang('Đã bật đèn bếp trong 5 phút.'), 'vi');
    assert.equal(replyLang('已開廚房燈。'), 'yue');
    assert.equal(replyLang('已打开厨房灯。'), 'zh');
    assert.equal(replyLang('Turned on Kitchen ceiling lights.'), 'en');
    assert.equal(replyLang('Done'), 'en');
    assert.equal(replyLang('Turned on 廚房燈 for 1 hour.'), 'en', 'a Chinese name in English');
    assert.equal(replyLang('Turned on it. Next time I\'ll know "đèn phòng bếp".'), 'en', 'a quoted name');
    assert.equal(replyLang('已開Kitchen lights。下次我會記得「kitchen」。'), 'yue');
  });

  it('says what was done in that language, keeping the device’s own name', () => {
    assert.equal(actionLabel(on), 'Turned on: Kitchen ceiling lights');
    assert.equal(actionLabel(on, 'vi'), 'Đã bật: Kitchen ceiling lights');
    assert.equal(actionLabel(off, 'yue'), '已熄：Kitchen ceiling lights');
    // A garage door is closed, not switched off (2026-12-05); a camera paused, the robot sent home.
    const door = { tool: 'set_power_state', result: { success: true, alias: 'Garage Left', state: 'off', kind: 'door' } };
    assert.equal(actionLabel(door, 'yue'), '已閂：Garage Left');
    assert.equal(actionLabel(door, 'en'), 'Closed: Garage Left');
    assert.equal(actionLabel(door, 'vi'), 'Đã đóng: Garage Left');
    // Named as the question's language calls it, when HomeHub sends that name (2026-12-05).
    assert.equal(actionLabel({ ...door, result: { ...door.result, shown: '左邊車房門' } }, 'yue'), '已閂：左邊車房門');
    assert.equal(actionLabel({ tool: 'set_power_state', result: { success: true, alias: 'Foyer camera', state: 'off', kind: 'camera' } }, 'zh'), '已暂停：Foyer camera');
    assert.equal(actionLabel({ tool: 'set_power_state', result: { success: true, alias: 'Roomba i8', state: 'off', kind: 'vacuum' } }, 'en'), 'Sent home: Roomba i8');
    assert.equal(actionLabel(off, 'zh'), '已关闭：Kitchen ceiling lights');
  });

  it('failures, schedules and other tools', () => {
    assert.equal(actionLabel({ tool: 'set_power_state', result: { error: 'x' } }, 'vi'), 'Không bật tắt được thiết bị');
    assert.equal(actionLabel({ tool: 'list_schedules', result: { error: 'x' } }), 'Didn’t work: listed schedules');
    assert.equal(actionLabel({ tool: 'create_schedule', result: { label: 'Đèn tối' } }, 'vi'), 'Đã tạo: "Đèn tối"');
    assert.equal(actionLabel({ tool: 'create_schedule', result: { label: '夜燈' } }, 'yue'), '已建立：「夜燈」');
    assert.equal(actionLabel({ tool: 'delete_schedule', result: { deleted_id: 4 } }), 'Deleted schedule #4');
    assert.equal(actionLabel({ tool: 'mystery', result: {} }, 'vi'), 'mystery');
    assert.equal(actionLabel({ tool: 'play_music', result: { success: true, alias: 'Kitchen Sonos', title: '十年' } }, 'yue'), '播緊：十年');
    assert.equal(actionLabel({ tool: 'play_music', result: { success: true, alias: 'Kitchen Sonos' } }), 'Music: Kitchen Sonos');
    assert.equal(actionLabel({ tool: 'play_music', result: { error: 'x' } }, 'vi'), 'Không được: Nhạc');
    assert.equal(actionLabel({ tool: 'page', result: { success: true, alias: 'Ethan' } }, 'yue'), '通知咗：Ethan');
  });
});
