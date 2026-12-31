/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: アップロードに失敗したときの終わり方
import { afterEach, expect, test, vi } from 'vitest';
import { i18n } from '@/i18n.js';
import { alert } from '@/os.js';
import { uploadFile, UploadAbortedError } from '@/utility/drive.js';

vi.mock('@/os.js', () => ({ alert: vi.fn() }));
vi.mock('@/i.js', () => ({ $i: { token: 'token', policies: { maxFileSizeMb: 10 } } }));

/** サーバーとつながらないXMLHttpRequest */
class OfflineRequest {
	public upload = {};
	public onerror: (() => void) | null = null;
	private timer: number | undefined;
	public open() {}
	public send() {
		this.timer = window.setTimeout(() => this.onerror?.());
	}
	public abort() {
		window.clearTimeout(this.timer);
	}
}

/** 決めておいた応答を返すXMLHttpRequest */
const answering = (status: number, response: string) => class {
	public upload = {};
	public status = status;
	public response = response;
	public onload: ((ev: { target: unknown }) => void) | null = null;
	public open() {}
	public send() {
		window.setTimeout(() => this.onload?.({ target: this }));
	}
	public abort() {}
};

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

test('通信できなかったら、そのことを知らせて、失敗として終わる', async () => {
	vi.stubGlobal('XMLHttpRequest', OfflineRequest);
	await expect(uploadFile(new File(['juice'], 'juice.txt')).filePromise).rejects.toBeUndefined();
	expect(vi.mocked(alert).mock.calls).toEqual([[{ type: 'error', title: i18n.ts.failedToUpload, text: i18n.ts.serverIsDead }]]);
});

test.each([
	['サーバーの手前がエラーのページを返した', 502, '<html><body><h1>502 Bad Gateway</h1></body></html>'],
	['成功なのに中身がページだった', 200, '<!DOCTYPE html><title>Maintenance</title>'],
	['中身が空だった', 504, ''],
])('%sら、そのことを知らせて、失敗として終わる', async (_, status, response) => {
	vi.stubGlobal('XMLHttpRequest', answering(status, response));
	await expect(uploadFile(new File(['juice'], 'juice.txt')).filePromise).rejects.toBeUndefined();
	expect(vi.mocked(alert).mock.calls).toEqual([[{ type: 'error', title: i18n.ts.failedToUpload, text: i18n.ts.gotInvalidResponseErrorDescription }]]);
});

test('大きすぎて断られたら、応答がページでも、大きすぎることを知らせる', async () => {
	vi.stubGlobal('XMLHttpRequest', answering(413, '<html><body><h1>413 Request Entity Too Large</h1></body></html>'));
	await expect(uploadFile(new File(['juice'], 'juice.txt')).filePromise).rejects.toBeUndefined();
	expect(vi.mocked(alert).mock.calls).toEqual([[{ type: 'error', title: i18n.ts.failedToUpload, text: i18n.ts.cannotUploadBecauseExceedsFileSizeLimit }]]);
});

test('サーバーが断ったら、その理由を1回だけ知らせる', async () => {
	vi.stubGlobal('XMLHttpRequest', answering(400, JSON.stringify({ error: { message: 'no free space', code: 'NO_FREE_SPACE', id: 'd08dbc37-a6a9-463a-8c47-96c32ab5f064' } })));
	await expect(uploadFile(new File(['juice'], 'juice.txt')).filePromise).rejects.toBeUndefined();
	expect(vi.mocked(alert).mock.calls).toEqual([[{ type: 'error', title: i18n.ts.failedToUpload, text: i18n.ts.cannotUploadBecauseNoFreeSpace }]]);
});

test('上げられたら、ファイルを返す', async () => {
	vi.stubGlobal('XMLHttpRequest', answering(200, JSON.stringify({ id: 'file' })));
	await expect(uploadFile(new File(['juice'], 'juice.txt')).filePromise).resolves.toEqual({ id: 'file' });
	expect(alert).not.toHaveBeenCalled();
});

test('途中でやめたときは、何も出さない', async () => {
	vi.stubGlobal('XMLHttpRequest', OfflineRequest);
	const { filePromise, abort } = uploadFile(new File(['juice'], 'juice.txt'));
	abort();
	await expect(filePromise).rejects.toBeInstanceOf(UploadAbortedError);
	expect(alert).not.toHaveBeenCalled();
});
