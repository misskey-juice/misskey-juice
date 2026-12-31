/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: サーバーに保存した下書きを投稿フォームに戻したときの、投稿先と公開範囲。
// 公開範囲を狭くした下書きが公開で投稿されたり、次に書いたものまで下書きの投稿先に投稿されたり、
// 書きかけだったものが消えたりしないことを確かめる。
// (最後に、返信を書き始めるときの公開範囲も確かめている)

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { defineComponent, h, shallowRef } from 'vue';
import type * as Misskey from 'misskey-js';
import { getAccountMenu, getAccounts } from '@/accounts.js';
import { directives } from '@/directives/index.js';
import { components } from '@/components/index.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import * as os from '@/os.js';
import { miLocalStorage } from '@/local-storage.js';
import { uploadFile, UploadAbortedError } from '@/utility/drive.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { prefer } from '@/preferences.js';
import { store } from '@/store.js';
import MkPostForm from '@/components/MkPostForm.vue';

vi.mock('@/os.js', () => ({
	alert: vi.fn(async () => {}),
	confirm: vi.fn(async () => ({ canceled: false })),
	popup: vi.fn(() => ({ dispose: vi.fn() })),
	popupMenu: vi.fn(async () => {}),
	select: vi.fn(async () => ({ canceled: true })),
	apiWithDialog: vi.fn(async () => ({})),
}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn(async () => ({})) }));
vi.mock('@/accounts.js', () => ({ getAccounts: vi.fn(async () => []), getAccountMenu: vi.fn(async () => []) }));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: vi.fn() }));
vi.mock('@/utility/drive.js', async importOriginal => ({ ...await importOriginal<object>(), uploadFile: vi.fn() }));
vi.mock('@/i.js', () => {
	const $i = { id: 'me', username: 'me', host: null, avatarUrl: 'https://example.com/avatar.png', isSilenced: false, policies: { scheduledNoteLimit: 1 } };
	return { $i, iAmModerator: false, iAmAdmin: false, ensureSignin: () => $i, notesCount: 100, incNotesCount: vi.fn() };
});

/** すぐに終わる処理(モックにしたAPIの応答や、画面への反映)が、ぜんぶ終わるのを待つ */
const settle = () => new Promise<void>(resolve => {
	window.setTimeout(resolve);
});

const createUser = (id: string) => ({ id, username: id, host: null }) as Misskey.entities.UserLite;
const channel = { id: 'ch', name: 'channel', color: '#000', isSensitive: false, allowRenoteToExternal: true, federationTag: null, userId: 'bob' };
const noteOutside = { id: 'outside', userId: 'bob', user: createUser('bob'), visibility: 'public', text: 'hi' } as Misskey.entities.Note;
const noteInChannel = { ...noteOutside, id: 'inside', channelId: channel.id, channel } as Misskey.entities.Note;

function createDraft(data: Partial<Misskey.entities.NoteDraft>): Misskey.entities.NoteDraft {
	return {
		id: 'draft',
		text: 'draft text',
		cw: null,
		visibility: 'public',
		visibleUserIds: [],
		isMutualOnly: false,
		localOnly: false,
		files: [],
		reactionAcceptance: null,
		...data,
	} as Misskey.entities.NoteDraft;
}

/** タイムラインやチャンネルの上に出ている、投稿しても閉じない投稿フォーム(freezeAfterPostedにすると、投稿したら閉じるほう) */
async function mountForm(props: { channel?: typeof channel, specified?: Misskey.entities.UserLite, reply?: Misskey.entities.Note, freezeAfterPosted?: boolean, instant?: boolean, initialText?: string, initialCw?: string, initialFiles?: Misskey.entities.DriveFile[] } = {}) {
	const postForm = shallowRef<InstanceType<typeof MkPostForm>>();
	const { container } = render(defineComponent(() => () => h(MkPostForm, { ref: postForm, fixed: true, autofocus: false, ...props } as InstanceType<typeof MkPostForm>['$props'])), {
		global: {
			directives,
			components,
			stubs: {
				MkNoteSimple: true, MkAcct: true, XPostFormAttaches: true,
				MkInfo: defineComponent((_, { slots }) => () => h('div', slots.default?.())),
				MkUploaderItems: defineComponent((props: { items: { name: string }[] }) => () => h('ul', props.items.map(item => h('li', { class: 'fileToUpload' }, item.name))), { props: ['items'] }),
			},
		},
	});
	// 書きかけの復元と、変更の監視が始まるのを待つ
	await settle();

	const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="post-form-text"]')!;

	/** 投稿・予約のボタンを押して、送ったあとの片付けが終わるのを待つ */
	async function submit() {
		const sent = () => vi.mocked(os.apiWithDialog).mock.calls.length + vi.mocked(misskeyApi).mock.calls.filter(([endpoint]) => endpoint === 'notes/create').length;
		const before = sent();
		await clickSubmit();
		await waitFor(() => expect(sent()).toBe(before + 1));
		await settle();
	}

	const clickSubmit = () => fireEvent.click(container.querySelector('[data-testid="post-form-submit"]')!);

	/** ヘッダーのボタンを押して出るメニューの項目を選ぶ */
	async function chooseMenu(button: string, text: string) {
		vi.mocked(os.popupMenu).mockClear();
		await fireEvent.click(container.querySelector(button)!);
		await waitFor(() => expect(os.popupMenu).toHaveBeenCalledTimes(1));
		const items = vi.mocked(os.popupMenu).mock.lastCall![0] as { text?: string; action?: () => unknown }[];
		await items.find(item => item.text === text)!.action!();
	}

	return {
		container,
		textarea,
		submit,
		clickSubmit,

		/** 投稿先として名前を出しているチャンネル */
		shownChannel: () => container.querySelector('header .ti-device-tv')?.closest('button')?.textContent.trim(),

		/** 投稿して、サーバーに送った内容を返す */
		async post(text?: string) {
			if (text != null) await fireEvent.update(textarea, text);
			vi.mocked(misskeyApi).mockClear();
			await submit();
			const calls = vi.mocked(misskeyApi).mock.calls.filter(([endpoint]) => endpoint === 'notes/create');
			expect(calls.length).toBe(1);
			return calls[0][1] as Misskey.entities.NotesCreateRequest;
		},

		/** アカウントのメニュー → 下書きの一覧 → 戻す */
		async restore(draft: Misskey.entities.NoteDraft) {
			await chooseMenu('header button', i18n.ts._drafts.listDrafts);
			const events = vi.mocked(os.popup).mock.lastCall![2] as unknown as { restore: (draft: Misskey.entities.NoteDraft) => Promise<void> };
			await events.restore(draft);
			await settle();
		},

		/** 公開範囲を選び直す */
		async changeVisibility(visibility: string) {
			await fireEvent.click(container.querySelector(':is(.ti-world, .ti-home, .ti-lock, .ti-mail)')!.closest('button')!);
			const events = vi.mocked(os.popup).mock.lastCall![2] as unknown as { changeVisibility: (visibility: string, isMutualOnly: boolean) => void };
			events.changeVisibility(visibility, false);
			await settle();
		},

		/** 「その他」のメニューのリセット */
		async reset() {
			await chooseMenu('header :has(> .ti-dots)', i18n.ts.reset);
			await settle();
		},

		/** 投稿するアカウントを選び直す */
		async changeAccount(id: string) {
			await fireEvent.click(container.querySelector('header button')!);
			await waitFor(() => expect(getAccountMenu).toHaveBeenCalled());
			await vi.mocked(getAccountMenu).mock.lastCall![0].onChoose!(createUser(id) as Misskey.entities.MeDetailed);
			await settle();
		},

		/** 投稿の言語を選び直す */
		async changeLang(result: string) {
			vi.mocked(os.select).mockResolvedValueOnce({ canceled: false, result });
			await chooseMenu('header :has(> .ti-dots)', i18n.ts._postLanguage.title);
			await settle();
		},

		/** まだアップロードしていないファイルを付ける */
		async attach(name: string) {
			await fireEvent.drop(container.firstElementChild!, { dataTransfer: { files: [new File([], name)] } });
			await settle();
		},

		/** まだアップロードしていないファイル */
		filesToUpload: () => Array.from(container.querySelectorAll('.fileToUpload')).map(element => element.textContent),

		/** 閉じようとしたときに、閉じてよいか確かめるかどうか */
		async asksBeforeClosing() {
			vi.mocked(os.confirm).mockClear();
			await postForm.value!.canClose();
			return vi.mocked(os.confirm).mock.calls.length > 0;
		},
	};
}

