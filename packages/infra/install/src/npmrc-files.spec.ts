import { describe, expect, it } from '@gjsify/unit';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readNpmrcFiles } from './npmrc-files.js';

export default async () => {
    await describe('readNpmrcFiles', async () => {
        const read = (texts: string[], onMalformed?: (file: string) => void) => {
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-npmrc-'));
            try {
                const files = texts.map((text, i) => {
                    writeFileSync(join(dir, `${i}`), text);
                    return join(dir, `${i}`);
                });
                return readNpmrcFiles([...files, join(dir, 'missing')], onMalformed);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        };
        const USER = [
            'registry=https://user.example/',
            '//user.example/:_authToken=user-token',
            '//basic.example/:username=me',
            '//basic.example/:_password=cHc=',
            '@a:registry=https://a.example/',
        ].join('\n');

        await it('keeps the registry and credentials a later file does not mention', () => {
            expect(read([USER, '@b:registry=https://b.example/'])).toStrictEqual({
                registry: 'https://user.example/',
                scopes: { '@a': 'https://a.example/', '@b': 'https://b.example/' },
                authTokens: { '//user.example': 'user-token' },
                basicAuth: { '//basic.example': { username: 'me', password: 'pw' } },
            });
        });

        await it('lets a later file win for the keys it sets', () => {
            const merged = read([USER, 'registry=https://project.example\n//user.example/:_authToken=project-token']);
            expect(merged.registry).toBe('https://project.example/');
            expect(merged.authTokens).toStrictEqual({ '//user.example': 'project-token' });
        });

        await it('leaves out a malformed file and names it', () => {
            const malformed: string[] = [];
            const merged = read([USER, '//x.example/:_password=%%%'], (file) => malformed.push(file));
            expect(merged.registry).toBe('https://user.example/');
            expect(malformed.length).toBe(1);
        });
    });
};
