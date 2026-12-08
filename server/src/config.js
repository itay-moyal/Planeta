import { fileURLToPath } from 'node:url';

export const config = {
  port: Number(process.env.PORT) || 4000,
  plantnetApiKey: process.env.PLANTNET_API_KEY || '',
  mongoUri: process.env.MONGODB_URI || '',
  maxImageBytes: (Number(process.env.MAX_IMAGE_MB) || 5) * 1024 * 1024,
  identifyKillSwitch: process.env.IDENTIFY_KILL_SWITCH === 'true',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresDays: Number(process.env.JWT_EXPIRES_DAYS) || 7,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  // Identifications per IP per day for visitors without an account (tests: effectively unlimited)
  visitorDailyLimit: Number(process.env.VISITOR_DAILY_LIMIT) || (process.env.NODE_ENV === 'test' ? 1000 : 3),
  // Identifications per logged-in user per day (tests: effectively unlimited)
  userDailyIdentifyLimit: Number(process.env.USER_DAILY_IDENTIFY_LIMIT) || (process.env.NODE_ENV === 'test' ? 1000 : 10),
  perenualApiKey: process.env.PERENUAL_API_KEY || '',
  careCacheDays: Number(process.env.CARE_CACHE_DAYS) || 30,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  // Global kill switch for every LLM call (shared budget protection)
  llmKillSwitch: process.env.LLM_KILL_SWITCH === 'true',
  // Care-plan generations per user per day (tests: effectively unlimited)
  userDailyLlmLimit: Number(process.env.USER_DAILY_LLM_LIMIT) || (process.env.NODE_ENV === 'test' ? 1000 : 20),
  carePlanModel: process.env.CARE_PLAN_MODEL || 'claude-haiku-5-5',
  // Web push (VAPID). Generate the pair once with `npm --prefix server run vapid`. The subject is a contact URL or mailto.
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || '',
  // Email reminders through Brevo. EMAIL_FROM must be a sender address verified in the Brevo account.
  brevoApiKey: process.env.BREVO_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || '',
  emailFromName: process.env.EMAIL_FROM_NAME || 'Planeta',
  appUrl: (process.env.APP_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/+$/, ''), // public address, used for links in emails
  // The reminder scheduler runs inside the server process (off in tests, or with SCHEDULER_ENABLED=false)
  schedulerEnabled: process.env.SCHEDULER_ENABLED !== 'false' && process.env.NODE_ENV !== 'test',
  pendingTtlMinutes: 30,
  // How many proxies sit in front of the server (Render: 1). 0 locally. Without it every visitor has the proxy's IP.
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
  // The built client, served by Express when it exists (production). In development Vite serves it instead.
  clientDist: process.env.CLIENT_DIST || fileURLToPath(new URL('../../client/dist', import.meta.url)),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
};
