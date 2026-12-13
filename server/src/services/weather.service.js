// Open-Meteo: no key, free for non-commercial use, data under CC BY 4.0 (the app credits it in Settings).
// Sources: https://open-meteo.com/en/docs/geocoding-api and https://open-meteo.com/en/docs
// Only a city name (geocoding) and city coordinates (forecast) are ever sent.
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const TIMEOUT_MS = 8000;
const CACHE_MS = 3 * 60 * 60 * 1000;

const cache = new Map(); // forecasts per place, so users in one city cost one call
export const clearWeatherCache = () => cache.clear();

async function getJson(url, fetchFn) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  return res.json();
}

// City name -> { lat, lon, name, country }, or null when no such place exists. Throws when the service fails.
export async function geocodeCity(city, fetchFn = fetch) {
  const params = new URLSearchParams({ name: city, count: '1', language: 'he' });
  const data = await getJson(`${GEOCODE_URL}?${params}`, fetchFn);
  const place = data.results?.[0]; // the field is missing altogether when nothing matches
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return null;
  return { lat: place.latitude, lon: place.longitude, name: place.name, country: place.country ?? '' };
}

// Rain over yesterday and today, and today's highest temperature. null when we cannot tell:
// the reminder then goes out as if there were no weather feature.
export async function getWeather(place, timezone, fetchFn = fetch, now = Date.now()) {
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)},${timezone}`;
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.weather;

  try {
    const params = new URLSearchParams({
      latitude: String(place.lat),
      longitude: String(place.lon),
      daily: 'precipitation_sum,temperature_2m_max',
      timezone,
      past_days: '1',
      forecast_days: '1',
    });
    const { daily } = await getJson(`${FORECAST_URL}?${params}`, fetchFn);
    const rain = daily?.precipitation_sum;
    const maxTempC = daily?.temperature_2m_max?.at(-1);
    if (!Array.isArray(rain) || !rain.every(Number.isFinite) || !Number.isFinite(maxTempC)) return null;
    const weather = { rainMm: rain.reduce((a, b) => a + b, 0), maxTempC };
    cache.set(key, { weather, expires: now + CACHE_MS });
    return weather;
  } catch (err) {
    console.error('Weather lookup failed:', err.message); // no place or user details in the log
    return null;
  }
}
