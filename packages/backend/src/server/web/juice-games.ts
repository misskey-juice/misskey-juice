/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: サーバーに置いたHTMLのゲーム(TurboWarpで書き出したScratchのゲームなど)を、Misskey Gamesで遊べるようにする。
// ゲームは <rootDir>/juice-games/<slug>/ に、juice-game.json と一緒にフォルダごと置く。
// ゲームのコードはMisskeyのページと同じドメインから配るが、CSPのsandboxでopaque originにして動かす。
// これで、ゲームの中のコードから、Misskeyのログインの情報(localStorageなど)を読めないようにする。
// opaque originではlocalStorageが使えないので、HTMLには assets/juice-game-storage.js を差し込んで、
// ゲームの保存データを親のページ(Misskey)経由でレジストリに保存する。
// wavなどの大きいファイルは、裏でbrotliで圧縮したファイル(<ファイル名>.br)を作って、受け取れるブラウザにはそれを返す。
// 可逆圧縮なので、ブラウザが受け取る中身は元のファイルと同じ。
// ゲームの中身は信用しない前提で書く: 配るのは、juice-games の直下にある本物のフォルダ(リンクではない)で、
// 読める juice-game.json があるものの、そのフォルダの中にあるファイルだけ。

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, promises as fs, readFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import * as zlib from 'node:zlib';
import ms from 'ms';
import mime from 'mime-types';
import type { Stats } from 'node:fs';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export const JUICE_GAMES_PREFIX = '/juice-games/';

const MANIFEST_FILE = 'juice-game.json';
const MANIFEST_MAX_SIZE = 64 * 1024;
const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const LIST_CACHE_TTL = ms('30 seconds');
// 名前が変わらないファイル(index.html・script.js・project.jsonなど)。ゲームを置き換えたら数分で行き渡るよう、短くする。
// 中身が変わっていなければ、ブラウザは確かめるだけで済む(304)
const FILE_MAX_AGE = ms('5 minutes');
// TurboWarpの書き出しのassetsのように、中身のハッシュが名前になっているファイルは、中身が変わらないので長くキャッシュさせる
const HASHED_FILE_REGEX = /(?:^|[\\/])[0-9a-f]{32}\.[a-z0-9]+$/i;
const HASHED_FILE_MAX_AGE = ms('365 days');
// brotliで圧縮して配るファイル。画像・mp3などはもう圧縮されているので対象にしない
const COMPRESSIBLE_REGEX = /\.(?:wav|aiff?|json|js|mjs|css|svg|txt|xml|csv|wasm|ttf|otf|mid|midi|bmp)$/i;
const COMPRESS_MIN_SIZE = 1024;
const COMPRESS_MAX_SIZE = 128 * 1024 * 1024;
const BROTLI_QUALITY = 6;
const HTML_REGEX = /\.html?$/i;
// HTMLは、先頭のこの範囲だけを見て、保存用のスクリプトを差し込む位置と、文字コードの指定を探す
const HTML_SCAN_SIZE = 64 * 1024;
const HTML_CHARSET_SCAN_SIZE = 4096;
// これより小さいHTMLは、スクリプトを差し込んだものと、それをbrotliで圧縮したものをメモリに持っておく。
// 大きいHTML(1つのHTMLにまとめて書き出したゲームなど)は、メモリに読み込まず、圧縮もしないで、ファイルから流して返す
const HTML_MEMORY_MAX_SIZE = 8 * 1024 * 1024;
const HTML_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const STORAGE_SCRIPT_FILE = 'juice-game-storage.js';
const HTML_TYPE = 'text/html';
const HTML_TYPE_UTF8 = 'text/html; charset=utf-8';
// 差し込むスクリプトのタグの形を変えたら、ここも変える(ブラウザに残っている古いHTMLを使わせない)
const HTML_ETAG_VERSION = 'jg1';

// ゲームのファイルに付けるCSP。sandboxでopaque originにする(allow-same-originを付けない)。
// allow-top-navigationを付けないので、ゲームからMisskeyのページを別のページに移すこともできない。
// frame-ancestorsで、Misskeyのページの中でだけiframeに入れられるようにする。
const GAME_CSP = 'sandbox allow-scripts allow-pointer-lock; frame-ancestors \'self\'';

