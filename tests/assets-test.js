// 资产账户（内嵌在月度记录页、按月记录各账户余额）+ 大项明细弹窗 测试
// 覆盖：默认账户、当月合计、实际余额自动汇总、按月隔离、较上月变化、沿用上月、
//       算式折算、添加账户、老数据迁移、隐私打码、计划余额默认值、大项下钻弹窗
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const htmlPath = process.argv[2] || path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]);
const src = scripts.find(s => s.indexOf('STORAGE_KEY') >= 0);
if (!src) { console.error('no app script'); process.exit(1); }

function makeEl(sel) {
  const e = {
    _sel: sel, _h: {}, _attrs: {}, innerHTML: '', textContent: '', value: '', disabled: false,
    open: false, files: [], style: {}, dataset: {}, children: [], tagName: 'DIV',
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); if (on) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); }
    },
    _add(t, h) { (e._h[t] = e._h[t] || []).push(h); },
    _fire(t, ev) { const hs = (e._h[t] || []).slice(); let err = null; hs.forEach(h => { try { h(ev); } catch (x) { err = x; } }); return err; }
  };
  e.addEventListener = e._add;
  e.removeEventListener = () => {};
  e.appendChild = (c) => { e.children.push(c); return c; };
  e.insertBefore = (c) => { e.children.push(c); return c; };
  e.querySelector = () => null;
  e.querySelectorAll = () => [];
  e.closest = () => null;
  e.contains = () => false;
  e.focus = () => {}; e.select = () => {}; e.click = () => {}; e.remove = () => {};
  e.setAttribute = (k, v) => {
    e._attrs[k] = String(v);
    if (k.indexOf('data-') === 0) e.dataset[k.slice(5)] = String(v);
  };
  e.getAttribute = (k) => (k in e._attrs ? e._attrs[k] : null);
  e.cloneNode = () => makeEl(sel);
  return e;
}

const now = new Date();
const curYm = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
const curMonth = now.getMonth() + 1;
const prevYm = (curMonth === 1)
  ? (now.getFullYear() - 1) + '-12'
  : now.getFullYear() + '-' + String(curMonth - 1).padStart(2, '0');

function runCase(opts) {
  const o = opts || {};
  const els = new Map();
  function getEl(sel) { if (!els.has(sel)) els.set(sel, makeEl(sel)); return els.get(sel); }
  const store = new Map();
  if (o.privacy) store.set('ledger_privacy', '1');
  if (o.storedData) store.set('daily_ledger_data_v3', JSON.stringify(o.storedData));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => store.clear(),
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] || null
  };
  const navBtns = ['records', 'categories', 'year', 'compare'].map(tab => {
    const b = makeEl('.nav-tabs button[data-tab=' + tab + ']');
    b.dataset = { tab };
    return b;
  });
  const htmlEl = makeEl('html');
  const sandbox = {
    console,
    localStorage,
    document: {
      getElementById: (id) => getEl('#' + id),
      querySelector: (s) => getEl(s),
      querySelectorAll: (s) => (s === '.nav-tabs button' ? navBtns : []),
      createElement: (t) => makeEl(t),
      addEventListener: () => {},
      body: makeEl('body'),
      documentElement: htmlEl,
      activeElement: null
    },
    setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: () => Promise.reject(new Error('offline-test')),
    location: { href: 'file:///index.html', search: '', hash: '' },
    navigator: { userAgent: 'node' },
    alert: () => {}, prompt: () => null, confirm: () => false,
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    Blob: function () {}, FileReader: function () { this.readAsText = () => {}; },
    requestAnimationFrame: (f) => setTimeout(f, 0)
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'index-inline.js' });

  function savedState() {
    const raw = store.get('daily_ledger_data_v3');
    return raw ? JSON.parse(raw) : null;
  }
  function click(sel) {
    const err = getEl(sel)._fire('click', {});
    if (err) throw err;
  }

  return {
    store, savedState, click,
    html: (sel) => getEl(sel).innerHTML,
    text: (sel) => getEl(sel).textContent,
    el: (sel) => getEl(sel),
    // 资产表：模拟在某一行输入（amount 走按月存储，其他字段走账户定义）
    inputAccount(idx, field, value, type) {
      const tr = makeEl('tr');
      tr.dataset = { idx: String(idx) };
      const inp = makeEl('input');
      inp.dataset = { field };
      inp.value = value;
      inp.closest = (s) => (s === 'tr' ? tr : null);
      const err = getEl('#assetTableWrap')._fire(type || 'input', { target: inp });
      if (err) throw err;
      return inp;
    },
    addAccount() { click('#btnAddAccount'); },
    // 资产账户跟着月度记录的月份走
    prevMonth() { click('#prevMonth'); },
    nextMonth() { click('#nextMonth'); },
    carryPrev() { click('#btnCarryPrev'); },
    // 大项占比：模拟点击某一行
    clickBreakdown(type, cat) {
      const row = makeEl('div');
      row.dataset = { type, cat };
      const target = { closest: (s) => (s === '.bd-row' ? row : null) };
      const err = getEl('#yearBreakdown')._fire('click', { target });
      if (err) throw err;
    },
    closeDetail() { click('#detailClose'); },
    detailShown() { return getEl('#detailMask').classList.contains('show'); }
  };
}

