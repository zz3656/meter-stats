// ===== 占比饼图(单日/月度) =====
// 从 render_charts.js 拆出,负责 4 块表占比饼图渲染。
// 依赖:render_charts.js(必须在之前加载,因为 dailyPieChart 等全局变量在此处定义与使用)。
//   - renderTrendChart() 中也会触发 renderDailyPie()
//   - renderMonthlyPie() 由 features_utilities.js 调用

// 饼图实例
let dailyPieChart = null;
let _monthlyPieChart = null;
let monthlyPieChart = null;

// 计算某月饼图数据(某月内首/末抄表 + 期间充电)
function calcMonthPie(monthReadings, charges) {
  if (!monthReadings || monthReadings.length < 2) return null;
  const first = monthReadings[0], last = monthReadings[monthReadings.length - 1];
  // ⚠️ 读表值必须走 meterValue:自定义表存在 row.meters 里,直接 first[k] 得到
  //    undefined → NaN → 整个饼图 NaN%(2 表门店/加了自定义表的门店都中招)。
  //    某块表这段没抄全 → 记 0,不参与占比(以前 NaN 会把合计也带成 NaN)。
  const usage = (window.METER_KEYS || []).map(k => {
    const a = meterValue(first, k), b = meterValue(last, k);
    if (a == null || b == null) return 0;
    const delta = realKwh(a - b, k);
    const charged = sumChargesBetween(charges, k, first.date, last.date);
    const v = delta + charged;
    return isFinite(v) ? Math.max(v, 0) : 0;
  });
  const total = usage.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  return { usage, total, first, last };
}

// 通用:画一个饼图到 canvasId,setChart 回调保存 chart 引用
function drawPieChart(canvasId, data, setChart) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  // Chart.js 现在是 defer 加载的:CDN 慢或挂掉时这里可能还没 Chart。
  // 有图没图画不出来都没关系,但**不能让异常冒出去**把后续渲染一起掐断。
  if (typeof Chart === 'undefined') return;
  const ctx = canvas.getContext('2d');
  const labels = (window.METER_KEYS || []).map((k, i) => {
    const pct = data.total > 0 ? (data.usage[i] / data.total * 100).toFixed(1) : 0;
    return `${LABELS(k)} (${pct}%)`;
  });
  const chart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: data.usage,
        backgroundColor: (window.METER_KEYS || []).map(k => COLORS(k)),
        borderWidth: 2,
        borderColor: cssVar('--chart-border', 'rgba(0,0,0,0.08)'),
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'right', labels: { boxWidth: 12, font: { size: 12 } } },
        tooltip: {
          callbacks: {
            label: (c) => {
              const v = c.parsed;
              const pct = data.total > 0 ? (v / data.total * 100).toFixed(1) : 0;
              return `${c.label.split(' (')[0]}: ${v.toFixed(1)} 度 (${pct}%)`;
            },
          },
        },
      },
    },
  });
  if (setChart) setChart(chart);
  return chart;
}

