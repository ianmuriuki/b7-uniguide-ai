/* =====================================================================
   UniGuide AI - app.js  (FRONTEND ONLY)

   INTEGRATION GUIDE FOR THE NLP / EXPERT SYSTEM TEAMMATE
   ---------------------------------------------------------------------
   All communication with the backend goes through ONE object:
       UniGuideAdapter.ask(query, context)  ->  Promise<NormalizedResult>

   Two ways to connect (set mode to "live" in Settings or CONFIG.mode):
     A) Define  window.UniGuideBackend = { process: async (query, ctx) => rawResponse }
        before app.js loads (or at any time before the first live query).
     B) Run an HTTP API; the adapter POSTs { query, context } as JSON to
        CONFIG.endpoint and expects a JSON body back.

   Whatever shape the backend returns, adjust ONLY UniGuideAdapter.normalize().
   It maps the raw response to this internal shape:
     { query, intent, entities:{course_code,...}, answer, decision,
       explanation, firedRules:[string | {id,name,description,cf}],
       certaintyFactor:0..1|null, handbookReference, source, mock:boolean }

   After each answer the frontend:
     - renders the chat bubble + the WHY/HOW panel,
     - fires document event "uniguide:response" (detail = NormalizedResult),
     - tells the 3D scene to react (UniGuide3D.react(result)).
   ===================================================================== */