const EYE = '👁';
const results = [];
function check(name, fn) {
  try { const v = fn(); results.push([name, true, v]); }
  catch (e) { results.push([name, false, e.message]); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function countAccounts(table) {
  return (table.match(/data-idx="/g) || []).length;
}

check('默认三个账户（理财账户 / 银行卡 / 微信），本月合计 ¥0.00、较上月 —', () => {
  const r = runCase();
  const total = r.text('#assetMonthTotal');
  assert(total.indexOf('¥0.00') >= 0, '合计不是 ¥0.00：' + total);
  const hint = r.html('#assetDeltaHint');
  assert(hint.indexOf('共 3 个账户') >= 0, '账户数不对：' + hint);
  assert(hint.indexOf('较上月') >= 0, '缺较上月：' + hint);
  const table = r.html('#assetTableWrap');
  ['理财账户', '银行卡', '微信'].forEach(n => assert(table.indexOf(n) >= 0, '缺少账户 ' + n));
  assert(countAccounts(table) === 3, '账户行数=' + countAccounts(table));
  const label = r.text('#assetMonthLabel');
  assert(label.indexOf('年') >= 0 && label.indexOf('月') >= 0, '月份标签不对：' + label);
  return '3 个账户';
});

check('当月填余额 → 合计更新、实际余额同步、写进 accountMonths[当月]', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '12000');
  assert(r.text('#assetMonthTotal').indexOf('¥12,000.00') >= 0, '合计未更新：' + r.text('#assetMonthTotal'));
  assert(r.text('#sumActual').indexOf('¥12,000.00') >= 0, '实际余额未跟着变：' + r.text('#sumActual'));
  const st = r.savedState();
  assert(st && st.accountMonths && st.accountMonths[curYm], '缺 accountMonths[' + curYm + ']');
  assert(st.accountMonths[curYm]['acc-savings'] === '12000', '当月存储值=' + JSON.stringify(st.accountMonths[curYm]));
  assert(st.accounts[0].amount === undefined, '账户定义里仍有 amount');
  return curYm + ' = 12000';
});

check('多个账户相加 = 当月实际余额', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '12000');
  r.inputAccount(1, 'amount', '3500.5');
  r.inputAccount(2, 'amount', '286.25');
  assert(r.text('#assetMonthTotal').indexOf('¥15,786.75') >= 0, '合计错误：' + r.text('#assetMonthTotal'));
  assert(r.text('#sumActual').indexOf('¥15,786.75') >= 0, '实际余额错误：' + r.text('#sumActual'));
  return '¥15,786.75';
});

check('余额支持算式：=12000+3500 离开输入框后折算成 15500', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '=12000+3500');
  const inp = r.inputAccount(0, 'amount', '=12000+3500', 'focusout');
  assert(inp.value === '15500', '输入框未回写：' + inp.value);
  const st = r.savedState();
  assert(st.accountMonths[curYm]['acc-savings'] === '15500', '未存储折算值：' + st.accountMonths[curYm]['acc-savings']);
  assert(r.text('#assetMonthTotal').indexOf('¥15,500.00') >= 0, '合计未更新');
  return '15500';
});

