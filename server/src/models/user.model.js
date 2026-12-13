import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  city: { type: String, trim: true, default: '' },
  timezone: { type: String, default: 'Asia/Jerusalem' },
  language: { type: String, default: 'he' },
  // The city's coordinates for weather, looked up once when the city is saved. City level only, never an address.
  weatherPlace: { type: new mongoose.Schema({ lat: Number, lon: Number, name: String, country: String }, { _id: false }), default: null },
  notificationChannel: { type: String, enum: ['push', 'telegram', 'whatsapp', 'email', 'none'], default: 'email' },
  channelAddress: { type: String, default: '' },
  reminderTime: { type: String, default: '09:00' }, // local time of day (the user's timezone) for the daily watering reminder
  // Daily usage counter; `day` is the UTC date the count belongs to (see usage.service.js)
  usage: {
    day: { type: String, default: '' },
    identifications: { type: Number, default: 0 },
    llmDay: { type: String, default: '' }, // own day marker, so the two counters reset independently
    llmCalls: { type: Number, default: 0 },
  },
  isDemo: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

export const User = mongoose.model('User', userSchema);
