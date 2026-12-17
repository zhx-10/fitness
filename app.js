/* 单人健身记录：打卡 / 动作重量 / 饮食。数据只存本机 localStorage，不联网。 */
const KEY = 'fitness.v1';
const SLOTS = ['早餐', '午餐', '晚餐', '加餐'];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + Math.random().toString(16).slice(2));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const blank = () => ({ v: 1, exercises: [], checkins: {}, meals: [], lastExport: 0 });

let db = load();
let editingId = null;
let confirming = null;   // 删除二次确认：{ id }
let confirmTimer = 0;
let slot = SLOTS[0];

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...blank(), ...JSON.parse(raw) };
  } catch (e) {
    console.warn('本地数据读取失败', e);
  }
  return blank();
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    return true;
  } catch (e) {
    toast('保存失败：存储已满');
    return false;
  }
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 1800);
}

function dayLabel(key) {
  if (key === dateKey()) return '今天';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === dateKey(y)) return '昨天';
  const [Y, M, D] = key.split('-').map(Number);
  return (Y === new Date().getFullYear() ? '' : Y + '年') + `${M}月${D}日`;
}

function ago(ts) {
  if (!ts) return '未记录';
  const d = Math.floor((Date.now() - ts) / 86400000);
  return d <= 0 ? '今天更新' : d === 1 ? '昨天更新' : `${d} 天前更新`;
}

const fmt = w => String(Number(w));

function streak() {
  let n = 0;
  const d = new Date();
  if (!db.checkins[dateKey(d)]) d.setDate(d.getDate() - 1);
  while (db.checkins[dateKey(d)] !== undefined) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function renderCheckin() {
  const key = dateKey();
  const has = db.checkins[key] !== undefined;
  $('#todayLabel').textContent = `${key.replace(/-/g, '/')} 周${'日一二三四五六'[new Date().getDay()]}`;
  $('#streak').textContent = `连续 ${streak()} 天`;
  const btn = $('#checkBtn');
  btn.textContent = has ? '取消今天打卡' : '今天打卡';
  btn.className = has ? 'ghost' : 'primary';
  if (document.activeElement !== $('#noteInput')) $('#noteInput').value = has ? db.checkins[key] : '';
  $('#noteInput').placeholder = has ? '今天的备注' : '备注（可选）';

  const keys = Object.keys(db.checkins).sort().reverse().slice(0, 30);
  $('#checkList').innerHTML = keys.map(k => `
    <li class="row" data-id="${esc(k)}">
      <b>${dayLabel(k)}</b>
      <span class="muted grow">${esc(db.checkins[k])}</span>
      <button class="icon del${confirming && confirming.id === k ? ' armed' : ''}" data-act="del-check">${confirming && confirming.id === k ? '确认' : '✕'}</button>
    </li>`).join('') || '<li class="empty">还没打卡</li>';
}

function renderExercises() {
  const list = $('#exList');
  if (!db.exercises.length) {
    list.innerHTML = '<li class="empty">还没动作，上面加一个</li>';
    return;
  }
  list.innerHTML = db.exercises.map(e => editingId === e.id ? `
    <li class="row" data-id="${esc(e.id)}">
      <input class="grow" data-edit="w" type="number" inputmode="decimal" step="0.5" min="0" value="${fmt(e.weight)}">
      <span class="muted">kg</span>
      <button class="icon ok" data-act="save">保存</button>
      <button class="icon" data-act="cancel">取消</button>
    </li>` : `
    <li class="row" data-id="${esc(e.id)}">
      <div class="grow"><b>${esc(e.name)}</b><div class="muted small">${ago(e.updatedAt)}</div></div>
      <div class="kg">${fmt(e.weight)}<span>kg</span></div>
      <button class="icon" data-act="edit">改</button>
      <button class="icon del${confirming && confirming.id === e.id ? ' armed' : ''}" data-act="del">${confirming && confirming.id === e.id ? '确认' : '✕'}</button>
    </li>`).join('');
}

function renderMeals() {
  const byDate = {};
  db.meals.forEach(m => (byDate[m.date] ||= []).push(m));
  const keys = Object.keys(byDate).sort().reverse().slice(0, 20);
  $('#mealList').innerHTML = keys.map(k => {
    const items = byDate[k].slice().sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.ts - b.ts);
    return `<div class="day"><h3>${dayLabel(k)}</h3>${items.map(m => `
      <div class="row" data-id="${esc(m.id)}">
        <span class="tag">${esc(m.slot)}</span>
        <span class="grow">${esc(m.text)}</span>
        <button class="icon del${confirming && confirming.id === m.id ? ' armed' : ''}" data-act="del-meal">${confirming && confirming.id === m.id ? '确认' : '✕'}</button>
      </div>`).join('')}</div>`;
  }).join('') || '<p class="empty">还没有饮食记录</p>';
}

function renderSeg() {
  $('#slotSeg').innerHTML = SLOTS.map(s =>
    `<button type="button" data-slot="${s}" class="${s === slot ? 'on' : ''}">${s}</button>`).join('');
}