export type JuiceGameAuthor = {
	name: string;
	// このサーバーやほかのサーバーのアカウント(@user または @user@host)
	acct: string | null;
	url: string | null;
};

export type JuiceGameControl = {
	// 押すキーやボタン(例: "W / A / S / D")
	keys: string;
	// それで何ができるか(例: "移動")
	action: string;
};

export type JuiceGame = {
	slug: string;
	title: string;
	description: string | null;
	authors: JuiceGameAuthor[];
	controls: JuiceGameControl[];
	thumbnailUrl: string | null;
	// ロゴがドット絵のとき、ぼやけないよう整数倍で拡大して出す(画像はドットの元の大きさで置く)
	thumbnailPixelated: boolean;
	entryUrl: string;
	width: number;
	height: number;
};

function asString(value: unknown, maxLength: number): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (trimmed.length === 0) return null;
	return trimmed.slice(0, maxLength);
}

function asSize(value: unknown, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 10000) return fallback;
	return value;
}

function asHttpUrl(value: unknown): string | null {
	const str = asString(value, 512);
	if (str == null) return null;
	try {
		const url = new URL(str);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
		return url.href;
	} catch {
		return null;
	}
}

const ACCT_REGEX = /^@?([a-zA-Z0-9_]{1,128})(?:@([a-zA-Z0-9.-]{1,253}))?$/;
const MAX_AUTHORS = 20;

function asAcct(value: unknown): string | null {
	const str = asString(value, 400);
	if (str == null) return null;
	const match = ACCT_REGEX.exec(str);
	if (match == null) return null;
	return match[2] != null ? `@${match[1]}@${match[2].toLowerCase()}` : `@${match[1]}`;
}

function asAuthors(value: unknown): JuiceGameAuthor[] {
	if (!Array.isArray(value)) return [];
	const authors: JuiceGameAuthor[] = [];
	for (const item of value.slice(0, MAX_AUTHORS)) {
		if (item == null || typeof item !== 'object' || Array.isArray(item)) continue;
		const author = item as Record<string, unknown>;
		const name = asString(author.name, 128);
		if (name == null) continue;
		authors.push({ name, acct: asAcct(author.acct), url: asHttpUrl(author.url) });
	}
	return authors;
}

const MAX_CONTROLS = 30;

function asControls(value: unknown): JuiceGameControl[] {
	if (!Array.isArray(value)) return [];
	const controls: JuiceGameControl[] = [];
	for (const item of value.slice(0, MAX_CONTROLS)) {
		if (item == null || typeof item !== 'object' || Array.isArray(item)) continue;
		const control = item as Record<string, unknown>;
		const keys = asString(control.keys, 64);
		const action = asString(control.action, 256);
		if (keys == null || action == null) continue;
		controls.push({ keys, action });
	}
	return controls;
}

// ゲームのフォルダの中のファイルへの、相対パスだけを受け付ける。ドットで始まるファイル・フォルダは受け付けない
function toSafeRelativePath(value: string): string | null {
	if (value.length === 0 || value.length > 256) return null;
	if (isAbsolute(value) || value.includes('\\') || value.includes('\0')) return null;
	// Windowsでは、ドライブ(C:)や別のストリーム(名前:ストリーム)を指せてしまうので、コロンも受け付けない
	if (process.platform === 'win32' && value.includes(':')) return null;
	const relative = normalize(value);
	if (relative.split(sep).some(part => part.length === 0 || part.startsWith('.'))) return null;
	return relative;
}

async function isFile(path: string): Promise<boolean> {
	try {
		return (await fs.stat(path)).isFile();
	} catch {
		return false;
	}
}

// ゲームのフォルダは、juice-games の直下にある本物のフォルダだけにする(リンクは受け付けない)。
// もらったzipなどを juice-games の直下で開いて、外を指すリンクができても、その先のフォルダを配らないようにする
async function isRealDirectory(path: string): Promise<boolean> {
	try {
		return (await fs.lstat(path)).isDirectory();
	} catch {
		return false;
	}
}

