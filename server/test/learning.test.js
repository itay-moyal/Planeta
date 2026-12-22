import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';

vi.setConfig({ testTimeout: 60000 }); // the test database is remote
process.env.JWT_SECRET = 'test-secret-not-for-production';
const { app } = await import('../src/app.js');
const { learnedInterval } = await import('../src/services/watering.service.js');

const TEST_URI = process.env.MONGODB_TEST_URI;
const dbTestsEnabled = Boolean(TEST_URI) && /test/i.test(new URL(TEST_URI).pathname);
const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);
const log = (day, action = 'watered') => ({ at: new Date(START + day * DAY), action });
const watered = (...days) => days.map((d) => log(d));

describe('learnedInterval (interval 7)', () => {
  it('needs 3 full cycles', () => {
    expect(learnedInterval(watered(0, 4, 8), 7)).toBeNull();
    expect(learnedInterval(watered(0, 4, 8, 12), 7)).toBe(4);
  });
  it('shortens when watered or found dry before the due date', () => {
    expect(learnedInterval([log(0), log(5, 'dry'), log(7), log(12), log(17)], 7)).toBe(5);
  });
  it('lengthens only when the soil was still moist', () => {
    const moist = [log(0), log(7, 'still_moist'), log(9), log(16, 'still_moist'), log(18), log(25)];
    expect(learnedInterval(moist, 7)).toBe(8); // 9, 9, 7
  });
  it('does not lengthen for watering late with no answer', () => {
    expect(learnedInterval(watered(0, 12, 24, 36), 7)).toBeNull();
  });
  it('uses only the newest 3 cycles', () => {
    expect(learnedInterval(watered(0, 2, 9, 16, 23), 7)).toBeNull();
  });
  it('ignores a second tap on the same day', () => {
    expect(learnedInterval(watered(0, 0.1, 4, 4.01, 8), 7)).toBeNull(); // only 2 cycles
  });
  it('ignores a cycle that rain postponed', () => {
    expect(learnedInterval([log(0), log(2, 'skipped_rain'), log(4), log(8), log(12)], 7)).toBeNull();
  });
  it('ignores cycles that started before the interval changed', () => {
    expect(learnedInterval(watered(0, 4, 8, 12), 7, new Date(START + 3 * DAY))).toBeNull();
  });
  it('suggests nothing without an interval', () => {
    expect(learnedInterval(watered(0, 4, 8, 12), null)).toBeNull();
  });
});

describe.skipIf(!dbTestsEnabled)('suggestions with a test database', () => {
  let A;
  let B;
  let id;
  const list = async (agent) => (await agent.get('/api/plants').expect(200)).body.plants;

  beforeAll(async () => {
    await mongoose.connect(TEST_URI);
    await mongoose.connection.dropDatabase();
    await mongoose.model('User').syncIndexes();
    A = request.agent(app);
    B = request.agent(app);
    const userA = (await A.post('/api/auth/signup').send({ email: 'la@example.com', password: 'password123' }).expect(201)).body.user.id;
    await B.post('/api/auth/signup').send({ email: 'lb@example.com', password: 'password123' }).expect(201);
    const body = { name: 'Mint', species: { scientificName: 'Mentha', commonNames: [] }, identificationSource: 'manual', placement: { location: 'indoor' } };
    id = (await A.post('/api/plants').send(body).expect(201)).body.plant.id;
    await A.put(`/api/plants/${id}/interval`).send({ intervalDays: 7 }).expect(200);
    await mongoose.model('Plant').updateOne({ _id: id }, { 'watering.intervalChangedAt': new Date(Date.now() - 30 * DAY) });
    await mongoose.model('WateringLog').insertMany([16, 12, 8, 4].map((ago) => ({ userId: userA, plantId: id, action: 'watered', at: new Date(Date.now() - ago * DAY) })));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('"dry" before the date makes the plant due now, for its owner only', async () => {
    const nextDue = async () => Date.parse((await list(A))[0].watering.nextDueAt);
    await mongoose.model('Plant').updateOne({ _id: id }, { 'watering.nextDueAt': new Date(Date.now() + 5 * DAY) });
    await B.post(`/api/plants/${id}/water`).send({ action: 'dry' }).expect(404);
    expect(await nextDue()).toBeGreaterThan(Date.now() + 4 * DAY);
    await A.post(`/api/plants/${id}/water`).send({ action: 'dry' }).expect(200);
    expect(await nextDue()).toBeLessThanOrEqual(Date.now());
    await mongoose.model('WateringLog').deleteMany({ action: 'dry' });
  });

  it('shows the owner a suggestion, shows another user nothing, and drops it once accepted', async () => {
    expect((await list(A))[0].suggestedIntervalDays).toBe(4);
    expect(await list(B)).toEqual([]);
    await B.put(`/api/plants/${id}/interval`).send({ intervalDays: 4 }).expect(404);
    expect((await list(A))[0].watering.intervalDays).toBe(7); // never changed by itself

    await A.put(`/api/plants/${id}/interval`).send({ intervalDays: 4 }).expect(200);
    expect((await list(A))[0].suggestedIntervalDays).toBeNull();
  });
});
