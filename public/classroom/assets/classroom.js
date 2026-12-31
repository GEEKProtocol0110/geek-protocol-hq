const API_URL = '/api/lobbies?service=classroom';
const SESSION_URL = '/api/session';

const $ = (selector) => document.querySelector(selector);
const state = {
  session: { hasSession: false, signedInWithPasskey: false, displayName: '' },
  teacherClasses: [],
  learnerClasses: [],
  selectedClassId: '',
  dashboard: null
};

const setStatus = (message, isError = false) => {
  const el = $('[data-status]');
  if (!el) return;
  el.textContent = message || '';
  el.classList.toggle('error', Boolean(isError));
};

const el = (tag, { className, text, attrs } = {}) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  }
  return node;
};

const apiGet = async (params = '') => {
  const res = await fetch(`${API_URL}${params}`, { credentials: 'same-origin' });
  const data = await res.json().catch(() => ({ ok: false, error: 'Could not read server response.' }));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Request failed.');
  return data;
};

const apiPost = async (body) => {
  const res = await fetch(API_URL, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'Could not read server response.' }));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Request failed.');
  return data;
};

const ensureSession = async (nickname) => {
  if (state.session.hasSession) return;
  const res = await fetch(SESSION_URL, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: nickname })
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'Could not start a guest session.' }));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Could not start a guest session.');
  state.session.hasSession = true;
};

const switchTab = (name) => {
  for (const tab of document.querySelectorAll('[data-tab]')) {
    const active = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(active));
  }
  for (const panel of document.querySelectorAll('[data-panel]')) {
    panel.hidden = panel.dataset.panel !== name;
  }
};

const confirmAction = (title, copy, confirmLabel) => new Promise((resolve) => {
  const dialog = $('[data-confirm-dialog]');
  if (!dialog || typeof dialog.showModal !== 'function') {
    resolve(true);
    return;
  }
  $('[data-dialog-title]').textContent = title;
  $('[data-dialog-copy]').textContent = copy;
  $('[data-dialog-confirm]').textContent = confirmLabel;
  const onClose = () => {
    dialog.removeEventListener('close', onClose);
    resolve(dialog.returnValue === 'confirm');
  };
  dialog.addEventListener('close', onClose);
  dialog.showModal();
});

const renderTeacherClasses = () => {
  const gate = $('[data-teacher-gate]');
  const workspace = $('[data-teacher-workspace]');
  const signedIn = Boolean(state.session.signedInWithPasskey);
  gate.hidden = signedIn;
  workspace.hidden = !signedIn;
  if (!signedIn) return;

  const list = $('[data-teacher-list]');
  const empty = $('[data-teacher-empty]');
  list.replaceChildren();
  empty.hidden = state.teacherClasses.length > 0;

  for (const cls of state.teacherClasses) {
    const card = el('article', { className: `class-item${cls.id === state.selectedClassId ? ' selected' : ''}` });
    const head = el('div', { className: 'class-item-head' });
    head.append(
      el('strong', { text: cls.name }),
      el('span', { className: `pill${cls.status === 'closed' ? ' closed' : ''}`, text: cls.status })
    );
    const meta = el('p', {
      className: 'muted',
      text: `${cls.approvedCount} approved · ${cls.pendingCount} pending${cls.code ? ` · Code ${cls.code}` : cls.codeExpired ? ' · Code expired' : ''}`
    });
    const actions = el('div', { className: 'actions' });
    const openBtn = el('button', { className: 'secondary', text: 'Open dashboard', attrs: { type: 'button' } });
    openBtn.addEventListener('click', () => loadDashboard(cls.id));
    actions.append(openBtn);
    card.append(head, meta, actions);
    list.append(card);
  }
};

