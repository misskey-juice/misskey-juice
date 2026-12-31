/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import {
	JuiceWrappedAggregator,
	JuiceWrappedCalendar,
	latestJuiceWrappedYear,
	normalizeTimeZone,
	rankJuiceWrappedPartners,
	scoreJuiceWrappedCompanion,
	withoutChannelFederationTag,
	type JuiceWrappedNote,
	type JuiceWrappedPartner,
} from '@/misc/juice-wrapped.js';

const at = (iso: string) => new Date(iso).getTime();

// JUICE: 「JUICE Wrapped」(1年のふりかえり)の計算
describe('misc:juice-wrapped', () => {
	describe('normalizeTimeZone', () => {
		test('使える名前はそのまま、使えない名前はnull', () => {
			expect(normalizeTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo');
			expect(normalizeTimeZone('asia/tokyo')).toBe('Asia/Tokyo');
			expect(normalizeTimeZone('UTC')).toBe('UTC');
			expect(normalizeTimeZone('Asia/Juice')).toBeNull();
			expect(normalizeTimeZone('')).toBeNull();
		});
	});

	describe('latestJuiceWrappedYear', () => {
		test('12月からはその年、それまでは前の年', () => {
			expect(latestJuiceWrappedYear(at('2026-11-30T23:59:59Z'), 'UTC')).toBe(2025);
			expect(latestJuiceWrappedYear(at('2026-12-01T00:00:00Z'), 'UTC')).toBe(2026);
			expect(latestJuiceWrappedYear(at('2026-12-31T23:59:59Z'), 'UTC')).toBe(2026);
			expect(latestJuiceWrappedYear(at('2027-01-01T00:00:00Z'), 'UTC')).toBe(2026);
			expect(latestJuiceWrappedYear(at('2027-07-01T00:00:00Z'), 'UTC')).toBe(2026);
		});

		test('見る人のタイムゾーンの日付で決める', () => {
			// 日本ではもう12月、ニューヨークではまだ11月
			expect(latestJuiceWrappedYear(at('2026-11-30T15:00:00Z'), 'Asia/Tokyo')).toBe(2026);
			expect(latestJuiceWrappedYear(at('2026-12-01T04:59:59Z'), 'America/New_York')).toBe(2025);
			// 日本ではもう年が明けている
			expect(latestJuiceWrappedYear(at('2026-12-31T15:00:00Z'), 'Asia/Tokyo')).toBe(2026);
		});
	});

	describe('JuiceWrappedCalendar', () => {
		test('年の始まりと終わりは、そのタイムゾーンの1月1日の0時', () => {
			const tokyo = new JuiceWrappedCalendar(2026, 'Asia/Tokyo');
			expect(new Date(tokyo.start).toISOString()).toBe('2025-12-31T15:00:00.000Z');
			expect(new Date(tokyo.end).toISOString()).toBe('2026-12-31T15:00:00.000Z');
			expect(tokyo.daysInYear).toBe(365);

			// 1月が夏時間の所
			const sydney = new JuiceWrappedCalendar(2026, 'Australia/Sydney');
			expect(new Date(sydney.start).toISOString()).toBe('2025-12-31T13:00:00.000Z');
			expect(new Date(sydney.end).toISOString()).toBe('2026-12-31T13:00:00.000Z');

			expect(new JuiceWrappedCalendar(2028, 'UTC').daysInYear).toBe(366);
		});

		test('その年の外の時刻はnull', () => {
			const calendar = new JuiceWrappedCalendar(2026, 'Asia/Tokyo');
			expect(calendar.locate(at('2025-12-31T14:59:59.999Z'))).toBeNull();
			expect(calendar.locate(at('2025-12-31T15:00:00Z'))).toStrictEqual({ day: 0, hour: 0, weekday: 4 });
			expect(calendar.locate(at('2026-12-31T14:59:59.999Z'))).toStrictEqual({ day: 364, hour: 23, weekday: 4 });
			expect(calendar.locate(at('2026-12-31T15:00:00Z'))).toBeNull();
		});

		test('夏時間の始まりと終わりの前後でも、時刻がずれない', () => {
			const calendar = new JuiceWrappedCalendar(2026, 'America/New_York');
			// 3月8日の2時に、3時へ進む
			expect(calendar.locate(at('2026-03-08T06:59:59Z'))).toStrictEqual({ day: 66, hour: 1, weekday: 0 });
			expect(calendar.locate(at('2026-03-08T07:00:00Z'))).toStrictEqual({ day: 66, hour: 3, weekday: 0 });
			// 11月1日の2時に、1時へ戻る
			expect(calendar.locate(at('2026-11-01T05:59:59Z'))).toStrictEqual({ day: 304, hour: 1, weekday: 0 });
			expect(calendar.locate(at('2026-11-01T06:00:00Z'))).toStrictEqual({ day: 304, hour: 1, weekday: 0 });
			expect(calendar.locate(at('2026-11-01T07:00:00Z'))).toStrictEqual({ day: 304, hour: 2, weekday: 0 });
		});

		test.each([
			'UTC', 'Asia/Tokyo', 'Asia/Kolkata', 'America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Africa/Casablanca', 'Pacific/Kiritimati', 'America/St_Johns',
		])('Intlで1つずつ調べたときと同じ結果になる (%s)', timeZone => {
			const calendar = new JuiceWrappedCalendar(2026, timeZone);
			const format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' });

			// 1年を、きりの悪い間隔(5時間13分)で調べる
			for (let time = calendar.start; time < calendar.end; time += (5 * 60 + 13) * 60 * 1000) {
				const parts = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
				const date = Date.UTC(parts.year, parts.month - 1, parts.day);
				expect(parts.year).toBe(2026);
				expect(calendar.locate(time)).toStrictEqual({
					day: (date - Date.UTC(2026, 0, 1)) / (1000 * 60 * 60 * 24),
					hour: parts.hour,
					weekday: new Date(date).getUTCDay(),
				});
			}
		});
	});

	describe('withoutChannelFederationTag', () => {
		const prefix = 'juice_channel_';
		const autoTag = 'juice_channel_fruits';

		test('自動で付いたタグと、その分の文字数を引く', () => {
			// 「りんご(空行)#juice_channel_fruits」
			expect(withoutChannelFederationTag({ textLength: 3 + 2 + 1 + autoTag.length, tags: [autoTag, 'apple'] }, autoTag, prefix))
				.toStrictEqual({ textLength: 3, tags: ['apple'] });
			// 本文がタグだけ(画像だけの投稿など)
			expect(withoutChannelFederationTag({ textLength: 1 + autoTag.length, tags: [autoTag] }, autoTag, prefix))
				.toStrictEqual({ textLength: 0, tags: [] });
		});

		test('チャンネルの設定を変える前に付いたタグも見分ける', () => {
			const note = { textLength: 3 + 2 + 1 + autoTag.length, tags: [autoTag] };
			expect(withoutChannelFederationTag(note, 'juice_channel_apple', prefix)).toStrictEqual({ textLength: 3, tags: [] });
			expect(withoutChannelFederationTag(note, null, prefix)).toStrictEqual({ textLength: 3, tags: [] });
		});

		test('前に付ける文字がない設定なら、いまのタグだけを見分ける', () => {
			expect(withoutChannelFederationTag({ textLength: 12, tags: ['fruits'] }, 'fruits', '')).toStrictEqual({ textLength: 3, tags: [] });
			expect(withoutChannelFederationTag({ textLength: 12, tags: ['apple'] }, 'fruits', '')).toStrictEqual({ textLength: 12, tags: ['apple'] });
		});

		test('自分で書いたタグは、そのまま', () => {
			for (const tags of [[], ['apple'], ['apple', autoTag]]) {
				expect(withoutChannelFederationTag({ textLength: 30, tags }, autoTag, prefix)).toStrictEqual({ textLength: 30, tags });
			}
			expect(withoutChannelFederationTag({ textLength: null, tags: [] }, null, prefix)).toStrictEqual({ textLength: null, tags: [] });
		});
	});

	describe('JuiceWrappedAggregator', () => {
		let nextId = 0;
		const note = (props: Partial<JuiceWrappedNote> & { at?: string }): JuiceWrappedNote => {
			const { at: iso, ...rest } = props;
			return {
				id: `note${String(nextId++).padStart(4, '0')}`,
				createdAt: at(iso ?? '2026-05-05T03:00:00Z'),
				textLength: 10,
				hasCw: false,
				replyId: null,
				replyUserId: null,
				renoteId: null,
				renoteUserId: null,
				fileCount: 0,
				hasPoll: false,
				isNovel: false,
				isDirect: false,
				channelId: null,
				tags: [],
				emojis: [],
				reactions: {},
				reactionAndUserPairCache: [],
				renoteCount: 0,
				repliesCount: 0,
				...rest,
			};
		};
		const others = { aggregatedAt: 0, newFollowers: 1, loginDays: 2 };
		const create = () => new JuiceWrappedAggregator('me', new JuiceWrappedCalendar(2026, 'Asia/Tokyo'));

		test('何もなければ全部0', () => {
			const result = create().finish(others);
			expect(result.notes).toStrictEqual({ total: 0, originals: 0, replies: 0, quotes: 0, renotes: 0, characters: 0, withFiles: 0, polls: 0, novels: 0 });
			expect(result.days).toStrictEqual(Array.from({ length: 365 }, () => 0));
			expect(result.hours).toHaveLength(24);
			expect(result.weekdays).toHaveLength(7);
			expect(result.reactionsReceived).toStrictEqual({ total: 0, top: [] });
			expect(result.partners).toStrictEqual([]);
			expect(result.topNoteIds).toStrictEqual([]);
			expect(result).toMatchObject(others);
		});

		test('ノートの種類を分けて数える。種類の合計は、全部の数と同じ', () => {
			const aggregator = create();
			aggregator.addNote(note({}));
			aggregator.addNote(note({ textLength: null, fileCount: 2 })); // 画像だけ
			aggregator.addNote(note({ hasPoll: true, isNovel: true }));
			aggregator.addNote(note({ replyId: 'x', replyUserId: 'alice' }));
			aggregator.addNote(note({ replyId: 'x', replyUserId: 'alice', renoteId: 'y', renoteUserId: 'bob' })); // 引用しながら返信
			aggregator.addNote(note({ renoteId: 'y', renoteUserId: 'bob' })); // 引用
			aggregator.addNote(note({ renoteId: 'y', renoteUserId: 'bob', textLength: null, hasCw: true })); // CWだけの引用
			aggregator.addNote(note({ renoteId: 'y', renoteUserId: 'bob', textLength: null })); // リノート

			const { notes, partners } = aggregator.finish(others);
			expect(notes).toStrictEqual({ total: 8, originals: 3, replies: 2, quotes: 2, renotes: 1, characters: 50, withFiles: 1, polls: 1, novels: 1 });
			expect(notes.originals + notes.replies + notes.quotes + notes.renotes).toBe(notes.total);
			expect(partners).toStrictEqual([
				{ userId: 'alice', repliesTo: 2, repliesFrom: 0, renotesTo: 0, reactionsTo: 0, reactionsFrom: 0 },
			]);
		});

		test('日・時間・曜日ごとに数える。その年の外のノートは数えない', () => {
			const aggregator = create();
			aggregator.addNote(note({ at: '2025-12-31T14:59:59Z' }));
			aggregator.addNote(note({ at: '2025-12-31T15:00:00Z' })); // 1月1日(木)の0時
			aggregator.addNote(note({ at: '2026-01-02T14:30:00Z' })); // 1月2日(金)の23時
			aggregator.addNote(note({ at: '2026-01-02T14:31:00Z' }));
			aggregator.addNote(note({ at: '2026-12-31T15:00:00Z' }));

			const { notes, days, hours, weekdays } = aggregator.finish(others);
			expect(notes.total).toBe(3);
			expect(days.slice(0, 3)).toStrictEqual([1, 2, 0]);
			expect(days.reduce((a, b) => a + b)).toBe(3);
			expect(hours[0]).toBe(1);
			expect(hours[23]).toBe(2);
			expect(weekdays).toStrictEqual([0, 0, 0, 0, 1, 2, 0]);
		});

		test('もらったリアクションと、いちばん反応があったノート', () => {
			const aggregator = create();
			aggregator.addNote(note({ id: 'a', reactions: { '👍': 2, ':juice@.:': 1 } }));
			aggregator.addNote(note({ id: 'b', reactions: { ':juice@.:': 5, '❤': 0 } }));
			aggregator.addNote(note({ id: 'c', reactions: { '👍': 3 }, renoteCount: 4 }));
			aggregator.addNote(note({ id: 'd', reactions: { '👍': 3 } }));
			aggregator.addNote(note({ id: 'direct', reactions: { '👍': 100 }, isDirect: true }));
			aggregator.addNote(note({ id: 'none' }));

			const result = aggregator.finish(others);
			expect(result.reactionsReceived).toStrictEqual({ total: 114, top: [{ name: '👍', count: 108 }, { name: ':juice@.:', count: 6 }] });
			// 同じ数なら、リノートの多い順、新しい順。ダイレクトは出さない(「もらった数」には入れる)
			expect(result.topNoteIds).toStrictEqual(['b', 'c', 'd', 'a']);
			expect(result.renotesReceived).toBe(4);
		});

		test('たくさんのノートがあっても、反応の多いものが残る', () => {
			const aggregator = create();
			aggregator.addNote(note({ id: 'best', reactions: { '👍': 1000 } }));
			for (let i = 0; i < 2500; i++) aggregator.addNote(note({ id: `x${i}`, reactions: { '👍': 1 + (i % 500) } }));
			const { topNoteIds } = aggregator.finish(others);
			expect(topNoteIds).toHaveLength(10);
			expect(topNoteIds[0]).toBe('best');
			expect(topNoteIds.slice(1, 6)).toStrictEqual(['x999', 'x499', 'x2499', 'x1999', 'x1499']);
		});

		test('リアクションした人は、控えで足りるノートは控えから、足りないノートはあとで調べる', () => {
			const aggregator = create();
			aggregator.addNote(note({ id: 'few', reactions: { '👍': 2, ':a@.:': 1 }, reactionAndUserPairCache: ['alice/👍', 'bob/:a:', 'me/👍'] }));
			aggregator.addNote(note({ id: 'many', reactions: { '👍': 20 }, reactionAndUserPairCache: ['alice/👍'] }));
			expect(aggregator.manyReactionsNoteIds).toStrictEqual(['many']);
			aggregator.addReactor('alice', 1);
			aggregator.addReactor('carol', 1);
			aggregator.addReactor('me', 1);

			const from = Object.fromEntries(aggregator.finish(others).partners.map(x => [x.userId, x.reactionsFrom]));
			// 自分へのリアクションは、相手には入れない
			expect(from).toStrictEqual({ alice: 2, bob: 1, carol: 1 });
		});

		test('返信した人を調べるノートと、もらった返信の数', () => {
			const aggregator = create();
			aggregator.addNote(note({ id: 'a', repliesCount: 3 }));
			aggregator.addNote(note({ id: 'b' }));
			expect(aggregator.repliedNoteIds).toStrictEqual(['a']);
			aggregator.addReplier('alice', 2);
			aggregator.addReplier('me', 1);

			const result = aggregator.finish(others);
			expect(result.repliesReceived).toBe(2);
			expect(result.partners.map(x => [x.userId, x.repliesFrom])).toStrictEqual([['alice', 2]]);
		});

		test('ハッシュタグ・絵文字・チャンネル。リノートしただけのものは数えない', () => {
			const aggregator = create();
			aggregator.addNote(note({ tags: ['juice', 'misskey'], emojis: ['orange'], channelId: 'ch1' }));
			aggregator.addNote(note({ tags: ['juice'], emojis: ['apple', 'orange'], channelId: 'ch2' }));
			aggregator.addNote(note({ tags: ['aaa'], channelId: 'ch2' }));
			aggregator.addNote(note({ renoteId: 'y', renoteUserId: 'bob', textLength: null, channelId: 'ch3' }));

			const result = aggregator.finish(others);
			// 同じ数なら名前の順
			expect(result.hashtags).toStrictEqual([{ name: 'juice', count: 2 }, { name: 'aaa', count: 1 }, { name: 'misskey', count: 1 }]);
			expect(result.emojis).toStrictEqual([{ name: 'orange', count: 2 }, { name: 'apple', count: 1 }]);
			expect(result.channels).toStrictEqual([{ name: 'ch2', count: 2 }, { name: 'ch1', count: 1 }]);
		});

		test('送ったリアクション', () => {
			const aggregator = create();
			aggregator.addGivenReaction('👍', 3);
			aggregator.addGivenReaction(':juice@.:', 5);
			aggregator.addGivenReaction('👍', 4); // 直したら同じ絵文字になったもの
			aggregator.addReacted('alice', 6);
			aggregator.addReacted('me', 6);

			const result = aggregator.finish(others);
			expect(result.reactionsGiven).toStrictEqual({ total: 12, top: [{ name: '👍', count: 7 }, { name: ':juice@.:', count: 5 }] });
			expect(result.partners.map(x => [x.userId, x.reactionsTo])).toStrictEqual([['alice', 6]]);
		});

		test('相手がたくさんいても、それぞれの上位の人は残る', () => {
			const aggregator = create();
			for (let i = 0; i < 100; i++) {
				aggregator.addReactor(`from${i}`, i + 1);
				aggregator.addReacted(`to${i}`, i + 1);
				aggregator.addReplier(`reply${i}`, i + 1);
			}
			const ids = new Set(aggregator.finish(others).partners.map(x => x.userId));
			expect(ids.size).toBe(90);
			for (const id of ['from99', 'from70', 'to99', 'to70', 'reply99', 'reply70']) expect(ids.has(id)).toBe(true);
			for (const id of ['from69', 'to69', 'reply69']) expect(ids.has(id)).toBe(false);
		});
	});

	describe('やりとりした人の順番', () => {
		const partner = (userId: string, props: Partial<JuiceWrappedPartner>): JuiceWrappedPartner => ({
			userId, repliesTo: 0, repliesFrom: 0, renotesTo: 0, reactionsTo: 0, reactionsFrom: 0, ...props,
		});

		test('片方がリアクションを送っただけ・リノートしただけの人は入れない', () => {
			expect(scoreJuiceWrappedCompanion(partner('a', { reactionsTo: 100 }))).toBe(0);
			expect(scoreJuiceWrappedCompanion(partner('a', { reactionsFrom: 100 }))).toBe(0);
			expect(scoreJuiceWrappedCompanion(partner('a', { renotesTo: 100 }))).toBe(0);
			expect(scoreJuiceWrappedCompanion(partner('a', { reactionsTo: 1, reactionsFrom: 1 }))).toBe(2);
			expect(scoreJuiceWrappedCompanion(partner('a', { repliesFrom: 1 }))).toBe(3);
		});

		test('会話を重く数える。同じ点なら、いつも同じ順番', () => {
			const partners = [
				partner('c', { reactionsTo: 5, reactionsFrom: 5 }),
				partner('talk', { repliesTo: 3, repliesFrom: 3 }),
				partner('b', { reactionsTo: 5, reactionsFrom: 5 }),
				partner('watch', { reactionsTo: 500 }),
			];
			expect(rankJuiceWrappedPartners(partners, scoreJuiceWrappedCompanion, 5).map(x => x.userId)).toStrictEqual(['talk', 'b', 'c']);
			expect(rankJuiceWrappedPartners(partners, scoreJuiceWrappedCompanion, 1).map(x => x.userId)).toStrictEqual(['talk']);
			expect(rankJuiceWrappedPartners(partners, x => x.reactionsTo, 2).map(x => x.userId)).toStrictEqual(['watch', 'b']);
		});
	});
});
