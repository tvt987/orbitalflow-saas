import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import overviewDoc from '../../docs/01-project-overview.md?raw';
import userGuideDoc from '../../docs/02-user-guide.md?raw';
import techArchDoc from '../../docs/03-tech-architecture.md?raw';
import skillsDoc from '../../docs/04-engineering-skills.md?raw';
import type { Locale } from '../i18n/translations';
import { BookOpenIcon, CheckCircleIcon, CloseIcon, CopyIcon } from './Icons';

export interface ProjectDocTab {
  id: string;
  code: string;
  filename: string;
  labelVi: string;
  labelEn: string;
  subtitleVi: string;
  subtitleEn: string;
  content: string;
}

export const PROJECT_DOCS: readonly ProjectDocTab[] = [
  {
    id: 'overview',
    code: '01',
    filename: 'docs/01-project-overview.md',
    labelVi: '01 Tổng Quan',
    labelEn: '01 Overview',
    subtitleVi: 'Bài toán thực tế, Living World & ROI',
    subtitleEn: 'Domain Problem, Living World & ROI',
    content: overviewDoc,
  },
  {
    id: 'user-guide',
    code: '02',
    filename: 'docs/02-user-guide.md',
    labelVi: '02 Hướng Dẫn',
    labelEn: '02 User Guide',
    subtitleVi: 'Thao tác War-Room, 4 pha & 8 phân hệ',
    subtitleEn: 'War-Room, 4 Phases & 8 Modules',
    content: userGuideDoc,
  },
  {
    id: 'tech-architecture',
    code: '03',
    filename: 'docs/03-tech-architecture.md',
    labelVi: '03 Công Nghệ',
    labelEn: '03 Tech Stack',
    subtitleVi: 'Kiến trúc, 60 FPS SwiftShader & CSP',
    subtitleEn: 'Architecture, 60 FPS SwiftShader & CSP',
    content: techArchDoc,
  },
  {
    id: 'engineering-skills',
    code: '04',
    filename: 'docs/04-engineering-skills.md',
    labelVi: '04 Kỹ Năng',
    labelEn: '04 Skills',
    subtitleVi: 'Ma trận năng lực Solution Architect',
    subtitleEn: 'Solution Architect Skills Matrix',
    content: skillsDoc,
  },
] as const;

type DocInlineNode =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

type DocBlockNode =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; id: string; rawText: string; inlines: DocInlineNode[] }
  | { kind: 'paragraph'; inlines: DocInlineNode[] }
  | { kind: 'blockquote'; lines: DocInlineNode[][] }
  | { kind: 'code'; language: string; content: string }
  | { kind: 'ul'; items: DocInlineNode[][] }
  | { kind: 'ol'; items: DocInlineNode[][] }
  | { kind: 'table'; headers: DocInlineNode[][]; rows: DocInlineNode[][][] }
  | { kind: 'hr' };

export interface DocSectionAnchor {
  id: string;
  level: 2 | 3;
  title: string;
}

function slugifyHeading(text: string, idx: number): string {
  const ascii = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `doc-sec-${idx}-${ascii || 'section'}`;
}

function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('#')
  );
}

