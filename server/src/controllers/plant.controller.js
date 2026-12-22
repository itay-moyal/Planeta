import { createPlant, deletePlant, listPlants, toPublicPlant, updatePlant } from '../services/plant.service.js';
import { generateCare, getCare } from '../services/care.service.js';
import { listDue, recordAnswer, setUserInterval, suggestionsFor } from '../services/watering.service.js';

// The public plant plus the interval its watering history suggests (null when there is nothing to suggest).
async function withSuggestions(userId, plants) {
  const suggestions = await suggestionsFor(userId, plants);
  return plants.map((p) => ({ ...toPublicPlant(p), suggestedIntervalDays: suggestions.get(p._id.toString()) }));
}

export async function createPlantHandler(req, res, next) {
  try {
    const plant = await createPlant(req.userId, req.body ?? {});
    res.status(201).json({ plant: toPublicPlant(plant) });
  } catch (err) {
    next(err);
  }
}

export async function listPlantsHandler(req, res, next) {
  try {
    const plants = await listPlants(req.userId);
    res.json({ plants: await withSuggestions(req.userId, plants) });
  } catch (err) {
    next(err);
  }
}

export async function updatePlantHandler(req, res, next) {
  try {
    const plant = await updatePlant(req.userId, req.params.id, req.body ?? {});
    res.json({ plant: (await withSuggestions(req.userId, [plant]))[0] });
  } catch (err) {
    next(err);
  }
}

export async function getCareHandler(req, res, next) {
  try {
    res.json({ care: await getCare(req.userId, req.params.id) });
  } catch (err) {
    next(err);
  }
}

export async function generateCareHandler(req, res, next) {
  try {
    res.json({ care: await generateCare(req.userId, req.params.id) });
  } catch (err) {
    next(err);
  }
}

export async function listDueHandler(req, res, next) {
  try {
    res.json({ plants: (await listDue(req.userId)).map(toPublicPlant) });
  } catch (err) {
    next(err);
  }
}

export async function answerWateringHandler(req, res, next) {
  try {
    const plant = await recordAnswer(req.userId, req.params.id, req.body ?? {});
    res.json({ plant: (await withSuggestions(req.userId, [plant]))[0] });
  } catch (err) {
    next(err);
  }
}

export async function setIntervalHandler(req, res, next) {
  try {
    res.json({ plant: toPublicPlant(await setUserInterval(req.userId, req.params.id, req.body?.intervalDays)) });
  } catch (err) {
    next(err);
  }
}

export async function deletePlantHandler(req, res, next) {
  try {
    await deletePlant(req.userId, req.params.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
