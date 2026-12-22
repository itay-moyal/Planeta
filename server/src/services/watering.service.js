import { AppError } from '../errors.js';
import { Plant } from '../models/plant.model.js';
import { WateringLog } from '../models/wateringLog.model.js';
import { findOwnPlant } from './plant.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const SNOOZE_DAYS = 2; // "still moist" pushes the next reminder this far
export const MAX_INTERVAL_DAYS = 365;
const ACTIONS = ['watered', 'still_moist', 'dry'];
const SOURCES = ['user', 'reminder_reply'];

const bad = () => new AppError('INVALID_INPUT');

// The interval Perenual's data supports: the middle of its "days between waterings" range. No range, no interval:
// we never turn a vague category such as "Average" into a number of days.
export function suggestInterval(careData) {
  const d = careData?.wateringDays;
  if (!d || !Number.isFinite(d.min) || !Number.isFinite(d.max)) return null;
  const days = Math.round((d.min + d.max) / 2);
  return days >= 1 && days <= MAX_INTERVAL_DAYS ? days : null;
}

// Counting starts now: a plant added today is not "due" today just because we never saw it watered.
const dueFrom = (plant, intervalDays, now) => new Date((plant.watering?.lastWateredAt ?? now).getTime() + intervalDays * DAY_MS);

// Fills the interval from care data. Never replaces an interval the user chose themselves.
export async function applyCareInterval(plant, careData, now = new Date()) {
  const days = suggestInterval(careData);
  if (days === null || plant.watering?.intervalSource === 'user') return;
  if (plant.watering?.intervalDays === days && plant.watering?.nextDueAt) return;
  await Plant.updateOne({ _id: plant._id, userId: plant.userId, 'watering.intervalSource': { $ne: 'user' } }, {
    $set: { 'watering.intervalDays': days, 'watering.intervalSource': 'care_data', 'watering.intervalChangedAt': now, 'watering.nextDueAt': dueFrom(plant, days, now) },
  });
}

// The user sets (or changes) the interval by hand.
export async function setUserInterval(userId, plantId, intervalDays, now = new Date()) {
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > MAX_INTERVAL_DAYS) throw bad();
  const plant = await findOwnPlant(userId, plantId);
  await Plant.updateOne({ _id: plant._id, userId }, {
    $set: { 'watering.intervalDays': intervalDays, 'watering.intervalSource': 'user', 'watering.intervalChangedAt': now, 'watering.nextDueAt': dueFrom(plant, intervalDays, now), 'watering.weatherNote': null },
  });
  return findOwnPlant(userId, plantId);
}

// Records an answer and moves the schedule:
//  watered     -> last watered now, next reminder one interval from now
//  still_moist -> snooze the next reminder by SNOOZE_DAYS
//  dry         -> due now (if it was not already); stays due until the user says it was watered
export async function recordAnswer(userId, plantId, input, now = new Date()) {
  if (!input || !ACTIONS.includes(input.action)) throw bad();
  const source = input.source ?? 'user';
  if (!SOURCES.includes(source)) throw bad();

  const plant = await findOwnPlant(userId, plantId);
  const interval = plant.watering?.intervalDays ?? null;
  const set = {};
  if (input.action === 'watered') {
    set['watering.lastWateredAt'] = now;
    if (interval) set['watering.nextDueAt'] = new Date(now.getTime() + interval * DAY_MS);
  } else if (input.action === 'still_moist' && plant.watering?.nextDueAt) {
    set['watering.nextDueAt'] = new Date(now.getTime() + SNOOZE_DAYS * DAY_MS);
  } else if (input.action === 'dry' && plant.watering?.nextDueAt > now) {
    set['watering.nextDueAt'] = now;
  }
  // The user's answer replaces the weather's change ("dry" on an already due plant changes nothing).
  if (input.action !== 'dry' || set['watering.nextDueAt']) set['watering.weatherNote'] = null;
  await WateringLog.create({ userId, plantId: plant._id, at: now, action: input.action, source });
  if (Object.keys(set).length) await Plant.updateOne({ _id: plant._id, userId }, { $set: set });
  return findOwnPlant(userId, plantId);
}

// Weather rules (fixed rules, not learning). The thresholds are first guesses, to be tuned on real use.
export const RAIN_MM = 5; // yesterday + today
export const HOT_C = 32; // today's maximum
export const RAIN_DELAY_DAYS = 2;

