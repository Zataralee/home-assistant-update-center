'use strict';

const $ = (selector) => document.querySelector(selector);
const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const labels = {
  queued: ['Queued', ''],
  done: ['Verified', 'green'],
  failed: ['Failed', 'red'],
  skipped: ['Skipped', ''],
  deferred: ['Deferred', 'amber'],
  'backup-submitted': ['Backing up', 'violet'],
  'install-ready': ['Preparing', 'violet'],
  'install-submitted': ['Installing / verifying', 'violet'],
  'reboot-ready': ['Restart pending', 'violet'],
  'reboot-submitted': ['Waiting for restart', 'violet'],
};
let view;
let page = 'queue';
let dirty = false;
let ordering;
let pending = false;
let noticeTimer;
let settingsOptions;
let settingsOptionsRequest;
let notificationTargetDraft = '';
const genericNotification = 'notify.send_message';
const backupLocation = $('[name="backupLocation"]');
const backupEnabled = $('[name="backup"]');
const notificationAction = $('[name="notifyAction"]');
const notificationTarget = $('[name="notifyTarget"]');

function node(tag, text, css) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (css) element.className = css;
  return element;
}

function button(text, handler, css = 'quiet') {
  const element = node('button', text, css);
  element.type = 'button';
  element.addEventListener('click', handler);
  return element;
}

function badge(text, color = '') {
  return node('span', text, 'badge ' + color);
}

function showNotice(message, error = false) {
  clearTimeout(noticeTimer);
  const notice = $('#notice');
  notice.className = 'notice' + (error ? ' error' : '');
  notice.textContent = message;
  notice.hidden = !message;
  if (!error && message) noticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}

function connected(ok) {
  $('#connection').textContent = ok ? 'Connected' : 'Connection unavailable';
  $('#connection-dot').className = 'dot ' + (ok ? 'green' : 'amber');
}

async function load() {
  if (pending) return;
  try {
    const response = await fetch('./api/view', {cache: 'no-store'});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to reach Update Center.');
    if (pending) return;
    const first = !view;
    view = result;
    if (first && page === 'schedule') populateSettings();
    render();
    connected(true);
  } catch (error) {
    connected(false);
    if (!view) showNotice(error.message, true);
  }
}

async function action(name, body = {}, success) {
  if (pending) return;
  pending = true;
  showNotice(name === 'scan' || name === 'start' ? 'Checking update sources…' : '');
  if (view) render();
  try {
    const response = await fetch('./api/' + name, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Update-Center': '1'},
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The action did not complete.');
    view = result.view;
    if (name === 'settings') {
      dirty = false;
      populateSettings();
    }
    showNotice(typeof success === 'function' ? success(result.result) : success);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    pending = false;
    if (view) render();
  }
}

function confirm(title, description, label, callback) {
  const dialog = $('#confirmation');
  $('#confirm-title').textContent = title;
  $('#confirm-body').textContent = description;
  $('#confirm-action').textContent = label;
  dialog.returnValue = '';
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'confirm') callback();
  }, {once: true});
  dialog.showModal();
}

function formatTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZone: view.settings.timezone || view.timezone || 'UTC',
  }).format(new Date(value));
}

function metric(value, text) {
  const card = node('div', undefined, 'metric');
  card.append(node('strong', value), node('span', text));
  return card;
}

function versionCell(from, to) {
  const cell = node('td', undefined, 'versions');
  cell.append(node('span', from), node('span', '→', 'arrow'), node('strong', to));
  return cell;
}

function updateCell(item) {
  const cell = node('td');
  const title = node('div', item.name, 'row-name');
  title.title = item.id;
  cell.append(title, node('div', view.categories[item.category], 'row-subtitle'));
  return cell;
}

function buildRow(item, position, active) {
  const row = node('tr');
  const status = item.status === 'working' ? item.stage : item.status;
  row.classList.toggle('working', item.status === 'working');
  const statusCell = node('td');
  const statusLabel = labels[status] || (item.reason ? [item.reason, 'amber'] : ['Ready', 'green']);
  statusCell.append(badge(...statusLabel));
  if (item.detail) statusCell.append(node('p', item.detail, 'row-note'));
  const controls = node('td');
  if (active && ['queued', 'failed'].includes(item.status)) {
    const skip = button('Skip', () => action('skip', {id: item.id}, 'Update skipped for this run.'));
    skip.disabled = pending;
    controls.append(skip);
    if (item.status === 'failed') {
      const retry = button('Retry', () => action('retry', {id: item.id}, 'Update queued again.'));
      retry.disabled = pending;
      controls.append(document.createTextNode(' '), retry);
      controls.append(document.createTextNode(' '), button('Report', () => showPage('support')));
    }
  } else if (!active && view.held[item.id] === item.to) {
    controls.append(button('Release', () => action('release', {id: item.id}, 'Update released.')));
  }
  row.append(node('td', position ? String(position).padStart(2, '0') : '—', 'order'),
    updateCell(item), versionCell(item.from, item.to), statusCell, controls);
  return row;
}

