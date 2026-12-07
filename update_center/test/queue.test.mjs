import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { UpdateQueue, categories, defaults, scheduleSlot } from '../queue.mjs';

const makeItem = (category, name, from = '1', to = '2', reason = '') =>
  ({id: `${category}:${name}`, key: category, category, name, from, to, reason});

function setup(t, items, options) {
  const folder = mkdtempSync(join(tmpdir(), 'update-center-test-'));
  const path = join(folder, 'journal.json');
  t.after(() => {
    rmSync(path, {force: true});
    rmSync(path + '.tmp', {force: true});
    rmdirSync(folder);
  });
  const adapter = {
    actions: [],
    values: new Map(items.map((item) => [item.id, {
      version: item.from, latest: item.to, available: true, ready: true, bootSlot: 'A', running: true,
    }])),
    async refresh() { return []; },
    async list() { return {items, errors: [], timezone: 'America/Los_Angeles'}; },
    async busy() { return false; },
    async coreReady() { return true; },
    async coreRestartFinished() { return false; },
    async observe(item) { return this.values.get(item.id); },
    async backup(item) { this.actions.push(['backup', item.id]); return {slug: 'backup-' + item.key}; },
    async findBackup(slug) { return {slug}; },
    async verifyBackup() {},
    async jobDone() { return true; },
    async install(item) {
      this.actions.push(['install', item.id]);
      const value = this.values.get(item.id);
      if (item.category === 'os') value.pending = item.to;
      else value.version = item.to;
    },
    async restart(item) {
      this.actions.push(['restart', item.id]);
      const value = this.values.get(item.id);
      if (value.pending) value.version = value.pending;
      value.pending = null;
      value.bootSlot = 'B';
      value.restart = false;
    },
    async checkRollback(item) { assert(item.backupSlug || item.bootSlot); },
    async revert(item) {
      this.actions.push(['rollback', item.id]);
      this.values.get(item.id).version = item.to;
    },
    async notify(alert) { this.actions.push(['notification', alert.message]); },
  };
  return {adapter, queue: new UpdateQueue(adapter, path, options), path};
}

async function drain(queue) {
  for (let step = 0; step < 50 && queue.state.run?.phase === 'running'; step++) await queue.advance();
}

test('verified Core updates recheck held apps during a run, including after Update Center restarts', async (t) => {
  const core = makeItem('core', 'Home Assistant Core', '2026.11.3', '2026.12.0');
  const mcp = makeItem('app', 'Home Assistant MCP Server', '9.3.0', '9.4.0', 'App source unavailable');
  const remaining = makeItem('os', 'Home Assistant OS');
  let now = Date.now();
  const options = {clock: () => new Date(now)};
  const {adapter, queue, path} = setup(t, [core, mcp, remaining], options);
  const coreState = adapter.values.get(core.id);
  let scans = 0;
  let appsDown = false;
  adapter.list = async () => {
    scans++;
    if (appsDown) return {items: [], errors: [{source: 'Apps'}]};
    const apps = coreState.ready && coreState.version === core.to ? [{...mcp, reason: ''}] : [mcp];
    return {items: [...(coreState.version === core.to ? [] : [core]), ...apps, remaining], errors: []};
  };

  await queue.start('Manual');
  for (let step = 0; step < 3; step++) await queue.tick();
  coreState.ready = false;
  await queue.tick();
  assert.equal(scans, 1);
  assert.equal(queue.state.run.items[0].stage, 'install-submitted');
  assert.equal(queue.view().items.find(({id}) => id === mcp.id).reason, 'App source unavailable');

  coreState.ready = true;
  await queue.tick();
  assert.equal(queue.state.run.items[0].status, 'done');
  const restarted = new UpdateQueue(adapter, path, options);
  appsDown = true;
  await restarted.tick();
  assert.equal(scans, 2);
  appsDown = false;
  now += 15_000;
  await restarted.tick();
  assert.equal(scans, 3);
  assert.equal(restarted.view().items.find(({id}) => id === mcp.id).reason, '');
  assert.deepEqual(restarted.state.run.items.map(({id}) => id), [core.id, remaining.id]);
  assert(!adapter.actions.some(([, id]) => id === mcp.id));
});

