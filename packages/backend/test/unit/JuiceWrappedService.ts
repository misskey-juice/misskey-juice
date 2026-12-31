/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { JuiceWrappedService } from '@/core/JuiceWrappedService.js';

// JUICE: 「JUICE Wrapped」(1年のふりかえり)の集計の、キャッシュと順番待ち。数え方は test/e2e/juice-wrapped.ts と test/unit/misc/juice-wrapped.ts
describe('JuiceWrappedService', () => {
	let cache: Map<string, string>;
	let service: JuiceWrappedService;
	/** 途中の集計。呼ぶと終わる */
	let running: { userId: string; year: number; finish: () => void; fail: () => void; }[];
	let aggregated: number;

	beforeEach(() => {
		vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] });

		cache = new Map();
		const redis = {
			get: async (key: string) => cache.get(key) ?? null,
			set: async (key: string, value: string) => { cache.set(key, value); },
		};

		const none = null as never;
		service = new JuiceWrappedService(none, redis as never, none, none, none, none, none, none, none, none, none, none, none);

		running = [];
		aggregated = 0;
		// @bindThis のメソッドは、代入では置き換えられない
		Object.defineProperty(service, 'aggregate', {
			value: (userId: string, year: number) => {
				const count = ++aggregated;
				return new Promise((resolve, reject) => {
					running.push({ userId, year, finish: () => resolve({ aggregatedAt: count }), fail: () => reject(new Error('timeout')) });
				});
			},
		});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	/** 待っているPromiseを、進められる所まで進める */
	const settle = () => new Promise<void>(resolve => setImmediate(resolve));

	test('一度集計したら、次からはキャッシュを使う', async () => {
		const first = service.fetch('alice', 2026, 'UTC');
		await settle();
		running[0].finish();
		expect(await first).toStrictEqual({ aggregatedAt: 1 });
		expect(await service.fetch('alice', 2026, 'UTC')).toStrictEqual({ aggregatedAt: 1 });
		expect(aggregated).toBe(1);
	});

	test('途中経過を、年が終わったあとには使わない', async () => {
		const partial = service.fetch('alice', 2026, 'UTC');
		await settle();
		running[0].finish();
		await partial;

		vi.setSystemTime(new Date('2026-12-31T23:59:59Z'));
		await service.fetch('alice', 2026, 'UTC');
		expect(aggregated).toBe(1);

		vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
		const final = service.fetch('alice', 2026, 'UTC');
		await settle();
		running[1].finish();
		expect(await final).toStrictEqual({ aggregatedAt: 2 });
	});

	test('同時に開いても、集計は1回だけ', async () => {
		const all = Promise.all([1, 2, 3].map(() => service.fetch('alice', 2026, 'UTC')));
		await settle();
		expect(running).toHaveLength(1);
		running[0].finish();
		expect(await all).toStrictEqual([{ aggregatedAt: 1 }, { aggregatedAt: 1 }, { aggregatedAt: 1 }]);
		expect(aggregated).toBe(1);
	});

	test('同じ人の、違うタイムゾーンの集計は、1つずつ順番に。ほかの人は待たない', async () => {
		const tokyo = service.fetch('alice', 2026, 'Asia/Tokyo');
		const utc = service.fetch('alice', 2026, 'UTC');
		const bob = service.fetch('bob', 2026, 'UTC');
		await settle();
		expect(running.map(x => x.userId)).toStrictEqual(['alice', 'bob']);

		running[0].finish();
		await tokyo;
		await settle();
		expect(running.map(x => x.userId)).toStrictEqual(['alice', 'bob', 'alice']);

		running[1].finish();
		running[2].finish();
		expect(await utc).toStrictEqual({ aggregatedAt: 3 });
		await bob;
	});

	test('集計に失敗しても、次に待っていた人が集計し直す', async () => {
		const first = service.fetch('alice', 2026, 'UTC');
		const second = service.fetch('alice', 2026, 'UTC');
		await settle();
		running[0].fail();
		await expect(first).rejects.toThrow('timeout');
		await settle();
		running[1].finish();
		expect(await second).toStrictEqual({ aggregatedAt: 2 });
	});
});
