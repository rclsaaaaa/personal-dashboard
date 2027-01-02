const $ = selector => document.querySelector(selector);
const dashboard = $('#dashboard');
const sample = $('#sample');
const main = $('main');
const balances = $('#balances');

// スマホでは右下の2項目を分け、Tab移動と読み上げも表示順に揃える。
function syncLayout() {
  const phone = getComputedStyle(main).getPropertyValue('--single').trim() === '1';
  const focused = document.activeElement;
  if (phone && balances.childElementCount) {
    $('#agenda').after($('#cash'));
    $('#weight').after($('#quota'));
    main.append($('#week'));
  } else if (!phone && !balances.childElementCount) {
    balances.append($('#cash'), $('#quota'));
    main.prepend($('#week'));
  } else if (!phone && main.firstElementChild.id !== 'week') {
    main.prepend($('#week'));
  }
  if (main.contains(focused) && focused !== document.activeElement) {
    focused.focus({preventScroll:true});
  }
}
new ResizeObserver(syncLayout).observe(main);

const days = '月火水木金土日';
const meeting = ['10:00', '11:00', '週次ミーティング'];
const events = [
  [meeting],
  [['18:30', '19:30', 'ヨガ']],
  [['08:00', '08:30', '朝の散歩'], ['09:00', '10:00', '企画レビュー'], ['19:00', '20:00', 'ジム']],
  [['終日', null, '資源ごみ'], ['14:00', '15:00', '定期健診']],
  [['16:00', '17:00', '']],
  [['終日', null, '温泉旅行'], ['09:30', '11:00', '新幹線']],
  [['終日', null, '温泉旅行']],
];
let week = 0;
let period = 30;
let minute = 0;
const clock = () => '09:' + String(minute).padStart(2, '0');

function date(offset) {
  const d = new Date(2027, 5, 14 + offset);
  return `${d.getMonth()+1}/${d.getDate()}`;
}

function schedule(day) {
  if (sample.value === 'empty' || (day === 2 && sample.value === 'noEvents')) return [];
  if (day === 2 && sample.value === 'busy') return [
    ...events[2].slice(0,2),
    ['11:00','12:00','来月の旅行に向けた交通手段と宿泊先の最終確認・予約内容の共有'],
    ['13:00','14:00','打ち合わせ'], ['15:00','15:30','荷物の受け取り'], events[2][2]
  ];
  return events[day] ?? (day % 7 === 0 ? [meeting] : []);
}

function heading(name, action = '') {
  return `<div class="heading"><h2>${name}</h2>${action}</div>`;
}

function link(service) {
  return `<button class="link" data-service="${service}">${service} ↗</button>`;
}

function failure(name) {
  return `<p class="error" role="alert">${name}を取得できませんでした。</p><button data-retry>再試行</button>`;
}

// モックの基準日は6/16（水）。終日予定は当日中、終了済みにしない。
function eventList(day, compact = false) {
  const rows = schedule(day).map(([start,end,title]) => {
    const past = day < 2 || (day === 2 && end && end <= clock());
    const current = day === 2 && end && start <= clock() && !past;
    const state = past ? 'past' : current ? 'current' : '';
    const note = current ? '進行中' : day === 2 && past ? '終了' : '';
    return `<div class="event ${state}"><span class="time">${start}</span>
      <span class="subject">${title || '予定あり'}</span>${note ? `<small>${note}</small>` : ''}</div>`;
  });
  if (compact && rows.length > 3) {
    return rows.slice(0,2).join('') + `<details><summary>ほか${rows.length-2}件</summary>${rows.slice(2).join('')}</details>`;
  }
  return rows.join('') || '<small>予定なし</small>';
}

function calendar() {
  const controls = `<div class="buttons">
    <button data-move="-1" aria-label="前週">‹</button>
    <button data-move="0">今週</button>
    <button data-move="1" aria-label="翌週">›</button></div>`;
  const title = heading('週間予定', controls + link('カレンダー'));
  if (sample.value === 'agendaError') return title + failure('週間予定');
  const columns = [...days].map((label, i) => {
    const day = week * 7 + i;
    return `<div class="day ${day === 2 ? 'today' : ''}">
      <b ${day === 2 ? 'aria-current="date"' : ''}>${date(day)} ${label}</b>
      <div>${eventList(day,true)}</div></div>`;
  });
  return title + `<div class="calendar">${columns.join('')}</div>`;
}

function agenda() {
  const title = heading('今日・明日', link('カレンダー'));
  if (sample.value === 'agendaError') return title + failure('予定');
  return title + [2,3].map(day =>
    `<div class="agenda-day"><h3>${day === 2 ? '今日' : '明日'}<small>${date(day)}（${days[day]}）</small></h3>
      ${eventList(day)}</div>`
  ).join('');
}

