/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: サーバーに置いたHTMLのゲーム(Misskey Games)の一覧を読む。
// 中身はバックエンドの packages/backend/src/server/web/juice-games.ts が返す

import { apiUrl } from '@@/js/config.js';
import { $i } from '@/i.js';
import { miLocalStorage } from '@/local-storage.js';
import { misskeyApi } from '@/utility/misskey-api.js';

export type JuiceGameAuthor = {
	name: string;
	// アカウント(@user または @user@host)。あればプロフィールへのリンクにする
	acct: string | null;
	url: string | null;
};

export type JuiceGameControl = {
	keys: string;
	action: string;
};

export type JuiceGame = {
	slug: string;
	title: string;
	description: string | null;
	authors: JuiceGameAuthor[];
	controls: JuiceGameControl[];
	thumbnailUrl: string | null;
	thumbnailPixelated: boolean;
	entryUrl: string;
	width: number;
	height: number;
};

let listPromise: Promise<JuiceGame[]> | null = null;

// 読めなかったときはrejectする(「ゲームが無い」と見分けられるように)。失敗はキャッシュしない
export function fetchJuiceGames(): Promise<JuiceGame[]> {
	listPromise ??= window.fetch('/juice-games/index.json')
		.then(res => {
			if (!res.ok) throw new Error(`failed to fetch juice games: ${res.status}`);
			return res.json() as Promise<JuiceGame[]>;
		})
		.then(games => {
			// 次にページを開いたときは、新しく置かれたゲームも読む
			window.setTimeout(() => { listPromise = null; }, 30 * 1000);
			return games;
		}, err => {
			listPromise = null;
			throw err;
		});
	return listPromise;
}

//#region ゲームの保存データ
// ゲームはopaque originで動くのでlocalStorageを使えない。ゲームの中では、サーバーが差し込む
// packages/backend/assets/juice-game-storage.js がlocalStorageの代わりになって、中身を親のページへ送ってくる。
// それを、ログインしている人のレジストリ(クリッカーや盆栽と同じ)に保存する

export const JUICE_GAME_STORAGE_NAME_PREFIX = 'juice-game-storage:';
export const JUICE_GAME_STORAGE_MESSAGE_TYPE = 'juice-game:storage';

// 1つのゲームで保存できる大きさ(キーと値の文字数の合計)と、キーの数
const STORAGE_MAX_CHARS = 256 * 1024;
const STORAGE_MAX_KEYS = 1000;
// レジストリへ送るときの大きさ(バイト)の上限。APIのリクエストの上限(1MiB)に収まるようにする
const STORAGE_MAX_ENCODED_BYTES = 768 * 1024;

export type JuiceGameStorage = Record<string, string>;

const REGISTRY_SCOPE = ['juiceGames'];

// 中身がおかしいときや大きすぎるときはnullを返す。
// ゲーム(信用しないコード)から届いたものを最初に通すので、大きなものを渡されても、調べるだけで重くならないようにする
export function sanitizeJuiceGameStorage(value: unknown): JuiceGameStorage | null {
	if (value == null || typeof value !== 'object') return null;
	// ふつうのオブジェクトだけ受け取る(配列や、大きなTypedArrayなどは、中を見ないで断る)
	const proto: unknown = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null) return null;

	let keys = 0;
	let chars = 0;
	// __proto__ という名前のキーも、ほかのキーと同じように入れられるようにする
	const result = Object.create(null) as JuiceGameStorage;
	for (const key in value) {
		if (!Object.hasOwn(value, key)) continue;
		if (++keys > STORAGE_MAX_KEYS) return null;
		const item: unknown = (value as Record<string, unknown>)[key];
		if (typeof item !== 'string') return null;
		chars += key.length + item.length;
		if (chars > STORAGE_MAX_CHARS) return null;
		result[key] = item;
	}
	return result;
}

// レジストリに入れる形(JSONの文字列)にする。大きすぎるときはnull。
// キーと値をそのままレジストリのJSONに入れると、値に入っている文字によってはデータベースに保存できないので
// (文字コード0や、対になっていないサロゲート)、JSONの文字列にしてから入れる
export function serializeJuiceGameStorage(storage: JuiceGameStorage): string | null {
	const json = JSON.stringify(storage);
	// リクエストの本文に入るとき(もう一度JSONの文字列になる)の大きさで比べる
	if (new TextEncoder().encode(JSON.stringify(json)).length > STORAGE_MAX_ENCODED_BYTES) return null;
	return json;
}

// レジストリに入っていた値を読む。読めない形のときはnull
export function parseJuiceGameStorage(value: unknown): JuiceGameStorage | null {
	if (typeof value === 'string') {
		try {
			return sanitizeJuiceGameStorage(JSON.parse(value));
		} catch {
			return null;
		}
	}
	// 初めのころの形(キーと値をそのまま入れたもの)
	return sanitizeJuiceGameStorage(value);
}