/** 途中のアップロードを終わらせる */
let finishUpload = () => {};

/** 投稿・予約のために、サーバーに送ったノートの本文 */
const sentTexts = () => [...vi.mocked(misskeyApi).mock.calls, ...vi.mocked(os.apiWithDialog).mock.calls]
	.filter(([endpoint]) => ['notes/create', 'notes/drafts/create', 'notes/drafts/update'].includes(endpoint))
	.map(([, params]) => (params as { text: string | null }).text);

/** 投稿するときに使ったアカウントのトークン(メインのアカウントはundefined) */
const usedTokens = () => vi.mocked(misskeyApi).mock.calls.filter(([endpoint]) => endpoint === 'notes/create').map(([, , token]) => token);

/** ブラウザに保存している書きかけ */
const storedDrafts = () => JSON.parse(miLocalStorage.getItem('drafts') ?? '{}') as Record<string, unknown>;

/** 投稿したので消した、サーバーの下書き */
const deletedDrafts = () => vi.mocked(misskeyApi).mock.calls
	.filter(([endpoint]) => endpoint === 'notes/drafts/delete')
	.map(([, params]) => (params as { draftId: string }).draftId);

/** いろいろ指定してある書きかけ */
const writing = {
	updatedAt: '2026-01-01T00:00:00Z',
	data: {
		text: 'unfinished',
		useCw: true,
		cw: 'unfinished cw',
		visibility: 'followers',
		localOnly: true,
		isAIGenerated: true,
		hideFromMediaTimeline: true,
		isNovel: true,
		files: [{ id: 'file', name: 'file.png', isAIGenerated: true }],
		poll: { choices: ['a', 'b'], multiple: true, expiresAt: null, expiredAfter: null },
		quoteId: 'quoted',
		reactionAcceptance: 'likeOnly',
		scheduledAt: null,
	},
};
/** それを投稿したときに、サーバーに送る内容 */
const writingParams = {
	text: 'unfinished',
	cw: 'unfinished cw',
	visibility: 'followers',
	localOnly: true,
	isAIGenerated: true,
	hideFromMediaTimeline: true,
	isNovel: true,
	fileIds: ['file'],
	poll: writing.data.poll,
	renoteId: 'quoted',
	reactionAcceptance: 'likeOnly',
};

beforeEach(() => {
	instance.maxNoteTextLength = 3000;
	Object.assign(prefer.s, { defaultNoteVisibility: 'home', defaultNoteLocalOnly: false, rememberNoteVisibility: false, keepOriginalFilename: true, animation: false });
	vi.mocked(misskeyApi).mockImplementation((async (endpoint: string, params: { userIds: string[] }) => {
		if (endpoint === 'notes/create') return { createdNote: { id: 'created' } };
		if (endpoint === 'users/show') return params.userIds.map(createUser);
		return {};
	}) as unknown as typeof misskeyApi);
	vi.mocked(getAccounts).mockResolvedValue([{ id: 'sub', token: 'sub token' }] as Awaited<ReturnType<typeof getAccounts>>);
	vi.mocked(uploadFile).mockImplementation((_, options) => {
		const name = options!.name!;
		let abort = () => {};
		const filePromise = new Promise<Misskey.entities.DriveFile>((resolve, reject) => {
			finishUpload = () => resolve({ id: `uploaded ${name}`, name } as Misskey.entities.DriveFile);
			abort = () => reject(new UploadAbortedError());
		});
		return { filePromise, abort };
	});
});

afterEach(() => {
	cleanup();
	miLocalStorage.removeItem('drafts');
	for (const key of ['visibility', 'localOnly', 'isMutualOnly', 'postFormHashtags', 'postFormWithHashtags'] as const) store.reset(key);
	vi.clearAllMocks();
});