const values = Array.from({length:104}, (_,i) =>
  i === 91 ? null : +(66.4 - i*.022 + Math.sin(i*1.7)*.38 + Math.cos(i*.32)*.34).toFixed(1));

function weight() {
  const title = heading('体重', link('シート'));
  if (sample.value === 'error') return title + failure('体重');
  if (sample.value === 'empty') return title + '<p>実測の記録がありません</p>';
  const buttons = [7,30,90].map(n =>
    `<button data-period="${n}" aria-pressed="${period === n}">${n}日</button>`).join('');
  const data = values.map((v,i) => sample.value === 'gap' && i >= 98 && i <= 100 ? null : v);
  if (sample.value === 'unmeasured') data[data.length-1] = null;
  const latest = data.findLastIndex(v => v !== null);
  const offset = data.length-1-latest;
  const measured = date(2-offset) + ' 測定' + (offset ? '（本日未測定）' : '');
  const series = [1,7,14].map((n,index) => {
    const points = data.slice(-period).map((_,i) => {
      const end = data.length-period+i+1;
      const list = data.slice(end-n,end).filter(v=>v !== null);
      return list.length ? list.reduce((a,b)=>a+b,0)/list.length : null;
    });
    return {n, points, label:['日平均','1週間平均','2週間平均'][index]};
  });
  const metrics = series.map(({n,label,points}) =>
    `<div><small class="series${n}">${label}</small>
      <strong>${points.at(-1-offset).toFixed(1)}<small> kg</small></strong></div>`).join('');
  const gaps = [];
  series[0].points.forEach((v,i,points) => {
    if (v !== null) return;
    if (points[i-1] !== null) gaps.push(date(3-period+i));
    if (points[i-1] === null && points[i+1] !== null) gaps[gaps.length-1] += '〜'+date(3-period+i);
  });
  return title + `<div class="spread"><small>${measured}</small><div class="buttons">${buttons}</div></div>
    <div class="metrics">${metrics}</div>
    ${chart(series)}
    ${gaps.length ? `<small>日平均の記録なし　${gaps.join('、')}</small>` : ''}`;
}

// SVGの線とHTMLの目盛りを分け、幅が変わってもラベルを14pxで表示する。
function chart(series) {
  const visible = series.flatMap(s=>s.points).filter(v=>v !== null);
  const bottom = Math.floor(Math.min(...visible));
  const top = Math.max(bottom+3,Math.ceil(Math.max(...visible)));
  const x = i => 1000*i/(period-1);
  const y = v => 200*(top-v)/(top-bottom);
  const paths = [series[0],series[2],series[1]].map(({n,points}) => {
    const path = points.map((v,i) => v === null ? '' :
      `${points[i-1] == null ? 'M' : 'L'}${x(i)} ${y(v)}`).join('');
    return `<path class="series${n}" d="${path}"/>`;
  });
  const axis = Array.from({length:top-bottom+1},(_,i)=>top-i);
  const ticks = [0,1,2,3,4].map(n=>Math.round((period-1)*n/4));
  return `<div class="chart" role="img" aria-label="直近${period}日間の体重推移、${bottom}から${top}kg">
    <div class="axis">${axis.map(v=>`<span>${v}${v === top ? ' kg' : ''}</span>`).join('')}</div>
    <svg viewBox="0 0 1000 200" preserveAspectRatio="none">
      ${axis.map(v=>`<path class="grid" d="M0 ${y(v)}h1000"/>`).join('')}
      ${paths.join('')}
    </svg>
    <div class="ticks">${ticks.map(i=>`<span data-position="${x(i)/10}">${date(3-period+i)}</span>`).join('')}</div>
  </div>`;
}

function cash() {
  const title = heading('所持金', link('シート'));
  if (sample.value === 'cashError') return title + failure('所持金');
  const message = {empty:'未入力',invalid:'要確認',missing:'対象を特定できません'}[sample.value];
  const value = {zero:0,small:8,negative:-12600,large:123456789}[sample.value] ?? 128450;
  return title + (message ? `<span>${message}</span>` :
    `<strong>${value.toLocaleString('ja-JP')} <small>円</small></strong>`);
}

