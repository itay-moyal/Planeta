import { AppError } from '../errors.js';
import { User } from '../models/user.model.js';
import { geocodeCity } from './weather.service.js';

// channelAddress is NOT editable here: it is set only by the Telegram linking flow (phase 4).
const CHANNELS = ['push', 'telegram', 'whatsapp', 'email', 'none']; // 'none' = the user wants no reminders

export function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return typeof tz === 'string' && tz.length > 0;
  } catch {
    return false;
  }
}

// "HH:MM", 24-hour clock, as sent by <input type="time">.
export const DEFAULT_REMINDER_TIME = '09:00';
export function isValidReminderTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function validateSettings(input) {
  const update = {};
  if (input.city !== undefined) {
    if (typeof input.city !== 'string' || input.city.trim().length > 60) throw new AppError('INVALID_INPUT');
    update.city = input.city.trim();
  }
  if (input.timezone !== undefined) {
    if (!isValidTimezone(input.timezone)) throw new AppError('INVALID_INPUT');
    update.timezone = input.timezone;
  }
  if (input.reminderTime !== undefined) {
    if (!isValidReminderTime(input.reminderTime)) throw new AppError('INVALID_INPUT');
    update.reminderTime = input.reminderTime;
  }
  if (input.notificationChannel !== undefined) {
    if (!CHANNELS.includes(input.notificationChannel)) throw new AppError('INVALID_INPUT');
    update.notificationChannel = input.notificationChannel;
  }
  return update; // only whitelisted fields can ever reach the database
}

// Weather is a bonus: if the city is unknown or the service is down, the settings are still saved.
async function findPlace(city) {
  if (!city) return null;
  try {
    return await geocodeCity(city);
  } catch {
    return null;
  }
}

// userId always comes from the authenticated cookie (req.userId), never from the body.
export async function updateSettings(userId, input) {
  const update = validateSettings(input);
  if (update.city !== undefined) {
    const current = await User.findById(userId, 'city weatherPlace');
    if (!current) throw new AppError('UNAUTHORIZED');
    // Look the city up when it changes, or again if an earlier lookup did not succeed.
    if (update.city !== current.city || !current.weatherPlace) update.weatherPlace = await findPlace(update.city);
  }
  const user = await User.findByIdAndUpdate(userId, update, { returnDocument: 'after' });
  if (!user) throw new AppError('UNAUTHORIZED');
  return user;
}
