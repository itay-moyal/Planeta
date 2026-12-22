import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import WateringActions from '../components/WateringActions.jsx';

// The screen a reminder opens: the plants whose watering date has come, with the possible answers.
export default function DuePage() {
  const [plants, setPlants] = useState(null); // null = still loading
  const [error, setError] = useState('');

  const { key } = useLocation(); // changes on every navigation here, also a notification tap while already on this screen

  useEffect(() => {
    setError('');
    api('/api/plants/due')
      .then((data) => setPlants(data.plants))
      .catch((err) => {
        setError(err.message);
        setPlants([]);
      });
  }, [key]);

  // watered and still_moist move the next date forward, so the plant leaves the list. "dry" keeps it here.
  function onSaved(saved, action) {
    if (action !== 'dry') setPlants((list) => list.filter((p) => p.id !== saved.id));
  }

  if (plants === null) return <main><p>טוען...</p></main>;

  return (
    <main>
      <h1>להשקות היום</h1>
      {error && <p className="error">{error}</p>}
      {plants.length === 0 && !error && <p>אין צמחים להשקות היום 🎉</p>}
      <ul className="plants">
        {plants.map((plant) => (
          <li key={plant.id}>
            <div className="plant-row">
              {plant.referenceImageUrl ? <img src={plant.referenceImageUrl} alt="" /> : <div className="thumb">🌿</div>}
              <div>
                <strong>{plant.name}</strong>
                <div className="sci">{plant.species.scientificName}</div>
              </div>
            </div>
            <WateringActions key={key} plant={plant} source="reminder_reply" onSaved={onSaved} />
          </li>
        ))}
      </ul>
      <p><Link to="/plants">לכל הצמחים</Link></p>
    </main>
  );
}
