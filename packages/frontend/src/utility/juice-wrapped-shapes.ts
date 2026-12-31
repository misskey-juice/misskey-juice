/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」の絵の形。SVGのパスで返すので、画面(svg)と画像(canvasのPath2D)で同じ絵になる

const f = (n: number) => Math.round(n * 100) / 100;

//#region 数字

/** ストローの数字の高さ(コンマの下に出る分も入れる) */
export const STRAW_NUMBER_HEIGHT = 104;
export const STRAW_TUBE_WIDTH = 20;
export const STRAW_JUICE_WIDTH = 13;
export const STRAW_SHINE_WIDTH = 2.4;
/** 光の当たっている所。ストロー1本を100としたときの、線と空きの長さ */
export const STRAW_SHINE_DASH = [0, 5, 13, 4, 4, 200];

/** 1本のストローを曲げた形の数字。まん中を通る線で持つ(高さは10から90まで) */
const strawGlyphs: Record<string, { width: number; path: string; }> = {
	'0': { width: 66, path: 'M33 10C17 10 10 26 10 50C10 74 17 90 33 90C49 90 56 74 56 50C56 26 49 10 33 10Z' },
	'1': { width: 42, path: 'M10 25L30 10L30 90' },
	'2': { width: 64, path: 'M11 31C11 17 20 10 32 10C45 10 53 18 53 30C53 44 42 53 30 65C21 74 13 82 11 90L54 90' },
	'3': { width: 64, path: 'M12 19C17 13 24 10 32 10C44 10 52 17 52 28C52 40 43 47 30 47C45 47 54 56 54 68C54 81 45 90 32 90C22 90 14 86 10 79' },
	'4': { width: 68, path: 'M45 90L45 10L10 66L58 66' },
	'5': { width: 64, path: 'M51 10L19 10L15 45C20 40 26 38 32 38C46 38 54 48 54 63C54 79 45 90 31 90C21 90 14 86 10 79' },
	'6': { width: 66, path: 'M50 12C29 17 10 36 10 63C10 80 19 90 33 90C47 90 56 80 56 66C56 52 47 43 34 43C23 43 14 50 10 61' },
	'7': { width: 62, path: 'M10 10L52 10C39 32 28 58 25 90' },
	'8': { width: 66, path: 'M33 47C21 47 14 39 14 29C14 17 22 10 33 10C44 10 52 17 52 29C52 39 45 47 33 47C19 47 10 56 10 68C10 81 19 90 33 90C47 90 56 81 56 68C56 56 47 47 33 47Z' },
	'9': { width: 66, path: 'M16 88C37 83 56 64 56 37C56 20 47 10 33 10C19 10 10 20 10 34C10 48 19 57 32 57C43 57 52 50 56 39' },
	',': { width: 22, path: 'M12 88L8 98' },
	' ': { width: 14, path: '' },
};

/** 3桁ごとに区切る。区切りがコンマではない言語では、すき間を空けるだけにする(「3,482」が小数に見えないように) */
export function formatStrawNumber(value: number, separator = ','): string {
	return String(Math.max(0, Math.trunc(value))).replace(/\B(?=(\d{3})+$)/g, separator === ',' ? ',' : ' ');
}

/** 数字(0〜9と、formatStrawNumberの区切り)を、ストローの形にする */
export function layoutStrawNumber(text: string): { width: number; glyphs: { x: number; path: string; }[]; } {
	const glyphs: { x: number; path: string; }[] = [];
	let width = 0;
	for (const char of text) {
		const glyph = strawGlyphs[char];
		if (width > 0) width += 2;
		if (glyph.path !== '') glyphs.push({ x: width, path: glyph.path });
		width += glyph.width;
	}
	return { width, glyphs };
}

//#endregion

//#region 輪切り

export const SLICE_SIZE = 200;
export const SLICE_PEEL_RADIUS = 97;
export const SLICE_PITH_RADIUS = 87;

/**
 * 果物の輪切りの、房の形。数の多い房ほど大きい(面積が数に比例する)。0の房はnull
 */
export function getSliceSegments(values: number[], { inner = 9, outer = 78, gap = 3.4 } = {}): (string | null)[] {
	const max = Math.max(...values);
	const center = SLICE_SIZE / 2;
	const point = (radius: number, angle: number) => `${f(center + radius * Math.sin(angle))} ${f(center - radius * Math.cos(angle))}`;

	return values.map((value, i) => {
		if (value <= 0) return null;
		const from = (i / values.length) * Math.PI * 2;
		const to = ((i + 1) / values.length) * Math.PI * 2;
		const middle = (from + to) / 2;
		// 小さすぎて見えなくならないように、少しだけ下駄をはかせる
		const radius = Math.sqrt(inner ** 2 + (0.02 + 0.98 * (value / max)) * (outer ** 2 - inner ** 2));
		const innerGap = Math.asin(Math.min(1, gap / 2 / inner));
		const outerGap = Math.asin(gap / 2 / radius);
		return `M${point(inner, Math.min(from + innerGap, middle))}`
			+ `L${point(radius, from + outerGap)}`
			+ `A${f(radius)} ${f(radius)} 0 0 1 ${point(radius, to - outerGap)}`
			+ `L${point(inner, Math.max(to - innerGap, middle))}Z`;
	});
}

