import { once } from 'node:events';
import path from 'node:path';
import fs from 'node:fs';
import tmp from 'tmp';
import { XLSX } from '../src';

const testXlsx = path.join(__dirname, 'fixtures', 'test.xlsx');
const fakeXlsx = path.join(__dirname, 'fixtures', 'fake.xlsx');
const absolutePathXlsx = path.join(__dirname, 'fixtures', 'openpyxl', 'absolute_path.xlsx');

describe('XLSX.convert()', () => {
	it('writes TSV output to a file', async () => {
		const file = tmp.fileSync({ postfix: '.tsv' });
		await once(new XLSX().convert(testXlsx, file.name, { format: 'tsv', tsv_endofline: '\n' }), 'end');
		const content = fs.readFileSync(file.name, 'utf-8');
		expect(content.length).toBeGreaterThan(0);
		file.removeCallback();
	});

	it('auto-detects JSON format from .json extension and wraps output in brackets', async () => {
		const file = tmp.fileSync({ postfix: '.json' });
		const rows: string[] = [];
		const xlsx = new XLSX()
			.convert(testXlsx, file.name)
			.on('row', r => rows.push(r as string));
		await once(xlsx, 'end');
		const content = fs.readFileSync(file.name, 'utf-8').trim();
		expect(content.startsWith('[')).toBe(true);
		expect(content.endsWith(']')).toBe(true);
		expect(rows.length).toBeGreaterThan(1);
		file.removeCallback();
	});

	it('emits error event when the XLSX file is invalid', async () => {
		const file = tmp.fileSync({ postfix: '.tsv' });
		const errors: Error[] = [];
		const xlsx = new XLSX()
			.convert(fakeXlsx, file.name, { format: 'tsv' })
			.on('error', err => errors.push(err));
		await new Promise(resolve => xlsx.on('end', resolve));
		expect(errors.length).toBeGreaterThan(0);
		file.removeCallback();
	});
});

describe('XLSX.extract()', () => {
	it('reads sheets with an absolute path in the workbook relations', async () => {
		const rows: unknown[] = [];
		const xlsx = new XLSX()
			.extract(absolutePathXlsx, { sheet_all: true })
			.on('row', row => rows.push(row));
		await once(xlsx, 'end');
		expect(rows).toEqual([['Item', 'Qty'], ['Bolt', 5], ['Nut', 12], ['Order', 'Qty'], ['PO-1', 3]]);
	});
});
