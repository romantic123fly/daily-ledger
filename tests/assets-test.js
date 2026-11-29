// 资产账户（当前实际余额）+ 大项明细弹窗 测试
// 覆盖：默认账户、行内编辑合计、算式折算、添加账户、隐私模式下合计打码、
//       大项占比点击弹窗、弹窗内容（月份/小项/金额/备注）、关闭弹窗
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
  const navBtns = ['records', 'categories', 'year', 'assets', 'compare'].map(tab => {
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

  return {
    store, savedState,
    html: (sel) => getEl(sel).innerHTML,
    text: (sel) => getEl(sel).textContent,
    el: (sel) => getEl(sel),
    // 资产表：模拟在某一行输入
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
    addAccount() { const err = getEl('#btnAddAccount')._fire('click', {}); if (err) throw err; },
    // 大项占比：模拟点击某一行
    clickBreakdown(type, cat) {
      const row = makeEl('div');
      row.dataset = { type, cat };
      const target = { closest: (s) => (s === '.bd-row' ? row : null) };
      const err = getEl('#yearBreakdown')._fire('click', { target });
      if (err) throw err;
    },
    closeDetail() { const err = getEl('#detailClose')._fire('click', {}); if (err) throw err; },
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

check('默认有三个账户（理财账户 / 银行卡 / 微信），合计 ¥0.00', () => {
  const r = runCase();
  const total = r.html('#assetTotal');
  assert(total.indexOf('当前实际余额') >= 0, 'assetTotal 缺标题');
  assert(total.indexOf('¥0.00') >= 0, '合计不是 ¥0.00：' + total);
  const table = r.html('#assetTableWrap');
  ['理财账户', '银行卡', '微信'].forEach(n => assert(table.indexOf(n) >= 0, '缺少账户 ' + n));
  assert(table.indexOf('data-idx="0"') >= 0 && table.indexOf('data-idx="2"') >= 0, '账户行不全');
  return '3 个默认账户';
});

check('行内输入余额 → 合计即时更新并落盘', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '12000');
  assert(r.html('#assetTotal').indexOf('¥12,000.00') >= 0, '合计未更新：' + r.html('#assetTotal'));
  const st = r.savedState();
  assert(st && st.accounts && st.accounts[0].amount === '12000', '未写入 localStorage');
  assert(r.store.get('daily_ledger_data_v3') !== null, '没有保存');
  return '¥12,000.00';
});

check('多个账户余额相加 = 当前实际余额', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '12000');
  r.inputAccount(1, 'amount', '3500.5');
  r.inputAccount(2, 'amount', '286.25');
  assert(r.html('#assetTotal').indexOf('¥15,786.75') >= 0, '合计错误：' + r.html('#assetTotal'));
  return '¥15,786.75';
});

check('余额支持算式：=12000+3500 离开输入框后折算成 15500', () => {
  const r = runCase();
  r.inputAccount(0, 'amount', '=12000+3500');
  const inp = r.inputAccount(0, 'amount', '=12000+3500', 'focusout');
  assert(inp.value === '15500', '输入框未回写：' + inp.value);
  const st = r.savedState();
  assert(st.accounts[0].amount === '15500', '未存储折算值：' + st.accounts[0].amount);
  assert(r.html('#assetTotal').indexOf('¥15,500.00') >= 0, '合计未更新');
  return '15500';
});

check('添加账户 → 账户数 +1 并落盘', () => {
  const r = runCase();
  r.addAccount();
  const table = r.html('#assetTableWrap');
  assert(table.indexOf('data-idx="3"') >= 0, '新账户行没出现：' + table.slice(0, 200));
  const st = r.savedState();
  assert(st && st.accounts.length === 4, '账户数=' + (st && st.accounts.length));
  return '4 个账户';
});

check('隐私模式下合计显示眼睛图标，账户余额输入框有遮罩', () => {
  const r = runCase({ privacy: true });
  r.inputAccount(0, 'amount', '9999');
  assert(r.html('#assetTotal').indexOf(EYE) >= 0, '合计没打码：' + r.html('#assetTotal'));
  assert(r.html('#assetTotal').indexOf('¥') < 0, '合计仍显示金额');
  assert(html.indexOf('.asset-table .bal-field') >= 0 || html.indexOf('<div class="bal-field"><input data-field="amount"') >= 0, '余额输入框没用 bal-field 遮罩');
  return 'masked';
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