describe('MkPostForm: 下書きを戻したとき', () => {
	describe('公開範囲を狭くした下書きを、チャンネルの投稿フォームに戻したら、チャンネルの外に、下書きの公開範囲で投稿する', () => {
		test.each([
			['フォロワー', { visibility: 'followers' }, { visibility: 'followers' }],
			['指名', { visibility: 'specified', visibleUserIds: ['carol'] }, { visibility: 'specified', visibleUserIds: ['carol'] }],
			['相互のみ', { visibility: 'specified', isMutualOnly: true }, { visibility: 'specified', isMutualOnly: true, visibleUserIds: undefined }],
		] as [string, Partial<Misskey.entities.NoteDraft>, Partial<Misskey.entities.NotesCreateRequest>][])('%s', async (_, data, expected) => {
			for (const reply of [undefined, noteOutside]) {
				const form = await mountForm({ channel });
				await form.restore(createDraft({ ...data, reply, replyId: reply?.id }));

				const params = await form.post();
				expect(params).toMatchObject({ text: 'draft text', ...expected });
				expect(params.channelId).toBeUndefined();
				expect(params.replyId).toBe(reply?.id);
				cleanup();
			}
		});
	});

	test('チャンネルの下書き・チャンネルの中のノートへの返信の下書きは、どこに戻しても、そのチャンネルに公開で投稿する', async () => {
		for (const data of [
			{ channel, channelId: channel.id },
			{ reply: noteInChannel, replyId: noteInChannel.id },
			// 返信がどこに入るかは、返信先で決まる(下書きの公開範囲は使われない)
			{ reply: noteInChannel, replyId: noteInChannel.id, visibility: 'followers' },
			{ reply: noteInChannel, replyId: noteInChannel.id, visibility: 'specified', isMutualOnly: true },
		] as Partial<Misskey.entities.NoteDraft>[]) {
			const form = await mountForm();
			await form.restore(createDraft(data));

			expect(await form.post()).toMatchObject({ channelId: channel.id, visibility: 'public', isMutualOnly: false, localOnly: true });
			cleanup();
		}
	});

	test('チャンネルの外で書いた公開の下書きは、チャンネルの投稿フォームに戻したら、そのチャンネルに投稿する', async () => {
		const form = await mountForm({ channel });
		await form.restore(createDraft({}));

		expect(await form.post()).toMatchObject({ channelId: channel.id, visibility: 'public' });
	});

	test('投稿先が、その投稿フォームのチャンネルと違うときは、投稿先のチャンネルの名前を出す', async () => {
		const other = { ...channel, id: 'other', name: 'other channel' };

		const onTimeline = await mountForm();
		expect(onTimeline.shownChannel()).toBeUndefined();
		await onTimeline.restore(createDraft({ channel: other, channelId: other.id }));
		expect(onTimeline.shownChannel()).toBe('other channel');
		await onTimeline.post();
		expect(onTimeline.shownChannel()).toBeUndefined();
		cleanup();

		const inChannel = await mountForm({ channel });
		expect(inChannel.shownChannel()).toBeUndefined();
		await inChannel.restore(createDraft({ channel: { ...channel }, channelId: channel.id }));
		expect(inChannel.shownChannel()).toBeUndefined();
		await inChannel.restore(createDraft({ channel: other, channelId: other.id }));
		expect(inChannel.shownChannel()).toBe('other channel');
	});

	test('続けて別の下書きを戻したら、前の下書きのチャンネルは残らない', async () => {
		const form = await mountForm();
		await form.restore(createDraft({ id: 'first', channel, channelId: channel.id }));
		await form.restore(createDraft({ id: 'second', visibility: 'followers' }));

		const params = await form.post();
		expect(params.visibility).toBe('followers');
		expect(params.channelId).toBeUndefined();
		expect(deletedDrafts()).toEqual(['second']);

		// 戻るのは、最初の下書きを戻す前の投稿先・公開範囲
		const next = await form.post('next');
		expect(next.visibility).toBe('home');
		expect(next.channelId).toBeUndefined();
	});

	test('投稿したあとは、下書きを戻す前の投稿先・公開範囲に戻る', async () => {
		const form = await mountForm();
		await form.restore(createDraft({ channel, channelId: channel.id }));
		expect(await form.post()).toMatchObject({ channelId: channel.id });
		expect(deletedDrafts()).toEqual(['draft']);

		const next = await form.post('next');
		expect(next).toMatchObject({ text: 'next', visibility: 'home', localOnly: false });
		expect(next.channelId).toBeUndefined();
		// 投稿し終えた下書きを、もう一度消そうとしない
		expect(deletedDrafts()).toEqual([]);

		await form.restore(createDraft({ visibility: 'followers', reply: noteOutside, replyId: noteOutside.id }));
		expect(await form.post()).toMatchObject({ replyId: noteOutside.id, visibility: 'followers' });
		const afterReply = await form.post('after the reply');
		expect(afterReply.replyId).toBeUndefined();
		expect(afterReply.visibility).toBe('home');

		await form.restore(createDraft({ renote: noteOutside, renoteId: noteOutside.id }));
		expect(await form.post()).toMatchObject({ renoteId: noteOutside.id });
		expect((await form.post('after the quote')).renoteId).toBeUndefined();
	});

	test('チャンネルの投稿フォームも、チャンネルの外への下書きを投稿したあとは、チャンネルに戻る', async () => {
		const form = await mountForm({ channel });
		await form.restore(createDraft({ visibility: 'followers' }));
		await form.post();

		expect(await form.post('next')).toMatchObject({ channelId: channel.id, visibility: 'public', localOnly: true });
	});

	test('指名の投稿フォームは、下書きを投稿したあと、元の宛先に戻る', async () => {
		const form = await mountForm({ specified: createUser('bob') });
		await form.restore(createDraft({ visibility: 'specified', visibleUserIds: ['carol'] }));
		expect(await form.post()).toMatchObject({ visibility: 'specified', visibleUserIds: ['carol'] });

		expect(await form.post('next')).toMatchObject({ visibility: 'specified', visibleUserIds: ['bob'] });

		await form.restore(createDraft({ visibility: 'specified', isMutualOnly: true }));
		expect(await form.post()).toMatchObject({ visibility: 'specified', isMutualOnly: true, visibleUserIds: undefined });

		expect(await form.post('after the mutual-only note')).toMatchObject({ visibility: 'specified', isMutualOnly: false, visibleUserIds: ['bob'] });
	});

	test('リセットしたときも、下書きを戻す前の投稿先・公開範囲に戻る。戻した下書きは消さない', async () => {
		const form = await mountForm();
		await form.restore(createDraft({ channel, channelId: channel.id }));
		await form.reset();
		expect(form.textarea.value).toBe('');
		expect(storedDrafts()).toEqual({});

		const params = await form.post('next');
		expect(params.channelId).toBeUndefined();
		expect(params.visibility).toBe('home');
		expect(deletedDrafts()).toEqual([]);
	});

	describe('書きかけがあるときに下書きを戻しても、投稿・予約・リセットをしたら、書きかけだったものに戻る', () => {
		const scheduledAt = Date.now() + 60 * 60 * 1000;

		test.each([
			['ふつうの投稿の下書き', {}, 'note:me'],
			['返信の下書き', { reply: noteOutside, replyId: noteOutside.id }, 'reply:outside'],
			['チャンネルの下書き', { channel, channelId: channel.id }, 'channel:chnote:me'],
		] as [string, Partial<Misskey.entities.NoteDraft>, string][])('%s', async (_, data, draftKey) => {
			for (const action of ['post', 'schedule', 'reset']) {
				const withHashtags = action === 'post';
				store.set('postFormHashtags', '#always');
				store.set('postFormWithHashtags', withHashtags);
				miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
				const form = await mountForm();
				expect(form.textarea.value).toBe('unfinished');

				await form.restore(createDraft({ ...data, hashtag: '#draft', scheduledAt: action === 'schedule' ? scheduledAt : null }));
				expect(form.textarea.value).toBe('draft text');
				expect(storedDrafts()[draftKey]).toMatchObject({ data: { text: 'draft text' } });
				if (action === 'post') {
					// 書きかけのほうの指定は、下書きに混ざらない
					expect(await form.post()).toMatchObject({
						text: 'draft text #draft', cw: null, visibility: 'public', isAIGenerated: false, hideFromMediaTimeline: false, isNovel: false, fileIds: undefined, poll: null, reactionAcceptance: null,
					});
				} else if (action === 'schedule') {
					await form.submit();
				} else {
					await form.reset();
				}

				expect(form.textarea.value).toBe('unfinished');
				expect(storedDrafts()).toEqual({ 'note:me': writing });
				expect(await form.post()).toMatchObject({ ...writingParams, text: withHashtags ? 'unfinished #always' : 'unfinished' });
				cleanup();
			}
		});
	});

	test.each([
		['CW', { useCw: true, cw: 'only the cw' }],
		['ファイル', { files: [{ id: 'only file' }] }],
		['投票', { poll: writing.data.poll }],
		['引用', { quoteId: 'quoted' }],
	])('%sだけの書きかけも、消えずに元に戻る', async (_, data) => {
		const only = { ...writing, data: { ...writing.data, text: '', useCw: false, cw: null, files: [], poll: null, quoteId: null, ...data } };
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': only }));
		const form = await mountForm();
		await form.restore(createDraft({}));
		await form.post();

		expect(storedDrafts()).toEqual({ 'note:me': only });
	});

	test('予約して投稿する書きかけは、予約したまま元に戻る', async () => {
		const scheduledAt = Date.now() + 60 * 60 * 1000;
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': { ...writing, data: { ...writing.data, scheduledAt } } }));
		const form = await mountForm();
		await form.restore(createDraft({}));
		await form.post();

		await form.submit();
		expect(os.apiWithDialog).toHaveBeenLastCalledWith('notes/drafts/create', expect.objectContaining({ text: 'unfinished', scheduledAt, isActuallyScheduled: true }));
	});

	test('書きかけの投票は、戻した下書きに投票があっても、元の選択肢で出し直す', async () => {
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const form = await mountForm();
		const choices = () => Array.from(form.container.querySelectorAll<HTMLInputElement>('li input')).map(input => input.value);
		expect(choices()).toEqual(['a', 'b']);

		await form.restore(createDraft({ poll: { choices: ['x', 'y', 'z'], multiple: false, expiresAt: null, expiredAfter: null } }));
		expect(choices()).toEqual(['x', 'y', 'z']);
		expect((await form.post()).poll).toMatchObject({ choices: ['x', 'y', 'z'] });
		expect(choices()).toEqual(['a', 'b']);

		await form.restore(createDraft({ poll: { choices: ['x', 'y', 'z'], multiple: false, expiresAt: null, expiredAfter: null } }));
		await form.reset();
		expect(choices()).toEqual(['a', 'b']);
	});

	test('チャンネルの投稿フォームで、チャンネルの外への下書きを投稿しても、ふつうの投稿の書きかけは消えない', async () => {
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const form = await mountForm({ channel });
		await form.restore(createDraft({ visibility: 'followers' }));
		expect(storedDrafts()['note:me']).toMatchObject({ data: { text: 'draft text' } });
		await form.post();

		expect(form.textarea.value).toBe('');
		expect(storedDrafts()).toEqual({ 'note:me': writing });
	});

	test('投稿したら閉じる投稿フォームでは、投稿した内容を見せたまま、保存してあった書きかけだけを元に戻す', async () => {
		for (const data of [{}, { reply: noteOutside, replyId: noteOutside.id }]) {
			miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
			const form = await mountForm({ freezeAfterPosted: true });
			await form.restore(createDraft(data));
			await form.post();

			expect(form.textarea.value).toBe('draft text');
			expect(storedDrafts()).toEqual({ 'note:me': writing });
			cleanup();
		}
	});

	test('書きかけを出さない投稿フォーム(共有のページや、宛先を決めて開いたもの)で下書きを戻しても、保存してあった書きかけは消えない', async () => {
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const shared = await mountForm({ instant: true });
		for (const action of ['reset', 'post'] as const) {
			await shared.restore(createDraft({}));
			await shared[action]();
			expect(shared.textarea.value).toBe('');
			expect(storedDrafts()).toEqual({ 'note:me': writing });
		}
		miLocalStorage.setItem('drafts', JSON.stringify({ 'reply:outside': writing }));
		await shared.restore(createDraft({ reply: noteOutside, replyId: noteOutside.id }));
		await shared.post();
		expect(storedDrafts()).toEqual({ 'reply:outside': writing });
		cleanup();

		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const toBob = await mountForm({ specified: createUser('bob'), freezeAfterPosted: true });
		await toBob.restore(createDraft({}));
		await toBob.post();
		expect(storedDrafts()).toEqual({ 'note:me': writing });
	});

	test('予約したら閉じる投稿フォームでも、閉じるまでの間に、書きかけだったものを見せない', async () => {
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const form = await mountForm({ freezeAfterPosted: true });
		await form.restore(createDraft({ scheduledAt: Date.now() + 60 * 60 * 1000 }));
		await form.submit();

		expect(form.textarea.value).toBe('');
		expect(storedDrafts()).toEqual({ 'note:me': writing });
	});

	test('下書きのハッシュタグは、投稿したら閉じる投稿フォームでも、次に書くノートに残さない', async () => {
		for (const withHashtags of [true, false]) {
			store.set('postFormHashtags', '#always');
			store.set('postFormWithHashtags', withHashtags);
			const form = await mountForm({ freezeAfterPosted: true });
			await form.restore(createDraft({ hashtag: '#draft' }));
			expect(await form.post()).toMatchObject({ text: 'draft text #draft' });
			cleanup();

			const next = await mountForm();
			expect(await next.post('next')).toMatchObject({ text: withHashtags ? 'next #always' : 'next' });
			cleanup();
		}
	});

	test('書きかけの投稿アカウントと言語も、選び直していても元に戻る', async () => {
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const form = await mountForm();
		await form.changeAccount('sub');
		await form.changeLang('en-US');

		await form.restore(createDraft({}));
		await form.changeAccount('me');
		await form.changeLang('ko-KR');
		expect(await form.post()).toMatchObject({ text: 'draft text', lang: 'ko-KR' });
		expect(usedTokens()).toEqual([undefined]);

		expect(await form.post()).toMatchObject({ text: 'unfinished', lang: 'en-US' });
		expect(usedTokens()).toEqual(['sub token']);
	});

	test.each(['', 'draft text'])('ほかに書きかけがなければ、選んでおいたアカウントで下書きを投稿したあとは、メインのアカウントに戻る (%j)', async text => {
		const form = await mountForm();
		await fireEvent.update(form.textarea, text);
		await form.changeAccount('sub');
		await form.restore(createDraft({}));
		await form.post();
		expect(usedTokens()).toEqual(['sub token']);

		await form.post('next');
		expect(usedTokens()).toEqual([undefined]);
	});

	test('外しておいた「小説」フラグは、ファイルに付いていても、外したまま元に戻る', async () => {
		const novel = { ...writing, data: { ...writing.data, isNovel: false, files: [{ id: 'novel', name: 'novel.txt', isNovel: true, isAIGenerated: true }] } };
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': novel }));
		const form = await mountForm();
		await fireEvent.click(form.container.querySelector('footer .ti-book')!.closest('button')!);
		await settle();
		const stored = storedDrafts();
		expect(stored).toMatchObject({ 'note:me': { data: { isNovel: false } } });

		await form.restore(createDraft({}));
		await form.post();
		expect(storedDrafts()).toEqual(stored);
		expect(await form.post()).toMatchObject({ text: 'unfinished', isNovel: false, fileIds: ['novel'] });
	});

	test.each(['with a photo', 'draft text'])('書きかけに付けてあった、まだアップロードしていないファイルは、下書きと一緒に投稿しない (%s)', async text => {
		const form = await mountForm();
		await fireEvent.update(form.textarea, text);
		await form.attach('photo.png');
		expect(form.filesToUpload()).toEqual(['photo.png']);

		await form.restore(createDraft({}));
		expect(form.filesToUpload()).toEqual([]);
		expect(await form.post()).toMatchObject({ text: 'draft text', fileIds: undefined });

		expect(form.textarea.value).toBe(text);
		expect(form.filesToUpload()).toEqual(['photo.png']);

		// 続けて別の下書きを戻したときに、前の下書きに付けたものが残らない
		await form.restore(createDraft({ id: 'first' }));
		await form.attach('for the first draft.png');
		await form.restore(createDraft({ id: 'second' }));
		expect(form.filesToUpload()).toEqual([]);
		// 裏に残っているファイルも、閉じると消えるので、閉じる前に確かめる
		expect(await form.asksBeforeClosing()).toBe(true);
		await form.reset();
		expect(form.filesToUpload()).toEqual(['photo.png']);
	});

	test('まだアップロードしていないファイルがなければ、下書きを戻していても、確かめずに閉じる', async () => {
		miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
		const form = await mountForm();
		await form.restore(createDraft({}));
		expect(await form.asksBeforeClosing()).toBe(false);
	});

	describe('「下書きに保存」したあとに残っていたものは、その下書きを投稿・リセットしたら、もう出てこない', () => {
		const data = { ...writing.data, text: 'draft text', useCw: false, cw: 'switched off', files: [{ id: 'file' }], poll: { choices: ['a', 'b'], multiple: false, expiresAt: null, expiredAfter: null }, quoteId: null, scheduledAt: Date.now() + 60 * 60 * 1000 };
		const draft = { files: [{ id: 'file' }], poll: { choices: ['a', 'b'], multiple: false, expiresAt: null, expiredAfter: null } } as Partial<Misskey.entities.NoteDraft>;

		test.each([
			['同じ投稿フォームに残っていたもの', {}, 'note:me'],
			['返信の投稿フォームに残っていたもの', { reply: noteOutside, replyId: noteOutside.id }, 'reply:outside'],
		] as [string, Partial<Misskey.entities.NoteDraft>, string][])('%s', async (_, target, draftKey) => {
			for (const [freezeAfterPosted, action] of [[false, 'post'], [true, 'post'], [false, 'reset']] as const) {
				miLocalStorage.setItem('drafts', JSON.stringify({ [draftKey]: { ...writing, data } }));
				const form = await mountForm({ freezeAfterPosted });
				// 先に間違えて別の下書きを戻しても変わらない
				await form.restore(createDraft({ ...target, id: 'wrong', text: 'wrong draft' }));
				await form.restore(createDraft({ ...draft, ...target }));
				await form[action]();

				expect(form.textarea.value).toBe(freezeAfterPosted ? 'draft text' : '');
				expect(storedDrafts()).toEqual({});
				if (!freezeAfterPosted) expect(await form.post('next')).toMatchObject({ text: 'next', cw: null, fileIds: undefined, poll: null });
				cleanup();
			}
		});

		test.each([
			['本文', { text: 'draft text, and more' }],
			['CW', { useCw: true }],
			['ファイル', { files: [{ id: 'other' }] }],
			['投票', { poll: { ...data.poll, choices: ['a', 'c'] } }],
			['引用', { quoteId: 'quoted' }],
		])('%sが違うものは、書きかけとして残す', async (_, change) => {
			const other = { ...writing, data: { ...data, ...change } };
			miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': other }));
			const form = await mountForm();
			await form.restore(createDraft(draft));
			await form.post();

			expect(form.textarea.value).toBe(other.data.text);
			expect(storedDrafts()).toEqual({ 'note:me': other });
		});

		test('同じ内容の下書きを戻しただけで、投稿したのが別の下書きなら、書きかけとして残す', async () => {
			const same = { ...writing, data };
			miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': same }));
			const form = await mountForm();
			await form.restore(createDraft(draft));
			await form.restore(createDraft({ id: 'other', text: 'other draft' }));
			await form.post();

			expect(form.textarea.value).toBe('draft text');
			expect(storedDrafts()).toEqual({ 'note:me': same });
		});
	});

	describe('投稿している途中で、投稿フォームの中身が入れ替わったとき', () => {
		const future = Date.now() + 60 * 60 * 1000;

		test('アップロード中にリセットしたら、投稿も予約もやめる。書きかけだったものを投稿しない', async () => {
			for (const scheduledAt of [null, future]) {
				miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
				const form = await mountForm();
				await form.restore(createDraft({ scheduledAt }));
				await form.attach('photo.png');
				await form.clickSubmit();
				expect(uploadFile).toHaveBeenCalled();
				await form.reset();

				expect(sentTexts()).toEqual([]);
				expect(form.textarea.value).toBe('unfinished');
				expect(storedDrafts()).toEqual({ 'note:me': writing });
				cleanup();
			}
		});

		test('アップロード中に下書きを戻したら、投稿をやめる。戻した下書きを投稿しない', async () => {
			const form = await mountForm();
			await fireEvent.update(form.textarea, 'with a photo');
			await form.attach('photo.png');
			await form.clickSubmit();
			await form.restore(createDraft({ isAIGenerated: true, files: [{ id: 'file' }] as Misskey.entities.DriveFile[] }));
			finishUpload();
			await settle();
			expect(sentTexts()).toEqual([]);
			expect(misskeyApi).not.toHaveBeenCalledWith('drive/files/update', expect.anything(), undefined);

			expect(await form.post()).toMatchObject({ text: 'draft text', fileIds: ['file'] });

			// 途中だったほうは、もう一度投稿できる
			expect(form.textarea.value).toBe('with a photo');
			vi.mocked(misskeyApi).mockClear();
			await form.clickSubmit();
			finishUpload();
			await waitFor(() => expect(misskeyApi).toHaveBeenCalledWith('notes/create', expect.objectContaining({ text: 'with a photo', fileIds: ['uploaded photo.png'] }), undefined));
		});

		test('ファイルをAI生成物にしている間に下書きを戻したら、投稿をやめる', async () => {
			let respond = () => {};
			vi.mocked(misskeyApi).mockImplementation((async (endpoint: string) => {
				if (endpoint === 'drive/files/update') await new Promise<void>(resolve => { respond = resolve; });
				return { createdNote: { id: 'created' } };
			}) as unknown as typeof misskeyApi);
			miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': { ...writing, data: { ...writing.data, files: [{ id: 'file', name: 'file.png' }] } } }));
			const form = await mountForm();
			await form.clickSubmit();
			await waitFor(() => expect(misskeyApi).toHaveBeenCalledWith('drive/files/update', expect.anything(), undefined));
			await form.restore(createDraft({}));
			respond();
			await settle();

			expect(sentTexts()).toEqual([]);
			await form.reset();
			expect(form.textarea.value).toBe('unfinished');
		});

		test('リセットしてよいか確かめている間に投稿が終わったら、元に戻した書きかけは消さない', async () => {
			let answer = () => {};
			vi.mocked(os.confirm).mockImplementationOnce(() => new Promise(resolve => { answer = () => resolve({ canceled: false }); }));
			miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
			const form = await mountForm();
			await form.restore(createDraft({}));
			await form.attach('photo.png');
			await form.clickSubmit();
			const resetting = form.reset();
			finishUpload();
			await waitFor(() => expect(form.textarea.value).toBe('unfinished'));
			await settle();
			answer();
			await resetting;

			expect(form.textarea.value).toBe('unfinished');
			expect(storedDrafts()).toEqual({ 'note:me': writing });
			expect(deletedDrafts()).toEqual(['draft']);
		});

		describe('サーバーに送ったあと', () => {
			let respond = (_isAccepted = true) => {};
			beforeEach(() => {
				vi.mocked(misskeyApi).mockImplementation((async (endpoint: string) => {
					if (endpoint === 'notes/create') await new Promise<void>((resolve, reject) => { respond = isAccepted => isAccepted === false ? reject(new Error('refused')) : resolve(); });
					return { createdNote: { id: 'created' } };
				}) as unknown as typeof misskeyApi);
			});

			test('リセットしたら、元に戻した書きかけも、その投稿アカウントも消さない', async () => {
				miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
				const form = await mountForm();
				await form.changeAccount('sub');
				await form.restore(createDraft({}));
				await form.clickSubmit();
				await settle();
				await form.reset();
				expect(form.textarea.value).toBe('unfinished');
				respond();
				await settle();

				expect(form.textarea.value).toBe('unfinished');
				expect(storedDrafts()).toEqual({ 'note:me': writing });
				// 送ったほうは投稿できているので、サーバーの下書きは消す
				expect(deletedDrafts()).toEqual(['draft']);

				await form.clickSubmit();
				await waitFor(() => expect(misskeyApi).toHaveBeenLastCalledWith('notes/create', expect.objectContaining({ text: 'unfinished' }), 'sub token'));
			});

			test.each([true, false])('リセットしてから、もう一度下書きを戻しても、書きかけだったものは消えない (投稿できた: %s)', async isAccepted => {
				miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
				const form = await mountForm();
				await form.restore(createDraft({ id: 'first' }));
				await form.clickSubmit();
				await settle();
				await form.reset();
				await form.restore(createDraft({ id: 'second', text: 'second text' }));
				respond(isAccepted);
				await settle();
				expect(form.textarea.value).toBe('second text');

				await form.reset();
				expect(form.textarea.value).toBe('unfinished');
				expect(storedDrafts()).toEqual({ 'note:me': writing });
			});

			test('入れ替わったあとのものは、送ったものと同じアカウントから投稿しない', async () => {
				for (const replace of ['restore', 'reset'] as const) {
					const form = await mountForm();
					await fireEvent.update(form.textarea, 'just sent');
					await form.changeAccount('sub');
					await form.clickSubmit();
					await settle();
					await (replace === 'restore' ? form.restore(createDraft({})) : form.reset());
					respond();
					await settle();
					expect(usedTokens()).toEqual(['sub token']);

					if (replace === 'reset') await fireEvent.update(form.textarea, 'next');
					await form.clickSubmit();
					await settle();
					expect(usedTokens()).toEqual(['sub token', undefined]);
					respond();
					await settle();
					await fireEvent.update(form.textarea, 'after that');
					await form.clickSubmit();
					await settle();
					expect(usedTokens()).toEqual(['sub token', undefined, undefined]);
					cleanup();
					vi.mocked(misskeyApi).mockClear();
				}
			});

			test('別の下書きを戻したら、その下書きは、投稿フォームからもサーバーからも消さない', async () => {
				const form = await mountForm();
				await form.restore(createDraft({ id: 'first' }));
				await form.clickSubmit();
				await form.restore(createDraft({ id: 'second', text: 'second text' }));
				respond();
				await settle();

				expect(form.textarea.value).toBe('second text');
				expect(deletedDrafts()).toEqual(['first']);
			});

			test('投稿したら閉じる投稿フォームでは、別の下書きを戻していても、保存してあった書きかけを元に戻す', async () => {
				const saved = (text: string) => ({ 'note:me': { ...writing, data: { ...writing.data, text, useCw: false, files: [], poll: null, quoteId: null } } });
				for (const [stored, expected] of [
					[{ 'note:me': writing }, { 'note:me': writing }],
					// 投稿したものと同じ内容なら、もう残さない。戻しただけの下書きと同じ内容なら、まだ投稿していないので残す
					[saved('draft text'), {}],
					[saved('second text'), saved('second text')],
				]) {
					miLocalStorage.setItem('drafts', JSON.stringify(stored));
					const form = await mountForm({ freezeAfterPosted: true });
					await form.restore(createDraft({ id: 'first' }));
					await form.clickSubmit();
					await form.restore(createDraft({ id: 'second', text: 'second text' }));
					respond();
					await settle();

					expect(storedDrafts()).toEqual(expected);
					expect(deletedDrafts()).toEqual(['first']);
					cleanup();
					vi.mocked(misskeyApi).mockClear();
				}
			});

			test('送ったノートは、書きかけとして残さない', async () => {
				const form = await mountForm();
				await fireEvent.update(form.textarea, 'just sent');
				await settle();
				await form.clickSubmit();
				await form.restore(createDraft({}));
				respond();
				await settle();
				expect(form.textarea.value).toBe('draft text');

				await form.clickSubmit();
				respond();
				await settle();
				expect(form.textarea.value).toBe('');
				expect(storedDrafts()).toEqual({});
				expect(sentTexts()).toEqual(['just sent', 'draft text']);
			});
		});
	});

	test('チャンネルの投稿フォームで、チャンネルの外に投稿することになったら、そのことを知らせる', async () => {
		const form = await mountForm({ channel });
		const isNoticed = () => form.container.textContent.includes(i18n.ts._postForm.willPostOutsideChannel);
		expect(isNoticed()).toBe(false);

		await form.restore(createDraft({ visibility: 'followers' }));
		expect(isNoticed()).toBe(true);
		// 公開に選び直しても、チャンネルの外のまま
		await form.changeVisibility('public');
		expect(isNoticed()).toBe(true);
		expect((await form.post()).channelId).toBeUndefined();
		expect(isNoticed()).toBe(false);
		cleanup();

		const onTimeline = await mountForm();
		await onTimeline.restore(createDraft({ visibility: 'followers' }));
		expect(onTimeline.container.textContent).not.toContain(i18n.ts._postForm.willPostOutsideChannel);
	});

	test('指名の下書きの宛先が分かる前にリセットしたら、その人たちを元の宛先に足さない', async () => {
		let respond = () => {};
		vi.mocked(misskeyApi).mockImplementation((async (endpoint: string, params: { userIds: string[] }) => {
			if (endpoint === 'notes/create') return { createdNote: { id: 'created' } };
			if (endpoint === 'users/show') await new Promise<void>(resolve => { respond = resolve; });
			return (params.userIds ?? []).map(createUser);
		}) as unknown as typeof misskeyApi);

		const form = await mountForm({ specified: createUser('bob') });
		await form.restore(createDraft({ visibility: 'specified', visibleUserIds: ['carol'] }));
		await form.reset();
		respond();
		await settle();

		expect(await form.post('next')).toMatchObject({ visibility: 'specified', visibleUserIds: ['bob'] });
	});

	describe('「公開範囲を記憶する」にしているとき', () => {
		beforeEach(() => {
			Object.assign(prefer.s, { rememberNoteVisibility: true });
			store.set('visibility', 'public');
		});

		test('下書きを戻している間に選び直した公開範囲を、次に書くノートにも使う', async () => {
			const form = await mountForm();
			await form.restore(createDraft({ visibility: 'home' }));
			await form.changeVisibility('followers');
			expect(await form.post()).toMatchObject({ visibility: 'followers' });

			expect(await form.post('next')).toMatchObject({ visibility: 'followers' });

			// そのあとで選び直したものを、前に選んだものに戻さない
			await form.changeVisibility('home');
			await form.restore(createDraft({}));
			await form.post();
			expect(await form.post('after that')).toMatchObject({ visibility: 'home' });
		});

		test('何も書いていなかった投稿フォームの公開範囲は、次に開いた投稿フォームに残さない', async () => {
			// CWは、書いてあっても、オフにしてあれば投稿されない
			const blank = { ...writing, data: { ...writing.data, text: '', useCw: false, cw: 'switched off', files: [], poll: null, quoteId: null, visibility: 'public', localOnly: false } };
			for (const data of [{}, { reply: noteOutside, replyId: noteOutside.id }]) {
				store.set('visibility', 'public');
				miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': blank }));
				const form = await mountForm({ freezeAfterPosted: true });
				await form.restore(createDraft({ ...data, visibility: 'home' }));
				await form.changeVisibility('followers');
				await form.post();
				expect(storedDrafts()).toEqual({});
				cleanup();

				expect(await (await mountForm()).post('next')).toMatchObject({ visibility: 'followers' });
				cleanup();
			}
		});

		test('選び直していなければ、下書きを戻す前の公開範囲に戻る', async () => {
			const form = await mountForm();
			await form.restore(createDraft({ visibility: 'followers' }));
			expect(await form.post()).toMatchObject({ visibility: 'followers' });

			expect(await form.post('next')).toMatchObject({ visibility: 'public' });
		});

		test('書きかけがあったときと、チャンネル・返信・指名の投稿フォームでは、選び直していても、元の公開範囲に戻る', async () => {
			miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
			const form = await mountForm();
			await form.restore(createDraft({ visibility: 'home' }));
			await form.changeVisibility('public');
			expect(await form.post()).toMatchObject({ visibility: 'public' });
			expect(await form.post()).toMatchObject(writingParams);
			cleanup();

			// 書きかけが、まだアップロードしていないファイルだけのとき
			const withFile = await mountForm();
			await withFile.changeVisibility('home');
			await withFile.attach('photo.png');
			await withFile.restore(createDraft({}));
			await withFile.changeVisibility('followers');
			await withFile.post();
			expect(withFile.container.querySelector('.ti-home')).not.toBeNull();
			cleanup();

			const inChannel = await mountForm({ channel });
			await inChannel.restore(createDraft({ visibility: 'followers' }));
			await inChannel.changeVisibility('home');
			expect(await inChannel.post()).toMatchObject({ visibility: 'home' });
			expect(await inChannel.post('next')).toMatchObject({ channelId: channel.id, visibility: 'public' });
			cleanup();

			for (const [target, expected] of [
				// (自分のノートへの返信は、本文にメンションが入らないので、何も書いていないところから始まる)
				[{ reply: { ...noteOutside, userId: 'me', user: createUser('me'), visibility: 'home' } }, { replyId: noteOutside.id, visibility: 'home' }],
				[{ specified: createUser('bob') }, { visibility: 'specified', visibleUserIds: ['bob'] }],
			] as [Parameters<typeof mountForm>[0], Partial<Misskey.entities.NotesCreateRequest>][]) {
				const form = await mountForm(target);
				await form.restore(createDraft({}));
				await form.changeVisibility('public');
				await form.reset();
				expect(await form.post('next')).toMatchObject(expected);
				cleanup();
			}
		});
	});

	test('チャンネルに合わせて「連合なし」になっている投稿フォームに指名の下書きを戻して、公開範囲を選び直したら、連合ありで投稿する', async () => {
		const form = await mountForm({ channel });
		await form.restore(createDraft({ visibility: 'specified', visibleUserIds: ['carol'] }));
		await form.changeVisibility('followers');

		expect(await form.post()).toMatchObject({ visibility: 'followers', localOnly: false });
	});

	describe('「連合なし」にしている投稿フォームに、指名の下書き(いつも連合ありで保存している)を戻したとき', () => {
		beforeEach(() => {
			Object.assign(prefer.s, { defaultNoteLocalOnly: true });
		});

		test('公開に選び直したら、「連合なし」のまま投稿する', async () => {
			const form = await mountForm();
			await form.restore(createDraft({ visibility: 'specified', visibleUserIds: ['carol'], localOnly: false }));
			await form.changeVisibility('public');

			expect(await form.post()).toMatchObject({ visibility: 'public', localOnly: true });
		});

		test('予約しても、連合ありのまま保存する。予約したあとは、下書きを戻す前の投稿先・公開範囲に戻る', async () => {
			const scheduledAt = Date.now() + 60 * 60 * 1000;
			for (const [data, expected] of [
				[{ visibleUserIds: ['carol'] }, { visibleUserIds: ['carol'] }],
				[{ isMutualOnly: true }, { isMutualOnly: true, visibleUserIds: [] }],
			]) {
				const form = await mountForm();
				await form.restore(createDraft({ visibility: 'specified', reply: noteOutside, replyId: noteOutside.id, scheduledAt, ...data }));
				await form.submit();
				expect(os.apiWithDialog).toHaveBeenLastCalledWith('notes/drafts/update', expect.objectContaining({
					draftId: 'draft', isActuallyScheduled: true, scheduledAt, visibility: 'specified', localOnly: false, replyId: noteOutside.id, channelId: null, ...expected,
				}));
				// 予約した内容を、書きかけとして残さない
				expect(storedDrafts()).toEqual({});

				const params = await form.post('next');
				expect(params).toMatchObject({ visibility: 'home', localOnly: true });
				expect(params.replyId).toBeUndefined();
				cleanup();
			}
		});
	});
});

