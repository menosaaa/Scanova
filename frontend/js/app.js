// main app logic

const API_BASE = 'http://localhost:8002';

let selectedCategory = "brain_mri";
let isAuthenticated = false;
let currentUser = null;
let scanHistory = [];
let patientsList = [];
let selectedPatient = null;

// runs when any html page finishes loading
document.addEventListener('DOMContentLoaded', () => {
  const page = window.location.pathname.split('/').pop() || 'index.html';
  if (!restoreSession(page)) return;

  initScanHistory();
  if (page === 'upload.html') {
    initUploadPage();
    initDropZone();
    loadPatients();
  } else if (page === 'report.html') {
    renderReportPage();
  } else if (page === 'history.html') {
    loadPatients();
    loadScansFromBackend();
  } else if (page === 'stats.html') {
    loadScansFromBackend();
    loadStatsAndRenderCharts();
  }
});

// load cached scans if available
function initScanHistory() {
  const stored = localStorage.getItem('scanova_scan_history');
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].patient_name) {
        scanHistory = parsed;
      } else {
        localStorage.removeItem('scanova_scan_history');
        scanHistory = [];
      }
    } catch (e) {
      scanHistory = [];
    }
  } else {
    scanHistory = [];
  }
}

function saveScanHistory() {
  try {
    localStorage.setItem('scanova_scan_history', JSON.stringify(scanHistory));
  } catch (e) {
    console.warn("Storage write error:", e);
  }
}

// login handler
let selectedLoginRole = 'doctor';

// switch between Doctor and Admin login tabs
function setLoginRole(role) {
  selectedLoginRole = role === 'admin' ? 'admin' : 'doctor';
  document.querySelectorAll('.login-role-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.role === selectedLoginRole);
  });
  const titleEl = document.getElementById('loginCardTitle');
  const subEl = document.getElementById('loginCardSubtitle');
  const emailInput = document.getElementById('loginEmail');
  const errorEl = document.getElementById('loginError');
  if (errorEl) errorEl.style.display = 'none';

  if (selectedLoginRole === 'admin') {
    if (titleEl) titleEl.textContent = 'Admin Sign In';
    if (subEl) subEl.textContent = 'Enter administrator credentials to manage doctors';
    if (emailInput) emailInput.placeholder = 'admin@scanova.ai';
  } else {
    if (titleEl) titleEl.textContent = 'Doctor Sign In';
    if (subEl) subEl.textContent = 'Enter your credentials to access diagnostic tools';
    if (emailInput) emailInput.placeholder = 'demo@scanova.ai';
  }
}

// send login info to backend and go to admin or categories page
async function handleLogin(e) {
  if (e) e.preventDefault();

  const identifier = document.getElementById('loginEmail').value.trim();
  const password   = document.getElementById('loginPassword').value;
  const btn        = document.querySelector('.btn-login-action');
  const errorEl    = document.getElementById('loginError');

  if (errorEl) errorEl.style.display = 'none';
  if (btn) { btn.disabled = true; btn.textContent = 'Signing in…'; }

  try {
    // FastAPI login endpoint expects form-urlencoded username and password
    const formBody = new URLSearchParams();
    formBody.append('username', identifier);
    formBody.append('password', password);

    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.detail || 'Login failed');
    }

    // make sure a doctor cant log in from the Admin tab and an admin cant log in from the Doctor tab
    const userRole = (data.user && data.user.role) ? data.user.role : 'doctor';
    if (userRole !== selectedLoginRole) {
      throw new Error(
        selectedLoginRole === 'admin'
          ? 'This account does not have Admin access.'
          : 'Admin accounts must sign in using the Admin tab.'
      );
    }

    // save user in localStorage so refreshing the page keeps them logged in
    localStorage.setItem('scanova_user', JSON.stringify(data.user));

    isAuthenticated = true;
    currentUser = data.user;

    const navUser = document.getElementById('navUserActions');
    if (navUser) navUser.style.display = 'flex';

    updateNavUsername();

    if (userRole === 'admin') {
      window.location.href = 'admin.html';
    } else {
      window.location.href = 'categories.html';
    }

  } catch (err) {
    if (errorEl) {
      errorEl.textContent = err.message === 'Failed to fetch'
        ? 'Cannot connect to server. Make sure the backend is running.'
        : `❌ ${err.message}`;
      errorEl.style.display = 'block';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Sign In →'; }
  }
}

// check if user is already logged in and redirect to the right page
function restoreSession(page = '') {
  const userRaw = localStorage.getItem('scanova_user');
  const currentPage = page || window.location.pathname.split('/').pop() || 'index.html';

  if (userRaw) {
    try {
      currentUser = JSON.parse(userRaw);
      if (!currentUser || !currentUser.id) {
        handleLogout();
        return false;
      }
      isAuthenticated = true;
      const navUser = document.getElementById('navUserActions');
      if (navUser) navUser.style.display = 'flex';
      updateNavUsername();

      const isAdmin = currentUser && currentUser.role === 'admin';
      if (isAdmin) {
        if (currentPage !== 'admin.html') {
          window.location.href = 'admin.html';
          return false;
        }
        loadAdminDoctors();
        return true;
      }

      if (currentPage === 'index.html' || currentPage === '' || currentPage === 'admin.html') {
        window.location.href = 'categories.html';
        return false;
      }
      return true;
    } catch (e) {
      handleLogout();
      return false;
    }
  } else {
    if (currentPage !== 'index.html' && currentPage !== '') {
      window.location.href = 'index.html';
      return false;
    }
    return true;
  }
}

// show logged in name in navbar and hide doctor tabs if admin
function updateNavUsername() {
  if (!currentUser) return;
  const isAdmin = currentUser.role === 'admin';
  const btnCat = document.getElementById('navBtnCategories');
  const btnHist = document.getElementById('navBtnHistory');
  const btnStats = document.getElementById('navBtnStats');
  if (btnCat) btnCat.style.display = isAdmin ? 'none' : '';
  if (btnHist) btnHist.style.display = isAdmin ? 'none' : '';
  if (btnStats) btnStats.style.display = isAdmin ? 'none' : '';

  let el = document.getElementById('navUsername');
  if (!el) {
    el = document.createElement('span');
    el.id = 'navUsername';
    el.style.cssText = 'font-size:13px;color:var(--text-muted);font-weight:500;';
    const navUser = document.getElementById('navUserActions');
    if (navUser) navUser.prepend(el);
  }
  el.textContent = isAdmin
    ? `${currentUser.full_name || currentUser.username} (Admin)`
    : `👤 ${currentUser.full_name || currentUser.username}`;
}

// clear saved user and go back to login page
function handleLogout() {
  isAuthenticated = false;
  currentUser = null;
  localStorage.removeItem('scanova_user');
  const navUser = document.getElementById('navUserActions');
  if (navUser) navUser.style.display = 'none';
  window.location.href = 'index.html';
}

