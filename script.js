const form = document.getElementById('scanForm');
const runScanBtn = document.getElementById('runScanBtn');
const rerunAiBtn = document.getElementById('rerunAiBtn');
const downloadReportBtn = document.getElementById('downloadReportBtn');
const scanBadge = document.getElementById('scanBadge');
const emptyState = document.getElementById('emptyState');
const resultsContent = document.getElementById('resultsContent');
const messagingScore = document.getElementById('messagingScore');
const messagingLabel = document.getElementById('messagingLabel');
const ctaScore = document.getElementById('ctaScore');
const ctaLabel = document.getElementById('ctaLabel');
const trustScore = document.getElementById('trustScore');
const trustLabel = document.getElementById('trustLabel');
const frictionScore = document.getElementById('frictionScore');
const frictionLabel = document.getElementById('frictionLabel');
const overallHeadline = document.getElementById('overallHeadline');
const overallSummary = document.getElementById('overallSummary');
const pageStatus = document.getElementById('pageStatus');
const pageSnapshot = document.getElementById('pageSnapshot');
const priorityList = document.getElementById('priorityList');
const calloutList = document.getElementById('calloutList');
const ctaInventory = document.getElementById('ctaInventory');
const trustList = document.getElementById('trustList');
const frictionList = document.getElementById('frictionList');
const actionList = document.getElementById('actionList');
const competitorStatus = document.getElementById('competitorStatus');
const competitorComparison = document.getElementById('competitorComparison');
const aiStatus = document.getElementById('aiStatus');
const aiAnalysis = document.getElementById('aiAnalysis');
const reportGateForm = document.getElementById('reportGateForm');
const reportStatus = document.getElementById('reportStatus');

let lastPayload = null;
let lastResult = null;
let reportUnlocked = false;

document.addEventListener('DOMContentLoaded', () => {
  bindSmoothScroll();
  bindForm();
  bindReportGate();
});

function bindSmoothScroll() {
  const links = document.querySelectorAll('a[href^="#"]');
  links.forEach((link) => {
    link.addEventListener('click', (event) => {
      const id = link.getAttribute('href');
      if (!id || id === '#') return;
      const target = document.querySelector(id);
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function bindForm() {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = serializeForm();
    if (!validateScanForm(payload)) return;

    lastPayload = payload;
    setLoadingState(true, 'Scanning');
    try {
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      lastResult = data;
      reportUnlocked = false;
      renderResults(data);
      document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      renderFailure(error);
    } finally {
      setLoadingState(false);
    }
  });

  rerunAiBtn.addEventListener('click', async () => {
    if (!lastPayload) return;
    setLoadingState(true, 'Refreshing');
    try {
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...lastPayload, refreshAi: true })
      });

      const data = await response.json();
      lastResult = data;
      renderResults(data);
    } catch (error) {
      renderFailure(error);
    } finally {
      setLoadingState(false);
    }
  });
}

function bindReportGate() {
  reportGateForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!lastResult) return;

    const lead = getLeadDetails();
    if (!validateReportGate(lead)) return;

    reportUnlocked = true;
    reportStatus.textContent = 'Unlocked';
    downloadReportBtn.disabled = false;
    downloadReport();
  });

  downloadReportBtn.addEventListener('click', () => {
    if (!lastResult || !reportUnlocked) {
      reportGateForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    downloadReport();
  });
}

function serializeForm() {
  const formData = new FormData(form);
  const raw = Object.fromEntries(formData.entries());
  return {
    website: normalizeUrl(raw.website),
    primaryGoal: cleanString(raw.primaryGoal),
    audience: cleanString(raw.audience),
    pageType: cleanString(raw.pageType),
    trafficSource: cleanString(raw.trafficSource),
    competitors: splitList(raw.competitors).slice(0, 2),
    notes: cleanString(raw.notes)
  };
}

