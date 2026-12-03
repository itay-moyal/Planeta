import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { config } = await import('../src/config.js');
const { buildEmail, sendEmail, makeEmailChannel, emailChannel, emailConfigured } = await import('../src/notifications/email.channel.js');
const { getChannel, pushChannel, logChannel } = await import('../src/notifications/index.js');
const { validateSettings } = await import('../src/services/user.service.js');

const message = { title: 'Planeta', body: 'הגיע הזמן להשקות: מנטה', url: '/due' };
const original = { ...config };

beforeEach(() => {
  Object.assign(config, { brevoApiKey: 'test-key-123', emailFrom: 'sender@example.com', emailFromName: 'Planeta', appUrl: 'https://planeta.example.com' });
});
afterEach(() => {
  Object.assign(config, original);
  vi.restoreAllMocks();
});

const okFetch = () => vi.fn(async () => ({ ok: true, status: 201 }));

describe('buildEmail', () => {
  it('has a Hebrew subject, the message, and absolute links to /due and /settings', () => {
    const mail = buildEmail(message);
    expect(mail.subject).toBe('תזכורת השקיה מ-Planeta');
    expect(mail.textContent).toContain(message.body);
    expect(mail.textContent).toContain('https://planeta.example.com/due');
    expect(mail.textContent).toContain('https://planeta.example.com/settings');
    expect(mail.htmlContent).toContain('dir="rtl"');
    expect(mail.htmlContent).toContain('href="https://planeta.example.com/due"');
  });

  it('escapes plant names in the HTML (they are user-written)', () => {
    const mail = buildEmail({ ...message, body: 'להשקות: <img src=x onerror="alert(1)"> & "co"' });
    expect(mail.htmlContent).not.toContain('<img');
    expect(mail.htmlContent).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;co&quot;');
  });
});

describe('sendEmail', () => {
  it('posts to the Brevo endpoint with the key in the api-key header and the documented body', async () => {
    const fetchFn = okFetch();
    await sendEmail('user@example.com', buildEmail(message), fetchFn);
    const [url, options] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(options.method).toBe('POST');
    expect(options.headers['api-key']).toBe('test-key-123');
    const body = JSON.parse(options.body);
    expect(body.sender).toEqual({ name: 'Planeta', email: 'sender@example.com' });
    expect(body.to).toEqual([{ email: 'user@example.com' }]);
    expect(body.subject).toBeTruthy();
    expect(body.htmlContent).toBeTruthy();
  });

  it('is refused when the key or the sender address is not configured, without calling out', async () => {
    const fetchFn = okFetch();
    config.brevoApiKey = '';
    expect(emailConfigured()).toBe(false);
    await expect(sendEmail('user@example.com', buildEmail(message), fetchFn)).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
    config.brevoApiKey = 'k';
    config.emailFrom = '';
    await expect(sendEmail('user@example.com', buildEmail(message), fetchFn)).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rejects when Brevo answers with an error status, and logs the status only', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchFn = vi.fn(async () => ({ ok: false, status: 400, text: async () => 'secret details user@example.com' }));
    await expect(sendEmail('user@example.com', buildEmail(message), fetchFn)).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain('400');
    expect(logged).not.toContain('user@example.com');
    expect(logged).not.toContain('test-key-123');
  });

  it('rejects when the network fails, without leaking the address or the key into the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchFn = vi.fn(async () => { throw new Error('connect ECONNREFUSED user@example.com'); });
    await expect(sendEmail('user@example.com', buildEmail(message), fetchFn)).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain('user@example.com');
    expect(logged).not.toContain('test-key-123');
  });
});

describe('the email channel', () => {
  it('sends to the address looked up for that user, never one taken from the message', async () => {
    const fetchFn = okFetch();
    const lookupAddress = vi.fn(async () => 'owner@example.com');
    const channel = makeEmailChannel({ fetchFn, lookupAddress });
    await channel.send({ userId: 'u1' }, { ...message, to: 'attacker@example.com' });
    expect(lookupAddress).toHaveBeenCalledWith('u1');
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).to).toEqual([{ email: 'owner@example.com' }]);
  });

  it('fails when the user has no address', async () => {
    const channel = makeEmailChannel({ fetchFn: okFetch(), lookupAddress: async () => null });
    await expect(channel.send({ userId: 'u1' }, message)).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
  });
});

describe('getChannel', () => {
  it.each([
    ['push', pushChannel],
    ['email', emailChannel],
    ['telegram', logChannel],
    ['whatsapp', logChannel],
  ])('%s', (name, channel) => {
    expect(getChannel({ notificationChannel: name })).toBe(channel);
  });
});

describe('settings accept the "none" channel', () => {
  it('validates none and still rejects an unknown channel', () => {
    expect(validateSettings({ notificationChannel: 'none' })).toEqual({ notificationChannel: 'none' });
    expect(() => validateSettings({ notificationChannel: 'pigeon' })).toThrow();
  });
});