// 中身が同じかどうかを見分けるための短い印(cyrb53。暗号には使わない)
export function digestJuiceGameStorage(json: string): string {
	let h1 = 0xdeadbeef;
	let h2 = 0x41c6ce57;
	for (let i = 0; i < json.length; i++) {
		const code = json.charCodeAt(i);
		h1 = Math.imul(h1 ^ code, 2654435761);
		h2 = Math.imul(h2 ^ code, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return `${json.length.toString(36)}-${(h2 >>> 0).toString(36)}-${(h1 >>> 0).toString(36)}`;
}

export type LoadedJuiceGameStorage = {
	storage: JuiceGameStorage;
	// レジストリに入れる形にしたもの(中身を比べるのに使う)
	json: string;
};

// 読めなかったときはrejectする(空で上書きしないように、呼んだ側で保存を止める)
export async function loadJuiceGameStorage(slug: string): Promise<LoadedJuiceGameStorage> {
	let value: unknown;
	try {
		value = await misskeyApi('i/registry/get', {
			scope: REGISTRY_SCOPE,
			key: slug,
		});
	} catch (err) {
		if (err != null && typeof err === 'object' && 'code' in err && err.code === 'NO_SUCH_KEY') return { storage: {}, json: '{}' };
		throw err;
	}
	const storage = parseJuiceGameStorage(value);
	// 読めない形のものが入っていたら、空で上書きしないよう、読めなかったことにする
	if (storage == null) throw new Error('unreadable juice game storage');
	return { storage, json: JSON.stringify(storage) };
}

// レジストリへ保存し終わるまでの控えを、このブラウザに置いておく。
// 再読み込みの直前に送った保存が、次のページでレジストリを読むのに間に合わないことがあるので、
// 次に開いたときに控えが残っていたら、レジストリの中身と比べて、新しいほうを使う
export type PendingJuiceGameStorage = {
	// レジストリに入れる形にした中身
	json: string;
	// 控えを書いたときに、このブラウザが「レジストリに入っている(かもしれない)」と知っていた中身の印。
	// 読み込んだ(保存し終わった)中身と、そのあとこのブラウザから送った中身。
	// 次に開いたとき、レジストリの中身がこのどれでもなければ、ほかの端末で進められている
	bases: string[];
};

const PENDING_VERSION = 2;
export const JUICE_GAME_STORAGE_MAX_BASES = 8;

function pendingKey(slug: string) {
	return `juiceGameStorage:${$i?.id ?? ''}:${slug}` as const;
}

function readPendingRecord(slug: string): PendingJuiceGameStorage | null {
	const raw = miLocalStorage.getItem(pendingKey(slug));
	if (raw == null) return null;
	const record: unknown = JSON.parse(raw);
	if (record == null || typeof record !== 'object' || !('v' in record) || record.v !== PENDING_VERSION) return null;
	if (!('json' in record) || typeof record.json !== 'string' || !('bases' in record) || !Array.isArray(record.bases)) return null;
	return { json: record.json, bases: record.bases.filter(x => typeof x === 'string').slice(0, JUICE_GAME_STORAGE_MAX_BASES) };
}

export function readPendingJuiceGameStorage(slug: string): (PendingJuiceGameStorage & { storage: JuiceGameStorage }) | null {
	try {
		const record = readPendingRecord(slug);
		if (record == null) return null;
		const storage = parseJuiceGameStorage(record.json);
		if (storage == null) return null;
		return { storage, json: JSON.stringify(storage), bases: record.bases };
	} catch {
		return null;
	}
}

export function writePendingJuiceGameStorage(slug: string, pending: PendingJuiceGameStorage): void {
	try {
		miLocalStorage.setItem(pendingKey(slug), JSON.stringify({
			v: PENDING_VERSION,
			json: pending.json,
			bases: pending.bases.slice(0, JUICE_GAME_STORAGE_MAX_BASES),
		}));
	} catch {
		// 容量が足りないときなどは、控えを置かないだけにする
	}
}

// 控えを消す。savedJsonを渡したときは、今の控えがそれと同じときだけ消す(保存している間に、新しい中身が来ているかもしれないので)
export function clearPendingJuiceGameStorage(slug: string, savedJson?: string): void {
	try {
		if (savedJson != null && readPendingRecord(slug)?.json !== savedJson) return;
		miLocalStorage.removeItem(pendingKey(slug));
	} catch {
		// 何もしない
	}
}

// ページを開いたときに、レジストリの中身と、このブラウザに残っていた控えの、どちらを使うか。
// 'pending': 控えのほうが新しい(このブラウザからの保存が、届ききっていない)
// 'saved': レジストリのほうを使う(控えが無い・同じ中身・ほかの端末で進められている)
export function chooseJuiceGameStorage(savedJson: string, pending: PendingJuiceGameStorage | null): 'saved' | 'pending' {
	if (pending == null || pending.json === savedJson) return 'saved';
	return pending.bases.includes(digestJuiceGameStorage(savedJson)) ? 'pending' : 'saved';
}

// keepaliveのリクエストで送れる大きさの上限(ブラウザの決まり)
const KEEPALIVE_MAX_BYTES = 64 * 1024;

// json: serializeJuiceGameStorageで作ったもの。
// keepalive: ページを閉じたり再読み込みしたりするときに呼ぶ。ページが閉じても、送りかけのリクエストを最後まで送らせる
export async function saveJuiceGameStorage(slug: string, json: string, keepalive = false): Promise<void> {
	if (keepalive && $i != null) {
		const body = JSON.stringify({
			i: $i.token,
			scope: REGISTRY_SCOPE,
			key: slug,
			value: json,
		});
		if (new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES) {
			const res = await window.fetch(`${apiUrl}/i/registry/set`, {
				method: 'POST',
				body,
				headers: { 'Content-Type': 'application/json' },
				credentials: 'omit',
				cache: 'no-cache',
				keepalive: true,
			});
			if (!res.ok) throw new Error(`failed to save juice game storage: ${res.status}`);
			return;
		}
	}

	await misskeyApi('i/registry/set', {
		scope: REGISTRY_SCOPE,
		key: slug,
		value: json,
	});
}
//#endregion
