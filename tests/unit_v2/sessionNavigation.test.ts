import { describe, it, expect } from 'vitest';
import { getPrevNextSessions, naturalSortSessions } from '../../src/composables/useSessionNavigation';

describe('SessionNavigation Test Pattern (TDD)', () => {
  const sampleSessions = [
    { session_id: '100', title: '第100講' },
    { session_id: '01', title: '第01講' },
    { session_id: '02B', title: '第02B講' },
    { session_id: '02A', title: '第02A講' },
    { session_id: '10A', title: '第10A講' },
  ];

  it('應以自然排序正確排列講次 (01 < 02A < 02B < 10A < 100)', () => {
    const sorted = naturalSortSessions(sampleSessions);
    expect(sorted.map(s => s.session_id)).toEqual(['01', '02A', '02B', '10A', '100']);
  });

  it('應優先依顯示講次排序，使 26下 < 27上 < 27下', () => {
    const sorted = naturalSortSessions([
      { session_id: '27B', displaySessionId: '27下', title: '第 27 講（下）' },
      { session_id: '42', displaySessionId: '26下', title: '第 26 講（下）' },
      { session_id: '43', displaySessionId: '27上', title: '第 27 講（上）' },
    ]);

    expect(sorted.map(s => s.session_id)).toEqual(['42', '43', '27B']);
    const nav = getPrevNextSessions(sorted, '43');
    expect(nav.prev?.session_id).toBe('42');
    expect(nav.next?.session_id).toBe('27B');
  });

  it('應正確找出上一講與下一講', () => {
    const sorted = naturalSortSessions(sampleSessions);
    const nav = getPrevNextSessions(sorted, '02A');
    expect(nav.prev?.session_id).toBe('01');
    expect(nav.next?.session_id).toBe('02B');
    expect(nav.hasPrev).toBe(true);
    expect(nav.hasNext).toBe(true);
  });

  it('首講時上一講應為 null 且 hasPrev 為 false', () => {
    const sorted = naturalSortSessions(sampleSessions);
    const nav = getPrevNextSessions(sorted, '01');
    expect(nav.prev).toBeNull();
    expect(nav.hasPrev).toBe(false);
    expect(nav.next?.session_id).toBe('02A');
    expect(nav.hasNext).toBe(true);
  });

  it('末講時下一講應為 null 且 hasNext 為 false', () => {
    const sorted = naturalSortSessions(sampleSessions);
    const nav = getPrevNextSessions(sorted, '100');
    expect(nav.prev?.session_id).toBe('10A');
    expect(nav.hasPrev).toBe(true);
    expect(nav.next).toBeNull();
    expect(nav.hasNext).toBe(false);
  });

  // 朝聖正行 B 方案：穩定 ID（新講 23/24/25）＋ displayOrder 顯示順序，不改講次標籤。
  // 時間序：…10, 23（七葉窟）, 11…14, 24（臥佛殿迴向）, 15…20, 25（結行-1）, 21, 22（結行-2）
  const chaoshengChronologicalIds = [
    '01', '02', '03', '04', '05', '06', '07', '08', '09', '10',
    '23',
    '11', '12', '13', '14',
    '24',
    '15', '16', '17', '18', '19', '20',
    '25',
    '21', '22',
  ];

  const chaoshengInsertedSessions = () => [
    ...Array.from({ length: 22 }, (_, i) => ({
      session_id: String(i + 1).padStart(2, '0'),
      title: `第 ${i + 1} 講`,
    })),
    { session_id: '23', title: '七葉窟', displayOrder: 10.5 },
    { session_id: '24', title: '臥佛殿迴向', displayOrder: 14.5 },
    { session_id: '25', title: '法師指導與結行心得分享-1', displayOrder: 20.5 },
  ].reverse();

  it('displayOrder 全員標示時依顯示順序排列，23/24/25 夾入時間序位置', () => {
    const sessions = chaoshengChronologicalIds
      .map((id, index) => ({ session_id: id, title: `第 ${id} 講`, displayOrder: index + 1 }))
      .reverse();
    const sorted = naturalSortSessions(sessions);
    expect(sorted.map(s => s.session_id)).toEqual(chaoshengChronologicalIds);
    // displayOrder 只管排序，不改講次標籤（ID 仍為 23/24/25）
    expect(sorted[10].session_id).toBe('23');
    expect(sorted[15].session_id).toBe('24');
    expect(sorted[22].session_id).toBe('25');
  });

  it('僅插入講標示小數 displayOrder 時，23 夾 10/11、24 夾 14/15、25 夾 20/21', () => {
    const sorted = naturalSortSessions(chaoshengInsertedSessions());
    expect(sorted.map(s => s.session_id)).toEqual(chaoshengChronologicalIds);
  });

  it('prev/next 跨插入點正確', () => {
    const sorted = naturalSortSessions(chaoshengInsertedSessions());
    expect(getPrevNextSessions(sorted, '10').next?.session_id).toBe('23');
    const nav23 = getPrevNextSessions(sorted, '23');
    expect(nav23.prev?.session_id).toBe('10');
    expect(nav23.next?.session_id).toBe('11');
    expect(getPrevNextSessions(sorted, '11').prev?.session_id).toBe('23');

    expect(getPrevNextSessions(sorted, '14').next?.session_id).toBe('24');
    const nav24 = getPrevNextSessions(sorted, '24');
    expect(nav24.prev?.session_id).toBe('14');
    expect(nav24.next?.session_id).toBe('15');
    expect(getPrevNextSessions(sorted, '15').prev?.session_id).toBe('24');

    expect(getPrevNextSessions(sorted, '20').next?.session_id).toBe('25');
    const nav25 = getPrevNextSessions(sorted, '25');
    expect(nav25.prev?.session_id).toBe('20');
    expect(nav25.next?.session_id).toBe('21');
    expect(getPrevNextSessions(sorted, '21').prev?.session_id).toBe('25');
    expect(getPrevNextSessions(sorted, '22').next).toBeNull();
  });

  it('無 displayOrder 時排序不變（無此欄位課程零影響）', () => {
    const sessions = Array.from({ length: 22 }, (_, i) => ({
      session_id: String(i + 1).padStart(2, '0'),
      title: `第 ${i + 1} 講`,
    })).reverse();
    expect(naturalSortSessions(sessions).map(s => s.session_id)).toEqual(
      Array.from({ length: 22 }, (_, i) => String(i + 1).padStart(2, '0')),
    );
    // displaySessionId 優先的既有行為不變
    const sorted = naturalSortSessions([
      { session_id: '27B', displaySessionId: '27下', title: '第 27 講（下）' },
      { session_id: '42', displaySessionId: '26下', title: '第 26 講（下）' },
    ]);
    expect(sorted.map(s => s.session_id)).toEqual(['42', '27B']);
  });

  it('displayOrder 相同或非有限數值時退回自然排序', () => {
    const sorted = naturalSortSessions([
      { session_id: '11', title: '第 11 講', displayOrder: 10.5 },
      { session_id: '10', title: '第 10 講', displayOrder: 10.5 },
      { session_id: '23', title: '七葉窟', displayOrder: Number.NaN },
    ]);
    expect(sorted.map(s => s.session_id)).toEqual(['10', '11', '23']);
  });
});
