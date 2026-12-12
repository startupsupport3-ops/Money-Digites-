import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getISTDateString,
  getISTYearMonth,
  getISTTimestamp,
  formatISTMonthLabel,
  shiftYearMonth,
  isTimestampNewerOrEqual,
} from './dateIST';

test('getISTDateString prevents midnight UTC rollover bug', () => {
  // 2026-11-12 19:00 UTC is 2026-11-13 00:30 IST
  const utcEvening = new Date('2026-11-12T19:00:00.000Z');
  assert.equal(getISTDateString(utcEvening), '2026-11-13');
  assert.equal(getISTYearMonth(utcEvening), '2026-11');
});

test('getISTYearMonth handles month rollover in Asia/Kolkata', () => {
  // 2026-11-30 19:00 UTC is 2026-12-01 00:30 IST
  const monthRollover = new Date('2026-11-30T19:00:00.000Z');
  assert.equal(getISTDateString(monthRollover), '2026-12-01');
  assert.equal(getISTYearMonth(monthRollover), '2026-12');
});

test('getISTTimestamp produces valid +05:30 ISO timestamp', () => {
  const sample = new Date('2026-11-12T19:15:45.000Z');
  const ts = getISTTimestamp(sample);
  assert.equal(ts, '2026-11-13T00:45:45+05:30');
  assert.equal(Date.parse(ts), sample.getTime());
});

test('formatISTMonthLabel and shiftYearMonth work across year boundaries', () => {
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');
  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.match(formatISTMonthLabel('2026-11', 'long'), /November\s+2026/);
  assert.match(formatISTMonthLabel('2026-11', 'short'), /Nov\s+2026/);
});

test('isTimestampNewerOrEqual enforces recency without older record overwrites', () => {
  assert.equal(
    isTimestampNewerOrEqual('2026-11-13T09:00:00+05:30', '2026-11-13T08:00:00+05:30'),
    true
  );
  assert.equal(
    isTimestampNewerOrEqual('2026-11-13T07:00:00+05:30', '2026-11-13T08:00:00+05:30'),
    false
  );
  assert.equal(isTimestampNewerOrEqual('2026-11-13T07:00:00+05:30', undefined), true);
});
