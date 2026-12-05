import { describe, expect, it } from 'vitest';
import indexHtml from '../../../index.html?raw';
import viteCfg from '../../../vite.config.ts?raw';
import indexCss from '../../index.css?raw';
import paletteSource from '../../components/CommandPalette.tsx?raw';
import warroomSource from '../../components/WarRoomLiveStage.tsx?raw';

const RAW_UI_SOURCES = import.meta.glob(
  ['../../App.tsx', '../../components/*.tsx', '../../i18n/*.ts'],
  { query: '?raw', import: 'default', eager: true }
) as Record<string, string>;

function stripCodeComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('Wave 11 Field-Hardening Source Hygiene Guards (Rules 5, 9, 11, 12, CSP & Zero-Emoji)', () => {
  it('enforces strict self-only OWASP CSP and zero external CDN links in index.html', () => {
    expect(indexHtml).toContain('http-equiv="Content-Security-Policy"');
    expect(indexHtml).toContain("default-src 'self'");
    expect(indexHtml).toContain("script-src 'self'");
    expect(indexHtml).not.toMatch(/unsafe-eval/i);
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|jsdelivr\.net/i);
  });

  it('enforces Rule 5 Windows slash normalization, relative base, and deferred workbench-deep chunk in vite.config.ts', () => {
    expect(viteCfg).toContain("base: './'");
    expect(viteCfg).toContain("split('\\\\').join('/')");
    expect(viteCfg).toContain('workbench-deep');
    expect(viteCfg).toContain('modulePreload');
  });

  it('enforces Rule 12 anti-scroll-trap CSS in src/index.css (overflow-x: clip, no global overscroll-behavior: contain or smooth scroll)', () => {
    expect(indexCss).toContain('overflow-x: clip;');
    const htmlBodyBlock = indexCss.match(/html,\s*body\s*\{[\s\S]*?\}/);
    expect(htmlBodyBlock).not.toBeNull();
    expect(htmlBodyBlock![0]).not.toContain('overscroll-behavior: contain');
    expect(htmlBodyBlock![0]).not.toContain('scroll-behavior: smooth');
  });

  it('enforces Rule 11 zero backdrop-blur / feGaussianBlur and zero SAST sinks across all production UI files', () => {
    const entries = Object.entries(RAW_UI_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(12);

    for (const [rel, rawText] of entries) {
      const code = stripCodeComments(rawText);
      expect(code, `${rel} must not use backdrop-blur`).not.toMatch(/backdrop-blur|backdrop-filter:\s*blur/);
      expect(code, `${rel} must not use feGaussianBlur`).not.toContain('feGaussianBlur');
      expect(code, `${rel} must not use dangerous DOM sinks`).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\s*=/);
    }
  });

  it('enforces Rule 12 preventScroll on focus() and modifier-gated wheel zoom on WarRoomLiveStage', () => {
    expect(paletteSource).toContain('focus({ preventScroll: true })');
    expect(warroomSource).toContain('if (e.ctrlKey || e.metaKey || e.altKey)');
    expect(warroomSource).toContain('__TVT_STAGE_METRICS__');
    expect(warroomSource).toContain("mode: 'canvas2d-gpu'");
  });

  it('enforces zero UI emojis or dingbats across all production UI source files', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    for (const [rel, text] of Object.entries(RAW_UI_SOURCES)) {
      expect(emojiRe.test(text), `${rel} contains banned emoji/dingbat`).toBe(false);
    }
  });
});