export const isOutdoor = (plant) => plant.placement.location !== 'indoor';
// A garden is under the open sky; a balcony is often covered, so it counts only if the user said so.
export const isRainExposed = (plant) => isOutdoor(plant) && (plant.placement.rainExposed ?? plant.placement.location === 'garden');

async function reschedule(plant, nextDueAt, kind, now) {
  await Plant.updateOne({ _id: plant._id, userId: plant.userId }, { $set: { 'watering.nextDueAt': nextDueAt, 'watering.weatherNote': { kind, at: now } } });
}

// Takes the plants due within a day and returns those to remind about now:
//  rain -> a due, rain-exposed plant is postponed
//  heat -> an outdoor plant due within a day is pulled forward to now (unless it was watered today)
export async function applyWeather(plants, weather, { now, wateredToday }) {
  const due = [];
  for (const plant of plants) {
    const isDue = plant.watering.nextDueAt <= now;
    const rained = Boolean(weather) && weather.rainMm >= RAIN_MM && isRainExposed(plant);
    if (isDue && rained) {
      await reschedule(plant, new Date(now.getTime() + RAIN_DELAY_DAYS * DAY_MS), 'rain', now);
      await WateringLog.create({ userId: plant.userId, plantId: plant._id, at: now, action: 'skipped_rain', source: 'weather' });
    } else if (isDue) {
      due.push(plant);
    } else if (weather && weather.maxTempC >= HOT_C && isOutdoor(plant) && !rained && !wateredToday(plant.watering.lastWateredAt)) {
      await reschedule(plant, now, 'heat', now);
      due.push(plant);
    }
  }
  return due;
}

// The user's plants whose reminder date has come.
export async function listDue(userId, now = new Date()) {
  return Plant.find({ userId, 'watering.nextDueAt': { $ne: null, $lte: now } }).sort({ 'watering.nextDueAt': 1 });
}

// Interval suggestion: a fixed, explainable rule (a moving average), not machine learning.
export const CYCLES = 3;

// What one cycle (watering to watering) says about the interval, in days.
function cycleDays(cycle, interval) {
  const daysAfterStart = (at) => Math.round((at - cycle.start) / DAY_MS);
  const length = daysAfterStart(cycle.end);
  if (cycle.dryAt && daysAfterStart(cycle.dryAt) < interval) return daysAfterStart(cycle.dryAt); // dried sooner
  if (cycle.stillMoist) return length; // lasted longer
  return Math.min(length, interval); // watered early: sooner. On time or late: no evidence for a change.
}

// logs: one plant's rows, oldest first. Returns a number of days that differs from the current one, or null.
// Only cycles that started after the interval last changed count, so old answers are not counted twice.
export function learnedInterval(logs, interval, changedAt = null) {
  if (!interval) return null;
  const cycles = [];
  let open = null;
  for (const log of logs) {
    if (log.action === 'watered') {
      if (open && Math.round((log.at - open.start) / DAY_MS) >= 1 && !open.rained && !(changedAt && open.start < changedAt)) {
        cycles.push({ ...open, end: log.at });
      }
      open = { start: log.at, dryAt: null, stillMoist: false, rained: false }; // a second tap the same day just restarts
    } else if (open) {
      if (log.action === 'dry') open.dryAt ??= log.at;
      if (log.action === 'still_moist') open.stillMoist = true;
      if (log.action === 'skipped_rain') open.rained = true;
    }
  }
  if (cycles.length < CYCLES) return null;
  const average = Math.round(cycles.slice(-CYCLES).reduce((sum, c) => sum + cycleDays(c, interval), 0) / CYCLES);
  const days = Math.min(Math.max(average, 1), MAX_INTERVAL_DAYS);
  return days === interval ? null : days;
}

// Map of plant id -> suggestion for these plants. The logs are filtered by the owner too.
export async function suggestionsFor(userId, plants) {
  const logs = await WateringLog.find({ userId, plantId: { $in: plants.map((p) => p._id) } }, 'plantId at action').sort({ at: 1 }).lean();
  const byPlant = new Map();
  for (const log of logs) {
    const key = log.plantId.toString();
    if (!byPlant.has(key)) byPlant.set(key, []);
    byPlant.get(key).push(log);
  }
  return new Map(plants.map((p) => [p._id.toString(), learnedInterval(byPlant.get(p._id.toString()) ?? [], p.watering?.intervalDays, p.watering?.intervalChangedAt)]));
}
