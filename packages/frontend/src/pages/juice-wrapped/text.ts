/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」の画面と画像で使う、数や日付の書き方
import { dateTimeFormat, numberFormat } from '@@/js/intl-const.js';
import type { JuiceWrappedFlavor } from '@/utility/juice-wrapped.js';
import { i18n } from '@/i18n.js';
import number from '@/filters/number.js';
import { dayToDate } from '@/utility/juice-wrapped.js';
import { formatStrawNumber } from '@/utility/juice-wrapped-shapes.js';

const locale = dateTimeFormat.resolvedOptions().locale;
const dayFormat = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
// ストローの数字にするので、アラビア語などでも0から9の数字にする
const hourFormat = new Intl.DateTimeFormat(locale, { hour: 'numeric', numberingSystem: 'latn', timeZone: 'UTC' });
const groupSeparator = numberFormat.formatToParts(1000000).find(part => part.type === 'group')?.value;

/** ストローの数字にする文字 */
export const strawText = (value: number) => formatStrawNumber(value, groupSeparator);

export const formatDays = (n: number) => i18n.tsx._juiceWrapped._days[n === 1 ? 'one' : 'other']({ n: number(n) });
export const formatNotes = (n: number) => i18n.tsx._juiceWrapped._notes[n === 1 ? 'one' : 'other']({ n: number(n) });

/** 「34日」の「日」のように、数字の後ろに付く文字だけを取り出す */
const unitOf = (n: number, formatted: string) => formatted.slice(formatted.indexOf(number(n)) + number(n).length).trim();
export const daysUnit = (n: number) => unitOf(n, formatDays(n));
export const notesUnit = (n: number) => unitOf(n, formatNotes(n));

/** その年の何日目か(0から)を、「8月15日」のように書く */
export const formatDay = (year: number, day: number) => dayFormat.format(dayToDate(year, day));
/** Intl.DateTimeFormatのformatRangeは、言語によっては「03/08～05/11」になるので使わない */
export const formatDayRange = (year: number, from: number, to: number) => i18n.tsx._juiceWrapped.dayRange({ from: formatDay(year, from), to: formatDay(year, to) });

export const formatMonth = (month: number) => monthFormat.format(Date.UTC(2026, month, 1));

/** 日曜日から */
export const weekdayNames = Array.from({ length: 7 }, (_, i) => weekdayFormat.format(Date.UTC(2026, 1, 1 + i)));

/** 「22時」「10 PM」「오후 10시」のような時刻を、数字と、その前後の文字に分ける */
export function splitHour(hour: number): { before: string; value: string; after: string; } {
	const parts = hourFormat.formatToParts(Date.UTC(2026, 0, 1, hour));
	const index = parts.findIndex(part => part.type === 'hour');
	const join = (items: typeof parts) => items.map(part => part.value).join('').trim();
	return {
		before: join(parts.slice(0, index)),
		value: String(Number(parts[index].value)),
		after: join(parts.slice(index + 1)),
	};
}

/** 「真夜中のストロベリー」のような、味の名前 */
export function formatFlavor({ time, fruit }: JuiceWrappedFlavor): string {
	return i18n.tsx._juiceWrapped._flavors[time]({ fruit: i18n.ts._juiceWrapped._fruits[fruit] });
}

/** 味の名前を、果物の名前の前で改行したもの */
export function formatFlavorLines({ time, fruit }: JuiceWrappedFlavor): string[] {
	return i18n.tsx._juiceWrapped._flavors[time]({ fruit: `\n${i18n.ts._juiceWrapped._fruits[fruit]}` })
		.split('\n').map(line => line.trim()).filter(line => line !== '');
}

/** 投稿した日など。年は書かない */
const localDayFormat = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
export const formatDate = (iso: string) => localDayFormat.format(new Date(iso));

export const percentFormat = new Intl.NumberFormat(locale, { style: 'percent' });
