#!/usr/bin/env node
// 调用 @hexcasting-cn/book-scraper 三层管线抓取全量图案、手册介绍与非图案手册章节索引
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScraper } from '@hexcasting-cn/book-scraper';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'pattern-data');

const ifMissing = process.argv.includes('--if-missing');
const booksOnly = process.argv.includes('--books-only');
const pkgArg = process.argv.find((a) => a.startsWith('--pkgs='));
const pkgFilter = pkgArg ? new Set(pkgArg.slice('--pkgs='.length).split(',').filter(Boolean)) : null;

await runScraper({ outDir: OUT_DIR, ifMissing, booksOnly, pkgFilter, concurrency: 5 });
