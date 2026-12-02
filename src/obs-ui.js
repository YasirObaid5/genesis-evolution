/* ===================================================================
   GENESIS · OBSERVATORY — the perpetual run and the laws it tests
   Reads the data the scheduled runs publish (summary, history, fossils,
   milestones, laws) and can load the latest saved world into the
   water-column view so a visitor watches it continue live.
   =================================================================== */
(function (root) {
'use strict';

/* ---------------- pure helpers (also exported for tests) ---------------- */
function csvCell(v) {
  if (v === null || v === undefined) return '""';
  const s = String(v).replace(/"/g, '""');
  return `"${s}"`;
}
function csvRow(arr) { return arr.map(csvCell).join(','); }

function historyToCSV(history) {
  const header = [
    'modelVersion', 'wall', 'era', 'step', 'generations', 'cells', 'inGroups',
    'meanSize', 'maxSize', 'adh', 'somaGene', 'swim', 'bond', 'buoy',
    'gape_um', 'predators', 'rms_um_s', 'somaFrac', 'depth_um',
    'light', 'turbidity', 'nutrient', 'predRatio', 'sediment',
  ];
  const rows = [csvRow(header)];
  for (const r of history || []) {
    const mg = Array.isArray(r.mg) ? r.mg : [];
    const env = r.env || {};
    rows.push(csvRow([
      r.modelVersion || 'legacy', r.w || '', r.era ?? '', r.s ?? '', r.g ?? '',
      r.n ?? '', r.inG ?? '', r.ms ?? '', r.mx ?? '',
      mg[0] ?? '', mg[1] ?? '', mg[2] ?? '', mg[3] ?? '', mg[4] ?? '',
      r.gape ?? '', r.preds ?? '', r.rms ?? '', r.soma ?? '', r.depth ?? '',
      env.L ?? '', env.K ?? '', env.N ?? '', env.P ?? '', env.S ?? '',
    ]));
  }
  return rows.join('\n') + '\n';
}

function lawsToCSV(lawsDoc) {
  const header = [
    'id', 'world', 'verdict', 'modelVersion', 'protocolVersion',
    'n', 'slope_k', 'se', 'ci95_low', 'ci95_high', 'r2', 'threshold', 'extra',
  ];
  const rows = [csvRow(header)];
  if (!lawsDoc || !Array.isArray(lawsDoc.laws)) return rows.join('\n') + '\n';
  const mv = lawsDoc.modelVersion || 'legacy', pv = lawsDoc.protocolVersion || 'legacy';
  for (const law of lawsDoc.laws) {
    const f = law.fit;
    const ciLo = f && isFinite(f.k) && isFinite(f.se) ? +(f.k - 1.96 * f.se).toFixed(4) : '';
    const ciHi = f && isFinite(f.k) && isFinite(f.se) ? +(f.k + 1.96 * f.se).toFixed(4) : '';
    let n = f ? f.n : '';
    let extra = '';
    if (law.id === 'bioconvection') {
      n = lawsDoc.counts?.bioconvection ?? '';
    } else if (law.id === 'predation') {
      n = (law.withPred?.n || 0) + (law.without?.n || 0);
      extra = `withPred=${law.withPred?.transitions ?? 0}/${law.withPred?.n ?? 0} (ext=${law.withPred?.extinct ?? 0}); without=${law.without?.transitions ?? 0}/${law.without?.n ?? 0} (ext=${law.without?.extinct ?? 0})`;
    } else if (law.id === 'redqueen') {
      n = law.transitions ?? '';
      extra = `collapses=${law.collapses ?? 0}; preceded=${law.preceded ?? 0}; gapeRatio=${law.gapeRatio ?? ''}; extinct=${law.extinct ?? 0}`;
    } else if (law.id === 'chimeras') {
      n = (law.clonal?.n || 0) + (law.chimeric?.n || 0);
      extra = `clonal_r=${law.clonal?.rel ?? ''}(n=${law.clonal?.n ?? 0}); chimeric_r=${law.chimeric?.rel ?? ''}(n=${law.chimeric?.n ?? 0})`;
    }
    rows.push(csvRow([
      law.id, law.world, law.verdict, mv, pv, n,
      f ? f.k : '', f ? f.se : '', ciLo, ciHi, f ? f.r2 : '',
      law.threshold ?? '', extra,
    ]));
  }
  return rows.join('\n') + '\n';
}

function summarizeEras(summary, history, fossils, milestones) {
  const map = new Map();
  const ensure = (era) => {
    const k = Number(era);
    if (!Number.isFinite(k) || k < 1) return null;
    if (!map.has(k)) {
      map.set(k, {
        era: k, genStart: Infinity, genEnd: -Infinity, stepStart: Infinity, stepEnd: -Infinity,
        peakInG: 0, peakSize: 0, fossilCount: 0, versions: new Set(),
        status: 'past', endedAt: null,
      });
    }
    return map.get(k);
  };
  for (const r of history || []) {
    const e = ensure(r.era); if (!e) continue;
    if (isFinite(r.g)) { e.genStart = Math.min(e.genStart, r.g); e.genEnd = Math.max(e.genEnd, r.g); }
    if (isFinite(r.s)) { e.stepStart = Math.min(e.stepStart, r.s); e.stepEnd = Math.max(e.stepEnd, r.s); }
    if (isFinite(r.inG)) e.peakInG = Math.max(e.peakInG, r.inG);
    if (isFinite(r.mx)) e.peakSize = Math.max(e.peakSize, r.mx);
    e.versions.add(String(r.modelVersion || '1'));
  }
  for (const f of fossils || []) {
    const e = ensure(f.era); if (!e) continue;
    e.fossilCount++;
    if (isFinite(f.n)) e.peakSize = Math.max(e.peakSize, f.n);
    e.versions.add(String(f.modelVersion || '1'));
  }
  for (const m of milestones || []) {
    const e = ensure(m.era); if (!e) continue;
    if (isFinite(m.gens)) { e.genStart = Math.min(e.genStart, m.gens); e.genEnd = Math.max(e.genEnd, m.gens); }
    e.versions.add(String(m.modelVersion || '1'));
    if (m.key === 'extinction') { e.status = 'extinction'; e.endedAt = m.wall || null; }
  }
  if (summary && summary.era) {
    const cur = ensure(summary.era);
    if (cur) {
      cur.status = 'active';
      if (isFinite(summary.generations)) cur.genEnd = Math.max(cur.genEnd, summary.generations);
      if (summary.modelVersion) cur.versions.add(String(summary.modelVersion));
    }
  }
  const ordered = Array.from(map.values()).sort((a, b) => a.era - b.era);
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i];
    if (e.era === 1) e.genStart = 0;
    else if (i > 0 && isFinite(ordered[i - 1].genEnd)) e.genStart = Math.min(e.genStart, ordered[i - 1].genEnd);
  }
  const changes = (summary && Array.isArray(summary.modelChanges)) ? summary.modelChanges : [];
  for (const ch of changes) {
    if (!isFinite(ch.generations)) continue;
    const owner = ordered.find(e => isFinite(e.genStart) && isFinite(e.genEnd) && ch.generations >= e.genStart && ch.generations <= e.genEnd);
    if (owner) {
      owner.versions.add(ch.from === 'legacy' ? '1' : String(ch.from || '1'));
      if (ch.to) owner.versions.add(String(ch.to));
    }
  }
  return ordered.map(e => ({
    era: e.era,
    genStart: isFinite(e.genStart) ? e.genStart : 0,
    genEnd: isFinite(e.genEnd) ? e.genEnd : 0,
    genSpan: isFinite(e.genStart) && isFinite(e.genEnd) ? Math.max(0, e.genEnd - e.genStart) : 0,
    peakInG: e.peakInG,
    peakSize: e.peakSize,
    fossilCount: e.fossilCount,
    versions: Array.from(e.versions).sort(),
    status: e.status,
    endedAt: e.endedAt,
  }));
}

function filterFossils(fossils, mode = 'auto') {
  const list = Array.isArray(fossils) ? fossils : [];
  if (!list.length) return [];
  if (mode === 'largest') return list.slice().sort((a, b) => (b.n - a.n) || (b.gens - a.gens)).slice(0, 16);
  if (mode === 'latest') return list.slice(-16).reverse();
  if (typeof mode === 'string' && mode.startsWith('era:')) {
    const era = Number(mode.slice(4));
    return list.filter(f => Number(f.era) === era).sort((a, b) => (b.n - a.n) || (b.gens - a.gens)).slice(0, 16);
  }
  // curated default: largest per era, then top 8 overall, then latest 6
  const byEra = new Map();
  for (const f of list) { const b = byEra.get(f.era); if (!b || f.n > b.n) byEra.set(f.era, f); }
  const pick = []; const add = (f) => { if (f && !pick.includes(f)) pick.push(f); };
  Array.from(byEra.values()).forEach(add);
  list.slice().sort((a, b) => b.n - a.n).slice(0, 8).forEach(add);
  list.slice(-6).reverse().forEach(add);
  return pick.slice(0, 16);
}

function nearestHistoryPoint(history, targetGen) {
  if (!history || !history.length) return null;
  let lo = 0, hi = history.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (history[mid].g < targetGen) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(history[lo - 1].g - targetGen) < Math.abs(history[lo].g - targetGen)) return history[lo - 1];
  return history[lo];
}

