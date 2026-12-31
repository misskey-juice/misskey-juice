/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」のまとめの画像(ノートに添えたり、保存したりする用)。
// ほかの人の名前と、ノートの中身は入れない
import { char2fluentEmojiFilePath, char2twemojiFilePath } from '@@/js/emoji-base.js';
import { colorizeEmoji } from '@@/js/emojilist.js';
import type { JuiceWrappedPalette } from '@/utility/juice-wrapped.js';
import { getProxiedImageUrl } from '@/utility/media-proxy.js';
import { juiceWrappedSliceColors } from '@/utility/juice-wrapped.js';
import {
	getGlassLayers,
	getSliceSegments,
	glassPath,
	glassShinePath,
	glassStrawPath,
	layoutStrawNumber,
	SLICE_PEEL_RADIUS,
	SLICE_PITH_RADIUS,
	SLICE_SIZE,
	STRAW_JUICE_WIDTH,
	STRAW_NUMBER_HEIGHT,
	STRAW_SHINE_DASH,
	STRAW_SHINE_WIDTH,
	STRAW_TUBE_WIDTH,
} from '@/utility/juice-wrapped-shapes.js';

export const JUICE_WRAPPED_IMAGE_WIDTH = 1080;
export const JUICE_WRAPPED_IMAGE_HEIGHT = 1350;

const MARGIN = 72;
const CONTENT_WIDTH = JUICE_WRAPPED_IMAGE_WIDTH - MARGIN * 2;
const COLUMN_WIDTH = 470;

/** 画像を1つ読むのに待つ時間。取れなかった画像は、出さずに先へ進む */
const LOAD_TIMEOUT = 8000;

type Picture = { image: CanvasImageSource; width: number; height: number; };

export type JuiceWrappedImageContent = {
	palette: JuiceWrappedPalette;
	fontFamily: string;
	title: string;
	server: string;
	name: string;
	acct: string;
	/** 味の名前。1行ずつ */
	flavor: string[];
	/** 「果汁○%」 */
	percent: string | null;
	/** 5つまで。valueは formatStrawNumber で作る */
	stats: { label: string; value: string; unit: string; }[];
	/** 1日の時間ごとの数(グラスのふちの輪切り) */
	hours: number[];
	/** グラスの中身。下から */
	recipe: { color: string; ratio: number; }[];
	/** アイコンと、よくもらったリアクションの絵文字。取れなかった画像は、渡さなければ出さない */
	avatar: Picture | null;
	emojis: Picture[];
};

//#region 画像を読む

/** canvasに描いたあとで画像にできるように、同じオリジンから読めるURLにする */
function toDrawableUrl(url: string, type: 'avatar' | 'emoji'): string {
	const { origin } = new URL(url, window.location.href);
	const isProxied = new URL(url, window.location.href).pathname.startsWith('/proxy/');
	return origin === window.location.origin && !isProxied ? url : getProxiedImageUrl(url, type, true, true);
}

async function loadImage(src: string): Promise<Picture | null> {
	const image = new Image();
	image.crossOrigin = 'anonymous';
	const loaded = new Promise<boolean>(resolve => {
		image.onload = () => resolve(true);
		image.onerror = () => resolve(false);
		window.setTimeout(() => resolve(false), LOAD_TIMEOUT);
	});
	image.src = src;
	if (!await loaded || image.naturalWidth === 0 || image.naturalHeight === 0) return null;
	return { image, width: image.naturalWidth, height: image.naturalHeight };
}

export async function loadJuiceWrappedPicture(url: string, type: 'avatar' | 'emoji'): Promise<Picture | null> {
	return URL.canParse(url, window.location.href) ? await loadImage(toDrawableUrl(url, type)) : null;
}

/** Unicodeの絵文字を、ユーザーが選んでいる絵柄で読む */
export async function loadJuiceWrappedUnicodeEmoji(emoji: string, style: 'fluentEmoji' | 'twemoji' | 'native', fontFamily: string): Promise<Picture | null> {
	if (style === 'fluentEmoji') return await loadImage(char2fluentEmojiFilePath(emoji));

	if (style === 'twemoji') {
		// TwemojiのSVGには大きさが書かれていなくて、そのままではcanvasに描けないブラウザがある
		const svg = await window.fetch(char2twemojiFilePath(emoji), { signal: AbortSignal.timeout(LOAD_TIMEOUT) })
			.then(res => res.ok ? res.text() : null)
			.catch(() => null);
		return svg == null ? null : await loadImage(`data:image/svg+xml,${encodeURIComponent(svg.replace('<svg ', '<svg width="144" height="144" '))}`);
	}

	const canvas = window.document.createElement('canvas');
	const ctx = canvas.getContext('2d')!;
	const text = colorizeEmoji(emoji);
	const font = `112px ${fontFamily}`;
	ctx.font = font;
	// 周りの余白は端末の絵柄によって違うので、絵のある所だけの大きさにする
	const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = ctx.measureText(text);
	canvas.width = Math.ceil(left + right);
	canvas.height = Math.ceil(ascent + descent);
	if (canvas.width === 0 || canvas.height === 0) return null;
	ctx.font = font; // canvasの大きさを変えると、元に戻ってしまう
	ctx.fillText(text, left, ascent);
	return { image: canvas, width: canvas.width, height: canvas.height };
}

