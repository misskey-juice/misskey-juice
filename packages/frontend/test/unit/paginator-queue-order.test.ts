/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: タイムラインの「.」キーでの更新で使う、Paginatorのキューの並べ直し。
// 新着を取りに行っている間にストリーミングでノートが届いても、新しいノートが上に来る

import { afterEach, describe, expect, test, vi } from 'vitest';
import { nextTick, watch } from 'vue';
import type * as Misskey from 'misskey-js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { Paginator } from '@/utility/paginator.js';

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

const api = vi.mocked(misskeyApi);

function note(id: string): Misskey.entities.Note {
	return { id, createdAt: '2026-01-01T00:00:00Z' } as Misskey.entities.Note;
}

/** タイムラインを作る。省略すると、05・04が出ているもの(タイムラインと同じく、useShallowRefで使う) */
async function createTimeline(initial = ['05', '04']) {
	const paginator = new Paginator('notes/timeline', { useShallowRef: true });
	api.mockResolvedValueOnce(initial.map(note));
	await paginator.init();
	return paginator;
}

/** 新着の取得を始める。返ってくる内容は、あとで resolve に渡す(サーバーは古い順で返す) */
function startFetchingNewer(paginator: Awaited<ReturnType<typeof createTimeline>>) {
	const response = Promise.withResolvers<Misskey.entities.Note[]>();
	api.mockReturnValueOnce(response.promise);
	const fetching = paginator.fetchNewer({ toQueue: true });
	return {
		resolve: async (notes: Misskey.entities.Note[]) => {
			response.resolve(notes);
			await fetching;
		},
	};
}

function ids(paginator: Awaited<ReturnType<typeof createTimeline>>): string[] {
	return paginator.items.value.map(x => x.id);
}

afterEach(() => {
	api.mockReset();
});

describe('sortQueueしてからreleaseQueue', () => {
	test('取得とストリーミングが重ならなければ、取得したものを上に出す', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		await fetching.resolve([note('06'), note('07')]);
		expect(paginator.queuedAheadItemsCount.value).toBe(2);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['07', '06', '05', '04']);
		expect(paginator.queuedAheadItemsCount.value).toBe(0);
	});

	test('取得している間にストリーミングで届いて先に出たノートは、取得したものより上のままにする', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		// 先頭を見ているときにストリーミングで届いたノートは、すぐ先頭に出る
		paginator.prepend(note('09'));
		await fetching.resolve([note('06'), note('07')]);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['09', '07', '06', '05', '04']);
	});

	test('先に出たノートが、取得したものの間に入る新しさでも、新しい順になる', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		paginator.prepend(note('07'));
		await fetching.resolve([note('06'), note('08')]);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['08', '07', '06', '05', '04']);
	});

	test('遅れて届いた古いノートがいちばん上に出ていても、取得したものは、それより新しいノートの下に入る', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		paginator.prepend(note('09'));
		// ほかのサーバーから遅れて届いたノートは、作られた日時が古くても、届いたときに先頭に出る
		paginator.prepend(note('03'));
		await fetching.resolve([note('06'), note('07')]);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['03', '09', '07', '06', '05', '04']);
	});

	test('取得している間にストリーミングで届いてキューに入ったノートも、取得したものより上に出る', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		// 先頭を見ていないときにストリーミングで届いたノートは、キューに入る
		paginator.enqueue(note('09'));
		await fetching.resolve([note('06'), note('07')]);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['09', '07', '06', '05', '04']);
	});

	test('並べ直したあとでキューに入ったノートも、合わせて新しい順に出る', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		paginator.prepend(note('08'));
		await fetching.resolve([note('06'), note('07')]);

		// 取得している間にスクロールされていたら、すぐには出さない。先頭まで戻ったときに出すまでの間にも、ノートは届く
		paginator.sortQueue();
		paginator.enqueue(note('10'));
		paginator.enqueue(note('09'));
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['10', '09', '08', '07', '06', '05', '04']);
	});

	test('取得したものに、すでに出ているノートやキューにあるノートが入っていても、二重に出さない', async () => {
		const paginator = await createTimeline();
		const fetching = startFetchingNewer(paginator);
		paginator.prepend(note('09'));
		paginator.enqueue(note('07'));
		await fetching.resolve([note('06'), note('07'), note('09')]);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['09', '07', '06', '05', '04']);
		expect(paginator.queuedAheadItemsCount.value).toBe(0);
	});

	test('出したあとは30件までに切り詰めて、残りは古いほうへの読み込みで出せるようにする', async () => {
		const initial = Array.from({ length: 29 }, (_, i) => String(30 - i).padStart(2, '0')); // 30〜02
		const paginator = await createTimeline(initial);
		paginator.canFetchOlder.value = false;
		const fetching = startFetchingNewer(paginator);
		paginator.prepend(note('40'));
		await fetching.resolve([note('31'), note('32')]);

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['40', '32', '31', ...initial.slice(0, 27)]);
		expect(paginator.canFetchOlder.value).toBe(true);
	});

	test('出したことが、画面に伝わる', async () => {
		const paginator = await createTimeline();
		const onChange = vi.fn();
		watch(paginator.items, onChange);
		const fetching = startFetchingNewer(paginator);
		await fetching.resolve([note('06')]);
		expect(onChange).not.toHaveBeenCalled();

		paginator.sortQueue();
		paginator.releaseQueue();
		await nextTick();

		expect(onChange).toHaveBeenCalledTimes(1);
	});

	test('キューが空なら何もしない', async () => {
		const paginator = await createTimeline();
		const before = paginator.items.value;

		paginator.sortQueue();
		paginator.releaseQueue();

		expect(paginator.items.value).toBe(before);
		expect(ids(paginator)).toEqual(['05', '04']);
	});
});

describe('(比較) sortQueueしないreleaseQueueは、これまで通り', () => {
	test('キューに入っていた順のまま、いちばん上に出す', async () => {
		const paginator = await createTimeline();
		paginator.enqueue(note('07'));
		// 遅れて届いた古いノートも、届いた順
		paginator.enqueue(note('03'));

		paginator.releaseQueue();

		expect(ids(paginator)).toEqual(['03', '07', '05', '04']);
	});

	test('並べ直したキューを出したあとや、読み込み直したあとは、元の出し方に戻る', async () => {
		const paginator = await createTimeline();
		paginator.enqueue(note('07'));
		paginator.sortQueue();
		paginator.releaseQueue();
		paginator.enqueue(note('03'));
		paginator.releaseQueue();
		expect(ids(paginator)).toEqual(['03', '07', '05', '04']);

		paginator.enqueue(note('08'));
		paginator.sortQueue();
		api.mockResolvedValueOnce([note('08'), note('07')]);
		await paginator.reload();
		paginator.enqueue(note('02'));
		paginator.releaseQueue();
		expect(ids(paginator)).toEqual(['02', '08', '07']);
	});
});