check('按月隔离：切到上个月是空的，切回来数据还在', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '12000');
  r.prevMonth();
  assert(r.text('#assetMonthTotal').indexOf('¥0.00') >= 0, '上月合计不是空的：' + r.text('#assetMonthTotal'));
  assert(r.text('#assetMonthLabel').indexOf(prevYm.split('-')[0]) >= 0, '标签年份不对：' + r.text('#assetMonthLabel'));
  const tablePrev = r.html('#assetTableWrap');
  assert(tablePrev.indexOf('data-field="amount" value=""') >= 0, '上月余额输入框不是空的');
  r.nextMonth();
  assert(r.text('#assetMonthTotal').indexOf('¥12,000.00') >= 0, '切回本月数据丢了：' + r.text('#assetMonthTotal'));
  const st = r.savedState();
  assert(!st.accountMonths[prevYm], '上个月不该有数据：' + JSON.stringify(st.accountMonths));
  return '隔离正常';
});

check('较上月：本月比上月多显示 +，少显示 -', () => {
  const r = runCase();
  r.prevMonth();
  r.inputAccount(0, 'amount', '10000');
  r.nextMonth();
  r.inputAccount(0, 'amount', '12000');
  // 桩环境里输入只增量刷新单元格，翻一下月触发整表重绘再断言
  r.prevMonth(); r.nextMonth();
  const tableUp = r.html('#assetTableWrap');
  assert(tableUp.indexOf('class="delta up"') >= 0, '缺 up 样式：' + tableUp.slice(0, 400));
  assert(tableUp.indexOf('+¥2,000.00') >= 0, '涨幅不对：' + tableUp.slice(0, 600));
  // 反过来：本月比上月少（上月 14000 → 本月 12000）
  r.prevMonth();
  r.inputAccount(0, 'amount', '14000');
  r.nextMonth();
  r.prevMonth(); r.nextMonth();
  const tableDown = r.html('#assetTableWrap');
  assert(tableDown.indexOf('class="delta down"') >= 0, '缺 down 样式');
  assert(tableDown.indexOf('-¥2,000.00') >= 0, '跌幅不对');
  return '+¥2,000.00 / -¥2,000.00';
});

check('沿用上月：把上月余额补到本月没填的账户', () => {
  const r = runCase();
  r.prevMonth();
  r.inputAccount(0, 'amount', '10000');
  r.inputAccount(1, 'amount', '3500');
  r.nextMonth();
  r.carryPrev();
  assert(r.text('#assetMonthTotal').indexOf('¥13,500.00') >= 0, '合计不对：' + r.text('#assetMonthTotal'));
  const st = r.savedState();
  assert(st.accountMonths[curYm]['acc-savings'] === '10000', '理财账户没带过来');
  assert(st.accountMonths[curYm]['acc-bank'] === '3500', '银行卡没带过来');
  return '¥13,500.00';
});

check('添加账户 → 账户数 +1 并落盘', () => {
  const r = runCase();
  r.addAccount();
  const table = r.html('#assetTableWrap');
  assert(countAccounts(table) === 4, '账户行数=' + countAccounts(table));
  const st = r.savedState();
  assert(st && st.accounts.length === 4, '账户数=' + (st && st.accounts.length));
  return '4 个账户';
});

check('老数据（余额挂在账户上）加载时迁到当月，且不再保留 amount', () => {
  const r = runCase({
    storedData: {
      seedApplied: true, updatedAt: 1,
      categories: { income: ['工资'], expense: ['住房'] },
      months: {},
      accounts: [{ id: 'acc-old', name: '旧卡', amount: '888' }]
    }
  });
  assert(r.text('#assetMonthTotal').indexOf('¥888.00') >= 0, '合计没带上旧余额：' + r.text('#assetMonthTotal'));
  assert(r.html('#assetTableWrap').indexOf('旧卡') >= 0, '账户名丢了');
  assert(r.text('#sumActual').indexOf('¥888.00') >= 0, '实际余额没跟着迁移：' + r.text('#sumActual'));
  return '迁移 ¥888.00';
});