const renderDashboard = () => {
  const wrap = $('[data-dashboard]');
  const dash = state.dashboard;
  if (!dash || !state.session.signedInWithPasskey) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const cls = dash.classroom;
  $('[data-dash-name]').textContent = cls.name;
  const statusEl = $('[data-dash-status]');
  statusEl.textContent = cls.status;
  statusEl.className = `pill${cls.status === 'closed' ? ' closed' : ''}`;

  const codeBox = $('[data-code-box]');
  codeBox.hidden = cls.status !== 'open';
  if (cls.status === 'open') {
    const expired = Boolean(cls.codeExpired || !cls.code);
    $('[data-dash-code]').textContent = expired ? 'Expired — rotate for a new code' : cls.code;
    $('[data-dash-link]').value = expired ? '' : `${location.origin}${cls.joinPath}`;
    $('[data-copy-code]').disabled = expired;
    $('[data-copy-link]').disabled = expired;
  }

  $('[data-stat-approved]').textContent = String(dash.learners.length);
  $('[data-stat-pending]').textContent = String(dash.pending.length);
  $('[data-stat-stuck]').textContent = String(dash.stuckCount);
  $('[data-retention-note]').textContent = `Class data retention: up to ${dash.notes.retentionDays} days unless deleted sooner.`;
  $('[data-close-class]').hidden = cls.status === 'closed';

  const hardWrap = $('[data-hard-topics-wrap]');
  const hardList = $('[data-hard-topics]');
  hardList.replaceChildren();
  hardWrap.hidden = dash.hardTopics.length === 0;
  for (const topic of dash.hardTopics) {
    hardList.append(el('span', {
      className: 'topic-chip',
      text: `${topic.name} (${topic.learnersStuck} ${topic.learnersStuck === 1 ? 'learner' : 'learners'} · ${topic.reviewConcepts} review)`
    }));
  }

  const pendingWrap = $('[data-pending-wrap]');
  const pendingList = $('[data-pending-list]');
  pendingList.replaceChildren();
  pendingWrap.hidden = dash.pending.length === 0;
  for (const item of dash.pending) {
    const row = el('div', { className: 'pending-row' });
    row.append(el('strong', { text: item.nickname }));
    const actions = el('div', { className: 'actions' });
    const approveBtn = el('button', { className: 'primary', text: 'Approve', attrs: { type: 'button' } });
    approveBtn.addEventListener('click', () => handleReview(cls.id, item.memberId, 'approve', item.nickname));
    const denyBtn = el('button', { className: 'secondary', text: 'Deny', attrs: { type: 'button' } });
    denyBtn.addEventListener('click', () => handleReview(cls.id, item.memberId, 'deny', item.nickname));
    actions.append(approveBtn, denyBtn);
    row.append(actions);
    pendingList.append(row);
  }

  const learnersList = $('[data-learners-list]');
  const learnersEmpty = $('[data-learners-empty]');
  learnersList.replaceChildren();
  learnersEmpty.hidden = dash.learners.length > 0;

  for (const learner of dash.learners) {
    const card = el('article', { className: `learner-card${learner.needsLook ? ' stuck' : ''}` });
    const head = el('div', { className: 'learner-head' });
    head.append(
      el('strong', { text: learner.nickname }),
      el('span', { className: `pill${learner.needsLook ? ' warn' : ''}`, text: learner.needsLook ? 'Needs a look' : 'On track' })
    );

    const metrics = el('div', { className: 'learner-metrics' });
    const addMetric = (label, value) => {
      const box = el('div', { className: 'metric' });
      box.append(el('span', { text: label }), el('strong', { text: value }));
      metrics.append(box);
    };
    addMetric('Last active', learner.lastActiveDay || 'No activity yet');
    addMetric(
      'Daily Signal',
      learner.dailySignal.rounds > 0
        ? `${learner.dailySignal.rounds} rounds${learner.dailySignal.recentAccuracy !== null ? ` · ${learner.dailySignal.recentAccuracy}%` : ''}`
        : 'Not tried yet'
    );
    addMetric('Study with A.C.E.', `${learner.study.review} review · ${learner.study.confidence} confident`);
    addMetric('Learning path', `${learner.learningPath.tier} · Lv ${learner.learningPath.level}`);

    card.append(head, metrics);
    if (learner.reasons.length > 0) {
      const ul = el('ul', { className: 'reason-list' });
      for (const reason of learner.reasons) ul.append(el('li', { text: reason }));
      card.append(ul);
    }

    const actions = el('div', { className: 'actions' });
    const removeBtn = el('button', { className: 'secondary', text: 'Remove from class', attrs: { type: 'button' } });
    removeBtn.addEventListener('click', () => handleReview(cls.id, learner.memberId, 'removeLearner', learner.nickname));
    actions.append(removeBtn);
    card.append(actions);
    learnersList.append(card);
  }
};

