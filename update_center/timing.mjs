const dayMs = 86_400_000;
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const validTime = (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function normalizeItemRules(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const rules = {};
  for (const [key, rule] of Object.entries(input)) {
    if (!/^(app|integration|marketplace):[a-z0-9_.:-]{1,190}$/i.test(key)
      || !rule || !['once', 'repeat'].includes(rule.scope) || typeof rule.name !== 'string'
      || !rule.name.trim() || rule.name.length > 200) return null;
    const {name, scope, mode} = rule;
    if (mode === 'countdown' && Number.isInteger(rule.days) && rule.days >= 1 && rule.days <= 90) {
      rules[key] = {name, scope, mode, days: rule.days};
    } else if (mode === 'schedule' && (rule.day === null
      || (Number.isInteger(rule.day) && rule.day >= 0 && rule.day <= 6)) && validTime(rule.time)) {
      rules[key] = {name, scope, mode, day: rule.day, time: rule.time};
    } else return null;
  }
  return rules;
}

function localClock(now, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(now);
  return Object.fromEntries(parts.map(({type, value}) => [type, value]));
}

export function scheduleSlot(now, settings, detectedTimezone) {
  const {year, month, day, hour, minute, weekday} = localClock(now, settings.timezone || detectedTimezone);
  if ((settings.days === null || settings.days.includes(weekdays.indexOf(weekday)))
    && `${hour}:${minute}` >= settings.time) return `${year}-${month}-${day}`;
  return null;
}

export function itemTiming(item, rule, observed, previous, now, timezone) {
  if (rule.mode === 'countdown') {
    const firstSeen = observed?.version === item.to ? observed.firstSeen : null;
    const readyAt = firstSeen === null ? null : firstSeen + rule.days * dayMs;
    const attempted = previous?.mode === 'countdown' && previous.slot === item.to;
    return {mode: rule.mode, firstSeen, readyAt, attempted,
      slot: !attempted && readyAt !== null && now.getTime() >= readyAt ? item.to : null};
  }
  const window = scheduleSlot(now, {days: rule.day === null ? null : [rule.day], time: rule.time}, timezone);
  const attempted = Boolean(window && previous?.mode === 'schedule' && window === previous.slot);
  return {mode: rule.mode, attempted, slot: attempted ? null : window};
}
