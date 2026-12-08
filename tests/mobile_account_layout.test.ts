import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const profile = readFileSync(new URL('../src/screens/ProfileScreen.tsx', import.meta.url), 'utf8');
const home = readFileSync(new URL('../src/screens/HomeScreen.tsx', import.meta.url), 'utf8');

describe('Mobile account and dashboard layout', () => {
  it('shows a compact section list on phones and keeps the desktop sidebar', () => {
    expect(profile).toContain("useState<'menu' | 'section'>");
    expect(profile).toContain('Mobile section list (phones only)');
    expect(profile).toContain('ChevronLeft');
    expect(profile).toContain('<aside className="hidden md:block');
    expect(profile).not.toContain('overflow-x-auto border-b border-[#E7E9ED] pb-2 md:hidden');
  });

  it('keeps account forms single-column below the tablet breakpoint', () => {
    expect(profile).not.toMatch(/\bsm:grid-cols-/);
    expect(profile).not.toMatch(/\bsm:col-span-2/);
  });

  it('keeps KPI trends under the amount and never truncates KPI titles', () => {
    expect(home).toContain('function KpiCard');
    const kpi = home.slice(home.indexOf('function KpiCard'), home.indexOf('export function HomeScreen'));
    expect(kpi).not.toContain('truncate');
    expect(home).not.toContain('capitalize text-[#667085]');
  });
});