// page navigation
const PAGE_ROUTES = {
  login: 'index.html',
  admin: 'admin.html',
  categories: 'categories.html',
  upload: 'upload.html',
  report: 'report.html',
  history: 'history.html',
  stats: 'stats.html'
};

function goToStep(step) {
  if (!isAuthenticated && step !== 'login') {
    step = 'login';
  } else if (currentUser && currentUser.role === 'admin' && step !== 'admin') {
    step = 'admin';
  }

  const targetPage = PAGE_ROUTES[step];
  if (targetPage) {
    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    if (currentPage !== targetPage) {
      window.location.href = targetPage;
      return;
    }
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// patient functions
// get patients from backend for the dropdown
async function loadPatients() {
  try {
    const res = await fetch(`${API_BASE}/patients`);
    if (res.ok) {
      patientsList = await res.json();
      populatePatientDropdown();
    }
  } catch (e) {
    console.warn("Could not load patients from PostgreSQL backend:", e);
  }
}

function populatePatientDropdown(selectPatientId = null) {
  const select = document.getElementById('patientSelectDropdown');
  if (!select) return;

  select.innerHTML = '<option value="">-- Choose Patient (Required) --</option>';
  patientsList.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    const meta = [];
    if (p.patient_id) meta.push(p.patient_id);
    if (p.gender && p.gender !== 'Unspecified') meta.push(p.gender);
    if (p.age) meta.push(`${p.age}y`);
    opt.textContent = `${p.name} ${meta.length ? `(${meta.join(' • ')})` : ''}`;
    select.appendChild(opt);
  });

  if (selectPatientId) {
    select.value = selectPatientId;
    onPatientSelectChange();
  } else if (selectedPatient) {
    select.value = selectedPatient.id;
  }
}

function onPatientSelectChange() {
  const select = document.getElementById('patientSelectDropdown');
  const warning = document.getElementById('patientRequiredWarning');
  const panel = document.getElementById('patientSelectPanel');
  if (!select) return;

  const val = parseInt(select.value);
  selectedPatient = patientsList.find(p => p.id === val) || null;

  if (selectedPatient) {
    if (warning) warning.style.display = 'none';
    if (panel) panel.classList.remove('needs-attention');
  }
}

// make sure user picked a patient before uploading a scan
function validatePatientSelection() {
  if (!selectedPatient) {
    const warning = document.getElementById('patientRequiredWarning');
    const panel = document.getElementById('patientSelectPanel');
    const select = document.getElementById('patientSelectDropdown');
    if (warning) warning.style.display = 'block';
    if (panel) panel.classList.add('needs-attention');
    if (select) select.focus();
    return false;
  }
  return true;
}

function openNewPatientModal() {
  const modal = document.getElementById('newPatientModal');
  const errorEl = document.getElementById('patientFormError');
  if (errorEl) errorEl.style.display = 'none';
  if (modal) modal.style.display = 'flex';
  const nameInput = document.getElementById('newPatientName');
  if (nameInput) {
    nameInput.value = '';
    nameInput.focus();
  }
}

function closeNewPatientModal() {
  const modal = document.getElementById('newPatientModal');
  if (modal) modal.style.display = 'none';
}

function closeModalOnBackdrop(e) {
  if (e.target) {
    if (e.target.id === 'newPatientModal') closeNewPatientModal();
    if (e.target.id === 'patientScanModal') closePatientScanModal();
    if (e.target.id === 'addDoctorModal') closeAddDoctorModal();
  }
}