/** ふつうの輪切り(かざり) */
export const plainSliceSegments = getSliceSegments(Array.from({ length: 10 }, () => 1), { inner: 12, gap: 8 }) as string[];

//#endregion

//#region グラス

export const GLASS_WIDTH = 200;
export const GLASS_HEIGHT = 250;
export const glassPath = 'M26 6L38 226Q39 244 58 244L142 244Q161 244 162 226L174 6Z';
export const glassShinePath = 'M44 60L52 200';
export const glassStrawPath = 'M118 214L150 -34L206 -50';

const LIQUID_TOP = 34;
const LIQUID_BOTTOM = 246;

/** 上のふちが波になっている面。下は bottom まで */
function getWavePath(top: number, bottom: number, amplitude: number, length: number, phase: number): string {
	const step = length / 4;
	let x = -length * (1 + phase);
	let path = `M${f(x)} ${bottom}L${f(x)} ${f(top)}`;
	while (x < GLASS_WIDTH + length) {
		path += `Q${f(x + step)} ${f(top - amplitude)} ${f(x + step * 2)} ${f(top)}Q${f(x + step * 3)} ${f(top + amplitude)} ${f(x + step * 4)} ${f(top)}`;
		x += length;
	}
	return `${path}L${f(x)} ${bottom}Z`;
}

/**
 * グラスの中のジュース。渡した順に、下から重ねる。返すのは描く順(上の層から。下の層を上に重ねて描く)
 */
export function getGlassLayers(ratios: number[]): { index: number; path: string; }[] {
	let top = LIQUID_BOTTOM;
	return ratios.map((ratio, index) => {
		top -= ratio * (LIQUID_BOTTOM - LIQUID_TOP);
		const isSurface = index === ratios.length - 1;
		return { index, path: getWavePath(top, GLASS_HEIGHT + 10, isSurface ? 5 : 3.2, 74, (index * 0.37) % 1) };
	}).reverse();
}

//#endregion

//#region カレンダー

const CALENDAR_LABEL_WIDTH = 34;
const CALENDAR_COLUMN = 10.4;
const CALENDAR_ROW = 20;
export const CALENDAR_WIDTH = CALENDAR_LABEL_WIDTH + CALENDAR_COLUMN * 31;
export const CALENDAR_HEIGHT = CALENDAR_ROW * 12;

/** 1年のカレンダー。1日を1つの点にして、横に日・縦に月を並べる。点の大きさが、投稿の数を表す */
export function layoutCalendar(year: number, days: number[]): { month: number; x: number; y: number; radius: number; count: number; }[] {
	const max = Math.max(...days);
	return days.map((count, day) => {
		const date = new Date(Date.UTC(year, 0, 1 + day));
		const month = date.getUTCMonth();
		return {
			month,
			x: f(CALENDAR_LABEL_WIDTH + CALENDAR_COLUMN * (date.getUTCDate() - 0.5)),
			y: f(CALENDAR_ROW * (month + 0.5)),
			// 投稿した日は、1件でもはっきり見えるようにする
			radius: count === 0 ? 1.2 : f(2.3 + 2.9 * Math.sqrt(count / max)),
			count,
		};
	});
}

/** 月の名前を書く所(3か月ごと) */
export const calendarLabels = [0, 3, 6, 9].map(month => ({ month, y: CALENDAR_ROW * (month + 0.5) }));

//#endregion

/**
 * スライドの切り替え。下からジュースを注ぐように、波打つ水面が上がっていくclip-path。levelは0(空)から1(いっぱい)
 */
export function getPourClipPath(level: number): string {
	const amplitude = 2.6;
	const points = ['0% 110%'];
	const steps = 24;
	for (let i = 0; i <= steps; i++) {
		const x = i / steps;
		// 始まりは画面の下、終わりは画面の上に、波がはみ出る所まで動かす
		const surface = 100 + amplitude - level * (100 + amplitude * 2);
		points.push(`${f(x * 100)}% ${f(surface + amplitude * Math.sin((x * 1.6 + level * 1.1) * Math.PI * 2))}%`);
	}
	points.push('100% 110%');
	return `polygon(${points.join(', ')})`;
}
