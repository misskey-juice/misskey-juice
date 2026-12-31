/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」(1年のふりかえり)
import * as assert from 'assert';
import { afterAll, beforeAll, describe, test } from 'vitest';
import type { DataSource } from 'typeorm';
import type * as misskey from 'misskey-js';
import { MiChannel } from '@/models/Channel.js';
import { MiNote } from '@/models/Note.js';
import { MiNoteReaction } from '@/models/NoteReaction.js';
import { MiUser } from '@/models/User.js';
import { genAidx } from '@/misc/id/aidx.js';
import { api, castAsError, createAppToken, initTestDb, signup } from '../utils.js';

describe('JUICE Wrapped', () => {
	let connection: DataSource;
	let root: misskey.entities.SignupSuccessResponse;
	let alice: misskey.entities.SignupSuccessResponse;
	let bob: misskey.entities.SignupSuccessResponse;
	let carol: misskey.entities.SignupSuccessResponse;
	let dave: misskey.entities.SignupSuccessResponse;

	// いま見られる、いちばん新しい年(UTC)。いつ実行しても通るように、時計から決める
	const now = new Date();
	const year = now.getUTCMonth() === 11 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
	const time = (month: number, day: number, hour = 12, minute = 0) => Date.UTC(year, month - 1, day, hour, minute);

	const insertNote = async (user: { id: string }, at: number, props: Partial<MiNote> = {}): Promise<string> => {
		const id = genAidx(at);
		await connection.getRepository(MiNote).insert({ id, userId: user.id, visibility: 'public', text: '12345', ...props });
		return id;
	};

	const insertReaction = async (user: { id: string }, at: number, noteId: string, reaction = '👍') => {
		await connection.getRepository(MiNoteReaction).insert({ id: genAidx(at), userId: user.id, noteId, reaction });
	};

	const fetchWrapped = async (user: misskey.entities.SignupSuccessResponse, params: { year?: number; timeZone?: string; } = {}) => {
		const res = await api('i/juice/wrapped', params, user);
		assert.strictEqual(res.status, 200, JSON.stringify(res.body));
		return res.body;
	};

	beforeAll(async () => {
		connection = await initTestDb(true);
		root = await signup({ username: 'root' });
		alice = await signup({ username: 'alice' });
		bob = await signup({ username: 'bob' });
		carol = await signup({ username: 'carol' });
		dave = await signup({ username: 'dave' });
	}, 1000 * 60 * 2);

	afterAll(async () => {
		await connection.destroy();
	});

	test('ログインしていないと見られない。アプリのトークンでも見られない', async () => {
		for (const user of [undefined, { token: await createAppToken(alice, ['read:account']) }]) {
			const res = await api('i/juice/wrapped', {}, user);
			assert.strictEqual(res.status, 400);
			assert.strictEqual(castAsError(res.body).error.code, 'ACCESS_DENIED');
		}
	});

	test('何も投稿していない人は、全部0', async () => {
		const body = await fetchWrapped(dave);
		assert.strictEqual(body.year, year);
		assert.strictEqual(body.isYearOver, now.getUTCFullYear() > year);
		assert.strictEqual(body.notes.total, 0);
		assert.strictEqual(body.days.length, (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / (1000 * 60 * 60 * 24));
		assert.strictEqual(body.hours.length, 24);
		assert.strictEqual(body.weekdays.length, 7);
		assert.deepStrictEqual(body.reactionsReceived, { total: 0, top: [], users: [] });
		assert.deepStrictEqual(body.topNotes, []);
		assert.deepStrictEqual(body.companions, []);
	});

	test('1年分のノートとリアクションを数える', async () => {
		// 数えないもの: 前の年のノート、ほかの人のノート
		await insertNote(alice, Date.UTC(year - 1, 11, 31, 23, 59));
		const bobNote = await insertNote(bob, time(2, 1));

		// 1月1日の0時(UTC)。日本では9時
		const first = await insertNote(alice, time(1, 1, 0), {
			text: 'こんにちは😀', // 6文字
			reactions: { '👍': 2, ':juice:': 1, '❤': 0 },
			reactionAndUserPairCache: [`${bob.id}/👍`, `${carol.id}/👍`, `${bob.id}/:juice:`],
			renoteCount: 2,
			repliesCount: 1,
			tags: ['juice'],
			emojis: ['orange'],
		});
		// 1月1日の15時半(UTC)。日本では1月2日の0時半
		const popular = await insertNote(alice, time(1, 1, 15, 30), {
			// 控え(reactionAndUserPairCache)が足りないノートは、リアクションの表から数える
			reactions: { '👍': 3, ':remote@example.com:': 1 },
			fileIds: ['x', 'y'],
			tags: ['juice', 'misskey'],
		});
		await insertReaction(bob, time(1, 2), popular);
		await insertReaction(carol, time(1, 2), popular);
		await insertReaction(alice, time(1, 2), popular);

		await insertNote(alice, time(3, 3), { replyId: bobNote, replyUserId: bob.id, hasPoll: true });
		await insertNote(alice, time(3, 3), { renoteId: bobNote, renoteUserId: bob.id });
		await insertNote(alice, time(3, 3), { renoteId: bobNote, renoteUserId: bob.id, text: null });
		await insertNote(alice, time(3, 4), { visibility: 'specified', reactions: { '👍': 50 }, reactionAndUserPairCache: Array.from({ length: 50 }, () => `${carol.id}/👍`) });

		// 返信: 見える返信は数えて、自分に見えないダイレクトは数えない
		await insertNote(bob, time(1, 5), { replyId: first, replyUserId: alice.id });
		await insertNote(bob, time(1, 5), { replyId: first, replyUserId: alice.id, visibility: 'specified', visibleUserIds: [alice.id] });
		await insertNote(bob, time(1, 5), { replyId: first, replyUserId: alice.id, visibility: 'specified', visibleUserIds: [carol.id] });
		await insertNote(alice, time(1, 6), { replyId: first, replyUserId: alice.id });

		// 送ったリアクション。前の年に送ったものは数えない
		const bobNote2 = await insertNote(bob, time(2, 2));
		const bobNote3 = await insertNote(bob, Date.UTC(year - 1, 5, 1));
		const carolNote = await insertNote(carol, time(2, 2));
		await insertReaction(alice, time(2, 3), bobNote, ':juice:');
		await insertReaction(alice, time(2, 3), bobNote2, ':juice@.:');
		await insertReaction(alice, time(2, 3), carolNote);
		await insertReaction(alice, Date.UTC(year - 1, 5, 2), bobNote3);

		const body = await fetchWrapped(alice);
		assert.deepStrictEqual(body.notes, { total: 7, originals: 3, replies: 2, quotes: 1, renotes: 1, characters: 6 + 5 * 5, withFiles: 1, polls: 1, novels: 0 });

		// 日ごと・時間ごと(UTC)
		assert.strictEqual(body.days[0], 2);
		assert.strictEqual(body.days[5], 1);
		assert.strictEqual(body.days.reduce((a, b) => a + b), 7);
		assert.strictEqual(body.hours[0], 1);
		assert.strictEqual(body.hours[15], 1);
		assert.strictEqual(body.hours[12], 5);
		assert.strictEqual(body.weekdays.reduce((a, b) => a + b), 7);
		assert.strictEqual(body.weekdays[new Date(time(3, 3)).getUTCDay()] >= 3, true);

		// もらったリアクション。古い書き方(:juice:)は、いまの形(:juice@.:)にまとめる。自分のリアクションの相手は入れない
		assert.strictEqual(body.reactionsReceived.total, 3 + 4 + 50);
		assert.deepStrictEqual(body.reactionsReceived.top, [
			{ name: '👍', count: 55 },
			{ name: ':juice@.:', count: 1 },
			{ name: ':remote@example.com:', count: 1 },
		]);
		assert.deepStrictEqual(body.reactionsReceived.users.map(x => [x.user.username, x.count]), [['carol', 52], ['bob', 3]]);
		assert.strictEqual(body.renotesReceived, 2);
		assert.strictEqual(body.repliesReceived, 2);

		// 送ったリアクション
		assert.strictEqual(body.reactionsGiven.total, 4);
		assert.deepStrictEqual(body.reactionsGiven.top, [{ name: ':juice@.:', count: 2 }, { name: '👍', count: 2 }]);
		assert.deepStrictEqual(body.reactionsGiven.users.map(x => [x.user.username, x.count]), [['bob', 2], ['carol', 1]]);

		// 反応があったノート。ダイレクトは出さない
		assert.deepStrictEqual(body.topNotes.map(note => note.id), [popular, first]);

		// やりとりした人。返信は両方の向き、リアクションも両方の向き
		assert.deepStrictEqual(body.companions.map(x => [x.user.username, x.replies, x.reactions]), [
			['carol', 0, 53],
			['bob', 3, 5],
		]);

		assert.deepStrictEqual(body.hashtags, [{ name: 'juice', count: 2 }, { name: 'misskey', count: 1 }]);
		assert.deepStrictEqual(body.emojis, [{ name: 'orange', count: 1 }]);

		// 同じノートを、日本の時間で見る
		const tokyo = await fetchWrapped(alice, { year, timeZone: 'Asia/Tokyo' });
		// 前の年の12月31日の23時59分(UTC)は、日本では1月1日
		assert.strictEqual(tokyo.notes.total, 8);
		assert.strictEqual(tokyo.days[0], 2);
		assert.strictEqual(tokyo.days[1], 1);
		assert.strictEqual(tokyo.hours[0], 1);
		assert.strictEqual(tokyo.hours[8], 1);
		assert.strictEqual(tokyo.hours[9], 1);
		assert.strictEqual(tokyo.hours[21], 5);
	});

	test('集計したあとでミュートした人・凍結された人・消したノートは出さない', async () => {
		const before = await fetchWrapped(alice);
		assert.deepStrictEqual(before.companions.map(x => x.user.username), ['carol', 'bob']);

		assert.strictEqual((await api('mute/create', { userId: carol.id }, alice)).status, 204);
		await connection.getRepository(MiUser).update({ id: bob.id }, { isSuspended: true });
		assert.strictEqual((await api('notes/delete', { noteId: before.topNotes[0].id }, alice)).status, 204);

		const after = await fetchWrapped(alice);
		assert.strictEqual(after.aggregatedAt, before.aggregatedAt, '集計は、前のものを使っている');
		assert.deepStrictEqual(after.companions, []);
		assert.deepStrictEqual(after.reactionsReceived.users, []);
		assert.deepStrictEqual(after.reactionsGiven.users, []);
		assert.strictEqual(after.reactionsReceived.total, before.reactionsReceived.total);
		assert.deepStrictEqual(after.topNotes.map(note => note.id), [before.topNotes[1].id]);

		await connection.getRepository(MiUser).update({ id: bob.id }, { isSuspended: false });
		assert.strictEqual((await api('mute/delete', { userId: carol.id }, alice)).status, 204);
	});

	test('ブロックした人・された人は出さない', async () => {
		const user = await signup();
		const note = await insertNote(user, time(4, 1), { repliesCount: 3 });
		await insertNote(bob, time(4, 2), { replyId: note, replyUserId: user.id });
		await insertNote(carol, time(4, 2), { replyId: note, replyUserId: user.id });
		await insertNote(dave, time(4, 2), { replyId: note, replyUserId: user.id });
		assert.deepStrictEqual((await fetchWrapped(user)).companions.map(x => x.user.username).sort(), ['bob', 'carol', 'dave']);

		assert.strictEqual((await api('blocking/create', { userId: bob.id }, user)).status, 200);
		assert.strictEqual((await api('blocking/create', { userId: user.id }, carol)).status, 200);
		assert.deepStrictEqual((await fetchWrapped(user)).companions.map(x => x.user.username), ['dave']);
	});

	test('反応があったノートに、「相互のみ」のノートは入れる', async () => {
		const user = await signup();
		const reacted = { visibility: 'specified' as const, visibleUserIds: [bob.id], reactions: { '👍': 1 }, reactionAndUserPairCache: [`${bob.id}/👍`] };
		await insertNote(user, time(4, 1), reacted);
		const mutualOnly = await insertNote(user, time(4, 1), { ...reacted, isMutualOnly: true });

		const body = await fetchWrapped(user);
		assert.strictEqual(body.reactionsReceived.total, 2);
		assert.deepStrictEqual(body.topNotes.map(note => note.id), [mutualOnly]);
	});

	test('まだDBに書き込まれていないリアクションも数える', async () => {
		const user = await signup();
		const note = await insertNote(user, time(4, 1), { reactions: { '👍': 1 }, reactionAndUserPairCache: [`${dave.id}/👍`] });
		await insertReaction(dave, time(4, 1), note);

		assert.strictEqual((await api('admin/update-meta', { enableReactionsBuffering: true }, root)).status, 204);
		try {
			assert.strictEqual((await api('notes/reactions/create', { noteId: note, reaction: '👍' }, bob)).status, 204);
			assert.strictEqual((await api('notes/reactions/create', { noteId: note, reaction: '🍊' }, carol)).status, 204);
			assert.deepStrictEqual((await connection.getRepository(MiNote).findOneByOrFail({ id: note })).reactions, { '👍': 1 }, 'DBには、まだない');

			const { reactionsReceived } = await fetchWrapped(user);
			assert.strictEqual(reactionsReceived.total, 3);
			assert.deepStrictEqual(reactionsReceived.top, [{ name: '👍', count: 2 }, { name: '🍊', count: 1 }]);
			assert.deepStrictEqual(reactionsReceived.users.map(x => [x.user.username, x.count]).sort(), [['bob', 1], ['carol', 1], ['dave', 1]]);
		} finally {
			assert.strictEqual((await api('admin/update-meta', { enableReactionsBuffering: false }, root)).status, 204);
		}
	});

	test('チャンネル。連合用のハッシュタグは自動で付くものなので、よく使ったタグにも文字数にも入れない', async () => {
		const user = await signup();
		const federated = genAidx(time(1, 1));
		const normal = genAidx(time(1, 1));
		await connection.getRepository(MiChannel).insert([
			{ id: federated, userId: root.id, name: '果物', federationTag: 'Fruits' },
			{ id: normal, userId: root.id, name: '野菜' },
		]);

		// 実際に投稿して、タグが付いた形を、その年のノートとして入れる
		const res = await api('notes/create', { channelId: federated, text: 'りんご #apple' }, user);
		assert.strictEqual(res.status, 200);
		const { text, tags } = await connection.getRepository(MiNote).findOneByOrFail({ id: res.body.createdNote.id });
		assert.deepStrictEqual(tags, ['juice_channel_fruits', 'apple']);
		assert.strictEqual((await api('notes/delete', { noteId: res.body.createdNote.id }, user)).status, 204);
		await insertNote(user, time(5, 1), { channelId: federated, text, tags });

		// チャンネルの設定を変える前に付いたタグ
		await insertNote(user, time(5, 1), { channelId: federated, text: 'みかん\n\n#juice_channel_old', tags: ['juice_channel_old'] });
		await insertNote(user, time(5, 1), { channelId: normal, text: 'トマト #tomato', tags: ['tomato'] });

		const body = await fetchWrapped(user);
		assert.deepStrictEqual(body.channels, [{ id: federated, name: '果物', count: 2 }, { id: normal, name: '野菜', count: 1 }]);
		assert.deepStrictEqual(body.hashtags, [{ name: 'apple', count: 1 }, { name: 'tomato', count: 1 }]);
		assert.strictEqual(body.notes.characters, 'りんご #apple'.length + 'みかん'.length + 'トマト #tomato'.length);
	});

	test('ノートが多くても、全部数える', async () => {
		const user = await signup();
		const total = 4500; // 1回のクエリで読む数(2000)より多く
		const notes = Array.from({ length: total }, (_, i) => ({
			id: genAidx(time(1, 1) + i * 1000 * 60 * 60), userId: user.id, visibility: 'public' as const, text: 'a',
		}));
		for (let i = 0; i < total; i += 500) await connection.getRepository(MiNote).insert(notes.slice(i, i + 500));

		const body = await fetchWrapped(user);
		assert.strictEqual(body.notes.total, total);
		assert.strictEqual(body.notes.characters, total);
		assert.strictEqual(body.days[0], 12);
		assert.strictEqual(body.days[1], 24);

		// 送ったリアクションも、1回のクエリで読む数より多く。前の年に送ったものは数えない
		const reactor = await signup();
		const reactions = notes.map((note, i) => ({
			id: genAidx(i % 3 === 0 ? Date.UTC(year - 1, 11, 31) : time(12, 1)), userId: reactor.id, noteId: note.id, reaction: '👍',
		}));
		for (let i = 0; i < total; i += 500) await connection.getRepository(MiNoteReaction).insert(reactions.slice(i, i + 500));

		const { reactionsGiven } = await fetchWrapped(reactor);
		assert.strictEqual(reactionsGiven.total, total / 3 * 2);
		assert.deepStrictEqual(reactionsGiven.users.map(x => [x.user.id, x.count]), [[user.id, total / 3 * 2]]);
	});

	test('返信やリアクションが付いたノートが多くても、全部調べる', async () => {
		const user = await signup();
		const total = 600; // 1回のクエリで調べる数(500)より多く
		const notes = Array.from({ length: total }, (_, i) => ({
			id: genAidx(time(1, 1) + i * 1000), userId: user.id, visibility: 'public' as const, text: 'a', repliesCount: 1, reactions: { '👍': 1 },
		}));
		await connection.getRepository(MiNote).insert(notes);
		await connection.getRepository(MiNote).insert(notes.map(note => ({
			id: genAidx(time(1, 2)), userId: bob.id, visibility: 'public' as const, text: 'a', replyId: note.id, replyUserId: user.id,
		})));
		await connection.getRepository(MiNoteReaction).insert(notes.map(note => ({
			id: genAidx(time(1, 2)), userId: carol.id, noteId: note.id, reaction: '👍',
		})));

		const body = await fetchWrapped(user);
		assert.strictEqual(body.repliesReceived, total);
		assert.deepStrictEqual(body.companions.map(x => [x.user.username, x.replies]), [['bob', total]]);
		assert.deepStrictEqual(body.reactionsReceived.users.map(x => [x.user.username, x.count]), [['carol', total]]);
	});

	test('新しいフォロワー・ログインした日', async () => {
		const user = await signup();
		assert.strictEqual((await api('following/create', { userId: dave.id }, user)).status, 200);
		assert.strictEqual((await api('following/create', { userId: user.id }, dave)).status, 200);
		assert.strictEqual((await api('following/create', { userId: user.id }, carol)).status, 200);
		await api('i', {}, user);

		const body = await fetchWrapped(user);
		// いまがその年のうちなら数える。年が明けていれば、次の年のもの
		const isThisYear = now.getUTCFullYear() === year;
		assert.strictEqual(body.newFollowers, isThisYear ? 2 : 0);
		assert.strictEqual(body.loginDays, isThisYear ? 1 : 0);
	});

	test('見られない年・使えないタイムゾーンはエラー', async () => {
		for (const invalid of [2025, year + 1]) {
			const res = await api('i/juice/wrapped', { year: invalid }, alice);
			assert.strictEqual(res.status, 400);
			assert.strictEqual(castAsError(res.body).error.code, 'YEAR_NOT_AVAILABLE');
		}
		assert.strictEqual((await fetchWrapped(alice, { year: 2026 })).year, 2026);

		const res = await api('i/juice/wrapped', { timeZone: 'Asia/Juice' }, alice);
		assert.strictEqual(res.status, 400);
		assert.strictEqual(castAsError(res.body).error.code, 'INVALID_TIME_ZONE');
	});

	test('管理者がオフにすると使えない', async () => {
		assert.strictEqual((await api('juice/public-settings', {})).body.juiceWrappedEnabled, true);

		assert.strictEqual((await api('admin/juice/update-settings', { juiceWrappedEnabled: false }, root)).status, 204);
		assert.strictEqual((await api('juice/public-settings', {})).body.juiceWrappedEnabled, false);
		const res = await api('i/juice/wrapped', {}, alice);
		assert.strictEqual(res.status, 400);
		assert.strictEqual(castAsError(res.body).error.code, 'FUNCTION_DISABLED');

		assert.strictEqual((await api('admin/juice/update-settings', { juiceWrappedEnabled: true }, root)).status, 204);
		await fetchWrapped(alice);
	});
});
