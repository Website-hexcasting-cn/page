#!/usr/bin/env node
// 为已有 public/pattern-data/patterns.json 补 canonicalKey / 拼音 / meta.schemaVersion
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import { enrichPattern, PATTERN_SCHEMA_VERSION } from '../src/lib/patternEnrich.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'public', 'pattern-data');
const patterns = JSON.parse(readFileSync(join(DIR, 'patterns.json'), 'utf8'));
const enriched = patterns.map((p) => enrichPattern(p, { pinyinFn: pinyin }));
writeFileSync(join(DIR, 'patterns.json'), JSON.stringify(enriched));
const meta = JSON.parse(readFileSync(join(DIR, 'meta.json'), 'utf8'));
meta.schemaVersion = PATTERN_SCHEMA_VERSION;
writeFileSync(join(DIR, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(`[enrich-pattern-data] ${enriched.length} patterns, schema v${PATTERN_SCHEMA_VERSION}`);