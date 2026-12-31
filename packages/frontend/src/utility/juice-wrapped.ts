/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」(1年のふりかえり)の計算と配色。DOMには触らない
import type * as Misskey from 'misskey-js';

export type JuiceWrappedData = Misskey.entities.IJuiceWrappedResponse;

export const JUICE_WRAPPED_NAME = 'JUICE Wrapped';

/** 最初の年(backendの misc/juice-wrapped.ts と同じ) */
export const JUICE_WRAPPED_FIRST_YEAR = 2026;

const DAY = 1000 * 60 * 60 * 24;

/**
 * メニューに出す時期なら、その年。12月から、次の年の1月まで
 */
export function getJuiceWrappedMenuYear(now: Date): number | null {
	const month = now.getMonth();
	const year = month === 11 ? now.getFullYear() : month === 0 ? now.getFullYear() - 1 : null;
	return year != null && year >= JUICE_WRAPPED_FIRST_YEAR ? year : null;
}

/**
 * タイムラインの上でお知らせする時期なら、その年。12月25日から、次の年の1月まで
 */
export function getJuiceWrappedBannerYear(now: Date): number | null {
	if (now.getMonth() === 11 && now.getDate() < 25) return null;
	return getJuiceWrappedMenuYear(now);
}

/**
 * 「、」「。」(と、中国語の「,」)の後ろに、折り返してよい印を入れる。CSSの word-break: keep-all と一緒に使うと、「1年で|した」のような、ことばの途中で折り返さない。
 * 文節で折り返す word-break: auto-phrase は、SafariやFirefoxで使えないので頼らない
 */
export function addBreakHints(text: string): string {
	return text.replace(/[、。，](?!$)|,(?=\p{Script=Han})/gu, '$&\u200b');
}

/** その年の何日目か(0から)を、日付(UTCの0時)にする */
export function dayToDate(year: number, day: number): Date {
	return new Date(Date.UTC(year, 0, 1) + day * DAY);
}

/** 投稿が続いた、いちばん長い期間。同じ長さなら新しいほう */
export function getLongestStreak(days: number[]): { length: number; from: number; to: number; } | null {
	let longest: { length: number; from: number; to: number; } | null = null;
	let from = 0;
	for (let day = 0; day < days.length; day++) {
		if (days[day] === 0) {
			from = day + 1;
			continue;
		}
		const length = day - from + 1;
		if (longest == null || length >= longest.length) longest = { length, from, to: day };
	}
	return longest;
}

/** いちばん大きい数の場所。全部0ならnull */
export function getPeakIndex(values: number[]): number | null {
	const max = Math.max(...values);
	return max > 0 ? values.indexOf(max) : null;
}

//#region 味

export const juiceWrappedFruits = ['orange', 'lemon', 'grape', 'strawberry', 'melon', 'mix'] as const;
export type JuiceWrappedFruit = typeof juiceWrappedFruits[number];

export type JuiceWrappedTime = 'morning' | 'noon' | 'evening' | 'night' | 'any';

/** ジュースの中身。ひとりごと・会話・リノート・リアクション・ファイル */
export const juiceWrappedIngredients = ['write', 'talk', 'renote', 'react', 'file'] as const;
export type JuiceWrappedIngredient = typeof juiceWrappedIngredients[number];

const fruitOf: Record<JuiceWrappedIngredient, JuiceWrappedFruit> = {
	write: 'orange',
	talk: 'lemon',
	renote: 'grape',
	react: 'strawberry',
	file: 'melon',
};

export type JuiceWrappedFlavor = {
	fruit: JuiceWrappedFruit;
	time: JuiceWrappedTime;
	/** 中身の割合(合計1)。多い順。0のものは入れない */
	recipe: { ingredient: JuiceWrappedIngredient; ratio: number; }[];
	/** 自分のことばで書いたノートの割合(%)。ノートが無ければnull */
	percent: number | null;
};

export function getJuiceWrappedTime(hours: number[]): JuiceWrappedTime {
	if (hours.every(count => count === 0)) return 'any';

	// 1時間だけ飛び抜けた所に引っぱられないように、前後1時間と合わせて見る
	const peak = getPeakIndex(hours.map((count, hour) => hours[(hour + 23) % 24] + count + hours[(hour + 1) % 24]))!;
	return peak < 5 ? 'night' : peak < 11 ? 'morning' : peak < 17 ? 'noon' : peak < 22 ? 'evening' : 'night';
}

export function getJuiceWrappedFlavor(data: Pick<JuiceWrappedData, 'notes' | 'hours' | 'reactionsGiven'>): JuiceWrappedFlavor {
	const { notes } = data;

	// 手軽さがちがうので、そのままの数ではくらべない(リアクションは、ノートを1つ書くよりずっと多くなる)
	const amounts: Record<JuiceWrappedIngredient, number> = {
		write: Math.max(0, notes.originals - notes.withFiles),
		talk: notes.replies + notes.quotes,
		renote: notes.renotes * 0.7,
		react: data.reactionsGiven.total * 0.2,
		file: notes.withFiles * 1.2,
	};
	const total = Object.values(amounts).reduce((a, b) => a + b, 0);
	const recipe = juiceWrappedIngredients
		.filter(ingredient => amounts[ingredient] > 0)
		.map(ingredient => ({ ingredient, ratio: amounts[ingredient] / total }))
		.sort((a, b) => b.ratio - a.ratio);

	// 飛び抜けたものが無ければ、ミックス
	const fruit = recipe.length === 0 || (recipe.length >= 3 && recipe[0].ratio < 0.3) ? 'mix' : fruitOf[recipe[0].ingredient];

	return { fruit, time: getJuiceWrappedTime(data.hours), recipe, percent: getOwnWordsPercent(notes) };
}