(() => {
  'use strict';

  /* ---------- Helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
  };
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  /* ---------- Configuration ---------- */
  const CONFIG = Object.assign({ mode: 'mock', endpoint: 'http://localhost:5000/api/query', timeoutMs: 8000 }, store.get('uniguide.config', {}));

  /* ---------- DEMONSTRATION DATA (NOT official curriculum) ---------- */
  const COURSES = [
    { code: 'COM 111', title: 'Introduction to Programming', year: 1, prereqs: [], about: 'Foundation programming concepts.' },
    { code: 'MAT 111', title: 'Foundation Mathematics', year: 1, prereqs: [], about: 'Basic mathematics for computing.' },
    { code: 'COM 211', title: 'Data Structures', year: 2, prereqs: ['COM 111'], about: 'Lists, trees, graphs and their algorithms.' },
    { code: 'COM 212', title: 'Database Systems', year: 2, prereqs: ['COM 111'], about: 'Relational modelling and SQL.' },
    { code: 'MAT 211', title: 'Discrete Mathematics', year: 2, prereqs: ['MAT 111'], about: 'Logic, sets and graph theory.' },
    { code: 'COM 311', title: 'Algorithm Design', year: 3, prereqs: ['COM 211', 'MAT 211'], about: 'Algorithm analysis and design techniques.' },
    { code: 'COM 316', title: 'Artificial Intelligence and Expert Systems', year: 3, prereqs: ['COM 211', 'MAT 211'], about: 'Knowledge representation, rule-based reasoning and NLP basics.' },
    { code: 'COM 411', title: 'Machine Learning', year: 4, prereqs: ['COM 316'], about: 'Learning algorithms and evaluation.' }
  ];
  const byCode = Object.fromEntries(COURSES.map(c => [c.code, c]));
  const normCode = s => { const m = String(s || '').toUpperCase().match(/([A-Z]{3})\s*-?\s*(\d{3})/); return m ? `${m[1]} ${m[2]}` : ''; };
  const ancestors = (code, seen = new Set()) => { (byCode[code]?.prereqs || []).forEach(p => { if (!seen.has(p)) { seen.add(p); ancestors(p, seen); } }); return seen; };
  const dependents = code => COURSES.filter(c => c.prereqs.includes(code)).map(c => c.code);
  const levelOf = (code, memo = {}) => memo[code] ?? (memo[code] = (byCode[code]?.prereqs || []).reduce((m, p) => Math.max(m, levelOf(p, memo) + 1), 0));

  const SUGGESTIONS = [
    'What are the prerequisites for registering for COM 316?',
    'What happens if I fail a unit?',
    'What is a supplementary examination?',
    'How do I apply for academic leave?',
    'What are the requirements for credit transfer?'
  ];
  const DEMO_REF = 'DEMONSTRATION DATA - not an official handbook clause. The real clause will be supplied by the knowledge base.';

  /* =====================================================================
     INTEGRATION ADAPTER  (replace mock with real NLP + Inference Engine)
     ===================================================================== */
  const UniGuideAdapter = {
    async ask(query, context = {}) {
      try {
        const raw = CONFIG.mode === 'live' ? await this.callBackend(query, context) : await this.callMock(query);
        return this.normalize(raw, query);
      } catch (err) {
        return this.errorResult(query, err);
      }
    },

    /** LIVE: use window.UniGuideBackend.process if present, otherwise POST to endpoint. */
    async callBackend(query, context) {
      if (window.UniGuideBackend && typeof window.UniGuideBackend.process === 'function') {
        return window.UniGuideBackend.process(query, context);
      }
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), CONFIG.timeoutMs);
      try {
        const res = await fetch(CONFIG.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, context }), signal: ctl.signal });
        if (!res.ok) throw new Error(`Backend responded with HTTP ${res.status}`);
        return await res.json();
      } finally { clearTimeout(timer); }
    },

    /** Map ANY backend response shape to the internal shape. Edit this when joining the teams. */
    normalize(raw, query) {
      const r = raw || {};
      const decision = r.decision ?? r.recommendation ?? '';
      const explanation = r.explanation ?? r.why ?? '';
      return {
        query: r.query ?? query,
        intent: r.intent ?? 'unknown',
        entities: r.entities && typeof r.entities === 'object' ? r.entities : {},
        answer: r.answer ?? r.response ?? ([decision, explanation].filter(Boolean).join('. ') || 'The system returned no answer.'),
        decision,
        explanation,
        firedRules: Array.isArray(r.firedRules) ? r.firedRules : (Array.isArray(r.rules) ? r.rules : []),
        certaintyFactor: typeof r.certaintyFactor === 'number' ? r.certaintyFactor : (typeof r.cf === 'number' ? r.cf : null),
        handbookReference: r.handbookReference ?? r.reference ?? '',
        source: r.source ?? (CONFIG.mode === 'live' ? 'Expert system' : 'Mock mode'),
        mock: !!r.mock
      };
    },

    errorResult(query, err) {
      return { query, intent: 'error', entities: {}, answer: `Sorry, I could not get an answer (${err.message}). Check the backend connection in Settings.`, decision: 'No decision', explanation: String(err.message), firedRules: [], certaintyFactor: null, handbookReference: '', source: 'Frontend error handler', mock: false, error: true };
    },

    async health() {
      if (CONFIG.mode === 'mock') return { ok: true, message: 'Mock mode is active (no backend needed).' };
      if (window.UniGuideBackend && typeof window.UniGuideBackend.process === 'function') return { ok: true, message: 'window.UniGuideBackend.process found.' };
      try { const ctl = new AbortController(); setTimeout(() => ctl.abort(), 4000); await fetch(CONFIG.endpoint, { method: 'OPTIONS', signal: ctl.signal }); return { ok: true, message: 'Endpoint reachable.' }; }
      catch (e) { return { ok: false, message: `Cannot reach ${CONFIG.endpoint}` }; }
    },

    /* ---------- MOCK MODE (demonstration responses only) ---------- */
    async callMock(query) {
      await new Promise(r => setTimeout(r, 900 + Math.random() * 500)); // simulate latency
      const q = query.toLowerCase();
      const code = normCode(query);
      const base = { query, mock: true, source: 'MOCK MODE - demonstration data', handbookReference: DEMO_REF, entities: code ? { course_code: code } : {} };

      if (/credit transfer|transfer credit/.test(q)) return { ...base, intent: 'credit_transfer', decision: 'Possibly eligible - subject to review (demo)',
        explanation: 'Credit transfer usually needs prior units from a recognised institution, a transcript and an equivalence review.',
        answer: 'Demo answer: credit transfer normally requires an official transcript, unit descriptions and approval after an equivalence review. Confirm the exact requirements with the Academic Registry.',
        firedRules: [{ id: 'DEMO-CT-1', description: 'IF transcript provided AND units equivalent THEN transfer may be approved' }], certaintyFactor: 0.7 };
      if (/leave|defer/.test(q)) return { ...base, intent: 'academic_leave', decision: 'Apply before the leave period begins (demo)',
        explanation: 'Academic leave requests are normally submitted with a reason and supporting documents and need approval.',
        answer: 'Demo answer: submit a written request stating the reason and duration, attach supporting documents, and wait for approval before suspending studies.',
        firedRules: [{ id: 'DEMO-AL-1', description: 'IF reason documented AND request approved THEN leave granted' }], certaintyFactor: 0.75 };
      if (/supplementary|\bsupp\b/.test(q)) return { ...base, intent: 'exam_supplementary', decision: 'Supplementary examination may apply (demo)',
        explanation: 'A supplementary examination is a second sitting normally offered to students who narrowly failed a unit.',
        answer: 'Demo answer: a supplementary examination is a repeat sitting for a unit you did not pass, usually subject to eligibility rules and fees.',
        firedRules: [{ id: 'DEMO-EX-2', description: 'IF unit failed AND eligible for resit THEN supplementary allowed' }], certaintyFactor: 0.8 };
      if (/fail/.test(q)) return { ...base, intent: 'failed_unit', decision: 'Supplementary or retake may be required (demo)',
        explanation: 'Failing a unit normally leads to a supplementary examination or a retake, depending on the marks obtained.',
        answer: 'Demo answer: if you fail a unit you may be asked to sit a supplementary examination or retake the unit. Your progression may depend on the outcome.',
        firedRules: [{ id: 'DEMO-EX-1', description: 'IF unit mark below pass mark THEN supplementary OR retake' }, { id: 'DEMO-PR-1', description: 'IF outstanding units THEN progression may be conditional' }], certaintyFactor: 0.78 };
      if (/progress|next year/.test(q)) return { ...base, intent: 'progression', decision: 'Depends on units passed (demo)',
        explanation: 'Progression normally requires the prescribed units of the current year to be passed.',
        answer: 'Demo answer: progression depends on completing the required units; outstanding units may need to be cleared first.',
        firedRules: [{ id: 'DEMO-PR-1', description: 'IF all required units passed THEN progress to next year' }], certaintyFactor: 0.7 };
      if (/prerequisite|register|eligible|\bcom\s?\d{3}\b|\bmat\s?\d{3}\b/.test(q)) {
        const c = byCode[code] || byCode['COM 316'];
        const pre = c.prereqs;
        return { ...base, entities: { course_code: c.code }, intent: 'course_registration',
          decision: pre.length ? `Eligible if you have passed: ${pre.join(', ')} (demo)` : 'No prerequisites listed (demo)',
          explanation: pre.length ? `In the demonstration data, ${c.code} (${c.title}) requires ${pre.join(' and ')}.` : `In the demonstration data, ${c.code} has no prerequisites.`,
          answer: pre.length ? `Demo answer: to register for ${c.code} - ${c.title}, you need ${pre.join(' and ')}. Check the Course Prerequisites page for the tree.` : `Demo answer: ${c.code} has no prerequisites in the demo data.`,
          firedRules: [{ id: 'DEMO-PRQ-1', description: `IF student has passed ${pre.join(' AND ') || 'nothing required'} THEN eligible for ${c.code}` }], certaintyFactor: 0.85 };
      }
      return { ...base, intent: 'unknown', decision: 'No matching rule (demo)', explanation: 'The mock responder did not recognise this question.',
        answer: 'I am in mock mode and only know a few sample topics: prerequisites, failed units, supplementary exams, academic leave and credit transfer. Try one of the suggested questions.', firedRules: [], certaintyFactor: null };
    }
  };
  window.UniGuideAdapter = UniGuideAdapter; // exposed so the teammate can inspect/test in the console

  /* ---------- State ---------- */
  const state = { view: 'dashboard', busy: false, results: new Map(), msgId: 0, selected: null, recent: store.get('uniguide.recent', []), tour: false };
  const TITLES = { dashboard: 'Dashboard', assistant: 'AI Academic Assistant', prerequisites: 'Course Prerequisites', exams: 'Examination Regulations', progression: 'Academic Progression', leave: 'Academic Leave', credit: 'Credit Transfer', explorer: '3D Academic Explorer', settings: 'Settings' };

  /* ---------- Navigation ---------- */
  function navigate(view) {
    if (!TITLES[view]) view = 'dashboard';
    state.view = view;
    $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${view}`));
    $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
    $('#page-title').textContent = TITLES[view];
    closeMenu(); window.scrollTo({ top: 0 });
    if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
    if (view === 'explorer' && window.UniGuide3D) setTimeout(() => window.UniGuide3D.onShow(), 60);
    if (view === 'assistant') setTimeout(() => $('#chat-input')?.focus(), 80);
  }
  const openMenu = () => { $('#sidebar').classList.add('open'); $('#scrim').classList.add('open'); };
  const closeMenu = () => { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); };

  /* ---------- Chat ---------- */
  function addMessage(role, html, opts = {}) {
    const log = $('#chat-log'); const id = ++state.msgId;
    const el = document.createElement('div');
    el.className = `msg ${role}${opts.error ? ' error' : ''}`; el.dataset.id = id;
    el.innerHTML = `<div class="avatar"><i class="fa-solid ${role === 'user' ? 'fa-user' : 'fa-robot'}"></i></div><div class="bubble">${html}</div>`;
    log.appendChild(el); log.scrollTop = log.scrollHeight;
    return { el, id };
  }
  const textToHtml = t => esc(t).replace(/\n/g, '<br>');

  function showTyping() {
    const m = addMessage('ai', '<span class="typing"><span></span><span></span><span></span></span>');
    m.el.id = 'typing-msg'; return m.el;
  }

  function welcome() {
    addMessage('ai', 'Hello! I am UniGuide AI. Ask me about prerequisites, examinations, progression, academic leave or credit transfer.<br><small class="muted">Currently in MOCK MODE: answers are demonstration data.</small>');
  }

  async function sendQuery(text) {
    text = (text || '').trim();
    if (!text || state.busy) return;
    if (state.view !== 'assistant') navigate('assistant');
    state.busy = true; $('#send-btn').disabled = true;
    addMessage('user', textToHtml(text));
    pushRecent(text);
    const input = $('#chat-input'); input.value = ''; autoGrow();
    const typing = showTyping();

    const result = await UniGuideAdapter.ask(text, { selectedCourse: state.selected });

    typing.remove();
    const m = addMessage('ai', `${textToHtml(result.answer)}${result.mock ? '<br><small class="muted"><i class="fa-solid fa-flask"></i> Demo response</small>' : ''}<br><button class="why-link"><i class="fa-solid fa-brain"></i> Why / How</button>`, { error: result.error });
    state.results.set(m.id, result);
    m.el.querySelector('.why-link').addEventListener('click', () => renderExplain(result));
    renderExplain(result);
    reactToResult(result);
    state.busy = false; $('#send-btn').disabled = false; input.focus();
  }

  function reactToResult(result) {
    document.dispatchEvent(new CustomEvent('uniguide:response', { detail: result }));
    const code = normCode(result.entities?.course_code || result.entities?.courseCode);
    if (code && byCode[code]) selectCourse(code, { quiet: true });
    if (window.UniGuide3D) window.UniGuide3D.react(result);
  }

  function clearChat() { $('#chat-log').innerHTML = ''; state.results.clear(); resetExplain(); welcome(); toast('Conversation cleared'); }

  function autoGrow() { const t = $('#chat-input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 120) + 'px'; }

  /* ---------- Recent queries ---------- */
  function pushRecent(q) { state.recent = [q, ...state.recent.filter(x => x !== q)].slice(0, 5); store.set('uniguide.recent', state.recent); renderRecent(); }
  function renderRecent() {
    const ul = $('#recent-list');
    ul.innerHTML = state.recent.length ? state.recent.map((q, i) => `<li><button data-i="${i}"><i class="fa-solid fa-clock-rotate-left"></i> ${esc(q)}</button></li>`).join('') : '<li class="muted small">No queries yet. Try the AI assistant.</li>';
    $$('button', ul).forEach(b => b.addEventListener('click', () => sendQuery(state.recent[+b.dataset.i])));
  }

  /* ---------- WHY / HOW panel ---------- */
  function resetExplain() { $('#ex-empty').hidden = false; $('#ex-body').hidden = true; }
  function renderExplain(r) {
    $('#ex-empty').hidden = true; $('#ex-body').hidden = false;
    $('#ex-decision').textContent = r.decision || 'No decision supplied';
    const ent = Object.entries(r.entities || {});
    $('#ex-entities').innerHTML = `<span class="chip"><b>intent:</b> ${esc(r.intent)}</span>` + ent.map(([k, v]) => `<span class="chip"><b>${esc(k)}:</b> ${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</span>`).join('');
    $('#ex-why').textContent = r.explanation || 'No explanation supplied by the inference engine.';
    $('#ex-rules').innerHTML = r.firedRules?.length ? r.firedRules.map(x => {
      if (typeof x === 'string') return `<li>${esc(x)}</li>`;
      const label = [x.id, x.name].filter(Boolean).join(' - ');
      return `<li><b>${esc(label)}</b>${x.description ? `: ${esc(x.description)}` : ''}${typeof x.cf === 'number' ? ` <span class="muted">(CF ${x.cf})</span>` : ''}</li>`;
    }).join('') : '<li class="muted">No rules reported.</li>';
    const cf = r.certaintyFactor;
    $('#ex-cf-fill').style.width = typeof cf === 'number' ? `${Math.max(0, Math.min(1, cf)) * 100}%` : '0%';
    $('#ex-cf-text').textContent = typeof cf === 'number' ? `${cf.toFixed(2)}${r.mock ? ' (demo)' : ''}` : 'Not supplied';
    $('#ex-ref').textContent = r.handbookReference || 'No handbook reference supplied.';
    $('#ex-source').textContent = r.source || 'Unknown';
    $('#ex-json').textContent = JSON.stringify(r, null, 2);
  }

  /* ---------- Courses / prerequisite tree ---------- */
  function selectCourse(code, opts = {}) {
    code = normCode(code);
    const c = byCode[code];
    if (!c) { toast(`Course "${code || 'unknown'}" not found in demo data`); return false; }
    state.selected = code;
    $('#course-search').value = code;
    renderCourseInfo(code); renderTree(code); renderExplorerInfo(code);
    if (window.UniGuide3D && !opts.from3d) window.UniGuide3D.select(code);
    return true;
  }

  function renderCourseInfo(code) {
    const c = byCode[code]; const anc = [...ancestors(code)]; const dep = dependents(code);
    const chip = x => `<button class="chip" data-course="${x}">${x}</button>`;
    $('#course-info').innerHTML = `
      <div class="cinfo-title"><div><h3>${esc(c.code)}</h3><b>${esc(c.title)}</b></div><span class="chip">Year ${c.year}</span></div>
      <p>${esc(c.about)}</p>
      <label class="muted small">DIRECT PREREQUISITES</label><div class="chips">${c.prereqs.length ? c.prereqs.map(chip).join('') : '<span class="muted">None</span>'}</div>
      <label class="muted small">FULL PREREQUISITE CHAIN</label><div class="chips">${anc.length ? anc.map(chip).join('') : '<span class="muted">None</span>'}</div>
      <label class="muted small">UNLOCKS</label><div class="chips">${dep.length ? dep.map(chip).join('') : '<span class="muted">Nothing further</span>'}</div>
      <div class="btn-row">
        <button class="btn btn-primary btn-sm" data-ask="What are the prerequisites for registering for ${esc(c.code)}?"><i class="fa-solid fa-robot"></i> Ask the assistant</button>
        <button class="btn btn-ghost btn-sm" data-go="explorer"><i class="fa-solid fa-cube"></i> View in 3D</button>
      </div>
      <p class="demo-tag"><i class="fa-solid fa-flask"></i> Demonstration data.</p>`;
  }

  /** Draws the subgraph: prerequisite chain + selected course + courses it unlocks. */
  function renderTree(code) {
    const nodes = [...new Set([...ancestors(code), code, ...dependents(code)])];
    const levels = {}; nodes.forEach(n => (levels[levelOf(n)] ||= []).push(n));
    const keys = Object.keys(levels).map(Number).sort((a, b) => a - b);
    const W = 140, H = 40, GX = 60, GY = 22;
    const maxRows = Math.max(...keys.map(k => levels[k].length));
    const width = keys.length * (W + GX) - GX + 20, height = maxRows * (H + GY) - GY + 20;
    const pos = {};
    keys.forEach((k, ci) => { const col = levels[k]; const off = (height - (col.length * (H + GY) - GY)) / 2; col.forEach((n, ri) => pos[n] = { x: 10 + ci * (W + GX), y: off + ri * (H + GY) }); });
    let edges = '';
    nodes.forEach(n => byCode[n].prereqs.filter(p => pos[p]).forEach(p => {
      const a = pos[p], b = pos[n]; const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
      edges += `<path class="tedge" d="M${x1},${y1} C${x1 + 30},${y1} ${x2 - 30},${y2} ${x2},${y2}" marker-end="url(#arr)"/>`;
    }));
    const boxes = nodes.map(n => `<g class="tnode${n === code ? ' sel' : ''}" data-course="${n}" transform="translate(${pos[n].x},${pos[n].y})"><rect width="${W}" height="${H}" rx="10"/><text x="${W / 2}" y="17" text-anchor="middle" font-weight="700">${n}</text><text x="${W / 2}" y="31" text-anchor="middle">${esc(byCode[n].title.slice(0, 22))}</text></g>`).join('');
    $('#prereq-tree').innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="${width}" role="img" aria-label="Prerequisite tree for ${code}"><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#9aa7d6"/></marker></defs>${edges}${boxes}</svg>`;
  }

  function searchCourse() {
    const raw = $('#course-search').value; const code = normCode(raw);
    if (!raw.trim()) return toast('Enter a course code, e.g. COM 316');
    if (!selectCourse(code)) $('#course-info').insertAdjacentHTML('afterbegin', '');
  }

  /* ---------- 3D explorer side panel ---------- */
  function renderExplorerInfo(code) {
    const box = $('#explorer-info');
    if (!code || !byCode[code]) { box.innerHTML = '<h3><i class="fa-solid fa-cube"></i> Academic Explorer</h3><p class="muted">Click a course node in the 3D scene, or ask the assistant about a course and watch the scene react.</p><p class="demo-tag">Demo course data.</p>'; return; }
    const c = byCode[code];
    box.innerHTML = `<h3><i class="fa-solid fa-cube"></i> ${esc(c.code)}</h3><b>${esc(c.title)}</b><p>${esc(c.about)}</p>
      <p class="small"><b>Requires:</b> ${c.prereqs.join(', ') || 'none'}<br><b>Unlocks:</b> ${dependents(code).join(', ') || 'nothing further'}</p>
      <div class="btn-row"><button class="btn btn-primary btn-sm" data-ask="What are the prerequisites for registering for ${esc(c.code)}?"><i class="fa-solid fa-robot"></i> Ask assistant</button>
      <button class="btn btn-ghost btn-sm" data-go="prerequisites"><i class="fa-solid fa-diagram-project"></i> Open tree</button></div>
      <p class="demo-tag"><i class="fa-solid fa-flask"></i> Demonstration data.</p>`;
  }

  /* ---------- Exam regulations (demo data) ---------- */
  const EXAMS = {
    supplementary: { icon: 'fa-rotate', title: 'Supplementary examinations', text: 'A repeat sitting offered to students who did not pass a unit at the first attempt.', points: ['Usually offered after the main examination period', 'Eligibility depends on the marks obtained', 'Fees and deadlines are set by the university'], ask: 'What is a supplementary examination?' },
    special: { icon: 'fa-star', title: 'Special examinations', text: 'Granted when a student could not sit the main examination for a valid, documented reason.', points: ['Supporting evidence is normally required', 'Request must be approved before sitting', 'Handled separately from supplementary exams'], ask: 'What is a special examination?' },
    retake: { icon: 'fa-repeat', title: 'Retakes', text: 'Re-attending a unit when the pass mark was not reached and a repeat is required.', points: ['May require re-registering for the unit', 'Can affect progression', 'Limits on attempts may apply'], ask: 'What happens if I fail a unit?' },
    eligibility: { icon: 'fa-clipboard-check', title: 'Examination eligibility', text: 'Conditions a student must meet to sit an examination.', points: ['Registered for the unit', 'Fees requirements met', 'Attendance and coursework requirements satisfied'], ask: 'Am I eligible to sit my examinations?' }
  };
  function renderExams(key = 'supplementary') {
    $('#exam-tabs').innerHTML = Object.entries(EXAMS).map(([k, v]) => `<button class="tab${k === key ? ' active' : ''}" data-exam="${k}"><i class="fa-solid ${v.icon}"></i> ${v.title.split(' ')[0]}</button>`).join('');
    const e = EXAMS[key];
    $('#exam-content').innerHTML = `<h3>${e.title}</h3><p>${e.text}</p><ul>${e.points.map(p => `<li>${p}</li>`).join('')}</ul>
      <p class="demo-tag"><i class="fa-solid fa-flask"></i> Demonstration data - not official university regulations.</p>
      <button class="btn btn-primary" data-ask="${esc(e.ask)}"><i class="fa-solid fa-robot"></i> Ask the assistant</button>`;
    $$('[data-exam]').forEach(b => b.addEventListener('click', () => renderExams(b.dataset.exam)));
  }

  /* ---------- Reusable checklists (progression / leave / credit) ---------- */
  function initChecklist({ listId, barId, textId, storeKey, items, onChange }) {
    const saved = store.get(storeKey, {});
    const ul = $(`#${listId}`);
    ul.innerHTML = items.map((it, i) => `<li><label><input type="checkbox" data-i="${i}" ${saved[i] ? 'checked' : ''}> ${esc(it.label)}</label></li>`).join('');
    const update = () => {
      const checks = $$('input', ul).map(c => c.checked);
      store.set(storeKey, Object.fromEntries(checks.map((c, i) => [i, c])));
      const n = checks.filter(Boolean).length;
      $(`#${barId}`).style.width = `${(n / items.length) * 100}%`;
      $(`#${textId}`).textContent = `${n} of ${items.length} completed`;
      onChange?.(checks);
    };
    $$('input', ul).forEach(c => c.addEventListener('change', update)); update();
  }

  function initSections() {
    const units = COURSES.slice(0, 5);
    initChecklist({ listId: 'prog-units', barId: 'prog-bar', textId: 'prog-text', storeKey: 'uniguide.prog', items: units.map(c => ({ label: `${c.code} - ${c.title}` })) });
    $('#prog-check-btn').addEventListener('click', () => {
      const passed = $$('#prog-units input').map((c, i) => c.checked ? units[i].code : null).filter(Boolean);
      const ok = COURSES.filter(c => !passed.includes(c.code) && c.prereqs.every(p => passed.includes(p)));
      const box = $('#prog-result'); box.hidden = false;
      box.innerHTML = ok.length ? `<b>Units whose demo prerequisites you satisfy:</b><div class="chips">${ok.map(c => `<button class="chip" data-course="${c.code}">${c.code}</button>`).join('')}</div>` : 'No further units are unlocked by your current selection (demo data).';
    });
    initChecklist({ listId: 'leave-list', barId: 'leave-bar', textId: 'leave-text', storeKey: 'uniguide.leave', items: [{ label: 'Written application stating reason and duration' }, { label: 'Supporting documents (e.g. medical or financial)' }, { label: 'Clearance of outstanding fees (if required)' }, { label: 'Approval from the relevant office before leave begins' }] });
    initChecklist({ listId: 'credit-list', barId: 'credit-bar', textId: 'credit-text', storeKey: 'uniguide.credit', items: [{ label: 'Official transcript from the previous institution' }, { label: 'Unit descriptions / syllabi' }, { label: 'Units passed at a recognised institution' }, { label: 'Equivalence review requested' }] });
  }

  /* ---------- Settings ---------- */
  function updateModePills() {
    $$('[data-mode-pill]').forEach(p => { const live = CONFIG.mode === 'live'; p.classList.toggle('live', live); p.innerHTML = live ? '<i class="fa-solid fa-plug"></i> LIVE' : '<i class="fa-solid fa-flask"></i> MOCK MODE'; });
  }
  function initSettings() {
    $('#set-mode').value = CONFIG.mode; $('#set-endpoint').value = CONFIG.endpoint;
    $('#set-save').addEventListener('click', () => {
      CONFIG.mode = $('#set-mode').value; CONFIG.endpoint = $('#set-endpoint').value.trim() || CONFIG.endpoint;
      store.set('uniguide.config', { mode: CONFIG.mode, endpoint: CONFIG.endpoint }); updateModePills(); toast('Settings saved');
    });
    $('#set-test').addEventListener('click', async () => {
      const st = $('#set-status'); st.textContent = 'Testing...';
      CONFIG.mode = $('#set-mode').value; CONFIG.endpoint = $('#set-endpoint').value.trim() || CONFIG.endpoint;
      const h = await UniGuideAdapter.health(); st.textContent = (h.ok ? 'OK: ' : 'Failed: ') + h.message;
    });
    $('#set-reset-history').addEventListener('click', () => { state.recent = []; store.set('uniguide.recent', []); renderRecent(); toast('Saved history cleared'); });
    updateModePills();
  }

  /* ---------- Global event wiring (event delegation) ---------- */
  function wire() {
    document.addEventListener('click', e => {
      const go = e.target.closest('[data-go]'); if (go) return navigate(go.dataset.go);
      const ask = e.target.closest('[data-ask]'); if (ask) return sendQuery(ask.dataset.ask);
      const course = e.target.closest('[data-course]'); if (course) { navigate(state.view === 'explorer' ? 'explorer' : 'prerequisites'); return selectCourse(course.dataset.course); }
      const nav = e.target.closest('.nav-item'); if (nav) return navigate(nav.dataset.view);
    });
    $('#menu-btn').addEventListener('click', openMenu); $('#scrim').addEventListener('click', closeMenu);
    $('#send-btn').addEventListener('click', () => sendQuery($('#chat-input').value));
    $('#chat-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendQuery(e.target.value); } });
    $('#chat-input').addEventListener('input', autoGrow);
    $('#clear-btn').addEventListener('click', clearChat);
    $('#clear-recent').addEventListener('click', () => { state.recent = []; store.set('uniguide.recent', []); renderRecent(); });
    $('#ex-json-btn').addEventListener('click', () => { const j = $('#ex-json'); j.hidden = !j.hidden; });
    $('#course-search-btn').addEventListener('click', searchCourse);
    $('#course-search').addEventListener('keydown', e => { if (e.key === 'Enter') searchCourse(); });
    $('#back-dashboard-btn').addEventListener('click', () => navigate('dashboard'));
    $$('[data-3d]').forEach(b => b.addEventListener('click', () => window.UniGuide3D?.[b.dataset['3d']]?.()));
    $('#tour-btn').addEventListener('click', () => {
      if (!window.UniGuide3D) return toast('3D scene not ready');
      state.tour = !state.tour; window.UniGuide3D.tour(state.tour);
      $('#tour-btn').innerHTML = state.tour ? '<i class="fa-solid fa-stop"></i> Stop tour' : '<i class="fa-solid fa-play"></i> Guided tour';
    });
    window.addEventListener('hashchange', () => navigate(location.hash.slice(1)));
  }

  /* ---------- Init ---------- */
  function init() {
    $('#course-list').innerHTML = COURSES.map(c => `<option value="${c.code}">${esc(c.title)}</option>`).join('');
    $('#course-chips').innerHTML = COURSES.map(c => `<button class="chip" data-course="${c.code}">${c.code}</button>`).join('');
    $('#suggestions').innerHTML = SUGGESTIONS.map(s => `<button class="chip" data-ask="${esc(s)}">${esc(s)}</button>`).join('');
    wire(); renderRecent(); renderExams(); initSections(); initSettings(); welcome(); renderExplorerInfo(null);
    selectCourse('COM 316', { quiet: true });
    if (window.UniGuide3D) window.UniGuide3D.init({ courses: COURSES, onSelect: code => selectCourse(code, { from3d: true }), onBack: () => navigate('dashboard') });
    navigate(TITLES[location.hash.slice(1)] ? location.hash.slice(1) : 'dashboard');
  }
  document.addEventListener('DOMContentLoaded', init);
})();