test('individual countdowns and windows run independently of the main schedule', async (t) => {
  const main = makeItem('app', 'Main');
  const daily = {...makeItem('app', 'Daily'), timingKey: 'app:daily'};
  const nest = {...makeItem('marketplace', 'Nest', '1', '2'), timingKey: 'marketplace:1'};
  const options = {clock: () => new Date(now)};
  let now = '2026-12-03T01:00:00Z';
  const {adapter, queue, path} = setup(t, [main, daily, nest], options);
  queue.settings({...defaults, enabled: true, days: [4], time: '03:00', timezone: 'UTC', restartAfterEach: false,
    itemRules: {
      [daily.timingKey]: {name: daily.name, scope: 'once', mode: 'schedule', day: null, time: '05:00'},
      [nest.timingKey]: {name: nest.name, scope: 'repeat', mode: 'countdown', days: 1},
    }});
  await queue.tick();
  assert.equal(queue.state.run, null);
  now = '2026-12-03T03:00:00Z';
  await queue.tick();
  assert.deepEqual(queue.state.run.items.map(({id}) => id), [main.id]);
  await drain(queue);
  now = '2026-12-03T05:00:00Z';
  await queue.tick();
  assert.deepEqual(queue.state.run.items.map(({id}) => id), [daily.id]);
  await drain(queue);
  assert.equal(queue.state.settings.itemRules[daily.timingKey], undefined);
  const restarted = new UpdateQueue(adapter, path, options);
  now = '2026-12-04T01:00:00Z';
  await restarted.tick();
  assert.deepEqual(restarted.state.run.items.map(({id}) => id), [nest.id]);
  await drain(restarted);
  assert.equal(restarted.state.settings.itemRules[nest.timingKey].scope, 'repeat');
  assert.deepEqual(adapter.actions.filter(([step]) => step === 'install'),
    [['install', main.id], ['install', daily.id], ['install', nest.id]]);
});

test('countdowns reset for a changed release and a canceled run is not immediately queued again', async (t) => {
  const item = {...makeItem('marketplace', 'Nest', '1', '2'), timingKey: 'marketplace:1'};
  let now = '2026-12-03T00:00:00Z';
  const {queue, adapter, path} = setup(t, [item], {clock: () => new Date(now)});
  const settings = {...defaults, days: [6], timezone: 'UTC', restartAfterEach: false, itemRules: {
    [item.timingKey]: {name: item.name, scope: 'once', mode: 'countdown', days: 1},
  }};
  queue.settings(settings);
  await queue.tick();
  assert.equal(queue.view().items[0].automaticTiming.readyAt, Date.parse('2026-12-04T00:00:00Z'));
  now = '2026-12-03T12:00:00Z';
  item.to = '3';
  adapter.values.get(item.id).latest = '3';
  await queue.scan();
  now = '2026-12-04T11:59:00Z';
  queue.settings({...settings, enabled: true});
  await queue.tick();
  assert.equal(queue.state.run, null);
  now = '2026-12-04T12:00:00Z';
  await queue.tick();
  assert.equal(queue.state.run.items[0].to, '3');
  queue.cancel();
  await queue.advance();
  const restarted = new UpdateQueue(adapter, path, {clock: () => new Date(now)});
  await restarted.tick();
  assert.equal(restarted.state.run, null);
  assert(restarted.state.settings.itemRules[item.timingKey]);
  assert.equal(restarted.view().items[0].automaticTiming.attempted, true);
});

