import stream from 'node:stream';
import sax from 'sax';

function lowerFudge(obj: Record<string, string>): Record<string, string> {
	const result: Record<string, string> = {};
	for (const [key, value] of Object.entries(obj)) {
		result[key.toLowerCase()] = value;
	}
	return result;
}

export interface ISaxParser {
	onStartElement(notify: (name: string, attributes: Record<string, string | undefined>) => void): ISaxParser;

	onEndElement(notify: (name: string) => void): ISaxParser;

	onText(notify: (txt: string) => void): ISaxParser;

	onClose(notify: (error?: Error) => void): ISaxParser;

	piper(): stream.Writable;
}

export class SaxSax implements ISaxParser {
	private parser = sax.parser(false, { lowercase: true });
	private error?: Error;
	private writable = new stream.Writable({
		write: (chunk: Buffer, _encoding, callback) => {
			this.parser.write(chunk);
			this.whenReady(() => {
				callback(this.error);
			});
		},
		final: callback => {
			this.parser.close();
			this.whenReady(() => {
				callback(this.error);
			});
		}
	});

	constructor(private whenReady: (callback: () => void) => void = callback => {
		callback();
	}) {
		this.parser.onerror = error => {
			this.error ??= error;
		};
	}

	onStartElement(notify: (name: string, attributes: Record<string, string | undefined>) => void): ISaxParser {
		this.parser.onopentag = node => {
			notify(node.name.toLowerCase(), lowerFudge(node.attributes));
		};
		return this;
	}

	onEndElement(notify: (name: string) => void): ISaxParser {
		this.parser.onclosetag = name => {
			notify(name.toLowerCase());
		};
		return this;
	}

	onText(notify: (txt: string) => void): ISaxParser {
		this.parser.ontext = notify;
		return this;
	}

	onClose(notify: (error?: Error) => void): ISaxParser {
		this.writable.on('error', notify);
		this.writable.on('finish', () => {
			notify();
		});
		return this;
	}

	piper(): stream.Writable {
		return this.writable;
	}
}
