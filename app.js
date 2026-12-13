// JC Practice: a single-page web app (no build step). Talks to Supabase; all scoring happens
// in the database functions (supabase/01_schema.sql).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $app = document.getElementById('app');
const S = { profile: null, run: null };   // app state

// ───────── helpers ─────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const eur = (n) => '€' + Number(n).toFixed(2).replace(/\.00$/, '');
const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(error.message.replace(/^.*?:\s*/, '') || 'Something went wrong'); throw error; }
  return data;
}
async function q(promise) { const { data, error } = await promise; if (error) { toast(error.message); throw error; } return data; }
// Render html and wire every [data-act] element to handlers[name](el, event).
function view(html, handlers = {}) {
  $app.innerHTML = html;
  $app.querySelectorAll('[data-act]').forEach((el) => {
    const ev = el.tagName === 'FORM' ? 'submit' : 'click';
    el.addEventListener(ev, (e) => { if (ev === 'submit') e.preventDefault(); handlers[el.dataset.act]?.(el, e); });
  });
  window.scrollTo(0, 0);
}
const SUBJECTS = ['Maths', 'English'];
const SIZES = [[1, 0], [3, 10], [5, 25], [10, 60], [20, 150]];
const BANDS = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8'];
const NO_ASSIST = 'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-gramm="false"';

// ───────── auth ─────────
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return authScreen();
  const prof = await q(sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle());
  if (!prof) return onboarding();
  S.profile = prof;
  return prof.role === 'parent' ? parentHome() : studentHome();
}
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { S.profile = null; authScreen(); } });

function authScreen(mode = 'in') {
  view(`
    <div style="padding-top:40px" class="center"><h1>JC Practice</h1><p class="muted">Junior Cycle exam practice</p></div>
    <form class="card" data-act="submit">
      <label>Email<input name="email" type="email" required ${NO_ASSIST}></label>
      <label>Password<input name="password" type="password" minlength="6" required></label>
      <button class="primary" type="submit">${mode === 'in' ? 'Sign in' : 'Create account'}</button>
    </form>
    <button class="ghost" data-act="toggle">${mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>`, {
    toggle: () => authScreen(mode === 'in' ? 'up' : 'in'),
    submit: async (f) => {
      const email = f.email.value.trim(), password = f.password.value;
      const res = mode === 'in' ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password });
      if (res.error) return toast(res.error.message);
      if (mode === 'up' && !res.data.session) return toast('Check your email to confirm, then sign in.', 5000);
      boot();
    },
  });
}

function onboarding(role = 'student') {
  view(`
    <h1>Set up your account</h1>
    <div class="grid2">
      <button class="${role === 'student' ? 'sel' : ''}" data-act="student">I'm a student</button>
      <button class="${role === 'parent' ? 'sel' : ''}" data-act="parent">I'm a parent</button>
    </div>
    <form class="card" data-act="save">
      <label>Your first name<input name="name" required ${NO_ASSIST}></label>
      ${role === 'student' ? `<label>Parent's invite code<input name="code" required ${NO_ASSIST} style="text-transform:uppercase"></label>
        <p class="small muted">Your parent finds this code in their own account.</p>` : ''}
      <button class="primary" type="submit">Continue</button>
    </form>
    <button class="ghost" data-act="out">Sign out</button>`, {
    student: () => onboarding('student'), parent: () => onboarding('parent'),
    out: () => sb.auth.signOut(),
    save: async (f) => { await rpc('setup_profile', { p_role: role, p_name: f.name.value.trim(), p_invite: f.code?.value || null }); boot(); },
  });
}

