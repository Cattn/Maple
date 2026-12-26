import { handler } from './build/handler.js';
import express from 'express';
import path from 'path';
import * as fs from 'fs';
import http from 'node:http';
import zlib from 'node:zlib';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const MIN_COMPRESS_BYTES = 1024;
const BROTLI_QUALITY = 4;
const COMPRESSIBLE_TYPE =
	/^(?:text\/(?!event-stream)|application\/(?:[\w.-]+\+)?(?:json|xml|javascript)\b|image\/svg\+xml)/i;

function createEncoder(encoding) {
	if (encoding === 'gzip') return zlib.createGzip();
	return zlib.createBrotliCompress({
		params: { [zlib.constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY }
	});
}

function compressResponses(req, res, next) {
	if (req.method === 'HEAD') return next();

	const encoding = req.acceptsEncodings('br') || req.acceptsEncodings('gzip');
	const { writeHead, write, end, flushHeaders } = res;

	const restore = () => Object.assign(res, { writeHead, write, end, flushHeaders });

	const prepareBody = (bodyBytes) => {
		restore();
		const cacheControl = String(res.getHeader('Cache-Control') ?? '');
		if (
			[204, 206, 304].includes(res.statusCode) ||
			res.hasHeader('Content-Encoding') ||
			res.hasHeader('Content-Range') ||
			/\bno-transform\b/i.test(cacheControl) ||
			!COMPRESSIBLE_TYPE.test(String(res.getHeader('Content-Type') ?? ''))
		) {
			return;
		}
		res.vary('Accept-Encoding');
		const knownBytes = res.hasHeader('Content-Length')
			? Number(res.getHeader('Content-Length'))
			: bodyBytes;
		if (!encoding || knownBytes < MIN_COMPRESS_BYTES) return;

		res.removeHeader('Content-Length');
		res.setHeader('Content-Encoding', encoding);
		const etag = res.getHeader('ETag');
		if (typeof etag === 'string' && etag.startsWith('"')) res.setHeader('ETag', `W/${etag}`);

		const encoder = createEncoder(encoding);
		encoder.on('data', (chunk) => {
			if (write.call(res, chunk)) return;
			encoder.pause();
			res.once('drain', () => encoder.resume());
		});
		encoder.on('drain', () => res.emit('drain'));
		encoder.on('end', () => end.call(res));
		encoder.on('error', (error) => res.destroy(error));
		res.once('close', () => encoder.destroy());

		res.write = (...args) => {
			const ready = encoder.write(...args);
			if (knownBytes === Infinity) encoder.flush();
			return ready;
		};
		res.end = (...args) => {
			encoder.end(...args);
			return res;
		};
	};

	res.writeHead = (status, ...args) => {
		const headers = typeof args[0] === 'string' ? args[1] : args[0];
		if (Array.isArray(headers)) {
			restore();
			return res.writeHead(status, ...args);
		}
		res.statusCode = status;
		if (typeof args[0] === 'string') res.statusMessage = args[0];
		for (const [name, value] of Object.entries(headers ?? {})) {
			if (value !== undefined) res.setHeader(name, value);
		}
		return res;
	};
	res.flushHeaders = () => {
		prepareBody(Infinity);
		return res.flushHeaders();
	};
	res.write = (...args) => {
		prepareBody(Infinity);
		return res.write(...args);
	};
	res.end = (...args) => {
		const [body] = args;
		const hasBody = typeof body === 'string' || body instanceof Uint8Array;
		prepareBody(hasBody ? Buffer.byteLength(body) : 0);
		return res.end(...args);
	};
	next();
}

const app = express();
app.disable('x-powered-by');

const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

const uploadsPath = path.join(__dirname, 'SMS', 'uploads');
if (fs.existsSync(uploadsPath)) {
	app.use('/SMS/uploads', express.static(uploadsPath, { maxAge: '1h', etag: true }));

	app.use('/SMS/uploads', (req, res) => {
		res.status(404).send('404, no media found!');
	});

	app.use('/SMS/upload', (req, res) => {
		res.status(404).send('404, did you mean `/SMS/uploads`?');
	});
}

// let SvelteKit handle everything else, including serving prerendered pages and static assets
app.use(compressResponses, handler);

server.listen(5000);