describe('MkPostForm: 「相互のみ」を覚えているときに返信すると', () => {
	beforeEach(() => {
		Object.assign(prefer.s, { rememberNoteVisibility: true });
		store.set('visibility', 'specified');
		store.set('isMutualOnly', true);
	});

	const reply = async (data: Partial<Misskey.entities.Note>) => {
		const form = await mountForm({ reply: { ...noteOutside, ...data } });
		const params = await form.post('reply');
		cleanup();
		return params;
	};
	const mine = { userId: 'me', user: createUser('me') };

	test('公開のノートと、自分のホーム・フォロワー・「相互のみ」のノートへの返信は「相互のみ」で始まる', async () => {
		for (const data of [
			{ visibility: 'public' },
			{ ...mine, visibility: 'public' },
			{ ...mine, visibility: 'home' },
			{ ...mine, visibility: 'followers' },
			{ ...mine, visibility: 'specified', isMutualOnly: true },
		] as Partial<Misskey.entities.Note>[]) {
			expect(await reply(data)).toMatchObject({ visibility: 'specified', isMutualOnly: true, visibleUserIds: undefined });
		}
	});

	test('ほかの人の公開以外のノートへの返信は、その人だけへの指名で始まる', async () => {
		for (const data of [
			{ visibility: 'home' },
			{ visibility: 'followers' },
			{ visibility: 'specified' },
			{ visibility: 'specified', isMutualOnly: true, visibleUserIds: ['me'] },
		] as Partial<Misskey.entities.Note>[]) {
			expect(await reply(data)).toMatchObject({ visibility: 'specified', isMutualOnly: false, visibleUserIds: ['bob'] });
		}
	});

	test('自分の指名のノートへの返信は、同じ宛先への指名で始まる', async () => {
		expect(await reply({ ...mine, visibility: 'specified', visibleUserIds: ['carol'] })).toMatchObject({ visibility: 'specified', isMutualOnly: false, visibleUserIds: ['carol'] });
	});
});