const HELPERS = { csvCell, historyToCSV, lawsToCSV, summarizeEras, filterFossils, nearestHistoryPoint };
if (typeof module !== 'undefined' && module.exports) module.exports = HELPERS;
if (root) root.GenesisObsHelpers = HELPERS;
if (typeof document === 'undefined') return;

/* ---------------- browser UI ---------------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// where the scheduled runs publish their data (a branch of the GitHub repository); local "data/" is tried first
const SOURCES = [
  (window.GENESIS_DATA || '').replace(/\/?$/, '/'),
  'data/',
  'https://raw.githubusercontent.com/YasirObaid5/genesis-evolution/perpetual-data/',
].filter(s => s && s !== '/');

const L = {
  ar: {
    since: 'يعمل منذ', gens: 'جيل خلوي', bio: 'زمن بيولوجي', era: 'الحقبة', runs: 'جلسات تشغيل', updated: 'آخر تحديث',
    watch: 'شاهد العالم الأبدي الآن', reload: 'تحديث', close: 'إغلاق',
    exp_hist: 'تصدير التاريخ CSV', exp_laws: 'تصدير القوانين CSV', exp_json: 'حزمة البيانات JSON',
    intro: 'هذا هو <b>العالم الأبدي</b>: عمود الماء نفسه، لكنه لا يُعاد من الصفر أبدًا. كل بضع ساعات يستأنف خادم مجاني من حيث توقف، ويشغّله ساعات بيولوجية إضافية، ويغيّر المناخ ببطء (الضوء، العكارة، الغذاء، ضغط الافتراس)، ثم يحفظ الحالة. إن انقرضت الحياة تبدأ <b>حقبة</b> جديدة. وفي الأسفل <b>مرصد القوانين</b>: تجارب تتكرر ببذور عشوائية جديدة في كل تشغيل، وتقارن ما يحدث بما تتنبأ به النظرية.',
    ladder: 'سلّم التعقيد', ladder_s: 'متى وصلت الحياة إلى كل درجة',
    records: 'الأرقام القياسية', nowT: 'الآن',
    eras_title: 'مقارنة الحقب', eras_s: 'ملخص تاريخ كل حقبة وإصدارات النموذج',
    era_col_era: 'الحقبة', era_col_ver: 'الإصدار', era_col_gens: 'الأجيال', era_col_ing: 'أعلى تعدد خلايا', era_col_max: 'أكبر كائن', era_col_fos: 'أحافير', era_col_status: 'الحالة',
    era_active: 'مستمرة الآن', era_extinction: 'انتهت بانقراض', era_past: 'سابقة',
    h_org: 'تعدد الخلايا عبر الزمن', h_org_s: 'المحور الأفقي: أجيال خلوية تراكمية · مرّر المؤشر للتفاصيل',
    h_genes: 'الجينات عبر الزمن', h_arms: 'سباق التسلح الطويل', h_arms_s: 'قطر الكائن مقابل فم المفترس (µm)',
    h_env: 'المناخ', h_env_s: 'التغيّر البطيء الذي يفرضه العالم',
    hover_hint: 'مرّر المؤشر أو المس الرسم لقراءة القيم عند أي جيل',
    mark_era: 'بداية حقبة', mark_model: 'التحول للنموذج',
    fossils: 'سجلّ الأحافير', fossils_s: 'اضغط على أي أحفورة لعرض جيناتها وبنيتها',
    f_auto: 'مختارات', f_largest: 'الأكبر', f_latest: 'الأحدث',
    f_size: 'الحجم', f_era_gen: 'الحقبة والجيل', f_colgen: 'جيل السلالة', f_depth: 'العمق', f_soma: 'خلايا جسدية', f_date: 'التاريخ', f_model: 'الإصدار',
    laws: 'قوانين التطور: النظرية مقابل التجربة', mslog: 'سجلّ المحطات',
    foot: 'كل الأرقام هنا من محاكاة. القوانين التي «تُدعَم» هنا مدعومة داخل هذا النموذج، وهذا اختبار لاتساق النموذج مع النظرية، لا برهان على الطبيعة.',
    r_maxSize: 'أكبر كائن', r_maxInGroups: 'أعلى نسبة خلايا داخل كائنات', r_maxSoma: 'أعلى نسبة خلايا جسدية', r_maxGape: 'أوسع فم مفترس', r_maxColonyGen: 'أطول سلالة كائنات', r_maxBuoy: 'أعلى طفو',
    n_cells: 'الخلايا', n_inG: 'داخل كائنات', n_size: 'متوسط الحجم', n_pred: 'المفترسات', n_gape: 'فم المفترس', n_env: 'المناخ',
    cells: 'خلية', gen: 'جيل', µm: 'µm', years: 'سنة', days: 'يوم', hours: 'ساعة', ago: 'منذ', min: 'دقيقة',
    l_inG: 'داخل كائنات', l_ms: 'متوسط الحجم', l_mx: 'أكبر كائن', l_diam: 'قطر الكائن', l_gape: 'فم المفترس', l_L: 'الضوء', l_N: 'الغذاء', l_P: 'مفترسات/100', l_S: 'غذاء من الرواسب',
    g_adh: 'الالتصاق', g_soma: 'التخصص الجسدي', g_swim: 'قوة السوط', g_bond: 'متانة الرابطة', g_buoy: 'الطفو',
    v_supported: 'مدعوم', v_deviates: 'ينحرف', v_pending: 'يجمع الأدلة', 'v_not general': 'ليس عامًا', 'v_same direction, different scale': 'الاتجاه صحيح والمقدار مختلف',
    n_exp: 'تجربة', fitk: 'الميل', r2: 'R²', ci95: 'ثقة 95%', threshold: 'العتبة', withP: 'مع مفترسات', withoutP: 'بلا مفترسات', transitions: 'انتقالات', collapses: 'انهيارات',
    clonal: 'نسيلية', chimeric: 'خيمرية', rel: 'الارتباط r',
    extinct_runs: 'انتهت بالانقراض', all_runs: 'نسبة الوصول خلال التجربة؛ المقام يشمل كل التجارب، حتى المنقرضة.',
    preceded: 'انهيارات سبقها تجاوز للحجم', crossing_note: 'تجاوز مرصود بعد الانتقال وقبل الانهيار، بقياس كل 500 خطوة. النسبة gape / ⌀ تقارن الفم بقطر الكائنات في العينة السابقة للانهيار؛ لا تحدد سبب الانهيار.',
    rq_ex: 'مسار مثال', rq_cross: 'عبور الفم',
    historical: 'بيانات تاريخية', historical_note: 'هذه النتائج تخص نموذجًا أو بروتوكولًا سابقًا. حُجبت أحكام الدعم حتى تتوفر تجارب بالإصدار الحالي؛ السجل الأصلي محفوظ.',
    archived: 'تجربة تاريخية محفوظة ومستبعدة من هذه الحسابات', current_evidence: 'تجارب الإصدار الحالي', evidence_version: 'إصدار النموذج / البروتوكول',
    w_herd: 'القطيع', w_column: 'عمود الماء', w_origins: 'الأصول',
    nodata: 'لا توجد بيانات بعد. ستظهر هنا بعد أول تشغيل مجدول على GitHub.', loaded: 'المصدر',
    ladder_ceiling: 'سقف هذا النموذج', ceiling_note: 'يحتاج قوانين أو جينات غير موجودة في هذا العالم',
    rung_single: 'خلايا منفردة تسبح بأسواطها', rung_ms_plumes: 'الحمل الحيوي: أعمدة من صنع الخلايا', rung_ms_first8: 'أول كائن من 8 خلايا', rung_ms_half: 'نصف الحياة داخل كائنات',
    rung_ms_32: 'كائن من 32 خلية', rung_ms_soma: 'تقسيم العمل: خلايا جسدية عقيمة', rung_ms_float: 'الطفو بدل السباحة', rung_ms_majority: 'اكتمال الانتقال: 90% داخل كائنات', rung_ms_gape: 'سباق تسلح: أفواه بقطر 30 µm',
    rung_types: 'أكثر من نوعين من الخلايا', rung_dev: 'تطوّر جنيني ومحاور جسم', rung_nerve: 'خلايا عصبية وسلوك', rung_brain: 'دماغ وتعلّم', rung_human: 'شيء شبيه بالإنسان 🙂',
    ms_extinction: 'انقراض، وبداية حقبة جديدة',
  },
  en: {
    since: 'running since', gens: 'cell generations', bio: 'biological time', era: 'era', runs: 'runs', updated: 'last update',
    watch: 'Watch the perpetual world now', reload: 'Refresh', close: 'Close',
    exp_hist: 'Export history CSV', exp_laws: 'Export laws CSV', exp_json: 'Data bundle JSON',
    intro: 'This is the <b>perpetual world</b>: the same water column, but it is never restarted. Every few hours a free server resumes it where it stopped, runs more biological hours, nudges the climate (light, turbidity, nutrient, predation pressure), and saves it again. If life goes extinct a new <b>era</b> begins. Below is the <b>laws observatory</b>: experiments repeated with fresh random seeds on every run, compared with what theory predicts.',
    ladder: 'Ladder of complexity', ladder_s: 'when life reached each rung',
    records: 'Records', nowT: 'Right now',
    eras_title: 'Era comparison', eras_s: 'Summary of each era and model versions spanned',
    era_col_era: 'Era', era_col_ver: 'Model', era_col_gens: 'Generations', era_col_ing: 'Peak multicellularity', era_col_max: 'Largest organism', era_col_fos: 'Fossils', era_col_status: 'Status',
    era_active: 'Ongoing', era_extinction: 'Ended in extinction', era_past: 'Past',
    h_org: 'Multicellularity over time', h_org_s: 'x axis: cumulative cell generations · hover to inspect',
    h_genes: 'Genes over time', h_arms: 'The long arms race', h_arms_s: 'Organism diameter vs predator gape (µm)',
    h_env: 'Climate', h_env_s: 'the slow change the world imposes',
    hover_hint: 'Hover or touch a chart to inspect exact values at any generation',
    mark_era: 'Era boundary', mark_model: 'Model switch',
    fossils: 'Fossil record', fossils_s: 'Click any fossil to inspect its morphology and genes',
    f_auto: 'Curated', f_largest: 'Largest', f_latest: 'Latest',
    f_size: 'Size', f_era_gen: 'Era & generation', f_colgen: 'Lineage gen', f_depth: 'Depth', f_soma: 'Somatic cells', f_date: 'Recorded', f_model: 'Model',
    laws: 'Laws of evolution: theory vs experiment', mslog: 'Milestone log',
    foot: 'Everything here comes from simulation. A law marked “supported” is supported inside this model: a test of the model’s consistency with theory, not proof about nature.',
    r_maxSize: 'Largest organism', r_maxInGroups: 'Highest share of cells in organisms', r_maxSoma: 'Highest share of somatic cells', r_maxGape: 'Widest predator mouth', r_maxColonyGen: 'Longest organism lineage', r_maxBuoy: 'Highest buoyancy',
    n_cells: 'Cells', n_inG: 'In organisms', n_size: 'Mean size', n_pred: 'Predators', n_gape: 'Predator gape', n_env: 'Climate',
    cells: 'cells', gen: 'gen', µm: 'µm', years: 'years', days: 'days', hours: 'hours', ago: 'ago', min: 'min',
    l_inG: 'In organisms', l_ms: 'Mean size', l_mx: 'Largest', l_diam: 'Organism diameter', l_gape: 'Predator gape', l_L: 'Light', l_N: 'Nutrient', l_P: 'Predators/100', l_S: 'Food from sediment',
    g_adh: 'Adhesion', g_soma: 'Somatic fate', g_swim: 'Flagellar force', g_bond: 'Bond strength', g_buoy: 'Buoyancy',
    v_supported: 'Supported', v_deviates: 'Deviates', v_pending: 'Gathering evidence', 'v_not general': 'Not general', 'v_same direction, different scale': 'Right direction, different scale',
    n_exp: 'experiments', fitk: 'slope', r2: 'R²', ci95: '95% CI', threshold: 'threshold', withP: 'with predators', withoutP: 'without predators', transitions: 'transitions', collapses: 'collapses',
    clonal: 'clonal', chimeric: 'chimeric', rel: 'relatedness r',
    extinct_runs: 'ended in extinction', all_runs: 'Share reaching the transition during a run; the denominator includes every run, including extinctions.',
    preceded: 'collapses preceded by a crossing', crossing_note: 'A crossing observed after transition and before collapse, sampled every 500 steps. gape / ⌀ compares gape with organism diameter in the sample before collapse; it does not identify the cause.',
    rq_ex: 'Example run', rq_cross: 'Gape crossing',
    historical: 'Historical evidence', historical_note: 'These results belong to an earlier model or protocol. Support verdicts are hidden until current-version experiments are available; original evidence is preserved.',
    archived: 'historical runs retained and excluded from these calculations', current_evidence: 'current-version runs', evidence_version: 'model / protocol version',
    w_herd: 'Herd', w_column: 'Water column', w_origins: 'Origins',
    nodata: 'No data yet. It will appear after the first scheduled run on GitHub.', loaded: 'source',
    ladder_ceiling: 'This model’s ceiling', ceiling_note: 'needs laws or genes that do not exist in this world',
    rung_single: 'Single cells swimming with flagella', rung_ms_plumes: 'Bioconvection: plumes made by cells', rung_ms_first8: 'The first 8-cell organism', rung_ms_half: 'Half of life inside organisms',
    rung_ms_32: 'A 32-cell organism', rung_ms_soma: 'Division of labour: sterile soma', rung_ms_float: 'Floating instead of swimming', rung_ms_majority: 'Transition complete: 90% in organisms', rung_ms_gape: 'Arms race: 30 µm mouths',
    rung_types: 'More than two cell types', rung_dev: 'Embryonic development and body axes', rung_nerve: 'Nerve cells and behaviour', rung_brain: 'A brain that learns', rung_human: 'Something human-like 🙂',
    ms_extinction: 'Extinction, and a new era begins',
  },
};
const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ar');
const t = (k) => (L[lang()][k] !== undefined ? L[lang()][k] : k);

const LAW_EXTRA = {
  breeder: { ar: 'نسبة الاستجابة المحققة إلى المتوقعة عبر التجارب', en: 'realized vs predicted response across runs' },
  genomic: { ar: 'الانتخاب الجينومي: المحقق مقابل h²S', en: 'genomic selection: realized vs h²S' },
  heritability: { ar: 'كل نقطة صفة في تجربة', en: 'each point is one trait in one run' },
  inbreeding: { ar: 'كل نقطة تجربة بحجم بنك مختلف', en: 'each point is a run with a different bank size' },
  bioconvection: { ar: 'متوسط سرعة الماء حسب التركيز', en: 'mean flow speed by concentration' },
};

let D = { summary: null, history: [], fossils: [], milestones: [], laws: null, source: null };
let hoverPoint = null;
let fossilMode = 'auto';
let selectedFossil = null;
let rqExampleIdx = 0;
let fossilRiseNext = true;    // next fossil render is a new selection: let the tiles rise in
let ladderRisen = false;      // the ladder climbs once, the first time real milestones arrive

/* ---------------- motion ----------------
   The observatory is a record of time, so its drawings replay that time once when they first
   come into view: the perpetual-world curves trace forward through the generations, law evidence
   accumulates point by point before the fit appears, a Red Queen run plays out to its crossing,
   and fossil colonies turn slowly like specimens under a microscope. Every animation ends on the
   exact drawing a static render gives. prefers-reduced-motion skips straight to that drawing. */
const RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const calm = () => !!(RM && RM.matches);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const progress = new Map();   // key → 0..1; absent means "not shown yet"
const tokens = new Map();     // key → id of the run allowed to write progress
function prog(key) { return calm() ? 1 : (progress.has(key) ? progress.get(key) : 0); }
function stop(key) { tokens.set(key, (tokens.get(key) || 0) + 1); progress.set(key, 1); }
function play(key, dur, draw, { restart = false } = {}) {
  if (calm()) { progress.set(key, 1); draw(); return; }
  const busy = progress.has(key) && progress.get(key) < 1;
  if (!restart && (busy || progress.get(key) === 1)) { draw(); return; }
  const tok = (tokens.get(key) || 0) + 1; tokens.set(key, tok);
  progress.set(key, 0);
  const t0 = performance.now();
  const tick = (now) => {
    if (tokens.get(key) !== tok) return;
    const x = Math.min(1, (now - t0) / dur);
    progress.set(key, easeOut(x)); draw();
    if (x < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
// run a callback the first time an element is actually on screen (a hidden world tab is not)
const seenFns = new WeakMap();
const seenIO = ('IntersectionObserver' in window) ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seenIO.unobserve(e.target);
    const fn = seenFns.get(e.target); seenFns.delete(e.target);
    if (fn) fn();
  }
}, { threshold: 0.3 }) : null;
const armed = new Map();      // key → element waiting to be seen
function arm(key, el, dur, draw) {
  if (!el || progress.has(key)) return;
  const prev = armed.get(key);
  if (prev === el) return;
  if (prev && seenIO) { seenIO.unobserve(prev); seenFns.delete(prev); }
  armed.set(key, el);
  const go = () => { armed.delete(key); play(key, dur, draw); };
  if (!seenIO || calm()) { go(); return; }
  seenFns.set(el, go); seenIO.observe(el);
}
// numbers that move from their previous value to the new one (from zero on first view)
function countTo(el, to, fmt) {
  if (!el) return;
  const prev = Number(el.dataset.v);
  const key = 'count:' + el.id;
  // no data yet: cancel any count but leave the key unplayed, so the first real value still counts up
  if (!isFinite(to)) { tokens.set(key, (tokens.get(key) || 0) + 1); progress.delete(key); delete el.dataset.v; el.textContent = '—'; return; }
  el.dataset.v = to;
  const from = isFinite(prev) ? prev : 0;
  const draw = () => { el.textContent = fmt(from + (to - from) * prog(key)); };
  if (calm() || (isFinite(prev) && prev === to)) { stop(key); el.textContent = fmt(to); return; }
  if (!isFinite(prev)) { draw(); arm(key, el, 1300, draw); } else play(key, 1300, draw, { restart: true });
}
// panels settle in as they enter view
const panelIO = (seenIO && !calm()) ? new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('seen'); panelIO.unobserve(e.target); }
}, { threshold: 0.06 }) : null;
if (panelIO) {
  $('#world-obs').classList.add('obs-motion');
  $$('#world-obs .obs-grid > .panel').forEach(p => panelIO.observe(p));
}

