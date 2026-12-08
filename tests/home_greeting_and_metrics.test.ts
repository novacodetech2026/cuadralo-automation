import { afterAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { changeAppLanguage, resources, type AccountLanguage } from '../src/i18n';
import {
  configureFormatting,
  getHourInTimezone,
  getTimeGreeting,
} from '../src/utils/format';

const TZ_RD = 'America/Santo_Domingo'; // UTC-4, no DST
const ALL_LANGUAGES: AccountLanguage[] = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];

afterAll(async () => {
  await changeAppLanguage('es');
  configureFormatting({ timezone: TZ_RD });
});

describe('Business-Timezone Dynamic Greeting', () => {
  it('switches accurately across morning, afternoon, and evening boundaries in business timezone', async () => {
    await changeAppLanguage('es');

    // America/Santo_Domingo is fixed UTC-4:
    // 04:00Z = 00:00 local (midnight -> evening)
    // 08:59Z = 04:59 local (evening)
    // 09:00Z = 05:00 local (morning)
    // 15:59Z = 11:59 local (morning)
    // 16:00Z = 12:00 local (afternoon)
    // 22:59Z = 18:59 local (afternoon)
    // 23:00Z = 19:00 local (evening)
    // 03:59Z next day = 23:59 local (evening)
    const cases: Array<{ iso: string; expectedHour: number; expectedGreeting: string }> = [
      { iso: '2026-12-08T04:00:00Z', expectedHour: 0, expectedGreeting: 'Buenas noches' },
      { iso: '2026-12-08T08:59:59Z', expectedHour: 4, expectedGreeting: 'Buenas noches' },
      { iso: '2026-12-08T09:00:00Z', expectedHour: 5, expectedGreeting: 'Buenos días' },
      { iso: '2026-12-08T15:59:59Z', expectedHour: 11, expectedGreeting: 'Buenos días' },
      { iso: '2026-12-08T16:00:00Z', expectedHour: 12, expectedGreeting: 'Buenas tardes' },
      { iso: '2026-12-08T22:59:59Z', expectedHour: 18, expectedGreeting: 'Buenas tardes' },
      { iso: '2026-12-08T23:00:00Z', expectedHour: 19, expectedGreeting: 'Buenas noches' },
      { iso: '2026-12-09T03:59:59Z', expectedHour: 23, expectedGreeting: 'Buenas noches' },
    ];

    for (const c of cases) {
      const date = new Date(c.iso);
      expect(getHourInTimezone(date, TZ_RD)).toBe(c.expectedHour);
      expect(getTimeGreeting(date, TZ_RD)).toBe(c.expectedGreeting);
    }
  });

  it('evaluates the same UTC instant differently based on each business timezone', async () => {
    await changeAppLanguage('es');

    // 2026-12-08T14:00:00Z:
    // - America/Santo_Domingo (UTC-4) -> 10:00 -> Buenos días
    // - Europe/Madrid (UTC+1 in Dec)  -> 15:00 -> Buenas tardes
    // - Asia/Tokyo (UTC+9)            -> 23:00 -> Buenas noches
    const instant = new Date('2026-12-08T14:00:00Z');

    expect(getHourInTimezone(instant, 'America/Santo_Domingo')).toBe(10);
    expect(getTimeGreeting(instant, 'America/Santo_Domingo')).toBe('Buenos días');

    expect(getHourInTimezone(instant, 'Europe/Madrid')).toBe(15);
    expect(getTimeGreeting(instant, 'Europe/Madrid')).toBe('Buenas tardes');

    expect(getHourInTimezone(instant, 'Asia/Tokyo')).toBe(23);
    expect(getTimeGreeting(instant, 'Asia/Tokyo')).toBe('Buenas noches');
  });

  it('respects all 8 supported languages for morning, afternoon, and evening greetings', async () => {
    const morning = new Date('2026-12-08T13:00:00Z'); // 09:00 RD
    const afternoon = new Date('2026-12-08T18:00:00Z'); // 14:00 RD
    const evening = new Date('2026-12-09T00:00:00Z'); // 20:00 RD

    for (const lang of ALL_LANGUAGES) {
      await changeAppLanguage(lang);
      const dict = resources[lang].translation.dashboard;

      expect(getTimeGreeting(morning, TZ_RD)).toBe(dict.greetingMorning);
      expect(getTimeGreeting(afternoon, TZ_RD)).toBe(dict.greetingAfternoon);
      expect(getTimeGreeting(evening, TZ_RD)).toBe(dict.greetingEvening);
    }
  });

  it('trims padded timezone strings and falls back gracefully on invalid timezones', async () => {
    await changeAppLanguage('es');
    const afternoon = new Date('2026-12-08T18:00:00Z'); // 14:00 RD

    expect(getHourInTimezone(afternoon, '  America/Santo_Domingo  ')).toBe(14);
    expect(getTimeGreeting(afternoon, '  America/Santo_Domingo  ')).toBe('Buenas tardes');

    const fallbackHour = getHourInTimezone(afternoon, 'Invalid/Timezone');
    expect(fallbackHour).toBeGreaterThanOrEqual(0);
    expect(fallbackHour).toBeLessThanOrEqual(23);
  });

  it('wires HomeScreen greeting and business date to a live minute-aligned clock with focus/visibility sync', () => {
    const homeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/HomeScreen.tsx'),
      'utf8'
    );

    expect(homeSource).toContain('getTimeGreeting(nowDate, tz)');
    expect(homeSource).toContain('formatBusinessDate(nowDate, tz, activeLanguage)');
    expect(homeSource).toContain("document.addEventListener('visibilitychange'");
    expect(homeSource).toContain("window.addEventListener('focus'");
    expect(homeSource).toContain('msUntilNextMinute');
  });
});