function parseDocInlines(line: string): DocInlineNode[] {
  const nodes: DocInlineNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push({ kind: 'text', text: line.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push({ kind: 'code', text: raw.slice(1, -1) });
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      nodes.push({ kind: 'bold', text: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      nodes.push({ kind: 'italic', text: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const sep = raw.indexOf('](');
      if (sep > 1) {
        const label = raw.slice(1, sep);
        const href = raw.slice(sep + 2, -1);
        if (isSafeHref(href)) {
          nodes.push({ kind: 'link', text: label, href });
        } else {
          nodes.push({ kind: 'text', text: label });
        }
      } else {
        nodes.push({ kind: 'text', text: raw });
      }
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < line.length) {
    nodes.push({ kind: 'text', text: line.slice(lastIndex) });
  }
  if (nodes.length === 0) {
    nodes.push({ kind: 'text', text: '' });
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseDocMarkdown(markdown: string): {
  blocks: DocBlockNode[];
  sections: DocSectionAnchor[];
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: DocBlockNode[] = [];
  const sections: DocSectionAnchor[] = [];
  let headingCounter = 0;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i++;
      }
      blocks.push({ kind: 'code', language, content: codeLines.join('\n') });
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const rawText = headingMatch[2].trim();
      const id = slugifyHeading(rawText, headingCounter++);
      blocks.push({
        kind: 'heading',
        level,
        id,
        rawText,
        inlines: parseDocInlines(rawText),
      });
      if (level === 2) {
        sections.push({ id, level: 2, title: rawText });
      }
      i++;
      continue;
    }

    if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(trimmed).map((cell) => parseDocInlines(cell));
      i += 2;
      const rows: DocInlineNode[][][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const rowCells = splitTableRow(lines[i]).map((cell) => parseDocInlines(cell));
        rows.push(rowCells);
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: DocInlineNode[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(parseDocInlines(lines[i].trim().replace(/^>\s?/, '')));
        i++;
      }
      blocks.push({ kind: 'blockquote', lines: quoteLines });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: DocInlineNode[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(parseDocInlines(lines[i].trim().replace(/^[-*]\s+/, '')));
        i++;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: DocInlineNode[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(parseDocInlines(lines[i].trim().replace(/^\d+\.\s+/, '')));
        i++;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    const paraParts: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !lines[i].trim().startsWith('|') &&
      !/^-{3,}$/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraParts.push(lines[i].trim());
      i++;
    }
    blocks.push({ kind: 'paragraph', inlines: parseDocInlines(paraParts.join(' ')) });
  }

  return { blocks, sections };
}

function renderInlines(nodes: DocInlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.kind) {
      case 'bold':
        return (
          <strong key={key} className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
            {node.text}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {node.text}
          </em>
        );
      case 'code':
        return (
          <code
            key={key}
            className="font-mono text-[0.84em] px-1.5 py-0.5 rounded"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--brand-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {node.text}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target={node.href.startsWith('http') ? '_blank' : undefined}
            rel={node.href.startsWith('http') ? 'noopener noreferrer' : undefined}
            className="underline underline-offset-2 font-medium"
            style={{ color: 'var(--brand-primary)' }}
          >
            {node.text}
          </a>
        );
      default:
        return <React.Fragment key={key}>{node.text}</React.Fragment>;
    }
  });
}

export interface ProjectDocsDrawerProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  darkMode: boolean;
  initialTabIndex?: number;
}

export const ProjectDocsDrawer: React.FC<ProjectDocsDrawerProps> = ({
  open,
  onClose,
  locale,
  darkMode,
  initialTabIndex = 0,
}) => {
  const isVi = locale === 'vi';
  const [activeIndex, setActiveIndex] = useState<number>(initialTabIndex);
  const [copied, setCopied] = useState(false);
  const scrollPaneRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeDoc = PROJECT_DOCS[activeIndex] ?? PROJECT_DOCS[0];
  const parsed = useMemo(() => parseDocMarkdown(activeDoc.content), [activeDoc.content]);
  const activeBytes = useMemo(() => new TextEncoder().encode(activeDoc.content).length, [activeDoc.content]);

  // Pause background Canvas/WebGL loops while the reader is open (0% GPU while reading!)
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: open } }));
    return () => {
      window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: false } }));
    };
  }, [open]);

  // Escape key close + safe non-scrolling focus on mount
  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    setCopied(false);
    if (scrollPaneRef.current) {
      scrollPaneRef.current.scrollTop = 0;
    }
  }, [activeIndex]);

  const handleCopyMarkdown = useCallback(async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeDoc.content);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      setCopied(false);
    }
  }, [activeDoc.content]);

  const handleJumpSection = useCallback((sectionId: string) => {
    const container = scrollPaneRef.current;
    if (!container) return;
    const safeId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(sectionId)
        : sectionId;
    const target = container.querySelector<HTMLElement>(`#${safeId}`);
    if (target) {
      container.scrollTop = Math.max(0, target.offsetTop - 16);
    }
  }, []);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6"
      style={{
        backgroundColor: darkMode ? 'rgba(2, 6, 23, 0.78)' : 'rgba(15, 23, 42, 0.64)',
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isVi ? 'Tài Liệu Kỹ Thuật Dự Án OrbitalFlow SaaS' : 'OrbitalFlow SaaS Engineering Documentation'}
        data-testid="project-docs-drawer"
        className="w-full max-w-[1120px] h-[90vh] max-h-[820px] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--ink-primary)',
          border: '1px solid var(--border-strong)',
        }}
      >
        {/* Top Header */}
        <div
          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
              }}
            >
              <BookOpenIcon className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold tracking-tight truncate">
                  {isVi ? 'Hồ Sơ Tài Liệu Dự Án — OrbitalFlow SaaS v5.0' : 'Engineering Dossier — OrbitalFlow SaaS v5.0'}
                </h2>
                <span
                  className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--emerald-bg)',
                    color: 'var(--emerald-fg)',
                    border: '1px solid var(--emerald-border)',
                  }}
                >
                  {isVi ? '4 Tệp Độc Lập · Canvas Tạm Dừng' : '4 Standalone Docs · BG Paused'}
                </span>
              </div>
              <p className="text-[11px] font-mono truncate" style={{ color: 'var(--ink-muted)' }}>
                {activeDoc.filename} &middot; {(activeBytes / 1024).toFixed(1)} KB &middot;{' '}
                {isVi ? activeDoc.subtitleVi : activeDoc.subtitleEn}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="project-docs-copy-btn"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: copied ? 'var(--emerald-bg)' : 'var(--bg-surface)',
                color: copied ? 'var(--emerald-fg)' : 'var(--ink-primary)',
                border: `1px solid ${copied ? 'var(--emerald-border)' : 'var(--border-strong)'}`,
              }}
            >
              {copied ? <CheckCircleIcon className="w-3.5 h-3.5" /> : <CopyIcon className="w-3.5 h-3.5" />}
              <span>
                {copied
                  ? isVi
                    ? 'Đã sao chép'
                    : 'Copied MD'
                  : isVi
                    ? 'Sao chép Markdown'
                    : 'Copy Markdown'}
              </span>
            </button>

            <button
              ref={closeBtnRef}
              type="button"
              data-testid="project-docs-close-btn"
              onClick={onClose}
              aria-label={isVi ? 'Đóng tài liệu dự án' : 'Close documentation reader'}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-primary)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 4 Standalone Document Tabs */}
        <div
          role="tablist"
          aria-label={isVi ? 'Chọn tệp tài liệu' : 'Select project documentation file'}
          className="px-4 py-2 flex flex-wrap items-center gap-1.5 shrink-0"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          {PROJECT_DOCS.map((doc, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={doc.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`project-docs-tab-${idx}`}
                onClick={() => setActiveIndex(idx)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                  color: active ? '#FFFFFF' : 'var(--ink-secondary)',
                  border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                }}
              >
                {isVi ? doc.labelVi : doc.labelEn}
              </button>
            );
          })}
        </div>

        {/* Compact Mobile Quick Section Jump Strip */}
        {parsed.sections.length > 0 && (
          <div
            className="lg:hidden px-4 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderBottom: '1px solid var(--border-hairline)',
            }}
          >
            <span
              className="font-mono text-[10px] font-bold uppercase tracking-wider shrink-0"
              style={{ color: 'var(--ink-muted)' }}
            >
              {isVi ? 'Mục:' : 'Jump:'}
            </span>
            {parsed.sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => handleJumpSection(sec.id)}
                className="px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer shrink-0"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--ink-secondary)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {sec.title.length > 34 ? `${sec.title.slice(0, 34)}...` : sec.title}
              </button>
            ))}
          </div>
        )}

        {/* Split Body: Desktop Quick Section Outline + Pure JSX Markdown Article */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside
            aria-label={isVi ? 'Mục lục nhanh' : 'Quick section navigation'}
            className="hidden lg:flex lg:flex-col w-64 shrink-0 p-3.5 overflow-y-auto scroll-contain"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderRight: '1px solid var(--border-hairline)',
            }}
          >
            <div
              className="font-mono text-[10.5px] font-bold uppercase tracking-wider mb-2.5"
              style={{ color: 'var(--ink-muted)' }}
            >
              {isVi ? 'Mục Lục Nhanh' : 'Quick Section Jump'}
            </div>
            <nav className="space-y-1">
              {parsed.sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleJumpSection(sec.id)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs leading-snug cursor-pointer transition-colors"
                  style={{
                    color: 'var(--ink-secondary)',
                    backgroundColor: 'transparent',
                    border: '1px solid transparent',
                  }}
                >
                  {sec.title}
                </button>
              ))}
            </nav>

            <div
              className="mt-auto pt-4 text-[11px] leading-relaxed"
              style={{
                borderTop: '1px solid var(--border-hairline)',
                color: 'var(--ink-muted)',
              }}
            >
              <div className="font-mono font-semibold mb-1" style={{ color: 'var(--ink-secondary)' }}>
                {isVi ? 'Bảo mật & Hiệu năng' : 'Security & Performance'}
              </div>
              <p>
                {isVi
                  ? 'Render JSX thuần túy (0 HTML injection), tải lười qua Vite ?raw và tự động tạm dừng Canvas nền.'
                  : 'Pure React JSX AST rendering (zero HTML injection), lazy-loaded via Vite ?raw with background Canvas paused.'}
              </p>
            </div>
          </aside>

          <article
            ref={scrollPaneRef}
            data-testid="project-docs-content"
            className="relative flex-1 min-w-0 overflow-y-auto scroll-contain px-5 sm:px-8 py-6 space-y-4 text-sm leading-relaxed"
            style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--ink-secondary)' }}
          >
            {parsed.blocks.map((block, bIdx) => {
              const bKey = `${activeDoc.id}-b-${bIdx}`;
              switch (block.kind) {
                case 'heading': {
                  if (block.level === 1) {
                    return (
                      <h1
                        key={bKey}
                        id={block.id}
                        className="text-xl sm:text-2xl font-bold tracking-tight pb-2"
                        style={{
                          color: 'var(--ink-primary)',
                          borderBottom: '1px solid var(--border-hairline)',
                        }}
                      >
                        {renderInlines(block.inlines, bKey)}
                      </h1>
                    );
                  }
                  if (block.level === 2) {
                    return (
                      <h2
                        key={bKey}
                        id={block.id}
                        className="text-base sm:text-lg font-bold tracking-tight pt-3 pb-1"
                        style={{
                          color: 'var(--ink-primary)',
                          borderBottom: '1px solid var(--border-hairline)',
                        }}
                      >
                        {renderInlines(block.inlines, bKey)}
                      </h2>
                    );
                  }
                  if (block.level === 3) {
                    return (
                      <h3
                        key={bKey}
                        id={block.id}
                        className="text-sm sm:text-[15px] font-bold pt-2"
                        style={{ color: 'var(--brand-primary)' }}
                      >
                        {renderInlines(block.inlines, bKey)}
                      </h3>
                    );
                  }
                  return (
                    <h4
                      key={bKey}
                      id={block.id}
                      className="text-xs font-bold uppercase tracking-wider pt-1"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {renderInlines(block.inlines, bKey)}
                    </h4>
                  );
                }

                case 'hr':
                  return (
                    <hr
                      key={bKey}
                      className="my-3 border-0 h-px"
                      style={{ backgroundColor: 'var(--border-hairline)' }}
                    />
                  );

                case 'paragraph':
                  return (
                    <p key={bKey} className="leading-relaxed">
                      {renderInlines(block.inlines, bKey)}
                    </p>
                  );

                case 'blockquote':
                  return (
                    <blockquote
                      key={bKey}
                      className="rounded-r-xl px-4 py-2.5 text-xs sm:text-sm space-y-1"
                      style={{
                        backgroundColor: 'var(--brand-tint)',
                        borderLeft: '3px solid var(--brand-primary)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {block.lines.map((qLine, qIdx) => (
                        <p key={`${bKey}-q-${qIdx}`}>{renderInlines(qLine, `${bKey}-q-${qIdx}`)}</p>
                      ))}
                    </blockquote>
                  );

                case 'code':
                  return (
                    <div
                      key={bKey}
                      className="rounded-xl overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        border: '1px solid var(--border-strong)',
                      }}
                    >
                      {block.language && (
                        <div
                          className="px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-muted)',
                            borderBottom: '1px solid var(--border-hairline)',
                          }}
                        >
                          {block.language}
                        </div>
                      )}
                      <pre className="p-3.5 overflow-x-auto font-mono text-xs leading-relaxed m-0">
                        <code style={{ color: 'var(--ink-primary)' }}>{block.content}</code>
                      </pre>
                    </div>
                  );

                case 'ul':
                  return (
                    <ul key={bKey} className="list-disc pl-5 space-y-1.5">
                      {block.items.map((item, iIdx) => (
                        <li key={`${bKey}-li-${iIdx}`} className="leading-relaxed">
                          {renderInlines(item, `${bKey}-li-${iIdx}`)}
                        </li>
                      ))}
                    </ul>
                  );

                case 'ol':
                  return (
                    <ol key={bKey} className="list-decimal pl-5 space-y-1.5">
                      {block.items.map((item, iIdx) => (
                        <li key={`${bKey}-oli-${iIdx}`} className="leading-relaxed">
                          {renderInlines(item, `${bKey}-oli-${iIdx}`)}
                        </li>
                      ))}
                    </ol>
                  );

                case 'table':
                  return (
                    <div
                      key={bKey}
                      className="overflow-x-auto rounded-xl"
                      style={{ border: '1px solid var(--border-strong)' }}
                    >
                      <table className="w-full border-collapse text-xs sm:text-[13px]">
                        <thead>
                          <tr
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderBottom: '1px solid var(--border-strong)',
                            }}
                          >
                            {block.headers.map((headerCells, hIdx) => (
                              <th
                                key={`${bKey}-th-${hIdx}`}
                                className="text-left font-semibold px-3 py-2 align-top"
                                style={{ color: 'var(--ink-primary)' }}
                              >
                                {renderInlines(headerCells, `${bKey}-th-${hIdx}`)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {block.rows.map((row, rIdx) => (
                            <tr
                              key={`${bKey}-tr-${rIdx}`}
                              style={{
                                backgroundColor:
                                  rIdx % 2 === 1 ? 'var(--bg-canvas)' : 'var(--bg-surface)',
                                borderTop: '1px solid var(--border-hairline)',
                              }}
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={`${bKey}-td-${rIdx}-${cIdx}`}
                                  className="px-3 py-2 align-top leading-snug"
                                  style={{ color: 'var(--ink-secondary)' }}
                                >
                                  {renderInlines(cell, `${bKey}-td-${rIdx}-${cIdx}`)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
              }
            })}
          </article>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ProjectDocsDrawer;
