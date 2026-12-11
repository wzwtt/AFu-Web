/**
 * AFU 体脂秤网页应用主逻辑：连接、解析、BIA 计算、本地记录、分享写入健康。
 */
(function () {
  'use strict';

  const P = window.AFUProtocol;
  const BIA = window.AFUBIA;
  const I18N = window.AFUI18n;
  const ScaleLink = window.AFUScaleLink;
  const t = (key, vars) => I18N.t(key, vars);

  /* ---------- 存储 ---------- */
  const KEYS = {
    profile: 'afu.profile.v1',
    history: 'afu.history.v1',
    lang: 'afu.lang',
    theme: 'afu.theme',
    adc: 'afu.adc.v1',
    rawlog: 'afu.rawlog.v1',
  };
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* 隐私模式等情况下忽略 */ }
  }

  /* ---------- DOM ---------- */
  const $ = (id) => document.getElementById(id);
  const els = {
    langSelect: $('lang-select'),
    themeToggle: $('theme-toggle'),
    themeIcon: $('theme-icon-path'),
    connStatus: $('conn-status'),
    liveWeight: $('live-weight'),
    liveStable: $('live-stable'),
    liveImp: $('live-impedance'),
    stageRail: $('stage-rail'),
    btnConnect: $('btn-connect'),
    btnDisconnect: $('btn-disconnect'),
    btnDemo: $('btn-demo'),
    debugLog: $('debug-log'),
    btnClearLog: $('btn-clear-log'),
    profileForm: $('profile-form'),
    profileHeight: $('profile-height'),
    profileYear: $('profile-year'),
    resultEmpty: $('result-empty'),
    metrics: $('metrics'),
    resultNote: $('result-note'),
    historyBody: $('history-body'),
    btnShare: $('btn-share'),
    linkShortcut: $('link-shortcut'),
    rawlogCount: $('rawlog-count'),
    btnExportRaw: $('btn-export-raw'),
    btnClearRaw: $('btn-clear-raw'),
    toast: $('toast'),
  };

  /* ---------- 状态 ---------- */
  const state = {
    link: null,
    connected: false,
    liveWeight: 0,
    isStable: false,
    impedance: null,
    rawAdcs: [],
    normalizedAdcs: [],
    z250: null,
    hasSaved: false,
    saveTimer: null,
    profile: null,
    history: [],
    rawLog: [],
    rawLogSaveTimer: null,
  };

  const RAWLOG_LIMIT = 800;

  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
  }

  function log(msg) {
    const time = new Date().toLocaleTimeString(undefined, { hour12: false });
    const line = `[${time}] ${msg}\n`;
    els.debugLog.textContent = (els.debugLog.textContent + line).split('\n')
      .slice(-200).join('\n');
    els.debugLog.scrollTop = els.debugLog.scrollHeight;
  }

  /* ---------- 原始蓝牙数据 dump ---------- */
  /**
   * 记录一帧原始收发数据（环形缓冲，持久化到 localStorage）。
   * @param {'rx'|'tx'} dir 方向（rx=FFB2 通知，tx=写入 FFB1）
   * @param {Uint8Array} bytes 原始字节
   * @param {string|null} kind 解析出的包类型（无法解析记 null）
   * @param {string} source 'ble'=真实蓝牙 / 'sim'=页面内模拟注入
   */
  function recordRaw(dir, bytes, kind, source) {
    if (!bytes) return;
    const entry = {
      t: Date.now(),
      dir,
      hex: P.toHex(bytes),
      len: bytes.length,
      kind: kind == null ? null : kind,
      src: source,
    };
    state.rawLog.push(entry);
    if (state.rawLog.length > RAWLOG_LIMIT) {
      state.rawLog.splice(0, state.rawLog.length - RAWLOG_LIMIT);
    }
    updateRawlogUI();
    clearTimeout(state.rawLogSaveTimer);
    state.rawLogSaveTimer = setTimeout(() => {
      save(KEYS.rawlog, state.rawLog);
    }, 400);
  }

  function updateRawlogUI() {
    if (els.rawlogCount) {
      els.rawlogCount.textContent = t('debug.rawcount', { n: state.rawLog.length });
    }
  }

  function exportRawLog() {
    if (!state.rawLog.length) {
      toast(t('debug.rawempty'));
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      device: state.link && state.link.device ? (state.link.device.name || null) : null,
      protocol: { service: 'FFB0', notify: 'FFB2', write: 'FFB1' },
      entries: state.rawLog,
    };
    download(`afu-raw-dump-${Date.now()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    toast(t('debug.rawexported'));
  }

  function clearRawLog() {
    state.rawLog = [];
    save(KEYS.rawlog, state.rawLog);
    updateRawlogUI();
  }

  /* ---------- 语言 / 主题 ---------- */
  function initLanguage() {
    const pref = load(KEYS.lang, 'auto');
    els.langSelect.value = pref;
    I18N.apply(pref === 'auto' ? I18N.detect() : pref);
    els.langSelect.addEventListener('change', () => {
      const val = els.langSelect.value;
      save(KEYS.lang, val);
      I18N.apply(val === 'auto' ? I18N.detect() : val);
    });
    document.addEventListener('afu:languagechange', () => {
      renderDynamicTexts();
    });
  }

  function effectiveTheme() {
    const attr = document.documentElement.dataset.theme || 'auto';
    if (attr !== 'auto') return attr;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function refreshThemeIcon() {
    const dark = effectiveTheme() === 'dark';
    els.themeIcon.setAttribute('d', dark
      ? 'M14.5 10.5A5.5 5.5 0 0 1 9 3.2 6.5 6.5 0 1 0 14.8 14.6 6.5 6.5 0 0 1 14.5 10.5z'
      : 'M9 2.5a6.5 6.5 0 1 0 6.5 6.5A5.5 5.5 0 0 1 9 2.5z');
  }

  function initTheme() {
    document.documentElement.dataset.theme = load(KEYS.theme, 'auto');
    refreshThemeIcon();
    els.themeToggle.addEventListener('click', () => {
      const order = ['auto', 'light', 'dark'];
      const cur = document.documentElement.dataset.theme || 'auto';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      document.documentElement.dataset.theme = next;
      save(KEYS.theme, next);
      refreshThemeIcon();
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refreshThemeIcon);
  }

  /* ---------- 连接阶段 / 状态 ---------- */
  const STAGES = ['idle', 'connecting', 'connected', 'measuring', 'stable'];
  function setStage(stage) {
    const idx = STAGES.indexOf(stage);
    els.stageRail.querySelectorAll('li').forEach((li) => {
      const name = li.dataset.stage;
      const i = STAGES.indexOf(name);
      li.classList.toggle('now', i === idx);
      li.classList.toggle('done', i < idx);
    });
  }

  function setStatus(key, vars) {
    els.connStatus.textContent = t(key, vars);
  }

  function renderDynamicTexts() {
    if (state.connected) {
      setStatus('status.connected', { name: state.link && state.link.device ? state.link.device.name : '' });
      setStage(state.isStable ? 'stable' : 'connected');
    } else if (state.link && state.link.connecting) {
      setStatus('status.connecting');
      setStage('connecting');
    } else {
      setStatus('status.idle');
      setStage('idle');
    }
    renderHistory();
    renderMetrics(state.history[0]);
  }

  /* ---------- 实时读数 ---------- */
  function setLive(weight, stable, imp) {
    els.liveWeight.textContent = weight > 0 ? weight.toFixed(1) : '--.-';
    els.liveStable.textContent = stable
      ? t('live.stable')
      : (weight > 0 ? t('live.fluctuating') : '—');
    els.liveImp.textContent = imp != null ? `${Math.round(imp)} ${t('unit.ohm')}` : '—';
  }

  /* ---------- 资料 ---------- */
  function ageOf(birthYear, now = new Date()) {
    return now.getFullYear() - birthYear;
  }

  function currentProfile() {
    const p = state.profile;
    if (!p) return null;
    return {
      heightCm: p.heightCm,
      sex: p.sex,
      birthYear: p.birthYear,
      age: ageOf(p.birthYear),
    };
  }

  function initProfile() {
    const p = load(KEYS.profile, null);
    if (p && p.heightCm && p.sex && p.birthYear) {
      state.profile = p;
      els.profileHeight.value = p.heightCm;
      els.profileYear.value = p.birthYear;
      const radio = els.profileForm.querySelector(`input[name="sex"][value="${p.sex}"]`);
      if (radio) radio.checked = true;
    }
    els.profileForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const height = Number(els.profileHeight.value);
      const year = Number(els.profileYear.value);
      const sexInput = els.profileForm.querySelector('input[name="sex"]:checked');
      if (!height || height < 50 || height > 250 || !year || year < 1900
        || year > new Date().getFullYear() || !sexInput) {
        toast(t('profile.incomplete'));
        return;
      }
      state.profile = { heightCm: height, sex: sexInput.value, birthYear: year };
      save(KEYS.profile, state.profile);
      toast(t('profile.saved'));
      // 连接中即时补发 D0 资料，让秤能测量阻抗。
      if (state.link && state.connected) state.link.sendProfile(currentProfile());
    });
  }

  /* ---------- 蓝牙连接 ---------- */
  async function connect() {
    if (state.link) return;
    if (!ScaleLink.supported) {
      setStatus('status.unsupported');
      toast(t('status.unsupported'));
      return;
    }
    const link = new ScaleLink();
    link.onState = (s) => {
      if (s === 'connected') {
        state.connected = true;
        state.hasSaved = false;
        els.btnConnect.hidden = true;
        els.btnDisconnect.hidden = false;
        renderDynamicTexts();
        if (state.profile) link.sendProfile(currentProfile());
      } else if (s === 'disconnected') {
        state.connected = false;
        state.link = null;
        state.liveWeight = 0;
        state.isStable = false;
        state.impedance = null;
        state.z250 = null;
        state.rawAdcs = [];
        state.normalizedAdcs = [];
        state.hasSaved = false;
        els.btnConnect.hidden = false;
        els.btnDisconnect.hidden = true;
        setLive(0, false, null);
        setStatus('status.disconnected');
        setStage('idle');
      } else if (s === 'connecting') {
        setStatus('status.connecting');
        setStage('connecting');
      }
    };
    link.onNotify = (packet, bytes) => handlePacket(packet, bytes, 'ble');
    link.onLog = log;
    link.onTx = (bytes) => recordRaw('tx', bytes, null, 'ble');
    state.link = link;
    try {
      await link.connect();
    } catch (err) {
      state.link = null;
      if (err && (err.name === 'NotFoundError')) {
        setStatus('status.denied');
      } else if (err && (err.name === 'NotAllowedError')) {
        setStatus('status.denied');
      } else {
        const msg = (err && err.message) || String(err);
        log(`连接失败：${msg}`);
        setStatus('status.connectfail', { msg });
      }
      setStage('idle');
      els.btnConnect.hidden = false;
      els.btnDisconnect.hidden = true;
    }
  }

  /* ---------- 报文处理（真实与模拟共用） ---------- */
  function handlePacket(packet, bytes, source) {
    const src = source || 'ble';
    if (bytes) {
      log(`RX ${P.toHex(bytes)}`);
      recordRaw('rx', bytes, packet ? packet.kind : null, src);
    }
    if (!packet) { log('无法解析的帧'); return; }

    if (packet.kind === 'weight') {
      const w = packet.weight || 0;
      const stable = !!packet.stable;
      state.liveWeight = w;
      state.isStable = stable;
      if (w < 1) {
        // 离秤：解锁下一次保存。
        state.hasSaved = false;
        state.impedance = null;
        state.z250 = null;
        state.rawAdcs = [];
        state.normalizedAdcs = [];
      }
      // 诊断探针：D5 包内偶见疑似阻抗字段（BIA 未开始时为无效数据），只记录展示，绝不采用。
      if (packet.d5ProbeImpedance != null) {
        log(`D5 探针字节 8-9 = 0x${packet.d5ProbeImpedance.toString(16)}（不采用：BIA 未开始时为无效字段）`);
      }
      setLive(w, stable, state.impedance);
      setStage(stable ? 'stable' : 'measuring');
      setStatus(stable ? 'status.stable' : 'status.measuring');
      if (stable && w > 0) tryFinishMeasurement();
    } else if (packet.kind === 'impedance') {
      const adcs = packet.adcs || [];
      const weightForNorm = (packet.adcWeight > 0 ? packet.adcWeight : state.liveWeight) || 0;
      const normalized = P.normalizeImpedances(adcs, weightForNorm);
      state.rawAdcs = adcs;
      state.normalizedAdcs = normalized;
      // 双频归位：生理上 Z(50kHz) > Z(250kHz)，有效值中较大者为 z50。
      const valid = normalized.filter((v) => v >= 100 && v <= 1500);
      if (valid.length > 0) {
        state.impedance = Math.max.apply(null, valid);
        state.z250 = Math.min.apply(null, valid);
      } else {
        log(`D6 阻抗包无有效值（原始 ${adcs.join(', ')} → 归一化 ${normalized.join(', ')}），忽略`);
      }
      log(`ADC 原始 ${adcs.join(', ')} → 归一化 ${normalized.join(', ')}，Z50=${state.impedance != null ? state.impedance : '—'}，Z250=${state.z250 != null ? state.z250 : '—'}`);
      setLive(state.liveWeight, state.isStable, state.impedance);
      if (state.isStable && state.liveWeight > 0 && state.impedance != null) tryFinishMeasurement();
    } else if (packet.kind === 'history') {
      log('历史包 D8：暂不导入');
    }
  }

  function tryFinishMeasurement() {
    if (state.hasSaved || !state.profile) return;
    if (state.impedance != null) {
      finishMeasurement();
      return;
    }
    // 已稳定但未等到 D6 阻抗（穿袜/D0 未被接受）：提示等待，最多 8 秒后以回退公式保存体重。
    setStatus('status.waitimp');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      if (!state.hasSaved && state.isStable && state.liveWeight > 0) {
        finishMeasurement();
      }
    }, 8000);
  }

  function finishMeasurement() {
    clearTimeout(state.saveTimer);
    state.hasSaved = true;
    const profile = currentProfile();
    const comp = BIA.computeBodyComposition({
      weight: state.liveWeight,
      adcs: state.normalizedAdcs && state.normalizedAdcs.length ? state.normalizedAdcs : null,
      impedance: state.impedance,
      heightCm: profile.heightCm,
      age: profile.age,
      sex: profile.sex,
    });
    const rec = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      date: new Date().toISOString(),
      weight: Math.round(state.liveWeight * 10) / 10,
      impedance: comp.impedance,
      z50: comp.z50,
      z250: comp.z250,
      bmi: comp.bmi,
      bodyFat: comp.bodyFat,
      refBodyFat: comp.refBodyFat,
      refAlgorithm: comp.refAlgorithm,
      leanMass: comp.leanMass,
      muscleMass: comp.muscleMass,
      boneMass: comp.boneMass,
      waterPercent: comp.waterPercent,
      proteinPercent: comp.proteinPercent,
      algorithm: comp.algorithm,
      rawAdcs: state.rawAdcs,
    };
    state.history.unshift(rec);
    save(KEYS.history, state.history);
    renderMetrics(rec);
    renderHistory();
    updateShareLink(rec);
    toast(rec.impedance != null ? t('toast.saved') : t('toast.fallback'));
    log(`已保存：${rec.weight} kg，Z50 ${rec.z50 != null ? rec.z50 : '无'}${rec.z250 != null ? ` / Z250 ${rec.z250}` : ''}，算法 ${rec.algorithm}，体脂 ${rec.bodyFat}%（文献参考 ${rec.refAlgorithm}：${rec.refBodyFat}%）`);
  }

  /* ---------- 结果展示 ---------- */
  function renderMetrics(rec) {
    const wrap = els.metrics;
    if (!rec) {
      wrap.hidden = true;
      wrap.textContent = '';
      els.resultNote.hidden = true;
      els.resultEmpty.hidden = false;
      return;
    }
    els.resultEmpty.hidden = true;
    els.resultNote.hidden = false;
    if (rec.algorithm === 'xiaomi_s400_fw') {
      els.resultNote.textContent = t('result.fwref', { ref: rec.refBodyFat });
    } else if (rec.algorithm === 'segal_1988') {
      els.resultNote.textContent = t('result.segal');
    } else {
      els.resultNote.textContent = t('result.estimates');
    }
    const items = [
      ['metric.weight', rec.weight, t('unit.kg')],
      ['metric.bmi', rec.bmi, ''],
      ['metric.fat', rec.bodyFat, '%'],
      ['metric.lean', rec.leanMass, t('unit.kg')],
      ['metric.water', rec.waterPercent, '%'],
      ['metric.muscle', rec.muscleMass, t('unit.kg')],
      ['metric.bone', rec.boneMass, t('unit.kg')],
      ['metric.protein', rec.proteinPercent, '%'],
    ];
    if (rec.impedance != null) items.push(['metric.imp', rec.impedance, t('unit.ohm')]);
    wrap.innerHTML = '';
    items.forEach(([key, value, unit]) => {
      const div = document.createElement('div');
      div.className = 'metric';
      const label = document.createElement('span');
      label.className = 'metric-label';
      label.textContent = t(key);
      const valueEl = document.createElement('span');
      valueEl.className = 'metric-value';
      valueEl.textContent = String(value);
      if (unit) {
        const u = document.createElement('span');
        u.className = 'metric-unit';
        u.textContent = unit;
        valueEl.appendChild(u);
      }
      div.appendChild(label);
      div.appendChild(valueEl);
      wrap.appendChild(div);
    });
    wrap.hidden = false;
  }

  /* ---------- 历史记录 ---------- */
  function fmtDate(iso) {
    try {
      return new Intl.DateTimeFormat(I18N.locale, {
        dateStyle: 'short', timeStyle: 'short',
      }).format(new Date(iso));
    } catch (e) {
      return iso;
    }
  }

  function renderHistory() {
    const wrap = els.historyBody;
    wrap.innerHTML = '';
    if (!state.history.length) {
      const p = document.createElement('p');
      p.className = 'empty-note';
      p.textContent = t('history.empty');
      wrap.appendChild(p);
      return;
    }

    const tools = document.createElement('div');
    tools.className = 'history-tools';
    const mkBtn = (labelKey, cls, handler) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${cls}`;
      b.textContent = t(labelKey);
      b.addEventListener('click', handler);
      return b;
    };
    tools.appendChild(mkBtn('export.csv', 'btn-secondary', exportCsv));
    tools.appendChild(mkBtn('export.json', 'btn-secondary', exportJson));
    const clearBtn = mkBtn('history.clear', 'btn-danger', (e) => {
      armTwoStepConfirm(e.currentTarget, t('history.confirmClear2'), clearHistory);
    });
    tools.appendChild(clearBtn);
    wrap.appendChild(tools);

    const tableWrap = document.createElement('div');
    tableWrap.className = 'table-wrap';
    const table = document.createElement('table');
    table.className = 'records';
    const cols = [
      ['history.date', (r) => fmtDate(r.date), 'left'],
      ['history.weight', (r) => `${r.weight}`, 'right'],
      ['history.impedance', (r) => (r.impedance != null ? `${r.impedance}` : '—'), 'right'],
      ['history.bmi', (r) => `${r.bmi}`, 'right'],
      ['history.fat', (r) => `${r.bodyFat}`, 'right'],
      ['history.lean', (r) => `${r.leanMass}`, 'right'],
    ];
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    cols.forEach(([key]) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = t(key);
      headRow.appendChild(th);
    });
    const thShare = document.createElement('th');
    thShare.scope = 'col';
    thShare.textContent = t('history.share');
    headRow.appendChild(thShare);
    const thDel = document.createElement('th');
    thDel.scope = 'col';
    thDel.textContent = t('history.del');
    headRow.appendChild(thDel);
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    state.history.slice(0, 200).forEach((rec) => {
      const tr = document.createElement('tr');
      cols.forEach(([, fn]) => {
        const td = document.createElement('td');
        td.textContent = fn(rec);
        tr.appendChild(td);
      });
      const tdShare = document.createElement('td');
      tdShare.className = 'share-cell';
      const share = document.createElement('button');
      share.type = 'button';
      share.className = 'btn-icon';
      share.setAttribute('aria-label', `${t('history.share')} ${fmtDate(rec.date)}`);
      share.title = t('history.share');
      share.innerHTML = '<svg width="16" height="16" viewBox="0 0 18 18" fill="none"' +
        ' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"' +
        ' aria-hidden="true" focusable="false"><path d="M9 11.5V2.5M6.2 5.1 9 2.5l2.8 2.6"/>' +
        '<path d="M4 9v6.5h10V9"/></svg>';
      share.addEventListener('click', () => shareRecord(rec));
      tdShare.appendChild(share);
      tr.appendChild(tdShare);
      const tdDel = document.createElement('td');
      tdDel.className = 'delete-cell';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-icon';
      del.setAttribute('aria-label', `${t('history.del')} ${fmtDate(rec.date)}`);
      del.textContent = '×';
      del.addEventListener('click', (e) => {
        armTwoStepConfirm(e.currentTarget, t('history.confirmDel2'), () => {
          state.history = state.history.filter((r) => r.id !== rec.id);
          save(KEYS.history, state.history);
          renderHistory();
          toast(t('toast.deleted'));
        });
      });
      tdDel.appendChild(del);
      tr.appendChild(tdDel);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    wrap.appendChild(tableWrap);

    // 趋势折线
    const sparkWrap = document.createElement('div');
    sparkWrap.className = 'sparkline-wrap';
    const label = document.createElement('p');
    label.className = 'card-sub';
    label.textContent = t('history.trend');
    sparkWrap.appendChild(label);
    sparkWrap.appendChild(sparkline(state.history.slice(0, 30)));
    wrap.appendChild(sparkWrap);
  }

  function sparkline(records) {
    // records 为新→旧，折线按旧→新绘制。左右各留 6px 内边距，避免端点触边裁切。
    const data = records.slice().reverse().map((r) => r.weight);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 600 64');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('history.trend'));
    if (data.length === 0) return svg;
    const min = Math.min(...data);
    const max = Math.max(...data);
    const span = max - min || 1;
    const PAD = 10;
    const step = data.length > 1 ? (600 - PAD * 2) / (data.length - 1) : 0;
    const points = data.map((v, i) => {
      const x = PAD + i * step;
      const y = 56 - ((v - min) / span) * 44;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    polyline.setAttribute('points', points.join(' '));
    polyline.setAttribute('fill', 'none');
    polyline.setAttribute('stroke', 'var(--accent)');
    polyline.setAttribute('stroke-width', '2');
    polyline.setAttribute('stroke-linecap', 'round');
    polyline.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(polyline);
    const last = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    last.setAttribute('cx', points[points.length - 1].split(',')[0]);
    last.setAttribute('cy', points[points.length - 1].split(',')[1]);
    last.setAttribute('r', '2.5');
    last.setAttribute('fill', 'var(--accent)');
    svg.appendChild(last);
    return svg;
  }

  /* ---------- 页面内两步确认（不依赖原生 confirm：Flatpak 等沙箱浏览器会吞掉原生对话框） ---------- */
  function armTwoStepConfirm(btn, armedText, action) {
    if (btn.dataset.armed === '1') {
      btn.dataset.armed = '';
      action();
      return;
    }
    btn.dataset.armed = '1';
    btn.dataset.origText = btn.textContent;
    btn.textContent = armedText;
    btn.classList.add('btn-armed');
    setTimeout(() => {
      if (btn.isConnected && btn.dataset.armed === '1') {
        btn.dataset.armed = '';
        btn.textContent = btn.dataset.origText;
        btn.classList.remove('btn-armed');
      }
    }, 4000);
  }

  function clearHistory() {
    state.history = [];
    save(KEYS.history, state.history);
    renderHistory();
    renderMetrics(null);
    toast(t('toast.deleted'));
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv() {
    const header = ['date', 'weight_kg', 'impedance_ohm', 'bmi', 'body_fat_percent',
      'lean_mass_kg', 'muscle_kg', 'water_percent', 'bone_kg', 'protein_percent', 'algorithm'];
    const rows = state.history.map((r) => [
      r.date, r.weight, r.impedance == null ? '' : r.impedance, r.bmi, r.bodyFat,
      r.leanMass, r.muscleMass, r.waterPercent, r.boneMass, r.proteinPercent, r.algorithm,
    ]);
    const csv = '\ufeff' + [header, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    download('afu-scale-history.csv', csv, 'text/csv;charset=utf-8');
  }

  function exportJson() {
    download('afu-scale-history.json', JSON.stringify(state.history, null, 2), 'application/json');
  }

  /* ---------- 分享写入健康 ---------- */
  function sharePayload(rec) {
    return {
      v: 1,
      source: 'AFU-Web',
      date: rec.date,
      unit: 'kg',
      weight: rec.weight,
      bmi: rec.bmi,
      bodyFat: rec.bodyFat,
      leanMass: rec.leanMass,
      impedance: rec.impedance,
      muscleMass: rec.muscleMass,
      waterPercent: rec.waterPercent,
      boneMass: rec.boneMass,
      proteinPercent: rec.proteinPercent,
    };
  }

  function updateShareLink(rec) {
    if (!rec) { els.linkShortcut.hidden = true; return; }
    const text = JSON.stringify(sharePayload(rec));
    els.linkShortcut.href = `shortcuts://run-shortcut?name=${encodeURIComponent('AFU Health')}&input=text&text=${encodeURIComponent(text)}`;
    els.linkShortcut.hidden = false;
  }

  /** 分享指定记录（供顶部按钮与每行分享按钮共用）。 */
  async function shareRecord(rec) {
    if (!rec) {
      toast(t('share.empty'));
      return;
    }
    const text = JSON.stringify(sharePayload(rec));
    updateShareLink(rec);
    if (navigator.share) {
      try {
        await navigator.share({ title: t('brand.name'), text });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') {
          toast(t('share.cancelled'));
          return;
        }
        // 其他错误继续走剪贴板回退。
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(t('share.copied'));
    } catch (e) {
      // 无剪贴板权限：至少把快捷指令直开链接亮出来。
      toast(t('share.hint'));
    }
  }

  /* ---------- 模拟测量（无秤演示 / 自测） ---------- */
  function simulateMeasurement() {
    if (!state.profile) {
      toast(t('profile.incomplete'));
      return;
    }
    state.hasSaved = false;
    state.impedance = null;
    state.z250 = null;
    state.rawAdcs = [];
    state.normalizedAdcs = [];
    log('—— 模拟测量开始 ——');
    const steps = [[66.9, false], [67.3, false], [67.4, false], [67.4, true]];
    let delay = 0;
    steps.forEach(([w, stable]) => {
      delay += 500;
      setTimeout(() => {
        const bytes = P.encodeWeightPacket(w, stable, null);
        handlePacket(P.parsePacket(bytes), bytes, 'sim');
      }, delay);
    });
    delay += 700;
    setTimeout(() => {
      // 双频模拟：Z50=500，Z250=460（低频恒大于高频）。
      const bytes = P.encodeImpedancePacket([500, 460], 67.4);
      handlePacket(P.parsePacket(bytes), bytes, 'sim');
      toast(t('toast.demo'));
    }, delay);
  }

  /* ---------- 初始化 ---------- */
  function init() {
    state.history = load(KEYS.history, []);
    if (!Array.isArray(state.history)) state.history = [];
    state.rawLog = load(KEYS.rawlog, []);
    if (!Array.isArray(state.rawLog)) state.rawLog = [];
    initLanguage();
    initTheme();
    initProfile();

    if (!ScaleLink.supported) {
      setStatus('status.unsupported');
    } else {
      setStatus('status.idle');
    }
    setStage('idle');
    setLive(0, false, null);

    els.btnConnect.addEventListener('click', connect);
    els.btnDisconnect.addEventListener('click', async () => {
      if (state.link) {
        try { await state.link.disconnect(); } catch (e) { /* 忽略 */ }
      }
    });
    els.btnDemo.addEventListener('click', simulateMeasurement);
    els.btnShare.addEventListener('click', () => shareRecord(state.history[0]));
    els.btnClearLog.addEventListener('click', () => {
      els.debugLog.textContent = '';
    });
    if (els.btnExportRaw) els.btnExportRaw.addEventListener('click', exportRawLog);
    if (els.btnClearRaw) els.btnClearRaw.addEventListener('click', clearRawLog);

    renderHistory();
    renderMetrics(state.history[0]);
    updateShareLink(state.history[0]);
    updateRawlogUI();

    log('应用初始化完成。协议：FFB0 / FFB2 通知 / FFB1 写入；阻抗仅取自 D6 包。');
  }

  window.addEventListener('DOMContentLoaded', init);
})();