async function fetchJSON(base, f) { const r = await fetch(base + f, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); }
async function load() {
  for (const base of SOURCES) {
    try {
      const summary = await fetchJSON(base, 'summary.json');
      const [history, fossils, milestones, laws] = await Promise.all(['history.json', 'fossils.json', 'milestones.json', 'laws.json'].map(f => fetchJSON(base, f).catch(() => null)));
      D = { summary, history: history || [], fossils: fossils || [], milestones: milestones || [], laws, source: base };
      hoverPoint = null;
      render(); return;
    } catch (e) { /* try next source */ }
  }
  D = { summary: null, history: [], fossils: [], milestones: [], laws: null, source: null };
  hoverPoint = null;
  render();
}
async function watch() {
  if (!D.source) return;
  try {
    const r = await fetch(D.source + 'state.json.gz', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    let text;
    if (typeof DecompressionStream !== 'undefined') text = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
    else throw new Error('no gzip');
    const st = JSON.parse(text);
    if (window.__column && window.__column.load) {
      window.__column.load(st);
      document.querySelector('#worlds button[data-world="column"]').click();
    }
  } catch (e) { $('#bSource').textContent = (lang() === 'ar' ? 'تعذّر تحميل الحالة: ' : 'Could not load the state: ') + e.message; }
}

function downloadBlob(name, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- formatting ---------------- */
function ago(iso) {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' ' + t('min');
  if (s < 86400 * 2) return Math.round(s / 3600) + ' ' + t('hours');
  return Math.round(s / 86400) + ' ' + t('days');
}
function bioTime(h) { return h > 24 * 365 * 2 ? (h / 24 / 365).toFixed(1) + ' ' + t('years') : h > 72 ? Math.round(h / 24) + ' ' + t('days') : Math.round(h) + ' ' + t('hours'); }
function fmtNum(v, dec = 1) { return isFinite(v) ? Number(v).toLocaleString('en', { maximumFractionDigits: dec }) : '—'; }

/* ---------------- charts ---------------- */
const CHART_PAD = { l: 38, r: 10, t: 12, b: 18 };
function fit(c) {
  const r = c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0); return { ctx, w: r.width, h: r.height };
}
function chart(c, series, { ymin, ymax, fmt = (v) => v, ticks }, p = 1) {
  const { ctx, w, h } = fit(c); ctx.clearRect(0, 0, w, h);
  const H = D.history, pad = CHART_PAD;
  if (H.length < 2) { ctx.fillStyle = css('--sand-3'); ctx.font = '12px ' + css('--body'); ctx.textAlign = 'center'; ctx.fillText(t('nodata'), w / 2, h / 2); return; }
  const xmin = H[0].g, xmax = H[H.length - 1].g || 1;
  // while replaying, history is drawn only up to the generation the sweep has reached
  const xcut = p >= 1 ? Infinity : xmin + p * (xmax - xmin);
  const X = (v) => pad.l + (v - xmin) / (xmax - xmin || 1) * (w - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - ymin) / (ymax - ymin)) * (h - pad.t - pad.b);
  ctx.direction = 'ltr'; ctx.font = '10px ' + css('--mono'); ctx.strokeStyle = css('--line'); ctx.fillStyle = css('--sand-3'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const v of ticks) { const y = Y(v); ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(fmt(v), pad.l - 4, y); }
  // x ticks in generations
  const span = xmax - xmin, step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find(s => span / s <= 6) || 200000;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let v = Math.ceil(xmin / step) * step; v <= xmax; v += step) ctx.fillText(v >= 1000 ? (v / 1000) + 'k' : v, X(v), h - pad.b + 4);
  // era boundaries
  ctx.strokeStyle = css('--heat'); ctx.setLineDash([3, 3]);
  for (let i = 1; i < H.length; i++) if (H[i].era !== H[i - 1].era && H[i].g <= xcut) {
    const x = X(H[i].g);
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
    ctx.fillStyle = css('--heat'); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('E' + H[i].era, Math.min(w - pad.r - 18, x + 3), pad.t);
  }
  // model version boundaries
  const changes = (D.summary && Array.isArray(D.summary.modelChanges)) ? D.summary.modelChanges : [];
  ctx.strokeStyle = css('--saffron'); ctx.setLineDash([5, 3]);
  for (const ch of changes) {
    if (!isFinite(ch.generations) || ch.generations < xmin || ch.generations > xmax || ch.generations > xcut) continue;
    const x = X(ch.generations);
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
    ctx.fillStyle = css('--saffron'); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('M' + (ch.to || '2'), Math.min(w - pad.r - 18, x + 3), pad.t + 11);
  }
  ctx.setLineDash([]);
  for (const s of series) {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.7; ctx.globalAlpha = s.alpha || 1;
    ctx.beginPath(); let st = false, lastX = X(xmin), tip = null;
    for (const r of H) { if (r.g > xcut) break; const v = s.f(r); if (v === null || !isFinite(v)) { st = false; continue; } const x = X(r.g), y = Y(Math.min(ymax, Math.max(ymin, v))); st ? ctx.lineTo(x, y) : ctx.moveTo(x, y); st = true; lastX = x; tip = [x, y]; }
    ctx.stroke(); ctx.globalAlpha = 1;
    if (s.fill) { ctx.lineTo(lastX, Y(ymin)); ctx.lineTo(X(H[0].g), Y(ymin)); ctx.closePath(); ctx.fillStyle = s.color; ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = 1; }
    if (p < 1 && tip && !s.alpha) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(tip[0], tip[1], 2.6, 0, 6.2832); ctx.fill(); }
  }
  if (p < 1) {
    const sx = X(Math.min(xcut, xmax));
    ctx.strokeStyle = 'rgba(235,223,196,0.22)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sx, pad.t); ctx.lineTo(sx, h - pad.b); ctx.stroke();
  }
  // interactive hover crosshair
  if (hoverPoint && isFinite(hoverPoint.g)) {
    const hx = X(hoverPoint.g);
    ctx.strokeStyle = 'rgba(235,223,196,0.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, h - pad.b); ctx.stroke();
    for (const s of series) {
      const v = s.f(hoverPoint);
      if (v === null || !isFinite(v)) continue;
      const hy = Y(Math.min(ymax, Math.max(ymin, v)));
      ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(hx, hy, 3.2, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#0c1316'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
}
const diam = (n) => 10 * Math.pow(Math.max(1, n), 0.45);
const GC = ['#7ad8ff', '#ffb86b', '#a6e3a1', '#c59cff', '#f0c04a'];
const GENE_SCALE = [1, 0.9, 1.5, 8, 1];
const GENE_KEYS = ['g_adh', 'g_soma', 'g_swim', 'g_bond', 'g_buoy'];

function updateReadouts() {
  const r = hoverPoint;
  if (!r) {
    const hint = D.history.length >= 2 ? t('hover_hint') : '';
    ['#bOrgRead', '#bGenesRead', '#bArmsRead', '#bEnvRead'].forEach(id => { const el = $(id); if (el) el.textContent = hint; });
    return;
  }
  const head = `${t('era')} <bdi dir="ltr" class="mono">${r.era}</bdi> · ${t('gen')} <bdi dir="ltr" class="mono">${fmtNum(r.g, 0)}</bdi> · <bdi dir="ltr" class="mono">M${esc(r.modelVersion || '1')}</bdi>`;
  $('#bOrgRead').innerHTML = `${head} — ${t('l_inG')} <bdi dir="ltr" class="mono">${Math.round((r.inG || 0) * 100)}%</bdi> · ${t('l_ms')} <bdi dir="ltr" class="mono">${fmtNum(r.ms, 2)}</bdi> · ${t('l_mx')} <bdi dir="ltr" class="mono">${r.mx}</bdi> · ${t('n_cells')} <bdi dir="ltr" class="mono">${r.n}</bdi>`;
  const mg = r.mg || [];
  $('#bGenesRead').innerHTML = `${head} — ` + GENE_KEYS.map((k, i) => `${t(k)} <bdi dir="ltr" class="mono">${fmtNum(mg[i], 2)}</bdi>`).join(' · ');
  $('#bArmsRead').innerHTML = `${head} — ${t('l_diam')} <bdi dir="ltr" class="mono">${fmtNum(diam(r.ms), 1)} µm</bdi> · ${t('l_gape')} <bdi dir="ltr" class="mono">${r.preds ? fmtNum(r.gape, 1) + ' µm' : '—'}</bdi> · ${t('n_pred')} <bdi dir="ltr" class="mono">${r.preds ?? 0}</bdi>`;
  const env = r.env || {};
  $('#bEnvRead').innerHTML = `${head} — ${t('l_L')} <bdi dir="ltr" class="mono">${fmtNum(env.L, 2)}</bdi> · ${t('l_N')} <bdi dir="ltr" class="mono">${fmtNum(env.N, 2)}</bdi> · ${t('l_P')} <bdi dir="ltr" class="mono">${fmtNum(env.P, 2)}</bdi>${env.S ? ` · ${t('l_S')}` : ''}`;
}

const CHART_IDS = ['bOrg', 'bGenesC', 'bArms', 'bEnv'];
function drawChart(id) {
  const c = $('#' + id), p = prog('chart:' + id);
  if (!c) return;
  if (id === 'bOrg') {
    let mx = 4; for (const r of D.history) mx = Math.max(mx, r.mx);
    chart(c, [
      { f: r => r.inG * Math.log2(mx + 1), color: '#86c95e', width: 2.2, fill: true },
      { f: r => Math.log2(r.ms + 1), color: '#f0c04a', width: 1.6 },
      { f: r => Math.log2(r.mx + 1), color: '#f0c04a', width: 1, alpha: 0.45 },
    ], { ymin: 0, ymax: Math.log2(mx + 1), ticks: [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(v => v <= Math.log2(mx + 1)), fmt: v => Math.round(2 ** v - 1) }, p);
  } else if (id === 'bGenesC') {
    chart(c, [0, 1, 2, 3, 4].map(k => ({ f: r => r.mg[k] / GENE_SCALE[k], color: GC[k], width: k === 0 ? 2.2 : 1.5 })), { ymin: 0, ymax: 1, ticks: [0, 0.5, 1], fmt: v => v.toFixed(1) }, p);
  } else if (id === 'bArms') {
    let am = 20; for (const r of D.history) am = Math.max(am, r.gape || 0, diam(r.mx) * 0.7);
    chart(c, [
      { f: r => diam(r.ms), color: '#86c95e', width: 2 },
      { f: r => (r.preds ? r.gape : null), color: '#ff7aa8', width: 2 },
    ], { ymin: 0, ymax: Math.ceil(am / 10) * 10, ticks: [0, Math.ceil(am / 20) * 10, Math.ceil(am / 10) * 10], fmt: v => v }, p);
  } else if (id === 'bEnv') {
    chart(c, [
      { f: r => r.env && r.env.L, color: '#f0c04a', width: 1.8 },
      { f: r => r.env && r.env.N, color: '#7ad8ff', width: 1.8 },
      { f: r => r.env && r.env.P / 5, color: '#ff7aa8', width: 1.4 },
      { f: r => r.env && r.env.S * 1.5, color: '#9a7a52', width: 1, alpha: 0.7 },
    ], { ymin: 0, ymax: 1.6, ticks: [0, 0.5, 1, 1.5], fmt: v => v.toFixed(1) }, p);
  }
}
function drawCharts() {
  CHART_IDS.forEach(drawChart);
  if (D.history.length >= 2) CHART_IDS.forEach((id, i) => arm('chart:' + id, $('#' + id), 1900 + i * 150, () => drawChart(id)));
  const hasChanges = D.summary && Array.isArray(D.summary.modelChanges) && D.summary.modelChanges.length > 0;
  const markLeg = `<span><i style="background:var(--heat)"></i> ${t('mark_era')}</span>` + (hasChanges ? `<span><i style="background:var(--saffron)"></i> ${t('mark_model')}</span>` : '');
  $('#bOrgLeg').innerHTML = `<span><i style="background:#86c95e"></i> ${t('l_inG')}</span><span><i style="background:#f0c04a"></i> ${t('l_ms')}</span><span><i style="background:#f0c04a;opacity:.45"></i> ${t('l_mx')}</span>${markLeg}`;
  $('#bGenesLeg').innerHTML = GENE_KEYS.map((k, i) => `<span><i style="background:${GC[i]}"></i> ${t(k)}</span>`).join('');
  $('#bArmsLeg').innerHTML = `<span><i style="background:#86c95e"></i> ${t('l_diam')}</span><span><i style="background:#ff7aa8"></i> ${t('l_gape')}</span>`;
  $('#bEnvLeg').innerHTML = `<span><i style="background:#f0c04a"></i> ${t('l_L')}</span><span><i style="background:#7ad8ff"></i> ${t('l_N')}</span><span><i style="background:#ff7aa8"></i> ${t('l_P')} ÷5</span><span><i style="background:#9a7a52"></i> ${t('l_S')}</span>`;
  updateReadouts();
}

function bindChartHover(id) {
  const cv = $(id);
  if (!cv) return;
  const pickAt = (clientX) => {
    const H = D.history; if (H.length < 2) return;
    const rect = cv.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left - CHART_PAD.l) / Math.max(1, rect.width - CHART_PAD.l - CHART_PAD.r)));
    const xmin = H[0].g, xmax = H[H.length - 1].g || 1;
    const pt = nearestHistoryPoint(H, xmin + frac * (xmax - xmin));
    if (pt !== hoverPoint) { hoverPoint = pt; drawCharts(); }
  };
  cv.addEventListener('pointermove', (e) => pickAt(e.clientX));
  cv.addEventListener('pointerdown', (e) => pickAt(e.clientX));
  cv.addEventListener('pointerleave', () => { if (hoverPoint) { hoverPoint = null; drawCharts(); } });
}