function renderQueue() {
  const {settings, run, items, errors, scanned} = view;
  const ready = items.filter((item) => !item.reason).length;
  const liveRemaining = run?.items.filter((item) => ['queued', 'working'].includes(item.status)).length;
  const attention = items.length - ready + (run?.items.filter((item) => item.status === 'failed').length || 0);
  $('#schedule-dot').className = 'dot ' + (settings.enabled ? 'green' : '');
  $('#schedule-state').textContent = settings.enabled ? 'Schedule enabled' : 'Schedule off';
  $('#schedule-summary').textContent = settings.enabled
    ? settings.days.map((day) => dayNames[day]).join(', ') + ' at ' + settings.time + ' · ' + (settings.timezone || view.timezone || 'UTC')
    : 'Start a run now or set an automatic maintenance schedule.';
  $('#metrics').replaceChildren(
    metric(liveRemaining ?? ready, run ? 'Remaining in this run' : 'Ready for next run'),
    metric(attention, 'Updates held or need attention'),
    metric(settings.backup ? 'On' : 'Off', 'Pre-update backups'),
  );
  $('#start').disabled = pending || Boolean(run) || !ready || errors.some((error) => error.blocking);
  $('#scan').disabled = pending || Boolean(run);
  $('#queue-heading').textContent = run
    ? run.operation === 'rollback' ? 'Revert in progress' : 'Current run'
    : 'Planned order';
  $('#queue-description').textContent = run
    ? (run.phase === 'paused' ? 'Paused. Resolve or skip failures to continue.' : run.phase === 'canceling'
      ? 'Canceling after the current operation.' : 'Each update is verified before the next begins.')
    : 'Installable updates are queued in priority order.';
  let position = 0;
  const displayed = run?.items || items;
  $('#queue-rows').replaceChildren(...displayed.map((item) => buildRow(item, item.reason ? null : ++position, Boolean(run))));
  $('#queue-empty').hidden = displayed.length > 0;
  $('#queue-empty').textContent = scanned ? 'No updates found.' : 'Waiting for update sources.';
  $('#scan-time').textContent = scanned ? 'Last checked ' + formatTime(scanned) : 'Waiting for first scan';
  const controls = $('#run-actions');
  controls.replaceChildren();
  if (run && run.phase !== 'canceling') {
    if (run.phase === 'running') controls.append(button('Pause', () => action('pause')));
    if (run.phase === 'paused') controls.append(button('Resume', () => action('resume')));
    controls.append(button('Cancel run', () => confirm('Cancel this run?', 'The current operation will finish. Queued items can be picked up on the next run.', 'Cancel run', () => action('cancel'))));
    for (const control of controls.children) control.disabled = pending;
  }
  const errorsPanel = $('#source-errors');
  errorsPanel.hidden = errors.length === 0;
  errorsPanel.replaceChildren(node('h2', 'Update source messages'), ...errors.map((error) => {
    const line = node('p');
    line.append(node('strong', error.source + ' · '), document.createTextNode(error.message));
    return line;
  }));
}

function renderPriority(included) {
  $('#priorities').replaceChildren(...ordering.map((category, index) => {
    const row = node('div', undefined, 'priority-row');
    const label = node('label');
    const toggle = node('input');
    toggle.type = 'checkbox';
    toggle.name = 'category';
    toggle.value = category;
    toggle.checked = included.has(category);
    label.append(toggle, node('span', view.categories[category]));
    row.append(label);
    for (const [direction, shift] of [['Move up', -1], ['Move down', 1]]) {
      const change = button(direction, () => {
        const checked = new Set([...document.querySelectorAll('input[name="category"]:checked')].map((input) => input.value));
        const neighbor = index + shift;
        [ordering[index], ordering[neighbor]] = [ordering[neighbor], ordering[index]];
        dirty = true;
        renderPriority(checked);
        renderSettingsButtons();
        $('#priorities').children[neighbor].querySelector('label input').focus();
      });
      change.disabled = index + shift < 0 || index + shift >= ordering.length;
      change.setAttribute('aria-label', direction + ' ' + view.categories[category]);
      row.append(change);
    }
    return row;
  }));
}