// シンボリックリンクをたどった先が、ゲームのフォルダの中にあるか。
// ゲームのフォルダの中に、外を指すリンクが入っていても、サーバーのほかのファイルを配らないようにする
async function isInsideGameDir(gameDir: string, path: string): Promise<boolean> {
	return await realPathInGameDir(gameDir, path) != null;
}

// リンクをたどった先のパス。ゲームのフォルダの外なら(または読めなければ)null
async function realPathInGameDir(gameDir: string, path: string): Promise<string | null> {
	try {
		const [realDir, realPath] = await Promise.all([fs.realpath(gameDir), fs.realpath(path)]);
		return realPath.startsWith(realDir + sep) ? realPath : null;
	} catch {
		return null;
	}
}

// manifestに書かれたファイルを、URLに使える相対パスにする
async function resolveGameFile(gameDir: string, value: unknown): Promise<string | null> {
	const str = asString(value, 256);
	if (str == null || str.includes('?') || str.includes('#')) return null;
	const relative = toSafeRelativePath(str);
	if (relative == null) return null;
	const path = resolve(gameDir, relative);
	if (!await isFile(path) || !await isInsideGameDir(gameDir, path)) return null;
	return relative.split(sep).map(part => encodeURIComponent(part)).join('/');
}

//#region HTMLに保存用のスクリプトを差し込む
// HTMLは文字列に直さず、バイトのまま扱う(UTF-8以外で書かれたHTMLを壊さないように)

type HtmlPlan = {
	// 保存用のスクリプトを差し込む位置(バイト)。差し込まないときはnull
	at: number | null;
	contentType: string;
};

// start(<の位置)から始まるタグが、nameのタグか(<header>は<head>ではない)
function isTag(text: string, start: number, name: string): boolean {
	if (text.slice(start + 1, start + 1 + name.length).toLowerCase() !== name) return false;
	const next = text[start + 1 + name.length];
	return next === '>' || next === '/' || (next != null && next.trim() === '');
}

// タグの終わり(>の次)の位置。属性の値の中の>は数えない
function findTagEnd(text: string, from: number): number | null {
	let quote: string | null = null;
	for (let i = from; i < text.length; i++) {
		const char = text[i];
		if (quote != null) {
			if (char === quote) quote = null;
		} else if (char === '"' || char === '\'') {
			quote = char;
		} else if (char === '>') {
			return i + 1;
		}
	}
	return null;
}

// HTMLの先頭を前から順に読んで、スクリプトを差し込む位置を返す。
// ゲームのスクリプトより先に動かすため、<head>のすぐ後ろ(無ければ<html>の後ろ、それも無ければ<!DOCTYPE>の後ろ、それも無ければ先頭)にする。
// コメントの中は見ない。ほかのタグが出てきたら、そこで探すのをやめる(<head>を書いていないHTML)。
// 正規表現でまとめて探すと、わざと作ったHTMLで時間がかかるので、1回ずつ前へ進むだけにする
function findInjectionOffset(text: string): number {
	// UTF-8のBOM(1バイトを1文字として読んだもの)があれば、その後ろから
	let at = text.startsWith('\u00ef\u00bb\u00bf') ? 3 : 0;
	let from = at;
	for (;;) {
		const start = text.indexOf('<', from);
		if (start === -1) return at;
		if (text.startsWith('<!--', start)) {
			const end = text.indexOf('-->', start + 4);
			if (end === -1) return at;
			from = end + 3;
			continue;
		}
		const isHead = isTag(text, start, 'head');
		// <!DOCTYPE ...> や <?xml ...?>
		const isDeclaration = text[start + 1] === '!' || text[start + 1] === '?';
		if (!isHead && !isDeclaration && !isTag(text, start, 'html')) return at;
		const end = findTagEnd(text, start + 1);
		if (end == null) return at;
		if (isHead) return end;
		at = end;
		from = end;
	}
}

