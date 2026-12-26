import http from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { cwd, port, host } = JSON.parse(process.argv[2]);
process.on('disconnect', () => process.exit());
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function () {
	return listen.call(this, port, host, () => process.send({ ready: true }));
};
await import(pathToFileURL(join(cwd, 'server.js')).href);
