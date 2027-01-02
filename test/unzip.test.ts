import { YauzlUnzipEntry } from '../src/unzip';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';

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
});