// <meta charset="..."> や <meta http-equiv="Content-Type" content="...; charset=..."> に書いてある文字コード
function findDeclaredCharset(text: string): string | null {
	const match = /charset\s*=\s*["']?\s*([a-z0-9_.:-]+)/i.exec(text.slice(0, HTML_CHARSET_SCAN_SIZE));
	return match == null ? null : match[1].toLowerCase();
}

// head: HTMLの先頭(HTML_SCAN_SIZEまで)
function planHtml(head: Buffer): HtmlPlan {
	// UTF-16のHTML(BOMでわかる)は、タグを探せないので差し込まない
	if (head.length >= 2 && ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff))) {
		return { at: null, contentType: HTML_TYPE };
	}
	// タグや文字コードの名前はASCIIなので、1バイトを1文字として読めば、文字の位置がそのままバイトの位置になる(UTF-8でもShift_JISでも同じ)
	const text = head.toString('latin1');
	const charset = findDeclaredCharset(text);
	return {
		at: findInjectionOffset(text),
		// UTF-8以外だと書いてあるHTMLには、charsetを付けない(ブラウザが、HTMLに書いてあるほうを使う)
		contentType: charset == null || charset === 'utf-8' || charset === 'utf8' ? HTML_TYPE_UTF8 : HTML_TYPE,
	};
}

async function readHead(path: string): Promise<Buffer> {
	const handle = await fs.open(path, 'r');
	try {
		const buffer = Buffer.alloc(HTML_SCAN_SIZE);
		const { bytesRead } = await handle.read(buffer, 0, HTML_SCAN_SIZE, 0);
		return buffer.subarray(0, bytesRead);
	} finally {
		await handle.close();
	}
}

// 差し込むスクリプトのタグと、その中身から作った印。
// スクリプトを直したときに、ブラウザに残っている古いもの(static-assetsは7日キャッシュされる)が使われないよう、印をURLとHTMLのETagに入れる
type StorageScript = {
	tag: Buffer;
	version: string;
};

function readStorageScript(assetsDir: string): StorageScript {
	let version = '0';
	try {
		version = createHash('sha256').update(readFileSync(resolve(assetsDir, STORAGE_SCRIPT_FILE))).digest('hex').slice(0, 12);
	} catch {
		// 読めなくても、タグは差し込む(印が変わらないだけ)
	}
	return {
		tag: Buffer.from(`<script src="/static-assets/${STORAGE_SCRIPT_FILE}?v=${version}"></script>`, 'latin1'),
		version,
	};
}

// ファイルの at バイト目にスクリプトを差し込みながら、ファイルを流す(大きいHTML用。メモリに読み込まない)
function createInjectedHtmlStream(path: string, at: number, tag: Buffer): Readable {
	return Readable.from((async function* () {
		if (at > 0) yield* createReadStream(path, { end: at - 1 });
		yield tag;
		yield* createReadStream(path, { start: at });
	})(), { objectMode: false });
}

type InjectedHtml = {
	contentType: string;
	body: Buffer;
	// brotliで圧縮したもの。初めて頼まれたときに作る
	br: Promise<Buffer> | null;
};

async function loadInjectedHtml(path: string, tag: Buffer): Promise<InjectedHtml> {
	const data = await fs.readFile(path);
	const plan = planHtml(data.subarray(0, HTML_SCAN_SIZE));
	return {
		contentType: plan.contentType,
		body: plan.at == null ? data : Buffer.concat([data.subarray(0, plan.at), tag, data.subarray(plan.at)]),
		br: null,
	};
}

type InjectedHtmlEntry = {
	path: string;
	// ファイルが書き換わったら変わる文字列
	signature: string;
	bytes: number;
	loading: Promise<InjectedHtml>;
};

// スクリプトを差し込んだHTMLを、メモリに持っておく。
// 同じHTMLを同時に頼まれても、読むのも圧縮するのも1回だけにする。全部の大きさがmaxBytesを超えたら、使っていないものから捨てる
class InjectedHtmlCache {
	private entries = new Map<string, InjectedHtmlEntry>();
	private owners = new WeakMap<InjectedHtml, InjectedHtmlEntry>();
	private totalBytes = 0;

	constructor(private readonly maxBytes: number, private readonly tag: Buffer) {}

