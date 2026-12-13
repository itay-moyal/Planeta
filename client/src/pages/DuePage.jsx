import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { WEATHER_NOTES } from '../weatherNotes.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function overdueText(nextDueAt) {
  const days = Math.floor((Date.now() - new Date(nextDueAt).getTime()) / DAY_MS);
  if (days < 1) return 'להשקות היום';
  return days === 1 ? 'באיחור של יום' : `באיחור של ${days} ימים`;
}

// The screen a reminder opens: the plants whose watering date has come, with the three possible answers.
export default function DuePage() {
  const [plants, setPlants] = useState(null); // null = still loading
  const [dryIds, setDryIds] = useState([]); // plants answered "dry" (they stay in the list)
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  const { key } = useLocation(); // changes on every navigation here, also a notification tap while already on this screen

  useEffect(() => {
    setError('');
    setDryIds([]);
    api('/api/plants/due')
      .then((data) => setPlants(data.plants))
      .catch((err) => {
        setError(err.message);
        setPlants([]);
      });
  }, [key]);

  async function answer(plant, action) {
    setBusyId(plant.id);
    setError('');
    try {
      await api(`/api/plants/${plant.id}/water`, { method: 'POST', json: { action, source: 'reminder_reply' } });
      // watered and still_moist move the next date forward, so the plant leaves the list. "dry" only logs.
      if (action === 'dry') setDryIds((ids) => [...ids, plant.id]);
      else setPlants((list) => list.filter((p) => p.id !== plant.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  if (plants === null) return <main><p>טוען...</p></main>;

  return (
    <main>
      <h1>להשקות היום</h1>
      {error && <p className="error">{error}</p>}
      {plants.length === 0 && !error && <p>אין צמחים להשקות היום 🎉</p>}
      <ul className="plants">
        {plants.map((plant) => {
          const isDry = dryIds.includes(plant.id);
          const busy = busyId === plant.id;
          return (
            <li key={plant.id}>
              <div className="plant-row">
                {plant.referenceImageUrl ? <img src={plant.referenceImageUrl} alt="" /> : <div className="thumb">🌿</div>}
                <div>
                  <strong>{plant.name}</strong>
                  <div className="sci">{plant.species.scientificName}</div>
                  <div className="due-note">{overdueText(plant.watering.nextDueAt)}</div>
                  {plant.watering.weatherNote && <div className="due-note">{WEATHER_NOTES[plant.watering.weatherNote]}</div>}
                </div>
              </div>
              <div className="due-answers">
                <button type="button" className="due-answer main" onClick={() => answer(plant, 'watered')} disabled={busy}>כבר השקיתי</button>
                <button type="button" className="due-answer" onClick={() => answer(plant, 'still_moist')} disabled={busy}>עדיין לח</button>
                <button type="button" className="due-answer" onClick={() => answer(plant, 'dry')} disabled={busy || isDry}>יבש</button>
              </div>
              {isDry && <p className="due-note">נרשם. הצמח יישאר ברשימה עד שתסמנו שהשקיתם.</p>}
            </li>
          );
        })}
      </ul>
      <p><Link to="/plants">לכל הצמחים</Link></p>
    </main>
  );
}