// ───────── student: home & setup ─────────
async function studentHome() {
  const me = S.profile;
  // A session left active (app closed mid-session) counts as leaving the app once.
  const open = await q(sb.from('sessions').select('id').eq('student_id', me.id).eq('status', 'active'));
  for (const s of open) {
    const r = await rpc('record_breach', { p_session: s.id, p_seconds: 999 });
    await rpc('complete_session', { p_session: s.id });
    if (r.outcome !== 'none') toast('Your last session was closed early, so it was ended. A parent can reverse this.', 5000);
  }
  const sum = await rpc('student_summary', {});
  const sel = S.setup ??= { subjects: ['Maths', 'English'], size: 10 };
  const pctLevel = Math.min(100, Math.round(((sum.lifetime - sum.level_start) / Math.max(1, sum.next_level - sum.level_start)) * 100));
  view(`
    <div class="row between">
      <div><div class="small muted">Welcome back, ${esc(me.display_name)}</div><h1>New session</h1></div>
      <span class="pill dark">Lvl ${sum.level} · ${sum.lifetime.toLocaleString()} pts</span>
    </div>
    <div class="row"><div class="progress"><div style="width:${pctLevel}%;background:var(--pts)"></div></div>
      <span class="small muted">${sum.next_level - sum.lifetime} pts to level ${sum.level + 1}</span></div>
    <h2>1. Subjects</h2>
    <div class="grid3">
      ${SUBJECTS.map((s) => `<button data-act="subj" data-s="${s}" class="${sel.subjects.includes(s) ? 'sel' : ''}">${s}</button>`).join('')}
      <button data-act="random" class="${sel.subjects.length === SUBJECTS.length ? 'sel' : ''}">Random</button>
    </div>
    <h2>2. How many questions?</h2>
    <div class="grid5">
      ${SIZES.map(([n, b]) => `<button class="size ${sel.size === n ? 'sel' : ''}" data-act="size" data-n="${n}"><b>${n}</b><span>+${b}</span></button>`).join('')}
    </div>
    <p class="small muted">Completion bonus under each size. Bigger sessions earn more.</p>
    <div class="warn"><strong>Focus rules:</strong> ${sum.require_pin ? 'Guided Access must be on for points. ' : 'Stay in the app until you finish. '}Leaving the app mid-question loses that question and points; twice ends the session. Wrong answers lose points.</div>
    <button class="primary" data-act="start" ${sel.subjects.length ? '' : 'disabled'}>Start ${sel.size} question${sel.size > 1 ? 's' : ''}</button>
    <div class="grid2">
      <button data-act="money">Swap points · ${sum.spendable} pts</button>
      <button data-act="history">My progress</button>
    </div>
    <button class="ghost" data-act="out">Sign out</button>`, {
    subj: (el) => { const s = el.dataset.s; sel.subjects = sel.subjects.includes(s) ? sel.subjects.filter((x) => x !== s) : [...sel.subjects, s]; studentHome(); },
    random: () => { sel.subjects = [...SUBJECTS]; studentHome(); },
    size: (el) => { sel.size = +el.dataset.n; studentHome(); },
    start: () => (sum.require_pin ? pinScreen() : startSession(null)),   // PIN / Guided Access check only when the parent switches it on
    money: () => exchangeScreen(), history: () => progressScreen(),
    out: () => sb.auth.signOut(),
  });
}