test('a custom window groups all due items and honors holds and the master switch', async (t) => {
  const due = {...makeItem('app', 'Due'), timingKey: 'app:due'};
  const held = {...makeItem('integration', 'Held', '1', '2', 'Not available'), timingKey: 'integration:held'};
  const matching = {...makeItem('integration', 'Matching'), timingKey: 'integration:matching'};
  const {queue, adapter} = setup(t, [due, held, matching], {clock: () => new Date('2026-12-06T13:00:00Z')});
  const itemRules = Object.fromEntries([due, held, matching].map((item) => [item.timingKey,
    {name: item.name, scope: 'repeat', mode: 'schedule', day: 0, time: '04:00'}]));
  queue.settings({...defaults, days: [1], time: '03:00', itemRules});
  await queue.tick();
  assert.equal(queue.state.run, null);
  queue.settings({...defaults, enabled: true, days: [1], time: '03:00', itemRules});
  await queue.tick();
  assert.deepEqual(queue.state.run.items.map(({id}) => id), [due.id, matching.id]);
  assert.equal(queue.state.lastSlot, null);
  queue.cancel();
  await queue.advance();
  await queue.tick();
  assert.equal(queue.state.run, null);
  assert.deepEqual(adapter.actions, []);
});

test('a manual item run only installs the confirmed release', async (t) => {
  const nest = makeItem('marketplace', 'Nest Legacy', 'v0.8.7', 'v0.9.0');
  const other = makeItem('app', 'Other app');
  const {adapter, queue} = setup(t, [nest, other]);
  queue.settings({...defaults, restartAfterEach: false});
  await assert.rejects(queue.start('Run now', null, {...nest, to: 'v0.9.1'}), /changed or is no longer ready/);
  assert.equal(queue.state.run, null);
  assert.equal(await queue.start('Run now', null, nest), 1);
  await drain(queue);
  assert.deepEqual(adapter.actions, [['backup', nest.id], ['install', nest.id]]);
});

test('a self-update is last and can verify from the journal after its process stops', async (t) => {
  const own = {...makeItem('app', 'Update Center'), ownApp: true};
  const other = makeItem('core', 'Home Assistant Core');
  const {adapter, queue, path} = setup(t, [own, other]);
  queue.settings({...defaults, restartAfterEach: false, notifyAction: 'notify.phone'});
  const notify = adapter.notify;
  adapter.notify = async (notice, settings) => {
    assert.equal(settings.notifyAction, undefined);
    await notify.call(adapter, notice);
  };
  await queue.start('Run now');
  assert.deepEqual(queue.state.run.items.map((item) => item.id), [other.id, own.id]);
  const install = adapter.install;
  adapter.install = async (item) => {
    await install.call(adapter, item);
    if (item.ownApp) throw Object.assign(new Error('App process stopped'), {transient: true});
  };
  for (let step = 0; step < 12 && queue.state.run.items[1].stage !== 'install-submitted'; step++) {
    await queue.advance();
  }
  const recovered = new UpdateQueue(adapter, path);
  assert.equal(recovered.state.run.items[1].stage, 'install-submitted');
  await drain(recovered);
  assert.equal(recovered.state.history[0].outcome, 'done');
  assert.equal(recovered.state.history[0].item.id, own.id);
  await recovered.scan();
  assert.equal(adapter.actions.filter(([action]) => action === 'notification').length, 1);
  assert.deepEqual(adapter.actions.filter(([action, id]) => action !== 'notification' && id === own.id),
    [['backup', own.id], ['install', own.id]]);
});

test('a backup explicitly rejected during Supervisor startup pauses before install', async (t) => {
  const item = {...makeItem('app', 'Update Center'), ownApp: true};
  const {adapter, queue} = setup(t, [item]);
  adapter.backup = async () => { throw Object.assign(new Error('Supervisor is starting up'), {status: 400, transient: true}); };
  await queue.start('Run now', null, item);
  await queue.advance();
  assert.equal(queue.state.run.phase, 'paused');
  assert.equal(queue.state.history[0].step, 'backup-submitted');
  assert(!adapter.actions.some(([action]) => action === 'install'));
});

