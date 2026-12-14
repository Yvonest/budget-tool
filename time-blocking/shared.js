/* =========================================================
 *  日曆（index.html）與規劃頁（planner.html）共用的資料層
 *  - 日曆資料：lifeBalanceTB.v3（規劃頁只讀分類、行程與深色設定）
 *  - 規劃資料：lifeBalanceTB.plan.v1（日曆只讀「本週待排」）
 * ========================================================= */
const TB = (() => {
  const CAL_KEY = 'lifeBalanceTB.v3';
  const PLAN_KEY = 'lifeBalanceTB.plan.v1';

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function mondayOf(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  function weekKeyAt(offset = 0) { const m = mondayOf(new Date()); m.setDate(m.getDate() + offset * 7); return ymd(m); }
  function shiftWeek(wk, n) { const d = parseYmd(wk); d.setDate(d.getDate() + n * 7); return ymd(d); }

  const DEFAULT_CATS = [
    { id: 'core',   name: '核心產出',       color: '#3b82f6', icon: 'target' },
    { id: 'growth', name: '成長學習',       color: '#8b5cf6', icon: 'book' },
    { id: 'health', name: '身體健康',       color: '#10b981', icon: 'heart' },
    { id: 'relate', name: '關係連結',       color: '#f97316', icon: 'people' },
    { id: 'hobby',  name: '興趣心流',       color: '#eab308', icon: 'spark' },
    { id: 'fun',    name: '娛樂休閒',       color: '#ec4899', icon: 'play' },
    { id: 'chores', name: '財務與生活雜務', color: '#71717a', icon: 'wallet' },
  ];

  /* ---------- 日曆資料（唯讀） ---------- */
  function loadCal() {
    try {
      const s = JSON.parse(localStorage.getItem(CAL_KEY) || 'null');
      if (s && Array.isArray(s.categories)) { s.weeks = s.weeks || {}; s.settings = s.settings || {}; return s; }
    } catch (e) {}
    return { categories: DEFAULT_CATS.map(c => ({ ...c })), weeks: {}, settings: {} };
  }
  function setDark(dark) {      // 只改日曆資料中的深色設定，其他欄位原封不動
    try {
      const s = JSON.parse(localStorage.getItem(CAL_KEY) || 'null') || { version: 2, categories: DEFAULT_CATS.map(c => ({ ...c })), weeks: {}, template: null, settings: {} };
      s.settings = s.settings || {}; s.settings.dark = dark;
      localStorage.setItem(CAL_KEY, JSON.stringify(s));
    } catch (e) {}
  }

  /* ---------- 規劃資料 ----------
   * item: { id, title, type: ''|'goal'|'habit'|'chore'|'step', parentId, catId,
   *         horizon: ''|'short'|'mid'|'long', quad: ''|'q1'..'q4', order,
   *         recur: ''|'week'|'month', times, len(30 分鐘刻度), note, done, created }
   * weeks[wk]: { picks: { [itemId]: { times, len } }, skip: [itemId] }   // skip = 關掉的自動重複事項
   */
  function defaultPlan() { return { version: 1, items: [], weeks: {}, settings: { capacity: 40, tab: 'dump' } }; }
  function loadPlan() {
    try {
      const p = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null');
      if (p && Array.isArray(p.items)) {
        const d = defaultPlan();
        p.weeks = p.weeks && typeof p.weeks === 'object' ? p.weeks : {};
        p.settings = { ...d.settings, ...(p.settings || {}) };
        for (const it of p.items) {
          it.times = Math.max(1, +it.times || 1);
          it.len = Math.max(1, +it.len || 2);
          it.order = +it.order || 0;
        }
        return p;
      }
    } catch (e) {}
    return defaultPlan();
  }
  function savePlan(p) {
    for (const [k, w] of Object.entries(p.weeks)) if (!Object.keys(w.picks || {}).length && !(w.skip || []).length) delete p.weeks[k];
    localStorage.setItem(PLAN_KEY, JSON.stringify(p));
  }

  /* ---------- 查詢 ---------- */
  const QUAD_ORDER = { q1: 0, q2: 1, q3: 2, q4: 3, '': 4 };
  const byId = (plan, id) => plan.items.find(i => i.id === id);
  const parentOf = (plan, it) => (it.parentId ? byId(plan, it.parentId) : null);
  const effCat = (plan, it) => it.catId || parentOf(plan, it)?.catId || '';
  const effQuad = (plan, it) => (it.parentId ? parentOf(plan, it)?.quad : it.quad) || '';
  const activeSteps = (plan, goal) => plan.items.filter(i => i.parentId === goal.id && !i.done);

  // 排序依據：四象限 → 象限內順序 → 下一步在目標內的順序
  function rankKey(plan, it) {
    const top = parentOf(plan, it) || it;
    return [QUAD_ORDER[top.quad || ''], top.order, it.parentId ? it.order + 1 : 0, it.created || 0];
  }
  function cmpRank(plan) {
    return (a, b) => {
      const ka = rankKey(plan, a), kb = rankKey(plan, b);
      for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
      return 0;
    };
  }
  // 「重要不緊急」前三名
  function topThree(plan) {
    return plan.items.filter(i => !i.parentId && !i.done && i.quad === 'q2').sort((a, b) => a.order - b.order).slice(0, 3).map(i => i.id);
  }
  // 可放進一週的事項：下一步、非目標的事項、還沒有下一步的目標
  function schedulable(plan) {
    return plan.items.filter(it => {
      if (it.done) return false;
      if (it.parentId) { const p = parentOf(plan, it); return p && !p.done; }
      if (it.type === 'goal') return !activeSteps(plan, it).length;
      return true;
    }).sort(cmpRank(plan));
  }

  /* ---------- 排進日曆的次數 ---------- */
  function scheduledIn(cal, itemId, wk) {
    const evs = (cal.weeks[wk] || []).filter(e => e.taskId === itemId);
    return { count: evs.length, hours: evs.reduce((s, e) => s + e.len / 2, 0) };
  }
  function scheduledInMonth(cal, itemId, wk, excludeWk) {
    const ref = parseYmd(wk); let n = 0;
    for (const [k, evs] of Object.entries(cal.weeks)) {
      if (k === excludeWk) continue;
      const mon = parseYmd(k);
      for (const e of evs) {
        if (e.taskId !== itemId) continue;
        const d = new Date(mon); d.setDate(d.getDate() + e.day);
        if (d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth()) n++;
      }
    }
    return n;
  }

  // 某一週實際要排的事項（含自動帶入的重複事項）
  function weekPicks(plan, cal, wk) {
    const w = plan.weeks[wk] || { picks: {}, skip: [] };
    const skip = new Set(w.skip || []);
    const out = [];
    for (const it of schedulable(plan)) {
      const explicit = w.picks?.[it.id];
      const sch = scheduledIn(cal, it.id, wk);
      let times = 0, len = it.len, auto = false;
      if (explicit) { times = explicit.times; len = explicit.len; }
      else if (it.recur && !skip.has(it.id)) {
        if (it.recur === 'week') times = it.times;
        else times = Math.max(0, it.times - scheduledInMonth(cal, it.id, wk, wk));
        auto = true;
        if (!times && !sch.count) continue;
        times = Math.max(times, sch.count);
      }
      if (!times) continue;
      out.push({ item: it, times, len, auto, scheduled: sch.count, scheduledHours: sch.hours });
    }
    return out;
  }

  // 連續幾週「挑了但沒排完」
  function deferredWeeks(plan, cal, it, wk) {
    let n = 0, k = shiftWeek(wk, -1);
    for (let i = 0; i < 12; i++, k = shiftWeek(k, -1)) {
      const weekEnd = parseYmd(k); weekEnd.setDate(weekEnd.getDate() + 7);
      if ((it.created || 0) > weekEnd.getTime()) break;
      const p = weekPicks(plan, cal, k).find(x => x.item.id === it.id);
      if (p && p.scheduled < p.times) n++; else break;
    }
    return n;
  }

  return {
    CAL_KEY, PLAN_KEY, DEFAULT_CATS, pad, ymd, parseYmd, mondayOf, weekKeyAt, shiftWeek,
    loadCal, setDark, loadPlan, savePlan, defaultPlan,
    byId, parentOf, effCat, effQuad, activeSteps, cmpRank, topThree, schedulable,
    scheduledIn, weekPicks, deferredWeeks,
  };
})();
