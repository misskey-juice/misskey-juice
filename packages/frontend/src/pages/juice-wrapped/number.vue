<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 「JUICE Wrapped」の大きな数字。ストローを曲げた形で、中をジュースが通っていく -->
<template>
<svg
	:viewBox="`0 0 ${layout.width} ${STRAW_NUMBER_HEIGHT}`"
	:class="$style.root"
	:style="{ '--ratio': layout.width / STRAW_NUMBER_HEIGHT }"
	role="img"
	:aria-label="text"
>
	<g v-for="(glyph, i) in layout.glyphs" :key="i" :transform="`translate(${glyph.x} 0)`" :style="{ '--i': i }">
		<path :d="glyph.path" :class="$style.tube" :stroke-width="STRAW_TUBE_WIDTH"/>
		<path :d="glyph.path" :class="$style.juice" :stroke-width="STRAW_JUICE_WIDTH" pathLength="1"/>
		<path :d="glyph.path" :class="$style.shine" :stroke-width="STRAW_SHINE_WIDTH" :stroke-dasharray="STRAW_SHINE_DASH.join(' ')" pathLength="100" transform="translate(-2.6 -2.6)"/>
	</g>
</svg>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import {
	layoutStrawNumber,
	STRAW_JUICE_WIDTH,
	STRAW_NUMBER_HEIGHT,
	STRAW_SHINE_DASH,
	STRAW_SHINE_WIDTH,
	STRAW_TUBE_WIDTH,
} from '@/utility/juice-wrapped-shapes.js';

const props = defineProps<{
	/** 0〜9と、桁の区切り(コンマか空白) */
	text: string;
}>();

const layout = computed(() => layoutStrawNumber(props.text));
</script>

<style lang="scss" module>
.root {
	display: block;
	overflow: visible;
	// 横に単位を並べたときに、数字が長ければ縮む
	flex: 0 1 auto;
	min-width: 0;
	width: calc(var(--numberHeight) * var(--ratio));
	max-width: 100%;
	height: auto;
	fill: none;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.tube {
	stroke: var(--jw-ink);
	stroke-opacity: 0.13;
}

.juice {
	stroke: var(--jw-juice);
	stroke-dasharray: 1.05 1.2;
	animation: flow calc(var(--jw-motion) * 0.9s) cubic-bezier(0.45, 0, 0.3, 1) both;
	animation-delay: calc(var(--jw-motion) * (0.35s + var(--i) * 0.08s));
}

.shine {
	stroke: #fff;
	stroke-opacity: 0.6;
	animation: appear calc(var(--jw-motion) * 0.4s) both;
	animation-delay: calc(var(--jw-motion) * (1.1s + var(--i) * 0.08s));
}

@keyframes flow {
	from { stroke-dashoffset: 1.1; }
	to { stroke-dashoffset: 0; }
}

@keyframes appear {
	from { opacity: 0; }
	to { opacity: 1; }
}
</style>