function selectOptions(select, options, selected) {
  if (selected && !options.some((option) => option.value === selected)) {
    options = [...options, {value: selected, label: 'Saved · ' + selected + ' (not currently listed)'}];
  }
  select.replaceChildren(...options.map(({label, value, disabled}) => {
    const option = new Option(label, value);
    option.disabled = Boolean(disabled);
    return option;
  }));
  select.value = selected;
}

function renderBackupLocation() {
  backupLocation.disabled = !backupEnabled.checked;
  $('#backup-location-note').textContent = !backupEnabled.checked ? 'Turn on pre-update backups to choose a destination.'
    : !settingsOptions ? 'Loading backup destinations from Home Assistant…'
    : settingsOptions.storageIncomplete ? 'Some backup destinations could not be loaded.'
    : 'Storage configured for Supervisor backups appears here when available.';
}

function renderNotificationTarget() {
  const action = notificationAction.value;
  const needsTarget = action === genericNotification;
  notificationTarget.disabled = !needsTarget;
  notificationTarget.required = needsTarget;
  if (needsTarget) {
    selectOptions(notificationTarget, [
      {value: '', label: 'Select a notification target', disabled: true}, ...(settingsOptions?.targets || []),
    ], notificationTargetDraft);
    $('#notify-target-note').textContent = 'Select one notification entity.';
  } else {
    const selected = settingsOptions?.notifications.find(({value}) => value === action);
    const legacyTarget = action && action === view.settings.notifyAction && view.settings.notifyTarget;
    const destination = legacyTarget || (action ? selected?.destination || action : 'Home Assistant');
    notificationTarget.replaceChildren(new Option(destination, ''));
    $('#notify-target-note').textContent = 'This action already has a destination.';
  }
}

function renderBackupAlertOptions(destination, action) {
  const defaultMount = settingsOptions?.defaultMount;
  selectOptions(backupLocation, [
    {value: '', label: defaultMount ? 'Default Supervisor location · ' + defaultMount : 'Default Supervisor location'},
    {value: '.local', label: 'On this system'},
    ...(settingsOptions?.destinations || []).map((option) => option.disabled
      ? {...option, label: option.label + ' · offline'} : option),
  ], destination);
  if (settingsOptions?.otherDestinations.length) {
    const unavailable = document.createElement('optgroup');
    unavailable.label = 'Unavailable for pre-update backups';
    unavailable.disabled = true;
    for (const {label, value} of settingsOptions.otherDestinations) unavailable.append(new Option(label, value));
    backupLocation.append(unavailable);
  }
  selectOptions(notificationAction, [
    {value: '', label: 'Home Assistant notification bell'}, ...(settingsOptions?.notifications || []),
  ], action);
  const note = $('#notify-options-note');
  note.textContent = !settingsOptions ? 'Loading notification options from Home Assistant…'
    : settingsOptions.notificationsIncomplete ? 'Some notification options could not be loaded.' : '';
  note.hidden = !note.textContent;
  renderBackupLocation();
  renderNotificationTarget();
}

async function loadSettingsOptions() {
  if (settingsOptionsRequest) return;
  settingsOptionsRequest = fetch('./api/settings-options', {cache: 'no-store'});
  try {
    const response = await settingsOptionsRequest;
    if (!response.ok) throw new Error('Settings options unavailable');
    settingsOptions = await response.json();
  } catch {
    settingsOptions = {...settingsOptions, destinations: [], otherDestinations: [], notifications: [], targets: [],
      defaultMount: '', storageIncomplete: true, notificationsIncomplete: true};
  } finally {
    settingsOptionsRequest = null;
  }
  if (view && page === 'schedule') {
    renderBackupAlertOptions(backupLocation.value, notificationAction.value);
    renderSettingsButtons();
  }
}

function populateSettings() {
  if (!view || dirty) return;
  const form = $('#settings');
  const settings = view.settings;
  for (const key of ['time', 'timezone']) {
    form.elements.namedItem(key).value = settings[key];
  }
  for (const key of ['enabled', 'backup']) form.elements.namedItem(key).checked = settings[key];
  form.elements.namedItem('excluded').value = settings.excluded.join('\n');
  $('#days').replaceChildren(...dayNames.map((name, day) => {
    const label = node('label');
    const input = node('input');
    input.type = 'checkbox';
    input.name = 'day';
    input.value = day;
    input.checked = settings.days.includes(day);
    label.append(input, document.createTextNode(name));
    return label;
  }));
  ordering = [...settings.priority];
  renderPriority(new Set(settings.included));
  notificationTargetDraft = settings.notifyAction === genericNotification ? settings.notifyTarget : '';
  renderBackupAlertOptions(settings.backupLocation, settings.notifyAction);
}

