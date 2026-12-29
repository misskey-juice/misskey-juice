/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createHash } from 'node:crypto';
import nodeFs, { promises as fs } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { registerJuiceGames } from '@/server/web/juice-games.js';

// JUICE: サーバーに置いたHTMLのゲーム(Misskey Games)の配り方
describe('juice-games', () => {
	// テスト用のrootDirにはスクリプトのファイルが無いので、中身から作る印は「0」になる
	const STORAGE_SCRIPT_TAG = '<script src="/static-assets/juice-game-storage.js?v=0"></script>';
	const GAME_CSP = 'sandbox allow-scripts allow-pointer-lock; frame-ancestors \'self\'';
	const bigJson = JSON.stringify({ items: Array.from({ length: 400 }, (_, i) => ({ id: i, name: 'item' })) });
	const newerJson = JSON.stringify({ items: Array.from({ length: 400 }, (_, i) => ({ id: i, name: 'newer' })) });
	// Shift_JISで書いた「テスト」
	const sjisHtml = Buffer.concat([
		Buffer.from('<html><head><meta charset="Shift_JIS"><title>', 'latin1'),
		Buffer.from([0x83, 0x65, 0x83, 0x58, 0x83, 0x67]),
		Buffer.from('</title></head></html>', 'latin1'),
	]);
	const utf16Html = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<html><head></head></html>', 'utf16le')]);

	let rootDir: string;
	let gamesDir: string;
	let demoDir: string;
	let fastify: FastifyInstance;

	const get = (url: string, headers: Record<string, string> = {}) => fastify.inject({ method: 'GET', url, headers });

	async function waitFor(what: string, check: () => Promise<boolean>): Promise<void> {
		for (let i = 0; i < 100; i++) {
			try {
				if (await check()) return;
			} catch {
				// まだ
			}
			await new Promise(resolve => setTimeout(resolve, 50));
		}
		throw new Error(`timed out: ${what}`);
	}

	// リンクではなく、普通のファイルとしてできるのを待つ
	const waitForFile = (file: string) => waitFor(`${file} is created`, async () => (await fs.lstat(file)).isFile());

	async function createServer(options?: Parameters<typeof registerJuiceGames>[2]): Promise<FastifyInstance> {
		const server = Fastify();
		// ClientServerServiceと同じように、全体にX-Frame-Options: DENYを付けておく
		server.addHook('onRequest', (request, reply, done) => {
			reply.header('X-Frame-Options', 'DENY');
			done();
		});
		await server.register(fastifyStatic, { root: rootDir, serve: false });
		registerJuiceGames(server, rootDir, options);
		await server.ready();
		return server;
	}

	beforeAll(async () => {
		rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'juice-games-test-'));
		gamesDir = path.join(rootDir, 'juice-games');
		demoDir = path.join(gamesDir, 'demo');

		await fs.mkdir(path.join(demoDir, 'assets'), { recursive: true });
		await fs.mkdir(path.join(demoDir, 'sub', '.hidden'), { recursive: true });
		await fs.writeFile(path.join(demoDir, 'juice-game.json'), JSON.stringify({
			title: ' Demo ',
			description: 'A demo game',
			authors: [
				{ name: 'alice', acct: 'alice@EXAMPLE.com', url: 'javascript:alert(1)' },
				{ name: 'bob', acct: 'not an acct', url: 'https://example.com/bob' },
				{ acct: '@nobody' },
				'broken',
			],
			controls: [{ keys: 'W', action: 'up' }, { keys: 'X' }],
			thumbnail: 'logo.png',
			thumbnailPixelated: true,
			width: 4,
			height: 3,
			order: 2,
		}));
		await fs.writeFile(path.join(demoDir, 'index.html'), '<!DOCTYPE html><html><head><title>demo</title></head><body></body></html>');
		await fs.writeFile(path.join(demoDir, 'logo.png'), 'png');
		await fs.writeFile(path.join(demoDir, 'assets', 'a.txt'), 'hello');
		await fs.writeFile(path.join(demoDir, 'assets', '0123456789abcdef0123456789abcdef.png'), 'png');
		await fs.writeFile(path.join(demoDir, 'assets', 'big.json'), bigJson);
		await fs.writeFile(path.join(demoDir, 'assets', 'replaced.json'), bigJson);
		await fs.writeFile(path.join(demoDir, 'assets', 'tmp-link.json'), bigJson);
		await fs.writeFile(path.join(demoDir, 'assets', 'br-link.json'), bigJson);
		await fs.writeFile(path.join(demoDir, '.secret'), 'secret');
		await fs.writeFile(path.join(demoDir, 'sub', '.hidden', 'x.txt'), 'hidden');

		// いろいろな形のHTML
		await fs.writeFile(path.join(demoDir, 'no-head.html'), '<p>no head</p>');
		await fs.writeFile(path.join(demoDir, 'doctype-only.html'), '<!DOCTYPE html>\n<title>t</title><script>document.write("<head>")</script>');
		await fs.writeFile(path.join(demoDir, 'header.html'), '<html lang="ja"><header>h</header></html>');
		await fs.writeFile(path.join(demoDir, 'comment.html'), '<!-- <head> --><html data-a="x>y"><head data-b=\'>\'><title>t</title></head></html>');
		await fs.writeFile(path.join(demoDir, 'bom.html'), '\ufeff<p>bom</p>');
		await fs.writeFile(path.join(demoDir, 'sjis.html'), sjisHtml);
		await fs.writeFile(path.join(demoDir, 'utf16.html'), utf16Html);
		// 正規表現でまとめて探すと、とても時間がかかる形
		await fs.writeFile(path.join(demoDir, 'slow.html'), '<head '.repeat(200000));
		await fs.writeFile(path.join(demoDir, 'single.html'), '<html><head></head><body>single</body></html>');

		// ゲームのフォルダの外のファイル
		await fs.writeFile(path.join(rootDir, 'outside.txt'), 'FILE-CONTENT outside');
		await fs.writeFile(path.join(rootDir, 'victim.txt'), 'victim');
		await fs.writeFile(path.join(gamesDir, 'sibling.txt'), 'FILE-CONTENT sibling');
		await fs.mkdir(path.join(rootDir, 'private'));
		await fs.writeFile(path.join(rootDir, 'private', 'secret.txt'), 'FILE-CONTENT private');

		// 一覧に出さないフォルダ
		await fs.mkdir(path.join(gamesDir, 'no-manifest'));
		await fs.writeFile(path.join(gamesDir, 'no-manifest', 'index.html'), '<html></html>');
		await fs.mkdir(path.join(gamesDir, 'Bad_Slug'));
		await fs.writeFile(path.join(gamesDir, 'Bad_Slug', 'juice-game.json'), JSON.stringify({ title: 'bad slug' }));
		await fs.writeFile(path.join(gamesDir, 'Bad_Slug', 'index.html'), '<html></html>');
		await fs.mkdir(path.join(gamesDir, 'no-entry'));
		await fs.writeFile(path.join(gamesDir, 'no-entry', 'juice-game.json'), JSON.stringify({ title: 'no entry' }));
		await fs.writeFile(path.join(gamesDir, 'no-entry', 'a.txt'), 'FILE-CONTENT no entry');
		await fs.mkdir(path.join(gamesDir, 'huge-manifest'));
		await fs.writeFile(path.join(gamesDir, 'huge-manifest', 'juice-game.json'), JSON.stringify({ title: 'huge', description: 'x'.repeat(70 * 1024) }));
		await fs.writeFile(path.join(gamesDir, 'huge-manifest', 'index.html'), '<html></html>');

		// メモ帳などで保存して、先頭にBOMが付いたmanifest
		await fs.mkdir(path.join(gamesDir, 'bom-manifest'));
		await fs.writeFile(path.join(gamesDir, 'bom-manifest', 'juice-game.json'), '\ufeff' + JSON.stringify({ title: 'Bom', entry: 'main.html', order: 1 }));
		await fs.writeFile(path.join(gamesDir, 'bom-manifest', 'main.html'), '<html></html>');

		// juice-gamesの直下に置かれたリンク。その先がゲームのフォルダの形をしていても、そうでなくても、配らない
		const elsewhereDir = path.join(rootDir, 'elsewhere');
		await fs.mkdir(elsewhereDir);
		await fs.writeFile(path.join(elsewhereDir, 'juice-game.json'), JSON.stringify({ title: 'Linked', entry: 'main.html', order: 1 }));
		await fs.writeFile(path.join(elsewhereDir, 'main.html'), 'FILE-CONTENT linked');
		await fs.symlink(elsewhereDir, path.join(gamesDir, 'linked'), 'dir');
		await fs.symlink(path.join(rootDir, 'private'), path.join(gamesDir, 'conf'), 'dir');

		// ゲームのフォルダの中を指すリンクと、外を指すリンク
		await fs.symlink(path.join(demoDir, 'assets', 'a.txt'), path.join(demoDir, 'inner.txt'));
		await fs.symlink(path.join(rootDir, 'outside.txt'), path.join(demoDir, 'leak.txt'));
		await fs.symlink(path.join(rootDir, 'outside.txt'), path.join(demoDir, 'leak.html'));
		await fs.symlink(rootDir, path.join(demoDir, 'up'), 'dir');
		// 圧縮したファイル(.br)のふりをして、外を指すリンク
		await fs.symlink(path.join(rootDir, 'outside.txt'), path.join(demoDir, 'assets', 'br-link.json.br'));
		// 圧縮するときに書く一時ファイルと同じ名前で、外を指すリンク
		await fs.symlink(path.join(rootDir, 'victim.txt'), path.join(demoDir, 'assets', `.tmp-link.json.br-${process.pid}.tmp`));

		// manifestや最初に開くファイルが、外を指すリンクになっているゲーム
		await fs.mkdir(path.join(gamesDir, 'linked-manifest'));
		await fs.writeFile(path.join(gamesDir, 'linked-manifest', 'index.html'), '<html></html>');
		await fs.symlink(path.join(elsewhereDir, 'juice-game.json'), path.join(gamesDir, 'linked-manifest', 'juice-game.json'));
		await fs.mkdir(path.join(gamesDir, 'linked-entry'));
		await fs.writeFile(path.join(gamesDir, 'linked-entry', 'juice-game.json'), JSON.stringify({ title: 'linked entry' }));
		await fs.symlink(path.join(rootDir, 'outside.txt'), path.join(gamesDir, 'linked-entry', 'index.html'));

		fastify = await createServer();
	});

	afterAll(async () => {
		await fastify.close();
		await fs.rm(rootDir, { recursive: true, force: true });
	});

	test('一覧: 遊べるゲームだけを、orderの順に返す', async () => {
		const res = await get('/juice-games/index.json');
		expect(res.statusCode).toBe(200);
		const games = res.json<{ slug: string }[]>();
		// リンクで置いたフォルダ・manifestが無い(大きすぎる)フォルダ・最初に開くファイルが無いフォルダは出さない
		expect(games.map(game => game.slug)).toEqual(['bom-manifest', 'demo']);
		expect(games[1]).toEqual({
			slug: 'demo',
			title: 'Demo',
			description: 'A demo game',
			// httpとhttps以外のURL・形のおかしいアカウントは落とす。名前の無い人は載せない
			authors: [
				{ name: 'alice', acct: '@alice@example.com', url: null },
				{ name: 'bob', acct: null, url: 'https://example.com/bob' },
			],
			controls: [{ keys: 'W', action: 'up' }],
			thumbnailUrl: '/juice-games/demo/logo.png',
			thumbnailPixelated: true,
			entryUrl: '/juice-games/demo/index.html',
			width: 4,
			height: 3,
		});
		expect(games[0]).toMatchObject({ slug: 'bom-manifest', title: 'Bom', entryUrl: '/juice-games/bom-manifest/main.html', thumbnailUrl: null, width: 16, height: 9 });
	});

	test('ゲームのファイル: sandboxのCSPを付け、X-Frame-Optionsは外す', async () => {
		const res = await get('/juice-games/demo/assets/a.txt');
		expect(res.statusCode).toBe(200);
		expect(res.body).toBe('hello');
		// allow-same-originを付けない(opaque originで動かして、Misskeyのログインの情報を読ませない)
		expect(res.headers['content-security-policy']).toBe(GAME_CSP);
		expect(res.headers['x-frame-options']).toBeUndefined();
		expect(res.headers['x-content-type-options']).toBe('nosniff');
		expect(res.headers['access-control-allow-origin']).toBe('*');
	});

	test('キャッシュ: 名前が変わらないファイルは短く、中身のハッシュが名前のファイルは長く', async () => {
		const plain = await get('/juice-games/demo/assets/a.txt');
		expect(plain.headers['cache-control']).toBe('public, max-age=300');
		const hashed = await get('/juice-games/demo/assets/0123456789abcdef0123456789abcdef.png');
		expect(hashed.headers['cache-control']).toBe('public, max-age=31536000, immutable');
		const html = await get('/juice-games/demo/index.html');
		expect(html.headers['cache-control']).toBe('public, max-age=300');
	});

	test('HTML: 保存用のスクリプトを<head>のすぐ後ろに差し込む', async () => {
		const res = await get('/juice-games/demo/index.html');
		expect(res.statusCode).toBe(200);
		expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
		expect(res.headers['content-security-policy']).toBe(GAME_CSP);
		expect(res.headers['x-frame-options']).toBeUndefined();
		expect(res.headers['content-encoding']).toBeUndefined();
		expect(res.body).toBe(`<!DOCTYPE html><html><head>${STORAGE_SCRIPT_TAG}<title>demo</title></head><body></body></html>`);
	});

	test.each([
		// <head>も<html>も<!DOCTYPE>も無いHTMLでは、先頭に差し込む
		['no-head.html', `${STORAGE_SCRIPT_TAG}<p>no head</p>`],
		// <head>を書いていないHTMLでは、<!DOCTYPE>の後ろ(スクリプトの中に書いてある<head>は見ない)
		['doctype-only.html', `<!DOCTYPE html>${STORAGE_SCRIPT_TAG}\n<title>t</title><script>document.write("<head>")</script>`],
		// <header>は<head>ではない
		['header.html', `<html lang="ja">${STORAGE_SCRIPT_TAG}<header>h</header></html>`],
		// コメントの中の<head>は見ない。属性の値の中の>は、タグの終わりではない
		['comment.html', `<!-- <head> --><html data-a="x>y"><head data-b='>'>${STORAGE_SCRIPT_TAG}<title>t</title></head></html>`],
		// BOMがあれば、その後ろ
		['bom.html', `\ufeff${STORAGE_SCRIPT_TAG}<p>bom</p>`],
	])('HTML: スクリプトを差し込む位置 (%s)', async (file, expected) => {
		const res = await get(`/juice-games/demo/${file}`);
		expect(res.statusCode).toBe(200);
		expect(res.rawPayload.toString('utf-8')).toBe(expected);
	});

	test('HTML: UTF-8以外で書かれたHTMLを壊さない', async () => {
		const sjis = await get('/juice-games/demo/sjis.html');
		expect(sjis.statusCode).toBe(200);
		// HTMLに書いてある文字コードをブラウザに使わせるため、charsetを付けない
		expect(sjis.headers['content-type']).toBe('text/html');
		const at = sjisHtml.indexOf('<head>') + '<head>'.length;
		expect(sjis.rawPayload.equals(Buffer.concat([sjisHtml.subarray(0, at), Buffer.from(STORAGE_SCRIPT_TAG), sjisHtml.subarray(at)]))).toBe(true);

		// UTF-16には差し込まない(そのまま返す)
		const utf16 = await get('/juice-games/demo/utf16.html');
		expect(utf16.statusCode).toBe(200);
		expect(utf16.rawPayload.equals(utf16Html)).toBe(true);
	});

	test('HTML: わざと作ったHTMLでも、差し込む位置を探すのに時間をかけない', async () => {
		const startedAt = Date.now();
		const res = await get('/juice-games/demo/slow.html');
		expect(res.statusCode).toBe(200);
		expect(res.body.startsWith(`${STORAGE_SCRIPT_TAG}<head <head `)).toBe(true);
		expect(Date.now() - startedAt).toBeLessThan(3000);
	});

	test('HTML: brotliを受け取れる相手には、圧縮して返す', async () => {
		const res = await get('/juice-games/demo/index.html', { 'accept-encoding': 'gzip, br' });
		expect(res.statusCode).toBe(200);
		expect(res.headers['content-encoding']).toBe('br');
		expect(res.headers['vary']).toContain('Accept-Encoding');
		expect(zlib.brotliDecompressSync(res.rawPayload).toString('utf-8')).toContain(STORAGE_SCRIPT_TAG);

		const refused = await get('/juice-games/demo/index.html', { 'accept-encoding': 'gzip, br;q=0' });
		expect(refused.headers['content-encoding']).toBeUndefined();
		expect(refused.body).toContain(STORAGE_SCRIPT_TAG);
	});

	test('HTML: 変わっていなければ304を返す', async () => {
		const first = await get('/juice-games/demo/index.html');
		const etag = first.headers['etag'];
		expect(typeof etag).toBe('string');

		const second = await get('/juice-games/demo/index.html', { 'if-none-match': etag as string });
		expect(second.statusCode).toBe(304);
		expect(second.body).toBe('');
		expect(second.headers['content-security-policy']).toBe(GAME_CSP);

		const other = await get('/juice-games/demo/index.html', { 'if-none-match': '"something-else"' });
		expect(other.statusCode).toBe(200);
	});

	test('HTML: 差し込むスクリプトを直したら、URLとETagが変わる(ブラウザに残っている古いものを使わせない)', async () => {
		const assetsDir = path.join(rootDir, 'packages', 'backend', 'assets');
		await fs.mkdir(assetsDir, { recursive: true });
		const tagOf = (script: string) => `<script src="/static-assets/juice-game-storage.js?v=${createHash('sha256').update(script).digest('hex').slice(0, 12)}"></script>`;
		try {
			await fs.writeFile(path.join(assetsDir, 'juice-game-storage.js'), '// v1');
			const first = await createServer();
			let etag: string;
			try {
				const res = await first.inject({ method: 'GET', url: '/juice-games/demo/index.html' });
				expect(res.body).toBe(`<!DOCTYPE html><html><head>${tagOf('// v1')}<title>demo</title></head><body></body></html>`);
				etag = res.headers['etag'] as string;
				expect((await first.inject({ method: 'GET', url: '/juice-games/demo/index.html', headers: { 'if-none-match': etag } })).statusCode).toBe(304);
			} finally {
				await first.close();
			}

			// スクリプトだけを直して、サーバーを起動し直した
			await fs.writeFile(path.join(assetsDir, 'juice-game-storage.js'), '// v2');
			const second = await createServer();
			try {
				const res = await second.inject({ method: 'GET', url: '/juice-games/demo/index.html', headers: { 'if-none-match': etag } });
				expect(res.statusCode).toBe(200);
				expect(res.body).toContain(tagOf('// v2'));
				expect(res.headers['etag']).not.toBe(etag);
			} finally {
				await second.close();
			}
		} finally {
			await fs.rm(path.join(rootDir, 'packages'), { recursive: true, force: true });
		}
	});

	test('HTML: 同時に頼まれても、ファイルを読むのは1回だけ', async () => {
		const readFile = vi.spyOn(fs, 'readFile');
		try {
			const responses = await Promise.all(Array.from({ length: 20 }, () => get('/juice-games/demo/single.html')));
			for (const res of responses) {
				expect(res.statusCode).toBe(200);
				expect(res.body).toBe(`<html><head>${STORAGE_SCRIPT_TAG}</head><body>single</body></html>`);
			}
			expect(readFile.mock.calls.filter(call => String(call[0]).endsWith('single.html'))).toHaveLength(1);
		} finally {
			readFile.mockRestore();
		}
	});

	test('HTML: タブで直接開いたときは、遊ぶページへ送る', async () => {
		const direct = await get('/juice-games/demo/index.html', { 'sec-fetch-dest': 'document' });
		expect(direct.statusCode).toBe(302);
		expect(direct.headers['location']).toBe('/games/demo');
		expect(direct.headers['vary']).toContain('Sec-Fetch-Dest');
		// Varyを見ないキャッシュが、この行き先をiframeに返さないように
		expect(direct.headers['cache-control']).toBe('no-store');

		// 遊ぶページのiframeからは、そのまま返す
		const framed = await get('/juice-games/demo/index.html', { 'sec-fetch-dest': 'iframe' });
		expect(framed.statusCode).toBe(200);
		expect(framed.headers['vary']).toContain('Sec-Fetch-Dest');
	});

	test('大きいHTML: メモリに読み込まず、スクリプトを差し込みながら流して返す', async () => {
		const server = await createServer({ htmlMemoryMaxSize: 16 });
		try {
			const expected = `<!DOCTYPE html><html><head>${STORAGE_SCRIPT_TAG}<title>demo</title></head><body></body></html>`;
			const res = await server.inject({ method: 'GET', url: '/juice-games/demo/index.html', headers: { 'accept-encoding': 'br' } });
			expect(res.statusCode).toBe(200);
			expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
			expect(res.headers['content-encoding']).toBeUndefined();
			expect(res.headers['content-length']).toBe(String(Buffer.byteLength(expected)));
			expect(res.headers['content-security-policy']).toBe(GAME_CSP);
			expect(res.body).toBe(expected);

			const noHead = await server.inject({ method: 'GET', url: '/juice-games/demo/no-head.html' });
			expect(noHead.body).toBe(`${STORAGE_SCRIPT_TAG}<p>no head</p>`);

			const sjis = await server.inject({ method: 'GET', url: '/juice-games/demo/sjis.html' });
			expect(sjis.headers['content-type']).toBe('text/html');
			expect(sjis.rawPayload.includes(Buffer.from([0x83, 0x65, 0x83, 0x58, 0x83, 0x67]))).toBe(true);

			// UTF-16には差し込まない(ほかのファイルと同じように返す)
			const utf16 = await server.inject({ method: 'GET', url: '/juice-games/demo/utf16.html' });
			expect(utf16.statusCode).toBe(200);
			expect(utf16.rawPayload.equals(utf16Html)).toBe(true);

			const notModified = await server.inject({ method: 'GET', url: '/juice-games/demo/index.html', headers: { 'if-none-match': res.headers['etag'] as string } });
			expect(notModified.statusCode).toBe(304);

			// HEADでは、ヘッダーだけ返して、ファイルの中身を読まない
			const createReadStream = vi.spyOn(nodeFs, 'createReadStream');
			syncBuiltinESMExports();
			try {
				// (GETなら読むのを、同じ見張りで確かめておく)
				await server.inject({ method: 'GET', url: '/juice-games/demo/index.html' });
				expect(createReadStream).toHaveBeenCalled();
				createReadStream.mockClear();

				const head = await server.inject({ method: 'HEAD', url: '/juice-games/demo/index.html' });
				expect(head.statusCode).toBe(200);
				expect(head.headers['content-type']).toBe('text/html; charset=utf-8');
				expect(head.headers['content-length']).toBe(String(Buffer.byteLength(expected)));
				expect(head.headers['etag']).toBe(res.headers['etag']);
				expect(head.body).toBe('');
				expect(createReadStream).not.toHaveBeenCalled();
			} finally {
				createReadStream.mockRestore();
				syncBuiltinESMExports();
			}
		} finally {
			await server.close();
		}
	});

	test.each([
		'/juice-games/demo/..%2F..%2Foutside.txt',
		'/juice-games/demo/assets%2F..%2F..%2F..%2Foutside.txt',
		'/juice-games/demo/assets%5C..%5C..%5Csibling.txt',
		'/juice-games/demo/.secret',
		'/juice-games/demo/sub/.hidden/x.txt',
		'/juice-games/demo/assets',
		'/juice-games/demo/nothing.txt',
		'/juice-games/Bad_Slug/index.html',
		'/juice-games/no-such-game/index.html',
		// 一覧に出ないフォルダ(manifestが無い・最初に開くファイルが無い)の中身は配らない
		'/juice-games/no-manifest/index.html',
		'/juice-games/no-entry/a.txt',
		'/juice-games/no-entry/juice-game.json',
		'/juice-games/huge-manifest/index.html',
	])('配らない: %s', async (url) => {
		const res = await get(url);
		expect(res.statusCode).toBe(404);
		expect(res.body).toBe('');
		expect(res.headers['content-security-policy']).toBe(GAME_CSP);
	});

	// 「..」をそのまま書いたURLは、Fastifyが先に畳んでしまうので、ゲームのURLとしては扱われない
	test.each([
		'/juice-games/demo/../../outside.txt',
		'/juice-games/demo/assets/../../../outside.txt',
		'/juice-games/demo/%2e%2e/sibling.txt',
	])('フォルダの外のファイルは返さない: %s', async (url) => {
		const res = await get(url);
		expect(res.statusCode).toBe(404);
		expect(res.body).not.toContain('FILE-CONTENT');
	});

	test('ゲームのフォルダの外を指すリンクは配らない', async () => {
		for (const url of [
			'/juice-games/demo/leak.txt',
			'/juice-games/demo/leak.html',
			'/juice-games/demo/up/outside.txt',
			'/juice-games/demo/up/juice-games/sibling.txt',
			'/juice-games/linked-entry/index.html',
		]) {
			const res = await get(url);
			expect(res.statusCode, url).toBe(404);
			expect(res.body, url).toBe('');
		}
	});

	test('juice-gamesの直下に置かれたリンクは、ゲームのフォルダとして扱わない', async () => {
		for (const url of [
			// その先に、ゲームのフォルダと同じ形のものがあっても
			'/juice-games/linked/main.html',
			'/juice-games/linked/juice-game.json',
			// サーバーのほかのフォルダを指していても
			'/juice-games/conf/secret.txt',
		]) {
			const res = await get(url);
			expect(res.statusCode, url).toBe(404);
			expect(res.body, url).toBe('');
		}
	});

	test('ゲームのフォルダの中を指すリンクは配る', async () => {
		const inner = await get('/juice-games/demo/inner.txt');
		expect(inner.statusCode).toBe(200);
		expect(inner.body).toBe('hello');
	});

	test('大きいファイル: 裏で.brを作って、次からは圧縮して返す', async () => {
		const url = '/juice-games/demo/assets/big.json';
		const first = await get(url, { 'accept-encoding': 'br' });
		expect(first.statusCode).toBe(200);
		expect(first.headers['content-encoding']).toBeUndefined();
		expect(first.body).toBe(bigJson);

		await waitForFile(path.join(demoDir, 'assets', 'big.json.br'));

		const second = await get(url, { 'accept-encoding': 'br' });
		expect(second.statusCode).toBe(200);
		expect(second.headers['content-encoding']).toBe('br');
		expect(second.headers['content-type']).toBe('application/json; charset=utf-8');
		expect(second.headers['vary']).toContain('Accept-Encoding');
		expect(zlib.brotliDecompressSync(second.rawPayload).toString('utf-8')).toBe(bigJson);

		// 受け取れない相手には、元のファイルを返す
		const plain = await get(url);
		expect(plain.headers['content-encoding']).toBeUndefined();
		expect(plain.body).toBe(bigJson);

		// 一部だけを取りに来たとき(Range)は、圧縮していないほうから返す
		const range = await get(url, { 'accept-encoding': 'br', range: 'bytes=0-9' });
		expect(range.statusCode).toBe(206);
		expect(range.headers['content-encoding']).toBeUndefined();
		expect(range.body).toBe(bigJson.slice(0, 10));
	});

	test('元のファイルが置き換えられたら、古い.brは使わずに作り直す', async () => {
		const url = '/juice-games/demo/assets/replaced.json';
		const source = path.join(demoDir, 'assets', 'replaced.json');
		const compressed = `${source}.br`;

		await get(url, { 'accept-encoding': 'br' });
		await waitForFile(compressed);
		// .brの更新日時は、元のファイルを置いた時刻にしてある
		const madeFrom = (await fs.stat(source)).ctimeMs;
		expect(Math.round((await fs.stat(compressed)).mtimeMs)).toBe(Math.ceil(madeFrom));

		// 時刻が同じミリ秒にならないよう、少し待ってから置き換える
		await new Promise(resolve => setTimeout(resolve, 20));
		await fs.writeFile(source, newerJson);

		const stale = await get(url, { 'accept-encoding': 'br' });
		expect(stale.statusCode).toBe(200);
		expect(stale.headers['content-encoding']).toBeUndefined();
		expect(stale.body).toBe(newerJson);

		await waitFor('the .br is made again', async () => Math.round((await fs.stat(compressed)).mtimeMs) >= (await fs.stat(source)).ctimeMs);

		const fresh = await get(url, { 'accept-encoding': 'br' });
		expect(fresh.headers['content-encoding']).toBe('br');
		expect(zlib.brotliDecompressSync(fresh.rawPayload).toString('utf-8')).toBe(newerJson);
	});

	test('.brのふりをして外を指すリンクは使わない', async () => {
		const res = await get('/juice-games/demo/assets/br-link.json', { 'accept-encoding': 'br' });
		expect(res.statusCode).toBe(200);
		expect(res.headers['content-encoding']).toBeUndefined();
		expect(res.body).toBe(bigJson);
	});

	test('圧縮の一時ファイルと同じ名前のリンクがあっても、その先のファイルには書き込まない', async () => {
		const res = await get('/juice-games/demo/assets/tmp-link.json', { 'accept-encoding': 'br' });
		expect(res.statusCode).toBe(200);

		await waitForFile(path.join(demoDir, 'assets', 'tmp-link.json.br'));

		expect(await fs.readFile(path.join(rootDir, 'victim.txt'), 'utf-8')).toBe('victim');
		const compressed = await fs.readFile(path.join(demoDir, 'assets', 'tmp-link.json.br'));
		expect(zlib.brotliDecompressSync(compressed).toString('utf-8')).toBe(bigJson);
	});

	test('juice-gamesのフォルダが無いサーバーでは、空の一覧を返す', async () => {
		const emptyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'juice-games-test-empty-'));
		const server = Fastify();
		await server.register(fastifyStatic, { root: emptyRoot, serve: false });
		registerJuiceGames(server, emptyRoot);
		await server.ready();
		try {
			const list = await server.inject({ method: 'GET', url: '/juice-games/index.json' });
			expect(list.statusCode).toBe(200);
			expect(list.json()).toEqual([]);
			const file = await server.inject({ method: 'GET', url: '/juice-games/demo/index.html' });
			expect(file.statusCode).toBe(404);
		} finally {
			await server.close();
			await fs.rm(emptyRoot, { recursive: true, force: true });
		}
	});
});
