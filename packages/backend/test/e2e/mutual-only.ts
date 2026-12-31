/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import * as assert from 'assert';
import { describe, beforeAll, test, vi } from 'vitest';
import { api, castAsError, channel, connectStream, initTestDb, post, signup } from '../utils.js';
import type { UserToken } from '../utils.js';
import type * as misskey from 'misskey-js';

const waitForPushToTlOptions = { timeout: 3000, interval: 25 };

// JUICE: 公開範囲「相互のみ」(投稿した時点で相互フォローの人を宛先にした指名のノート)
describe('公開範囲「相互のみ」', () => {
	/** 投稿する人 */
	let alice: misskey.entities.SignupSuccessResponse;
	/** aliceと相互フォローの人 */
	let bob: misskey.entities.SignupSuccessResponse;
	/** aliceと相互フォローの人(もう1人) */
	let carol: misskey.entities.SignupSuccessResponse;
	/** aliceをフォローしているだけの人 */
	let follower: misskey.entities.SignupSuccessResponse;
	/** aliceがフォローしているだけの人 */
	let followee: misskey.entities.SignupSuccessResponse;
	/** 関係のない人 */
	let other: misskey.entities.SignupSuccessResponse;
	/** aliceが投稿したあとで相互フォローになった人 */
	let late: misskey.entities.SignupSuccessResponse;

	/** aliceの「相互のみ」のノート */
	let note: misskey.entities.Note;
	/** aliceの「相互のみ」のノート(bobへのメンション入り) */
	let noteWithMention: misskey.entities.Note;
	/** aliceからbobへの、ふつうの指名のノート */
	let direct: misskey.entities.Note;

	const show = async (noteId: misskey.entities.Note['id'], by?: UserToken) => {
		return await api('notes/show', { noteId }, by);
	};

	const follow = async (by: UserToken, target: misskey.entities.SignupSuccessResponse) => {
		const res = await api('following/create', { userId: target.id }, by);
		assert.strictEqual(res.status, 200);
	};

	/**
	 * ホームタイムラインのストリーミングに流れてくるノートを集める。
	 * trigger を呼んだあと、wait ミリ秒のあいだに流れてきたものを返す
	 */
	const collectHomeTimeline = async (user: UserToken, trigger: () => Promise<unknown>, wait = 1500): Promise<misskey.entities.Note[]> => {
		const received: misskey.entities.Note[] = [];
		const ws = await connectStream(user, 'homeTimeline', msg => {
			if (msg.type === 'note') received.push(msg.body);
		});
		try {
			await trigger();
			await new Promise(resolve => setTimeout(resolve, wait));
			return received;
		} finally {
			ws.close();
		}
	};

	beforeAll(async () => {
		// 最初に登録した人は管理者になるので、テストに出てくる人とは別にしておく
		await signup({ username: 'root' });

		alice = await signup({ username: 'alice' });
		bob = await signup({ username: 'bob' });
		carol = await signup({ username: 'carol' });
		follower = await signup({ username: 'follower' });
		followee = await signup({ username: 'followee' });
		other = await signup({ username: 'other' });
		late = await signup({ username: 'late' });

		// 相互フォロー: alice <=> bob, alice <=> carol
		await follow(bob, alice);
		await follow(alice, bob);
		await follow(carol, alice);
		await follow(alice, carol);
		// 片方だけ
		await follow(follower, alice);
		await follow(alice, followee);

		note = await post(alice, { text: 'to mutuals', isMutualOnly: true });
		noteWithMention = await post(alice, { text: '@bob to mutuals with mention', isMutualOnly: true });
		direct = await post(alice, { text: 'direct', visibility: 'specified', visibleUserIds: [bob.id] });

		// 投稿したあとで相互フォローになった人
		await follow(late, alice);
		await follow(alice, late);
	});

	describe('投稿', () => {
		test('指名のノートになる(宛先の一覧は、投稿した人にも返さない)', () => {
			assert.strictEqual(note.visibility, 'specified');
			assert.strictEqual(note.isMutualOnly, true);
			assert.deepStrictEqual(note.visibleUserIds, []);
			// 宛先の人は、メンションにしない
			assert.strictEqual(note.mentions, undefined);
		});

		test('visibility と visibleUserIds を指定しても、「相互のみ」を優先する', async () => {
			const res = await api('notes/create', {
				text: 'x',
				visibility: 'public',
				visibleUserIds: [other.id],
				isMutualOnly: true,
			}, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.visibility, 'specified');
			assert.strictEqual(res.body.createdNote.isMutualOnly, true);
			assert.deepStrictEqual(res.body.createdNote.visibleUserIds, []);

			// 指定した人ではなく、相互フォローの人に見える
			assert.strictEqual((await show(res.body.createdNote.id, other)).body.isHidden, true);
			for (const user of [bob, carol, late]) {
				assert.deepStrictEqual((await show(res.body.createdNote.id, user)).body.visibleUserIds, [user.id]);
			}
		});

		test('isMutualOnly を付けない投稿は、これまで通り', async () => {
			const res = await api('notes/create', { text: 'x' }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.visibility, 'public');
			assert.strictEqual(res.body.createdNote.isMutualOnly, undefined);
		});

		test('チャンネルの投稿では使わない(公開の投稿になる)', async () => {
			const ch = await channel(alice);
			const res = await api('notes/create', { text: 'x', channelId: ch.id, isMutualOnly: true }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.visibility, 'public');
			assert.strictEqual(res.body.createdNote.isMutualOnly, undefined);
			assert.strictEqual(res.body.createdNote.visibleUserIds, undefined);
		});

		test('指名のノートへの返信は、visibility を指定しなくても「相互のみ」にできる', async () => {
			const dm = await post(bob, { text: 'dm', visibility: 'specified', visibleUserIds: [alice.id] });
			const res = await api('notes/create', { text: 'x', replyId: dm.id, isMutualOnly: true }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.visibility, 'specified');
			assert.strictEqual(res.body.createdNote.isMutualOnly, true);
		});

		test('チャンネルの外のノートへの返信は、channelId を付けても「相互のみ」になる', async () => {
			const ch = await channel(alice);
			const target = await post(bob, { text: 'outside of channels' });
			const res = await api('notes/create', { text: 'x', replyId: target.id, channelId: ch.id, isMutualOnly: true }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.channelId, undefined);
			assert.strictEqual(res.body.createdNote.visibility, 'specified');
			assert.strictEqual(res.body.createdNote.isMutualOnly, true);
			assert.strictEqual((await show(res.body.createdNote.id, other)).body.isHidden, true);
		});

		test('チャンネルの中のノートへの返信は「相互のみ」にならない(そのチャンネルの、公開の投稿になる)', async () => {
			const ch = await channel(alice);
			const target = await post(bob, { text: 'inside of a channel', channelId: ch.id });
			const res = await api('notes/create', { text: 'x', replyId: target.id, isMutualOnly: true }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.channelId, ch.id);
			assert.strictEqual(res.body.createdNote.visibility, 'public');
			assert.strictEqual(res.body.createdNote.isMutualOnly, undefined);
		});

		test('本文でメンションした人は、相互フォローでなくても見られる。メンションの通知と一覧にも出る', async () => {
			const mentioning = await post(alice, { text: '@follower hello', isMutualOnly: true });

			const forFollower = await show(mentioning.id, follower);
			assert.strictEqual(forFollower.body.text, '@follower hello');
			assert.deepStrictEqual(forFollower.body.visibleUserIds, [follower.id]);
			// 相互フォローの人にも、これまで通り見える。ほかの人には見えない
			assert.deepStrictEqual((await show(mentioning.id, bob)).body.visibleUserIds, [bob.id]);
			assert.strictEqual((await show(mentioning.id, other)).body.isHidden, true);

			const mentions = await api('notes/mentions', { limit: 100 }, follower);
			assert.strictEqual(mentions.body.filter(n => n.id === mentioning.id).length, 1);
			await vi.waitFor(async () => {
				const res = await api('i/notifications', { limit: 100 }, follower);
				const found = res.body.filter(n => 'note' in n && n.note.id === mentioning.id);
				assert.strictEqual(found.length, 1);
				assert.strictEqual(found[0].type, 'mention');
			}, waitForPushToTlOptions);
		});

		test('返信先を書いた人は、相互フォローでなくても見られる。メンションとダイレクトの一覧にも出る', async () => {
			const target = await post(follower, { text: 'from a follower' });
			const reply = await post(alice, { text: 'reply to a follower', replyId: target.id, isMutualOnly: true });

			const forFollower = await show(reply.id, follower);
			assert.strictEqual(forFollower.body.text, 'reply to a follower');
			assert.deepStrictEqual(forFollower.body.visibleUserIds, [follower.id]);
			assert.strictEqual((await show(reply.id, other)).body.isHidden, true);

			for (const params of [{ limit: 100 }, { limit: 100, visibility: 'specified' }]) {
				const res = await api('notes/mentions', params, follower);
				assert.strictEqual(res.body.filter(n => n.id === reply.id).length, 1);
			}
		});

		test('自分の「相互のみ」のノートに返信しても、自分のホームタイムラインに出る', async () => {
			const reply = await post(alice, { text: 'to be continued', replyId: note.id, isMutualOnly: true });

			for (const user of [alice, bob]) {
				await vi.waitFor(async () => {
					const res = await api('notes/timeline', { limit: 100 }, user);
					assert.strictEqual(res.status, 200);
					const found = res.body.filter(n => n.id === reply.id);
					assert.strictEqual(found.length, 1);
					assert.deepStrictEqual(found[0].visibleUserIds, user === alice ? [] : [user.id]);
				}, waitForPushToTlOptions);
			}
		});
	});

	describe('見える人', () => {
		test('投稿した人が見られる(宛先の一覧は返らない)', async () => {
			const res = await show(note.id, alice);
			assert.strictEqual(res.body.text, 'to mutuals');
			assert.strictEqual(res.body.isMutualOnly, true);
			assert.deepStrictEqual(res.body.visibleUserIds, []);
		});

		test('相互フォローの人が見られる(宛先は、その人自身だけが返る)', async () => {
			for (const user of [bob, carol]) {
				const res = await show(note.id, user);
				assert.strictEqual(res.body.text, 'to mutuals');
				assert.strictEqual(res.body.visibility, 'specified');
				assert.strictEqual(res.body.isMutualOnly, true);
				assert.deepStrictEqual(res.body.visibleUserIds, [user.id]);
			}
		});

		test('フォローしているだけの人は見られない', async () => {
			const res = await show(note.id, follower);
			assert.strictEqual(res.body.isHidden, true);
			assert.strictEqual(res.body.visibleUserIds, undefined);
		});

		test('フォローされているだけの人は見られない', async () => {
			const res = await show(note.id, followee);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('関係のない人は見られない', async () => {
			const res = await show(note.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('投稿のあとで相互フォローになった人は見られない', async () => {
			const res = await show(note.id, late);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('ログインしていない人は見られない', async () => {
			const res = await show(note.id);
			assert.strictEqual(res.body.isHidden, true);
			assert.strictEqual(res.body.visibleUserIds, undefined);
		});

		test('相互フォローの人のホームタイムラインに出る(宛先は、その人自身だけ)', async () => {
			await vi.waitFor(async () => {
				const res = await api('notes/timeline', { limit: 100 }, bob);
				assert.strictEqual(res.status, 200);
				const found = res.body.filter(n => n.id === note.id);
				assert.strictEqual(found.length, 1);
				assert.strictEqual(found[0].text, 'to mutuals');
				assert.deepStrictEqual(found[0].visibleUserIds, [bob.id]);
			}, waitForPushToTlOptions);
		});

		test('フォローしているだけの人のホームタイムラインには出ない', async () => {
			const res = await api('notes/timeline', { limit: 100 }, follower);
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.filter(n => n.id === note.id).length, 0);
		});

		test('投稿した人のユーザーページでも、宛先は見る人自身だけ', async () => {
			const res = await api('users/notes', { userId: alice.id, limit: 100 }, bob);
			assert.strictEqual(res.status, 200);
			const found = res.body.filter(n => n.id === note.id);
			assert.strictEqual(found.length, 1);
			assert.deepStrictEqual(found[0].visibleUserIds, [bob.id]);

			const forOther = await api('users/notes', { userId: alice.id, limit: 100 }, other);
			assert.strictEqual(forOther.body.filter(n => n.id === note.id).length, 0);
		});
	});

	describe('ストリーミング', () => {
		test('相互フォローの人のホームタイムラインに流れる(宛先は、その人自身だけ)', async () => {
			const received = await collectHomeTimeline(bob, () => post(alice, { text: 'streamed to mutuals', isMutualOnly: true }));

			const found = received.filter(n => n.text === 'streamed to mutuals');
			assert.strictEqual(found.length, 1);
			assert.strictEqual(found[0].isMutualOnly, true);
			assert.deepStrictEqual(found[0].visibleUserIds, [bob.id]);
		});

		test('投稿した人のホームタイムラインにも流れる(宛先の一覧は入れない)', async () => {
			const received = await collectHomeTimeline(alice, () => post(alice, { text: 'streamed to myself', isMutualOnly: true }));

			const found = received.filter(n => n.text === 'streamed to myself');
			assert.strictEqual(found.length, 1);
			assert.strictEqual(found[0].isMutualOnly, true);
			assert.deepStrictEqual(found[0].visibleUserIds, []);
		});

		test('フォローしているだけの人のホームタイムラインには流れない', async () => {
			const received = await collectHomeTimeline(follower, () => post(alice, { text: 'not streamed to followers', isMutualOnly: true }));

			assert.strictEqual(received.filter(n => n.userId === alice.id).length, 0);
		});
	});

	describe('通知とメンションの一覧', () => {
		test('宛先の人に、メンションの通知は行かない', async () => {
			const res = await api('i/notifications', { limit: 100 }, carol);
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.filter(n => 'note' in n && n.note.id === note.id).length, 0);
		});

		test('本文でメンションされた人には、通知が行く', async () => {
			await vi.waitFor(async () => {
				const res = await api('i/notifications', { limit: 100 }, bob);
				assert.strictEqual(res.status, 200);
				const found = res.body.filter(n => 'note' in n && n.note.id === noteWithMention.id);
				assert.strictEqual(found.length, 1);
				assert.strictEqual(found[0].type, 'mention');
			}, waitForPushToTlOptions);
		});

		test('宛先に入っているだけの「相互のみ」のノートは、メンションの一覧に出ない', async () => {
			const res = await api('notes/mentions', { limit: 100 }, bob);
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.filter(n => n.id === note.id).length, 0);
		});

		test('宛先に入っているだけの「相互のみ」のノートは、ダイレクトの一覧にも出ない', async () => {
			const res = await api('notes/mentions', { limit: 100, visibility: 'specified' }, bob);
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.filter(n => n.id === note.id).length, 0);
		});

		test('本文でメンションされた「相互のみ」のノートは、メンションの一覧に出る', async () => {
			const res = await api('notes/mentions', { limit: 100 }, bob);
			assert.strictEqual(res.status, 200);
			const found = res.body.filter(n => n.id === noteWithMention.id);
			assert.strictEqual(found.length, 1);
			assert.deepStrictEqual(found[0].visibleUserIds, [bob.id]);

			// メンションされていない相互フォローの人には出ない
			const forCarol = await api('notes/mentions', { limit: 100 }, carol);
			assert.strictEqual(forCarol.body.filter(n => n.id === noteWithMention.id).length, 0);
		});

		test('ふつうの指名のノートは、これまで通りメンションとダイレクトの一覧に出る', async () => {
			for (const params of [{ limit: 100 }, { limit: 100, visibility: 'specified' }]) {
				const res = await api('notes/mentions', params, bob);
				assert.strictEqual(res.status, 200);
				assert.strictEqual(res.body.filter(n => n.id === direct.id).length, 1);
			}
		});
	});

	describe('返信', () => {
		test('宛先の人は、投稿した人だけに向けた指名のノートで返信できる', async () => {
			const res = await api('notes/create', { text: 'reply', replyId: note.id, visibility: 'specified', visibleUserIds: [alice.id] }, bob);
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.isMutualOnly, undefined);

			// ほかの相互フォローの人には、返信は見えない
			const forCarol = await show(res.body.createdNote.id, carol);
			assert.strictEqual(forCarol.body.isHidden, true);

			// 投稿した人には見える。返信先(自分の「相互のみ」のノート)の宛先の一覧は返らない
			const forAlice = await show(res.body.createdNote.id, alice);
			assert.strictEqual(forAlice.body.text, 'reply');
			assert.strictEqual(forAlice.body.reply!.text, 'to mutuals');
			assert.deepStrictEqual(forAlice.body.reply!.visibleUserIds, []);

			// 返信した人には、返信先の宛先は自分だけが返る
			const forBob = await show(res.body.createdNote.id, bob);
			assert.deepStrictEqual(forBob.body.reply!.visibleUserIds, [bob.id]);
		});

		test('宛先の人でも、公開の範囲を広げた返信はできない', async () => {
			const res = await api('notes/create', { text: 'reply', replyId: note.id, visibility: 'public' }, bob);
			assert.strictEqual(res.status, 400);
			assert.strictEqual(castAsError(res.body).error.code, 'CANNOT_REPLY_TO_SPECIFIED_VISIBILITY_NOTE_WITH_EXTENDED_VISIBILITY');
		});

		test('宛先の人が「相互のみ」で返信したら、返信した人の相互フォローの人に見える(返信先の宛先の人には広がらない)', async () => {
			const res = await api('notes/create', { text: 'mutual-only reply', replyId: note.id, isMutualOnly: true }, bob);
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdNote.isMutualOnly, true);

			// bobと相互フォローなのはaliceだけ
			assert.deepStrictEqual((await show(res.body.createdNote.id, alice)).body.visibleUserIds, [alice.id]);
			assert.strictEqual((await show(res.body.createdNote.id, carol)).body.isHidden, true);
		});

		test('見られない人は返信できない', async () => {
			const res = await api('notes/create', { text: 'reply', replyId: note.id, visibility: 'specified', visibleUserIds: [alice.id] }, follower);
			assert.strictEqual(res.status, 400);
			assert.strictEqual(castAsError(res.body).error.code, 'CANNOT_REPLY_TO_AN_INVISIBLE_NOTE');
		});

		test('Renoteはできない', async () => {
			const res = await api('notes/create', { renoteId: note.id }, bob);
			assert.strictEqual(res.status, 400);
			assert.strictEqual(castAsError(res.body).error.code, 'CANNOT_RENOTE_DUE_TO_VISIBILITY');
		});
	});

	describe('下書き', () => {
		test('「相互のみ」の下書きは、指名(宛先は空)にそろえて保存する', async () => {
			const res = await api('notes/drafts/create', {
				text: 'draft',
				visibility: 'public',
				visibleUserIds: [bob.id],
				isMutualOnly: true,
			}, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdDraft.isMutualOnly, true);
			assert.strictEqual(res.body.createdDraft.visibility, 'specified');
			assert.deepStrictEqual(res.body.createdDraft.visibleUserIds, []);
		});

		test('ほかの項目だけを書き換えても、「相互のみ」のまま', async () => {
			const created = await api('notes/drafts/create', { text: 'draft', isMutualOnly: true }, alice);
			const res = await api('notes/drafts/update', { draftId: created.body.createdDraft.id, text: 'edited' }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.updatedDraft.text, 'edited');
			assert.strictEqual(res.body.updatedDraft.isMutualOnly, true);
			assert.strictEqual(res.body.updatedDraft.visibility, 'specified');
		});

		test('isMutualOnly を付けずに公開範囲を書き換えたら、「相互のみ」を外す', async () => {
			const created = await api('notes/drafts/create', { text: 'draft', isMutualOnly: true }, alice);
			const res = await api('notes/drafts/update', { draftId: created.body.createdDraft.id, visibility: 'followers' }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.updatedDraft.isMutualOnly, false);
			assert.strictEqual(res.body.updatedDraft.visibility, 'followers');
		});

		test('isMutualOnly を付けずに宛先を書き換えたら、「相互のみ」を外す', async () => {
			const created = await api('notes/drafts/create', { text: 'draft', isMutualOnly: true }, alice);
			const res = await api('notes/drafts/update', { draftId: created.body.createdDraft.id, visibility: 'specified', visibleUserIds: [bob.id] }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.updatedDraft.isMutualOnly, false);
			assert.strictEqual(res.body.updatedDraft.visibility, 'specified');
			assert.deepStrictEqual(res.body.updatedDraft.visibleUserIds, [bob.id]);
		});

		test('ふつうの下書きを、あとから「相互のみ」にできる', async () => {
			const created = await api('notes/drafts/create', { text: 'draft', visibility: 'specified', visibleUserIds: [bob.id] }, alice);
			assert.strictEqual(created.body.createdDraft.isMutualOnly, false);

			const res = await api('notes/drafts/update', { draftId: created.body.createdDraft.id, isMutualOnly: true }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.updatedDraft.isMutualOnly, true);
			assert.strictEqual(res.body.updatedDraft.visibility, 'specified');
			assert.deepStrictEqual(res.body.updatedDraft.visibleUserIds, []);
		});

		test('チャンネルの下書きは「相互のみ」にしない', async () => {
			const ch = await channel(alice);
			const res = await api('notes/drafts/create', { text: 'draft', channelId: ch.id, isMutualOnly: true }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.createdDraft.channelId, ch.id);
			assert.strictEqual(res.body.createdDraft.isMutualOnly, false);
		});

		test('「相互のみ」の下書きにチャンネルを付けたら、「相互のみ」を外す', async () => {
			const ch = await channel(alice);
			const created = await api('notes/drafts/create', { text: 'draft', isMutualOnly: true }, alice);
			const res = await api('notes/drafts/update', { draftId: created.body.createdDraft.id, channelId: ch.id }, alice);

			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.updatedDraft.channelId, ch.id);
			assert.strictEqual(res.body.updatedDraft.isMutualOnly, false);
		});

		test('チャンネルの下書きを、あとから「相互のみ」にはできない', async () => {
			const ch = await channel(alice);
			const created = await api('notes/drafts/create', { text: 'draft', channelId: ch.id }, alice);

			for (const params of [{ isMutualOnly: true }, { isMutualOnly: true, channelId: ch.id }]) {
				const res = await api('notes/drafts/update', { draftId: created.body.createdDraft.id, ...params }, alice);

				assert.strictEqual(res.status, 200);
				assert.strictEqual(res.body.updatedDraft.channelId, ch.id);
				assert.strictEqual(res.body.updatedDraft.isMutualOnly, false);
			}
		});

		test('返信の下書きは、投稿するときと同じく、返信先がチャンネルの中かどうかで決める', async () => {
			const ch = await channel(alice);
			const inside = await post(bob, { text: 'inside', channelId: ch.id });
			const outside = await post(bob, { text: 'outside' });

			// 返信先がチャンネルの中なら、投稿するとチャンネルの公開の投稿になるので、「相互のみ」にしない
			const toInside = await api('notes/drafts/create', { text: 'draft', replyId: inside.id, isMutualOnly: true }, alice);
			assert.strictEqual(toInside.status, 200);
			assert.strictEqual(toInside.body.createdDraft.isMutualOnly, false);

			// 返信先がチャンネルの外なら、チャンネルを付けてきても「相互のみ」のまま(投稿するとチャンネルの外に入る)
			const toOutside = await api('notes/drafts/create', { text: 'draft', replyId: outside.id, channelId: ch.id, isMutualOnly: true }, alice);
			assert.strictEqual(toOutside.status, 200);
			assert.strictEqual(toOutside.body.createdDraft.isMutualOnly, true);
			assert.strictEqual(toOutside.body.createdDraft.visibility, 'specified');

			// 返信先を付け替えたときも同じ
			const updated = await api('notes/drafts/update', { draftId: toOutside.body.createdDraft.id, replyId: inside.id }, alice);
			assert.strictEqual(updated.status, 200);
			assert.strictEqual(updated.body.updatedDraft.isMutualOnly, false);
		});
	});

	describe('削除', () => {
		// ここでは、ほかの人に通知が行かないノートだけを消す(自分のノートのRenote、宛先が自分だけの指名)。
		// 通知が行くノートを作ってすぐに消すと、通知を作っている途中でノートがなくなって、その処理が失敗することがあるため
		// (「相互のみ」とは関係のない、もとからの挙動)

		test('「相互のみ」のノートを消せる', async () => {
			const created = await post(alice, { text: 'delete me', isMutualOnly: true });

			const res = await api('notes/delete', { noteId: created.id }, alice);
			assert.strictEqual(res.status, 204);
			assert.strictEqual((await show(created.id, alice)).status, 400);
		});

		test('「相互のみ」の、中身のないRenoteを消せる', async () => {
			const target = await post(alice, { text: 'renote me' });
			const created = await api('notes/create', { renoteId: target.id, isMutualOnly: true }, alice);
			assert.strictEqual(created.status, 200);
			assert.strictEqual(created.body.createdNote.visibility, 'specified');
			assert.strictEqual(created.body.createdNote.isMutualOnly, true);

			const res = await api('notes/delete', { noteId: created.body.createdNote.id }, alice);
			assert.strictEqual(res.status, 204);
			assert.strictEqual((await show(created.body.createdNote.id, alice)).status, 400);
		});

		test('「相互のみ」の、中身のないRenoteを、Renoteの取り消しで消せる', async () => {
			const target = await post(alice, { text: 'renote me too' });
			const created = await api('notes/create', { renoteId: target.id, isMutualOnly: true }, alice);
			assert.strictEqual(created.status, 200);

			const res = await api('notes/unrenote', { noteId: target.id }, alice);
			assert.strictEqual(res.status, 204);

			// 取り消しは、消し終わるのを待たずに返ってくる
			await vi.waitFor(async () => {
				assert.strictEqual((await show(created.body.createdNote.id, alice)).status, 400);
			}, waitForPushToTlOptions);
		});

		test('ふつうの指名(宛先は自分だけ)の、中身のないRenoteも消せる', async () => {
			const target = await post(alice, { text: 'renote me as well' });
			const created = await api('notes/create', { renoteId: target.id, visibility: 'specified', visibleUserIds: [] }, alice);
			assert.strictEqual(created.status, 200);
			assert.strictEqual(created.body.createdNote.visibility, 'specified');
			assert.strictEqual(created.body.createdNote.isMutualOnly, undefined);

			const res = await api('notes/delete', { noteId: created.body.createdNote.id }, alice);
			assert.strictEqual(res.status, 204);
			assert.strictEqual((await show(created.body.createdNote.id, alice)).status, 400);
		});
	});

	describe('相互フォローの人が多いとき', () => {
		test('上限を超えていたら、専用のエラーで断る', async () => {
			const crowded = await signup({ username: 'crowded' });

			// 相互フォローの人を1001人にする(1人ずつAPIで作ると遅いので、DBへ直接入れる)
			const db = await initTestDb(true);
			try {
				await db.query(`
					INSERT INTO "user" ("id", "username", "usernameLower")
					SELECT 'mutual' || n, 'mutual' || n, 'mutual' || n FROM generate_series(1, 1001) AS n
				`);
				await db.query(`
					INSERT INTO "following" ("id", "followerId", "followeeId")
					SELECT 'following-a-' || n, $1, 'mutual' || n FROM generate_series(1, 1001) AS n
				`, [crowded.id]);
				await db.query(`
					INSERT INTO "following" ("id", "followerId", "followeeId")
					SELECT 'following-b-' || n, 'mutual' || n, $1 FROM generate_series(1, 1001) AS n
				`, [crowded.id]);

				const res = await api('notes/create', { text: 'x', isMutualOnly: true }, crowded);
				assert.strictEqual(res.status, 400);
				assert.strictEqual(castAsError(res.body).error.code, 'TOO_MANY_MUTUAL_FOLLOWERS');
				assert.strictEqual(castAsError(res.body).error.id, 'ca9f6d42-1546-4fdb-9bd1-c0f4dca5327b');

				// 「相互のみ」でなければ投稿できる
				const normal = await api('notes/create', { text: 'x' }, crowded);
				assert.strictEqual(normal.status, 200);

				// ちょうど上限の人数なら投稿できる
				await db.query('DELETE FROM "following" WHERE "id" = $1', ['following-b-1']);
				const atLimit = await api('notes/create', { text: 'x', isMutualOnly: true, localOnly: true }, crowded);
				assert.strictEqual(atLimit.status, 200);
				assert.strictEqual(atLimit.body.createdNote.isMutualOnly, true);
			} finally {
				// 大勢のユーザーを、あとのテストに残さない(フォローも一緒に消える)
				await db.query(`DELETE FROM "user" WHERE "id" LIKE 'mutual%'`);
				await db.destroy();
			}
		});
	});
});
