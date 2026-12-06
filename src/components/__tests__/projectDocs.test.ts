import { describe, expect, it } from 'vitest';
import overviewDoc from '../../../docs/01-project-overview.md?raw';
import userGuideDoc from '../../../docs/02-user-guide.md?raw';
import techArchDoc from '../../../docs/03-tech-architecture.md?raw';
import skillsDoc from '../../../docs/04-engineering-skills.md?raw';
import drawerSource from '../ProjectDocsDrawer.tsx?raw';
import appSource from '../../App.tsx?raw';
import topBarSource from '../TopBar.tsx?raw';

const ALL_DOCS: readonly { name: string; content: string }[] = [
  { name: 'docs/01-project-overview.md', content: overviewDoc },
  { name: 'docs/02-user-guide.md', content: userGuideDoc },
  { name: 'docs/03-tech-architecture.md', content: techArchDoc },
  { name: 'docs/04-engineering-skills.md', content: skillsDoc },
] as const;

const FORBIDDEN_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
const FORBIDDEN_HTML_INJECTION_RE =
  /<script\b|<iframe\b|<img\b|<svg\b|<style\b|<object\b|onerror\s*=|onload\s*=|javascript:/i;

describe('Wave 18 Project Documentation Dossier & Embedded Interactive Reader', () => {
  it('loads all 4 standalone markdown docs non-empty with substantial factual depth', () => {
    expect(ALL_DOCS).toHaveLength(4);
    for (const doc of ALL_DOCS) {
      const byteLength = new TextEncoder().encode(doc.content).length;
      expect(byteLength, `${doc.name} should be rich and non-empty`).toBeGreaterThanOrEqual(2500);
      expect(doc.content.trim().startsWith('# '), `${doc.name} should begin with H1 heading`).toBe(
        true
      );
      const h2Matches = doc.content.match(/^##\s+/gm) ?? [];
      expect(h2Matches.length, `${doc.name} should have multiple H2 sections`).toBeGreaterThanOrEqual(
        4
      );
    }
  });

  it('grounds all 4 standalone docs in real orbitalflow-saas architecture & Living World facts', () => {
    expect(overviewDoc).toContain('OrbitalFlow SaaS v5.0');
    expect(overviewDoc).toContain('Maya Lin');
    expect(overviewDoc).toContain('Kai Sato');
    expect(overviewDoc).toContain('Acme Fintech Ltd');
    expect(overviewDoc).toContain('Nordic Health Ops');
    expect(overviewDoc).toContain('Pacific Retail Group');

    expect(userGuideDoc).toContain('Sprint Dispatch');
    expect(userGuideDoc).toContain('Canary Probe');
    expect(userGuideDoc).toContain('Incident Auto-Heal');
    expect(userGuideDoc).toContain('Global Rollout');
    expect(userGuideDoc).toContain('Inject Chaos 500');
    expect(userGuideDoc).toContain('Cutaway X-Ray WIP');
    expect(userGuideDoc).toContain('BroadcastChannel');

    expect(techArchDoc).toContain('React 19.2.0');
    expect(techArchDoc).toContain('Vite 7.1.9');
    expect(techArchDoc).toContain('.NET 10');
    expect(techArchDoc).toContain('SwiftShader');
    expect(techArchDoc).toContain('0 PointLights');
    expect(techArchDoc).toContain('tvt:pause-bg-webgl');
    expect(techArchDoc).toContain("default-src 'self'");
    expect(techArchDoc).toContain('ADR-001');
    expect(techArchDoc).toContain('ADR-002');

    expect(skillsDoc).toContain('FORCE ROW LEVEL SECURITY');
    expect(skillsDoc).toContain('Mulberry32');
    expect(skillsDoc).toContain('Abramowitz & Stegun');
    expect(skillsDoc).toContain('FNV-1a');
    expect(skillsDoc).toContain('HMAC-SHA256');
    expect(skillsDoc).toContain('wave11FieldHardening.test.ts');
  });

  it('enforces zero UI emojis, zero dingbats, and zero HTML injection tags across all 4 docs', () => {
    for (const doc of ALL_DOCS) {
      expect(FORBIDDEN_EMOJI_RE.test(doc.content), `${doc.name} contains banned emoji/dingbat`).toBe(
        false
      );
      expect(
        FORBIDDEN_HTML_INJECTION_RE.test(doc.content),
        `${doc.name} contains raw HTML injection pattern`
      ).toBe(false);
    }
  });

  it('verifies ProjectDocsDrawer uses pure JSX rendering, portal isolation, tvt:pause-bg-webgl & lazy loading', () => {
    expect(drawerSource).toContain('createPortal');
    expect(drawerSource).toContain('data-testid="project-docs-drawer"');
    expect(drawerSource).toContain('project-docs-tab-');
    expect(drawerSource).toContain('tvt:pause-bg-webgl');
    expect(drawerSource).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\s*=|\beval\s*\(/);
    expect(drawerSource).not.toMatch(/backdrop-blur|backdrop-filter/);
    expect(FORBIDDEN_EMOJI_RE.test(drawerSource)).toBe(false);

    expect(topBarSource).toContain('data-testid="project-docs-launcher"');
    expect(appSource).toContain("import('./components/ProjectDocsDrawer')");
    expect(appSource).toContain('React.lazy');
  });
});
