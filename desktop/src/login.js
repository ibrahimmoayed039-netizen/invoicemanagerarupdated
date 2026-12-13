// login.js — شاشة تسجيل الدخول (وإنشاء أول مستخدم عند أول تشغيل)

function qs(sel) { return document.querySelector(sel); }

let setupMode = false;
let minLen = 4;

function showStatus(message, kind) {
  const box = qs('#loginStatusMsg');
  box.textContent = message;
  box.classList.remove('hidden', 'error', 'success');
  box.classList.add(kind === 'success' ? 'success' : 'error');
}

function reasonMessage(res) {
  switch (res.reason) {
    case 'invalid': return 'اسم المستخدم أو كلمة السر غير صحيحة.';
    case 'locked': return 'محاولات كثيرة خاطئة. حاول بعد ' + res.secondsLeft + ' ثانية.';
    case 'username_required': return 'يرجى إدخال اسم المستخدم.';
    case 'password_short': return 'كلمة السر قصيرة، الحد الأدنى ' + minLen + ' أحرف.';
    case 'username_taken': return 'اسم المستخدم مستخدم بالفعل.';
    default: return 'تعذّر تنفيذ العملية، حاول مجدداً.';
  }
}

async function init() {
  const state = await window.api.auth.getState();
  minLen = state.minPasswordLen || 4;
  setupMode = !state.hasUsers;

  if (setupMode) {
    qs('#loginTitle').textContent = 'إنشاء حساب المدير';
    qs('#loginSubtitle').textContent = 'أول تشغيل: اختر اسم مستخدم وكلمة سر لحماية البرنامج';
    qs('#loginConfirmWrap').classList.remove('hidden');
    qs('#loginPassword').setAttribute('autocomplete', 'new-password');
    qs('#loginSubmitBtn').textContent = 'إنشاء الحساب والدخول';
  }

  if (!setupMode) {
    // أسماء المستخدمين تظهر في قائمة، والمستخدم يكتب كلمة السر فقط
    const select = qs('#loginUserSelect');
    (state.usernames || []).forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    });
    let last = null;
    try { last = localStorage.getItem('lastLoginUser'); } catch (e) { /* تجاهل */ }
    if (last && (state.usernames || []).includes(last)) select.value = last;
    qs('#loginUsername').classList.add('hidden');
    select.classList.remove('hidden');
  }

  qs('#loginSubmitBtn').addEventListener('click', submit);
  ['#loginUsername', '#loginPassword', '#loginPassword2'].forEach((sel) => {
    qs(sel).addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  });
  if (setupMode) qs('#loginUsername').focus();
  else qs('#loginPassword').focus();
}

async function submit() {
  const username = setupMode ? qs('#loginUsername').value.trim() : qs('#loginUserSelect').value;
  const password = qs('#loginPassword').value;
  const btn = qs('#loginSubmitBtn');

  if (!username || !password) {
    showStatus(setupMode ? 'يرجى إدخال اسم المستخدم وكلمة السر.' : 'يرجى إدخال كلمة السر.', 'error');
    return;
  }
  if (setupMode) {
    if (password.length < minLen) { showStatus(reasonMessage({ reason: 'password_short' }), 'error'); return; }
    if (password !== qs('#loginPassword2').value) { showStatus('كلمتا السر غير متطابقتين.', 'error'); return; }
  }

  btn.disabled = true;
  const res = setupMode
    ? await window.api.auth.setup(username, password)
    : await window.api.auth.login(username, password);
  btn.disabled = false;

  if (res.ok) {
    try { localStorage.setItem('lastLoginUser', username); } catch (e) { /* تجاهل */ }
    qs('#loginPassword').value = '';
    await window.api.auth.enterApp();
  } else {
    showStatus(reasonMessage(res), 'error');
    qs('#loginPassword').value = '';
    qs('#loginPassword').focus();
  }
}

init();
