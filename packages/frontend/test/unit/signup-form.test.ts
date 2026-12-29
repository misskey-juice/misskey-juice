/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { directives } from '@/directives/index.js';
import { components } from '@/components/index.js';
import { instance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import MkSignupDialogForm from '@/components/MkSignupDialog.form.vue';

vi.mock('@/os.js', () => ({ alert: vi.fn(async () => {}), popup: vi.fn(() => ({ dispose: vi.fn() })) }));
// ユーザー名の空きの問い合わせ(username/available)には、いつも「空いている」と答える
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn(async () => ({ available: true })) }));
vi.mock('@/accounts.js', () => ({ login: vi.fn() }));

// JUICE: 登録の受付(signup)が理由を付けて断ったときの、登録フォームの出し方
describe('MkSignupDialog.form', () => {
	// サーバーが理由を付けて断るときの本文(Fastifyのエラーの形)
	const rejection = (message: string) => Response.json({ statusCode: 400, error: 'Bad Request', message }, { status: 400 });

	// フォームを埋めて送る。送った後の、エラーが出るまで待つかどうかは呼ぶ側が決める
	async function fillAndSubmit(emailAddress: string, respond: () => Promise<Response>) {
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(respond);
		const result = render(MkSignupDialogForm, { global: { directives, components } });
		const input = (name: string) => result.container.querySelector<HTMLInputElement>(`[data-testid="signup-${name}"] input`)!;
		const submit = result.container.querySelector<HTMLButtonElement>('[data-testid="signup-submit"]')!;
		const emailRejection = () => result.container.querySelector('[data-testid="signup-email-rejection"]');

		await fireEvent.update(input('username'), 'alice');
		await fireEvent.update(input('email'), emailAddress);
		await fireEvent.update(input('password'), 'correct horse battery staple');
		await fireEvent.update(input('password-retype'), 'correct horse battery staple');
		await waitFor(() => expect(submit.disabled).toBe(false));

		await fireEvent.submit(result.container.querySelector('form')!);

		return { input, submit, emailRejection, fetchSpy };
	}

	// エラーが出て、送信の処理(その後の後始末)が終わるのを待つ
	async function waitForError() {
		await waitFor(() => expect(os.alert).toHaveBeenCalled());
		await new Promise(resolve => window.setTimeout(resolve, 0));
	}

	beforeEach(() => {
		instance.emailRequiredForSignup = true;
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.mocked(os.alert).mockClear();
		instance.emailRequiredForSignup = false;
	});

	test.each([
		['EMAIL_PLUS_TAG_NOT_ALLOWED', 'alice+1@example.com', () => i18n.ts._emailUnavailable.plusTag],
		['EMAIL_GMAIL_DOT_NOT_ALLOWED', 'a.lice@gmail.com', () => i18n.ts._emailUnavailable.gmailDot],
	])('%s で断られたら、その理由を出して、アドレスを書き換えるまで送れなくする', async (code, emailAddress, text) => {
		const { input, submit, emailRejection, fetchSpy } = await fillAndSubmit(emailAddress, async () => rejection(code));
		await waitForError();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(JSON.parse(fetchSpy.mock.calls[0][1]?.body as string).emailAddress).toBe(emailAddress);
		expect(os.alert).toHaveBeenCalledTimes(1);
		expect(os.alert).toHaveBeenCalledWith({ type: 'error', text: text() });
		expect(emailRejection()?.textContent).toContain(text());
		expect(submit.disabled).toBe(true);

		await fireEvent.update(input('email'), 'alice@example.com');
		expect(emailRejection()).toBeNull();
		expect(submit.disabled).toBe(false);

		// 断られたアドレスに戻すと、また同じ理由で送れなくなる
		await fireEvent.update(input('email'), emailAddress);
		expect(emailRejection()?.textContent).toContain(text());
		expect(submit.disabled).toBe(true);
	});

	test('送信中にアドレスを書き換えていたら、断られた理由を書き換えた後のアドレスには付けない', async () => {
		let respond: (res: Response) => void = () => {};
		const { input, submit, emailRejection } = await fillAndSubmit('alice+1@example.com', () => new Promise<Response>(resolve => { respond = resolve; }));

		await fireEvent.update(input('email'), 'alice@example.com');
		respond(rejection('EMAIL_PLUS_TAG_NOT_ALLOWED'));
		await waitForError();

		// 送ったアドレスが断られたことは知らせるが、欄にある別のアドレスはそのまま送れる
		expect(os.alert).toHaveBeenCalledWith({ type: 'error', text: i18n.ts._emailUnavailable.plusTag });
		expect(emailRejection()).toBeNull();
		expect(submit.disabled).toBe(false);
	});

	test.each([
		['本文が無い', async () => new Response(null, { status: 400 })],
		['ほかの理由', async () => rejection('DUPLICATED_USERNAME')],
		['JSONではない本文', async () => new Response('Bad Request', { status: 400 })],
	])('メールアドレスの理由が返らないとき(%s)は、これまでどおりのエラーを出して、そのまま送り直せる', async (_, respond) => {
		const { submit, emailRejection } = await fillAndSubmit('alice@example.com', respond);
		await waitForError();

		expect(os.alert).toHaveBeenCalledTimes(1);
		expect(os.alert).toHaveBeenCalledWith({ type: 'error', text: i18n.ts.somethingHappened });
		expect(emailRejection()).toBeNull();
		expect(submit.disabled).toBe(false);
	});

	test('通信に失敗したときは、エラーを1回だけ出す', async () => {
		const { submit, emailRejection } = await fillAndSubmit('alice@example.com', async () => { throw new TypeError('Failed to fetch'); });
		await waitForError();

		expect(os.alert).toHaveBeenCalledTimes(1);
		expect(os.alert).toHaveBeenCalledWith({ type: 'error', text: i18n.ts.somethingHappened });
		expect(emailRejection()).toBeNull();
		expect(submit.disabled).toBe(false);
	});
});
