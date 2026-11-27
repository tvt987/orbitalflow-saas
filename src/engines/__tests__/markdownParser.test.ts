import { describe, expect, it } from 'vitest';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../markdownParser';

describe('markdownParser (Safe Zero-HTML AST)', () => {
  it('parses headings, paragraphs, lists, blockquotes, and fenced code blocks', () => {
    const md = `# Overview
This is **bold**, *italic*, and \`inlineCode()\`.

## Checklist
- First item with \`SET LOCAL\`
- Second item with **strict RLS**

> Zero cross-tenant leakage guarantee.

\`\`\`sql
SELECT * FROM sprint_issues;
\`\`\``;

    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'list',
      'blockquote',
      'code',
    ]);

    const h1 = blocks[0];
    expect(h1.type === 'heading' && h1.level).toBe(1);

    const list = blocks[3];
    expect(list.type === 'list' && list.items.length).toBe(2);

    const code = blocks[5];
    expect(code.type === 'code' && code.language).toBe('sql');
    expect(code.type === 'code' && code.content).toBe('SELECT * FROM sprint_issues;');
  });

  it('tokenizes inline bold, italic, and code spans deterministically', () => {
    const tokens = parseInlineMarkdown('Use **Dapper** with `QueryAsync` and *zero* overhead');
    expect(tokens).toEqual([
      { type: 'text', value: 'Use ' },
      { type: 'bold', value: 'Dapper' },
      { type: 'text', value: ' with ' },
      { type: 'code', value: 'QueryAsync' },
      { type: 'text', value: ' and ' },
      { type: 'italic', value: 'zero' },
      { type: 'text', value: ' overhead' },
    ]);
  });

  it('treats raw HTML and script injection payloads strictly as inert literal text', () => {
    const xssPayload = '<script>alert("xss")</script> <img src=x onerror=alert(1)>';
    const blocks = parseMarkdownBlocks(xssPayload);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('paragraph');
    if (blocks[0].type === 'paragraph') {
      expect(blocks[0].tokens).toEqual([{ type: 'text', value: xssPayload }]);
    }
  });

  it('handles empty and whitespace-only documents cleanly', () => {
    expect(parseMarkdownBlocks('')).toEqual([]);
    expect(parseMarkdownBlocks('   \n\r\n   ')).toEqual([]);
  });

  it('handles unclosed fenced code blocks gracefully without throwing', () => {
    const blocks = parseMarkdownBlocks('```csharp\nvar x = 42;');
    expect(blocks).toEqual([{ type: 'code', language: 'csharp', content: 'var x = 42;' }]);
  });
});
