/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { hasMutualOnlyRecipientsToHide, limitMutualOnlyRecipients, visibleUserIdsForViewer } from '@/misc/mutual-only.js';

// JUICE: 公開範囲「相互のみ」
describe('misc:mutual-only', () => {
	describe('visibleUserIdsForViewer', () => {
		const note = { userId: 'author', isMutualOnly: true, visibleUserIds: ['a', 'b', 'c'] };

		test('投稿した人にも、宛先の一覧は返さない', () => {
			expect(visibleUserIdsForViewer(note, 'author')).toStrictEqual([]);
		});

		test('宛先の人には、その人だけを返す', () => {
			expect(visibleUserIdsForViewer(note, 'b')).toStrictEqual(['b']);
		});

		test('宛先に入っていない人・ログインしていない人には、何も返さない', () => {
			expect(visibleUserIdsForViewer(note, 'x')).toStrictEqual([]);
			expect(visibleUserIdsForViewer(note, null)).toStrictEqual([]);
		});

		test('「相互のみ」ではない指名のノートは、そのまま返す', () => {
			const specified = { userId: 'author', visibleUserIds: ['a', 'b', 'c'] };
			expect(visibleUserIdsForViewer(specified, 'b')).toStrictEqual(['a', 'b', 'c']);
			expect(visibleUserIdsForViewer({ ...specified, isMutualOnly: false }, null)).toStrictEqual(['a', 'b', 'c']);
		});

		test('宛先が無いノートは、空で返す', () => {
			expect(visibleUserIdsForViewer({ isMutualOnly: true }, 'b')).toStrictEqual([]);
			expect(visibleUserIdsForViewer({ visibleUserIds: null }, 'b')).toStrictEqual([]);
		});
	});

	describe('hasMutualOnlyRecipientsToHide', () => {
		const note = { userId: 'author', isMutualOnly: true, visibleUserIds: ['a', 'b'] };

		test('誰が見るときも絞る(投稿した人、ログインしていない人も)', () => {
			expect(hasMutualOnlyRecipientsToHide(note, 'author')).toBe(true);
			expect(hasMutualOnlyRecipientsToHide(note, 'a')).toBe(true);
			expect(hasMutualOnlyRecipientsToHide(note, 'x')).toBe(true);
			expect(hasMutualOnlyRecipientsToHide(note, null)).toBe(true);
		});

		test('宛先が見る人だけなら、絞るものが無い', () => {
			expect(hasMutualOnlyRecipientsToHide({ ...note, visibleUserIds: ['a'] }, 'a')).toBe(false);
			expect(hasMutualOnlyRecipientsToHide({ ...note, visibleUserIds: [] }, 'a')).toBe(false);
		});

		test('「相互のみ」ではないノートは、絞らない', () => {
			expect(hasMutualOnlyRecipientsToHide({ ...note, isMutualOnly: false }, 'a')).toBe(false);
			expect(hasMutualOnlyRecipientsToHide({ visibleUserIds: ['a', 'b'] }, 'a')).toBe(false);
		});
	});

	describe('limitMutualOnlyRecipients', () => {
		const mutualOnly = { id: 'm', userId: 'author', isMutualOnly: true, visibleUserIds: ['a', 'b'] };
		const specified = { id: 's', userId: 'a', visibleUserIds: ['author', 'x'] };

		test('絞るところが無ければ、元のノートをそのまま返す', () => {
			const note = { ...specified, reply: { id: 'p', userId: 'x', visibleUserIds: ['a', 'x'] }, renote: null };
			expect(limitMutualOnlyRecipients(note, 'a')).toBe(note);
		});

		test('「相互のみ」のノートは、見る人自身だけを残したものを返す(元のノートは書き換えない)', () => {
			const limited = limitMutualOnlyRecipients(mutualOnly, 'a');

			expect(limited).toStrictEqual({ ...mutualOnly, visibleUserIds: ['a'] });
			expect(mutualOnly.visibleUserIds).toStrictEqual(['a', 'b']);
		});

		test('返信先に入っている「相互のみ」のノートも絞る。外側のノートの宛先はそのまま', () => {
			const note = { ...specified, reply: mutualOnly };

			const limited = limitMutualOnlyRecipients(note, 'a');

			expect(limited).toStrictEqual({ ...specified, reply: { ...mutualOnly, visibleUserIds: ['a'] } });
			expect(note.reply).toBe(mutualOnly);
			expect(mutualOnly.visibleUserIds).toStrictEqual(['a', 'b']);
		});

		test('Renote元と、そのまた返信先に入っているものも絞る', () => {
			const note = { id: 'q', userId: 'a', renote: { ...specified, reply: mutualOnly } };

			const limited = limitMutualOnlyRecipients(note, null);

			expect(limited.renote.reply.visibleUserIds).toStrictEqual([]);
			expect(limited.renote.visibleUserIds).toStrictEqual(['author', 'x']);
			expect(note.renote.reply).toBe(mutualOnly);
		});
	});
});
