/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeAll, describe, test, vi } from 'vitest';
import assert, { deepStrictEqual, rejects, strictEqual } from 'node:assert';
import * as Misskey from 'misskey-js';
import { fetchAdmin, type LoginUser, resolveRemoteNote, resolveRemoteUser, sleep, WAIT_FOR_FEDERATION, WAIT_FOR_SLOW_FEDERATION } from './utils.js';

// JUICE: 公開範囲「相互のみ」。
// 同じサーバーに宛先の人が多いときに、何組かに分けて送ったもの(mutual-only-delivery.ts を参照)が、
// 本当に別のサーバーへ届いて、元のノートと同じように使えるかを確かめる
describe('公開範囲「相互のみ」 (JUICE)', () => {
	/** 1つのノートの宛先に書く人数の上限(20人)より1人多くして、b.testへは2つに分けて送られるようにする */
	const MUTUALS_IN_B = 21;

	/** 投稿する人 */
	let alice: LoginUser;
	let aliceInB: Misskey.entities.UserDetailedNotMe;
	/** aliceと相互フォローの人 */
	let mutualInA: LoginUser, mutualsInB: LoginUser[];
	/** aliceをフォローしているだけの人 */
	let followerInB: LoginUser;
	/** aliceとフォローの関係がない人 */
	let strangerInB: LoginUser;

	/** 人数が多いので、作ったときに返ってくるトークンをそのまま使う(1人ずつログインすると、回数の制限に当たって時間がかかる) */
	async function createAccountWithoutSignin(host: 'a.test' | 'b.test'): Promise<LoginUser> {
		const params = {
			username: crypto.randomUUID().replaceAll('-', '').substring(0, 20),
			password: crypto.randomUUID().replaceAll('-', ''),
		};
		const admin = await fetchAdmin(host);
		const { id, token } = await admin.client.request('admin/accounts/create', params);
		return {
			id,
			i: token,
			client: new Misskey.api.APIClient({ origin: `https://${host}`, credential: token }),
			...params,
		};
	}

	/** ホームタイムラインに出ている、その本文のノート */
	async function findInHome(user: LoginUser, text: string): Promise<Misskey.entities.Note[]> {
		const notes = await user.client.request('notes/timeline', { limit: 100 });
		return notes.filter(note => note.text === text);
	}

	/** aliceが「相互のみ」で投稿して、b.testの相互フォローの人ぜんぶのホームタイムラインに、1つずつ出るまで待つ */
	async function postToMutuals(text: string, params: Misskey.entities.NotesCreateRequest = {}) {
		const { createdNote } = await alice.client.request('notes/create', { ...params, text, isMutualOnly: true });
		const received = await vi.waitFor(async () => await Promise.all(mutualsInB.map(async user => {
			const notes = await findInHome(user, text);
			strictEqual(notes.length, 1);
			return { user, note: notes[0] };
		})), WAIT_FOR_SLOW_FEDERATION);

		/** 元のノートのまま受け取った人と、分けて送ったものを受け取った人 */
		const first = received.find(({ note }) => note.uri === `https://a.test/notes/${createdNote.id}`);
		const second = received.find(({ note }) => note.uri === `https://a.test/notes/${createdNote.id}?audience=1`);
		assert(first != null && second != null);

		return { createdNote, received, first, second };
	}

	beforeAll(async () => {
		[alice, mutualInA, followerInB, strangerInB, ...mutualsInB] = await Promise.all([
			createAccountWithoutSignin('a.test'),
			createAccountWithoutSignin('a.test'),
			createAccountWithoutSignin('b.test'),
			createAccountWithoutSignin('b.test'),
			...Array.from({ length: MUTUALS_IN_B }, () => createAccountWithoutSignin('b.test')),
		]);
		aliceInB = await resolveRemoteUser('a.test', alice.id, strangerInB);
		// 別のサーバーから取り出すときに使うシステムのアカウントは、最初に使うときに作られる。
		// 同時に使い始めると、作るのがぶつかって失敗するので、a.testでも先に1人だけ取り出しておく
		await resolveRemoteUser('b.test', strangerInB.id, alice);

		await Promise.all([
			mutualInA.client.request('following/create', { userId: alice.id }),
			alice.client.request('following/create', { userId: mutualInA.id }),
			// ほかの人への返信もホームタイムラインに出るようにしておく(返信のテストで、届いたかどうかを見るため)
			...[followerInB, ...mutualsInB].map(user => user.client.request('following/create', { userId: aliceInB.id, withReplies: true })),
			...mutualsInB.map(async user => {
				const userInA = await resolveRemoteUser('b.test', user.id, alice);
				await alice.client.request('following/create', { userId: userInA.id });
			}),
		]);

		// 相互フォローかどうかは投稿する側で、ホームタイムラインに出すかどうかは受け取る側で決まるので、両方に反映されるまで待つ
		await vi.waitFor(async () => {
			const me = await alice.client.request('i', {});
			strictEqual(me.followingCount, mutualsInB.length + 1);
			strictEqual(me.followersCount, mutualsInB.length + 2);
			for (const user of [followerInB, ...mutualsInB]) {
				strictEqual((await user.client.request('i', {})).followingCount, 1);
			}
		}, WAIT_FOR_SLOW_FEDERATION);
	}, 120000);

	test('同じサーバーに宛先の人が多くても、どの人にも1つだけ見える。宛先には、そのサーバーの人だけが書いてある', async () => {
		const text = crypto.randomUUID();
		const { received } = await postToMutuals(text);

		// 1つのノートの宛先には入りきらないので、2つに分かれて届いている
		const copies = [...new Map(received.map(({ note }) => [note.id, note])).values()];
		strictEqual(copies.length, 2);
		for (const copy of copies) strictEqual(copy.visibility, 'specified');

		// どの人も、どちらか片方の宛先にだけ入っている。ほかのサーバーの人は書いていない
		deepStrictEqual(
			copies.flatMap(copy => copy.visibleUserIds ?? []).sort(),
			mutualsInB.map(user => user.id).sort(),
		);

		// 投稿した人と同じサーバーの相互フォローの人にも見える
		const [noteForMutualInA] = await findInHome(mutualInA, text);
		deepStrictEqual(noteForMutualInA.visibleUserIds, [mutualInA.id]);

		// フォローしているだけの人には見えない
		strictEqual((await findInHome(followerInB, text)).length, 0);
		for (const copy of copies) {
			const shown = await followerInB.client.request('notes/show', { noteId: copy.id });
			strictEqual(shown.isHidden, true);
			strictEqual(shown.text, null);
		}

		// URIを知っていても、投稿した人のサーバーからは取り出せない
		for (const copy of copies) {
			assert(copy.uri != null);
			const res = await fetch(copy.uri, { headers: { Accept: 'application/activity+json' } });
			strictEqual(res.status, 404);
		}
	});

	test('本文でメンションした人には、相互フォローでなくても1つだけ見える', async () => {
		const text = `@${strangerInB.username}@b.test ${crypto.randomUUID()}`;
		await postToMutuals(text);

		await vi.waitFor(async () => {
			const notes = await strangerInB.client.request('notes/mentions', { limit: 100 });
			strictEqual(notes.filter(note => note.text === text).length, 1);
		}, WAIT_FOR_FEDERATION);
	});

	test('返信先の人が同じサーバーにいても、返信先の人には1つだけ見えて、通知も1つだけ届く', async () => {
		const { createdNote: target } = await strangerInB.client.request('notes/create', { text: crypto.randomUUID() });
		const targetInA = await resolveRemoteNote('b.test', target.id, alice);
		const text = crypto.randomUUID();
		const { first, second } = await postToMutuals(text, { replyId: targetInA.id });

		// 受け取る側は、返信先の人をいつも宛先に足すので、返信として届くのは元のノートだけ
		strictEqual(first.note.replyId, target.id);
		strictEqual(second.note.replyId, null);

		// 2つともb.testに届いたあとなので、余分な通知があれば、そのあと少し待つあいだに届く
		const countNotifications = async () => {
			const notifications = await strangerInB.client.request('i/notifications', { limit: 100 });
			return notifications.filter(notification => 'note' in notification && notification.note.text === text).length;
		};
		await vi.waitFor(async () => strictEqual(await countNotifications(), 1), WAIT_FOR_FEDERATION);
		await sleep(1000);
		strictEqual(await countNotifications(), 1);

		const mentions = await strangerInB.client.request('notes/mentions', { limit: 100 });
		strictEqual(mentions.filter(note => note.text === text).length, 1);
	});

	test('自分の「相互のみ」のノートに続けて書いたものも、どの人にも1つだけ見える', async () => {
		const { createdNote } = await postToMutuals(crypto.randomUUID());
		await postToMutuals(crypto.randomUUID(), { replyId: createdNote.id });
	});

	test('分けて送ったものへの返信・リアクション・投票も、元のノートに付く。投票の結果は、どちらの人にも届く', async () => {
		const { createdNote, first, second } = await postToMutuals(crypto.randomUUID(), { poll: { choices: ['neko', 'inu'] } });

		const { createdNote: reply } = await second.user.client.request('notes/create', {
			text: crypto.randomUUID(),
			replyId: second.note.id,
			visibility: 'specified',
			visibleUserIds: [aliceInB.id],
		});
		await second.user.client.request('notes/reactions/create', { noteId: second.note.id, reaction: '😅' });
		await second.user.client.request('notes/polls/vote', { noteId: second.note.id, choice: 1 });

		await vi.waitFor(async () => {
			const replies = await alice.client.request('notes/replies', { noteId: createdNote.id });
			deepStrictEqual(replies.map(note => note.text), [reply.text]);

			const shown = await alice.client.request('notes/show', { noteId: createdNote.id });
			deepStrictEqual(shown.reactions, { '😅': 1 });
			deepStrictEqual(shown.poll?.choices.map(choice => choice.votes), [0, 1]);
		}, WAIT_FOR_FEDERATION);

		await vi.waitFor(async () => {
			for (const { user, note } of [first, second]) {
				const shown = await user.client.request('notes/show', { noteId: note.id });
				deepStrictEqual(shown.poll?.choices.map(choice => choice.votes), [0, 1]);
			}
		}, WAIT_FOR_FEDERATION);
	});

	test('消すと、分けて送ったものもぜんぶ消える', async () => {
		const { createdNote, received } = await postToMutuals(crypto.randomUUID());
		await alice.client.request('notes/delete', { noteId: createdNote.id });

		await vi.waitFor(async () => {
			for (const { user, note } of received) {
				await rejects(
					async () => await user.client.request('notes/show', { noteId: note.id }),
					(err: any) => {
						strictEqual(err.code, 'NO_SUCH_NOTE');
						return true;
					},
				);
			}
		}, WAIT_FOR_SLOW_FEDERATION);
	});
});