function normalizeUrl(value) {
  const input = cleanString(value);
  if (!input) return '';
  if (/^https?:\/\//i.test(input)) return input;
  return `https://${input}`;
}

function splitList(value) {
  return cleanString(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function cleanString(value) {
  return String(value || '').trim();
}

function validateScanForm(payload) {
  const websiteField = document.getElementById('website');
  const goalField = document.getElementById('primaryGoal');
  const audienceField = document.getElementById('audience');

  if (!payload.website) {
    websiteField.setCustomValidity('Enter a website or page URL to scan.');
    websiteField.reportValidity();
    return false;
  }

  try {
    const parsed = new URL(payload.website);
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('invalid');
  } catch {
    websiteField.setCustomValidity('Enter a valid website like yourdomain.com or https://yourdomain.com/page');
    websiteField.reportValidity();
    return false;
  }
  websiteField.setCustomValidity('');

  if (!payload.primaryGoal) {
    goalField.setCustomValidity('Enter the primary conversion goal for this page.');
    goalField.reportValidity();
    return false;
  }
  goalField.setCustomValidity('');

  if (!payload.audience) {
    audienceField.setCustomValidity('Enter who this page is trying to convert.');
    audienceField.reportValidity();
    return false;
  }
  audienceField.setCustomValidity('');

  return true;
}

function validateReportGate(lead) {
  const nameField = document.getElementById('leadName');
  const phoneField = document.getElementById('leadPhone');
  const emailField = document.getElementById('leadEmail');

  if (!lead.name) {
    nameField.setCustomValidity('Enter your name to unlock the report.');
    nameField.reportValidity();
    return false;
  }
  nameField.setCustomValidity('');

  if (!lead.phone) {
    phoneField.setCustomValidity('Enter your phone number to unlock the report.');
    phoneField.reportValidity();
    return false;
  }
  phoneField.setCustomValidity('');

  if (!lead.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) {
    emailField.setCustomValidity('Enter a valid email address to unlock the report.');
    emailField.reportValidity();
    return false;
  }
  emailField.setCustomValidity('');

  return true;
}

function setLoadingState(active, label = 'Ready') {
  runScanBtn.disabled = active;
  rerunAiBtn.disabled = active || !lastPayload;
  scanBadge.textContent = active ? label : 'Ready';
  scanBadge.className = `scan-badge ${active ? 'scanning' : 'ready'}`;

  if (active) {
    emptyState.classList.add('hidden');
    resultsContent.classList.remove('hidden');
    overallHeadline.textContent = 'Scanning the page experience...';
    overallSummary.textContent = 'Reading the headline, CTA stack, proof timing, forms, and friction points.';
    pageStatus.textContent = 'Scanning';
    pageSnapshot.innerHTML = '<p>The engine is reading the page structure, CTA language, proof signals, contact visibility, and form friction.</p>';
    calloutList.innerHTML = '<article class="callout-item"><strong>Building page callouts</strong><span>The engine is isolating the most likely conversion breakdowns across the scanned page.</span></article>';
    ctaInventory.innerHTML = '<article class="inventory-item"><strong>Scanning CTAs</strong><span>The engine is collecting visible CTA language and where it appears.</span></article>';
    trustList.innerHTML = '<article class="inventory-item"><strong>Scanning trust signals</strong><span>The engine is checking for reviews, proof language, contact visibility, and credibility markers.</span></article>';
    frictionList.innerHTML = '<article class="gap-item"><strong>Scanning friction</strong><span>The engine is looking for form pressure, long flows, and structural hesitation points.</span></article>';
    actionList.innerHTML = '<article class="action-item"><strong>Building fix list</strong><span>The engine is ranking the best next changes based on the page read.</span></article>';
    competitorStatus.textContent = 'Pending';
    competitorComparison.innerHTML = '<div class="competitor-empty">Competitor comparison will appear if competitor pages were provided.</div>';
    aiStatus.textContent = 'Working';
    aiAnalysis.innerHTML = '<p>Building the conversion strategy from the live page scan.</p>';
    reportStatus.textContent = 'Locked';
    downloadReportBtn.disabled = true;
  }
}

function renderResults(data) {
  emptyState.classList.add('hidden');
  resultsContent.classList.remove('hidden');

  setScore(messagingScore, messagingLabel, data.scores?.messaging || 0);
  setScore(ctaScore, ctaLabel, data.scores?.cta || 0);
  setScore(trustScore, trustLabel, data.scores?.trust || 0);
  setScore(frictionScore, frictionLabel, data.scores?.friction || 0);

  overallHeadline.textContent = data.headline || 'Conversion analysis complete';
  overallSummary.textContent = data.summary || 'The engine scanned the page and surfaced the biggest conversion breakdowns.';

  const snapshot = data.pageSnapshot || {};
  pageStatus.textContent = snapshot.statusLabel || 'Complete';
  pageSnapshot.innerHTML = `
    <p><strong>URL:</strong> ${escapeHtml(snapshot.url || 'N/A')}</p>
    <p><strong>Headline read:</strong> ${escapeHtml(snapshot.headline || 'No clear headline found')}</p>
    <p><strong>CTA count:</strong> ${Number(snapshot.ctaCount || 0)} | <strong>Forms:</strong> ${Number(snapshot.forms || 0)} | <strong>Proof signals:</strong> ${Number(snapshot.proofSignals || 0)}</p>
    <p><strong>What the engine saw:</strong> ${escapeHtml(snapshot.note || 'The engine inspected the visible structure and conversion signals on the scanned page.')}</p>
  `;

  aiStatus.textContent = data.mode === 'ai' ? 'AI mode' : 'Heuristic mode';
  aiAnalysis.innerHTML = '';
  (data.aiAnalysis?.blocks || []).forEach((block) => {
    const p = document.createElement('p');
    p.textContent = block;
    aiAnalysis.appendChild(p);
  });

  renderPriorityList(priorityList, data.priorities || []);
  renderCallouts(calloutList, data.callouts || []);
  renderInventory(ctaInventory, data.ctaInventory || [], 'No meaningful CTA inventory returned.');
  renderInventory(trustList, data.trustInventory || [], 'No trust signals were detected clearly enough to inventory.');
  renderFriction(frictionList, data.frictionMap || []);
  renderActions(actionList, data.actions || []);
  renderCompetitors(data.competitorComparison || {});

  scanBadge.textContent = 'Complete';
  scanBadge.className = 'scan-badge complete';
}

function renderPriorityList(container, items) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = '<article class="priority-item" data-level="medium"><strong>No major leaks were isolated.</strong><span>The page does not show a single dominant failure point, so the next step is tightening the weakest trust, CTA, or friction layer.</span></article>';
    return;
  }

  items.forEach((item, index) => {
    const article = document.createElement('article');
    article.className = 'priority-item';
    article.dataset.level = item.level || 'medium';
    article.innerHTML = `<strong>#${index + 1} ${escapeHtml(item.title || 'Priority')}</strong><span>${escapeHtml(item.detail || '')}</span>`;
    container.appendChild(article);
  });
}

function renderCallouts(container, items) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = '<article class="callout-item"><strong>No clear page callouts yet.</strong><span>The scan did not produce enough signal to isolate the highest-priority page-level findings.</span></article>';
    return;
  }

  items.forEach((item) => {
    const article = document.createElement('article');
    article.className = 'callout-item';
    article.innerHTML = `
      <strong>${escapeHtml(item.title || 'Callout')}</strong>
      <span>${escapeHtml(item.detail || '')}</span>
      <div class="inventory-meta">
        ${item.page ? renderChip(item.page, 'info') : ''}
        ${item.severity ? renderChip(item.severity, chipTone(item.severity)) : ''}
      </div>
    `;
    container.appendChild(article);
  });
}

