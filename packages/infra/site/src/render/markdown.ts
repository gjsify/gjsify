import { esc } from './html.js';

/**
 * The subset of Markdown a privacy/legal statement actually uses: headings up to three levels,
 * paragraphs (wrapped lines joined back into one), ordered and unordered lists, GFM pipe tables,
 * a horizontal rule, inline links/bold/code, fenced code blocks, images, blockquotes, and
 * emphasis. Also used for blog posts. Nothing else — this is not a Markdown engine,
 * it is the smallest renderer that can show the statement files consumers already write by hand.
 *
 * Heading levels are shifted up by one (`#`→`h2`, `##`→`h3`, `###`→`h4`): the page already has its
 * own `<h1>` (the page title), and a statement file's own top-level heading restates it.
 */

export interface MarkdownOptions {
    /** Rewrites a link href or image src; absolute and `#` URLs are passed in too. */
    resolveUrl?: (url: string) => string;
    /**
     * Renders one fenced code block instead of the plain `<pre><code>` element — a syntax
     * highlighter, for instance. `lang` is the fence's info string verbatim (empty when the fence
     * names none), so a hook that only knows a few languages can answer `undefined` and leave the
     * block as it is.
     *
     * Returning `undefined` falls back to the plain block. Returned HTML is inserted AS-IS and is
     * therefore never escaped again: the hook owns escaping, because only it knows which parts of
     * its output are markup.
     */
    highlight?: (code: string, lang: string) => string | undefined;
}

interface HeadingBlock {
    kind: 'heading';
    level: 2 | 3 | 4;
    text: string;
}
interface ParagraphBlock {
    kind: 'paragraph';
    text: string;
}
interface ListBlock {
    kind: 'list';
    ordered: boolean;
    items: string[];
}
interface TableBlock {
    kind: 'table';
    header: string[];
    rows: string[][];
}
interface HrBlock {
    kind: 'hr';
}
interface CodeBlock {
    kind: 'code';
    lang?: string;
    content: string;
}
interface BlockquoteBlock {
    kind: 'blockquote';
    content: string;
}
interface ImageBlock {
    kind: 'image';
    src: string;
    alt: string;
    title?: string;
    isFigure: boolean;
}
type Block =
    | HeadingBlock
    | ParagraphBlock
    | ListBlock
    | TableBlock
    | HrBlock
    | CodeBlock
    | BlockquoteBlock
    | ImageBlock;

/** Image syntax pointing at one of these plays as audio: Markdown has no syntax of its own for it. */
const AUDIO = /\.(mp3|ogg|oga|opus|m4a|wav|flac)$/i;

function isAudio(src: string): boolean {
    return AUDIO.test(src.split(/[?#]/, 1)[0]!);
}

/** `src` and `alt` raw, `titleAttr` already escaped. */
function media(src: string, alt: string, titleAttr: string): string {
    if (isAudio(src)) {
        const label = alt ? ` aria-label="${esc(alt)}"` : '';
        return `<audio controls preload="none" src="${esc(src)}"${label}${titleAttr}></audio>`;
    }
    return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"${titleAttr}>`;
}

function figure(src: string, alt: string, title: string | undefined): string {
    const titleAttr = title ? ` title="${esc(title)}"` : '';
    const caption = title ? `<figcaption>${esc(title)}</figcaption>` : '';
    const cls = isAudio(src) ? ' class="audio"' : '';
    return `<figure${cls}>${media(src, alt, titleAttr)}${caption}</figure>`;
}

const HEADING = /^(#{1,3})\s+(.*)$/;
const ORDERED = /^\d+\.\s+(.*)$/;
const UNORDERED = /^[-*]\s+(.*)$/;
const HR = /^-{3,}$/;
const TABLE_SEPARATOR = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/;

/** One pipe-table row, split on unescaped `|`, outer pipes dropped. */
function splitRow(line: string): string[] {
    return line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim());
}

function isTableStart(lines: readonly string[], index: number): boolean {
    const line = lines[index];
    const next = lines[index + 1];
    return line !== undefined && line.includes('|') && next !== undefined && TABLE_SEPARATOR.test(next.trim());
}

function isBlockStart(lines: readonly string[], index: number): boolean {
    const line = lines[index]!;
    const trimmed = line.trim();
    if (trimmed === '') {
        return true;
    }
    if (HEADING.test(line)) {
        return true;
    }
    if (HR.test(trimmed)) {
        return true;
    }
    if (ORDERED.test(line) || UNORDERED.test(line)) {
        return true;
    }
    if (isTableStart(lines, index)) {
        return true;
    }
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        return true;
    }
    if (trimmed.startsWith('>')) {
        return true;
    }
    // Image paragraph check - handled separately, but treat as block start
    if (
        /^!\[([^\]]*)\]\([^)]+\)$/.test(trimmed) ||
        /^!\[([^\]]*)\]\([^)]+\s+"[^"]*"\)$/.test(trimmed) ||
        /^!\[([^\]]*)\]\([^)]+\s+'[^']*'\)$/.test(trimmed)
    ) {
        return true;
    }
    return false;
}