async function handleCreatePatient(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSavePatient');
  const errorEl = document.getElementById('patientFormError');
  if (errorEl) errorEl.style.display = 'none';

  const name = document.getElementById('newPatientName').value.trim();
  const ageVal = document.getElementById('newPatientAge').value;
  const gender = document.getElementById('newPatientGender').value;
  const code = document.getElementById('newPatientCode').value.trim();
  const phone = document.getElementById('newPatientPhone').value.trim();
  const notes = document.getElementById('newPatientNotes').value.trim();

  if (!name) return;

  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

  try {
    const res = await fetch(`${API_BASE}/patients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name,
        patient_id: code || null,
        age: ageVal ? parseInt(ageVal) : null,
        gender: gender,
        contact_phone: phone || null,
        notes: notes || null
      })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || 'Failed to save patient');
    }

    patientsList.unshift(data);
    populatePatientDropdown(data.id);
    closeNewPatientModal();
  } catch (err) {
    if (errorEl) {
      errorEl.textContent = `❌ ${err.message}`;
      errorEl.style.display = 'block';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save Patient'; }
  }
}

// load scans from api
async function loadScansFromBackend() {
  try {
    const res = await fetch(`${API_BASE}/scans`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        scanHistory = data.map(item => {
          const d = new Date(item.created_at);
          const dateStr = d.toISOString().split('T')[0];
          const timeStr = d.toTimeString().split(' ')[0].substring(0, 5);
          return {
            id: item.id,
            patient_id: item.patient_id,
            date: dateStr,
            time: timeStr,
            patient_name: item.patient_name,
            patient_code: item.patient_code,
            patient_age: item.patient_age,
            patient_gender: item.patient_gender,
            patient_history: item.patient_history || '',
            category: item.category,
            domainTitle: item.category_title,
            prediction: item.prediction,
            confidence: item.confidence,
            status: item.status,
            clinical_notes: item.clinical_notes || ''
          };
        });
        saveScanHistory();
        renderScanHistory();
      }
    }
  } catch (e) {
    console.warn("Could not load scans from backend:", e);
  }
}

// category selection and upload
// save selected category and open upload.html
function selectCategory(categoryKey) {
  selectedCategory = categoryKey;
  sessionStorage.setItem('scanova_selected_category', categoryKey);
  window.location.href = `upload.html?category=${encodeURIComponent(categoryKey)}`;
}

// read chosen category from url or sessionStorage on upload.html
function initUploadPage() {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('category');
  const fromStorage = sessionStorage.getItem('scanova_selected_category');
  const categoryKey = fromQuery || fromStorage || 'brain_mri';

  selectedCategory = (categoryKey === 'auto' || MEDICAL_DOMAINS[categoryKey]) ? categoryKey : 'brain_mri';
  sessionStorage.setItem('scanova_selected_category', selectedCategory);

  const titleElem = document.getElementById('uploadCategoryTitle');
  const descElem = document.getElementById('uploadCategoryDesc');

  if (selectedCategory === 'auto') {
    if (titleElem) titleElem.textContent = 'Auto-Detect Scan Category & Diagnose';
    if (descElem) descElem.textContent = 'Select the patient, then drag and drop any Brain, Bone, Lung, or Kidney scan. AI will detect the category and run the right model.';
  } else {
    const data = MEDICAL_DOMAINS[selectedCategory];
    if (titleElem) titleElem.textContent = `Upload ${data.title}`;
    if (descElem) descElem.textContent = `Select the patient, then drag and drop your ${data.shortName} file.`;
  }
}

async function useSampleImage() {
  if (!validatePatientSelection()) return;
  const dropZone = document.getElementById('mainDropZone');
  const promptEl = dropZone ? dropZone.querySelector('.drop-primary-prompt') : null;
  const origPrompt = promptEl ? promptEl.textContent : '';
  if (promptEl) promptEl.textContent = 'Loading random dataset scan & running AI...';

  try {
    const imgRes = await fetch(`${API_BASE}/sample-scan/${selectedCategory}?t=${Date.now()}`);
    if (!imgRes.ok) throw new Error('Could not load random sample from dataset');
    const samplePath = imgRes.headers.get('X-Sample-Path') || '';
    const blob = await imgRes.blob();
    const file = new File([blob], 'sample.jpg', { type: blob.type || 'image/jpeg' });

    const imageDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    const aiResult = await runBackendPredict(selectedCategory, file);
    await generateReport(imageDataUrl, aiResult, samplePath);
  } catch (err) {
    alert(`Prediction failed: ${err.message}`);
  } finally {
    if (promptEl) promptEl.textContent = origPrompt;
  }
}

// set up drag-and-drop and click-to-browse on upload.html
function initDropZone() {
  const dropZone = document.getElementById('mainDropZone');
  const fileInput = document.getElementById('fileInput');

  if (!dropZone || !fileInput) return;

  dropZone.addEventListener('click', (e) => {
    if (!validatePatientSelection()) {
      e.preventDefault();
      return;
    }
    fileInput.click();
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.style.background = '#dbeafe';
    dropZone.style.borderColor = '#0284c7';
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.style.background = '#f0f9ff';
    dropZone.style.borderColor = '#93c5fd';
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.style.background = '#f0f9ff';
    dropZone.style.borderColor = '#93c5fd';
    if (!validatePatientSelection()) return;
    if (e.dataTransfer.files.length) processImageFile(e.dataTransfer.files[0]);
  });

  fileInput.addEventListener('change', (e) => {
    if (!validatePatientSelection()) {
      fileInput.value = '';
      return;
    }
    if (e.target.files.length) processImageFile(e.target.files[0]);
  });
}

// send the image and category to FastAPI /predict
async function runBackendPredict(category, file) {
  const formData = new FormData();
  formData.append('category', category);
  formData.append('file', file);

  const res = await fetch(`${API_BASE}/predict`, {
    method: 'POST',
    body: formData
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || 'AI prediction failed');
  }
  return data;
}

function setDropzoneLoading(isLoading) {
  const idleEl = document.getElementById('dropzoneIdleContent');
  const spinnerEl = document.getElementById('dropzoneSpinner');
  const dropZone = document.getElementById('mainDropZone');
  if (idleEl) idleEl.style.display = isLoading ? 'none' : 'flex';
  if (spinnerEl) spinnerEl.style.display = isLoading ? 'flex' : 'none';
  if (dropZone) dropZone.style.pointerEvents = isLoading ? 'none' : '';
}

function minDelay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// keep spinner showing for at least 1 second even if prediction is fast
function processImageFile(file) {
  const fileInput = document.getElementById('fileInput');
  setDropzoneLoading(true);

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      // run prediction and a 1 sec timer together so the loading circle doesnt flash too fast
      const [aiResult] = await Promise.all([
        runBackendPredict(selectedCategory, file),
        minDelay(1000)
      ]);
      await generateReport(e.target.result, aiResult);
    } catch (err) {
      alert(`Prediction failed: ${err.message}`);
    } finally {
      setDropzoneLoading(false);
      if (fileInput) fileInput.value = '';
    }
  };
  reader.readAsDataURL(file);
}

let currentReportRecord = null;

// build the report, save to db, then open report.html
async function generateReport(imageSrc, aiResult = null, samplePath = '') {
  const activeCategory = (aiResult && aiResult.category && MEDICAL_DOMAINS[aiResult.category])
    ? aiResult.category
    : selectedCategory;
  const data = MEDICAL_DOMAINS[activeCategory];
  const primary = aiResult
    ? { name: aiResult.prediction, probability: aiResult.confidence }
    : data.classes[0];

  const isNormal = aiResult && aiResult.status
    ? aiResult.status === 'Normal'
    : (primary.name.toLowerCase().includes('normal') ||
       primary.name.toLowerCase().includes('not fractured') ||
       primary.name.toLowerCase().includes('no tumor') ||
       primary.name.toLowerCase().includes('non-stone') ||
       primary.name.toLowerCase().includes('non_stone'));

  const patientHistory = selectedPatient ? (selectedPatient.notes || '') : '';
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = now.toTimeString().split(' ')[0].substring(0, 5);

  const newRecord = {
    id: Date.now(),
    patient_id: selectedPatient ? selectedPatient.id : null,
    date: dateStr,
    time: timeStr,
    patient_name: selectedPatient ? selectedPatient.name : 'Unknown Patient',
    patient_code: selectedPatient ? selectedPatient.patient_id : 'N/A',
    patient_age: selectedPatient ? selectedPatient.age : null,
    patient_gender: selectedPatient ? selectedPatient.gender : null,
    patient_history: patientHistory,
    category: activeCategory,
    domainTitle: data.title,
    prediction: primary.name,
    confidence: primary.probability,
    status: isNormal ? "Normal" : "Abnormal",
    clinical_notes: ''
  };

  // save scan to db first so we get its real id
  if (selectedPatient && selectedPatient.id) {
    try {
      const saveRes = await fetch(`${API_BASE}/scans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patient_id: selectedPatient.id,
          category: activeCategory,
          category_title: data.title,
          prediction: primary.name,
          confidence: primary.probability,
          status: isNormal ? "Normal" : "Abnormal",
          clinical_notes: null,
          patient_history: patientHistory
        })
      });
      if (saveRes.ok) {
        const saved = await saveRes.json();
        if (saved && saved.id) newRecord.id = saved.id;
      }
    } catch (e) {
      console.warn("Could not save scan to backend:", e);
    }
  }

  currentReportRecord = newRecord;
  scanHistory.unshift(newRecord);
  saveScanHistory();

  // store the report in sessionStorage so report.html can read it after redirecting
  try {
    sessionStorage.setItem('scanova_current_report', JSON.stringify({
      record: newRecord,
      imageSrc: imageSrc,
      aiResult: aiResult,
      samplePath: samplePath,
      patient: selectedPatient
    }));
  } catch (e) {
    console.warn("Could not cache full report in sessionStorage:", e);
    sessionStorage.setItem('scanova_current_report', JSON.stringify({
      record: newRecord,
      imageSrc: '',
      aiResult: aiResult,
      samplePath: samplePath,
      patient: selectedPatient
    }));
  }

  window.location.href = 'report.html';
}

