// ================================
// 設定値（お店用に調整）
// ================================
const DEFAULT_SETTINGS = {
  cardCount: 2,

  duration1: 30,
  duration2: 60,
  duration3: 90,

  // ※ キー名は旧仕様のまま。画面上の並び（カウンター1〜4）と対応：
  //   カウンター1 = price / labelMaleCustomer
  //   カウンター2 = mainNominationPrice / labelMainNomination
  //   カウンター3 = inhouseNominationPrice / labelInhouseNomination
  //   カウンター4 = femalePrice / labelFemaleCustomer

  // カウンター1 料金
  price1: 3600,
  price2: 7200,
  price3: 10800,

  // カウンター2 料金
  mainNominationPrice1: 2400,
  mainNominationPrice2: 2400,
  mainNominationPrice3: 4800,

  // カウンター3 料金
  inhouseNominationPrice1: 1800,
  inhouseNominationPrice2: 3600,
  inhouseNominationPrice3: 5400,

  // カウンター4 料金（初期値は空欄。計算上は0として扱われる）
  femalePrice1: null,
  femalePrice2: null,
  femalePrice3: null,

  // 表示ラベル（空欄の行は非表示・計算対象外）
  labelMaleCustomer: 'お客様（男性）',
  labelMainNomination: '指名',
  labelInhouseNomination: 'お客様（女性）',
  labelFemaleCustomer: '',

  // カード手数料（%）
  cardFeePercent: 10
};

// ================================
// localStorage キー
// ================================
const LS_KEYS = {
  CURRENT_CHARGE: 'bix_currentCharge',
  CUSTOMER_COUNT: 'bix_customerCount',
  FEMALE_CUSTOMER_COUNT: 'bix_femaleCustomerCount',

  MAIN_NOMINATION_COUNT: 'bix_mainNominationCount',
  INHOUSE_NOMINATION_COUNT: 'bix_inhouseNominationCount',

  NOMINATION_COUNT_OLD: 'bix_nominationCount',

  SETTINGS: 'bix_appSettings',

  // カード手数料 ON/OFF（画面状態）
  CARD_FEE_ENABLED: 'bix_cardFeeEnabled'
};

// 割引額（延長パターンごと）。アプリを閉じると消えるよう sessionStorage に置く（Android版と同じ挙動）
const SS_DISCOUNTS = 'bix_discounts';
const MAX_PATTERN_COUNT = 3;

function loadDiscounts() {
  try {
    const arr = JSON.parse(sessionStorage.getItem(SS_DISCOUNTS) || '[]');
    return Array.from({ length: MAX_PATTERN_COUNT }, (_, i) => {
      const v = parseInt(String(arr[i] ?? ''), 10);
      return isNaN(v) ? 0 : v;
    });
  } catch {
    return Array(MAX_PATTERN_COUNT).fill(0);
  }
}

function saveDiscounts(discounts) {
  sessionStorage.setItem(SS_DISCOUNTS, JSON.stringify(discounts));
}

// ================================
// ユーティリティ
// ================================
function safeGetEl(id) {
  return document.getElementById(id);
}

