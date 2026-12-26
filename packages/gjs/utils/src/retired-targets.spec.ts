import { describe, expect, it } from '@gjsify/unit';
import { loadOptionalNativeModule, type GiImportsView } from './native-library.js';
import { hostRetirableTarget, RetiredTargetError, retiredTargetError, retiredTargetNotice } from './retired-targets.js';

const absent = Object.defineProperty({}, 'GjsifyTls', {
    get() {
        throw new Error("Typelib file for namespace 'GjsifyTls' (any version) not found");
    },
}) as GiImportsView;

export default async () => {
    await describe('retired targets', async () => {
        await it('names the target, the way out and the last version that has it', async () => {
            const notice = retiredTargetNotice('darwin-x64') ?? '';
            for (const part of ['Intel macOS', 'darwin-x64', 'Apple-silicon', '0.64.75', 'ADR 0161']) {
                expect(notice).toContain(part);
            }
        });

        await it('says nothing about a supported, an unknown or an undetermined target', async () => {
            for (const target of ['darwin-arm64', 'linux-x64', 'win32-x64', 'toString', undefined]) {
                expect(retiredTargetNotice(target)).toBeNull();
            }
        });

        await it('is null on the hosts the suite runs on', async () => {
            expect(retiredTargetNotice(hostRetirableTarget())).toBeNull();
        });

        await it('keeps the load failure as the cause', async () => {
            const cause = new Error('not found');
            expect(retiredTargetError('GjsifyTls', cause, 'darwin-x64')?.cause).toBe(cause);
        });
    });

    await describe('loadOptionalNativeModule on a retired target', async () => {
        await it('throws for a gjsify bridge instead of reporting it absent', async () => {
            let thrown: unknown;
            try {
                loadOptionalNativeModule('GjsifyTls', ['Tls'], absent, () => 'darwin-x64');
            } catch (error) {
                thrown = error;
            }
            expect(thrown instanceof RetiredTargetError).toBe(true);
            expect((thrown as Error).message).toContain('GjsifyTls: Intel macOS');
        });

        await it('still reports it absent on Apple silicon', async () => {
            expect(loadOptionalNativeModule('GjsifyTls', ['Tls'], absent, () => 'darwin-arm64').module).toBeNull();
        });

        await it('accepts a bridge built for the host by hand', async () => {
            const gi = { GjsifyTls: { Tls: {} } } as unknown as GiImportsView;
            const { module } = loadOptionalNativeModule('GjsifyTls', ['Tls'], gi, () => 'darwin-x64');
            expect(module).toBeDefined();
        });

        await it("leaves another project's optional namespace alone", async () => {
            const { module, error } = loadOptionalNativeModule('Spiel', [], {} as GiImportsView, () => 'darwin-x64');
            expect(module).toBeNull();
            expect(error?.message).toBe('Spiel: typelib not found');
        });
    });
};