function pinScreen(pin = '') {
  view(`
    <div class="screen-dark">
      <div class="center" style="display:flex;flex-direction:column;gap:10px">
        <h1>Parent check</h1>
        <p style="color:#B9BBD3">Hand the phone to a parent. Points only count when Guided Access is on.</p>
      </div>
      <div class="card" style="background:#2B2D48;border:0;color:#fff;font-size:14px">
        <div><b style="color:var(--pts)">1</b>&nbsp; Triple-click the side button to start Guided Access</div>
        <div><b style="color:var(--pts)">2</b>&nbsp; Enter your parent PIN to confirm</div>
      </div>
      <div class="pin-dots">${[0, 1, 2, 3].map((i) => `<span class="${i < pin.length ? 'on' : ''}"></span>`).join('')}</div>
      <div class="pinpad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<button data-act="d" data-d="${d}">${d}</button>`).join('')}
        <span></span><button data-act="d" data-d="0">0</button><button data-act="del" style="background:transparent;font-size:15px">Delete</button>
      </div>
      <button class="primary" style="background:var(--pts);border-color:var(--pts);color:var(--ink)" data-act="go" ${pin.length >= 4 ? '' : 'disabled'}>Confirm &amp; start</button>
      <button class="ghost" style="color:#B9BBD3" data-act="practice">Practise without points</button>
      <button class="ghost" style="color:#B9BBD3" data-act="back">Back</button>
    </div>`, {
    d: (el) => pin.length < 8 && pinScreen(pin + el.dataset.d),
    del: () => pinScreen(pin.slice(0, -1)),
    go: () => startSession(pin), practice: () => startSession(null), back: () => studentHome(),
  });
}

async function startSession(pin) {
  const sel = S.setup;
  let s;
  try { s = await rpc('start_session', { p_subjects: sel.subjects, p_size: sel.size, p_pin: pin }); }
  catch { return pin ? pinScreen() : studentHome(); }
  const qs = await q(sb.from('questions').select('*').in('id', s.question_ids));
  const byId = Object.fromEntries(qs.map((x) => [x.id, x]));
  S.run = { s, qs: s.question_ids.map((id) => byId[id]), qi: 0, pi: 0, done: [], earned: 0, t0: Date.now(), pauses: 2, paused: false };
  if (!s.counted) toast('Practice mode: no points this session.');
  questionScreen();
}

// ───────── focus detection ─────────
let hiddenAt = null;
document.addEventListener('visibilitychange', async () => {
  const R = S.run; if (!R) return;
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt == null) return;
  const secs = Math.round((Date.now() - hiddenAt) / 1000); hiddenAt = null;
  if (R.paused && secs <= 120) return;
  const r = await rpc('record_breach', { p_session: R.s.id, p_seconds: secs });
  if (r.outcome === 'warning') toast('Warning: stay in the app. Next time you lose the question.', 4000);
  else if (r.outcome === 'question_lost') { R.bc = (R.bc || 0) + 1; toast(`You left the app: question lost${r.points_lost ? `, −${r.points_lost} pts` : ''}.`, 4000); await nextQuestion(true); }
  else if (r.outcome === 'session_ended') { R.bc = (R.bc || 0) + 1; toast('You left the app twice: session ended.', 5000); await finishSession(true); }
});

// ───────── student: questions ─────────
async function passageUrls(pid) {
  S.passages ??= {};
  if (S.passages[pid]) return S.passages[pid];
  const p = await q(sb.from('passages').select('*').eq('id', pid).single());
  let urls = [];
  if (p.images.length) {
    const { data } = await sb.storage.from('passages').createSignedUrls(p.images, 3600);
    urls = (data || []).map((d) => d.signedUrl);
  }
  return (S.passages[pid] = { title: p.title, urls });
}
async function readScreen(again = false) {
  const R = S.run, Q = R.qs[R.qi];
  const P = await passageUrls(Q.passage_id);
  R.urls = P.urls;
  view(`
    <div class="row"><div class="progress"><div style="width:${Math.round((R.qi / R.qs.length) * 100)}%"></div></div>
      <span class="small muted">Q${R.qi + 1} of ${R.qs.length}</span></div>
    <div class="small muted">${esc(Q.subject)} · ${esc(Q.source || '')}</div>
    <h1 style="font-size:22px">Read first: ${esc(P.title)}</h1>
    ${P.urls.length ? P.urls.map((u, i) => `<img src="${esc(u)}" alt="Reading text, part ${i + 1}" style="width:100%;border-radius:12px;border:1px solid var(--line)">`).join('')
      : '<div class="warn">This text hasn’t been added to the app yet. Read it in the printed paper, then continue. (A parent can add it from the parent screen.)</div>'}
    <button class="primary" data-act="go">${again ? 'Back to the question' : 'I’ve read it: start the questions'}</button>
    <div class="small muted center">Time on this question <span id="qt">0:00</span></div>`, {
    go: () => { R.read = true; questionScreen(again ? R.fb : null); },
  });
  tickTimer();
}
function calcEval(expr) {
  const s = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, '(Math.PI)').replace(/√\(/g, 'Math.sqrt(').replace(/√([0-9.]+)/g, 'Math.sqrt($1)').replace(/\^/g, '**');
  if (/[^0-9+\-*/().MathPIsqrt ]/.test(s)) return 'Error';
  try { const v = Function(`"use strict";return (${s})`)(); return Number.isFinite(v) ? +v.toPrecision(10) + '' : 'Error'; } catch { return 'Error'; }
}
const CALC_KEYS = ['7', '8', '9', '÷', '(', '4', '5', '6', '×', ')', '1', '2', '3', '−', '^', '0', '.', 'π', '+', '√', 'C', '⌫', '='];
function setupCalc() {
  const box = document.getElementById('calc'); if (!box) return;
  const R = S.run, out = document.getElementById('calcOut');
  const show = (res) => { out.innerHTML = (esc(R.calc || '') || '0') + (res !== undefined ? ` <span class="muted">= ${esc(res)}</span>` : ''); };
  box.addEventListener('click', (e) => {
    const k = e.target.closest('[data-ck]')?.dataset.ck; if (!k) return;
    if (k === 'C') R.calc = ''; else if (k === '⌫') R.calc = (R.calc || '').slice(0, -1);
    else if (k === '=') return show(calcEval(R.calc || ''));
    else R.calc = (R.calc || '') + k;
    show();
  });
  show();
}
function questionScreen(feedback = null) {
  const R = S.run, Q = R.qs[R.qi], part = Q.parts[R.pi];
  if (Q.passage_id && !R.read) return readScreen();
  R.fb = feedback;
  const pimg = part.passage != null && R.urls?.[part.passage] ? `<img src="${esc(R.urls[part.passage])}" alt="The part of the text this question is about" style="width:100%;border-radius:10px;border:1px solid var(--line)">` : '';
  const prog = Math.round((R.qi / R.qs.length) * 100);
  const doneHtml = R.done.map((d) => `<div class="done-step"><span class="tick ${d.correct ? '' : 'x'}">${d.correct ? '✓' : '✕'}</span><span>${esc(d.label)}</span></div>`).join('');
  let body = '';
  if (part.type === 'mcq') {
    body = part.options.map((o, i) => {
      const cls = feedback ? (o === feedback.answer ? 'right' : o === feedback.given ? 'wrong' : '') : '';
      return `<button class="opt ${cls}" data-act="pick" data-i="${i}" ${feedback ? 'disabled' : ''}>${esc(o)}</button>`;
    }).join('');
  } else if (part.type === 'input') {
    const cur = R.input ?? '';
    body = `<div class="answer-display">${esc(cur) || '<span class="muted" style="font-size:15px">Use the keypad</span>'}</div>
      ${feedback ? '' : `<div class="keypad">${['1','2','3','4','5','6','7','8','9','0','.','/','−','x','⌫'].map((k) => `<button data-act="key" data-k="${k}">${k}</button>`).join('')}</div>
      <button class="solid" data-act="check" ${cur ? '' : 'disabled'}>Check</button>`}`;
  } else {
    body = `<p class="small muted">No autocorrect, suggestions or pasting. Dictation is allowed and is marked.</p>
      <textarea id="typed" ${NO_ASSIST} placeholder="Type your answer…">${esc(R.typed ?? '')}</textarea>
      <div class="row between small muted"><span id="wc">0 words</span><span id="dc"></span></div>
      <div class="row"><button class="mic" data-act="mic" aria-label="Dictate" style="width:56px"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg></button>
      <button class="solid" style="flex:1" data-act="submitTyped">Submit for marking</button></div>`;
  }
  const fb = feedback ? `<div class="feedback ${feedback.correct ? 'good' : 'bad'}">${feedback.correct ? 'Correct' : `Not quite. Answer: <b>${esc(feedback.answer)}</b>`}
      ${R.s.counted && feedback.points ? ` · ${sign(feedback.points)} pts` : ''}${feedback.explain ? `<br><span>${esc(feedback.explain)}</span>` : ''}</div>
      <button class="primary" data-act="cont">Continue</button>` : '';
  view(`
    <div class="row"><div class="progress"><div style="width:${prog}%"></div></div>
      <span class="small muted">Q${R.qi + 1} of ${R.qs.length}</span><span class="pill">${R.s.counted ? sign(R.earned) : 'Practice'}</span></div>
    <div class="small muted">${esc(Q.subject)} · ${esc(Q.topic || '')} · ${esc(Q.level)} · ${esc(Q.source || '')}</div>
    <div class="card"><div style="font-size:${Q.subject === 'Maths' ? '20px' : '15px'};font-weight:600;line-height:1.4">${esc(Q.body)}</div></div>
    ${doneHtml ? `<div style="display:flex;flex-direction:column;gap:6px">${doneHtml}</div>` : ''}
    <div class="card focus">${pimg}<div class="small" style="font-weight:600;color:var(--brand)">Step ${R.pi + 1} of ${Q.parts.length} · ${esc(part.prompt)}</div>${body}</div>
    ${fb}
    ${Q.subject === 'Maths' ? `<div class="card" id="calc"><div class="small muted">Calculator</div><div class="answer-display" id="calcOut">0</div>
      <div class="keypad">${CALC_KEYS.map((k) => `<button type="button" data-ck="${k}" ${k === '=' ? 'class="solid" style="grid-column:span 3"' : ''}>${k}</button>`).join('')}</div></div>
      <canvas class="scratch" id="scratch" aria-label="Scratch pad"></canvas><div class="small muted center">Scratch pad · not marked</div>` : ''}
    <div class="grid2">
      ${Q.subject === 'Maths' ? '<button data-act="clear">Clear pad</button>' : `<button data-act="reread" ${Q.passage_id ? '' : 'disabled'}>Re-read text</button>`}
      <button data-act="pause" ${R.pauses ? '' : 'disabled'}>Pause (${R.pauses})</button>
    </div>
    <div class="small muted center">Time on this question <span id="qt">0:00</span></div>`, {
    pick: (el) => answer(part.options[+el.dataset.i]),
    key: (el) => { const k = el.dataset.k; R.input = k === '⌫' ? (R.input ?? '').slice(0, -1) : (R.input ?? '') + k; questionScreen(); },
    check: () => answer(R.input.replace(/−/g, '-')),
    cont: () => nextPart(),
    reread: () => readScreen(true), pause: () => pauseScreen(),
    clear: () => { const c = document.getElementById('scratch'); c?.getContext('2d').clearRect(0, 0, c.width, c.height); R.scratch = null; },
    mic: (el) => dictate(el),
    submitTyped: () => submitTyped(),
  });
  setupScratch(); setupTyped(); setupCalc(); tickTimer();
}

async function answer(given) {
  const R = S.run, Q = R.qs[R.qi];
  const r = await rpc('answer_part', { p_session: R.s.id, p_question: Q.id, p_part: R.pi, p_answer: given });
  R.earned += r.points || 0;
  R.last = { correct: r.correct, label: Q.parts[R.pi].type === 'input' ? `${Q.parts[R.pi].prompt} ${r.answer}` : r.answer };
  questionScreen({ ...r, given });
}
async function nextPart() {
  const R = S.run, Q = R.qs[R.qi];
  if (R.last) R.done.push(R.last); R.last = null; R.input = '';
  if (R.pi + 1 < Q.parts.length) { R.pi++; return questionScreen(); }
  await nextQuestion(false);
}
async function nextQuestion(forfeited) {
  const R = S.run, Q = R.qs[R.qi];
  await rpc('finish_question', { p_session: R.s.id, p_question: Q.id, p_seconds: Math.round((Date.now() - R.t0) / 1000), p_forfeited: forfeited });
  Object.assign(R, { qi: R.qi + 1, pi: 0, done: [], input: '', typed: '', dictated: 0, possibly: false, t0: Date.now(), scratch: null, read: false, urls: null, fb: null, calc: '' });
  if (R.qi >= R.qs.length) return finishSession(false);
  questionScreen();
}

// Typed answers: no paste; dictation counted; big chunks flagged as "possibly dictated".
function setupTyped() {
  const ta = document.getElementById('typed'); if (!ta) return;
  const R = S.run;
  const upd = () => {
    R.typed = ta.value;
    const n = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
    document.getElementById('wc').textContent = `${n} word${n === 1 ? '' : 's'}`;
    document.getElementById('dc').textContent = R.dictated ? `${R.dictated} words dictated` : R.possibly ? 'Possibly dictated' : '';
  };
  ta.addEventListener('paste', (e) => { e.preventDefault(); toast('Pasting is not allowed.'); });
  ta.addEventListener('drop', (e) => e.preventDefault());
  ta.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') { e.preventDefault(); return; }
    if ((e.data && e.data.length > 25) || e.inputType === 'insertReplacementText' && e.data?.length > 25) R.possibly = true;
  });
  ta.addEventListener('input', upd); upd();
}
function dictate(btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Dictation is not available on this device.');
  const R = S.run, ta = document.getElementById('typed');
  const rec = new SR(); rec.lang = 'en-IE'; rec.interimResults = false;
  btn.classList.add('on');
  rec.onresult = (e) => {
    const text = Array.from(e.results).map((r) => r[0].transcript).join(' ').trim();
    ta.value = (ta.value.trim() + ' ' + text).trim() + ' ';
    R.dictated = (R.dictated || 0) + text.split(/\s+/).filter(Boolean).length;
    ta.dispatchEvent(new Event('input'));
  };
  rec.onend = () => btn.classList.remove('on');
  rec.onerror = () => { btn.classList.remove('on'); toast('Dictation stopped.'); };
  rec.start();
}
async function submitTyped() {
  const R = S.run, Q = R.qs[R.qi], text = (R.typed || '').trim();
  if (text.split(/\s+/).length < 10) return toast('Write at least a few sentences first.');
  await rpc('submit_typed', { p_session: R.s.id, p_question: Q.id, p_part: R.pi, p_body: text, p_dictated_words: R.dictated || 0, p_possibly: !!R.possibly });
  toast(R.s.counted ? 'Sent to your parent for marking.' : 'Saved (practice mode).');
  R.last = { correct: true, label: 'Typed answer submitted' };
  nextPart();
}

function setupScratch() {
  const c = document.getElementById('scratch'); if (!c) return;
  const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  c.width = r.width * dpr; c.height = r.height * dpr;
  const g = c.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2; g.lineCap = 'round'; g.strokeStyle = '#1A1B2E';
  if (S.run.scratch) { const img = new Image(); img.onload = () => g.drawImage(img, 0, 0, r.width, r.height); img.src = S.run.scratch; }
  let down = false;
  const pt = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = (e) => { down = true; g.beginPath(); g.moveTo(...pt(e)); c.setPointerCapture(e.pointerId); };
  c.onpointermove = (e) => { if (down) { g.lineTo(...pt(e)); g.stroke(); } };
  c.onpointerup = () => { down = false; S.run.scratch = c.toDataURL(); };
}
function tickTimer() {
  clearInterval(tickTimer._i);
  tickTimer._i = setInterval(() => { const el = document.getElementById('qt'); if (!el || !S.run) return clearInterval(tickTimer._i); el.textContent = fmtTime((Date.now() - S.run.t0) / 1000); }, 1000);
}

function pauseScreen() {
  const R = S.run; R.pauses--; R.paused = true; const pausedAt = Date.now();
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="sheet center"><h1>Paused</h1><p class="muted">Back within 2 minutes. The question timer is stopped.</p><button class="primary" id="resume">Resume</button></div>`;
  document.body.appendChild(m);
  const resume = () => { R.t0 += Date.now() - pausedAt; R.paused = false; m.remove(); clearTimeout(to); questionScreen(); };
  const to = setTimeout(() => { R.paused = false; toast('Pause over.'); }, 120000);
  m.querySelector('#resume').onclick = resume;
}