/* ---------------- eras comparison ---------------- */
function renderEras() {
  const box = $('#bEras');
  if (!box) return;
  const eras = summarizeEras(D.summary, D.history, D.fossils, D.milestones);
  if (!eras.length) { box.innerHTML = `<p class="insp-empty">${t('nodata')}</p>`; return; }
  const statusLbl = (s) => s === 'active' ? `<span class="pill good">${t('era_active')}</span>` : s === 'extinction' ? `<span class="pill bad">${t('era_extinction')}</span>` : `<span class="pill wait">${t('era_past')}</span>`;
  box.innerHTML = `<table class="obs-table"><thead><tr><th>${t('era_col_era')}</th><th>${t('era_col_ver')}</th><th>${t('era_col_gens')}</th><th>${t('era_col_ing')}</th><th>${t('era_col_max')}</th><th>${t('era_col_fos')}</th><th>${t('era_col_status')}</th></tr></thead><tbody>` +
    eras.map(e => `<tr><td class="mono">${e.era}</td><td class="mono">${esc(e.versions.map(v => 'M' + v).join(' → '))}</td><td class="mono"><bdi dir="ltr">${fmtNum(e.genSpan, 0)}</bdi></td><td class="mono"><bdi dir="ltr">${Math.round(e.peakInG * 100)}%</bdi></td><td class="mono"><bdi dir="ltr">${e.peakSize} ${t('cells')}</bdi></td><td class="mono">${e.fossilCount}</td><td>${statusLbl(e.status)}</td></tr>`).join('') +
    '</tbody></table>';
}

/* ---------------- fossils ---------------- */
// Each specimen turns at its own slow rate (a colony this size rolls as it swims); the rotation is
// presentation only, the shape and bonds are exactly as recorded.
function fossilSpin(f, seconds) {
  let hsh = 2166136261;
  for (const ch of `${f.id}|${f.wall}|${f.n}`) hsh = Math.imul(hsh ^ ch.charCodeAt(0), 16777619);
  hsh >>>= 0;
  const phase = (hsh % 6283) / 1000;
  if (calm()) return phase;
  const dir = (hsh & 1) ? 1 : -1, rate = 0.09 + ((hsh >>> 3) % 7) * 0.018;   // rad/s → one turn per 35–70 s
  return phase + dir * rate * seconds;
}
// grow < 1 shows only the first cells of the bond tree (every recorded cell bonds to an earlier one)
function drawFossil(cv, f, angle = 0, grow = 1) {
  const { ctx, w, h } = fit(cv);
  ctx.fillStyle = '#041016'; ctx.fillRect(0, 0, w, h);
  let mr = 10; for (const [x, z] of f.cells) mr = Math.max(mr, Math.hypot(x, z) + 8);
  const s = Math.min(w, h) / (2 * mr) * 0.9, ox = w / 2, oy = h / 2;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const P = (c) => [ox + (c[0] * ca - c[1] * sa) * s, oy + (c[0] * sa + c[1] * ca) * s];
  const shown = grow >= 1 ? f.cells.length : Math.max(1, Math.ceil(grow * f.cells.length));
  ctx.strokeStyle = 'rgba(225,245,230,0.55)'; ctx.lineWidth = Math.max(0.8, s * 0.6); ctx.beginPath();
  for (const [i, j] of f.bonds || []) { if (i >= shown || j >= shown) continue; const a = f.cells[i], b = f.cells[j]; if (!a || !b) continue; const [ax, ay] = P(a), [bx, by] = P(b); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); }
  ctx.stroke();
  const cr = Math.max(1.5, 5 * s * 0.95);
  for (let k = 0; k < shown; k++) {
    const c = f.cells[k], [x, y] = P(c);
    // the newest cell of a growing specimen swells into place
    const r = (grow < 1 && k === shown - 1) ? cr * (0.45 + 0.55 * ((grow * f.cells.length) % 1 || 1)) : cr;
    ctx.fillStyle = c[2] ? '#ffc06e' : `hsl(${f.hue},70%,62%)`; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  }
}
// one animation loop for every specimen currently on screen
const liveFossils = new Set();
let fossilLoopOn = false, fossilLast = 0;
const fossilIO = ('IntersectionObserver' in window) ? new IntersectionObserver((entries) => {
  for (const e of entries) e.isIntersecting ? liveFossils.add(e.target) : liveFossils.delete(e.target);
  startFossilLoop();
}, { rootMargin: '60px' }) : null;
function fossilFrame(now) {
  if (calm() || document.hidden || document.body.dataset.world !== 'obs' || !liveFossils.size) { fossilLoopOn = false; return; }
  if (now - fossilLast >= 33) {
    fossilLast = now;
    for (const cv of liveFossils) {
      if (!cv.isConnected) { liveFossils.delete(cv); fossilIO.unobserve(cv); continue; }
      if (cv._fossil) drawFossil(cv, cv._fossil, fossilSpin(cv._fossil, now / 1000), cv.id === 'bFossilBig' ? prog('fossil') : 1);
    }
  }
  requestAnimationFrame(fossilFrame);
}
function startFossilLoop() { if (!fossilLoopOn && !calm() && fossilIO) { fossilLoopOn = true; requestAnimationFrame(fossilFrame); } }
function showFossil(cv, f) {
  cv._fossil = f;
  drawFossil(cv, f, fossilSpin(f, performance.now() / 1000), cv.id === 'bFossilBig' ? prog('fossil') : 1);
  if (fossilIO) fossilIO.observe(cv);
}
document.addEventListener('visibilitychange', startFossilLoop);