test('Marketplace review validates a whole selection, reports partial results, and confirms readiness without installing', async (t) => {
  const one = {...makeItem('marketplace', 'One', '1', '2', 'Marketplace device disabled'), enableTarget: 'device'};
  const two = {...makeItem('marketplace', 'Two', '1', '2', 'Update entity disabled in Home Assistant'), enableTarget: 'user'};
  const {adapter, queue} = setup(t, [one, two]);
  const list = adapter.list;
  let marketplaceReloading = false;
  adapter.list = async () => {
    const inventory = await list();
    return marketplaceReloading ? {...inventory, items: [two]} : inventory;
  };
  adapter.enableMarketplaceUpdate = async (item) => {
    adapter.actions.push(['enable', item.id]);
    if (item === two) throw new Error('Home Assistant refused the change');
    delete item.enableTarget;
    item.reason = 'Waiting for the Home Assistant update entity';
    marketplaceReloading = true;
  };
  const selection = [one, two].map(({id, to, enableTarget}) => ({id, to, enableTarget}));
  await assert.rejects(queue.enableMarketplaceUpdates([selection[0], {...selection[1], to: '3'}]), /selection changed/);
  assert.deepEqual(adapter.actions, []);
  const results = await queue.enableMarketplaceUpdates(selection);
  assert.deepEqual(results.map(({status}) => status), ['loading', 'failed']);
  const loading = queue.view().items.find(({id}) => id === one.id);
  assert.equal(loading.marketplaceReview.status, 'loading');
  assert.equal(loading.reviewOnly, true);
  assert.equal(loading.to, '2');
  assert.equal(queue.state.run, null);
  queue.lastScanTime = Date.now() - 5000;
  await queue.tick();
  assert.equal(queue.view().items.find(({id}) => id === one.id).marketplaceReview.status, 'loading');
  marketplaceReloading = false;
  one.reason = '';
  one.nativeMarketplace = true;
  queue.lastScanTime = Date.now() - 5000;
  await queue.tick();
  assert.equal(queue.view().items[0].reason, '');
  assert.equal(queue.view().items[0].marketplaceReview.status, 'ready');
  assert.deepEqual(adapter.actions, [['enable', one.id], ['enable', two.id]]);
});

test('opening requests one full check and defers it during an update run', async (t) => {
  const {adapter, queue} = setup(t, []);
  adapter.refresh = async () => {
    adapter.actions.push('refresh');
    return [];
  };
  queue.state.run = {phase: 'paused', items: []};
  queue.requestScan();
  queue.requestScan();
  await queue.tick();
  assert.equal(queue.view().scanRequested, true);
  assert.deepEqual(adapter.actions, []);
  queue.state.run = null;
  await queue.tick();
  await queue.tick();
  assert.equal(queue.view().scanRequested, false);
  assert.deepEqual(adapter.actions, ['refresh']);
  assert.equal(queue.state.run, null);
});

test('priority, backup verification and an OS reboot persist across process instances', async (t) => {
  const os = makeItem('os', 'OS');
  const app = makeItem('app', 'MQTT');
  const manual = makeItem('firmware', 'Sensor', '1', '2', 'Manufacturer only');
  const {adapter, queue, path} = setup(t, [os, app, manual]);
  queue.settings({...defaults, restartAfterEach: false});
  assert.equal(await queue.start('Schedule'), 2);
  for (let step = 0; step < 8; step++) await queue.advance();
  assert.equal(queue.state.run.items[1].stage, 'reboot-ready');
  const recovered = new UpdateQueue(adapter, path);
  await recovered.advance();
  const afterReboot = new UpdateQueue(adapter, path);
  await drain(afterReboot);
  assert.equal(afterReboot.state.run, null);
  assert.deepEqual(adapter.actions, [
    ['backup', app.id], ['install', app.id], ['backup', os.id], ['install', os.id], ['restart', os.id],
  ]);
  assert.deepEqual(afterReboot.state.history.map((entry) => entry.outcome), ['done', 'done']);
  assert.equal(afterReboot.state.history[0].item.bootSlot, 'A');
});