const renderLearnerClasses = () => {
  const list = $('[data-learner-list]');
  const empty = $('[data-learner-empty]');
  list.replaceChildren();
  empty.hidden = state.learnerClasses.length > 0;

  for (const item of state.learnerClasses) {
    const card = el('article', { className: 'class-item' });
    const head = el('div', { className: 'class-item-head' });
    head.append(
      el('strong', { text: item.name }),
      el('span', { className: `pill${item.joinStatus === 'pending' ? ' warn' : ''}`, text: item.joinStatus === 'approved' ? 'Approved' : 'Waiting for teacher' })
    );
    card.append(head, el('p', { className: 'muted', text: `Nickname: ${item.nickname}` }));

    if (item.joinStatus === 'approved' && item.activities.length) {
      const links = el('div', { className: 'activity-links' });
      for (const act of item.activities) {
        links.append(el('a', { text: act.label, attrs: { href: act.href } }));
      }
      card.append(links);
    }

    const actions = el('div', { className: 'actions' });
    const leaveBtn = el('button', { className: 'secondary', text: 'Leave class', attrs: { type: 'button' } });
    leaveBtn.addEventListener('click', () => handleLeave(item.id, item.name));
    actions.append(leaveBtn);
    card.append(actions);
    list.append(card);
  }
};

const refreshOverview = async () => {
  const data = await apiGet();
  state.session = data.session;
  state.teacherClasses = data.teacherClasses || [];
  state.learnerClasses = data.learnerClasses || [];
  renderTeacherClasses();
  renderLearnerClasses();
  if (state.selectedClassId && !state.teacherClasses.some(c => c.id === state.selectedClassId)) {
    state.selectedClassId = '';
    state.dashboard = null;
  }
  renderDashboard();
};

const loadDashboard = async (classId) => {
  try {
    setStatus('Loading class dashboard...');
    const data = await apiGet(`&classId=${encodeURIComponent(classId)}`);
    state.selectedClassId = classId;
    state.dashboard = data.dashboard;
    renderTeacherClasses();
    renderDashboard();
    setStatus('');
  } catch (error) {
    setStatus(error.message, true);
  }
};

const handleReview = async (classId, memberId, action, nickname) => {
  try {
    await apiPost({ action, classId, memberId });
    const label = action === 'approve' ? 'Approved' : action === 'deny' ? 'Denied' : 'Removed';
    setStatus(`${label} ${nickname}.`);
    await refreshOverview();
    await loadDashboard(classId);
  } catch (error) {
    setStatus(error.message, true);
  }
};

const handleLeave = async (classId, name) => {
  const ok = await confirmAction(
    'Leave this class?',
    `Leave ${name}? Leaving removes only your class link. Your own HQ progress stays yours.`,
    'Leave class'
  );
  if (!ok) return;
  try {
    await apiPost({ action: 'leave', classId });
    setStatus(`Left ${name}.`);
    await refreshOverview();
  } catch (error) {
    setStatus(error.message, true);
  }
};

const copyText = async (value, label) => {
  try {
    await navigator.clipboard.writeText(value);
    setStatus(`${label} copied.`);
  } catch {
    setStatus(`Could not copy automatically. Copy manually: ${value}`);
  }
};