function renderInventory(container, items, emptyMessage) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = `<article class="inventory-item"><strong>No inventory available.</strong><span>${escapeHtml(emptyMessage)}</span></article>`;
    return;
  }

  items.forEach((item) => {
    const article = document.createElement('article');
    article.className = 'inventory-item';
    article.innerHTML = `
      <strong>${escapeHtml(item.title || 'Signal')}</strong>
      <span>${escapeHtml(item.detail || '')}</span>
      <div class="inventory-meta">
        ${item.type ? renderChip(item.type, 'info') : ''}
        ${item.strength ? renderChip(item.strength, qualityToneLabel(item.strength)) : ''}
      </div>
    `;
    container.appendChild(article);
  });
}

function renderFriction(container, items) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = '<article class="gap-item"><strong>No obvious friction map returned.</strong><span>The engine did not isolate a strong structural friction point from the scan.</span></article>';
    return;
  }

  items.forEach((item) => {
    const article = document.createElement('article');
    article.className = 'gap-item';
    article.innerHTML = `
      <strong>${escapeHtml(item.title || 'Friction')}</strong>
      <span>${escapeHtml(item.detail || '')}</span>
      <div class="inventory-meta">
        ${item.level ? renderChip(item.level, chipTone(item.level)) : ''}
      </div>
    `;
    container.appendChild(article);
  });
}

