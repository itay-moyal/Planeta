import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';

vi.setConfig({ testTimeout: 60000 }); // the test database is remote
process.env.JWT_SECRET = 'test-secret-not-for-production';
const { app } = await import('../src/app.js');
const { geocodeCity, getWeather, clearWeatherCache } = await import('../src/services/weather.service.js');
const { isRainExposed, RAIN_MM, HOT_C } = await import('../src/services/watering.service.js');
const { validatePlacement } = await import('../src/services/plant.service.js');
const { runReminders } = await import('../src/services/scheduler.service.js');
const { User } = await import('../src/models/user.model.js');
const { Plant } = await import('../src/models/plant.model.js');
const { Reminder } = await import('../src/models/reminder.model.js');
const { WateringLog } = await import('../src/models/wateringLog.model.js');

const TEST_URI = process.env.MONGODB_TEST_URI;
const dbTestsEnabled = Boolean(TEST_URI) && /test/i.test(new URL(TEST_URI).pathname);

const HAIFA = { lat: 32.81, lon: 34.99, name: 'חיפה', country: 'ישראל' };
const reply = (body, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }));
const forecast = (rain, temps = [20, 20]) => ({ daily: { precipitation_sum: rain, temperature_2m_max: temps } });

describe('geocodeCity', () => {
  it('sends only the city name and returns the coordinates', async () => {
    const fetchFn = reply({ results: [{ latitude: 32.81, longitude: 34.99, name: 'חיפה', country: 'ישראל' }] });
    expect(await geocodeCity('חיפה', fetchFn)).toEqual(HAIFA);
    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://geocoding-api.open-meteo.com/v1/search');
    expect(Object.fromEntries(url.searchParams)).toEqual({ name: 'חיפה', count: '1', language: 'he' });
  });
  it('returns null for an unknown city (no results field)', async () => {
    expect(await geocodeCity('qqqq', reply({ generationtime_ms: 1 }))).toBeNull();
  });
  it('throws when the service fails', async () => {
    await expect(geocodeCity('Haifa', reply({}, false))).rejects.toThrow();
  });
});

describe('getWeather', () => {
  beforeEach(clearWeatherCache);

  it('adds yesterday and today rain, and reads today maximum', async () => {
    const fetchFn = reply(forecast([3, 4.5], [30, 33]));
    expect(await getWeather(HAIFA, 'Asia/Jerusalem', fetchFn)).toEqual({ rainMm: 7.5, maxTempC: 33 });
    const params = new URL(fetchFn.mock.calls[0][0]).searchParams;
    expect(params.get('daily')).toBe('precipitation_sum,temperature_2m_max');
    expect([params.get('past_days'), params.get('forecast_days'), params.get('timezone')]).toEqual(['1', '1', 'Asia/Jerusalem']);
  });
  it('asks once per place within 3 hours, then again', async () => {
    const fetchFn = reply(forecast([0, 0]));
    await getWeather(HAIFA, 'Asia/Jerusalem', fetchFn, 0);
    await getWeather(HAIFA, 'Asia/Jerusalem', fetchFn, 60_000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await getWeather(HAIFA, 'Asia/Jerusalem', fetchFn, 4 * 3600_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['the service fails', reply({}, false)],
    ['the network is down', vi.fn(async () => { throw new Error('offline'); })],
    ['a value is missing', reply(forecast([null, 1]))],
    ['the shape is wrong', reply({})],
  ])('returns null when %s', async (_label, fetchFn) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getWeather(HAIFA, 'Asia/Jerusalem', fetchFn)).toBeNull();
    console.error.mockRestore();
  });
});

describe('rain exposure', () => {
  it.each([
    [{ location: 'garden' }, true],
    [{ location: 'garden', rainExposed: false }, false],
    [{ location: 'balcony' }, false],
    [{ location: 'balcony', rainExposed: true }, true],
    [{ location: 'indoor' }, false],
  ])('%j -> %s', (placement, expected) => expect(isRainExposed({ placement })).toBe(expected));

  it('is stored for outdoor plants only, as a boolean', () => {
    expect(validatePlacement({ location: 'balcony', rainExposed: true })).toEqual({ location: 'balcony', rainExposed: true });
    expect(validatePlacement({ location: 'garden', rainExposed: false })).toEqual({ location: 'garden', rainExposed: false });
    expect(() => validatePlacement({ location: 'indoor', rainExposed: false })).toThrow();
    expect(() => validatePlacement({ location: 'garden', rainExposed: 'yes' })).toThrow();
  });
});