// ───────── student: results ─────────
async function finishSession(ended) {
  const R = S.run; S.run = null; clearInterval(tickTimer._i);
  const fin = ended ? { bonus: 0 } : await rpc('complete_session', { p_session: R.s.id });
  const [att, times, typed] = await Promise.all([
    q(sb.from('attempts').select('correct,points').eq('session_id', R.s.id)),
    q(sb.from('question_times').select('question_id,seconds,forfeited').eq('session_id', R.s.id)),
    q(sb.from('typed_answers').select('max_points').eq('session_id', R.s.id)),
  ]);
  const plus = att.filter((a) => a.correct).reduce((t, a) => t + a.points, 0);
  const minus = att.filter((a) => !a.correct).reduce((t, a) => t + a.points, 0);
  const wrongN = att.filter((a) => !a.correct).length;
  const pending = typed.reduce((t, a) => t + a.max_points, 0);
  const total = ended ? 0 : plus + minus + fin.bonus;
  const sum = await rpc('student_summary', {});
  const qById = Object.fromEntries(R.qs.map((x) => [x.id, x]));
  const maxT = Math.max(60, ...times.map((t) => t.seconds));
  view(`
    <div class="dark">
      <div class="small" style="color:#B9BBD3">${ended ? 'Session ended: you left the app twice' : `Session complete · ${times.length} of ${R.qs.length}`}</div>
      <div class="big">${R.s.counted ? sign(total) : 'Practice'}</div>
      ${R.s.counted && pending ? `<div style="color:#E0E2F0;font-size:14px">Up to +${pending} pending parent approval</div>` : ''}
      <div style="width:100%;margin-top:8px"><div class="row between small" style="color:#B9BBD3"><span>Level ${sum.level}</span><span>${sum.lifetime.toLocaleString()} / ${sum.next_level.toLocaleString()}</span></div>
      <div class="progress" style="background:#34365A"><div style="width:${Math.min(100, Math.round(((sum.lifetime - sum.level_start) / (sum.next_level - sum.level_start)) * 100))}%;background:var(--pts)"></div></div></div>
    </div>
    ${R.s.counted ? `<div class="card" style="gap:0">
      <div class="list-row"><span>Correct answers</span><span class="plus">${sign(plus)}</span></div>
      <div class="list-row"><span>Completion bonus</span><span class="plus">${sign(fin.bonus)}</span></div>
      <div class="list-row"><span>Wrong answers (${wrongN})</span><span class="minus">${sign(minus)}</span></div>
      <div class="list-row"><span>Focus breaches</span><span>${R.bc || 0}</span></div></div>` : ''}
    <h2>Time per question</h2>
    <div class="card">${times.map((t) => { const Q = qById[t.question_id] || {}; const slow = t.seconds > (Q.est_seconds || 120) * 1.5;
      return `<div class="row" style="font-size:13px"><span style="width:110px;${slow ? 'color:#C2410C;font-weight:600' : ''}">${esc(Q.title || '').slice(0, 18)}</span>
        <div class="progress"><div style="width:${Math.round((t.seconds / maxT) * 100)}%;background:${slow ? '#F97316' : '#C7CBF5'}"></div></div>
        <span style="width:44px;text-align:right">${t.forfeited ? 'lost' : fmtTime(t.seconds)}</span></div>`; }).join('') || '<span class="muted small">No questions finished.</span>'}
      ${times.some((t) => t.seconds > ((qById[t.question_id] || {}).est_seconds || 120) * 1.5) ? '<span class="small muted">Orange = slower than expected. Worth revising.</span>' : ''}</div>
    <button class="primary" data-act="home">Done</button>`, { home: () => studentHome() });
}

