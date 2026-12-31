<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 「JUICE Wrapped」のスライドを1枚ずつめくる所 -->
<template>
<div
	ref="rootEl"
	:class="$style.root"
	:style="{ '--jw-motion': prefer.r.animation.value ? 1 : 0 }"
	role="group"
	:aria-label="`${JUICE_WRAPPED_NAME} ${data.year}`"
	tabindex="0"
	@keydown="onKeydown"
>
	<button class="_button" :class="$style.side" :aria-disabled="index === 0" :aria-label="i18n.ts._juiceWrapped.previousSlide" :title="i18n.ts._juiceWrapped.previousSlide" @click="move(-1)">
		<i class="ti ti-chevron-left"></i>
	</button>
	<!-- 左の3割を押すと前へ、それ以外を押すと次へ。横にスワイプしてもめくれる -->
	<div ref="cardEl" :class="$style.card" aria-live="polite" @click="onClick" @pointerdown="onPointerDown" @pointerup="onPointerUp">
		<Transition :css="false" @enter="onEnter" @leave="onLeave">
			<XSlide
				:key="slides[index]"
				:type="slides[index]"
				:index="index"
				:total="slides.length"
				:data="data"
				:flavor="flavor"
				:image="image"
				:canShare="canShare"
				:style="{ zIndex: index }"
				@next="move(1)"
				@restart="go(0)"
				@attach="attach"
				@share="share"
			/>
		</Transition>
	</div>
	<button class="_button" :class="$style.side" :aria-disabled="index === slides.length - 1" :aria-label="i18n.ts._juiceWrapped.nextSlide" :title="i18n.ts._juiceWrapped.nextSlide" @click="move(1)">
		<i class="ti ti-chevron-right"></i>
	</button>
</div>
</template>

