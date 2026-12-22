import { useState } from 'react';
import { api } from '../api.js';
import { WEATHER_NOTES } from '../weatherNotes.js';

const MAX_DAYS = 365; // same limit as the server

// Shows how often a plant is watered and lets the user set it. A plant with no interval never gets a reminder.
export default function IntervalEditor({ plant, onSaved }) {
  const interval = plant.watering.intervalDays;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(interval ? String(interval) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [watered, setWatered] = useState(false);
  const suggested = plant.suggestedIntervalDays;

  // Sends one change to the server and hands the updated plant back to the list.
  async function send(path, method, json, after) {
    setError('');
    setBusy(true);
    try {
      const data = await api(`/api/plants/${plant.id}/${path}`, { method, json });
      onSaved(data.plant);
      after();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const saveInterval = (days) => send('interval', 'PUT', { intervalDays: days }, () => {
    setValue(String(days));
    setEditing(false);
  });
  const markWatered = () => send('water', 'POST', { action: 'watered' }, () => setWatered(true));

  function onSubmit(e) {
    e.preventDefault(); // the form has noValidate, so the browser's own (non-Hebrew) messages never appear
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      setError(`הזינו מספר שלם בין 1 ל-${MAX_DAYS}.`);
      return;
    }
    saveInterval(days);
  }

  const source = plant.watering.intervalSource === 'user' ? 'הוגדר על ידך' : 'מנתוני הצמח';

  return (
    <div className="interval">
      {plant.watering.weatherNote && <p>{WEATHER_NOTES[plant.watering.weatherNote]}</p>}
      {!interval && !editing && <p>לא הוגדר מרווח השקיה, ולכן אין תזכורות לצמח הזה.</p>}
      {interval && !editing && (
        <p>
          מושקה כל {interval} ימים ({source}){' '}
          <button type="button" className="link-button" onClick={() => setEditing(true)}>שינוי</button>
        </p>
      )}
      {interval && !editing && (
        <button type="button" className="primary small" onClick={markWatered} disabled={busy || watered}>{watered ? 'נרשם ✓' : 'השקיתי'}</button>
      )}
      {suggested && !editing && (
        <p>
          לפי התשובות שלך, כדאי להשקות כל {suggested} ימים{' '}
          <button type="button" className="link-button" onClick={() => saveInterval(suggested)} disabled={busy}>עדכון</button>
        </p>
      )}
      {(editing || !interval) && (
        <form onSubmit={onSubmit} noValidate>
          <label>
            כל כמה ימים להשקות?
            <input type="number" min="1" max={MAX_DAYS} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} dir="ltr" />
          </label>
          <button type="submit" className="primary small" disabled={busy}>{busy ? 'שומר...' : 'שמירה'}</button>
          {interval && <button type="button" className="link-button" onClick={() => setEditing(false)}>ביטול</button>}
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
