'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Obs = require('../src/obs-ui.js');

test('historyToCSV exports legacy and model-2 rows with RFC-4180 quoting', () => {
  const csv = Obs.historyToCSV([
    { w: '2026-10-12T00:00:00Z', era: 1, s: 1000, g: 12.5, n: 400, inG: 0.4, ms: 2.5, mx: 8, mg: [0.2, 0.1, 0.8, 3, 0.05], gape: 15, preds: 10, rms: 30, soma: 0.05, depth: 300, env: { L: 1, K: 1.2, N: 1, P: 3, S: 0 } },
    { modelVersion: '2', w: '2026-12-02T00:00:00Z', era: 2, s: 200000, g: 5000, n: 900, inG: 0.85, ms: 6.2, mx: 32, mg: [0.7, 0.3, 0.4, 5, 0.2], gape: 28, preds: 25, rms: 18, soma: 0.2, depth: 500, env: { L: 0.9, K: 1.1, N: 1.1, P: 2.8, S: 1 } },
  ]);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^"modelVersion","wall","era",/);
  assert.match(lines[1], /^"legacy","2026-10-12T00:00:00Z","1","1000","12\.5"/);
  assert.match(lines[2], /^"2","2026-12-02T00:00:00Z","2","200000","5000".*"1"$/);
  assert.equal(Obs.csvCell('a"b,c'), '"a""b,c"');
});

test('lawsToCSV includes 95% confidence intervals and non-regression summaries', () => {
  const csv = Obs.lawsToCSV({
    modelVersion: '2', protocolVersion: '2',
    counts: { bioconvection: 200 },
    laws: [
      { id: 'heritability', world: 'herd', verdict: 'supported', fit: { n: 100, k: 1.0, se: 0.01, r2: 0.8 } },
      { id: 'bioconvection', world: 'column', verdict: 'supported', threshold: 2000000 },
      { id: 'predation', world: 'column', verdict: 'supported', withPred: { n: 50, transitions: 30, extinct: 1 }, without: { n: 25, transitions: 0, extinct: 0 } },
      { id: 'redqueen', world: 'column', verdict: 'supported', transitions: 30, collapses: 18, preceded: 14, gapeRatio: 2.5, extinct: 0 },
      { id: 'chimeras', world: 'origins', verdict: 'supported', clonal: { n: 40, rel: 0.94 }, chimeric: { n: 42, rel: 0.85 } },
    ],
  });
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 6);
  assert.match(lines[1], /"heritability","herd","supported","2","2","100","1","0\.01","0\.9804","1\.0196","0\.8"/);
  assert.match(lines[2], /"bioconvection","column","supported","2","2","200",.*,"2000000",""/);
  assert.match(lines[3], /"predation".*"75".*withPred=30\/50 \(ext=1\); without=0\/25 \(ext=0\)"/);
  assert.match(lines[4], /"redqueen".*"30".*collapses=18; preceded=14; gapeRatio=2\.5; extinct=0"/);
  assert.match(lines[5], /"chimeras".*"82".*clonal_r=0\.94\(n=40\); chimeric_r=0\.85\(n=42\)"/);
});

test('summarizeEras aggregates versions, spans, peaks, fossils and status per era', () => {
  const eras = Obs.summarizeEras(
    { era: 2, generations: 251898, modelVersion: '2', modelChanges: [{ from: 'legacy', to: '2', generations: 3298 }] },
    [
      { modelVersion: '2', era: 2, g: 230000, s: 180000000, inG: 0.92, mx: 55 },
      { modelVersion: '2', era: 2, g: 251898, s: 206000000, inG: 0.04, mx: 6 },
    ],
    [
      { era: 1, n: 24, gens: 2000 },
      { modelVersion: '2', era: 2, n: 55, gens: 120000 },
    ],
    [{ era: 1, key: 'extinction', gens: 2857, wall: '2026-10-12T00:00:00Z' }],
  );
  assert.equal(eras.length, 2);
  assert.equal(eras[0].era, 1);
  assert.equal(eras[0].status, 'extinction');
  assert.deepEqual(eras[0].versions, ['1']);
  assert.equal(eras[0].genSpan, 2857);
  assert.equal(eras[0].peakSize, 24);
  assert.equal(eras[0].fossilCount, 1);
  assert.equal(eras[1].era, 2);
  assert.equal(eras[1].status, 'active');
  assert.deepEqual(eras[1].versions, ['1', '2']);
  assert.equal(eras[1].peakSize, 55);
  assert.equal(eras[1].genSpan, 249041);
});

test('filterFossils supports curated, largest, latest and per-era filtering without mutating input', () => {
  const input = [
    { id: 1, era: 1, n: 10, gens: 100 },
    { id: 2, era: 1, n: 24, gens: 200 },
    { id: 3, era: 2, n: 8, gens: 300 },
    { id: 4, era: 2, n: 55, gens: 400 },
    { id: 5, era: 2, n: 12, gens: 500 },
  ];
  const snap = JSON.stringify(input);
  assert.deepEqual(Obs.filterFossils(input, 'largest').map(f => f.id), [4, 2, 5, 1, 3]);
  assert.deepEqual(Obs.filterFossils(input, 'latest').map(f => f.id), [5, 4, 3, 2, 1]);
  assert.deepEqual(Obs.filterFossils(input, 'era:1').map(f => f.id), [2, 1]);
  assert.equal(Obs.filterFossils(input, 'auto')[0].id, 2);
  assert.equal(JSON.stringify(input), snap);
});

test('nearestHistoryPoint finds the closest generation via binary search', () => {
  const hist = [{ g: 10 }, { g: 50 }, { g: 120 }, { g: 500 }];
  assert.equal(Obs.nearestHistoryPoint([], 100), null);
  assert.equal(Obs.nearestHistoryPoint(hist, 0).g, 10);
  assert.equal(Obs.nearestHistoryPoint(hist, 49).g, 50);
  assert.equal(Obs.nearestHistoryPoint(hist, 84).g, 50);
  assert.equal(Obs.nearestHistoryPoint(hist, 86).g, 120);
  assert.equal(Obs.nearestHistoryPoint(hist, 999).g, 500);
});