<script lang="ts" setup>
import { computed, onActivated, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type * as Misskey from 'misskey-js';
import type { JuiceWrappedImage } from './image.js';
import type { JuiceWrappedData } from '@/utility/juice-wrapped.js';
import { createJuiceWrappedImage } from './image.js';
import XSlide from './slide.vue';
import * as os from '@/os.js';
import { useGlobalEvent } from '@/events.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { uploadFile } from '@/utility/drive.js';
import { getJuiceWrappedFlavor, getJuiceWrappedSlides, JUICE_WRAPPED_NAME } from '@/utility/juice-wrapped.js';
import { getPourClipPath } from '@/utility/juice-wrapped-shapes.js';

const props = defineProps<{
	data: JuiceWrappedData;
}>();

const rootEl = useTemplateRef('rootEl');
const cardEl = useTemplateRef('cardEl');

const slides = computed(() => getJuiceWrappedSlides(props.data));
const flavor = computed(() => getJuiceWrappedFlavor(props.data));
const index = ref(0);

//#region めくる
function go(to: number) {
	if (to < 0 || to >= slides.value.length || to === index.value) return;
	// 押したボタンがスライドと一緒に消えても、続けてキーボードでめくれるようにする
	if (cardEl.value?.contains(window.document.activeElement)) focus();
	index.value = to;
}

function move(step: 1 | -1) {
	go(index.value + step);
}

function focus() {
	rootEl.value?.focus({ preventScroll: true });
}

/** 開いたときに、すぐにキーボードでめくれるようにする。ほかの所に文字を入力している途中なら、じゃましない */
function takeFocus() {
	const active = window.document.activeElement;
	if (active instanceof HTMLElement && (active.matches('input, textarea') || active.isContentEditable)) return;
	focus();
}

onMounted(takeFocus);
onActivated(takeFocus);

function onKeydown(ev: KeyboardEvent) {
	if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
	switch (ev.key) {
		case 'ArrowRight': move(1); break;
		case 'ArrowLeft': move(-1); break;
		case 'Home': go(0); break;
		case 'End': go(slides.value.length - 1); break;
		case ' ':
		case 'Enter':
			// 中のボタンやリンクを押したときは、そちらに任せる
			if (ev.target !== rootEl.value) return;
			move(1);
			break;
		default: return;
	}
	ev.preventDefault();
}

let touchStart: { x: number; y: number; } | null = null;
let swiped = false;

function onPointerDown(ev: PointerEvent) {
	swiped = false;
	// 2本目の指が触れたら(拡大するときなど)、スワイプにしない
	touchStart = ev.pointerType === 'mouse' || !ev.isPrimary ? null : { x: ev.clientX, y: ev.clientY };
}

function onPointerUp(ev: PointerEvent) {
	if (touchStart == null) return;
	const x = ev.clientX - touchStart.x;
	const y = ev.clientY - touchStart.y;
	touchStart = null;
	if (Math.abs(x) < 40 || Math.abs(x) < Math.abs(y) * 1.5) return;
	swiped = true;
	move(x < 0 ? 1 : -1);
}

function onClick(ev: MouseEvent) {
	if (swiped || cardEl.value == null) return;
	if (ev.target instanceof Element && ev.target.closest('a, button') != null) return;
	// 読み上げソフトなどから押されたときは、押した場所が分からない
	if (ev.detail === 0) return move(1);
	const { left, width } = cardEl.value.getBoundingClientRect();
	move((ev.clientX - left) / width < 0.3 ? -1 : 1);
}
//#endregion

//#region 切り替えのアニメーション
// 進むときは、次のスライドが下から注がれて、いまのスライドを覆う。戻るときは、いまのスライドが下へ引いていく。
// 重なる順番は、後ろのスライドほど上(z-index)
const POUR_DURATION = 650;
const POUR_FRAMES = 12;

let direction: 'forward' | 'back' = 'forward';
watch(index, (to, from) => {
	direction = to > from ? 'forward' : 'back';
}, { flush: 'sync' });

function pour(el: Element, filling: boolean, done: () => void) {
	const levels = Array.from({ length: POUR_FRAMES + 1 }, (_, i) => {
		const t = i / POUR_FRAMES;
		const eased = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
		return filling ? eased : 1 - eased;
	});
	el.animate({ clipPath: levels.map(getPourClipPath) }, { duration: POUR_DURATION }).finished.then(done, done);
}

/** 次のスライドに覆われたら消すスライドの、消す関数 */
let covered: (() => void)[] = [];

// NOTE: 消えるスライドのonLeaveのあとに、出てくるスライドのonEnterが呼ばれる
function onEnter(el: Element, done: () => void) {
	const callbacks = [...covered, done];
	covered = [];
	const finish = () => {
		for (const callback of callbacks) callback();
	};
	if (!prefer.s.animation || direction === 'back') return finish();
	pour(el, true, finish);
}

function onLeave(el: Element, done: () => void) {
	if (!prefer.s.animation) return done();
	if (direction === 'forward') {
		covered.push(done);
		return;
	}

	// 注いでいる途中で戻ったときは、その高さから引いていく
	const filling = el.getAnimations().at(0);
	if (filling == null) return pour(el, false, done);
	filling.reverse();
	filling.finished.then(done, done);
}
//#endregion

//#region まとめの画像
const image = shallowRef<JuiceWrappedImage | null>();
const canShare = computed(() => image.value != null && 'canShare' in navigator && navigator.canShare({ files: [image.value.file] }));

let imageRequested = false;
let unmounted = false;

watch(index, async () => {
	// 作るのに少し時間がかかるので、最後の1つ前のスライドから作り始める
	if (imageRequested || index.value < slides.value.length - 2) return;
	imageRequested = true;
	const created = await createJuiceWrappedImage(props.data, flavor.value);
	if (unmounted) {
		if (created != null) URL.revokeObjectURL(created.url);
		return;
	}
	image.value = created;
});

onUnmounted(() => {
	unmounted = true;
	if (image.value != null) URL.revokeObjectURL(image.value.url);
});

// 何度押しても、ドライブに同じ画像が増えないようにする
let uploaded: Misskey.entities.DriveFile | null = null;
useGlobalEvent('driveFilesDeleted', files => {
	if (files.some(file => file.id === uploaded?.id)) uploaded = null;
});

async function attach() {
	if (image.value == null) return;
	if (uploaded == null) {
		const { filePromise } = uploadFile(image.value.file, { folderId: prefer.s.uploadFolder, caption: image.value.alt });
		try {
			// 失敗したときの説明は、uploadFileが出す
			uploaded = await os.promiseDialog(filePromise, () => {}, () => {});
		} catch {
			return;
		}
	}
	// instant: 書きかけの下書きがあっても、読み込まない(画像が消えてしまうため)
	await os.post({ initialText: `#JuiceWrapped${props.data.year} `, initialFiles: [uploaded], instant: true });
	focus();
}

function share() {
	if (image.value == null) return;
	navigator.share({ files: [image.value.file] }).catch(() => {}); // やめたとき
}
//#endregion
</script>

<style lang="scss" module>
.root {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 20px;
	width: 100%;
	height: 100%;
	max-height: 760px;
	outline: none;
}

.card {
	container-type: size;
	isolation: isolate;
	position: relative;
	flex: 0 1 430px;
	min-width: 0;
	height: 100%;
	border-radius: 24px;
	overflow: clip;
	cursor: pointer;
	touch-action: pan-y pinch-zoom;
	user-select: none;
	-webkit-user-select: none;

	.root:focus-visible > & {
		outline: solid 3px var(--MI_THEME-focus);
		outline-offset: 3px;
	}
}

.side {
	flex-shrink: 0;
	width: 48px;
	height: 48px;
	border-radius: 50%;
	background: var(--MI_THEME-panel);
	color: var(--MI_THEME-fg);
	font-size: 20px;

	&:hover {
		background: var(--MI_THEME-panelHighlight);
	}

	&[aria-disabled="true"] {
		opacity: 0.35;
	}
}

// 横にボタンを置く幅が無いとき(スマートフォンなど)は、カードを押すかスワイプしてめくる。
// ボタンは、読み上げソフトとキーボードのために残して、キーボードで選んだときだけ見せる
@container (max-width: 599px) {
	.side {
		position: absolute;
		z-index: 1;

		&:first-child {
			left: 8px;
		}

		&:last-child {
			right: 8px;
		}

		&:not(:focus-visible) {
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}
}
</style>
