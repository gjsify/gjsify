import process from 'node:process';
import { runRelay } from './cli.js';

process.exit(await runRelay(process.argv.slice(2)));