// fill report.html with the scan result saved in sessionStorage
function renderReportPage() {
  const raw = sessionStorage.getItem('scanova_current_report');
  if (!raw) {
    window.location.href = 'categories.html';
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (e) {
    window.location.href = 'categories.html';
    return;
  }

  const { record, imageSrc, aiResult, samplePath, patient } = payload;
  if (!record) {
    window.location.href = 'categories.html';
    return;
  }

  currentReportRecord = record;
  selectedPatient = patient || null;
  const data = MEDICAL_DOMAINS[record.category] || MEDICAL_DOMAINS.brain_mri;
  const isNormal = record.status === 'Normal';

  // diagnosis banner
  const banner = document.getElementById('resultBanner');
  const bannerTag = banner ? banner.querySelector('.banner-tag') : null;
  const condName = document.getElementById('reportConditionName');
  const confPct = document.getElementById('reportConfidence');

  if (bannerTag) {
    bannerTag.textContent = (aiResult && aiResult.auto_detected)
      ? `Auto-Detected: ${data.title} (${(aiResult.category_confidence * 100).toFixed(1)}%)`
      : 'Predicted Classification';
  }
  if (condName) condName.textContent = record.prediction;
  if (confPct) confPct.textContent = `${(record.confidence * 100).toFixed(1)}%`;

  // green banner for normal result, red banner if something was detected
  if (banner && confPct) {
    if (isNormal) {
      banner.style.background = 'var(--status-green-bg)';
      banner.style.borderColor = 'var(--status-green-border)';
      banner.style.borderLeftColor = 'var(--status-green)';
      confPct.style.color = '#166534';
    } else {
      banner.style.background = 'var(--status-red-bg)';
      banner.style.borderColor = 'var(--status-red-border)';
      banner.style.borderLeftColor = 'var(--status-red)';
      confPct.style.color = '#991b1b';
    }
  }

  // show uploaded scan
  const originalImage = document.getElementById('reportOriginalImage');
  if (originalImage && imageSrc) originalImage.src = imageSrc;

  const sampleSourceEl = document.getElementById('reportSampleSource');
  if (sampleSourceEl) {
    if (samplePath) {
      sampleSourceEl.textContent = `Dataset Source: ${samplePath}`;
      sampleSourceEl.style.display = 'inline-block';
    } else {
      sampleSourceEl.textContent = '';
      sampleSourceEl.style.display = 'none';
    }
  }

  // patient clinical history & scan notes in report
  const historyContentEl = document.getElementById('reportPatientHistoryContent');
  const historyStatusEl = document.getElementById('reportHistorySaveStatus');
  if (historyContentEl) historyContentEl.value = record.patient_history || '';
  if (historyStatusEl) historyStatusEl.style.display = 'none';

  const scanNotesEl = document.getElementById('reportScanNotesContent');
  const notesStatusEl = document.getElementById('reportNotesSaveStatus');
  if (scanNotesEl) scanNotesEl.value = record.clinical_notes || '';
  if (notesStatusEl) notesStatusEl.style.display = 'none';

  // patient details in report
  const patientNameEl = document.getElementById('reportPatientName');
  const patientSubEl = document.getElementById('reportPatientSub');
  if (patientNameEl) patientNameEl.textContent = record.patient_name || 'Unknown Patient';
  const metaParts = [];
  if (record.patient_code && record.patient_code !== 'N/A') metaParts.push(`MRN: ${record.patient_code}`);
  if (record.patient_gender && record.patient_gender !== 'Unspecified') metaParts.push(record.patient_gender);
  if (record.patient_age) metaParts.push(`${record.patient_age} yrs`);
  if (patientSubEl) patientSubEl.textContent = metaParts.join(' • ');
}

// render scan history
function filterScanHistory() {
  renderScanHistory();
}

// show all saved scans in history.html table (with search filter)
function renderScanHistory() {
  const tbody = document.getElementById('historyTableBody');
  const emptyState = document.getElementById('historyEmptyState');
  const searchInput = document.getElementById('historySearchInput');
  if (!tbody) return;

  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

  const filtered = scanHistory.filter(item => {
    if (!query) return true;
    const pName = (item.patient_name || item.patientName || '').toLowerCase();
    const pCode = (item.patient_code || item.patientToken || '').toLowerCase();
    const domain = (item.domainTitle || '').toLowerCase();
    const pred = (item.prediction || '').toLowerCase();
    const date = (item.date || '').toLowerCase();
    const stat = (item.status || '').toLowerCase();
    const hist = (item.patient_history || '').toLowerCase();

    return pName.includes(query) ||
           pCode.includes(query) ||
           domain.includes(query) ||
           pred.includes(query) ||
           date.includes(query) ||
           stat.includes(query) ||
           hist.includes(query);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '';
    if (emptyState) emptyState.style.display = 'block';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';

  let html = '';
  filtered.forEach(item => {
    const isNormal = item.status === 'Normal';
    const statusClass = isNormal ? 'badge-simple-normal' : 'badge-simple-abnormal';
    const confPct = (item.confidence * 100).toFixed(1) + '%';
    const patientName = item.patient_name || item.patientName || 'Anonymous';
    const patientCode = item.patient_code || item.patientToken || 'N/A';

    html += `
      <tr class="clickable-scan-row" onclick="openPatientScanModal('${item.id}')" title="Click to view scan & patient record">
        <td class="col-date">${item.date} <span class="time-muted">${item.time}</span></td>
        <td class="col-patient">
          <div class="patient-cell-name">${patientName}</div>
          <span class="patient-cell-code font-mono">${patientCode}</span>
        </td>
        <td class="col-category">${item.domainTitle}</td>
        <td class="col-finding"><strong>${item.prediction}</strong></td>
        <td class="col-confidence font-mono">${confPct}</td>
        <td class="col-status"><span class="badge-simple ${statusClass}">${item.status}</span></td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}

// stats & charts page
let chartInstances = {};

// fetch stats from backend and draw all charts on stats.html
async function loadStatsAndRenderCharts() {
  try {
    const res = await fetch(`${API_BASE}/stats`);
    if (!res.ok) throw new Error("Could not fetch statistics");
    const data = await res.json();
    renderStatsDashboard(data);
  } catch (err) {
    console.warn("Failed to load live stats from backend:", err);
  }
}

function renderStatsDashboard(data) {
  // update stat cards
  const kpiTotalScans = document.getElementById('kpiTotalScans');
  const kpiScansRatio = document.getElementById('kpiScansRatio');
  const kpiTotalPatients = document.getElementById('kpiTotalPatients');
  const kpiGenderRatio = document.getElementById('kpiGenderRatio');
  const kpiAvgConfidence = document.getElementById('kpiAvgConfidence');

  if (kpiTotalScans && data.overview) {
    kpiTotalScans.textContent = data.overview.total_scans;
    if (kpiScansRatio) {
      kpiScansRatio.textContent = `${data.overview.abnormal_scans || 0} Pathological • ${data.overview.normal_scans || 0} Normal`;
    }
  }

  if (kpiTotalPatients && data.patients) {
    kpiTotalPatients.textContent = data.patients.total_patients;
    if (kpiGenderRatio) {
      kpiGenderRatio.textContent = `${data.patients.female_count || 0} Female • ${data.patients.male_count || 0} Male`;
    }
  }

  if (kpiAvgConfidence && data.overview && data.overview.avg_confidence) {
    kpiAvgConfidence.textContent = `${(data.overview.avg_confidence * 100).toFixed(1)}%`;
  }

  if (typeof Chart === 'undefined') {
    console.warn("Chart.js is not loaded yet.");
    return;
  }

  // scans by modality chart
  const ctxModality = document.getElementById('chartModality');
  if (ctxModality) {
    if (chartInstances['modality']) chartInstances['modality'].destroy();

    const catLabels = (data.categories || []).map(c => c.category_title);
    const catCounts = (data.categories || []).map(c => c.count);

    chartInstances['modality'] = new Chart(ctxModality, {
      type: 'doughnut',
      data: {
        labels: catLabels.length ? catLabels : ['Brain MRI', 'Bone X-Ray', 'Lung CXR', 'Kidney CT'],
        datasets: [{
          data: catCounts.length ? catCounts : [3, 2, 2, 2],
          backgroundColor: ['#0284c7', '#10b981', '#f59e0b', '#8b5cf6'],
          borderWidth: 2,
          borderColor: '#ffffff',
          hoverOffset: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '65%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { boxWidth: 12, padding: 18, font: { family: 'Inter', size: 11, weight: '600' } }
          }
        }
      }
    });
  }

  // normal vs abnormal findings chart
  const ctxOutcomes = document.getElementById('chartOutcomes');
  if (ctxOutcomes) {
    if (chartInstances['outcomes']) chartInstances['outcomes'].destroy();

    const shortLabels = {
      'Brain Tumor (MRI)': 'Brain MRI',
      'Bone Fracture (X-Ray)': 'Bone X-Ray',
      'Lung Disease (Chest X-Ray)': 'Lung CXR',
      'Kidney Stone (Renal CT)': 'Kidney CT'
    };

    const outLabels = (data.categories || []).map(c => shortLabels[c.category_title] || c.category_title);
    const abnormalData = (data.categories || []).map(c => c.abnormal_count || 0);
    const normalData = (data.categories || []).map(c => c.normal_count || 0);

    chartInstances['outcomes'] = new Chart(ctxOutcomes, {
      type: 'bar',
      data: {
        labels: outLabels,
        datasets: [
          {
            label: 'Pathological Finding',
            data: abnormalData,
            backgroundColor: '#ef4444',
            borderRadius: 6
          },
          {
            label: 'Normal / Clear',
            data: normalData,
            backgroundColor: '#10b981',
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, padding: 24, font: { family: 'Inter', size: 11 } } }
        },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } }
        }
      }
    });
  }

  // patient age groups chart
  const ctxDemo = document.getElementById('chartDemographics');
  if (ctxDemo) {
    if (chartInstances['demographics']) chartInstances['demographics'].destroy();

    const standardAgeLabels = ['0-14 years', '15-24 years', '25-44 years', '45-59 years', '60-74 years', '75+ years'];
    const ageMap = {};
    (data.age_groups || []).forEach(g => {
      ageMap[g.age_group] = g.count;
    });
    const ageCounts = standardAgeLabels.map(label => ageMap[label] || 0);

    chartInstances['demographics'] = new Chart(ctxDemo, {
      type: 'bar',
      data: {
        labels: standardAgeLabels,
        datasets: [{
          label: 'Enrolled Patients',
          data: ageCounts,
          backgroundColor: '#6366f1',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } }
        }
      }
    });
  }

  // save data and render correlation charts
  cachedStatsData = data;
  const currentFilter = document.getElementById('correlationCategoryFilter')?.value || 'all';
  renderCorrelationSection(data, currentFilter);
}

// charts and table for gender/age vs disease
let cachedStatsData = null;

function renderCorrelationSection(data, categoryFilter = 'all') {
  if (!data || !data.correlations) return;

  const shortNames = {
    'brain_mri': 'Brain MRI',
    'bone_xray': 'Bone X-Ray',
    'chest_xray': 'Lung CXR',
    'kidney_stone': 'Kidney CT'
  };

  const isAll = categoryFilter === 'all';
  const diseases = (data.correlations.by_disease || []).filter(d => isAll || d.category === categoryFilter);

  // chart: sickness by gender
  const ctxGender = document.getElementById('chartGenderCorrelation');
  if (ctxGender) {
    if (chartInstances['genderCorr']) chartInstances['genderCorr'].destroy();

    let labels = [];
    let maleData = [];
    let femaleData = [];

    if (isAll) {
      const byGender = data.correlations.by_gender || [];
      labels = byGender.map(g => shortNames[g.category] || g.category_title);
      maleData = byGender.map(g => g.male_count || 0);
      femaleData = byGender.map(g => g.female_count || 0);
    } else {
      labels = diseases.map(d => d.disease.length > 18 ? d.disease.slice(0, 16) + '...' : d.disease);
      maleData = diseases.map(d => d.male_count || 0);
      femaleData = diseases.map(d => d.female_count || 0);
    }

    chartInstances['genderCorr'] = new Chart(ctxGender, {
      type: 'bar',
      data: {
        labels: labels.length ? labels : ['No Data'],
        datasets: [
          {
            label: 'Male Patients',
            data: maleData.length ? maleData : [0],
            backgroundColor: '#0284c7',
            borderRadius: 6
          },
          {
            label: 'Female Patients',
            data: femaleData.length ? femaleData : [0],
            backgroundColor: '#ec4899',
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, padding: 12, font: { family: 'Inter', size: 11, weight: '600' } } }
        },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } }
        }
      }
    });
  }

  // chart: sickness by age range
  const ctxAge = document.getElementById('chartAgeCorrelation');
  if (ctxAge) {
    if (chartInstances['ageCorr']) chartInstances['ageCorr'].destroy();

    const standardAgeLabels = ['0-14 years', '15-24 years', '25-44 years', '45-59 years', '60-74 years', '75+ years'];
    const categoryColors = {
      'bone_xray': '#0284c7',
      'brain_mri': '#8b5cf6',
      'chest_xray': '#10b981',
      'kidney_stone': '#ec4899'
    };
    const diseasePalette = ['#0284c7', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#06b6d4'];

    let ageDatasets = [];

    if (isAll) {
      const byAge = data.correlations.by_age || [];
      ageDatasets = byAge.map(a => ({
        label: shortNames[a.category] || a.category_title,
        data: [
          a.age_0_14 || 0,
          a.age_15_24 || 0,
          a.age_25_44 || 0,
          a.age_45_59 || 0,
          a.age_60_74 || 0,
          a.age_75_plus || 0
        ],
        backgroundColor: categoryColors[a.category] || '#6366f1',
        borderRadius: 4
      }));
    } else {
      ageDatasets = diseases.map((d, idx) => ({
        label: d.disease,
        data: [
          d.age_0_14 || 0,
          d.age_15_24 || 0,
          d.age_25_44 || 0,
          d.age_45_59 || 0,
          d.age_60_74 || 0,
          d.age_75_plus || 0
        ],
        backgroundColor: diseasePalette[idx % diseasePalette.length],
        borderRadius: 4
      }));
    }

    chartInstances['ageCorr'] = new Chart(ctxAge, {
      type: 'bar',
      data: {
        labels: standardAgeLabels,
        datasets: ageDatasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, padding: 8, font: { family: 'Inter', size: 10, weight: '600' } } }
        },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1, precision: 0 } }
        }
      }
    });
  }

  // fill the correlation table
  renderCorrelationTable(diseases);
}

function renderCorrelationTable(diseases) {
  const tbody = document.getElementById('correlationTableBody');
  const badge = document.getElementById('correlationSummaryBadge');
  if (!tbody) return;

  if (badge) {
    const totalCases = diseases.reduce((sum, d) => sum + (d.total_cases || 0), 0);
    badge.textContent = `${totalCases} Pathological Cases Linked`;
  }

  if (!diseases || diseases.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; padding: 24px; color: var(--text-muted);">
          No pathological cases recorded for this category yet.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = diseases.map(d => {
    // find which age group has the most cases
    const cohorts = [
      { name: '0-14 years', count: d.age_0_14 || 0 },
      { name: '15-24 years', count: d.age_15_24 || 0 },
      { name: '25-44 years', count: d.age_25_44 || 0 },
      { name: '45-59 years', count: d.age_45_59 || 0 },
      { name: '60-74 years', count: d.age_60_74 || 0 },
      { name: '75+ years', count: d.age_75_plus || 0 }
    ];
    cohorts.sort((a, b) => b.count - a.count);
    const topCohort = cohorts[0].count > 0 ? `${cohorts[0].name} (${cohorts[0].count})` : 'Varied';

    const femalePct = d.total_cases ? (d.female_count === d.total_cases ? 100 : Math.round((d.female_count / d.total_cases) * 100)) : 0;
    const malePct = d.total_cases ? (d.male_count === d.total_cases ? 100 : (100 - femalePct)) : 0;

    return `
      <tr>
        <td><strong>${d.disease}</strong></td>
        <td><span class="patient-status-pill">${d.category_title}</span></td>
        <td class="font-mono" style="font-weight: 700;">${d.total_cases}</td>
        <td>
          <div class="gender-ratio-cell" title="Male: ${d.male_count} (${malePct}%) • Female: ${d.female_count} (${femalePct}%)">
            <div class="gender-ratio-bar">
              ${malePct > 0 ? `<div class="gender-bar-m" style="width: ${malePct}%;"></div>` : ''}
              ${femalePct > 0 ? `<div class="gender-bar-f" style="width: ${femalePct}%;"></div>` : ''}
            </div>
            <div class="gender-ratio-labels">
              ${malePct > 0 ? `<span class="ratio-text-m">${malePct}% Male</span>` : ''}
              ${femalePct > 0 ? `<span class="ratio-text-f">${femalePct}% Female</span>` : ''}
            </div>
          </div>
        </td>
        <td><span class="age-cohort-tag">${topCohort}</span></td>
        <td class="font-mono" style="color: var(--text-dark); font-weight: 600;">${d.avg_age ? `${d.avg_age} yrs` : 'N/A'}</td>
      </tr>
    `;
  }).join('');
}

function onCorrelationCategoryChange() {
  const select = document.getElementById('correlationCategoryFilter');
  const cat = select ? select.value : 'all';
  if (cachedStatsData) {
    renderCorrelationSection(cachedStatsData, cat);
  }
}

// modal popup for patient details and scans
let currentModalScanId = null;

function openPatientScanModal(scanId) {
  const modal = document.getElementById('patientScanModal');
  if (!modal) return;

  const scan = scanHistory.find(s => String(s.id) === String(scanId));
  if (!scan) return;

  let patient = null;
  if (scan.patient_id) patient = patientsList.find(p => p.id === scan.patient_id);
  if (!patient && scan.patient_code) patient = patientsList.find(p => p.patient_id === scan.patient_code);

  const pName = patient ? patient.name : scan.patient_name;

  const patientScans = scanHistory.filter(s =>
    (scan.patient_id && s.patient_id === scan.patient_id) ||
    (scan.patient_code && s.patient_code === scan.patient_code) ||
    (s.patient_name === pName)
  );

  const nameEl = document.getElementById('psmPatientName');
  const metaEl = document.getElementById('psmPatientMeta');
  if (nameEl) nameEl.textContent = pName;
  if (metaEl) metaEl.textContent = `Total Scans: ${patientScans.length}`;

  renderActiveScanInModal(scan);

  const allTitleEl = document.getElementById('psmAllScansTitle');
  if (allTitleEl) allTitleEl.textContent = `All Diagnostic Scans for ${pName} (${patientScans.length}):`;

  renderTimelineInModal(patientScans, scan.id);

  modal.style.display = 'flex';
}

function selectModalScan(scanId) {
  const scan = scanHistory.find(s => String(s.id) === String(scanId));
  if (!scan) return;
  renderActiveScanInModal(scan);

  const pName = scan.patient_name;
  const patientScans = scanHistory.filter(s =>
    (scan.patient_id && s.patient_id === scan.patient_id) ||
    (scan.patient_code && s.patient_code === scan.patient_code) ||
    (s.patient_name === pName)
  );
  renderTimelineInModal(patientScans, scan.id);
}

function renderTimelineInModal(patientScans, activeScanId) {
  const listEl = document.getElementById('psmScansList');
  if (!listEl) return;

  listEl.innerHTML = patientScans.map(s => {
    const isActive = String(s.id) === String(activeScanId);
    const isNorm = s.status === 'Normal';
    const stClass = isNorm ? 'badge-simple-normal' : 'badge-simple-abnormal';
    const conf = (s.confidence * 100).toFixed(1) + '%';
    return `
      <div class="psm-timeline-row ${isActive ? 'active' : ''}" onclick="selectModalScan('${s.id}')">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <strong style="font-size: 13px; color: var(--text-dark);">${s.domainTitle}:</strong>
          <span style="font-size: 13px;">${s.prediction}</span>
          <span class="badge-simple ${stClass}" style="font-size: 10px; padding: 1px 6px;">${s.status}</span>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--text-muted);">
          <span>${s.date} ${s.time}</span>
          <span class="font-mono">(${conf})</span>
          ${isActive ? '' : '<span>Click to inspect</span>'}
        </div>
      </div>
    `;
  }).join('');
}

function renderActiveScanInModal(scan) {
  currentModalScanId = scan.id;
  const data = MEDICAL_DOMAINS[scan.category] || null;
  const isNorm = scan.status === 'Normal';
  const confPct = (scan.confidence * 100).toFixed(1) + '%';

  let patient = null;
  if (scan.patient_id) patient = patientsList.find(p => p.id === scan.patient_id);
  if (!patient && scan.patient_code) patient = patientsList.find(p => p.patient_id === scan.patient_code);

  const histEl = document.getElementById('psmPatientHistory');
  const saveStatusEl = document.getElementById('psmHistorySaveStatus');
  if (histEl) histEl.value = scan.patient_history || (patient && patient.notes) || '';
  if (saveStatusEl) saveStatusEl.style.display = 'none';

  const titleEl = document.getElementById('psmScanTitle');
  const dateEl = document.getElementById('psmScanDate');
  const statusEl = document.getElementById('psmStatusBadge');
  const predEl = document.getElementById('psmPrediction');
  const confEl = document.getElementById('psmConfidence');
  const banner = document.getElementById('psmDiagnosisBanner');
  const notesEl = document.getElementById('psmClinicalNotes');

  if (titleEl) titleEl.textContent = scan.domainTitle;
  if (dateEl) dateEl.textContent = `Recorded on ${scan.date} at ${scan.time} • Scan Record #${scan.id}`;
  if (statusEl) {
    statusEl.textContent = scan.status;
    statusEl.className = `badge-simple ${isNorm ? 'badge-simple-normal' : 'badge-simple-abnormal'}`;
  }
  if (predEl) predEl.textContent = scan.prediction;
  if (confEl) confEl.textContent = confPct;

  if (banner) {
    if (isNorm) {
      banner.style.background = 'var(--status-green-bg)';
      banner.style.borderColor = 'var(--status-green-border)';
      banner.style.borderLeftColor = 'var(--status-green)';
    } else {
      banner.style.background = 'var(--status-red-bg)';
      banner.style.borderColor = 'var(--status-red-border)';
      banner.style.borderLeftColor = 'var(--status-red)';
    }
  }

  const notesSaveStatusEl = document.getElementById('psmNotesSaveStatus');
  if (notesEl) notesEl.value = scan.clinical_notes || '';
  if (notesSaveStatusEl) notesSaveStatusEl.style.display = 'none';
}

async function saveModalPatientHistory() {
  if (!currentModalScanId) return;
  const histEl = document.getElementById('psmPatientHistory');
  const btn = document.getElementById('btnSaveModalHistory');
  const statusEl = document.getElementById('psmHistorySaveStatus');
  if (!histEl) return;

  const newHistory = histEl.value.trim();
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  if (statusEl) statusEl.style.display = 'none';

  try {
    const res = await fetch(`${API_BASE}/scans/${currentModalScanId}/history`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patient_history: newHistory })
    });
    if (!res.ok) throw new Error('Failed to save history');

    const scan = scanHistory.find(s => String(s.id) === String(currentModalScanId));
    if (scan) {
      scan.patient_history = newHistory;
      saveScanHistory();
    }

    if (statusEl) {
      statusEl.textContent = '✓ Saved';
      statusEl.style.display = 'inline';
      setTimeout(() => { statusEl.style.display = 'none'; }, 2500);
    }
  } catch (err) {
    console.error('Could not save patient history:', err);
    if (statusEl) {
      statusEl.textContent = 'Failed to save';
      statusEl.style.display = 'inline';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
  }
}

async function saveModalScanNotes() {
  if (!currentModalScanId) return;
  const notesEl = document.getElementById('psmClinicalNotes');
  const btn = document.getElementById('btnSaveModalNotes');
  const statusEl = document.getElementById('psmNotesSaveStatus');
  if (!notesEl) return;

  const newNotes = notesEl.value.trim();
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  if (statusEl) statusEl.style.display = 'none';

  try {
    const res = await fetch(`${API_BASE}/scans/${currentModalScanId}/notes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clinical_notes: newNotes })
    });
    if (!res.ok) throw new Error('Failed to save scan notes');

    const scan = scanHistory.find(s => String(s.id) === String(currentModalScanId));
    if (scan) {
      scan.clinical_notes = newNotes;
      saveScanHistory();
    }

    if (statusEl) {
      statusEl.textContent = '✓ Saved';
      statusEl.style.display = 'inline';
      setTimeout(() => { statusEl.style.display = 'none'; }, 2500);
    }
  } catch (err) {
    console.error('Could not save scan notes:', err);
    if (statusEl) {
      statusEl.textContent = 'Failed to save';
      statusEl.style.display = 'inline';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
  }
}

function closePatientScanModal() {
  const modal = document.getElementById('patientScanModal');
  if (modal) modal.style.display = 'none';
}

// close modals on ESC key
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeNewPatientModal();
    closePatientScanModal();
  }
});

// make functions available to html onclick
window.handleLogin = handleLogin;
window.handleLogout = handleLogout;
window.goToStep = goToStep;
window.selectCategory = selectCategory;
window.useSampleImage = useSampleImage;
window.filterScanHistory = filterScanHistory;
window.renderScanHistory = renderScanHistory;
window.onPatientSelectChange = onPatientSelectChange;
window.openNewPatientModal = openNewPatientModal;
window.closeNewPatientModal = closeNewPatientModal;
window.closeModalOnBackdrop = closeModalOnBackdrop;
window.handleCreatePatient = handleCreatePatient;
window.loadStatsAndRenderCharts = loadStatsAndRenderCharts;
window.onCorrelationCategoryChange = onCorrelationCategoryChange;
window.openPatientScanModal = openPatientScanModal;
window.selectModalScan = selectModalScan;
window.saveModalPatientHistory = saveModalPatientHistory;
window.saveModalScanNotes = saveModalScanNotes;
window.saveReportPatientHistory = saveReportPatientHistory;
window.saveReportScanNotes = saveReportScanNotes;
window.closePatientScanModal = closePatientScanModal;

// save edited patient history from report.html
async function saveReportPatientHistory() {
  if (!currentReportRecord) return;
  const el = document.getElementById('reportPatientHistoryContent');
  const btn = document.getElementById('btnSaveReportHistory');
  const statusEl = document.getElementById('reportHistorySaveStatus');
  if (!el) return;

  const val = el.value.trim();
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  if (statusEl) statusEl.style.display = 'none';

  try {
    const res = await fetch(`${API_BASE}/scans/${currentReportRecord.id}/history`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patient_history: val })
    });
    if (!res.ok) throw new Error('Failed to save history');

    currentReportRecord.patient_history = val;
    saveScanHistory();
    try {
      const cached = JSON.parse(sessionStorage.getItem('scanova_current_report') || '{}');
      if (cached.record) {
        cached.record.patient_history = val;
        sessionStorage.setItem('scanova_current_report', JSON.stringify(cached));
      }
    } catch (e) {}
    if (statusEl) {
      statusEl.textContent = '✓ Saved';
      statusEl.style.display = 'inline';
      setTimeout(() => { statusEl.style.display = 'none'; }, 2500);
    }
  } catch (err) {
    console.error('Could not save report history:', err);
    if (statusEl) {
      statusEl.textContent = 'Failed to save';
      statusEl.style.display = 'inline';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
  }
}

// save edited scan notes from report.html
async function saveReportScanNotes() {
  if (!currentReportRecord) return;
  const el = document.getElementById('reportScanNotesContent');
  const btn = document.getElementById('btnSaveReportNotes');
  const statusEl = document.getElementById('reportNotesSaveStatus');
  if (!el) return;

  const val = el.value.trim();
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  if (statusEl) statusEl.style.display = 'none';

  try {
    const res = await fetch(`${API_BASE}/scans/${currentReportRecord.id}/notes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clinical_notes: val })
    });
    if (!res.ok) throw new Error('Failed to save scan notes');

    currentReportRecord.clinical_notes = val;
    saveScanHistory();
    try {
      const cached = JSON.parse(sessionStorage.getItem('scanova_current_report') || '{}');
      if (cached.record) {
        cached.record.clinical_notes = val;
        sessionStorage.setItem('scanova_current_report', JSON.stringify(cached));
      }
    } catch (e) {}
    if (statusEl) {
      statusEl.textContent = '✓ Saved';
      statusEl.style.display = 'inline';
      setTimeout(() => { statusEl.style.display = 'none'; }, 2500);
    }
  } catch (err) {
    console.error('Could not save report scan notes:', err);
    if (statusEl) {
      statusEl.textContent = 'Failed to save';
      statusEl.style.display = 'inline';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
  }
}