//#endregion

//#region 描く

/** 幅に入るように、文字を小さくする。それでも入らなければ、後ろを「…」にする */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, minSize: number, setFont: (size: number) => void): string {
	for (let s = size; s >= minSize; s -= 2) {
		setFont(s);
		if (ctx.measureText(text).width <= maxWidth) return text;
	}
	const graphemes = Array.from(new Intl.Segmenter().segment(text), x => x.segment);
	while (graphemes.length > 1 && ctx.measureText(`${graphemes.join('')}…`).width > maxWidth) graphemes.pop();
	return `${graphemes.join('')}…`;
}

function getPathLength(d: string): number {
	const path = window.document.createElementNS('http://www.w3.org/2000/svg', 'path');
	path.setAttribute('d', d);
	return path.getTotalLength();
}

/** 返すのは、描いた幅 */
function drawStrawNumber(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, height: number, maxWidth: number, palette: JuiceWrappedPalette): number {
	const { width, glyphs } = layoutStrawNumber(text);
	const scale = Math.min(height / STRAW_NUMBER_HEIGHT, maxWidth / width);

	ctx.save();
	// 縮めたときも、下をそろえる
	ctx.translate(x, y + height - STRAW_NUMBER_HEIGHT * scale);
	ctx.scale(scale, scale);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	for (const glyph of glyphs) {
		const path = new Path2D(glyph.path);
		ctx.save();
		ctx.translate(glyph.x, 0);
		ctx.globalAlpha = 0.13;
		ctx.strokeStyle = palette.ink;
		ctx.lineWidth = STRAW_TUBE_WIDTH;
		ctx.stroke(path);
		ctx.globalAlpha = 1;
		ctx.strokeStyle = palette.juice;
		ctx.lineWidth = STRAW_JUICE_WIDTH;
		ctx.stroke(path);

		// 光。SVGのpathLength=100と同じ所に出るように、線の長さに合わせる
		const length = getPathLength(glyph.path);
		ctx.translate(-2.6, -2.6);
		ctx.globalAlpha = 0.6;
		ctx.strokeStyle = '#fff';
		ctx.lineWidth = STRAW_SHINE_WIDTH;
		ctx.setLineDash(STRAW_SHINE_DASH.map(dash => dash * length / 100));
		ctx.stroke(path);
		ctx.restore();
	}
	ctx.restore();
	return width * scale;
}