function recoveryText(item) {
  if (item.category === 'core' && item.backupSlug) {
    return 'This restores the Core backup, including Home Assistant configuration and history in that backup. Changes made afterward can be lost. Home Assistant will restart.';
  }
  if (item.category === 'app' && item.backupSlug) {
    return 'This restores the previous app version and its data from the backup. Newer changes to that app can be lost.';
  }
  if (item.category === 'os' && item.bootSlot) {
    return 'This boots the previous OS slot if it still contains the recorded version. The host will reboot.';
  }
  if (item.category === 'marketplace' && item.pinnable) {
    return 'This reinstalls the previous release if it is still available. Home Assistant may restart.';
  }
  if (item.category === 'plugin' || (['integration', 'firmware'].includes(item.category) && item.pinnable)) {
    return 'This requests the previous version. Recovery depends on that version still being available and the target accepting it.';
  }
  return '';
}

function renderHistory() {
  $('#history-empty').hidden = view.history.length !== 0;
  const currentVersions = new Map();
  for (const entry of view.history) {
    if (entry.outcome === 'done' && !currentVersions.has(entry.item.id)) {
      currentVersions.set(entry.item.id, entry.item.to);
    }
  }
  $('#history-rows').replaceChildren(...view.history.map((entry) => {
    const row = node('tr');
    const item = entry.item;
    const update = updateCell(item);
    if (item.backupSlug) update.append(node('p', 'Backup ' + item.backupSlug, 'row-note'));
    const result = node('td');
    result.append(entry.operation === 'rollback' && entry.outcome === 'done'
      ? badge('Reverted', 'green') : badge(...(labels[entry.outcome] || [entry.outcome])));
    if (item.detail) result.append(node('p', item.detail, 'row-note'));
    const recovery = node('td');
    const explanation = recoveryText(item);
    const lastKnown = currentVersions.get(item.id);
    if (entry.operation === 'install' && ['done', 'failed'].includes(entry.outcome) && explanation
      && (entry.outcome === 'failed' || !lastKnown || lastKnown === item.to)) {
      const revert = button('Revert', () => confirm('Revert ' + item.name + '?', explanation, 'Revert update',
        () => action('rollback', {id: entry.id, confirmed: true}, 'Revert queued.')));
      revert.disabled = pending || Boolean(view.run && view.run.phase !== 'paused');
      recovery.append(revert);
    } else {
      recovery.textContent = '—';
    }
    row.append(node('td', formatTime(entry.date)), update, versionCell(item.from, item.to), result, recovery);
    return row;
  }));
  $('#alerts').replaceChildren(...(view.alerts.length ? view.alerts.map((alert) =>
    node('p', formatTime(alert.date) + ' · ' + alert.message + (alert.delivered ? ''
      : ' · Delivery pending' + (alert.deliveryError ? ' · ' + alert.deliveryError : ''))))
    : [node('p', 'No alerts.')]));
}

function renderSupport() {
  const offer = $('#share-diagnostics');
  const include = $('#include-diagnostics');
  if (!pending) offer.checked = view.settings.shareDiagnostics === true;
  offer.disabled = pending;
  const diagnostics = view.support.diagnostics;
  $('#include-diagnostics-row').hidden = !diagnostics;
  if (!diagnostics) include.checked = false;
  const title = $('#report-title').value.trim();
  const details = $('#report-details').value.trim();
  const sections = ['## What happened?', details, '', 'Update Center ' + view.support.version];
  if (include.checked && diagnostics) {
    sections.push('', '## Opt-in diagnostic excerpt', '```json', JSON.stringify(diagnostics, null, 2), '```');
  }
  const body = sections.join('\n');
  $('#report-preview').value = body;
  $('#copy-report').disabled = !details || pending;
  const link = $('#open-report');
  const target = new URL(view.support.issueUrl);
  target.searchParams.set('title', title);
  target.searchParams.set('body', body);
  const long = target.href.length > 7000;
  if (title && details && !pending) {
    link.href = long ? view.support.issueUrl : target.href;
    link.removeAttribute('aria-disabled');
  } else {
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
  }
  link.textContent = long ? 'Open blank GitHub issue' : 'Open GitHub draft';
  $('#report-handoff').textContent = long
    ? 'This draft is too long to prefill. Copy the reviewed report and paste it into GitHub.'
    : 'Opening a draft shares this preview with GitHub. GitHub creates the issue when you submit it there.';
}