function renderActions(container, items) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = '<article class="action-item"><strong>No fix list available.</strong><span>The engine did not return a ranked change list from the current scan.</span></article>';
    return;
  }

  items.forEach((item) => {
    const article = document.createElement('article');
    article.className = 'action-item';
    article.innerHTML = `<strong>${escapeHtml(item.title || 'Action')}</strong><span>${escapeHtml(item.detail || '')}</span>`;
    container.appendChild(article);
  });
}

function renderCompetitors(data) {
  competitorComparison.innerHTML = '';
  const competitors = Array.isArray(data.items) ? data.items : [];

  if (!competitors.length) {
    competitorStatus.textContent = 'Not run';
    competitorComparison.innerHTML = '<div class="competitor-empty">Add one or two competitor pages in the workspace to compare conversion signals.</div>';
    return;
  }

  competitorStatus.textContent = 'Compared';
  competitors.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'competitor-card';
    card.innerHTML = `
      <strong>${escapeHtml(item.label || item.website || 'Competitor')}</strong>
      <span>${escapeHtml(item.readout || '')}</span>
      <div class="inventory-meta">
        ${renderChip(`${item.ctaCount || 0} CTAs`, 'info')}
        ${renderChip(`${item.proofSignals || 0} proof`, item.proofSignals > 0 ? 'good' : 'bad')}
        ${renderChip(`${item.forms || 0} forms`, item.forms > 0 ? 'warn' : 'bad')}
      </div>
    `;
    competitorComparison.appendChild(card);
  });

  if (data.summary) {
    const summary = document.createElement('article');
    summary.className = 'competitor-card competitor-card-summary';
    summary.innerHTML = `<strong>Competitive read</strong><span>${escapeHtml(data.summary)}</span>`;
    competitorComparison.appendChild(summary);
  }
}

function renderFailure(error) {
  emptyState.classList.add('hidden');
  resultsContent.classList.remove('hidden');
  scanBadge.textContent = 'Issue';
  scanBadge.className = 'scan-badge warning';
  overallHeadline.textContent = 'The engine could not complete the scan.';
  overallSummary.textContent = 'The request failed before the page diagnosis could finish. Check the submitted URL and try again.';
  pageStatus.textContent = 'Unavailable';
  pageSnapshot.innerHTML = `<p>${escapeHtml(error.message || 'Unknown error')}</p>`;
  calloutList.innerHTML = '<article class="callout-item"><strong>Callouts unavailable</strong><span>The scan failed before page-level findings could be generated.</span></article>';
  ctaInventory.innerHTML = '<article class="inventory-item"><strong>CTA inventory unavailable</strong><span>The scan failed before CTA analysis could complete.</span></article>';
  trustList.innerHTML = '<article class="inventory-item"><strong>Trust inventory unavailable</strong><span>The scan failed before trust analysis could complete.</span></article>';
  frictionList.innerHTML = '<article class="gap-item"><strong>Friction map unavailable</strong><span>The scan failed before friction mapping could complete.</span></article>';
  actionList.innerHTML = '<article class="action-item"><strong>Priority fixes unavailable</strong><span>The scan failed before the recommendation set could be built.</span></article>';
  competitorStatus.textContent = 'Unavailable';
  competitorComparison.innerHTML = '<div class="competitor-empty">Competitor comparison is unavailable because the scan failed.</div>';
  aiStatus.textContent = 'Unavailable';
  aiAnalysis.innerHTML = '<p>The AI conversion strategy could not be generated because the scan failed.</p>';
  reportStatus.textContent = 'Locked';
  downloadReportBtn.disabled = true;
}