test('an ambiguous update submission is verified after restart without a duplicate POST', async (t) => {
  const app = makeItem('app', 'App');
  const {adapter, queue, path} = setup(t, [app]);
  queue.settings({...defaults, restartAfterEach: false});
  adapter.install = async (item) => {
    adapter.actions.push(['install', item.id]);
    adapter.values.get(item.id).version = item.to;
    throw Object.assign(new Error('Connection lost'), {transient: true});
  };
  await queue.start('Run now');
  for (let step = 0; step < 3; step++) await queue.advance();
  assert.equal(queue.state.run.items[0].stage, 'install-submitted');
  const resumed = new UpdateQueue(adapter, path);
  await drain(resumed);
  assert.deepEqual(adapter.actions, [['backup', app.id], ['install', app.id]]);
  assert.equal(resumed.state.history[0].outcome, 'done');
});

test('a failed backup pauses the plan and never starts an install', async (t) => {
  const app = makeItem('app', 'Broker');
  const core = makeItem('core', 'Core');
  const {adapter, queue} = setup(t, [app, core]);
  adapter.verifyBackup = async () => { throw new Error('Backup manifest missing the app'); };
  await queue.start('Schedule');
  await drain(queue);
  assert.equal(queue.state.run.phase, 'paused');
  assert.deepEqual(queue.state.run.items.map((item) => item.status), ['failed', 'queued']);
  assert.match(queue.state.alerts[0].message, /Backup manifest missing/);
  assert.equal(adapter.actions.some(([type]) => type === 'install'), false);
});

test('a backup creation failure blocks installs in every supported category', async (t) => {
  for (const category of Object.keys(categories)) {
    await t.test(category, async (t) => {
      const item = makeItem(category, 'Target');
      const {adapter, queue} = setup(t, [item]);
      adapter.backup = async () => { throw new Error('Backup destination is unavailable'); };
      await queue.start('Run now');
      await drain(queue);
      assert.equal(queue.state.run.phase, 'paused');
      assert.equal(queue.state.history[0].step, 'backup-submitted');
      assert.deepEqual(adapter.actions.map(([action]) => action), ['notification']);
      assert.equal(adapter.values.get(item.id).version, item.from);
    });
  }
});

test('a fresh installation discovers an update during its maintenance window without installing it', async (t) => {
  const {adapter, queue} = setup(t, [makeItem('app', 'Fixture')]);
  t.mock.timers.enable({apis: ['Date'], now: new Date('2026-06-06T11:00:00Z')});
  assert.equal(scheduleSlot(new Date(), queue.state.settings, 'America/Los_Angeles'), '2026-06-06');
  await queue.tick();
  assert.equal(queue.view().items.length, 1);
  assert.equal(queue.state.settings.enabled, false);
  assert.equal(queue.state.settings.shareDiagnostics, false);
  assert.equal(queue.state.run, null);
  assert.deepEqual(adapter.actions, []);
});

test('the default restarts Core after an app and waits for recovery before the next update', async (t) => {
  const app = makeItem('app', 'App');
  const core = makeItem('core', 'Core');
  const {adapter, queue, path} = setup(t, [app, core]);
  let coreReady = false;
  adapter.coreReady = async () => coreReady;
  await queue.start('Run now');
  assert.equal(queue.state.run.restartAfterEach, true);
  for (let step = 0; step < 5; step++) await queue.advance();
  assert.equal(queue.state.run.items[0].stage, 'reboot-submitted');
  const resumed = new UpdateQueue(adapter, path);
  await resumed.advance();
  assert.equal(resumed.state.run.items[0].stage, 'reboot-submitted');
  assert.equal(resumed.state.run.items[1].status, 'queued');
  coreReady = true;
  await drain(resumed);
  assert.deepEqual(adapter.actions, [
    ['backup', app.id], ['install', app.id], ['restart', app.id], ['backup', core.id], ['install', core.id],
  ]);
  assert.equal(resumed.state.history.find((entry) => entry.item.id === app.id).item.restartAcknowledged, true);
});