function renderSettingsButtons() {
  const missingTarget = notificationAction.value === genericNotification && !notificationTarget.value;
  $('#settings').querySelector('button[type="submit"]').disabled = pending || !dirty || missingTarget;
  $('#test-alert').disabled = pending || dirty;
}

function render() {
  $('#demo').hidden = !view.demo;
  if (page === 'queue') renderQueue();
  if (page === 'history') renderHistory();
  if (page === 'support') renderSupport();
  renderSettingsButtons();
  $('#configure-marketplace').disabled = pending || view.marketplaceReady || Boolean(view.run);
  $('#marketplace-status').textContent = view.marketplaceReady
    ? 'Enabled. Marketplace installs and reverts use the Update Center installer automation.'
    : 'Accept the Marketplace notice in Home Assistant, then enable the installer automation here.';
}

function showPage(next) {
  page = next;
  for (const tab of document.querySelectorAll('[data-page]')) {
    const selected = tab.dataset.page === next;
    if (selected) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
    $('#' + tab.dataset.page + '-page').hidden = !selected;
  }
  $('#section-title').textContent = {queue: 'Maintenance', schedule: 'Configuration', history: 'Activity', support: 'Support'}[page];
  if (page === 'schedule') {
    populateSettings();
    loadSettingsOptions();
  }
  if (view) render();
}

for (const tab of document.querySelectorAll('[data-page]')) {
  tab.addEventListener('click', () => showPage(tab.dataset.page));
}

for (const selector of ['#report-title', '#report-details', '#include-diagnostics']) {
  $(selector).addEventListener('input', () => { if (view) renderSupport(); });
}
$('#share-diagnostics').addEventListener('change', (event) => action('diagnostic-sharing', {
  enabled: event.currentTarget.checked,
}, 'Diagnostic preference saved.'));
$('#copy-report').addEventListener('click', async () => {
  const preview = $('#report-preview');
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(preview.value);
    else {
      preview.select();
      if (!document.execCommand('copy')) throw new Error('Clipboard access unavailable.');
    }
    showNotice('Report copied.');
  } catch {
    preview.select();
    showNotice('Use your browser’s Copy command to copy the selected report.');
  }
});

$('#scan').addEventListener('click', () => action('scan', {}, 'Update sources checked.'));
$('#start').addEventListener('click', () => {
  if (!view) return;
  const count = view.items.filter((item) => !item.reason).length;
  confirm('Start an update run?', count + ' updates are ready. The queue will be refreshed and installed in priority order. Home Assistant or the host may restart.',
    'Start updates', () => action('start', {}, (queued) => queued ? queued + ' updates queued.' : 'No eligible updates remain.'));
});
$('#test-alert').addEventListener('click', () => action('test-alert', {}, 'Test notification queued.'));
$('#configure-marketplace').addEventListener('click', () => {
  confirm('Enable Marketplace updates?', 'This adds the Update Center Marketplace installer automation in Home Assistant. Marketplace requires an administrator to accept its notice before the automation can install updates.',
    'Add installer', () => action('configure-marketplace', {}, 'Marketplace installer configured.'));
});
$('#settings').addEventListener('input', (event) => {
  if (!view) return;
  dirty = true;
  if (event.target === backupEnabled) renderBackupLocation();
  if (event.target === notificationAction) renderNotificationTarget();
  if (event.target === notificationTarget) notificationTargetDraft = notificationTarget.value;
  renderSettingsButtons();
});
$('#settings').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!view || !event.currentTarget.reportValidity()) return;
  const form = new FormData(event.currentTarget);
  const notifyAction = notificationAction.value;
  const notifyTarget = notifyAction === genericNotification ? notificationTarget.value
    : notifyAction && notifyAction === view.settings.notifyAction ? view.settings.notifyTarget : '';
  action('settings', {settings: {
    enabled: form.has('enabled'), backup: form.has('backup'),
    days: form.getAll('day').map(Number), time: form.get('time'), timezone: form.get('timezone').trim(),
    notifyAction, notifyTarget, backupLocation: backupLocation.value, priority: ordering,
    shareDiagnostics: view.settings.shareDiagnostics,
    included: form.getAll('category'), excluded: form.get('excluded').split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
  }}, 'Settings saved.');
});
load();
setInterval(load, 2000);
