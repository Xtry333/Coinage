import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

describe('unbundled TypeORM CLI', () => {
    it('loads the datasource, entity metadata and migrations with plain ts-node and no alias resolver', () => {
        const root = resolve(__dirname, '../../../..');
        const result = spawnSync(
            process.execPath,
            [
                '--require',
                'ts-node/register',
                '--eval',
                `
                const { CommandUtils } = require('typeorm/commands/CommandUtils');
                (async () => {
                    const source = await CommandUtils.loadDataSource(process.argv[1]);
                    // Only build metadata: never initialize a connection or apply migrations.
                    await source.buildMetadatas();
                    process.stdout.write(JSON.stringify({
                        initialized: source.isInitialized,
                        tables: source.entityMetadatas.map((metadata) => metadata.tableName),
                        migrations: source.migrations.map((migration) => migration.constructor.name),
                    }));
                })().catch((error) => {
                    console.error(error);
                    process.exitCode = 1;
                });
            `,
                join(__dirname, 'typeorm.config.ts'),
            ],
            {
                cwd: root,
                encoding: 'utf8',
                timeout: 30000,
                env: {
                    ...process.env,
                    NODE_OPTIONS: '',
                    NODE_PATH: '',
                    TS_NODE_PROJECT: join(root, 'tsconfig.json'),
                    TS_NODE_TRANSPILE_ONLY: 'false',
                },
            },
        );
        expect(result.error).toBeUndefined();
        if (result.status !== 0) throw new Error(`TypeORM CLI loading failed:\n${result.stderr || result.stdout}`);
        const loaded = JSON.parse(result.stdout) as { initialized: boolean; tables: string[]; migrations: string[] };
        expect(loaded.initialized).toBe(false);
        expect(loaded.tables).toEqual(expect.arrayContaining(['product_packaging', 'packaging_measurement']));
        expect(loaded.migrations).toContain('AddOptionalPackagingMeasurements1795900000000');
        expect(loaded.migrations).toContain('RetireLegacySizing1795996801000');
    }, 35000);
});
