import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const utilsUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'lib', 'utils.js')).href;

const dates = [
	{ name: 'time only', serial: 0.5, expected: '1899-12-31T12:00:00' },
	{ name: 'first day', serial: 1, expected: '1900-01-01T00:00:00' },
	{ name: 'Berlin clocks go forward', serial: 46_110.5, expected: '2026-03-29T12:00:00' },
	{ name: 'Berlin clocks go back', serial: 46_320.5, expected: '2026-10-25T12:00:00' },
	{ name: 'New York clocks go forward', serial: 46_089.5, expected: '2026-03-08T12:00:00' },
	{ name: 'New York clocks go back', serial: 46_327.5, expected: '2026-11-01T12:00:00' }
];

function convertInTimezone(timezone: string): { utc: string; local: string }[] {
	const script = `
		import { xlsx_date } from ${JSON.stringify(utilsUrl)};
		const pad = n => String(n).padStart(2, '0');
		const utc = d => d.toISOString().slice(0, 19);
		const local = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
			'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
		const serials = ${JSON.stringify(dates.map(d => d.serial))};
		console.log(JSON.stringify(serials.map(s => ({
			utc: utc(xlsx_date(s, false, false)),
			local: local(xlsx_date(s, false, true))
		}))));
	`;
	const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
		encoding: 'utf8',
		env: { ...process.env, TZ: timezone }
	});
	expect(result.stderr).toBe('');
	return JSON.parse(result.stdout);
}

describe.each(['UTC', 'Asia/Kolkata', 'Europe/Berlin', 'America/New_York'])('xlsx_date in %s', timezone => {
	const named = (values: string[]) => dates.map((d, index) => `${d.name}: ${values[index]}`);
	const expected = named(dates.map(d => d.expected));

	it('converts to the same UTC date in every timezone', () => {
		expect(named(convertInTimezone(timezone).map(r => r.utc))).toEqual(expected);
	});

	it('keeps the local wall clock time when ignoring the timezone', () => {
		expect(named(convertInTimezone(timezone).map(r => r.local))).toEqual(expected);
	});
});