function getOwnWordsPercent(notes: JuiceWrappedData['notes']): number | null {
	if (notes.total === 0) return null;
	const own = notes.total - notes.renotes;
	if (own === 0) return 0;
	if (own === notes.total) return 100;
	// 端数で「全部」「なし」に見えないようにする
	return Math.min(99, Math.max(1, Math.round((own / notes.total) * 100)));
}

//#endregion

//#region スライド

export const juiceWrappedSlideTypes = ['cover', 'notes', 'days', 'hours', 'reactionsReceived', 'reactionsGiven', 'topNotes', 'companions', 'favorites', 'flavor', 'summary'] as const;
export type JuiceWrappedSlideType = typeof juiceWrappedSlideTypes[number];

/** ふりかえるものがあるか */
export function hasJuiceWrappedContent(data: Pick<JuiceWrappedData, 'notes' | 'reactionsGiven'>): boolean {
	return data.notes.total > 0 || data.reactionsGiven.total > 0;
}

/** 出すスライド。数が無いものは飛ばす */
export function getJuiceWrappedSlides(data: JuiceWrappedData): JuiceWrappedSlideType[] {
	const hasNotes = data.notes.total > 0;
	const shown: Record<JuiceWrappedSlideType, boolean> = {
		cover: true,
		notes: hasNotes,
		days: hasNotes,
		hours: hasNotes,
		reactionsReceived: data.reactionsReceived.total > 0,
		reactionsGiven: data.reactionsGiven.total > 0,
		topNotes: data.topNotes.length > 0,
		companions: data.companions.length > 0,
		favorites: data.hashtags.length > 0 || data.emojis.length > 0 || data.channels.length > 0,
		flavor: true,
		summary: true,
	};
	return juiceWrappedSlideTypes.filter(type => shown[type]);
}

//#endregion

//#region 配色

export type JuiceWrappedPalette = {
	/** 背景 */
	bg: string;
	/** 文字 */
	ink: string;
	/** 数字(ストローの中身)やグラフ */
	juice: string;
	/** 背景の上に置く面 */
	soft: string;
};

export const juiceWrappedFruitPalettes: Record<JuiceWrappedFruit, JuiceWrappedPalette> = {
	orange: { bg: '#ff9f2e', ink: '#3a1600', juice: '#b23300', soft: '#ffc777' },
	lemon: { bg: '#ffe14d', ink: '#332800', juice: '#b84a00', soft: '#fff0a0' },
	grape: { bg: '#37195c', ink: '#f6ecff', juice: '#d9a6ff', soft: '#54307f' },
	strawberry: { bg: '#c91b40', ink: '#fff4f3', juice: '#ffd75e', soft: '#a3112f' },
	melon: { bg: '#b5e36b', ink: '#14300a', juice: '#1f7a36', soft: '#d9f2ae' },
	mix: { bg: '#ffb199', ink: '#42130a', juice: '#b3261e', soft: '#ffd6c9' },
};

const slidePalettes: Record<Exclude<JuiceWrappedSlideType, 'flavor' | 'summary'>, JuiceWrappedPalette> = {
	cover: juiceWrappedFruitPalettes.orange,
	notes: juiceWrappedFruitPalettes.lemon,
	days: juiceWrappedFruitPalettes.melon,
	hours: juiceWrappedFruitPalettes.grape,
	reactionsReceived: juiceWrappedFruitPalettes.strawberry,
	reactionsGiven: { bg: '#ffc3a6', ink: '#47160c', juice: '#c0341a', soft: '#ffdfcf' },
	topNotes: { bg: '#20306f', ink: '#edf2ff', juice: '#8fc3ff', soft: '#34478f' },
	companions: { bg: '#8fe6e4', ink: '#04343a', juice: '#0a7080', soft: '#c8f5f2' },
	favorites: { bg: '#5c1039', ink: '#ffeaf3', juice: '#ff9cc4', soft: '#7f2656' },
};

/** スライドの配色。最後の2枚は、その人の味の色にする */
export function getJuiceWrappedPalette(type: JuiceWrappedSlideType, fruit: JuiceWrappedFruit): JuiceWrappedPalette {
	const flavor = juiceWrappedFruitPalettes[fruit];
	if (type === 'flavor') return flavor;
	// まとめの画像の背景がflavor.bgなので、画像のふちが見えるように、背景と面の色を入れ替える
	if (type === 'summary') return { ...flavor, bg: flavor.soft, soft: flavor.bg };
	return slidePalettes[type];
}

/** グラスの中の、中身ごとの色 */
export const juiceWrappedIngredientColors: Record<JuiceWrappedIngredient, string> = {
	write: '#ff8a1f',
	talk: '#ffd437',
	renote: '#8b4cc7',
	react: '#ef3f5e',
	file: '#77c64c',
};

/** 輪切り(1日の時計)と、グラスのストローの色 */
export const juiceWrappedSliceColors = {
	peel: '#ffa63d',
	pith: '#fff3d9',
	pulp: '#ff8a1f',
	peak: '#db3a12',
	label: '#6a2a00',
	straw: '#e8304f',
};

//#endregion

/** 1ページ(1枚)に入る文字数。「原稿用紙なら○枚」のような言い方が言語でちがうので、訳文と合わせて変える */
function getCharactersPerPage(lang: string): number {
	if (lang.startsWith('ja') || lang.startsWith('zh')) return 400; // 400字の原稿用紙
	if (lang.startsWith('ko')) return 200; // 200字の原稿用紙
	return 1800; // 本の1ページ
}

/** 書いた文字が、何ページ(何枚)分か。1ページに届かなければnull */
export function getJuiceWrappedPages(characters: number, lang: string): number | null {
	const perPage = getCharactersPerPage(lang);
	return characters < perPage ? null : Math.round(characters / perPage);
}
