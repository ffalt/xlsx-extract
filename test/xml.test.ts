import { SaxSax } from '../src/xml';

async function parse(...chunks: (string | Buffer)[]) {
	const events: string[] = [];
	const closes: (Error | undefined)[] = [];
	const parser = new SaxSax();
	parser
		.onStartElement((name, attributes) => events.push(`<${name} ${JSON.stringify(attributes)}>`))
		.onEndElement(name => events.push(`</${name}>`))
		.onText(text => events.push(text))
		.onClose(error => closes.push(error));
	const piper = parser.piper();
	const closed = new Promise(resolve => {
		piper.on('close', resolve);
	});
	for (const chunk of chunks) {
		piper.write(chunk);
	}
	piper.end();
	await closed;
	return { events, closes };
}

describe('SaxSax', () => {
	it('reports elements and attributes in lowercase, and text', async () => {
		const { events } = await parse('<Row R:Id="A1">a &amp; b</Row>');
		expect(events).toEqual(['<row {"r:id":"A1"}>', 'a & b', '</row>']);
	});

	it('reads a multi-byte character that is split between chunks', async () => {
		const xml = Buffer.from('<t>☃</t>');
		const { events } = await parse(xml.subarray(0, 4), xml.subarray(4));
		expect(events).toEqual(['<t {}>', '☃', '</t>']);
	});

	describe('onClose()', () => {
		it('calls notify once without error on a clean end', async () => {
			const { closes } = await parse('<a>', '</a>');
			expect(closes).toEqual([undefined]);
		});

		it('calls notify once with the error when the document is cut off', async () => {
			const { closes } = await parse('<a><b foo="');
			expect(closes).toHaveLength(1);
			expect(closes[0]?.message).toContain('Unexpected end');
		});

		it('calls notify once with the error when the stream is destroyed', async () => {
			const parser = new SaxSax();
			const closes: (Error | undefined)[] = [];
			parser.onClose(error => closes.push(error));
			const piper = parser.piper();
			const closed = new Promise(resolve => {
				piper.on('close', resolve);
			});
			const error = new Error('read error');
			piper.destroy(error);
			piper.destroy(new Error('second'));
			await closed;
			expect(closes).toEqual([error]);
		});
	});
});
