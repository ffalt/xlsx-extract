import fs from 'node:fs';
import path from 'node:path';
import { types } from 'node:util';
import { Sheet } from '../src/sheet';
import { XLSX } from '../src';
import { IXLSXExtractOptions } from '../src/types';
import { Cell } from '../src/cell';
import tmp from 'tmp';
import { escapeTSV, isValidDate } from '../src/utils';

function collectTestFiles(directories: string[], rootDir: string, testSingleFile?: string): string[] {
	const files: string[] = [];
	for (const dir of directories) {
		const files1 = fs.readdirSync(path.join(rootDir, dir));
		for (const f of files1) {
			if (['.xlsx'].includes(path.extname(f).toLowerCase())) {
				const stat = fs.lstatSync(path.join(rootDir, dir, f));
				if (!stat.isDirectory() &&
					(!testSingleFile || path.join(dir, f).includes(testSingleFile))
				) {
					files.push(path.join(dir, f));
				}
			}
		}
	}
	return files;
}

const testFiles: string[] = collectTestFiles(['fixtures', 'fixtures/sheetjs_test_files'], __dirname);

interface IXLSXSpecCell {
	raw?: string;
	val?: any;
	typ?: any;
	fmt?: any;
	fmt_typ?: any;
}

interface IXLSXSpecSheet {
	nr: string;
	name: string;
	id: string;
	rid: string;
	rows?: IXLSXSpecCell[][];
}

interface IXLSXSpec {
	description: string;
	workfolder?: string;
	sheets?: IXLSXSpecSheet[];
	error?: boolean;
}

interface IXLSXDataSheet extends Sheet {
	rows: { cells: Cell[] }[];
}

interface IXLSXData {
	sheets: IXLSXDataSheet[];
}

function waitForEnd(xlsx: XLSX): Promise<void> {
	return new Promise((resolve, reject) => {
		let error: Error | undefined;
		xlsx
			.on('error', error_ => {
				error = error_;
			})
			.on('end', () => {
				if (error) {
					reject(error);
				} else {
					resolve();
				}
			});
	});
}

async function convertToTsv(filename: string, options: IXLSXExtractOptions): Promise<string> {
	const file = tmp.fileSync();
	fs.unlinkSync(file.name);
	await waitForEnd(new XLSX().convert(filename, file.name, options));
	expect(fs.existsSync(file.name), 'file not written').toBe(true);
	const tsv = fs.readFileSync(file.name).toString();
	file.removeCallback();
	return tsv;
}

async function readFile(filename: string, options: IXLSXExtractOptions): Promise<IXLSXData> {
	const xlsx: IXLSXData = {
		sheets: []
	};

	await waitForEnd(new XLSX().extract(filename, Object.assign({ format: 'obj', include_empty_rows: true }, options))
		.on('sheet', sheet => {
			sheet.rows = [];
			xlsx.sheets.push(sheet);
		})
		.on('row', row => {
			if (xlsx.sheets.length > 0) {
				xlsx.sheets[xlsx.sheets.length - 1].rows.push(row);
			}
		}));
	return xlsx;
}

function compareSheet(filename: string, specsheet: IXLSXSpecSheet, sheet?: IXLSXDataSheet) {
	expect(sheet).toBeDefined();
	if (!sheet) {
		return;
	}

	expect({ ...sheet, rows: [] }, 'Sheets not equal').toEqual({ ...specsheet, rows: [] });
	if (sheet.rows.length !== (specsheet.rows ? specsheet.rows.length : 0)) {
		console.log(sheet, specsheet);
	}
	expect(sheet.rows.length, 'Invalid sheet row count').toBe(specsheet.rows ? specsheet.rows.length : 0);
	if (!specsheet.rows) {
		return;
	}
	for (const [index, specrow] of specsheet.rows.entries()) {
		const sheetrow = sheet.rows[index].cells.map((cell: Cell) => {
			const def: IXLSXSpecCell = {};
			const fmt = cell.getEffectiveNumFormat();
			if (fmt) {
				def.fmt = fmt.fmt;
				def.fmt_typ = fmt.fmt_type;
			}
			if (cell.typ) {
				def.typ = cell.typ;
			}
			if (cell.raw) {
				def.raw = cell.raw;
			}
			if (cell.raw && cell.val !== cell.raw) {
				def.val = cell.val;
				if (isValidDate(def.val)) {
					def.val = def.val.toISOString();
				}
			}
			return def;
		});
		expect(sheetrow, 'Row not equal').toEqual(specrow);
	}
}

