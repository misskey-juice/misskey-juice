/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 終わるのを待つ表示(promiseDialog・apiWithDialog)で、失敗したときに出すもの
import { beforeEach, describe, expect, test, vi } from 'vitest';
import MkDialog from '@/components/MkDialog.vue';
import { i18n } from '@/i18n.js';
import { apiWithDialog, popups, promiseDialog } from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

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

describe('promiseDialog', () => {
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
});

describe('apiWithDialog', () => {
	const PIN_LIMIT_EXCEEDED = '72dab508-c64d-498f-8740-a8eec1ba385a';

	async function dialogsAfterApiFailure(reason: unknown, customErrors?: Parameters<typeof apiWithDialog>[3]) {
		vi.mocked(misskeyApi).mockRejectedValueOnce(reason);
		await apiWithDialog('i/pin', { noteId: 'note' }, undefined, customErrors).catch(() => {});
		await Promise.resolve();
		return dialogs();
	}

	test.each([
		// 文言はブラウザごとに違うので、種類で見分ける
		['サーバーにつながらない(Chrome)', new TypeError('Failed to fetch')],
		['サーバーにつながらない(Safari)', new TypeError('Load failed')],
	])('%sときは、そのことを知らせる', async (_, reason) => {
		expect(await dialogsAfterApiFailure(reason)).toEqual([{ type: 'error', text: i18n.ts.serverIsDead }]);
	});

	test.each([
		['エラーのページだった(Chrome)', new SyntaxError('Unexpected token \'<\', "<html>"... is not valid JSON')],
		['エラーのページだった(Firefox)', new SyntaxError('JSON.parse: unexpected character at line 1 column 1 of the JSON data')],
		['空だった', new SyntaxError('Unexpected end of JSON input')],
		['JSONなのに、エラーが入っていなかった', undefined],
	])('応答が%sときは、サーバーが止まっているかもしれないと知らせる', async (_, reason) => {
		expect(await dialogsAfterApiFailure(reason)).toEqual([{ type: 'error', title: i18n.ts.gotInvalidResponseError, text: i18n.ts.gotInvalidResponseErrorDescription }]);
	});

	test('理由だけが文字列で返ってきたら、それを出す', async () => {
		expect(await dialogsAfterApiFailure('Payload Too Large')).toEqual([{ type: 'error', text: 'Payload Too Large' }]);
	});

	test.each([
		['そのまま', { message: 'No such note.', code: 'NO_SUCH_NOTE', id: '56734f8b-3928-431e-bf80-6ff87df40cb3' }, undefined, { title: undefined, text: 'No such note.\n56734f8b-3928-431e-bf80-6ff87df40cb3' }],
		['多すぎるときの文で', { message: 'Too many.', code: 'TOO_MANY_NOTES', id: 'too-many' }, undefined, { title: i18n.ts.youCannotCreateAnymore, text: `${i18n.ts.error}: too-many` }],
		['呼び出し元の文で', { message: 'You can not pin notes any more.', code: 'PIN_LIMIT_EXCEEDED', id: PIN_LIMIT_EXCEEDED }, { [PIN_LIMIT_EXCEEDED]: { text: 'ピン留めしすぎ' } }, { title: undefined, text: 'ピン留めしすぎ' }],
	])('APIのエラーは、今までどおり%s出す', async (_, reason, customErrors, dialog) => {
		expect(await dialogsAfterApiFailure(reason, customErrors)).toEqual([{ type: 'error', ...dialog }]);
	});
});
