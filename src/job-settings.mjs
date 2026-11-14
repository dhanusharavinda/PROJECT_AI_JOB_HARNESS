import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const jobDefaults = {
  minimumScore: 4, autoCv: true, autoCover: false, dailyLimit: 5,
  peakStart: '06:00', peakEnd: '10:00', secondStart: '12:00', secondEnd: '14:00',
  peakMinutes: 10, offPeakMinutes: 60, weekdaysOnly: true,
};

const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validateJobSettings(input) {
  const settings = Object.fromEntries(Object.keys(jobDefaults).map(key => [key, input?.[key]]));
  const { minimumScore, autoCv, autoCover, dailyLimit, peakStart, peakEnd, secondStart, secondEnd,
    peakMinutes, offPeakMinutes, weekdaysOnly } = settings;
  if (typeof autoCv !== 'boolean' || typeof autoCover !== 'boolean' || typeof weekdaysOnly !== 'boolean'
    || !Number.isFinite(minimumScore) || minimumScore < 1 || minimumScore > 5
    || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 50
    || !Number.isInteger(peakMinutes) || peakMinutes < 5 || peakMinutes > 60
    || !Number.isInteger(offPeakMinutes) || offPeakMinutes < peakMinutes || offPeakMinutes > 1440
    || ![peakStart, peakEnd].every(value => typeof value === 'string' && time.test(value))
    || peakStart >= peakEnd
    || !((secondStart === '' && secondEnd === '') || ([secondStart, secondEnd].every(value => typeof value === 'string' && time.test(value))
      && secondStart < secondEnd && peakEnd <= secondStart))) return null;
  return settings;
}

export function readJobSettings(dataRoot, minimumScore = 4) {
  let stored;
  try {
    stored = JSON.parse(readFileSync(join(dataRoot, '.harness', 'job-settings.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const settings = validateJobSettings({ ...jobDefaults, minimumScore, ...stored });
  if (!settings) throw new Error('Open Config and save valid job automation settings.');
  return settings;
}

const dublinClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Dublin', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function intervalFor(settings, at) {
  const parts = Object.fromEntries(dublinClock.formatToParts(at).map(({ type, value }) => [type, value]));
  const current = parts.hour + ':' + parts.minute;
  const day = !settings.weekdaysOnly || !['Sat', 'Sun'].includes(parts.weekday);
  return day && ((current >= settings.peakStart && current < settings.peakEnd)
    || (settings.secondStart && current >= settings.secondStart && current < settings.secondEnd))
    ? settings.peakMinutes : settings.offPeakMinutes;
}

export function parseProjectBank(text) {
  if (typeof text !== 'string' || text.length > 25_000) return null;
  const projects = [];
  const names = new Set();
  for (const line of text.split(/\r?\n/).filter(value => value.trim())) {
    const [name, tech, description, url, ...extra] = line.split('|').map(value => value.trim().replaceAll('\u2014', ','));
    if (!name || !tech || !description || name.length > 120 || tech.length > 180 || description.length > 500
      || extra.length || names.has(name.toLowerCase()) || projects.length >= 30) return null;
    if (url) {
      try {
        const link = new URL(url);
        if (link.protocol !== 'https:' || link.username || link.password) return null;
      } catch { return null; }
    }
    names.add(name.toLowerCase());
    projects.push({ name, tech, description, ...(url ? { url } : {}) });
  }
  return projects;
}