// ───────── student: exchange & progress ─────────
async function exchangeScreen() {
  const sum = await rpc('student_summary', {});
  const list = await q(sb.from('exchanges').select('*').eq('student_id', S.profile.id).order('created_at', { ascending: false }).limit(20));
  view(`
    <div class="row between"><h1>Swap points</h1><button class="ghost" data-act="back">Back</button></div>
    <div class="dark"><div class="small" style="color:#B9BBD3">Points you can swap</div><div class="big">${sum.spendable}</div>
      <div style="color:#E0E2F0;font-size:14px">${sum.points_per_euro} points = €1 · worth ${eur(sum.spendable / sum.points_per_euro)}</div></div>
    <form class="card" data-act="req">
      <label>Points to swap (min ${sum.min_exchange})<input name="pts" type="number" inputmode="numeric" min="${sum.min_exchange}" max="${sum.spendable}" step="${sum.points_per_euro}" required></label>
      <p class="small muted">Monthly limit ${eur(sum.monthly_max_eur)}. Swapping doesn't lower your level.</p>
      <button class="primary" type="submit">Ask parent</button>
    </form>
    <h2>History</h2>
    <div class="card" style="gap:0">${list.map((e) => `<div class="list-row"><span>${new Date(e.created_at).toLocaleDateString('en-IE')} · ${e.points} pts</span><span>${eur(e.euro)} · ${e.status}</span></div>`).join('') || '<span class="muted small">No swaps yet.</span>'}</div>`, {
    back: () => studentHome(),
    req: async (f) => { await rpc('request_exchange', { p_points: +f.pts.value }); toast('Request sent to your parent.'); exchangeScreen(); },
  });
}
async function progressScreen() {
  const [ledger, typed] = await Promise.all([
    q(sb.from('ledger').select('amount,reason,created_at').eq('student_id', S.profile.id).eq('status', 'final').order('created_at', { ascending: false }).limit(30)),
    q(sb.from('typed_answers').select('status,band,points,note,created_at,question_id').eq('student_id', S.profile.id).order('created_at', { ascending: false }).limit(10)),
  ]);
  view(`
    <div class="row between"><h1>My progress</h1><button class="ghost" data-act="back">Back</button></div>
    <h2>Typed answers</h2>
    <div class="card" style="gap:0">${typed.map((t) => `<div class="list-row"><span>${new Date(t.created_at).toLocaleDateString('en-IE')}${t.note ? ` · “${esc(t.note)}”` : ''}</span><span>${t.status === 'approved' ? `${t.band} · +${t.points}` : t.status}</span></div>`).join('') || '<span class="muted small">None yet.</span>'}</div>
    <h2>Recent points</h2>
    <div class="card" style="gap:0">${ledger.map((l) => `<div class="list-row"><span>${esc(l.reason)}</span><span class="${l.amount >= 0 ? 'plus' : 'minus'}">${sign(l.amount)}</span></div>`).join('') || '<span class="muted small">No points yet.</span>'}</div>`, { back: () => studentHome() });
}