function setScore(valueEl, labelEl, value) {
  valueEl.textContent = value;
  labelEl.textContent = scoreLabel(value);
}

function scoreLabel(value) {
  if (value < 45) return 'Under pressure';
  if (value < 65) return 'Needs work';
  if (value < 80) return 'Stable';
  return 'Strong';
}

function chipTone(level) {
  if (level === 'critical') return 'bad';
  if (level === 'medium') return 'info';
  return 'warn';
}

function qualityToneLabel(label) {
  const lower = String(label || '').toLowerCase();
  if (lower.includes('strong')) return 'good';
  if (lower.includes('weak')) return 'bad';
  return 'warn';
}

function renderChip(text, tone) {
  return `<span class="chip ${tone}">${escapeHtml(text)}</span>`;
}

function getLeadDetails() {
  const formData = new FormData(reportGateForm);
  return {
    name: cleanString(formData.get('leadName')),
    phone: cleanString(formData.get('leadPhone')),
    email: cleanString(formData.get('leadEmail'))
  };
}

function downloadReport() {
  if (!lastResult) return;
  const lead = getLeadDetails();
  const content = buildReportHtml(lastResult, lead);
  const blob = new Blob([content], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `conversion-intelligence-report-${Date.now()}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function buildReportHtml(result, lead) {
  const section = (title, items) => `
    <section>
      <h2>${escapeHtml(title)}</h2>
      <div class="stack">
        ${items.map((item) => `<article class="card"><strong>${escapeHtml(item.title || '')}</strong><p>${escapeHtml(item.detail || item.readout || '')}</p></article>`).join('')}
      </div>
    </section>
  `;

  return `<!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Conversion Intelligence Report</title>
    <style>
      body{font-family:Arial,sans-serif;background:#0b1220;color:#f4f7ff;margin:0;padding:40px;}
      .shell{max-width:980px;margin:0 auto;}
      h1,h2{margin:0 0 16px;}
      p{line-height:1.6;color:#c8d4ea;}
      .hero,.card{background:#121c30;border:1px solid rgba(255,255,255,0.08);border-radius:18px;padding:20px;}
      .hero{margin-bottom:24px;}
      .stack{display:grid;gap:12px;}
      .chip{display:inline-block;padding:6px 10px;border-radius:999px;background:#1d3155;color:#dce9ff;margin:6px 8px 0 0;font-size:12px;text-transform:uppercase;}
      section{margin-top:26px;}
      @media (max-width:700px){body{padding:20px;}}
    </style>
  </head>
  <body>
    <div class="shell">
      <div class="hero">
        <h1>Conversion Intelligence Report</h1>
        <p><strong>Prepared for:</strong> ${escapeHtml(lead.name)} | ${escapeHtml(lead.email)} | ${escapeHtml(lead.phone)}</p>
        <p>${escapeHtml(result.summary || '')}</p>
        <div>
          <span class="chip">Messaging ${result.scores?.messaging || 0}</span>
          <span class="chip">CTA ${result.scores?.cta || 0}</span>
          <span class="chip">Trust ${result.scores?.trust || 0}</span>
          <span class="chip">Friction ${result.scores?.friction || 0}</span>
        </div>
      </div>
      ${section('Biggest Leaks', result.priorities || [])}
      ${section('Visual Callouts', result.callouts || [])}
      ${section('Friction Map', result.frictionMap || [])}
      ${section('Priority Fixes', result.actions || [])}
    </div>
  </body>
  </html>`;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