function renderInfo() {
  const days = Object.keys(db.checkins).length;
  $('#storageInfo').textContent =
    `${days} 天打卡 · ${db.exercises.length} 个动作 · ${db.meals.length} 条饮食 · 上次导出：${db.lastExport ? ago(db.lastExport).replace('更新', '') : '从未'}`;
  $('#exportBtn').textContent = db.lastExport ? '导出备份' : '先导出一份备份';
}

function renderAll() {
  renderCheckin();
  renderExercises();
  renderMeals();
  renderInfo();
}

/* 删除要按两次：第一次按钮变红「确认」 */
function needConfirm(id) {
  clearTimeout(confirmTimer);
  if (confirming && confirming.id === id) {
    confirming = null;
    return true;
  }
  confirming = { id };
  confirmTimer = setTimeout(() => {
    confirming = null;
    $('#wipeBtn').textContent = '清空全部数据';
    renderAll();
  }, 3000);
  return false;
}

function switchView(name) {
  $$('.view').forEach(v => (v.hidden = v.id !== 'view-' + name));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === name));
  $('#title').textContent = { checkin: '打卡', exercise: '动作', diet: '饮食' }[name] || '练';
  window.scrollTo(0, 0);
}

$('#settingsBtn').onclick = () => {
  renderInfo();
  $('#sheet').hidden = false;
};
$('#closeSheet').onclick = () => ($('#sheet').hidden = true);
$('#sheet').onclick = e => {
  if (e.target.id === 'sheet') $('#sheet').hidden = true;
};

$('#checkBtn').onclick = () => {
  const key = dateKey();
  if (db.checkins[key] !== undefined) delete db.checkins[key];
  else db.checkins[key] = $('#noteInput').value.trim();
  if (save()) {
    renderAll();
    toast(db.checkins[key] !== undefined ? '已打卡' : '已取消');
  }
};

$('#noteInput').onchange = () => {
  const key = dateKey();
  if (db.checkins[key] === undefined) return;
  db.checkins[key] = $('#noteInput').value.trim();
  save();
  renderCheckin();
};

$('#exForm').onsubmit = e => {
  e.preventDefault();
  const name = $('#exName').value.trim();
  const weight = parseFloat($('#exWeight').value);
  if (!name || !isFinite(weight) || weight < 0) return toast('填名称和重量');
  db.exercises.push({ id: uid(), name, weight, updatedAt: Date.now() });
  save();
  e.target.reset();
  $('#exName').focus();
  renderExercises();
  toast('已添加');
};

$('#slotSeg').onclick = e => {
  const b = e.target.closest('button[data-slot]');
  if (!b) return;
  slot = b.dataset.slot;
  renderSeg();
};

$('#mealForm').onsubmit = e => {
  e.preventDefault();
  const text = $('#mealText').value.trim();
  if (!text) return;
  db.meals.push({ id: uid(), date: dateKey(), slot, text, ts: Date.now() });
  save();
  $('#mealText').value = '';
  renderMeals();
  toast('已记录');
};

document.addEventListener('click', e => {
  const tab = e.target.closest('#tabs button');
  if (tab) return switchView(tab.dataset.view);

  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const row = btn.closest('[data-id]');
  const id = row && row.dataset.id;
  const act = btn.dataset.act;

  if (act === 'del-check') {
    if (!needConfirm(id)) return renderCheckin();
    delete db.checkins[id];
    save();
    return renderAll();
  }
  if (act === 'del') {
    if (!needConfirm(id)) return renderExercises();
    db.exercises = db.exercises.filter(x => x.id !== id);
    save();
    return renderExercises();
  }
  if (act === 'del-meal') {
    if (!needConfirm(id)) return renderMeals();
    db.meals = db.meals.filter(x => x.id !== id);
    save();
    return renderMeals();
  }
  if (act === 'edit') {
    editingId = id;
    return renderExercises();
  }
  if (act === 'cancel') {
    editingId = null;
    return renderExercises();
  }
  if (act === 'save') {
    const ex = db.exercises.find(x => x.id === id);
    const w = parseFloat($('[data-edit="w"]', row).value);
    if (!ex || !isFinite(w) || w < 0) return toast('重量不对');
    ex.weight = w;
    ex.updatedAt = Date.now();
    editingId = null;
    save();
    return renderExercises();
  }
});

$('#exportBtn').onclick = () => {
  db.lastExport = Date.now();
  save();
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fitness-${dateKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  renderInfo();
  toast('已导出，存到「文件」里');
};

$('#copyBtn').onclick = async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(db));
    db.lastExport = Date.now();
    save();
    renderInfo();
    toast('已复制，粘贴到备忘录存着');
  } catch (e) {
    toast('复制失败，用导出');
  }
};

$('#importFile').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== 'object' || !Array.isArray(data.exercises)) throw new Error('格式不对');
    db = { ...blank(), ...data };
    save();
    renderAll();
    toast('已导入，旧数据已覆盖');
  } catch (err) {
    toast('导入失败：不是备份文件');
  }
};

$('#wipeBtn').onclick = () => {
  if (!needConfirm('wipe')) {
    $('#wipeBtn').textContent = '再点一次确认清空';
    return;
  }
  db = blank();
  save();
  $('#wipeBtn').textContent = '清空全部数据';
  renderAll();
  toast('已清空');
};

renderSeg();
renderAll();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('离线缓存注册失败', err));
}
