import { YauzlUnzipEntry } from '../src/unzip';
import { once } from 'node:events';
import { PassThrough, Writable } from 'node:stream';

describe('YauzlUnzipEntry', () => {
	it('destroys the piper with the error when openReadStream fails', async () => {
		const expectedError = new Error('stream open error');
		const mockZipFile = {
			openReadStream: (_entry: any, callback: (err: Error | null, stream?: any) => void) => {
				callback(expectedError);
			}
		};
		const entry = new YauzlUnzipEntry({} as any, mockZipFile as any);
		const piper = new PassThrough();
		const piperError = once(piper, 'error');
		entry.pipe(piper);
		const [error] = await piperError;
		expect(error).toBe(expectedError);
	});

	it('reads the next entry only after the piper has finished', async () => {
		const source = new PassThrough();
		const readEntry = vi.fn();
		const mockZipFile = {
			readEntry,
			openReadStream: (_entry: any, callback: (err: Error | null, stream?: any) => void) => {
				callback(null, source);
			}
		};
		let finishWrite = () => {};
		const piper = new Writable({
			write: (_chunk, _encoding, callback) => {
				finishWrite = callback;
			}
		});
		new YauzlUnzipEntry({} as any, mockZipFile as any).pipe(piper);
		const sourceEnd = once(source, 'end');
		source.end('data');
		await sourceEnd;
		expect(readEntry).not.toHaveBeenCalled();
		const finished = once(piper, 'finish');
		finishWrite();
		await finished;
		expect(readEntry).toHaveBeenCalledTimes(1);
	});
});
