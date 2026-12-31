/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」のまとめの画像に入れるものを集めて、画像にする
import { host, instanceName, lang } from '@@/js/config.js';
import { daysUnit, formatFlavor, formatFlavorLines, notesUnit, strawText } from './text.js';
import type { JuiceWrappedData, JuiceWrappedFlavor } from '@/utility/juice-wrapped.js';
import { customEmojisMap } from '@/custom-emojis.js';
import { ensureSignin } from '@/i.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import getUserName from '@/utility/get-user-name.js';
import number from '@/filters/number.js';
import { checkMuted } from '@/utility/emoji-mute.js';
import { getLongestStreak, JUICE_WRAPPED_NAME, juiceWrappedFruitPalettes, juiceWrappedIngredientColors } from '@/utility/juice-wrapped.js';
import { drawJuiceWrappedImage, loadJuiceWrappedPicture, loadJuiceWrappedUnicodeEmoji } from '@/utility/juice-wrapped-image.js';

const $i = ensureSignin();

const EMOJIS = 5;

export type JuiceWrappedImage = {
	/** 表示・保存用のblob: URL。使い終わったら URL.revokeObjectURL する */
	url: string;
	file: File;
	alt: string;
};

async function loadReaction(reaction: string, data: JuiceWrappedData, fontFamily: string) {
	if (!reaction.startsWith(':')) return await loadJuiceWrappedUnicodeEmoji(reaction, prefer.s.emojiStyle, fontFamily);

	// 「:name@.:」はこのサーバーの絵文字、「:name@host:」はほかのサーバーの絵文字
	const name = reaction.slice(1, -1);
	const url = data.reactionEmojis[name] ?? customEmojisMap.get(name.replace(/@\.$/, ''))?.url;
	return url == null ? null : await loadJuiceWrappedPicture(url, 'emoji');
}

/** 作れなかったらnull */
export async function createJuiceWrappedImage(data: JuiceWrappedData, flavor: JuiceWrappedFlavor): Promise<JuiceWrappedImage | null> {
	try {
		const fontFamily = window.getComputedStyle(window.document.body).fontFamily;
		const reactions = data.reactionsReceived.top.map(({ name }) => name).filter(name => !checkMuted(name).value).slice(0, EMOJIS);

		const [avatar, ...emojis] = await Promise.all([
			$i.avatarUrl == null ? null : loadJuiceWrappedPicture($i.avatarUrl, 'avatar'),
			...reactions.map(reaction => loadReaction(reaction, data, fontFamily)),
		]);

		const days = data.days.filter(count => count > 0).length;
		const streak = getLongestStreak(data.days)?.length ?? 0;

		const canvas = window.document.createElement('canvas');
		// ページに入れないcanvasは、何語の文字かが分からず、中国語などで字の形や太さがそろわなくなる
		canvas.lang = lang;
		drawJuiceWrappedImage(canvas, {
			palette: juiceWrappedFruitPalettes[flavor.fruit],
			fontFamily,
			title: `${JUICE_WRAPPED_NAME} ${data.year}`,
			server: instanceName,
			// 名前の中のカスタム絵文字は画像に描けないので、取りのぞく
			name: getUserName($i).replace(/:[\w@.-]+:/g, '').trim() || $i.username,
			acct: `@${$i.username}@${host}`,
			flavor: formatFlavorLines(flavor),
			percent: flavor.percent == null ? null : i18n.tsx._juiceWrapped.percent({ n: flavor.percent }),
			stats: [
				{ label: i18n.ts.notes, count: data.notes.total, unit: notesUnit(data.notes.total) },
				{ label: i18n.ts._juiceWrapped.days, count: days, unit: daysUnit(days) },
				{ label: i18n.ts._juiceWrapped.reactionsReceived, count: data.reactionsReceived.total, unit: '' },
				{ label: i18n.ts._juiceWrapped.reactionsGiven, count: data.reactionsGiven.total, unit: '' },
				{ label: i18n.ts._juiceWrapped.longestStreak, count: streak, unit: daysUnit(streak) },
			].filter(({ count }) => count > 0).map(({ label, count, unit }) => ({ label, value: strawText(count), unit })),
			hours: data.hours,
			recipe: flavor.recipe.map(({ ingredient, ratio }) => ({ color: juiceWrappedIngredientColors[ingredient], ratio })),
			avatar,
			emojis: emojis.filter(emoji => emoji != null),
		});

		const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
		if (blob == null) return null;
		return {
			url: URL.createObjectURL(blob),
			file: new File([blob], `juice-wrapped-${data.year}.png`, { type: 'image/png' }),
			alt: i18n.tsx._juiceWrapped.imageAlt({
				year: data.year,
				flavor: formatFlavor(flavor),
				notes: number(data.notes.total),
				days: number(days),
				received: number(data.reactionsReceived.total),
				given: number(data.reactionsGiven.total),
			}),
		};
	} catch (err) {
		console.error(err);
		return null;
	}
}