function renderFossilDetail() {
  const card = $('#bFossilCard');
  if (!card) return;
  if (!selectedFossil) { card.hidden = true; return; }
  const f = selectedFossil;
  card.hidden = false;
  $('#bFossilTitle').innerHTML = `<bdi dir="ltr" class="mono">${f.n} ${t('cells')}</bdi> · ${t('era')} ${f.era}`;
  const mv = f.modelVersion ? 'M' + esc(f.modelVersion) : 'M1';
  $('#bFossilKv').innerHTML = `
    <dt>${t('f_size')}</dt><dd>${f.n} ${t('cells')}</dd>
    <dt>${t('f_era_gen')}</dt><dd>${t('era')} ${f.era} · ${t('gen')} ${fmtNum(f.gens, 0)}</dd>
    <dt>${t('f_colgen')}</dt><dd>${fmtNum(f.gen, 0)}</dd>
    <dt>${t('f_depth')}</dt><dd>${fmtNum(f.depth, 0)} µm</dd>
    <dt>${t('f_soma')}</dt><dd>${Math.round((f.soma || 0) * 100)}%</dd>
    <dt>${t('f_date')}</dt><dd>${f.wall ? new Date(f.wall).toLocaleDateString(lang() === 'ar' ? 'ar' : 'en') : '—'}</dd>
    <dt>${t('f_model')}</dt><dd>${mv}</dd>`;
  const g = Array.isArray(f.genes) ? f.genes : [];
  $('#bFossilGenes').innerHTML = GENE_KEYS.map((k, i) => {
    const val = isFinite(g[i]) ? g[i] : 0;
    const pct = Math.min(100, Math.max(0, Math.round(val / GENE_SCALE[i] * 100)));
    return `<div class="gene"><span>${t(k)}</span><i><b style="width:${pct}%;background:${GC[i]}"></b></i><em class="mono">${val.toFixed(2)}</em></div>`;
  }).join('');
  showFossil($('#bFossilBig'), f);
}

function renderFossils() {
  const box = $('#bFossils'), fbar = $('#bFossilFilter');
  if (!D.fossils.length) {
    box.innerHTML = `<p class="insp-empty">${t('nodata')}</p>`;
    if (fbar) fbar.innerHTML = '';
    selectedFossil = null; renderFossilDetail();
    return;
  }
  // build filter bar
  if (fbar) {
    const eraNums = Array.from(new Set(D.fossils.map(f => Number(f.era)).filter(Number.isFinite))).sort((a, b) => a - b);
    const opts = [
      { id: 'auto', label: t('f_auto') },
      { id: 'largest', label: t('f_largest') },
      { id: 'latest', label: t('f_latest') },
      ...eraNums.map(e => ({ id: 'era:' + e, label: `${t('era')} ${e}` })),
    ];
    if (!opts.some(o => o.id === fossilMode)) fossilMode = 'auto';
    fbar.innerHTML = opts.map(o => `<button type="button" data-fm="${o.id}" class="${o.id === fossilMode ? 'on' : ''}">${esc(o.label)}</button>`).join('');
  }
  const show = filterFossils(D.fossils, fossilMode);
  // tiles rise in only when the selection is new (first data, or a filter change), not on every redraw
  const rise = fossilRiseNext && !calm();
  fossilRiseNext = false;
  box.innerHTML = show.map((f, i) => {
    const active = selectedFossil === f ? ' on' : '';
    const mv = f.modelVersion ? `M${esc(f.modelVersion)}` : 'M1';
    return `<button type="button" class="fossil${active}${rise ? ' rise' : ''}" style="--i:${Math.min(i, 16)}" data-fi="${i}"><canvas data-f="${i}"></canvas><span class="fossil-cap"><b class="mono">${f.n} ${t('cells')}</b><span>${t('era')} ${f.era} · ${t('gen')} ${Math.round(f.gens)} · ${mv}</span><span>${new Date(f.wall).toLocaleDateString(lang() === 'ar' ? 'ar' : 'en')}</span></span></button>`;
  }).join('');
  box.querySelectorAll('canvas').forEach(cv => showFossil(cv, show[+cv.dataset.f]));
  box.querySelectorAll('button.fossil').forEach(btn => {
    btn.onclick = () => {
      const f = show[+btn.dataset.fi];
      selectedFossil = (selectedFossil === f) ? null : f;
      box.querySelectorAll('button.fossil').forEach(b => b.classList.toggle('on', show[+b.dataset.fi] === selectedFossil));
      // the opened specimen assembles along its bond tree, then keeps turning
      if (selectedFossil) play('fossil', Math.min(2200, 500 + 60 * selectedFossil.cells.length), () => {}, { restart: true });
      renderFossilDetail();
      startFossilLoop();
    };
  });
  renderFossilDetail();
}

/* ---------------- ladder, records ---------------- */
function renderLadder() {
  const reached = new Map();
  for (const m of D.milestones) if (m.key.startsWith('ms_') && !reached.has(m.key)) reached.set(m.key, m);
  const rungs = ['single', 'ms_plumes', 'ms_first8', 'ms_half', 'ms_32', 'ms_soma', 'ms_float', 'ms_majority', 'ms_gape'];
  const rise = !ladderRisen && !!D.summary && !calm();
  if (D.summary) ladderRisen = true;
  let html = rungs.map((k, i) => {
    const m = k === 'single' ? (D.summary ? { gens: 0, wall: D.summary.started } : null) : reached.get(k);
    return `<li class="${m ? 'on' : ''}${rise ? ' rise' : ''}" style="--i:${i}"><span>${t('rung_' + k)}</span><em class="mono">${m ? (t('gen') + ' ' + Math.round(m.gens) + ' · ' + new Date(m.wall).toLocaleDateString(lang() === 'ar' ? 'ar' : 'en')) : '—'}</em></li>`;
  }).join('');
  html += `<li class="ceiling"><span>${t('ladder_ceiling')}</span></li>`;
  html += ['types', 'dev', 'nerve', 'brain', 'human'].map(k => `<li class="locked"><span>${t('rung_' + k)}</span><em>${t('ceiling_note')}</em></li>`).join('');
  $('#bLadder').innerHTML = html;
}
function renderRecords() {
  const S = D.summary;
  if (!S) { $('#bRecords').innerHTML = ''; $('#bNow').innerHTML = `<dt></dt><dd>${t('nodata')}</dd>`; return; }
  const r = S.records;
  $('#bRecords').innerHTML = `
    <dt>${t('r_maxSize')}</dt><dd>${r.maxSize} ${t('cells')}</dd>
    <dt>${t('r_maxInGroups')}</dt><dd>${Math.round(r.maxInGroups * 100)}%</dd>
    <dt>${t('r_maxSoma')}</dt><dd>${Math.round(r.maxSoma * 100)}%</dd>
    <dt>${t('r_maxGape')}</dt><dd>${r.maxGape} µm</dd>
    <dt>${t('r_maxColonyGen')}</dt><dd>${r.maxColonyGen}</dd>
    <dt>${t('r_maxBuoy')}</dt><dd>${r.maxBuoy}</dd>`;
  const n = S.now;
  $('#bNow').innerHTML = `
    <dt>${t('n_cells')}</dt><dd>${n.cells}</dd>
    <dt>${t('n_inG')}</dt><dd>${Math.round(n.inGroups * 100)}%</dd>
    <dt>${t('n_size')}</dt><dd>${n.meanSize} (max ${n.maxSize})</dd>
    <dt>${t('n_pred')}</dt><dd>${n.predators} · ${n.gape} µm</dd>
    ${n.env ? `<dt>${t('n_env')}</dt><dd>L ${n.env.L} · N ${n.env.N} · P ${n.env.P}${n.env.S ? ' · sed' : ''}</dd>` : ''}`;
}
function renderStatus() {
  const S = D.summary;
  $('#bSince').textContent = S ? ago(S.started) : '—';
  // the clock counts up to the world's age, and on each refresh from the old value to the new one
  countTo($('#bGens'), S ? Math.round(S.generations) : NaN, v => Math.round(v).toLocaleString('en'));
  $('#bBio').textContent = S ? bioTime(S.biologicalHours) : '—';
  $('#bEra').textContent = S ? S.era : '—';
  countTo($('#bRuns'), S ? Number(S.runs) : NaN, v => String(Math.round(v)));
  $('#bUpd').textContent = S ? ago(S.updated) : '—';
  $('#bSource').textContent = D.source ? `${t('loaded')}: ${D.source}` : t('nodata');
  $('#bWatch').disabled = !D.source;
  if ($('#bExpHist')) $('#bExpHist').disabled = !D.history.length;
  if ($('#bExpLaws')) $('#bExpLaws').disabled = !D.laws;
  if ($('#bExpJSON')) $('#bExpJSON').disabled = !S;
  const old = S && String(S.modelVersion || 'legacy') !== String(window.GenesisColumn.MODEL_VERSION);
  const mixed = S && S.modelChanges && S.modelChanges.length;
  $('#bModelNotice').textContent = old ? (lang() === 'ar' ? 'بيانات العالم المعروض من نموذج سابق. زر المشاهدة يستأنف نسخة محلية بقواعد النموذج الحالي؛ لا يغيّر العالم المنشور.' : 'Displayed world data uses an earlier model. Watch continues a local copy under current rules; it does not change the published world.') : mixed ? (lang() === 'ar' ? 'يمتد سجل هذا العالم عبر إصدارات مختلفة؛ الأرقام القياسية التاريخية ليست نتائج لنموذج واحد ثابت.' : 'This world spans model versions; its historical records do not describe one unchanged model.') : '';
}
function renderMs() {
  const box = $('#bMs');
  if (!D.milestones.length) { box.innerHTML = `<p class="insp-empty">${t('nodata')}</p>`; return; }
  box.innerHTML = D.milestones.slice().reverse().map(m => `<div class="ms"><time>${new Date(m.wall).toLocaleString(lang() === 'ar' ? 'ar' : 'en', { dateStyle: 'short', timeStyle: 'short' })}</time><span>${m.key === 'extinction' ? t('ms_extinction') : t('rung_' + m.key)} · ${t('era')} ${m.era} · ${t('gen')} ${Math.round(m.gens)}</span></div>`).join('');
}