// 单日占比饼图:从单天汇报下拉联动
function renderDailyPie(dateStr) {
  const wrap = document.getElementById('daily-pie-wrap');
  const summaryEl = document.getElementById('daily-pie-summary');
  if (!wrap || !summaryEl) return;

  const readings = CURRENT_READINGS.filter(r => rowHasMeterValues(r));
  if (!dateStr || readings.length < 2) {
    wrap.style.display = 'none';
    return;
  }

  // 找到包含该日的前后两次抄表
  const sorted = [...readings].sort((a, b) => a.date.localeCompare(b.date));
  let prev = null, next = null;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].date <= dateStr) prev = sorted[i];
    if (sorted[i].date > dateStr) { next = sorted[i]; break; }
  }
  if (!prev || !next) {
    wrap.style.display = 'none';
    return;
  }

  // 计算 prev → next 区间,按天数均摊到 prev 日(与单天汇报口径一致)
  const days = Math.max(1, Math.round((new Date(next.date) - new Date(prev.date)) / 86400000));
  const usage = (window.METER_KEYS || []).map(k => {
    const a = meterValue(prev, k), b = meterValue(next, k);
    if (a == null || b == null) return 0;
    const delta = realKwh(a - b, k);
    const charged = sumChargesBetween(CURRENT_CHARGES, k, prev.date, next.date);
    const v = (delta + charged) / days;
    return isFinite(v) ? Math.max(v, 0) : 0;
  });
  const total = usage.reduce((a, b) => a + b, 0);

  wrap.style.display = '';
  const pct = (i) => total > 0 ? (usage[i] / total * 100).toFixed(1) : '0';
  // 明细行必须与扇区同源:写死 4 表时,2 表门店会出现「图 2 项、明细 4 行」,
  // 而 usage 是按 METER_KEYS 算的 → 多出来的行读 undefined 直接抛 TypeError。
  const KEYS = window.METER_KEYS || [];
  const rowHtml = (k, i) =>
    '<div class="day-detail-row">' +
      '<span class="dot" style="background:' + COLORS(k) + '"></span>' +
      '<span class="day-detail-name">' + LABELS(k) + '</span>' +
      '<span class="day-detail-kwh">' + usage[i].toFixed(1) + ' 度</span>' +
      '<span class="day-detail-pct">' + pct(i) + '%</span>' +
    '</div>';

  summaryEl.innerHTML =
    KEYS.map((k, i) => rowHtml(k, i)).join('') +
    '<div class="day-detail-total"><span>合计</span><span>' + total.toFixed(1) + ' 度</span></div>';

  if (dailyPieChart) { dailyPieChart.destroy(); dailyPieChart = null; }
  drawPieChart('chart-daily-pie', { usage, total }, c => dailyPieChart = c);
}

// 月度占比饼图(月度报告页):从「选择月份」下拉联动
function renderMonthlyPie(monthKey) {
  const wrap = document.getElementById('monthly-pie-wrap');
  const summaryEl = document.getElementById('monthly-pie-summary');
  if (!wrap || !summaryEl) return;

  const readings = CURRENT_READINGS.filter(r => rowHasMeterValues(r));
  const data = calcMonthPie(readings.filter(r => r.date.startsWith(monthKey)), CURRENT_CHARGES);

  if (!data) {
    wrap.style.display = 'none';
    return;
  }
  wrap.style.display = '';

  const pct = (i) => data.total > 0 ? (data.usage[i] / data.total * 100).toFixed(1) : '0';
  // 明细行必须与扇区同源:写死 4 表时,2 表门店会出现「图 2 项、明细 4 行」,
  // 而 usage 是按 METER_KEYS 算的 → 多出来的行读 undefined 直接抛 TypeError。
  const KEYS = window.METER_KEYS || [];
  summaryEl.innerHTML =
    KEYS.map((k, i) =>
      '<div class="day-detail-row">' +
        '<span class="dot" style="background:' + COLORS(k) + '"></span>' +
        '<span class="day-detail-name">' + LABELS(k) + '</span>' +
        '<span class="day-detail-kwh">' + data.usage[i].toFixed(1) + ' 度</span>' +
        '<span class="day-detail-pct">' + pct(i) + '%</span>' +
      '</div>'
    ).join('') +
    '<div class="day-detail-total"><span>合计</span><span>' +
      data.total.toFixed(1) + ' 度 · ¥' + (data.total * ELECTRICITY_PRICE).toFixed(2) + '</span></div>';

  if (monthlyPieChart) { monthlyPieChart.destroy(); monthlyPieChart = null; }
  drawPieChart('chart-monthly-pie', data, c => monthlyPieChart = c);
}

// 兼容旧入口(旧代码可能仍引用)
function renderPieChart() {
  // 旧的独立占比页已删除,不再做任何事
}
