/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { RECEIVER_MENTION_LIMIT, addressMutualOnlyNote, mutualOnlyCopyUri, planMutualOnlyCopies } from '@/core/activitypub/misc/mutual-only-delivery.js';
import type { MutualOnlyCopy, MutualOnlyDeliveryTarget } from '@/core/activitypub/misc/mutual-only-delivery.js';
import type { IPost } from '@/core/activitypub/type.js';

// JUICE: 公開範囲「相互のみ」のノートの送り方
describe('misc:mutual-only-delivery', () => {
	const remote = (host: string, name: string, sharedInbox = true): MutualOnlyDeliveryTarget => ({
		id: `${name}@${host}`,
		host,
		uri: `https://${host}/users/${name}`,
		inbox: `https://${host}/users/${name}/inbox`,
		sharedInbox: sharedInbox ? `https://${host}/inbox` : null,
	});

	/** このサーバーの人 */
	const local = (name: string): MutualOnlyDeliveryTarget => ({ id: name, host: null, uri: null, inbox: null, sharedInbox: null });

	/** 同じサーバーの人を、a0 から順に人数分 */
	const many = (host: string, count: number, sharedInbox = true) => Array.from({ length: count }, (_, i) => remote(host, `a${i}`, sharedInbox));

	const uris = (users: MutualOnlyDeliveryTarget[]) => users.map(user => user.uri);
	const ids = (users: MutualOnlyDeliveryTarget[]) => users.map(user => user.id);

	/** 送るノートの、本文でメンションした人(返信先の人も入る)と、返信先の人 */
	const note = (mentions: string[] = [], replyUserId: string | null = null) => ({ mentions, replyUserId });

	describe('planMutualOnlyCopies', () => {
		test('届け先のサーバーごとに分けて、そのサーバーにいる宛先の人だけを書く', () => {
			const copies = planMutualOnlyCopies([
				remote('a.example', 'a1'),
				remote('b.example', 'b1'),
				remote('a.example', 'a2'),
			], note());

			expect(copies).toStrictEqual([
				{
					index: 0,
					recipientUris: ['https://a.example/users/a1', 'https://a.example/users/a2'],
					inboxes: new Map([['https://a.example/inbox', true]]),
					omitsReplyTarget: false,
				},
				{
					index: 0,
					recipientUris: ['https://b.example/users/b1'],
					inboxes: new Map([['https://b.example/inbox', true]]),
					omitsReplyTarget: false,
				},
			]);
		});

		test('共有inboxが無い人には、その人のinboxに送る', () => {
			const copies = planMutualOnlyCopies(many('a.example', 2, false), note());

			expect(copies).toStrictEqual([
				{
					index: 0,
					recipientUris: ['https://a.example/users/a0', 'https://a.example/users/a1'],
					inboxes: new Map([
						['https://a.example/users/a0/inbox', false],
						['https://a.example/users/a1/inbox', false],
					]),
					omitsReplyTarget: false,
				},
			]);
		});

		test('このサーバーの人には配送しない', () => {
			// (このサーバーの人の情報にinboxが入っていても、送らない)
			const localWithInbox = { ...local('l2'), uri: 'https://local.example/users/l2', inbox: 'https://local.example/users/l2/inbox', sharedInbox: 'https://local.example/inbox' };

			const copies = planMutualOnlyCopies([local('l1'), localWithInbox, remote('a.example', 'a1')], note(['l1', 'l2']));

			expect(copies.map(copy => [...copy.inboxes.keys()])).toStrictEqual([['https://a.example/inbox']]);
			expect(planMutualOnlyCopies([local('l1'), localWithInbox], note())).toStrictEqual([]);
		});

		test('メンションした人(返信先の人)のサーバーにも送るが、組の人としては書かない(元のノートの宛先に書いてある)', () => {
			const mentioned = [remote('a.example', 'a9'), remote('c.example', 'c1')];

			const copies = planMutualOnlyCopies([remote('a.example', 'a1'), ...mentioned], note(ids(mentioned)));

			expect(copies).toStrictEqual([
				{
					index: 0,
					recipientUris: ['https://a.example/users/a1'],
					inboxes: new Map([['https://a.example/inbox', true]]),
					omitsReplyTarget: false,
				},
				{
					index: 0,
					recipientUris: [],
					inboxes: new Map([['https://c.example/inbox', true]]),
					omitsReplyTarget: false,
				},
			]);
		});

		test('ホスト名が違っても同じinboxに届くなら、1つのサーバーとして扱う', () => {
			const shared = 'https://hub.example/inbox';
			const copies = planMutualOnlyCopies([
				{ ...remote('a.example', 'a1'), sharedInbox: shared },
				remote('c.example', 'c1'),
				{ ...remote('b.example', 'b1'), sharedInbox: shared },
				// a.example の人で、共有inboxが別のもの。a.example と b.example をまとめたあとで来ても同じ組に入る
				remote('a.example', 'a2'),
			], note());

			expect(copies).toStrictEqual([
				{
					index: 0,
					recipientUris: ['https://a.example/users/a1', 'https://b.example/users/b1', 'https://a.example/users/a2'],
					inboxes: new Map([
						[shared, true],
						['https://a.example/inbox', true],
					]),
					omitsReplyTarget: false,
				},
				{
					index: 0,
					recipientUris: ['https://c.example/users/c1'],
					inboxes: new Map([['https://c.example/inbox', true]]),
					omitsReplyTarget: false,
				},
			]);
		});

		test('別々に見つかった2つの組が、あとから同じinboxでつながったら、1つにまとめる', () => {
			const copies = planMutualOnlyCopies([
				remote('a.example', 'a1'),
				remote('b.example', 'b1'),
				// a.example の人だが、b.example と同じ共有inboxに届く
				{ ...remote('a.example', 'a2'), sharedInbox: 'https://b.example/inbox' },
				// まとめたあとの b.example の人も、同じ組に入る
				remote('b.example', 'b2'),
			], note());

			expect(copies.length).toBe(1);
			expect([...copies[0].recipientUris].sort()).toStrictEqual([
				'https://a.example/users/a1',
				'https://a.example/users/a2',
				'https://b.example/users/b1',
				'https://b.example/users/b2',
			]);
			expect([...copies[0].inboxes.keys()].sort()).toStrictEqual(['https://a.example/inbox', 'https://b.example/inbox']);
		});

		test('inboxが分からないサーバーには配送しない', () => {
			const copies = planMutualOnlyCopies([
				{ ...remote('a.example', 'a1'), inbox: null, sharedInbox: null },
			], note());

			expect(copies).toStrictEqual([]);
		});

		describe('同じサーバーに宛先の人が多いとき', () => {
			test('ちょうど上限の人数なら、分けない', () => {
				const users = many('a.example', RECEIVER_MENTION_LIMIT);

				const copies = planMutualOnlyCopies(users, note());

				expect(copies.map(copy => copy.index)).toStrictEqual([0]);
				expect(copies[0].recipientUris).toStrictEqual(uris(users));
			});

			test('上限を超えたら、順番に組に分ける。どの人も1つの組にだけ入る', () => {
				const users = many('a.example', RECEIVER_MENTION_LIMIT * 2 + 1);

				const copies = planMutualOnlyCopies(users, note());

				expect(copies.map(copy => copy.index)).toStrictEqual([0, 1, 2]);
				expect(copies.map(copy => copy.recipientUris.length)).toStrictEqual([RECEIVER_MENTION_LIMIT, RECEIVER_MENTION_LIMIT, 1]);
				expect(copies.flatMap(copy => copy.recipientUris)).toStrictEqual(uris(users));
				// 共有inboxがあるので、どの組もそこへ送る
				for (const copy of copies) expect(copy.inboxes).toStrictEqual(new Map([['https://a.example/inbox', true]]));
			});

			test('ほかのサーバーの人数は数えない', () => {
				const copies = planMutualOnlyCopies([...many('a.example', 15), ...many('b.example', 15)], note());

				expect(copies.map(copy => copy.index)).toStrictEqual([0, 0]);
			});

			test('メンションした人の分は、元のノートの人数に数える。2組めからは、返信先かもしれない1人分だけを空けておく', () => {
				const mentioned = [remote('x.example', 'x1'), remote('y.example', 'y1'), remote('a.example', 'mentioned')];
				const users = many('a.example', 40);

				const copies = planMutualOnlyCopies([...users, ...mentioned], note(ids(mentioned)))
					.filter(copy => copy.inboxes.has('https://a.example/inbox'));

				expect(copies.map(copy => copy.recipientUris.length)).toStrictEqual([RECEIVER_MENTION_LIMIT - 3, RECEIVER_MENTION_LIMIT - 1, 4]);
				expect(copies.flatMap(copy => copy.recipientUris)).toStrictEqual(uris(users));
			});

			test('メンションした人だけで上限になっているときは、宛先の人を2組めからに入れる', () => {
				const mentioned = many('x.example', RECEIVER_MENTION_LIMIT);

				const copies = planMutualOnlyCopies([remote('a.example', 'b1'), ...mentioned], note(ids(mentioned)))
					.filter(copy => copy.inboxes.has('https://a.example/inbox'));

				// 元のノートも、返信のつながりのために渡しておく
				expect(copies.map(copy => [copy.index, copy.recipientUris])).toStrictEqual([
					[0, []],
					[1, ['https://a.example/users/b1']],
				]);
			});

			test('共有inboxが無いときは、それぞれの組を、その組の人のinboxにだけ送る。メンションした人には元のノートを送る', () => {
				const mentioned = remote('a.example', 'mentioned', false);
				const users = many('a.example', RECEIVER_MENTION_LIMIT, false);

				const copies = planMutualOnlyCopies([...users, mentioned], note([mentioned.id]));

				expect(copies.map(copy => copy.recipientUris.length)).toStrictEqual([RECEIVER_MENTION_LIMIT - 1, 1]);
				expect([...copies[0].inboxes.keys()]).toStrictEqual([...users.slice(0, -1), mentioned].map(user => user.inbox));
				expect([...copies[1].inboxes.keys()]).toStrictEqual([users.at(-1)!.inbox]);
			});

			test('返信先の人のサーバーへ分けて送るものには、返信先を書かない(どの組も返信先の人に見えてしまうため)。ほかのサーバーへは書く', () => {
				const author = remote('a.example', 'author');
				const users = [author, ...many('a.example', RECEIVER_MENTION_LIMIT * 2), ...many('b.example', RECEIVER_MENTION_LIMIT * 2)];

				const copies = planMutualOnlyCopies(users, note([author.id], author.id));

				const omits = (host: string) => copies.filter(copy => copy.inboxes.has(`https://${host}/inbox`)).map(copy => [copy.index, copy.omitsReplyTarget]);
				expect(omits('a.example')).toStrictEqual([[0, false], [1, true], [2, true]]);
				expect(omits('b.example')).toStrictEqual([[0, false], [1, false], [2, false]]);
			});

			test('もう情報が残っていない人がいるときは、その人の分の組があったかもしれないものとして、多めに作る', () => {
				const users = many('a.example', RECEIVER_MENTION_LIMIT, false);

				// 合わせて21人だったかもしれないので、2組めも作る。届け先は、分かっている人のinbox
				const copies = planMutualOnlyCopies(users, note(), 1);
				expect(copies.map(copy => copy.index)).toStrictEqual([0, 1]);
				expect(copies[1].recipientUris).toStrictEqual([]);
				expect([...copies[1].inboxes.keys()]).toStrictEqual(users.map(user => user.inbox));

				// 上限までに収まるなら、増やさない
				expect(planMutualOnlyCopies(users.slice(1), note(), 1).map(copy => copy.index)).toStrictEqual([0]);
			});
		});
	});

	describe('mutualOnlyCopyUri', () => {
		test('元のノートのURIはそのまま。分けて送るものには、URIのパスを変えずに番号を付ける', () => {
			const uri = 'https://local.example/notes/abc';

			expect(mutualOnlyCopyUri(uri, { index: 0 })).toBe(uri);
			expect(mutualOnlyCopyUri(uri, { index: 1 })).toBe(`${uri}?audience=1`);
			expect(new URL(mutualOnlyCopyUri(uri, { index: 2 })).pathname).toBe('/notes/abc');
			expect(mutualOnlyCopyUri(uri, { index: 1 })).not.toBe(mutualOnlyCopyUri(uri, { index: 2 }));
		});
	});

	describe('addressMutualOnlyNote', () => {
		const mention = { type: 'Mention', href: 'https://x.example/users/x1', name: '@x1@x.example' };
		const hashtag = { type: 'Hashtag', href: 'https://local.example/tags/tag', name: '#tag' };
		const apNote = {
			id: 'https://local.example/notes/abc',
			type: 'Note',
			to: [mention.href],
			cc: [],
			tag: [hashtag, mention],
			content: 'hello',
			inReplyTo: 'https://x.example/notes/x1',
		} as unknown as IPost;
		const copy = (index: number, recipientUris: string[], omitsReplyTarget = false): MutualOnlyCopy => ({ index, recipientUris, inboxes: new Map(), omitsReplyTarget });

		test('元のノートには、メンションした人と、その組の人を宛先に書く', () => {
			const addressed = addressMutualOnlyNote(apNote, copy(0, ['https://a.example/users/a1']));

			expect(addressed).toStrictEqual({ ...apNote, to: [mention.href, 'https://a.example/users/a1'] });
		});

		test('分けて送るものは、別のURIにして、その組の人だけを宛先に書く。メンションは書かない', () => {
			const addressed = addressMutualOnlyNote(apNote, copy(1, ['https://a.example/users/a1']));

			expect(addressed).toStrictEqual({
				...apNote,
				id: 'https://local.example/notes/abc?audience=1',
				to: ['https://a.example/users/a1'],
				tag: [hashtag],
			});
		});

		test('返信先を書かない組には、返信ではないノートとして渡す', () => {
			const addressed = addressMutualOnlyNote(apNote, copy(1, ['https://a.example/users/a1'], true));

			expect(addressed.inReplyTo).toBeNull();
			expect(addressed.content).toBe('hello');
		});

		test('元のオブジェクトは書き換えない(ほかの組に渡すのにも使う)', () => {
			const before = structuredClone(apNote);

			addressMutualOnlyNote(apNote, copy(0, ['https://a.example/users/a1']));
			addressMutualOnlyNote(apNote, copy(1, ['https://a.example/users/a2'], true));

			expect(apNote).toStrictEqual(before);
		});
	});
});