/* ---------------- laws ---------------- */
// p < 1 replays the evidence: points appear in the order the observatory stored them, then the fit
function lawScatter(cv, law, p = 1) {
  const { ctx, w, h } = fit(cv); ctx.clearRect(0, 0, w, h);
  const all = law.pts || []; const pad = { l: 34, r: 10, t: 8, b: 20 };
  const pts = p >= 1 ? all : all.slice(0, Math.ceil(Math.min(1, p / 0.75) * all.length));
  const fitAlpha = p >= 1 ? 1 : Math.max(0, (p - 0.6) / 0.4);
  ctx.direction = 'ltr'; ctx.font = '10px ' + css('--mono');
  if (law.id === 'bioconvection') {
    if (!all.length) return;
    const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const xmax = Math.max(...xs) * 1.05, ymax = Math.max(15, Math.max(...ys) * 1.1);
    const X = (v) => pad.l + v / xmax * (w - pad.l - pad.r), Y = (v) => pad.t + (1 - v / ymax) * (h - pad.t - pad.b);
    ctx.strokeStyle = css('--line'); ctx.fillStyle = css('--sand-3'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const v of [0, ymax / 2, ymax]) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke(); ctx.fillText(Math.round(v), pad.l - 4, Y(v)); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const v of [0, xmax / 2, xmax]) ctx.fillText((v / 1e6).toFixed(1) + 'M/mL', X(v), h - pad.b + 4);
    ctx.strokeStyle = '#7ad8ff'; ctx.lineWidth = 2; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))); ctx.stroke();
    ctx.fillStyle = '#7ad8ff'; for (const p of pts) { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 3, 0, 6.2832); ctx.fill(); }
    if (law.threshold && fitAlpha > 0) { ctx.globalAlpha = fitAlpha; ctx.strokeStyle = css('--saffron'); ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(X(law.threshold), pad.t); ctx.lineTo(X(law.threshold), h - pad.b); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
    return;
  }
  if (!all.length) { ctx.fillStyle = css('--sand-3'); ctx.textAlign = 'center'; ctx.fillText('…', w / 2, h / 2); return; }
  // axes come from all the evidence so they stay still while the points arrive
  let mx = 0; for (const [x, y] of all) mx = Math.max(mx, Math.abs(x), Math.abs(y));
  mx = mx * 1.1 || 1;
  let mn = 0; for (const [x, y] of all) mn = Math.min(mn, x, y); mn = mn < 0 ? mn * 1.1 : 0;
  const X = (v) => pad.l + (v - mn) / (mx - mn) * (w - pad.l - pad.r), Y = (v) => pad.t + (1 - (v - mn) / (mx - mn)) * (h - pad.t - pad.b);
  ctx.strokeStyle = css('--line'); ctx.fillStyle = css('--sand-3'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const v of [mn, (mn + mx) / 2, mx]) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke(); ctx.fillText(v.toFixed(mx < 0.1 ? 3 : 2), pad.l - 4, Y(v)); }
  // adaptive density styling so thousands of points remain readable
  const alpha = all.length > 300 ? Math.max(0.08, Math.min(0.42, 12 / Math.sqrt(all.length))) : 0.72;
  const rad = all.length > 1000 ? 1.4 : all.length > 250 ? 1.8 : 2.5;
  ctx.fillStyle = `rgba(122,216,255,${alpha.toFixed(2)})`;
  for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(X(x), Y(y), rad, 0, 6.2832); ctx.fill(); }
  // the newest points of a replay land a little brighter
  if (p < 1 && pts.length) {
    ctx.fillStyle = 'rgba(122,216,255,0.9)';
    for (const [x, y] of pts.slice(-Math.max(1, Math.ceil(all.length * 0.02)))) { ctx.beginPath(); ctx.arc(X(x), Y(y), rad + 0.8, 0, 6.2832); ctx.fill(); }
  }
  // theory: y = x
  ctx.strokeStyle = css('--sand-2'); ctx.lineWidth = 1.2; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(X(mn), Y(mn)); ctx.lineTo(X(mx), Y(mx)); ctx.stroke(); ctx.setLineDash([]);
  // 95% confidence band around fit line
  if (law.fit && isFinite(law.fit.k) && fitAlpha > 0) {
    ctx.globalAlpha = fitAlpha;
    const k = law.fit.k, se = law.fit.se || 0;
    const clampY = (val) => Y(Math.min(mx, Math.max(mn, val)));
    if (se > 0) {
      const klo = k - 1.96 * se, khi = k + 1.96 * se;
      ctx.fillStyle = 'rgba(227,163,59,0.22)';
      ctx.beginPath();
      ctx.moveTo(X(mn), clampY(mn * klo));
      ctx.lineTo(X(mx), clampY(mx * klo));
      ctx.lineTo(X(mx), clampY(mx * khi));
      ctx.lineTo(X(mn), clampY(mn * khi));
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = css('--saffron'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(mn), clampY(mn * k)); ctx.lineTo(X(mx), clampY(mx * k)); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (law.axes) { ctx.fillStyle = css('--sand-2'); ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(law.axes[0] + ' →', (pad.l + w) / 2, h); }
}

// p < 1 plays the run forward in time up to a moving cursor
function drawRedQueenExample(cv, all, p = 1) {
  const { ctx, w, h } = fit(cv); ctx.clearRect(0, 0, w, h);
  if (!Array.isArray(all) || all.length < 2) return;
  const pad = { l: 34, r: 28, t: 10, b: 18 };
  const tmax = all[all.length - 1][0] || 1;
  const tcut = p >= 1 ? Infinity : p * tmax;
  let tr = all.filter(r => r[0] <= tcut);
  if (tr.length < 1) tr = [all[0]];
  let umax = 25;
  for (const r of all) umax = Math.max(umax, r[3] || 0, r[4] || 0);
  umax = Math.ceil(umax / 10) * 10;
  const X = (v) => pad.l + (v / tmax) * (w - pad.l - pad.r);
  const Yu = (v) => pad.t + (1 - v / umax) * (h - pad.t - pad.b);
  const Yp = (v) => pad.t + (1 - v) * (h - pad.t - pad.b);
  ctx.direction = 'ltr'; ctx.font = '10px ' + css('--mono');
  ctx.strokeStyle = css('--line'); ctx.fillStyle = css('--sand-3');
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const v of [0, umax / 2, umax]) { const y = Yu(v); ctx.globalAlpha = 0.45; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(v + 'µ', pad.l - 3, y); }
  ctx.textAlign = 'left'; ctx.fillStyle = '#7ad8ff';
  ctx.fillText('100%', w - pad.r + 3, Yp(1));
  ctx.fillText('0%', w - pad.r + 3, Yp(0));
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = css('--sand-3');
  for (const v of [0, tmax / 2, tmax]) ctx.fillText(Math.round(v / 1000) + 'k', X(v), h - pad.b + 4);
  // inGroups area (blue)
  ctx.beginPath();
  tr.forEach((r, i) => { const x = X(r[0]), y = Yp(r[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.strokeStyle = 'rgba(122,216,255,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.lineTo(X(tr[tr.length - 1][0]), Yp(0)); ctx.lineTo(X(tr[0][0]), Yp(0)); ctx.closePath();
  ctx.fillStyle = 'rgba(122,216,255,0.12)'; ctx.fill();
  // organism diameter (green)
  ctx.beginPath();
  tr.forEach((r, i) => { const x = X(r[0]), y = Yu(r[4]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.strokeStyle = '#86c95e'; ctx.lineWidth = 2; ctx.stroke();
  // predator gape (pink)
  ctx.beginPath();
  tr.forEach((r, i) => { const x = X(r[0]), y = Yu(r[3]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.strokeStyle = '#ff7aa8'; ctx.lineWidth = 2; ctx.stroke();
  // highlight first gape crossing after transition
  const first = tr.findIndex(r => r[1] >= 0.5);
  const cross = first < 0 ? -1 : tr.findIndex((r, i) => i > first && tr[i - 1][3] <= tr[i - 1][4] && r[3] > r[4]);
  if (cross > 0) {
    const cx = X(tr[cross][0]), cy = Yu(tr[cross][3]);
    ctx.strokeStyle = css('--saffron'); ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(cx, pad.t); ctx.lineTo(cx, h - pad.b); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = css('--saffron'); ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, 6.2832); ctx.fill();
    // the moment the mouth outgrows the colony: one ring spreads from the crossing during a replay
    if (p < 1) {
      const k = Math.min(1, (tcut - tr[cross][0]) / (0.15 * tmax));
      if (k < 1) { ctx.strokeStyle = css('--saffron'); ctx.globalAlpha = 1 - k; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, 3.5 + 16 * k, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1; }
    }
  }
  if (p < 1) {
    const last = tr[tr.length - 1], sx = X(Math.min(tcut, tmax));
    ctx.strokeStyle = 'rgba(235,223,196,0.28)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sx, pad.t); ctx.lineTo(sx, h - pad.b); ctx.stroke();
    ctx.fillStyle = '#86c95e'; ctx.beginPath(); ctx.arc(X(last[0]), Yu(last[4]), 2.8, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#ff7aa8'; ctx.beginPath(); ctx.arc(X(last[0]), Yu(last[3]), 2.8, 0, 6.2832); ctx.fill();
  }
}

function renderLaws() {
  const box = $('#bLaws');
  const notice = $('#bLawsNotice');
  notice.textContent = '';
  if (!D.laws) { box.innerHTML = `<p class="insp-empty">${t('nodata')}</p>`; $('#bLawsMeta').textContent = ''; return; }
  const total = Object.values(D.laws.counts || {}).reduce((a, b) => a + b, 0);
  const current = D.laws.modelVersion === String(window.GenesisColumn.MODEL_VERSION) && D.laws.protocolVersion === '2';
  if (!current) {
    $('#bLawsMeta').textContent = `${t('historical')} · ${total} ${t('n_exp')} · ${ago(D.laws.updated)}`;
    notice.textContent = t('historical_note'); box.replaceChildren(); return;
  }
  const historical = Object.values(D.laws.historicalCounts || {}).reduce((a, b) => a + b, 0);
  $('#bLawsMeta').textContent = `${total.toLocaleString('en')} ${t('current_evidence')} · ${t('evidence_version')} ${D.laws.modelVersion} / ${D.laws.protocolVersion} · ${ago(D.laws.updated)}`;
  if (historical) notice.textContent = `${historical} ${t('archived')}.`;
  const cls = (v) => v === 'supported' ? 'good' : v === 'pending' ? 'wait' : 'bad';
  box.innerHTML = D.laws.laws.map((law, i) => {
    let body = '';
    if (law.pts !== undefined) {
      const f = law.fit;
      const ci = f && isFinite(f.k) && isFinite(f.se) ? ` · ${t('ci95')} <bdi dir="ltr" class="mono">[${(f.k - 1.96 * f.se).toFixed(3)}, ${(f.k + 1.96 * f.se).toFixed(3)}]</bdi>` : '';
      body = `<canvas class="lawc" data-l="${i}"></canvas><p class="note">${(LAW_EXTRA[law.id] || {})[lang()] || ''}${f ? ` · ${t('fitk')} <bdi dir="ltr" class="mono">${f.k} ± ${f.se}</bdi>${ci} · ${t('r2')} <bdi dir="ltr" class="mono">${f.r2}</bdi> · n <bdi class="mono">${f.n}</bdi>` : ''}${law.threshold ? ` · ${t('threshold')} ≈ <bdi dir="ltr" class="mono">${(law.threshold / 1e6).toFixed(1)}M/mL</bdi>` : ''}</p>`;
    } else if (law.id === 'predation') {
      body = `<div class="eq"><div><span>${t('withP')}</span><b>${law.withPred.frac === null ? '—' : Math.round(law.withPred.frac * 100) + '%'}</b><span class="mono">${law.withPred.transitions} / ${law.withPred.n}</span><span>${t('extinct_runs')}: ${law.withPred.extinct}</span></div><div><span>${t('withoutP')}</span><b>${law.without.frac === null ? '—' : Math.round(law.without.frac * 100) + '%'}</b><span class="mono">${law.without.transitions} / ${law.without.n}</span><span>${t('extinct_runs')}: ${law.without.extinct}</span></div></div><p class="note">${t('all_runs')}</p>`;
    } else if (law.id === 'redqueen') {
      const ex = Array.isArray(law.examples) ? law.examples : [];
      if (rqExampleIdx >= ex.length) rqExampleIdx = 0;
      const exHtml = ex.length ? `<canvas class="lawc" id="bRqCanvas"></canvas><div class="rq-bar"><div class="leg"><span><i style="background:#7ad8ff"></i> ${t('l_inG')}</span><span><i style="background:#86c95e"></i> ${t('l_diam')}</span><span><i style="background:#ff7aa8"></i> ${t('l_gape')}</span><span><i style="background:var(--saffron)"></i> ${t('rq_cross')}</span></div><div class="seg" id="bRqTabs">${ex.map((_, k) => `<button type="button" data-rq="${k}" class="${k === rqExampleIdx ? 'on' : ''}">${k + 1}</button>`).join('')}</div></div>` : '';
      body = `<div class="eq"><div><span>${t('transitions')}</span><b>${law.transitions}</b><span>${t('extinct_runs')}: ${law.extinct}</span></div><div><span>${t('collapses')}</span><b>${law.collapses}</b></div><div><span>${t('preceded')}</span><b>${law.preceded}</b></div></div>${exHtml}<p class="note">${t('crossing_note')} <bdi class="mono">gape / ⌀ = ${law.gapeRatio ?? '—'}</bdi></p>`;
    } else if (law.id === 'chimeras') {
      body = `<div class="eq"><div><span>${t('clonal')} · ${t('rel')}</span><b>${law.clonal.rel ?? '—'}</b><span class="mono">n ${law.clonal.n}</span></div><div><span>${t('chimeric')} · ${t('rel')}</span><b>${law.chimeric.rel ?? '—'}</b><span class="mono">n ${law.chimeric.n}</span></div></div>`;
    }
    return `<article class="law"><header><span class="pill ${cls(law.verdict)}">${t('v_' + law.verdict)}</span><span class="note">${t('w_' + law.world)}</span></header><h3>${esc(law.statement[lang()])}</h3>${body}</article>`;
  }).join('');
  box.querySelectorAll('canvas.lawc[data-l]').forEach(cv => {
    const idx = +cv.dataset.l, law = D.laws.laws[idx], key = 'law:' + law.id;
    // redraw whichever canvas currently holds this law (a resize can replace it mid-replay)
    const draw = () => { const el = box.querySelector(`canvas.lawc[data-l="${idx}"]`); if (el && D.laws && D.laws.laws[idx]) lawScatter(el, D.laws.laws[idx], prog(key)); };
    lawScatter(cv, law, prog(key));
    arm(key, cv, 2200, draw);
  });
  const rqLaw = D.laws.laws.find(l => l.id === 'redqueen');
  const rqCv = $('#bRqCanvas');
  if (rqLaw && rqCv && rqLaw.examples && rqLaw.examples.length) {
    const drawRq = () => {
      const el = $('#bRqCanvas'), l = D.laws && D.laws.laws.find(x => x.id === 'redqueen');
      if (el && l && l.examples && l.examples[rqExampleIdx]) drawRedQueenExample(el, l.examples[rqExampleIdx], prog('rq'));
    };
    drawRq();
    arm('rq', rqCv, 3200, drawRq);
    const tabs = $('#bRqTabs');
    if (tabs) tabs.onclick = (e) => {
      const btn = e.target.closest('button[data-rq]'); if (!btn) return;
      rqExampleIdx = +btn.dataset.rq;
      tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.rq === rqExampleIdx));
      // choosing a run (or the same one again) plays it from the start
      play('rq', 3200, drawRq, { restart: true });
    };
  }
}

function render() { renderStatus(); renderLadder(); renderRecords(); renderEras(); drawCharts(); renderFossils(); renderLaws(); renderMs(); }
function applyLang() {
  $$('[data-b18n]').forEach(el => { const v = L[lang()][el.dataset.b18n]; if (typeof v === 'string') el.textContent = v; });
  $$('[data-b18n-html]').forEach(el => { el.innerHTML = L[lang()][el.dataset.b18nHtml]; });
  render();
}
$('#bWatch').onclick = watch;
$('#bReload').onclick = load;
if ($('#bFossilClose')) $('#bFossilClose').onclick = () => { selectedFossil = null; renderFossils(); };
if ($('#bFossilFilter')) $('#bFossilFilter').onclick = (e) => {
  const b = e.target.closest('button[data-fm]'); if (!b) return;
  fossilMode = b.dataset.fm;
  fossilRiseNext = true;
  renderFossils();
};
if ($('#bExpHist')) $('#bExpHist').onclick = () => { if (D.history.length) downloadBlob('genesis-perpetual-history.csv', historyToCSV(D.history), 'text/csv;charset=utf-8'); };
if ($('#bExpLaws')) $('#bExpLaws').onclick = () => { if (D.laws) downloadBlob('genesis-laws-summary.csv', lawsToCSV(D.laws), 'text/csv;charset=utf-8'); };
if ($('#bExpJSON')) $('#bExpJSON').onclick = () => {
  if (!D.summary) return;
  const bundle = { exportedAt: new Date().toISOString(), source: D.source, summary: D.summary, history: D.history, fossils: D.fossils, milestones: D.milestones, laws: D.laws };
  downloadBlob('genesis-observatory-bundle.json', JSON.stringify(bundle, null, 2), 'application/json;charset=utf-8');
};
['#bOrg', '#bGenesC', '#bArms', '#bEnv'].forEach(bindChartHover);
document.addEventListener('genesis:lang', applyLang);
window.addEventListener('resize', () => { if (document.body.dataset.world === 'obs') { drawCharts(); renderFossils(); renderLaws(); } });
applyLang();
load();
setInterval(() => { if (document.body.dataset.world === 'obs') load(); }, 10 * 60 * 1000);
})(typeof globalThis !== 'undefined' ? globalThis : this);
