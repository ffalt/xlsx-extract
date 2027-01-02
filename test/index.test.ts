import { on, once } from 'node:events';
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

describe('XLSX.stop()', () => {
	const settle = () => new Promise(resolve => setTimeout(resolve, 50));

	function track(xlsx: XLSX) {
		const seen = { sheet: 0, row: 0, cell: 0, error: 0, end: 0 };
		for (const name of Object.keys(seen) as (keyof typeof seen)[]) {
			xlsx.on(name, () => {
				seen[name]++;
			});
		}
		return seen;
	}

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('emits no more rows and a single end when stopped in a row handler', async () => {
		const xlsx = new XLSX().extract(absolutePathXlsx, { sheet_all: true });
		const seen = track(xlsx);
		xlsx.on('row', () => xlsx.stop());
		await once(xlsx, 'end');
		await settle();
		expect(seen).toEqual({ sheet: 1, row: 1, cell: 2, error: 0, end: 1 });
	});

	it('emits end after the running handler is done', async () => {
		const xlsx = new XLSX().extract(absolutePathXlsx);
		const order: string[] = [];
		xlsx.on('end', () => order.push('end'));
		xlsx.on('row', () => {
			xlsx.stop();
			order.push('row');
		});
		await once(xlsx, 'end');
		expect(order).toEqual(['row', 'end']);
	});

	it('emits no cells or rows when stopped in a sheet handler', async () => {
		const xlsx = new XLSX().extract(absolutePathXlsx, { sheet_all: true });
		const seen = track(xlsx);
		xlsx.on('sheet', () => xlsx.stop());
		await once(xlsx, 'end');
		await settle();
		expect(seen).toEqual({ sheet: 1, row: 0, cell: 0, error: 0, end: 1 });
	});

	it('emits only end when stopped right after extract', async () => {
		const xlsx = new XLSX().extract(absolutePathXlsx);
		const seen = track(xlsx);
		xlsx.stop();
		await once(xlsx, 'end');
		await settle();
		expect(seen).toEqual({ sheet: 0, row: 0, cell: 0, error: 0, end: 1 });
	});

	it('closes every file it opened', async () => {
		const open = vi.spyOn(fs, 'open');
		const close = vi.spyOn(fs, 'close');
		const xlsx = new XLSX().extract(absolutePathXlsx, { sheet_all: true });
		xlsx.on('row', () => xlsx.stop());
		await once(xlsx, 'end');
		await settle();
		expect(open).toHaveBeenCalledTimes(2);
		expect(close).toHaveBeenCalledTimes(2);
	});

	it('does nothing when called twice, before extract or after the end', async () => {
		const xlsx = new XLSX();
		const seen = track(xlsx);
		xlsx.stop();
		xlsx.extract(absolutePathXlsx);
		xlsx.once('row', () => {
			xlsx.stop();
			xlsx.stop();
		});
		await once(xlsx, 'end');
		xlsx.stop();
		await settle();
		expect(seen.end).toBe(1);
	});

	it('can extract again after a stop', async () => {
		const xlsx = new XLSX().extract(absolutePathXlsx);
		xlsx.once('row', () => xlsx.stop());
		await once(xlsx, 'end');
		const seen = track(xlsx);
		await once(xlsx.extract(absolutePathXlsx), 'end');
		expect(seen.row).toBe(3);
	});

	it('leaves a valid JSON file with the rows read so far when stopping a convert', async () => {
		const file = tmp.fileSync({ postfix: '.json' });
		const xlsx = new XLSX().convert(absolutePathXlsx, file.name);
		let rows = 0;
		xlsx.on('row', () => {
			if (++rows === 2) {
				xlsx.stop();
			}
		});
		await once(xlsx, 'end');
		expect(JSON.parse(fs.readFileSync(file.name, 'utf-8'))).toEqual([['Item', 'Qty'], ['Bolt', 5]]);
		file.removeCallback();
	});
});