function toSpec(xlsx: IXLSXData, filename: string) {
	if (fs.existsSync(filename + '.spec.json')) {
		return;
	}
	const spec = {
		description: 'must be manually compared',
		sheets: xlsx.sheets.map(sheet => {
			return {
				'name': sheet.name,
				'nr': sheet.nr,
				'id': sheet.id,
				'rid': sheet.rid,
				'rows': sheet.rows.map(r => {
					return r.cells.map((cell: Cell) => {
						const def: IXLSXSpecCell = {};
						const fmt = cell.getEffectiveNumFormat();
						if (fmt) {
							def.fmt = fmt.fmt;
							def.fmt_typ = fmt.fmt_type;
						}
						if (cell.typ) {
							def.typ = cell.typ;
						}
						if (cell.raw) {
							def.raw = cell.raw;
						}
						if (cell.raw && cell.val !== cell.raw) {
							def.val = cell.val;
							if (types.isDate(def.val)) {
								def.val = isValidDate(def.val) ? def.val.toISOString() : def.val.toString();
							}
						}
						return def;
					});
				})
			};
		})
	};

	const compact = JSON.stringify(spec).replaceAll('],[', '],\n\t\t\t[')
		.replaceAll('"sheets":[{', '\n\t"sheets": [\n\t{\n\t\t')
		.replaceAll('"rows":[', '\n\t\t"rows": [\n\t\t\t')
		.replaceAll('}]]},', '}]\n\t\t]\n\t},\n\t')
		.replaceAll('{"name"', '{\n\t\t"name"')
		.replaceAll(']]}]}', ']\n\t\t]\n\t}\n\t]\n}')
	;
	fs.writeFileSync(filename + '.spec.json', compact);
}

function compareSpec(filename: string, xlsx: IXLSXData, spec: IXLSXSpec) {
	const specsheets = (spec.sheets || []);
	expect(xlsx.sheets.length, 'Invalid sheet count').toBe(specsheets.length);
	for (const specsheet of specsheets) {
		compareSheet(filename, specsheet, xlsx.sheets.find(s => s.nr === specsheet.nr));
	}
}

function compareSingleSpec(filename: string, xlsx: IXLSXData, specsheet: IXLSXSpecSheet) {
	expect(xlsx.sheets.length, 'Invalid sheet count, should be 1').toBe(1);
	compareSheet(filename, specsheet, xlsx.sheets[0]);
}

function defToTSV(specSheet: IXLSXSpecSheet, options: IXLSXExtractOptions) {
	return (specSheet.rows || []).map(row => {
		return row.map(cell => {
			if (cell.typ === 'b') {
				return cell.val ? 'true' : 'false';
			}
			return escapeTSV((cell.val || cell.raw || '').toString(), options);
		}).join(options.tsv_delimiter);
	}).join(options.tsv_endofline) + ((specSheet.rows || []).length > 0 ? options.tsv_endofline : '');
}

