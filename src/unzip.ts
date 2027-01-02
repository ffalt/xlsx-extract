import stream from 'node:stream';
import yauzl, { Entry } from 'yauzl';

export interface IUnzipEntry {
	path: string;

	pipe(piper: stream.Writable): void;

	ignore(): void;
}

export interface IUnzip {
	read(filename: string, onEntry: (entry: IUnzipEntry) => void, onError: (error: Error) => void, onClose: () => void): void;

	close(): void;
}

export class YauzlUnzipEntry implements IUnzipEntry {
	private readStream?: stream.Readable;
	private destroyed = false;
	path: string;

	constructor(private entry: yauzl.Entry, private zipfile: yauzl.ZipFile) {
		this.path = entry.fileName;
	}

	public pipe(piper: stream.Writable): void {
		if (this.destroyed) {
			return;
		}
		this.zipfile.openReadStream(this.entry, (error, readStream) => {
			if (error) {
				piper.destroy(error);
				return;
			}
			if (this.destroyed) {
				readStream.destroy();
				return;
			}
			this.readStream = readStream;
			piper.on('finish', () => {
				if (!this.destroyed) {
					this.zipfile.readEntry();
				}
			});
			readStream.pipe(piper);
		});
	}

	public ignore(): void {
		this.zipfile.readEntry();
	}

	public destroy(): void {
		this.destroyed = true;
		this.readStream?.destroy();
	}
}

export class YauzlUnzip implements IUnzip {
	private zipFile?: yauzl.ZipFile;
	private entry?: YauzlUnzipEntry;
	private closed = false;

	public read(
		filename: string,
		onEntry: (entry: IUnzipEntry) => void,
		onError: (error: Error) => void,
		onClose: () => void
	): void {
		yauzl.open(filename, { lazyEntries: true, autoClose: true }, (error, zipFile) => {
			if (error) {
				onError(error);
				return;
			}
			if (this.closed) {
				zipFile.close();
				return;
			}
			this.zipFile = zipFile;
			zipFile.on('error', (error2: Error) => {
				onError(error2);
			});
			zipFile.on('entry', (entry: Entry) => {
				if (this.closed) {
					return;
				}
				if (entry.fileName.endsWith('/')) {
					// Directory file names end with '/'.
					// Note that entries for directories themselves are optional.
					// An entry's fileName implicitly requires its parent directories to exist.
					zipFile.readEntry();
				} else {
					this.entry = new YauzlUnzipEntry(entry, zipFile);
					onEntry(this.entry);
				}
			});
			zipFile.once('end', () => {
				onClose();
			});
			zipFile.readEntry();
		});
	}

	public close(): void {
		this.closed = true;
		this.entry?.destroy();
		this.zipFile?.close();
	}
}
