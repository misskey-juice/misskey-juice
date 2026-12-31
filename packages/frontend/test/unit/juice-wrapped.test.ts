/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import type { JuiceWrappedData, JuiceWrappedPalette } from '@/utility/juice-wrapped.js';
import {
	addBreakHints,
	dayToDate,
	getJuiceWrappedBannerYear,
	getJuiceWrappedFlavor,
	getJuiceWrappedMenuYear,
	getJuiceWrappedPages,
	getJuiceWrappedPalette,
	getJuiceWrappedSlides,
	getJuiceWrappedTime,
	getLongestStreak,
	getPeakIndex,
	hasJuiceWrappedContent,
	juiceWrappedFruits,
	juiceWrappedSlideTypes,
} from '@/utility/juice-wrapped.js';
import {
	formatStrawNumber,
	getGlassLayers,
	getPourClipPath,
	getSliceSegments,
	layoutCalendar,
	layoutStrawNumber,
} from '@/utility/juice-wrapped-shapes.js';

// JUICE: 「JUICE Wrapped」(1年のふりかえり)の計算
describe('juice-wrapped', () => {
	const notes = (props: Partial<JuiceWrappedData['notes']> = {}): JuiceWrappedData['notes'] => ({
		total: 0, originals: 0, replies: 0, quotes: 0, renotes: 0, characters: 0, withFiles: 0, polls: 0, novels: 0, ...props,
	});
	const reactions = (total: number) => ({ total, top: [], users: [] });
	const data = (props: Partial<JuiceWrappedData> = {}): JuiceWrappedData => ({
		year: 2026,
		isYearOver: true,
		aggregatedAt: '2027-01-01T00:00:00.000Z',
		notes: notes(),
		days: Array.from({ length: 365 }, () => 0),
		hours: Array.from({ length: 24 }, () => 0),
		weekdays: Array.from({ length: 7 }, () => 0),
		reactionsReceived: reactions(0),
		reactionsGiven: reactions(0),
		repliesReceived: 0,
		renotesReceived: 0,
		topNotes: [],
		companions: [],
		hashtags: [],
		emojis: [],
		channels: [],
		newFollowers: 0,
		loginDays: 0,
		reactionEmojis: {},
		...props,
	});

	test('メニューは12月と1月、お知らせは12月25日から1月まで', () => {
		const years = (date: Date) => [getJuiceWrappedMenuYear(date), getJuiceWrappedBannerYear(date)];
		expect(years(new Date(2026, 10, 30, 23, 59))).toStrictEqual([null, null]);
		expect(years(new Date(2026, 11, 1))).toStrictEqual([2026, null]);
		expect(years(new Date(2026, 11, 24, 23, 59))).toStrictEqual([2026, null]);
		expect(years(new Date(2026, 11, 25))).toStrictEqual([2026, 2026]);
		expect(years(new Date(2027, 0, 1))).toStrictEqual([2026, 2026]);
		expect(years(new Date(2027, 0, 31, 23, 59))).toStrictEqual([2026, 2026]);
		expect(years(new Date(2027, 1, 1))).toStrictEqual([null, null]);
		// 2025年の分は無い
		expect(years(new Date(2026, 0, 10))).toStrictEqual([null, null]);
	});

	test('日付', () => {
		expect(dayToDate(2026, 0).toISOString()).toBe('2026-01-01T00:00:00.000Z');
		expect(dayToDate(2026, 364).toISOString()).toBe('2026-12-31T00:00:00.000Z');
		expect(dayToDate(2028, 59).toISOString()).toBe('2028-02-29T00:00:00.000Z');
	});

	test('折り返してよい印は、句読点の後ろだけに入れる', () => {
		expect(addBreakHints('返信で、よく話した。1年でした。')).toBe('返信で、\u200bよく話した。\u200b1年でした。');
		expect(addBreakHints('这一年,你写了1,234个字。')).toBe('这一年,\u200b你写了1,234个字。');
		expect(addBreakHints('This year, you wrote 1,234 characters.')).toBe('This year, you wrote 1,234 characters.');
	});

	test('いちばん長く続いた期間', () => {
		expect(getLongestStreak([])).toBeNull();
		expect(getLongestStreak([0, 0])).toBeNull();
		expect(getLongestStreak([1])).toStrictEqual({ length: 1, from: 0, to: 0 });
		expect(getLongestStreak([1, 5, 0, 1, 1, 1, 0, 2])).toStrictEqual({ length: 3, from: 3, to: 5 });
		// 同じ長さなら新しいほう
		expect(getLongestStreak([1, 1, 0, 3, 3])).toStrictEqual({ length: 2, from: 3, to: 4 });
	});

	test('いちばん多い所', () => {
		expect(getPeakIndex([0, 0, 0])).toBeNull();
		expect(getPeakIndex([1, 5, 5])).toBe(1);
	});

	describe('味', () => {
		const hoursAt = (...peaks: number[]) => Array.from({ length: 24 }, (_, hour) => peaks.includes(hour) ? 10 : 0);

		test('時間帯', () => {
			expect(getJuiceWrappedTime(hoursAt())).toBe('any');
			expect(getJuiceWrappedTime(hoursAt(7, 8))).toBe('morning');
			expect(getJuiceWrappedTime(hoursAt(12))).toBe('noon');
			expect(getJuiceWrappedTime(hoursAt(18, 19))).toBe('evening');
			expect(getJuiceWrappedTime(hoursAt(23, 0, 1))).toBe('night');
			// 日付をまたいでも、続いた時間として見る
			expect(getJuiceWrappedTime(hoursAt(22, 23, 0))).toBe('night');
			// 1時間だけ多い所より、前後も多い所を選ぶ
			expect(getJuiceWrappedTime([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 14, 0, 0, 0, 0, 0, 10, 10, 10, 0, 0, 0])).toBe('evening');
		});

		test.each([
			['orange', notes({ total: 100, originals: 100 }), 0],
			['lemon', notes({ total: 100, originals: 20, replies: 70, quotes: 10 }), 50],
			['grape', notes({ total: 100, originals: 10, renotes: 90 }), 50],
			['strawberry', notes({ total: 100, originals: 60, replies: 40 }), 2000],
			['melon', notes({ total: 100, originals: 100, withFiles: 80 }), 10],
			// ノートを書いていなくても、リアクションだけで決まる
			['strawberry', notes(), 1],
			// 飛び抜けたものが無い
			['mix', notes({ total: 400, originals: 200, replies: 100, renotes: 143, withFiles: 84 }), 500],
			['mix', notes(), 0],
		] as const)('%s', (fruit, noteCounts, given) => {
			const flavor = getJuiceWrappedFlavor(data({ notes: noteCounts, reactionsGiven: reactions(given) }));
			expect(flavor.fruit).toBe(fruit);
			const ratios = flavor.recipe.map(({ ratio }) => ratio);
			expect(ratios).toStrictEqual([...ratios].sort((a, b) => b - a));
			expect(ratios.every(ratio => ratio > 0)).toBe(true);
			if (ratios.length > 0) expect(ratios.reduce((a, b) => a + b)).toBeCloseTo(1);
		});

		test('果汁は、リノート以外の割合。1件でもあれば0%や100%にしない', () => {
			const percent = (total: number, renotes: number) => getJuiceWrappedFlavor(data({ notes: notes({ total, originals: total - renotes, renotes }) })).percent;
			expect(percent(0, 0)).toBeNull();
			expect(percent(10, 0)).toBe(100);
			expect(percent(10, 10)).toBe(0);
			expect(percent(100, 21)).toBe(79);
			expect(percent(10000, 1)).toBe(99);
			expect(percent(10000, 9999)).toBe(1);
		});
	});

	describe('スライド', () => {
		test('全部ある人', () => {
			const user = { id: 'a' } as JuiceWrappedData['companions'][number]['user'];
			expect(getJuiceWrappedSlides(data({
				notes: notes({ total: 1, originals: 1 }),
				reactionsReceived: reactions(1),
				reactionsGiven: reactions(1),
				topNotes: [{ id: 'x' } as JuiceWrappedData['topNotes'][number]],
				companions: [{ user, replies: 1, reactions: 1 }],
				hashtags: [{ name: 'juice', count: 1 }],
			}))).toStrictEqual([...juiceWrappedSlideTypes]);
		});

		test('数が無いスライドは飛ばす', () => {
			expect(getJuiceWrappedSlides(data({ notes: notes({ total: 3, originals: 3 }) }))).toStrictEqual(['cover', 'notes', 'days', 'hours', 'flavor', 'summary']);
			expect(getJuiceWrappedSlides(data({ reactionsGiven: reactions(3) }))).toStrictEqual(['cover', 'reactionsGiven', 'flavor', 'summary']);
		});

		test('ノートもリアクションも無ければ、ふりかえるものが無い', () => {
			expect(hasJuiceWrappedContent(data())).toBe(false);
			expect(hasJuiceWrappedContent(data({ notes: notes({ total: 1 }) }))).toBe(true);
			expect(hasJuiceWrappedContent(data({ reactionsGiven: reactions(1) }))).toBe(true);
		});
	});

	test('原稿用紙(本)の枚数。1枚に届かなければ出さない', () => {
		expect(getJuiceWrappedPages(399, 'ja-JP')).toBeNull();
		expect(getJuiceWrappedPages(84120, 'ja-JP')).toBe(210);
		expect(getJuiceWrappedPages(200, 'ko-KR')).toBe(1);
		expect(getJuiceWrappedPages(1799, 'en-US')).toBeNull();
		expect(getJuiceWrappedPages(18000, 'en-US')).toBe(10);
	});

	describe('配色', () => {
		const luminance = (hex: string) => {
			const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const contrast = (a: string, b: string) => {
			const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
			return (high + 0.05) / (low + 0.05);
		};
		const palettes: [string, JuiceWrappedPalette][] = juiceWrappedSlideTypes.flatMap(type => (
			type === 'flavor' || type === 'summary' ? juiceWrappedFruits.map(fruit => [`${type} ${fruit}`, getJuiceWrappedPalette(type, fruit)] as [string, JuiceWrappedPalette]) : [[type, getJuiceWrappedPalette(type, 'mix')] as [string, JuiceWrappedPalette]]
		));

		test.each(palettes)('文字と数字が読める (%s)', (_, { bg, ink, juice, soft }) => {
			expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5);
			expect(contrast(ink, soft)).toBeGreaterThanOrEqual(4.5);
			// 大きな数字とグラフ
			expect(contrast(juice, bg)).toBeGreaterThanOrEqual(3);
		});

		test('色の付いた小さい文字が読める', () => {
			for (const type of ['favorites', 'topNotes'] as const) {
				const { bg, juice } = getJuiceWrappedPalette(type, 'mix');
				expect(contrast(juice, bg)).toBeGreaterThanOrEqual(4.5);
			}
		});
	});

	describe('絵の形', () => {
		test('ストローの数字', () => {
			expect(formatStrawNumber(0)).toBe('0');
			expect(formatStrawNumber(999)).toBe('999');
			expect(formatStrawNumber(1234567)).toBe('1,234,567');
			// コンマを使わない言語では、すき間だけ
			expect(formatStrawNumber(1234567, '.')).toBe('1 234 567');
			expect(formatStrawNumber(1234567, undefined)).toBe('1,234,567');

			const { width, glyphs } = layoutStrawNumber('1,234');
			expect(glyphs).toHaveLength(5);
			expect(glyphs.map(glyph => glyph.x)).toStrictEqual([...glyphs.map(glyph => glyph.x)].sort((a, b) => a - b));
			expect(width).toBeGreaterThan(glyphs[4].x);
			expect(layoutStrawNumber('1 234').glyphs).toHaveLength(4);
			for (const digit of '0123456789') expect(layoutStrawNumber(digit).glyphs).toHaveLength(1);
		});

		test('輪切り: 0の時間は房が無い。形に変な数が入らない', () => {
			const segments = getSliceSegments([0, 1, 1000, 500]);
			expect(segments[0]).toBeNull();
			expect(segments.slice(1).every(d => d != null && !/NaN|Infinity/.test(d))).toBe(true);
			expect(getSliceSegments([0, 0, 0])).toStrictEqual([null, null, null]);
		});

		test('グラス: 上の層から順に描く', () => {
			expect(getGlassLayers([0.5, 0.3, 0.2]).map(({ index }) => index)).toStrictEqual([2, 1, 0]);
			expect(getGlassLayers([])).toStrictEqual([]);
		});

		test('カレンダー', () => {
			const days = Array.from({ length: 365 }, () => 0);
			days[0] = 1;
			days[31] = 100;
			const cells = layoutCalendar(2026, days);
			expect(cells).toHaveLength(365);
			expect(cells[31].month).toBe(1);
			expect(cells[31].x).toBe(cells[0].x);
			expect(cells[31].y).toBeGreaterThan(cells[0].y);
			expect(cells[31].radius).toBeGreaterThan(cells[0].radius);
			expect(cells[0].radius).toBeGreaterThan(cells[1].radius);
			// 何も投稿していない年でも、変な数にならない
			expect(layoutCalendar(2026, days.map(() => 0)).every(({ radius }) => Number.isFinite(radius))).toBe(true);
		});

		test('注ぐアニメーション: 始まりは空、終わりはいっぱい。点の数はいつも同じ', () => {
			const points = (level: number) => [...getPourClipPath(level).matchAll(/([\d.-]+)% ([\d.-]+)%/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
			expect(points(0).every(({ y }) => y >= 100)).toBe(true);
			expect(points(1).slice(1, -1).every(({ y }) => y <= 0)).toBe(true);
			expect(new Set([0, 0.3, 0.5, 1].map(level => points(level).length)).size).toBe(1);
		});
	});
});