function parseBlocks(source: string, options: MarkdownOptions = {}): Block[] {
    const lines = source.replace(/\r\n/g, '\n').split('\n');
    const blocks: Block[] = [];
    let i = 0;
    const resolveUrl = options.resolveUrl;
    while (i < lines.length) {
        const line = lines[i]!;
        if (line.trim() === '') {
            i++;
            continue;
        }
        const trimmed = line.trim();
        // Fenced code blocks
        const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
        if (fenceMatch) {
            const fence = fenceMatch[1]!;
            const fenceChar = fence[0]!;
            const infoString = (fenceMatch[2] || '').trim();
            i++;
            const codeLines: string[] = [];
            while (i < lines.length) {
                const currentLine = lines[i]!;
                const currentTrimmed = currentLine.trim();
                // Check if it's the closing fence
                if (fenceChar === '`') {
                    if (/^`{3,}\s*$/.test(currentTrimmed) && currentTrimmed.length >= fence.length) {
                        i++;
                        break;
                    }
                } else if (fenceChar === '~') {
                    if (/^~{3,}\s*$/.test(currentTrimmed) && currentTrimmed.length >= fence.length) {
                        i++;
                        break;
                    }
                }
                codeLines.push(currentLine);
                i++;
            }
            // Remove trailing newline inside code? "no trailing newline inside code"
            let content = codeLines.join('\n');
            if (content.endsWith('\n')) {
                content = content.slice(0, -1);
            }
            blocks.push({ kind: 'code', lang: infoString || undefined, content });
            continue;
        }
        if (HR.test(trimmed)) {
            blocks.push({ kind: 'hr' });
            i++;
            continue;
        }
        const heading = HEADING.exec(line);
        if (heading) {
            blocks.push({ kind: 'heading', level: (heading[1]!.length + 1) as 2 | 3 | 4, text: heading[2]!.trim() });
            i++;
            continue;
        }
        if (isTableStart(lines, i)) {
            const header = splitRow(line);
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') {
                rows.push(splitRow(lines[i]!));
                i++;
            }
            blocks.push({ kind: 'table', header, rows });
            continue;
        }
        if (ORDERED.test(line) || UNORDERED.test(line)) {
            const ordered = ORDERED.test(line);
            const pattern = ordered ? ORDERED : UNORDERED;
            const items: string[] = [];
            while (i < lines.length && pattern.test(lines[i]!)) {
                let item = pattern.exec(lines[i]!)![1]!.trim();
                i++;
                // An indented line under an item is that item, wrapped.
                while (i < lines.length && /^\s+\S/.test(lines[i]!) && !pattern.test(lines[i]!)) {
                    item += ` ${lines[i]!.trim()}`;
                    i++;
                }
                items.push(item);
            }
            blocks.push({ kind: 'list', ordered, items });
            continue;
        }
        // Blockquote
        if (trimmed.startsWith('>')) {
            const quoteLines: string[] = [];
            while (i < lines.length) {
                const qline = lines[i]!;
                const qtrimmed = qline.trim();
                if (qtrimmed.startsWith('>')) {
                    // Remove > and optional space
                    const content = qline.replace(/^\s*>\s?/, '');
                    quoteLines.push(content);
                    i++;
                    continue;
                }
                break;
            }
            blocks.push({ kind: 'blockquote', content: quoteLines.join('\n') });
            continue;
        }
        // Image
        const imgMatch =
            trimmed.match(/^!\[([^\]]*)\]\(([^)]+?)(?:\s+"([^"]*)")?\)$/) ||
            trimmed.match(/^!\[([^\]]*)\]\(([^)]+?)(?:\s+'([^']*)')?\)$/);
        if (imgMatch) {
            let src = imgMatch[2]!.trim();
            if (resolveUrl) {
                src = resolveUrl(src);
            }
            const alt = imgMatch[1] || '';
            const title = imgMatch[3];
            blocks.push({ kind: 'image', src, alt, title, isFigure: true });
            i++;
            continue;
        }
        const paragraph: string[] = [];
        while (i < lines.length && !isBlockStart(lines, i)) {
            paragraph.push(lines[i]!.trim());
            i++;
        }
        blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    }
    return blocks;
}

/** Escapes first, then marks up the already-escaped text — a link's URL and label are both safe. */
function renderInline(text: string, options: MarkdownOptions = {}): string {
    const resolveUrl = options.resolveUrl;
    let html = esc(text);
    // Images
    html = html.replace(
        /!\[([^\]]*)\]\(([^)\s]+?)(?:\s+"([^"]*)")?\)/g,
        (_match, alt: string, src: string, title?: string) => {
            // Groups are from escaped text
            let resolvedSrc = src
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");
            if (resolveUrl) {
                resolvedSrc = resolveUrl(resolvedSrc);
            }
            let altUnesc = alt
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");
            const titleAttr = title ? ` title="${esc(title.replace(/&quot;/g, '"'))}"` : '';
            return media(resolvedSrc, altUnesc, titleAttr);
        },
    );
    html = html.replace(
        /!\[([^\]]*)\]\(([^)\s]+?)(?:\s+'([^']*)')?\)/g,
        (_match, alt: string, src: string, title?: string) => {
            let resolvedSrc = src
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");
            if (resolveUrl) {
                resolvedSrc = resolveUrl(resolvedSrc);
            }
            let altUnesc = alt
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");
            const titleAttr = title ? ` title="${esc(title.replace(/&#39;/g, "'"))}"` : '';
            return media(resolvedSrc, altUnesc, titleAttr);
        },
    );
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+?)(?:\s+"([^"]*)")?\)/g, (_match, label: string, url: string) => {
        let resolvedUrl = url
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
        if (resolveUrl) {
            resolvedUrl = resolveUrl(resolvedUrl);
        }
        return `<a href="${esc(resolvedUrl)}">${label}</a>`;
    });
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+?)(?:\s+'([^']*)')?\)/g, (_match, label: string, url: string) => {
        let resolvedUrl = url
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
        if (resolveUrl) {
            resolvedUrl = resolveUrl(resolvedUrl);
        }
        return `<a href="${esc(resolvedUrl)}">${label}</a>`;
    });
    // Also handle links without title
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
        let resolvedUrl = url
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
        if (resolveUrl) {
            resolvedUrl = resolveUrl(resolvedUrl);
        }
        return `<a href="${esc(resolvedUrl)}">${label}</a>`;
    });
    html = html.replace(/`([^`]+)`/g, (_match, code: string) => `<code>${code}</code>`);
    // Bold first (** takes precedence) - be careful not to break
    html = html.replace(/\*\*([^*]+?)\*\*/g, (_match, bold: string) => `<strong>${bold}</strong>`);
    // Emphasis with * - single asterisks not part of **
    html = html.replace(/(?<!\*)\*([^*\s][^*]*?|[^*\s])\*(?!\*)/g, (_match, content: string) => {
        return `<em>${content}</em>`;
    });
    // Emphasis with _ - must not break snake_case (no word chars immediately adjacent on both sides)
    // Use word boundary checks
    html = html.replace(
        /(^|[^a-zA-Z0-9])_([^_\s][^_]*?|[^_\s])_([^a-zA-Z0-9]|$)/g,
        (_match, p1: string, content: string, p3: string) => {
            return p1 + `<em>${content}</em>` + p3;
        },
    );
    return html;
}

function renderBlock(block: Block, options: MarkdownOptions = {}): string {
    switch (block.kind) {
        case 'heading':
            return `<h${block.level}>${renderInline(block.text, options)}</h${block.level}>`;
        case 'paragraph':
            // Check if paragraph contains only an image
            const imgOnlyMatch =
                block.text.match(/^!\[([^\]]*)\]\(([^)]+?)(?:\s+"([^"]*)")?\)$/) ||
                block.text.match(/^!\[([^\]]*)\]\(([^)]+?)(?:\s+'([^']*)')?\)$/);
            if (imgOnlyMatch) {
                let src = imgOnlyMatch[2]!.trim();
                if (options.resolveUrl) {
                    src = options.resolveUrl(src);
                }
                return figure(src, imgOnlyMatch[1] || '', imgOnlyMatch[3]);
            }
            return `<p>${renderInline(block.text, options)}</p>`;
        case 'list': {
            const tag = block.ordered ? 'ol' : 'ul';
            return `<${tag}>${block.items.map((item) => `<li>${renderInline(item, options)}</li>`).join('')}</${tag}>`;
        }
        case 'table': {
            const head = `<thead><tr>${block.header.map((cell) => `<th>${renderInline(cell, options)}</th>`).join('')}</tr></thead>`;
            const body = `<tbody>${block.rows
                .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell, options)}</td>`).join('')}</tr>`)
                .join('')}</tbody>`;
            return `<table>${head}${body}</table>`;
        }
        case 'hr':
            return '<hr>';
        case 'code': {
            const highlighted = options.highlight?.(block.content, block.lang ?? '');
            if (highlighted !== undefined) {
                return highlighted;
            }
            if (block.lang) {
                return `<pre><code class="language-${esc(block.lang)}">${esc(block.content)}</code></pre>`;
            }
            return `<pre><code>${esc(block.content)}</code></pre>`;
        }
        case 'blockquote': {
            const inner = parseBlocks(block.content, options)
                .map((b) => renderBlock(b, options))
                .join('\n');
            return `<blockquote>${inner}</blockquote>`;
        }
        case 'image': {
            if (block.isFigure) {
                return figure(block.src, block.alt, block.title);
            }
            return media(block.src, block.alt, block.title ? ` title="${esc(block.title)}"` : '');
        }
    }
}

export function renderMarkdown(source: string, options: MarkdownOptions = {}): string {
    return parseBlocks(source, options)
        .map((b) => renderBlock(b, options))
        .join('\n');
}
