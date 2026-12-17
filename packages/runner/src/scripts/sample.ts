import { writeSample } from '../dashboard/sample.ts';

const dir = process.argv[2];
if (!dir) throw new Error('usage: sample.ts <folder for the data>');
const runs = await writeSample(dir);
console.log(`${runs.length} sample runs written into ${dir}`);
