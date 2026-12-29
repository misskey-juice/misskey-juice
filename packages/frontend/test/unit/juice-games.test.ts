/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
	chooseJuiceGameStorage,
	clearPendingJuiceGameStorage,
	digestJuiceGameStorage,
	loadJuiceGameStorage,
	parseJuiceGameStorage,
	readPendingJuiceGameStorage,
	sanitizeJuiceGameStorage,
	saveJuiceGameStorage,
	serializeJuiceGameStorage,
	writePendingJuiceGameStorage,
} from '@/utility/juice-games.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/i.js', () => ({ $i: { id: 'user1', token: 'token1' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

const PENDING_KEY = 'juiceGameStorage:user1:demo';

// JUICE: Misskey Gamesのゲームから受け取った保存データを、レジストリに保存する前に確かめる
describe('sanitizeJuiceGameStorage', () => {
	test('文字列だけが入ったオブジェクトは、そのまま通す', () => {
		expect(sanitizeJuiceGameStorage({})).toEqual({});
		expect(sanitizeJuiceGameStorage({ volume: '5', save: '{"stage":3}' })).toEqual({ volume: '5', save: '{"stage":3}' });
		expect(sanitizeJuiceGameStorage(Object.assign(Object.create(null), { a: 'x' }))).toEqual({ a: 'x' });
	});

	test.each([
		['null', null],
		['undefined', undefined],
		['文字列', 'text'],
		['数値', 1],
		['配列', ['a']],
		['Map', new Map([['a', 'x']])],
		['Date', new Date()],
		['クラスのインスタンス', new (class { public a = 'x'; })()],
	])('ふつうのオブジェクトでないもの(%s)は受け取らない', (_, value) => {
		expect(sanitizeJuiceGameStorage(value)).toBeNull();
	});

	test('大きなTypedArrayを渡されても、中を見ないで断る', () => {
		const huge = new Uint8Array(64 * 1024 * 1024);
		const startedAt = Date.now();
		expect(sanitizeJuiceGameStorage(huge)).toBeNull();
		expect(Date.now() - startedAt).toBeLessThan(200);
	});

	test('文字列でない値が1つでもあれば受け取らない', () => {
		expect(sanitizeJuiceGameStorage({ a: 'ok', b: 1 })).toBeNull();
		expect(sanitizeJuiceGameStorage({ a: { nested: 'x' } })).toBeNull();
		expect(sanitizeJuiceGameStorage({ a: null })).toBeNull();
	});

	test('キーは1000個まで', () => {
		const entries = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, '']));
		expect(sanitizeJuiceGameStorage(entries(1000))).not.toBeNull();
		expect(sanitizeJuiceGameStorage(entries(1001))).toBeNull();
	});

	test('キーと値を合わせて256KiB(文字数)まで', () => {
		const limit = 256 * 1024;
		expect(sanitizeJuiceGameStorage({ k: 'x'.repeat(limit - 1) })).not.toBeNull();
		expect(sanitizeJuiceGameStorage({ k: 'x'.repeat(limit) })).toBeNull();
		expect(sanitizeJuiceGameStorage({ a: 'x'.repeat(limit / 2), b: 'x'.repeat(limit / 2) })).toBeNull();
	});

	test('__proto__という名前のキーも、ほかのキーと同じように扱う', () => {
		const storage = sanitizeJuiceGameStorage(JSON.parse('{"__proto__":"x","a":"y"}'));
		expect(storage).not.toBeNull();
		expect(Object.keys(storage ?? {})).toEqual(['__proto__', 'a']);
		expect(JSON.stringify(storage)).toBe('{"__proto__":"x","a":"y"}');
	});
});

describe('レジストリに入れる形', () => {
	test('JSONの文字列にする。読むと元に戻る', () => {
		const storage = { volume: '5', save: '{"stage":3}' };
		const json = serializeJuiceGameStorage(storage);
		expect(json).toBe('{"volume":"5","save":"{\\"stage\\":3}"}');
		expect(parseJuiceGameStorage(json)).toEqual(storage);
	});

	test('データベースに入れられない文字(文字コード0・対になっていないサロゲート)が値にあっても、ASCIIだけの文字列になる', () => {
		const storage = { a: 'x\u0000y', b: '\ud800' };
		const json = serializeJuiceGameStorage(storage);
		expect(json).toBe('{"a":"x\\u0000y","b":"\\ud800"}');
		expect(parseJuiceGameStorage(json)).toEqual(storage);
	});

	test('送るときの大きさが768KiBを超えるものは、保存しない', () => {
		// 送るときに1文字が7バイトになる文字(制御文字)
		const control = (n: number) => ({ k: '\u0001'.repeat(n) });
		expect(serializeJuiceGameStorage(control(100 * 1024))).not.toBeNull();
		expect(serializeJuiceGameStorage(control(120 * 1024))).toBeNull();
		// ふつうの文字なら、256KiB(文字数)まで入る
		expect(serializeJuiceGameStorage({ k: 'x'.repeat(256 * 1024 - 1) })).not.toBeNull();
	});

	test('初めのころの形(キーと値をそのまま入れたもの)も読める', () => {
		expect(parseJuiceGameStorage({ volume: '5' })).toEqual({ volume: '5' });
	});

	test.each([
		['JSONでない文字列', 'not json'],
		['オブジェクトでないJSON', '[1,2]'],
		['文字列でない値が入ったJSON', '{"a":1}'],
		['数値', 5],
		['null', null],
	])('読めない形(%s)はnull', (_, value) => {
		expect(parseJuiceGameStorage(value)).toBeNull();
	});
});