test('a required Marketplace restart still runs with the default restart policy turned off', async (t) => {
  const marketplace = makeItem('marketplace', 'Card');
  const {adapter, queue, path} = setup(t, [marketplace]);
  queue.settings({...defaults, restartAfterEach: false});
  const install = adapter.install;
  adapter.install = async (item) => {
    await install.call(adapter, item);
    adapter.values.get(item.id).restart = true;
  };
  const restart = adapter.restart;
  adapter.restart = async (item) => {
    await restart.call(adapter, item);
    throw Object.assign(new Error('Connection lost after submitting restart'), {transient: true});
  };
  await queue.start('Run now');
  for (let step = 0; step < 5; step++) await queue.advance();
  const resumed = new UpdateQueue(adapter, path);
  await resumed.advance();
  assert.equal(resumed.state.run.items[0].stage, 'reboot-submitted');
  adapter.coreRestartFinished = async (time) => time > 0;
  await drain(resumed);
  assert.deepEqual(adapter.actions, [['backup', marketplace.id], ['install', marketplace.id], ['restart', marketplace.id]]);
  assert.equal(resumed.state.history[0].outcome, 'done');
});

test('a successful rollback holds the release from the next plan', async (t) => {
  const app = makeItem('app', 'App');
  const {adapter, queue} = setup(t, [app]);
  await queue.start('Run now');
  await drain(queue);
  await queue.rollback(queue.state.history[0].id);
  await drain(queue);
  assert.equal(adapter.values.get(app.id).version, '1');
  assert.equal(queue.state.history[0].operation, 'rollback');
  assert.equal(queue.state.held[app.id], '2');
  assert.equal(await queue.start('Schedule'), 0);
});

test('an update older than the step limit can still be reverted', async (t) => {
  const app = makeItem('app', 'App');
  const {adapter, queue} = setup(t, [app]);
  t.mock.timers.enable({apis: ['Date'], now: new Date('2026-06-06T11:00:00Z')});
  await queue.start('Run now');
  await drain(queue);
  t.mock.timers.tick(60 * 60_000);
  await queue.rollback(queue.state.history[0].id);
  await drain(queue);
  assert.equal(adapter.values.get(app.id).version, '1');
  assert.equal(queue.state.history[0].operation, 'rollback');
  assert.equal(queue.state.history[0].outcome, 'done');
});

test('retry waits for a failed target to be idle and still on the planned version', async (t) => {
  const app = makeItem('app', 'App');
  const {adapter, queue} = setup(t, [app]);
  const install = adapter.install;
  adapter.install = async () => { throw new Error('Install failed'); };
  await queue.start('Run now');
  await drain(queue);
  const current = adapter.values.get(app.id);
  current.inProgress = true;
  await assert.rejects(queue.retry(app.id), /target is busy/);
  current.inProgress = false;
  adapter.install = install;
  await queue.retry(app.id);
  await drain(queue);
  assert.equal(queue.state.history[0].outcome, 'done');
});

test('a cancel requested while a step is failing still ends the run', async (t) => {
  const {adapter, queue} = setup(t, [makeItem('app', 'App')]);
  adapter.install = async () => {
    queue.cancel();
    throw new Error('Install failed');
  };
  await queue.start('Run now');
  for (let step = 0; step < 6; step++) await queue.advance();
  assert.equal(queue.state.run, null);
});

test('a changed release is deferred after backup, before starting an install', async (t) => {
  const app = makeItem('app', 'App');
  const {adapter, queue} = setup(t, [app]);
  await queue.start('Run now');
  await queue.advance();
  adapter.values.get(app.id).latest = '3';
  await drain(queue);
  assert.equal(queue.state.history[0].outcome, 'deferred');
  assert.deepEqual(adapter.actions, [['backup', app.id]]);
});

test('schedule uses the configured calendar day and local time through a DST change', () => {
  const settings = {...defaults, days: [0], time: '01:30', timezone: 'America/Los_Angeles'};
  assert.equal(scheduleSlot(new Date('2026-11-01T08:29:59Z'), settings), null);
  assert.equal(scheduleSlot(new Date('2026-11-01T08:30:00Z'), settings), '2026-11-01');
  assert.equal(scheduleSlot(new Date('2026-11-01T09:30:00Z'), settings), '2026-11-01');
  assert.equal(scheduleSlot(new Date('2026-11-02T08:00:00Z'), settings), null);
});