describe.skipIf(!dbTestsEnabled)('weather with a test database', () => {
  const channel = { name: 'fake', send: vi.fn(async () => {}) };
  const channelFor = () => channel;
  const NOW = new Date('2026-01-15T07:00:00Z'); // 09:00 in Jerusalem
  const DAY = 86400000;
  const rainy = async () => ({ rainMm: RAIN_MM, maxTempC: 18 });
  const hot = async () => ({ rainMm: 0, maxTempC: HOT_C });
  let counter = 0;

  const mkUser = (extra = {}) => User.create({ email: `w${(counter += 1)}@example.com`, passwordHash: 'x', weatherPlace: HAIFA, ...extra });
  const mkPlant = (userId, name, placement, dueInDays, watering = {}) => Plant.create({
    userId, name, species: { scientificName: 'Foo bar' }, identificationSource: 'manual', placement,
    watering: { intervalDays: 7, intervalSource: 'user', nextDueAt: new Date(NOW.getTime() + dueInDays * DAY), ...watering },
  });
  const garden = { location: 'garden' };
  const get = (p) => Plant.findById(p._id);

  beforeAll(async () => {
    await mongoose.connect(TEST_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all([User, Plant, Reminder].map((m) => m.syncIndexes()));
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    channel.send.mockClear();
    await Promise.all([User, Plant, Reminder, WateringLog].map((m) => m.deleteMany({})));
  });

  it('rain postpones a rain-exposed plant by 2 days and logs it, and leaves the others due', async () => {
    const u = await mkUser();
    const wet = await mkPlant(u._id, 'בגינה', garden, -0.1);
    await mkPlant(u._id, 'בסלון', { location: 'indoor' }, -0.1);
    await mkPlant(u._id, 'מרפסת מקורה', { location: 'balcony' }, -0.1);

    await runReminders({ now: NOW, channelFor, weatherFor: rainy });

    const after = await get(wet);
    expect(after.watering.nextDueAt).toEqual(new Date(NOW.getTime() + 2 * DAY));
    expect(after.watering.weatherNote.kind).toBe('rain');
    expect(await WateringLog.find({ plantId: wet._id }, 'action source -_id').lean()).toEqual([{ action: 'skipped_rain', source: 'weather' }]);
    expect(channel.send.mock.calls[0][1].body).toBe('הגיע הזמן להשקות 2 צמחים: בסלון, מרפסת מקורה');
  });

  it('sends nothing when rain covered everything', async () => {
    const u = await mkUser();
    await mkPlant(u._id, 'בגינה', garden, -0.1);
    const out = await runReminders({ now: NOW, channelFor, weatherFor: rainy });
    expect(out[u._id.toString()]).toBe('nothing_due');
    expect(channel.send).not.toHaveBeenCalled();
  });

  it('heat pulls forward an outdoor plant due tomorrow, but not an indoor one or one watered today', async () => {
    const u = await mkUser();
    const tomorrow = await mkPlant(u._id, 'בגינה', garden, 0.9);
    const indoor = await mkPlant(u._id, 'בסלון', { location: 'indoor' }, 0.9);
    const fresh = await mkPlant(u._id, 'הושקה היום', garden, 0.9, { lastWateredAt: new Date(NOW.getTime() - 3600_000) });

    await runReminders({ now: NOW, channelFor, weatherFor: hot });

    expect((await get(tomorrow)).watering.nextDueAt).toEqual(NOW);
    expect((await get(tomorrow)).watering.weatherNote.kind).toBe('heat');
    expect((await get(indoor)).watering.nextDueAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect((await get(fresh)).watering.nextDueAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect(channel.send.mock.calls[0][1].body).toBe('הגיע הזמן להשקות: בגינה');
  });

  it('reminds as usual when the weather is unknown, and does not ask for it without an outdoor plant or a city', async () => {
    const weatherFor = vi.fn(async () => null);
    const withPlace = await mkUser();
    await mkPlant(withPlace._id, 'בגינה', garden, -0.1);
    const indoorOnly = await mkUser();
    await mkPlant(indoorOnly._id, 'בסלון', { location: 'indoor' }, -0.1);
    const noPlace = await mkUser({ weatherPlace: null });
    await mkPlant(noPlace._id, 'בגינה', garden, -0.1);

    await runReminders({ now: NOW, channelFor, weatherFor });

    expect(weatherFor).toHaveBeenCalledTimes(1);
    expect(channel.send).toHaveBeenCalledTimes(3);
  });

  it('does not change the schedule after today\'s reminder went out', async () => {
    const u = await mkUser();
    await mkPlant(u._id, 'בסלון', { location: 'indoor' }, -0.1);
    const later = await mkPlant(u._id, 'בגינה', garden, 0.9);
    await runReminders({ now: NOW, channelFor, weatherFor: async () => null });
    await runReminders({ now: new Date(NOW.getTime() + 3600_000), channelFor, weatherFor: hot });
    expect((await get(later)).watering.weatherNote).toBeNull();
  });

  it('looks the city up on save, only for the logged-in user, and an answer clears the weather note', async () => {
    vi.stubGlobal('fetch', reply({ results: [{ latitude: 32.81, longitude: 34.99, name: 'חיפה', country: 'ישראל' }] }));
    const A = request.agent(app);
    const B = request.agent(app);
    const idA = (await A.post('/api/auth/signup').send({ email: 'wa@example.com', password: 'password123' }).expect(201)).body.user.id;
    const idB = (await B.post('/api/auth/signup').send({ email: 'wb@example.com', password: 'password123' }).expect(201)).body.user.id;

    const res = await A.patch('/api/me').send({ city: 'חיפה', userId: idB, weatherPlace: { lat: 1, lon: 2 } }).expect(200);
    expect(res.body.user.weatherPlace).toBe('חיפה, ישראל');
    expect((await B.get('/api/auth/me')).body.user.weatherPlace).toBeNull();
    expect((await User.findById(idA)).weatherPlace.lat).toBe(32.81); // never the client's value

    const plant = await mkPlant(idA, 'בגינה', garden, 2, { weatherNote: { kind: 'rain', at: NOW } });
    await B.post(`/api/plants/${plant._id}/water`).send({ action: 'watered' }).expect(404);
    expect((await get(plant)).watering.weatherNote.kind).toBe('rain');
    const answered = await A.post(`/api/plants/${plant._id}/water`).send({ action: 'watered' }).expect(200);
    expect(answered.body.plant.watering.weatherNote).toBeNull();

    vi.stubGlobal('fetch', reply({}, false)); // service down: the settings are still saved
    const down = await A.patch('/api/me').send({ city: 'אילת' }).expect(200);
    expect(down.body.user).toMatchObject({ city: 'אילת', weatherPlace: null });
  });
});