	public get(path: string, signature: string): Promise<InjectedHtml> {
		let entry = this.entries.get(path);
		if (entry != null && entry.signature !== signature) {
			this.delete(entry);
			entry = undefined;
		}
		if (entry == null) {
			const created: InjectedHtmlEntry = { path, signature, bytes: 0, loading: loadInjectedHtml(path, this.tag) };
			created.loading.then(html => {
				this.owners.set(html, created);
				this.grow(created, html.body.length);
			}, () => {
				// 読めなかったときは覚えておかない(次に頼まれたときに読み直す)
				this.delete(created);
			});
			entry = created;
		} else {
			// 使ったものを後ろへ回す(使っていないものから捨てるため)
			this.entries.delete(path);
		}
		this.entries.set(path, entry);
		return entry.loading;
	}

	public brotli(html: InjectedHtml): Promise<Buffer> {
		if (html.br == null) {
			const compressing = compressWithBrotli(html.body);
			html.br = compressing;
			compressing.then(br => {
				const entry = this.owners.get(html);
				if (entry != null) this.grow(entry, br.length);
			}, () => {
				// 次に頼まれたときに、もう一度圧縮する
				if (html.br === compressing) html.br = null;
			});
		}
		return html.br;
	}

	private grow(entry: InjectedHtmlEntry, bytes: number): void {
		// もう捨てたものは数えない
		if (this.entries.get(entry.path) !== entry) return;
		entry.bytes += bytes;
		this.totalBytes += bytes;
		// いま使ったもの以外を、使っていない順に捨てる
		for (const old of this.entries.values()) {
			if (this.totalBytes <= this.maxBytes) break;
			if (old !== entry) this.delete(old);
		}
	}

	private delete(entry: InjectedHtmlEntry): void {
		if (this.entries.get(entry.path) !== entry) return;
		this.entries.delete(entry.path);
		this.totalBytes -= entry.bytes;
	}
}

// ファイルが書き換わったら変わる文字列。unzipなどで更新日時(mtime)が古いまま置き換えられても気づけるよう、ctimeも入れる
function signatureOf(stat: Stats): string {
	return `${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}-${Math.floor(stat.ctimeMs).toString(36)}`;
}

