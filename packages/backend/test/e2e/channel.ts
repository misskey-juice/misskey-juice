/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import * as assert from 'assert';
import { describe, beforeAll, test } from 'vitest';
import { api, castAsError, post, role, signup, simpleGet } from '../utils.js';
import type * as misskey from 'misskey-js';

describe('Channel', () => {
	let alice: misskey.entities.SignupSuccessResponse;
	beforeAll(async () => {
		alice = await signup({ username: 'alice' });
	});

	describe('Pinned notes', () => {
		let channelId: string;

		beforeAll(async () => {
			const created = await api('channels/create', { name: 'pinned-notes-test-channel' }, alice);
			assert.strictEqual(created.status, 200);
			channelId = created.body.id;
		});

		test('shows pinned notes in the order saved by the owner', async () => {
			const first = await post(alice, { channelId, text: 'First note' });
			const second = await post(alice, { channelId, text: 'Second note' });
			const pinnedNoteIds = [second.id, first.id];
			const updated = await api('channels/update', { channelId, pinnedNoteIds }, alice);
			assert.strictEqual(updated.status, 200);

			const shown = await api('channels/show', { channelId });
			assert.strictEqual(shown.status, 200);
			assert.deepStrictEqual(shown.body.pinnedNoteIds, pinnedNoteIds);
			assert.deepStrictEqual(shown.body.pinnedNotes?.map(note => note.id), pinnedNoteIds);
		});

		test('rejects pin changes from other users', async () => {
			const bob = await signup({ username: 'bob' });
			const updated = await api('channels/update', { channelId, pinnedNoteIds: [] }, bob);

			assert.strictEqual(updated.status, 400);
			assert.strictEqual(castAsError(updated.body).error.code, 'ACCESS_DENIED');
		});
	});

	describe('Follow', () => {
		let channel: misskey.entities.ChannelsCreateResponse;

		beforeAll(async () => {
			const res = await api('channels/create', { name: 'follow-test-channel' }, alice);
			channel = res.body;
		});

		test('フォローしているチャンネルを再度フォローするとALREADY_FOLLOWINGエラーになる', async () => {
			const res1 = await api('channels/follow', { channelId: channel.id }, alice);
			assert.strictEqual(res1.status, 204);

			const res2 = await api('channels/follow', { channelId: channel.id }, alice);
			assert.strictEqual(res2.status, 400);
			assert.strictEqual(castAsError(res2.body as any).error.code, 'ALREADY_FOLLOWING');
		});
	});
	// JUICE: 連合用のハッシュタグ
	describe('Federation tag', () => {
		let bob: misskey.entities.SignupSuccessResponse;
		let carol: misskey.entities.SignupSuccessResponse;

		beforeAll(async () => {
			// 上の「Pinned notes」のテストが bob を作るので、別の名前にする
			bob = await signup({ username: 'fedbob' });
			carol = await signup({ username: 'carol' });
			const silenced = await role(alice, {}, { canPublicNote: { priority: 0, useDefault: false, value: false } });
			await api('admin/roles/assign', { userId: carol.id, roleId: silenced.id }, alice);
			// /notes/:id をActivityPubで取れるかを見るため、連合を有効にする
			await api('admin/update-meta', { federation: 'all' }, alice);
		});

		test('作るとき・変えるときに設定できて、前に付ける文字や#は外して保存する', async () => {
			const created = await api('channels/create', { name: 'fed-create', federationTag: '#juice_channel_art' }, bob);
			assert.strictEqual(created.status, 200);
			assert.strictEqual(created.body.federationTag, 'art');

			const updated = await api('channels/update', { channelId: created.body.id, federationTag: 'Oekaki_2' }, bob);
			assert.strictEqual(updated.status, 200);
			assert.strictEqual(updated.body.federationTag, 'Oekaki_2');

			const cleared = await api('channels/update', { channelId: created.body.id, federationTag: '' }, bob);
			assert.strictEqual(cleared.body.federationTag, null);

			const untouched = await api('channels/update', { channelId: created.body.id, name: 'fed-create-2' }, bob);
			assert.strictEqual(untouched.body.federationTag, null);
		});

		test('使えない文字はINVALID_FEDERATION_TAGエラーになる', async () => {
			for (const federationTag of ['a b', 'お絵かき', 'ａｂｃ', 'tag-1']) {
				const res1 = await api('channels/create', { name: 'fed-invalid', federationTag }, bob);
				assert.strictEqual(res1.status, 400, federationTag);
				assert.strictEqual(castAsError(res1.body as any).error.code, 'INVALID_FEDERATION_TAG');
			}

			const ch = await api('channels/create', { name: 'fed-invalid-2' }, bob);
			const res2 = await api('channels/update', { channelId: ch.body.id, federationTag: 'a'.repeat(51) }, bob);
			assert.strictEqual(res2.status, 400);
			assert.strictEqual(castAsError(res2.body as any).error.code, 'INVALID_FEDERATION_TAG');
		});

		test('オーナー・モデレーター以外は変えられない', async () => {
			const ch = await api('channels/create', { name: 'fed-owner' }, bob);
			const res = await api('channels/update', { channelId: ch.body.id, federationTag: 'x' }, carol);
			assert.strictEqual(res.status, 400);
			assert.strictEqual(castAsError(res.body as any).error.code, 'ACCESS_DENIED');
		});

		test('タグの無いチャンネルの投稿は今まで通り連合しない', async () => {
			const ch = await api('channels/create', { name: 'fed-none' }, bob);
			const note = await post(bob, { text: 'hello', channelId: ch.body.id });
			assert.strictEqual(note.localOnly, true);
			assert.strictEqual(note.text, 'hello');
			const ap = await simpleGet(`/notes/${note.id}`, 'application/activity+json');
			assert.strictEqual(ap.status, 404);
		});

		test('タグのあるチャンネルの投稿は、本文の最後にタグを付けて連合する', async () => {
			const ch = await api('channels/create', { name: 'fed-on', federationTag: 'Fed' }, bob);
			const note = await post(bob, { text: 'hello', channelId: ch.body.id });
			assert.strictEqual(note.localOnly, false);
			assert.strictEqual(note.text, 'hello\n\n#juice_channel_Fed');
			assert.ok(note.tags?.includes('juice_channel_fed'));
			const ap = await simpleGet(`/notes/${note.id}`, 'application/activity+json');
			assert.strictEqual(ap.status, 200);
			assert.ok((ap.body as any).tag.some((t: any) => t.type === 'Hashtag' && t.name === '#juice_channel_fed'));

			// 本文の無い投稿にも付ける
			const pollOnly = await post(bob, { poll: { choices: ['a', 'b'] }, channelId: ch.body.id });
			assert.strictEqual(pollOnly.text, '#juice_channel_Fed');
		});

		test('本文にもう同じタグがあれば二重に付けない', async () => {
			const ch = await api('channels/create', { name: 'fed-dup', federationTag: 'dup' }, bob);
			const note = await post(bob, { text: 'hi #JUICE_CHANNEL_dup', channelId: ch.body.id });
			assert.strictEqual(note.text, 'hi #JUICE_CHANNEL_dup');
			assert.strictEqual(note.localOnly, false);
		});

		test('連合なしで投稿したら、タグは付けず連合もしない', async () => {
			const ch = await api('channels/create', { name: 'fed-local', federationTag: 'local' }, bob);
			const note = await post(bob, { text: 'hello', channelId: ch.body.id, localOnly: true });
			assert.strictEqual(note.localOnly, true);
			assert.strictEqual(note.text, 'hello');
		});

		test('公開投稿ができない人の投稿は、連合させない', async () => {
			const ch = await api('channels/create', { name: 'fed-silenced', federationTag: 'silenced' }, bob);
			const note = await post(carol, { text: 'hello', channelId: ch.body.id });
			assert.strictEqual(note.visibility, 'public');
			assert.strictEqual(note.localOnly, true);
			assert.strictEqual(note.text, 'hello');
		});

		test('前に付ける文字は、管理者がJUICE設定で変えられる(空にもできる)', async () => {
			const ch = await api('channels/create', { name: 'fed-prefix', federationTag: 'pre' }, bob);
			try {
				const invalid = await api('admin/juice/update-settings', { channelFederationTagPrefix: 'a-b' }, alice);
				assert.strictEqual(invalid.status, 400);

				await api('admin/juice/update-settings', { channelFederationTagPrefix: 'myserver_' }, alice);
				const publicSettings = await api('juice/public-settings', {});
				assert.strictEqual(publicSettings.body.channelFederationTagPrefix, 'myserver_');
				const note1 = await post(bob, { text: 'hello', channelId: ch.body.id });
				assert.strictEqual(note1.text, 'hello\n\n#myserver_pre');

				// 前に付ける文字まで入力しても、後ろだけを保存する
				const updated = await api('channels/update', { channelId: ch.body.id, federationTag: 'myserver_pre2' }, bob);
				assert.strictEqual(updated.body.federationTag, 'pre2');

				await api('admin/juice/update-settings', { channelFederationTagPrefix: '' }, alice);
				const note2 = await post(bob, { text: 'hello', channelId: ch.body.id });
				assert.strictEqual(note2.text, 'hello\n\n#pre2');
			} finally {
				await api('admin/juice/update-settings', { channelFederationTagPrefix: 'juice_channel_' }, alice);
			}
		});

		test('連合する前の(連合なしの)投稿への返信は、連合させない', async () => {
			const ch = await api('channels/create', { name: 'fed-reply' }, bob);
			const old = await post(bob, { text: 'old', channelId: ch.body.id });
			await api('channels/update', { channelId: ch.body.id, federationTag: 'reply' }, bob);
			const reply = await post(bob, { text: 'reply', replyId: old.id });
			assert.strictEqual(reply.channelId, ch.body.id);
			assert.strictEqual(reply.localOnly, true);
			assert.strictEqual(reply.text, 'reply');
		});
	});
});
