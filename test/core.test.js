import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';

test('sample site has unique, verifiable IDs and no errors', () => {
  const m = C.sampleModel();
  assert.equal(new Set(m.units.map((u) => u.id)).size, m.units.length);
  for (const u of m.units) assert.equal(C.parse3dUlpin(u.id).valid, true);
  assert.deepEqual(C.validate(m), []);
});

test('check character catches a single-character typo', () => {
  const id = C.sampleModel().units[0].id;
  const typo = (id[3] === '7' ? '8' : '7');
  assert.equal(C.parse3dUlpin(id.slice(0, 3) + typo + id.slice(4)).valid, false);
});

test('overlap volume and parcel encroachment are detected', () => {
  const m = C.sampleModel();
  m.units.push({ ...m.units[0], id: '', name: 'Clash', polygon: C.rect(30, 8, 14, 8) });
  C.assignIds(m);
  const rules = C.validate(m).map((i) => i.rule);
  assert.ok(rules.includes('VOLUME_OVERLAP'));
  assert.ok(rules.includes('OUTSIDE_PARCEL'));
});

test('concave polygon intersection is exact', () => {
  const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  assert.ok(Math.abs(C.intersectionArea(L, C.rect(0, 0, 10, 10)) - C.area(L)) < 1e-6);
  assert.ok(C.intersectionArea(L, C.rect(5, 5, 3, 3)) < 1e-6);
});

test('extracts both synthetic buildings, ignores trees, counts floors', () => {
  const found = C.extractBuildings(C.syntheticCloud());
  assert.deepEqual(found.map((b) => b.floors).sort((a, b) => a - b), [5, 8]);
});

test('GeoJSON parcels survive a round trip', () => {
  const m = C.sampleModel();
  const back = C.parcelsFromGeoJSON(C.toGeoJSON(m));
  assert.equal(back.parcels.length, 2);
  assert.equal(back.parcels[0].id, m.parcels[0].id);
  assert.ok(Math.abs(C.area(back.parcels[0].polygon) - 1360) < 1);
});

test('CityJSON has one solid per unit', () => {
  const m = C.sampleModel();
  const c = C.toCityJSON(m);
  assert.equal(Object.keys(c.CityObjects).length, m.units.length);
});