describe('digestJuiceGameStorage', () => {
	test('同じ中身なら同じ印、違う中身なら違う印', () => {
		expect(digestJuiceGameStorage('{"a":"1"}')).toBe(digestJuiceGameStorage('{"a":"1"}'));
		expect(digestJuiceGameStorage('{"a":"1"}')).not.toBe(digestJuiceGameStorage('{"a":"2"}'));
		expect(digestJuiceGameStorage('{}')).not.toBe(digestJuiceGameStorage('{"":""}'));
	});
});

describe('loadJuiceGameStorage', () => {
	const api = vi.mocked(misskeyApi);

	beforeEach(() => {
		api.mockReset();
	});

	test('保存した値を読む', async () => {
		api.mockResolvedValueOnce('{"a":"1"}' as never);
		expect(await loadJuiceGameStorage('demo')).toEqual({ storage: { a: '1' }, json: '{"a":"1"}' });
		expect(api).toHaveBeenCalledWith('i/registry/get', { scope: ['juiceGames'], key: 'demo' });
	});

	test('まだ保存したことが無ければ、空から始める', async () => {
		api.mockRejectedValueOnce({ code: 'NO_SUCH_KEY' });
		expect(await loadJuiceGameStorage('demo')).toEqual({ storage: {}, json: '{}' });
	});

	test('読めなかったときと、読めない形のものが入っていたときは、rejectする(空で上書きしないように)', async () => {
		api.mockRejectedValueOnce({ code: 'INTERNAL_ERROR' });
		await expect(loadJuiceGameStorage('demo')).rejects.toBeDefined();
		api.mockResolvedValueOnce('broken' as never);
		await expect(loadJuiceGameStorage('demo')).rejects.toBeDefined();
	});
});

describe('saveJuiceGameStorage', () => {
	const api = vi.mocked(misskeyApi);

	beforeEach(() => {
		api.mockReset();
	});

	test('レジストリには、JSONの文字列のまま入れる', async () => {
		api.mockResolvedValueOnce(undefined as never);
		await saveJuiceGameStorage('demo', '{"a":"1"}');
		expect(api).toHaveBeenCalledWith('i/registry/set', { scope: ['juiceGames'], key: 'demo', value: '{"a":"1"}' });
	});
});

describe('このブラウザに置く控え', () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	test('書いたものを読める。印は8個まで', () => {
		const bases = Array.from({ length: 10 }, (_, i) => `d${i}`);
		writePendingJuiceGameStorage('demo', { json: '{"a":"1"}', bases });
		expect(readPendingJuiceGameStorage('demo')).toEqual({ storage: { a: '1' }, json: '{"a":"1"}', bases: bases.slice(0, 8) });
		// アカウントとゲームごとに分ける
		expect(window.localStorage.getItem(PENDING_KEY)).not.toBeNull();
		expect(readPendingJuiceGameStorage('other')).toBeNull();
	});

	test('読めない形の控え(初めのころの形も)は、無いものとして扱う', () => {
		window.localStorage.setItem(PENDING_KEY, '{"a":"1"}');
		expect(readPendingJuiceGameStorage('demo')).toBeNull();
		window.localStorage.setItem(PENDING_KEY, 'broken');
		expect(readPendingJuiceGameStorage('demo')).toBeNull();
		window.localStorage.setItem(PENDING_KEY, JSON.stringify({ v: 2, json: '{"a":1}', bases: [] }));
		expect(readPendingJuiceGameStorage('demo')).toBeNull();
	});

	test('保存し終わった中身と同じときだけ消す', () => {
		writePendingJuiceGameStorage('demo', { json: '{"a":"2"}', bases: [] });
		// 保存している間に、新しい中身が来ていた
		clearPendingJuiceGameStorage('demo', '{"a":"1"}');
		expect(readPendingJuiceGameStorage('demo')).not.toBeNull();
		clearPendingJuiceGameStorage('demo', '{"a":"2"}');
		expect(readPendingJuiceGameStorage('demo')).toBeNull();

		writePendingJuiceGameStorage('demo', { json: '{"a":"3"}', bases: [] });
		clearPendingJuiceGameStorage('demo');
		expect(readPendingJuiceGameStorage('demo')).toBeNull();
	});
});

describe('chooseJuiceGameStorage', () => {
	const saved = '{"stage":"3"}';
	const older = '{"stage":"2"}';
	const local = '{"stage":"4"}';

	test('控えが無ければ、レジストリのほうを使う', () => {
		expect(chooseJuiceGameStorage(saved, null)).toBe('saved');
	});

	test('控えと同じ中身なら、レジストリのほうを使う', () => {
		expect(chooseJuiceGameStorage(saved, { json: saved, bases: [] })).toBe('saved');
	});

	test('レジストリが、このブラウザの知っている中身のままなら、控えのほうが新しい', () => {
		// 前に開いたときに読み込んだ中身のまま(このブラウザからの保存が届いていない)
		expect(chooseJuiceGameStorage(saved, { json: local, bases: [digestJuiceGameStorage(saved)] })).toBe('pending');
		// 途中で送った保存までは届いている
		expect(chooseJuiceGameStorage(saved, { json: local, bases: [digestJuiceGameStorage(older), digestJuiceGameStorage(saved)] })).toBe('pending');
	});

	test('レジストリが知らない中身になっていたら、ほかの端末で進められているので、レジストリのほうを使う', () => {
		expect(chooseJuiceGameStorage(saved, { json: local, bases: [digestJuiceGameStorage(older)] })).toBe('saved');
		expect(chooseJuiceGameStorage(saved, { json: local, bases: [] })).toBe('saved');
	});
});