// ───────── parent ─────────
async function parentHome() {
  const me = S.profile;
  const kids = await q(sb.from('profiles').select('*').eq('parent_id', me.id));
  const ids = kids.map((k) => k.id);
  const passages = await q(sb.from('passages').select('*').order('id'));
  const [sums, typed, ex, br, settings] = await Promise.all([
    Promise.all(kids.map((k) => rpc('student_summary', { p_student: k.id }))),
    ids.length ? q(sb.from('typed_answers').select('id,student_id,created_at,word_count').in('student_id', ids).eq('status', 'pending').order('created_at')) : [],
    ids.length ? q(sb.from('exchanges').select('*').in('student_id', ids).in('status', ['requested', 'approved']).order('created_at')) : [],
    ids.length ? q(sb.from('breaches').select('*').in('student_id', ids).neq('outcome', 'warning').eq('reversed', false).order('created_at', { ascending: false }).limit(10)) : [],
    q(sb.from('parent_settings').select('*').eq('parent_id', me.id).single()),
  ]);
  const name = Object.fromEntries(kids.map((k) => [k.id, k.display_name]));
  view(`
    <div class="row between"><div><div class="small muted">Parent view</div><h1>Hi ${esc(me.display_name)}</h1></div><button class="ghost" data-act="out">Sign out</button></div>
    ${settings.require_pin && !settings.pin_hash ? '<div class="warn"><strong>Set your parent PIN</strong> in Settings below. Sessions only earn points when started with it.</div>' : ''}
    <div class="card"><div class="row between"><span>Invite code for your child</span><b style="font-size:20px;letter-spacing:.1em">${esc(me.invite_code)}</b></div>
      <span class="small muted">They enter this when creating their account.</span></div>
    ${kids.map((k, i) => `<div class="card"><div class="row between"><b>${esc(k.display_name)}</b><span class="pill">Lvl ${sums[i].level}</span></div>
      <div class="grid3 small"><div><div class="muted">Lifetime</div><b>${sums[i].lifetime}</b></div><div><div class="muted">To swap</div><b>${sums[i].spendable}</b></div><div><div class="muted">Pending</div><b>≤${sums[i].pending_max}</b></div></div></div>`).join('')}
    <h2>Answers to mark (${typed.length})</h2>
    <div class="card" style="gap:0">${typed.map((t) => `<div class="list-row"><span>${esc(name[t.student_id])} · ${new Date(t.created_at).toLocaleDateString('en-IE')} · ${t.word_count} words</span><button class="solid" style="min-height:36px" data-act="mark" data-id="${t.id}">Mark</button></div>`).join('') || '<span class="muted small">Nothing to mark.</span>'}</div>
    <h2>Points swaps</h2>
    <div class="card" style="gap:0">${ex.map((e) => `<div class="list-row"><span>${esc(name[e.student_id])} · ${e.points} pts = <b>${eur(e.euro)}</b></span>
      <span class="row">${e.status === 'requested' ? `<button style="min-height:36px" data-act="decline" data-id="${e.id}">No</button><button class="solid" style="min-height:36px" data-act="approve" data-id="${e.id}">Approve</button>`
        : `<button class="solid" style="min-height:36px" data-act="paid" data-id="${e.id}">Mark paid</button>`}</span></div>`).join('') || '<span class="muted small">No requests.</span>'}</div>
    <h2>Left the app</h2>
    <div class="card" style="gap:0">${br.map((b) => `<div class="list-row"><span>${esc(name[b.student_id])} · ${new Date(b.created_at).toLocaleString('en-IE', { dateStyle: 'short', timeStyle: 'short' })} · ${b.outcome === 'session_ended' ? 'session ended' : 'question lost'} · −${b.points_lost}</span>
      <button style="min-height:36px" data-act="reverse" data-id="${b.id}">Reverse</button></div>`).join('') || '<span class="muted small">No breaches.</span>'}</div>
    <h2>Reading texts (private)</h2>
    ${passages.map((p) => `<form class="card" data-act="upload" data-id="${p.id}">
      <div class="row between"><b style="font-size:14px">${esc(p.title)}</b><span class="small ${p.images.length ? 'plus' : 'minus'}">${p.images.length ? `${p.images.length} image${p.images.length > 1 ? 's' : ''}` : 'Not added'}</span></div>
      <label>Images in reading order (screenshots or photos of the text)<input name="files" type="file" accept="image/*" multiple required></label>
      <button type="submit">${p.images.length ? 'Replace images' : 'Upload'}</button></form>`).join('') || '<span class="muted small">No reading texts yet.</span>'}
    <h2>Settings</h2>
    <div class="card"><div class="row between"><span style="font-size:14px">Require parent PIN (Guided Access) to start a session</span>
      <button class="${settings.require_pin ? 'solid' : ''}" style="min-height:40px" data-act="reqpin">${settings.require_pin ? 'On' : 'Off'}</button></div>
      <span class="small muted">${settings.require_pin ? 'Sessions only earn points when started with your PIN.' : 'Off: trust mode. Every session earns points; leaving the app is still penalised.'}</span></div>
    <form class="card" data-act="pin"><label>Parent PIN (4–8 digits, only used when the setting above is on)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required></label><button type="submit">${settings.pin_hash ? 'Change PIN' : 'Set PIN'}</button></form>
    <form class="card" data-act="rates">
      <div class="grid3"><label>Points per €1<input name="rate" type="number" min="1" value="${settings.points_per_euro}"></label>
      <label>Min swap<input name="min" type="number" min="0" value="${settings.min_exchange}"></label>
      <label>€ per month<input name="max" type="number" min="0" step="0.5" value="${settings.monthly_max_eur}"></label></div>
      <button type="submit">Save</button></form>`, {
    out: () => sb.auth.signOut(),
    mark: (el) => markScreen(+el.dataset.id),
    approve: async (el) => { await rpc('decide_exchange', { p_id: +el.dataset.id, p_approve: true }); parentHome(); },
    decline: async (el) => { await rpc('decide_exchange', { p_id: +el.dataset.id, p_approve: false }); parentHome(); },
    paid: async (el) => { await rpc('mark_paid', { p_id: +el.dataset.id }); parentHome(); },
    reverse: async (el) => { await rpc('reverse_breach', { p_id: +el.dataset.id }); toast('Reversed: points restored.'); parentHome(); },
    upload: async (f) => {
      const files = [...f.files.files]; if (!files.length) return;
      toast('Uploading…');
      const paths = [];
      for (const [i, file] of files.entries()) {
        const path = `${f.dataset.id}/${Date.now()}-${i}.${(file.name.split('.').pop() || 'png').toLowerCase()}`;
        const { error } = await sb.storage.from('passages').upload(path, file, { contentType: file.type });
        if (error) return toast(error.message);
        paths.push(path);
      }
      await rpc('set_passage_images', { p_id: +f.dataset.id, p_images: paths });
      S.passages = {}; toast('Text saved.'); parentHome();
    },
    reqpin: async () => { await rpc('set_require_pin', { p_on: !settings.require_pin }); parentHome(); },
    pin: async (f) => { await rpc('set_pin', { p_pin: f.pin.value }); toast('PIN saved.'); parentHome(); },
    rates: async (f) => { await rpc('update_settings', { p_rate: +f.rate.value, p_min: +f.min.value, p_max: +f.max.value }); toast('Saved.'); parentHome(); },
  });
}