// admin page: add, list, and remove doctors
let adminDoctorsList = [];

// get all doctors from backend for admin.html
async function loadAdminDoctors() {
  if (!currentUser || !currentUser.id) return;
  try {
    const res = await fetch(`${API_BASE}/admin/doctors`, {
      headers: { 'X-User-Id': String(currentUser.id) }
    });
    if (res.status === 401) {
      handleLogout();
      return;
    }
    if (res.ok) {
      adminDoctorsList = await res.json();
      renderAdminDoctors();
    }
  } catch (err) {
    console.warn('Could not load doctors:', err);
  }
}

function renderAdminDoctors() {
  const tbody = document.getElementById('adminDoctorsTableBody');
  const emptyEl = document.getElementById('adminDoctorsEmpty');
  const badge = document.getElementById('adminDoctorsCountBadge');
  if (!tbody) return;

  if (badge) badge.textContent = `${adminDoctorsList.length} Doctor${adminDoctorsList.length === 1 ? '' : 's'}`;

  if (adminDoctorsList.length === 0) {
    tbody.innerHTML = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }

  if (emptyEl) emptyEl.style.display = 'none';
  tbody.innerHTML = adminDoctorsList.map(doc => {
    const dateStr = doc.created_at ? new Date(doc.created_at).toISOString().split('T')[0] : '--';
    const fullName = doc.full_name || doc.username;
    const safeName = fullName.replace(/'/g, "\\'");
    return `
      <tr>
        <td><strong>${fullName}</strong></td>
        <td class="font-mono">${doc.username}</td>
        <td>${doc.email}</td>
        <td>${doc.specialty || 'Radiology'}</td>
        <td class="col-date">${dateStr}</td>
        <td style="text-align: right;">
          <button type="button" class="btn-delete-doctor" onclick="deleteDoctor(${doc.id}, '${safeName}')">Remove</button>
        </td>
      </tr>
    `;
  }).join('');
}

function openAddDoctorModal() {
  const modal = document.getElementById('addDoctorModal');
  const form = document.getElementById('addDoctorForm');
  const errEl = document.getElementById('doctorFormError');
  if (form) form.reset();
  if (errEl) errEl.style.display = 'none';
  if (modal) modal.style.display = 'flex';
  const nameInput = document.getElementById('newDoctorFullName');
  if (nameInput) nameInput.focus();
}

function closeAddDoctorModal() {
  const modal = document.getElementById('addDoctorModal');
  if (modal) modal.style.display = 'none';
}

// create a new doctor account from the admin modal
async function handleCreateDoctor(e) {
  e.preventDefault();
  if (!currentUser || !currentUser.id) return;
  const btn = document.getElementById('btnSaveDoctor');
  const errEl = document.getElementById('doctorFormError');
  if (errEl) errEl.style.display = 'none';

  const fullName = document.getElementById('newDoctorFullName').value.trim();
  const username = document.getElementById('newDoctorUsername').value.trim();
  const specialty = document.getElementById('newDoctorSpecialty').value.trim();
  const email = document.getElementById('newDoctorEmail').value.trim();
  const password = document.getElementById('newDoctorPassword').value;

  if (btn) { btn.disabled = true; btn.textContent = 'Creating...'; }

  try {
    const res = await fetch(`${API_BASE}/admin/doctors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': String(currentUser.id)
      },
      body: JSON.stringify({
        full_name: fullName,
        username: username,
        specialty: specialty || 'Radiology',
        email: email,
        password: password
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Failed to create doctor');

    adminDoctorsList.unshift(data);
    renderAdminDoctors();
    closeAddDoctorModal();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Create Doctor'; }
  }
}

// remove a doctor account from the admin list
async function deleteDoctor(doctorId, doctorName) {
  if (!confirm(`Remove doctor account "${doctorName}"?`)) return;
  if (!currentUser || !currentUser.id) return;
  try {
    const res = await fetch(`${API_BASE}/admin/doctors/${doctorId}`, {
      method: 'DELETE',
      headers: { 'X-User-Id': String(currentUser.id) }
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.detail || 'Failed to remove doctor');
    }
    adminDoctorsList = adminDoctorsList.filter(d => d.id !== doctorId);
    renderAdminDoctors();
  } catch (err) {
    alert(err.message);
  }
}

window.setLoginRole = setLoginRole;
window.openAddDoctorModal = openAddDoctorModal;
window.closeAddDoctorModal = closeAddDoctorModal;
window.handleCreateDoctor = handleCreateDoctor;
window.deleteDoctor = deleteDoctor;