// If-None-Matchに、このETagが入っているか(W/が付いていてもいなくても同じとみなす)
function matchesEtag(header: unknown, etag: string): boolean {
	if (typeof header !== 'string') return false;
	const opaque = etag.replace(/^W\//, '');
	return header.split(',').some(part => {
		const value = part.trim();
		return value === '*' || value.replace(/^W\//, '') === opaque;
	});
}
//#endregion

const brotliCompress = promisify(zlib.brotliCompress);

function compressWithBrotli(data: Buffer): Promise<Buffer> {
	return brotliCompress(data, {
		params: {
			[zlib.constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
			[zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
		},
	});
}

function acceptsBrotli(request: FastifyRequest): boolean {
	const header = request.headers['accept-encoding'];
	if (typeof header !== 'string') return false;
	return header.split(',').some(part => {
		const [encoding, ...params] = part.trim().split(';').map(x => x.trim());
		if (encoding.toLowerCase() !== 'br') return false;
		const q = params.find(param => param.startsWith('q='));
		return q == null || Number(q.slice(2)) > 0;
	});
}

function cacheControlFor(relative: string): string {
	return HASHED_FILE_REGEX.test(relative)
		? `public, max-age=${Math.floor(HASHED_FILE_MAX_AGE / 1000)}, immutable`
		: `public, max-age=${Math.floor(FILE_MAX_AGE / 1000)}`;
}

// 圧縮したファイル(<ファイル名>.br)を、1つずつ裏で作る
class BrotliFileCompressor {
	private queue: string[] = [];
	private queued = new Set<string>();
	// 圧縮しても小さくならなかった・書き込めなかったファイル(何度も試さないように、置いた時刻(ctime)と一緒に覚えておく)
	private skipped = new Map<string, number>();
	private running = false;

	public shouldSkip(path: string, ctimeMs: number): boolean {
		return this.skipped.get(path) === ctimeMs;
	}

	public request(path: string): void {
		if (this.queued.has(path)) return;
		this.queued.add(path);
		this.queue.push(path);
		void this.run();
	}

	private async run(): Promise<void> {
		if (this.running) return;
		this.running = true;
		try {
			for (let path = this.queue.shift(); path != null; path = this.queue.shift()) {
				try {
					await this.compress(path);
				} finally {
					this.queued.delete(path);
				}
			}
		} finally {
			this.running = false;
		}
	}

	private async compress(path: string): Promise<void> {
		// 書き終わる前のファイルを配らないよう、ドットで始まる名前(配らない)で書いてから名前を変える
		const tmp = resolve(dirname(path), `.${basename(path)}.br-${process.pid}.tmp`);
		let ctimeMs = 0;
		try {
			const stat = await fs.stat(path);
			ctimeMs = stat.ctimeMs;
			if (!stat.isFile() || stat.size < COMPRESS_MIN_SIZE || stat.size > COMPRESS_MAX_SIZE) {
				this.skipped.set(path, ctimeMs);
				return;
			}
			// 同じ名前のものが残っていたら消してから、新しく作る(wx)。
			// 同じ名前でリンクが置かれていても、その先のファイルには書き込まない
			await fs.rm(tmp, { force: true });
			// 大きいファイルをメモリに読み込まないよう、流しながら圧縮する
			await pipeline(
				createReadStream(path),
				zlib.createBrotliCompress({
					params: {
						[zlib.constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
						[zlib.constants.BROTLI_PARAM_SIZE_HINT]: stat.size,
					},
				}),
				createWriteStream(tmp, { flags: 'wx' }),
			);
			const [compressed, after] = await Promise.all([fs.stat(tmp), fs.stat(path)]);
			if (after.ctimeMs !== stat.ctimeMs || after.size !== stat.size) {
				// 圧縮している間に元のファイルが置き換えられた。次に頼まれたときに作り直す
				await fs.rm(tmp, { force: true });
				return;
			}
			if (compressed.size >= stat.size * 0.9) {
				await fs.rm(tmp, { force: true });
				this.skipped.set(path, ctimeMs);
				return;
			}
			// .brの更新日時を、元のファイルを置いた時刻(ctime。ミリ秒に切り上げる)にしておく。
			// 配るときは「.brの更新日時が、元のファイルを置いた時刻より前でないか」を見るので、元のファイルが後で置き換えられたら、古いとわかる
			const madeFrom = new Date(Math.ceil(stat.ctimeMs));
			await fs.utimes(tmp, madeFrom, madeFrom);
			await fs.rename(tmp, `${path}.br`);
			this.skipped.delete(path);
		} catch {
			// 書き込めないフォルダなどでは、圧縮しないで配る
			await fs.rm(tmp, { force: true }).catch(() => {});
			this.skipped.set(path, ctimeMs);
		}
	}
}

async function readGame(gamesDir: string, slug: string): Promise<(JuiceGame & { order: number }) | null> {
	const gameDir = resolve(gamesDir, slug);

	let manifest: Record<string, unknown>;
	try {
		const manifestPath = resolve(gameDir, MANIFEST_FILE);
		const manifestStat = await fs.stat(manifestPath);
		// ふつうのファイルで、大きすぎないものだけ読む(パイプなどが置かれていても、読もうとして止まらないように)
		if (!manifestStat.isFile() || manifestStat.size > MANIFEST_MAX_SIZE) return null;
		if (!await isInsideGameDir(gameDir, manifestPath)) return null;
		// メモ帳などで保存すると先頭に付くBOMは、読み飛ばす
		const parsed: unknown = JSON.parse((await fs.readFile(manifestPath, 'utf-8')).replace(/^\ufeff/, ''));
		if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
		manifest = parsed as Record<string, unknown>;
	} catch {
		return null;
	}

	const title = asString(manifest.title, 128);
	if (title == null) return null;

	const entry = await resolveGameFile(gameDir, manifest.entry ?? 'index.html');
	if (entry == null) return null;
	const thumbnail = await resolveGameFile(gameDir, manifest.thumbnail);

	const base = `${JUICE_GAMES_PREFIX}${slug}/`;
	return {
		slug,
		title,
		description: asString(manifest.description, 1024),
		authors: asAuthors(manifest.authors),
		controls: asControls(manifest.controls),
		thumbnailUrl: thumbnail != null ? base + thumbnail : null,
		thumbnailPixelated: manifest.thumbnailPixelated === true,
		entryUrl: base + entry,
		width: asSize(manifest.width, 16),
		height: asSize(manifest.height, 9),
		order: typeof manifest.order === 'number' && Number.isFinite(manifest.order) ? manifest.order : 0,
	};
}

async function listGames(gamesDir: string): Promise<JuiceGame[]> {
	let entries;
	try {
		entries = await fs.readdir(gamesDir, { withFileTypes: true });
	} catch {
		return [];
	}

	const games = await Promise.all(entries
		// リンクは受け付けない(isRealDirectoryのコメントを見る)
		.filter(entry => entry.isDirectory() && SLUG_REGEX.test(entry.name))
		.map(entry => readGame(gamesDir, entry.name)));

	return games
		.filter(game => game != null)
		.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
		.map(({ order: _order, ...game }) => game);
}

export function registerJuiceGames(fastify: FastifyInstance, rootDir: string, options: {
	// これより大きいHTMLは、メモリに持たずに流して返す(テストで小さくできるようにしてある)
	htmlMemoryMaxSize?: number;
} = {}): void {
	const gamesDir = resolve(rootDir, 'juice-games');
	const htmlMemoryMaxSize = options.htmlMemoryMaxSize ?? HTML_MEMORY_MAX_SIZE;
	const compressor = new BrotliFileCompressor();
	const storageScript = readStorageScript(resolve(rootDir, 'packages/backend/assets'));
	const htmlCache = new InjectedHtmlCache(HTML_CACHE_MAX_BYTES, storageScript.tag);

	// ゲームの一覧。同時に頼まれても、フォルダを読むのは1回だけにする
	let listCache: { expiresAt: number; loading: Promise<{ games: JuiceGame[]; slugs: Set<string> }> } | null = null;

	function getGames(): Promise<{ games: JuiceGame[]; slugs: Set<string> }> {
		if (listCache == null || listCache.expiresAt < Date.now()) {
			listCache = {
				expiresAt: Date.now() + LIST_CACHE_TTL,
				loading: listGames(gamesDir).catch(() => []).then(games => ({ games, slugs: new Set(games.map(game => game.slug)) })),
			};
		}
		return listCache.loading;
	}

	fastify.register((fastify, options, done) => {
		fastify.addHook('onRequest', (request, reply, done) => {
			// ClientServerServiceで付けるX-Frame-Options: DENYの代わりに、CSPのframe-ancestorsで同じドメインのページの中だけに入れられるようにする
			reply.removeHeader('X-Frame-Options');
			reply.header('Content-Security-Policy', GAME_CSP);
			done();
		});

		fastify.get(`${JUICE_GAMES_PREFIX}index.json`, async (request, reply) => {
			reply.header('Cache-Control', 'public, max-age=30');
			return (await getGames()).games;
		});

		fastify.get<{ Params: { slug: string; '*': string } }>(`${JUICE_GAMES_PREFIX}:slug/*`, async (request, reply) => {
			const slug = request.params.slug;
			const relative = toSafeRelativePath(request.params['*']);
			if (!SLUG_REGEX.test(slug) || relative == null) {
				reply.code(404);
				return;
			}

			// 一覧に出るゲーム(読めるjuice-game.jsonがある、本物のフォルダ)のファイルだけ配る
			const gameDir = resolve(gamesDir, slug);
			if (!(await getGames()).slugs.has(slug) || !await isRealDirectory(gameDir)) {
				reply.code(404);
				return;
			}

			const path = resolve(gameDir, relative);
			let stat;
			try {
				stat = await fs.stat(path);
			} catch {
				reply.code(404);
				return;
			}
			// リンクをたどった先が、ゲームのフォルダの外なら配らない
			const realPath = stat.isFile() ? await realPathInGameDir(gameDir, path) : null;
			if (realPath == null) {
				reply.code(404);
				return;
			}

			// @fastify/staticに渡すパスは、Windowsでも / で区切る
			const filename = relative.split(sep).join('/');
			const hashed = HASHED_FILE_REGEX.test(relative);
			const maxAge = hashed ? HASHED_FILE_MAX_AGE : FILE_MAX_AGE;

			// opaque originのページから、XHR・fetchでゲームのファイルを読めるようにする
			reply.header('Access-Control-Allow-Origin', '*');
			reply.header('X-Content-Type-Options', 'nosniff');

			if (HTML_REGEX.test(relative)) {
				reply.header('Vary', 'Accept-Encoding, Sec-Fetch-Dest');

				// ゲームのHTMLをタブで直接開いたときは、遊ぶページへ送る。
				// (直接開くと保存ができないのと、このサーバーのドメインで、ゲームの中身だけのページを見せないため)
				if (request.headers['sec-fetch-dest'] === 'document') {
					// Varyを見ないキャッシュ(CDNなど)が、この行き先をiframeからの読み込みに返さないように、覚えさせない
					reply.header('Cache-Control', 'no-store');
					return reply.redirect(`/games/${slug}`);
				}

				// 小さいHTMLはメモリから、大きいHTMLはファイルから流して返す。どちらも、保存用のスクリプトを差し込む
				let html: InjectedHtml | null = null;
				let plan: HtmlPlan | null = null;
				try {
					if (stat.size <= htmlMemoryMaxSize) {
						// 同じファイルを別の名前(フォルダの中のリンク)で頼まれても、持つのは1つにする
						html = await htmlCache.get(realPath, signatureOf(stat));
					} else {
						plan = planHtml(await readHead(path));
					}
				} catch {
					reply.code(404);
					return;
				}

				// キャッシュのヘッダーを付ける。ブラウザが持っているものと同じなら、304にしてtrueを返す
				const notModified = (): boolean => {
					const etag = `W/"${HTML_ETAG_VERSION}-${storageScript.version}-${signatureOf(stat)}"`;
					reply.header('Cache-Control', cacheControlFor(relative));
					reply.header('ETag', etag);
					if (!matchesEtag(request.headers['if-none-match'], etag)) return false;
					reply.code(304);
					return true;
				};

				if (html != null) {
					if (notModified()) return;
					reply.header('Content-Type', html.contentType);
					if (acceptsBrotli(request)) {
						const br = await htmlCache.brotli(html).catch(() => null);
						if (br != null) {
							reply.header('Content-Encoding', 'br');
							return br;
						}
					}
					return html.body;
				}

				if (plan?.at != null) {
					if (notModified()) return;
					reply.header('Content-Type', plan.contentType);
					reply.header('Content-Length', stat.size + storageScript.tag.length);
					// HEADでは、ヘッダーだけ返せばいいので、ファイルを読まない(中身を流すと、捨てるためだけに全部読むことになる)
					if (request.method === 'HEAD') return Readable.from([]);
					return createInjectedHtmlStream(path, plan.at, storageScript.tag);
				}
				// スクリプトを差し込めない大きいHTML(UTF-16)は、ほかのファイルと同じように配る
			}

			if (COMPRESSIBLE_REGEX.test(relative)) {
				reply.header('Vary', 'Accept-Encoding');
				// 音声などの一部だけを取りに来たとき(Range)は、圧縮していないほうを返す
				if (request.headers.range == null && acceptsBrotli(request)) {
					let brStat;
					try {
						brStat = await fs.stat(`${path}.br`);
					} catch {
						brStat = null;
					}
					// いまの元のファイルから作った.brだけ使う(.brの更新日時には、元のファイルを置いた時刻を入れてある)。
					// unzipなどは更新日時(mtime)を古いまま残すので、置いた時刻がわかるctimeで比べる。
					// 更新日時はミリ秒で入れたものなので、読むときの端数を丸めてから比べる
					if (brStat != null && brStat.isFile() && Math.round(brStat.mtimeMs) >= stat.ctimeMs && await isInsideGameDir(gameDir, `${path}.br`)) {
						reply.header('Content-Type', mime.contentType(extname(relative)) || 'application/octet-stream');
						reply.header('Content-Encoding', 'br');
						return reply.sendFile(`${filename}.br`, gameDir, {
							maxAge,
							immutable: hashed,
							dotfiles: 'ignore',
							contentType: false,
						});
					}
					// まだ無ければ、今回は圧縮しないで返して、裏で作っておく
					if (!compressor.shouldSkip(path, stat.ctimeMs)) compressor.request(path);
				}
			}

			return reply.sendFile(filename, gameDir, {
				maxAge,
				immutable: hashed,
				dotfiles: 'ignore',
			});
		});

		done();
	});
}