function loadSettings() {
  const raw = localStorage.getItem(LS_KEYS.SETTINGS);
  if (!raw) return { ...DEFAULT_SETTINGS };

  try {
    const obj = JSON.parse(raw);
    const merged = { ...DEFAULT_SETTINGS, ...obj };

    // 旧設定の移行処理
    if (obj && typeof obj === 'object') {
      if (merged.mainNominationPrice1 == null && obj.nominationPrice1 != null) merged.mainNominationPrice1 = obj.nominationPrice1;
      if (merged.mainNominationPrice2 == null && obj.nominationPrice2 != null) merged.mainNominationPrice2 = obj.nominationPrice2;
      if (merged.mainNominationPrice3 == null && obj.nominationPrice3 != null) merged.mainNominationPrice3 = obj.nominationPrice3;
    }

    merged.cardFeePercent = clampNumber(merged.cardFeePercent, 0, 100);
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  localStorage.setItem(LS_KEYS.SETTINGS, JSON.stringify(settings));
}

function loadInt(key, def) {
  const raw = localStorage.getItem(key);
  if (raw == null) return def;
  const v = parseInt(raw, 10);
  return isNaN(v) ? def : v;
}

function saveString(key, value) {
  localStorage.setItem(key, value);
}

function loadBool(key, def) {
  const raw = localStorage.getItem(key);
  if (raw == null) return def;
  return raw === '1' || raw === 'true';
}

function saveBool(key, value) {
  localStorage.setItem(key, value ? '1' : '0');
}

function formatYen(value) {
  return '¥' + Number(value).toLocaleString('ja-JP');
}

function clampInt(v, min, max) {
  const n = parseInt(String(v), 10);
  if (isNaN(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function clampNumber(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

// ================================
// カード手数料計算
// ================================
const ROUND_UNIT = 100;

function applyCardFee(amount, percent) {
  const p = clampNumber(percent, 0, 100);
  if (p <= 0) return amount;

  // 1. まず計算
  let raw = amount * (1 + p / 100);

  // 2. 誤差対策：一度整数に丸める（13200.0001 -> 13200）
  raw = Math.round(raw);

  // 3. 100円単位で切り上げ
  const rounded = Math.ceil(raw / ROUND_UNIT) * ROUND_UNIT;
  
  return Math.trunc(rounded);
}

// ================================
// 計算ロジック（ベース）
// ================================
// ラベルが空欄の行は画面に表示されないため、その人数は計算に含めない
function isLabelVisible(text) {
  return String(text ?? '').trim() !== '';
}

function calcTotals(settings, state) {
  const { currentCharge } = state;
  // 割引額はカード手数料の前に引く（Android版と同じ順序）
  const discounts = state.discounts ?? [0, 0, 0];
  const customerCount = isLabelVisible(settings.labelMaleCustomer) ? state.customerCount : 0;
  const femaleCustomerCount = isLabelVisible(settings.labelFemaleCustomer) ? state.femaleCustomerCount : 0;
  const mainNominationCount = isLabelVisible(settings.labelMainNomination) ? state.mainNominationCount : 0;
  const inhouseNominationCount = isLabelVisible(settings.labelInhouseNomination) ? state.inhouseNominationCount : 0;

  const total1 = currentCharge +
    (customerCount * settings.price1 +
     femaleCustomerCount * settings.femalePrice1 +
     mainNominationCount * settings.mainNominationPrice1 +
     inhouseNominationCount * settings.inhouseNominationPrice1) -
    discounts[0];

  const total2 = currentCharge +
    (customerCount * settings.price2 +
     femaleCustomerCount * settings.femalePrice2 +
     mainNominationCount * settings.mainNominationPrice2 +
     inhouseNominationCount * settings.inhouseNominationPrice2) -
    discounts[1];

  const total3 = currentCharge +
    (customerCount * settings.price3 +
     femaleCustomerCount * settings.femalePrice3 +
     mainNominationCount * settings.mainNominationPrice3 +
     inhouseNominationCount * settings.inhouseNominationPrice3) -
    discounts[2];

  return { total1, total2, total3 };
}

// ================================
// 状態読み出し
// ================================
function loadState() {
  const mainRaw = localStorage.getItem(LS_KEYS.MAIN_NOMINATION_COUNT);
  const inhouseRaw = localStorage.getItem(LS_KEYS.INHOUSE_NOMINATION_COUNT);

  if (mainRaw == null && inhouseRaw == null) {
    const old = localStorage.getItem(LS_KEYS.NOMINATION_COUNT_OLD);
    if (old != null) {
      const v = parseInt(old, 10);
      const n = isNaN(v) ? 0 : v;
      saveString(LS_KEYS.MAIN_NOMINATION_COUNT, String(n));
      saveString(LS_KEYS.INHOUSE_NOMINATION_COUNT, '0');
    }
  }

  return {
    currentCharge: loadInt(LS_KEYS.CURRENT_CHARGE, 0),
    customerCount: loadInt(LS_KEYS.CUSTOMER_COUNT, 1),
    femaleCustomerCount: loadInt(LS_KEYS.FEMALE_CUSTOMER_COUNT, 0),
    mainNominationCount: loadInt(LS_KEYS.MAIN_NOMINATION_COUNT, 0),
    inhouseNominationCount: loadInt(LS_KEYS.INHOUSE_NOMINATION_COUNT, 0),
    cardFeeEnabled: loadBool(LS_KEYS.CARD_FEE_ENABLED, false),
    discounts: loadDiscounts()
  };
}

// ================================
// UI：ラベル反映（index.html / settings.html 共通）
// ================================
function applyUiLabels(settings) {
  // ラベルの文字をセットしつつ、空なら行ごと隠す関数
  const updateLabelAndVisibility = (labelId, rowId, text) => {
    const el = safeGetEl(labelId);
    const v = String(text ?? '').trim();
    if (el) el.textContent = v;

    const row = safeGetEl(rowId);
    if (row) {
      row.style.display = isLabelVisible(v) ? '' : 'none';
    }
  };

  // index.html の ± 行
  updateLabelAndVisibility('labelMaleCustomer',      'rowMaleCustomer',      settings.labelMaleCustomer);
  updateLabelAndVisibility('labelMainNomination',    'rowMainNomination',    settings.labelMainNomination);
  updateLabelAndVisibility('labelInhouseNomination', 'rowInhouseNomination', settings.labelInhouseNomination);
  updateLabelAndVisibility('labelFemaleCustomer',    'rowFemaleCustomer',    settings.labelFemaleCustomer);

  // settings.html の 見出し
  const setTitle = (id, text) => {
    const el = safeGetEl(id);
    if (el) el.textContent = String(text ?? '').trim();
  };
  setTitle('titleMalePriceTitle', settings.labelMaleCustomer);
  setTitle('titleMainNominationTitle', settings.labelMainNomination);
  setTitle('titleInhouseNominationTitle', settings.labelInhouseNomination);
  setTitle('titleFemalePriceTitle', settings.labelFemaleCustomer);
}

// ================================
// 延長カード生成
// ================================
function createExtensionCard(duration, amount) {
  const card = document.createElement('div');
  card.className = 'card extension-card';
  const labelDiv = document.createElement('div');
  labelDiv.className = 'card-label extension-duration';
  const number = document.createElement('span');
  number.className = 'duration-number';
  number.textContent = String(duration);
  const unit = document.createElement('span');
  unit.className = 'duration-unit';
  unit.textContent = '分延長';
  labelDiv.append(number, unit);
  const amountDiv = document.createElement('div');
  amountDiv.className = 'card-amount';
  amountDiv.textContent = formatYen(amount);
  card.append(labelDiv, amountDiv);
  return card;
}

// ================================
// 文字サイズ自動調整
// カードの高さと横幅の両方に収まる最大サイズまで大きくする。
// 桁が増えて横幅に収まらないときは、横幅に合わせて自動で縮める。
// 延長カードの金額は「現在のお会計」の文字サイズを上限にする。
// ================================
const AMOUNT_LINE_HEIGHT = 1.15; // .card-amount の line-height と同じ
const AMOUNT_WIDTH_MARGIN = 0.97; // 右端で切れないための余裕

// 金額表示を「¥」と数字の span に組み直す（¥は CSS で小さく表示）
function buildAmountSpan(el) {
  const text = el.textContent;
  const span = document.createElement('span');
  span.style.display = 'inline-block';
  span.style.whiteSpace = 'nowrap';
  span.style.flexShrink = '0';
  const yen = document.createElement('span');
  yen.className = 'amount-yen';
  yen.textContent = '¥';
  const digits = document.createElement('span');
  digits.className = 'amount-digits';
  digits.textContent = (text ?? '').replace(/^¥/, '');
  span.append(yen, digits);
  el.replaceChildren(span);
  return span;
}

function contentHeight(el) {
  const style = getComputedStyle(el);
  return el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
}

// maxSize から始めて、横幅に収まらなければ縮める
function fitAmount(el, span, maxSize) {
  let size = Math.max(1, maxSize);
  el.style.fontSize = size + 'px';
  if (span.scrollWidth > el.clientWidth) {
    size *= el.clientWidth / span.scrollWidth * AMOUNT_WIDTH_MARGIN;
    el.style.fontSize = size + 'px';
  }
  return size;
}

function fitAllAmounts() {
  const current = safeGetEl('currentChargeDisplay');
  const extensions = [...document.querySelectorAll('.extension-card .card-amount')];
  const all = [current, ...extensions].filter(Boolean);
  if (all.length === 0) return;

  // 計算中に一瞬ページが短くなっても、スクロール位置がずれないよう覚えておく
  const main = document.querySelector('.app-main');
  const scrollTop = main ? main.scrollTop : 0;

  const spans = new Map(all.map(el => [el, buildAmountSpan(el)]));
  // CSS で決めている基準サイズ（clamp(48px, 15vw, 64px)）。小さい画面でもこれより小さくはしない
  if (current) current.style.fontSize = '';
  const baseSize = current ? parseFloat(getComputedStyle(current).fontSize) : 0;
  // 前回の文字サイズがカードの高さに影響しないよう、いったん小さくしてから測る
  all.forEach(el => { el.style.fontSize = '1px'; });

  let currentSize = Infinity;
  if (current) {
    const card = current.closest('.price-card');
    let maxSize = baseSize;
    if (card) {
      const style = getComputedStyle(current);
      const foot = card.querySelector('.summary-foot');
      const available = contentHeight(card)
        - (foot ? foot.offsetHeight : 0)
        - parseFloat(style.marginTop) - parseFloat(style.marginBottom);
      maxSize = Math.max(baseSize, available / AMOUNT_LINE_HEIGHT);
    }
    currentSize = fitAmount(current, spans.get(current), maxSize);
  }

  // 延長カードどうしは、いちばん小さく収まったサイズにそろえる（見た目を統一）
  const sizes = extensions.map(el => {
    const card = el.closest('.extension-card');
    const maxSize = Math.min(currentSize, contentHeight(card) / AMOUNT_LINE_HEIGHT);
    return fitAmount(el, spans.get(el), maxSize);
  });
  if (sizes.length > 0) {
    const shared = Math.min(...sizes);
    extensions.forEach(el => { el.style.fontSize = shared + 'px'; });
  }
  if (main && main.scrollTop !== scrollTop) main.scrollTop = scrollTop;
}

let amountResizeObserver;
let amountResizeFrame;
function scheduleAmountResize() {
  cancelAnimationFrame(amountResizeFrame);
  amountResizeFrame = requestAnimationFrame(fitAllAmounts);
}
function observeAmountLayout() {
  const main = document.querySelector('.luxury-body .app-main');
  if (!main || amountResizeObserver || !('ResizeObserver' in window)) return;
  amountResizeObserver = new ResizeObserver(scheduleAmountResize);
  amountResizeObserver.observe(main);
}

// ================================
// 1画面：初期化（index.html）
// ================================
function initApp() {
  observeAmountLayout();
  initInputBindings();
  updateCalculator();
}

// ================================
// 割引額の入力欄（index.html）
// 表示中の延長パターンごとに1つ。入力中に作り直すとフォーカスが外れるため、
// パターン数や延長時間が変わったときだけ作り直す。
// ================================
let discountFieldsKey = '';

function renderDiscountFields(settings) {
  const container = safeGetEl('discountFields');
  if (!container) return;

  const count = clampInt(settings.cardCount, 1, MAX_PATTERN_COUNT);
  const durations = [settings.duration1, settings.duration2, settings.duration3].slice(0, count);
  const key = JSON.stringify(durations);
  if (key === discountFieldsKey) return;
  discountFieldsKey = key;

  const discounts = loadDiscounts();
  container.replaceChildren();
  durations.forEach((duration, i) => {
    const id = `discount${i + 1}`;
    const label = document.createElement('label');
    label.className = 'field-label';
    label.htmlFor = id;
    label.textContent = `${duration}分延長の割引額`;

    const input = document.createElement('input');
    input.id = id;
    input.type = 'number';
    input.inputMode = 'numeric';
    input.className = 'field-input right';
    input.value = discounts[i] || '';
    input.addEventListener('input', () => {
      const v = parseInt(String(input.value ?? '').replace(/[^0-9]/g, ''), 10);
      const next = loadDiscounts();
      next[i] = isNaN(v) ? 0 : v;
      saveDiscounts(next);
      updateCalculator();
    });

    container.append(label, input);
  });
}

function updateCalculator() {
  const settings = loadSettings();
  applyUiLabels(settings);
  renderDiscountFields(settings);

  const state = loadState();

  // indexヘッダーのトグル反映
  const toggle = safeGetEl('cardFeeToggle');
  if (toggle) toggle.checked = !!state.cardFeeEnabled;

  const feeOn = !!state.cardFeeEnabled;
  const feePercent = settings.cardFeePercent;
  const feeNote = safeGetEl('cardFeeNote');
  if (feeNote) feeNote.textContent = feeOn ? `カード手数料 ${feePercent}% 適用` : 'カード手数料なし';

  // 金額や枚数が変わったときだけ文字サイズを計算し直す（＋−を押すたびの負荷を減らす）
  let changed = false;

  // 現在の料金表示
  const currentChargeDisplay = safeGetEl('currentChargeDisplay');
  if (currentChargeDisplay) {
    const base = state.currentCharge;
    const shown = feeOn ? applyCardFee(base, feePercent) : base;
    changed = setAmountText(currentChargeDisplay, formatYen(shown)) || changed;
  }

  // 延長カード：枚数と延長時間が同じなら作り直さず、金額だけ書き換える
  const container = safeGetEl('extensionCards');
  if (!container) return;

  const totals = calcTotals(settings, state);
  const count = clampInt(settings.cardCount, 1, MAX_PATTERN_COUNT);
  const cards = [
    [settings.duration1, totals.total1],
    [settings.duration2, totals.total2],
    [settings.duration3, totals.total3]
  ].slice(0, count).map(([duration, total]) => ({
    duration,
    amount: formatYen(feeOn ? applyCardFee(total, feePercent) : total)
  }));

  const key = JSON.stringify(cards.map(c => c.duration));
  if (container.dataset.key !== key) {
    container.dataset.key = key;
    container.replaceChildren(...cards.map(c => createExtensionCard(c.duration, 0)));
    changed = true;
  }
  container.querySelectorAll('.card-amount').forEach((el, i) => {
    changed = setAmountText(el, cards[i].amount) || changed;
  });

  // 文字サイズ調整（描画フレームに合わせて1回だけ実行）
  if (changed) scheduleAmountResize();
}

// 表示中の金額と違うときだけ書き換える。書き換えたら true
function setAmountText(el, text) {
  if (el.dataset.amount === text) return false;
  el.dataset.amount = text;
  el.textContent = text;
  return true;
}

// ================================
// 入力：イベント紐付け（index.html）
// ================================
function initInputBindings() {
  const state = loadState();

  // カード手数料トグル
  const cardFeeToggle = safeGetEl('cardFeeToggle');
  if (cardFeeToggle) {
    cardFeeToggle.checked = !!state.cardFeeEnabled;
    cardFeeToggle.addEventListener('change', () => {
      saveBool(LS_KEYS.CARD_FEE_ENABLED, !!cardFeeToggle.checked);
      updateCalculator();
    });
  }

  // 現在の料金
  const currentChargeInput = safeGetEl('currentChargeInput');
  const currentChargeReset = safeGetEl('currentChargeReset');

  if (currentChargeInput) {
    currentChargeInput.value = state.currentCharge || '';
    currentChargeInput.addEventListener('input', () => {
      const v = parseInt(String(currentChargeInput.value ?? '').replace(/[^0-9]/g, ''), 10);
      saveString(LS_KEYS.CURRENT_CHARGE, String(isNaN(v) ? 0 : v));
      updateCalculator();
    });
  }

  if (currentChargeReset) {
    currentChargeReset.addEventListener('click', () => {
      if (currentChargeInput) currentChargeInput.value = '';
      saveString(LS_KEYS.CURRENT_CHARGE, '0');
      updateCalculator();
    });
  }

  // 割引額のリセット（全パターンを空欄に戻す）
  const discountReset = safeGetEl('discountReset');
  if (discountReset) {
    discountReset.addEventListener('click', () => {
      saveDiscounts(Array(MAX_PATTERN_COUNT).fill(0));
      document.querySelectorAll('#discountFields input').forEach(el => { el.value = ''; });
      updateCalculator();
    });
  }

  // カウンター
  initCounter('customerCount', 'customerInc', 'customerDec', LS_KEYS.CUSTOMER_COUNT, state.customerCount, 0);
  initCounter('mainNominationCount', 'mainNominationInc', 'mainNominationDec', LS_KEYS.MAIN_NOMINATION_COUNT, state.mainNominationCount, 0);
  initCounter('inhouseNominationCount', 'inhouseNominationInc', 'inhouseNominationDec', LS_KEYS.INHOUSE_NOMINATION_COUNT, state.inhouseNominationCount, 0);
  initCounter('femaleCustomerCount', 'femaleInc', 'femaleDec', LS_KEYS.FEMALE_CUSTOMER_COUNT, state.femaleCustomerCount, 0);
}

function initCounter(labelId, incId, decId, storageKey, initialValue, minValue) {
  const label = safeGetEl(labelId);
  const inc = safeGetEl(incId);
  const dec = safeGetEl(decId);

  if (!label || !inc || !dec) return;

  let value = initialValue;

  function update() {
    if (value < minValue) value = minValue;
    label.textContent = value.toString();
    saveString(storageKey, value.toString());
    updateCalculator();
  }

  inc.addEventListener('click', () => { value++; update(); });
  dec.addEventListener('click', () => { value--; update(); });

  update();
}

// ================================
// 設定編集画面（settings.html）
// ================================
function setVal(id, value) {
  const el = safeGetEl(id);
  if (!el) return;
  el.value = String(value ?? '');
}

function bindInt(id, onChange) {
  const el = safeGetEl(id);
  if (!el) return;

  const handler = () => {
    const raw = String(el.value ?? '').replace(/[^0-9]/g, '');
    const v = parseInt(raw, 10);
    onChange(isNaN(v) ? 0 : v);
  };

  el.addEventListener('input', handler);
  el.addEventListener('change', handler);
}

function bindText(id, onChange) {
  const el = safeGetEl(id);
  if (!el) return;

  const handler = () => onChange(String(el.value ?? ''));
  el.addEventListener('input', handler);
  el.addEventListener('change', handler);
}

function initSettingsEditorScreen() {
  const settings = loadSettings();

  // cardCount
  setVal('cardCount', settings.cardCount);
  const cardCountEl = safeGetEl('cardCount');
  if (cardCountEl) {
    cardCountEl.addEventListener('change', () => {
      const v = parseInt(cardCountEl.value, 10);
      const s = loadSettings();
      s.cardCount = clampInt(isNaN(v) ? 1 : v, 1, 3);
      saveSettings(s);

      applyUiLabels(s);
      // CSS側で高さ調整するためパディング設定関数は不要ですが、エラーにならないよう削除済み
    });
  }

  // カード手数料（%）
  setVal('cardFeePercent', settings.cardFeePercent);
  bindInt('cardFeePercent', v => {
    const s = loadSettings();
    s.cardFeePercent = clampInt(v, 0, 100);
    saveSettings(s);
    applyUiLabels(s);
  });

  // 数値項目
  [
    'duration1','duration2','duration3',
    'price1','price2','price3',
    'femalePrice1','femalePrice2','femalePrice3',
    'mainNominationPrice1','mainNominationPrice2','mainNominationPrice3',
    'inhouseNominationPrice1','inhouseNominationPrice2','inhouseNominationPrice3'
  ].forEach(id => setVal(id, settings[id]));

  [
    'duration1','duration2','duration3',
    'price1','price2','price3',
    'femalePrice1','femalePrice2','femalePrice3',
    'mainNominationPrice1','mainNominationPrice2','mainNominationPrice3',
    'inhouseNominationPrice1','inhouseNominationPrice2','inhouseNominationPrice3'
  ].forEach(id => {
    bindInt(id, v => {
      const s = loadSettings();
      s[id] = Math.max(0, v);
      saveSettings(s);
    });
  });

  // ラベル入力
  const labelKeys = [
    'labelMaleCustomer',
    'labelMainNomination',
    'labelInhouseNomination',
    'labelFemaleCustomer'
  ];
  
  labelKeys.forEach(id => setVal(id, settings[id]));
  labelKeys.forEach(id => {
    bindText(id, v => {
      const s = loadSettings();
      s[id] = String(v ?? '').trim();
      saveSettings(s);
      applyUiLabels(s);
    });
  });

  // 初期反映
  applyUiLabels(settings);
}

// ================================
// Service Worker 登録・更新通知（両HTMLで共通）
// ================================
(() => {
  if (!('serviceWorker' in navigator)) return;
  let registration;
  let reloading = false;
  let previousController = navigator.serviceWorker.controller;
  let notice;

  // 登録より先に購読し、初回claimでは再読み込みしない。
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const current = navigator.serviceWorker.controller;
    if (previousController && current !== previousController && !reloading) {
      reloading = true;
      location.reload();
    }
    previousController = current;
  });

  // 入力欄にかぶらないよう、下端に小さく1行で出す。「あとで」で閉じられる
  let dismissed = false;
  function showUpdate() {
    if (!registration?.waiting || notice || dismissed) return;
    notice = document.createElement('div');
    notice.className = 'update-notice';
    notice.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.textContent = '新しいバージョンがあります';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'update-notice-apply';
    button.textContent = '更新する';
    button.addEventListener('click', () => {
      const waiting = registration.waiting;
      if (!waiting) { notice.remove(); notice = null; return; }
      button.disabled = true;
      button.textContent = '更新中…';
      waiting.postMessage({ type: 'SKIP_WAITING' });
      // 切り替え失敗・遅延時も再操作できる。
      setTimeout(() => {
        if (!reloading) {
          button.disabled = false;
          button.textContent = '更新する';
        }
      }, 10000);
    });
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'update-notice-later';
    later.textContent = 'あとで';
    later.addEventListener('click', () => {
      // 次にアプリを開いたときにまた表示する
      dismissed = true;
      notice.remove();
      notice = null;
    });
    notice.append(text, button, later);
    document.body.append(notice);
  }

  function watch(worker) {
    if (!worker) return;
    const changed = () => {
      if (worker.state === 'installed') showUpdate();
      if (worker.state === 'redundant') {
        console.warn('アプリの更新を取得できませんでした。次回オンライン時に再試行します。');
      }
    };
    worker.addEventListener('statechange', changed);
    changed();
  }

  let lastCheck = 0;
  async function checkUpdate() {
    if (!registration || !navigator.onLine || document.hidden) return;
    if (Date.now() - lastCheck < 60000) return;
    lastCheck = Date.now();
    try { await registration.update(); showUpdate(); }
    catch (error) { console.warn('更新確認を次回再試行します。', error); }
  }

  navigator.serviceWorker.register('./service-worker.js', {
    scope: './', updateViaCache: 'none'
  }).then(reg => {
    registration = reg;
    reg.addEventListener('updatefound', () => watch(reg.installing));
    watch(reg.installing);
    showUpdate();
    checkUpdate();
    window.addEventListener('online', checkUpdate);
    window.addEventListener('pageshow', checkUpdate);
    document.addEventListener('visibilitychange', checkUpdate);
    setInterval(checkUpdate, 5 * 60 * 1000);
  }).catch(error => console.warn('Service Workerの登録に失敗しました。', error));
})();


// 画面幅の変化でも大きな金額をカード内に収める。
window.addEventListener('resize', scheduleAmountResize);

// ================================
// 実際に見えている高さで画面を組む
// 一部のAndroid（Galaxyのホーム画面アプリなど）では 100dvh がナビゲーションバーの分まで
// 含んでしまい、下端のカードトグルが見切れるため、実測した高さを --app-height に入れる。
// ================================
function isKeyboardLikelyOpen() {
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return true;
  // フォーカスが外れても、キーボードが閉じきるまでは表示領域が小さいまま
  const vv = window.visualViewport;
  return !!vv && vv.height < window.innerHeight - 100;
}

function syncAppHeight() {
  // 入力中・キーボードが閉じる途中は高さが小さく測れてしまうので、レイアウトを動かさない
  if (isKeyboardLikelyOpen()) return;
  // iPhone でキーボードを閉じたあと画面全体がずれたまま残ることがあるので元に戻す
  if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
  const height = Math.min(window.innerHeight, document.documentElement.clientHeight || Infinity);
  if (height > 0) document.documentElement.style.setProperty('--app-height', height + 'px');
}

// 画面サイズが動いている間は待ち、落ち着いてから測る
let appHeightTimer;
function scheduleAppHeight(delay = 150) {
  clearTimeout(appHeightTimer);
  appHeightTimer = setTimeout(syncAppHeight, delay);
}
syncAppHeight();
window.addEventListener('resize', () => scheduleAppHeight());
window.addEventListener('orientationchange', () => scheduleAppHeight(300));
window.addEventListener('pageshow', () => syncAppHeight());
window.visualViewport?.addEventListener('resize', () => scheduleAppHeight());
// キーボードが閉じるアニメーション（約0.3秒）が終わってから測る。念のため少し後にもう一度
document.addEventListener('focusout', () => {
  scheduleAppHeight(400);
  setTimeout(syncAppHeight, 1000);
});