describe('xlsx', () => {
	for (const testfile of testFiles) {
		const sourcefile = path.join(__dirname, testfile);
		if (!fs.existsSync(sourcefile + '.spec.json')) {
			readFile(sourcefile, { sheet_all: true }).then(xlsx => toSpec(xlsx, sourcefile), () => undefined);
			continue;
		}
		const spec: IXLSXSpec = JSON.parse(fs.readFileSync(sourcefile + '.spec.json').toString());
		const workfolder: string | undefined = spec.workfolder;
		if (spec.error) {
			describe(spec.description + ' - ' + testfile, () => {
				it('should fail according to spec', async () => {
					await expect(readFile(sourcefile, { sheet_all: true, workfolder })).rejects.toThrow();
				});
			});
		} else {
			describe(spec.description + ' - ' + testfile, () => {
				it('should read and compare according to spec', async () => {
					const xlsx = await readFile(sourcefile, { sheet_all: true, workfolder });
					compareSpec(sourcefile, xlsx, spec);
				});
				for (const specSheet of (spec.sheets ?? [])) {
					it('should read the sheet ' + specSheet.nr + ' by number: ' + specSheet.nr, async () => {
						const xlsx = await readFile(sourcefile, { sheet_nr: specSheet.nr, workfolder });
						compareSingleSpec(sourcefile, xlsx, specSheet);
					});
					it('should read the sheet ' + specSheet.nr + ' by name: ' + specSheet.name, async () => {
						const xlsx = await readFile(sourcefile, { sheet_name: specSheet.name, workfolder });
						compareSingleSpec(sourcefile, xlsx, specSheet);
					});
					it('should read the sheet ' + specSheet.nr + ' by id: ' + specSheet.id, async () => {
						const xlsx = await readFile(sourcefile, { sheet_id: specSheet.id, workfolder });
						compareSingleSpec(sourcefile, xlsx, specSheet);
					});
					it('should read the sheet ' + specSheet.nr + ' by rid: ' + specSheet.rid, async () => {
						const xlsx = await readFile(sourcefile, { sheet_rid: specSheet.rid, workfolder });
						compareSingleSpec(sourcefile, xlsx, specSheet);
					});
					it('should read the sheet ' + specSheet.nr + ' ignoring the first line', async () => {
						const xlsx = await readFile(sourcefile, { sheet_rid: specSheet.rid, ignore_header: 1, workfolder });
						const specSheetLimited: IXLSXSpecSheet = {
							nr: specSheet.nr,
							name: specSheet.name,
							id: specSheet.id,
							rid: specSheet.rid,
							rows: specSheet.rows ? specSheet.rows.slice(1) : []
						};
						compareSingleSpec(sourcefile, xlsx, specSheetLimited);
					});
					it('should read the sheet ' + specSheet.nr + ' ignoring the two lines', async () => {
						const xlsx = await readFile(sourcefile, { sheet_rid: specSheet.rid, ignore_header: 2, workfolder });
						const specSheetLimited: IXLSXSpecSheet = {
							nr: specSheet.nr,
							name: specSheet.name,
							id: specSheet.id,
							rid: specSheet.rid,
							rows: specSheet.rows ? specSheet.rows.slice(2) : []
						};
						compareSingleSpec(sourcefile, xlsx, specSheetLimited);
					});
					it('should read the sheet ' + specSheet.nr + ' with empty rows filtered', async () => {
						const xlsx = await readFile(sourcefile, { sheet_rid: specSheet.rid, include_empty_rows: false, workfolder });
						const specSheetLimited: IXLSXSpecSheet = {
							nr: specSheet.nr,
							name: specSheet.name,
							id: specSheet.id,
							rid: specSheet.rid,
							rows: specSheet.rows ? specSheet.rows.filter(r => r.length > 0) : []
						};
						compareSingleSpec(sourcefile, xlsx, specSheetLimited);
					});
					it('should read the sheet ' + specSheet.nr + ' ignoring the first line and empty rows filtered', async () => {
						const xlsx = await readFile(sourcefile, { sheet_rid: specSheet.rid, ignore_header: 1, include_empty_rows: false, workfolder });
						const specSheetLimited: IXLSXSpecSheet = {
							nr: specSheet.nr,
							name: specSheet.name,
							id: specSheet.id,
							rid: specSheet.rid,
							rows: specSheet.rows ? specSheet.rows.filter(r => r.length > 0).slice(1) : []
						};
						compareSingleSpec(sourcefile, xlsx, specSheetLimited);
					});
					it('should read the sheet ' + specSheet.nr + ' ignoring the first two lines and empty rows filtered', async () => {
						const xlsx = await readFile(sourcefile, { sheet_rid: specSheet.rid, ignore_header: 2, include_empty_rows: false, workfolder });
						const specSheetLimited: IXLSXSpecSheet = {
							nr: specSheet.nr,
							name: specSheet.name,
							id: specSheet.id,
							rid: specSheet.rid,
							rows: specSheet.rows ? specSheet.rows.filter(r => r.length > 0).slice(2) : []
						};
						compareSingleSpec(sourcefile, xlsx, specSheetLimited);
					});
					it('should convert to tsv', async () => {
						const options: IXLSXExtractOptions = {
							sheet_rid: specSheet.rid,
							include_empty_rows: true,
							tsv_delimiter: '\t',
							tsv_endofline: '\n',
							tsv_float_comma: false,
							workfolder
						};
						const tsv = await convertToTsv(sourcefile, options);
						expect(tsv, 'Invalid tsv').toBe(defToTSV(specSheet, options));
					});
				}
			});
		}
	}
});
