/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 終わるのを待つ表示(promiseDialog)で、失敗したときに出すもの
import { beforeEach, expect, test, vi } from 'vitest';
import MkDialog from '@/components/MkDialog.vue';
import { popups, promiseDialog } from '@/os.js';

/** 出ているダイアログの中身 */
const dialogs = () => popups.value.filter(p => p.component === MkDialog).map(p => p.props);

/** 失敗したものを待たせて、出たダイアログを返す */
async function dialogsAfterFailure(reason: unknown, onFailure?: (err: unknown) => void) {
	await promiseDialog(Promise.reject(reason), null, onFailure).catch(() => {});
	await Promise.resolve();
	return dialogs();
}

beforeEach(() => {
	popups.value = [];
});

test('理由を付けずに失敗したもの(もう知らせてあるもの)には、何も重ねて出さない', async () => {
	expect(await dialogsAfterFailure(undefined)).toEqual([]);
});

test.each([
	['文字列', 'だめでした', 'だめでした'],
	['Error', new Error('Failed to fetch'), 'Failed to fetch'],
	['APIのエラー', { message: 'No such file.', code: 'NO_SUCH_FILE', id: 'e7778c7e-3af9-49cd-9690-6dbc3e6c972d' }, 'No such file.\ne7778c7e-3af9-49cd-9690-6dbc3e6c972d'],
])('理由が%sなら、読める文で出す', async (_, reason, text) => {
	expect(await dialogsAfterFailure(reason)).toEqual([{ type: 'error', text }]);
});

test('失敗したときの処理を渡されていたら、そちらに任せる', async () => {
	const onFailure = vi.fn();
	expect(await dialogsAfterFailure('だめでした', onFailure)).toEqual([]);
	expect(onFailure).toHaveBeenCalledExactlyOnceWith('だめでした');
});