const wireEvents = () => {
  for (const tab of document.querySelectorAll('[data-tab]')) {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  }

  $('[data-create-form]')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value;
    const activities = [...form.querySelectorAll('input[name="activities"]:checked')].map(i => i.value);
    try {
      const data = await apiPost({ action: 'create', name, activities });
      form.reset();
      for (const box of form.querySelectorAll('input[name="activities"]')) box.checked = true;
      setStatus(`Class "${data.classroom.name}" created. Code: ${data.classroom.code}`);
      await refreshOverview();
      await loadDashboard(data.classroom.id);
    } catch (error) {
      setStatus(error.message, true);
    }
  });

  $('[data-join-form]')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const code = form.elements.code.value.trim().toUpperCase();
    const nickname = form.elements.nickname.value.trim();
    const ageConfirmed = form.elements.ageConfirmed.checked;
    try {
      await ensureSession(nickname);
      const data = await apiPost({ action: 'join', code, nickname, ageConfirmed });
      form.reset();
      setStatus(`Join request sent to "${data.membership.name}". Waiting for teacher approval.`);
      await refreshOverview();
    } catch (error) {
      setStatus(error.message, true);
    }
  });

  $('[data-copy-code]')?.addEventListener('click', () => {
    if (state.dashboard?.classroom?.code) copyText(state.dashboard.classroom.code, 'Join code');
  });
  $('[data-copy-link]')?.addEventListener('click', () => {
    const link = $('[data-dash-link]')?.value;
    if (link) copyText(link, 'Join link');
  });
  $('[data-refresh-dash]')?.addEventListener('click', () => {
    if (state.selectedClassId) loadDashboard(state.selectedClassId);
  });
  $('[data-rotate-code]')?.addEventListener('click', async () => {
    if (!state.selectedClassId) return;
    try {
      const data = await apiPost({ action: 'rotateCode', classId: state.selectedClassId });
      setStatus(`Join code rotated. Previous code is now invalid. New code: ${data.classroom.code}`);
      await refreshOverview();
      await loadDashboard(state.selectedClassId);
    } catch (error) {
      setStatus(error.message, true);
    }
  });
  $('[data-close-class]')?.addEventListener('click', async () => {
    const cls = state.dashboard?.classroom;
    if (!cls) return;
    const ok = await confirmAction(
      'Close this class?',
      `Close "${cls.name}"? Its join code will stop working immediately, and class data will expire after 30 days.`,
      'Close class'
    );
    if (!ok) return;
    try {
      await apiPost({ action: 'close', classId: cls.id });
      setStatus(`Closed "${cls.name}".`);
      await refreshOverview();
      await loadDashboard(cls.id);
    } catch (error) {
      setStatus(error.message, true);
    }
  });
  $('[data-delete-class]')?.addEventListener('click', async () => {
    const cls = state.dashboard?.classroom;
    if (!cls) return;
    const ok = await confirmAction(
      'Delete all class data?',
      `Delete "${cls.name}" and remove all class records from the server? Learners keep their own HQ progress.`,
      'Delete class data'
    );
    if (!ok) return;
    try {
      await apiPost({ action: 'delete', classId: cls.id });
      state.selectedClassId = '';
      state.dashboard = null;
      setStatus(`Deleted "${cls.name}".`);
      await refreshOverview();
    } catch (error) {
      setStatus(error.message, true);
    }
  });
};

const init = async () => {
  wireEvents();
  const params = new URLSearchParams(location.search);
  const joinCode = (params.get('join') || '').trim().toUpperCase();
  if (joinCode) {
    $('[data-join-code-input]').value = joinCode;
    switchTab('learner');
  }
  try {
    await refreshOverview();
    if (!joinCode && !state.session.signedInWithPasskey && state.learnerClasses.length > 0) {
      switchTab('learner');
    }
  } catch (error) {
    setStatus(error.message, true);
  }
};

init();