describe('XLSX.pause() and XLSX.resume()', () => {
	const settle = () => new Promise(resolve => setTimeout(resolve, 50));

	function record(xlsx: XLSX) {
		const events: unknown[] = [];
		for (const name of ['sheet', 'row', 'cell', 'error', 'end']) {
			xlsx.on(name, data => events.push([name, data]));
		}
		return events;
	}

	async function readAll(file: string) {
		const xlsx = new XLSX();
		const events = record(xlsx);
		await once(xlsx.extract(file, { sheet_all: true }), 'end');
		return events;
	}

	it('emits nothing while paused', async () => {
		const xlsx = new XLSX();
		const events = record(xlsx);
		xlsx.once('row', () => xlsx.pause());
		xlsx.extract(absolutePathXlsx, { sheet_all: true });
		await once(xlsx, 'row');
		const count = events.length;
		await settle();
		expect(events).toHaveLength(count);
		xlsx.resume();
		await once(xlsx, 'end');
		expect(events).toEqual(await readAll(absolutePathXlsx));
	});

	it.each([absolutePathXlsx, testXlsx])('keeps all events in order when pausing on every row: %s', async file => {
		const xlsx = new XLSX();
		const events = record(xlsx);
		let active = 0;
		let maxActive = 0;
		xlsx.on('row', async () => {
			xlsx.pause();
			maxActive = Math.max(maxActive, ++active);
			await new Promise(resolve => setImmediate(resolve));
			active--;
			xlsx.resume();
		});
		await once(xlsx.extract(file, { sheet_all: true }), 'end');
		expect(maxActive).toBe(1);
		expect(events).toEqual(await readAll(file));
	});

	it('holds back everything when paused right after extract', async () => {
		const xlsx = new XLSX();
		const events = record(xlsx);
		xlsx.extract(absolutePathXlsx, { sheet_all: true }).pause();
		await settle();
		expect(events).toEqual([]);
		xlsx.resume();
		await once(xlsx, 'end');
		expect(events).toEqual(await readAll(absolutePathXlsx));
	});

	it('holds back errors while paused', async () => {
		const xlsx = new XLSX();
		const errors: Error[] = [];
		xlsx.on('error', error => errors.push(error));
		xlsx.extract('missing.xlsx').pause();
		await settle();
		expect(errors).toEqual([]);
		xlsx.resume();
		await new Promise(resolve => xlsx.on('end', resolve));
		expect(errors).toHaveLength(1);
	});

	it('emits only end when stopped while paused', async () => {
		const close = vi.spyOn(fs, 'close');
		const xlsx = new XLSX();
		const events = record(xlsx);
		xlsx.once('row', () => xlsx.pause());
		xlsx.extract(absolutePathXlsx, { sheet_all: true });
		await once(xlsx, 'row');
		await settle();
		const count = events.length;
		xlsx.stop();
		xlsx.resume();
		await settle();
		expect(events.slice(count)).toEqual([['end', undefined]]);
		expect(close).toHaveBeenCalledTimes(2);
		close.mockRestore();
	});

	it('limits the rows waiting in an event iterator with highWaterMark', async () => {
		const xlsx = new XLSX();
		const pause = vi.spyOn(xlsx, 'pause');
		let emitted = 0;
		let used = 0;
		let maxWaiting = 0;
		xlsx.on('row', () => emitted++);
		xlsx.extract(absolutePathXlsx, { sheet_all: true });
		for await (const _ of on(xlsx, 'row', { close: ['end'], highWaterMark: 1 })) {
			used++;
			await new Promise(resolve => setImmediate(resolve));
			maxWaiting = Math.max(maxWaiting, emitted - used);
		}
		expect(used).toBe(5);
		expect(pause).toHaveBeenCalled();
		expect(maxWaiting).toBeLessThanOrEqual(2);
	});

	it('writes the same file when a convert is paused and resumed', async () => {
		const file = tmp.fileSync({ postfix: '.json' });
		const xlsx = new XLSX();
		xlsx.on('row', () => {
			xlsx.pause();
			setImmediate(() => xlsx.resume());
		});
		await once(xlsx.convert(absolutePathXlsx, file.name), 'end');
		expect(JSON.parse(fs.readFileSync(file.name, 'utf-8'))).toEqual([['Item', 'Qty'], ['Bolt', 5], ['Nut', 12]]);
		file.removeCallback();
	});
});