test('MkPostForm: 書きかけを出さない投稿フォーム(共有のページなど)から投稿しても、保存してあった書きかけは消えない', async () => {
	miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
	const shared = await mountForm({ instant: true });
	expect((await shared.post('shared')).text).toBe('shared');
	expect(storedDrafts()).toEqual({ 'note:me': writing });
	cleanup();

	// ふつうの投稿フォームは、出した書きかけを投稿するので、投稿したら消える
	const form = await mountForm();
	expect((await form.post()).text).toBe('unfinished');
	expect(storedDrafts()).toEqual({});
});

test('MkPostForm: 書きかけを出さない投稿フォームに渡した本文・ファイル・注釈は、書きかけが残っていても入れ替わらない', async () => {
	miLocalStorage.setItem('drafts', JSON.stringify({ 'note:me': writing }));
	const given = { initialText: 'title', initialCw: 'cw', initialFiles: [{ id: 'given', name: 'given.png' }] as Misskey.entities.DriveFile[] };
	const form = await mountForm({ ...given, instant: true });
	expect(form.textarea.value).toBe('title');
	expect(await form.post()).toMatchObject({ text: 'title', cw: 'cw', fileIds: ['given'], visibility: 'home' });
	expect(storedDrafts()).toEqual({ 'note:me': writing });
});