function quota() {
  const title = heading('GPT利用枠', '<small>Muse</small>');
  if (sample.value === 'quotaError') return title + failure('GPT利用枠');
  const times = {
    stale:['06:00','08:50','08:52'],
    lateCheck:['06:00','06:10','08:52'],
    lateWrite:['06:00','06:10','06:20']
  }[sample.value] ?? ['08:47','08:50','08:52'];
  const stamps = times.map((time,i) => {
    const [h,m] = time.split(':').map(Number);
    return {label:['観測','確認','転記'][i], time, late:540+minute-h*60-m >= 90};
  });
  const delayed = stamps.filter(s=>s.late).map(s=>s.label);
  const warnings = [];
  if (['stale','reference'].includes(sample.value)) warnings.push('参考値');
  if (delayed.length) warnings.push(delayed.join('・')+'から90分以上経過');
  const reset = sample.value === 'reset';
  const [short,weekly] = {
    low:[89.6,89.5], limit:[100,92], stale:[92,100]
  }[sample.value] ?? [32,61];
  // 残量を先に丸め、使用率との合計も100%に揃える。
  const limits = [
    {label:'5時間枠', remaining:Math.round(100-short), at:reset ? '6/16 08:55' : '6/16 12:30', expired:reset},
    {label:'週間枠', remaining:Math.round(100-weekly), at:'6/21 09:00'}
  ];
  const rows = limits.map(({label,remaining,at,expired}) => {
    const warn = !expired && !delayed.length && remaining <= 10;
    const status = expired ? 'リセット後・残量未確認' : remaining === 0 ? '上限到達　残り 0%' : `残り ${remaining}%`;
    return `<div class="limit ${delayed.length ? 'stale' : ''}">
      <div class="spread">${label}<b class="${expired ? 'status expired' : remaining === 0 ? 'status' : ''} ${warn ? 'warning' : ''}">${status}</b></div>
      ${expired ? '' : `<progress class="${warn ? 'warning' : ''}" value="${remaining}" max="100" aria-label="${label}の残量率"></progress>`}
      <small>リセット ${at}</small></div>`;
  });
  const usage = limits.filter(l=>!l.expired).map(({label,remaining})=>`${label} ${100-remaining}%`).join('　');
  return title + (warnings.length ? `<p class="warning">${warnings.join('・')}</p>` : '') +
    rows.join('') + `<footer><span>6/16</span>${stamps.map(s=>
      `<span class="${s.late ? 'warning' : ''}">${s.label} ${s.time}</span>`).join('')}</footer>
    <details><summary>使用率</summary><small>${usage}</small></details>`;
}

// 期間により目盛りの日付は等間隔ではないので、データと同じ座標に合わせる。
function alignTicks() {
  for (const tick of document.querySelectorAll('.ticks span')) {
    tick.style.left = tick.dataset.position+'%';
  }
}

function render() {
  $('#updated').textContent = clock()+' 更新';
  const cards = {agenda, week:calendar, weight, cash, quota};
  for (const [id, card] of Object.entries(cards)) {
    const el = $('#' + id);
    el.innerHTML = card();
    if (sample.value === 'loading') {
      const message = document.createElement('p');
      message.textContent = '読み込み中…';
      el.replaceChildren(el.querySelector('h2'), message);
    }
  }
  alignTicks();
}

function setTheme(dark) {
  document.body.classList.toggle('dark', dark);
  $('#theme').textContent = dark ? 'ライト' : 'ダーク';
}
let preference;
try { preference = localStorage.getItem('mock-theme'); } catch { /* ローカル保存不可 */ }
setTheme(preference ? preference === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
$('#theme').onclick = () => {
  const dark = !document.body.classList.contains('dark');
  setTheme(dark);
  try { localStorage.setItem('mock-theme', dark ? 'dark' : 'light'); } catch { /* この画面だけに適用 */ }
};

$('#width').onchange = e => { $('#viewport').className = e.target.value; };
sample.onchange = render;
$('#logout').onclick = () => { dashboard.hidden = true; $('#login').hidden = false; $('#enter').focus(); };
$('#enter').onclick = () => { dashboard.hidden = false; $('#login').hidden = true; $('#refresh').focus(); };
$('#refresh').onclick = () => {
  week = 0;
  minute = (minute+1)%60;
  sample.value = 'normal';
  render();
};

document.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const {move, period: span, service, retry} = button.dataset;
  if (service) {
    $('dialog h2').textContent = service + 'を開く';
    $('dialog').showModal();
  } else if (move || span || retry !== undefined) {
    if (move) week = move === '0' ? 0 : week + Number(move);
    if (span) period = Number(span);
    if (retry !== undefined) sample.value = 'normal';
    if (move) $('#week').innerHTML = calendar();
    if (span) {
      $('#weight').innerHTML = weight();
      alignTicks();
    }
    if (retry !== undefined) {
      render();
      $('#refresh').focus({preventScroll:true});
    }
    if (move || span) $(move ? `[data-move="${move}"]` : `[data-period="${span}"]`).focus({preventScroll:true});
  }
});
render();
