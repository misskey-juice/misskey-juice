/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { directives } from '@/directives/index.js';
import { components } from '@/components/index.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import MkSignin from '@/components/MkSignin.vue';

vi.mock('@/os.js', () => ({
	alert: vi.fn(async () => {}),
	confirm: vi.fn(async () => ({ canceled: true })),
	popup: vi.fn(() => ({ dispose: vi.fn() })),
	pageWindow: vi.fn(),
}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));
vi.mock('@/accounts.js', () => ({ login: vi.fn() }));

// サーバーが返すエラーのid(SigninApiService)
const NO_SUCH_USER = '6cc579cc-885d-43d8-95c2-b8c7fc963280';
const NOT_APPROVED = '9f2f084b-af33-4f06-93cf-8a7fe04c6786';

const apiError = (id: string) => Object.assign(new Error(id), { id });

// JUICE: 承認待ちのアカウントは users/show では見えない(いないのと同じ答えになる)。それでもログインの画面は進める
describe('MkSignin', () => {
	// 画面の中で受け止められなかったエラー。ログインに失敗すると、APIのエラーがそのまま1つここに来る(本家からの動き)。
	// 描画の失敗(TypeError等)が混ざっていないことを見る
	let unhandledErrors: unknown[] = [];
	const unhandledErrorIds = () => unhandledErrors.map(err => err instanceof Error && 'id' in err ? err.id : err);

	// users/show はいつも「いない」と答える。signin-flow の答えはテストごとに決める
	function mockApi(signinFlow: (req: { username: string; password?: string }) => unknown) {
		vi.mocked(misskeyApi).mockImplementation((async (endpoint: string, req: { username: string; password?: string }) => {
			if (endpoint === 'users/show') throw apiError('4362f8dc-731f-4ad8-a694-be5a88922a24');
			if (endpoint === 'signin-flow') return signinFlow(req);
			return {};
		}) as unknown as typeof misskeyApi);
	}

	async function submitUsername(username: string) {
		const result = render(MkSignin, {
			global: { directives, components, config: { errorHandler: (err: unknown) => { unhandledErrors.push(err); } } },
		});
		const usernameInput = result.container.querySelector<HTMLInputElement>('[data-testid="signin-username"] input')!;
		await fireEvent.update(usernameInput, username);
		await fireEvent.submit(usernameInput.form!);
		return result;
	}

	afterEach(() => {
		cleanup();
		unhandledErrors = [];
		vi.mocked(misskeyApi).mockReset();
		vi.mocked(os.alert).mockClear();
		vi.mocked(os.confirm).mockClear();
	});

	test('users/show で見えないアカウント(承認待ち)でも、パスワードの入力に進めて、合っていれば承認待ちの案内が出る', async () => {
		mockApi(req => {
			if (req.password == null) return { finished: false, next: 'captcha' };
			throw apiError(NOT_APPROVED);
		});
		const { container } = await submitUsername('Alice');

		// 名前とアバターが初期設定のままのアカウントと同じ表示で、パスワードの画面が出る
		const passwordPage = await waitFor(() => {
			const el = container.querySelector<HTMLElement>('[data-testid="signin-page-password"]');
			expect(el).not.toBeNull();
			return el!;
		});
		expect(passwordPage.textContent).toContain('Alice');
		expect(passwordPage.innerHTML).toContain('/identicon/alice@');
		expect(unhandledErrors).toEqual([]);

		const passwordInput = passwordPage.querySelector<HTMLInputElement>('[data-testid="signin-password"] input')!;
		await fireEvent.update(passwordInput, 'correct-password');
		await fireEvent.submit(passwordInput.form!);

		// 「ユーザーが存在しません」ではなく、サーバーに確かめた上で承認待ちの案内を出す
		await waitFor(() => expect(os.confirm).toHaveBeenCalled());
		expect(misskeyApi).toHaveBeenCalledWith('signin-flow', expect.objectContaining({ username: 'Alice', password: 'correct-password' }));
		expect(os.confirm).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', title: i18n.ts.accountNotApproved }));
		expect(os.alert).not.toHaveBeenCalled();
		await waitFor(() => expect(unhandledErrorIds()).toEqual([NOT_APPROVED]));
	});

	test('本当にいないアカウントは、これまでどおりユーザー名の画面でエラーになる', async () => {
		mockApi(() => { throw apiError(NO_SUCH_USER); });
		const { container } = await submitUsername('nobody');

		await waitFor(() => expect(os.alert).toHaveBeenCalledWith({ type: 'error', title: i18n.ts.loginFailed, text: i18n.ts.noSuchUser }));
		await waitFor(() => expect(unhandledErrorIds()).toEqual([NO_SUCH_USER]));
		expect(container.querySelector('[data-testid="signin-page-password"]')).toBeNull();
		expect(container.querySelector('[data-testid="signin-page-input"]')).not.toBeNull();
	});
});
