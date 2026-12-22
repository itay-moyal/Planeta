import { useState } from 'react';
import { api } from '../api.js';
import { WEATHER_NOTES } from '../weatherNotes.js';

const DAY_MS = 24 * 60 * 60 * 1000;
// Whole calendar days from today (negative = in the past), on the device's clock.
const dayNumber = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
const daysFromToday = (iso) => Math.round(dayNumber(new Date(iso)) - dayNumber(new Date()));

function lastText(lastWateredAt) {
  if (!lastWateredAt) return 'עוד לא נרשמה השקיה';
  const ago = -daysFromToday(lastWateredAt);
  if (ago <= 0) return '✓ הושקה היום';
  return ago === 1 ? 'הושקה לאחרונה: אתמול' : `הושקה לאחרונה: לפני ${ago} ימים`;
}

function nextText(nextDueAt) {
  const days = daysFromToday(nextDueAt);
  if (days > 1) return `ההשקיה הבאה: בעוד ${days} ימים`;
  if (days === 1) return 'ההשקיה הבאה: מחר';
  if (new Date(nextDueAt) > new Date()) return 'ההשקיה הבאה: היום';
  if (days === 0) return 'להשקות היום';
  return days === -1 ? 'באיחור של יום' : `באיחור של ${-days} ימים`;
}

// When a plant was last watered, when it is next due, and the answers. Used by both "My plants" and "Due today".
// Everything shown comes from the server's data, so it is the same after leaving the page and coming back.
export default function WateringActions({ plant, source, onSaved }) {
  const { lastWateredAt, nextDueAt, weatherNote } = plant.watering;
  const [busy, setBusy] = useState(false);
  const [dry, setDry] = useState(false);
  const [error, setError] = useState('');

  const due = Boolean(nextDueAt) && new Date(nextDueAt) <= new Date();
  const wateredToday = Boolean(lastWateredAt) && daysFromToday(lastWateredAt) === 0;

  async function answer(action) {
    setBusy(true);
    setError('');
    try {
      const data = await api(`/api/plants/${plant.id}/water`, { method: 'POST', json: { action, source } });
      if (action === 'dry') setDry(true);
      onSaved(data.plant, action);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="watering">
      <p className="due-note">{lastText(lastWateredAt)}{nextDueAt && ` · ${nextText(nextDueAt)}`}</p>
      {weatherNote && <p className="due-note">{WEATHER_NOTES[weatherNote]}</p>}
      {!wateredToday && (
        <div className="due-answers">
          <button type="button" className="due-answer main" onClick={() => answer('watered')} disabled={busy}>השקיתי</button>
          {/* "Still moist" means "ask me again in 2 days", which only makes sense once the plant is due. */}
          {due && <button type="button" className="due-answer" onClick={() => answer('still_moist')} disabled={busy}>עדיין לח</button>}
          {/* A plant with no interval is never due, so there is nothing for "dry" to change. */}
          {nextDueAt && <button type="button" className="due-answer" onClick={() => answer('dry')} disabled={busy || dry}>יבש</button>}
        </div>
      )}
      {dry && !wateredToday && <p className="due-note">נרשם. הצמח מחכה להשקיה.</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
