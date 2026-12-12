import { describe, expect, it } from '@gjsify/unit';

import { renderMarkdown } from './markdown.js';

export default async () => {
    await describe('renderMarkdown', async () => {
        await it('shifts heading levels up by one, since the page already has its own h1', async () => {
            expect(renderMarkdown('# Title\n\n## Section\n\n### Sub')).toBe(
                '<h2>Title</h2>\n<h3>Section</h3>\n<h4>Sub</h4>',
            );
        });

        await it('joins wrapped lines of one paragraph, and separates two on a blank line', async () => {
            expect(renderMarkdown('one line\nwrapped onto a second\n\na new paragraph')).toBe(
                '<p>one line wrapped onto a second</p>\n<p>a new paragraph</p>',
            );
        });

        await it('renders ordered and unordered lists', async () => {
            expect(renderMarkdown('- a\n- b')).toBe('<ul><li>a</li><li>b</li></ul>');
            expect(renderMarkdown('1. first\n2. second')).toBe('<ol><li>first</li><li>second</li></ol>');
        });

        await it('keeps an indented line wrapped under a list item in that item', async () => {
            expect(renderMarkdown('- one item\n  wrapped\n- two\n\nafter')).toBe(
                '<ul><li>one item wrapped</li><li>two</li></ul>\n<p>after</p>',
            );
        });

        await it('renders a GFM pipe table', async () => {
            expect(renderMarkdown('| A | B |\n|---|---|\n| 1 | 2 |')).toBe(
                '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
            );
        });

        await it('renders a horizontal rule', async () => {
            expect(renderMarkdown('above\n\n---\n\nbelow')).toBe('<p>above</p>\n<hr>\n<p>below</p>');
        });

        await it('renders inline links, bold and code, applied to already-escaped text', async () => {
            expect(renderMarkdown('See [the code](https://example.org/x?a=1&b=2).')).toBe(
                '<p>See <a href="https://example.org/x?a=1&amp;b=2">the code</a>.</p>',
            );
            expect(renderMarkdown('**bold** and `code`')).toBe('<p><strong>bold</strong> and <code>code</code></p>');
        });

        await it('renders a standalone image as a figure, captioned by its title', async () => {
            expect(renderMarkdown('![A robot](robot.webp "Under the door")')).toBe(
                '<figure><img src="robot.webp" alt="A robot" loading="lazy" title="Under the door"><figcaption>Under the door</figcaption></figure>',
            );
        });

        await it('plays image syntax pointing at an audio file, in a captioned figure', async () => {
            expect(renderMarkdown('![Lifted up](clips/41.mp3 "He wants down")')).toBe(
                '<figure class="audio"><audio controls preload="none" src="clips/41.mp3" aria-label="Lifted up" title="He wants down"></audio><figcaption>He wants down</figcaption></figure>',
            );
            expect(renderMarkdown('![](41.OGG)')).toBe(
                '<figure class="audio"><audio controls preload="none" src="41.OGG"></audio></figure>',
            );
        });

        await it('tells audio by the path alone, ignoring a query or hash', async () => {
            expect(renderMarkdown('![Clip](https://example.org/a.opus?v=2)')).toContain('<audio controls');
            expect(renderMarkdown('![Clip](https://example.org/a.png?x=.mp3)')).toContain('<img src=');
        });

        await it('plays an audio file inline, without a figure', async () => {
            expect(renderMarkdown('Listen: ![Clip](a.m4a) now')).toBe(
                '<p>Listen: <audio controls preload="none" src="a.m4a" aria-label="Clip"></audio> now</p>',
            );
        });

        await it('resolves and escapes an audio source like an image source', async () => {
            const html = renderMarkdown('![Say "hi" <now>](a.wav "<b>")', { resolveUrl: (url) => `/blog/2026/${url}` });
            expect(html).toBe(
                '<figure class="audio"><audio controls preload="none" src="/blog/2026/a.wav" aria-label="Say &quot;hi&quot; &lt;now&gt;" title="&lt;b&gt;"></audio><figcaption>&lt;b&gt;</figcaption></figure>',
            );
        });

        await it('escapes HTML in the source, never renders it', async () => {
            expect(renderMarkdown('<script>alert(1)</script>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
        });

        await it('handles a fenced code block when no highlighter is asked for', async () => {
            const source = '```ts\nconst x: number = 1;\n```';
            expect(renderMarkdown(source)).toBe('<pre><code class="language-ts">const x: number = 1;</code></pre>');
            expect(renderMarkdown(source, {})).toBe(renderMarkdown(source));
        });

        await it('replaces a code block with the hook’s HTML, inserted as markup rather than escaped', async () => {
            const seen: [string, string][] = [];
            const html = renderMarkdown('```ts\na < b & c\n```', {
                highlight: (code, lang) => {
                    seen.push([code, lang]);
                    return `<pre class="hl"><code>${code.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</code></pre>`;
                },
            });
            expect(seen).toStrictEqual([['a < b & c', 'ts']]);
            expect(html).toBe('<pre class="hl"><code>a &lt; b &amp; c</code></pre>');
        });

        await it('keeps the plain block when the hook declines, with or without a language', async () => {
            const decline = () => undefined;
            expect(renderMarkdown('```blp\nusing Gtk 4.0;\n```', { highlight: decline })).toBe(
                '<pre><code class="language-blp">using Gtk 4.0;</code></pre>',
            );
            expect(renderMarkdown('```\nplain\n```', { highlight: decline })).toBe('<pre><code>plain</code></pre>');
        });

        await it('passes the info string as-is and an empty language when the fence names none', async () => {
            const langs: string[] = [];
            renderMarkdown('```sh title=demo\nls\n```\n\n```\nnone\n```', {
                highlight: (_code, lang) => {
                    langs.push(lang);
                    return undefined;
                },
            });
            expect(langs).toStrictEqual(['sh title=demo', '']);
        });
    });
};