check('隐私模式下合计、较上月、实际余额都是眼睛图标', () => {
  const r = runCase({ privacy: true });
  r.prevMonth();
  r.inputAccount(0, 'amount', '9999');
  r.nextMonth();
  r.inputAccount(0, 'amount', '9999');
  r.prevMonth(); r.nextMonth();
  const total = r.text('#assetMonthTotal');
  assert(total.indexOf(EYE) >= 0, '合计没打码：' + total);
  assert(total.indexOf('¥') < 0, '合计仍显示金额');
  const hint = r.html('#assetDeltaHint');
  assert(hint.indexOf(EYE) >= 0, '较上月没打码');
  assert(hint.indexOf('¥') < 0, '较上月仍显示金额');
  assert(r.text('#sumActual') === EYE, '实际余额没打码：' + r.text('#sumActual'));
  return 'masked';
});

check('实际余额由账户合计自动得出（不再有手填输入框），计划余额默认基于上月实际', () => {
  const r = runCase();
  assert(html.indexOf('id="actualBalance"') < 0, '页面里仍存在手填的实际余额输入框');
  const parseAmount = (s) => Number(String(s).replace(/[^\d.-]/g, ''));
  const inc = parseAmount(r.text('#sumIncome'));
  const exp = parseAmount(r.text('#sumExpense'));
  r.prevMonth();
  r.inputAccount(0, 'amount', '10000');
  r.nextMonth();
  assert(r.text('#sumActual').indexOf('¥0.00') >= 0, '本月实际余额应为 ¥0.00：' + r.text('#sumActual'));
  // 计划余额默认 = 上月实际余额 + 本月结余
  const expected = 10000 + inc - exp;
  const expectText = expected.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ph = r.el('#planBalance').placeholder;
  assert(ph.indexOf(expectText) >= 0, '计划余额默认值不对，期望含 ' + expectText + '，实际 ' + ph);
  return 'plan placeholder=' + ph;
});

check('点击大项占比某一行 → 明细弹窗打开，含月份/小项/金额/备注', () => {
  const r = runCase();
  r.clickBreakdown('expense', '住房');
  assert(r.detailShown(), 'detailMask 未显示');
  assert(r.text('#detailTitle').indexOf('住房') >= 0, '标题=' + r.text('#detailTitle'));
  assert(r.text('#detailTitle').indexOf('支出') >= 0, '标题缺类型');
  const body = r.html('#detailBody');
  assert(body.indexOf('c-month') >= 0, '缺月份列');
  assert(body.indexOf(' 月</td>') >= 0, '没有月份数据');
  assert(body.indexOf('¥') >= 0, '没有金额');
  assert(body.indexOf('c-note') >= 0, '缺备注列');
  const summary = r.html('#detailSummary');
  assert(summary.indexOf('笔') >= 0, '摘要缺笔数：' + summary);
  return 'rows=' + body.split('<tr>').length;
});

check('收入大项点击也能打开（类型不同颜色不同）', () => {
  const r = runCase();
  r.clickBreakdown('income', '工资');
  assert(r.detailShown(), '未显示');
  assert(r.text('#detailTitle').indexOf('收入') >= 0, '标题=' + r.text('#detailTitle'));
  assert(r.html('#detailBody').indexOf('var(--income)') >= 0, '收入金额没用收入色');
  return 'ok';
});

check('关闭按钮收起弹窗', () => {
  const r = runCase();
  r.clickBreakdown('expense', '日常生活');
  assert(r.detailShown(), '未打开');
  r.closeDetail();
  assert(!r.detailShown(), '未关闭');
  return 'closed';
});

check('弹窗在隐私模式下金额显示眼睛图标', () => {
  const r = runCase({ privacy: true });
  r.clickBreakdown('expense', '住房');
  const body = r.html('#detailBody');
  assert(body.indexOf(EYE) >= 0, '弹窗未打码');
  assert(body.indexOf('¥') < 0, '弹窗仍显示金额');
  return 'masked';
});

let failed = 0;
for (const [name, ok, info] of results) {
  if (!ok) failed++;
  console.log((ok ? '✓ ' : '✗ ') + name + ' — ' + info);
}
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