function drawSlice(ctx: CanvasRenderingContext2D, hours: number[]): void {
	const center = SLICE_SIZE / 2;
	for (const [radius, color] of [[SLICE_PEEL_RADIUS, juiceWrappedSliceColors.peel], [SLICE_PITH_RADIUS, juiceWrappedSliceColors.pith]] as const) {
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.arc(center, center, radius, 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.lineJoin = 'round';
	ctx.lineWidth = 3;
	const max = Math.max(...hours);
	for (const [hour, d] of getSliceSegments(hours).entries()) {
		if (d == null) continue;
		const path = new Path2D(d);
		const color = hours[hour] === max ? juiceWrappedSliceColors.peak : juiceWrappedSliceColors.pulp;
		ctx.fillStyle = color;
		ctx.strokeStyle = color;
		ctx.fill(path);
		ctx.stroke(path);
	}
}

function drawGlass(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, content: JuiceWrappedImageContent): void {
	const glass = new Path2D(glassPath);
	const straw = new Path2D(glassStrawPath);

	ctx.save();
	ctx.translate(x, y);
	ctx.scale(scale, scale);
	ctx.lineJoin = 'round';

	ctx.lineWidth = 13;
	ctx.strokeStyle = '#fff';
	ctx.stroke(straw);
	ctx.strokeStyle = juiceWrappedSliceColors.straw;
	ctx.setLineDash([9, 11]);
	ctx.stroke(straw);
	ctx.setLineDash([]);

	ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
	ctx.fill(glass);

	ctx.save();
	ctx.clip(glass);
	for (const { index, path } of getGlassLayers(content.recipe.map(({ ratio }) => ratio))) {
		ctx.fillStyle = content.recipe[index].color;
		ctx.fill(new Path2D(path));
	}
	ctx.lineCap = 'round';
	ctx.lineWidth = 8;
	ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
	ctx.stroke(new Path2D(glassShinePath));
	ctx.restore();

	ctx.lineWidth = 5;
	ctx.strokeStyle = content.palette.ink;
	ctx.stroke(glass);

	if (content.hours.some(count => count > 0)) {
		ctx.translate(-30, -52);
		ctx.scale(0.56, 0.56);
		drawSlice(ctx, content.hours);
	}
	ctx.restore();
}

export function drawJuiceWrappedImage(canvas: HTMLCanvasElement, content: JuiceWrappedImageContent): void {
	const { palette } = content;
	canvas.width = JUICE_WRAPPED_IMAGE_WIDTH;
	canvas.height = JUICE_WRAPPED_IMAGE_HEIGHT;
	const ctx = canvas.getContext('2d')!;
	const font = (weight: number) => (size: number) => {
		ctx.font = `${weight} ${size}px ${content.fontFamily}`;
	};
	ctx.textBaseline = 'alphabetic';

	ctx.fillStyle = palette.bg;
	ctx.fillRect(0, 0, canvas.width, canvas.height);

	//#region 見出し
	ctx.fillStyle = palette.ink;
	ctx.textAlign = 'left';
	font(700)(38);
	ctx.fillText(content.title, MARGIN, 100);
	const titleWidth = ctx.measureText(content.title).width;
	ctx.textAlign = 'right';
	ctx.fillText(fitText(ctx, content.server, CONTENT_WIDTH - titleWidth - 40, 28, 20, font(400)), MARGIN + CONTENT_WIDTH, 100);
	ctx.textAlign = 'left';
	//#endregion

	//#region 本人
	const avatarSize = 104;
	let nameX = MARGIN;
	if (content.avatar != null) {
		const { image, width, height } = content.avatar;
		// 正方形でないアイコンは、まん中を切り取る
		const side = Math.min(width, height);
		ctx.save();
		ctx.beginPath();
		ctx.arc(MARGIN + avatarSize / 2, 144 + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
		ctx.clip();
		ctx.fillStyle = palette.soft;
		ctx.fill();
		ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, MARGIN, 144, avatarSize, avatarSize);
		ctx.restore();
		nameX += avatarSize + 26;
	}
	const nameWidth = MARGIN + CONTENT_WIDTH - nameX;
	ctx.fillText(fitText(ctx, content.name, nameWidth, 42, 32, font(700)), nameX, 192);
	ctx.fillText(fitText(ctx, content.acct, nameWidth, 28, 22, font(400)), nameX, 236);
	//#endregion

	//#region 味
	// どの行も同じ大きさにする
	let flavorSize = 108;
	for (; flavorSize > 56; flavorSize -= 2) {
		font(700)(flavorSize);
		if (content.flavor.every(line => ctx.measureText(line).width <= CONTENT_WIDTH)) break;
	}
	for (const [i, line] of content.flavor.entries()) {
		ctx.fillText(line, MARGIN, 380 + i * flavorSize * 1.16);
	}
	//#endregion

	drawGlass(ctx, 580, 646, 2.24, content);

	//#region 数字
	for (const [i, stat] of content.stats.entries()) {
		const y = 562 + i * 127;
		ctx.fillStyle = palette.ink;
		ctx.fillText(fitText(ctx, stat.label, COLUMN_WIDTH, 28, 20, font(400)), MARGIN, y + 24);
		font(700)(34);
		const unitWidth = stat.unit === '' ? 0 : ctx.measureText(stat.unit).width + 14;
		const width = drawStrawNumber(ctx, stat.value, MARGIN - 6, y + 40, 64, COLUMN_WIDTH - unitWidth, palette);
		if (stat.unit !== '') ctx.fillText(stat.unit, MARGIN + width + 8, y + 95);
	}
	//#endregion

	//#region よくもらったリアクション
	const emojiSize = 76;
	let emojiX = MARGIN;
	for (const { image, width, height } of content.emojis) {
		// 横長の絵文字は、少しだけ広く取る
		const scale = Math.min(emojiSize / height, (emojiSize * 1.6) / width);
		if (emojiX + width * scale > MARGIN + COLUMN_WIDTH + 20) continue;
		ctx.drawImage(image, emojiX, 1210 + (emojiSize - height * scale) / 2, width * scale, height * scale);
		emojiX += width * scale + 18;
	}
	//#endregion

	//#region 果汁
	if (content.percent != null) {
		font(700)(44);
		const width = ctx.measureText(content.percent).width + 52;
		ctx.save();
		ctx.translate(MARGIN + CONTENT_WIDTH - width / 2 - 4, 1250);
		ctx.rotate(-Math.PI / 45);
		ctx.fillStyle = palette.bg;
		ctx.strokeStyle = palette.ink;
		ctx.lineWidth = 6;
		ctx.beginPath();
		ctx.roundRect(-width / 2, -40, width, 80, 16);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = palette.ink;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(content.percent, 0, 3);
		ctx.restore();
	}
	//#endregion
}

//#endregion