async function markScreen(id, band = null) {
  const t = await q(sb.from('typed_answers').select('*').eq('id', id).single());
  const Q = await q(sb.from('questions').select('*').eq('id', t.question_id).single());
  const time = await q(sb.from('question_times').select('seconds').eq('session_id', t.session_id).eq('question_id', t.question_id).maybeSingle());
  const pts = band ? Math.round(t.max_points * { H1: 1, H2: .85, H3: .75, H4: .65, H5: .55, H6: .45, H7: .35, H8: .15 }[band]) : null;
  view(`
    <div class="row between"><h1>Mark answer</h1><button class="ghost" data-act="back">Back</button></div>
    <div class="small muted">${esc(Q.source || Q.subject)}${time ? ` · ${fmtTime(time.seconds)}` : ''} · ${t.word_count} words</div>
    <div class="card"><b style="font-size:14px">${esc(Q.parts[t.part_no].prompt)}</b></div>
    <div class="card"><p style="white-space:pre-wrap">${esc(t.body)}</p>
      ${t.dictated_words ? `<span class="small" style="color:#0369A1"><span class="dict">Dictated</span> ${t.dictated_words} words used dictation</span>` : ''}
      ${t.possibly_dictated ? '<span class="small" style="color:#0369A1">Possibly dictated (text appeared in large chunks)</span>' : ''}</div>
    <h2>Band (max ${t.max_points} pts)</h2>
    <div class="grid8">${BANDS.map((b) => `<button class="${b === band ? 'solid' : ''}" data-act="band" data-b="${b}">${b}</button>`).join('')}</div>
    <form class="card" data-act="ok"><label>Note to student (optional)<input name="note" ${NO_ASSIST}></label>
      <button class="primary" type="submit" ${band ? '' : 'disabled'}>${band ? `Approve · ${pts} pts` : 'Choose a band'}</button></form>`, {
    back: () => parentHome(),
    band: (el) => markScreen(id, el.dataset.b),
    ok: async (f) => { await rpc('review_typed', { p_id: id, p_band: band, p_note: f.note.value || null }); toast('Approved.'); parentHome(); },
  });
}

boot();
